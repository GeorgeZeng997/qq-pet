import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  AccessoryId,
  AIConfig,
  AppState,
  ChatMessage,
  PeerMessage,
  PetGender,
  PetRenderMode,
  SocialConfig,
  SocialSnapshot,
  WindowMode,
} from './types';

interface VisitorState {
  peerId: string;
  name: string;
  gender: PetGender;
  equippedAccessory: AccessoryId | null;
  level: number;
  phase: 'entering' | 'visiting' | 'leaving';
  bubble: string;
  activity: 'idle' | 'playing';
  burstKey: number;
}

export const App: React.FC = () => {
  const [state, setState] = useState<AppState | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<DrawerTab>('care');
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [speechBubble, setSpeechBubble] = useState<string>('');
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
  const [visitor, setVisitor] = useState<VisitorState | null>(null);

  const stateRef = useRef<AppState | null>(null);
  const socialSnapshotRef = useRef<SocialSnapshot>(socialSnapshot);
  const visitorRef = useRef<VisitorState | null>(null);
  const drawerOpenRef = useRef(false);
  const activeTabRef = useRef<DrawerTab>('care');
  const selectedPeerRef = useRef<string | null>(null);
  const isHoveringRef = useRef(false);
  const speechTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveStateRef = useRef<AppState | null>(null);
  const singleClickTimerRef = useRef<number | null>(null);
  const isSendingAIRef = useRef(false);
  const visitorEnterTimerRef = useRef<number | null>(null);
  const visitorStayTimerRef = useRef<number | null>(null);
  const visitorLeaveTimerRef = useRef<number | null>(null);
  const visitorActivityTimerRef = useRef<number | null>(null);
  const prevOverlayRef = useRef<{ drawer: boolean; menu: boolean; visitor: boolean }>({
    drawer: false,
    menu: false,
    visitor: false,
  });
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    lastScreenX: number;
    lastScreenY: number;
  }>({ active: false, moved: false, lastScreenX: 0, lastScreenY: 0 });

  stateRef.current = state;
  socialSnapshotRef.current = socialSnapshot;
  visitorRef.current = visitor;
  drawerOpenRef.current = drawerOpen;
  activeTabRef.current = activeTab;
  selectedPeerRef.current = selectedPeerId;

  const clearVisitorTimers = useCallback(() => {
    if (visitorEnterTimerRef.current) {
      window.clearTimeout(visitorEnterTimerRef.current);
      visitorEnterTimerRef.current = null;
    }
    if (visitorStayTimerRef.current) {
      window.clearTimeout(visitorStayTimerRef.current);
      visitorStayTimerRef.current = null;
    }
    if (visitorLeaveTimerRef.current) {
      window.clearTimeout(visitorLeaveTimerRef.current);
      visitorLeaveTimerRef.current = null;
    }
    if (visitorActivityTimerRef.current) {
      window.clearTimeout(visitorActivityTimerRef.current);
      visitorActivityTimerRef.current = null;
    }
  }, []);

  const scheduleVisitorDeparture = useCallback((stayMs = 11000) => {
    if (visitorStayTimerRef.current) {
      window.clearTimeout(visitorStayTimerRef.current);
    }
    if (visitorLeaveTimerRef.current) {
      window.clearTimeout(visitorLeaveTimerRef.current);
      visitorLeaveTimerRef.current = null;
    }
    visitorStayTimerRef.current = window.setTimeout(() => {
      visitorStayTimerRef.current = null;
      setVisitor((prev) => (prev ? { ...prev, phase: 'leaving', bubble: '', activity: 'idle' } : null));
      visitorLeaveTimerRef.current = window.setTimeout(() => {
        visitorLeaveTimerRef.current = null;
        setVisitor(null);
      }, 1050);
    }, stayMs);
  }, []);

  const summonVisitor = useCallback(
    (
      peerId: string,
      fallbackName: string,
      bubble: string,
      opts?: { playBurst?: boolean; stayMs?: number }
    ) => {
      const peer = socialSnapshotRef.current.peers.find((p) => p.petId === peerId);
      const profile = peer?.profile ?? {
        name: fallbackName,
        gender: 'boy' as PetGender,
        level: 1,
        equippedAccessory: null,
      };

      if (visitorEnterTimerRef.current) {
        window.clearTimeout(visitorEnterTimerRef.current);
        visitorEnterTimerRef.current = null;
      }
      if (visitorLeaveTimerRef.current) {
        window.clearTimeout(visitorLeaveTimerRef.current);
        visitorLeaveTimerRef.current = null;
      }
      if (visitorActivityTimerRef.current) {
        window.clearTimeout(visitorActivityTimerRef.current);
        visitorActivityTimerRef.current = null;
      }

      const alreadyHere = Boolean(
        visitorRef.current &&
          visitorRef.current.peerId === peerId &&
          visitorRef.current.phase === 'visiting'
      );

      setVisitor((prev) => {
        const isAlreadyVisiting = prev && prev.peerId === peerId && prev.phase === 'visiting';
        if (isAlreadyVisiting) {
          return {
            ...prev,
            name: profile.name,
            gender: profile.gender,
            equippedAccessory: profile.equippedAccessory,
            level: profile.level,
            phase: 'visiting',
            bubble: bubble || prev.bubble,
            activity: opts?.playBurst ? 'playing' : 'idle',
            burstKey: opts?.playBurst ? prev.burstKey + 1 : prev.burstKey,
          };
        }
        return {
          peerId,
          name: profile.name,
          gender: profile.gender,
          equippedAccessory: profile.equippedAccessory,
          level: profile.level,
          phase: 'entering',
          bubble,
          activity: 'idle',
          burstKey: opts?.playBurst ? 1 : 0,
        };
      });

      if (!alreadyHere) {
        visitorEnterTimerRef.current = window.setTimeout(() => {
          visitorEnterTimerRef.current = null;
          setVisitor((prev) => {
            if (!prev || prev.peerId !== peerId) return prev;
            return {
              ...prev,
              phase: 'visiting',
              activity: opts?.playBurst ? 'playing' : 'idle',
              burstKey: opts?.playBurst ? prev.burstKey + 1 : prev.burstKey,
            };
          });
        }, 1050);
      }

      if (opts?.playBurst) {
        visitorActivityTimerRef.current = window.setTimeout(() => {
          visitorActivityTimerRef.current = null;
          setVisitor((prev) => (prev && prev.peerId === peerId ? { ...prev, activity: 'idle' } : prev));
        }, 3600);
      }

      scheduleVisitorDeparture(opts?.stayMs ?? 11000);
    },
    [scheduleVisitorDeparture]
  );

  useEffect(() => {
    return () => {
      clearVisitorTimers();
      if (speechTimerRef.current) {
        window.clearTimeout(speechTimerRef.current);
        speechTimerRef.current = null;
      }
      if (singleClickTimerRef.current) {
        window.clearTimeout(singleClickTimerRef.current);
        singleClickTimerRef.current = null;
      }
    };
  }, [clearVisitorTimers]);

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

  const flushPersistState = useCallback(() => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveStateRef.current;
    if (!pending) return;
    pendingSaveStateRef.current = null;
    if (window.qqPetAPI) {
      window.qqPetAPI.saveState(pending);
    } else {
      saveBrowserFallbackState(pending);
    }
  }, []);

  const persistState = useCallback(
    (next: AppState) => {
      pendingSaveStateRef.current = next;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        flushPersistState();
      }, 300);
    },
    [flushPersistState]
  );

  useEffect(() => {
    const onBeforeUnload = () => flushPersistState();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      flushPersistState();
    };
  }, [flushPersistState]);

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
      let loaded: AppState;
      try {
        loaded = window.qqPetAPI
          ? await window.qqPetAPI.loadState()
          : loadBrowserFallbackState();
      } catch {
        loaded = loadBrowserFallbackState();
      }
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
        showBubble(ticked.notice, 6500);
      } else {
        showBubble(`Hi! I'm ${merged.pet.name}~ (Double-click or right-click me)`, 4200);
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
      } else if (action === 'open-panel') {
        setContextMenuOpen(false);
        setDrawerOpen(true);
      } else if (action === 'open-friends') {
        setContextMenuOpen(false);
        setActiveTab('friends');
        setDrawerOpen(true);
      }
    });

    return () => {
      mounted = false;
      unsubTray?.();
    };
  }, [persistState, showBubble, updateState]);

  // Auto-close right-click context menu on Escape or window blur
  useEffect(() => {
    if (!contextMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenuOpen(false);
    };
    const onBlur = () => setContextMenuOpen(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [contextMenuOpen]);

  // Subscribe to E2EE social snapshot & incoming 1-to-1 events
  useEffect(() => {
    if (!window.qqPetAPI) return;
    let mounted = true;
    window.qqPetAPI
      .socialGetSnapshot()
      .then((snap) => {
        if (mounted) setSocialSnapshot(snap);
      })
      .catch(() => {
        // Ignore transient IPC error during startup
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
        updateState((prev) => {
          const res = applyIncomingPoke(prev.pet, event.peerName);
          return {
            ...prev,
            pet: res.pet,
            peerChats: {
              ...prev.peerChats,
              [msg.peerId]: [...(prev.peerChats[msg.peerId] ?? []), msg].slice(-200),
            },
          };
        });
        setBurstKey((k) => k + 1);
        playSound('pet', cur.soundEnabled);
        if (cur.social.bubbleNotify) {
          summonVisitor(msg.peerId, event.peerName, '👉 Poke poke! Hey there~', {
            playBurst: true,
            stayMs: 10000,
          });
          showBubble('Hehe! Stop poking my belly~ (Mood +4)', 6500, msg.peerId);
        }
      } else if (msg.kind === 'feed' && event.feedGift) {
        const gift = event.feedGift;
        let didLevelUp = false;
        updateState((prev) => {
          const res = applyIncomingFeed(prev.pet, event.peerName, gift);
          if (res.leveledUp) didLevelUp = true;
          return {
            ...prev,
            pet: res.pet,
            diary: res.diaryText
              ? [...prev.diary, createDiaryEntry(res.diaryIcon ?? '🎁', res.diaryText)].slice(-60)
              : prev.diary,
            peerChats: {
              ...prev.peerChats,
              [msg.peerId]: [...(prev.peerChats[msg.peerId] ?? []), msg].slice(-200),
            },
          };
        });
        setBurstKey((k) => k + 1);
        playSound(didLevelUp ? 'levelup' : 'eat', cur.soundEnabled);
        playClassicClip(1, cur.soundEnabled);
        if (cur.social.bubbleNotify) {
          summonVisitor(
            msg.peerId,
            event.peerName,
            `${gift.itemEmoji} Brought you ${gift.itemName}!`,
            { playBurst: true, stayMs: 11000 }
          );
          showBubble(`Nom nom~ Thanks ${event.peerName}! So tasty ✨`, 7000, msg.peerId);
        }
      } else {
        updateState((prev) => ({
          ...prev,
          peerChats: {
            ...prev.peerChats,
            [msg.peerId]: [...(prev.peerChats[msg.peerId] ?? []), msg].slice(-200),
          },
        }));
        playSound('notify', cur.soundEnabled);
        if (cur.social.bubbleNotify) {
          summonVisitor(msg.peerId, event.peerName, msg.text, { stayMs: 12000 });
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
  }, [showBubble, summonVisitor, updateState]);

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

  // Pause desktop auto-walk while drawer, context menu, or a friend visitor is active
  useEffect(() => {
    if (!state?.autoWalk || drawerOpen || contextMenuOpen || visitor || !window.qqPetAPI) {
      setWalkDirection(null);
      return;
    }

    let cancelled = false;
    let stepping = false;
    let dir: -1 | 1 = Math.random() > 0.5 ? 1 : -1;
    let walkingPhase = false;
    let ticksLeft = 75;

    const stepId = window.setInterval(async () => {
      if (cancelled || stepping || !window.qqPetAPI) return;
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
          ticksLeft = 30 + Math.floor(Math.random() * 28); // ~2.5-5s gentle stroll
        } else {
          ticksLeft = 100 + Math.floor(Math.random() * 120); // ~8.5-19s calm rest
        }
      }

      if (!walkingPhase) {
        setWalkDirection(null);
        return;
      }

      stepping = true;
      try {
        const metrics = await window.qqPetAPI.getWindowMetrics();
        if (cancelled || !metrics) return;

        const minX = metrics.workArea.x + 8;
        const maxX = metrics.workArea.x + metrics.workArea.width - metrics.width - 8;
        const nextX = metrics.x + dir * 2;

        if (nextX <= minX) {
          dir = 1;
        } else if (nextX >= maxX) {
          dir = -1;
        }

        setWalkDirection(dir < 0 ? 'left' : 'right');
        window.qqPetAPI.setWindowPosition(metrics.x + dir * 2, metrics.y);
      } finally {
        stepping = false;
      }
    }, 85);

    return () => {
      cancelled = true;
      window.clearInterval(stepId);
      setWalkDirection(null);
    };
  }, [state?.autoWalk, drawerOpen, contextMenuOpen, visitor]);

  // Dynamically size Electron window for compact / visitor / expanded / expanded-visitor
  const hasDrawer = Boolean((state && !state.onboardingCompleted) || drawerOpen);
  const hasVisitor = Boolean(visitor);

  useEffect(() => {
    if (!window.qqPetAPI) return;
    let mode: WindowMode = 'compact';
    if (hasDrawer && hasVisitor) mode = 'expanded-visitor';
    else if (hasDrawer) mode = 'expanded';
    else if (hasVisitor) mode = 'visitor';
    window.qqPetAPI.setWindowMode(mode);
  }, [hasDrawer, hasVisitor]);

  // Click-through handling: restore click-through reliably when drawer/menu/visitor unmounts
  useEffect(() => {
    const prev = prevOverlayRef.current;
    const closedSomething =
      (prev.drawer && !hasDrawer) ||
      (prev.menu && !contextMenuOpen) ||
      (prev.visitor && !hasVisitor);
    prevOverlayRef.current = { drawer: hasDrawer, menu: contextMenuOpen, visitor: hasVisitor };

    if (!window.qqPetAPI) return;
    if (hasDrawer || contextMenuOpen) {
      window.qqPetAPI.setIgnoreMouseEvents(false);
    } else if (closedSomething || (!isHoveringRef.current && !dragStateRef.current.active)) {
      isHoveringRef.current = false;
      window.qqPetAPI.setIgnoreMouseEvents(true);
    }
  }, [hasDrawer, contextMenuOpen, hasVisitor]);

  const handleInteractiveEnter = useCallback(() => {
    isHoveringRef.current = true;
    window.qqPetAPI?.setIgnoreMouseEvents(false);
  }, []);

  const handleInteractiveLeave = useCallback(() => {
    isHoveringRef.current = false;
    if (!hasDrawer && !contextMenuOpen && !dragStateRef.current.active) {
      window.qqPetAPI?.setIgnoreMouseEvents(true);
    }
  }, [hasDrawer, contextMenuOpen]);

  // AI chat handler
  const triggerAIChat = useCallback(
    async (userMessage: string, proactive = false) => {
      const current = stateRef.current;
      if (!current || isSendingAIRef.current) return;

      isSendingAIRef.current = true;
      setIsSendingAI(true);
      setAiNotice(null);

      const priorHistory = current.chatHistory;
      if (!proactive) {
        const userEntry: ChatMessage = {
          id: `u-${Date.now()}`,
          role: 'user',
          content: userMessage,
          timestamp: Date.now(),
        };
        updateState((prev) => ({
          ...prev,
          chatHistory: [...prev.chatHistory, userEntry].slice(-40),
        }));
      }

      try {
        const res = window.qqPetAPI
          ? await window.qqPetAPI.aiChat({
              userMessage,
              pet: current.pet,
              ai: current.ai,
              history: priorHistory,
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
        isSendingAIRef.current = false;
        setIsSendingAI(false);
      }
    },
    [showBubble, updateState]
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
      if (singleClickTimerRef.current) {
        window.clearTimeout(singleClickTimerRef.current);
        singleClickTimerRef.current = null;
        // Double-click toggles the main panel cleanly without stray petting
        if (state.onboardingCompleted) {
          setContextMenuOpen(false);
          setDrawerOpen((open) => !open);
        }
        return;
      }
      singleClickTimerRef.current = window.setTimeout(() => {
        singleClickTimerRef.current = null;
        const cur = stateRef.current;
        if (!cur) return;
        const res = petHead(cur.pet);
        applyCareResult(res, 'pet');
        if (Math.random() < 0.25) {
          playClassicClip(2, cur.soundEnabled);
        }
      }, 210);
    }
  };

  // Drag & drop .swf files onto penguin (uses Electron 32+ webUtils.getPathForFile)
  const handleDropSwf = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    const swfFile = files.find((f) => f.name.toLowerCase().endsWith('.swf')) as
      | (File & { path?: string })
      | undefined;
    if (!swfFile) return;
    const filePath = window.qqPetAPI?.getPathForFile(swfFile) || swfFile.path;
    if (!filePath) return;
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
    window.qqPetAPI?.setAlwaysOnTop(true);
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
      const peerName =
        socialSnapshotRef.current.peers.find((p) => p.petId === peerId)?.profile.name ?? 'Friend';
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
      } else if (res.ok && stateRef.current?.social.bubbleNotify) {
        showBubble(text, 6500, peerId);
        summonVisitor(peerId, peerName, '', { stayMs: 11000 });
      }
    },
    [appendPeerMessage, showBubble, summonVisitor]
  );

  const handleSocialSendPoke = useCallback(
    async (peerId: string) => {
      if (!window.qqPetAPI) return;
      const peerName =
        socialSnapshotRef.current.peers.find((p) => p.petId === peerId)?.profile.name ?? 'Friend';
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
      showBubble(`👉 Poked ${peerName}!`, 4500, peerId);
      if (stateRef.current?.social.bubbleNotify) {
        summonVisitor(peerId, peerName, 'Hey! That tickles~', { playBurst: true, stayMs: 10000 });
      }
    },
    [appendPeerMessage, showBubble, summonVisitor]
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
        socialSnapshotRef.current.peers.find((p) => p.petId === peerId)?.profile.name ?? 'Friend';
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

      updateState((prev) => {
        const latestSpend = spendForFriendFeed(prev.pet, item);
        const nextPet = latestSpend.ok ? latestSpend.pet : prev.pet;
        const usedBag = latestSpend.ok ? latestSpend.usedBackpack : spend.usedBackpack;
        return {
          ...prev,
          pet: nextPet,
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
                  usedBag ? 'from bag' : `-${item.cost} coins`
                })`,
                itemId: item.id,
                itemName: item.name,
                itemEmoji: item.emoji,
                timestamp: Date.now(),
                status: 'delivered',
              } as PeerMessage,
            ].slice(-200),
          },
        };
      });
      playSound('coin', cur.soundEnabled);
      showBubble(`${item.emoji} Have some ${item.name}, ${peerName}!`, 5000, peerId);
      if (cur.social.bubbleNotify) {
        summonVisitor(peerId, peerName, `${item.emoji} Yay, thank you!`, {
          playBurst: true,
          stayMs: 11000,
        });
      }
    },
    [showBubble, summonVisitor, updateState]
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
      className={`app-shell ${hasDrawer ? 'expanded' : 'compact'}`}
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

      {visitor && (
        <div
          key={visitor.peerId}
          className={`visitor-column phase-${visitor.phase}`}
          onMouseEnter={handleInteractiveEnter}
          onMouseLeave={handleInteractiveLeave}
          onClick={() => {
            handleSelectPeer(visitor.peerId);
            setActiveTab('friends');
            setDrawerOpen(true);
            scheduleVisitorDeparture(11000);
          }}
          title={`${visitor.name} is visiting — click to reply`}
        >
          {visitor.bubble && visitor.phase === 'visiting' && (
            <div className="speech-bubble visitor-speech-bubble">
              {visitor.bubble}
            </div>
          )}
          <div className="visitor-sprite-box">
            {state.renderMode === 'svg' ? (
              <PenguinSprite
                gender={visitor.gender}
                activity={visitor.activity}
                mood={90}
                hunger={90}
                cleanliness={90}
                health={100}
                equippedAccessory={visitor.equippedAccessory}
                walkDirection={
                  visitor.phase === 'entering'
                    ? 'right'
                    : visitor.phase === 'leaving'
                      ? 'left'
                      : null
                }
                burstKey={visitor.burstKey}
              />
            ) : (
              <ClassicPetSprite
                gender={visitor.gender}
                activity={visitor.activity}
                walkDirection={
                  visitor.phase === 'entering'
                    ? 'right'
                    : visitor.phase === 'leaving'
                      ? 'left'
                      : null
                }
                health={100}
                equippedAccessory={visitor.equippedAccessory}
                burstKey={visitor.burstKey}
              />
            )}
          </div>
          <div className="visitor-nametag">
            <span className="visitor-online-dot" />
            <span>{visitor.name}</span>
          </div>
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
          title="Click to pet / Double-click to open panel / Drag to move / Right-click menu"
        >
          {totalUnread > 0 && !drawerOpen && (
            <button
              type="button"
              className="pet-unread-badge"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setActiveTab('friends');
                setDrawerOpen(true);
              }}
              title="Unread encrypted friend messages — click to open"
            >
              💌 {totalUnread > 9 ? '9+' : totalUnread}
            </button>
          )}

          {contextMenuOpen && (
            <div
              className="pet-context-menu"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button type="button" onClick={() => openPanel('care')}>
                📋 Main Panel
              </button>
              <button type="button" onClick={() => openPanel('friends')}>
                💌 Friends{totalUnread > 0 ? ` (${totalUnread})` : ''}
              </button>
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
      </div>
    </div>
  );
};
