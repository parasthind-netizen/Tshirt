import { once } from 'node:events';
import { createWriteStream, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strToU8, Zip, ZipPassThrough } from 'fflate';
import { isPhoto, OWN_SLOT, WORDS_SLOT } from '@/lib/design-spec';
import type { Settings } from '@/lib/settings-schema';
import { log, SYSTEM, type Actor } from './activity';
import { composeMockup } from './art/mockup';
import { raster } from './art/render';
import { asJson, db } from './db';
import { AppError } from './errors';
import { toCsv } from './roster';
import { getSetting } from './settings';
import { readAsset, sha256, store } from './storage';

export const revisionRef = (reference: string, number: number) => `${reference}-R${number}`;

/** Orders that still need to reach the vendor in their current form. */
export async function readyOrders() {
  const orders = await db.shirtOrder.findMany({
    where: { status: 'SUBMITTED', employee: { designSet: { selectionReopened: false } } },
    include: { revisions: { orderBy: { number: 'desc' }, include: { exports: { include: { batch: true } } } } }, orderBy: { number: 'asc' },
  });
  return orders.filter((o) => !o.revisions[0].exports.some((e) => e.batch.status === 'QUEUED' || e.batch.status === 'BUILDING'));
}

/** Pins exact order revisions into a batch. The worker then builds the files in the background. */
export async function requestExport(actor: Actor, orderIds?: string[]) {
  const print = await getSetting('print');
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('vendor-export'))`;
    const ids = orderIds ?? (await readyOrders()).map((o) => o.id);
    const orders = await tx.shirtOrder.findMany({
      where: { id: { in: ids } }, include: { employee: { include: { designSet: true } }, revisions: { orderBy: { number: 'desc' }, include: { exports: { where: { batch: { status: { not: 'FAILED' } } } } } } }, orderBy: { number: 'asc' },
    });
    if (!orders.length) throw new AppError('No orders are ready to export.');
    const waiting = orders.filter((o) => o.employee.designSet?.selectionReopened);
    if (waiting.length) throw new AppError(`${waiting.map((o) => o.reference).join(', ')} ${waiting.length === 1 ? 'is' : 'are'} reopened. Wait for the employee to resubmit, or close the reopened selection.`);
    const batch = await tx.exportBatch.create({
      data: {
        printSpec: asJson(print), createdByName: actor.name, createdById: actor.id,
        items: {
          create: orders.map((o) => {
            const [current, ...older] = o.revisions;
            const replaced = older.find((r) => r.exports.length);
            return { orderRevisionId: current.id, replaces: replaced ? revisionRef(o.reference, replaced.number) : null };
          }),
        },
      },
    });
    await log(tx, actor, { action: 'export.requested', summary: `Started vendor export ${batch.number} with ${orders.length} order${orders.length === 1 ? '' : 's'}`, entity: ['ExportBatch', batch.id], after: { orders: orders.map((o) => revisionRef(o.reference, o.currentRevision)) } });
    return batch;
  });
}

const TRY_AGAIN = 'The files could not be created. Check the worker log, then export again.';
const INTERRUPTED = 'Interrupted by a restart. Building it again.';
/**
 * For the start of the worker, which is the only one that builds. What it was building when it stopped is built again, but only
 * once: if building is what stopped it, it must not keep the worker from its other duties.
 */
export async function requeueExports() {
  await db.exportBatch.updateMany({ where: { status: 'BUILDING', error: INTERRUPTED }, data: { status: 'FAILED', error: TRY_AGAIN } });
  await db.exportBatch.updateMany({ where: { status: 'BUILDING' }, data: { status: 'QUEUED', error: INTERRUPTED } });
}

export async function buildNextExport() {
  const next = await db.exportBatch.findFirst({ where: { status: 'QUEUED' }, orderBy: { number: 'asc' } });
  if (!next) return false;
  const claimed = await db.exportBatch.updateMany({ where: { id: next.id, status: 'QUEUED' }, data: { status: 'BUILDING', startedAt: new Date() } });
  if (!claimed.count) return false;
  try {
    await build(next.id);
  } catch (error) {
    console.error('Export failed', error);
    await db.exportBatch.update({ where: { id: next.id }, data: { status: 'FAILED', error: TRY_AGAIN } });
    await log(db, SYSTEM, { action: 'export.failed', summary: `Vendor export ${next.number} failed`, entity: ['ExportBatch', next.id] });
  }
  return true;
}

async function build(batchId: string) {
  const batch = await db.exportBatch.findUniqueOrThrow({
    where: { id: batchId }, include: { items: { include: { orderRevision: { include: { order: true, designRevision: { include: { design: true } } } } } } },
  });
  const print = batch.printSpec as Settings['print'];
  const items = batch.items.sort((a, b) => a.orderRevision.order.number - b.orderRevision.order.number);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'techsara-export-'));
  const file = path.join(dir, 'export.zip');
  try {
    const sink = createWriteStream(file);
    let failed: Error | null = null;
    const zip = new Zip((error, chunk, final) => {
      if (error) failed = error;
      else sink.write(chunk);
      if (final) sink.end();
    });
    const add = async (name: string, body: Uint8Array) => {
      const entry = new ZipPassThrough(name);
      zip.add(entry);
      entry.push(body, true);
      if (failed) throw failed;
      if (sink.writableNeedDrain) await once(sink, 'drain');
    };
    const rows: unknown[][] = [['Order reference', 'Order revision', 'Replaces', 'Artwork revision', 'Shirt type', 'Shirt colour', 'Colour hex', 'Size', 'Quantity', 'Front print file', 'Back print file', 'Front mockup', 'Back mockup', 'Front SHA-256', 'Back SHA-256']];
    for (const { orderRevision: r, replaces } of items) {
      const ref = revisionRef(r.order.reference, r.number);
      const art = r.designRevision;
      const dark = r.tone === 'DARK';
      const front = (await readAsset(dark ? art.frontDarkId : art.frontLightId)).body;
      const back = (await readAsset(dark ? art.backDarkId : art.backLightId)).body;
      const files = { front: `print/${ref}_front.png`, back: `print/${ref}_back.png`, frontMock: `mockups/${ref}_front.jpg`, backMock: `mockups/${ref}_back.jpg` };
      const toPrint = (svg: Buffer, w: number, h: number) => raster(svg, Math.round(w * print.dpi), Math.round(h * print.dpi)).withMetadata({ density: print.dpi }).png({ compressionLevel: 4 }).toBuffer();
      const frontPng = await toPrint(front, print.frontWidthIn, print.frontHeightIn);
      const backPng = await toPrint(back, print.backWidthIn, print.backHeightIn);
      await add(files.front, frontPng);
      await add(files.back, backPng);
      for (const [svg, side, name] of [[front, 'front', files.frontMock], [back, 'back', files.backMock]] as const) {
        await add(name, await (await composeMockup(svg, side, r.colourHex, 1.5)).flatten({ background: '#eef2f6' }).jpeg({ quality: 88 }).toBuffer());
      }
      rows.push([r.order.reference, r.number, replaces ?? '', `${isPhoto(art.design.slot) ? 'PHOTO' : art.design.slot === WORDS_SLOT ? 'WORDS' : art.design.slot === OWN_SLOT ? 'OWN' : `D${art.design.slot}`}-r${art.number}`, r.shirtType, r.colourName, r.colourHex, r.size, r.quantity, files.front, files.back, files.frontMock, files.backMock, sha256(frontPng), sha256(backPng)]);
    }
    await add('orders.csv', strToU8(toCsv(rows)));
    await add('README.txt', strToU8([
      `${(await getSetting('event')).companyName}: vendor export ${batch.number}`, '',
      `Front print area: ${print.frontWidthIn} x ${print.frontHeightIn} in at ${print.dpi} DPI`, `Back print area: ${print.backWidthIn} x ${print.backHeightIn} in at ${print.dpi} DPI`,
      'Print files are full print-area PNGs with a transparent background. Do not crop or resize them.',
      'Colour space: sRGB. Transparent areas show the shirt and must not be printed white.',
      'If "Replaces" is filled in, discard that earlier order revision and print this one instead.', '',
    ].join('\r\n')));
    const closed = once(sink, 'close');
    zip.end();
    await closed;
    if (failed) throw failed;
    const size = (await fs.stat(file)).size;
    const key = `exports/vendor-export-${batch.number}-${batch.id}.zip`;
    await store().putFile(key, file, 'application/zip');
    await db.$transaction(async (tx) => {
      const asset = await tx.asset.upsert({ where: { key }, update: { size }, create: { kind: 'EXPORT', key, mime: 'application/zip', size, sha256: '', filename: `techsara-vendor-export-${batch.number}.zip` } });
      await tx.exportBatch.update({ where: { id: batch.id }, data: { status: 'READY', assetId: asset.id, readyAt: new Date(), error: null } });
      const actor: Actor = { id: batch.createdById, name: batch.createdByName };
      for (const { orderRevision: r, replaces } of items) {
        const ref = revisionRef(r.order.reference, r.number);
        // Someone may have changed their shirt while files were being built: then only the old version went out.
        const still = await tx.shirtOrder.updateMany({ where: { id: r.orderId, currentRevision: r.number, status: 'SUBMITTED' }, data: { status: 'EXPORTED', needsRevisedExport: false } });
        if (!still.count) await tx.shirtOrder.updateMany({ where: { id: r.orderId, currentRevision: { gt: r.number } }, data: { needsRevisedExport: true } });
        await log(tx, actor, { action: 'order.exported', summary: `${ref} exported to the vendor${replaces ? `, replacing ${replaces}` : ''} (export ${batch.number})`, employeeId: r.order.employeeId, entity: ['ExportBatch', batch.id], after: { orderRevision: ref, replaces } });
      }
    });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
