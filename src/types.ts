export type PetGender = 'boy' | 'girl';

export type PetRenderMode = 'classic' | 'svg' | 'swf';

export type PetActivity =
  | 'idle'
  | 'eating'
  | 'bathing'
  | 'working'
  | 'studying'
  | 'sleeping'
  | 'playing'
  | 'pomodoro';

export type AccessoryId = 'crown' | 'gradcap' | 'sunglasses' | 'santa' | 'halo';

export interface DiaryEntry {
  id: string;
  timestamp: number;
  icon: string;
  text: string;
}

export interface PetStats {
  name: string;
  gender: PetGender;
  level: number;
  exp: number;
  hunger: number;
  cleanliness: number;
  mood: number;
  energy: number;
  health: number;
  intelligence: number;
  charm: number;
  coins: number;
  activity: PetActivity;
  activityLabel?: string;
  activityRewardCoins?: number;
  activityRewardExp?: number;
  activityRewardInt?: number;
  activityRewardCharm?: number;
  activityEndsAt: number | null;
  ownedAccessories: AccessoryId[];
  equippedAccessory: AccessoryId | null;
  inventory: Record<string, number>;
  lastCheckInDate: string | null;
  checkInStreak: number;
  lastTickAt: number;
  createdAt: number;
}

export interface AIConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  persona: string;
  proactiveMinutes: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface SwfEntry {
  name: string;
  filePath: string;
  addedAt: number;
}

export interface SocialIdentity {
  petId: string;
  identityPubKey: string;
  identityPrivKey: string;
}

export interface SocialConfig {
  serverUrl: string;
  passphrase: string;
  autoConnect: boolean;
  bubbleNotify: boolean;
}

export interface PeerProfile {
  name: string;
  gender: PetGender;
  level: number;
  equippedAccessory: AccessoryId | null;
  activity: PetActivity;
  activityLabel?: string;
}

export interface PeerInfo {
  petId: string;
  online: boolean;
  lastSeenAt: number;
  profile: PeerProfile;
}

export type PeerMessageKind = 'text' | 'poke' | 'feed';

export interface FeedGiftPayload {
  itemId: string;
  itemName: string;
  itemEmoji: string;
  hunger: number;
  mood: number;
  energy?: number;
  cleanliness?: number;
  health?: number;
}

export interface PeerMessage {
  id: string;
  peerId: string;
  direction: 'in' | 'out';
  kind: PeerMessageKind;
  text: string;
  itemId?: string;
  itemName?: string;
  itemEmoji?: string;
  timestamp: number;
  status?: 'sending' | 'delivered' | 'offline' | 'failed';
}

export type SocialConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'authenticating'
  | 'connected'
  | 'error';

export interface SocialSnapshot {
  status: SocialConnectionStatus;
  error?: string;
  myPetId: string;
  peers: PeerInfo[];
}

export interface SocialSendResult {
  ok: boolean;
  msgId?: string;
  status: 'delivered' | 'offline' | 'error';
  error?: string;
}

export interface IncomingSocialEvent {
  type: 'message';
  message: PeerMessage;
  peerName: string;
  feedGift?: FeedGiftPayload;
}

export interface AppState {
  pet: PetStats;
  ai: AIConfig;
  chatHistory: ChatMessage[];
  diary: DiaryEntry[];
  swfLibrary: SwfEntry[];
  activeSwfPath: string | null;
  renderMode: PetRenderMode;
  autoWalk: boolean;
  soundEnabled: boolean;
  alwaysOnTop: boolean;
  windowPosition: { x: number; y: number } | null;
  social: SocialConfig;
  socialIdentity: SocialIdentity | null;
  peerChats: Record<string, PeerMessage[]>;
  onboardingCompleted: boolean;
}

export interface AIChatRequest {
  userMessage: string;
  pet: PetStats;
  ai: AIConfig;
  history: ChatMessage[];
  proactive?: boolean;
}

export interface AIChatResponse {
  reply: string;
  fromFallback: boolean;
  error?: string;
}

export interface WindowMetrics {
  x: number;
  y: number;
  width: number;
  height: number;
  workArea: { x: number; y: number; width: number; height: number };
}

export type WindowMode = 'compact' | 'visitor' | 'expanded' | 'expanded-visitor';

export interface ElectronAPI {
  loadState: () => Promise<AppState>;
  saveState: (state: AppState) => Promise<void>;
  setIgnoreMouseEvents: (ignore: boolean) => void;
  setWindowExpanded: (expanded: boolean) => Promise<void>;
  setWindowMode: (mode: WindowMode) => Promise<void>;
  moveWindowBy: (dx: number, dy: number) => void;
  getWindowMetrics: () => Promise<WindowMetrics | null>;
  setWindowPosition: (x: number, y: number) => void;
  setAlwaysOnTop: (value: boolean) => Promise<void>;
  hideWindow: () => void;
  openDataDir: () => Promise<void>;
  aiChat: (req: AIChatRequest) => Promise<AIChatResponse>;
  pickSwfFile: () => Promise<{ name: string; filePath: string } | null>;
  readSwfFile: (filePath: string) => Promise<Uint8Array | null>;
  getPathForFile: (file: File) => string;
  onTrayAction: (callback: (action: string) => void) => () => void;
  socialGetSnapshot: () => Promise<SocialSnapshot>;
  socialConnect: (config: SocialConfig, pet: PetStats) => Promise<{ ok: boolean; error?: string }>;
  socialDisconnect: () => Promise<void>;
  socialUpdateProfile: (pet: PetStats) => void;
  socialSendText: (targetPetId: string, text: string) => Promise<SocialSendResult>;
  socialSendPoke: (targetPetId: string) => Promise<SocialSendResult>;
  socialSendFeed: (targetPetId: string, gift: FeedGiftPayload) => Promise<SocialSendResult>;
  onSocialState: (callback: (snapshot: SocialSnapshot) => void) => () => void;
  onSocialIncoming: (callback: (event: IncomingSocialEvent) => void) => () => void;
}

export interface RufflePlayerElement extends HTMLElement {
  load: (options: {
    data?: Uint8Array | ArrayBuffer;
    url?: string;
    backgroundColor?: string | null;
    wmode?: 'window' | 'opaque' | 'transparent' | 'direct' | 'gpu';
    autoplay?: 'on' | 'off' | 'auto';
    unmuteOverlay?: 'visible' | 'hidden';
    splashScreen?: boolean;
    contextMenu?: 'on' | 'rightClickOnly' | 'off';
  }) => Promise<void>;
}

export interface RufflePublicAPI {
  newest: () => {
    createPlayer: () => RufflePlayerElement;
  };
}

declare global {
  interface Window {
    qqPetAPI?: ElectronAPI;
    RufflePlayer?: RufflePublicAPI;
  }
}
