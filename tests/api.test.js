// Needs a MongoDB to talk to: TEST_MONGODB_URI=mongodb://localhost:27017 npm test
import test from 'node:test';
import assert from 'node:assert/strict';

const uri = process.env.TEST_MONGODB_URI;
test('API', { skip: !uri && 'set TEST_MONGODB_URI to run' }, async (t) => {
  Object.assign(process.env, { MONGODB_URI: uri, MONGODB_DB: `recto_test_${Date.now()}`, SIGNUP_CODE: 'sesame', NODE_ENV: 'production' });
  const { default: app } = await import('../server/app.js');
  const { db } = await import('../server/db.js');
  const c = await db();
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}/api/`;
  const call = async (path, body, cookie = '', headers = { 'X-Recto': '1' }) => {
    const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json(), raw: r.headers.get('set-cookie'), cookie: r.headers.get('set-cookie')?.split(';')[0] };
  };
  const pw = 'correct horse battery';
  const deck = (n, mtime = 1000 + n, name = `deck ${n}`) => ({ id: `d_deck00${n}`, mtime, data: { name, created: 1 } });
  t.after(async () => { server.close(); await c.client.db(process.env.MONGODB_DB).dropDatabase(); await c.client.close(); });

  assert.equal((await call('signup', { username: 'amine', password: pw, code: 'nope' })).status, 403);
  assert.equal((await call('signup', { username: 'amine', password: 'short', code: 'sesame' })).status, 400);
  assert.equal((await call('signup', { username: { $gt: '' }, password: pw, code: 'sesame' })).status, 400);
  const a = await call('signup', { username: 'Amine', password: pw, code: 'sesame' });
  assert.equal(a.status, 200);
  for (const flag of ['__Host-recto=', 'HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(a.raw.includes(flag), flag);
  assert.equal((await call('signup', { username: 'amine', password: pw, code: 'sesame' })).status, 409);
  const b = await call('signup', { username: 'sara', password: pw, code: 'sesame' });

  await t.test('blocks forged and anonymous requests', async () => {
    assert.equal((await call('sync', { since: 0, changes: [] }, a.cookie, {})).status, 403);
    assert.equal((await call('sync', { since: 0, changes: [] })).status, 401);
    assert.equal((await call('sync', { since: 0, changes: [] }, '__Host-recto=fake')).status, 401);
  });
  await t.test('two devices, newest edit wins', async () => {
    const phone = (await call('login', { username: 'amine', password: pw })).cookie;
    let r = await call('sync', { since: 0, changes: [deck(1), deck(2)] }, a.cookie);
    assert.equal(r.body.rev, 2);
    r = await call('sync', { since: 0, changes: [deck(1, 5000, 'phone name')] }, phone);
    assert.equal(r.body.items.find((x) => x.id === 'd_deck001').data.name, 'phone name');
    r = await call('sync', { since: 2, changes: [deck(1, 4000, 'older PC name')] }, a.cookie);
    assert.deepEqual(r.body.items.map((x) => x.data.name), ['phone name']);
  });
  await t.test('accounts are separate, even with the same ids', async () => {
    assert.deepEqual((await call('sync', { since: 0, changes: [] }, b.cookie)).body.items, []);
    await call('sync', { since: 0, changes: [deck(1, 9000, 'sara')] }, b.cookie);
    const r = await call('sync', { since: 0, changes: [] }, a.cookie);
    assert.equal(r.body.items.find((x) => x.id === 'd_deck001').data.name, 'phone name');
  });
  await t.test('rejects bad data and drops unknown fields', async () => {
    for (const bad of [{ ...deck(3), id: '$where' }, { ...deck(3), data: { name: { $ne: 1 }, created: 1 } }, { ...deck(3), mtime: 'x' }, null, { ...deck(3), id: '__proto__' }]) {
      assert.equal((await call('sync', { since: 0, changes: [bad] }, a.cookie)).status, 400);
    }
    assert.equal((await call('sync', { since: { $gt: 0 }, changes: [] }, a.cookie)).status, 400);
    await call('sync', { since: 0, changes: [{ ...deck(4), userId: 'x', data: { ...deck(4).data, admin: true } }] }, a.cookie);
    assert.deepEqual((await c.items.findOne({ id: 'd_deck004' })).data, { name: 'deck 4', created: 1 });
  });
  await t.test('simultaneous pushes lose nothing, and big accounts arrive in pages', async () => {
    const card = (p, i) => ({ id: `c_${p}-${String(i).padStart(6, '0')}`, mtime: 2000, data: { deck: 'd_deck001', front: 'f'.repeat(1500), back: 'b', created: 1 } });
    await Promise.all(['a', 'b', 'c', 'd', 'e'].map(async (p) => {
      const r = await call('sync', { since: 0, changes: Array.from({ length: 400 }, (_, i) => card(p, i)) }, a.cookie);
      assert.equal(r.status, 200);
    }));
    let since = 0; let pages = 0; const seen = new Set();
    for (let more = true; more;) { const r = await call('sync', { since, changes: [] }, a.cookie); r.body.items.forEach((x) => seen.add(x.id)); since = r.body.rev; more = r.body.more; pages++; }
    assert.equal([...seen].filter((x) => x[0] === 'c').length, 2000);
    assert.ok(pages > 1);
    assert.equal((await call('sync', { since: 999999, changes: [] }, a.cookie)).body.restart, true);
  });
  await t.test('changing the password signs out other devices', async () => {
    const other = (await call('login', { username: 'amine', password: pw })).cookie;
    assert.equal((await call('password', { current: 'wrong', next: `${pw}2` }, a.cookie)).status, 403);
    const r = await call('password', { current: pw, next: `${pw}2` }, a.cookie);
    assert.equal(r.status, 200);
    assert.equal((await call('sync', { since: 0, changes: [] }, other)).status, 401);
    await call('logout', {}, r.cookie);
    assert.equal((await call('sync', { since: 0, changes: [] }, r.cookie)).status, 401);
  });
  await t.test('deleting an account removes its data, password guessing is limited', async () => {
    assert.equal((await call('delete-account', { password: pw }, b.cookie)).status, 200);
    assert.equal(await c.items.countDocuments({ data: { name: 'sara', created: 1 } }), 0);
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await call('login', { username: 'ghost', password: 'x' })).status);
    assert.deepEqual([codes[0], codes.at(-1)], [401, 429]);
  });
});
