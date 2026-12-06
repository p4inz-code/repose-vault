import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowRight, AlertCircle, Copy, Check, Eye, EyeOff
} from 'lucide-react';
import type { PasskeyType, ThemeMode } from './lockTypes';
import type { OSPlatform } from './types';
import { ReposeLogo } from './ReposeLogo';
import { OSTitlebar } from './OSTitlebar';
import { CustomToggle } from './CustomControls';
import { generateRecoveryKey } from './cryptoEngine';

interface LockScreenProps {
  os: OSPlatform;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onAuthenticated: (key: string, mode?: PasskeyType) => Promise<void> | void;
  onCompleteSetup?: (passphrase: string, quickPin?: string, recoveryKey?: string) => Promise<void> | void;
  onResetVault?: () => Promise<void> | void;
  needsSetup?: boolean;
  authError?: string | null;
}

export function LockScreen({
  os,
  theme,
  onToggleTheme,
  onAuthenticated,
  onCompleteSetup,
  onResetVault,
  needsSetup = false,
  authError,
}: LockScreenProps) {
  // Modes: 'pin' (default 6-digit biometric style), 'password' (master passphrase), 'recovery'
  const [authMode, setAuthMode] = useState<PasskeyType>(() => {
    const saved = localStorage.getItem('repose_auth_mode') as PasskeyType | null;
    return saved === 'password' || saved === 'recovery' || saved === 'pin' ? saved : 'password';
  });
  const [pinDigits, setPinDigits] = useState<string[]>([]);
  const [textPassword, setTextPassword] = useState<string>('');
  const [recoveryKey, setRecoveryKey] = useState<string>('');
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showSetupPass, setShowSetupPass] = useState<boolean>(false);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // First-time Vault Setup (A -> B -> C)
  const [setupStep, setSetupStep] = useState<'a' | 'b' | 'c'>('a');
  const [newPass, setNewPass] = useState<string>('');
  const [confirmPass, setConfirmPass] = useState<string>('');
  const [newPin, setNewPin] = useState<string>('');
  const [generatedRecovery] = useState<string>(() => generateRecoveryKey());
  const [savedRecoveryAck, setSavedRecoveryAck] = useState<boolean>(false);
  const [copiedRecovery, setCopiedRecovery] = useState<boolean>(false);

  const isDark = theme === 'dark';
  const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  const verifyAuth = useCallback(async (credential: string) => {
    setIsVerifying(true);
    setErrorMessage(null);

    const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
    if (isTauri) {
      try {
        await onAuthenticated(credential, authMode);
        localStorage.setItem('repose_auth_mode', authMode);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : String(err));
        setPinDigits([]);
      } finally {
        setIsVerifying(false);
      }
      return;
    }

    setTimeout(() => {
      setIsVerifying(false);
      if (
        credential === '123456' ||
        credential === 'DemoVaultPass123!' ||
        credential === 'demo-master-key-123' ||
        credential.length >= 6
      ) {
        localStorage.setItem('repose_auth_mode', authMode);
        onAuthenticated(credential, authMode);
      } else {
        setErrorMessage('Authentication rejected: signature mismatch.');
        setPinDigits([]);
      }
    }, 320);
  }, [authMode, onAuthenticated]);

  const handlePinPress = (digit: string) => {
    if (pinDigits.length < 6) {
      const next = [...pinDigits, digit];
      setPinDigits(next);
      setErrorMessage(null);
      if (next.length === 6) {
        verifyAuth(next.join(''));
      }
    }
  };

  const handlePinBackspace = () => {
    setPinDigits(prev => prev.slice(0, -1));
  };

  useEffect(() => {
    if (needsSetup || authMode !== 'pin') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isVerifying) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setPinDigits(prev => {
          if (prev.length >= 6) return prev;
          const next = [...prev, e.key];
          setErrorMessage(null);
          if (next.length === 6) {
            setTimeout(() => verifyAuth(next.join('')), 0);
          }
          return next;
        });
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setPinDigits(prev => prev.slice(0, -1));
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setPinDigits([]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authMode, isVerifying, needsSetup, verifyAuth]);

  return (
    <div className={`h-screen w-screen relative overflow-hidden select-none flex flex-col justify-between transition-colors duration-200 ${
      isDark ? 'bg-[#090a0f] text-[#f2f2f7]' : 'bg-[#f8f9fa] text-[#1c1c1e]'
    }`}>
      {/* Top Native OS Titlebar Frame */}
      <OSTitlebar
        os={os}
        theme={theme}
        onToggleTheme={onToggleTheme}
        isLocked={true}
      />

      {/* Precision ambient subtle glow */}
      <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[650px] h-[450px] rounded-full blur-[150px] pointer-events-none transition-opacity duration-500 ${
        isDark ? 'bg-zinc-700/10' : 'bg-zinc-300/30'
      }`} />

      {/* Main Lock Card */}
      <main className="flex-1 flex items-center justify-center p-6 z-20">
        <div className={`w-full max-w-[370px] rounded-2xl p-7 border transition-all ${
          isDark
            ? 'bg-zinc-900/85 border-zinc-800/90 shadow-[0_24px_50px_rgba(0,0,0,0.6)] backdrop-blur-xl'
            : 'bg-white/95 border-zinc-200/90 shadow-[0_20px_50px_rgba(0,0,0,0.06)] backdrop-blur-xl'
        }`}>
          <div className="flex flex-col items-center text-center space-y-4">
            
            {/* Logo and App Title */}
            <div className="flex flex-col items-center gap-2">
              <ReposeLogo size={36} />
              <div>
                <h1 className="text-sm font-semibold tracking-tight">Repose</h1>
                <p className="text-[11px] opacity-50 mt-0.5">
                  {needsSetup
                    ? setupStep === 'a'
                      ? 'Step 1 of 3 — Create your master passphrase'
                      : setupStep === 'b'
                      ? 'Step 2 of 3 — Save your recovery key'
                      : 'Step 3 of 3 — Vault ready'
                    : 'Unlock your local vault'}
                </p>
              </div>
            </div>

            {needsSetup ? (
              <div className="w-full space-y-3 text-left repose-enter">
                {errorMessage && (
                  <div className="flex items-center gap-1.5 text-xs text-rose-500 font-medium">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {setupStep === 'a' && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="text-[11px] opacity-60 block mb-1">Master Passphrase</label>
                      <div className="relative">
                        <input
                          type={showSetupPass ? 'text' : 'password'}
                          maxLength={1024}
                          placeholder="At least 8 characters..."
                          value={newPass}
                          onChange={e => { setNewPass(e.target.value); setErrorMessage(null); }}
                          autoFocus
                          className={`w-full pl-3 pr-9 py-2 rounded-lg border text-xs font-mono outline-hidden ${
                            isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-white border-zinc-300 text-black'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowSetupPass(v => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-50 hover:opacity-100 cursor-pointer"
                          title={showSetupPass ? 'Hide passphrase' : 'Show passphrase'}
                        >
                          {showSetupPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="text-[11px] opacity-60 block mb-1">Confirm Passphrase</label>
                      <input
                        type={showSetupPass ? 'text' : 'password'}
                        maxLength={1024}
                        placeholder="Repeat passphrase..."
                        value={confirmPass}
                        onChange={e => { setConfirmPass(e.target.value); setErrorMessage(null); }}
                        className={`w-full px-3 py-2 rounded-lg border text-xs font-mono outline-hidden ${
                          isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-white border-zinc-300 text-black'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="text-[11px] opacity-60 block mb-1">Optional 6-Digit Quick PIN</label>
                      <input
                        type="password"
                        maxLength={6}
                        placeholder="6 digits (optional)"
                        value={newPin}
                        onChange={e => { setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6)); setErrorMessage(null); }}
                        className={`w-full px-3 py-2 rounded-lg border text-xs font-mono outline-hidden ${
                          isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-white border-zinc-300 text-black'
                        }`}
                      />
                    </div>
                    <button
                      onClick={() => {
                        if (newPass.length < 8) {
                          setErrorMessage('Use at least 8 characters for your master passphrase.');
                          return;
                        }
                        if (newPass !== confirmPass) {
                          setErrorMessage('Passphrases do not match.');
                          return;
                        }
                        if (newPin.length > 0 && newPin.length !== 6) {
                          setErrorMessage('Quick PIN must be exactly 6 digits (or leave empty).');
                          return;
                        }
                        setSetupStep('b');
                      }}
                      className={`w-full py-2.5 rounded-lg font-medium text-xs flex items-center justify-center gap-2 cursor-pointer ${
                        isDark ? 'bg-white hover:bg-zinc-200 text-black' : 'bg-black hover:bg-zinc-800 text-white'
                      }`}
                    >
                      <span>Continue</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {setupStep === 'b' && (
                  <div className="space-y-3">
                    <div className={`p-3 rounded-lg border space-y-2 ${
                      isDark ? 'bg-zinc-950 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                    }`}>
                      <span className="text-[11px] opacity-60 block">Emergency Recovery Key</span>
                      <code className="text-xs font-mono block break-normal select-all leading-relaxed">
                        {generatedRecovery}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(generatedRecovery);
                          setCopiedRecovery(true);
                          setTimeout(() => setCopiedRecovery(false), 1500);
                        }}
                        className={`px-2.5 py-1 rounded text-[11px] flex items-center gap-1.5 cursor-pointer ${
                          isDark ? 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700' : 'bg-zinc-200 text-zinc-800 hover:bg-zinc-300'
                        }`}
                      >
                        {copiedRecovery ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedRecovery ? 'Copied' : 'Copy Recovery Key'}</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="opacity-80">I saved my recovery key offline</span>
                      <CustomToggle checked={savedRecoveryAck} onChange={setSavedRecoveryAck} isDark={isDark} />
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setSetupStep('a')}
                        className={`px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                          isDark ? 'border-zinc-800 hover:bg-zinc-800' : 'border-zinc-300 hover:bg-zinc-100'
                        }`}
                      >
                        Back
                      </button>
                      <button
                        disabled={!savedRecoveryAck}
                        onClick={() => setSetupStep('c')}
                        className={`flex-1 py-2 rounded-lg font-medium text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 ${
                          isDark ? 'bg-white hover:bg-zinc-200 text-black' : 'bg-black hover:bg-zinc-800 text-white'
                        }`}
                      >
                        <span>Next</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {setupStep === 'c' && (
                  <div className="space-y-3 text-center">
                    <p className="text-xs opacity-70">
                      Your vault will be encrypted locally on this PC. Nothing leaves your device.
                    </p>
                    <button
                      disabled={isVerifying}
                      onClick={async () => {
                        setIsVerifying(true);
                        try {
                          if (onCompleteSetup) {
                            localStorage.setItem('repose_auth_mode', newPin.length === 6 ? 'pin' : 'password');
                            await onCompleteSetup(newPass, newPin || undefined, generatedRecovery);
                          } else {
                            await onAuthenticated(newPass);
                          }
                        } catch (err) {
                          setErrorMessage(err instanceof Error ? err.message : String(err));
                          setSetupStep('a');
                        } finally {
                          setIsVerifying(false);
                        }
                      }}
                      className={`w-full py-2.5 rounded-lg font-medium text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 ${
                        isDark ? 'bg-white hover:bg-zinc-200 text-black' : 'bg-black hover:bg-zinc-800 text-white'
                      }`}
                    >
                      <span>{isVerifying ? 'Encrypting Vault...' : 'Create & Open Vault'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
            {/* Segmented Auth Mode Switcher */}
            <div className={`w-full flex items-center justify-center p-0.5 rounded-lg border text-xs ${
              isDark ? 'bg-zinc-950 border-zinc-800' : 'bg-zinc-100 border-zinc-200'
            }`}>
              <button
                onClick={() => { setAuthMode('pin'); setErrorMessage(null); }}
                className={`flex-1 py-1 rounded cursor-pointer font-medium transition-colors ${
                  authMode === 'pin'
                    ? (isDark ? 'bg-zinc-800 text-white' : 'bg-white text-black shadow-2xs')
                    : 'opacity-50 hover:opacity-100'
                }`}
              >
                Quick PIN
              </button>
              <button
                onClick={() => { setAuthMode('password'); setErrorMessage(null); }}
                className={`flex-1 py-1 rounded cursor-pointer font-medium transition-colors ${
                  authMode === 'password'
                    ? (isDark ? 'bg-zinc-800 text-white' : 'bg-white text-black shadow-2xs')
                    : 'opacity-50 hover:opacity-100'
                }`}
              >
                Passphrase
              </button>
              <button
                onClick={() => { setAuthMode('recovery'); setErrorMessage(null); }}
                className={`flex-1 py-1 rounded cursor-pointer font-medium transition-colors ${
                  authMode === 'recovery'
                    ? (isDark ? 'bg-zinc-800 text-white' : 'bg-white text-black shadow-2xs')
                    : 'opacity-50 hover:opacity-100'
                }`}
              >
                Recovery
              </button>
            </div>

            {/* Error Message */}
            {(errorMessage || authError) && (
              <div className="flex items-center gap-1.5 text-xs text-rose-500 font-medium">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorMessage || authError}</span>
              </div>
            )}

            {/* MODE 1: Quick PIN with Numeric Pad */}
            {authMode === 'pin' && (
              <div className="w-full space-y-4">
                {/* 6-Digit PIN Indicators */}
                <div className="flex justify-center items-center gap-3 py-1">
                  {[0, 1, 2, 3, 4, 5].map(idx => {
                    const isFilled = pinDigits.length > idx;
                    return (
                      <div
                        key={idx}
                        className={`w-3.5 h-3.5 rounded-full border transition-all duration-150 ${
                          isFilled
                            ? (isDark ? 'bg-white border-white scale-110' : 'bg-black border-black scale-110')
                            : (isDark ? 'border-zinc-700 bg-zinc-800/40' : 'border-zinc-300 bg-zinc-100')
                        }`}
                      />
                    );
                  })}
                </div>

                {/* 3x4 Numeric Keypad */}
                <div className="grid grid-cols-3 gap-2 w-full max-w-[240px] mx-auto">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(digit => (
                    <button
                      key={digit}
                      onClick={() => handlePinPress(digit)}
                      disabled={isVerifying}
                      className={`h-11 rounded-lg text-sm font-semibold font-mono border transition-all cursor-pointer active:scale-95 ${
                        isDark
                          ? 'bg-zinc-800/60 border-zinc-750 text-white hover:bg-zinc-700/80 hover:border-zinc-600'
                          : 'bg-zinc-100/80 border-zinc-200 text-zinc-900 hover:bg-zinc-200/90'
                      }`}
                    >
                      {digit}
                    </button>
                  ))}
                  {/* Clear PIN */}
                  <button
                    onClick={() => { setPinDigits([]); setErrorMessage(null); }}
                    disabled={isVerifying || pinDigits.length === 0}
                    className={`h-11 rounded-lg flex items-center justify-center text-[11px] font-medium border transition-all cursor-pointer disabled:opacity-30 ${
                      isDark
                        ? 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800'
                        : 'bg-zinc-50 border-zinc-200 text-zinc-600 hover:text-black hover:bg-zinc-100'
                    }`}
                  >
                    Clear
                  </button>
                  <button
                    onClick={() => handlePinPress('0')}
                    disabled={isVerifying}
                    className={`h-11 rounded-lg text-sm font-semibold font-mono border transition-all cursor-pointer active:scale-95 ${
                      isDark
                        ? 'bg-zinc-800/60 border-zinc-750 text-white hover:bg-zinc-700/80 hover:border-zinc-600'
                        : 'bg-zinc-100/80 border-zinc-200 text-zinc-900 hover:bg-zinc-200/90'
                    }`}
                  >
                    0
                  </button>
                  {/* Backspace */}
                  <button
                    onClick={handlePinBackspace}
                    disabled={isVerifying || pinDigits.length === 0}
                    className={`h-11 rounded-lg flex items-center justify-center text-xs font-mono border transition-all cursor-pointer disabled:opacity-30 ${
                      isDark
                        ? 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800'
                        : 'bg-zinc-50 border-zinc-200 text-zinc-600 hover:text-black hover:bg-zinc-100'
                    }`}
                  >
                    ⌫
                  </button>
                </div>

                {!isTauri && <p className="text-[10px] font-mono opacity-40">Demo PIN: 123456</p>}
              </div>
            )}

            {/* MODE 2: Master Passphrase */}
            {authMode === 'password' && (
              <div className="w-full space-y-3">
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    maxLength={1024}
                    placeholder="Enter master passphrase..."
                    value={textPassword}
                    onChange={e => { setTextPassword(e.target.value); setErrorMessage(null); }}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && textPassword && !isVerifying) verifyAuth(textPassword);
                    }}
                    autoFocus
                    className={`w-full pl-3.5 pr-9 py-2.5 rounded-lg border text-xs font-mono transition-colors outline-hidden ${
                      isDark
                        ? 'bg-zinc-950/80 border-zinc-800 text-white placeholder-zinc-600 focus:border-zinc-600'
                        : 'bg-white border-zinc-300 text-black placeholder-zinc-400 focus:border-zinc-500'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-50 hover:opacity-100 cursor-pointer"
                    title={showPassword ? 'Hide passphrase' : 'Show passphrase'}
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <button
                  onClick={() => verifyAuth(textPassword)}
                  disabled={isVerifying || !textPassword}
                  className={`w-full py-2.5 rounded-lg font-medium text-xs flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-40 ${
                    isDark
                      ? 'bg-white hover:bg-zinc-200 text-black'
                      : 'bg-black hover:bg-zinc-800 text-white'
                  }`}
                >
                  {isVerifying ? (
                    <span>Deriving Argon2id keys...</span>
                  ) : (
                    <>
                      <span>Unlock Vault</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
                {!isTauri && <p className="text-[10px] font-mono opacity-40">Demo: DemoVaultPass123!</p>}
              </div>
            )}

            {/* MODE 3: Recovery Key */}
            {authMode === 'recovery' && (
              <div className="w-full space-y-3">
                <textarea
                  rows={3}
                  maxLength={1024}
                  placeholder="Enter 24-word recovery phrase or emergency key..."
                  value={recoveryKey}
                  onChange={e => setRecoveryKey(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border text-xs font-mono resize-none transition-colors outline-hidden ${
                    isDark
                      ? 'bg-zinc-950/80 border-zinc-800 text-white placeholder-zinc-600 focus:border-zinc-600'
                      : 'bg-white border-zinc-300 text-black placeholder-zinc-400 focus:border-zinc-500'
                  }`}
                />

                <button
                  onClick={() => verifyAuth(recoveryKey.trim())}
                  disabled={isVerifying || !recoveryKey.trim()}
                  className={`w-full py-2.5 rounded-lg font-medium text-xs flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-40 ${
                    isDark
                      ? 'bg-white hover:bg-zinc-200 text-black'
                      : 'bg-black hover:bg-zinc-800 text-white'
                  }`}
                >
                  {isVerifying ? (
                    <span>Reconstructing Master Key...</span>
                  ) : (
                    <>
                      <span>Recover Vault</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            )}

            {onResetVault && (
              <div className="pt-1 text-center">
                {confirmReset ? (
                  <div className="flex items-center justify-center gap-2 text-[11px]">
                    <span className="text-rose-400">Wipe local vault &amp; start fresh?</span>
                    <button
                      type="button"
                      onClick={async () => {
                        setConfirmReset(false);
                        setErrorMessage(null);
                        setTextPassword('');
                        setPinDigits([]);
                        await onResetVault();
                      }}
                      className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-medium cursor-pointer"
                    >
                      Confirm Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="px-2 py-0.5 rounded opacity-60 hover:opacity-100 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="text-[11px] opacity-45 hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    Forgot credentials? Reset &amp; create new vault
                  </button>
                )}
              </div>
            )}
              </>
            )}

          </div>
        </div>
      </main>

      {/* Footer Info */}
      <footer className="px-6 py-3 border-t flex items-center justify-between text-[11px] opacity-50 z-20 border-zinc-800/40">
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          <span>Offline</span>
        </div>
        <span>Encrypted locally • GPL v3.0</span>
      </footer>
    </div>
  );
}
