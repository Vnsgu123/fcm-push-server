import express from 'express';
import { databaseId, dispatch, validId } from './notify.js';

export function createServer({ messaging, auth, db }) {
  const app = express();
  app.disable('x-powered-by');
  const pushConfigured = Boolean(auth && messaging && db);
  app.get(['/', '/health'], (req, res) => {
    res.json({ ok: true, service: 'jogai-push-webhook', status: 'ok', databaseId, pushConfigured });
  });

  async function authenticate(req, res, next) {
    const token = /^Bearer (\S+)$/i.exec(req.get('authorization') || '')?.[1];
    if (!token) return res.status(401).json({ error: 'Firebase ID token required' });
    if (!pushConfigured) return res.status(503).json({ error: 'Firebase unavailable' });
    try {
      const user = await auth.verifyIdToken(token);
      if (!validId(user.uid)) return res.sendStatus(401);
      res.locals.uid = user.uid;
    } catch {
      return res.status(401).json({ error: 'Invalid Firebase ID token' });
    }
    next();
  }

  app.post(['/send', '/notify'], authenticate, express.json({ limit: '64kb', inflate: false }), async (req, res) => {
    const raw = req.body?.notifIds ?? [req.body?.notifId];
    if (!Array.isArray(raw) || !raw.length || !raw.every(validId)) {
      return res.status(400).json({ error: 'Provide notification document IDs' });
    }
    const ids = [...new Set(raw)];
    if (ids.length > 25) return res.status(400).json({ error: 'Maximum 25 unique IDs' });
    try {
      const result = await dispatch(db, messaging, res.locals.uid, ids);
      if (!result) return res.status(403).json({ error: 'Inactive or unauthorized user' });
      res.json(result);
    } catch (err) {
      console.error('Dispatch failed', String(err.code || 'unknown').slice(0, 64));
      res.status(500).json({ error: 'Internal push dispatch error' });
    }
  });
  app.use((err, req, res, next) => {
    const status = [400, 413, 415].includes(err.status) ? err.status : 500;
    res.status(status).json({ error: 'Invalid request' });
  });
  return app;
}
