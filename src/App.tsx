import { useMemo, useState } from "react";
import { FscHubExplorer } from "./components/FscHubExplorer";
import { Header } from "./components/Header";
import { PasscodeGate } from "./components/PasscodeGate";
import { Step1Vehicle } from "./components/Step1Vehicle";
import { Step2RepairOrders } from "./components/Step2RepairOrders";
import { Step3CaseFacts } from "./components/Step3CaseFacts";
import { Step4Result } from "./components/Step4Result";
import { US_STATES } from "./data/states";
import { clearFscHubServerCache, convertFscRecordsToVisits } from "./lib/fscHub";
import { evaluateCase } from "./lib/rulesEngine";
import {
  clearAllBrowserData,
  getSavedUserState,
  hasStoredPasscode,
  isSessionUnlocked,
  lockSession,
  saveUserState,
} from "./lib/storage";
import type {
  AppView,
  CaseFacts,
  FscHubRecord,
  NhtsaRecall,
  RepairVisit,
  RoExtractionHints,
  VehicleInfo,
  WizardStep,
} from "./types";

const INITIAL_VEHICLE: VehicleInfo = {
  vin: "",
  year: "",
  make: "",
  model: "",
  trim: "",
  decodedFromNhtsa: false,
  manualOverride: false,
};

function makeInitialFacts(defaultState: string): CaseFacts {
  return {
    stateCode: defaultState,
    deliveryDate: "",
    currentMileage: "",
    acquisitionType: "new",
    isSafetyProblem: false,
    stillHappening: true,
    underWarranty: "yes",
  };
}

export default function App() {
  const [unlocked, setUnlocked] = useState<boolean>(
    () => hasStoredPasscode() && isSessionUnlocked()
  );

  const [activeView, setActiveView] = useState<AppView>("triage");
  const [currentStep, setCurrentStep] = useState<WizardStep>(1);
  const [maxReachedStep, setMaxReachedStep] = useState<WizardStep>(1);

  const [vehicle, setVehicle] = useState<VehicleInfo>(INITIAL_VEHICLE);
  const [recalls, setRecalls] = useState<NhtsaRecall[]>([]);
  const [fscHubMatches, setFscHubMatches] = useState<FscHubRecord[]>([]);
  const [autoDecodeNonce, setAutoDecodeNonce] = useState(0);

  const [visits, setVisits] = useState<RepairVisit[]>([]);
  const [customGroups, setCustomGroups] = useState<string[]>([]);
  const [facts, setFacts] = useState<CaseFacts>(() =>
    makeInitialFacts(getSavedUserState())
  );
  const [hints, setHints] = useState<RoExtractionHints | null>(null);
  const [userEditedMileage, setUserEditedMileage] = useState(false);

  function goToStep(step: WizardStep) {
    setActiveView("triage");
    setCurrentStep(step);
    setMaxReachedStep((prev) => (step > prev ? step : prev));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleStateCodeChange(stateCode: string) {
    saveUserState(stateCode);
    setFacts((prev) => ({ ...prev, stateCode }));
  }

  function handleVisitsChange(nextVisits: RepairVisit[]) {
    setVisits(nextVisits);

    if (!userEditedMileage) {
      const mileages = nextVisits
        .map((v) => v.mileage)
        .filter((m): m is number => m !== null && Number.isFinite(m) && m >= 0);
      if (mileages.length > 0) {
        const highest = Math.max(...mileages);
        setFacts((prev) => ({ ...prev, currentMileage: String(highest) }));
      }
    }
  }

  function handleHintsExtracted(nextHints: RoExtractionHints) {
    setHints((prev) => ({
      detectedStateCode: nextHints.detectedStateCode || prev?.detectedStateCode || "",
      detectedDeliveryDate: nextHints.detectedDeliveryDate || prev?.detectedDeliveryDate || "",
      safetyIndicatorDetected: Boolean(
        nextHints.safetyIndicatorDetected || prev?.safetyIndicatorDetected
      ),
      safetyIndicatorReason: nextHints.safetyIndicatorReason || prev?.safetyIndicatorReason || "",
    }));

    setFacts((prev) => {
      const updated = { ...prev };
      const validState = US_STATES.some(
        (s) => s.code === (nextHints.detectedStateCode || "").toUpperCase()
      );
      if (!prev.stateCode && validState) {
        updated.stateCode = nextHints.detectedStateCode.toUpperCase();
        saveUserState(updated.stateCode);
      }
      if (
        !prev.deliveryDate &&
        /^\d{4}-\d{2}-\d{2}$/.test(nextHints.detectedDeliveryDate || "")
      ) {
        updated.deliveryDate = nextHints.detectedDeliveryDate;
      }
      if (nextHints.safetyIndicatorDetected && !prev.isSafetyProblem) {
        updated.isSafetyProblem = true;
      }
      return updated;
    });
  }

  function handleFactsChange(nextFacts: CaseFacts) {
    if (nextFacts.currentMileage !== facts.currentMileage) {
      setUserEditedMileage(true);
    }
    if (nextFacts.stateCode !== facts.stateCode && nextFacts.stateCode) {
      saveUserState(nextFacts.stateCode);
    }
    setFacts(nextFacts);
  }

  function handleStartTriageFromFscRecord(record: FscHubRecord) {
    const savedState = facts.stateCode || getSavedUserState();
    setVehicle({
      ...INITIAL_VEHICLE,
      vin: record.vin,
    });
    setRecalls([]);
    setFscHubMatches([record]);
    setVisits([]);
    setCustomGroups([]);
    setFacts(makeInitialFacts(savedState));
    setHints(null);
    setUserEditedMileage(false);
    setCurrentStep(1);
    setMaxReachedStep(1);
    setActiveView("triage");
    setAutoDecodeNonce((n) => n + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleImportFscHubAndContinue() {
    if (fscHubMatches.length > 0 && visits.length === 0) {
      const imported = convertFscRecordsToVisits(fscHubMatches);
      handleVisitsChange(imported);
    }
    goToStep(2);
  }

  function resetCaseState(options?: { resetStatePref?: boolean }) {
    const nextState = options?.resetStatePref ? "" : facts.stateCode || getSavedUserState();
    setVehicle(INITIAL_VEHICLE);
    setRecalls([]);
    setFscHubMatches([]);
    setVisits([]);
    setCustomGroups([]);
    setFacts(makeInitialFacts(nextState));
    setHints(null);
    setUserEditedMileage(false);
    setCurrentStep(1);
    setMaxReachedStep(1);
    setActiveView("triage");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleLock() {
    lockSession();
    setUnlocked(false);
  }

  function handleClearAllData() {
    clearAllBrowserData({ keepPasscode: false });
    clearFscHubServerCache();
    resetCaseState({ resetStatePref: true });
    setUnlocked(false);
  }

  const evaluation = useMemo(
    () => evaluateCase(vehicle, visits, facts, recalls),
    [vehicle, visits, facts, recalls]
  );

  if (!unlocked) {
    return (
      <PasscodeGate
        onUnlocked={() => setUnlocked(true)}
        onDataWiped={() => resetCaseState({ resetStatePref: true })}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0b0d11] text-[#f3f4f6] flex flex-col">
      <Header
        activeView={activeView}
        currentStep={currentStep}
        maxReachedStep={maxReachedStep}
        onSelectStep={goToStep}
        onSelectView={(v) => {
          setActiveView(v);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        onLock={handleLock}
        onClearAllData={handleClearAllData}
      />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {activeView === "fsc_hub" ? (
          <FscHubExplorer onStartTriageFromRecord={handleStartTriageFromFscRecord} />
        ) : (
          <>
            {currentStep === 1 && (
              <Step1Vehicle
                vehicle={vehicle}
                recalls={recalls}
                stateCode={facts.stateCode}
                fscHubMatches={fscHubMatches}
                autoDecodeNonce={autoDecodeNonce}
                onStateCodeChange={handleStateCodeChange}
                onVehicleChange={setVehicle}
                onRecallsChange={setRecalls}
                onFscHubMatchesChange={setFscHubMatches}
                onOpenFscHubExplorer={() => setActiveView("fsc_hub")}
                onImportFscHubAndContinue={handleImportFscHubAndContinue}
                onNext={() => goToStep(2)}
              />
            )}

            {currentStep === 2 && (
              <Step2RepairOrders
                vehicle={vehicle}
                visits={visits}
                customGroups={customGroups}
                fscHubMatches={fscHubMatches}
                onVisitsChange={handleVisitsChange}
                onCustomGroupsChange={setCustomGroups}
                onHintsExtracted={handleHintsExtracted}
                onBack={() => goToStep(1)}
                onNext={() => goToStep(3)}
              />
            )}

            {currentStep === 3 && (
              <Step3CaseFacts
                visits={visits}
                facts={facts}
                hints={hints}
                onFactsChange={handleFactsChange}
                onBack={() => goToStep(2)}
                onNext={() => goToStep(4)}
              />
            )}

            {currentStep === 4 && (
              <Step4Result
                vehicle={vehicle}
                recalls={recalls}
                result={evaluation}
                onEditFacts={() => goToStep(3)}
                onEditVisits={() => goToStep(2)}
                onStartOver={() => resetCaseState()}
              />
            )}
          </>
        )}
      </main>

      <footer className="border-t border-[#1b1f29] mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#6b7280]">
          <span>
            Lemon Check — Internal · Browser-only session · Live lookup via NHTSA &amp; fscdashboard.pages.dev
          </span>
          <span>Internal triage only — not a legal determination.</span>
        </div>
      </footer>
    </div>
  );
}
