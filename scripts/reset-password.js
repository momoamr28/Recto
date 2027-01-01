// Forgot your password? Run: npm run reset-password -- yourname
// Needs the same .env as the site. Prints a new temporary password and signs out every device.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const { db } = await import('../server/db.js');
const { hashPassword } = await import('../server/auth.js');

const name = (process.argv[2] || '').trim().toLowerCase();
const c = await db();
const user = name && await c.users.findOne({ username: name });
if (!user) {
  console.error('No account with that username. Usage: npm run reset-password -- yourname');
  process.exitCode = 1;
} else {
  const password = randomBytes(12).toString('base64url');
  await c.users.updateOne({ _id: user._id }, { $set: { pass: await hashPassword(password) } });
  await c.sessions.deleteMany({ userId: user._id });
  console.log(`New password for ${name}: ${password}\nSign in with it, then change it in Settings.`);
}
await c.client.close();
