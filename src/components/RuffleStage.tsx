import React, { useEffect, useRef, useState } from 'react';
import type { RufflePlayerElement } from '../types';

interface RuffleStageProps {
  swfPath?: string;
  swfUrl?: string;
  width?: number;
  height?: number;
  transparent?: boolean;
  onExitSwf?: () => void;
}

let ruffleLoadedPromise: Promise<void> | null = null;

function ensureRuffleLoaded(): Promise<void> {
  if (window.RufflePlayer?.newest) return Promise.resolve();
  if (!ruffleLoadedPromise) {
    ruffleLoadedPromise = new Promise<void>((resolve, reject) => {
      const fail = (msg: string, scriptEl?: HTMLScriptElement) => {
        ruffleLoadedPromise = null;
        if (scriptEl && scriptEl.parentNode) {
          scriptEl.parentNode.removeChild(scriptEl);
        }
        reject(new Error(msg));
      };

      const existing = document.querySelector<HTMLScriptElement>('script[data-ruffle-runtime]');
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener(
          'error',
          () => fail('Failed to load Ruffle runtime script', existing),
          { once: true }
        );
        return;
      }

      (window as unknown as { RufflePlayer?: Record<string, unknown> }).RufflePlayer = {
        config: {
          publicPath: './ruffle/',
        },
      };

      const script = document.createElement('script');
      script.src = './ruffle/ruffle.js';
      script.dataset.ruffleRuntime = 'true';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => fail('Unable to load ./ruffle/ruffle.js', script);
      document.head.appendChild(script);
    });
  }
  return ruffleLoadedPromise;
}

export const RuffleStage: React.FC<RuffleStageProps> = ({
  swfPath,
  swfUrl,
  width = 168,
  height = 168,
  transparent = true,
  onExitSwf,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    let playerEl: RufflePlayerElement | null = null;

    async function mountSwf() {
      setStatus('loading');
      setErrorMsg('');

      try {
        await ensureRuffleLoaded();
        if (cancelled) return;

        let data: Uint8Array | null = null;
        if (swfUrl) {
          const resp = await fetch(swfUrl);
          if (!resp.ok) throw new Error(`Failed to load bundled SWF (${resp.status})`);
          data = new Uint8Array(await resp.arrayBuffer());
        } else if (swfPath) {
          if (!window.qqPetAPI) {
            throw new Error('Local SWF files require the Electron desktop app');
          }
          data = await window.qqPetAPI.readSwfFile(swfPath);
          if (!data) throw new Error('SWF file not found or unreadable — please pick it again');
        } else {
          throw new Error('No SWF file specified');
        }

        if (cancelled) return;

        const ruffle = window.RufflePlayer?.newest();
        if (!ruffle || !containerRef.current) {
          throw new Error('Failed to initialize Ruffle Flash player');
        }

        containerRef.current.innerHTML = '';
        playerEl = ruffle.createPlayer();
        playerEl.style.width = `${width}px`;
        playerEl.style.height = `${height}px`;
        playerEl.style.display = 'block';
        containerRef.current.appendChild(playerEl);

        await playerEl.load({
          data,
          backgroundColor: transparent ? null : '#0f172a',
          wmode: transparent ? 'transparent' : 'opaque',
          autoplay: 'on',
          unmuteOverlay: 'hidden',
          splashScreen: false,
          contextMenu: 'off',
        });

        if (!cancelled) {
          setStatus('ready');
        }
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(err instanceof Error ? err.message : String(err));
        }
      }
    }

    mountSwf();

    return () => {
      cancelled = true;
      if (playerEl && playerEl.parentNode) {
        playerEl.parentNode.removeChild(playerEl);
      }
    };
  }, [swfPath, swfUrl, width, height, transparent]);

  return (
    <div className="ruffle-stage" style={{ width, height }}>
      <div ref={containerRef} className="ruffle-canvas-wrap" style={{ width, height }} />
      {status === 'loading' && <div className="ruffle-overlay">Starting Flash engine...</div>}
      {status === 'error' && (
        <div className="ruffle-overlay error">
          <span>{errorMsg}</span>
          {onExitSwf && (
            <button type="button" className="mini-btn" onClick={onExitSwf}>
              Back
            </button>
          )}
        </div>
      )}
    </div>
  );
};
