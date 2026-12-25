import { mountNotify } from './notify.js';
import express from 'express';
import { timingSafeEqual } from 'node:crypto';

export function createServer({ messaging, apiKey, auth, delivery }) {
  const app = express();
  app.disable('x-powered-by');
  const secret = apiKey?.length >= 32 ? Buffer.from('Bearer ' + apiKey) : null;

  app.get(['/', '/health'], (req, res) => {
    res.json({ status: 'ok', pushConfigured: Boolean(secret && messaging), notifyEnabled: Boolean(auth && delivery) });
  });

  function authorize(req, res, next) {
    if (!secret) return res.status(503).json({ error: 'Sending disabled' });
    const supplied = Buffer.from(req.get('authorization') || '');
    if (supplied.length !== secret.length || !timingSafeEqual(supplied, secret)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    if (!messaging) return res.status(503).json({ error: 'Firebase not configured' });
    next();
  }

  mountNotify(app, express.json({ limit: '8kb', inflate: false }), { auth, delivery });

  app.post('/send', authorize, express.json({ limit: '8kb', inflate: false }), async (req, res) => {
    const { token, title, body } = req.body || {};
    if (![token, title, body].every(value => typeof value === 'string' && value.trim())) {
      return res.status(400).json({ error: 'Expected nonempty token, title and body strings' });
    }
    const notification = { title, body };
    if (Buffer.byteLength(JSON.stringify({ notification })) > 4096) {
      return res.status(413).json({ error: 'Notification too large' });
    }
    try {
      const messageId = await messaging.send({ token, notification });
      res.json({ messageId });
    } catch (error) {
      if (error.code === 'messaging/registration-token-not-registered') {
        return res.status(410).json({ error: 'Device token no longer registered' });
      }
      if (['messaging/invalid-argument', 'messaging/invalid-registration-token'].includes(error.code)) {
        return res.status(400).json({ error: 'Invalid notification or device token' });
      }
      res.status(502).json({ error: 'FCM request failed' });
    }
  });

  app.use((err, req, res, next) => {
    const status = [400, 413, 415].includes(err.status) ? err.status : 500;
    res.status(status).json({ error: status === 500 ? 'Internal error' : 'Invalid request body' });
  });
  return app;
}
