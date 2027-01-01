// Counters live in MongoDB because serverless instances don't share memory.
export async function overLimit(c, key, max, windowMs) {
  const slot = Math.floor(Date.now() / windowMs);
  const bump = () => c.limits.findOneAndUpdate(
    { _id: `${key}:${slot}` },
    { $inc: { n: 1 }, $setOnInsert: { expiresAt: new Date((slot + 1) * windowMs) } },
    { upsert: true, returnDocument: 'after' },
  );
  const doc = await bump().catch((err) => { if (err.code === 11000) return bump(); throw err; });
  return doc.n > max;
}
