import { parse } from 'csv-parse/sync';
import { strToU8, zipSync } from 'fflate';
import { z } from 'zod';
import { diff, log, type Actor } from './activity';
import { db, isUniqueViolation, type Tx } from './db';
import { getTemplate, queueEmail } from './email';
import { AppError } from './errors';
import { getSetting } from './settings';
import { employeeSnapshot, ensureDepartment, ensureTeam, nameKey } from './teams';

export const COLUMNS = ['Employee ID', 'Full Name', 'Company Email', 'Department', 'Team', 'Active'] as const;
type Column = (typeof COLUMNS)[number];
const ALIASES: Record<string, Column> = {
  'employee id': 'Employee ID', 'employee code': 'Employee ID', id: 'Employee ID', 'full name': 'Full Name', name: 'Full Name',
  'company email': 'Company Email', email: 'Company Email', department: 'Department', team: 'Team', 'team name': 'Team', active: 'Active', status: 'Active', 'active status': 'Active',
};

export type ImportRow = { employeeCode: string; fullName: string; email: string; department: string; team: string; active: boolean };
export type PreviewRow = { line: number; data: ImportRow; kind: 'new' | 'update' | 'unchanged' | 'error'; errors: string[]; changes: string[] };

// Spreadsheet apps run cells that start with these characters as formulas.
const csvCell = (value: unknown) => {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: unknown[][]) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

const SAMPLE = [
  ['TS-101', 'Asha Patel', 'asha.patel@techsarasolutions.com', 'Engineering', 'Sakshi Team', 'Yes'],
  ['TS-102', 'Rohan Mehta', 'rohan.mehta@techsarasolutions.com', 'Engineering', '', 'Yes'],
];
export const templateCsv = () => toCsv([[...COLUMNS], ...SAMPLE]);

export function templateXlsx() {
  const x = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  const rows = [[...COLUMNS], ...SAMPLE].map((r, i) => `<row r="${i + 1}">${r.map((v, c) => `<c r="${String.fromCharCode(65 + c)}${i + 1}" t="inlineStr"><is><t>${x(v)}</t></is></c>`).join('')}</row>`).join('');
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns = 'http://schemas.openxmlformats.org';
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8(`${head}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    '_rels/.rels': strToU8(`${head}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`${head}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets><sheet name="Employees" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`${head}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`${head}<worksheet xmlns="${ns}/spreadsheetml/2006/main"><cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="2" width="24" customWidth="1"/><col min="3" max="3" width="38" customWidth="1"/><col min="4" max="6" width="18" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`),
  }));
}

async function readTable(body: Buffer): Promise<string[][]> {
  if (body.length > 5 * 1024 * 1024) throw new AppError('The file is larger than 5 MB.');
  const isZip = body.subarray(0, 2).toString() === 'PK';
  try {
    if (isZip) {
      const { readSheet } = await import('read-excel-file/node');
      const rows = (await readSheet(body)) as unknown[][];
      return rows.map((r) => r.map((c) => (c == null ? '' : String(c).trim())));
    }
    return parse(body, { bom: true, relax_column_count: true, trim: true }) as string[][];
  } catch {
    throw new AppError(isZip ? 'This Excel file could not be read. Save it as .xlsx or CSV and try again.' : 'This CSV could not be read. Check for unclosed quotes, or start from the template.');
  }
}

export async function previewImport(body: Buffer): Promise<PreviewRow[]> {
  const table = await readTable(body);
  const header = (table[0] ?? []).map((h) => ALIASES[h.toLowerCase().replace(/[_\s]+/g, ' ').trim()]);
  const missing = (['Full Name', 'Company Email', 'Department'] as const).filter((c) => !header.includes(c));
  if (missing.length) throw new AppError(`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}. Start from the template to get the right headings.`);
  const rows = table.slice(1).map((cells, i) => ({ line: i + 2, cells })).filter((r) => r.cells.some((c) => c.trim()));
  if (!rows.length) throw new AppError('The file has headings but no employees.');
  if (rows.length > 5000) throw new AppError('Import at most 5,000 employees at a time.');
  return check(rows.map(({ line, cells }) => {
    const get = (c: Column) => (header.includes(c) ? (cells[header.indexOf(c)] ?? '').replace(/^'(?=[=+\-@])/, '').trim().replace(/\s+/g, ' ') : '');
    return { line, raw: { employeeCode: get('Employee ID'), fullName: get('Full Name'), email: get('Company Email').toLowerCase(), department: get('Department'), team: get('Team'), active: get('Active') } };
  }));
}

async function check(rows: { line: number; raw: Omit<ImportRow, 'active'> & { active: string | boolean } }[]): Promise<PreviewRow[]> {
  const { allowedDomains } = await getSetting('event');
  const existing = new Map((await db.employee.findMany({ include: { team: true, department: true } })).map((e) => [e.email, e]));
  const codeOwner = new Map([...existing.values()].filter((e) => e.employeeCode).map((e) => [e.employeeCode!, e.email]));
  const emails = new Map<string, number>();
  const codes = new Map<string, number>();
  return rows.map(({ line, raw }) => {
    const errors: string[] = [];
    if (raw.fullName.length < 2) errors.push('Full name is missing');
    if (!z.email().safeParse(raw.email).success) errors.push('Email is not valid');
    else if (!allowedDomains.includes(raw.email.split('@')[1])) errors.push(`@${raw.email.split('@')[1]} is not an allowed domain`);
    if (!raw.department) errors.push('Department is missing');
    const firstLine = emails.get(raw.email);
    if (raw.email && firstLine) errors.push(`Same email as row ${firstLine}`);
    else if (raw.email) emails.set(raw.email, line);
    if (raw.employeeCode) {
      const owner = codeOwner.get(raw.employeeCode);
      if (codes.has(raw.employeeCode)) errors.push(`Same employee ID as row ${codes.get(raw.employeeCode)}`);
      else if (owner && owner !== raw.email) errors.push(`Employee ID already belongs to ${owner}`);
      codes.set(raw.employeeCode, line);
    }
    const flag = String(raw.active).toLowerCase();
    const active = ['', 'yes', 'y', 'true', '1', 'active'].includes(flag);
    if (!active && !['no', 'n', 'false', '0', 'inactive'].includes(flag)) errors.push('Active must be Yes or No');
    const data: ImportRow = { ...raw, active };
    const current = existing.get(raw.email);
    const changes: string[] = [];
    if (current) {
      const note = (label: string, from: string | null | undefined, to: string) => {
        if (to && (from ?? '') !== to) changes.push(`${label}: ${from || 'none'} → ${to}`);
      };
      note('ID', current.employeeCode, raw.employeeCode);
      note('Name', current.fullName, raw.fullName);
      if (nameKey(current.department?.name ?? '') !== nameKey(raw.department)) note('Department', current.department?.name, raw.department);
      if (nameKey(current.team?.name ?? '') !== nameKey(raw.team)) note('Team', current.team?.name, raw.team);
      if (current.active !== active) changes.push(active ? 'Reactivate' : 'Deactivate');
    }
    return { line, data, errors, changes, kind: errors.length ? 'error' : !current ? 'new' : changes.length ? 'update' : 'unchanged' };
  });
}

/** Re-validates on the server, then applies only the clean rows. Matching is by normalised company email. */
export async function commitImport(actor: Actor, rows: { line: number; data: ImportRow }[]) {
  const checked = await check(rows.slice(0, 5000).map(({ line, data }) => ({ line, raw: { ...data, email: data.email.trim().toLowerCase() } })));
  const good = checked.filter((r) => r.kind === 'new' || r.kind === 'update');
  for (const { data } of good) {
    await db.$transaction(async (tx) => {
      const current = await tx.employee.findUnique({ where: { email: data.email } });
      await writeEmployee(tx, actor, current?.id ?? null, {
        // Blank optional cells never erase what is already on record.
        employeeCode: data.employeeCode || current?.employeeCode || null, fullName: data.fullName, email: data.email, departmentName: data.department, teamName: data.team || undefined, active: data.active,
      }, 'Roster import');
    });
  }
  const count = (kind: PreviewRow['kind']) => checked.filter((r) => r.kind === kind).length;
  const result = { created: count('new'), updated: count('update'), unchanged: count('unchanged'), skipped: count('error') };
  await log(db, actor, { action: 'roster.imported', summary: `Imported the roster: ${result.created} added, ${result.updated} updated, ${result.skipped} skipped`, after: result });
  return result;
}

/** teamName: undefined keeps the current team when it still fits the department; null clears it. */
type EmployeeInput = { employeeCode: string | null; fullName: string; email: string; departmentName: string; teamName?: string | null; active: boolean };

async function writeEmployee(tx: Tx, actor: Actor, id: string | null, input: EmployeeInput, source: string) {
  const before = id ? await employeeSnapshot(tx, id) : null;
  const department = await ensureDepartment(tx, input.departmentName);
  let teamId: string | null = null;
  if (input.teamName) teamId = (await ensureTeam(tx, department.id, input.teamName)).id;
  else if (id && input.teamName === undefined) {
    const current = await tx.employee.findUniqueOrThrow({ where: { id }, include: { team: true } });
    teamId = current.team?.departmentId === department.id ? current.teamId : null;
  }
  const data = { employeeCode: input.employeeCode, fullName: input.fullName, email: input.email, departmentId: department.id, teamId, active: input.active };
  const employee = id ? await tx.employee.update({ where: { id }, data }) : await tx.employee.create({ data });
  if (id) {
    await tx.user.updateMany({ where: { employeeId: id }, data: { name: data.fullName, email: data.email } });
    if (!input.active) await tx.session.deleteMany({ where: { user: { employeeId: id, role: 'EMPLOYEE' } } });
  }
  const after = await employeeSnapshot(tx, employee.id);
  const change = diff((before ?? {}) as Record<string, unknown>, after as Record<string, unknown>);
  if (change.changed) {
    const [action, what] = !before ? ['roster.added', 'Added to the roster']
      : before.active !== after.active ? (after.active ? ['roster.reactivated', 'Reactivated'] : ['roster.deactivated', 'Deactivated'])
      : before.team !== after.team ? ['team.changed', `Moved to ${after.team ?? 'no team'}`] : ['roster.edited', 'Edited roster details'];
    await log(tx, actor, { action, summary: `${what} (${source})`, employeeId: employee.id, entity: ['Employee', employee.id], before: before ? change.before : undefined, after: change.after });
  }
  return employee;
}

const employeeInput = z.object({
  employeeCode: z.string().trim().max(40), fullName: z.string().trim().min(2, 'Enter a full name').max(100), email: z.email('Enter a valid email').transform((v) => v.toLowerCase()),
  departmentName: z.string().trim().min(2, 'Enter a department').max(80), teamName: z.string().trim().max(80), active: z.boolean(),
});
export type EmployeeForm = z.input<typeof employeeInput>;

export async function saveEmployee(actor: Actor, id: string | null, raw: EmployeeForm) {
  const input = employeeInput.parse(raw);
  const { allowedDomains } = await getSetting('event');
  if (!allowedDomains.includes(input.email.split('@')[1])) throw new AppError(`Use an allowed domain: ${allowedDomains.join(', ')}.`);
  try {
    return await db.$transaction((tx) => writeEmployee(tx, actor, id, { ...input, employeeCode: input.employeeCode || null, teamName: input.teamName || null }, 'Edited by admin'));
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('Another employee already uses this email or employee ID.');
    throw error;
  }
}

/** What an edit would touch, shown before saving. */
export async function employeeImpact(id: string) {
  const [turns, order] = await Promise.all([
    db.chainTurn.findMany({ where: { OR: [{ authorId: id }, { recipientId: id }], status: { in: ['OPEN', 'PENDING'] }, chain: { status: 'ACTIVE' } }, include: { chain: { include: { team: true } } } }),
    db.shirtOrder.findUnique({ where: { employeeId: id } }),
  ]);
  const notes: string[] = [];
  if (turns.length) notes.push(`They have ${turns.length} unfinished assignment${turns.length > 1 ? 's' : ''} in the ${turns[0].chain.team.name} chain. Team and status edits do not change a published chain; revise it under Feedback Chains.`);
  if (order) notes.push(`Order ${order.reference} (${order.status.toLowerCase().replace('_', ' ')}) is kept as submitted.`);
  return notes;
}

/** Once the event has started, invite everyone who has not registered. Each person is invited once per enrolment. */
export async function inviteEmployees(now = new Date()) {
  const { startsAt, endsAt } = await getSetting('event');
  if (!startsAt || new Date(startsAt) > now || (endsAt && new Date(endsAt) <= now)) return;
  // Checked before queueing: a message skipped while this is off would count as that person's one invitation.
  if (!(await getTemplate('invitation')).enabled || !(await getSetting('smtp')).eventEmailsEnabled) return;
  const waiting = await db.employee.findMany({ where: { active: true, registeredAt: null, deletedAt: null }, select: { id: true } });
  const keys = waiting.map(({ id }) => `invitation:${id}`);
  const invited = new Set((await db.emailMessage.findMany({ where: { dedupeKey: { in: keys } }, select: { dedupeKey: true } })).map((m) => m.dedupeKey));
  for (const { id } of waiting) if (!invited.has(`invitation:${id}`)) await queueEmail(db, 'invitation', { key: `invitation:${id}`, employeeId: id });
}

export async function exportRoster() {
  const employees = await db.employee.findMany({ where: { deletedAt: null }, include: { team: true, department: true }, orderBy: { fullName: 'asc' } });
  return toCsv([[...COLUMNS, 'Registered'], ...employees.map((e) => [e.employeeCode, e.fullName, e.email, e.department?.name, e.team?.name, e.active ? 'Yes' : 'No', e.registeredAt ? 'Yes' : 'No'])]);
}
