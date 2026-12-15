'use client';
import { Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { decideRequest, saveTeamAction } from '@/app/actions/admin';
import { Field } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

export function TeamEditor({ team, departments }: { team?: { id: string; name: string; departmentName: string; archived: boolean }; departments: string[] }) {
  const blank = { name: '', departmentName: '', archived: false };
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(team ?? blank);
  const id = useId();
  const { act, pending } = useAction();
  return (
    <>
      <button type="button" className={`btn ${team ? 'btn-quiet btn-sm' : 'btn-primary'}`} onClick={() => { setForm(team ?? blank); setOpen(true); }}>{team ? 'Edit team' : <><Plus className="size-4" aria-hidden />Add team</>}</button>
      <Dialog open={open} onClose={() => setOpen(false)} title={team ? `Edit ${team.name}` : 'Add team'} footer={<><button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>Cancel</button><button form={id} className="btn btn-primary" disabled={pending}>Save team</button></>}>
        <form id={id} className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act(() => saveTeamAction({ id: team?.id, ...form }), { success: 'Team saved.' })) setOpen(false); }}>
          <Field label="Team name">{(p) => <input {...p} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="Sakshi Team" />}</Field>
          <Field label="Department" hint={team ? 'Moving the team moves its members too.' : undefined}>{(p) => <><input {...p} className="input" list={`${id}-d`} value={form.departmentName} onChange={(e) => setForm({ ...form, departmentName: e.target.value })} required /><datalist id={`${id}-d`}>{departments.map((d) => <option key={d} value={d} />)}</datalist></>}</Field>
          {team && <label className="flex items-center gap-3"><input type="checkbox" className="check" checked={form.archived} onChange={(e) => setForm({ ...form, archived: e.target.checked })} />Archive this team</label>}
        </form>
      </Dialog>
    </>
  );
}

export function TeamRequestActions({ id, name, department, departments, teams }: { id: string; name: string; department: string; departments: string[]; teams: { id: string; name: string; department: string }[] }) {
  const [open, setOpen] = useState(false);
  const [teamId, setTeam] = useState(teams.find((t) => t.name.toLowerCase() === name.toLowerCase())?.id ?? '');
  const [dept, setDept] = useState(department);
  const list = useId();
  const { act, pending } = useAction();
  return (
    <div className="flex gap-2">
      <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={() => act(() => decideRequest(id, { approve: false }), { success: 'Request declined. Their current team is unchanged.' })}>Decline</button>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>Approve…</button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Approve team request" footer={<><button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={pending} onClick={async () => { if (await act(() => decideRequest(id, { approve: true, teamId: teamId || undefined, departmentName: dept }), { success: 'Team approved.' })) setOpen(false); }}>Approve</button></>}>
        <div className="space-y-4">
          <Field label="Add them to">{(p) => <select {...p} className="input" value={teamId} onChange={(e) => setTeam(e.target.value)}><option value="">New team: {name}</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.department})</option>)}</select>}</Field>
          {!teamId && !department && <Field label="Department for the new team">{(p) => <><input {...p} className="input" list={list} value={dept} onChange={(e) => setDept(e.target.value)} /><datalist id={list}>{departments.map((d) => <option key={d} value={d} />)}</datalist></>}</Field>}
        </div>
      </Dialog>
    </div>
  );
}
