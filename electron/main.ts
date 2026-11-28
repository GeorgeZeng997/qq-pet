import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  shell,
  Tray,
} from 'electron';
import { requestAIChat } from './aiService';
import { createSocialIdentity, E2EESocialService } from './socialService';
import { getStateFilePath, loadState, saveState } from './storage';
import { AIChatRequest, AppState, FeedGiftPayload, PetStats, SocialConfig } from './types';

type WindowMode = 'compact' | 'visitor' | 'expanded' | 'expanded-visitor';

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
      sandbox: false,
    },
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

  const devUrl = process.env.VITE_DEV_SERVER_URL;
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

function registerIpcHandlers(): void {
  ipcMain.handle('state:load', () => {
    const svc = ensureSocialService();
    const state = loadState();
    if (!state.socialIdentity) {
      state.socialIdentity = svc.getIdentity();
      saveState(state);
    }
    return state;
  });

  ipcMain.handle('state:save', (_event, state: AppState) => {
    // Preserve main-process-managed identity and live windowPosition so renderer ticks never clobber them
    const existing = loadState();
    const next: AppState = {
      ...state,
      socialIdentity: state.socialIdentity ?? existing.socialIdentity,
      windowPosition: compactAnchor ?? existing.windowPosition,
    };
    saveState(next);
  });

  ipcMain.on('window:ignore-mouse', (_event, ignore: boolean) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setIgnoreMouseEvents(ignore, { forward: true });
  });

  ipcMain.on('window:move-by', (_event, payload: { dx?: number; dy?: number } | null) => {
    if (!mainWindow || mainWindow.isDestroyed() || !payload) return;
    const dx = Number(payload.dx);
    const dy = Number(payload.dy);
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const [x, y] = mainWindow.getPosition();
    setWindowPositionSafe(x + dx, y + dy);
  });

  ipcMain.on('window:set-position', (_event, payload: { x?: number; y?: number } | null) => {
    if (!mainWindow || mainWindow.isDestroyed() || !payload) return;
    const x = Number(payload.x);
    const y = Number(payload.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    setWindowPositionSafe(x, y);
  });

  ipcMain.handle('window:get-metrics', () => {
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

  ipcMain.handle('window:set-mode', (_event, mode: WindowMode) => {
    if (mode in WINDOW_SIZES) {
      applyWindowMode(mode);
    }
  });

  ipcMain.handle('window:set-expanded', (_event, expanded: boolean) => {
    applyWindowMode(expanded ? 'expanded' : 'compact');
  });

  ipcMain.handle('window:set-always-on-top', (_event, value: boolean) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setAlwaysOnTop(value, 'screen-saver');
  });

  ipcMain.on('window:hide', () => {
    mainWindow?.hide();
  });

  ipcMain.handle('app:open-data-dir', () => {
    shell.showItemInFolder(getStateFilePath());
  });

  ipcMain.handle('ai:chat', (_event, req: AIChatRequest) => requestAIChat(req));

  ipcMain.handle('swf:pick-file', async () => {
    if (!mainWindow) return null;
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

  ipcMain.handle('swf:read-file', (_event, filePath: string) => {
    try {
      if (!filePath || !fs.existsSync(filePath)) return null;
      return fs.readFileSync(filePath);
    } catch (err) {
      console.error('[swf] Failed to read SWF file:', err);
      return null;
    }
  });

  // --- E2EE Social IPC ---
  ipcMain.handle('social:get-snapshot', () => ensureSocialService().getSnapshot());

  ipcMain.handle(
    'social:connect',
    (_event, payload: { config: SocialConfig; pet: PetStats }) => {
      return ensureSocialService().connect(payload.config, payload.pet);
    }
  );

  ipcMain.handle('social:disconnect', () => {
    ensureSocialService().disconnect();
  });

  ipcMain.on('social:update-profile', (_event, pet: PetStats) => {
    ensureSocialService().updateProfile(pet);
  });

  ipcMain.handle(
    'social:send-text',
    (_event, payload: { targetPetId: string; text: string }) => {
      return ensureSocialService().sendText(payload.targetPetId, payload.text);
    }
  );

  ipcMain.handle('social:send-poke', (_event, payload: { targetPetId: string }) => {
    return ensureSocialService().sendPoke(payload.targetPetId);
  });

  ipcMain.handle(
    'social:send-feed',
    (_event, payload: { targetPetId: string; gift: FeedGiftPayload }) => {
      return ensureSocialService().sendFeed(payload.targetPetId, payload.gift);
    }
  );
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
