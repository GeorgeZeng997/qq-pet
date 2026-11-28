import crypto from 'node:crypto';
import WebSocket from 'ws';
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

const KDF_SALT = 'qq-pet-e2ee-v1-salt';
const AUTH_HKDF_INFO = 'qq-pet-server-auth-v1';
const ROSTER_HKDF_INFO = 'qq-pet-roster-enc-v1';
const DM_HKDF_INFO = 'qq-pet-dm-v1';
const HEARTBEAT_MS = 25000;
const SEEN_MSG_TTL_MS = 15 * 60 * 1000;
const MAX_SEEN_MSG_IDS = 2000;
const MAX_MSG_CLOCK_SKEW_MS = 10 * 60 * 1000;

interface EncryptedBox {
  iv: string;
  tag: string;
  data: string;
}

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

type DirectPlainPayload =
  | { kind: 'text'; msgId: string; text: string; sentAt: number }
  | { kind: 'poke'; msgId: string; sentAt: number }
  | ({ kind: 'feed'; msgId: string; sentAt: number } & FeedGiftPayload);

export function createSocialIdentity(): SocialIdentity {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubDer = publicKey.export({ format: 'der', type: 'spki' });
  const privDer = privateKey.export({ format: 'der', type: 'pkcs8' });
  const petId = crypto.createHash('sha256').update(pubDer).digest('hex').slice(0, 16);
  return {
    petId,
    identityPubKey: pubDer.toString('base64'),
    identityPrivKey: privDer.toString('base64'),
  };
}

function derivePassphraseKeys(passphrase: string): { authKey: Buffer; rosterKey: Buffer } {
  const normalized = passphrase.trim();
  const master = crypto.scryptSync(normalized, KDF_SALT, 32, { N: 16384, r: 8, p: 1 });
  const authKey = Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(0), AUTH_HKDF_INFO, 32));
  const rosterKey = Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(0), ROSTER_HKDF_INFO, 32));
  return { authKey, rosterKey };
}

function computePetId(identityPubKeyB64: string): string {
  const der = Buffer.from(identityPubKeyB64, 'base64');
  return crypto.createHash('sha256').update(der).digest('hex').slice(0, 16);
}

function encryptProfile(profile: PeerProfile, rosterKey: Buffer, petId: string): EncryptedBox {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', rosterKey, iv);
  cipher.setAAD(Buffer.from(petId, 'utf-8'));
  const enc = Buffer.concat([cipher.update(JSON.stringify(profile), 'utf-8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: enc.toString('base64'),
  };
}

function decryptProfile(box: EncryptedBox, rosterKey: Buffer, petId: string): PeerProfile | null {
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      rosterKey,
      Buffer.from(box.iv, 'base64')
    );
    decipher.setAAD(Buffer.from(petId, 'utf-8'));
    decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
    const raw = Buffer.concat([
      decipher.update(Buffer.from(box.data, 'base64')),
      decipher.final(),
    ]).toString('utf-8');
    const parsed = JSON.parse(raw) as Partial<PeerProfile>;
    return {
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.slice(0, 20) : 'Mystery Pet',
      gender: parsed.gender === 'girl' ? 'girl' : 'boy',
      level: Number.isFinite(parsed.level) ? Number(parsed.level) : 1,
      equippedAccessory: parsed.equippedAccessory ?? null,
      activity: parsed.activity ?? 'idle',
      activityLabel: parsed.activityLabel,
    };
  } catch {
    return null;
  }
}

export function petToProfile(pet: PetStats): PeerProfile {
  return {
    name: pet.name,
    gender: pet.gender,
    level: pet.level,
    equippedAccessory: pet.equippedAccessory,
    activity: pet.activity,
    activityLabel: pet.activityLabel,
  };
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

    const url = config.serverUrl.trim();
    const pass = config.passphrase.trim();
    if (!url || !pass) {
      this.cleanupSocket();
      this.status = 'disconnected';
      this.errorMsg = 'Please enter the server domain and shared passphrase';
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
      this.ws.send(JSON.stringify({ type: 'profile_update', encryptedProfile }));
    }
  }

  public async sendText(targetPetId: string, text: string): Promise<SocialSendResult> {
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
    const msgId = `p-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    return this.sendDirectPayload(targetPetId, {
      kind: 'poke',
      msgId,
      sentAt: Date.now(),
    });
  }

  public async sendFeed(targetPetId: string, gift: FeedGiftPayload): Promise<SocialSendResult> {
    const msgId = `f-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    return this.sendDirectPayload(targetPetId, {
      kind: 'feed',
      msgId,
      sentAt: Date.now(),
      ...gift,
    });
  }

  private generateFreshEphemeral(): void {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
    this.ephemeralPubB64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    this.ephemeralPrivKeyObj = privateKey;

    const idPrivObj = crypto.createPrivateKey({
      key: Buffer.from(this.identity.identityPrivKey, 'base64'),
      format: 'der',
      type: 'pkcs8',
    });
    const sig = crypto.sign(
      null,
      Buffer.from(`ephemeral|${this.identity.petId}|${this.ephemeralPubB64}`, 'utf-8'),
      idPrivObj
    );
    this.ephemeralSigB64 = sig.toString('base64');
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
      this.errorMsg = reason ? `Disconnected (${code}: ${reason}), reconnecting...` : 'Disconnected, reconnecting...';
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
    if (type === 'challenge' && typeof msg.nonce === 'string') {
      if (!this.authKey || !this.rosterKey || !this.currentProfile) return;
      const nonce = msg.nonce;
      const proof = crypto
        .createHmac('sha256', this.authKey)
        .update(`${nonce}|${this.identity.petId}|${this.identity.identityPubKey}|${this.ephemeralPubB64}`)
        .digest('hex');

      const encryptedProfile = encryptProfile(
        this.currentProfile,
        this.rosterKey,
        this.identity.petId
      );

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
      return;
    }

    if (type === 'auth_ok') {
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
        const status = msg.status === 'delivered' ? 'delivered' : msg.status === 'offline' ? 'offline' : 'error';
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
    if (raw.online && raw.ephemeralPubKey && raw.ephemeralSig) {
      try {
        const pubObj = crypto.createPublicKey({
          key: Buffer.from(raw.identityPubKey, 'base64'),
          format: 'der',
          type: 'spki',
        });
        const ok = crypto.verify(
          null,
          Buffer.from(`ephemeral|${raw.petId}|${raw.ephemeralPubKey}`, 'utf-8'),
          pubObj,
          Buffer.from(raw.ephemeralSig, 'base64')
        );
        if (ok) {
          verifiedEphemeral = raw.ephemeralPubKey;
        }
      } catch {
        verifiedEphemeral = null;
      }
    }

    this.peers.set(raw.petId, {
      petId: raw.petId,
      identityPubKey: raw.identityPubKey,
      online: Boolean(raw.online && verifiedEphemeral),
      lastSeenAt: Number(raw.lastSeenAt) || Date.now(),
      profile,
      ephemeralPubKey: verifiedEphemeral,
    });
  }

  private deriveDmKey(peerId: string, peerEphemeralPubB64: string): Buffer {
    if (!this.ephemeralPrivKeyObj) {
      throw new Error('Ephemeral key not initialized');
    }
    const peerPubObj = crypto.createPublicKey({
      key: Buffer.from(peerEphemeralPubB64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    const shared = crypto.diffieHellman({
      privateKey: this.ephemeralPrivKeyObj,
      publicKey: peerPubObj,
    });
    const salt = [this.identity.petId, peerId].sort().join(':');
    return Buffer.from(crypto.hkdfSync('sha256', shared, salt, DM_HKDF_INFO, 32));
  }

  private async sendDirectPayload(
    targetPetId: string,
    payload: DirectPlainPayload,
    allowKeyRetry = true
  ): Promise<SocialSendResult> {
    if (this.status !== 'connected' || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return { ok: false, status: 'error', error: 'Not connected to the relay server' };
    }
    const peer = this.peers.get(targetPetId);
    if (!peer || !peer.online || !peer.ephemeralPubKey) {
      return { ok: false, status: 'offline', error: 'Friend is offline — only online pets can receive messages' };
    }

    let dmKey: Buffer;
    try {
      dmKey = this.deriveDmKey(peer.petId, peer.ephemeralPubKey);
    } catch {
      return { ok: false, status: 'error', error: 'E2EE key agreement failed' };
    }

    const iv = crypto.randomBytes(12);
    const aad = Buffer.from(`${this.identity.petId}|${peer.petId}|${payload.msgId}`, 'utf-8');
    const cipher = crypto.createCipheriv('aes-256-gcm', dmKey, iv);
    cipher.setAAD(aad);
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(payload), 'utf-8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    const ivB64 = iv.toString('base64');
    const tagB64 = tag.toString('base64');
    const ciphertextB64 = encrypted.toString('base64');

    const idPrivObj = crypto.createPrivateKey({
      key: Buffer.from(this.identity.identityPrivKey, 'base64'),
      format: 'der',
      type: 'pkcs8',
    });
    const sigBuf = crypto.sign(
      null,
      Buffer.from(
        `${this.identity.petId}|${peer.petId}|${payload.msgId}|${ivB64}|${tagB64}|${ciphertextB64}`,
        'utf-8'
      ),
      idPrivObj
    );

    const frame = {
      type: 'dm',
      to: peer.petId,
      toEphemeralPub: peer.ephemeralPubKey,
      msgId: payload.msgId,
      fromEphemeralPub: this.ephemeralPubB64,
      iv: ivB64,
      tag: tagB64,
      ciphertext: ciphertextB64,
      sig: sigBuf.toString('base64'),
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
        resolve({ ok: false, msgId: payload.msgId, status: 'error', error: 'Network send failed' });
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
    const from = typeof msg.from === 'string' ? msg.from : '';
    const msgId = typeof msg.msgId === 'string' ? msg.msgId : '';
    const fromEphemeralPub = typeof msg.fromEphemeralPub === 'string' ? msg.fromEphemeralPub : '';
    const ivB64 = typeof msg.iv === 'string' ? msg.iv : '';
    const tagB64 = typeof msg.tag === 'string' ? msg.tag : '';
    const ciphertextB64 = typeof msg.ciphertext === 'string' ? msg.ciphertext : '';
    const sigB64 = typeof msg.sig === 'string' ? msg.sig : '';

    if (!from || !msgId || !fromEphemeralPub || !ivB64 || !tagB64 || !ciphertextB64 || !sigB64) {
      return;
    }

    // Reject replayed message IDs immediately
    if (this.seenMsgIds.has(msgId)) return;

    const peer = this.peers.get(from);
    if (!peer || !peer.ephemeralPubKey) return;
    // Enforce sender's verified online ephemeral key matches envelope
    if (peer.ephemeralPubKey !== fromEphemeralPub) return;

    try {
      const peerIdPub = crypto.createPublicKey({
        key: Buffer.from(peer.identityPubKey, 'base64'),
        format: 'der',
        type: 'spki',
      });
      const sigOk = crypto.verify(
        null,
        Buffer.from(
          `${from}|${this.identity.petId}|${msgId}|${ivB64}|${tagB64}|${ciphertextB64}`,
          'utf-8'
        ),
        peerIdPub,
        Buffer.from(sigB64, 'base64')
      );
      if (!sigOk) return;

      const dmKey = this.deriveDmKey(from, fromEphemeralPub);
      const decipher = crypto.createDecipheriv('aes-256-gcm', dmKey, Buffer.from(ivB64, 'base64'));
      decipher.setAAD(Buffer.from(`${from}|${this.identity.petId}|${msgId}`, 'utf-8'));
      decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
      const plainRaw = Buffer.concat([
        decipher.update(Buffer.from(ciphertextB64, 'base64')),
        decipher.final(),
      ]).toString('utf-8');

      const payload = JSON.parse(plainRaw) as DirectPlainPayload;
      if (!payload || payload.msgId !== msgId) return;

      const sentAt = Number(payload.sentAt);
      if (Number.isFinite(sentAt) && Math.abs(Date.now() - sentAt) > MAX_MSG_CLOCK_SKEW_MS) {
        return;
      }
      if (!this.recordSeenMessage(msgId)) return;

      const ts = Number.isFinite(sentAt) && sentAt > 0 ? sentAt : Date.now();
      let message: PeerMessage;
      let feedGift: FeedGiftPayload | undefined;

      if (payload.kind === 'text') {
        message = {
          id: msgId,
          peerId: from,
          direction: 'in',
          kind: 'text',
          text: String(payload.text || '').slice(0, 500),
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
          hunger: Number(payload.hunger) || 15,
          mood: Number(payload.mood) || 8,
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
    } catch {
      // Decryption or signature verification failed — drop silently
    }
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
