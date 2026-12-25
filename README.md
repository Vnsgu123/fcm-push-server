# Jogai Android push webhook

Deploy push-server on Render with Node 22+, npm install, npm start and /health.
Set FIREBASE_SERVICE_ACCOUNT_JSON in Render only. The Admin SDK needs Firestore
read access, permission to delete invalid device token documents and FCM send permission.
The fixed Firestore database is ai-studio-android-jogaient-4347065c-eb56-4777-9481-9f67ad97685d.
Run npm ci and npm test in push-server for local tests with simulated services.

## Android

After the notification document write commits, POST to
https://fcm-push-server-3b7p.onrender.com/send (alias /notify).
Get the current Firebase user's ID token with getIdToken(false). Never log the
token or embed server credentials. The old PUSH_API_KEY is unused.

```http
Authorization: Bearer <Firebase ID token>
Content-Type: application/json; charset=UTF-8

{"notifIds":["notification-document-id"]}
```

Send up to 25 unique IDs per request. A single notifId is also accepted.
IDs are deduplicated within a request. Repeating the request can send again.
401 indicates missing or invalid authentication. 403 indicates an inactive,
missing or deleted users/{uid} or staff/{uid} record. Both require active=true.
400 indicates invalid IDs. 500 indicates a provider or dispatch error.

Only admins may dispatch assigned notifications to recipientUid. For status_change
with recipientRole admin, the caller must be an admin or assigned to the order
through assignedTo or assignedUids. Active non-deleted admins receive status changes.
The caller is excluded. Protect notification writes, roles and assignments with
Firestore rules because the server trusts stored data.

Recipients register devices under users/{uid}/fcmTokens/{sha256(token)}.
Android gets high-priority data with notifId, title, message, orderId, orderNo
and type as strings. Expired registrations are removed after FCM rejects them.

## Verify

GET /health reports local initialization only. Test with two accounts.
Sign in on the recipient device and allow notifications. Assign an order
from an admin account, then update its status from the assigned account.
Check the results array even on HTTP 200. Each item reports sent, failed
and cleaned counts or a reason such as forbidden, not_found, no_recipients
or no_tokens. Sent counts FCM acceptances. Confirm display on the device.
