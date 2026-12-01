# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## Desktop notifications

Users can enable browser notifications and message/call sounds from **Settings → Notifications**. Browser permission is requested only after the user enables desktop alerts. While IsanoChat is open, message and incoming-call alerts use the existing authenticated Socket.IO connection. Web Push delivers message notifications while the app is closed; push requires HTTPS (localhost is supported for development) and VAPID keys in the backend environment:

```text
VAPID_PUBLIC_KEY=<public key>
VAPID_PRIVATE_KEY=<private key>
VAPID_SUBJECT=mailto:admin@example.com
```

Generate a VAPID key pair with `npx web-push generate-vapid-keys` from the backend package. Keep the private key server-side; the authenticated notification endpoint exposes only the public key. If VAPID is not configured, desktop notifications still work while the app is connected, but not after the browser is closed. Browser permission denial and unsupported notification APIs are handled without disabling chat or calls. Incoming calls require a live signaling connection; callers are told when a recipient is unavailable. Notification sound playback is subject to browser autoplay rules.

## Call setup and TURN

The authenticated Socket.IO connection is reused for call signaling. Outgoing calls alert the other user before waiting for microphone or camera permission; SDP uses pre-created transceivers and Trickle ICE. Call history writes run asynchronously so MongoDB latency does not block incoming alerts or call acceptance. The client prefetches TURN credentials after authentication, keeps STUN as a fallback, and requests fresh credentials if ICE needs to restart.

Configure a coturn server and set these **backend-only** environment variables:

```text
TURN_URLS=turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp,turns:turn.example.com:5349?transport=tcp
TURN_SHARED_SECRET=<same-long-random-secret-configured-in-coturn>
TURN_CREDENTIAL_TTL_SECONDS=3600
```

Enable coturn's REST shared-secret authentication (`use-auth-secret` and `static-auth-secret`), set a `realm`, and configure TLS certificates for the `turns:` URL. Open the TURN listener ports and the configured relay UDP port range in the server firewall. The API generates short-lived HMAC-SHA1 credentials tied to the authenticated user; do not put the shared secret in frontend environment variables. If TURN is not configured, calls use STUN only and may fail on restrictive NATs or firewalls.

Run the app locally in two separate browser profiles with two authenticated accounts:

```powershell
cd backend
npm run dev
```

```powershell
cd frontend
$env:VITE_API_BASE_URL = "http://localhost:5000/api"
npm run dev
```

Use the call controls in each profile to verify that the receiver rings before the caller grants media permission, then accept audio and video calls, toggle microphone/speaker/camera, and confirm that ending a call releases local tracks. For TURN verification, inspect `RTCPeerConnection.getStats()` for a selected `relay` candidate pair while testing across restrictive networks; localhost or two devices on the same LAN does not verify TURN fallback. Camera/microphone access requires HTTPS outside localhost, user permission, and a supported browser. Incoming call signaling and reconnect recovery require the app to be connected; Web Push does not wake the call-signaling server when the browser is closed.
