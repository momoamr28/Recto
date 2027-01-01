import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const COST = { N: 2 ** 16, r: 8, p: 2, maxmem: 128 * 1024 * 1024 };
const DAY = 86_400_000;
export const SESSION_DAYS = 60;

export const sha256 = (s) => createHash('sha256').update(s).digest();

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize('NFKC'), salt, 32, COST);
  return `${salt.toString('base64')}.${key.toString('base64')}`;
}

// Checked when the username doesn't exist, so both cases take the same time.
const DUMMY = `${randomBytes(16).toString('base64')}.${randomBytes(32).toString('base64')}`;

export async function checkPassword(password, stored) {
  const [salt, key] = (stored || DUMMY).split('.').map((s) => Buffer.from(s, 'base64'));
  const got = await scryptAsync(password.normalize('NFKC'), salt, 32, COST);
  return timingSafeEqual(got, key) && Boolean(stored);
}

const secure = () => process.env.NODE_ENV === 'production';
const cookieName = () => (secure() ? '__Host-recto' : 'recto');
const cookieOptions = () => ({ httpOnly: true, secure: secure(), sameSite: 'strict', path: '/' });

export async function startSession(c, res, userId) {
  const token = randomBytes(32).toString('base64url');
  // Only the hash is stored: a leaked database doesn't hand out working sessions.
  await c.sessions.insertOne({
    _id: sha256(token).toString('hex'), userId, expiresAt: new Date(Date.now() + SESSION_DAYS * DAY),
  });
  res.cookie(cookieName(), token, { ...cookieOptions(), maxAge: SESSION_DAYS * DAY });
}

export function sessionId(req) {
  const wanted = `${cookieName()}=`;
  const part = (req.headers.cookie || '').split(/;\s*/).find((p) => p.startsWith(wanted));
  return part ? sha256(part.slice(wanted.length)).toString('hex') : null;
}

export async function currentUser(c, req) {
  const id = sessionId(req);
  const session = id && await c.sessions.findOne({ _id: id, expiresAt: { $gt: new Date() } });
  return session ? c.users.findOne({ _id: session.userId }) : null;
}

export async function endSession(c, req, res) {
  const id = sessionId(req);
  if (id) await c.sessions.deleteOne({ _id: id });
  res.clearCookie(cookieName(), cookieOptions());
}
