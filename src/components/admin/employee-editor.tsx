'use client';
import { Pencil, UserPlus } from 'lucide-react';
import { useId, useState } from 'react';
import { getEmployeeImpact, saveEmployee } from '@/app/actions/admin';
import { Field, Notice } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';

type Person = { employeeCode: string; fullName: string; email: string; departmentName: string; teamName: string; active: boolean };
const BLANK: Person = { employeeCode: '', fullName: '', email: '', departmentName: '', teamName: '', active: true };

export function EmployeeEditor({ employee, departments, teams, labelled }: { employee?: Person & { id: string }; departments: string[]; teams: { name: string; department: string }[]; labelled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Person>(BLANK);
  const [impact, setImpact] = useState<string[]>([]);
  const uid = useId();
  const { act, pending } = useAction();
  const show = async () => {
    setForm(employee ? { employeeCode: employee.employeeCode, fullName: employee.fullName, email: employee.email, departmentName: employee.departmentName, teamName: employee.teamName, active: employee.active } : BLANK);
    setImpact([]);
    setOpen(true);
    if (employee) {
      const result = await getEmployeeImpact(employee.id).catch(() => null);
      if (result?.ok) setImpact(result.data);
    }
  };
  const text = (key: 'employeeCode' | 'fullName' | 'email' | 'departmentName' | 'teamName') => ({ className: 'input', value: form[key], onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })) });
  return (
    <>
      {employee && !labelled
        ? <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={show} aria-label={`Edit ${employee.fullName}`}><Pencil className="size-4" aria-hidden /></button>
        : <button type="button" className="btn btn-quiet" onClick={show}>{employee ? <Pencil className="size-4" aria-hidden /> : <UserPlus className="size-4" aria-hidden />}{employee ? 'Edit details' : 'Add employee'}</button>}
      <Dialog open={open} onClose={() => setOpen(false)} title={employee ? `Edit ${employee.fullName}` : 'Add employee'} footer={
        <><button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>Cancel</button><button form={`${uid}-form`} className="btn btn-primary" disabled={pending}>{pending ? 'Saving…' : 'Save employee'}</button></>
      }>
        <form id={`${uid}-form`} className="grid gap-4 text-left sm:grid-cols-2" onSubmit={async (e) => {
          e.preventDefault();
          if (await act(() => saveEmployee(employee?.id ?? null, form), { success: 'Employee saved.' })) setOpen(false);
        }}>
          {impact.length > 0 && <div className="sm:col-span-2"><Notice title="What this affects">{impact.map((t) => <p key={t}>{t}</p>)}</Notice></div>}
          <Field label="Full name">{(p) => <input {...p} {...text('fullName')} required />}</Field>
          <Field label="Employee ID">{(p) => <input {...p} {...text('employeeCode')} />}</Field>
          <Field label="Company email" className="sm:col-span-2">{(p) => <input {...p} {...text('email')} type="email" required />}</Field>
          <Field label="Department">{(p) => <><input {...p} {...text('departmentName')} list={`${uid}-d`} required /><datalist id={`${uid}-d`}>{departments.map((d) => <option key={d} value={d} />)}</datalist></>}</Field>
          <Field label="Team (optional)">{(p) => <><input {...p} {...text('teamName')} list={`${uid}-t`} /><datalist id={`${uid}-t`}>{teams.filter((t) => !form.departmentName || t.department === form.departmentName).map((t) => <option key={t.department + t.name} value={t.name} />)}</datalist></>}</Field>
          <label className="flex items-start gap-3 sm:col-span-2"><input type="checkbox" className="check mt-0.5" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} /><span>Active<span className="hint block">Inactive people are signed out and cannot sign in. Their history is kept.</span></span></label>
        </form>
      </Dialog>
    </>
  );
}
