import crypto from 'node:crypto';
import WebSocket from 'ws';
import {
  computePetId,
  createSocialIdentity,
  decryptDirectMessage,
  decryptProfile,
  derivePassphraseKeys,
  DirectPlainPayload,
  EncryptedBox,
  encryptDirectMessage,
  encryptProfile,
  generateSignedEphemeral,
  petToProfile,
  verifyPeerEphemeralKey,
} from './e2eeCrypto';
import { isAllowedRelayUrl, PET_ID_REGEX, validateFeedGiftPayload } from './security';
import {
  FeedGiftPayload,
  IncomingSocialEvent,
  PeerInfo,
  PeerMessage,
  PeerProfile,
  PetStats,
  SocialConfig,
  SocialConnectionStatus,
  SocialIdentity,
  SocialSendResult,
  SocialSnapshot,
} from './types';

export { createSocialIdentity, petToProfile };

const HEARTBEAT_MS = 25000;
const SEEN_MSG_TTL_MS = 15 * 60 * 1000;
const MAX_SEEN_MSG_IDS = 2000;
const MAX_WS_PAYLOAD_BYTES = 32 * 1024;

interface ServerPeerRecord {
  petId: string;
  identityPubKey: string;
  encryptedProfile: EncryptedBox;
  lastSeenAt: number;
  online: boolean;
  ephemeralPubKey: string | null;
  ephemeralSig: string | null;
}

interface VerifiedPeer extends PeerInfo {
  identityPubKey: string;
  ephemeralPubKey: string | null;
}

export class E2EESocialService {
  private identity: SocialIdentity;
  private config: SocialConfig | null = null;
  private currentProfile: PeerProfile | null = null;
  private lastProfileDigest = '';

  private authKey: Buffer | null = null;
  private rosterKey: Buffer | null = null;
  private ephemeralPubB64 = '';
  private ephemeralPrivKeyObj: crypto.KeyObject | null = null;
  private ephemeralSigB64 = '';

  private ws: WebSocket | null = null;
  private status: SocialConnectionStatus = 'disconnected';
  private errorMsg: string | undefined;
  private lastAuthErrorReason: string | null = null;
  private manualDisconnect = false;
  private reconnectAttempts = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  private peers = new Map<string, VerifiedPeer>();
  private seenMsgIds = new Map<string, number>();
  private pendingConnect: {
    resolve: (res: { ok: boolean; error?: string }) => void;
    timer: NodeJS.Timeout;
  } | null = null;
  private pendingAcks = new Map<
    string,
    {
      resolve: (res: SocialSendResult & { staleKey?: boolean }) => void;
      timer: NodeJS.Timeout;
    }
  >();

  private onStateChange: (snapshot: SocialSnapshot) => void;
  private onIncoming: (event: IncomingSocialEvent) => void;

  constructor(
    identity: SocialIdentity,
    callbacks: {
      onStateChange: (snapshot: SocialSnapshot) => void;
      onIncoming: (event: IncomingSocialEvent) => void;
    }
  ) {
    this.identity = identity;
    this.onStateChange = callbacks.onStateChange;
    this.onIncoming = callbacks.onIncoming;
  }

  public getIdentity(): SocialIdentity {
    return this.identity;
  }

  public getSnapshot(): SocialSnapshot {
    const peerList: PeerInfo[] = Array.from(this.peers.values())
      .filter((p) => p.petId !== this.identity.petId)
      .map((p) => ({
        petId: p.petId,
        online: p.online,
        lastSeenAt: p.lastSeenAt,
        profile: p.profile,
      }))
      .sort((a, b) => {
        if (a.online !== b.online) return a.online ? -1 : 1;
        return b.lastSeenAt - a.lastSeenAt;
      });

    return {
      status: this.status,
      error: this.errorMsg,
      myPetId: this.identity.petId,
      peers: peerList,
    };
  }

  private emitState(): void {
    this.onStateChange(this.getSnapshot());
  }

  private zeroDerivedKeys(): void {
    if (this.authKey) {
      this.authKey.fill(0);
      this.authKey = null;
    }
    if (this.rosterKey) {
      this.rosterKey.fill(0);
      this.rosterKey = null;
    }
    this.ephemeralPrivKeyObj = null;
    this.ephemeralPubB64 = '';
    this.ephemeralSigB64 = '';
  }

  private resolvePendingConnect(res: { ok: boolean; error?: string }): void {
    if (!this.pendingConnect) return;
    const p = this.pendingConnect;
    this.pendingConnect = null;
    clearTimeout(p.timer);
    p.resolve(res);
  }

  public connect(config: SocialConfig, pet: PetStats): Promise<{ ok: boolean; error?: string }> {
    this.resolvePendingConnect({ ok: false, error: 'Replaced by a newer connection request' });
    this.config = { ...config };
    this.currentProfile = petToProfile(pet);
    this.lastProfileDigest = JSON.stringify(this.currentProfile);
    this.manualDisconnect = false;
    this.errorMsg = undefined;
    this.lastAuthErrorReason = null;
    this.peers.clear();
    this.clearReconnectTimer();
    this.zeroDerivedKeys();

    const url = config.serverUrl.trim();
    const pass = config.passphrase.trim();
    if (!url || !pass) {
      this.cleanupSocket();
      this.status = 'disconnected';
      this.errorMsg = 'Please enter the server domain and shared passphrase';
      this.emitState();
      return Promise.resolve({ ok: false, error: this.errorMsg });
    }

    if (!isAllowedRelayUrl(url)) {
      this.cleanupSocket();
      this.status = 'error';
      this.errorMsg = 'Invalid relay URL: only ws:// and wss:// endpoints are allowed';
      this.emitState();
      return Promise.resolve({ ok: false, error: this.errorMsg });
    }

    try {
      const keys = derivePassphraseKeys(pass);
      this.authKey = keys.authKey;
      this.rosterKey = keys.rosterKey;
    } catch (err) {
      this.status = 'error';
      this.errorMsg = `Key derivation failed: ${err instanceof Error ? err.message : String(err)}`;
      this.emitState();
      return Promise.resolve({ ok: false, error: this.errorMsg });
    }

    this.reconnectAttempts = 0;
    return new Promise<{ ok: boolean; error?: string }>((resolve) => {
      const timer = setTimeout(() => {
        this.cleanupSocket();
        this.status = 'error';
        this.errorMsg = 'Connection timed out. Please check the domain and network.';
        this.emitState();
        this.resolvePendingConnect({
          ok: false,
          error: this.errorMsg,
        });
      }, 9000);
      this.pendingConnect = { resolve, timer };
      this.openSocket();
    });
  }

  public disconnect(): void {
    this.manualDisconnect = true;
    this.resolvePendingConnect({ ok: false, error: 'Connection cancelled' });
    this.clearReconnectTimer();
    this.cleanupSocket();
    this.zeroDerivedKeys();
    this.seenMsgIds.clear();
    this.status = 'disconnected';
    this.errorMsg = undefined;
    this.peers.clear();
    this.emitState();
  }

  public updateProfile(pet: PetStats): void {
    const nextProfile = petToProfile(pet);
    const digest = JSON.stringify(nextProfile);
    if (digest === this.lastProfileDigest) return;
    this.currentProfile = nextProfile;
    this.lastProfileDigest = digest;

    if (
      this.status === 'connected' &&
      this.ws &&
      this.ws.readyState === WebSocket.OPEN &&
      this.rosterKey
    ) {
      const encryptedProfile = encryptProfile(nextProfile, this.rosterKey, this.identity.petId);
      try {
        this.ws.send(JSON.stringify({ type: 'profile_update', encryptedProfile }));
      } catch {
        // Socket close handler manages recovery
      }
    }
  }

  public async sendText(targetPetId: string, text: string): Promise<SocialSendResult> {
    if (!PET_ID_REGEX.test(targetPetId)) {
      return { ok: false, status: 'error', error: 'Invalid recipient ID' };
    }
    const trimmed = text.trim().slice(0, 500);
    if (!trimmed) return { ok: false, status: 'error', error: 'Message cannot be empty' };
    const msgId = `m-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    return this.sendDirectPayload(targetPetId, {
      kind: 'text',
      msgId,
      text: trimmed,
      sentAt: Date.now(),
    });
  }

  public async sendPoke(targetPetId: string): Promise<SocialSendResult> {
    if (!PET_ID_REGEX.test(targetPetId)) {
      return { ok: false, status: 'error', error: 'Invalid recipient ID' };
    }
    const msgId = `p-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    return this.sendDirectPayload(targetPetId, {
      kind: 'poke',
      msgId,
      sentAt: Date.now(),
    });
  }

  public async sendFeed(targetPetId: string, gift: FeedGiftPayload): Promise<SocialSendResult> {
    if (!PET_ID_REGEX.test(targetPetId)) {
      return { ok: false, status: 'error', error: 'Invalid recipient ID' };
    }
    const sanitized = validateFeedGiftPayload(gift);
    if (!sanitized) {
      return { ok: false, status: 'error', error: 'Invalid feed gift payload' };
    }
    const msgId = `f-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    return this.sendDirectPayload(targetPetId, {
      kind: 'feed',
      msgId,
      sentAt: Date.now(),
      ...sanitized,
    });
  }

  private generateFreshEphemeral(): void {
    const eph = generateSignedEphemeral(this.identity);
    this.ephemeralPubB64 = eph.ephemeralPubB64;
    this.ephemeralPrivKeyObj = eph.ephemeralPrivKeyObj;
    this.ephemeralSigB64 = eph.ephemeralSigB64;
  }

  private openSocket(): void {
    this.cleanupSocket();
    if (!this.config || !this.authKey || !this.rosterKey || !this.currentProfile) return;

    this.generateFreshEphemeral();
    this.status = 'connecting';
    this.errorMsg = undefined;
    this.lastAuthErrorReason = null;
    this.emitState();

    let ws: WebSocket;
    try {
      ws = new WebSocket(this.config.serverUrl.trim(), {
        handshakeTimeout: 8000,
        maxPayload: MAX_WS_PAYLOAD_BYTES,
      });
    } catch (err) {
      this.status = 'error';
      this.errorMsg = `Invalid server URL: ${err instanceof Error ? err.message : String(err)}`;
      this.emitState();
      this.resolvePendingConnect({ ok: false, error: this.errorMsg });
      return;
    }

    this.ws = ws;

    ws.on('open', () => {
      if (this.ws !== ws) return;
      this.status = 'authenticating';
      this.emitState();
    });

    ws.on('message', (raw) => {
      if (this.ws !== ws) return;
      try {
        const msg = JSON.parse(raw.toString('utf-8')) as Record<string, unknown>;
        if (!msg || typeof msg !== 'object') return;
        this.handleServerMessage(ws, msg);
      } catch {
        // Ignore malformed server frame
      }
    });

    ws.on('close', (code, reasonBuf) => {
      if (this.ws !== ws) return;
      this.clearHeartbeat();
      this.rejectAllPending('Disconnected');
      this.ws = null;

      if (this.manualDisconnect) {
        this.status = 'disconnected';
        this.emitState();
        return;
      }

      const reason = reasonBuf.toString('utf-8');
      if (code === 4003) {
        this.status = 'error';
        if (!this.lastAuthErrorReason || this.lastAuthErrorReason === 'bad_passphrase') {
          this.errorMsg = 'Passphrase verification failed. Please double-check your passphrase.';
        }
        this.emitState();
        this.resolvePendingConnect({ ok: false, error: this.errorMsg });
        return;
      }
      if (code === 4002) {
        this.status = 'error';
        this.errorMsg = 'This pet identity connected from another device.';
        this.emitState();
        this.resolvePendingConnect({ ok: false, error: this.errorMsg });
        return;
      }
      if (code === 4008) {
        this.status = 'error';
        this.errorMsg = this.errorMsg || 'Server roster is full. Please contact the host.';
        this.emitState();
        this.resolvePendingConnect({ ok: false, error: this.errorMsg });
        return;
      }

      this.status = 'disconnected';
      this.errorMsg = reason
        ? `Disconnected (${code}: ${reason}), reconnecting...`
        : 'Disconnected, reconnecting...';
      this.emitState();
      this.resolvePendingConnect({ ok: false, error: this.errorMsg });
      this.scheduleReconnect();
    });

    ws.on('error', (err) => {
      if (this.ws !== ws) return;
      this.errorMsg = `Cannot reach server: ${err.message}`;
      this.emitState();
      this.resolvePendingConnect({ ok: false, error: this.errorMsg });
    });
  }

  private handleServerMessage(ws: WebSocket, msg: Record<string, unknown>): void {
    const type = msg.type;

    // Only respond to challenge during the pre-auth handshake (prevents post-auth HMAC oracle)
    if (type === 'challenge' && typeof msg.nonce === 'string') {
      if (this.status !== 'authenticating') return;
      if (!this.authKey || !this.rosterKey || !this.currentProfile) return;
      const nonce = msg.nonce;
      if (nonce.length < 16 || nonce.length > 256) return;

      const proof = crypto
        .createHmac('sha256', this.authKey)
        .update(`${nonce}|${this.identity.petId}|${this.identity.identityPubKey}|${this.ephemeralPubB64}`)
        .digest('hex');

      const encryptedProfile = encryptProfile(
        this.currentProfile,
        this.rosterKey,
        this.identity.petId
      );

      try {
        ws.send(
          JSON.stringify({
            type: 'auth',
            petId: this.identity.petId,
            identityPubKey: this.identity.identityPubKey,
            ephemeralPubKey: this.ephemeralPubB64,
            ephemeralSig: this.ephemeralSigB64,
            encryptedProfile,
            proof,
          })
        );
      } catch {
        // Handled via close/error
      }
      return;
    }

    if (type === 'auth_ok') {
      if (this.status !== 'authenticating') return;
      this.status = 'connected';
      this.errorMsg = undefined;
      this.reconnectAttempts = 0;
      this.startHeartbeat();
      this.emitState();
      this.resolvePendingConnect({ ok: true });
      return;
    }

    if (type === 'auth_error') {
      this.status = 'error';
      const reason = String(msg.reason || 'auth_failed');
      this.lastAuthErrorReason = reason;
      if (reason === 'bad_passphrase') {
        this.errorMsg = 'Incorrect passphrase rejected by server';
      } else if (reason === 'identity_mismatch') {
        this.errorMsg = 'Pet identity public key mismatch with server roster';
      } else if (reason === 'roster_full') {
        this.errorMsg = 'Server roster is full (all online slots occupied)';
      } else {
        this.errorMsg = `Auth failed: ${reason}`;
      }
      this.emitState();
      this.resolvePendingConnect({ ok: false, error: this.errorMsg });
      return;
    }

    if (this.status !== 'connected') return;

    if (type === 'roster' && Array.isArray(msg.peers)) {
      this.peers.clear();
      for (const item of msg.peers as ServerPeerRecord[]) {
        this.ingestPeerRecord(item);
      }
      this.emitState();
      return;
    }

    if (type === 'peer_update' && msg.peer && typeof msg.peer === 'object') {
      this.ingestPeerRecord(msg.peer as ServerPeerRecord);
      this.emitState();
      return;
    }

    if (type === 'ack' && typeof msg.msgId === 'string') {
      const pending = this.pendingAcks.get(msg.msgId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingAcks.delete(msg.msgId);
        if (msg.status === 'stale_key') {
          pending.resolve({
            ok: false,
            msgId: msg.msgId,
            status: 'error',
            staleKey: true,
            error: 'Friend reconnected — refreshing encryption key...',
          });
          return;
        }
        const status =
          msg.status === 'delivered' ? 'delivered' : msg.status === 'offline' ? 'offline' : 'error';
        pending.resolve({
          ok: status === 'delivered',
          msgId: msg.msgId,
          status,
          error: status === 'offline' ? 'Peer is offline — message not delivered' : undefined,
        });
      }
      return;
    }

    if (type === 'dm') {
      this.handleIncomingDm(msg);
    }
  }

  private ingestPeerRecord(raw: ServerPeerRecord): void {
    if (!this.rosterKey) return;
    if (!raw || typeof raw.petId !== 'string' || typeof raw.identityPubKey !== 'string') return;
    if (!PET_ID_REGEX.test(raw.petId)) return;
    // Verify petId binds cryptographically to identityPubKey
    if (computePetId(raw.identityPubKey) !== raw.petId) return;

    const decrypted = decryptProfile(raw.encryptedProfile, this.rosterKey, raw.petId);
    const profile: PeerProfile = decrypted ?? {
      name: `Pet-${raw.petId.slice(0, 4)}`,
      gender: 'boy',
      level: 1,
      equippedAccessory: null,
      activity: 'idle',
    };

    let verifiedEphemeral: string | null = null;
    if (
      raw.online &&
      typeof raw.ephemeralPubKey === 'string' &&
      typeof raw.ephemeralSig === 'string' &&
      verifyPeerEphemeralKey(raw.petId, raw.identityPubKey, raw.ephemeralPubKey, raw.ephemeralSig)
    ) {
      verifiedEphemeral = raw.ephemeralPubKey;
    }

    this.peers.set(raw.petId, {
      petId: raw.petId,
      identityPubKey: raw.identityPubKey,
      online: Boolean(raw.online && verifiedEphemeral),
      lastSeenAt: Number.isFinite(Number(raw.lastSeenAt)) ? Number(raw.lastSeenAt) : Date.now(),
      profile,
      ephemeralPubKey: verifiedEphemeral,
    });
  }

  private async sendDirectPayload(
    targetPetId: string,
    payload: DirectPlainPayload,
    allowKeyRetry = true
  ): Promise<SocialSendResult> {
    if (this.status !== 'connected' || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return { ok: false, status: 'error', error: 'Not connected to the relay server' };
    }
    if (!this.ephemeralPrivKeyObj || !this.ephemeralPubB64) {
      return { ok: false, status: 'error', error: 'E2EE session key not ready' };
    }
    const peer = this.peers.get(targetPetId);
    if (!peer || !peer.online || !peer.ephemeralPubKey) {
      return {
        ok: false,
        status: 'offline',
        error: 'Friend is offline — only online pets can receive messages',
      };
    }

    let envelope;
    try {
      envelope = encryptDirectMessage({
        senderIdentity: this.identity,
        senderEphemeralPriv: this.ephemeralPrivKeyObj,
        senderEphemeralPubB64: this.ephemeralPubB64,
        recipientPetId: peer.petId,
        recipientEphemeralPubB64: peer.ephemeralPubKey,
        payload,
      });
    } catch {
      return { ok: false, status: 'error', error: 'E2EE key agreement failed' };
    }

    const frame = {
      type: 'dm',
      to: peer.petId,
      toEphemeralPub: peer.ephemeralPubKey,
      ...envelope,
    };

    const result = await new Promise<SocialSendResult & { staleKey?: boolean }>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(payload.msgId);
        resolve({ ok: false, msgId: payload.msgId, status: 'error', error: 'Send timed out' });
      }, 6000);

      this.pendingAcks.set(payload.msgId, { resolve, timer });
      try {
        this.ws?.send(JSON.stringify(frame));
      } catch {
        clearTimeout(timer);
        this.pendingAcks.delete(payload.msgId);
        resolve({
          ok: false,
          msgId: payload.msgId,
          status: 'error',
          error: 'Network send failed',
        });
      }
    });

    if (result.staleKey && allowKeyRetry) {
      // Server sends a fresh peer_update right before stale_key ack; wait briefly and retry once
      await new Promise((r) => setTimeout(r, 150));
      return this.sendDirectPayload(targetPetId, payload, false);
    }

    if (result.staleKey) {
      return {
        ok: false,
        msgId: payload.msgId,
        status: 'error',
        error: 'Friend reconnected — please resend',
      };
    }

    return result;
  }

  private recordSeenMessage(msgId: string): boolean {
    const now = Date.now();
    if (this.seenMsgIds.has(msgId)) return false;
    if (this.seenMsgIds.size >= 500) {
      for (const [id, seenAt] of this.seenMsgIds.entries()) {
        if (now - seenAt > SEEN_MSG_TTL_MS) {
          this.seenMsgIds.delete(id);
        }
      }
    }
    while (this.seenMsgIds.size >= MAX_SEEN_MSG_IDS) {
      const oldest = this.seenMsgIds.keys().next().value;
      if (oldest === undefined) break;
      this.seenMsgIds.delete(oldest);
    }
    this.seenMsgIds.set(msgId, now);
    return true;
  }

  private handleIncomingDm(msg: Record<string, unknown>): void {
    if (!this.ephemeralPrivKeyObj) return;

    const from = typeof msg.from === 'string' ? msg.from : '';
    const msgId = typeof msg.msgId === 'string' ? msg.msgId : '';
    const fromEphemeralPub = typeof msg.fromEphemeralPub === 'string' ? msg.fromEphemeralPub : '';
    const iv = typeof msg.iv === 'string' ? msg.iv : '';
    const tag = typeof msg.tag === 'string' ? msg.tag : '';
    const ciphertext = typeof msg.ciphertext === 'string' ? msg.ciphertext : '';
    const sig = typeof msg.sig === 'string' ? msg.sig : '';

    if (
      !PET_ID_REGEX.test(from) ||
      from === this.identity.petId ||
      !msgId ||
      msgId.length > 128 ||
      !fromEphemeralPub ||
      !iv ||
      !tag ||
      !ciphertext ||
      !sig
    ) {
      return;
    }

    // Reject replayed message IDs immediately
    if (this.seenMsgIds.has(msgId)) return;

    const peer = this.peers.get(from);
    if (!peer || !peer.ephemeralPubKey) return;

    const payload = decryptDirectMessage({
      recipientPetId: this.identity.petId,
      recipientEphemeralPriv: this.ephemeralPrivKeyObj,
      senderPetId: from,
      senderIdentityPubKeyB64: peer.identityPubKey,
      expectedSenderEphemeralPubB64: peer.ephemeralPubKey,
      envelope: {
        msgId,
        fromEphemeralPub,
        iv,
        tag,
        ciphertext,
        sig,
      },
    });
    if (!payload) return;
    if (!this.recordSeenMessage(msgId)) return;

    const ts = payload.sentAt;
    let message: PeerMessage;
    let feedGift: FeedGiftPayload | undefined;

    if (payload.kind === 'text') {
      message = {
        id: msgId,
        peerId: from,
        direction: 'in',
        kind: 'text',
        text: payload.text,
        timestamp: ts,
        status: 'delivered',
      };
    } else if (payload.kind === 'poke') {
      message = {
        id: msgId,
        peerId: from,
        direction: 'in',
        kind: 'poke',
        text: `${peer.profile.name} poked your belly!`,
        timestamp: ts,
        status: 'delivered',
      };
    } else if (payload.kind === 'feed') {
      feedGift = {
        itemId: payload.itemId,
        itemName: payload.itemName,
        itemEmoji: payload.itemEmoji,
        hunger: payload.hunger,
        mood: payload.mood,
        energy: payload.energy,
        cleanliness: payload.cleanliness,
        health: payload.health,
      };
      message = {
        id: msgId,
        peerId: from,
        direction: 'in',
        kind: 'feed',
        text: `${peer.profile.name} treated you to ${feedGift.itemEmoji} ${feedGift.itemName}!`,
        itemId: feedGift.itemId,
        itemName: feedGift.itemName,
        itemEmoji: feedGift.itemEmoji,
        timestamp: ts,
        status: 'delivered',
      };
    } else {
      return;
    }

    this.onIncoming({
      type: 'message',
      message,
      peerName: peer.profile.name,
      feedGift,
    });
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          // Handled by close
        }
      }
    }, HEARTBEAT_MS);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    const delays = [2000, 4000, 8000, 15000, 30000];
    const delay = delays[Math.min(this.reconnectAttempts, delays.length - 1)];
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manualDisconnect) {
        this.openSocket();
      }
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private cleanupSocket(): void {
    this.clearHeartbeat();
    this.rejectAllPending('Connection reset');
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.removeAllListeners();
        old.close();
      } catch {
        // ignore
      }
    }
  }

  private rejectAllPending(reason: string): void {
    for (const [id, p] of this.pendingAcks.entries()) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, msgId: id, status: 'error', error: reason });
    }
    this.pendingAcks.clear();
  }
}
