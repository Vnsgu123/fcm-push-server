import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatch } from './notify.js';

function fixture(role = 'staff') {
  const alice = { role, active: true };
  const note = { type: 'status_change', recipientRole: 'admin', orderId: 'o', orderNo: 42,
    message: 'Done', title: 'Update', recipientUid: 'untrusted' };
  const order = {};
  const records = { 'users/alice': alice, 'staff/alice': { active: true }, 'notifications/n': note, 'orders/o': order };
  const sent = [], reads = [], removed = [];
  const tokens = ['a'.repeat(50), 'a'.repeat(50)];
  const db = {
    doc: path => ({ get: () => ({ exists: !!records[path], data: () => records[path] }) }),
    collection(path) {
      if (path === 'users') {
        const users = { alice, bob: { active: true, role: 'admin' },
          deleted: { active: true, role: 'admin', deleted: true }, inactive: { active: false, role: 'admin' } };
        return {
          where(field, op, value) {
            for (const id in users) if (users[id][field] !== value) delete users[id];
            return this;
          },
          get: () => ({ docs: Object.keys(users).map(id => ({ id, data: () => users[id] })) })
        };
      }
      reads.push(path);
      return { get: () => tokens.map(token => ({ data: () => ({ token }), updateTime: 1,
        ref: { delete: options => removed.push(options) } })) };
    }
  };
  const messaging = { sendEachForMulticast: msg => {
    sent.push(msg);
    return { successCount: msg.tokens.length, failureCount: 0, responses: msg.tokens.map(() => ({})) };
  }};
  const run = async () => (await dispatch(db, messaging, 'alice', ['n'])).results[0];
  return { run, note, order, sent, reads, tokens, messaging, removed };
}

test('status requires assignment and uses admin recipients and Android data only', async () => {
  const { run, order, sent, reads } = fixture();
  assert.equal((await run()).reason, 'forbidden');
  order.assignedUids = ['alice'];
  assert.equal((await run()).sent, 1);
  assert.deepEqual(reads, ['users/bob/fcmTokens']);
  assert.deepEqual(sent[0], { tokens: ['a'.repeat(50)], android: { priority: 'high', ttl: 86400000 },
    data: { notifId: 'n', title: 'Update', message: 'Done', orderId: 'o', orderNo: '42', type: 'status_change' } });
  order.assignedUids = [];
  order.assignedTo = 'alice';
  assert.equal((await run()).sent, 1);
});

test('exclude caller and deleted or inactive admins', async () => {
  const { run, reads } = fixture('admin');
  await run();
  assert.deepEqual(reads, ['users/bob/fcmTokens']);
});

test('only admins can dispatch assignments, never to themselves', async () => {
  const staff = fixture();
  staff.note.type = 'assigned';
  assert.equal((await staff.run()).reason, 'forbidden');
  const { note, run, reads } = fixture('admin');
  note.type = 'assigned';
  note.recipientUid = 'alice';
  assert.equal((await run()).reason, 'no_recipients');
  note.recipientUid = 'worker';
  assert.equal((await run()).sent, 1);
  assert.deepEqual(reads, ['users/worker/fcmTokens']);
});

test('chunk multicast and remove stale tokens with version checks', async () => {
  const { run, messaging, tokens, removed } = fixture('admin');
  tokens.push(...Array.from({ length: 500 }, (_, i) => 'b'.repeat(50) + i));
  const sizes = [];
  messaging.sendEachForMulticast = msg => {
    sizes.push(msg.tokens.length);
    return { successCount: msg.tokens.length - 1, failureCount: 1,
      responses: [{ error: { code: 'messaging/registration-token-not-registered' } }] };
  };
  assert.deepEqual(await run(), { notifId: 'n', sent: 499, failed: 2, cleaned: 3 });
  assert.deepEqual(sizes, [500, 1]);
  assert.deepEqual(removed, Array(3).fill({ lastUpdateTime: 1 }));
});
