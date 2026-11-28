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
  hunger: number;      // 0 - 100
  cleanliness: number; // 0 - 100
  mood: number;        // 0 - 100
  energy: number;      // 0 - 100
  health: number;      // 0 - 100
  intelligence: number;
  charm: number;
  coins: number;       // currency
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
  lastCheckInDate: string | null; // YYYY-MM-DD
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

// --- E2EE 1-to-1 Social Types ---
export interface SocialIdentity {
  petId: string;
  identityPubKey: string;  // Ed25519 SPKI DER base64
  identityPrivKey: string; // Ed25519 PKCS8 DER base64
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
