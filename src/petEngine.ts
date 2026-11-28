import { AccessoryId, AppState, DiaryEntry, FeedGiftPayload, PetActivity, PetStats } from './types';

function isBusyActivity(activity: PetActivity): boolean {
  return (
    activity === 'working' ||
    activity === 'studying' ||
    activity === 'sleeping' ||
    activity === 'pomodoro'
  );
}

export const clampStat = (val: number): number => Math.max(0, Math.min(100, val));

export const expForNextLevel = (level: number): number => Math.max(80, level * 100);

export interface ShopItem {
  id: string;
  name: string;
  emoji: string;
  category: 'food' | 'care';
  cost: number;
  desc: string;
  hunger?: number;
  cleanliness?: number;
  mood?: number;
  energy?: number;
  health?: number;
  exp?: number;
}

export interface AccessoryItem {
  id: AccessoryId;
  name: string;
  emoji: string;
  cost: number;
  charmBonus: number;
  desc: string;
}

export interface JobDef {
  id: string;
  name: string;
  emoji: string;
  minLevel: number;
  durationSec: number;
  rewardCoins: number;
  rewardExp: number;
  costHunger: number;
  costEnergy: number;
}

export interface CourseDef {
  id: string;
  name: string;
  emoji: string;
  durationSec: number;
  rewardExp: number;
  rewardInt: number;
  rewardCharm: number;
  costEnergy: number;
}

export interface BundledSwfGame {
  id: string;
  title: string;
  emoji: string;
  url: string;
  desc: string;
}

export const BUNDLED_SWF_GAMES: BundledSwfGame[] = [
  {
    id: 'catch-fish',
    title: 'Ice Fishing',
    emoji: '🐟',
    url: './assets/swf/qpet-catch-fish.swf',
    desc: 'Classic ice-hole fish catching speed challenge',
  },
  {
    id: 'mining',
    title: 'Gold Miner',
    emoji: '⛏️',
    url: './assets/swf/qpet-mining.swf',
    desc: 'Hook glittering nuggets and giant gems underground',
  },
  {
    id: 'catch-stars',
    title: 'Star Catcher',
    emoji: '⭐',
    url: './assets/swf/qpet-catch-stars.swf',
    desc: 'Catch falling stars across the night sky',
  },
];

export const SHOP_ITEMS: ShopItem[] = [
  {
    id: 'bread',
    name: 'Energy Bun',
    emoji: '🍞',
    category: 'food',
    cost: 10,
    desc: 'Hunger +18 · Mood +4',
    hunger: 18,
    mood: 4,
    exp: 6,
  },
  {
    id: 'fish',
    name: 'Crispy Fish',
    emoji: '🐟',
    category: 'food',
    cost: 25,
    desc: 'Hunger +36 · Mood +12',
    hunger: 36,
    mood: 12,
    exp: 14,
  },
  {
    id: 'feast',
    name: 'Seafood Feast',
    emoji: '🍗',
    category: 'food',
    cost: 50,
    desc: 'Hunger +65 · Mood +24',
    hunger: 65,
    mood: 24,
    exp: 26,
  },
  {
    id: 'energybar',
    name: 'Polar Bar',
    emoji: '⚡',
    category: 'food',
    cost: 30,
    desc: 'Energy +38 · Hunger +12',
    energy: 38,
    hunger: 12,
    mood: 6,
    exp: 10,
  },
  {
    id: 'soap',
    name: 'Bubble Wash',
    emoji: '🫧',
    category: 'care',
    cost: 15,
    desc: 'Clean +55 · Mood +14',
    cleanliness: 55,
    mood: 14,
    exp: 14,
  },
  {
    id: 'medicine',
    name: 'Cold Remedy',
    emoji: '💊',
    category: 'care',
    cost: 20,
    desc: 'Health +45 · Cures cold',
    health: 45,
    mood: 6,
    exp: 8,
  },
];

export const ACCESSORIES: AccessoryItem[] = [
  {
    id: 'sunglasses',
    name: 'Cool Shades',
    emoji: '🕶️',
    cost: 80,
    charmBonus: 6,
    desc: 'Coolest penguin on the screen',
  },
  {
    id: 'santa',
    name: 'Santa Hat',
    emoji: '🎅',
    cost: 90,
    charmBonus: 8,
    desc: 'Cozy winter holiday look',
  },
  {
    id: 'gradcap',
    name: 'Scholar Cap',
    emoji: '🎓',
    cost: 100,
    charmBonus: 10,
    desc: 'Certified honor student',
  },
  {
    id: 'crown',
    name: 'Gold Crown',
    emoji: '👑',
    cost: 120,
    charmBonus: 14,
    desc: 'Royal desktop penguin',
  },
  {
    id: 'halo',
    name: 'Angel Halo',
    emoji: '👼',
    cost: 150,
    charmBonus: 18,
    desc: 'Radiant healing glow',
  },
];

export const JOB_LIST: JobDef[] = [
  {
    id: 'bakery',
    name: 'Bakery Helper',
    emoji: '🧁',
    minLevel: 1,
    durationSec: 12,
    rewardCoins: 45,
    rewardExp: 18,
    costHunger: 10,
    costEnergy: 12,
  },
  {
    id: 'courier',
    name: 'Parcel Courier',
    emoji: '📦',
    minLevel: 2,
    durationSec: 18,
    rewardCoins: 80,
    rewardExp: 32,
    costHunger: 14,
    costEnergy: 18,
  },
  {
    id: 'coder',
    name: 'Penguin Dev',
    emoji: '💻',
    minLevel: 3,
    durationSec: 25,
    rewardCoins: 135,
    rewardExp: 52,
    costHunger: 18,
    costEnergy: 22,
  },
];

export const COURSE_LIST: CourseDef[] = [
  {
    id: 'chinese',
    name: 'Literature 101',
    emoji: '📖',
    durationSec: 10,
    rewardExp: 35,
    rewardInt: 2,
    rewardCharm: 1,
    costEnergy: 10,
  },
  {
    id: 'math',
    name: 'Math Olympiad',
    emoji: '🧮',
    durationSec: 15,
    rewardExp: 58,
    rewardInt: 4,
    rewardCharm: 0,
    costEnergy: 14,
  },
  {
    id: 'art',
    name: 'Art Studio',
    emoji: '🎨',
    durationSec: 12,
    rewardExp: 44,
    rewardInt: 1,
    rewardCharm: 4,
    costEnergy: 11,
  },
];

export interface CareResult {
  pet: PetStats;
  message: string;
  ok: boolean;
  leveledUp?: boolean;
  diaryText?: string;
  diaryIcon?: string;
}

export function createDiaryEntry(icon: string, text: string): DiaryEntry {
  return {
    id: `d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    icon,
    text,
  };
}

export function getTodayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addExpAndLevel(pet: PetStats, deltaExp: number): { pet: PetStats; leveledUp: boolean } {
  let { level, exp, coins } = pet;
  exp += deltaExp;
  let leveledUp = false;

  while (exp >= expForNextLevel(level)) {
    exp -= expForNextLevel(level);
    level += 1;
    coins += 60;
    leveledUp = true;
  }

  return {
    pet: { ...pet, level, exp, coins },
    leveledUp,
  };
}

export function applyTimeTick(
  pet: PetStats,
  now = Date.now()
): { pet: PetStats; notice?: string; leveledUp?: boolean; diaryEntry?: DiaryEntry } {
  const elapsedMs = Math.max(0, now - pet.lastTickAt);
  if (elapsedMs < 1000) return { pet };

  // Gentle offline decay capped at 12 hours — never kills the pet
  const elapsedMinutes = Math.min(elapsedMs / 60000, 12 * 60);

  let next: PetStats = {
    ...pet,
    lastTickAt: now,
  };

  let notice: string | undefined;
  let leveledUp = false;
  let diaryEntry: DiaryEntry | undefined;

  if (next.activity === 'sleeping') {
    next.energy = clampStat(next.energy + elapsedMinutes * 2.5);
    next.hunger = clampStat(next.hunger - elapsedMinutes * 0.1);
    next.health = clampStat(next.health + elapsedMinutes * 0.4);
  } else {
    next.hunger = clampStat(next.hunger - elapsedMinutes * 0.26);
    next.cleanliness = clampStat(next.cleanliness - elapsedMinutes * 0.15);
    next.mood = clampStat(next.mood - elapsedMinutes * 0.16);
    next.energy = clampStat(next.energy - elapsedMinutes * 0.13);

    if (next.hunger < 20 || next.cleanliness < 20) {
      next.health = clampStat(next.health - elapsedMinutes * 0.25);
    } else if (next.hunger > 60 && next.cleanliness > 60) {
      next.health = clampStat(next.health + elapsedMinutes * 0.2);
    }
  }

  if (next.activity !== 'idle' && next.activityEndsAt && now >= next.activityEndsAt) {
    const finished = next.activity;
    const rewardCoins = next.activityRewardCoins ?? 0;
    const rewardExp = next.activityRewardExp ?? 0;
    const rewardInt = next.activityRewardInt ?? 0;
    const rewardCharm = next.activityRewardCharm ?? 0;
    const label = next.activityLabel;

    next.activity = 'idle';
    next.activityEndsAt = null;
    next.activityLabel = undefined;
    next.activityRewardCoins = undefined;
    next.activityRewardExp = undefined;
    next.activityRewardInt = undefined;
    next.activityRewardCharm = undefined;

    if (finished === 'working') {
      const earned = rewardCoins || 45 + next.level * 5;
      const res = addExpAndLevel({ ...next, coins: next.coins + earned }, rewardExp || 24);
      next = res.pet;
      leveledUp = res.leveledUp;
      notice = res.leveledUp
        ? `${label ?? 'Work'} done! Earned +${earned} coins and reached Lv.${next.level} 🎉`
        : `${label ?? 'Work'} done! Payday +${earned} coins 💰`;
      diaryEntry = createDiaryEntry('💼', `Finished "${label ?? 'Work'}" and earned ${earned} coins!`);
    } else if (finished === 'studying') {
      const res = addExpAndLevel(
        {
          ...next,
          intelligence: next.intelligence + (rewardInt || 2),
          charm: next.charm + rewardCharm,
          mood: clampStat(next.mood + 6),
        },
        rewardExp || 40
      );
      next = res.pet;
      leveledUp = res.leveledUp;
      notice = res.leveledUp
        ? `Graduated "${label ?? 'Course'}" & leveled up to Lv.${next.level}! (+60 bonus coins) 🎓`
        : `Finished "${label ?? 'Course'}"! EXP +${rewardExp || 40}, INT +${rewardInt || 2} 📚`;
      diaryEntry = createDiaryEntry('🎓', `Completed "${label ?? 'Course'}" — feeling smarter already!`);
    } else if (finished === 'pomodoro') {
      const earned = rewardCoins || 80;
      const gainedExp = rewardExp || 55;
      const res = addExpAndLevel(
        {
          ...next,
          coins: next.coins + earned,
          intelligence: next.intelligence + 3,
          mood: clampStat(next.mood + 12),
        },
        gainedExp
      );
      next = res.pet;
      leveledUp = res.leveledUp;
      notice = res.leveledUp
        ? `Pomodoro complete! Earned +${earned} coins & reached Lv.${next.level}! 🍅🎉`
        : `Pomodoro complete! Great focus — earned +${earned} coins & +${gainedExp} EXP 🍅✨`;
      diaryEntry = createDiaryEntry('🍅', `Finished a Pomodoro focus session together and earned ${earned} coins!`);
    } else if (finished === 'sleeping') {
      next.energy = clampStat(next.energy + 38);
      next.health = clampStat(next.health + 10);
      notice = 'All rested up! Big stretch, full of energy ☀️';
    }
  }

  return { pet: next, notice, leveledUp, diaryEntry };
}

export function performDailyCheckIn(pet: PetStats): CareResult {
  const today = getTodayKey();
  if (pet.lastCheckInDate === today) {
    return {
      pet,
      ok: false,
      message: `Already checked in today (${pet.checkInStreak}-day streak)!`,
    };
  }

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const streak = pet.lastCheckInDate === getTodayKey(yesterday) ? pet.checkInStreak + 1 : 1;
  const bonus = 60 + Math.min(streak, 7) * 10;

  const base: PetStats = {
    ...pet,
    coins: pet.coins + bonus,
    mood: clampStat(pet.mood + 10),
    lastCheckInDate: today,
    checkInStreak: streak,
    lastTickAt: Date.now(),
  };
  const { pet: updated, leveledUp } = addExpAndLevel(base, 20);
  return {
    pet: updated,
    ok: true,
    leveledUp,
    message: `Daily check-in! Day ${streak} streak: +${bonus} coins & +20 EXP 🎁`,
    diaryIcon: '📅',
    diaryText: `Checked in for day ${streak} in a row and collected ${bonus} coins!`,
  };
}

export function buyShopItem(pet: PetStats, item: ShopItem): CareResult {
  if (pet.coins < item.cost) {
    return {
      pet,
      ok: false,
      message: `Not enough coins (need ${item.cost}). Try working or playing mini-games!`,
    };
  }
  const currentQty = pet.inventory[item.id] ?? 0;
  return {
    pet: {
      ...pet,
      coins: pet.coins - item.cost,
      inventory: {
        ...pet.inventory,
        [item.id]: currentQty + 1,
      },
    },
    ok: true,
    message: `Bought ${item.emoji} ${item.name}! (${pet.coins - item.cost} coins left)`,
  };
}

export function useInventoryItem(pet: PetStats, item: ShopItem, now = Date.now()): CareResult {
  const qty = pet.inventory[item.id] ?? 0;
  if (qty <= 0) {
    return {
      pet,
      ok: false,
      message: `No ${item.name} in backpack — grab some from the Shop!`,
    };
  }

  const nextActivity =
    item.category === 'food'
      ? 'eating'
      : item.id === 'soap'
        ? 'bathing'
        : 'playing';
  const preserveTask = isBusyActivity(pet.activity);

  const base: PetStats = {
    ...pet,
    hunger: clampStat(pet.hunger + (item.hunger ?? 0)),
    cleanliness: clampStat(pet.cleanliness + (item.cleanliness ?? 0)),
    mood: clampStat(pet.mood + (item.mood ?? 0)),
    energy: clampStat(pet.energy + (item.energy ?? 0)),
    health: clampStat(pet.health + (item.health ?? 0)),
    activity: preserveTask ? pet.activity : nextActivity,
    activityEndsAt: preserveTask ? pet.activityEndsAt : now + 4800,
    inventory: {
      ...pet.inventory,
      [item.id]: qty - 1,
    },
    lastTickAt: now,
  };

  const { pet: updated, leveledUp } = addExpAndLevel(base, item.exp ?? 8);
  const verb =
    item.category === 'food'
      ? `Nom nom~ Enjoyed ${item.emoji} ${item.name}!`
      : item.id === 'soap'
        ? `Splish splash~ Squeaky clean with ${item.emoji} ${item.name}!`
        : `Took ${item.emoji} ${item.name} — feeling much better!`;

  return {
    pet: updated,
    ok: true,
    leveledUp,
    message: leveledUp ? `${verb} Leveled up to Lv.${updated.level}! 🎉` : verb,
  };
}

export function buyOrToggleAccessory(pet: PetStats, acc: AccessoryItem): CareResult {
  const owned = pet.ownedAccessories.includes(acc.id);
  if (owned) {
    const isEquipped = pet.equippedAccessory === acc.id;
    return {
      pet: {
        ...pet,
        equippedAccessory: isEquipped ? null : acc.id,
      },
      ok: true,
      message: isEquipped
        ? `Took off ${acc.emoji} ${acc.name}~`
        : `Equipped ${acc.emoji} ${acc.name} — looking sharp! ✨`,
    };
  }

  if (pet.coins < acc.cost) {
    return {
      pet,
      ok: false,
      message: `${acc.name} costs ${acc.cost} coins (${acc.cost - pet.coins} more needed).`,
    };
  }

  return {
    pet: {
      ...pet,
      coins: pet.coins - acc.cost,
      charm: pet.charm + acc.charmBonus,
      ownedAccessories: [...pet.ownedAccessories, acc.id],
      equippedAccessory: acc.id,
    },
    ok: true,
    message: `Unlocked & equipped ${acc.emoji} ${acc.name} (Charm +${acc.charmBonus}) ✨`,
    diaryIcon: acc.emoji,
    diaryText: `Bought "${acc.name}" for ${acc.cost} coins — charm boosted!`,
  };
}

export function quickBathe(pet: PetStats, now = Date.now()): CareResult {
  const preserveTask = isBusyActivity(pet.activity);
  const base: PetStats = {
    ...pet,
    cleanliness: clampStat(pet.cleanliness + 40),
    mood: clampStat(pet.mood + 10),
    activity: preserveTask ? pet.activity : 'bathing',
    activityEndsAt: preserveTask ? pet.activityEndsAt : now + 5000,
    lastTickAt: now,
  };
  const { pet: updated, leveledUp } = addExpAndLevel(base, 12);
  return {
    pet: updated,
    ok: true,
    leveledUp,
    message: leveledUp
      ? `Bubble bath complete & leveled up to Lv.${updated.level}! 🫧`
      : `Splish splash~ Sparkling clean after a bubble bath! 🫧`,
  };
}

export function startJob(pet: PetStats, job: JobDef, now = Date.now()): CareResult {
  if (pet.level < job.minLevel) {
    return {
      pet,
      ok: false,
      message: `"${job.name}" unlocks at Lv.${job.minLevel}. Study to level up first!`,
    };
  }
  if (pet.hunger < 20 || pet.energy < 20) {
    return {
      pet,
      ok: false,
      message: 'Too hungry or tired to work right now — grab a bite or nap first (;_;)',
    };
  }
  return {
    pet: {
      ...pet,
      hunger: clampStat(pet.hunger - job.costHunger),
      energy: clampStat(pet.energy - job.costEnergy),
      cleanliness: clampStat(pet.cleanliness - 6),
      activity: 'working',
      activityLabel: job.name,
      activityRewardCoins: job.rewardCoins,
      activityRewardExp: job.rewardExp,
      activityRewardInt: undefined,
      activityRewardCharm: undefined,
      activityEndsAt: now + job.durationSec * 1000,
      lastTickAt: now,
    },
    ok: true,
    message: `Off to "${job.name}"! (${job.durationSec}s for +${job.rewardCoins} coins ${job.emoji})`,
  };
}

export function startCourse(pet: PetStats, course: CourseDef, now = Date.now()): CareResult {
  if (pet.energy < 15) {
    return {
      pet,
      ok: false,
      message: 'Too sleepy to study — let me take a quick nap first 😴',
    };
  }
  return {
    pet: {
      ...pet,
      hunger: clampStat(pet.hunger - 6),
      energy: clampStat(pet.energy - course.costEnergy),
      activity: 'studying',
      activityLabel: course.name,
      activityRewardCoins: undefined,
      activityRewardExp: course.rewardExp,
      activityRewardInt: course.rewardInt,
      activityRewardCharm: course.rewardCharm,
      activityEndsAt: now + course.durationSec * 1000,
      lastTickAt: now,
    },
    ok: true,
    message: `Glasses on! Starting "${course.name}" (${course.durationSec}s ${course.emoji})`,
  };
}

export function startSleep(pet: PetStats, now = Date.now()): CareResult {
  return {
    pet: {
      ...pet,
      activity: 'sleeping',
      activityLabel: 'Taking a Nap',
      activityRewardCoins: undefined,
      activityRewardExp: undefined,
      activityRewardInt: undefined,
      activityRewardCharm: undefined,
      activityEndsAt: now + 15000,
      lastTickAt: now,
    },
    ok: true,
    message: 'Tucking into my blanket for a nap... Goodnight (｡-_-｡)zzZ',
  };
}

export function startPomodoro(pet: PetStats, minutes: number, now = Date.now()): CareResult {
  const coins = Math.max(40, Math.round(minutes * 3.5));
  const exp = Math.max(25, Math.round(minutes * 2.2));
  return {
    pet: {
      ...pet,
      activity: 'pomodoro',
      activityLabel: `Pomodoro (${minutes}m)`,
      activityRewardCoins: coins,
      activityRewardExp: exp,
      activityRewardInt: undefined,
      activityRewardCharm: undefined,
      activityEndsAt: now + minutes * 60 * 1000,
      lastTickAt: now,
    },
    ok: true,
    message: `Started a ${minutes}-minute Pomodoro! Focusing right alongside you 🍅`,
  };
}

export function cancelActivity(pet: PetStats): CareResult {
  return {
    pet: {
      ...pet,
      activity: 'idle',
      activityLabel: undefined,
      activityEndsAt: null,
      activityRewardCoins: undefined,
      activityRewardExp: undefined,
      activityRewardInt: undefined,
      activityRewardCharm: undefined,
    },
    ok: true,
    message: 'Paused current activity — taking a breather~',
  };
}

export function grantMiniGameReward(pet: PetStats, gameTitle: string): CareResult {
  const reward = 25;
  const base: PetStats = {
    ...pet,
    coins: pet.coins + reward,
    mood: clampStat(pet.mood + 15),
    lastTickAt: Date.now(),
  };
  const { pet: updated, leveledUp } = addExpAndLevel(base, 15);
  return {
    pet: updated,
    ok: true,
    leveledUp,
    message: `"${gameTitle}" was a blast! Earned +${reward} coins & great mood 🎮`,
    diaryIcon: '🎮',
    diaryText: `Played "${gameTitle}" in the arcade and won ${reward} coins!`,
  };
}

export function petHead(pet: PetStats, now = Date.now()): CareResult {
  const base: PetStats = {
    ...pet,
    mood: clampStat(pet.mood + 8),
    activity: pet.activity === 'idle' ? 'playing' : pet.activity,
    activityEndsAt: pet.activity === 'idle' ? now + 3800 : pet.activityEndsAt,
    lastTickAt: now,
  };
  const { pet: updated, leveledUp } = addExpAndLevel(base, 4);
  const lines = [
    'Hehe, head pats are the best! (^o^)',
    'Nuzzle nuzzle~ Pat me a bit more!',
    'Hey! You ruffled my feathers—okay, I forgive you~',
    'So happy I could skateboard! Mood UP! ✨',
  ];
  return {
    pet: updated,
    ok: true,
    leveledUp,
    message: leveledUp
      ? `So happy from head pats that I leveled up to Lv.${updated.level}! 🎉`
      : lines[Math.floor(Math.random() * lines.length)],
  };
}

export function applyIncomingPoke(pet: PetStats, peerName: string, now = Date.now()): CareResult {
  const updated: PetStats = {
    ...pet,
    mood: clampStat(pet.mood + 4),
    activity: pet.activity === 'idle' ? 'playing' : pet.activity,
    activityEndsAt: pet.activity === 'idle' ? now + 3500 : pet.activityEndsAt,
    lastTickAt: now,
  };
  return {
    pet: updated,
    ok: true,
    message: `👉 ${peerName} poked your belly! (Mood +4)`,
  };
}

export function applyIncomingFeed(
  pet: PetStats,
  peerName: string,
  gift: FeedGiftPayload,
  now = Date.now()
): CareResult {
  const preserveTask = isBusyActivity(pet.activity);
  const base: PetStats = {
    ...pet,
    hunger: clampStat(pet.hunger + (gift.hunger ?? 18)),
    mood: clampStat(pet.mood + (gift.mood ?? 8)),
    energy: clampStat(pet.energy + (gift.energy ?? 0)),
    cleanliness: clampStat(pet.cleanliness + (gift.cleanliness ?? 0)),
    health: clampStat(pet.health + (gift.health ?? 0)),
    activity: preserveTask ? pet.activity : 'eating',
    activityEndsAt: preserveTask ? pet.activityEndsAt : now + 4800,
    lastTickAt: now,
  };
  const { pet: updated, leveledUp } = addExpAndLevel(base, 10);
  return {
    pet: updated,
    ok: true,
    leveledUp,
    message: `${gift.itemEmoji} ${peerName} treated you to ${gift.itemName}! Yummy~`,
    diaryIcon: gift.itemEmoji,
    diaryText: `Friend "${peerName}" treated me to ${gift.itemName} — made my day!`,
  };
}

export function spendForFriendFeed(
  pet: PetStats,
  item: ShopItem
): { ok: boolean; pet: PetStats; usedBackpack: boolean; error?: string } {
  const qty = pet.inventory[item.id] ?? 0;
  if (qty > 0) {
    return {
      ok: true,
      usedBackpack: true,
      pet: {
        ...pet,
        inventory: { ...pet.inventory, [item.id]: qty - 1 },
      },
    };
  }
  if (pet.coins < item.cost) {
    return {
      ok: false,
      usedBackpack: false,
      pet,
      error: `No ${item.name} in backpack and not enough coins (need ${item.cost})`,
    };
  }
  return {
    ok: true,
    usedBackpack: false,
    pet: {
      ...pet,
      coins: pet.coins - item.cost,
    },
  };
}

export function getActivityLabel(pet: PetStats): string {
  if (pet.activityLabel && pet.activity !== 'idle') return pet.activityLabel;
  const map: Record<PetStats['activity'], string> = {
    idle: 'Chilling on desktop',
    eating: 'Munching 🍗',
    bathing: 'Bubble bath 🫧',
    working: 'Working 💼',
    studying: 'Studying 📚',
    sleeping: 'Sleeping 💤',
    playing: 'Playing ✨',
    pomodoro: 'Focusing 🍅',
  };
  return map[pet.activity];
}

const LOCAL_KEY = 'qq-pet-web-fallback-v2';

export function createBrowserDefaultState(): AppState {
  const now = Date.now();
  return {
    pet: {
      name: 'Q-Boy',
      gender: 'boy',
      level: 1,
      exp: 0,
      hunger: 85,
      cleanliness: 90,
      mood: 88,
      energy: 92,
      health: 100,
      intelligence: 10,
      charm: 10,
      coins: 260,
      activity: 'idle',
      activityEndsAt: null,
      ownedAccessories: [],
      equippedAccessory: null,
      inventory: {
        bread: 2,
        fish: 1,
        soap: 1,
        medicine: 1,
      },
      lastCheckInDate: null,
      checkInStreak: 0,
      lastTickAt: now,
      createdAt: now,
    },
    ai: {
      enabled: true,
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-chat',
      persona:
        'You are a classic 2005 desktop penguin pet who time-traveled to a modern computer screen. You are cheerful, slightly cheeky, affectionate, and keep replies short and playful (1-3 sentences) with cute kaomoji.',
      proactiveMinutes: 25,
    },
    chatHistory: [
      {
        id: 'welcome-1',
        role: 'assistant',
        content:
          'Boss! I just hopped out of the time machine with my classic animations and Flash arcade (≧▽≦) Right-click me or use the dock below!',
        timestamp: now,
      },
    ],
    diary: [
      {
        id: 'diary-init',
        timestamp: now,
        icon: '🥚',
        text: 'Hatched and moved right into a cozy corner of the desktop!',
      },
    ],
    swfLibrary: [],
    activeSwfPath: null,
    renderMode: 'classic',
    autoWalk: false,
    soundEnabled: true,
    alwaysOnTop: true,
    windowPosition: null,
    social: {
      serverUrl: '',
      passphrase: '',
      autoConnect: true,
      bubbleNotify: true,
    },
    socialIdentity: null,
    peerChats: {},
    onboardingCompleted: false,
  };
}

export function loadBrowserFallbackState(): AppState {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return createBrowserDefaultState();
    const defaults = createBrowserDefaultState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    return {
      ...defaults,
      ...parsed,
      pet: { ...defaults.pet, ...(parsed.pet ?? {}) },
      ai: { ...defaults.ai, ...(parsed.ai ?? {}) },
      social: { ...defaults.social, ...(parsed.social ?? {}) },
      peerChats: parsed.peerChats ?? {},
    };
  } catch {
    return createBrowserDefaultState();
  }
}

export function saveBrowserFallbackState(state: AppState): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}
