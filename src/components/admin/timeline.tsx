import Link from 'next/link';
import { formatWhen } from '@/lib/dates';

export type Entry = { id: bigint; at: Date; actorName: string; action: string; summary: string; before: unknown; after: unknown; employee?: { id: string; fullName: string } | null };

const label = (key: string) => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.]/g, ' ').toLowerCase();
function show(value: unknown, tz: string): string {
  if (value === null || value === undefined || value === '') return 'none';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (Array.isArray(value)) return value.map((v) => show(v, tz)).join(', ') || 'none';
  if (typeof value === 'object') return Object.entries(value).map(([k, v]) => `${label(k)} ${show(v, tz)}`).join(', ');
  const text = String(value);
  return /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(text) ? formatWhen(text, tz) : text;
}

const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Open nested records one level at a time until only the values that differ are left. */
function narrow(b: Record<string, unknown>, a: Record<string, unknown>): [Record<string, unknown>, Record<string, unknown>] {
  for (;;) {
    const key = Object.keys(b).find((k) => plain(b[k]) && plain(a[k]));
    if (!key) return [b, a];
    const open = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => (k === key ? Object.entries(v as object).map(([n, x]) => [`${key} ${n}`, x]) : [[k, v]])));
    [b, a] = [open(b), open(a)];
  }
}

function Changes({ before, after, tz }: { before: unknown; after: unknown; tz: string }) {
  const [b, a] = narrow((before ?? {}) as Record<string, unknown>, (after ?? {}) as Record<string, unknown>);
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]));
  if (!keys.length) return null;
  return (
    <dl className="mt-1.5 space-y-0.5 text-[0.875rem]">
      {keys.map((k) => (
        <div key={k} className="flex flex-wrap gap-x-2">
          <dt className="text-muted">{label(k)}:</dt>
          <dd className="min-w-0 break-words">{k in b && <><s className="text-muted decoration-muted/60">{show(b[k], tz)}</s>{k in a && ' → '}</>}{k in a && show(a[k], tz)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Timeline({ entries, tz, withPerson }: { entries: Entry[]; tz: string; withPerson?: boolean }) {
  if (!entries.length) return <p className="px-5 py-8 text-center text-muted">No activity yet.</p>;
  return (
    <ol className="divide-y divide-line">
      {entries.map((e) => (
        <li key={String(e.id)} className="grid gap-x-5 gap-y-1 px-5 py-3.5 sm:grid-cols-[11.5rem_minmax(0,1fr)]" data-action={e.action}>
          <time className="tabular pt-0.5 text-[0.875rem] text-muted" dateTime={e.at.toISOString()}>{formatWhen(e.at, tz, false)}</time>
          <div className="min-w-0">
            <p>{e.summary}</p>
            <p className="text-[0.875rem] text-muted">By {e.actorName}{withPerson && e.employee && <> · <Link className="link" href={`/admin/employees/${e.employee.id}`}>{e.employee.fullName}</Link></>}</p>
            <Changes before={e.before} after={e.after} tz={tz} />
          </div>
        </li>
      ))}
    </ol>
  );
}
