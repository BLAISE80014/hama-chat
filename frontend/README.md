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
