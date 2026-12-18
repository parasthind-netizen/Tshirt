import { startChains } from '@/server/chain-start';
import { publishDueChains, remindOpenTurns } from '@/server/chains';
import { db } from '@/server/db';
import { generatePendingDesigns, makeNoteDesigns, releaseAutomatically } from '@/server/designs';
import { deliverQueuedEmail } from '@/server/email';
import { buildNextExport, requeueExports } from '@/server/exports';
import { notifyWriters } from '@/server/notes';
import { remindSelections } from '@/server/orders';
import { sweepPhotos } from '@/server/photo-file';
import { drawAhead } from '@/server/pictures';
import { inviteEmployees } from '@/server/roster';
import { recordGreetings, stopRecording } from '@/server/voice-recorder';

async function cleanUp() {
  const now = Date.now();
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date(now) } } });
  await db.rateEvent.deleteMany({ where: { createdAt: { lt: new Date(now - 86_400_000) } } });
  await db.otpCode.deleteMany({ where: { createdAt: { lt: new Date(now - 7 * 86_400_000) } } });
  await sweepPhotos();
}

let stopping = false;
const timers = new Set<() => void>();

/** Runs a duty on its own cadence. One failure is logged and never stops the others. */
async function every(seconds: number, name: string, duty: () => Promise<unknown>) {
  while (!stopping) {
    try {
      await duty();
    } catch (error) {
      console.error(`[worker] ${name} failed`, error);
    }
    if (stopping) return;
    await new Promise<void>((resolve) => {
      const done = () => (clearTimeout(timer), timers.delete(done), resolve());
      const timer = setTimeout(done, seconds * 1000);
      timers.add(done);
    });
  }
}

const stop = () => {
  stopping = true;
  timers.forEach((wake) => wake());
  stopRecording();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

console.log('[worker] running: schedules, reminders, email, design drafts and pictures, vendor exports, voice');
await requeueExports();
await Promise.all([
  every(5, 'scheduled chains', publishDueChains),
  every(5, 'automatic chains', () => startChains()),
  every(15, 'turn reminders', () => remindOpenTurns()),
  every(5, 'writing emails', () => notifyWriters()),
  every(60, 'selection reminders', () => remindSelections()),
  every(30, 'invitations', () => inviteEmployees()),
  every(3, 'design drafts', async () => {
    await generatePendingDesigns();
    await makeNoteDesigns();
    await releaseAutomatically();
  }),
  every(5, 'design pictures', () => drawAhead()),
  every(3, 'email', deliverQueuedEmail),
  every(3, 'vendor exports', buildNextExport),
  every(5, 'voice recordings', () => recordGreetings()),
  every(3600, 'clean-up', cleanUp),
]);
await db.$disconnect();
