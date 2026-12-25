import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from './server.js';

const key = 'x'.repeat(32);
const payload = { token: 'sample', title: 'Test', body: 'Hello' };

async function fixture(t, messaging, apiKey = key) {
  const server = createServer({ messaging, apiKey }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  return {
    health: async () => (await fetch(url + '/health')).json(),
    send: (data = payload, secret = key) => fetch(url + '/send', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    })
  };
}

test('placeholder mode keeps health available and disables delivery', async t => {
  const api = await fixture(t, null);
  assert.deepEqual(await api.health(), { status: 'ok', pushConfigured: false, notifyEnabled: false });
  assert.equal((await api.send()).status, 503);
});

test('missing secret disables delivery', async t => {
  const api = await fixture(t, {}, '');
  assert.equal((await api.send()).status, 503);
});

test('only authorized, valid requests reach Firebase', async t => {
  const sent = [];
  const api = await fixture(t, { send: async msg => { sent.push(msg); return 'test-id'; } });
  assert.equal((await api.send(payload, 'y'.repeat(32))).status, 401);
  assert.equal((await api.send({})).status, 400);
  assert.equal((await api.send({ ...payload, body: 'x'.repeat(9000) })).status, 413);
  assert.deepEqual(await (await api.send()).json(), { messageId: 'test-id' });
  assert.deepEqual(sent, [{ token: 'sample', notification: { title: 'Test', body: 'Hello' } }]);
});

test('provider errors do not expose credentials', async t => {
  const api = await fixture(t, { send: async () => { throw Error('sensitive'); } });
  const res = await api.send();
  assert.equal(res.status, 502);
  assert.doesNotMatch(await res.text(), /sensitive/);
});
