import { z } from 'zod';
import { HEX, TEXT_COLOUR, contrast } from './colour';
import { designTemplateSchema, frontTemplateSchema, ORIGINAL_FRONT, ORIGINAL_TEMPLATES } from './design-defaults';
import { SITE_SHIRT } from './garment';

const hex = z.string().regex(HEX, 'Use a 6-digit hex colour such as #a9dcff');
const iso = z.iso.datetime().nullable();

export const QUESTION_ROLES = ['headline', 'strength', 'example', 'none'] as const;

export const questionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_-]{1,40}$/i),
    prompt: z.string().trim().min(5, 'Write a fuller prompt').max(200),
    help: z.string().trim().max(200).default(''),
    role: z.enum(QUESTION_ROLES),
    minChars: z.number().int().min(1).max(1000),
    maxChars: z.number().int().min(10).max(2000),
  })
  .refine((q) => q.minChars < q.maxChars, 'The minimum length must be below the maximum');
export type Question = z.infer<typeof questionSchema>;

export { TEXT_COLOUR };

/** The welcome text until an admin writes their own. With the other method, people write to several teammates. */
const WELCOME = 'Tell one teammate what they do brilliantly. Someone is doing the same for you, and their words become your T-shirt.';
const WELCOME_OPEN = 'Tell your teammates what they do brilliantly. They are doing the same for you, and their words become your T-shirt.';
export const welcomeText = (text: string, method: 'chain' | 'open') => (method === 'open' && text === WELCOME ? WELCOME_OPEN : text);

export const settingsSchemas = {
  event: z.object({
    companyName: z.string().trim().min(2, 'Enter the company name').max(80).default('Techsara Consulting Pvt Ltd'),
    title: z.string().trim().min(2).max(80).default('Techsara Feedback Chain & T-Shirt Reveal'),
    welcomeHeading: z.string().trim().min(2).max(100).default('Good words, worn well'),
    welcomeBody: z.string().trim().max(600).default(WELCOME),
    // Said by the doll on the welcome screen. A blank line starts a smaller second paragraph.
    greeting: z.string().trim().max(300).default('Hey! Welcome {{first_name}} to {{company_name}} {{event_title}} Event.\n\nClick on the “Enter event” button to participate.'),
    greetingAloud: z.boolean().default(true),
    startsAt: iso.default(null),
    endsAt: iso.default(null),
    selectionDeadline: iso.default(null),
    timezone: z.string().refine((tz) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'Unknown time zone').default('Asia/Kolkata'),
    background: hex.refine((v) => contrast(v, TEXT_COLOUR) >= 10, 'Choose a darker background so text stays readable').default('#071426'),
    accent: hex.default('#a9dcff'),
    allowedDomains: z
      .array(z.string().trim().toLowerCase().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'Enter domains like techsarasolutions.com'))
      .min(1, 'Keep at least one allowed domain')
      .default(['techsarasolutions.com']),
  }),
  feedback: z.object({
    turnDurationMinutes: z.number().int().min(5).max(43_200).default(1440),
    reminderMinutesBefore: z.array(z.number().int().min(1).max(43_200)).max(6).default([240, 60]),
    selectionReminderHoursBefore: z.array(z.number().int().min(1).max(720)).max(6).default([48, 12]),
    questions: z
      .array(questionSchema)
      .min(1, 'Keep at least one question')
      .max(8)
      .refine((qs) => new Set(qs.map((q) => q.id)).size === qs.length, 'Question ids must be unique')
      .refine((qs) => qs.some((q) => q.role !== 'none'), 'At least one answer must feed the T-shirt design')
      .default([
        { id: 'strength', prompt: 'What is one strength they bring to the team?', help: 'A few words is perfect, such as “Calm problem solver”.', role: 'strength', minChars: 3, maxChars: 60 },
        { id: 'example', prompt: 'Share one specific example of that strength in action.', help: 'What happened, and what difference did it make?', role: 'example', minChars: 20, maxChars: 400 },
        { id: 'line', prompt: 'Write one short line we could print on their T-shirt.', help: 'Keep it kind, punchy and safe to wear in public.', role: 'headline', minChars: 5, maxChars: 70 },
      ]),
  }),
  branding: z.object({
    portalLogoId: z.string().nullable().default(null),
    // Off for logos that already spell out the company name.
    nameWithLogo: z.boolean().default(true),
    printLogoOnDarkId: z.string().nullable().default(null),
    printLogoOnLightId: z.string().nullable().default(null),
    logoWidthIn: z.number().min(1).max(14).default(4),
    logoOffsetXIn: z.number().min(-7).max(7).default(0),
    logoTopIn: z.number().min(0).max(18).default(1.5),
    siteShirt: z.object({ widthIn: z.number().min(2).max(10), xIn: z.number().min(-5).max(5), topIn: z.number().min(0).max(12), gapIn: z.number().min(0).max(3),
      // The shirt colours it changes through. Null means every colour on offer, also ones added later.
      colourIds: z.array(z.string()).max(50).nullable().default(null) }).prefault(SITE_SHIRT),
  }),
  music: z.object({
    assetId: z.string().nullable().default(null),
    enabled: z.boolean().default(false),
    playOn: z.enum(['portal', 'reveal', 'both']).default('both'),
    volume: z.number().int().min(0).max(100).default(35),
  }),
  // One key per design, so the activity log names the design that changed.
  // prefault, not default: defaults must be parsed too, or their key order reads as an edit.
  designDefaults: z.object({
    front: frontTemplateSchema.prefault(ORIGINAL_FRONT),
    design1: designTemplateSchema.prefault(ORIGINAL_TEMPLATES.design1),
    design2: designTemplateSchema.prefault(ORIGINAL_TEMPLATES.design2),
    design3: designTemplateSchema.prefault(ORIGINAL_TEMPLATES.design3),
  }),
  /** Whether a team's chain starts by itself once everyone has registered, and from when it no longer waits for the rest. */
  chains: z.object({ auto: z.boolean().default(true), startBy: iso.default(null) }),
  /**
   * How teammates give feedback. chain: one after another, round a circle. open: everybody chooses whom to write to, and
   * a T-shirt is made once someone has written to `minimum` teammates and heard from as many.
   */
  method: z.object({
    kind: z.enum(['chain', 'open']).default('chain'),
    minimum: z.number().int().min(1, 'Ask for at least one').max(10, 'Ask for at most ten').default(3),
    // From then on nobody waits any longer: whoever has heard from at least one teammate gets a T-shirt.
    finishBy: iso.default(null),
    // Hours between reminders to people who still have to write. 0 sends none.
    remindHours: z.number().int().min(0).max(168).default(24),
    prompt: z.string().trim().min(5, 'Write a fuller question').max(160).default('What do you value most about working with {{first_name}}?'),
  }),
  /** Claude turns what teammates wrote into the words and symbols on the T-shirt. Without a key, built-in rules do. */
  ai: z.object({ enabled: z.boolean().default(true), keyEnc: z.string().nullable().default(null) }),
  /** Whether finished designs go straight to employees, or wait for an admin. */
  release: z.object({ auto: z.boolean().default(true) }),
  shirtChoice: z
    .object({
      slot: z.number().int().min(1).max(3).nullable().default(null),
      colourId: z.string().nullable().default(null),
      typeId: z.string().nullable().default(null),
      designOpen: z.boolean().default(true),
      colourOpen: z.boolean().default(true),
      typeOpen: z.boolean().default(true),
      // Whether a photo can be printed on the back: one that a teammate sent with their feedback.
      photo: z.boolean().default(true),
      // Whether employees may also upload a photo of their own for it.
      ownPhoto: z.boolean().default(false),
      // Whether employees may print the words one teammate wrote them, as written. Only where everybody picks teammates.
      words: z.boolean().default(true),
      // Whether employees may make a design of their own, with their own text and image. The logo and colours stay fixed.
      own: z.boolean().default(true),
    })
    .refine((c) => c.designOpen || c.slot, 'Choose a default design before you fix it for everyone.')
    .refine((c) => c.colourOpen || c.colourId, 'Choose a default colour before you fix it for everyone.')
    .refine((c) => c.typeOpen || c.typeId, 'Choose a default shirt type before you fix it for everyone.'),
  print: z.object({
    frontWidthIn: z.number().min(4).max(20).default(12),
    frontHeightIn: z.number().min(4).max(24).default(16),
    backWidthIn: z.number().min(4).max(20).default(12),
    backHeightIn: z.number().min(4).max(24).default(16),
    marginIn: z.number().min(0).max(2).default(0.5),
    dpi: z.number().int().min(72).max(600).default(300),
  }),
  smtp: z.object({
    host: z.string().trim().max(200).default(''),
    port: z.number().int().min(1).max(65535).default(587),
    tls: z.enum(['none', 'starttls', 'tls']).default('starttls'),
    username: z.string().trim().max(200).default(''),
    passwordEnc: z.string().nullable().default(null),
    fromName: z.string().trim().max(100).regex(/^[^\r\n<>"]*$/, 'Remove quotes, brackets and line breaks').default('Techsara Events'),
    fromAddress: z.union([z.literal(''), z.email('Enter a valid From address')]).default(''),
    ratePerMinute: z.number().int().min(1).max(600).default(30),
    eventEmailsEnabled: z.boolean().default(true),
  }),
};

export type Settings = { [K in keyof typeof settingsSchemas]: z.infer<(typeof settingsSchemas)[K]> };
export type SettingKey = keyof Settings;
