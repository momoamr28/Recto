import { MongoClient } from 'mongodb';

let ready;

export function db() {
  // One shared connection per server instance. A failed attempt is forgotten so the next request retries.
  ready ??= connect().catch((err) => { ready = undefined; throw err; });
  return ready;
}

async function connect() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  const client = new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const d = client.db(process.env.MONGODB_DB || 'recto');
  const c = {
    client,
    users: d.collection('users'),
    sessions: d.collection('sessions'),
    items: d.collection('items'),
    limits: d.collection('limits'),
  };
  await Promise.all([
    c.users.createIndex({ username: 1 }, { unique: true }),
    c.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    c.sessions.createIndex({ userId: 1 }),
    c.items.createIndex({ userId: 1, id: 1 }, { unique: true }),
    c.items.createIndex({ userId: 1, rev: 1 }),
    c.limits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
  return c;
}
