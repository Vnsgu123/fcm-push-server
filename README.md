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
