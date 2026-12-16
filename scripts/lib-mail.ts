import http from 'node:http';
import { simpleParser } from 'mailparser';
import { SMTPServer } from 'smtp-server';

export type Caught = { id: number; to: string; from: string; subject: string; text: string; html: string; at: string };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Development inbox. Accepts every message and delivers none of them. */
export async function startMailCatcher(smtpPort = 1025, webPort = 8025) {
  const inbox: Caught[] = [];
  let next = 1;
  const smtp = new SMTPServer({
    authOptional: true, disabledCommands: ['STARTTLS'], disableReverseLookup: true,
    onAuth: (_auth, _session, done) => done(null, { user: 'dev' }),
    onData(stream, session, done) {
      simpleParser(stream).then((mail) => {
        inbox.unshift({
          id: next++, to: session.envelope.rcptTo.map((r) => r.address).join(', '), from: mail.from?.text ?? '',
          subject: mail.subject ?? '', text: mail.text ?? '', html: mail.html || '', at: new Date().toISOString(),
        });
        inbox.length = Math.min(inbox.length, 500);
        done();
      }, done);
    },
  });
  const web = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/api/messages') {
      const to = url.searchParams.get('to');
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(to ? inbox.filter((m) => m.to.includes(to)) : inbox));
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    const open = inbox.find((m) => m.id === Number(url.pathname.split('/')[2]));
    if (open && url.pathname.startsWith('/raw/')) return res.end(open.html);
    const list = inbox.map((m) => `<a href="/m/${m.id}" ${m.id === open?.id ? 'aria-current="true"' : ''}><b>${esc(m.subject)}</b><span>${esc(m.to)}</span><time>${new Date(m.at).toLocaleTimeString()}</time></a>`).join('');
    res.end(`<!doctype html><title>Local mail catcher</title><meta name="viewport" content="width=device-width">${open ? '' : '<meta http-equiv="refresh" content="4">'}
<style>body{margin:0;font:15px system-ui;display:grid;grid-template-columns:minmax(240px,360px) 1fr;height:100vh;background:#071426;color:#eaf4ff}nav{overflow:auto;border-right:1px solid #24405f}nav a{display:grid;gap:2px;padding:12px 16px;color:inherit;text-decoration:none;border-bottom:1px solid #16304d}nav a[aria-current]{background:#16304d}span,time{color:#9fb8d1;font-size:13px}iframe{border:0;width:100%;height:100%;background:#fff}p{padding:16px}</style>
<nav><p>Nothing here leaves this machine.</p>${list || '<p>No mail yet.</p>'}</nav>${open ? `<iframe sandbox src="/raw/${open.id}"></iframe>` : '<p>Select a message.</p>'}`);
  });
  await Promise.all([
    new Promise<void>((ok, fail) => smtp.on('error', fail).listen(smtpPort, '127.0.0.1', ok)),
    new Promise<void>((ok, fail) => web.on('error', fail).listen(webPort, '127.0.0.1', ok)),
  ]);
  return { inbox, smtp, stop: async () => { smtp.close(); web.close(); } };
}
