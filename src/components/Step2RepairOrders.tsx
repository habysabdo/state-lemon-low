import React, { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Database,
  FileText,
  FolderPlus,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { buildFscRecordTextForAi, convertFscRecordsToVisits } from "../lib/fscHub";
import {
  computeVisitDaysOut,
  hasInvalidDateOrder,
  summarizeDefectGroups,
} from "../lib/rulesEngine";
import type { FscHubRecord, RepairVisit, RoExtractionHints, VehicleInfo } from "../types";

interface Step2RepairOrdersProps {
  vehicle: VehicleInfo;
  visits: RepairVisit[];
  customGroups: string[];
  fscHubMatches: FscHubRecord[];
  onVisitsChange: (visits: RepairVisit[]) => void;
  onCustomGroupsChange: (groups: string[]) => void;
  onHintsExtracted: (hints: RoExtractionHints) => void;
  onBack: () => void;
  onNext: () => void;
}

interface PendingFile {
  id: string;
  file: File;
  name: string;
  sizeLabel: string;
  mimeType: string;
}

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `visit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Could not read file ${file.name}`));
    reader.readAsDataURL(file);
  });
}

interface ParsedVisitPayload {
  roNumber?: string;
  dateIn?: string;
  dateOut?: string;
  mileage?: number | null;
  customerComplaint?: string;
  techFindingsAndCause?: string;
  partsReplaced?: string;
  defectGroup?: string;
  dateInUncertain?: boolean;
  dateOutUncertain?: boolean;
  mileageUncertain?: boolean;
  uncertaintyNote?: string;
}

export function Step2RepairOrders({
  vehicle,
  visits,
  customGroups,
  fscHubMatches,
  onVisitsChange,
  onCustomGroupsChange,
  onHintsExtracted,
  onBack,
  onNext,
}: Step2RepairOrdersProps) {
  const [inputMode, setInputMode] = useState<"paste" | "upload">("paste");
  const [pastedText, setPastedText] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseSuccessMsg, setParseSuccessMsg] = useState<string | null>(null);
  const [activeGroupFilter, setActiveGroupFilter] = useState<string>("ALL");
  const [newGroupInput, setNewGroupInput] = useState("");
  const [addingGroup, setAddingGroup] = useState(false);
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [draggingOver, setDraggingOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const defectSummaries = useMemo(() => summarizeDefectGroups(visits), [visits]);

  const allGroupNames = useMemo(() => {
    const set = new Set<string>();
    for (const g of customGroups) {
      if (g.trim()) set.add(g.trim());
    }
    for (const v of visits) {
      if (v.defectGroup.trim()) set.add(v.defectGroup.trim());
    }
    if (set.size === 0) {
      set.add("Primary defect");
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [visits, customGroups]);

  const totalDaysOut = useMemo(
    () => visits.reduce((sum, v) => sum + computeVisitDaysOut(v), 0),
    [visits]
  );

  const flaggedFieldCount = useMemo(() => {
    let count = 0;
    for (const v of visits) {
      if (v.dateInUncertain) count++;
      if (v.dateOutUncertain) count++;
      if (v.mileageUncertain) count++;
    }
    return count;
  }, [visits]);

  const visibleVisits = useMemo(() => {
    if (activeGroupFilter === "ALL") return visits;
    return visits.filter(
      (v) => (v.defectGroup.trim() || "Ungrouped defect") === activeGroupFilter
    );
  }, [visits, activeGroupFilter]);

  function queueFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setParseError(null);
    const allowed = [
      "application/pdf",
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
      "image/heic",
      "image/heif",
    ];
    const next: PendingFile[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      const mime = (f.type || "").toLowerCase();
      if (!allowed.includes(mime)) {
        setParseError(
          `Skipped "${f.name}" — upload PDF or image files (JPG, PNG, WEBP, HEIC).`
        );
        continue;
      }
      if (f.size > 15 * 1024 * 1024) {
        setParseError(`Skipped "${f.name}" — files must be under 15 MB each.`);
        continue;
      }
      next.push({
        id: makeId(),
        file: f,
        name: f.name,
        sizeLabel: formatFileSize(f.size),
        mimeType: mime,
      });
    }
    if (next.length > 0) {
      setPendingFiles((prev) => [...prev, ...next]);
    }
  }

  async function runAiExtraction(overrideText?: string) {
    setParseError(null);
    setParseSuccessMsg(null);

    const textToSend = overrideText !== undefined ? overrideText : inputMode === "paste" ? pastedText : "";
    const hasText = textToSend.trim().length > 0;
    const hasFiles = overrideText === undefined && inputMode === "upload" && pendingFiles.length > 0;

    if (!hasText && !hasFiles) {
      setParseError(
        inputMode === "paste"
          ? "Paste repair order text first, or switch to Upload photos / PDFs."
          : "Add at least one repair order photo or PDF first."
      );
      return;
    }

    setParsing(true);
    try {
      const filesPayload = hasFiles
        ? await Promise.all(
            pendingFiles.map(async (pf) => ({
              name: pf.name,
              mimeType: pf.mimeType,
              base64: await fileToBase64(pf.file),
            }))
          )
        : [];

      const response = await fetch("/api/parse-ro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: hasText ? textToSend : "",
          files: filesPayload,
          existingGroups: allGroupNames.filter((g) => g !== "Primary defect" || visits.length > 0),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || "Failed to read repair orders.");
      }

      const extractedRaw: ParsedVisitPayload[] = Array.isArray(data?.visits) ? data.visits : [];
      if (extractedRaw.length === 0) {
        setParseError(
          "No repair visits were found in that input. Check the text/files or add a visit row manually below."
        );
        return;
      }

      const newVisits: RepairVisit[] = extractedRaw.map((raw) => {
        const cleanDateIn = /^\d{4}-\d{2}-\d{2}$/.test(raw.dateIn || "") ? raw.dateIn! : "";
        const cleanDateOut = /^\d{4}-\d{2}-\d{2}$/.test(raw.dateOut || "") ? raw.dateOut! : "";
        const cleanMileage =
          typeof raw.mileage === "number" && Number.isFinite(raw.mileage) && raw.mileage >= 0
            ? Math.round(raw.mileage)
            : null;

        const dateInUncertain = Boolean(raw.dateInUncertain || !cleanDateIn);
        const dateOutUncertain = Boolean(raw.dateOutUncertain || !cleanDateOut);
        const mileageUncertain = Boolean(raw.mileageUncertain || cleanMileage === null);

        return {
          id: makeId(),
          roNumber: (raw.roNumber || "").trim(),
          dateIn: cleanDateIn,
          dateOut: cleanDateOut,
          daysOutOverride: null,
          mileage: cleanMileage,
          customerComplaint: (raw.customerComplaint || "").trim(),
          techFindingsAndCause: (raw.techFindingsAndCause || "").trim(),
          partsReplaced: (raw.partsReplaced || "").trim(),
          defectGroup: (raw.defectGroup || "Primary defect").trim() || "Primary defect",
          dateInUncertain,
          dateOutUncertain,
          mileageUncertain,
          uncertaintyNote: (raw.uncertaintyNote || "").trim(),
        };
      });

      onVisitsChange([...visits, ...newVisits]);

      if (data?.hints) {
        onHintsExtracted({
          detectedStateCode: data.hints.detectedStateCode || "",
          detectedDeliveryDate: data.hints.detectedDeliveryDate || "",
          safetyIndicatorDetected: Boolean(data.hints.safetyIndicatorDetected),
          safetyIndicatorReason: data.hints.safetyIndicatorReason || "",
        });
      }

      const flaggedInBatch = newVisits.filter(
        (v) => v.dateInUncertain || v.dateOutUncertain || v.mileageUncertain
      ).length;

      setParseSuccessMsg(
        `Added ${newVisits.length} ${newVisits.length === 1 ? "visit" : "visits"} to the table.${
          flaggedInBatch > 0
            ? ` ${flaggedInBatch} ${
                flaggedInBatch === 1 ? "row has" : "rows have"
              } flagged dates or mileages to verify.`
            : ""
        }`
      );

      if (overrideText === undefined && hasText) setPastedText("");
      if (hasFiles) setPendingFiles([]);
    } catch (err: unknown) {
      setParseError(
        err instanceof Error ? err.message : "Could not read repair orders. Try again or add manually."
      );
    } finally {
      setParsing(false);
    }
  }

  function handleImportFscHubDirect() {
    if (fscHubMatches.length === 0) return;
    const imported = convertFscRecordsToVisits(fscHubMatches);
    onVisitsChange([...visits, ...imported]);
    setParseSuccessMsg(
      `Imported ${imported.length} ${
        imported.length === 1 ? "row" : "rows"
      } from FSC Hub 2.0. Check flagged dates and enter mileage from the repair order.`
    );
  }

  async function handleParseFscHubWithAi() {
    if (fscHubMatches.length === 0) return;
    const formatted = buildFscRecordTextForAi(fscHubMatches);
    await runAiExtraction(formatted);
  }

  function handleAddManualRow() {
    const defaultGroup =
      activeGroupFilter !== "ALL"
        ? activeGroupFilter
        : allGroupNames[0] || "Primary defect";
    const row: RepairVisit = {
      id: makeId(),
      roNumber: "",
      dateIn: "",
      dateOut: "",
      daysOutOverride: null,
      mileage: null,
      customerComplaint: "",
      techFindingsAndCause: "",
      partsReplaced: "",
      defectGroup: defaultGroup,
      dateInUncertain: true,
      dateOutUncertain: true,
      mileageUncertain: true,
      uncertaintyNote: "Manual row — enter dates and mileage from repair order.",
    };
    onVisitsChange([...visits, row]);
  }

  function updateVisit(id: string, patch: Partial<RepairVisit>) {
    onVisitsChange(
      visits.map((v) => {
        if (v.id !== id) return v;
        const updated = { ...v, ...patch };
        if (
          !updated.dateInUncertain &&
          !updated.dateOutUncertain &&
          !updated.mileageUncertain
        ) {
          updated.uncertaintyNote = "";
        }
        return updated;
      })
    );
  }

  function removeVisit(id: string) {
    onVisitsChange(visits.filter((v) => v.id !== id));
  }

  function handleAddGroup(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newGroupInput.trim();
    if (!trimmed) return;
    if (!allGroupNames.includes(trimmed)) {
      onCustomGroupsChange([...customGroups, trimmed]);
    }
    setNewGroupInput("");
    setAddingGroup(false);
  }

  function handleRenameGroupSubmit(oldName: string) {
    const nextName = renameDraft.trim();
    if (!nextName || nextName === oldName) {
      setRenamingGroup(null);
      return;
    }
    onVisitsChange(
      visits.map((v) => (v.defectGroup === oldName ? { ...v, defectGroup: nextName } : v))
    );
    onCustomGroupsChange(
      Array.from(
        new Set(customGroups.map((g) => (g === oldName ? nextName : g)).concat(nextName))
      )
    );
    if (activeGroupFilter === oldName) {
      setActiveGroupFilter(nextName);
    }
    setRenamingGroup(null);
  }

  const vehicleHeadline = [vehicle.year, vehicle.make, vehicle.model, vehicle.trim]
    .filter(Boolean)
    .join(" ");

  return (
    <section className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-3xl">
          <p className="text-sm font-medium text-[#f5a623]">Step 2 of 4</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#f3f4f6] mt-1">
            Add &amp; verify repair orders
          </h1>
          <p className="text-base text-[#9ca3af] mt-2 leading-relaxed">
            Paste repair order text, upload photos/PDFs, or import matched FSC Hub 2.0 records. The tool groups matching defects and flags any unclear date or mileage for you to verify.
          </p>
        </div>
        {vehicleHeadline && (
          <div className="text-xs text-[#9ca3af] md:text-right shrink-0">
            <div className="text-sm font-medium text-[#e5e7eb]">{vehicleHeadline}</div>
            {vehicle.vin && <div className="font-mono mt-0.5">{vehicle.vin}</div>}
          </div>
        )}
      </div>

      {/* Optional FSC Hub Quick Import Bar */}
      {fscHubMatches.length > 0 && (
        <div className="bg-[#13161d] border border-[#f5a623]/35 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-[#f5a623] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-[#f3f4f6]">
                {fscHubMatches.length} FSC Hub 2.0{" "}
                {fscHubMatches.length === 1 ? "record" : "records"} matched for this VIN
              </h2>
              <p className="text-xs text-[#9ca3af] mt-0.5">
                {fscHubMatches.map((r) => `${r.bbpId} (${r.dealerName || r.dealerCode})`).join(" · ")}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={parsing}
              onClick={handleParseFscHubWithAi}
              className="h-9 px-3.5 rounded-lg bg-[#f5a623] hover:bg-[#e59819] disabled:opacity-50 text-[#0b0d11] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {parsing ? "Reading FSC notes..." : "Parse FSC Hub notes with AI"}
            </button>
            <button
              type="button"
              onClick={handleImportFscHubDirect}
              className="h-9 px-3.5 rounded-lg border border-[#2a3040] bg-[#0b0d11] hover:bg-[#1a1f2b] text-xs font-medium text-[#e5e7eb] transition-colors cursor-pointer whitespace-nowrap"
            >
              Add directly as rows
            </button>
          </div>
        </div>
      )}

      {/* Input Panel: Paste or Upload */}
      <div className="bg-[#13161d] border border-[#222733] rounded-xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#0b0d11] border border-[#222733]">
            <button
              type="button"
              onClick={() => {
                setInputMode("paste");
                setParseError(null);
              }}
              className={`px-4 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                inputMode === "paste"
                  ? "bg-[#1f2430] text-[#f3f4f6]"
                  : "text-[#9ca3af] hover:text-[#e5e7eb]"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Paste RO text
            </button>
            <button
              type="button"
              onClick={() => {
                setInputMode("upload");
                setParseError(null);
              }}
              className={`px-4 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                inputMode === "upload"
                  ? "bg-[#1f2430] text-[#f3f4f6]"
                  : "text-[#9ca3af] hover:text-[#e5e7eb]"
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              Upload photos or PDFs
            </button>
          </div>

          <span className="text-xs text-[#9ca3af]">
            Processed in session only — repair orders are never stored.
          </span>
        </div>

        {inputMode === "paste" ? (
          <div className="space-y-3">
            <label htmlFor="ro-paste" className="block text-xs font-medium text-[#d1d5db]">
              Paste one or more repair orders (complaints, dates in/out, mileage, tech notes, parts)
            </label>
            <textarea
              id="ro-paste"
              rows={6}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Paste repair order text from DealerCONNECT, DMS printout, or email notes here..."
              className="w-full p-4 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-[#f3f4f6] placeholder-[#6b7280] font-mono text-sm leading-relaxed focus:border-[#f5a623] focus:outline-none resize-y"
            />
          </div>
        ) : (
          <div className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingOver(true);
              }}
              onDragLeave={() => setDraggingOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingOver(false);
                queueFiles(e.dataTransfer.files);
              }}
              className={`rounded-lg border-2 border-dashed p-7 text-center transition-colors ${
                draggingOver
                  ? "border-[#f5a623] bg-[#1a1610]"
                  : "border-[#2a3040] bg-[#0b0d11]"
              }`}
            >
              <Upload className="w-6 h-6 text-[#9ca3af] mx-auto mb-2.5" />
              <p className="text-sm font-medium text-[#e5e7eb]">
                Drop repair order photos or PDFs here
              </p>
              <p className="text-xs text-[#9ca3af] mt-1">
                Supports PDF, JPG, PNG, WEBP, HEIC (up to 15 MB per file)
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"
                onChange={(e) => {
                  queueFiles(e.target.files);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 px-4 py-2 rounded-lg border border-[#2a3040] bg-[#13161d] hover:bg-[#1c212c] text-xs font-semibold text-[#f3f4f6] transition-colors cursor-pointer whitespace-nowrap"
              >
                Choose files
              </button>
            </div>

            {pendingFiles.length > 0 && (
              <div className="divide-y divide-[#222733] border border-[#222733] rounded-lg bg-[#0b0d11]">
                {pendingFiles.map((pf) => (
                  <div
                    key={pf.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                  >
                    <div className="min-w-0 flex items-center gap-3">
                      <FileText className="w-4 h-4 text-[#f5a623] shrink-0" />
                      <span className="truncate text-[#e5e7eb]">{pf.name}</span>
                      <span className="text-xs font-mono text-[#9ca3af] shrink-0">
                        {pf.sizeLabel}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingFiles((prev) => prev.filter((item) => item.id !== pf.id))
                      }
                      aria-label={`Remove ${pf.name}`}
                      className="p-1 text-[#9ca3af] hover:text-[#fca5a5] transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {parseError && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-[#1f1214] border border-[#7f1d1d] flex flex-wrap items-center justify-between gap-3 text-sm text-[#fca5a5]"
          >
            <span className="flex-1 min-w-[220px]">{parseError}</span>
            {(inputMode === "paste" ? pastedText.trim().length > 0 : pendingFiles.length > 0) && (
              <button
                type="button"
                disabled={parsing}
                onClick={() => runAiExtraction()}
                className="px-3.5 py-1.5 rounded-md bg-[#7f1d1d] hover:bg-[#991b1b] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {parsing ? "Retrying..." : "Retry"}
              </button>
            )}
          </div>
        )}

        {parseSuccessMsg && (
          <div className="p-3.5 rounded-lg bg-[#101f17] border border-[#166534] text-sm text-[#86efac]">
            {parseSuccessMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={handleAddManualRow}
            className="h-10 px-4 rounded-lg border border-[#2a3040] text-xs font-semibold text-[#d1d5db] hover:bg-[#1c212c] hover:text-white inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add visit manually
          </button>

          <button
            type="button"
            disabled={
              parsing ||
              (inputMode === "paste" ? !pastedText.trim() : pendingFiles.length === 0)
            }
            onClick={() => runAiExtraction()}
            className="h-11 px-6 rounded-lg bg-[#f5a623] hover:bg-[#e59819] disabled:opacity-40 disabled:cursor-not-allowed text-[#0b0d11] font-semibold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            {parsing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Reading repair orders...
              </>
            ) : (
              "Read repair orders"
            )}
          </button>
        </div>
      </div>

      {/* Defect Groups & Summary Bar */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#222733] pb-4">
          <div>
            <h2 className="text-lg font-semibold text-[#f3f4f6]">
              Repair visits table
            </h2>
            <div className="flex flex-wrap items-center gap-2.5 text-sm text-[#9ca3af] mt-1 tabular-nums">
              <span>
                <strong className="text-[#f3f4f6] font-mono">{visits.length}</strong>{" "}
                {visits.length === 1 ? "visit" : "visits"}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-[#f3f4f6] font-mono">{defectSummaries.length}</strong>{" "}
                defect {defectSummaries.length === 1 ? "group" : "groups"}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-[#f5a623] font-mono">{totalDaysOut}</strong> cumulative{" "}
                {totalDaysOut === 1 ? "day" : "days"} out of service
              </span>
              {flaggedFieldCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#f9d28b] font-medium">
                    {flaggedFieldCount} flagged{" "}
                    {flaggedFieldCount === 1 ? "field" : "fields"} to check
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!addingGroup ? (
              <button
                type="button"
                onClick={() => setAddingGroup(true)}
                className="h-9 px-3.5 rounded-lg border border-[#2a3040] text-xs font-medium text-[#d1d5db] hover:bg-[#1b202b] hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                New defect group
              </button>
            ) : (
              <form onSubmit={handleAddGroup} className="flex items-center gap-2">
                <input
                  type="text"
                  value={newGroupInput}
                  onChange={(e) => setNewGroupInput(e.target.value)}
                  placeholder="e.g. Transmission shudder"
                  autoFocus
                  className="h-9 px-3 rounded-lg bg-[#0b0d11] border border-[#f5a623] text-xs text-[#f3f4f6] placeholder-[#6b7280] focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-9 px-3 rounded-lg bg-[#f5a623] text-[#0b0d11] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingGroup(false);
                    setNewGroupInput("");
                  }}
                  className="h-9 px-2 text-xs text-[#9ca3af] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Defect Group Filter Tabs & Rename */}
        {defectSummaries.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveGroupFilter("ALL")}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                  activeGroupFilter === "ALL"
                    ? "bg-[#1f2430] border-[#f5a623]/60 text-[#f3f4f6]"
                    : "bg-[#13161d] border-[#222733] text-[#9ca3af] hover:text-[#e5e7eb]"
                }`}
              >
                All visits ({visits.length})
              </button>
              {defectSummaries.map((g) => {
                const isSelected = activeGroupFilter === g.groupName;
                const isRenaming = renamingGroup === g.groupName;
                if (isRenaming) {
                  return (
                    <form
                      key={g.groupName}
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleRenameGroupSubmit(g.groupName);
                      }}
                      className="inline-flex items-center gap-1.5 bg-[#0b0d11] border border-[#f5a623] rounded-lg px-2 py-1"
                    >
                      <input
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        autoFocus
                        className="bg-transparent text-xs text-[#f3f4f6] focus:outline-none w-44"
                      />
                      <button
                        type="submit"
                        aria-label="Save group name"
                        className="text-[#f5a623] hover:text-[#fbbf4d] cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingGroup(null)}
                        aria-label="Cancel rename"
                        className="text-[#9ca3af] hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  );
                }

                return (
                  <div
                    key={g.groupName}
                    className={`inline-flex items-center rounded-lg border text-xs transition-colors ${
                      isSelected
                        ? "bg-[#1f2430] border-[#f5a623]/60 text-[#f3f4f6]"
                        : "bg-[#13161d] border-[#222733] text-[#d1d5db]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveGroupFilter(g.groupName)}
                      className="px-3 py-1.5 font-medium cursor-pointer whitespace-nowrap"
                    >
                      {g.groupName}{" "}
                      <span className="font-mono tabular-nums text-[#9ca3af] ml-1">
                        {g.attemptCount}x · {g.totalDaysOut}d
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingGroup(g.groupName);
                        setRenameDraft(g.groupName);
                      }}
                      title={`Rename "${g.groupName}"`}
                      className="pr-2.5 pl-1 py-1.5 text-[#6b7280] hover:text-[#f5a623] transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-[#9ca3af]">
              Use the Defect Group selector on any row below to move a visit into a different group.
            </p>
          </div>
        )}

        {/* Flagged fields banner */}
        {flaggedFieldCount > 0 && (
          <div className="p-3.5 rounded-lg bg-[#1d1810] border border-[#f5a623]/35 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[#f5a623] shrink-0 mt-0.5" />
            <p className="text-sm text-[#f9d28b]">
              Some dates or mileages were unclear or missing in the repair order. Highlighted fields are flagged so nothing is silently guessed — check and update them before evaluating.
            </p>
          </div>
        )}

        {/* Visits Table */}
        {visits.length === 0 ? (
          <div className="bg-[#13161d] border border-[#222733] rounded-xl p-10 text-center space-y-3">
            <p className="text-base font-medium text-[#e5e7eb]">
              No repair visits added yet
            </p>
            <p className="text-sm text-[#9ca3af] max-w-md mx-auto">
              Paste repair order text above, upload RO photos or PDFs, import from FSC Hub 2.0, or add a blank visit row to enter dates and complaints by hand.
            </p>
            <button
              type="button"
              onClick={handleAddManualRow}
              className="mt-2 h-10 px-4 rounded-lg border border-[#2a3040] bg-[#0b0d11] hover:bg-[#1b202b] text-xs font-semibold text-[#f3f4f6] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add first visit manually
            </button>
          </div>
        ) : (
          <div className="border border-[#222733] rounded-xl bg-[#13161d] overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[980px]">
              <thead>
                <tr className="border-b border-[#222733] bg-[#0f1218] text-xs font-semibold text-[#9ca3af]">
                  <th className="py-3 px-3.5 w-48">Defect group</th>
                  <th className="py-3 px-3 w-40">Date in</th>
                  <th className="py-3 px-3 w-40">Date out</th>
                  <th className="py-3 px-3 w-24 text-right">Days out</th>
                  <th className="py-3 px-3 w-36 text-right">Mileage</th>
                  <th className="py-3 px-3">Complaint, findings &amp; parts</th>
                  <th className="py-3 px-3 w-12 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222733] align-top">
                {visibleVisits.map((visit, idx) => {
                  const computedDays = computeVisitDaysOut(visit);
                  const badOrder = hasInvalidDateOrder(visit);
                  const anyFlag =
                    visit.dateInUncertain ||
                    visit.dateOutUncertain ||
                    visit.mileageUncertain;

                  return (
                    <tr
                      key={visit.id}
                      className="hover:bg-[#171b24]/60 transition-colors"
                    >
                      <td className="py-3.5 px-3.5 space-y-2">
                        <select
                          aria-label={`Defect group for visit ${idx + 1}`}
                          value={visit.defectGroup}
                          onChange={(e) =>
                            updateVisit(visit.id, { defectGroup: e.target.value })
                          }
                          className="w-full h-9 px-2.5 rounded-md bg-[#0b0d11] border border-[#2a3040] text-xs font-medium text-[#f3f4f6] focus:border-[#f5a623] focus:outline-none"
                        >
                          {allGroupNames.map((group) => (
                            <option key={group} value={group}>
                              {group}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={visit.roNumber}
                          onChange={(e) =>
                            updateVisit(visit.id, { roNumber: e.target.value })
                          }
                          placeholder="RO # / BBP ID"
                          aria-label={`RO number for visit ${idx + 1}`}
                          className="w-full h-8 px-2.5 rounded-md bg-[#0b0d11] border border-[#1f2430] text-xs font-mono text-[#9ca3af] placeholder-[#4b5563] focus:border-[#f5a623] focus:text-[#f3f4f6] focus:outline-none"
                        />
                      </td>

                      <td className="py-3.5 px-3 space-y-1.5">
                        <input
                          type="date"
                          aria-label={`Date in for visit ${idx + 1}`}
                          value={visit.dateIn}
                          onChange={(e) =>
                            updateVisit(visit.id, {
                              dateIn: e.target.value,
                              dateInUncertain: !e.target.value,
                            })
                          }
                          className={`w-full h-9 px-2.5 rounded-md bg-[#0b0d11] border text-xs font-mono tabular-nums text-[#f3f4f6] focus:outline-none ${
                            visit.dateInUncertain
                              ? "border-[#f5a623] bg-[#1a1610]"
                              : "border-[#2a3040] focus:border-[#f5a623]"
                          }`}
                        />
                        {visit.dateInUncertain && (
                          <div className="flex items-center justify-between gap-1 text-[11px] text-[#f5a623]">
                            <span>Check date in</span>
                            {visit.dateIn && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateVisit(visit.id, { dateInUncertain: false })
                                }
                                className="underline hover:text-[#fbbf4d] cursor-pointer"
                              >
                                Verified
                              </button>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 space-y-1.5">
                        <input
                          type="date"
                          aria-label={`Date out for visit ${idx + 1}`}
                          value={visit.dateOut}
                          onChange={(e) =>
                            updateVisit(visit.id, {
                              dateOut: e.target.value,
                              dateOutUncertain: !e.target.value,
                            })
                          }
                          className={`w-full h-9 px-2.5 rounded-md bg-[#0b0d11] border text-xs font-mono tabular-nums text-[#f3f4f6] focus:outline-none ${
                            badOrder
                              ? "border-[#ef4444] bg-[#1f1214]"
                              : visit.dateOutUncertain
                              ? "border-[#f5a623] bg-[#1a1610]"
                              : "border-[#2a3040] focus:border-[#f5a623]"
                          }`}
                        />
                        {badOrder && (
                          <p className="text-[11px] text-[#f87171]">
                            Date out before date in
                          </p>
                        )}
                        {!badOrder && visit.dateOutUncertain && (
                          <div className="flex items-center justify-between gap-1 text-[11px] text-[#f5a623]">
                            <span>Check date out</span>
                            {visit.dateOut && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateVisit(visit.id, { dateOutUncertain: false })
                                }
                                className="underline hover:text-[#fbbf4d] cursor-pointer"
                              >
                                Verified
                              </button>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 text-right space-y-1">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Days out for visit ${idx + 1}`}
                          value={visit.daysOutOverride !== null ? visit.daysOutOverride : computedDays}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateVisit(visit.id, {
                              daysOutOverride: val === "" ? null : Math.max(0, Number(val)),
                            });
                          }}
                          className="w-20 h-9 px-2.5 rounded-md bg-[#0b0d11] border border-[#2a3040] text-right text-xs font-mono tabular-nums text-[#f3f4f6] focus:border-[#f5a623] focus:outline-none"
                        />
                        {visit.daysOutOverride !== null && (
                          <button
                            type="button"
                            onClick={() => updateVisit(visit.id, { daysOutOverride: null })}
                            className="block ml-auto text-[11px] text-[#9ca3af] hover:text-[#f5a623] cursor-pointer"
                          >
                            Auto
                          </button>
                        )}
                      </td>

                      <td className="py-3.5 px-3 text-right space-y-1.5">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Mileage for visit ${idx + 1}`}
                          value={visit.mileage ?? ""}
                          placeholder="Miles"
                          onChange={(e) => {
                            const raw = e.target.value;
                            const num = raw === "" ? null : Math.max(0, Math.round(Number(raw)));
                            updateVisit(visit.id, {
                              mileage: num,
                              mileageUncertain: num === null,
                            });
                          }}
                          className={`w-full h-9 px-2.5 rounded-md bg-[#0b0d11] border text-right text-xs font-mono tabular-nums text-[#f3f4f6] placeholder-[#4b5563] focus:outline-none ${
                            visit.mileageUncertain
                              ? "border-[#f5a623] bg-[#1a1610]"
                              : "border-[#2a3040] focus:border-[#f5a623]"
                          }`}
                        />
                        {visit.mileageUncertain && (
                          <div className="flex items-center justify-end gap-2 text-[11px] text-[#f5a623]">
                            <span>Check mileage</span>
                            {visit.mileage !== null && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateVisit(visit.id, { mileageUncertain: false })
                                }
                                className="underline hover:text-[#fbbf4d] cursor-pointer"
                              >
                                Verified
                              </button>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 space-y-2">
                        <div>
                          <label className="block text-[11px] text-[#9ca3af] mb-0.5">
                            Customer complaint
                          </label>
                          <textarea
                            rows={2}
                            value={visit.customerComplaint}
                            onChange={(e) =>
                              updateVisit(visit.id, { customerComplaint: e.target.value })
                            }
                            placeholder="Customer concern reported at write-up"
                            className="w-full p-2 rounded-md bg-[#0b0d11] border border-[#262c3a] text-xs text-[#f3f4f6] placeholder-[#4b5563] focus:border-[#f5a623] focus:outline-none resize-y"
                          />
                        </div>
                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] text-[#9ca3af] mb-0.5">
                              Tech findings &amp; cause
                            </label>
                            <textarea
                              rows={2}
                              value={visit.techFindingsAndCause}
                              onChange={(e) =>
                                updateVisit(visit.id, { techFindingsAndCause: e.target.value })
                              }
                              placeholder="DTCs, diagnosis, root cause, work performed"
                              className="w-full p-2 rounded-md bg-[#0b0d11] border border-[#262c3a] text-xs text-[#d1d5db] placeholder-[#4b5563] focus:border-[#f5a623] focus:outline-none resize-y"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#9ca3af] mb-0.5">
                              Parts replaced
                            </label>
                            <textarea
                              rows={2}
                              value={visit.partsReplaced}
                              onChange={(e) =>
                                updateVisit(visit.id, { partsReplaced: e.target.value })
                              }
                              placeholder="Parts replaced (or None)"
                              className="w-full p-2 rounded-md bg-[#0b0d11] border border-[#262c3a] text-xs text-[#d1d5db] placeholder-[#4b5563] focus:border-[#f5a623] focus:outline-none resize-y"
                            />
                          </div>
                        </div>
                        {anyFlag && visit.uncertaintyNote && (
                          <p className="text-xs text-[#f9d28b] pt-0.5">
                            Reader note: {visit.uncertaintyNote}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => removeVisit(visit.id)}
                          aria-label={`Remove visit ${idx + 1}`}
                          title="Remove visit"
                          className="p-2 rounded-md text-[#6b7280] hover:text-[#f87171] hover:bg-[#1f1214] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Step Footer Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          className="h-11 px-5 rounded-lg border border-[#2a3040] text-sm font-medium text-[#d1d5db] hover:bg-[#151922] hover:text-white inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to vehicle
        </button>

        <button
          type="button"
          disabled={visits.length === 0}
          onClick={onNext}
          className="h-12 px-6 rounded-lg bg-[#f5a623] hover:bg-[#e59819] disabled:opacity-40 disabled:cursor-not-allowed text-[#0b0d11] font-semibold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          Continue to case facts
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
}
