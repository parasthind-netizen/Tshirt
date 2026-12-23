'use server';
import { editFeedback, submitFeedback } from '@/server/chains';
import { AppError } from '@/server/errors';
import { editNote, sendNote } from '@/server/notes';
import { logReveal, submitSelection } from '@/server/orders';
import { chooseWords, previewOwn, removeExtra, removePhoto, saveOwn, uploadOwnImage, uploadPhoto } from '@/server/photos';
import { asEmployee, str } from '@/server/session';

/** The photo in a form, read only if it is small enough to be one. */
async function photoIn(form: FormData) {
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) return null;
  if (file.size > 20 * 1024 * 1024) throw new AppError('Photos can be at most 20 MB. Choose a smaller one.');
  return Buffer.from(await file.arrayBuffer());
}
/** What happens to the photo there is: kept, or taken away when the form says so. */
const keepOrRemove = (form: FormData) => (form.get('photo') === 'remove' ? null : 'keep' as const);
const answersIn = (form: FormData) => {
  const raw = JSON.parse(str(form.get('answers') ?? '{}')) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(raw ?? {}).slice(0, 20).map(([k, v]) => [k, str(v)]));
};

/** Feedback in a chain: answers, a photo, or both. */
export async function sendFeedback(form: FormData) {
  return asEmployee(async (user) => {
    if (!(form instanceof FormData)) throw new AppError('That request was not valid.');
    return submitFeedback(user, { turnId: str(form.get('turnId')), recipientId: str(form.get('recipientId')), answers: answersIn(form), photo: (await photoIn(form)) ?? keepOrRemove(form) });
  });
}
/** Changes feedback that was submitted in a chain. */
export async function changeFeedback(form: FormData) {
  return asEmployee(async (user) => {
    if (!(form instanceof FormData)) throw new AppError('That request was not valid.');
    return editFeedback(user, { turnId: str(form.get('turnId')), answers: answersIn(form), photo: (await photoIn(form)) ?? keepOrRemove(form) });
  });
}
/** Changes a note sent to a teammate: its words, its photo, or both. */
export async function changeNote(form: FormData) {
  return asEmployee(async (user) => {
    if (!(form instanceof FormData)) throw new AppError('That request was not valid.');
    return editNote(user, { noteId: str(form.get('noteId')), text: str(form.get('text') ?? ''), photo: (await photoIn(form)) ?? keepOrRemove(form) });
  });
}
/** A note to a teammate: a few lines, a photo, or both. */
export async function writeNote(form: FormData) {
  return asEmployee(async (user) => {
    if (!(form instanceof FormData)) throw new AppError('That request was not valid.');
    return sendNote(user, { recipientId: str(form.get('recipientId')), text: str(form.get('text') ?? ''), photo: await photoIn(form) });
  });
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
/** Prints the words one teammate wrote them, as written, as a choice for their T-shirt. */
export async function printTeammateWords(authorId: string) {
  return asEmployee((user) => chooseWords(user, str(authorId)));
}
export async function removeTeammateWords() {
  return asEmployee((user) => removeExtra({ id: user.id, name: user.name }, user.employeeId, 'employee', 'words'));
}

// ── A design of their own ──
type OwnInput = { style: string; headline: string; support: string; imageId: string | null; token: string | null };
const ownIn = (input: OwnInput) => ({ style: str(input?.style ?? ''), headline: str(input?.headline ?? ''), support: str(input?.support ?? ''), imageId: input?.imageId ? str(input.imageId) : null, token: input?.token ? str(input.token) : null });

export async function uploadOwnDesignImage(form: FormData) {
  return asEmployee(async (user) => {
    const file = form instanceof FormData ? form.get('file') : null;
    if (!(file instanceof File) || !file.size) throw new AppError('Choose an image to upload.');
    if (file.size > 20 * 1024 * 1024) throw new AppError('Images can be at most 20 MB. Choose a smaller one.');
    return uploadOwnImage(user, Buffer.from(await file.arrayBuffer()));
  });
}
export async function previewOwnDesign(input: OwnInput, colourId: string) {
  return asEmployee((user) => previewOwn(user, ownIn(input), str(colourId ?? '')));
}
export async function saveOwnDesign(input: OwnInput) {
  return asEmployee((user) => saveOwn(user, ownIn(input)));
}
export async function removeOwnDesign() {
  return asEmployee((user) => removeExtra({ id: user.id, name: user.name }, user.employeeId, 'employee', 'own'));
}
