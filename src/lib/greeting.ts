/**
 * What the doll says, as paragraphs with the names filled in. "Techsara" + "Techsara T-Shirt Day" and
 * "Launch Event" + "Event" should not say the word twice.
 */
export const greetingLines = (text: string, vars: { first_name: string; company_name: string; event_title: string }) =>
  text
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => (vars as Record<string, string>)[k] ?? '')
    .replace(/(^|\s)(\S+)[^\S\n]+\2(?=[\s.!?]|$)/gi, '$1$2')
    .split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

export const firstWord = (text: string) => text.trim().split(/\s+/)[0] ?? '';
