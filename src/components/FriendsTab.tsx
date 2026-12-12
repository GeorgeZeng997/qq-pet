import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Lock,
  Plug,
  Send,
  Settings2,
  ShieldCheck,
  Trash2,
  Unplug,
  Users,
} from 'lucide-react';
import { ACCESSORIES, SHOP_ITEMS, ShopItem } from '../petEngine';
import {
  PeerInfo,
  PeerMessage,
  PetStats,
  SocialConfig,
  SocialSnapshot,
} from '../types';
import { extractDisplayDomain, normalizeServerUrl } from '../utils/serverUrl';

const FEED_GIFT_ITEMS: ShopItem[] = SHOP_ITEMS.filter((i) =>
  ['bread', 'fish', 'feast'].includes(i.id)
);

interface FriendsTabProps {
  pet: PetStats;
  socialConfig: SocialConfig;
  snapshot: SocialSnapshot;
  peerChats: Record<string, PeerMessage[]>;
  unreadByPeer: Record<string, number>;
  selectedPeerId: string | null;
  onSelectPeer: (peerId: string | null) => void;
  onSaveAndConnect: (config: SocialConfig) => void;
  onDisconnect: () => void;
  onSendText: (peerId: string, text: string) => Promise<void>;
  onSendPoke: (peerId: string) => Promise<void>;
  onSendFeed: (peerId: string, item: ShopItem) => Promise<void>;
  onClearPeerChat: (peerId: string) => void;
}

function formatLastSeen(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Offline just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `Last seen ${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `Last seen ${hr}h ago`;
  const day = Math.floor(hr / 24);
  return `Last seen ${day}d ago`;
}

function formatPeerActivity(peer: PeerInfo): string {
  if (!peer.online) return formatLastSeen(peer.lastSeenAt);
  const { activity, activityLabel } = peer.profile;
  if (activityLabel && activity !== 'idle') return activityLabel;
  const map: Record<string, string> = {
    idle: 'Chilling on desktop',
    eating: 'Munching 🍗',
    bathing: 'Bubble bath 🫧',
    working: 'Working 💼',
    studying: 'Studying 📚',
    sleeping: 'Sleeping 💤',
    playing: 'Playing ✨',
    pomodoro: 'Focusing 🍅',
  };
  return map[activity] ?? 'Online';
}

function getAccessoryEmoji(id: string | null): string {
  if (!id) return '';
  return ACCESSORIES.find((a) => a.id === id)?.emoji ?? '';
}

export const FriendsTab: React.FC<FriendsTabProps> = ({
  pet,
  socialConfig,
  snapshot,
  peerChats,
  unreadByPeer,
  selectedPeerId,
  onSelectPeer,
  onSaveAndConnect,
  onDisconnect,
  onSendText,
  onSendPoke,
  onSendFeed,
  onClearPeerChat,
}) => {
  const [configOpen, setConfigOpen] = useState(
    !socialConfig.passphrase.trim() || !socialConfig.serverUrl.trim()
  );
  const [serverDraft, setServerDraft] = useState(extractDisplayDomain(socialConfig.serverUrl));
  const [passDraft, setPassDraft] = useState(socialConfig.passphrase);
  const [autoDraft, setAutoDraft] = useState(socialConfig.autoConnect);
  const [bubbleDraft, setBubbleDraft] = useState(socialConfig.bubbleNotify);
  const [showPass, setShowPass] = useState(false);

  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setServerDraft(extractDisplayDomain(socialConfig.serverUrl));
    setPassDraft(socialConfig.passphrase);
    setAutoDraft(socialConfig.autoConnect);
    setBubbleDraft(socialConfig.bubbleNotify);
  }, [socialConfig]);

  const selectedPeer = selectedPeerId
    ? snapshot.peers.find((p) => p.petId === selectedPeerId) ?? null
    : null;
  const messages = selectedPeerId ? peerChats[selectedPeerId] ?? [] : [];

  useEffect(() => {
    if (selectedPeerId) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [selectedPeerId, messages.length]);

  const onlineCount = snapshot.peers.filter((p) => p.online).length;
  const totalCount = snapshot.peers.length;

  const statusText = (() => {
    switch (snapshot.status) {
      case 'connected':
        return `E2EE Connected · ${onlineCount}/${totalCount} online`;
      case 'connecting':
        return 'Connecting to relay...';
      case 'authenticating':
        return 'Performing E2EE handshake...';
      case 'error':
        return snapshot.error || 'Connection error';
      default:
        return snapshot.error || 'Disconnected';
    }
  })();

  const handleConnectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedUrl = normalizeServerUrl(serverDraft);
    if (!normalizedUrl) return;
    const nextConfig: SocialConfig = {
      serverUrl: normalizedUrl,
      passphrase: passDraft.trim(),
      autoConnect: autoDraft,
      bubbleNotify: bubbleDraft,
    };
    onSaveAndConnect(nextConfig);
    if (nextConfig.passphrase) {
      setConfigOpen(false);
    }
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPeer || !selectedPeer.online || sending) return;
    const trimmed = inputText.trim();
    if (!trimmed) return;
    setInputText('');
    setSending(true);
    try {
      await onSendText(selectedPeer.petId, trimmed);
    } finally {
      setSending(false);
    }
  };

  const handlePokeAction = async (peerId: string) => {
    if (sending) return;
    setSending(true);
    try {
      await onSendPoke(peerId);
    } finally {
      setSending(false);
    }
  };

  const handleFeedAction = async (peerId: string, item: ShopItem) => {
    if (sending) return;
    setSending(true);
    try {
      await onSendFeed(peerId, item);
    } finally {
      setSending(false);
    }
  };

  const handleCopyMyId = () => {
    if (!snapshot.myPetId) return;
    navigator.clipboard?.writeText(snapshot.myPetId)?.catch(() => {});
    setCopiedId(true);
    if (copiedTimerRef.current) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      copiedTimerRef.current = null;
      setCopiedId(false);
    }, 1500);
  };

  return (
    <div className="friends-section">
      {/* Top Status & Controls */}
      <div className="friends-status-bar">
        <div className="friends-status-left">
          <span className={`conn-dot ${snapshot.status}`} />
          <span className="friends-status-text" title={statusText}>
            {statusText}
          </span>
        </div>
        <div className="friends-status-actions">
          <button
            type="button"
            className={`mini-btn ${configOpen ? 'active-chip' : ''}`}
            onClick={() => setConfigOpen((v) => !v)}
            title="Relay domain & passphrase settings"
          >
            <Settings2 size={12} /> Setup
          </button>
          {snapshot.status === 'connected' ? (
            <button type="button" className="mini-btn ghost" onClick={onDisconnect} title="Disconnect">
              <Unplug size={12} /> Leave
            </button>
          ) : (
            <button
              type="button"
              className="mini-btn"
              onClick={() => {
                if (!socialConfig.passphrase.trim() || !socialConfig.serverUrl.trim()) {
                  setConfigOpen(true);
                } else {
                  onSaveAndConnect(socialConfig);
                }
              }}
              title="Connect now"
            >
              <Plug size={12} /> Connect
            </button>
          )}
        </div>
      </div>

      {/* Config Panel */}
      {configOpen && (
        <form className="social-config-card" onSubmit={handleConnectSubmit}>
          <div className="e2ee-banner">
            <ShieldCheck size={14} />
            <span>
              True E2EE (ephemeral X25519 forward secrecy + AES-256-GCM). Server stores only encrypted roster entries and zero messages.
            </span>
          </div>
          <div className="form-group">
            <label>Relay Server Domain (auto-formats to wss://.../ws)</label>
            <input
              type="text"
              value={serverDraft}
              onChange={(e) => setServerDraft(e.target.value)}
              placeholder="e.g. pet.example.com"
            />
          </div>
          <div className="form-group">
            <label>Shared Passphrase (derived locally, never sent in plaintext)</label>
            <div className="pass-input-wrap">
              <input
                type={showPass ? 'text' : 'password'}
                value={passDraft}
                onChange={(e) => setPassDraft(e.target.value)}
                placeholder="Enter your shared passphrase..."
              />
              <button
                type="button"
                className="icon-inline-btn"
                onClick={() => setShowPass((v) => !v)}
                title={showPass ? 'Hide passphrase' : 'Show passphrase'}
              >
                {showPass ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
          </div>
          <div className="social-check-row">
            <label className="check-label">
              <input
                type="checkbox"
                checked={autoDraft}
                onChange={(e) => setAutoDraft(e.target.checked)}
              />
              Auto-connect on launch
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={bubbleDraft}
                onChange={(e) => setBubbleDraft(e.target.checked)}
              />
              Desktop speech bubbles
            </label>
          </div>
          <div className="social-config-foot">
            <button
              type="button"
              className="tiny-link"
              onClick={handleCopyMyId}
              title="Click to copy your pet public-key fingerprint ID"
            >
              {copiedId ? (
                <>
                  <Check size={11} /> Copied ID
                </>
              ) : (
                `My Pet ID: ${snapshot.myPetId ? snapshot.myPetId.slice(0, 8) : '...'}`
              )}
            </button>
            <button
              type="submit"
              className="primary-btn"
              disabled={!serverDraft.trim() || !passDraft.trim()}
            >
              <Lock size={12} /> Save &amp; Connect
            </button>
          </div>
        </form>
      )}

      {/* Main Content: Either Roster List OR 1-to-1 Whisper Chat */}
      {!selectedPeerId ? (
        <div className="friends-roster-wrap">
          <div className="sub-heading">
            <span>
              <Users size={12} /> Encrypted Roster (click to whisper 1-to-1)
            </span>
            <span className="e2ee-mini-tag">🔒 E2EE</span>
          </div>

          <div className="friends-roster-list">
            {snapshot.status !== 'connected' && snapshot.peers.length === 0 ? (
              <div className="empty-box">
                {socialConfig.passphrase.trim() && socialConfig.serverUrl.trim()
                  ? 'Not connected yet. Click "Connect" above to sync the encrypted roster.'
                  : 'Enter your relay domain and shared passphrase above to see friends online 🐧'}
              </div>
            ) : snapshot.peers.length === 0 ? (
              <div className="empty-box">
                Connected &amp; verified! You are the first pet in the roster — share the domain and passphrase with friends to see them appear here.
              </div>
            ) : (
              snapshot.peers.map((peer) => {
                const unread = unreadByPeer[peer.petId] ?? 0;
                const lastMsg = (peerChats[peer.petId] ?? []).slice(-1)[0];
                return (
                  <div
                    key={peer.petId}
                    className={`peer-card ${peer.online ? 'online' : 'offline'}`}
                    onClick={() => onSelectPeer(peer.petId)}
                  >
                    <div className="peer-avatar">
                      <span>{peer.profile.gender === 'girl' ? '🎀' : '🐧'}</span>
                      {peer.profile.equippedAccessory && (
                        <span className="peer-acc-mini">
                          {getAccessoryEmoji(peer.profile.equippedAccessory)}
                        </span>
                      )}
                      <span className={`peer-presence-dot ${peer.online ? 'on' : 'off'}`} />
                    </div>
                    <div className="peer-info">
                      <div className="peer-name-row">
                        <strong>{peer.profile.name}</strong>
                        <span className="level-pill">Lv.{peer.profile.level}</span>
                        {unread > 0 && <span className="unread-pill">{unread}</span>}
                      </div>
                      <div className="peer-sub-row">
                        <span>{formatPeerActivity(peer)}</span>
                        {lastMsg && (
                          <span className="peer-last-preview">· {lastMsg.text}</span>
                        )}
                      </div>
                    </div>
                    <div
                      className="peer-quick-actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {peer.online ? (
                        <button
                          type="button"
                          className="mini-btn"
                          disabled={sending}
                          onClick={() => handlePokeAction(peer.petId)}
                          title={`Poke ${peer.profile.name}`}
                        >
                          👉 Poke
                        </button>
                      ) : (
                        <span className="offline-chip">Offline</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="dm-view">
          <div className="dm-header">
            <button
              type="button"
              className="mini-btn ghost"
              onClick={() => onSelectPeer(null)}
            >
              <ArrowLeft size={13} /> Roster
            </button>
            <div className="dm-peer-title">
              <strong>{selectedPeer?.profile.name ?? 'Friend'}</strong>
              <span className={`dm-online-label ${selectedPeer?.online ? 'on' : 'off'}`}>
                {selectedPeer?.online
                  ? `● Online · ${formatPeerActivity(selectedPeer)}`
                  : `○ ${selectedPeer ? formatLastSeen(selectedPeer.lastSeenAt) : 'Offline'}`}
              </span>
            </div>
            <button
              type="button"
              className="mini-btn ghost"
              onClick={() => onClearPeerChat(selectedPeerId)}
              title="Clear local chat history with this friend"
            >
              <Trash2 size={12} />
            </button>
          </div>

          {/* 1-to-1 Pet Interaction Bar */}
          <div className="dm-actions-bar">
            <button
              type="button"
              className="dm-action-chip"
              disabled={!selectedPeer?.online || sending}
              onClick={() => selectedPeer && handlePokeAction(selectedPeer.petId)}
              title="Poke your friend's desktop penguin"
            >
              👉 Poke
            </button>
            {FEED_GIFT_ITEMS.map((item) => {
              const qty = pet.inventory[item.id] ?? 0;
              const shortLabel = item.id === 'bread' ? 'Bun' : item.id === 'fish' ? 'Fish' : 'Feast';
              return (
                <button
                  key={item.id}
                  type="button"
                  className="dm-action-chip"
                  disabled={!selectedPeer?.online || sending}
                  onClick={() => selectedPeer && handleFeedAction(selectedPeer.petId, item)}
                  title={
                    qty > 0
                      ? `Treat friend to ${item.name} (uses backpack x${qty})`
                      : `Treat friend to ${item.name} (${item.cost} coins)`
                  }
                >
                  {item.emoji} {shortLabel}
                  <span className="dm-cost-hint">
                    {qty > 0 ? `x${qty}` : `${item.cost}💰`}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Local Persisted 1-to-1 Messages */}
          <div className="chat-list dm-chat-list">
            {messages.length === 0 ? (
              <div className="empty-box">
                🔒 End-to-end encrypted channel with {selectedPeer?.profile.name ?? 'friend'} is ready.
                <br />
                Messages are stored only on your local device — never on the server.
              </div>
            ) : (
              messages.map((m) => {
                if (m.kind === 'poke' || m.kind === 'feed') {
                  return (
                    <div key={m.id} className={`dm-event-card ${m.kind} ${m.direction}`}>
                      <span>{m.text}</span>
                      <time>
                        {new Date(m.timestamp).toLocaleTimeString('en-US', {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })}
                        {m.direction === 'out' && m.status === 'offline' ? ' · Offline' : ''}
                      </time>
                    </div>
                  );
                }

                return (
                  <div
                    key={m.id}
                    className={`chat-bubble-row ${m.direction === 'out' ? 'user' : 'assistant'}`}
                  >
                    <div className="chat-bubble dm-bubble">
                      <div>{m.text}</div>
                      <div className="dm-meta-line">
                        <span>
                          {new Date(m.timestamp).toLocaleTimeString('en-US', {
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false,
                          })}
                        </span>
                        {m.direction === 'out' && (
                          <span className={`dm-ack ${m.status ?? 'delivered'}`}>
                            {m.status === 'delivered'
                              ? '✓ Delivered'
                              : m.status === 'offline'
                                ? '✗ Peer offline'
                                : m.status === 'failed'
                                  ? '✗ Failed'
                                  : '...'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Strictly Online-Only Composer */}
          {selectedPeer?.online ? (
            <form className="chat-form" onSubmit={handleSendSubmit}>
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={`🔒 Whisper to ${selectedPeer.profile.name} (E2EE)...`}
                maxLength={500}
                disabled={sending}
              />
              <button type="submit" disabled={sending || !inputText.trim()}>
                <Send size={14} />
              </button>
            </form>
          ) : (
            <div className="dm-offline-lock">
              💤 This penguin is currently offline — whispers &amp; interactions require both peers online
            </div>
          )}
        </div>
      )}
    </div>
  );
};
