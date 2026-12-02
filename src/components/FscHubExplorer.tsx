import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Database,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { searchFscHubRecords } from "../lib/fscHub";
import { formatNumber } from "../lib/rulesEngine";
import type { FscHubRecord, FscHubSearchResponse } from "../types";

interface FscHubExplorerProps {
  onStartTriageFromRecord: (record: FscHubRecord) => void;
}

export function FscHubExplorer({ onStartTriageFromRecord }: FscHubExplorerProps) {
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [selectedFsc, setSelectedFsc] = useState("ALL");
  const [selectedStatus, setSelectedStatus] = useState("__OPEN_ONLY__");
  const [onlyOpenMvdn, setOnlyOpenMvdn] = useState(false);
  const [onlyCriticalTnf, setOnlyCriticalTnf] = useState(false);
  const [onlyHighRisk, setOnlyHighRisk] = useState(false);
  const [sortBy, setSortBy] = useState<
    "risk_desc" | "ro_date_desc" | "ro_date_asc" | "modified_desc"
  >("risk_desc");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<FscHubSearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  async function loadData(opts?: { refresh?: boolean; targetPage?: number }) {
    const isRefresh = Boolean(opts?.refresh);
    const targetPage = opts?.targetPage ?? page;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await searchFscHubRecords({
        q: appliedQuery,
        fsc: selectedFsc,
        status: selectedStatus,
        onlyOpenMvdn,
        onlyCriticalTnf,
        onlyHighRisk,
        sortBy,
        page: targetPage,
        pageSize: 50,
        refresh: isRefresh,
      });
      setData(res);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load records from fscdashboard.pages.dev."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    appliedQuery,
    selectedFsc,
    selectedStatus,
    onlyOpenMvdn,
    onlyCriticalTnf,
    onlyHighRisk,
    sortBy,
    page,
  ]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  }

  function handleResetFilters() {
    setQuery("");
    setAppliedQuery("");
    setSelectedFsc("ALL");
    setSelectedStatus("ALL");
    setOnlyOpenMvdn(false);
    setOnlyCriticalTnf(false);
    setOnlyHighRisk(false);
    setSortBy("risk_desc");
    setPage(1);
  }

  const summary = data?.summary;

  return (
    <section className="space-y-7">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-3xl">
          <p className="text-sm font-medium text-[#f5a623]">Live FSC Hub 2.0 Feed</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#f3f4f6] mt-1">
            FSC Dashboard Case Explorer
          </h1>
          <p className="text-base text-[#9ca3af] mt-2 leading-relaxed">
            Search, filter, and inspect all live Buyback Prevention records from{" "}
            <span className="font-mono text-[#d1d5db]">fscdashboard.pages.dev</span>. Click any vehicle to inspect full notes or launch a state lemon law triage check.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <a
            href="https://fscdashboard.pages.dev/"
            target="_blank"
            rel="noopener noreferrer"
            className="h-10 px-3.5 rounded-lg border border-[#2a3040] text-xs font-medium text-[#d1d5db] hover:bg-[#151922] hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            Open FSC Hub
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => loadData({ refresh: true, targetPage: 1 })}
            className="h-10 px-4 rounded-lg bg-[#f5a623] hover:bg-[#e59819] disabled:opacity-50 text-[#0b0d11] font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Refreshing..." : "Refresh live data"}
          </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      {summary && (
        <div className="bg-[#13161d] border border-[#222733] rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-4 border-b border-[#222733] text-xs text-[#9ca3af]">
            <div className="flex items-center gap-2">
              <Database className="w-3.5 h-3.5 text-[#f5a623]" />
              <span>
                Snapshot date:{" "}
                <strong className="font-mono text-[#e5e7eb]">{summary.snapshotDate}</strong>
              </span>
            </div>
            <span className="font-mono">
              Source: fscdashboard.pages.dev · {summary.fscNames.length} FSCs
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <div>
              <div className="text-xs text-[#9ca3af]">Total BBP records</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#f3f4f6] mt-0.5">
                {formatNumber(summary.totalRecords)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9ca3af]">Open / active cases</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#f5a623] mt-0.5">
                {formatNumber(summary.openCases)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9ca3af]">High risk cases</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#fca5a5] mt-0.5">
                {formatNumber(summary.highRiskCount)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9ca3af]">Open MVDN cases</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#f3f4f6] mt-0.5">
                {formatNumber(summary.openMvdnCount)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9ca3af]">Critical TNF</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#f9d28b] mt-0.5">
                {formatNumber(summary.criticalTnfCount)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Search & Filter Controls */}
      <div className="bg-[#13161d] border border-[#222733] rounded-xl p-5 space-y-4">
        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#6b7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search VIN, BBP ID, dealer name/code, FSC, STAR #, services, or case notes..."
              className="w-full h-11 pl-10 pr-9 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-sm text-[#f3f4f6] placeholder-[#6b7280] focus:border-[#f5a623] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setAppliedQuery("");
                  setPage(1);
                }}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9ca3af] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="h-11 px-5 rounded-lg bg-[#f5a623] hover:bg-[#e59819] text-[#0b0d11] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Search
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label htmlFor="filter-fsc" className="block text-xs text-[#9ca3af] mb-1">
              FSC Name
            </label>
            <select
              id="filter-fsc"
              value={selectedFsc}
              onChange={(e) => {
                setSelectedFsc(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-3 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-xs text-[#f3f4f6] focus:border-[#f5a623] focus:outline-none"
            >
              <option value="ALL">All FSCs</option>
              <option value="__UNASSIGNED__">Unassigned (blank)</option>
              {summary?.fscNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-status" className="block text-xs text-[#9ca3af] mb-1">
              Case Status
            </label>
            <select
              id="filter-status"
              value={selectedStatus}
              onChange={(e) => {
                setSelectedStatus(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 px-3 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-xs text-[#f3f4f6] focus:border-[#f5a623] focus:outline-none"
            >
              <option value="__OPEN_ONLY__">Open cases only</option>
              <option value="ALL">All records (Open, Closed &amp; Blank)</option>
              <option value="Closed">Closed only</option>
              <option value="__BLANK__">Blank / Unspecified status</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-sort" className="block text-xs text-[#9ca3af] mb-1">
              Sort Order
            </label>
            <select
              id="filter-sort"
              value={sortBy}
              onChange={(e) => {
                setSortBy(
                  e.target.value as
                    | "risk_desc"
                    | "ro_date_desc"
                    | "ro_date_asc"
                    | "modified_desc"
                );
                setPage(1);
              }}
              className="w-full h-10 px-3 rounded-lg bg-[#0b0d11] border border-[#2a3040] text-xs text-[#f3f4f6] focus:border-[#f5a623] focus:outline-none"
            >
              <option value="risk_desc">Highest Risk Score first</option>
              <option value="ro_date_desc">Newest RO Open Date first</option>
              <option value="ro_date_asc">Oldest RO Open Date first</option>
              <option value="modified_desc">Recently modified first</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setOnlyHighRisk((v) => !v);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                onlyHighRisk
                  ? "bg-[#2a1715] border-[#f5a623] text-[#f9d28b]"
                  : "bg-[#0b0d11] border-[#262c3a] text-[#9ca3af] hover:text-[#e5e7eb]"
              }`}
            >
              High Risk only
            </button>
            <button
              type="button"
              onClick={() => {
                setOnlyOpenMvdn((v) => !v);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                onlyOpenMvdn
                  ? "bg-[#2a1715] border-[#f5a623] text-[#f9d28b]"
                  : "bg-[#0b0d11] border-[#262c3a] text-[#9ca3af] hover:text-[#e5e7eb]"
              }`}
            >
              Open MVDN only
            </button>
            <button
              type="button"
              onClick={() => {
                setOnlyCriticalTnf((v) => !v);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                onlyCriticalTnf
                  ? "bg-[#2a1715] border-[#f5a623] text-[#f9d28b]"
                  : "bg-[#0b0d11] border-[#262c3a] text-[#9ca3af] hover:text-[#e5e7eb]"
              }`}
            >
              Critical TNF only
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetFilters}
            className="text-xs text-[#9ca3af] hover:text-[#f5a623] transition-colors cursor-pointer whitespace-nowrap"
          >
            Reset all filters
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-[#1f1214] border border-[#7f1d1d] flex items-start gap-3 text-sm text-[#fca5a5]"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Unable to load live data from fscdashboard.pages.dev</p>
            <p className="text-xs text-[#fca5a5]/90 mt-1">{error}</p>
          </div>
        </div>
      )}

      {/* Results Table */}
      <div className="bg-[#13161d] border border-[#222733] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#222733] flex flex-wrap items-center justify-between gap-3 text-xs text-[#9ca3af]">
          <span>
            {loading
              ? "Loading live FSC Hub records..."
              : `Showing ${formatNumber(data?.records.length ?? 0)} of ${formatNumber(
                  data?.totalMatched ?? 0
                )} matching records`}
          </span>
          {data && data.totalPages > 1 && (
            <div className="flex items-center gap-2 font-mono tabular-nums">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2.5 rounded border border-[#2a3040] bg-[#0b0d11] text-[#d1d5db] hover:text-white disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span>
                Page {data.page} / {formatNumber(data.totalPages)}
              </span>
              <button
                type="button"
                disabled={page >= data.totalPages || loading}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                className="h-8 px-2.5 rounded border border-[#2a3040] bg-[#0b0d11] text-[#d1d5db] hover:text-white disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {loading && !data ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-sm text-[#9ca3af]">
            <Loader2 className="w-6 h-6 animate-spin text-[#f5a623]" />
            <p>Pulling live BBP dataset from fscdashboard.pages.dev...</p>
          </div>
        ) : data && data.records.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-base font-medium text-[#e5e7eb]">No matching records</p>
            <p className="text-sm text-[#9ca3af]">
              Try clearing a filter or switching Case Status to &quot;All statuses (including Closed)&quot;.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs min-w-[980px]">
              <thead>
                <tr className="border-b border-[#222733] bg-[#0f1218] text-[#9ca3af] font-semibold">
                  <th className="py-3 px-4 w-10"></th>
                  <th className="py-3 px-3">BBP ID / Status</th>
                  <th className="py-3 px-3">VIN</th>
                  <th className="py-3 px-3">Dealer / FSC</th>
                  <th className="py-3 px-3">RO Open / Delay</th>
                  <th className="py-3 px-3 text-right">Risk</th>
                  <th className="py-3 px-3">Flags</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222733]">
                {data?.records.map((rec, idx) => {
                  const rowKey = `${rec.bbpId}_${rec.vin}_${idx}`;
                  const isOpen = expandedKey === rowKey;
                  const isHigh =
                    rec.riskLevelAtDealer.toLowerCase().includes("high") ||
                    rec.riskLevelAtDealer.toLowerCase().includes("critical") ||
                    (rec.riskScore !== null && rec.riskScore >= 80);

                  return (
                    <React.Fragment key={rowKey}>
                      <tr className="hover:bg-[#171b24]/70 transition-colors">
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => setExpandedKey(isOpen ? null : rowKey)}
                            aria-label={isOpen ? "Collapse details" : "Expand details"}
                            className="p-1 text-[#9ca3af] hover:text-[#f5a623] cursor-pointer"
                          >
                            {isOpen ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-mono font-semibold text-[#f3f4f6]">
                            {rec.bbpId || "—"}
                          </div>
                          <div
                            className={`mt-0.5 ${
                              rec.caseStatus.toLowerCase() === "closed"
                                ? "text-[#6b7280]"
                                : "text-[#4ade80]"
                            }`}
                          >
                            {rec.caseStatus || "Unspecified"}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-[#e5e7eb] whitespace-nowrap">
                          {rec.vin || "—"}
                        </td>
                        <td className="py-3 px-3 max-w-[230px]">
                          <div className="text-[#f3f4f6] font-medium truncate" title={rec.dealerName}>
                            {rec.dealerName || "—"}
                          </div>
                          <div className="text-[#9ca3af] mt-0.5 truncate">
                            {rec.dealerCode ? `#${rec.dealerCode}` : ""}
                            {rec.dealerCode && rec.fscName ? " · " : ""}
                            {rec.fscName || "Unassigned FSC"}
                          </div>
                        </td>
                        <td className="py-3 px-3 max-w-[220px]">
                          <div className="font-mono tabular-nums text-[#e5e7eb]">
                            {rec.roOpenDate || "Date missing"}
                          </div>
                          <div
                            className="text-[#9ca3af] mt-0.5 truncate"
                            title={rec.currentRepairDelay || rec.repairDelayReason}
                          >
                            {rec.currentRepairDelay || rec.repairDelayReason || "—"}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div
                            className={
                              isHigh ? "text-[#f5a623] font-semibold" : "text-[#e5e7eb]"
                            }
                          >
                            {rec.riskScore !== null ? rec.riskScore : "—"}
                          </div>
                          <div className="text-[#9ca3af] text-[11px]">
                            {rec.riskLevelAtDealer || "—"}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-[#9ca3af]">
                          <div className="space-y-0.5">
                            {rec.starCaseNumber && (
                              <div className="font-mono text-[#d1d5db]">
                                STAR #{rec.starCaseNumber}
                              </div>
                            )}
                            {rec.openMvdnCase &&
                              rec.openMvdnCase.toLowerCase() !== "no" &&
                              rec.openMvdnCase.toLowerCase() !== "false" && (
                                <div className="text-[#fca5a5] font-medium">
                                  MVDN: {rec.openMvdnCase}
                                </div>
                              )}
                            {rec.criticalTnf &&
                              rec.criticalTnf.toLowerCase() !== "no" &&
                              rec.criticalTnf.toLowerCase() !== "false" && (
                                <div className="text-[#f9d28b] font-medium">
                                  Critical TNF: {rec.criticalTnf}
                                </div>
                              )}
                            {!rec.starCaseNumber && !rec.openMvdnCase && !rec.criticalTnf && (
                              <span>—</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={!rec.vin}
                            onClick={() => onStartTriageFromRecord(rec)}
                            className="h-8 px-3 rounded-md bg-[#1f2430] hover:bg-[#f5a623] hover:text-[#0b0d11] border border-[#2f3646] text-[#f3f4f6] font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                          >
                            Lemon Check
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-[#0e1117]">
                          <td colSpan={8} className="p-5 border-t border-[#1e2330]">
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
                              <div className="lg:col-span-5 space-y-3">
                                <div>
                                  <div className="text-[#9ca3af] font-semibold mb-1">
                                    Services
                                  </div>
                                  <div className="text-[#e5e7eb] leading-relaxed">
                                    {rec.services
                                      ? rec.services.split("|").join(" · ")
                                      : "No service lines listed."}
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#1e2330]">
                                  <div>
                                    <span className="text-[#9ca3af] block">Created / Open</span>
                                    <span className="font-mono text-[#e5e7eb]">
                                      {rec.createdDate || "—"} / {rec.caseOpenDate || "—"}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[#9ca3af] block">Repair Completed</span>
                                    <span className="font-mono text-[#e5e7eb]">
                                      {rec.dateRepairCompleted || "Not recorded"}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[#9ca3af] block">Parts / VOR / ETA</span>
                                    <span className="font-mono text-[#e5e7eb]">
                                      {[rec.partNumber, rec.vorStatus, rec.eta]
                                        .filter(Boolean)
                                        .join(" · ") || "—"}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[#9ca3af] block">Last Modified</span>
                                    <span className="text-[#e5e7eb]">
                                      {rec.lastModifiedBy || "—"} ({rec.lastModifiedDate || "—"})
                                    </span>
                                  </div>
                                </div>

                                {(rec.dateEscalatedBcManagement ||
                                  rec.dateEscalatedFlyingDr ||
                                  rec.dateEscalatedFts ||
                                  rec.dateEscalatedTechAdvisor ||
                                  rec.dateEscalatedEngineering ||
                                  rec.dateEscalatedPsp0) && (
                                  <div className="pt-2 border-t border-[#1e2330]">
                                    <div className="text-[#9ca3af] font-semibold mb-1">
                                      Escalation Dates
                                    </div>
                                    <div className="text-[#d1d5db] font-mono space-y-0.5">
                                      {rec.dateEscalatedBcManagement && (
                                        <div>BC Mgmt: {rec.dateEscalatedBcManagement}</div>
                                      )}
                                      {rec.dateEscalatedFlyingDr && (
                                        <div>Flying Dr: {rec.dateEscalatedFlyingDr}</div>
                                      )}
                                      {rec.dateEscalatedFts && (
                                        <div>FTS: {rec.dateEscalatedFts}</div>
                                      )}
                                      {rec.dateEscalatedTechAdvisor && (
                                        <div>Tech Advisor: {rec.dateEscalatedTechAdvisor}</div>
                                      )}
                                      {rec.dateEscalatedEngineering && (
                                        <div>Engineering: {rec.dateEscalatedEngineering}</div>
                                      )}
                                      {rec.dateEscalatedPsp0 && (
                                        <div>PSP0: {rec.dateEscalatedPsp0}</div>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>

                              <div className="lg:col-span-7 space-y-3">
                                <div>
                                  <div className="text-[#9ca3af] font-semibold mb-1">
                                    Case Notes
                                  </div>
                                  <pre className="p-3 rounded-lg bg-[#0b0d11] border border-[#1f2430] font-mono text-[11px] text-[#d1d5db] whitespace-pre-wrap max-h-44 overflow-y-auto leading-relaxed">
                                    {rec.caseNotes || "No case notes."}
                                  </pre>
                                </div>

                                {(rec.visitSummary || rec.visitSummaryHistory) && (
                                  <div>
                                    <div className="text-[#9ca3af] font-semibold mb-1">
                                      Visit Summary History
                                    </div>
                                    <pre className="p-3 rounded-lg bg-[#0b0d11] border border-[#1f2430] font-mono text-[11px] text-[#d1d5db] whitespace-pre-wrap max-h-36 overflow-y-auto leading-relaxed">
                                      {[rec.visitSummary, rec.visitSummaryHistory]
                                        .filter(Boolean)
                                        .join("\n")}
                                    </pre>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
