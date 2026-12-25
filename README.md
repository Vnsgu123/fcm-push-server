# FCM push server

Send a notification to one Firebase Cloud Messaging registration token from a trusted backend.

## Render

Use a free Node web service with root directory `push-server`, build command `npm install`, start command `npm start`, and health check `/health`. The included Blueprint describes the same setup.

In the service's Environment settings, set these two variables and redeploy.

- `FIREBASE_SERVICE_ACCOUNT_JSON` holds the complete Firebase service account JSON for the target app. Paste the file contents directly, including braces. Empty credentials keep delivery disabled.
- `PUSH_API_KEY` is a separate random secret of at least 32 characters. Keep it on trusted servers only. Anyone with this key can send notifications. Never embed it in a mobile or web client.

Keep credentials and device tokens out of Git. For local development use Node 22 or newer, set the variables in your shell, then run `npm ci`, `npm test` and `npm start` from push-server. The default port is 3000.

## API

GET /health returns status and pushConfigured. This checks local setup only. Firebase verifies credentials when a message is sent.

POST /send requires a bearer key and JSON strings for token, title and body. From a trusted server with BASE_URL and PUSH_API_KEY set, replace DEVICE_REGISTRATION_TOKEN with a test device token and run

```sh
curl --fail-with-body "$BASE_URL/send" \
  -H "Authorization: Bearer $PUSH_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"token":"DEVICE_REGISTRATION_TOKEN","title":"Test","body":"Hello"}'
```

A messageId indicates FCM accepted the request. Device delivery depends on notification permissions and client setup. HTTP 401 indicates an invalid bearer key, 410 an expired device token, and 503 missing configuration.

## Android integration (pending app schema verification)

Keep /send and PUSH_API_KEY on trusted servers only. Android should use POST /notify
with Content-Type application/json and Authorization Bearer followed by the signed-in
user's Firebase ID token. Obtain it with FirebaseAuth.currentUser.getIdToken(false).
Send only `{"notifIds":["document-id"]}`. Use 1–20 distinct IDs of up to 128 ASCII
letters, digits, underscores or hyphens. Do not log tokens.

The server verifies the token and checks revocation. HTTP 401 means authentication
failed. HTTP 400 means invalid body, 403 means the requested batch cannot be
authorized, and 503 means the route or authentication is unavailable.
GET /health reports notifyEnabled separately from pushConfigured.
A successful response includes sent, failed and skipped counts. Check failed even on HTTP 200.

### Optional trusted outbox schema

Delivery is off by default. The example adapter targets only database
`ai-studio-android-jogaient-4347065c-eb56-4777-9481-9f67ad97685d`.
It assumes a trusted backend already authorizes each event and writes
`pushOutbox/{notifId}` with senderUid, recipientUid, title, body and state pending.
`pushRecipients/{recipientUid}` holds fcmToken. Recipient IDs follow the same format as notification IDs.
Never enable NOTIFY_MODE=trusted-outbox-v1 unless this exact schema exists,
client access to both collections is denied by Firestore rules, and the issuer
validates send permissions and token ownership. Admin SDK access bypasses rules.
For other schemas adapt the server to the app's rules and model first.

The service account needs Firebase Auth user lookup, Firestore read/update and FCM send permissions.
Jobs are claimed before sending. Review failed or stuck sending records manually
before retrying since an interrupted send may already have reached FCM.
