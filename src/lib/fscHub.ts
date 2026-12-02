import type { FscHubRecord, FscHubSearchResponse, FscHubSummary, RepairVisit } from "../types";

export async function fetchFscHubSummary(refresh = false): Promise<FscHubSummary> {
  const url = refresh ? "/api/fsc-hub/summary?refresh=1" : "/api/fsc-hub/summary";
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || "Failed to load FSC Hub summary.");
  }
  return data as FscHubSummary;
}

export interface FscHubSearchParams {
  q?: string;
  fsc?: string;
  status?: string;
  onlyOpenMvdn?: boolean;
  onlyCriticalTnf?: boolean;
  onlyHighRisk?: boolean;
  sortBy?: "risk_desc" | "ro_date_desc" | "ro_date_asc" | "modified_desc";
  page?: number;
  pageSize?: number;
  refresh?: boolean;
}

export async function searchFscHubRecords(
  params: FscHubSearchParams
): Promise<FscHubSearchResponse> {
  const qs = new URLSearchParams();
  if (params.q) qs.set("q", params.q);
  if (params.fsc && params.fsc !== "ALL") qs.set("fsc", params.fsc);
  if (params.status && params.status !== "ALL") qs.set("status", params.status);
  if (params.onlyOpenMvdn) qs.set("onlyOpenMvdn", "1");
  if (params.onlyCriticalTnf) qs.set("onlyCriticalTnf", "1");
  if (params.onlyHighRisk) qs.set("onlyHighRisk", "1");
  if (params.sortBy) qs.set("sortBy", params.sortBy);
  if (params.page) qs.set("page", String(params.page));
  if (params.pageSize) qs.set("pageSize", String(params.pageSize));
  if (params.refresh) qs.set("refresh", "1");

  const res = await fetch(`/api/fsc-hub/search?${qs.toString()}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || "Failed to search FSC Hub records.");
  }
  return data as FscHubSearchResponse;
}

export async function lookupVinInFscHub(vin: string): Promise<{
  vin: string;
  snapshotDate: string;
  sourceUrl: string;
  records: FscHubRecord[];
}> {
  const res = await fetch(`/api/fsc-hub/vin/${encodeURIComponent(vin.trim().toUpperCase())}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || "Failed to look up VIN in FSC Hub.");
  }
  return data;
}

export async function clearFscHubServerCache(): Promise<void> {
  try {
    await fetch("/api/fsc-hub/clear-cache", { method: "POST" });
  } catch {
    // Ignore network error during wipe
  }
}

function normalizeUsDateToIso(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  // Handle YYYY-M-D
  const ymd = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
  }

  // Handle M/D/YYYY
  const mdy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mdy) {
    return `${mdy[3]}-${mdy[1].padStart(2, "0")}-${mdy[2].padStart(2, "0")}`;
  }

  return "";
}

function makeVisitId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `fsc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function buildFscRecordTextForAi(records: FscHubRecord[]): string {
  return records
    .map((r, idx) => {
      const lines = [
        `=== FSC HUB BBP RECORD #${idx + 1} (${r.bbpId}) ===`,
        `VIN: ${r.vin}`,
        `Dealer: ${r.dealerName} (Code: ${r.dealerCode})`,
        `FSC: ${r.fscName || "Unassigned"} | Status: ${r.caseStatus}`,
        `RO Open Date: ${r.roOpenDate || "Not listed"}`,
        `Date Repair Completed & Verified: ${r.dateRepairCompleted || "Not listed"}`,
        `STAR Case: ${r.starCaseNumber || "None"} | Repair Delay: ${r.currentRepairDelay || "None"} (${r.repairDelayReason || ""})`,
        `Services: ${r.services ? r.services.split("|").join("; ") : "None listed"}`,
        `Parts: ${[r.partNumber, r.partOrderNumber ? `Order #${r.partOrderNumber}` : "", r.vorStatus ? `VOR: ${r.vorStatus}` : ""].filter(Boolean).join(" | ") || "None listed"}`,
        r.caseNotes ? `Case Notes:\n${r.caseNotes}` : "",
        r.visitSummary ? `Visit Summary:\n${r.visitSummary}` : "",
        r.visitSummaryHistory ? `Visit Summary History:\n${r.visitSummaryHistory}` : "",
      ].filter(Boolean);
      return lines.join("\n");
    })
    .join("\n\n");
}

export function convertFscRecordsToVisits(records: FscHubRecord[]): RepairVisit[] {
  return records.map((r) => {
    const dateIn = normalizeUsDateToIso(r.roOpenDate);
    const dateOut = normalizeUsDateToIso(r.dateRepairCompleted);
    const serviceList = r.services
      ? r.services
          .split("|")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const firstNonRecall =
      serviceList.find((s) => !s.toUpperCase().includes("RECALL")) || serviceList[0] || "";
    const shortDefect =
      firstNonRecall.length > 48
        ? `${firstNonRecall.slice(0, 48).trim()}...`
        : firstNonRecall || `BBP ${r.bbpId}`;

    const findingsParts = [
      r.currentRepairDelay ? `Repair Delay: ${r.currentRepairDelay}` : "",
      r.repairDelayReason ? `Reason: ${r.repairDelayReason}` : "",
      r.starCaseNumber ? `STAR Case: ${r.starCaseNumber}` : "",
      r.visitSummary || r.caseNotes.slice(0, 260),
    ].filter(Boolean);

    const partsInfo = [r.partNumber, r.partOrderNumber ? `Order ${r.partOrderNumber}` : ""]
      .filter(Boolean)
      .join(" · ");

    const missingPieces: string[] = [];
    if (!dateIn) missingPieces.push("date in");
    if (!dateOut) missingPieces.push("date out");
    missingPieces.push("mileage (not in FSC Hub summary)");

    return {
      id: makeVisitId(),
      roNumber: r.bbpId,
      dateIn,
      dateOut,
      daysOutOverride: null,
      mileage: null,
      customerComplaint: serviceList.join(" · ") || `Imported from ${r.bbpId} (${r.dealerName})`,
      techFindingsAndCause: findingsParts.join(" — "),
      partsReplaced: partsInfo,
      defectGroup: shortDefect,
      dateInUncertain: !dateIn,
      dateOutUncertain: !dateOut,
      mileageUncertain: true,
      uncertaintyNote: `Imported from FSC Hub (${r.bbpId}). Verify ${missingPieces.join(", ")}.`,
    };
  });
}
