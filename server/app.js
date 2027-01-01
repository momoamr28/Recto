import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { db } from './db.js';
import { checkPassword, currentUser, endSession, hashPassword, sha256, startSession } from './auth.js';
import { BadInput, cleanChange, givenPassword, newPassword, username } from './validate.js';
import { overLimit } from './limits.js';
import { Busy, Full, pull, push } from './sync.js';

const MIN = 60_000;
const app = express();
app.disable('x-powered-by');
app.disable('etag');
// Vercel puts exactly one proxy in front. Set TRUST_PROXY=1 on hosts that do the same (Render, Railway).
app.set('trust proxy', process.env.VERCEL || process.env.TRUST_PROXY ? 1 : false);

app.use('/api', (req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  // Another site can't add this header without a CORS permission we never give (CSRF protection,
  // on top of the SameSite=Strict cookie).
  if (req.method !== 'GET' && req.get('X-Recto') !== '1') return res.status(403).json({ error: 'Request blocked.' });
  next();
});
app.use('/api', express.json({ limit: '1mb' }));

const fail = (res, status, error) => res.status(status).json({ error });
const TOO_MANY = 'Too many attempts. Wait a few minutes and try again.';

async function signedIn(req, res, next) {
  req.c = await db();
  req.user = await currentUser(req.c, req);
  if (!req.user) return fail(res, 401, 'Sign in to continue.');
  next();
}

function codeOk(given) {
  const wanted = process.env.SIGNUP_CODE;
  if (!wanted) return process.env.NODE_ENV !== 'production';
  return typeof given === 'string' && timingSafeEqual(sha256(given), sha256(wanted));
}

app.get('/api/me', async (req, res) => {
  const user = await currentUser(await db(), req);
  res.json({ username: user?.username ?? null, needsCode: Boolean(process.env.SIGNUP_CODE) });
});

app.post('/api/signup', async (req, res) => {
  const c = await db();
  if (await overLimit(c, `signup:${req.ip}`, 10, 60 * MIN)) return fail(res, 429, TOO_MANY);
  const name = username(req.body?.username);
  const password = newPassword(req.body?.password);
  if (process.env.NODE_ENV === 'production' && !process.env.SIGNUP_CODE) {
    return fail(res, 403, 'Sign-ups are closed. Set SIGNUP_CODE on the server to open them.');
  }
  if (!codeOk(req.body?.code)) return fail(res, 403, 'That sign-up code is not right.');
  const user = { username: name, pass: await hashPassword(password), rev: 0, createdAt: new Date() };
  try {
    await c.users.insertOne(user);
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'That username is taken.');
    throw err;
  }
  await startSession(c, res, user._id);
  res.json({ username: name });
});

app.post('/api/login', async (req, res) => {
  const c = await db();
  const name = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase().slice(0, 32) : '';
  const blocked = await Promise.all([
    overLimit(c, `login:ip:${req.ip}`, 40, 15 * MIN),
    overLimit(c, `login:both:${req.ip}:${name}`, 10, 15 * MIN),
    overLimit(c, `login:user:${name}`, 60, 15 * MIN),
  ]);
  if (blocked.includes(true)) {
    console.warn('login rate limit', { ip: req.ip });
    return fail(res, 429, TOO_MANY);
  }
  const user = await c.users.findOne({ username: name });
  if (!await checkPassword(givenPassword(req.body?.password), user?.pass)) {
    console.warn('login failed', { ip: req.ip });
    return fail(res, 401, 'Wrong username or password.');
  }
  await startSession(c, res, user._id);
  res.json({ username: user.username });
});

app.post('/api/logout', async (req, res) => {
  await endSession(await db(), req, res);
  res.json({ ok: true });
});

app.post('/api/password', signedIn, async (req, res) => {
  const { c, user } = req;
  if (await overLimit(c, `password:${user._id}`, 10, 15 * MIN)) return fail(res, 429, TOO_MANY);
  const next = newPassword(req.body?.next);
  if (!await checkPassword(givenPassword(req.body?.current), user.pass)) return fail(res, 403, 'The current password is wrong.');
  await c.users.updateOne({ _id: user._id }, { $set: { pass: await hashPassword(next) } });
  // Every other device has to sign in again.
  await c.sessions.deleteMany({ userId: user._id });
  await startSession(c, res, user._id);
  res.json({ ok: true });
});

app.post('/api/delete-account', signedIn, async (req, res) => {
  const { c, user } = req;
  if (await overLimit(c, `password:${user._id}`, 10, 15 * MIN)) return fail(res, 429, TOO_MANY);
  if (!await checkPassword(givenPassword(req.body?.password), user.pass)) return fail(res, 403, 'The password is wrong.');
  await c.items.deleteMany({ userId: user._id });
  await c.sessions.deleteMany({ userId: user._id });
  await c.users.deleteOne({ _id: user._id });
  await endSession(c, req, res);
  console.info('account deleted', { user: String(user._id) });
  res.json({ ok: true });
});

app.post('/api/sync', signedIn, async (req, res) => {
  const { c, user } = req;
  if (await overLimit(c, `sync:${user._id}`, 300, MIN)) return fail(res, 429, 'Syncing too often. It will retry shortly.');
  const { since, changes } = req.body ?? {};
  if (!Number.isSafeInteger(since) || since < 0) throw new BadInput('Invalid revision');
  if (!Array.isArray(changes) || changes.length > 500) throw new BadInput('Too many changes at once');
  const clean = new Map(changes.map(cleanChange).map((x) => [x.id, x]));
  await push(c, user._id, [...clean.values()]);
  res.json(await pull(c, user._id, since));
});

app.use('/api', (req, res) => fail(res, 404, 'Not found.'));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof BadInput) return fail(res, 400, err.message);
  if (err instanceof Busy) return fail(res, 503, 'Another device is syncing. It will retry shortly.');
  if (err instanceof Full) return fail(res, 413, 'This account is full. Delete some decks to make room.');
  if (err.type === 'entity.too.large') return fail(res, 413, 'That is too much data at once.');
  if (err.status >= 400 && err.status < 500) return fail(res, 400, 'The request could not be read.');
  console.error(err);
  fail(res, 500, 'The server had a problem. Try again in a moment.');
});

export default app;
