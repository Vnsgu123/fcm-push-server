import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { databaseId } from './notify.js';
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
const db = firebase && getFirestore(firebase, databaseId);
const port = Number(process.env.PORT || 3000);
createServer({ messaging, auth, db }).listen(port, '0.0.0.0', () => {
  console.log('Listening on port', port);
});
