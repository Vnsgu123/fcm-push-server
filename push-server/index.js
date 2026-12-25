import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { databaseId, outboxDelivery } from './notify.js';
import { cert, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { createServer } from './server.js';

function configureFirebase(raw) {
  try {
    const account = JSON.parse(raw);
    if (!account.project_id || !account.client_email || !account.private_key) return null;
    const app = initializeApp({ credential: cert(account) });
    return app;
  } catch {
    console.warn('Check FIREBASE_SERVICE_ACCOUNT_JSON in Render.');
    return null;
  }
}

const firebase = configureFirebase(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
const messaging = firebase && getMessaging(firebase);
const auth = firebase && getAuth(firebase);
const delivery = firebase && process.env.NOTIFY_MODE === 'trusted-outbox-v1'
  ? outboxDelivery(getFirestore(firebase, databaseId), messaging) : null;
const apiKey = process.env.PUSH_API_KEY;
if (!messaging || !apiKey || apiKey.length < 32) {
  console.warn('Direct delivery disabled until Firebase and PUSH_API_KEY are configured.');
}
const port = Number(process.env.PORT || 3000);
createServer({ messaging, apiKey, auth, delivery }).listen(port, '0.0.0.0', () => {
  console.log('Listening on port', port);
});
