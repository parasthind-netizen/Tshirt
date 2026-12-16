import { createHash } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { db, type Db } from './db';
import { env } from './env';

/** Private file storage. Nothing here is ever served by a public URL; routes check access and stream. */
interface Store {
  put(key: string, body: Buffer, mime: string): Promise<void>;
  putFile(key: string, file: string, mime: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  stream(key: string, range?: { start: number; end: number }): Promise<ReadableStream>;
  exists(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
}

function localStore(): Store {
  const root = path.resolve(env.localStorageDir);
  const at = (key: string) => {
    const file = path.resolve(root, key);
    if (!file.startsWith(root + path.sep)) throw new Error('Invalid storage key');
    return file;
  };
  return {
    async put(key, body) {
      const file = at(key);
      await fs.mkdir(path.dirname(file), { recursive: true });
      // Write then rename so a concurrent reader never sees a half-written file.
      const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
      await fs.writeFile(temp, body);
      await fs.rename(temp, file).catch(async (error) => {
        await fs.rm(temp, { force: true });
        if (!(await fs.stat(file).catch(() => null))) throw error;
      });
    },
    async putFile(key, source) {
      await fs.mkdir(path.dirname(at(key)), { recursive: true });
      await fs.copyFile(source, at(key));
    },
    get: (key) => fs.readFile(at(key)),
    async stream(key, range) {
      return Readable.toWeb(createReadStream(at(key), range)) as ReadableStream;
    },
    exists: (key) => fs.stat(at(key)).then(() => true, () => false),
    remove: (key) => fs.rm(at(key), { force: true }),
  };
}

function s3Store(): Store {
  const { bucket, region, prefix } = env.s3;
  const client = new S3Client({ region });
  const at = (key: string) => ({ Bucket: bucket, Key: prefix + key });
  const upload = (key: string, Body: Buffer | Readable, ContentType: string) =>
    new Upload({ client, params: { ...at(key), Body, ContentType, ServerSideEncryption: 'AES256' } }).done();
  return {
    async put(key, body, mime) {
      await upload(key, body, mime);
    },
    async putFile(key, file, mime) {
      await upload(key, createReadStream(file), mime);
    },
    async get(key) {
      const object = await client.send(new GetObjectCommand(at(key)));
      return Buffer.from(await object.Body!.transformToByteArray());
    },
    async stream(key, range) {
      const object = await client.send(
        new GetObjectCommand({ ...at(key), Range: range ? `bytes=${range.start}-${range.end}` : undefined }),
      );
      return object.Body!.transformToWebStream() as ReadableStream;
    },
    async exists(key) {
      try {
        await client.send(new HeadObjectCommand(at(key)));
        return true;
      } catch (error) {
        if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return false;
        throw error;
      }
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand(at(key)));
    },
  };
}

let cached: Store | undefined;
export const store = () => (cached ??= env.storageDriver === 's3' ? s3Store() : localStore());

export const sha256 = (body: Buffer | string) => createHash('sha256').update(body).digest('hex');

type NewAsset = { kind: string; body: Buffer; mime: string; ext: string; filename?: string; width?: number; height?: number };

/**
 * Content-addressed save: identical bytes share one immutable object, and different
 * bytes can never overwrite it. This is what lets an approved revision stay exact.
 */
export async function saveAsset(asset: NewAsset, client: Db = db) {
  const hash = sha256(asset.body);
  const key = `${asset.kind.toLowerCase()}/${hash}.${asset.ext}`;
  const existing = await client.asset.findUnique({ where: { key } });
  if (existing) return existing;
  await store().put(key, asset.body, asset.mime);
  // ON CONFLICT DO NOTHING: two workers may freeze identical artwork at the same moment.
  await client.asset.createMany({
    skipDuplicates: true,
    data: [{
      kind: asset.kind, key, mime: asset.mime, size: asset.body.length, sha256: hash,
      filename: asset.filename, width: asset.width, height: asset.height,
    }],
  });
  return client.asset.findUniqueOrThrow({ where: { key } });
}

export async function readAsset(id: string) {
  const asset = await db.asset.findUniqueOrThrow({ where: { id } });
  return { asset, body: await store().get(asset.key) };
}
