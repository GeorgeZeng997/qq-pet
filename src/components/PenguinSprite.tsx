import React from 'react';
import { AccessoryId, PetActivity, PetGender } from '../types';

interface PenguinSpriteProps {
  gender: PetGender;
  activity: PetActivity;
  mood: number;
  hunger: number;
  cleanliness: number;
  health: number;
  equippedAccessory: AccessoryId | null;
  walkDirection: 'left' | 'right' | null;
  burstKey: number;
}

export const PenguinSprite: React.FC<PenguinSpriteProps> = ({
  gender,
  activity,
  mood,
  hunger,
  cleanliness,
  health,
  equippedAccessory,
  walkDirection,
  burstKey,
}) => {
  const isHappy = activity === 'playing' || activity === 'eating' || mood >= 80;
  const isSleeping = activity === 'sleeping';
  const isSad = !isSleeping && (hunger < 30 || mood < 35 || health < 60);
  const isDirty = cleanliness < 38;
  const scarfColor = gender === 'girl' ? '#f43f5e' : '#ef4444';
  const scarfDark = gender === 'girl' ? '#be123c' : '#b91c1c';

  return (
    <div
      className={`penguin-stage activity-${activity} ${
        walkDirection ? `walking walk-${walkDirection}` : ''
      }`}
    >
      {burstKey > 0 && (
        <div key={burstKey} className="floating-hearts" aria-hidden="true">
          <span>💖</span>
          <span>✨</span>
        </div>
      )}

      {activity === 'bathing' && (
        <div className="effect-bubbles" aria-hidden="true">
          <span className="bubble b1" />
          <span className="bubble b2" />
          <span className="bubble b3" />
        </div>
      )}

      {activity === 'sleeping' && (
        <div className="effect-zzz" aria-hidden="true">
          <span>Z</span>
          <span>z</span>
          <span>z</span>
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

      {activity === 'eating' && (
        <div className="effect-badge" aria-hidden="true">
          🍗 Nom~
        </div>
      )}

      <svg
        className="penguin-svg"
        viewBox="0 0 180 194"
        width="156"
        height="168"
        role="img"
        aria-label="QQ Pet Penguin"
      >
        <defs>
          <radialGradient id="bodyGrad" cx="42%" cy="30%" r="68%">
            <stop offset="0%" stopColor="#3b4256" />
            <stop offset="65%" stopColor="#1f2433" />
            <stop offset="100%" stopColor="#121622" />
          </radialGradient>
          <linearGradient id="bellyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#e2e8f0" />
          </linearGradient>
          <linearGradient id="beakGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#fde047" />
            <stop offset="100%" stopColor="#f59e0b" />
          </linearGradient>
        </defs>

        <ellipse
          className="penguin-shadow"
          cx="90"
          cy="178"
          rx="46"
          ry="9"
          fill="rgba(15, 23, 42, 0.24)"
        />

        <g className="penguin-body-group">
          <ellipse cx="68" cy="168" rx="17" ry="8" fill="#f59e0b" stroke="#b45309" strokeWidth="2" />
          <ellipse cx="112" cy="168" rx="17" ry="8" fill="#f59e0b" stroke="#b45309" strokeWidth="2" />

          <path
            className="wing-left"
            d="M42 100 C20 109, 16 139, 34 147 C44 150, 52 134, 50 116 Z"
            fill="#1f2433"
          />
          <path
            className="wing-right"
            d="M138 100 C160 109, 164 139, 146 147 C136 150, 128 134, 130 116 Z"
            fill="#1f2433"
          />

          <ellipse cx="90" cy="112" rx="54" ry="58" fill="url(#bodyGrad)" />
          <circle cx="90" cy="68" r="46" fill="url(#bodyGrad)" />
          <ellipse cx="90" cy="122" rx="37" ry="42" fill="url(#bellyGrad)" />

          {gender === 'girl' && (
            <g transform="translate(115, 29) rotate(18)">
              <ellipse cx="-10" cy="0" rx="11" ry="7" fill="#fb7185" stroke="#be123c" strokeWidth="1.5" />
              <ellipse cx="10" cy="0" rx="11" ry="7" fill="#fb7185" stroke="#be123c" strokeWidth="1.5" />
              <circle cx="0" cy="0" r="5" fill="#f43f5e" stroke="#be123c" strokeWidth="1.5" />
            </g>
          )}

          {/* Accessories: Headgear */}
          {equippedAccessory === 'crown' && (
            <path
              d="M66 28 L72 10 L83 22 L90 7 L97 22 L108 10 L114 28 Z"
              fill="#facc15"
              stroke="#ca8a04"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          )}
          {equippedAccessory === 'gradcap' && (
            <g>
              <polygon points="90,8 128,22 90,34 52,22" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.5" />
              <rect x="70" y="26" width="40" height="8" rx="3" fill="#0f172a" />
              <line x1="124" y1="23" x2="124" y2="39" stroke="#facc15" strokeWidth="2.5" />
              <circle cx="124" cy="40" r="3.2" fill="#facc15" />
            </g>
          )}
          {equippedAccessory === 'santa' && (
            <g>
              <path d="M58 32 Q88 -2 122 30 Z" fill="#ef4444" stroke="#b91c1c" strokeWidth="1.5" />
              <rect x="55" y="26" width="70" height="10" rx="5" fill="#f8fafc" />
              <circle cx="122" cy="14" r="6.5" fill="#f8fafc" />
            </g>
          )}
          {equippedAccessory === 'halo' && (
            <ellipse
              cx="90"
              cy="12"
              rx="28"
              ry="7"
              fill="none"
              stroke="#fde047"
              strokeWidth="4"
            />
          )}

          {/* Scarf */}
          <path
            d="M47 96 Q90 112 133 96 L130 110 Q90 124 50 110 Z"
            fill={scarfColor}
            stroke={scarfDark}
            strokeWidth="1.5"
          />
          <path
            d="M104 107 L121 105 L126 135 Q115 139 107 134 Z"
            fill={scarfColor}
            stroke={scarfDark}
            strokeWidth="1.5"
          />
          <line x1="110" y1="130" x2="123" y2="128" stroke="#fecaca" strokeWidth="2" strokeLinecap="round" />

          <ellipse cx="58" cy="80" rx="8" ry="4.5" fill="#fb7185" opacity={isHappy ? 0.65 : 0.32} />
          <ellipse cx="122" cy="80" rx="8" ry="4.5" fill="#fb7185" opacity={isHappy ? 0.65 : 0.32} />

          {/* Eyes */}
          {isSleeping ? (
            <g stroke="#f8fafc" strokeWidth="3" strokeLinecap="round" fill="none">
              <path d="M62 66 Q71 73 80 66" />
              <path d="M100 66 Q109 73 118 66" />
            </g>
          ) : activity === 'playing' ? (
            <g stroke="#f8fafc" strokeWidth="3.2" strokeLinecap="round" fill="none">
              <path d="M62 68 Q71 58 80 68" />
              <path d="M100 68 Q109 58 118 68" />
            </g>
          ) : (
            <g className="penguin-eyes">
              <ellipse cx="71" cy="64" rx="11" ry="13" fill="#ffffff" />
              <ellipse cx="109" cy="64" rx="11" ry="13" fill="#ffffff" />
              <circle cx="73" cy={isSad ? 67 : 64} r="5.5" fill="#0f172a" />
              <circle cx="107" cy={isSad ? 67 : 64} r="5.5" fill="#0f172a" />
              <circle cx="75" cy={isSad ? 64 : 61} r="2.2" fill="#ffffff" />
              <circle cx="109" cy={isSad ? 64 : 61} r="2.2" fill="#ffffff" />
            </g>
          )}

          {/* Sunglasses accessory */}
          {equippedAccessory === 'sunglasses' && (
            <g>
              <rect x="54" y="54" width="32" height="19" rx="5" fill="#0f172a" stroke="#38bdf8" strokeWidth="2" />
              <rect x="94" y="54" width="32" height="19" rx="5" fill="#0f172a" stroke="#38bdf8" strokeWidth="2" />
              <line x1="86" y1="62" x2="94" y2="62" stroke="#38bdf8" strokeWidth="2.5" />
              <line x1="60" y1="59" x2="68" y2="59" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
              <line x1="100" y1="59" x2="108" y2="59" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
            </g>
          )}

          {/* Study / Pomodoro glasses */}
          {(activity === 'studying' || activity === 'pomodoro') && equippedAccessory !== 'sunglasses' && (
            <g fill="rgba(186, 230, 253, 0.28)" stroke="#38bdf8" strokeWidth="2.4">
              <circle cx="71" cy="64" r="14" />
              <circle cx="109" cy="64" r="14" />
              <line x1="85" y1="64" x2="95" y2="64" />
            </g>
          )}

          {/* Beak */}
          <path
            className="penguin-beak"
            d={
              activity === 'eating'
                ? 'M73 78 Q90 70 107 78 Q90 96 73 78 Z'
                : 'M74 78 Q90 72 106 78 Q90 90 74 78 Z'
            }
            fill="url(#beakGrad)"
            stroke="#d97706"
            strokeWidth="1.5"
          />

          {/* Sick patch */}
          {health < 60 && (
            <rect x="74" y="38" width="32" height="10" rx="3" fill="#bae6fd" stroke="#0284c7" strokeWidth="1.2" />
          )}

          {isDirty && (
            <g opacity="0.55" fill="#94a3b8">
              <circle cx="78" cy="132" r="4" />
              <circle cx="104" cy="122" r="3.2" />
              <circle cx="96" cy="140" r="2.6" />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
};
