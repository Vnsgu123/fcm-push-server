import { cert, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { createServer } from './server.js';

function configureFirebase(raw) {
  try {
    const account = JSON.parse(raw);
    if (!account.project_id || !account.client_email || !account.private_key) return null;
    const app = initializeApp({ credential: cert(account) });
    return getMessaging(app);
  } catch {
    console.warn('Check FIREBASE_SERVICE_ACCOUNT_JSON in Render.');
    return null;
  }
}

const messaging = configureFirebase(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
const apiKey = process.env.PUSH_API_KEY;
if (!messaging || !apiKey || apiKey.length < 32) {
  console.warn('Push delivery disabled until Firebase and PUSH_API_KEY are configured.');
}
const port = Number(process.env.PORT || 3000);
createServer({ messaging, apiKey }).listen(port, '0.0.0.0', () => {
  console.log('Listening on port', port);
});
