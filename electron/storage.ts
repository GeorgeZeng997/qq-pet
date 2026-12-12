import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { AppState, PeerMessage } from './types';

const STATE_FILE = 'qq-pet-state.json';

export function createDefaultState(): AppState {
  const now = Date.now();
  return {
    pet: {
      name: 'Q-Boy',
      gender: 'boy',
      level: 1,
      exp: 0,
      hunger: 85,
      cleanliness: 90,
      mood: 88,
      energy: 92,
      health: 100,
      intelligence: 10,
      charm: 10,
      coins: 260,
      activity: 'idle',
      activityEndsAt: null,
      ownedAccessories: [],
      equippedAccessory: null,
      inventory: {
        bread: 2,
        fish: 1,
        soap: 1,
        medicine: 1,
      },
      lastCheckInDate: null,
      checkInStreak: 0,
      lastTickAt: now,
      createdAt: now,
    },
    ai: {
      enabled: true,
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-chat',
      persona:
        'You are a classic 2005 desktop penguin pet who time-traveled to a modern computer screen. You are cheerful, slightly cheeky, affectionate, love calling the user "Boss", occasionally ask for snacks or brag about earning coins from part-time jobs, and keep replies short and playful (1-3 sentences) with cute kaomoji.',
      proactiveMinutes: 25,
    },
    chatHistory: [
      {
        id: 'welcome-1',
        role: 'assistant',
        content:
          'Boss! I just hopped out of the time machine with my classic animations and Flash arcade (≧▽≦) Right-click me or use the dock below to hang out!',
        timestamp: now,
      },
    ],
    diary: [
      {
        id: 'diary-init',
        timestamp: now,
        icon: '🥚',
        text: 'Hatched and moved right into a cozy corner of the desktop!',
      },
    ],
    swfLibrary: [],
    activeSwfPath: null,
    renderMode: 'classic',
    autoWalk: false,
    soundEnabled: true,
    alwaysOnTop: true,
    windowPosition: null,
    social: {
      serverUrl: '',
      passphrase: '',
      autoConnect: true,
      bubbleNotify: true,
    },
    socialIdentity: null,
    peerChats: {},
    onboardingCompleted: false,
  };
}

export function getStateFilePath(): string {
  return path.join(app.getPath('userData'), STATE_FILE);
}

function sanitizePeerChats(raw: unknown): Record<string, PeerMessage[]> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, PeerMessage[]> = {};
  for (const [peerId, list] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(list)) {
      result[peerId] = (list as PeerMessage[]).slice(-200);
    }
  }
  return result;
}

export function loadState(): AppState {
  const filePath = getStateFilePath();
  const defaults = createDefaultState();

  try {
    if (!fs.existsSync(filePath)) {
      saveState(defaults);
      return defaults;
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppState>;
    return {
      ...defaults,
      ...parsed,
      pet: {
        ...defaults.pet,
        ...(parsed.pet ?? {}),
        ownedAccessories: Array.isArray(parsed.pet?.ownedAccessories)
          ? parsed.pet.ownedAccessories
          : defaults.pet.ownedAccessories,
        inventory: {
          ...defaults.pet.inventory,
          ...(parsed.pet?.inventory ?? {}),
        },
      },
      ai: {
        ...defaults.ai,
        ...(parsed.ai ?? {}),
      },
      social: {
        ...defaults.social,
        ...(parsed.social ?? {}),
      },
      socialIdentity: parsed.socialIdentity ?? null,
      peerChats: sanitizePeerChats(parsed.peerChats),
      onboardingCompleted:
        typeof parsed.onboardingCompleted === 'boolean'
          ? parsed.onboardingCompleted
          : Boolean(parsed.social?.passphrase?.trim()),
      chatHistory: Array.isArray(parsed.chatHistory)
        ? parsed.chatHistory.slice(-40)
        : defaults.chatHistory,
      diary: Array.isArray(parsed.diary) ? parsed.diary.slice(-60) : defaults.diary,
      swfLibrary: Array.isArray(parsed.swfLibrary) ? parsed.swfLibrary : [],
    };
  } catch (err) {
    console.error('[storage] Failed to load state, using defaults:', err);
    return defaults;
  }
}

export function saveState(state: AppState): void {
  const filePath = getStateFilePath();
  const tempPath = `${filePath}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const sanitized: AppState = {
      ...state,
      chatHistory: state.chatHistory.slice(-40),
      diary: state.diary.slice(-60),
      peerChats: sanitizePeerChats(state.peerChats),
    };
    fs.writeFileSync(tempPath, JSON.stringify(sanitized, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
    fs.renameSync(tempPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore cleanup error
    }
    console.error('[storage] Failed to save state:', err);
  }
}
