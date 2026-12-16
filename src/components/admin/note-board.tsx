import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { RawNotes } from '@/components/admin/raw-feedback';
import { Empty, Notice, PageHead, Pill } from '@/components/ui/bits';
import { formatWhen } from '@/lib/dates';
import { nameList } from '@/server/chain-start';
import { allTeams, noteRules, type Count } from '@/server/notes';

const Progress = ({ of, n }: { of: number; n: number }) => (
  <span className="flex items-center gap-2.5"><span className="flex gap-1" aria-hidden>{Array.from({ length: of }, (_, i) => <span key={i} className={`h-2 w-4 rounded-full ${i < n ? 'bg-accent' : 'bg-[color-mix(in_srgb,var(--accent)_20%,transparent)]'}`} />)}</span><span className="tabular">{n} of {of}</span></span>
);

function shirt({ person, ready }: Count) {
  if (person.order) return <Pill tone="ok">Chosen</Pill>;
  if (person.designSet?.status === 'RELEASED') return <Pill tone="accent">Designs sent</Pill>;
  if (person.designSet) return <Pill tone="warn">In review</Pill>;
  return ready ? <Pill tone="accent">Being made</Pill> : <span className="text-muted">Not yet</span>;
}

/** Where every team stands when everybody picks their own teammates. Says how much was written, never what. */
export async function NoteBoard({ canRead }: { canRead: boolean }) {
  const rules = await noteRules();
  const all = (await allTeams(rules)).map(({ team, counts }) => ({ team, counts, done: counts.filter((c) => c.person.designSet).length, missing: counts.filter((c) => !c.person.registeredAt).map((c) => c.person.fullName) }));
  const teams = all.filter((t) => t.counts.length > 1).sort((a, b) => Number(a.done === a.counts.length) - Number(b.done === b.counts.length));
  const alone = all.filter((t) => t.counts.length < 2);
  const people = teams.flatMap((t) => t.counts);
  const stats: [string, number][] = [['Finished writing', people.filter((c) => !c.toWrite).length], ['Have heard enough', people.filter((c) => c.readable || !c.toHear).length], ['Have their designs', people.filter((c) => c.person.designSet).length]];
  return (
    <>
      <PageHead title="Feedback" actions={<Link className="btn btn-quiet" href="/admin/settings#method">Change the method</Link>}>Everyone picks teammates and writes to at least {rules.minimum}. A T-shirt is made once someone has written to {rules.minimum} and heard from {rules.minimum}.</PageHead>
      {rules.when !== 'during' && <div className="mb-6"><Notice><p>{rules.when === 'before' ? `Nobody can write before the event starts, ${formatWhen(rules.startsAt, rules.timezone)}.` : 'The event has ended, so nobody can write any more. You can change the dates under Event Settings.'}</p></Notice></div>}
      {rules.over ? <div className="mb-6"><Notice tone="accent"><p>The date you set has passed, so one piece of feedback is enough for a T-shirt now.</p></Notice></div> : rules.finishBy && <p className="mb-6 text-muted">From {formatWhen(rules.finishBy, rules.timezone)} on, one piece of feedback is enough for a T-shirt.</p>}
      {people.length > 0 && (
        <ul className="glass mb-7 grid divide-line max-sm:divide-y sm:grid-cols-3 sm:divide-x">
          {stats.map(([label, n]) => <li key={label} className="p-5"><span className="block text-[0.925rem] text-muted">{label}</span><span className="tabular mt-1 block font-display text-3xl font-bold">{n} <span className="text-lg text-muted">of {people.length}</span></span></li>)}
        </ul>
      )}
      {teams.length ? (
        <div className="space-y-4">
          {teams.map(({ team, counts, done, missing }) => (
            <details key={team.id} className="glass group" open={teams.length <= 3 || undefined}>
              <summary className="flex list-none flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0"><span className="text-[1.1rem] font-bold">{team.name}</span> <span className="text-[0.9rem] text-muted">{team.department.name}, {counts.length} members</span>{missing.length > 0 && <span className="block text-[0.9rem] text-muted">{nameList(missing)} {missing.length === 1 ? 'has' : 'have'} not registered yet</span>}</span>
                <span className="flex items-center gap-4"><Pill tone={done === counts.length ? 'ok' : 'accent'}>{done} of {counts.length} have designs</Pill><ChevronDown className="size-5 text-muted transition-transform group-open:rotate-180" aria-hidden /></span>
              </summary>
              <div className="table-wrap border-t border-line">
                <table className="table">
                  <thead><tr><th>Person</th><th>Has written</th><th>Has heard from</th><th>T-shirt</th><th><span className="sr-only">Feedback</span></th></tr></thead>
                  <tbody>
                    {counts.map((c) => (
                      <tr key={c.person.id}>
                        <td><Link className="font-medium hover:underline" href={`/admin/employees/${c.person.id}`}>{c.person.fullName}</Link>{!c.person.registeredAt && <span className="block text-[0.875rem] text-warn">Not registered</span>}</td>
                        <td><Progress of={Math.max(c.need, c.wrote.length)} n={c.wrote.length} /></td>
                        <td><Progress of={Math.max(c.need, c.heard.length)} n={c.heard.length} /></td>
                        <td>{shirt(c)}</td>
                        <td className="text-right">{canRead && c.heard.length > 0 && <RawNotes employeeId={c.person.id} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </div>
      ) : <div className="glass"><Empty title="No teams yet">People can write to each other once a team has at least two members.</Empty></div>}
      {alone.length > 0 && <p className="hint mt-5">{nameList(alone.map((t) => t.team.name))} {alone.length === 1 ? 'has' : 'have'} only one member, so there is nobody to write to.</p>}
    </>
  );
}
