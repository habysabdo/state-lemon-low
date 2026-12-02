import { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { formatNumber, formatShortDate } from "../lib/rulesEngine";
import type { EvaluationResult, NhtsaRecall, VehicleInfo } from "../types";

interface Step4ResultProps {
  vehicle: VehicleInfo;
  recalls: NhtsaRecall[];
  result: EvaluationResult;
  onEditFacts: () => void;
  onEditVisits: () => void;
  onStartOver: () => void;
}

export function Step4Result({
  vehicle,
  recalls,
  result,
  onEditFacts,
  onEditVisits,
  onStartOver,
}: Step4ResultProps) {
  const [copied, setCopied] = useState(false);

  const vehicleTitle = [vehicle.year, vehicle.make, vehicle.model, vehicle.trim]
    .filter(Boolean)
    .join(" ");

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(result.plainTextSummary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = result.plainTextSummary;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  }

  function handleDownloadTxt() {
    const slug = (vehicle.vin || `${vehicle.year}-${vehicle.make}-${vehicle.model}` || "case")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const blob = new Blob([result.plainTextSummary], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `lemon-check-${slug}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const outcomeStyles =
    result.outcomeType === "meets_pattern"
      ? {
          container: "bg-[#1d1512] border-[#f5a623]/60",
          iconColor: "text-[#f5a623]",
          labelColor: "text-[#f5a623]",
          kicker: "Escalation pattern matched",
          Icon: AlertCircle,
        }
      : result.outcomeType === "close"
      ? {
          container: "bg-[#1a1711] border-[#d97706]/50",
          iconColor: "text-[#fbbf24]",
          labelColor: "text-[#fbbf24]",
          kicker: "Approaching state threshold",
          Icon: Clock,
        }
      : {
          container: "bg-[#13161d] border-[#2a3040]",
          iconColor: "text-[#9ca3af]",
          labelColor: "text-[#9ca3af]",
          kicker: "Below threshold or outside window",
          Icon: CheckCircle2,
        };

  const OutcomeIcon = outcomeStyles.Icon;

  return (
    <section className="space-y-8">
      {/* Mandatory Internal Triage Notice */}
      <div className="p-3.5 rounded-lg bg-[#161922] border border-[#2a3040] flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="w-4 h-4 text-[#f5a623] shrink-0" />
          <span className="text-sm font-semibold text-[#f3f4f6]">
            Internal triage only — not a legal determination.
          </span>
        </div>
        <span className="text-xs text-[#9ca3af]">
          Final determination sits with the attorney / manufacturer process.
        </span>
      </div>

      {/* Primary Outcome Panel */}
      <div className={`border rounded-xl p-6 sm:p-8 space-y-5 ${outcomeStyles.container}`}>
        <div className="flex items-start gap-4">
          <div className={`mt-1 shrink-0 ${outcomeStyles.iconColor}`}>
            <OutcomeIcon className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <p className={`text-xs font-semibold ${outcomeStyles.labelColor}`}>
              {outcomeStyles.kicker}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#f3f4f6]">
              {result.headline}
            </h1>
            <p className="text-base text-[#e5e7eb] leading-relaxed max-w-3xl">
              {result.explanation}
            </p>
          </div>
        </div>

        {/* Clean Unboxed Vehicle & Rule Metadata Strip */}
        <div className="pt-4 border-t border-white/10 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#d1d5db]">
          {vehicle.vin && <span className="font-mono">{vehicle.vin}</span>}
          {vehicle.vin && vehicleTitle && <span aria-hidden="true">·</span>}
          {vehicleTitle && <span>{vehicleTitle}</span>}
          <span aria-hidden="true">·</span>
          <span>
            {result.stateName} ({result.stateCode})
          </span>
          <span aria-hidden="true">·</span>
          <span className={result.isGeneralRule ? "text-[#f9d28b] font-medium" : "text-[#d1d5db]"}>
            {result.ruleSourceLabel}
          </span>
        </div>
      </div>

      {/* Window Check & Rule Comparison Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-[#13161d] border border-[#222733] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#f3f4f6]">Window check</h2>
            <span
              className={`text-xs font-semibold ${
                result.windowCheck.status === "likely_passed"
                  ? "text-[#f87171]"
                  : result.windowCheck.status === "within"
                  ? "text-[#4ade80]"
                  : "text-[#f5a623]"
              }`}
            >
              {result.windowCheck.status === "likely_passed"
                ? "Window likely passed"
                : result.windowCheck.status === "within"
                ? "Within window"
                : "Needs confirmation"}
            </span>
          </div>

          <p className="text-xs text-[#9ca3af]">{result.windowCheck.windowLabel}</p>
          <p className="text-sm text-[#e5e7eb] leading-relaxed">
            {result.windowCheck.summary}
          </p>

          {(result.windowCheck.monthsFromDelivery !== null ||
            result.windowCheck.firstRepairMileage !== null) && (
            <div className="pt-3 border-t border-[#222733] grid grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-xs text-[#9ca3af]">First visit timing</div>
                <div className="font-mono tabular-nums text-[#f3f4f6] mt-0.5">
                  {result.windowCheck.monthsFromDelivery !== null
                    ? `${Math.max(0, result.windowCheck.monthsFromDelivery)} mo`
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#9ca3af]">First visit mileage</div>
                <div className="font-mono tabular-nums text-[#f3f4f6] mt-0.5">
                  {result.windowCheck.firstRepairMileage !== null
                    ? `${formatNumber(result.windowCheck.firstRepairMileage)} mi`
                    : "—"}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-[#13161d] border border-[#222733] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-[#f3f4f6]">
              Numbers vs. {result.isGeneralRule ? "general rule" : `${result.stateName} rule`}
            </h2>
            <span className="text-xs text-[#9ca3af]">{result.ruleSourceLabel}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#222733] text-xs text-[#9ca3af]">
                  <th className="py-2 pr-3 font-medium">Measure</th>
                  <th className="py-2 px-3 font-medium">This vehicle</th>
                  <th className="py-2 px-3 font-medium">Threshold</th>
                  <th className="py-2 pl-3 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222733]">
                {result.metrics.map((row) => (
                  <tr key={row.label}>
                    <td className="py-3 pr-3 text-[#d1d5db]">{row.label}</td>
                    <td className="py-3 px-3 font-mono tabular-nums text-[#f3f4f6]">
                      {row.actualText}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-[#9ca3af]">
                      {row.thresholdText}
                    </td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          row.met ? "text-[#f5a623]" : "text-[#9ca3af]"
                        }`}
                      >
                        {row.gapText}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Advisories & Recall Notice */}
      {(result.advisories.length > 0 || recalls.length > 0) && (
        <div className="bg-[#13161d] border border-[#222733] rounded-xl p-6 space-y-3">
          <h2 className="text-sm font-semibold text-[#f3f4f6]">Notes for review</h2>
          <ul className="space-y-2.5 text-sm text-[#d1d5db]">
            {result.advisories.map((note, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#f5a623] shrink-0 mt-0.5" />
                <span>{note}</span>
              </li>
            ))}
            {recalls.length > 0 && (
              <li className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#f5a623] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#f9d28b]">
                    A recall alone does not make a car a lemon.
                  </strong>{" "}
                  NHTSA lists {recalls.length} model-level{" "}
                  {recalls.length === 1 ? "recall" : "recalls"} (
                  {recalls
                    .slice(0, 4)
                    .map((r) => r.campaignNumber)
                    .join(", ")}
                  {recalls.length > 4 ? `, +${recalls.length - 4} more` : ""}).
                </span>
              </li>
            )}
          </ul>
        </div>
      )}

      {/* Chronological Visit Timeline */}
      <div className="bg-[#13161d] border border-[#222733] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#f3f4f6]">Visit timeline</h2>
            <p className="text-xs text-[#9ca3af] mt-0.5">
              Chronological order with days out of service per visit and running cumulative total.
            </p>
          </div>
          <span className="text-sm font-mono tabular-nums text-[#f5a623] font-semibold">
            Total: {result.totalDaysOut} {result.totalDaysOut === 1 ? "day" : "days"} out
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm min-w-[740px]">
            <thead>
              <tr className="border-b border-[#222733] text-xs text-[#9ca3af]">
                <th className="py-2.5 pr-3 w-10 font-medium">#</th>
                <th className="py-2.5 px-3 font-medium">Dates (In → Out)</th>
                <th className="py-2.5 px-3 font-medium text-right">Mileage</th>
                <th className="py-2.5 px-3 font-medium">Defect group</th>
                <th className="py-2.5 px-3 font-medium">Complaint / summary</th>
                <th className="py-2.5 px-3 font-medium text-right">Days out</th>
                <th className="py-2.5 pl-3 font-medium text-right">Running total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222733] align-top">
              {result.timeline.map((entry, idx) => (
                <tr key={entry.visit.id}>
                  <td className="py-3 pr-3 font-mono tabular-nums text-[#9ca3af]">
                    {idx + 1}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-xs text-[#e5e7eb] whitespace-nowrap">
                    <div>{formatShortDate(entry.visit.dateIn)}</div>
                    <div className="text-[#9ca3af]">
                      → {formatShortDate(entry.visit.dateOut)}
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-[#e5e7eb] whitespace-nowrap">
                    {entry.visit.mileage !== null
                      ? `${formatNumber(entry.visit.mileage)} mi`
                      : "—"}
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-medium text-[#f3f4f6]">
                      {entry.visit.defectGroup || "Ungrouped"}
                    </div>
                    <div className="text-xs text-[#9ca3af] font-mono tabular-nums">
                      Attempt #{entry.attemptNumberInGroup}
                      {entry.visit.roNumber ? ` · RO #${entry.visit.roNumber}` : ""}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-xs text-[#d1d5db] max-w-sm leading-relaxed">
                    <div>{entry.visit.customerComplaint || "No complaint text entered."}</div>
                    {entry.visit.partsReplaced && (
                      <div className="text-[#9ca3af] mt-1">
                        Parts: {entry.visit.partsReplaced}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-right text-[#f3f4f6] whitespace-nowrap">
                    {entry.daysOut}d
                  </td>
                  <td className="py-3 pl-3 font-mono tabular-nums text-right font-semibold text-[#f5a623] whitespace-nowrap">
                    {entry.runningTotalDays}d
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Plain-Text Case Summary (Copy / Download) */}
      <div className="bg-[#13161d] border border-[#222733] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#f3f4f6]">
              Plain-text case summary
            </h2>
            <p className="text-xs text-[#9ca3af] mt-0.5">
              Ready to paste into case notes, email, or an escalation packet.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleCopySummary}
              className="h-10 px-4 rounded-lg bg-[#f5a623] hover:bg-[#e59819] text-[#0b0d11] font-semibold text-xs inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy summary
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadTxt}
              className="h-10 px-4 rounded-lg border border-[#2a3040] bg-[#0b0d11] hover:bg-[#1a1f2b] text-[#f3f4f6] font-medium text-xs inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download .txt
            </button>
          </div>
        </div>

        <pre className="p-4 rounded-lg bg-[#0b0d11] border border-[#222733] text-xs font-mono text-[#d1d5db] overflow-x-auto whitespace-pre-wrap leading-relaxed">
          {result.plainTextSummary}
        </pre>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#222733]">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onEditFacts}
            className="h-11 px-4 rounded-lg border border-[#2a3040] text-sm font-medium text-[#d1d5db] hover:bg-[#151922] hover:text-white inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Edit case facts
          </button>
          <button
            type="button"
            onClick={onEditVisits}
            className="h-11 px-4 rounded-lg border border-[#2a3040] text-sm font-medium text-[#d1d5db] hover:bg-[#151922] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            Edit repair orders
          </button>
        </div>

        <button
          type="button"
          onClick={onStartOver}
          className="h-11 px-5 rounded-lg bg-[#1d222e] hover:bg-[#272e3e] border border-[#343c4f] text-sm font-semibold text-[#f3f4f6] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-4 h-4 text-[#f5a623]" />
          Start over with a different car
        </button>
      </div>
    </section>
  );
}
