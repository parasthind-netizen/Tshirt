'use client';
import { Upload } from 'lucide-react';
import { useState } from 'react';
import { commitRoster, previewRoster } from '@/app/actions/admin';
import { FileInput } from '@/components/admin/file-input';
import { Field, Pill } from '@/components/ui/bits';
import { Dialog } from '@/components/ui/dialog';
import { useAction } from '@/components/ui/use-action';
import type { PreviewRow } from '@/server/roster';

const KIND = { new: ['ok', 'New'], update: ['accent', 'Update'], unchanged: ['neutral', 'No change'], error: ['bad', 'Skipped'] } as const;

export function RosterImport() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const { act, pending } = useAction();
  const count = (k: PreviewRow['kind']) => rows?.filter((r) => r.kind === k).length ?? 0;
  const usable = count('new') + count('update');
  const people = `${usable} ${usable === 1 ? 'person' : 'people'}`;
  const close = () => { setOpen(false); setRows(null); };
  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}><Upload className="size-4" aria-hidden />Import roster</button>
      <Dialog open={open} onClose={close} title="Import roster" wide footer={rows && (
        <><button type="button" className="btn btn-quiet" onClick={() => setRows(null)}>Choose another file</button>
          <button type="button" className="btn btn-primary" disabled={pending || !usable} onClick={async () => {
            if (await act(() => commitRoster(rows.filter((r) => r.kind !== 'error').map(({ line, data }) => ({ line, data }))), { success: `Imported ${people}.` })) close();
          }}>{pending ? 'Importing…' : `Import ${people}`}</button></>
      )}>
        {!rows ? (
          <div className="space-y-5">
            <Field label="CSV or Excel file" hint="People are matched by company email. Re-importing updates them and keeps their event history.">
              {(p) => <FileInput {...p} accept=".csv,.xlsx" disabled={pending} onFile={async (form) => { const r = await act(() => previewRoster(form), { refresh: false }); if (r) setRows(r.data); }} />}
            </Field>
            <p>Start from a template: <a className="link" href="/api/admin/roster/template.xlsx" download>Excel</a> or <a className="link" href="/api/admin/roster/template.csv" download>CSV</a>.</p>
          </div>
        ) : (
          <>
            <p className="mb-4">{count('new')} new, {count('update')} to update, {count('unchanged')} unchanged, <span className={count('error') ? 'text-bad' : ''}>{count('error')} with errors that will be skipped</span>.</p>
            <div className="table-wrap max-h-[50dvh] overflow-y-auto rounded-xl border border-line">
              <table className="table">
                <thead><tr><th>Row</th><th>Result</th><th>Employee</th><th>Department and team</th><th>Details</th></tr></thead>
                <tbody>{[...rows].sort((a, b) => Number(b.kind === 'error') - Number(a.kind === 'error') || a.line - b.line).slice(0, 300).map((r) => (
                  <tr key={r.line}>
                    <td className="tabular">{r.line}</td><td><Pill tone={KIND[r.kind][0]}>{KIND[r.kind][1]}</Pill></td>
                    <td>{r.data.fullName || 'No name'}<span className="block text-[0.875rem] text-muted">{r.data.email}</span></td><td>{r.data.department}{r.data.team && `, ${r.data.team}`}</td>
                    <td className={r.errors.length ? 'text-bad' : 'text-muted'}>{(r.errors.length ? r.errors : r.changes).join('. ')}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            {rows.length > 300 && <p className="hint mt-3">Showing the first 300 rows, errors first.</p>}
          </>
        )}
      </Dialog>
    </>
  );
}
