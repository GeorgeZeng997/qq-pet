import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  EyeOff,
  Footprints,
  Gamepad2,
  Heart,
  MessageCircle,
  Settings,
  ShoppingBag,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ClassicPetSprite } from './components/ClassicPetSprite';
import { DrawerPanel, DrawerTab } from './components/DrawerPanel';
import { OnboardingPanel } from './components/OnboardingPanel';
import { PenguinSprite } from './components/PenguinSprite';
import { RuffleStage } from './components/RuffleStage';
import {
  AccessoryItem,
  applyIncomingFeed,
  applyIncomingPoke,
  applyTimeTick,
  BundledSwfGame,
  buyOrToggleAccessory,
  buyShopItem,
  cancelActivity,
  CareResult,
  CourseDef,
  createBrowserDefaultState,
  createDiaryEntry,
  grantMiniGameReward,
  JOB_LIST,
  JobDef,
  loadBrowserFallbackState,
  performDailyCheckIn,
  petHead,
  quickBathe,
  saveBrowserFallbackState,
  SHOP_ITEMS,
  ShopItem,
  spendForFriendFeed,
  startCourse,
  startJob,
  startPomodoro,
  startSleep,
  useInventoryItem,
} from './petEngine';
import { playClassicClip, playSound, SoundEffect } from './soundEngine';
import {
  AIConfig,
  AppState,
  ChatMessage,
  PeerMessage,
  PetGender,
  PetRenderMode,
  SocialConfig,
  SocialSnapshot,
} from './types';

export const App: React.FC = () => {
  const [state, setState] = useState<AppState | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<DrawerTab>('care');
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [speechBubble, setSpeechBubble] = useState<string>(
    'I am back with classic sprites & Flash games! Click to pet, drag to move, or right-click for quick actions~'
  );
  const [burstKey, setBurstKey] = useState(0);
  const [isSendingAI, setIsSendingAI] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [walkDirection, setWalkDirection] = useState<'left' | 'right' | null>(null);
  const [socialSnapshot, setSocialSnapshot] = useState<SocialSnapshot>({
    status: 'disconnected',
    myPetId: '',
    peers: [],
  });
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [unreadByPeer, setUnreadByPeer] = useState<Record<string, number>>({});
  const [bubblePeerId, setBubblePeerId] = useState<string | null>(null);

  const stateRef = useRef<AppState | null>(null);
  const drawerOpenRef = useRef(false);
  const activeTabRef = useRef<DrawerTab>('care');
  const selectedPeerRef = useRef<string | null>(null);
  const isHoveringRef = useRef(false);
  const speechTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    lastScreenX: number;
    lastScreenY: number;
  }>({ active: false, moved: false, lastScreenX: 0, lastScreenY: 0 });

  stateRef.current = state;
  drawerOpenRef.current = drawerOpen;
  activeTabRef.current = activeTab;
  selectedPeerRef.current = selectedPeerId;

  const showBubble = useCallback((text: string, durationMs = 6500, fromPeerId: string | null = null) => {
    setSpeechBubble(text);
    setBubblePeerId(fromPeerId);
    if (speechTimerRef.current) {
      window.clearTimeout(speechTimerRef.current);
    }
    speechTimerRef.current = window.setTimeout(() => {
      setSpeechBubble('');
      setBubblePeerId(null);
    }, durationMs);
  }, []);

  const persistState = useCallback((next: AppState) => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      if (window.qqPetAPI) {
        window.qqPetAPI.saveState(next);
      } else {
        saveBrowserFallbackState(next);
      }
    }, 300);
  }, []);

  const updateState = useCallback(
    (updater: (prev: AppState) => AppState) => {
      setState((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        persistState(next);
        return next;
      });
    },
    [persistState]
  );

  const applyCareResult = useCallback(
    (res: CareResult, sfx?: SoundEffect) => {
      if (res.ok) {
        updateState((prev) => ({
          ...prev,
          pet: res.pet,
          diary: res.diaryText
            ? [...prev.diary, createDiaryEntry(res.diaryIcon ?? '✨', res.diaryText)].slice(-60)
            : prev.diary,
        }));
        setBurstKey((k) => k + 1);
        const soundOn = stateRef.current?.soundEnabled ?? true;
        if (res.leveledUp) {
          playSound('levelup', soundOn);
        } else if (sfx) {
          playSound(sfx, soundOn);
        }
      }
      showBubble(res.message);
    },
    [showBubble, updateState]
  );

  // Initial load & tray actions
  useEffect(() => {
    let mounted = true;
    async function init() {
      const loaded = window.qqPetAPI
        ? await window.qqPetAPI.loadState()
        : loadBrowserFallbackState();
      if (!mounted) return;
      const ticked = applyTimeTick(loaded.pet, Date.now());
      const merged: AppState = {
        ...loaded,
        pet: ticked.pet,
        diary: ticked.diaryEntry ? [...loaded.diary, ticked.diaryEntry] : loaded.diary,
      };
      setState(merged);
      persistState(merged);
      if (!merged.onboardingCompleted) {
        setDrawerOpen(true);
      } else if (ticked.notice) {
        showBubble(ticked.notice, 7500);
      }
    }
    init();

    const unsubTray = window.qqPetAPI?.onTrayAction((action) => {
      if (action === 'pin-on') {
        setState((prev) => (prev ? { ...prev, alwaysOnTop: true } : prev));
      } else if (action === 'pin-off') {
        setState((prev) => (prev ? { ...prev, alwaysOnTop: false } : prev));
      } else if (action === 'toggle-walk') {
        updateState((prev) => ({ ...prev, autoWalk: !prev.autoWalk }));
      }
    });

    return () => {
      mounted = false;
      unsubTray?.();
    };
  }, [persistState, showBubble, updateState]);

  // Subscribe to E2EE social snapshot & incoming 1-to-1 events
  useEffect(() => {
    if (!window.qqPetAPI) return;
    let mounted = true;
    window.qqPetAPI.socialGetSnapshot().then((snap) => {
      if (mounted) setSocialSnapshot(snap);
    });

    const unsubState = window.qqPetAPI.onSocialState((snap) => {
      setSocialSnapshot(snap);
    });

    const unsubIncoming = window.qqPetAPI.onSocialIncoming((event) => {
      const msg = event.message;
      const cur = stateRef.current;
      if (!cur) return;

      const viewingThisPeer =
        drawerOpenRef.current &&
        activeTabRef.current === 'friends' &&
        selectedPeerRef.current === msg.peerId;

      if (msg.kind === 'poke') {
        const res = applyIncomingPoke(cur.pet, event.peerName);
        updateState((prev) => ({
          ...prev,
          pet: res.pet,
          peerChats: {
            ...prev.peerChats,
            [msg.peerId]: [...(prev.peerChats[msg.peerId] ?? []), msg].slice(-200),
          },
        }));
        setBurstKey((k) => k + 1);
        playSound('pet', cur.soundEnabled);
        showBubble(res.message, 7500, msg.peerId);
      } else if (msg.kind === 'feed' && event.feedGift) {
        const res = applyIncomingFeed(cur.pet, event.peerName, event.feedGift);
        updateState((prev) => ({
          ...prev,
          pet: res.pet,
          diary: res.diaryText
            ? [...prev.diary, createDiaryEntry(res.diaryIcon ?? '🎁', res.diaryText)].slice(-60)
            : prev.diary,
          peerChats: {
            ...prev.peerChats,
            [msg.peerId]: [...(prev.peerChats[msg.peerId] ?? []), msg].slice(-200),
          },
        }));
        setBurstKey((k) => k + 1);
        playSound(res.leveledUp ? 'levelup' : 'eat', cur.soundEnabled);
        playClassicClip(1, cur.soundEnabled);
        showBubble(res.message, 8000, msg.peerId);
      } else {
        updateState((prev) => ({
          ...prev,
          peerChats: {
            ...prev.peerChats,
            [msg.peerId]: [...(prev.peerChats[msg.peerId] ?? []), msg].slice(-200),
          },
        }));
        playSound('notify', cur.soundEnabled);
        if (cur.social.bubbleNotify && !viewingThisPeer) {
          showBubble(`💬 ${event.peerName}: ${msg.text}`, 8000, msg.peerId);
        }
      }

      if (!viewingThisPeer) {
        setUnreadByPeer((prev) => ({
          ...prev,
          [msg.peerId]: (prev[msg.peerId] ?? 0) + 1,
        }));
      }
    });

    return () => {
      mounted = false;
      unsubState();
      unsubIncoming();
    };
  }, [showBubble, updateState]);

  // Sync encrypted profile to roster whenever pet appearance or activity changes
  useEffect(() => {
    if (!state || !window.qqPetAPI) return;
    window.qqPetAPI.socialUpdateProfile(state.pet);
  }, [
    state?.pet.name,
    state?.pet.gender,
    state?.pet.level,
    state?.pet.equippedAccessory,
    state?.pet.activity,
    state?.pet.activityLabel,
  ]);

  // Real-time 1s tick
  useEffect(() => {
    const id = window.setInterval(() => {
      const current = stateRef.current;
      if (!current) return;
      const { pet: nextPet, notice, leveledUp, diaryEntry } = applyTimeTick(
        current.pet,
        Date.now()
      );
      if (nextPet !== current.pet) {
        setState((prev) => {
          if (!prev) return prev;
          const updated: AppState = {
            ...prev,
            pet: nextPet,
            diary: diaryEntry ? [...prev.diary, diaryEntry].slice(-60) : prev.diary,
          };
          persistState(updated);
          return updated;
        });
      }
      if (notice) {
        showBubble(notice, 7500);
        playSound(leveledUp ? 'levelup' : 'coin', current.soundEnabled);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [persistState, showBubble]);

  // Desktop Auto-Walk patrol loop
  useEffect(() => {
    if (!state?.autoWalk || drawerOpen || contextMenuOpen || !window.qqPetAPI) {
      setWalkDirection(null);
      return;
    }

    let cancelled = false;
    let dir: -1 | 1 = Math.random() > 0.5 ? 1 : -1;
    let walkingPhase = true;
    let ticksLeft = 45;

    const stepId = window.setInterval(async () => {
      if (cancelled || !window.qqPetAPI) return;
      const cur = stateRef.current;
      if (!cur || !cur.autoWalk || cur.pet.activity !== 'idle' || isHoveringRef.current || dragStateRef.current.active) {
        setWalkDirection(null);
        return;
      }

      ticksLeft -= 1;
      if (ticksLeft <= 0) {
        walkingPhase = !walkingPhase;
        if (walkingPhase) {
          dir = Math.random() > 0.5 ? 1 : -1;
          ticksLeft = 35 + Math.floor(Math.random() * 45);
        } else {
          ticksLeft = 22 + Math.floor(Math.random() * 25);
        }
      }

      if (!walkingPhase) {
        setWalkDirection(null);
        return;
      }

      const metrics = await window.qqPetAPI.getWindowMetrics();
      if (cancelled || !metrics) return;

      const minX = metrics.workArea.x + 8;
      const maxX = metrics.workArea.x + metrics.workArea.width - metrics.width - 8;
      const nextX = metrics.x + dir * 4;

      if (nextX <= minX) {
        dir = 1;
      } else if (nextX >= maxX) {
        dir = -1;
      }

      setWalkDirection(dir < 0 ? 'left' : 'right');
      window.qqPetAPI.setWindowPosition(metrics.x + dir * 4, metrics.y);
    }, 90);

    return () => {
      cancelled = true;
      window.clearInterval(stepId);
      setWalkDirection(null);
    };
  }, [state?.autoWalk, drawerOpen, contextMenuOpen]);

  // Expand / shrink Electron window
  useEffect(() => {
    window.qqPetAPI?.setWindowExpanded(drawerOpen);
  }, [drawerOpen]);

  // Click-through handling
  useEffect(() => {
    if (!window.qqPetAPI) return;
    if (drawerOpen || contextMenuOpen) {
      window.qqPetAPI.setIgnoreMouseEvents(false);
    }
  }, [drawerOpen, contextMenuOpen]);

  const handleInteractiveEnter = useCallback(() => {
    isHoveringRef.current = true;
    window.qqPetAPI?.setIgnoreMouseEvents(false);
  }, []);

  const handleInteractiveLeave = useCallback(() => {
    isHoveringRef.current = false;
    if (!drawerOpen && !contextMenuOpen && !dragStateRef.current.active) {
      window.qqPetAPI?.setIgnoreMouseEvents(true);
    }
  }, [drawerOpen, contextMenuOpen]);

  // AI chat handler
  const triggerAIChat = useCallback(
    async (userMessage: string, proactive = false) => {
      const current = stateRef.current;
      if (!current || isSendingAI) return;

      setIsSendingAI(true);
      setAiNotice(null);

      let nextHistory = current.chatHistory;
      if (!proactive) {
        const userEntry: ChatMessage = {
          id: `u-${Date.now()}`,
          role: 'user',
          content: userMessage,
          timestamp: Date.now(),
        };
        nextHistory = [...current.chatHistory, userEntry].slice(-40);
        updateState((prev) => ({ ...prev, chatHistory: nextHistory }));
      }

      try {
        const res = window.qqPetAPI
          ? await window.qqPetAPI.aiChat({
              userMessage,
              pet: current.pet,
              ai: current.ai,
              history: nextHistory,
              proactive,
            })
          : {
              reply: `(Browser preview) Received: "${userMessage}" — launch via Electron for full AI chat!`,
              fromFallback: true,
            };

        if (res.error) setAiNotice(res.error);

        const assistantEntry: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          timestamp: Date.now(),
        };

        updateState((prev) => ({
          ...prev,
          chatHistory: [...prev.chatHistory, assistantEntry].slice(-40),
        }));
        showBubble(res.reply, 8500);
        playSound('notify', current.soundEnabled);
      } finally {
        setIsSendingAI(false);
      }
    },
    [isSendingAI, showBubble, updateState]
  );

  useEffect(() => {
    const mins = state?.ai.proactiveMinutes ?? 0;
    if (!state || mins <= 0) return;
    const id = window.setInterval(() => {
      triggerAIChat('', true);
    }, mins * 60 * 1000);
    return () => window.clearInterval(id);
  }, [state?.ai.proactiveMinutes, triggerAIChat]);

  // Pointer drag vs click-to-pet
  const handlePetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (contextMenuOpen) setContextMenuOpen(false);
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      moved: false,
      lastScreenX: e.screenX,
      lastScreenY: e.screenY,
    };
  };

  const handlePetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const dx = e.screenX - dragStateRef.current.lastScreenX;
    const dy = e.screenY - dragStateRef.current.lastScreenY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      dragStateRef.current.moved = true;
      dragStateRef.current.lastScreenX = e.screenX;
      dragStateRef.current.lastScreenY = e.screenY;
      window.qqPetAPI?.moveWindowBy(dx, dy);
    }
  };

  const handlePetPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasMoved = dragStateRef.current.moved;
    dragStateRef.current.active = false;

    if (!wasMoved && state) {
      const res = petHead(state.pet);
      applyCareResult(res, 'pet');
      if (Math.random() < 0.35) {
        playClassicClip(2, state.soundEnabled);
      }
    }
  };

  // Drag & drop .swf files onto penguin
  const handleDropSwf = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    const swfFile = files.find((f) => f.name.toLowerCase().endsWith('.swf')) as
      | (File & { path?: string })
      | undefined;
    if (!swfFile?.path) return;
    const filePath = swfFile.path;
    updateState((prev) => {
      const exists = prev.swfLibrary.some((item) => item.filePath === filePath);
      return {
        ...prev,
        swfLibrary: exists
          ? prev.swfLibrary
          : [{ name: swfFile.name, filePath, addedAt: Date.now() }, ...prev.swfLibrary],
        activeSwfPath: filePath,
        renderMode: 'swf',
      };
    });
    showBubble(`Loaded Flash asset: ${swfFile.name} ✨`);
  };

  const openPanel = (tab: DrawerTab) => {
    setContextMenuOpen(false);
    if (drawerOpen && activeTab === tab) {
      setDrawerOpen(false);
    } else {
      setActiveTab(tab);
      setDrawerOpen(true);
    }
  };

  const handleCheckIn = () => {
    if (!state) return;
    applyCareResult(performDailyCheckIn(state.pet), 'checkin');
  };

  const handleBuyItem = (item: ShopItem) => {
    if (!state) return;
    applyCareResult(buyShopItem(state.pet, item), 'coin');
  };

  const handleUseItem = (item: ShopItem) => {
    if (!state) return;
    const res = useInventoryItem(state.pet, item);
    applyCareResult(res, item.category === 'food' ? 'eat' : 'bath');
    if (res.ok && item.category === 'food') playClassicClip(1, state.soundEnabled);
  };

  const handleToggleAccessory = (acc: AccessoryItem) => {
    if (!state) return;
    applyCareResult(buyOrToggleAccessory(state.pet, acc), 'coin');
  };

  const handleQuickBathe = () => {
    if (!state) return;
    applyCareResult(quickBathe(state.pet), 'bath');
    playClassicClip(4, state.soundEnabled);
  };

  const handleStartJob = (job: JobDef) => {
    if (!state) return;
    applyCareResult(startJob(state.pet, job), 'notify');
  };

  const handleStartCourse = (course: CourseDef) => {
    if (!state) return;
    applyCareResult(startCourse(state.pet, course), 'notify');
  };

  const handleStartSleep = () => {
    if (!state) return;
    applyCareResult(startSleep(state.pet), 'pet');
  };

  const handleStartPomodoro = (minutes: number) => {
    if (!state) return;
    applyCareResult(startPomodoro(state.pet, minutes), 'notify');
  };

  const handleCancelActivity = () => {
    if (!state) return;
    applyCareResult(cancelActivity(state.pet));
  };

  const handleFinishMiniGame = (game: BundledSwfGame) => {
    if (!state) return;
    applyCareResult(grantMiniGameReward(state.pet, game.title), 'coin');
  };

  const handlePickSwf = async () => {
    if (!window.qqPetAPI) {
      showBubble('Please run inside the Electron desktop client to import local .swf files~');
      return;
    }
    const picked = await window.qqPetAPI.pickSwfFile();
    if (!picked) return;
    updateState((prev) => {
      const exists = prev.swfLibrary.some((item) => item.filePath === picked.filePath);
      return {
        ...prev,
        swfLibrary: exists
          ? prev.swfLibrary
          : [{ ...picked, addedAt: Date.now() }, ...prev.swfLibrary],
        activeSwfPath: picked.filePath,
        renderMode: 'swf',
      };
    });
    showBubble(`Loaded retro Flash: ${picked.name} ✨`);
  };

  const handleSelectSwf = (filePath: string | null) => {
    updateState((prev) => ({
      ...prev,
      activeSwfPath: filePath,
      renderMode: filePath ? 'swf' : 'classic',
    }));
    showBubble(filePath ? 'Switched to Ruffle Flash pet mode!' : 'Switched back to Classic Sprite!');
  };

  const handleRemoveSwf = (filePath: string) => {
    updateState((prev) => ({
      ...prev,
      swfLibrary: prev.swfLibrary.filter((item) => item.filePath !== filePath),
      activeSwfPath: prev.activeSwfPath === filePath ? null : prev.activeSwfPath,
      renderMode:
        prev.activeSwfPath === filePath && prev.renderMode === 'swf'
          ? 'classic'
          : prev.renderMode,
    }));
  };

  const handleUpdatePetProfile = (name: string, gender: PetGender) => {
    updateState((prev) => ({
      ...prev,
      pet: { ...prev.pet, name, gender },
    }));
  };

  const handleUpdateRenderMode = (renderMode: PetRenderMode) => {
    updateState((prev) => ({ ...prev, renderMode }));
  };

  const handleToggleAutoWalk = (autoWalk: boolean) => {
    updateState((prev) => ({ ...prev, autoWalk }));
    showBubble(autoWalk ? 'Yay! Going for a stroll across the desktop 🐾' : 'Okay, staying right here~');
  };

  const handleToggleSound = (soundEnabled: boolean) => {
    updateState((prev) => ({ ...prev, soundEnabled }));
    if (soundEnabled) playSound('pet', true);
  };

  const handleUpdateAIConfig = (ai: AIConfig) => {
    updateState((prev) => ({ ...prev, ai }));
  };

  const handleToggleAlwaysOnTop = async (val: boolean) => {
    await window.qqPetAPI?.setAlwaysOnTop(val);
    updateState((prev) => ({ ...prev, alwaysOnTop: val }));
  };

  const handleResetPet = () => {
    const fresh = createBrowserDefaultState();
    updateState((prev) => ({
      ...fresh,
      ai: prev.ai,
      swfLibrary: prev.swfLibrary,
      social: prev.social,
      socialIdentity: prev.socialIdentity,
      peerChats: prev.peerChats,
      onboardingCompleted: prev.onboardingCompleted,
    }));
    showBubble('Adopted a brand-new penguin! Nice to meet you (≧▽≦)');
  };

  // --- First-launch Onboarding Handlers ---
  const handleCompleteOnboarding = useCallback(
    async (params: {
      name: string;
      gender: PetGender;
      social: SocialConfig;
    }): Promise<{ ok: boolean; error?: string }> => {
      const cur = stateRef.current;
      if (!cur) return { ok: false, error: 'State is still loading' };
      const nextPet = { ...cur.pet, name: params.name, gender: params.gender };

      if (window.qqPetAPI) {
        const res = await window.qqPetAPI.socialConnect(params.social, nextPet);
        if (!res.ok) {
          await window.qqPetAPI.socialDisconnect();
          return res;
        }
      }

      updateState((prev) => ({
        ...prev,
        pet: { ...prev.pet, name: params.name, gender: params.gender },
        social: params.social,
        onboardingCompleted: true,
      }));
      setActiveTab('friends');
      setDrawerOpen(true);
      playSound('checkin', cur.soundEnabled);
      showBubble(`🔒 E2EE handshake verified! Welcome, ${params.name}~`, 7000);
      return { ok: true };
    },
    [showBubble, updateState]
  );

  const handleSkipOnboarding = useCallback(
    (params: { name: string; gender: PetGender }) => {
      updateState((prev) => ({
        ...prev,
        pet: { ...prev.pet, name: params.name, gender: params.gender },
        onboardingCompleted: true,
      }));
      setDrawerOpen(false);
      showBubble(`Hi! I'm ${params.name} — click the Friends icon anytime to connect to a relay~`, 7000);
    },
    [showBubble, updateState]
  );

  // --- E2EE 1-to-1 Social Handlers ---
  const handleSelectPeer = useCallback((peerId: string | null) => {
    setSelectedPeerId(peerId);
    if (peerId) {
      setUnreadByPeer((prev) => {
        if (!prev[peerId]) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
    }
  }, []);

  const handleSocialSaveAndConnect = useCallback(
    (config: SocialConfig) => {
      updateState((prev) => ({ ...prev, social: config }));
      if (stateRef.current && window.qqPetAPI) {
        window.qqPetAPI.socialConnect(config, stateRef.current.pet);
      }
    },
    [updateState]
  );

  const handleSocialDisconnect = useCallback(() => {
    window.qqPetAPI?.socialDisconnect();
  }, []);

  const appendPeerMessage = useCallback(
    (peerId: string, msg: PeerMessage) => {
      updateState((prev) => ({
        ...prev,
        peerChats: {
          ...prev.peerChats,
          [peerId]: [...(prev.peerChats[peerId] ?? []), msg].slice(-200),
        },
      }));
    },
    [updateState]
  );

  const handleSocialSendText = useCallback(
    async (peerId: string, text: string) => {
      if (!window.qqPetAPI) return;
      const res = await window.qqPetAPI.socialSendText(peerId, text);
      const entry: PeerMessage = {
        id: res.msgId ?? `out-${Date.now()}`,
        peerId,
        direction: 'out',
        kind: 'text',
        text,
        timestamp: Date.now(),
        status: res.ok ? 'delivered' : res.status === 'offline' ? 'offline' : 'failed',
      };
      appendPeerMessage(peerId, entry);
      if (!res.ok && res.error) {
        showBubble(res.error, 4500);
      }
    },
    [appendPeerMessage, showBubble]
  );

  const handleSocialSendPoke = useCallback(
    async (peerId: string) => {
      if (!window.qqPetAPI) return;
      const peerName =
        socialSnapshot.peers.find((p) => p.petId === peerId)?.profile.name ?? 'Friend';
      const res = await window.qqPetAPI.socialSendPoke(peerId);
      if (!res.ok) {
        showBubble(res.error ?? 'Friend is offline — cannot poke right now~', 4500);
        return;
      }
      playSound('pet', stateRef.current?.soundEnabled ?? true);
      appendPeerMessage(peerId, {
        id: res.msgId ?? `poke-${Date.now()}`,
        peerId,
        direction: 'out',
        kind: 'poke',
        text: `👉 You poked ${peerName}'s belly!`,
        timestamp: Date.now(),
        status: 'delivered',
      });
      showBubble(`👉 Poked ${peerName}'s penguin!`, 3500);
    },
    [appendPeerMessage, showBubble, socialSnapshot.peers]
  );

  const handleSocialSendFeed = useCallback(
    async (peerId: string, item: ShopItem) => {
      const cur = stateRef.current;
      if (!cur || !window.qqPetAPI) return;
      const spend = spendForFriendFeed(cur.pet, item);
      if (!spend.ok) {
        showBubble(spend.error ?? 'Not enough items or coins~', 4500);
        return;
      }

      const peerName =
        socialSnapshot.peers.find((p) => p.petId === peerId)?.profile.name ?? 'Friend';
      const res = await window.qqPetAPI.socialSendFeed(peerId, {
        itemId: item.id,
        itemName: item.name,
        itemEmoji: item.emoji,
        hunger: item.hunger ?? 18,
        mood: item.mood ?? 8,
        energy: item.energy,
        cleanliness: item.cleanliness,
        health: item.health,
      });

      if (!res.ok) {
        showBubble(res.error ?? 'Friend is offline — treat cancelled (nothing spent)', 5000);
        return;
      }

      updateState((prev) => ({
        ...prev,
        pet: spend.pet,
        peerChats: {
          ...prev.peerChats,
          [peerId]: [
            ...(prev.peerChats[peerId] ?? []),
            {
              id: res.msgId ?? `feed-${Date.now()}`,
              peerId,
              direction: 'out',
              kind: 'feed',
              text: `${item.emoji} You treated ${peerName} to ${item.name} (${
                spend.usedBackpack ? 'from bag' : `-${item.cost} coins`
              })`,
              itemId: item.id,
              itemName: item.name,
              itemEmoji: item.emoji,
              timestamp: Date.now(),
              status: 'delivered',
            } as PeerMessage,
          ].slice(-200),
        },
      }));
      playSound('coin', cur.soundEnabled);
      showBubble(`${item.emoji} Treated ${peerName} to ${item.name}!`, 4000);
    },
    [showBubble, socialSnapshot.peers, updateState]
  );

  const handleClearPeerChat = useCallback(
    (peerId: string) => {
      updateState((prev) => {
        const nextChats = { ...prev.peerChats };
        delete nextChats[peerId];
        return { ...prev, peerChats: nextChats };
      });
    },
    [updateState]
  );

  if (!state) return null;

  const totalUnread = Object.values(unreadByPeer).reduce((acc, n) => acc + n, 0);

  return (
    <div
      className={`app-shell ${drawerOpen ? 'expanded' : 'compact'}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDropSwf}
    >
      {(!state.onboardingCompleted || drawerOpen) && (
        <div
          className="drawer-slot"
          onMouseEnter={handleInteractiveEnter}
          onMouseLeave={handleInteractiveLeave}
        >
          {!state.onboardingCompleted ? (
            <OnboardingPanel
              initialName={state.pet.name}
              initialGender={state.pet.gender}
              initialSocial={state.social}
              onComplete={handleCompleteOnboarding}
              onSkip={handleSkipOnboarding}
            />
          ) : (
            <DrawerPanel
              tab={activeTab}
              onChangeTab={setActiveTab}
              onClose={() => setDrawerOpen(false)}
              state={state}
              isSendingAI={isSendingAI}
              aiNotice={aiNotice}
              socialSnapshot={socialSnapshot}
              unreadByPeer={unreadByPeer}
              selectedPeerId={selectedPeerId}
              onSelectPeer={handleSelectPeer}
              onSocialSaveAndConnect={handleSocialSaveAndConnect}
              onSocialDisconnect={handleSocialDisconnect}
              onSocialSendText={handleSocialSendText}
              onSocialSendPoke={handleSocialSendPoke}
              onSocialSendFeed={handleSocialSendFeed}
              onClearPeerChat={handleClearPeerChat}
              onCheckIn={handleCheckIn}
              onUseItem={handleUseItem}
              onBuyItem={handleBuyItem}
              onToggleAccessory={handleToggleAccessory}
              onQuickBathe={handleQuickBathe}
              onStartJob={handleStartJob}
              onStartCourse={handleStartCourse}
              onStartSleep={handleStartSleep}
              onStartPomodoro={handleStartPomodoro}
              onCancelActivity={handleCancelActivity}
              onFinishMiniGame={handleFinishMiniGame}
              onSendChat={(text) => triggerAIChat(text, false)}
              onTriggerProactive={() => triggerAIChat('', true)}
              onClearChat={() => updateState((prev) => ({ ...prev, chatHistory: [] }))}
              onPickSwf={handlePickSwf}
              onSelectSwf={handleSelectSwf}
              onRemoveSwf={handleRemoveSwf}
              onUpdatePetProfile={handleUpdatePetProfile}
              onUpdateRenderMode={handleUpdateRenderMode}
              onToggleAutoWalk={handleToggleAutoWalk}
              onToggleSound={handleToggleSound}
              onUpdateAIConfig={handleUpdateAIConfig}
              onToggleAlwaysOnTop={handleToggleAlwaysOnTop}
              onOpenDataDir={() => window.qqPetAPI?.openDataDir()}
              onResetPet={handleResetPet}
            />
          )}
        </div>
      )}

      <div className="pet-column">
        {speechBubble && (
          <div
            className={`speech-bubble ${bubblePeerId ? 'from-peer' : ''}`}
            onMouseEnter={handleInteractiveEnter}
            onMouseLeave={handleInteractiveLeave}
            onClick={() => {
              if (bubblePeerId) {
                handleSelectPeer(bubblePeerId);
                setActiveTab('friends');
                setDrawerOpen(true);
              }
              setSpeechBubble('');
              setBubblePeerId(null);
            }}
            title={bubblePeerId ? 'Click to reply' : 'Click to dismiss'}
          >
            {speechBubble}
          </div>
        )}

        <div
          className="pet-interactive-zone"
          onMouseEnter={handleInteractiveEnter}
          onMouseLeave={handleInteractiveLeave}
          onPointerDown={handlePetPointerDown}
          onPointerMove={handlePetPointerMove}
          onPointerUp={handlePetPointerUp}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenuOpen((o) => !o);
          }}
          title="Left-click to pet / Drag to move / Right-click menu / Drop .swf"
        >
          {contextMenuOpen && (
            <div
              className="pet-context-menu"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => {
                  setContextMenuOpen(false);
                  const bread = SHOP_ITEMS[0];
                  if ((state.pet.inventory[bread.id] ?? 0) > 0) handleUseItem(bread);
                  else openPanel('care');
                }}
              >
                🍞 Quick Feed
              </button>
              <button
                type="button"
                onClick={() => {
                  setContextMenuOpen(false);
                  handleQuickBathe();
                }}
              >
                🫧 Bubble Bath
              </button>
              <button
                type="button"
                onClick={() => {
                  setContextMenuOpen(false);
                  handleStartJob(JOB_LIST[0]);
                }}
              >
                💼 Go to Work
              </button>
              <button
                type="button"
                onClick={() => {
                  setContextMenuOpen(false);
                  handleToggleAutoWalk(!state.autoWalk);
                }}
              >
                🐾 {state.autoWalk ? 'Stop Walk' : 'Auto Walk'}
              </button>
              <button type="button" onClick={() => openPanel('friends')}>
                💌 E2EE Whispers
              </button>
              <button type="button" onClick={() => openPanel('arcade')}>
                🎮 Flash Arcade
              </button>
              <button type="button" onClick={() => openPanel('chat')}>
                💬 AI Chat
              </button>
              <button type="button" onClick={() => openPanel('settings')}>
                ⚙️ Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  setContextMenuOpen(false);
                  window.qqPetAPI?.hideWindow();
                }}
              >
                🌙 Hide to Tray
              </button>
            </div>
          )}

          {state.renderMode === 'swf' && state.activeSwfPath ? (
            <RuffleStage
              swfPath={state.activeSwfPath}
              onExitSwf={() => handleSelectSwf(null)}
            />
          ) : state.renderMode === 'classic' ? (
            <ClassicPetSprite
              gender={state.pet.gender}
              activity={state.pet.activity}
              walkDirection={walkDirection}
              health={state.pet.health}
              equippedAccessory={state.pet.equippedAccessory}
              burstKey={burstKey}
            />
          ) : (
            <PenguinSprite
              gender={state.pet.gender}
              activity={state.pet.activity}
              mood={state.pet.mood}
              hunger={state.pet.hunger}
              cleanliness={state.pet.cleanliness}
              health={state.pet.health}
              equippedAccessory={state.pet.equippedAccessory}
              walkDirection={walkDirection}
              burstKey={burstKey}
            />
          )}
        </div>

        <div
          className="quick-dock"
          onMouseEnter={handleInteractiveEnter}
          onMouseLeave={handleInteractiveLeave}
        >
          <button
            type="button"
            className={drawerOpen && activeTab === 'care' ? 'active' : ''}
            onClick={() => openPanel('care')}
            title="Pet Care"
          >
            <Heart size={14} />
          </button>
          <button
            type="button"
            className={`dock-friends-btn ${drawerOpen && activeTab === 'friends' ? 'active' : ''}`}
            onClick={() => openPanel('friends')}
            title={
              socialSnapshot.status === 'connected'
                ? `E2EE Friends (${socialSnapshot.peers.filter((p) => p.online).length} online)`
                : 'E2EE Friends'
            }
          >
            <Users size={14} />
            {totalUnread > 0 ? (
              <span className="dock-unread-dot">{totalUnread > 9 ? '9+' : totalUnread}</span>
            ) : socialSnapshot.status === 'connected' ? (
              <span className="dock-online-dot" />
            ) : null}
          </button>
          <button
            type="button"
            className={drawerOpen && activeTab === 'shop' ? 'active' : ''}
            onClick={() => openPanel('shop')}
            title="Shop & Wardrobe"
          >
            <ShoppingBag size={14} />
          </button>
          <button
            type="button"
            className={drawerOpen && activeTab === 'arcade' ? 'active' : ''}
            onClick={() => openPanel('arcade')}
            title="Flash Arcade"
          >
            <Gamepad2 size={14} />
          </button>
          <button
            type="button"
            className={drawerOpen && activeTab === 'chat' ? 'active' : ''}
            onClick={() => openPanel('chat')}
            title="AI Chat"
          >
            <MessageCircle size={14} />
          </button>
          <button
            type="button"
            className={state.autoWalk ? 'active' : ''}
            onClick={() => handleToggleAutoWalk(!state.autoWalk)}
            title={state.autoWalk ? 'Stop auto walk' : 'Enable desktop auto walk'}
          >
            <Footprints size={14} />
          </button>
          <button
            type="button"
            onClick={() => handleToggleSound(!state.soundEnabled)}
            title={state.soundEnabled ? 'Mute sound' : 'Unmute sound'}
          >
            {state.soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
          <button
            type="button"
            className={drawerOpen && activeTab === 'settings' ? 'active' : ''}
            onClick={() => openPanel('settings')}
            title="Settings"
          >
            <Settings size={14} />
          </button>
          <button
            type="button"
            onClick={() => window.qqPetAPI?.hideWindow()}
            title="Hide to tray"
          >
            <EyeOff size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};
