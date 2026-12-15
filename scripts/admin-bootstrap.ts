/**
 * Create the first admin, or recover access. Run on the server itself:
 *   npm run admin:bootstrap -- --email you@techsarasolutions.com --name "Your Name"
 * Prints a sign-in link that works once and expires in 15 minutes. No password is created.
 */
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' } } });
if (!values.email || !values.name) {
  console.error('Usage: npm run admin:bootstrap -- --email you@company.com --name "Your Name"');
  process.exit(1);
}
const { createAdminLink } = await import('@/server/auth');
const { db } = await import('@/server/db');
try {
  console.log(`\nOpen this link within 15 minutes. It works once.\n\n  ${await createAdminLink(values.email, values.name)}\n`);
} finally {
  await db.$disconnect();
}
