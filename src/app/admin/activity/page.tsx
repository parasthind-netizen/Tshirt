import type { Metadata } from 'next';
import Link from 'next/link';
import { Timeline } from '@/components/admin/timeline';
import { PageHead } from '@/components/ui/bits';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { requireAdmin } from '@/server/session';
import { getSetting } from '@/server/settings';

export const metadata: Metadata = { title: 'Activity' };
const PAGE = 60;
const GROUPS: Record<string, [label: string, prefixes: string[]]> = {
  people: ['Roster and teams', ['roster.', 'employee.', 'team.']], access: ['Sign-ins and access', ['auth.', 'admin.']], feedback: ['Chains and feedback', ['chain.', 'turn.', 'feedback.']],
  designs: ['Designs', ['design.']], orders: ['Orders and exports', ['order.', 'export.', 'reveal.']], email: ['Email', ['email.']], settings: ['Settings', ['settings.', 'branding.']],
};

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const raw = await searchParams;
  const one = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string) : '');
  const [q, kind, before] = [one('q').trim(), one('kind'), one('before')];
  const and: Prisma.ActivityWhereInput[] = [];
  if (Object.hasOwn(GROUPS, kind)) and.push({ OR: GROUPS[kind][1].map((p) => ({ action: { startsWith: p } })) });
  if (q) and.push({ OR: [{ summary: { contains: q, mode: 'insensitive' } }, { actorName: { contains: q, mode: 'insensitive' } }, { employee: { fullName: { contains: q, mode: 'insensitive' } } }] });
  if (/^\d{1,18}$/.test(before)) and.push({ id: { lt: BigInt(before) } });
  const [entries, { timezone }] = await Promise.all([db.activity.findMany({ where: { AND: and }, orderBy: { id: 'desc' }, take: PAGE + 1, include: { employee: { select: { id: true, fullName: true } } } }), getSetting('event')]);
  const shown = entries.slice(0, PAGE);
  return (
    <>
      <PageHead title="Activity">A permanent record of who did what, and when. Codes and credentials are never recorded.</PageHead>
      <form className="mb-5 grid gap-3 sm:grid-cols-[2fr_1fr_auto]" role="search">
        <input className="input" type="search" name="q" defaultValue={q} placeholder="Person or event" aria-label="Search activity" />
        <select className="input" name="kind" defaultValue={kind} aria-label="Type"><option value="">Everything</option>{Object.entries(GROUPS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</select>
        <button className="btn btn-quiet">Filter</button>
      </form>
      <div className="glass"><Timeline entries={shown} tz={timezone} withPerson /></div>
      {entries.length > PAGE && <p className="mt-5 text-center"><Link className="btn btn-quiet" href={`/admin/activity?${new URLSearchParams({ q, kind, before: String(shown.at(-1)!.id) })}`}>Show older activity</Link></p>}
    </>
  );
}
