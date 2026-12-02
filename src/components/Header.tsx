import { useState } from "react";
import { Lock, Trash2 } from "lucide-react";
import type { AppView, WizardStep } from "../types";

interface HeaderProps {
  activeView: AppView;
  currentStep: WizardStep;
  maxReachedStep: WizardStep;
  onSelectStep: (step: WizardStep) => void;
  onSelectView: (view: AppView) => void;
  onLock: () => void;
  onClearAllData: () => void;
}

const STEPS: Array<{ step: WizardStep; label: string }> = [
  { step: 1, label: "1. Vehicle" },
  { step: 2, label: "2. Repair Orders" },
  { step: 3, label: "3. Case Facts" },
  { step: 4, label: "4. Result" },
];

export function Header({
  activeView,
  currentStep,
  maxReachedStep,
  onSelectStep,
  onSelectView,
  onLock,
  onClearAllData,
}: HeaderProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <header className="border-b border-[#222733] bg-[#0b0d11]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 sm:gap-8">
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => {
              onSelectView("triage");
              onSelectStep(1);
            }}
            className="text-left group cursor-pointer"
          >
            <div className="text-lg font-bold tracking-tight text-[#f3f4f6] group-hover:text-[#f5a623] transition-colors whitespace-nowrap">
              Lemon Check — Internal
            </div>
            <div className="text-xs text-[#9ca3af] whitespace-nowrap">
              Field Service triage tool
            </div>
          </button>
        </div>

        <nav
          aria-label="Primary navigation"
          className="order-3 lg:order-2 w-full lg:w-auto flex items-center gap-5 sm:gap-6 overflow-x-auto pb-1 lg:pb-0"
        >
          {STEPS.map((item) => {
            const isActive = activeView === "triage" && currentStep === item.step;
            const isReachable = item.step <= maxReachedStep;
            return (
              <button
                key={item.step}
                type="button"
                disabled={!isReachable}
                onClick={() => {
                  if (isReachable) {
                    onSelectView("triage");
                    onSelectStep(item.step);
                  }
                }}
                className={`text-sm font-medium pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? "border-[#f5a623] text-[#f3f4f6]"
                    : isReachable
                    ? "border-transparent text-[#9ca3af] hover:text-[#f3f4f6] cursor-pointer"
                    : "border-transparent text-[#4b5563] cursor-not-allowed"
                }`}
              >
                {item.label}
              </button>
            );
          })}

          <span aria-hidden="true" className="h-4 w-px bg-[#262c3a] shrink-0" />

          <button
            type="button"
            onClick={() => onSelectView("fsc_hub")}
            className={`text-sm font-medium pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === "fsc_hub"
                ? "border-[#f5a623] text-[#f5a623]"
                : "border-transparent text-[#d1d5db] hover:text-[#f5a623]"
            }`}
          >
            FSC Hub Data
          </button>
        </nav>

        <div className="order-2 lg:order-3 flex items-center gap-2.5 shrink-0">
          {!confirmClear ? (
            <>
              <button
                type="button"
                onClick={onLock}
                title="Lock workspace"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#262c3a] text-xs font-medium text-[#d1d5db] hover:bg-[#151922] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Lock</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#3a2224] bg-[#1a1112] text-xs font-medium text-[#fca5a5] hover:bg-[#2a1517] hover:border-[#7f1d1d] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear all data
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2 bg-[#1a1112] border border-[#7f1d1d] rounded-lg px-3 py-1.5">
              <span className="text-xs text-[#fca5a5] whitespace-nowrap">Wipe browser data?</span>
              <button
                type="button"
                onClick={() => {
                  setConfirmClear(false);
                  onClearAllData();
                }}
                className="px-2.5 py-1 rounded bg-[#dc2626] hover:bg-[#b91c1c] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Confirm wipe
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2 py-1 rounded text-xs text-[#d1d5db] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
