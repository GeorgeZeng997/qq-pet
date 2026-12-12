# QQ Pet Desktop Revival (`qq-pet`)

A cross-platform nostalgic desktop penguin pet built with **Electron + React + TypeScript + Vite + Ruffle (WASM)**, featuring classic sprite-sheet animations, retro sound effects, offline Flash mini-games, AI companion chat, and **invite-only End-to-End Encrypted (E2EE) 1-to-1 whisper chat & cross-desktop pet interactions**.

## Features

1. **Floating Desktop Penguin (3 Render Modes)**
   - Frameless, transparent, always-on-top, click-through background, draggable movement, left-click petting, double-click to toggle the main panel, right-click quick menu, and system tray persistence — pure floating penguin with no cluttered dock bar.
   - Switch anytime between **Classic Sprite Atlas**, **Modern Vector Dress-Up**, and **Custom Local SWF**, plus Boy (`Q-Boy`) / Girl (`Q-Girl`) styles.
2. **Invite-Only E2EE 1-to-1 Pet Chat & Interactions**
   - **First-Launch Onboarding**: Enter your relay server domain (e.g. `pet.example.com`) and shared friends passphrase on first launch — no hardcoded server URL or secrets in the client binary.
   - **True End-to-End Encryption**: The passphrase locally derives two independent keys via `scrypt + HKDF` (`authKey` for Challenge-Response server auth, `rosterKey` for encrypted roster profiles). Each online session generates a fresh signed ephemeral X25519 keypair (authenticated with persistent Ed25519 identity keys) for **forward-secret 1-to-1 ECDH + AES-256-GCM** messaging.
   - **Zero Message Storage & Stealth Relay (`server/index.js`)**: The server only stores an opaque encrypted roster (cannot read nicknames, stats, or messages), never persists any chat messages, and returns `404 Not Found` to ordinary HTTP probes.
   - **Online-Only Messaging, Visitor Drop-Ins & Local History**: See everyone's live online/offline status; send 1-to-1 whispers, **Poke**, and **Feed Treats** only when both peers are online. When chatting, your friend's penguin walks onto your desktop wearing their real style and accessories to chat side-by-side before walking back home! Decrypted logs stay strictly on each user's local machine.
3. **Desktop Free-Roam Walk**: Toggle autonomous desktop patrol along the screen work area with automatic turning and pause-on-hover.
4. **Classic Pet Care System**: Hunger, Cleanliness, Mood, Energy, Health, Intelligence, Charm, Levels, and Coins; includes daily check-in streaks, backpack inventory, item shop, 5 permanent accessories, 3 level-gated jobs, 3 study courses, gentle cold/medicine care (no pet death), and a Pomodoro focus companion.
5. **Retro Flash Arcade & Local SWF Support**: Play bundled classic Flash mini-games offline via Ruffle WASM, or import / drag-and-drop custom `.swf` files.
6. **AI Companion Chat**: Supports OpenAI-compatible endpoints (DeepSeek, OpenAI, Moonshot/Kimi, local Ollama), quick prompts, proactive check-ins, and a growth diary timeline.

## Security Architecture

- **Hardened Electron Sandbox**: Renderer runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, strict Content-Security-Policy (no outbound renderer `connect-src` in production), blocked `<webview>` / top-level navigation, and `http(s):`-only external URL validation.
- **Main-Process Secret Isolation & IPC Validation**: Ed25519 identity private keys are redacted before `state:load` and never writable by the renderer; all IPC channels validate sender origin and argument schemas; local `.swf` loading enforces `.swf` extension, 25 MiB cap, and SWF magic-byte (`FWS`/`CWS`/`ZWS`) checks.
- **Hardened E2EE & Stealth Relay (`server/index.js`)**: Strict 12-byte IV / 16-byte AES-GCM tag enforcement, RFC 7748 all-zero X25519 secret rejection, strict clock-skew & replay protection, per-IP connection caps, auth brute-force lockout, per-session rate limiting, and automatic stale-roster / dead-socket cleanup.

## Run Locally & Test

```bash
npm install
npm run dev       # Development mode (Vite HMR + Electron)
npm start         # Build and launch production Electron app
npm run typecheck # Run strict TypeScript checks (renderer + Electron main)
npm test          # Run automated E2EE, IPC security, and relay integration tests
```

On Windows, you can also double-click `launch-pet.vbs` (silent) or `launch-pet.bat` after running `npm run build`.

## Build & Release via GitHub Actions

- **CI (`.github/workflows/ci.yml`)**: Automatically runs TypeScript checks, unit & E2EE relay integration tests (`npm test`), production Vite/Electron builds, and relay server validation on every push to `main`.
- **Windows Release (`.github/workflows/release.yml`)**: Push a tag like `v0.1.0` (or trigger manually from the Actions tab) to build a portable `QQPet-*-win-x64-portable.exe` and `QQPet-*-win-x64.zip` and attach them to GitHub Releases.
- Local Windows packaging:
  ```bash
  npm run dist:win
  ```

## Self-Host the E2EE Stealth Relay (`server/`)

1. Derive `PET_AUTH_KEY` locally from your shared passphrase (the plaintext passphrase **never** needs to touch your server):
   ```bash
   node server/index.js --derive-auth-key "your-shared-friends-passphrase"
   ```
2. Deploy `server/` behind HTTPS/WSS (e.g. Caddy or Nginx proxying `wss://pet.example.com/ws`):
   ```bash
   cd server && npm install --omit=dev
   HOST=127.0.0.1 PORT=18195 WS_PATH=/ws PET_AUTH_KEY=<64-char-hex-key> node index.js
   ```
3. Launch the desktop app and enter your domain (e.g. `pet.example.com`) and shared passphrase during the first-launch setup.

## Disclaimer

This project is intended solely for personal learning, technical research, and nostalgic non-commercial experimentation. All rights to any original nostalgic art, audio, or Flash assets belong to their respective copyright holders.
