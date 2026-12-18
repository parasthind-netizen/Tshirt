import type { Answer } from './chains';

/**
 * A photo given with feedback is kept among its answers, under an id that no question can have, with the photo's file
 * as its value. Everything that reads the words leaves it out.
 */
export const PHOTO_ANSWER = 'photo:file';
export const photoOf = (answers: unknown) => ((answers as Answer[] | null) ?? []).find((a) => a.id === PHOTO_ANSWER)?.value || null;
export const wordsOf = (answers: unknown) => ((answers as Answer[] | null) ?? []).filter((a) => a.id !== PHOTO_ANSWER);
export const photoAnswer = (assetId: string): Answer => ({ id: PHOTO_ANSWER, prompt: 'Photo', role: 'none', value: assetId });
