/** Mail servers answer in protocol language. Say what to change instead, for the mistakes people actually make. */
const KNOWN: [RegExp, string][] = [
  [/missing credentials/i, 'No password is saved. Enter it under Credential, then try again. For Google, that is the 16-letter App Password.'],
  [/application-specific password|5\.7\.9/i, 'Google wants an App Password here, not the normal password. Create one at myaccount.google.com/apppasswords.'],
  [/username and password not accepted|badcredentials|invalid login|authentication (failed|unsuccessful)|\b535\b/i, 'The username and password were not accepted. For Google, use an App Password that was created in the same account as the username.'],
  [/wrong version number|greeting never received|packet length too long/i, 'Security and port do not match. Use STARTTLS with port 587, or TLS with port 465.'],
  [/must issue a starttls|starttls (command )?(is )?required|encryption required/i, 'This server only accepts encrypted connections. Set Security to STARTTLS and the port to 587.'],
  [/sender address rejected|not allowed to send as|\b553\b/i, 'The server does not allow this From address. Use the same address as the username.'],
];

export function explainMailError(message: string, code?: string, server?: { host: string; port: number }) {
  const known = KNOWN.find(([pattern]) => pattern.test(message));
  if (known) return known[1];
  const at = server ? `${server.host}:${server.port}` : 'the mail server';
  if (code === 'EDNS' || /ENOTFOUND|getaddrinfo/.test(message)) return `The mail server ${server?.host ?? ''} could not be found. Check the spelling of SMTP host.`.replace('  ', ' ');
  if (code === 'ETIMEDOUT' || code === 'ECONNREFUSED' || /ECONNREFUSED|timed? ?out/i.test(message)) return `Could not reach ${at}. Check the host and port, and that this server may connect to it.`;
  return message.replace(/\s+/g, ' ').slice(0, 300);
}

/** Google shows App Passwords as four groups of four, and the copied gaps are not part of the password. */
export const cleanCredential = (password: string) => {
  const tight = password.replace(/[\s\u00a0\u200b]+/g, '');
  return /^[a-z]{16}$/i.test(tight) ? tight : password.trim();
};
