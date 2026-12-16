import { cache } from 'react';
import { settingsSchemas, type SettingKey, type Settings } from '@/lib/settings-schema';
import { diff, log, type Actor } from './activity';
import { asJson, db, type Db } from './db';

async function readSetting(key: SettingKey, client: Db) {
  const row = await client.setting.findUnique({ where: { key } });
  return settingsSchemas[key].parse(row?.value ?? {});
}
/** While one page is drawn, each setting is read once. Everywhere else this reads every time. */
const onPage = cache((key: SettingKey) => readSetting(key, db));

export async function getSetting<K extends SettingKey>(key: K, client: Db = db): Promise<Settings[K]> {
  return (await (client === db ? onPage(key) : readSetting(key, client))) as Settings[K];
}

const LABELS: Record<SettingKey, string> = {
  event: 'event details', feedback: 'feedback rules', branding: 'logo settings',
  music: 'background music', print: 'print specification', designDefaults: 'default T-shirt designs', shirtChoice: 'what employees can change', release: 'how designs are released', chains: 'how feedback chains start', method: 'how feedback is given', ai: 'Claude AI', smtp: 'email server',
};

export async function updateSetting<K extends SettingKey>(actor: Actor, key: K, patch: Partial<Settings[K]>): Promise<Settings[K]> {
  return db.$transaction(async (tx) => {
    // Serialise edits to one setting so two admins cannot silently drop each other's fields.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'setting:' + key}))`;
    const before = await getSetting(key, tx);
    const after = settingsSchemas[key].parse({ ...before, ...patch }) as Settings[K];
    await tx.setting.upsert({ where: { key }, update: { value: asJson(after) }, create: { key, value: asJson(after) } });
    const change = diff(before as Record<string, unknown>, after as Record<string, unknown>);
    if (change.changed) {
      for (const side of [change.before, change.after]) {
        for (const secret of ['passwordEnc', 'keyEnc']) if (secret in side) side[secret] = side[secret] ? '(credential saved)' : '(no credential)';
      }
      await log(tx, actor, {
        action: `settings.${key}`, summary: `Updated ${LABELS[key]}`, entity: ['Setting', key],
        before: change.before, after: change.after,
      });
    }
    return after;
  });
}
