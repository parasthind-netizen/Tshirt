'use client';
import { Ban, CircleCheck, RotateCcw, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { getResetImpact, resetPeople, setPeopleActive } from '@/app/actions/admin';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

type Person = { id: string; name: string; active: boolean };
type Mode = 'reenroll' | 'delete' | 'disable';

const COPY = {
  reenroll: { title: 'Re-enroll', button: 'Re-enroll', done: 're-enrolled. They need to register again.' },
  delete: { title: 'Delete', button: 'Delete permanently', done: 'deleted.' },
  disable: { title: 'Disable account for', button: 'Disable account', done: 'disabled.' },
} as const;

export function PeopleActions({ people, onDone, afterDelete }: { people: Person[]; onDone?: () => void; afterDelete?: string }) {
  const [ask, setAsk] = useState<{ mode: Mode; notes: string[] } | null>(null);
  const { act, pending } = useAction();
  const router = useRouter();
  const ids = people.map((p) => p.id);
  const who = people.length === 1 ? people[0].name : `${people.length} people`;
  const on = people.filter((p) => p.active).length;

  const open = async (mode: Mode) => {
    if (mode === 'disable') {
      return setAsk({ mode, notes: [`${who} will be signed out and cannot sign in until you enable the account again.`, 'Their feedback, designs and order are kept.', 'If a feedback chain is waiting for them, it goes on waiting. You can change its order under Feedback Chains.'] });
    }
    const r = await act(() => getResetImpact(ids, mode), { refresh: false });
    if (r) setAsk({ mode, notes: r.data });
  };
  const confirm = async () => {
    if (!ask) return;
    const { mode } = ask;
    const done = await act<unknown>(() => (mode === 'disable' ? setPeopleActive(ids, false) : resetPeople(ids, mode)), { success: `${who} ${COPY[mode].done}`, refresh: !(mode === 'delete' && afterDelete) });
    if (!done) return;
    setAsk(null);
    onDone?.();
    if (mode === 'delete' && afterDelete) router.push(afterDelete);
  };
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Account actions">
        <button type="button" className="btn btn-quiet btn-sm" disabled={pending || !people.length} onClick={() => void open('reenroll')}><RotateCcw className="size-4" aria-hidden />Re-enroll</button>
        {(on > 0 || !people.length) && <button type="button" className="btn btn-quiet btn-sm" disabled={pending || !people.length} onClick={() => void open('disable')}><Ban className="size-4" aria-hidden />Disable account</button>}
        {on < people.length && <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={async () => { if (await act(() => setPeopleActive(ids, true), { success: `${who} can sign in again.` })) onDone?.(); }}><CircleCheck className="size-4" aria-hidden />Enable account</button>}
        <button type="button" className="btn btn-danger btn-sm" disabled={pending || !people.length} onClick={() => void open('delete')}><Trash2 className="size-4" aria-hidden />Delete</button>
      </div>
      <Dialog open={!!ask} onClose={() => setAsk(null)} title={ask ? `${COPY[ask.mode].title} ${who}?` : ''} footer={ask && (
        <><button type="button" className="btn btn-quiet" onClick={() => setAsk(null)}>Cancel</button><button type="button" className={`btn ${ask.mode === 'disable' ? 'btn-primary' : 'btn-danger'}`} disabled={pending} onClick={() => void confirm()}>{pending ? 'Working…' : COPY[ask.mode].button}</button></>
      )}>
        {people.length > 1 && <p className="mb-4 text-muted">{people.slice(0, 12).map((p) => p.name).join(', ')}{people.length > 12 && ` and ${people.length - 12} more`}</p>}
        <ul className="list-disc space-y-2 pl-5">{ask?.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        {ask?.mode !== 'disable' && <p className="mt-4 font-semibold text-warn">This cannot be undone.</p>}
      </Dialog>
    </>
  );
}

// ── Choosing several people in a list ──

const Picked = createContext<{ picked: Set<string>; toggle: (id: string) => void; all: () => void; everyone: boolean }>({ picked: new Set(), toggle: () => {}, all: () => {}, everyone: false });

export function PeoplePicker({ people, children }: { people: Person[]; children: ReactNode }) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  // Only what is on screen counts, so a filter change can never act on someone out of sight.
  const chosen = people.filter((p) => ids.has(p.id));
  const picked = new Set(chosen.map((p) => p.id));
  const everyone = people.length > 0 && chosen.length === people.length;
  return (
    <Picked.Provider value={{ picked, everyone, all: () => setIds(everyone ? new Set() : new Set(people.map((p) => p.id))), toggle: (id) => setIds((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }) }}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-line p-4">
        <p className="text-[0.95rem] font-semibold">{chosen.length ? `${chosen.length} selected` : 'Tick people to manage their accounts'}</p>
        <PeopleActions people={chosen} onDone={() => setIds(new Set())} />
      </div>
      {children}
    </Picked.Provider>
  );
}

export function PickOne({ id, name }: { id: string; name: string }) {
  const { picked, toggle } = useContext(Picked);
  return <input type="checkbox" className="check" aria-label={`Select ${name}`} checked={picked.has(id)} onChange={() => toggle(id)} />;
}

export function PickAll() {
  const { all, everyone } = useContext(Picked);
  return <input type="checkbox" className="check" aria-label="Select everyone on this page" checked={everyone} onChange={all} />;
}
