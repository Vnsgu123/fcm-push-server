export const databaseId = 'ai-studio-android-jogaient-4347065c-eb56-4777-9481-9f67ad97685d';

function validId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

export function mountNotify(app, parse, { auth, delivery }) {
  async function authenticate(req, res, next) {
    const token = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') || '')?.[1];
    if (!token) return res.status(401).json({ error: 'Firebase ID token required' });
    if (!auth) return res.status(503).json({ error: 'Authentication unavailable' });
    try {
      const user = await auth.verifyIdToken(token, true);
      if (!user.uid) return res.sendStatus(401);
      res.locals.uid = user.uid;
    } catch (error) {
      if (['auth/internal-error', 'auth/insufficient-permission', 'app/network-error'].includes(error.code)) {
        return res.status(503).json({ error: 'Authentication unavailable' });
      }
      return res.status(401).json({ error: 'Invalid Firebase ID token' });
    }
    next();
  }

  app.post('/notify', authenticate, parse, async (req, res) => {
    const ids = req.body?.notifIds;
    if (!Array.isArray(ids) || Object.keys(req.body).length !== 1 ||
        !ids.length || ids.length > 20 || !ids.every(validId) || new Set(ids).size !== ids.length) {
      return res.status(400).json({ error: 'Provide 1 to 20 unique notification IDs' });
    }
    if (!delivery) return res.status(503).json({ error: 'Notification delivery disabled' });
    try {
      const result = await delivery(res.locals.uid, ids);
      if (!result) return res.status(403).json({ error: 'Notification unavailable' });
      res.json(result);
    } catch {
      res.status(502).json({ error: 'Notification service unavailable' });
    }
  });
}

// Optional adapter for trusted backend-issued jobs only. Client writes to
// either collection would invalidate the authorization checks below.
export function outboxDelivery(db, messaging) {
  return async (uid, ids) => {
    const jobs = await db.runTransaction(async tx => {
      const docs = await tx.getAll(...ids.map(id => db.collection('pushOutbox').doc(id)));
      const pending = [];
      for (const doc of docs) {
        const job = doc.data();
        if (!job || job.senderUid !== uid) return null;
        if (job.state === 'sent') continue;
        if (job.state !== 'pending' || !validId(job.recipientUid) ||
            ![job.title, job.body].every(v => typeof v === 'string' && v.trim())) return null;
        const target = await tx.get(db.collection('pushRecipients').doc(job.recipientUid));
        const token = target.data()?.fcmToken;
        if (typeof token !== 'string' || !token.trim()) return null;
        pending.push({ ref: doc.ref, message: {
          token, notification: { title: job.title, body: job.body }, data: { notifId: doc.id }
        } });
      }
      // Claim before sending. Firestore can retry the transaction callback.
      for (const { ref } of pending) tx.update(ref, { state: 'sending' });
      return pending;
    });
    if (!jobs) return null;
    const results = await Promise.allSettled(jobs.map(async ({ ref, message }) => {
      try {
        await messaging.send(message);
      } catch (err) {
        await ref.update({ state: 'failed' });
        throw err;
      }
      await ref.update({ state: 'sent' });
    }));
    const failed = results.filter(r => r.status === 'rejected').length;
    return { sent: jobs.length - failed, failed, skipped: ids.length - jobs.length };
  };
}
