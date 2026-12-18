'use server';
import { submitFeedback } from '@/server/chains';
import { AppError } from '@/server/errors';
import { sendNote } from '@/server/notes';
import { logReveal, submitSelection } from '@/server/orders';
import { removePhoto, uploadPhoto } from '@/server/photos';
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

/** A photo of their own for the back of the shirt. */
export async function uploadShirtPhoto(form: FormData) {
  return asEmployee(async (user) => {
    const file = form instanceof FormData ? form.get('file') : null;
    if (!(file instanceof File)) throw new AppError('Choose a photo to upload.');
    return uploadPhoto(user, Buffer.from(await file.arrayBuffer()));
  });
}
export async function removeShirtPhoto() {
  return asEmployee((user) => removePhoto({ id: user.id, name: user.name }, user.employeeId, 'employee'));
}
