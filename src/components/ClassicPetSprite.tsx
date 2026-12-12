import React, { useEffect, useRef, useState } from 'react';
import { AccessoryId, PetActivity, PetGender } from '../types';

interface ClassicPetSpriteProps {
  gender: PetGender;
  activity: PetActivity;
  walkDirection: 'left' | 'right' | null;
  health: number;
  equippedAccessory: AccessoryId | null;
  burstKey: number;
}

interface AtlasFrame {
  frame: { x: number; y: number; w: number; h: number };
  spriteSourceSize: { x: number; y: number };
  sourceSize: { w: number; h: number };
}

interface LayaAtlas {
  frames: Record<string, AtlasFrame>;
  meta: { image: string };
}

interface LoadedAtlas {
  frames: AtlasFrame[];
  image: HTMLImageElement;
}

type IdlePlayState = 'stand' | 'zayan' | 'zhaoshou' | 'xiuxian';

const atlasCache = new Map<string, Promise<LoadedAtlas>>();
let codexImagePromise: Promise<HTMLImageElement> | null = null;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

function loadLayaAtlas(gender: PetGender, aniName: string): Promise<LoadedAtlas> {
  const folder = gender === 'girl' ? 'MM' : 'GG';
  const key = `${folder}/${aniName}`;
  const cached = atlasCache.get(key);
  if (cached) return cached;

  const base = `./assets/qqpet13/${folder}`;
  const promise = fetch(`${base}/${aniName}.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<LayaAtlas>;
    })
    .then(async (json) => {
      const image = await loadImage(`${base}/${json.meta.image}`);
      const sortedKeys = Object.keys(json.frames).sort();
      const frames = sortedKeys.map((k) => json.frames[k]);
      return { frames, image };
    })
    .catch((err) => {
      atlasCache.delete(key);
      throw err;
    });

  atlasCache.set(key, promise);
  return promise;
}

function loadCodexSheet(): Promise<HTMLImageElement> {
  if (!codexImagePromise) {
    codexImagePromise = loadImage('./assets/codex/spritesheet.png').catch((err) => {
      codexImagePromise = null;
      throw err;
    });
  }
  return codexImagePromise;
}

const CODEX_CELL_W = 192;
const CODEX_CELL_H = 208;

const ACCESSORY_OVERLAY: Record<
  AccessoryId,
  { emoji: string; className: string }
> = {
  crown: { emoji: '👑', className: 'acc-top' },
  gradcap: { emoji: '🎓', className: 'acc-top' },
  santa: { emoji: '🎅', className: 'acc-top' },
  halo: { emoji: '✨', className: 'acc-halo' },
  sunglasses: { emoji: '🕶️', className: 'acc-eyes' },
};

function drawAtlasFrame(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  atlas: LoadedAtlas,
  frameIndex: number
) {
  if (atlas.frames.length === 0) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const f = atlas.frames[frameIndex % atlas.frames.length];
  const { x, y, w, h } = f.frame;
  const srcW = f.sourceSize.w || w;
  const srcH = f.sourceSize.h || h;
  const scale = Math.min((canvas.width - 6) / srcW, (canvas.height - 6) / srcH);
  const dw = w * scale;
  const dh = h * scale;
  const dx = (canvas.width - srcW * scale) / 2 + f.spriteSourceSize.x * scale;
  const dy = (canvas.height - srcH * scale) / 2 + f.spriteSourceSize.y * scale;
  ctx.drawImage(atlas.image, x, y, w, h, dx, dy, dw, dh);
}

export const ClassicPetSprite: React.FC<ClassicPetSpriteProps> = ({
  gender,
  activity,
  walkDirection,
  health,
  equippedAccessory,
  burstKey,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [idlePlay, setIdlePlay] = useState<IdlePlayState>('stand');
  const lastBigIdleAtRef = useRef<number>(Date.now());

  // Calm authentic QQ Pet idle scheduler:
  // Stays peacefully on neutral standing frame most of the time,
  // blinks naturally every 5-9s, and occasionally waves or stretches every 22-40s.
  useEffect(() => {
    if (activity !== 'idle' || walkDirection) {
      setIdlePlay('stand');
      return;
    }
    if (idlePlay !== 'stand') return;

    const waitMs = 5000 + Math.floor(Math.random() * 4500);
    const id = window.setTimeout(() => {
      const now = Date.now();
      const sinceBigIdle = now - lastBigIdleAtRef.current;
      const r = Math.random();

      if (sinceBigIdle > 22000 && r < 0.35) {
        lastBigIdleAtRef.current = now;
        setIdlePlay(Math.random() < 0.6 ? 'zhaoshou' : 'xiuxian');
      } else {
        setIdlePlay('zayan');
      }
    }, waitMs);

    return () => window.clearTimeout(id);
  }, [activity, walkDirection, idlePlay]);

  useEffect(() => {
    let cancelled = false;
    let timerId: number | null = null;

    const canvas = canvasRef.current;
    const rawCtx = canvas?.getContext('2d');
    if (!canvas || !rawCtx) return;
    const safeCanvas: HTMLCanvasElement = canvas;
    const context: CanvasRenderingContext2D = rawCtx;

    const drawCodexRow = (img: HTMLImageElement, row: number, frameCount: number, fps: number) => {
      let idx = 0;
      const render = () => {
        if (cancelled) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        const sx = (idx % frameCount) * CODEX_CELL_W;
        const sy = row * CODEX_CELL_H;
        const scale = Math.min((canvas.width - 10) / CODEX_CELL_W, (canvas.height - 8) / CODEX_CELL_H);
        const dw = CODEX_CELL_W * scale;
        const dh = CODEX_CELL_H * scale;
        const dx = (canvas.width - dw) / 2;
        const dy = canvas.height - dh - 4;
        context.drawImage(img, sx, sy, CODEX_CELL_W, CODEX_CELL_H, dx, dy, dw, dh);
        idx = (idx + 1) % frameCount;
      };
      render();
      if (!cancelled && frameCount > 1) {
        timerId = window.setInterval(render, Math.round(1000 / fps));
      }
    };

    const drawAtlasLoop = (atlas: LoadedAtlas, fps: number) => {
      let idx = 0;
      const render = () => {
        if (cancelled || atlas.frames.length === 0) return;
        drawAtlasFrame(context, canvas, atlas, idx);
        idx = (idx + 1) % atlas.frames.length;
      };
      render();
      if (!cancelled && atlas.frames.length > 1) {
        timerId = window.setInterval(render, Math.round(1000 / fps));
      }
    };

    const drawAtlasOnce = (atlas: LoadedAtlas, fps: number, onDone: () => void) => {
      let idx = 0;
      const render = () => {
        if (cancelled || atlas.frames.length === 0) return;
        drawAtlasFrame(context, canvas, atlas, idx);
        idx += 1;
        if (idx >= atlas.frames.length) {
          if (timerId !== null) {
            window.clearInterval(timerId);
            timerId = null;
          }
          onDone();
        }
      };
      render();
      if (!cancelled && idx < atlas.frames.length) {
        timerId = window.setInterval(render, Math.round(1000 / fps));
      }
    };

    async function startAnimation() {
      try {
        // Walking / Sleeping / Working / Studying / Pomodoro use classic spritesheet
        if (walkDirection === 'left') {
          const sheet = await loadCodexSheet();
          if (!cancelled) drawCodexRow(sheet, 1, 8, 7);
          return;
        }
        if (walkDirection === 'right') {
          const sheet = await loadCodexSheet();
          if (!cancelled) drawCodexRow(sheet, 2, 8, 7);
          return;
        }
        if (activity === 'sleeping') {
          const sheet = await loadCodexSheet();
          if (!cancelled) drawCodexRow(sheet, 6, 6, 3.5);
          return;
        }
        if (activity === 'working') {
          const sheet = await loadCodexSheet();
          if (!cancelled) drawCodexRow(sheet, 7, 6, 6);
          return;
        }
        if (activity === 'studying' || activity === 'pomodoro') {
          const sheet = await loadCodexSheet();
          if (!cancelled) drawCodexRow(sheet, 8, 8, 5.5);
          return;
        }

        // Active care animations (looping while active)
        if (activity === 'eating' || activity === 'bathing' || activity === 'playing') {
          const aniMap: Record<'eating' | 'bathing' | 'playing', { name: string; fps: number }> = {
            eating: { name: 'chifan', fps: 11 },
            bathing: { name: 'xizao', fps: 11 },
            playing: { name: 'huaban', fps: 11 },
          };
          const chosen = aniMap[activity];
          const atlas = await loadLayaAtlas(gender, chosen.name);
          if (!cancelled) drawAtlasLoop(atlas, chosen.fps);
          return;
        }

        // Calm idle: draw neutral standing frame once (zero idle redraw overhead)
        if (idlePlay === 'stand') {
          const atlas = await loadLayaAtlas(gender, 'zayan');
          if (!cancelled) drawAtlasFrame(context, safeCanvas, atlas, 0);
          return;
        }

        // Play chosen idle gesture once, then settle back to calm stand
        const fps = idlePlay === 'zayan' ? 11 : 9.5;
        const atlas = await loadLayaAtlas(gender, idlePlay);
        if (!cancelled) {
          drawAtlasOnce(atlas, fps, () => {
            if (!cancelled) setIdlePlay('stand');
          });
        }
      } catch (err) {
        console.error('[ClassicPetSprite] Animation load error:', err);
      }
    }

    startAnimation();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearInterval(timerId);
    };
  }, [gender, activity, walkDirection, idlePlay]);

  const acc = equippedAccessory ? ACCESSORY_OVERLAY[equippedAccessory] : null;

  return (
    <div className={`penguin-stage classic-stage activity-${activity}`}>
      {burstKey > 0 && (
        <div key={burstKey} className="floating-hearts" aria-hidden="true">
          <span>💖</span>
          <span>✨</span>
        </div>
      )}

      {acc && (
        <div className={`classic-accessory ${acc.className}`} aria-hidden="true">
          {acc.emoji}
        </div>
      )}

      {health < 60 && (
        <div className="effect-badge sick" aria-hidden="true">
          🤒 Feeling Sick
        </div>
      )}

      {activity === 'working' && (
        <div className="effect-badge" aria-hidden="true">
          💼 Working
        </div>
      )}

      {activity === 'studying' && (
        <div className="effect-badge" aria-hidden="true">
          📖 Studying
        </div>
      )}

      {activity === 'pomodoro' && (
        <div className="effect-badge pomo" aria-hidden="true">
          🍅 Focusing
        </div>
      )}

      {activity === 'sleeping' && (
        <div className="effect-zzz" aria-hidden="true">
          <span>Z</span>
          <span>z</span>
          <span>z</span>
        </div>
      )}

      <canvas
        ref={canvasRef}
        width={172}
        height={172}
        className="classic-pet-canvas"
      />
    </div>
  );
};
