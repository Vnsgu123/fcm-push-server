import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from './server.js';
import { outboxDelivery } from './notify.js';

async function client(t, delivery) {
  const auth = { async verifyIdToken(token, checkRevoked) {
    assert.equal(checkRevoked, true);
    if (token !== 'test-token') throw Error('invalid');
    return { uid: 'alice' };
  }};
  const server = createServer({ auth, delivery }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  return (data, token = 'test-token') => fetch('http://127.0.0.1:' + server.address().port + '/notify', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(data)
  });
}

test('verify Firebase identity, reject payload overrides, fail closed without schema', async t => {
  const post = await client(t);
  const body = { notifIds: ['one'] };
  assert.equal((await post(body, 'bad')).status, 401);
  for (const invalid of [{ ...body, token: 'override' }, { notifIds: ['a/b'] }, { notifIds: ['x','x'] }, {}]) {
    assert.equal((await post(invalid)).status, 400);
  }
  assert.equal((await post(body)).status, 503);
});

test('authorize whole batch, resolve trusted target, prevent replay', async t => {
  const job = { senderUid: 'alice', state: 'pending', recipientUid: 'bob', title: 'Hello', body: 'Hi' };
  const data = { pushOutbox: { one: job, two: { ...job, senderUid: 'other' } },
    pushRecipients: { bob: { fcmToken: 'target' } } };
  const snapshot = ref => ({ ref, id: ref.id, data: () => ref.value });
  const db = {
    collection: name => ({ doc: id => ({ id, value: data[name][id],
      update: fields => Object.assign(data[name][id], fields) }) }),
    runTransaction: fn => fn({ getAll: (...refs) => refs.map(snapshot), get: snapshot,
      update: (ref, fields) => ref.update(fields) })
  };
  const messages = [];
  const post = await client(t, outboxDelivery(db, { send: m => messages.push(m) }));
  assert.equal((await post({ notifIds: ['one','two'] })).status, 403);
  assert.equal(job.state, 'pending');
  assert.equal(messages.length, 0);
  const request = () => post({ notifIds: ['one'] });
  assert.equal((await (await request()).json()).sent, 1);
  assert.equal((await (await request()).json()).skipped, 1);
  assert.deepEqual(messages, [{ token: 'target', notification: { title: 'Hello', body: 'Hi' }, data: { notifId: 'one' } }]);
});
