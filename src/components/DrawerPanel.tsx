import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  CalendarCheck,
  Coins,
  FolderOpen,
  Gamepad2,
  Heart,
  MessageCircle,
  Moon,
  Pin,
  RotateCcw,
  ScrollText,
  Send,
  Settings,
  ShoppingBag,
  Sparkles,
  Timer,
  Trash2,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ACCESSORIES,
  AccessoryItem,
  BUNDLED_SWF_GAMES,
  BundledSwfGame,
  COURSE_LIST,
  CourseDef,
  expForNextLevel,
  getActivityLabel,
  getTodayKey,
  JOB_LIST,
  JobDef,
  SHOP_ITEMS,
  ShopItem,
} from '../petEngine';
import {
  AIConfig,
  AppState,
  PetGender,
  PetRenderMode,
  SocialConfig,
  SocialSnapshot,
} from '../types';
import { FriendsTab } from './FriendsTab';
import { RuffleStage } from './RuffleStage';

export type DrawerTab = 'care' | 'friends' | 'shop' | 'arcade' | 'chat' | 'diary' | 'settings';

interface DrawerPanelProps {
  tab: DrawerTab;
  onChangeTab: (tab: DrawerTab) => void;
  onClose: () => void;
  state: AppState;
  isSendingAI: boolean;
  aiNotice: string | null;
  socialSnapshot: SocialSnapshot;
  unreadByPeer: Record<string, number>;
  selectedPeerId: string | null;
  onSelectPeer: (peerId: string | null) => void;
  onSocialSaveAndConnect: (config: SocialConfig) => void;
  onSocialDisconnect: () => void;
  onSocialSendText: (peerId: string, text: string) => Promise<void>;
  onSocialSendPoke: (peerId: string) => Promise<void>;
  onSocialSendFeed: (peerId: string, item: ShopItem) => Promise<void>;
  onClearPeerChat: (peerId: string) => void;
  onCheckIn: () => void;
  onUseItem: (item: ShopItem) => void;
  onBuyItem: (item: ShopItem) => void;
  onToggleAccessory: (acc: AccessoryItem) => void;
  onQuickBathe: () => void;
  onStartJob: (job: JobDef) => void;
  onStartCourse: (course: CourseDef) => void;
  onStartSleep: () => void;
  onStartPomodoro: (minutes: number) => void;
  onCancelActivity: () => void;
  onFinishMiniGame: (game: BundledSwfGame) => void;
  onSendChat: (text: string) => void;
  onTriggerProactive: () => void;
  onClearChat: () => void;
  onPickSwf: () => void;
  onSelectSwf: (filePath: string | null) => void;
  onRemoveSwf: (filePath: string) => void;
  onUpdatePetProfile: (name: string, gender: PetGender) => void;
  onUpdateRenderMode: (mode: PetRenderMode) => void;
  onToggleAutoWalk: (val: boolean) => void;
  onToggleSound: (val: boolean) => void;
  onUpdateAIConfig: (next: AIConfig) => void;
  onToggleAlwaysOnTop: (val: boolean) => void;
  onOpenDataDir: () => void;
  onResetPet: () => void;
}

const AI_PRESETS: Array<{ label: string; baseUrl: string; model: string }> = [
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { label: 'Ollama Local', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
];

const QUICK_TOPICS = [
  'Tell me a penguin joke',
  'Cheer me up!',
  'Remind me to hydrate',
  'How are you feeling?',
];

function isLocalEndpointUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1' ||
      parsed.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

export const DrawerPanel: React.FC<DrawerPanelProps> = ({
  tab,
  onChangeTab,
  onClose,
  state,
  isSendingAI,
  aiNotice,
  socialSnapshot,
  unreadByPeer,
  selectedPeerId,
  onSelectPeer,
  onSocialSaveAndConnect,
  onSocialDisconnect,
  onSocialSendText,
  onSocialSendPoke,
  onSocialSendFeed,
  onClearPeerChat,
  onCheckIn,
  onUseItem,
  onBuyItem,
  onToggleAccessory,
  onQuickBathe,
  onStartJob,
  onStartCourse,
  onStartSleep,
  onStartPomodoro,
  onCancelActivity,
  onFinishMiniGame,
  onSendChat,
  onTriggerProactive,
  onClearChat,
  onPickSwf,
  onSelectSwf,
  onRemoveSwf,
  onUpdatePetProfile,
  onUpdateRenderMode,
  onToggleAutoWalk,
  onToggleSound,
  onUpdateAIConfig,
  onToggleAlwaysOnTop,
  onOpenDataDir,
  onResetPet,
}) => {
  const { pet, ai, chatHistory, diary, swfLibrary, activeSwfPath } = state;
  const [chatInput, setChatInput] = useState('');
  const [nameDraft, setNameDraft] = useState(pet.name);
  const [aiDraft, setAiDraft] = useState<AIConfig>(ai);
  const [savedTip, setSavedTip] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [playingGame, setPlayingGame] = useState<BundledSwfGame | null>(null);
  const [arcadeReadyIn, setArcadeReadyIn] = useState(0);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const savedTipTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (savedTipTimerRef.current) {
        window.clearTimeout(savedTipTimerRef.current);
        savedTipTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!playingGame) {
      setArcadeReadyIn(0);
      return;
    }
    setArcadeReadyIn(10);
    const id = window.setInterval(() => {
      setArcadeReadyIn((sec) => (sec <= 1 ? 0 : sec - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [playingGame]);

  useEffect(() => {
    if (!confirmReset) return;
    const id = window.setTimeout(() => setConfirmReset(false), 4000);
    return () => window.clearTimeout(id);
  }, [confirmReset]);

  useEffect(() => {
    setNameDraft(pet.name);
  }, [pet.name]);

  useEffect(() => {
    setAiDraft(ai);
  }, [ai]);

  useEffect(() => {
    if (tab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [tab, chatHistory.length]);

  const remainingSec =
    pet.activityEndsAt && pet.activity !== 'idle'
      ? Math.max(0, Math.ceil((pet.activityEndsAt - Date.now()) / 1000))
      : 0;

  const formatDuration = (sec: number) => {
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const expTarget = expForNextLevel(pet.level);
  const expPct = Math.min(100, Math.round((pet.exp / expTarget) * 100));
  const checkedInToday = pet.lastCheckInDate === getTodayKey();
  const totalUnread = Object.values(unreadByPeer).reduce((acc, n) => acc + n, 0);

  const handleSubmitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || isSendingAI) return;
    setChatInput('');
    onSendChat(trimmed);
  };

  const handleSaveSettings = () => {
    onUpdatePetProfile(nameDraft.trim() || 'Q-Boy', pet.gender);
    onUpdateAIConfig(aiDraft);
    setSavedTip(true);
    if (savedTipTimerRef.current) {
      window.clearTimeout(savedTipTimerRef.current);
    }
    savedTipTimerRef.current = window.setTimeout(() => {
      savedTipTimerRef.current = null;
      setSavedTip(false);
    }, 1800);
  };

  return (
    <aside className="drawer-panel">
      <header className="drawer-header">
        <div className="drawer-tabs" role="tablist">
          <button
            type="button"
            className={`tab-btn ${tab === 'care' ? 'active' : ''}`}
            onClick={() => onChangeTab('care')}
          >
            <Heart size={13} /> Care
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'friends' ? 'active' : ''}`}
            onClick={() => onChangeTab('friends')}
          >
            <Users size={13} /> Friends
            {totalUnread > 0 ? (
              <span className="tab-unread-badge">{totalUnread}</span>
            ) : socialSnapshot.status === 'connected' ? (
              <span className="tab-online-dot" />
            ) : null}
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'shop' ? 'active' : ''}`}
            onClick={() => onChangeTab('shop')}
          >
            <ShoppingBag size={13} /> Shop
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'arcade' ? 'active' : ''}`}
            onClick={() => onChangeTab('arcade')}
          >
            <Gamepad2 size={13} /> Games
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'chat' ? 'active' : ''}`}
            onClick={() => onChangeTab('chat')}
          >
            <MessageCircle size={13} /> AI
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'diary' ? 'active' : ''}`}
            onClick={() => onChangeTab('diary')}
          >
            <ScrollText size={13} /> Diary
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'settings' ? 'active' : ''}`}
            onClick={() => onChangeTab('settings')}
          >
            <Settings size={13} /> Config
          </button>
        </div>
        <button type="button" className="icon-close" onClick={onClose} title="Collapse panel">
          <X size={15} />
        </button>
      </header>

      <div className="drawer-body">
        {tab === 'care' && (
          <div className="care-section">
            <div className="pet-summary-card">
              <div>
                <div className="pet-title-row">
                  <strong>{pet.name}</strong>
                  <span className="level-pill">Lv.{pet.level}</span>
                  <span className="status-tag">{getActivityLabel(pet)}</span>
                </div>
                <div className="exp-row">
                  <span>
                    EXP {pet.exp}/{expTarget} · INT {pet.intelligence} · Charm {pet.charm}
                  </span>
                  {remainingSec > 0 && (
                    <span className="timer-tag">
                      Left {formatDuration(remainingSec)}
                      <button
                        type="button"
                        className="tiny-link"
                        onClick={onCancelActivity}
                      >
                        Cancel
                      </button>
                    </span>
                  )}
                </div>
                <div className="exp-track">
                  <div className="exp-fill" style={{ width: `${expPct}%` }} />
                </div>
              </div>
              <div className="summary-right">
                <div className="coin-badge" title="Coin Balance">
                  <Coins size={14} />
                  <span>{pet.coins}</span>
                </div>
                <button
                  type="button"
                  className={`checkin-btn ${checkedInToday ? 'done' : ''}`}
                  onClick={onCheckIn}
                >
                  <CalendarCheck size={12} />
                  {checkedInToday ? `Day ${pet.checkInStreak}` : 'Check In'}
                </button>
              </div>
            </div>

            <div className="stats-grid five">
              <StatBar label="Hunger" value={pet.hunger} color="#f59e0b" />
              <StatBar label="Clean" value={pet.cleanliness} color="#38bdf8" />
              <StatBar label="Mood" value={pet.mood} color="#f43f5e" />
              <StatBar label="Energy" value={pet.energy} color="#22c55e" />
              <StatBar label="Health" value={pet.health} color="#a855f7" />
            </div>

            <div className="sub-heading">
              🎒 Backpack (click to use)
              <button type="button" className="tiny-link" onClick={() => onChangeTab('shop')}>
                Restock in Shop →
              </button>
            </div>
            <div className="backpack-row">
              {SHOP_ITEMS.map((item) => {
                const qty = pet.inventory[item.id] ?? 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`bag-chip ${qty === 0 ? 'empty' : ''}`}
                    onClick={() => (qty > 0 ? onUseItem(item) : onBuyItem(item))}
                    title={
                      qty > 0
                        ? `Use ${item.name} (${item.desc})`
                        : `Buy ${item.name} for ${item.cost} coins`
                    }
                  >
                    <span>{item.emoji}</span>
                    <span>{item.name}</span>
                    <span className="bag-qty">x{qty}</span>
                  </button>
                );
              })}
              <button type="button" className="bag-chip action-chip" onClick={onQuickBathe}>
                <span>🫧</span>
                <span>Free Bath</span>
              </button>
              <button type="button" className="bag-chip action-chip" onClick={onStartSleep}>
                <Moon size={12} />
                <span>Sleep</span>
              </button>
            </div>

            <div className="two-col-block">
              <div>
                <div className="sub-heading">
                  <Briefcase size={13} /> Part-Time Jobs
                </div>
                <div className="list-stack">
                  {JOB_LIST.map((job) => {
                    const locked = pet.level < job.minLevel;
                    return (
                      <button
                        key={job.id}
                        type="button"
                        className={`job-card ${locked ? 'locked' : ''}`}
                        onClick={() => onStartJob(job)}
                      >
                        <div className="job-title">
                          <span>
                            {job.emoji} {job.name}
                          </span>
                          <span className="coin-mini">+{job.rewardCoins}💰</span>
                        </div>
                        <div className="job-meta">
                          {locked ? `Requires Lv.${job.minLevel}` : `${job.durationSec}s · EXP +${job.rewardExp}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="sub-heading">
                  <BookOpen size={13} /> Academy Courses
                </div>
                <div className="list-stack">
                  {COURSE_LIST.map((course) => (
                    <button
                      key={course.id}
                      type="button"
                      className="job-card"
                      onClick={() => onStartCourse(course)}
                    >
                      <div className="job-title">
                        <span>
                          {course.emoji} {course.name}
                        </span>
                        <span className="exp-mini">+{course.rewardExp} EXP</span>
                      </div>
                      <div className="job-meta">
                        {course.durationSec}s · INT +{course.rewardInt} Charm +{course.rewardCharm}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="pomo-bar">
              <span className="pomo-label">
                <Timer size={13} /> Pomodoro Focus Companion (earn coins)
              </span>
              <div className="pomo-btns">
                {[5, 15, 25].map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="mini-btn"
                    onClick={() => onStartPomodoro(m)}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'friends' && (
          <FriendsTab
            pet={pet}
            socialConfig={state.social}
            snapshot={socialSnapshot}
            peerChats={state.peerChats}
            unreadByPeer={unreadByPeer}
            selectedPeerId={selectedPeerId}
            onSelectPeer={onSelectPeer}
            onSaveAndConnect={onSocialSaveAndConnect}
            onDisconnect={onSocialDisconnect}
            onSendText={onSocialSendText}
            onSendPoke={onSocialSendPoke}
            onSendFeed={onSocialSendFeed}
            onClearPeerChat={onClearPeerChat}
          />
        )}

        {tab === 'shop' && (
          <div className="shop-section">
            <div className="shop-header-bar">
              <span>Current Coins</span>
              <div className="coin-badge">
                <Coins size={14} /> {pet.coins}
              </div>
            </div>

            <div className="sub-heading">👑 Wardrobe (permanent unlocks — click to buy or equip)</div>
            <div className="wardrobe-grid">
              {ACCESSORIES.map((acc) => {
                const owned = pet.ownedAccessories.includes(acc.id);
                const equipped = pet.equippedAccessory === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    className={`wardrobe-card ${equipped ? 'equipped' : owned ? 'owned' : ''}`}
                    onClick={() => onToggleAccessory(acc)}
                  >
                    <span className="wardrobe-emoji">{acc.emoji}</span>
                    <strong>{acc.name}</strong>
                    <span className="wardrobe-desc">Charm +{acc.charmBonus}</span>
                    <span className="wardrobe-tag">
                      {equipped ? 'Equipped ✓' : owned ? 'Equip' : `💰 ${acc.cost}`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="sub-heading">🍔 Snacks &amp; Care Supplies (stored in backpack)</div>
            <div className="shop-grid">
              {SHOP_ITEMS.map((item) => {
                const qty = pet.inventory[item.id] ?? 0;
                return (
                  <div key={item.id} className="shop-item-card">
                    <div className="shop-item-head">
                      <span className="shop-item-emoji">{item.emoji}</span>
                      <div>
                        <strong>{item.name}</strong>
                        <div className="shop-item-desc">{item.desc}</div>
                      </div>
                    </div>
                    <div className="shop-item-foot">
                      <span className="bag-count">Bag: {qty}</span>
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() => onBuyItem(item)}
                      >
                        💰 {item.cost} Buy
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'arcade' && (
          <div className="swf-section">
            {playingGame ? (
              <div className="arcade-player-box">
                <div className="arcade-player-head">
                  <strong>
                    {playingGame.emoji} {playingGame.title} (Ruffle Flash)
                  </strong>
                  <div className="swf-item-btns">
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={arcadeReadyIn > 0}
                      onClick={() => {
                        onFinishMiniGame(playingGame);
                        setPlayingGame(null);
                      }}
                    >
                      {arcadeReadyIn > 0 ? `Play ${arcadeReadyIn}s...` : 'Claim +25 Coins'}
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => setPlayingGame(null)}
                    >
                      Exit
                    </button>
                  </div>
                </div>
                <div className="arcade-canvas-center">
                  <RuffleStage
                    swfUrl={playingGame.url}
                    width={390}
                    height={330}
                    transparent={false}
                    onExitSwf={() => setPlayingGame(null)}
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="sub-heading">
                  <Gamepad2 size={13} /> Bundled Retro Flash Arcade (offline Ruffle WASM)
                </div>
                <div className="arcade-grid">
                  {BUNDLED_SWF_GAMES.map((game) => (
                    <button
                      key={game.id}
                      type="button"
                      className="arcade-card"
                      onClick={() => setPlayingGame(game)}
                    >
                      <span className="arcade-emoji">{game.emoji}</span>
                      <strong>{game.title}</strong>
                      <span>{game.desc}</span>
                    </button>
                  ))}
                </div>

                <div className="sub-heading">
                  <Sparkles size={13} /> Custom Local .swf Pet Skin (or drag &amp; drop onto penguin)
                </div>
                <div className="swf-actions-row">
                  <button type="button" className="primary-btn" onClick={onPickSwf}>
                    <Upload size={14} /> Import .swf
                  </button>
                  {state.renderMode === 'swf' && (
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => onUpdateRenderMode('classic')}
                    >
                      Back to Classic Sprite
                    </button>
                  )}
                </div>

                <div className="swf-list">
                  {swfLibrary.length === 0 ? (
                    <div className="empty-box">
                      No custom .swf imported yet. Play the 3 bundled retro Flash games above or import a classic animation SWF as your desktop sprite.
                    </div>
                  ) : (
                    swfLibrary.map((entry) => {
                      const isActive =
                        state.renderMode === 'swf' && activeSwfPath === entry.filePath;
                      return (
                        <div key={entry.filePath} className={`swf-item ${isActive ? 'active' : ''}`}>
                          <div className="swf-info">
                            <strong>{entry.name}</strong>
                            <span title={entry.filePath}>{entry.filePath}</span>
                          </div>
                          <div className="swf-item-btns">
                            <button
                              type="button"
                              className="mini-btn"
                              onClick={() => onSelectSwf(isActive ? null : entry.filePath)}
                            >
                              {isActive ? 'Stop' : 'Use Skin'}
                            </button>
                            <button
                              type="button"
                              className="mini-btn danger"
                              onClick={() => onRemoveSwf(entry.filePath)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'chat' && (
          <div className="chat-section">
            <div className="chat-toolbar">
              <span className="chat-mode-badge">
                {ai.enabled && (ai.apiKey.trim() || isLocalEndpointUrl(ai.baseUrl))
                  ? `AI Ready · ${ai.model}`
                  : 'Offline Playful Mode (add API key in Config)'}
              </span>
              <div className="chat-toolbar-actions">
                <button
                  type="button"
                  className="mini-btn"
                  disabled={isSendingAI}
                  onClick={onTriggerProactive}
                >
                  Check In
                </button>
                <button type="button" className="mini-btn ghost" onClick={onClearChat}>
                  Clear
                </button>
              </div>
            </div>

            <div className="topic-row">
              {QUICK_TOPICS.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="topic-pill"
                  disabled={isSendingAI}
                  onClick={() => onSendChat(t)}
                >
                  {t}
                </button>
              ))}
            </div>

            {aiNotice && <div className="ai-notice">{aiNotice}</div>}

            <div className="chat-list">
              {chatHistory.map((msg) => (
                <div key={msg.id} className={`chat-bubble-row ${msg.role}`}>
                  <div className="chat-bubble">{msg.content}</div>
                </div>
              ))}
              {isSendingAI && (
                <div className="chat-bubble-row assistant">
                  <div className="chat-bubble typing">Penguin is thinking...</div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <form className="chat-form" onSubmit={handleSubmitChat}>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Chat with ${pet.name}...`}
                disabled={isSendingAI}
              />
              <button type="submit" disabled={isSendingAI || !chatInput.trim()}>
                <Send size={14} />
              </button>
            </form>
          </div>
        )}

        {tab === 'diary' && (
          <div className="diary-section">
            <div className="sub-heading">📔 {pet.name}&apos;s Growth Diary</div>
            <div className="diary-list">
              {[...diary].reverse().map((entry) => (
                <div key={entry.id} className="diary-item">
                  <span className="diary-icon">{entry.icon}</span>
                  <div className="diary-content">
                    <div>{entry.text}</div>
                    <time>{new Date(entry.timestamp).toLocaleString('en-US', { hour12: false })}</time>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="settings-section">
            <div className="form-group">
              <label>Pet Name &amp; Style</label>
              <div className="inline-row">
                <input
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  maxLength={12}
                />
                <div className="gender-switch">
                  <button
                    type="button"
                    className={pet.gender === 'boy' ? 'active' : ''}
                    onClick={() => onUpdatePetProfile(nameDraft.trim() || 'Q-Boy', 'boy')}
                  >
                    Q-Boy
                  </button>
                  <button
                    type="button"
                    className={pet.gender === 'girl' ? 'active' : ''}
                    onClick={() => onUpdatePetProfile(nameDraft.trim() || 'Q-Girl', 'girl')}
                  >
                    Q-Girl
                  </button>
                </div>
              </div>
            </div>

            <div className="form-group">
              <label>Render Mode &amp; Toggles</label>
              <div className="preset-row">
                <button
                  type="button"
                  className={`mini-btn ${state.renderMode === 'classic' ? 'active-chip' : ''}`}
                  onClick={() => onUpdateRenderMode('classic')}
                >
                  🐧 Classic Sprite
                </button>
                <button
                  type="button"
                  className={`mini-btn ${state.renderMode === 'svg' ? 'active-chip' : ''}`}
                  onClick={() => onUpdateRenderMode('svg')}
                >
                  ✨ Vector Style
                </button>
                <button
                  type="button"
                  className={`mini-btn ${state.autoWalk ? 'active-chip' : ''}`}
                  onClick={() => onToggleAutoWalk(!state.autoWalk)}
                >
                  🐾 Auto Walk: {state.autoWalk ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  className={`mini-btn ${state.soundEnabled ? 'active-chip' : ''}`}
                  onClick={() => onToggleSound(!state.soundEnabled)}
                >
                  {state.soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
                  Sound: {state.soundEnabled ? 'On' : 'Off'}
                </button>
              </div>
            </div>

            <div className="form-group">
              <label>AI Provider Presets</label>
              <div className="preset-row">
                {AI_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="mini-btn"
                    onClick={() =>
                      setAiDraft((prev) => ({ ...prev, baseUrl: p.baseUrl, model: p.model }))
                    }
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-group">
              <label>OpenAI-Compatible Base URL</label>
              <input
                type="text"
                value={aiDraft.baseUrl}
                onChange={(e) => setAiDraft({ ...aiDraft, baseUrl: e.target.value })}
                placeholder="https://api.deepseek.com/v1"
              />
            </div>

            <div className="form-group">
              <label>API Key (stored locally on this device only)</label>
              <input
                type="password"
                value={aiDraft.apiKey}
                onChange={(e) => setAiDraft({ ...aiDraft, apiKey: e.target.value })}
                placeholder="sk-..."
              />
            </div>

            <div className="inline-two">
              <div className="form-group">
                <label>Model Name</label>
                <input
                  type="text"
                  value={aiDraft.model}
                  onChange={(e) => setAiDraft({ ...aiDraft, model: e.target.value })}
                  placeholder="deepseek-chat"
                />
              </div>
              <div className="form-group">
                <label>Proactive Chat Interval (min, 0 off)</label>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={aiDraft.proactiveMinutes}
                  onChange={(e) =>
                    setAiDraft({
                      ...aiDraft,
                      proactiveMinutes: Math.min(240, Math.max(0, Math.floor(Number(e.target.value) || 0))),
                    })
                  }
                />
              </div>
            </div>

            <div className="form-group">
              <label>Pet Persona Prompt</label>
              <textarea
                rows={2}
                value={aiDraft.persona}
                onChange={(e) => setAiDraft({ ...aiDraft, persona: e.target.value })}
              />
            </div>

            <div className="settings-footer-row">
              <button type="button" className="primary-btn" onClick={handleSaveSettings}>
                {savedTip ? 'Saved ✓' : 'Save Settings'}
              </button>
              <button
                type="button"
                className="mini-btn"
                onClick={() => onToggleAlwaysOnTop(!state.alwaysOnTop)}
              >
                <Pin size={13} /> {state.alwaysOnTop ? 'Pinned' : 'Unpinned'}
              </button>
              <button type="button" className="mini-btn" onClick={onOpenDataDir}>
                <FolderOpen size={13} /> Save Dir
              </button>
              <button
                type="button"
                className="mini-btn danger"
                onClick={() => {
                  if (!confirmReset) {
                    setConfirmReset(true);
                    return;
                  }
                  setConfirmReset(false);
                  onResetPet();
                }}
                title={confirmReset ? 'Click again to confirm full pet reset' : 'Reset pet progress'}
              >
                <RotateCcw size={13} /> {confirmReset ? 'Confirm?' : 'Reset'}
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};

const StatBar: React.FC<{ label: string; value: number; color: string }> = ({
  label,
  value,
  color,
}) => {
  const rounded = Math.round(value);
  return (
    <div className="stat-bar">
      <div className="stat-bar-head">
        <span>{label}</span>
        <span>{rounded}</span>
      </div>
      <div className="stat-track">
        <div className="stat-fill" style={{ width: `${rounded}%`, backgroundColor: color }} />
      </div>
    </div>
  );
};
