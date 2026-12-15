export const VARIABLES = {
  first_name: 'Asha', event_title: 'Techsara Feedback Chain', team_name: 'Sakshi Team', recipient_name: 'Rohan Mehta',
  feedback_deadline: '18 Dec 2026, 6:00 pm IST', selection_deadline: '22 Dec 2026, 6:00 pm IST', site_url: 'https://event.example.com',
  employee_name: 'Asha Patel', order_reference: 'TS-0007', shirt_summary: 'Design 2, size M, Navy', code: '482913', code_minutes: '10',
} as const;
export type Variable = keyof typeof VARIABLES;

const COMMON: Variable[] = ['first_name', 'event_title', 'site_url'];
const turn: Variable[] = [...COMMON, 'team_name', 'recipient_name', 'feedback_deadline'];

type Template = { label: string; when: string; variables: Variable[]; locked?: boolean; subject: string; body: string };

const defineTemplates = <K extends string>(templates: Record<K, Template>) => templates;

export const TEMPLATES = defineTemplates({
  registration_otp: {
    label: 'Registration code', when: 'Someone registers', locked: true, variables: [...COMMON, 'code', 'code_minutes'],
    subject: 'Your registration code for {{event_title}}',
    body: 'Hi {{first_name}},\n\nUse this code to finish registering:\n\n# {{code}}\n\nIt works once and expires in {{code_minutes}} minutes. If you did not ask for it, you can ignore this email.',
  },
  login_otp: {
    label: 'Sign-in code', when: 'Someone signs in', locked: true, variables: [...COMMON, 'code', 'code_minutes'],
    subject: 'Your sign-in code for {{event_title}}',
    body: 'Hi {{first_name}},\n\nUse this code to sign in:\n\n# {{code}}\n\nIt works once and expires in {{code_minutes}} minutes. If you did not ask for it, you can ignore this email.',
  },
  registration_confirmed: {
    label: 'Registration confirmed', when: 'Registration is complete', variables: [...COMMON, 'team_name'],
    subject: 'You’re in: {{event_title}}',
    body: 'Hi {{first_name}},\n\nYou’re registered. We’ll email you when it’s your turn to give feedback, and again when your T-shirt designs are ready.\n\n[See your event page]({{site_url}}/portal)',
  },
  turn_opened: {
    label: 'Turn opened', when: 'A feedback turn opens', variables: turn,
    subject: 'Your turn: give feedback to {{recipient_name}}',
    body: 'Hi {{first_name}},\n\nIt’s your turn in the {{team_name}} chain. Write your feedback for **{{recipient_name}}** by **{{feedback_deadline}}**. It takes a few minutes, and your words may end up on their T-shirt.\n\n[Write feedback]({{site_url}}/portal/feedback)',
  },
  feedback_reminder: {
    label: 'Feedback reminder', when: 'Before the turn deadline', variables: turn,
    subject: 'Reminder: {{recipient_name}} is waiting for your feedback',
    body: 'Hi {{first_name}},\n\nYour feedback for **{{recipient_name}}** is due by **{{feedback_deadline}}**. The rest of {{team_name}} moves on once you submit.\n\n[Write feedback]({{site_url}}/portal/feedback)',
  },
  overdue_admin: {
    label: 'Overdue alert to admins', when: 'A turn passes its deadline', variables: [...turn, 'employee_name'],
    subject: 'Overdue: {{employee_name}} in {{team_name}}',
    body: 'Hi {{first_name}},\n\n**{{employee_name}}** has not submitted feedback for **{{recipient_name}}**. The deadline was {{feedback_deadline}}, and the {{team_name}} chain is paused until it is resolved.\n\n[Open feedback chains]({{site_url}}/admin/chains)',
  },
  chain_complete: {
    label: 'Chain complete', when: 'Every member has submitted', variables: [...COMMON, 'team_name'],
    subject: '{{team_name}} finished the feedback chain',
    body: 'Hi {{first_name}},\n\nEveryone in {{team_name}} has given and received feedback. We’re turning the words written about you into three T-shirt designs and will email you when they’re ready.',
  },
  designs_ready: {
    label: 'Three designs ready', when: 'An admin releases designs', variables: [...COMMON, 'selection_deadline'],
    subject: 'Your three T-shirt designs are ready',
    body: 'Hi {{first_name}},\n\nThree designs, made from what a teammate wrote about you. Pick one, then choose your size and colour by **{{selection_deadline}}**.\n\n[Choose my T-shirt]({{site_url}}/portal/designs)',
  },
  selection_reminder: {
    label: 'Shirt selection reminder', when: 'Before the selection deadline', variables: [...COMMON, 'selection_deadline'],
    subject: 'Choose your T-shirt by {{selection_deadline}}',
    body: 'Hi {{first_name}},\n\nYou haven’t chosen a T-shirt yet. Orders close at **{{selection_deadline}}**.\n\n[Choose my T-shirt]({{site_url}}/portal/designs)',
  },
  shirt_submitted: {
    label: 'Shirt submitted', when: 'An employee submits for printing', variables: [...COMMON, 'selection_deadline', 'order_reference', 'shirt_summary'],
    subject: 'T-shirt order {{order_reference}} received',
    body: 'Hi {{first_name}},\n\nWe have your order: **{{shirt_summary}}**. Selections close at {{selection_deadline}}.\n\n[Watch the reveal]({{site_url}}/portal/reveal)',
  },
});
export type TemplateKey = keyof typeof TEMPLATES;
export const isOtp = (key: TemplateKey) => key === 'registration_otp' || key === 'login_otp';

/** Problems that would stop a template from rendering as intended. */
export function templateProblems(key: TemplateKey, subject: string, body: string) {
  const allowed = TEMPLATES[key].variables as readonly string[];
  const used = [...`${subject}\n${body}`.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)].map((m) => m[1]);
  const problems = [...new Set(used.filter((v) => !allowed.includes(v)))].map((v) =>
    v === 'code' ? '{{code}} can only be used in the two code emails.' : `{{${v}}} is not available in this email.`);
  if (isOtp(key) && !/\{\{\s*code\s*\}\}/.test(body)) problems.push('The body must include {{code}}.');
  if (!subject.trim()) problems.push('Write a subject.');
  if (!body.trim()) problems.push('Write a body.');
  return problems;
}

export type Vars = Partial<Record<Variable, string>>;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fillIn = (text: string, vars: Vars) => text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: Variable) => vars[k] ?? '');

/** Body markup: blank line = paragraph, "# " = large line, **bold**, and [label](link) alone on a line = button. */
export function renderEmail(template: { subject: string; body: string }, vars: Vars, theme = { background: '#071426', accent: '#a9dcff' }) {
  const subject = fillIn(template.subject, vars).replace(/[\r\n]+/g, ' ').trim();
  const body = fillIn(template.body, vars);
  const safeLink = (url: string) => (/^https?:\/\//i.test(url) ? esc(url) : '#');
  const inline = (raw: string) =>
    raw.split(/(\[[^\]]+\]\([^)\s]+\)|\*\*[^*]+\*\*)/).map((part) => {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
      if (link) return `<a href="${safeLink(link[2])}" style="color:#1f6fb5">${esc(link[1])}</a>`;
      const bold = /^\*\*([^*]+)\*\*$/.exec(part);
      return bold ? `<strong>${esc(bold[1])}</strong>` : esc(part);
    }).join('').replace(/\n/g, '<br>');
  const blocks = body.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const button = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(b);
    if (button) return `<p style="margin:28px 0"><a href="${safeLink(button[2])}" style="display:inline-block;background:${theme.background};color:#ffffff;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:10px">${esc(button[1])}</a></p>`;
    if (b.startsWith('# ')) return `<p style="margin:24px 0;font-size:34px;line-height:1.2;font-weight:700;letter-spacing:3px;color:${theme.background}">${inline(b.slice(2))}</p>`;
    return `<p style="margin:0 0 16px">${inline(b)}</p>`;
  }).join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head><body style="margin:0;background:#e9f0f7;padding:24px 12px;font-family:'Segoe UI',Helvetica,Arial,sans-serif;font-size:16px;line-height:1.6;color:#1a2b40"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center"><table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden" cellspacing="0" cellpadding="0"><tr><td style="background:${theme.background};color:#ffffff;padding:20px 28px;font-weight:600;border-bottom:4px solid ${theme.accent}">${esc(vars.event_title ?? '')}</td></tr><tr><td style="padding:28px">${blocks}</td></tr></table></td></tr></table></body></html>`;
  const text = body.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1: $2').replace(/\*\*/g, '').replace(/^# /gm, '');
  return { subject, html, text };
}
