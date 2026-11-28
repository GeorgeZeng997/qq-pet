import React, { useState } from 'react';
import { Eye, EyeOff, Globe, KeyRound, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { PetGender, SocialConfig } from '../types';
import { extractDisplayDomain, normalizeServerUrl } from '../utils/serverUrl';

interface OnboardingPanelProps {
  initialName: string;
  initialGender: PetGender;
  initialSocial: SocialConfig;
  onComplete: (params: {
    name: string;
    gender: PetGender;
    social: SocialConfig;
  }) => Promise<{ ok: boolean; error?: string }>;
  onSkip: (params: { name: string; gender: PetGender }) => void;
}

export const OnboardingPanel: React.FC<OnboardingPanelProps> = ({
  initialName,
  initialGender,
  initialSocial,
  onComplete,
  onSkip,
}) => {
  const [name, setName] = useState(initialName);
  const [gender, setGender] = useState<PetGender>(initialGender);
  const [domainInput, setDomainInput] = useState(extractDisplayDomain(initialSocial.serverUrl));
  const [passphrase, setPassphrase] = useState(initialSocial.passphrase);
  const [showPass, setShowPass] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedPreview = normalizeServerUrl(domainInput);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const serverUrl = normalizeServerUrl(domainInput);
    const trimmedPass = passphrase.trim();

    if (!serverUrl) {
      setError('Please enter your relay server domain (e.g. pet.example.com)');
      return;
    }
    if (!trimmedPass) {
      setError('Please enter your shared friends passphrase');
      return;
    }

    setError(null);
    setConnecting(true);
    try {
      const res = await onComplete({
        name: name.trim() || (gender === 'girl' ? 'Q-Girl' : 'Q-Boy'),
        gender,
        social: {
          ...initialSocial,
          serverUrl,
          passphrase: trimmedPass,
          autoConnect: true,
        },
      });
      if (!res.ok) {
        setError(res.error || 'Connection failed. Please verify the domain and passphrase.');
      }
    } finally {
      setConnecting(false);
    }
  };

  return (
    <aside className="drawer-panel onboarding-panel">
      <header className="onboarding-header">
        <div className="onboarding-badge">
          <Sparkles size={13} /> First-Launch Setup
        </div>
        <h2>Adopt Your Desktop Penguin</h2>
        <p>Name your pet and enter your private relay domain &amp; passphrase to start E2EE 1-to-1 whispers.</p>
      </header>

      <form className="onboarding-form" onSubmit={handleSubmit}>
        <div className="form-group">
          <label>1. Pet Name &amp; Style</label>
          <div className="inline-row">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={12}
              placeholder="Name your penguin..."
              disabled={connecting}
            />
            <div className="gender-switch">
              <button
                type="button"
                className={gender === 'boy' ? 'active' : ''}
                disabled={connecting}
                onClick={() => setGender('boy')}
              >
                Q-Boy
              </button>
              <button
                type="button"
                className={gender === 'girl' ? 'active' : ''}
                disabled={connecting}
                onClick={() => setGender('girl')}
              >
                Q-Girl
              </button>
            </div>
          </div>
        </div>

        <div className="form-group">
          <label>
            <Globe size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} />
            2. Server Domain (bare domain works — auto-formats to WSS)
          </label>
          <input
            type="text"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder="e.g. pet.example.com"
            disabled={connecting}
            autoFocus
          />
          {normalizedPreview && (
            <span className="onboarding-url-hint">Endpoint: {normalizedPreview}</span>
          )}
        </div>

        <div className="form-group">
          <label>
            <KeyRound size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} />
            3. Shared Friends Passphrase
          </label>
          <div className="pass-input-wrap">
            <input
              type={showPass ? 'text' : 'password'}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Enter the invite passphrase..."
              disabled={connecting}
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

        <div className="e2ee-banner">
          <ShieldCheck size={14} />
          <span>
            End-to-End Encrypted (X25519 + AES-256-GCM): keys are derived locally, plaintext never reaches the server, and chats stay only on your device.
          </span>
        </div>

        {error && <div className="ai-notice">{error}</div>}

        <div className="onboarding-actions">
          <button
            type="button"
            className="mini-btn ghost"
            disabled={connecting}
            onClick={() =>
              onSkip({
                name: name.trim() || (gender === 'girl' ? 'Q-Girl' : 'Q-Boy'),
                gender,
              })
            }
          >
            Skip for now (Offline)
          </button>
          <button
            type="submit"
            className="primary-btn onboarding-submit"
            disabled={connecting || !domainInput.trim() || !passphrase.trim()}
          >
            <Lock size={13} />
            {connecting ? 'Verifying Handshake...' : 'Verify & Connect'}
          </button>
        </div>
      </form>
    </aside>
  );
};
