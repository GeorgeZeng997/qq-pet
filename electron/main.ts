import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  IpcMainEvent,
  IpcMainInvokeEvent,
  Menu,
  nativeImage,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import { requestAIChat } from './aiService';
import {
  buildCspHeader,
  isSafeExternalUrl,
  isTrustedIpcUrl,
  isValidAppStatePayload,
  isValidPetStatsObject,
  isValidWindowMode,
  mergeStatePreservingSecrets,
  readValidatedSwfFile,
  redactStateForRenderer,
  validateAiChatRequest,
  validateCoordinatePair,
  validateDeltaPair,
  validateFeedGiftPayload,
  validatePetId,
  validateSendTextPayload,
  validateSocialConfig,
  WindowMode,
} from './security';
import { createSocialIdentity, E2EESocialService } from './socialService';
import { getStateFilePath, loadState, saveState } from './storage';

const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write']);

const WINDOW_SIZES: Record<WindowMode, { width: number; height: number }> = {
  compact: { width: 280, height: 320 },
  visitor: { width: 460, height: 320 },
  expanded: { width: 690, height: 560 },
  'expanded-visitor': { width: 870, height: 560 },
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let socialService: E2EESocialService | null = null;
let windowMode: WindowMode = 'compact';
let isQuitting = false;
let compactAnchor: { x: number; y: number } | null = null;
let lastProgrammaticBounds: { x: number; y: number; ts: number } | null = null;
let positionSaveTimer: NodeJS.Timeout | null = null;
let pendingPositionSave = false;

function flushWindowPositionSave(): void {
  if (positionSaveTimer) {
    clearTimeout(positionSaveTimer);
    positionSaveTimer = null;
  }
  if (!pendingPositionSave || !compactAnchor) return;
  pendingPositionSave = false;
  const current = loadState();
  current.windowPosition = { x: compactAnchor.x, y: compactAnchor.y };
  saveState(current);
}

function scheduleWindowPositionSave(): void {
  pendingPositionSave = true;
  if (positionSaveTimer) {
    clearTimeout(positionSaveTimer);
  }
  positionSaveTimer = setTimeout(() => {
    flushWindowPositionSave();
  }, 800);
}

function ensureSocialService(): E2EESocialService {
  if (socialService) return socialService;

  const saved = loadState();
  let identity = saved.socialIdentity;
  if (!identity || !identity.petId || !identity.identityPubKey || !identity.identityPrivKey) {
    identity = createSocialIdentity();
    saved.socialIdentity = identity;
    saveState(saved);
  }

  socialService = new E2EESocialService(identity, {
    onStateChange: (snapshot) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('social:state', snapshot);
      }
    },
    onIncoming: (event) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('social:incoming', event);
      }
    },
  });

  if (saved.social.autoConnect && saved.social.passphrase.trim() && saved.social.serverUrl.trim()) {
    socialService.connect(saved.social, saved.pet);
  }

  return socialService;
}

function createPenguinTrayIcon(): Electron.NativeImage {
  const size = 16;
  const buffer = Buffer.alloc(size * size * 4);

  const setPixel = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const idx = (y * size + x) * 4;
    buffer[idx] = b;
    buffer[idx + 1] = g;
    buffer[idx + 2] = r;
    buffer[idx + 3] = a;
  };

  for (let y = 1; y < 15; y++) {
    for (let x = 2; x < 14; x++) {
      const dx = (x - 7.5) / 5.5;
      const dy = (y - 8) / 6.5;
      if (dx * dx + dy * dy <= 1) {
        setPixel(x, y, 28, 34, 48, 255);
      }
      const bx = (x - 7.5) / 3.4;
      const by = (y - 9.8) / 4.0;
      if (bx * bx + by * by <= 1) {
        setPixel(x, y, 248, 250, 252, 255);
      }
    }
  }
  for (let x = 4; x <= 11; x++) {
    setPixel(x, 7, 239, 68, 68, 255);
    setPixel(x, 8, 220, 38, 38, 255);
  }
  setPixel(6, 5, 255, 255, 255, 255);
  setPixel(9, 5, 255, 255, 255, 255);
  setPixel(7, 6, 251, 191, 36, 255);
  setPixel(8, 6, 251, 191, 36, 255);

  return nativeImage.createFromBitmap(buffer, { width: size, height: size });
}

function getDefaultPosition(width: number, height: number): { x: number; y: number } {
  const { workArea } = screen.getPrimaryDisplay();
  return {
    x: workArea.x + workArea.width - width - 32,
    y: workArea.y + workArea.height - height - 20,
  };
}

function toSafeInt(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const rounded = Math.round(n);
  return rounded === 0 ? 0 : rounded;
}

function getTargetSize() {
  return WINDOW_SIZES[windowMode];
}

function setWindowPositionSafe(x: number, y: number): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { width, height } = getTargetSize();
  mainWindow.setBounds(
    {
      x: toSafeInt(x),
      y: toSafeInt(y),
      width,
      height,
    },
    false
  );
}

function clampPositionToScreen(
  x: number,
  y: number,
  width: number,
  height: number,
  keepFullyVisible = false
) {
  const display = screen.getDisplayNearestPoint({
    x: toSafeInt(x + width / 2),
    y: toSafeInt(y + height / 2),
  });
  const area = display.workArea;
  if (keepFullyVisible) {
    const maxX = Math.max(area.x, area.x + area.width - width);
    const maxY = Math.max(area.y, area.y + area.height - height);
    return {
      x: toSafeInt(Math.min(Math.max(x, area.x), maxX)),
      y: toSafeInt(Math.min(Math.max(y, area.y), maxY)),
    };
  }
  const minX = area.x - 40;
  const maxX = Math.max(minX, area.x + area.width - width + 40);
  const minY = area.y;
  const maxY = Math.max(minY, area.y + area.height - height + 20);
  return {
    x: toSafeInt(Math.min(Math.max(x, minX), maxX)),
    y: toSafeInt(Math.min(Math.max(y, minY), maxY)),
  };
}

function createWindow(): void {
  const saved = loadState();
  const compact = WINDOW_SIZES.compact;
  const pos = saved.windowPosition ?? getDefaultPosition(compact.width, compact.height);
  const safePos = clampPositionToScreen(pos.x, pos.y, compact.width, compact.height, false);
  compactAnchor = { x: safePos.x, y: safePos.y };

  mainWindow = new BrowserWindow({
    width: compact.width,
    height: compact.height,
    x: safePos.x,
    y: safePos.y,
    transparent: true,
    frame: false,
    resizable: false,
    hasShadow: false,
    skipTaskbar: false,
    alwaysOnTop: saved.alwaysOnTop,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;

  // Block popups and untrusted external URL protocol schemes (e.g. Flash getURL or injected links)
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      shell.openExternal(url).catch((err) => {
        console.error('[security] Failed to open external URL:', err);
      });
    }
    return { action: 'deny' };
  });

  // Block top-level navigation away from our bundled app / dev server
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedIpcUrl(targetUrl, devUrl)) {
      event.preventDefault();
    }
  });

  // Never allow attaching <webview> tags
  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  if (saved.alwaysOnTop) {
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.focus();
    if (saved.alwaysOnTop) {
      mainWindow?.setAlwaysOnTop(true, 'screen-saver');
    }
    if (saved.onboardingCompleted) {
      mainWindow?.setIgnoreMouseEvents(true, { forward: true });
    }
  });

  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('moved', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const [x, y] = mainWindow.getPosition();
    if (
      lastProgrammaticBounds &&
      lastProgrammaticBounds.x === x &&
      lastProgrammaticBounds.y === y &&
      Date.now() - lastProgrammaticBounds.ts < 500
    ) {
      return;
    }
    const curSize = getTargetSize();
    const compactSize = WINDOW_SIZES.compact;
    compactAnchor = {
      x: toSafeInt(x + (curSize.width - compactSize.width)),
      y: toSafeInt(y + (curSize.height - compactSize.height)),
    };
    scheduleWindowPositionSave();
  });
}

function setupTray(): void {
  tray = new Tray(createPenguinTrayIcon());
  tray.setToolTip('QQ Pet · Desktop Revival');

  const buildMenu = () => {
    const onTop = mainWindow?.isAlwaysOnTop() ?? true;
    return Menu.buildFromTemplate([
      {
        label: 'Show / Focus Penguin',
        click: () => {
          mainWindow?.show();
          mainWindow?.focus();
        },
      },
      {
        label: 'Open Main Panel',
        click: () => {
          mainWindow?.show();
          mainWindow?.focus();
          mainWindow?.webContents.send('tray:action', 'open-panel');
        },
      },
      {
        label: 'E2EE Friends',
        click: () => {
          mainWindow?.show();
          mainWindow?.focus();
          mainWindow?.webContents.send('tray:action', 'open-friends');
        },
      },
      { type: 'separator' },
      {
        label: 'Always on Top',
        type: 'checkbox',
        checked: onTop,
        click: (item) => {
          mainWindow?.setAlwaysOnTop(item.checked, 'screen-saver');
          const s = loadState();
          s.alwaysOnTop = item.checked;
          saveState(s);
          mainWindow?.webContents.send('tray:action', item.checked ? 'pin-on' : 'pin-off');
        },
      },
      {
        label: 'Toggle Desktop Walk',
        click: () => {
          mainWindow?.show();
          mainWindow?.webContents.send('tray:action', 'toggle-walk');
        },
      },
      {
        label: 'Reset to Bottom-Right',
        click: () => {
          if (!mainWindow) return;
          const compactSize = WINDOW_SIZES.compact;
          const curSize = getTargetSize();
          const defaultCompact = getDefaultPosition(compactSize.width, compactSize.height);
          compactAnchor = { x: defaultCompact.x, y: defaultCompact.y };
          const targetPos = clampPositionToScreen(
            defaultCompact.x + (compactSize.width - curSize.width),
            defaultCompact.y + (compactSize.height - curSize.height),
            curSize.width,
            curSize.height,
            windowMode !== 'compact'
          );
          lastProgrammaticBounds = { x: targetPos.x, y: targetPos.y, ts: Date.now() };
          setWindowPositionSafe(targetPos.x, targetPos.y);
          scheduleWindowPositionSave();
          mainWindow.show();
        },
      },
      { type: 'separator' },
      {
        label: 'Open Save Data Folder',
        click: () => {
          shell.showItemInFolder(getStateFilePath());
        },
      },
      {
        label: 'Quit QQ Pet',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
  };

  tray.setContextMenu(buildMenu());
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
      mainWindow.focus();
    } else {
      mainWindow.show();
    }
  });
  tray.on('right-click', () => {
    tray?.setContextMenu(buildMenu());
    tray?.popUpContextMenu();
  });
}

function setupSessionSecurity(): void {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const cspHeader = buildCspHeader(devUrl);

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return ALLOWED_PERMISSIONS.has(permission);
  });

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders: Record<string, string | string[]> = {
      ...(details.responseHeaders ?? {}),
    };
    for (const key of Object.keys(responseHeaders)) {
      if (key.toLowerCase() === 'content-security-policy') {
        delete responseHeaders[key];
      }
    }
    responseHeaders['Content-Security-Policy'] = [cspHeader];
    callback({ responseHeaders });
  });
}

function isTrustedIpcSender(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (event.sender !== mainWindow.webContents) return false;
  const frameUrl = event.senderFrame?.url ?? event.sender.getURL();
  return isTrustedIpcUrl(frameUrl, process.env.VITE_DEV_SERVER_URL);
}

function registerIpcHandlers(): void {
  ipcMain.handle('state:load', (event) => {
    if (!isTrustedIpcSender(event)) throw new Error('Unauthorized IPC sender');
    const svc = ensureSocialService();
    const state = loadState();
    if (!state.socialIdentity) {
      state.socialIdentity = svc.getIdentity();
      saveState(state);
    }
    return redactStateForRenderer(state);
  });

  ipcMain.handle('state:save', (event, state: unknown) => {
    if (!isTrustedIpcSender(event)) return;
    if (!isValidAppStatePayload(state)) return;
    // Always preserve main-process-managed identity (including private key) and live windowPosition
    const existing = loadState();
    const next = mergeStatePreservingSecrets(state, existing, compactAnchor);
    saveState(next);
  });

  ipcMain.on('window:ignore-mouse', (event, ignore: unknown) => {
    if (!isTrustedIpcSender(event) || typeof ignore !== 'boolean') return;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setIgnoreMouseEvents(ignore, { forward: true });
  });

  ipcMain.on('window:move-by', (event, payload: unknown) => {
    if (!isTrustedIpcSender(event)) return;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const delta = validateDeltaPair(payload);
    if (!delta) return;
    const [x, y] = mainWindow.getPosition();
    setWindowPositionSafe(x + delta.dx, y + delta.dy);
  });

  ipcMain.on('window:set-position', (event, payload: unknown) => {
    if (!isTrustedIpcSender(event)) return;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const coords = validateCoordinatePair(payload);
    if (!coords) return;
    setWindowPositionSafe(coords.x, coords.y);
  });

  ipcMain.handle('window:get-metrics', (event) => {
    if (!isTrustedIpcSender(event)) return null;
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const [x, y] = mainWindow.getPosition();
    const [width, height] = mainWindow.getSize();
    const display = screen.getDisplayNearestPoint({ x, y });
    return {
      x,
      y,
      width,
      height,
      workArea: display.workArea,
    };
  });

  const applyWindowMode = (nextMode: WindowMode) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (windowMode === nextMode) return;
    const prevMode = windowMode;
    const prevSize = WINDOW_SIZES[prevMode];
    const compactSize = WINDOW_SIZES.compact;

    if (!compactAnchor) {
      const [curX, curY] = mainWindow.getPosition();
      compactAnchor = {
        x: toSafeInt(curX + (prevSize.width - compactSize.width)),
        y: toSafeInt(curY + (prevSize.height - compactSize.height)),
      };
    }

    windowMode = nextMode;
    const target = WINDOW_SIZES[nextMode];
    const desiredX = compactAnchor.x + (compactSize.width - target.width);
    const desiredY = compactAnchor.y + (compactSize.height - target.height);
    const clamped = clampPositionToScreen(
      desiredX,
      desiredY,
      target.width,
      target.height,
      nextMode !== 'compact'
    );

    lastProgrammaticBounds = { x: clamped.x, y: clamped.y, ts: Date.now() };
    mainWindow.setBounds(
      {
        x: clamped.x,
        y: clamped.y,
        width: target.width,
        height: target.height,
      },
      false
    );
  };

  ipcMain.handle('window:set-mode', (event, mode: unknown) => {
    if (!isTrustedIpcSender(event)) return;
    if (isValidWindowMode(mode)) {
      applyWindowMode(mode);
    }
  });

  ipcMain.handle('window:set-expanded', (event, expanded: unknown) => {
    if (!isTrustedIpcSender(event) || typeof expanded !== 'boolean') return;
    applyWindowMode(expanded ? 'expanded' : 'compact');
  });

  ipcMain.handle('window:set-always-on-top', (event, value: unknown) => {
    if (!isTrustedIpcSender(event) || typeof value !== 'boolean') return;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setAlwaysOnTop(value, 'screen-saver');
  });

  ipcMain.on('window:hide', (event) => {
    if (!isTrustedIpcSender(event)) return;
    mainWindow?.hide();
  });

  ipcMain.handle('app:open-data-dir', (event) => {
    if (!isTrustedIpcSender(event)) return;
    shell.showItemInFolder(getStateFilePath());
  });

  ipcMain.handle('ai:chat', (event, req: unknown) => {
    if (!isTrustedIpcSender(event)) {
      return { reply: 'Unauthorized request', fromFallback: true, error: 'Unauthorized IPC sender' };
    }
    const validated = validateAiChatRequest(req);
    if (!validated) {
      return { reply: 'Invalid AI chat request', fromFallback: true, error: 'Invalid AI chat payload' };
    }
    return requestAIChat(validated);
  });

  ipcMain.handle('swf:pick-file', async (event) => {
    if (!isTrustedIpcSender(event) || !mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Classic Flash (.swf) Asset',
      filters: [{ name: 'Flash Animation (*.swf)', extensions: ['swf'] }],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    const filePath = result.filePaths[0];
    return {
      name: path.basename(filePath),
      filePath,
    };
  });

  ipcMain.handle('swf:read-file', (event, filePath: unknown) => {
    if (!isTrustedIpcSender(event)) return null;
    return readValidatedSwfFile(filePath);
  });

  // --- E2EE Social IPC ---
  ipcMain.handle('social:get-snapshot', (event) => {
    if (!isTrustedIpcSender(event)) {
      return { status: 'disconnected', myPetId: '', peers: [] };
    }
    return ensureSocialService().getSnapshot();
  });

  ipcMain.handle('social:connect', (event, payload: unknown) => {
    if (!isTrustedIpcSender(event)) return { ok: false, error: 'Unauthorized IPC sender' };
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'Invalid connect payload' };
    }
    const p = payload as { config?: unknown; pet?: unknown };
    const config = validateSocialConfig(p.config);
    if (!config || !isValidPetStatsObject(p.pet)) {
      return { ok: false, error: 'Invalid server configuration or pet profile' };
    }
    return ensureSocialService().connect(config, p.pet);
  });

  ipcMain.handle('social:disconnect', (event) => {
    if (!isTrustedIpcSender(event)) return;
    ensureSocialService().disconnect();
  });

  ipcMain.on('social:update-profile', (event, pet: unknown) => {
    if (!isTrustedIpcSender(event) || !isValidPetStatsObject(pet)) return;
    ensureSocialService().updateProfile(pet);
  });

  ipcMain.handle('social:send-text', (event, payload: unknown) => {
    if (!isTrustedIpcSender(event)) {
      return { ok: false, status: 'error' as const, error: 'Unauthorized IPC sender' };
    }
    const validated = validateSendTextPayload(payload);
    if (!validated) {
      return { ok: false, status: 'error' as const, error: 'Invalid recipient or message payload' };
    }
    return ensureSocialService().sendText(validated.targetPetId, validated.text);
  });

  ipcMain.handle('social:send-poke', (event, payload: unknown) => {
    if (!isTrustedIpcSender(event)) {
      return { ok: false, status: 'error' as const, error: 'Unauthorized IPC sender' };
    }
    const targetPetId =
      payload && typeof payload === 'object'
        ? validatePetId((payload as { targetPetId?: unknown }).targetPetId)
        : null;
    if (!targetPetId) {
      return { ok: false, status: 'error' as const, error: 'Invalid recipient ID' };
    }
    return ensureSocialService().sendPoke(targetPetId);
  });

  ipcMain.handle('social:send-feed', (event, payload: unknown) => {
    if (!isTrustedIpcSender(event)) {
      return { ok: false, status: 'error' as const, error: 'Unauthorized IPC sender' };
    }
    if (!payload || typeof payload !== 'object') {
      return { ok: false, status: 'error' as const, error: 'Invalid feed payload' };
    }
    const p = payload as { targetPetId?: unknown; gift?: unknown };
    const targetPetId = validatePetId(p.targetPetId);
    const gift = validateFeedGiftPayload(p.gift);
    if (!targetPetId || !gift) {
      return { ok: false, status: 'error' as const, error: 'Invalid recipient or treat payload' };
    }
    return ensureSocialService().sendFeed(targetPetId, gift);
  });
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    setupSessionSecurity();
    registerIpcHandlers();
    createWindow();
    setupTray();
    ensureSocialService();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    flushWindowPositionSave();
    socialService?.disconnect();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
