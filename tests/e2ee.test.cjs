'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const {
  createSocialIdentity,
  computePetId,
  derivePassphraseKeys,
  encryptProfile,
  decryptProfile,
  generateSignedEphemeral,
  verifyPeerEphemeralKey,
  deriveDmKey,
  encryptDirectMessage,
  decryptDirectMessage,
  MAX_MSG_CLOCK_SKEW_MS,
} = require('../dist-electron/e2eeCrypto');
const { deriveAuthKeyFromPassphrase } = require('../server/index');

test('identity generation binds petId to Ed25519 SPKI hash', () => {
  const id = createSocialIdentity();
  assert.match(id.petId, /^[a-f0-9]{16}$/);
  assert.equal(computePetId(id.identityPubKey), id.petId);
  const pubObj = crypto.createPublicKey({
    key: Buffer.from(id.identityPubKey, 'base64'),
    format: 'der',
    type: 'spki',
  });
  assert.equal(pubObj.asymmetricKeyType, 'ed25519');
});

test('client and server derive byte-identical authKey from passphrase', () => {
  const pass = '  classic-penguin-2005-secret!  ';
  const clientKeys = derivePassphraseKeys(pass);
  const serverAuthKey = deriveAuthKeyFromPassphrase(pass);
  assert.equal(clientKeys.authKey.length, 32);
  assert.equal(clientKeys.rosterKey.length, 32);
  assert.deepEqual(clientKeys.authKey, serverAuthKey);
  assert.notDeepEqual(clientKeys.authKey, clientKeys.rosterKey);
});

test('profile encryption roundtrip, AAD binding, tag/IV strictness, and field sanitization', () => {
  const { rosterKey } = derivePassphraseKeys('room-secret');
  const id = createSocialIdentity();
  const profile = {
    name: 'Q-Boy',
    gender: 'boy',
    level: 7,
    equippedAccessory: 'crown',
    activity: 'studying',
    activityLabel: 'Math Olympiad',
  };

  const box = encryptProfile(profile, rosterKey, id.petId);
  const decrypted = decryptProfile(box, rosterKey, id.petId);
  assert.deepEqual(decrypted, profile);

  // Wrong petId (AAD mismatch) must fail
  assert.equal(decryptProfile(box, rosterKey, '0000000000000000'), null);

  // Truncated GCM auth tag must be rejected
  const shortTag = Buffer.from(box.tag, 'base64').subarray(0, 8).toString('base64');
  assert.equal(decryptProfile({ ...box, tag: shortTag }, rosterKey, id.petId), null);

  // Non-12-byte IV must be rejected
  const shortIv = Buffer.from(box.iv, 'base64').subarray(0, 8).toString('base64');
  assert.equal(decryptProfile({ ...box, iv: shortIv }, rosterKey, id.petId), null);

  // Malicious peer profile payload fields are sanitized on decrypt
  const maliciousRaw = encryptProfile(
    {
      name: 'A'.repeat(100),
      gender: 'invalid',
      level: -999,
      equippedAccessory: '__proto__',
      activity: 'hack_mode',
      activityLabel: 'B'.repeat(120),
    },
    rosterKey,
    id.petId
  );
  const clean = decryptProfile(maliciousRaw, rosterKey, id.petId);
  assert.ok(clean);
  assert.equal(clean.name.length, 20);
  assert.equal(clean.gender, 'boy');
  assert.equal(clean.level, 1);
  assert.equal(clean.equippedAccessory, null);
  assert.equal(clean.activity, 'idle');
  assert.equal(clean.activityLabel.length, 40);
});

test('ephemeral X25519 key signing and verification rejects wrong key types or tampered sig', () => {
  const alice = createSocialIdentity();
  const bob = createSocialIdentity();
  const eph = generateSignedEphemeral(alice);

  assert.equal(
    verifyPeerEphemeralKey(alice.petId, alice.identityPubKey, eph.ephemeralPubB64, eph.ephemeralSigB64),
    true
  );

  // Wrong petId / identity
  assert.equal(
    verifyPeerEphemeralKey(bob.petId, bob.identityPubKey, eph.ephemeralPubB64, eph.ephemeralSigB64),
    false
  );

  // Tampered signature
  const badSig = Buffer.from(eph.ephemeralSigB64, 'base64');
  badSig[0] ^= 0xff;
  assert.equal(
    verifyPeerEphemeralKey(alice.petId, alice.identityPubKey, eph.ephemeralPubB64, badSig.toString('base64')),
    false
  );

  // Reject signing an Ed25519 key masquerading as X25519 ephemeral key
  const idPriv = crypto.createPrivateKey({
    key: Buffer.from(alice.identityPrivKey, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  const forgedSig = crypto
    .sign(null, Buffer.from(`ephemeral|${alice.petId}|${alice.identityPubKey}`, 'utf-8'), idPriv)
    .toString('base64');
  assert.equal(
    verifyPeerEphemeralKey(alice.petId, alice.identityPubKey, alice.identityPubKey, forgedSig),
    false
  );
});

test('deriveDmKey is symmetric and rejects low-order all-zero X25519 point', () => {
  const alice = createSocialIdentity();
  const bob = createSocialIdentity();
  const aliceEph = generateSignedEphemeral(alice);
  const bobEph = generateSignedEphemeral(bob);

  const keyAB = deriveDmKey(alice.petId, aliceEph.ephemeralPrivKeyObj, bob.petId, bobEph.ephemeralPubB64);
  const keyBA = deriveDmKey(bob.petId, bobEph.ephemeralPrivKeyObj, alice.petId, aliceEph.ephemeralPubB64);
  assert.equal(keyAB.length, 32);
  assert.deepEqual(keyAB, keyBA);

  // RFC 7748 all-zero X25519 public key (12-byte SPKI prefix + 32 zero bytes)
  const spkiPrefix = Buffer.from('302a300506032b656e032100', 'hex');
  const zeroPubB64 = Buffer.concat([spkiPrefix, Buffer.alloc(32, 0)]).toString('base64');
  assert.throws(() => {
    deriveDmKey(alice.petId, aliceEph.ephemeralPrivKeyObj, bob.petId, zeroPubB64);
  }, /low-order|shared secret|failed during derivation/i);
});

test('direct message E2EE roundtrip, tamper detection, clock skew & NaN sentAt rejection, and feed sanitization', () => {
  const alice = createSocialIdentity();
  const bob = createSocialIdentity();
  const aliceEph = generateSignedEphemeral(alice);
  const bobEph = generateSignedEphemeral(bob);
  const now = Date.now();

  // 1. Valid text message
  const textPayload = { kind: 'text', msgId: 'm-1', text: 'Hello E2EE penguin!', sentAt: now };
  const envelope = encryptDirectMessage({
    senderIdentity: alice,
    senderEphemeralPriv: aliceEph.ephemeralPrivKeyObj,
    senderEphemeralPubB64: aliceEph.ephemeralPubB64,
    recipientPetId: bob.petId,
    recipientEphemeralPubB64: bobEph.ephemeralPubB64,
    payload: textPayload,
  });

  const decoded = decryptDirectMessage({
    recipientPetId: bob.petId,
    recipientEphemeralPriv: bobEph.ephemeralPrivKeyObj,
    senderPetId: alice.petId,
    senderIdentityPubKeyB64: alice.identityPubKey,
    expectedSenderEphemeralPubB64: aliceEph.ephemeralPubB64,
    envelope,
    now,
  });
  assert.deepEqual(decoded, textPayload);

  // 2. Tampered ciphertext fails
  const badCt = Buffer.from(envelope.ciphertext, 'base64');
  badCt[0] ^= 0x01;
  assert.equal(
    decryptDirectMessage({
      recipientPetId: bob.petId,
      recipientEphemeralPriv: bobEph.ephemeralPrivKeyObj,
      senderPetId: alice.petId,
      senderIdentityPubKeyB64: alice.identityPubKey,
      expectedSenderEphemeralPubB64: aliceEph.ephemeralPubB64,
      envelope: { ...envelope, ciphertext: badCt.toString('base64') },
      now,
    }),
    null
  );

  // 3. Truncated GCM tag fails
  const truncTag = Buffer.from(envelope.tag, 'base64').subarray(0, 12).toString('base64');
  assert.equal(
    decryptDirectMessage({
      recipientPetId: bob.petId,
      recipientEphemeralPriv: bobEph.ephemeralPrivKeyObj,
      senderPetId: alice.petId,
      senderIdentityPubKeyB64: alice.identityPubKey,
      expectedSenderEphemeralPubB64: aliceEph.ephemeralPubB64,
      envelope: { ...envelope, tag: truncTag },
      now,
    }),
    null
  );

  // 4. Stale timestamp (> clock skew) fails
  assert.equal(
    decryptDirectMessage({
      recipientPetId: bob.petId,
      recipientEphemeralPriv: bobEph.ephemeralPrivKeyObj,
      senderPetId: alice.petId,
      senderIdentityPubKeyB64: alice.identityPubKey,
      expectedSenderEphemeralPubB64: aliceEph.ephemeralPubB64,
      envelope,
      now: now + MAX_MSG_CLOCK_SKEW_MS + 5000,
    }),
    null
  );

  // 5. Missing/NaN sentAt must NOT bypass clock-skew window
  const missingTsEnvelope = encryptDirectMessage({
    senderIdentity: alice,
    senderEphemeralPriv: aliceEph.ephemeralPrivKeyObj,
    senderEphemeralPubB64: aliceEph.ephemeralPubB64,
    recipientPetId: bob.petId,
    recipientEphemeralPubB64: bobEph.ephemeralPubB64,
    payload: { kind: 'poke', msgId: 'p-bad-ts', sentAt: Number.NaN },
  });
  assert.equal(
    decryptDirectMessage({
      recipientPetId: bob.petId,
      recipientEphemeralPriv: bobEph.ephemeralPrivKeyObj,
      senderPetId: alice.petId,
      senderIdentityPubKeyB64: alice.identityPubKey,
      expectedSenderEphemeralPubB64: aliceEph.ephemeralPubB64,
      envelope: missingTsEnvelope,
      now,
    }),
    null
  );

  // 6. Malicious negative feed stats are clamped safely to [0, 100]
  const evilFeedEnvelope = encryptDirectMessage({
    senderIdentity: alice,
    senderEphemeralPriv: aliceEph.ephemeralPrivKeyObj,
    senderEphemeralPubB64: aliceEph.ephemeralPubB64,
    recipientPetId: bob.petId,
    recipientEphemeralPubB64: bobEph.ephemeralPubB64,
    payload: {
      kind: 'feed',
      msgId: 'f-evil',
      sentAt: now,
      itemId: 'poison',
      itemName: 'Toxic Snack',
      itemEmoji: '💀',
      hunger: -500,
      mood: 9999,
      health: -100,
    },
  });
  const decodedFeed = decryptDirectMessage({
    recipientPetId: bob.petId,
    recipientEphemeralPriv: bobEph.ephemeralPrivKeyObj,
    senderPetId: alice.petId,
    senderIdentityPubKeyB64: alice.identityPubKey,
    expectedSenderEphemeralPubB64: aliceEph.ephemeralPubB64,
    envelope: evilFeedEnvelope,
    now,
  });
  assert.ok(decodedFeed && decodedFeed.kind === 'feed');
  assert.equal(decodedFeed.hunger, 0);
  assert.equal(decodedFeed.mood, 100);
  assert.equal(decodedFeed.health, 0);
});
