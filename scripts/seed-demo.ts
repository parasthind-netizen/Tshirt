/**
 * Demo data for a local machine:
 *   npm run demo:seed                imports the three-person demo roster
 *   npm run demo:seed -- --complete  also registers them and finishes the chain, so designs are ready to review
 * Refuses to run anywhere that could reach real people.
 */
import 'dotenv/config';
import fs from 'node:fs';

const host = new URL(process.env.DATABASE_URL ?? 'postgresql://unset/x').hostname;
if (process.env.NODE_ENV === 'production' || !process.env.MAIL_CATCHER_URL || !['localhost', '127.0.0.1'].includes(host)) {
  console.error('Demo data only loads into a local database with MAIL_CATCHER_URL set. Nothing was changed.');
  process.exit(1);
}
const { db } = await import('@/server/db');
const roster = await import('@/server/roster');
const chains = await import('@/server/chains');
const designs = await import('@/server/designs');
const { createAdminLink } = await import('@/server/auth');

const actor = { name: 'Demo seed' };
const result = await roster.commitImport(actor, await roster.previewImport(fs.readFileSync('demo/roster.csv')));
console.log(`Roster: ${result.created} added, ${result.updated} updated, ${result.unchanged} unchanged.`);

const WORDS = [
  ['Generous teacher', 'Stayed late to walk two new joiners through the deployment process, twice.', 'Explains it until it clicks'],
  ['Calm problem solver', 'When the Friday release broke, she traced the fault and talked everyone through the fix.', 'Keeps her head when everything is on fire'],
  ['Sharp eye for detail', 'Spotted the billing rounding error that three reviews had missed.', 'Finds the bug before it finds you'],
];

if (process.argv.includes('--complete')) {
  const people = await db.employee.findMany({ where: { email: { startsWith: 'demo.' } }, orderBy: { employeeCode: 'asc' } });
  for (const p of people) {
    await db.employee.update({ where: { id: p.id }, data: { registeredAt: p.registeredAt ?? new Date() } });
    await db.user.upsert({ where: { email: p.email }, update: {}, create: { email: p.email, name: p.fullName, employeeId: p.id } });
  }
  const teamId = people[0].teamId!;
  if (await db.chain.findFirst({ where: { teamId, status: { in: ['ACTIVE', 'COMPLETE'] } } })) {
    console.log('The demo chain already exists, so it was left alone.');
  } else {
    const chain = await chains.createChain(actor, teamId);
    await chains.saveDraft(actor, chain.id, { order: people.map((p) => p.id), turnDurationMinutes: 1440, scheduledAt: null });
    await chains.publishChain(actor, chain.id);
    for (const [i, p] of people.entries()) {
      const turn = await db.chainTurn.findFirstOrThrow({ where: { chainId: chain.id, authorId: p.id, status: 'OPEN' } });
      const user = await db.user.findUniqueOrThrow({ where: { email: p.email } });
      const [strength, example, line] = WORDS[i];
      await chains.submitFeedback({ id: user.id, name: user.name, employeeId: p.id }, { turnId: turn.id, recipientId: turn.recipientId, answers: { strength, example, line } });
    }
    await designs.generateDesigns(chain.id);
    console.log('Demo chain completed. Nine designs are waiting for review.');
  }
}
console.log(`\nAdmin sign-in (once, within 15 minutes):\n  ${await createAdminLink('demo.admin@techsarasolutions.com', 'Demo Admin')}\n\nEmployees sign in with an email code. Read it at http://localhost:8025\n`);
await db.$disconnect();
