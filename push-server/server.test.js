import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from './server.js';

async function fixture(t) {
  const auth = { verifyIdToken: token => {
    if (token !== 'signed') throw Error();
    return { uid: 'alice' };
  }};
  const records = { 'users/alice': { active: true }, 'staff/alice': { active: true } };
  const db = { doc: path => ({ get: () => ({ data: () => records[path], exists: !!records[path] }) }) };
  const server = createServer({ db, auth, messaging: {} }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (body, token = 'signed', route = '/send') => fetch(url + route, {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(body)
  });
  return { records, post };
}

test('both routes verify ID tokens and deduplicate IDs', async t => {
  const { post } = await fixture(t);
  for (const route of ['/send', '/notify']) {
    const body = { notifIds: ['x','x'] };
    assert.equal((await post(body, 'bad', route)).status, 401);
    assert.deepEqual(await (await post(body, 'signed', route)).json(),
      { ok: true, results: [{ notifId: 'x', skipped: true, reason: 'not_found' }] });
  }
});

test('reject invalid paths, direct payloads and oversized batches', async t => {
  const { post } = await fixture(t);
  for (const body of [{ token: 'override' }, { notifIds: ['a/b/c'] }, { notifIds: [] },
    { notifIds: Array.from({ length: 26 }, (_, i) => String(i)) }]) {
    assert.equal((await post(body)).status, 400);
  }
});

test('require active user and staff records', async t => {
  const { records, post } = await fixture(t);
  records['users/alice'].deleted = true;
  assert.equal((await post({ notifId: 'x' })).status, 403);
  records['users/alice'].deleted = false;
  records['staff/alice'].active = false;
  assert.equal((await post({ notifId: 'x' })).status, 403);
});
