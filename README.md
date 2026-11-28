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
   - **Online-Only Messaging & Local History**: See everyone's live online/offline status; send 1-to-1 whispers, **Poke**, and **Feed Treats** (triggering live eating/playing animations, sound effects, and desktop speech bubbles on your friend's desktop!) only when both peers are online. Decrypted logs stay strictly on each user's local machine.
3. **Desktop Free-Roam Walk**: Toggle autonomous desktop patrol along the screen work area with automatic turning and pause-on-hover.
4. **Classic Pet Care System**: Hunger, Cleanliness, Mood, Energy, Health, Intelligence, Charm, Levels, and Coins; includes daily check-in streaks, backpack inventory, item shop, 5 permanent accessories, 3 level-gated jobs, 3 study courses, gentle cold/medicine care (no pet death), and a Pomodoro focus companion.
5. **Retro Flash Arcade & Local SWF Support**: Play bundled classic Flash mini-games offline via Ruffle WASM, or import / drag-and-drop custom `.swf` files.
6. **AI Companion Chat**: Supports OpenAI-compatible endpoints (DeepSeek, OpenAI, Moonshot/Kimi, local Ollama), quick prompts, proactive check-ins, and a growth diary timeline.

## Run Locally

```bash
npm install
npm run dev    # Development mode (Vite HMR + Electron)
npm start      # Build and launch production Electron app
```

On Windows, you can also double-click `launch-pet.vbs` (silent) or `launch-pet.bat` after running `npm run build`.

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
