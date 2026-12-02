import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Database,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
} from "lucide-react";
import { getStateRule, US_STATES } from "../data/states";
import { lookupVinInFscHub } from "../lib/fscHub";
import {
  decodeVinFromNhtsa,
  fetchNhtsaRecalls,
  normalizeVin,
  validateVin,
} from "../lib/nhtsa";
import type { FscHubRecord, NhtsaRecall, VehicleInfo } from "../types";

interface Step1VehicleProps {
  vehicle: VehicleInfo;
  recalls: NhtsaRecall[];
  stateCode: string;
  fscHubMatches: FscHubRecord[];
  autoDecodeNonce: number;
  onStateCodeChange: (stateCode: string) => void;
  onVehicleChange: (vehicle: VehicleInfo) => void;
  onRecallsChange: (recalls: NhtsaRecall[]) => void;
  onFscHubMatchesChange: (records: FscHubRecord[]) => void;
  onOpenFscHubExplorer: () => void;
  onImportFscHubAndContinue: () => void;
  onNext: () => void;
}

export function Step1Vehicle({
  vehicle,
  recalls,
  stateCode,
  fscHubMatches,
  autoDecodeNonce,
  onStateCodeChange,
  onVehicleChange,
  onRecallsChange,
  onFscHubMatchesChange,
  onOpenFscHubExplorer,
  onImportFscHubAndContinue,
  onNext,
}: Step1VehicleProps) {
  const [vinInput, setVinInput] = useState(vehicle.vin);
  const [vinError, setVinError] = useState<string | null>(null);
  const [decoding, setDecoding] = useState(false);
  const [loadingRecalls, setLoadingRecalls] = useState(false);
  const [loadingFscHub, setLoadingFscHub] = useState(false);
  const [fscHubChecked, setFscHubChecked] = useState(fscHubMatches.length > 0);
  const [fscHubError, setFscHubError] = useState<string | null>(null);
  const [decodeNotice, setDecodeNotice] = useState<string | null>(null);
  const [recallsError, setRecallsError] = useState<string | null>(null);
  const [recallsChecked, setRecallsChecked] = useState(
    Boolean(vehicle.year && vehicle.make && vehicle.model)
  );
  const [expandedRecall, setExpandedRecall] = useState<string | null>(null);
  const [showManualFields, setShowManualFields] = useState<boolean>(
    Boolean(vehicle.year || vehicle.make || vehicle.model || vehicle.manualOverride)
  );

  // Sync vinInput when external navigation (like "Lemon Check" from FSC Hub Explorer) loads a VIN
  useEffect(() => {
    setVinInput(vehicle.vin);
    if (vehicle.year || vehicle.make || vehicle.model || vehicle.manualOverride) {
      setShowManualFields(true);
    }
  }, [vehicle.vin, vehicle.year, vehicle.make, vehicle.model, vehicle.manualOverride]);

  useEffect(() => {
    if (autoDecodeNonce > 0 && vehicle.vin.length === 17) {
      runFullVinLookup(vehicle.vin);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoDecodeNonce]);

  const liveCharCount = vinInput.trim().length;
  const hasForbiddenChars = /[IOQ]/i.test(vinInput);
  const selectedRule = stateCode ? getStateRule(stateCode) : null;

  async function runFullVinLookup(rawVin: string) {
    setVinError(null);
    setDecodeNotice(null);
    setRecallsError(null);
    setFscHubError(null);

    const validation = validateVin(rawVin);
    if (!validation.valid) {
      setVinError(validation.error);
      return;
    }

    setDecoding(true);
    setLoadingFscHub(true);
    setRecallsChecked(false);

    // Run NHTSA VIN decode and FSC Hub VIN lookup in parallel
    const nhtsaPromise = decodeVinFromNhtsa(validation.normalized);
    const fscHubPromise = lookupVinInFscHub(validation.normalized)
      .then((res) => {
        onFscHubMatchesChange(res.records);
        setFscHubChecked(true);
      })
      .catch((err: unknown) => {
        setFscHubError(
          err instanceof Error
            ? err.message
            : "Could not check fscdashboard.pages.dev for this VIN."
        );
      })
      .finally(() => {
        setLoadingFscHub(false);
      });

    try {
      const { vehicle: decoded, decodeWarning } = await nhtsaPromise;
      onVehicleChange(decoded);
      setShowManualFields(true);
      setDecodeNotice(decodeWarning);

      if (decoded.year && decoded.make && decoded.model) {
        setLoadingRecalls(true);
        const recallResult = await fetchNhtsaRecalls(
          decoded.year,
          decoded.make,
          decoded.model
        );
        onRecallsChange(recallResult.recalls);
        setRecallsError(recallResult.error);
        setRecallsChecked(true);
        setLoadingRecalls(false);
      } else {
        onRecallsChange([]);
      }
    } finally {
      setDecoding(false);
      setLoadingRecalls(false);
    }

    await fscHubPromise;
  }

  async function handleDecode(e: React.FormEvent) {
    e.preventDefault();
    await runFullVinLookup(vinInput);
  }

  async function handleRecheckRecalls() {
    if (!vehicle.year.trim() || !vehicle.make.trim() || !vehicle.model.trim()) {
      setRecallsError("Enter Year, Make, and Model to check NHTSA recalls.");
      return;
    }
    setRecallsError(null);
    setLoadingRecalls(true);
    try {
      const result = await fetchNhtsaRecalls(
        vehicle.year,
        vehicle.make,
        vehicle.model
      );
      onRecallsChange(result.recalls);
      setRecallsError(result.error);
      setRecallsChecked(true);
    } finally {
      setLoadingRecalls(false);
    }
  }

  function handleFieldEdit(field: keyof VehicleInfo, value: string) {
    onVehicleChange({
      ...vehicle,
      vin: vinInput.trim().toUpperCase(),
      [field]: value,
      manualOverride: true,
    });
  }

  function handleEnableManualEntry() {
    setShowManualFields(true);
    onVehicleChange({
      ...vehicle,
      vin: vinInput.trim().toUpperCase(),
      manualOverride: true,
    });
  }

  const canContinue = Boolean(
    vehicle.year.trim() && vehicle.make.trim() && vehicle.model.trim()
  );

  return (
    <section className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-3xl">
          <p className="text-sm font-medium text-[#f5a623]">Step 1 of 4</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#f3f4f6] mt-1">
            Select your state &amp; identify the vehicle
          </h1>
          <p className="text-base text-[#9ca3af] mt-2 leading-relaxed">
            Pick your state to apply its lemon law thresholds, then enter a 17-character VIN to decode NHTSA details, check recalls, and pull matching records from FSC Hub 2.0.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenFscHubExplorer}
          className="h-10 px-4 rounded-lg border border-[#2a3040] bg-[#13161d] hover:bg-[#1a1f2b] text-xs font-semibold text-[#f3f4f6] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Database className="w-3.5 h-3.5 text-[#f5a623]" />
          Browse FSC Hub Data
        </button>
      </div>

      {/* State Selection Card — Applies State-Specific Lemon Law Across All 50 States + DC */}
      <div className="bg-[#13161d] border border-[#222733] rounded-xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#f5a623]/12 border border-[#f5a623]/30 flex items-center justify-center text-[#f5a623] shrink-0 mt-0.5">
              <MapPin className="w-4 h-4" />
            </div>
            <div>
              <label htmlFor="step1-state" className="block text-sm font-semibold text-[#f3f4f6]">
                Your State (Lemon Law Jurisdiction)
              </label>
              <p className="text-xs text-[#9ca3af] mt-0.5">
                All 50 states + Washington, D.C. supported. Saved in this browser as your default — changeable anytime in Step 3.
              </p>
            </div>
          </div>

          <select
            id="step1-state"
            value={stateCode}
            onChange={(e) => onStateCodeChange(e.target.value)}
            className="w-full md:w-72 h-11 px-3.5 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-sm font-medium text-[#f3f4f6] focus:border-[#f5a623] focus:outline-none shrink-0"
          >
            <option value="">Choose your state...</option>
            {US_STATES.map((st) => (
              <option key={st.code} value={st.code}>
                {st.name} ({st.code})
              </option>
            ))}
          </select>
        </div>

        {selectedRule && !selectedRule.isGeneralRule && (
          <div className="pt-4 border-t border-[#222733] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <div className="text-[#9ca3af]">Coverage window</div>
              <div className="text-[#f3f4f6] font-medium mt-0.5">
                {selectedRule.windowMonths || selectedRule.windowMiles
                  ? [
                      selectedRule.windowMonths ? `${selectedRule.windowMonths} months` : "",
                      selectedRule.windowMiles
                        ? `${selectedRule.windowMiles.toLocaleString("en-US")} miles`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" / ")
                  : "Express warranty term"}
              </div>
            </div>
            <div>
              <div className="text-[#9ca3af]">Same-defect attempts</div>
              <div className="text-[#f5a623] font-mono tabular-nums font-semibold mt-0.5">
                {selectedRule.attemptsThreshold}+ attempts
              </div>
            </div>
            <div>
              <div className="text-[#9ca3af]">Days out of service</div>
              <div className="text-[#f5a623] font-mono tabular-nums font-semibold mt-0.5">
                {selectedRule.daysOutThreshold}+ {selectedRule.daysUnit} days
              </div>
            </div>
            <div>
              <div className="text-[#9ca3af]">Serious safety defect</div>
              <div className="text-[#f3f4f6] font-medium mt-0.5">
                {selectedRule.safetyAttemptsThreshold !== null
                  ? `${selectedRule.safetyAttemptsThreshold} ${
                      selectedRule.safetyRequiresFailedAttempt ? "failed " : ""
                    }${selectedRule.safetyAttemptsThreshold === 1 ? "attempt" : "attempts"}`
                  : "Uses standard attempts / days"}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* VIN Lookup Panel */}
      <div className="bg-[#13161d] border border-[#222733] rounded-xl p-6 sm:p-7">
        <form onSubmit={handleDecode} className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <label
              htmlFor="vin-input"
              className="block text-sm font-semibold text-[#e5e7eb]"
            >
              Vehicle Identification Number (VIN)
            </label>
            <span
              className={`text-xs font-mono tabular-nums ${
                hasForbiddenChars
                  ? "text-[#f87171]"
                  : liveCharCount === 17
                  ? "text-[#4ade80]"
                  : "text-[#9ca3af]"
              }`}
            >
              {liveCharCount} / 17 characters
              {hasForbiddenChars ? " · Contains I, O, or Q" : ""}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="vin-input"
              type="text"
              value={vinInput}
              onChange={(e) => {
                const raw = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 17);
                setVinInput(raw);
                setVinError(null);
                if (raw !== vehicle.vin) {
                  onVehicleChange({ ...vehicle, vin: raw });
                }
              }}
              onPaste={(e) => {
                e.preventDefault();
                const pasted = normalizeVin(e.clipboardData.getData("text"));
                setVinInput(pasted);
                setVinError(null);
                onVehicleChange({ ...vehicle, vin: pasted });
              }}
              placeholder="e.g. 1C4RJFBG5EC123456"
              maxLength={17}
              spellCheck={false}
              autoComplete="off"
              className="flex-1 h-12 px-4 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-[#f3f4f6] placeholder-[#6b7280] font-mono text-base sm:text-lg tracking-wider focus:border-[#f5a623] focus:outline-none"
            />
            <button
              type="submit"
              disabled={decoding}
              className="h-12 px-6 rounded-lg bg-[#f5a623] hover:bg-[#e59819] disabled:opacity-50 text-[#0b0d11] font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {decoding ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Looking up VIN...
                </>
              ) : (
                <>
                  <Search className="w-4 h-4" />
                  Decode VIN
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-[#9ca3af]">
              17 characters, no I, O, or Q. Checks NHTSA VIN Decoder, NHTSA Recalls, and FSC Hub 2.0 records.
            </p>
            {!showManualFields && (
              <button
                type="button"
                onClick={handleEnableManualEntry}
                className="text-xs font-medium text-[#f5a623] hover:text-[#fbbf4d] transition-colors cursor-pointer whitespace-nowrap"
              >
                Or enter Year, Make, and Model by hand
              </button>
            )}
          </div>

          {vinError && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-[#1f1214] border border-[#7f1d1d] text-sm text-[#fca5a5]"
            >
              {vinError}
            </div>
          )}
        </form>

        {decodeNotice && (
          <div className="mt-5 p-3.5 rounded-lg bg-[#1d1810] border border-[#f5a623]/35 text-sm text-[#f9d28b] flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[#f5a623] shrink-0 mt-0.5" />
            <span>{decodeNotice}</span>
          </div>
        )}

        {/* Vehicle Details */}
        {showManualFields && (
          <div className="mt-7 pt-6 border-t border-[#222733] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#f3f4f6]">
                  Vehicle details
                </h2>
                <p className="text-xs text-[#9ca3af] mt-0.5">
                  Verify decoded specs below and edit any field if NHTSA is wrong or incomplete.
                </p>
              </div>
              {(vehicle.bodyClass || vehicle.driveType || vehicle.engineInfo) && (
                <div className="text-xs text-[#9ca3af] flex flex-wrap items-center gap-2">
                  {vehicle.bodyClass && <span>{vehicle.bodyClass}</span>}
                  {vehicle.bodyClass && vehicle.driveType && <span aria-hidden="true">·</span>}
                  {vehicle.driveType && <span>{vehicle.driveType}</span>}
                  {(vehicle.bodyClass || vehicle.driveType) && vehicle.engineInfo && (
                    <span aria-hidden="true">·</span>
                  )}
                  {vehicle.engineInfo && <span className="font-mono">{vehicle.engineInfo}</span>}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label
                  htmlFor="veh-year"
                  className="block text-xs font-medium text-[#d1d5db] mb-1.5"
                >
                  Model Year *
                </label>
                <input
                  id="veh-year"
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={vehicle.year}
                  onChange={(e) => handleFieldEdit("year", e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="2024"
                  className="w-full h-11 px-3.5 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-[#f3f4f6] font-mono tabular-nums text-sm focus:border-[#f5a623] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="veh-make"
                  className="block text-xs font-medium text-[#d1d5db] mb-1.5"
                >
                  Make *
                </label>
                <input
                  id="veh-make"
                  type="text"
                  value={vehicle.make}
                  onChange={(e) => handleFieldEdit("make", e.target.value)}
                  placeholder="JEEP"
                  className="w-full h-11 px-3.5 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-[#f3f4f6] text-sm focus:border-[#f5a623] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="veh-model"
                  className="block text-xs font-medium text-[#d1d5db] mb-1.5"
                >
                  Model *
                </label>
                <input
                  id="veh-model"
                  type="text"
                  value={vehicle.model}
                  onChange={(e) => handleFieldEdit("model", e.target.value)}
                  placeholder="Grand Cherokee"
                  className="w-full h-11 px-3.5 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-[#f3f4f6] text-sm focus:border-[#f5a623] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="veh-trim"
                  className="block text-xs font-medium text-[#d1d5db] mb-1.5"
                >
                  Trim
                </label>
                <input
                  id="veh-trim"
                  type="text"
                  value={vehicle.trim}
                  onChange={(e) => handleFieldEdit("trim", e.target.value)}
                  placeholder="Limited / 4xe"
                  className="w-full h-11 px-3.5 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-[#f3f4f6] text-sm focus:border-[#f5a623] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={handleRecheckRecalls}
                disabled={loadingRecalls || !canContinue}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#2a3040] text-xs font-medium text-[#d1d5db] hover:bg-[#1b202b] hover:text-white disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRecalls ? "animate-spin" : ""}`} />
                {recallsChecked ? "Re-check NHTSA recalls" : "Check NHTSA recalls"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* FSC Hub 2.0 Matching BBP Records Panel */}
      {(loadingFscHub || fscHubChecked || fscHubError) && (
        <div className="bg-[#13161d] border border-[#222733] rounded-xl p-6 sm:p-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#f3f4f6]">
                FSC Hub 2.0 records (fscdashboard.pages.dev)
              </h2>
              <p className="text-xs text-[#9ca3af] mt-0.5">
                Live Buyback Prevention history matched by VIN from the operational dashboard.
              </p>
            </div>
            {!loadingFscHub && !fscHubError && (
              <span className="text-sm font-mono tabular-nums text-[#f5a623]">
                {fscHubMatches.length} {fscHubMatches.length === 1 ? "BBP record" : "BBP records"}
              </span>
            )}
          </div>

          {loadingFscHub ? (
            <div className="py-4 flex items-center gap-3 text-sm text-[#9ca3af]">
              <Loader2 className="w-4 h-4 animate-spin text-[#f5a623]" />
              Checking fscdashboard.pages.dev for matching BBP records...
            </div>
          ) : fscHubError ? (
            <p className="text-sm text-[#f9d28b]">{fscHubError}</p>
          ) : fscHubMatches.length === 0 ? (
            <p className="text-sm text-[#9ca3af]">
              No Buyback Prevention records found for this VIN in the current FSC Hub snapshot.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="divide-y divide-[#222733] border-t border-b border-[#222733]">
                {fscHubMatches.map((rec, i) => (
                  <div key={`${rec.bbpId}_${i}`} className="py-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-[#e5e7eb]">
                        <span className="font-mono font-semibold text-[#f5a623]">
                          {rec.bbpId}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium">{rec.caseStatus || "Status N/A"}</span>
                        <span aria-hidden="true">·</span>
                        <span>{rec.dealerName || "Dealer N/A"}</span>
                        {rec.dealerCode && (
                          <span className="font-mono text-[#9ca3af]">(#{rec.dealerCode})</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[#9ca3af]">
                        {rec.roOpenDate && <span>RO Open: {rec.roOpenDate}</span>}
                        {rec.riskScore !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#f5a623]">Risk: {rec.riskScore}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#9ca3af]">
                      <span>FSC: {rec.fscName || "Unassigned"}</span>
                      {rec.currentRepairDelay && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Delay: {rec.currentRepairDelay}</span>
                        </>
                      )}
                      {rec.starCaseNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">STAR #{rec.starCaseNumber}</span>
                        </>
                      )}
                      {rec.openMvdnCase &&
                        rec.openMvdnCase.toLowerCase() !== "no" &&
                        rec.openMvdnCase.toLowerCase() !== "false" && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#fca5a5] font-medium">
                              Open MVDN: {rec.openMvdnCase}
                            </span>
                          </>
                        )}
                    </div>

                    {rec.services && (
                      <p className="text-[#d1d5db] leading-relaxed">
                        <span className="text-[#9ca3af]">Services: </span>
                        {rec.services.split("|").join(" · ")}
                      </p>
                    )}

                    {rec.caseNotes && (
                      <p className="text-[#9ca3af] line-clamp-2 leading-relaxed">
                        <span className="text-[#d1d5db]">Notes: </span>
                        {rec.caseNotes}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#9ca3af]">
                  You can pull these FSC Hub records directly into Step 2 or parse their case notes with the AI reader.
                </p>
                <button
                  type="button"
                  disabled={!canContinue}
                  onClick={onImportFscHubAndContinue}
                  className="h-10 px-4 rounded-lg bg-[#1f2430] hover:bg-[#2a3142] border border-[#f5a623]/50 text-xs font-semibold text-[#f5a623] inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  Import FSC Hub records into Step 2
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* NHTSA Recalls Section */}
      {(loadingRecalls || recallsChecked || recallsError) && (
        <div className="bg-[#13161d] border border-[#222733] rounded-xl p-6 sm:p-7 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#f3f4f6]">
                NHTSA recalls for {vehicle.year} {vehicle.make} {vehicle.model}
              </h2>
              <p className="text-xs text-[#9ca3af] mt-0.5">
                Model-level recalls from NHTSA. Verify VIN-specific completion status in DealerCONNECT.
              </p>
            </div>
            {!loadingRecalls && !recallsError && (
              <span className="text-sm font-mono tabular-nums text-[#d1d5db]">
                {recalls.length} {recalls.length === 1 ? "recall" : "recalls"} listed
              </span>
            )}
          </div>

          {loadingRecalls ? (
            <div className="py-6 flex items-center gap-3 text-sm text-[#9ca3af]">
              <Loader2 className="w-4 h-4 animate-spin text-[#f5a623]" />
              Checking NHTSA recalls database...
            </div>
          ) : recallsError ? (
            <p className="text-sm text-[#f9d28b]">{recallsError}</p>
          ) : recalls.length === 0 ? (
            <p className="text-sm text-[#9ca3af]">
              No NHTSA recalls returned for {vehicle.year} {vehicle.make} {vehicle.model}.
            </p>
          ) : (
            <>
              <div className="p-3.5 rounded-lg bg-[#1d1810] border border-[#f5a623]/35 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#f5a623] shrink-0 mt-0.5" />
                <p className="text-sm font-medium text-[#f9d28b]">
                  A recall alone does not make a car a lemon. Review recalls separately from repeated unfixed repair visits.
                </p>
              </div>

              <div className="divide-y divide-[#222733] border-t border-[#222733]">
                {recalls.map((recall) => {
                  const isOpen = expandedRecall === recall.campaignNumber;
                  return (
                    <div key={recall.campaignNumber} className="py-3.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedRecall(isOpen ? null : recall.campaignNumber)
                        }
                        className="w-full text-left flex items-start justify-between gap-4 cursor-pointer group"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9ca3af]">
                            <span className="font-mono font-semibold text-[#f5a623]">
                              {recall.campaignNumber}
                            </span>
                            {recall.reportReceivedDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {recall.reportReceivedDate}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="text-sm font-medium text-[#f3f4f6] group-hover:text-white">
                            {recall.component}
                          </div>
                        </div>
                        <span className="text-[#9ca3af] shrink-0 mt-1">
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="mt-3 pt-3 border-t border-[#1c202b] space-y-2.5 text-sm text-[#d1d5db] leading-relaxed">
                          <div>
                            <span className="text-xs font-semibold text-[#9ca3af] block mb-0.5">
                              Summary
                            </span>
                            <p>{recall.summary}</p>
                          </div>
                          {recall.consequence && (
                            <div>
                              <span className="text-xs font-semibold text-[#9ca3af] block mb-0.5">
                                Consequence
                              </span>
                              <p>{recall.consequence}</p>
                            </div>
                          )}
                          {recall.remedy && (
                            <div>
                              <span className="text-xs font-semibold text-[#9ca3af] block mb-0.5">
                                Remedy
                              </span>
                              <p>{recall.remedy}</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Step Footer Navigation */}
      <div className="flex items-center justify-end pt-2">
        <button
          type="button"
          disabled={!canContinue}
          onClick={onNext}
          className="h-12 px-6 rounded-lg bg-[#f5a623] hover:bg-[#e59819] disabled:opacity-40 disabled:cursor-not-allowed text-[#0b0d11] font-semibold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          Continue to repair orders
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
}
