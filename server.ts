import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";
const FSC_HUB_URL = "https://fscdashboard.pages.dev/";
const FSC_CACHE_TTL_MS = 15 * 60 * 1000;

const app = express();
app.use(express.json({ limit: "30mb" }));

interface UploadedFilePayload {
  name: string;
  mimeType: string;
  base64: string;
}

interface ParseRoRequestBody {
  text?: string;
  files?: UploadedFilePayload[];
  existingGroups?: string[];
}

interface FscHubRecord {
  bbpId: string;
  vin: string;
  fscName: string;
  caseStatus: string;
  criticalTnf: string;
  roOpenDate: string;
  createdDate: string;
  caseOpenDate: string;
  plannedVisitDate: string;
  lastModifiedFsc: string;
  lastModifiedDate: string;
  dealerName: string;
  dealerCode: string;
  currentRepairDelay: string;
  repairDelayReason: string;
  riskScore: number | null;
  riskScoreAtDealer: number | null;
  riskLevelAtDealer: string;
  services: string;
  caseNotes: string;
  visitSummary: string;
  visitSummaryHistory: string;
  daysSinceEscalated: number | null;
  dateEscalatedBcManagement: string;
  dateEscalatedFlyingDr: string;
  dateEscalatedPsp0: string;
  dateEscalatedFts: string;
  dateEscalatedTechAdvisor: string;
  dateEscalatedEngineering: string;
  vorStatus: string;
  dateVorRequested: string;
  partOrderNumber: string;
  partNumber: string;
  eta: string;
  starCaseNumber: string;
  starCaseOpenDays: number | null;
  dateRepairCompleted: string;
  openMvdnCase: string;
  lastModifiedBy: string;
  source: string;
  caseHistoryLog: string;
  currentStatus: string;
  repairDelayLog: string;
}

interface FscHubSummary {
  sourceUrl: string;
  snapshotDate: string;
  loadedAt: string;
  totalRecords: number;
  openCases: number;
  closedCases: number;
  openMvdnCount: number;
  criticalTnfCount: number;
  highRiskCount: number;
  fscNames: string[];
  statuses: string[];
}

interface FscHubCache {
  loadedAtMs: number;
  summary: FscHubSummary;
  records: FscHubRecord[];
  byVin: Map<string, FscHubRecord[]>;
}

let fscHubCache: FscHubCache | null = null;
let fscHubLoadingPromise: Promise<FscHubCache> | null = null;

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val).trim();
}

function cleanNum(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function parseRiskLevelText(raw: unknown): string {
  const s = cleanStr(raw);
  if (!s) return "";
  // Extract alt="..." or image icon keyword safely without ever returning raw HTML
  const altMatch = s.match(/alt\s*=\s*["']([^"']+)["']/i);
  if (altMatch && altMatch[1]) {
    return altMatch[1].replace(/_/g, " ").trim();
  }
  const lower = s.toLowerCase();
  if (lower.includes("critical")) return "Critical";
  if (lower.includes("high")) return "High";
  if (lower.includes("med")) return "Medium";
  if (lower.includes("low")) return "Low";
  return s.replace(/<[^>]*>/g, "").trim();
}

function isTruthyFlag(val: string): boolean {
  const lower = val.trim().toLowerCase();
  if (!lower) return false;
  return lower !== "no" && lower !== "false" && lower !== "0" && lower !== "none" && lower !== "n/a";
}

function parseDateSortable(raw: string): number {
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? 0 : parsed;
}

async function loadFscHubSnapshot(forceRefresh = false): Promise<FscHubCache> {
  const now = Date.now();
  if (!forceRefresh && fscHubCache && now - fscHubCache.loadedAtMs < FSC_CACHE_TTL_MS) {
    return fscHubCache;
  }

  if (fscHubLoadingPromise && !forceRefresh) {
    return fscHubLoadingPromise;
  }

  const loader = (async (): Promise<FscHubCache> => {
    const upstream = await fetch(FSC_HUB_URL, {
      headers: {
        "User-Agent": "LemonCheck-Internal-FSC-Reader/1.0",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (!upstream.ok) {
      throw new Error(`FSC Hub returned HTTP ${upstream.status}`);
    }

    const html = await upstream.text();
    const snapMatch = html.match(
      /<script[^>]*id=["']case-snapshot["'][^>]*>([\s\S]*?)<\/script>/i
    );
    if (!snapMatch || !snapMatch[1]) {
      throw new Error("Could not locate embedded case-snapshot dataset on fscdashboard.pages.dev.");
    }

    const snapDateMatch = html.match(/SNAPSHOT_DATE\s*=\s*["']([^"']+)["']/);
    const snapshotDate = snapDateMatch ? snapDateMatch[1] : new Date().toISOString().slice(0, 10);

    const compressed = Buffer.from(snapMatch[1].trim(), "base64");
    const jsonText = zlib.gunzipSync(compressed).toString("utf8");
    const payload = JSON.parse(jsonText) as { headers: string[]; rows: unknown[][] };

    if (!Array.isArray(payload.headers) || !Array.isArray(payload.rows)) {
      throw new Error("Unexpected snapshot format from fscdashboard.pages.dev.");
    }

    const idx = new Map<string, number>();
    payload.headers.forEach((h, i) => idx.set(h, i));

    const get = (row: unknown[], header: string): unknown => {
      const i = idx.get(header);
      return i === undefined ? null : row[i];
    };

    const records: FscHubRecord[] = [];
    const byVin = new Map<string, FscHubRecord[]>();
    const fscSet = new Set<string>();
    const statusSet = new Set<string>();

    let openCases = 0;
    let closedCases = 0;
    let openMvdnCount = 0;
    let criticalTnfCount = 0;
    let highRiskCount = 0;

    for (const row of payload.rows) {
      if (!Array.isArray(row)) continue;
      const vin = cleanStr(get(row, "VIN")).toUpperCase();
      const bbpId = cleanStr(get(row, "Buyback Prevention: Buyback Prevention ID"));
      if (!vin && !bbpId) continue;

      const fscName = cleanStr(get(row, "FSC Name"));
      const caseStatus = cleanStr(get(row, "Case Status"));
      const criticalTnf = cleanStr(get(row, "Critical TNF"));
      const openMvdnCase = cleanStr(get(row, "Open MVDN Case"));
      const riskLevelAtDealer = parseRiskLevelText(get(row, "Risk Level at Dealer"));
      const riskScore = cleanNum(get(row, "Risk Score"));
      const riskScoreAtDealer = cleanNum(get(row, "Risk Score at Dealer"));

      const record: FscHubRecord = {
        bbpId,
        vin,
        fscName,
        caseStatus,
        criticalTnf,
        roOpenDate: cleanStr(get(row, "RO Open Date")) || cleanStr(get(row, "RO Open Text Date")),
        createdDate: cleanStr(get(row, "Buyback Prevention: Created Date")),
        caseOpenDate: cleanStr(get(row, "Case Open Date")),
        plannedVisitDate: cleanStr(get(row, "Planned Visit Date")),
        lastModifiedFsc: cleanStr(get(row, "Last Modified Date (FSC)")),
        lastModifiedDate: cleanStr(get(row, "Buyback Prevention: Last Modified Date")),
        dealerName: cleanStr(get(row, "Dealer Name")),
        dealerCode: cleanStr(get(row, "Dealer Code")),
        currentRepairDelay: cleanStr(get(row, "Current Repair Delay")),
        repairDelayReason: cleanStr(get(row, "Repair Delay Reason")),
        riskScore,
        riskScoreAtDealer,
        riskLevelAtDealer,
        services: cleanStr(get(row, "Services")),
        caseNotes: cleanStr(get(row, "Case Notes")),
        visitSummary: cleanStr(get(row, "Visit Summary")),
        visitSummaryHistory: cleanStr(get(row, "Visit Summary History")),
        daysSinceEscalated: cleanNum(get(row, "Days since Escalated")),
        dateEscalatedBcManagement: cleanStr(get(row, "Date Escalated to BC Management")),
        dateEscalatedFlyingDr: cleanStr(get(row, "Date Escalated To Flying Dr")),
        dateEscalatedPsp0: cleanStr(get(row, "Date Escalated to PSP0")),
        dateEscalatedFts: cleanStr(get(row, "Date Escalated to FTS")),
        dateEscalatedTechAdvisor: cleanStr(get(row, "Date Escalated To Tech Advisor")),
        dateEscalatedEngineering: cleanStr(get(row, "Date escalated to Engineering")),
        vorStatus: cleanStr(get(row, "VOR Status")),
        dateVorRequested: cleanStr(get(row, "Date VOR Requested")),
        partOrderNumber: cleanStr(get(row, "Part Order Number")),
        partNumber: cleanStr(get(row, "Part Number")),
        eta: cleanStr(get(row, "ETA")),
        starCaseNumber: cleanStr(get(row, "STAR Case Number")),
        starCaseOpenDays: cleanNum(get(row, "Star Case Open Days")),
        dateRepairCompleted: cleanStr(get(row, "Date repair completed & verified")),
        openMvdnCase,
        lastModifiedBy: cleanStr(get(row, "Buyback Prevention: Last Modified By")),
        source: cleanStr(get(row, "Source")),
        caseHistoryLog: cleanStr(get(row, "Case History log")),
        currentStatus: cleanStr(get(row, "Current Status")),
        repairDelayLog: cleanStr(get(row, "Repair Delay Log")),
      };

      records.push(record);

      if (vin) {
        const list = byVin.get(vin);
        if (list) list.push(record);
        else byVin.set(vin, [record]);
      }

      if (fscName) fscSet.add(fscName);
      if (caseStatus) statusSet.add(caseStatus);

      const statusLower = caseStatus.toLowerCase();
      if (statusLower === "closed") closedCases++;
      else if (statusLower) openCases++;

      if (isTruthyFlag(openMvdnCase)) openMvdnCount++;
      if (isTruthyFlag(criticalTnf)) criticalTnfCount++;
      if (
        riskLevelAtDealer.toLowerCase().includes("high") ||
        riskLevelAtDealer.toLowerCase().includes("critical") ||
        (riskScore !== null && riskScore >= 80)
      ) {
        highRiskCount++;
      }
    }

    const summary: FscHubSummary = {
      sourceUrl: FSC_HUB_URL,
      snapshotDate,
      loadedAt: new Date().toISOString(),
      totalRecords: records.length,
      openCases,
      closedCases,
      openMvdnCount,
      criticalTnfCount,
      highRiskCount,
      fscNames: Array.from(fscSet).sort((a, b) => a.localeCompare(b)),
      statuses: Array.from(statusSet).sort((a, b) => a.localeCompare(b)),
    };

    const nextCache: FscHubCache = {
      loadedAtMs: Date.now(),
      summary,
      records,
      byVin,
    };

    fscHubCache = nextCache;
    return nextCache;
  })();

  fscHubLoadingPromise = loader;
  try {
    return await loader;
  } finally {
    if (fscHubLoadingPromise === loader) {
      fscHubLoadingPromise = null;
    }
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    process.env.GOOGLE_API_KEY ||
    ""
  ).trim();

  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error("MISSING_GEMINI_API_KEY");
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// FSC Hub live summary endpoint
app.get("/api/fsc-hub/summary", async (req, res) => {
  try {
    const refresh = req.query.refresh === "1" || req.query.refresh === "true";
    const cache = await loadFscHubSnapshot(refresh);
    res.json(cache.summary);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load FSC Hub data.";
    res.status(502).json({ error: message });
  }
});

// FSC Hub live search & pagination across all records
app.get("/api/fsc-hub/search", async (req, res) => {
  try {
    const refresh = req.query.refresh === "1" || req.query.refresh === "true";
    const cache = await loadFscHubSnapshot(refresh);

    const q = cleanStr(req.query.q).toLowerCase();
    const fsc = cleanStr(req.query.fsc);
    const status = cleanStr(req.query.status);
    const onlyOpenMvdn = req.query.onlyOpenMvdn === "1" || req.query.onlyOpenMvdn === "true";
    const onlyCriticalTnf =
      req.query.onlyCriticalTnf === "1" || req.query.onlyCriticalTnf === "true";
    const onlyHighRisk = req.query.onlyHighRisk === "1" || req.query.onlyHighRisk === "true";
    const sortBy = cleanStr(req.query.sortBy) || "risk_desc";
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 50));

    let filtered = cache.records.filter((r) => {
      if (fsc && fsc !== "ALL") {
        if (fsc === "__UNASSIGNED__") {
          if (r.fscName) return false;
        } else if (r.fscName !== fsc) {
          return false;
        }
      }
      if (status && status !== "ALL") {
        if (status === "__OPEN_ONLY__") {
          if (r.caseStatus.toLowerCase() !== "open") return false;
        } else if (status === "__BLANK__") {
          if (r.caseStatus !== "") return false;
        } else if (r.caseStatus !== status) {
          return false;
        }
      }
      if (onlyOpenMvdn && !isTruthyFlag(r.openMvdnCase)) return false;
      if (onlyCriticalTnf && !isTruthyFlag(r.criticalTnf)) return false;
      if (onlyHighRisk) {
        const isHigh =
          r.riskLevelAtDealer.toLowerCase().includes("high") ||
          r.riskLevelAtDealer.toLowerCase().includes("critical") ||
          (r.riskScore !== null && r.riskScore >= 80);
        if (!isHigh) return false;
      }
      if (q) {
        const match =
          r.vin.toLowerCase().includes(q) ||
          r.bbpId.toLowerCase().includes(q) ||
          r.dealerName.toLowerCase().includes(q) ||
          r.dealerCode.toLowerCase().includes(q) ||
          r.fscName.toLowerCase().includes(q) ||
          r.starCaseNumber.toLowerCase().includes(q) ||
          r.services.toLowerCase().includes(q) ||
          r.caseNotes.toLowerCase().includes(q) ||
          r.currentRepairDelay.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    if (sortBy === "risk_desc") {
      filtered = [...filtered].sort((a, b) => (b.riskScore ?? -1) - (a.riskScore ?? -1));
    } else if (sortBy === "ro_date_desc") {
      filtered = [...filtered].sort(
        (a, b) => parseDateSortable(b.roOpenDate) - parseDateSortable(a.roOpenDate)
      );
    } else if (sortBy === "ro_date_asc") {
      filtered = [...filtered].sort(
        (a, b) => parseDateSortable(a.roOpenDate) - parseDateSortable(b.roOpenDate)
      );
    } else if (sortBy === "modified_desc") {
      filtered = [...filtered].sort(
        (a, b) => parseDateSortable(b.lastModifiedDate) - parseDateSortable(a.lastModifiedDate)
      );
    }

    const totalMatched = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
    const safePage = Math.min(page, totalPages);
    const startIdx = (safePage - 1) * pageSize;
    const pageRecords = filtered.slice(startIdx, startIdx + pageSize);

    res.json({
      summary: cache.summary,
      totalMatched,
      page: safePage,
      pageSize,
      totalPages,
      records: pageRecords,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to search FSC Hub data.";
    res.status(502).json({ error: message });
  }
});

// Instant exact VIN lookup against FSC Hub 2.0 snapshot
app.get("/api/fsc-hub/vin/:vin", async (req, res) => {
  try {
    const vin = cleanStr(req.params.vin).toUpperCase();
    if (!vin || vin.length < 8) {
      res.status(400).json({ error: "Enter a valid VIN to look up in FSC Hub." });
      return;
    }
    const cache = await loadFscHubSnapshot(false);
    const exactMatches = cache.byVin.get(vin) || [];
    res.json({
      vin,
      snapshotDate: cache.summary.snapshotDate,
      sourceUrl: cache.summary.sourceUrl,
      records: exactMatches,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to check VIN in FSC Hub.";
    res.status(502).json({ error: message });
  }
});

app.post("/api/fsc-hub/clear-cache", (_req, res) => {
  fscHubCache = null;
  res.json({ cleared: true });
});

// Stateless repair-order extraction endpoint. Nothing is stored or logged.
app.post("/api/parse-ro", async (req, res) => {
  try {
    const body = (req.body || {}) as ParseRoRequestBody;
    const pastedText = typeof body.text === "string" ? body.text.trim() : "";
    const files = Array.isArray(body.files) ? body.files : [];
    const existingGroups = Array.isArray(body.existingGroups)
      ? body.existingGroups.filter((g): g is string => typeof g === "string" && g.trim().length > 0)
      : [];

    if (!pastedText && files.length === 0) {
      res.status(400).json({ error: "Please paste repair order text or upload at least one image or PDF." });
      return;
    }

    const allowedMimeTypes = new Set([
      "application/pdf",
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
      "image/heic",
      "image/heif",
    ]);

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

    const systemInstruction = `You are a Stellantis automotive Field Service repair-order extraction assistant.
Your job is to accurately read pasted repair order text, photos, PDFs, or FSC Hub BBP case notes and extract EVERY distinct repair visit / repair order line item that represents a customer defect or repair visit.

STRICT RULES:
1. NEVER guess or invent a date or mileage.
   - If a date in, date out, or mileage is missing, cut off, blurry, ambiguous (e.g., year missing or conflicting numbers), leave the field as an empty string "" (or null for mileage) OR put only the partial/questionable value AND set dateInUncertain / dateOutUncertain / mileageUncertain to true.
   - Always explain why in uncertaintyNote when any uncertainty flag is true.
   - Format confirmed dates strictly as YYYY-MM-DD.
2. Group visits by the same underlying defect using concise, human-readable defect group names (e.g., "Transmission harsh shifting", "Uconnect screen freezing", "Check engine light — cylinder misfire", "Brake pedal pulsation").
   - If multiple visits address the same root defect, give them the EXACT same defectGroup string.
   - If existing defect groups are provided below and a visit matches one of them, reuse that exact existing defectGroup name.
   - Do not merge clearly unrelated defects into the same group.
3. Extract verbatim/clean summaries for:
   - customerComplaint (what the customer reported)
   - techFindingsAndCause (technician diagnosis, DTCs, root cause, labor performed)
   - partsReplaced (part names / part numbers replaced, or "None" / "" if none)
4. Also extract helpful case hints ONLY if explicitly present in the documents:
   - detectedStateCode: 2-letter US state abbreviation from dealership address (or "" if not present)
   - detectedDeliveryDate: YYYY-MM-DD in-service / delivery / purchase date if printed on RO (or "")
   - safetyIndicatorDetected: true ONLY if the complaint/findings involve a potential crash or injury risk (e.g., brake failure, steering loss, stalling in traffic, airbag fault, fire/smoke, unintended acceleration).
   - safetyIndicatorReason: short plain reason if safetyIndicatorDetected is true, else "".`;

    const promptLines = [
      "Extract all repair order visits from the attached content.",
      existingGroups.length > 0
        ? `Existing defect groups already in this case (reuse exact names when a visit is for the same defect): ${existingGroups.join(" | ")}`
        : "No existing defect groups yet — create clean, consistent defect group names.",
    ];

    if (pastedText) {
      // Collapse excessive blank lines/whitespace from copied Salesforce/DealerCONNECT pages
      const normalizedText = pastedText
        .replace(/\r\n/g, "\n")
        .replace(/[ \t]{3,}/g, "  ")
        .replace(/\n{3,}/g, "\n\n")
        .slice(0, 80000);
      promptLines.push("\n--- PASTED REPAIR ORDER / CASE TEXT ---\n" + normalizedText);
    }

    parts.push({ text: promptLines.join("\n") });

    for (const file of files) {
      if (!file || typeof file.base64 !== "string" || typeof file.mimeType !== "string") {
        continue;
      }
      const normalizedMime = file.mimeType.toLowerCase() === "image/jpg" ? "image/jpeg" : file.mimeType.toLowerCase();
      if (!allowedMimeTypes.has(normalizedMime)) {
        res.status(400).json({ error: `Unsupported file type: ${file.mimeType}. Upload PDF or image files (JPG, PNG, WEBP).` });
        return;
      }
      parts.push({
        inlineData: {
          mimeType: normalizedMime,
          data: file.base64,
        },
      });
    }

    const ai = getGeminiClient();

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        visits: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              roNumber: { type: Type.STRING, description: "Repair order number if shown, else empty string." },
              dateIn: { type: Type.STRING, description: "Date vehicle arrived in YYYY-MM-DD format, or empty string if missing/unreadable." },
              dateOut: { type: Type.STRING, description: "Date vehicle was returned/closed in YYYY-MM-DD format, or empty string if missing/unreadable." },
              mileage: { type: Type.INTEGER, nullable: true, description: "Odometer mileage as integer, or null if missing/unreadable." },
              customerComplaint: { type: Type.STRING, description: "Customer concern/complaint." },
              techFindingsAndCause: { type: Type.STRING, description: "Technician diagnosis, DTC codes, cause, and correction." },
              partsReplaced: { type: Type.STRING, description: "Parts replaced, comma-separated, or empty string if none." },
              defectGroup: { type: Type.STRING, description: "Short, normalized defect group name shared across visits for the same issue." },
              dateInUncertain: { type: Type.BOOLEAN, description: "True if date in is missing, blurry, ambiguous, or needs manual verification." },
              dateOutUncertain: { type: Type.BOOLEAN, description: "True if date out is missing, blurry, ambiguous, or needs manual verification." },
              mileageUncertain: { type: Type.BOOLEAN, description: "True if mileage is missing, blurry, ambiguous, or needs manual verification." },
              uncertaintyNote: { type: Type.STRING, description: "Brief note on what the user should double-check, or empty string if clear." },
            },
            required: [
              "roNumber",
              "dateIn",
              "dateOut",
              "customerComplaint",
              "techFindingsAndCause",
              "partsReplaced",
              "defectGroup",
              "dateInUncertain",
              "dateOutUncertain",
              "mileageUncertain",
              "uncertaintyNote",
            ],
          },
        },
        hints: {
          type: Type.OBJECT,
          properties: {
            detectedStateCode: { type: Type.STRING },
            detectedDeliveryDate: { type: Type.STRING },
            safetyIndicatorDetected: { type: Type.BOOLEAN },
            safetyIndicatorReason: { type: Type.STRING },
          },
          required: [
            "detectedStateCode",
            "detectedDeliveryDate",
            "safetyIndicatorDetected",
            "safetyIndicatorReason",
          ],
        },
      },
      required: ["visits", "hints"],
    };

    const isInvalidKeyError = (err: unknown): boolean => {
      const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
      return msg.includes("api_key_invalid") || msg.includes("api key not valid");
    };

    const isTransientBusyError = (err: unknown): boolean => {
      const msg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
      return (
        msg.includes("503") ||
        msg.includes("unavailable") ||
        msg.includes("high demand") ||
        msg.includes("overloaded") ||
        msg.includes("429") ||
        msg.includes("resource_exhausted") ||
        msg.includes("deadline_exceeded") ||
        msg.includes("timeout")
      );
    };

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    // Retry gemini-4-hydrogen with exponential backoff on transient 503/429 high-demand spikes
    const attempts: Array<{
      model: string;
      isPrimary: boolean;
      delayBeforeMs: number;
      useLowThinking: boolean;
    }> = [
      { model: "gemini-4-hydrogen", isPrimary: true, delayBeforeMs: 0, useLowThinking: true },
      { model: "gemini-4-hydrogen", isPrimary: true, delayBeforeMs: 1000, useLowThinking: true },
      { model: "gemini-4-hydrogen", isPrimary: true, delayBeforeMs: 2500, useLowThinking: true },
      { model: "gemini-4-hydrogen", isPrimary: true, delayBeforeMs: 4500, useLowThinking: false },
    ];

    let responseText = "";
    let primaryError: unknown = null;
    let lastError: unknown = null;

    for (const attempt of attempts) {
      if (attempt.delayBeforeMs > 0) {
        await sleep(attempt.delayBeforeMs);
      }
      try {
        const response = await ai.models.generateContent({
          model: attempt.model,
          contents: { parts },
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema,
            ...(attempt.useLowThinking
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        });
        responseText = (response.text ?? "").trim();
        if (responseText) {
          primaryError = null;
          lastError = null;
          break;
        }
      } catch (err: unknown) {
        lastError = err;
        if (attempt.isPrimary) {
          primaryError = err;
        }
        const errMsg = err instanceof Error ? err.message : String(err);
        console.error(`[parse-ro] ${attempt.model} failed:`, errMsg.slice(0, 260));

        // Only abort immediately if the API key itself is invalid for all models
        if (isInvalidKeyError(err)) {
          throw err;
        }
        // If primary failed with a non-transient error (e.g., 400 bad request / 403), still allow backup attempt once;
        // if backup fails with anything, continue to remaining primary retries.
        if (attempt.isPrimary && !isTransientBusyError(err) && attempt.delayBeforeMs > 0) {
          throw err;
        }
      }
    }

    if (!responseText && (primaryError || lastError)) {
      throw primaryError || lastError;
    }

    if (!responseText) {
      res.status(502).json({
        error: "No structured data was returned while reading the repair orders. Please try again or enter visits manually.",
      });
      return;
    }

    const parsed = JSON.parse(responseText);
    res.json(parsed);
  } catch (err: unknown) {
    const rawMessage = err instanceof Error ? err.message : "Failed to read repair order.";
    let cleanMessage = rawMessage;

    try {
      const maybeJson = JSON.parse(rawMessage);
      if (maybeJson?.error?.message) {
        cleanMessage = String(maybeJson.error.message);
      }
    } catch {
      // Not raw JSON
    }

    const lower = rawMessage.toLowerCase();

    if (rawMessage === "MISSING_GEMINI_API_KEY") {
      res.status(500).json({
        error:
          "GEMINI_API_KEY is not configured in this app environment. Open Settings > Secrets in AI Studio to attach a Gemini API key, or add visits manually in the table.",
      });
      return;
    }

    if (lower.includes("api_key_invalid") || lower.includes("api key not valid")) {
      res.status(401).json({
        error:
          "The configured GEMINI_API_KEY was rejected as invalid. Check or re-select your API key in Settings > Secrets, or add visits manually.",
      });
      return;
    }

    if (lower.includes("permission_denied")) {
      res.status(403).json({
        error: `Document reader permission denied (403): ${cleanMessage}. Verify your API key in Settings > Secrets, or add visits manually.`,
      });
      return;
    }

    if (
      lower.includes("503") ||
      lower.includes("unavailable") ||
      lower.includes("high demand") ||
      lower.includes("overloaded")
    ) {
      res.status(503).json({
        error:
          "The AI reader is temporarily busy due to high demand (503), even after automatic retries. Wait a few seconds and click Retry, or add visits manually below.",
      });
      return;
    }

    if (lower.includes("429") || lower.includes("resource_exhausted")) {
      res.status(429).json({
        error:
          "AI reader rate limit or quota reached (429). Wait a moment and click Retry, or select a billing-enabled API key in Settings > Secrets.",
      });
      return;
    }

    res.status(500).json({ error: cleanMessage });
  }
});

// Stateless fallback proxy for public NHTSA VIN decoder
app.get("/api/nhtsa/decode/:vin", async (req, res) => {
  try {
    const vin = (req.params.vin || "").trim().toUpperCase();
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
      res.status(400).json({ error: "Invalid VIN format." });
      return;
    }
    const upstream = await fetch(
      `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVin/${encodeURIComponent(vin)}?format=json`
    );
    if (!upstream.ok) {
      res.status(upstream.status).json({ error: "NHTSA VIN decoder returned an error." });
      return;
    }
    const data = await upstream.json();
    res.json(data);
  } catch {
    res.status(502).json({ error: "Unable to reach NHTSA VIN decoder." });
  }
});

// Stateless fallback proxy for public NHTSA recalls API
app.get("/api/nhtsa/recalls", async (req, res) => {
  try {
    const make = String(req.query.make || "").trim();
    const model = String(req.query.model || "").trim();
    const modelYear = String(req.query.modelYear || "").trim();
    if (!make || !model || !modelYear) {
      res.status(400).json({ error: "make, model, and modelYear are required." });
      return;
    }
    const url = `https://api.nhtsa.gov/recalls/recallsByVehicle?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&modelYear=${encodeURIComponent(modelYear)}`;
    const upstream = await fetch(url);
    if (!upstream.ok) {
      res.status(upstream.status).json({ error: "NHTSA recalls lookup returned an error." });
      return;
    }
    const data = await upstream.json();
    res.json(data);
  } catch {
    res.status(502).json({ error: "Unable to reach NHTSA recalls service." });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("/{*splat}", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Lemon Check — Internal running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
