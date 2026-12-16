'use server';
import { submitFeedback } from '@/server/chains';
import { sendNote } from '@/server/notes';
import { logReveal, submitSelection } from '@/server/orders';
import { asEmployee, str } from '@/server/session';

export async function sendFeedback(input: { turnId: string; recipientId: string; answers: Record<string, string> }) {
  return asEmployee((user) => {
    const answers = Object.fromEntries(Object.entries(input?.answers ?? {}).slice(0, 20).map(([k, v]) => [k, str(v)]));
    return submitFeedback(user, { turnId: str(input?.turnId), recipientId: str(input?.recipientId), answers });
  });
}
export async function writeNote(input: { recipientId: string; text: string }) {
  return asEmployee((user) => sendNote(user, { recipientId: str(input?.recipientId), text: str(input?.text) }));
}
export async function submitShirt(input: { designRevisionId: string; sizeId: string; colourId: string; typeId: string }) {
  return asEmployee((user) => submitSelection(user, { designRevisionId: str(input?.designRevisionId), sizeId: str(input?.sizeId), colourId: str(input?.colourId), typeId: str(input?.typeId) }));
}
export async function recordReveal(mode: '3d' | 'static') {
  return asEmployee((user) => logReveal(user, mode === '3d' ? '3d' : 'static'));
}
