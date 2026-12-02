import React, { useState } from "react";
import { Lock, ShieldAlert, Trash2, KeyRound, Eye, EyeOff } from "lucide-react";
import {
  clearAllBrowserData,
  hasStoredPasscode,
  saveNewPasscode,
  verifyPasscode,
} from "../lib/storage";

interface PasscodeGateProps {
  onUnlocked: () => void;
  onDataWiped: () => void;
}

export function PasscodeGate({ onUnlocked, onDataWiped }: PasscodeGateProps) {
  const [hasCode, setHasCode] = useState<boolean>(() => hasStoredPasscode());
  const [passcode, setPasscode] = useState("");
  const [confirmPasscode, setConfirmPasscode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  async function handleSetup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmed = passcode.trim();
    if (trimmed.length < 4) {
      setError("Choose a passcode that is at least 4 characters long.");
      return;
    }
    if (trimmed !== confirmPasscode.trim()) {
      setError("Passcodes do not match. Re-enter both fields.");
      return;
    }
    setBusy(true);
    try {
      await saveNewPasscode(trimmed);
      setHasCode(true);
      onUnlocked();
    } finally {
      setBusy(false);
    }
  }

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!passcode.trim()) {
      setError("Enter your local passcode to continue.");
      return;
    }
    setBusy(true);
    try {
      const ok = await verifyPasscode(passcode);
      if (!ok) {
        setError("Incorrect passcode. Try again or reset local browser data.");
        setPasscode("");
        return;
      }
      onUnlocked();
    } finally {
      setBusy(false);
    }
  }

  function handleResetBrowserData() {
    clearAllBrowserData({ keepPasscode: false });
    setHasCode(false);
    setPasscode("");
    setConfirmPasscode("");
    setError(null);
    setConfirmReset(false);
    onDataWiped();
  }

  return (
    <div className="min-h-screen bg-[#0b0d11] text-[#f3f4f6] flex flex-col justify-between px-6 py-10">
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between border-b border-[#222733] pb-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#f3f4f6]">
            Lemon Check — Internal
          </h1>
          <p className="text-xs text-[#9ca3af] mt-0.5">Field Service triage tool</p>
        </div>
        <span className="text-xs text-[#9ca3af] font-mono hidden sm:inline">
          Browser-only session · No server storage
        </span>
      </div>

      <main className="w-full max-w-md mx-auto my-auto py-12">
        <div className="bg-[#13161d] border border-[#222733] rounded-xl p-7 sm:p-8">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-lg bg-[#f5a623]/12 border border-[#f5a623]/30 flex items-center justify-center text-[#f5a623] shrink-0">
              {hasCode ? <Lock className="w-5 h-5" /> : <KeyRound className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#f3f4f6]">
                {hasCode ? "Unlock workspace" : "Set a local passcode"}
              </h2>
              <p className="text-sm text-[#9ca3af]">
                {hasCode
                  ? "Enter the passcode saved in this browser."
                  : "Stored only in this browser as a light gate."}
              </p>
            </div>
          </div>

          <div className="mb-6 p-3.5 rounded-lg bg-[#1a1610] border border-[#f5a623]/30 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#f5a623] shrink-0 mt-0.5" />
            <p className="text-sm font-medium text-[#f9d28b] leading-snug">
              Internal tool — do not share this link with customers.
            </p>
          </div>

          {hasCode ? (
            <form onSubmit={handleUnlock} className="space-y-4">
              <div>
                <label
                  htmlFor="unlock-passcode"
                  className="block text-sm font-medium text-[#d1d5db] mb-1.5"
                >
                  Passcode
                </label>
                <div className="relative">
                  <input
                    id="unlock-passcode"
                    type={showCode ? "text" : "password"}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    autoFocus
                    autoComplete="current-password"
                    placeholder="Enter passcode"
                    className="w-full h-11 px-3.5 pr-11 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-[#f3f4f6] placeholder-[#6b7280] text-base focus:border-[#f5a623] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCode((v) => !v)}
                    aria-label={showCode ? "Hide passcode" : "Show passcode"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#9ca3af] hover:text-[#f3f4f6] transition-colors"
                  >
                    {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <p className="text-sm text-[#f87171]" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-lg bg-[#f5a623] hover:bg-[#e59819] disabled:opacity-50 text-[#0b0d11] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                {busy ? "Checking..." : "Unlock"}
              </button>

              <div className="pt-4 mt-2 border-t border-[#222733]">
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="text-xs text-[#9ca3af] hover:text-[#f3f4f6] transition-colors cursor-pointer"
                  >
                    Forgot passcode? Clear browser data and set a new one
                  </button>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    <p className="text-xs text-[#d1d5db]">
                      This wipes the saved passcode and any browser data for this tool.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleResetBrowserData}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Reset & clear data
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="px-3 py-2 rounded-lg border border-[#2a3040] text-xs text-[#d1d5db] hover:bg-[#1b202b] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </form>
          ) : (
            <form onSubmit={handleSetup} className="space-y-4">
              <div>
                <label
                  htmlFor="new-passcode"
                  className="block text-sm font-medium text-[#d1d5db] mb-1.5"
                >
                  Create passcode (at least 4 characters)
                </label>
                <div className="relative">
                  <input
                    id="new-passcode"
                    type={showCode ? "text" : "password"}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    autoFocus
                    autoComplete="new-password"
                    placeholder="Choose a quick desk passcode"
                    className="w-full h-11 px-3.5 pr-11 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-[#f3f4f6] placeholder-[#6b7280] text-base focus:border-[#f5a623] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCode((v) => !v)}
                    aria-label={showCode ? "Hide passcode" : "Show passcode"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#9ca3af] hover:text-[#f3f4f6] transition-colors"
                  >
                    {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirm-passcode"
                  className="block text-sm font-medium text-[#d1d5db] mb-1.5"
                >
                  Confirm passcode
                </label>
                <input
                  id="confirm-passcode"
                  type={showCode ? "text" : "password"}
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Re-enter passcode"
                  className="w-full h-11 px-3.5 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-[#f3f4f6] placeholder-[#6b7280] text-base focus:border-[#f5a623] focus:outline-none"
                />
              </div>

              {error && (
                <p className="text-sm text-[#f87171]" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-lg bg-[#f5a623] hover:bg-[#e59819] disabled:opacity-50 text-[#0b0d11] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                {busy ? "Saving..." : "Save passcode & enter"}
              </button>
            </form>
          )}
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto pt-4 border-t border-[#1b1f29] text-xs text-[#6b7280] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span>Light browser-only gate — real protection is keeping the app link private.</span>
        <span>Internal triage only — not a legal determination.</span>
      </footer>
    </div>
  );
}
