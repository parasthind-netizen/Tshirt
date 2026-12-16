/** Remembers on this device that someone has entered the event, so that the doll greets them once per sign-in. */
const KEY = 'techsara-entered';

const storage = <T>(use: (s: Storage) => T) => {
  try {
    return use(localStorage);
  } catch {
    // Private browsing: she greets them again after a reload.
    return null;
  }
};
export const hasEntered = () => storage((s) => s.getItem(KEY)) === '1';
export const rememberEntered = () => storage((s) => s.setItem(KEY, '1'));
/** At every sign-in, so that whoever signs in next is greeted too. */
export const forgetEntered = () => storage((s) => s.removeItem(KEY));
