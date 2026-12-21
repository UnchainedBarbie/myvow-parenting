# Gmail authorization and future native apps

Gmail connections belong to the MyVow user and case. They are stored on the server. A phone, tablet, or browser does not own the connection. Communication Channels settings read that same account-level connection on every device.

## Current web pilot

- One Web application OAuth client.
- Redirect URIs:
  - `https://myvow-parenting.vercel.app/api/gmail/oauth/callback`
  - `http://localhost:3000/api/gmail/oauth/callback`
- Server environment variables: `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_TOKEN_ENCRYPTION_KEY`.
- Authorized JavaScript origins are optional for this server-side authorization-code flow. The browser never receives the client secret or refresh token.
- Refresh tokens are encrypted and stored on `gmail_connections` for `(user_id, case_id)`.
- Sync and send run only on the backend.

A parent who connects Gmail on the web can later open the same MyVow account on iOS or Android and use that existing connection. Changing devices does not require a new Gmail consent unless the token expired or was revoked.

## Future mobile launch requirements

Do not create these clients until native apps are built.

1. Create an iOS OAuth client and an Android OAuth client in the same Google Cloud project.
2. Use the system browser or platform authorization session: `ASWebAuthenticationSession` on iOS and Chrome Custom Tabs / AppAuth on Android. Do not use an embedded webview.
3. Use PKCE. The existing `gmail_oauth_states` table already stores `code_verifier` and `client_kind`.
4. Register mobile redirect handling:
   - iOS reversed client ID or universal link back into the app
   - Android App Link or custom scheme back into the app
5. After Google returns to the app, the app sends the authorization code to the MyVow backend. The backend exchanges the code, encrypts the refresh token, and stores the same account-level connection.
6. Native apps never store Gmail refresh tokens, never poll Gmail, and never send co-parent mail directly.
7. Testing-mode refresh tokens still expire after 7 days. Reconnect is an account action and restores the connection for every device.
8. Public launch still needs restricted-scope verification and annual CASA before the consent screen can leave Testing.

## Deep links to add later

- `myvow://gmail/connected`
- `https://myvow-parenting.vercel.app/settings?gmail=connected`

The web callback remains the token-exchange endpoint. Mobile callbacks only return control to the app after the backend has stored the connection.
