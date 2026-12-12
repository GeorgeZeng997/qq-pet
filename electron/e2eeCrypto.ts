import crypto from 'node:crypto';
import {
  PET_ID_REGEX,
  VALID_ACCESSORIES,
  VALID_ACTIVITIES,
  validateFeedGiftPayload,
} from './security';
import {
  AccessoryId,
  FeedGiftPayload,
  PeerProfile,
  PetActivity,
  PetStats,
  SocialIdentity,
} from './types';

export const KDF_SALT = 'qq-pet-e2ee-v1-salt';
export const AUTH_HKDF_INFO = 'qq-pet-server-auth-v1';
export const ROSTER_HKDF_INFO = 'qq-pet-roster-enc-v1';
export const DM_HKDF_INFO = 'qq-pet-dm-v1';
export const MAX_MSG_CLOCK_SKEW_MS = 10 * 60 * 1000;

const AES_GCM_IV_BYTES = 12;
const AES_GCM_TAG_BYTES = 16;

export interface EncryptedBox {
  iv: string;
  tag: string;
  data: string;
}

export type DirectPlainPayload =
  | { kind: 'text'; msgId: string; text: string; sentAt: number }
  | { kind: 'poke'; msgId: string; sentAt: number }
  | ({ kind: 'feed'; msgId: string; sentAt: number } & FeedGiftPayload);

export interface DirectEncryptedEnvelope {
  msgId: string;
  fromEphemeralPub: string;
  iv: string;
  tag: string;
  ciphertext: string;
  sig: string;
}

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

export function computePetId(identityPubKeyB64: string): string {
  const der = Buffer.from(identityPubKeyB64, 'base64');
  return crypto.createHash('sha256').update(der).digest('hex').slice(0, 16);
}

export function derivePassphraseKeys(passphrase: string): { authKey: Buffer; rosterKey: Buffer } {
  const normalized = passphrase.trim();
  if (!normalized) {
    throw new Error('Passphrase cannot be empty');
  }
  const master = crypto.scryptSync(normalized, KDF_SALT, 32, { N: 16384, r: 8, p: 1 });
  try {
    const authKey = Buffer.from(
      crypto.hkdfSync('sha256', master, Buffer.alloc(0), AUTH_HKDF_INFO, 32)
    );
    const rosterKey = Buffer.from(
      crypto.hkdfSync('sha256', master, Buffer.alloc(0), ROSTER_HKDF_INFO, 32)
    );
    return { authKey, rosterKey };
  } finally {
    master.fill(0);
  }
}

export function petToProfile(pet: PetStats): PeerProfile {
  return {
    name: typeof pet.name === 'string' && pet.name.trim() ? pet.name.trim().slice(0, 20) : 'Q-Boy',
    gender: pet.gender === 'girl' ? 'girl' : 'boy',
    level: Number.isFinite(pet.level) ? Math.max(1, Math.min(9999, Math.floor(pet.level))) : 1,
    equippedAccessory:
      pet.equippedAccessory && VALID_ACCESSORIES.has(pet.equippedAccessory)
        ? pet.equippedAccessory
        : null,
    activity: VALID_ACTIVITIES.has(pet.activity) ? pet.activity : 'idle',
    activityLabel:
      typeof pet.activityLabel === 'string' ? pet.activityLabel.slice(0, 40) : undefined,
  };
}

export function encryptProfile(
  profile: PeerProfile,
  rosterKey: Buffer,
  petId: string
): EncryptedBox {
  const iv = crypto.randomBytes(AES_GCM_IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', rosterKey, iv);
  cipher.setAAD(Buffer.from(petId, 'utf-8'));
  const enc = Buffer.concat([cipher.update(JSON.stringify(profile), 'utf-8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: enc.toString('base64'),
  };
}

export function decryptProfile(
  box: EncryptedBox,
  rosterKey: Buffer,
  petId: string
): PeerProfile | null {
  try {
    if (
      !box ||
      typeof box !== 'object' ||
      typeof box.iv !== 'string' ||
      typeof box.tag !== 'string' ||
      typeof box.data !== 'string'
    ) {
      return null;
    }

    const ivBuf = Buffer.from(box.iv, 'base64');
    const tagBuf = Buffer.from(box.tag, 'base64');
    if (ivBuf.length !== AES_GCM_IV_BYTES || tagBuf.length !== AES_GCM_TAG_BYTES) {
      return null;
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', rosterKey, ivBuf);
    decipher.setAAD(Buffer.from(petId, 'utf-8'));
    decipher.setAuthTag(tagBuf);
    const raw = Buffer.concat([
      decipher.update(Buffer.from(box.data, 'base64')),
      decipher.final(),
    ]).toString('utf-8');

    const parsed = JSON.parse(raw) as Partial<PeerProfile>;
    if (!parsed || typeof parsed !== 'object') return null;

    const equippedAccessory: AccessoryId | null =
      typeof parsed.equippedAccessory === 'string' &&
      VALID_ACCESSORIES.has(parsed.equippedAccessory as AccessoryId)
        ? (parsed.equippedAccessory as AccessoryId)
        : null;

    const activity: PetActivity =
      typeof parsed.activity === 'string' && VALID_ACTIVITIES.has(parsed.activity as PetActivity)
        ? (parsed.activity as PetActivity)
        : 'idle';

    const levelRaw = Number(parsed.level);
    const level = Number.isFinite(levelRaw) ? Math.max(1, Math.min(9999, Math.floor(levelRaw))) : 1;

    return {
      name:
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim().slice(0, 20)
          : 'Mystery Pet',
      gender: parsed.gender === 'girl' ? 'girl' : 'boy',
      level,
      equippedAccessory,
      activity,
      activityLabel:
        typeof parsed.activityLabel === 'string' ? parsed.activityLabel.slice(0, 40) : undefined,
    };
  } catch {
    return null;
  }
}

export function generateSignedEphemeral(identity: SocialIdentity): {
  ephemeralPubB64: string;
  ephemeralPrivKeyObj: crypto.KeyObject;
  ephemeralSigB64: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  const ephemeralPubB64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

  const idPrivObj = crypto.createPrivateKey({
    key: Buffer.from(identity.identityPrivKey, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  if (idPrivObj.asymmetricKeyType !== 'ed25519') {
    throw new Error('Identity private key must be Ed25519');
  }

  const sig = crypto.sign(
    null,
    Buffer.from(`ephemeral|${identity.petId}|${ephemeralPubB64}`, 'utf-8'),
    idPrivObj
  );
  return {
    ephemeralPubB64,
    ephemeralPrivKeyObj: privateKey,
    ephemeralSigB64: sig.toString('base64'),
  };
}

export function verifyPeerEphemeralKey(
  petId: string,
  identityPubKeyB64: string,
  ephemeralPubKeyB64: string,
  ephemeralSigB64: string
): boolean {
  try {
    if (!PET_ID_REGEX.test(petId)) return false;
    if (computePetId(identityPubKeyB64) !== petId) return false;

    const idPubObj = crypto.createPublicKey({
      key: Buffer.from(identityPubKeyB64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    if (idPubObj.asymmetricKeyType !== 'ed25519') return false;

    const ephPubObj = crypto.createPublicKey({
      key: Buffer.from(ephemeralPubKeyB64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    if (ephPubObj.asymmetricKeyType !== 'x25519') return false;

    return crypto.verify(
      null,
      Buffer.from(`ephemeral|${petId}|${ephemeralPubKeyB64}`, 'utf-8'),
      idPubObj,
      Buffer.from(ephemeralSigB64, 'base64')
    );
  } catch {
    return false;
  }
}

export function deriveDmKey(
  myPetId: string,
  myEphemeralPrivKeyObj: crypto.KeyObject,
  peerId: string,
  peerEphemeralPubB64: string
): Buffer {
  const peerPubObj = crypto.createPublicKey({
    key: Buffer.from(peerEphemeralPubB64, 'base64'),
    format: 'der',
    type: 'spki',
  });
  if (peerPubObj.asymmetricKeyType !== 'x25519') {
    throw new Error('Peer ephemeral key must be X25519');
  }

  const shared = crypto.diffieHellman({
    privateKey: myEphemeralPrivKeyObj,
    publicKey: peerPubObj,
  });
  try {
    // RFC 7748: reject low-order points producing an all-zero shared secret
    if (shared.length !== 32 || shared.every((byte) => byte === 0)) {
      throw new Error('Invalid low-order X25519 shared secret');
    }
    const salt = [myPetId, peerId].sort().join(':');
    return Buffer.from(crypto.hkdfSync('sha256', shared, salt, DM_HKDF_INFO, 32));
  } finally {
    shared.fill(0);
  }
}

export function encryptDirectMessage(params: {
  senderIdentity: SocialIdentity;
  senderEphemeralPriv: crypto.KeyObject;
  senderEphemeralPubB64: string;
  recipientPetId: string;
  recipientEphemeralPubB64: string;
  payload: DirectPlainPayload;
}): DirectEncryptedEnvelope {
  const {
    senderIdentity,
    senderEphemeralPriv,
    senderEphemeralPubB64,
    recipientPetId,
    recipientEphemeralPubB64,
    payload,
  } = params;

  const dmKey = deriveDmKey(
    senderIdentity.petId,
    senderEphemeralPriv,
    recipientPetId,
    recipientEphemeralPubB64
  );

  try {
    const iv = crypto.randomBytes(AES_GCM_IV_BYTES);
    const aad = Buffer.from(
      `${senderIdentity.petId}|${recipientPetId}|${payload.msgId}`,
      'utf-8'
    );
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
      key: Buffer.from(senderIdentity.identityPrivKey, 'base64'),
      format: 'der',
      type: 'pkcs8',
    });
    const sigBuf = crypto.sign(
      null,
      Buffer.from(
        `${senderIdentity.petId}|${recipientPetId}|${payload.msgId}|${ivB64}|${tagB64}|${ciphertextB64}`,
        'utf-8'
      ),
      idPrivObj
    );

    return {
      msgId: payload.msgId,
      fromEphemeralPub: senderEphemeralPubB64,
      iv: ivB64,
      tag: tagB64,
      ciphertext: ciphertextB64,
      sig: sigBuf.toString('base64'),
    };
  } finally {
    dmKey.fill(0);
  }
}

export function decryptDirectMessage(params: {
  recipientPetId: string;
  recipientEphemeralPriv: crypto.KeyObject;
  senderPetId: string;
  senderIdentityPubKeyB64: string;
  expectedSenderEphemeralPubB64: string;
  envelope: DirectEncryptedEnvelope;
  now?: number;
}): DirectPlainPayload | null {
  const {
    recipientPetId,
    recipientEphemeralPriv,
    senderPetId,
    senderIdentityPubKeyB64,
    expectedSenderEphemeralPubB64,
    envelope,
    now = Date.now(),
  } = params;

  if (
    !PET_ID_REGEX.test(senderPetId) ||
    !PET_ID_REGEX.test(recipientPetId) ||
    senderPetId === recipientPetId
  ) {
    return null;
  }

  const { msgId, fromEphemeralPub, iv, tag, ciphertext, sig } = envelope;
  if (
    !msgId ||
    msgId.length > 128 ||
    !fromEphemeralPub ||
    fromEphemeralPub !== expectedSenderEphemeralPubB64 ||
    !iv ||
    !tag ||
    !ciphertext ||
    !sig
  ) {
    return null;
  }

  const ivBuf = Buffer.from(iv, 'base64');
  const tagBuf = Buffer.from(tag, 'base64');
  if (ivBuf.length !== AES_GCM_IV_BYTES || tagBuf.length !== AES_GCM_TAG_BYTES) {
    return null;
  }

  let dmKey: Buffer | null = null;
  try {
    const peerIdPub = crypto.createPublicKey({
      key: Buffer.from(senderIdentityPubKeyB64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    if (peerIdPub.asymmetricKeyType !== 'ed25519') return null;

    const sigOk = crypto.verify(
      null,
      Buffer.from(`${senderPetId}|${recipientPetId}|${msgId}|${iv}|${tag}|${ciphertext}`, 'utf-8'),
      peerIdPub,
      Buffer.from(sig, 'base64')
    );
    if (!sigOk) return null;

    dmKey = deriveDmKey(recipientPetId, recipientEphemeralPriv, senderPetId, fromEphemeralPub);
    const decipher = crypto.createDecipheriv('aes-256-gcm', dmKey, ivBuf);
    decipher.setAAD(Buffer.from(`${senderPetId}|${recipientPetId}|${msgId}`, 'utf-8'));
    decipher.setAuthTag(tagBuf);
    const plainRaw = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf-8');

    const payload = JSON.parse(plainRaw) as Record<string, unknown>;
    if (!payload || typeof payload !== 'object' || payload.msgId !== msgId) {
      return null;
    }

    // Strict finite timestamp within allowed clock skew (blocks missing/NaN sentAt replay bypass)
    const sentAt = Number(payload.sentAt);
    if (!Number.isFinite(sentAt) || sentAt <= 0 || Math.abs(now - sentAt) > MAX_MSG_CLOCK_SKEW_MS) {
      return null;
    }

    if (payload.kind === 'text') {
      if (typeof payload.text !== 'string') return null;
      return {
        kind: 'text',
        msgId,
        text: payload.text.slice(0, 500),
        sentAt,
      };
    }

    if (payload.kind === 'poke') {
      return {
        kind: 'poke',
        msgId,
        sentAt,
      };
    }

    if (payload.kind === 'feed') {
      const sanitizedGift = validateFeedGiftPayload(payload);
      if (!sanitizedGift) return null;
      return {
        kind: 'feed',
        msgId,
        sentAt,
        ...sanitizedGift,
      };
    }

    return null;
  } catch {
    return null;
  } finally {
    if (dmKey) dmKey.fill(0);
  }
}
