import { emailColours } from './theme';
export const VARIABLES = {
  first_name: 'Asha', event_title: 'Techsara Feedback Chain', team_name: 'Sakshi Team', recipient_name: 'Rohan Mehta',
  feedback_deadline: '18 Dec 2026, 6:00 pm IST', selection_deadline: '22 Dec 2026, 6:00 pm IST', site_url: 'https://event.example.com',
  employee_name: 'Asha Patel', teammates: '3 teammates', order_reference: 'TS-0007', shirt_summary: 'Design 2, size M, Navy', code: '482913', code_minutes: '10',
} as const;
export type Variable = keyof typeof VARIABLES;

const COMMON: Variable[] = ['first_name', 'event_title', 'site_url'];
const turn: Variable[] = [...COMMON, 'team_name', 'recipient_name', 'feedback_deadline'];

/** Photographs of the 3D shirt in public/email. */
export type Banner = 'welcome' | 'turn' | 'circle' | 'designs' | 'order';
type Template = { label: string; when: string; variables: Variable[]; locked?: boolean; /** Not sent until an admin switches it on. */ off?: boolean; banner?: Banner; subject: string; body: string };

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
  invitation: {
    label: 'Invitation to register', when: 'The event starts, to everyone on the roster who has not registered', off: true, variables: COMMON,
    subject: '{{event_title}}: register to get your T-shirt',
    banner: 'welcome', body: '# You’re invited\n\nHi {{first_name}},\n\nThe event has started. Register with your company email, write a few good words about your teammates, and what they write about you becomes your T-shirt.\n\n[Register now]({{site_url}}/register)',
  },
  registration_confirmed: {
    label: 'Registration confirmed', when: 'Registration is complete', variables: [...COMMON, 'team_name'],
    subject: 'You’re in: {{event_title}}',
    banner: 'welcome', body: '# You’re in\n\nHi {{first_name}},\n\nYou’re registered. We’ll email you when it’s your turn to give feedback, and again when your T-shirt designs are ready.\n\n[See your event page]({{site_url}}/portal)',
  },
  turn_opened: {
    label: 'Turn opened', when: 'A feedback turn opens', variables: turn,
    subject: 'Your turn: give feedback to {{recipient_name}}',
    banner: 'turn', body: '# It’s your turn\n\nHi {{first_name}},\n\nThe {{team_name}} chain has reached you. Write your feedback for **{{recipient_name}}** by **{{feedback_deadline}}**. It takes a few minutes, and your words may end up on their T-shirt.\n\n[Write feedback]({{site_url}}/portal/feedback)',
  },
  feedback_reminder: {
    label: 'Feedback reminder', when: 'Before the turn deadline', variables: turn,
    subject: 'Reminder: {{recipient_name}} is waiting for your feedback',
    banner: 'turn', body: '# {{recipient_name}} is waiting\n\nHi {{first_name}},\n\nYour feedback for **{{recipient_name}}** is due by **{{feedback_deadline}}**. The rest of {{team_name}} moves on once you submit.\n\n[Write feedback]({{site_url}}/portal/feedback)',
  },
  overdue_admin: {
    label: 'Overdue alert to admins', when: 'A turn passes its deadline', variables: [...turn, 'employee_name'],
    subject: 'Overdue: {{employee_name}} in {{team_name}}',
    body: '# Feedback is overdue\n\nHi {{first_name}},\n\n**{{employee_name}}** has not submitted feedback for **{{recipient_name}}**. The deadline was {{feedback_deadline}}, and the {{team_name}} chain is paused until it is resolved.\n\n[Open feedback chains]({{site_url}}/admin/chains)',
  },
  chain_complete: {
    label: 'Chain complete', when: 'Every member has submitted', variables: [...COMMON, 'team_name'],
    subject: '{{team_name}} finished the feedback chain',
    banner: 'circle', body: '# Circle complete\n\nHi {{first_name}},\n\nEveryone in {{team_name}} has given and received feedback. We’re turning the words written about you into three T-shirt designs and will email you when they’re ready.',
  },
  notes_open: {
    label: 'Time to write', when: 'Someone can write to their teammates, when everyone chooses their own', variables: [...COMMON, 'team_name', 'teammates'],
    subject: 'Your turn: write to {{teammates}}',
    banner: 'turn', body: '# Time to write\n\nHi {{first_name}},\n\nChoose **{{teammates}}** in {{team_name}} and tell each of them what they do well. A few honest lines are enough. Your teammates are doing the same for you, and their words become your T-shirt.\n\n[Write feedback]({{site_url}}/portal/feedback)',
  },
  notes_reminder: {
    label: 'Writing reminder', when: 'Someone still has to write to teammates they chose themselves', variables: [...COMMON, 'team_name', 'teammates'],
    subject: 'Reminder: {{teammates}} to go',
    banner: 'turn', body: '# {{teammates}} to go\n\nHi {{first_name}},\n\nWrite to **{{teammates}}** in {{team_name}} and your part is done. Your T-shirt is made as soon as you have written and your teammates have written about you.\n\n[Write feedback]({{site_url}}/portal/feedback)',
  },
  notes_wanted: {
    label: 'A teammate is still waiting', when: 'Too few people are left to write to a teammate', variables: [...COMMON, 'team_name', 'recipient_name'],
    subject: 'Could you write to {{recipient_name}} too?',
    banner: 'turn', body: '# One more?\n\nHi {{first_name}},\n\nThank you for writing to your teammates. **{{recipient_name}}** has not heard from enough people yet, and cannot get a T-shirt without it. Could you write a few lines about them as well?\n\n[Write to {{recipient_name}}]({{site_url}}/portal/feedback)',
  },
  notes_ready: {
    label: 'Feedback is ready to read', when: 'Enough teammates have written about someone', variables: [...COMMON, 'team_name', 'teammates'],
    subject: '{{teammates}} wrote about you',
    banner: 'circle', body: '# Read what they wrote\n\nHi {{first_name}},\n\n**{{teammates}}** in {{team_name}} wrote about you. You can now see who wrote, and what they said.\n\n[Read my feedback]({{site_url}}/portal#about-you)',
  },
  designs_ready: {
    label: 'T-shirt released', when: 'Someone’s three designs are released', variables: [...COMMON, 'selection_deadline'],
    subject: 'Your T-shirt has been released: submit your final design',
    banner: 'designs', body: '# Your T-shirt is here to see\n\nHi {{first_name}},\n\nYour T-shirt has been released in three designs, made from what was written about you.\n\nNow submit your final design to be printed: pick one, choose your size and colour, and press **Submit for Printing** by **{{selection_deadline}}**.\n\n[Choose my T-shirt]({{site_url}}/portal/designs)',
  },
  selection_reminder: {
    label: 'Shirt selection reminder', when: 'Before the selection deadline', variables: [...COMMON, 'selection_deadline'],
    subject: 'Choose your T-shirt by {{selection_deadline}}',
    banner: 'designs', body: '# Pick your shirt\n\nHi {{first_name}},\n\nYou haven’t chosen a T-shirt yet. Orders close at **{{selection_deadline}}**.\n\n[Choose my T-shirt]({{site_url}}/portal/designs)',
  },
  shirt_submitted: {
    label: 'Shirt submitted', when: 'An employee submits for printing', variables: [...COMMON, 'selection_deadline', 'order_reference', 'shirt_summary'],
    subject: 'T-shirt order {{order_reference}} received',
    banner: 'order', body: '# Great pick\n\nHi {{first_name}},\n\nWe have your order: **{{shirt_summary}}**. Selections close at {{selection_deadline}}.\n\n[Watch the reveal]({{site_url}}/portal/reveal)',
  },
  shirt_received: {
    label: 'T-shirt has arrived', when: 'An admin marks a shirt as received', variables: [...COMMON, 'order_reference', 'shirt_summary'],
    subject: 'Your T-shirt has arrived',
    banner: 'order', body: '# It’s here\n\nHi {{first_name}},\n\nYour T-shirt is back from the printer: **{{shirt_summary}}**. Collect it from the event team and quote order {{order_reference}}.',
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

export type EmailImages = {
  /** The logo from Branding & Music, with its real proportions. */
  logo?: { src: string; width: number; height: number; withName: boolean } | null;
  banner?: { src: string; alt: string } | null;
};
type Theme = { background: string; accent: string; companyName?: string };
const DEFAULT_THEME: Theme = { background: '#071426', accent: '#a9dcff' };
/** The banners are photographed on the standard navy. With other event colours a plain header looks better. */
export const bannersFit = (theme: Theme) => theme.background.toLowerCase() === DEFAULT_THEME.background && theme.accent.toLowerCase() === DEFAULT_THEME.accent;

const SANS = "Figtree,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const POSTER = "Anton,Impact,Haettenschweiler,'Arial Narrow Bold','Arial Black',sans-serif";

/**
 * Body markup: blank line = paragraph, **bold**, and [label](link) alone on a line = button.
 * "# " on the first line = the big title under the banner; anywhere else = a large panel, used for codes.
 * Built from tables and inline styles because that is what mail apps reliably draw.
 */
export function renderEmail(template: { subject: string; body: string }, vars: Vars, theme: Theme = DEFAULT_THEME, images: EmailImages = {}) {
  const tint = emailColours(theme);
  const subject = fillIn(template.subject, vars).replace(/[\r\n]+/g, ' ').trim();
  const body = fillIn(template.body, vars);
  const safeLink = (url: string) => (/^https?:\/\//i.test(url) ? esc(url) : '#');
  const inline = (raw: string) =>
    raw.split(/(\[[^\]]+\]\([^)\s]+\)|\*\*[^*]+\*\*)/).map((part) => {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
      if (link) return `<a href="${safeLink(link[2])}" style="color:${tint.link};font-weight:600">${esc(link[1])}</a>`;
      const bold = /^\*\*([^*]+)\*\*$/.exec(part);
      return bold ? `<strong style="color:${theme.background}">${esc(bold[1])}</strong>` : esc(part);
    }).join('').replace(/\n/g, '<br>');
  const plain = (b: string) => b.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1: $2').replace(/\*\*/g, '').replace(/^# /gm, '');

  const parts = body.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const title = parts[0]?.startsWith('# ') ? parts.shift()!.slice(2) : null;
  const blocks = parts.map((b) => {
    const button = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(b);
    if (button) {
      return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:28px 0 10px"><tr><td bgcolor="${theme.background}" style="border-radius:999px;background:${theme.background}"><a href="${safeLink(button[2])}" style="display:inline-block;padding:16px 32px;font-family:${SANS};font-size:17px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px">${esc(button[1])}&nbsp;&nbsp;&rarr;</a></td></tr></table>`;
    }
    if (b.startsWith('# ')) {
      return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:22px 0"><tr><td align="center" bgcolor="${tint.panel}" style="background:${tint.panel};border-radius:18px;padding:26px 12px;font-family:${SANS};font-size:42px;line-height:1.1;font-weight:800;letter-spacing:9px;color:${theme.background}">${inline(b.slice(2))}</td></tr></table>`;
    }
    return `<p style="margin:0 0 16px">${inline(b)}</p>`;
  }).join('');

  const { logo, banner } = images;
  const company = esc(theme.companyName ?? 'Techsara');
  const shrink = logo ? Math.min(1, 44 / logo.height, 220 / logo.width) : 1;
  const name = `<span style="font-family:${SANS};font-size:21px;line-height:1.25;font-weight:800;color:#ffffff">${company}</span>`;
  const picture = logo && `<img src="${esc(logo.src)}" width="${Math.round(logo.width * shrink)}" height="${Math.round(logo.height * shrink)}" alt="${company}" style="display:block;border:0;color:#ffffff;font-family:${SANS};font-size:20px;font-weight:800">`;
  const mark = !picture ? name : !logo.withName ? picture
    : `<table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="padding-right:14px">${picture}</td><td>${name}</td></tr></table>`;
  const preheader = plain(parts.find((b) => !/^(hi|hello|dear)\b/i.test(b)) ?? '').replace(/\s+/g, ' ').slice(0, 140);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title>
<style>@media (max-width:480px){.pad{padding-left:24px!important;padding-right:24px!important}.title{font-size:38px!important}}</style></head>
<body style="margin:0;padding:0;background:${tint.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="${tint.page}" style="background:${tint.page}"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;border-radius:26px;overflow:hidden;background:#ffffff">
<tr><td class="pad" bgcolor="${theme.background}" style="background:${theme.background};padding:26px 40px 22px">${mark}</td></tr>
${banner ? `<tr><td bgcolor="${theme.background}" style="background:${theme.background};font-size:0;line-height:0"><img src="${esc(banner.src)}" width="600" alt="${esc(banner.alt)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;color:#ffffff;font-family:${SANS};font-size:16px;line-height:1.4"></td></tr>` : ''}
${title ? `<tr><td class="pad" bgcolor="${theme.background}" style="background:${theme.background};padding:${banner ? 26 : 10}px 40px 36px"><h1 class="title" style="margin:0;font-family:${POSTER};font-size:52px;line-height:1.06;font-weight:400;letter-spacing:0.5px;text-transform:uppercase;color:#ffffff">${inline(title).replaceAll(`color:${theme.background}`, 'color:#ffffff')}</h1></td></tr>` : ''}
<tr><td bgcolor="${theme.accent}" style="background:${theme.accent};height:6px;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td class="pad" style="padding:34px 40px 30px;font-family:${SANS};font-size:17px;line-height:1.6;color:#33475c">${blocks}</td></tr>
<tr><td class="pad" style="padding:0 40px 34px;font-family:${SANS};font-size:13px;line-height:1.55;color:#5d7186"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="border-top:1px solid ${tint.page};padding-top:18px"><strong style="color:#33475c">${company}</strong><br>${esc(vars.event_title ?? '')}. Sent automatically to people taking part in the event.</td></tr></table></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text: [title, ...parts].filter((x): x is string => !!x).map(plain).join('\n\n') };
}
