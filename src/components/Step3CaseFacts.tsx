import { useMemo } from "react";
import { ArrowLeft, ArrowRight, Info } from "lucide-react";
import { getStateRule, US_STATES } from "../data/states";
import { computeVisitDaysOut, formatNumber, summarizeDefectGroups } from "../lib/rulesEngine";
import type {
  AcquisitionType,
  CaseFacts,
  RepairVisit,
  RoExtractionHints,
  WarrantyStatus,
} from "../types";

interface Step3CaseFactsProps {
  visits: RepairVisit[];
  facts: CaseFacts;
  hints: RoExtractionHints | null;
  onFactsChange: (facts: CaseFacts) => void;
  onBack: () => void;
  onNext: () => void;
}

export function Step3CaseFacts({
  visits,
  facts,
  hints,
  onFactsChange,
  onBack,
  onNext,
}: Step3CaseFactsProps) {
  const defectGroups = useMemo(() => summarizeDefectGroups(visits), [visits]);
  const totalDaysOut = useMemo(
    () => visits.reduce((sum, v) => sum + computeVisitDaysOut(v), 0),
    [visits]
  );
  const topGroup = defectGroups[0] || null;
  const selectedRule = facts.stateCode ? getStateRule(facts.stateCode) : null;

  function update<K extends keyof CaseFacts>(key: K, value: CaseFacts[K]) {
    onFactsChange({ ...facts, [key]: value });
  }

  const canEvaluate = Boolean(facts.stateCode);

  return (
    <section className="space-y-8">
      <div className="max-w-3xl">
        <p className="text-sm font-medium text-[#f5a623]">Step 3 of 4</p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#f3f4f6] mt-1">
          Confirm case facts
        </h1>
        <p className="text-base text-[#9ca3af] mt-2 leading-relaxed">
          Confirm the state lemon law jurisdiction, delivery date, mileage, safety risk, and warranty status. Repair attempts and days out of service come directly from Step 2.
        </p>
      </div>

      {/* Auto-computed Step 2 Provenance Bar (Read-only) */}
      <div className="bg-[#13161d] border border-[#222733] rounded-xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-semibold text-[#e5e7eb]">
            Pulled from your Step 2 repair orders
          </h2>
          <button
            type="button"
            onClick={onBack}
            className="text-xs font-medium text-[#f5a623] hover:text-[#fbbf4d] transition-colors cursor-pointer whitespace-nowrap"
          >
            Edit repair orders
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-[#222733] pt-4">
          <div>
            <div className="text-xs text-[#9ca3af]">Highest same-defect attempts</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#f3f4f6] mt-1">
              {topGroup ? topGroup.attemptCount : 0}
            </div>
            {topGroup && (
              <div className="text-xs text-[#9ca3af] mt-0.5 truncate" title={topGroup.groupName}>
                {topGroup.groupName}
              </div>
            )}
          </div>

          <div>
            <div className="text-xs text-[#9ca3af]">Cumulative days out of service</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#f5a623] mt-1">
              {totalDaysOut}
            </div>
            <div className="text-xs text-[#9ca3af] mt-0.5">
              Across {visits.length} documented {visits.length === 1 ? "visit" : "visits"}
            </div>
          </div>

          <div>
            <div className="text-xs text-[#9ca3af]">Distinct defect groups</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#f3f4f6] mt-1">
              {defectGroups.length}
            </div>
            <div className="text-xs text-[#9ca3af] mt-0.5">
              {defectGroups.map((g) => `${g.attemptCount}x`).join(" · ") || "None"}
            </div>
          </div>
        </div>
      </div>

      {/* Case Facts Form */}
      <div className="bg-[#13161d] border border-[#222733] rounded-xl p-6 sm:p-7 space-y-7">
        {/* State, Delivery Date, Current Mileage */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-2">
            <label htmlFor="case-state" className="block text-sm font-medium text-[#e5e7eb]">
              State (Lemon Law) *
            </label>
            <select
              id="case-state"
              value={facts.stateCode}
              onChange={(e) => update("stateCode", e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-sm text-[#f3f4f6] focus:border-[#f5a623] focus:outline-none"
            >
              <option value="">Select state...</option>
              {US_STATES.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.name} ({st.code})
                </option>
              ))}
            </select>
            {selectedRule && !selectedRule.isGeneralRule && (
              <p className="text-xs text-[#9ca3af] leading-snug">
                {selectedRule.name} rule: {selectedRule.attemptsThreshold}+ attempts,{" "}
                {selectedRule.daysOutThreshold}+ {selectedRule.daysUnit} days
                {selectedRule.safetyLabel ? `, or ${selectedRule.safetyLabel}` : ""}.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="delivery-date" className="block text-sm font-medium text-[#e5e7eb]">
              Date delivered / purchased
            </label>
            <input
              id="delivery-date"
              type="date"
              value={facts.deliveryDate}
              onChange={(e) => update("deliveryDate", e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-sm font-mono tabular-nums text-[#f3f4f6] focus:border-[#f5a623] focus:outline-none"
            />
            <p className="text-xs text-[#9ca3af] leading-snug">
              {selectedRule?.windowMonths
                ? `Used to check ${selectedRule.name}'s ${selectedRule.windowMonths}-month window.`
                : "Original in-service or customer delivery date."}
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="current-mileage" className="block text-sm font-medium text-[#e5e7eb]">
              Current mileage
            </label>
            <input
              id="current-mileage"
              type="number"
              min={0}
              inputMode="numeric"
              value={facts.currentMileage}
              onChange={(e) => update("currentMileage", e.target.value)}
              placeholder="e.g. 14250"
              className="w-full h-11 px-3.5 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-sm font-mono tabular-nums text-[#f3f4f6] placeholder-[#6b7280] focus:border-[#f5a623] focus:outline-none"
            />
            <p className="text-xs text-[#9ca3af] leading-snug">
              {selectedRule?.windowMiles
                ? `Checked alongside repair order mileage against ${formatNumber(
                    selectedRule.windowMiles
                  )} mi.`
                : "Pre-filled from highest RO mileage if available."}
            </p>
          </div>
        </div>

        {selectedRule && !selectedRule.isGeneralRule && (
          <div className="p-3.5 rounded-lg bg-[#0f1218] border border-[#222733] text-xs text-[#d1d5db] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              <strong className="text-[#f5a623]">{selectedRule.name} window:</strong>{" "}
              {selectedRule.windowDescription}
            </span>
            <span className="text-[#9ca3af] shrink-0">{selectedRule.statuteNote.split(".")[0]}.</span>
          </div>
        )}

        <hr className="border-[#222733]" />

        {/* Structured Yes/No & Segmented Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-7">
          <div className="space-y-2.5">
            <span className="block text-sm font-medium text-[#e5e7eb]">
              New, used, or leased?
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: "new", label: "New" },
                  { value: "used", label: "Used" },
                  { value: "leased", label: "Leased" },
                ] as Array<{ value: AcquisitionType; label: string }>
              ).map((opt) => {
                const active = facts.acquisitionType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => update("acquisitionType", opt.value)}
                    className={`h-11 rounded-lg border text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? "bg-[#f5a623] border-[#f5a623] text-[#0b0d11] font-semibold"
                        : "bg-[#0b0d11] border-[#2a3040] text-[#d1d5db] hover:bg-[#191d27]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-sm font-medium text-[#e5e7eb]">
              Is the car still under the manufacturer&apos;s warranty?
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: "yes", label: "Yes" },
                  { value: "no", label: "No" },
                  { value: "not_sure", label: "Not sure" },
                ] as Array<{ value: WarrantyStatus; label: string }>
              ).map((opt) => {
                const active = facts.underWarranty === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => update("underWarranty", opt.value)}
                    className={`h-11 rounded-lg border text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? "bg-[#f5a623] border-[#f5a623] text-[#0b0d11] font-semibold"
                        : "bg-[#0b0d11] border-[#2a3040] text-[#d1d5db] hover:bg-[#191d27]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-sm font-medium text-[#e5e7eb]">
              Is it a safety problem — something that could cause a crash or injury?
            </span>
            <div className="grid grid-cols-2 gap-2">
              {[
                { value: true, label: "Yes — safety issue" },
                { value: false, label: "No" },
              ].map((opt) => {
                const active = facts.isSafetyProblem === opt.value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => update("isSafetyProblem", opt.value)}
                    className={`h-11 rounded-lg border text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? "bg-[#f5a623] border-[#f5a623] text-[#0b0d11] font-semibold"
                        : "bg-[#0b0d11] border-[#2a3040] text-[#d1d5db] hover:bg-[#191d27]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {hints?.safetyIndicatorDetected && hints.safetyIndicatorReason && (
              <p className="text-xs text-[#f9d28b] flex items-start gap-1.5 pt-0.5">
                <Info className="w-3.5 h-3.5 text-[#f5a623] shrink-0 mt-0.5" />
                <span>RO reader noted a possible safety issue: {hints.safetyIndicatorReason}</span>
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <span className="block text-sm font-medium text-[#e5e7eb]">
              Is the problem still happening now?
            </span>
            <div className="grid grid-cols-2 gap-2">
              {[
                { value: true, label: "Yes — still happening" },
                { value: false, label: "No — resolved" },
              ].map((opt) => {
                const active = facts.stillHappening === opt.value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => update("stillHappening", opt.value)}
                    className={`h-11 rounded-lg border text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? "bg-[#f5a623] border-[#f5a623] text-[#0b0d11] font-semibold"
                        : "bg-[#0b0d11] border-[#2a3040] text-[#d1d5db] hover:bg-[#191d27]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Step Footer Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          className="h-11 px-5 rounded-lg border border-[#2a3040] text-sm font-medium text-[#d1d5db] hover:bg-[#151922] hover:text-white inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to repair orders
        </button>

        <button
          type="button"
          disabled={!canEvaluate}
          onClick={onNext}
          className="h-12 px-6 rounded-lg bg-[#f5a623] hover:bg-[#e59819] disabled:opacity-40 disabled:cursor-not-allowed text-[#0b0d11] font-semibold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          View triage result
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
}
