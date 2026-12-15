import { log, type Actor } from './activity';
import { db, type Db, type Tx } from './db';
import { AppError } from './errors';

export const nameKey = (name: string) => name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const clean = (name: string) => name.trim().replace(/\s+/g, ' ');

export async function employeeSnapshot(client: Db, id: string) {
  const e = await client.employee.findUniqueOrThrow({ where: { id }, include: { team: true, department: true } });
  return {
    employeeCode: e.employeeCode, fullName: e.fullName, email: e.email, department: e.department?.name ?? null,
    team: e.team?.name ?? null, active: e.active, registered: !!e.registeredAt,
  };
}

export async function ensureDepartment(client: Db, name: string) {
  const key = nameKey(name);
  await client.department.createMany({ skipDuplicates: true, data: [{ name: clean(name), nameKey: key }] });
  return client.department.findUniqueOrThrow({ where: { nameKey: key } });
}

export async function ensureTeam(client: Db, departmentId: string, name: string) {
  const key = nameKey(name);
  await client.team.createMany({ skipDuplicates: true, data: [{ departmentId, name: clean(name), nameKey: key }] });
  return client.team.update({ where: { departmentId_nameKey: { departmentId, nameKey: key } }, data: { archived: false } });
}

/** Join an approved team in the employee's department, or raise a request when it is new or conflicts. */
export async function claimTeam(tx: Tx, actor: Actor, employeeId: string, requested: string) {
  const employee = await tx.employee.findUniqueOrThrow({ where: { id: employeeId }, include: { team: true } });
  const key = nameKey(requested);
  if (employee.team && employee.team.nameKey === key) return { pending: false, name: employee.team.name };
  const matches = await tx.team.findMany({ where: { nameKey: key, archived: false, ...(employee.departmentId ? { departmentId: employee.departmentId } : {}) } });
  if (!employee.team && matches.length === 1) {
    await tx.employee.update({ where: { id: employeeId }, data: { teamId: matches[0].id, departmentId: matches[0].departmentId } });
    return { pending: false, name: matches[0].name };
  }
  await tx.teamRequest.updateMany({ where: { employeeId, status: 'PENDING' }, data: { status: 'SUPERSEDED' } });
  const request = await tx.teamRequest.create({ data: { employeeId, requestedName: clean(requested), reason: employee.team ? 'CONFLICT' : 'NEW_TEAM' } });
  await log(tx, actor, {
    action: 'team.requested', summary: `Asked to join “${clean(requested)}”`, employeeId, entity: ['TeamRequest', request.id],
    before: { team: employee.team?.name ?? null }, after: { requestedTeam: clean(requested) },
  });
  return { pending: true, name: clean(requested) };
}

/** `teamId` approves into an existing team; otherwise a team with the requested name is created. */
export async function decideTeamRequest(actor: Actor, id: string, decision: { approve: boolean; teamId?: string; departmentName?: string }) {
  return db.$transaction(async (tx) => {
    const claimed = await tx.teamRequest.updateMany({
      where: { id, status: 'PENDING' }, data: { status: decision.approve ? 'APPROVED' : 'REJECTED', decidedById: actor.id, decidedAt: new Date() },
    });
    if (!claimed.count) throw new AppError('This request was already handled.');
    const request = await tx.teamRequest.findUniqueOrThrow({ where: { id }, include: { employee: { include: { team: true } } } });
    const before = { team: request.employee.team?.name ?? null };
    if (!decision.approve) {
      return log(tx, actor, { action: 'team.request_declined', summary: `Declined the request to join “${request.requestedName}”`, employeeId: request.employeeId, entity: ['TeamRequest', id], before, after: before });
    }
    let team = decision.teamId ? await tx.team.findUniqueOrThrow({ where: { id: decision.teamId } }) : null;
    if (!team) {
      const departmentId = request.employee.departmentId ?? (decision.departmentName?.trim() ? (await ensureDepartment(tx, decision.departmentName)).id : null);
      if (!departmentId) throw new AppError('Choose a department for the new team.');
      team = await ensureTeam(tx, departmentId, request.requestedName);
    }
    await tx.teamRequest.update({ where: { id }, data: { resolvedTeamId: team.id } });
    await tx.employee.update({ where: { id: request.employeeId }, data: { teamId: team.id, departmentId: team.departmentId } });
    await log(tx, actor, { action: 'team.changed', summary: `Approved into ${team.name}`, employeeId: request.employeeId, entity: ['TeamRequest', id], before, after: { team: team.name } });
  });
}

export async function saveTeam(actor: Actor, input: { id?: string; name: string; departmentName: string; archived?: boolean }) {
  if (clean(input.name).length < 2 || clean(input.departmentName).length < 2) throw new AppError('Enter both a team name and a department.');
  return db.$transaction(async (tx) => {
    const department = await ensureDepartment(tx, input.departmentName);
    const clash = await tx.team.findUnique({ where: { departmentId_nameKey: { departmentId: department.id, nameKey: nameKey(input.name) } } });
    if (clash && clash.id !== input.id) throw new AppError(`${clash.name} already exists in ${department.name}${clash.archived ? ' (archived)' : ''}.`);
    const before = input.id ? await tx.team.findUniqueOrThrow({ where: { id: input.id }, include: { department: true, _count: { select: { employees: true } } } }) : null;
    if (input.archived && before?._count.employees) throw new AppError('Move everyone out of this team before archiving it.');
    const data = { name: clean(input.name), nameKey: nameKey(input.name), departmentId: department.id, archived: input.archived ?? false };
    const team = before ? await tx.team.update({ where: { id: before.id }, data }) : await tx.team.create({ data });
    // Members follow their team, so nobody is left in a department their team has moved out of.
    if (before && before.departmentId !== department.id) await tx.employee.updateMany({ where: { teamId: team.id }, data: { departmentId: department.id } });
    await log(tx, actor, {
      action: before ? 'team.edited' : 'team.created', summary: before ? `Edited ${team.name}` : `Created ${team.name}`, entity: ['Team', team.id],
      before: before && { name: before.name, department: before.department.name, archived: before.archived }, after: { name: team.name, department: department.name, archived: team.archived },
    });
    return team;
  });
}
