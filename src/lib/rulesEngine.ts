import { getStateRule } from "../data/states";
import type {
  CaseFacts,
  DefectGroupSummary,
  EvaluationResult,
  NhtsaRecall,
  RepairVisit,
  RuleMetricRow,
  TimelineEntry,
  TriageOutcomeType,
  VehicleInfo,
  WindowCheckResult,
} from "../types";

const MS_PER_DAY = 86_400_000;

export function parseIsoDateUtc(dateStr: string): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
    return null;
  }
  const [y, m, d] = dateStr.trim().split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

export function computeVisitDaysOut(visit: RepairVisit): number {
  if (visit.daysOutOverride !== null && Number.isFinite(visit.daysOutOverride) && visit.daysOutOverride >= 0) {
    return Math.round(visit.daysOutOverride);
  }
  const start = parseIsoDateUtc(visit.dateIn);
  const end = parseIsoDateUtc(visit.dateOut);
  if (!start || !end) {
    return 0;
  }
  const diffDays = Math.round((end.getTime() - start.getTime()) / MS_PER_DAY);
  if (diffDays < 0) {
    return 0;
  }
  return diffDays === 0 ? 1 : diffDays;
}

export function hasInvalidDateOrder(visit: RepairVisit): boolean {
  const start = parseIsoDateUtc(visit.dateIn);
  const end = parseIsoDateUtc(visit.dateOut);
  if (!start || !end) return false;
  return end.getTime() < start.getTime();
}

export function formatShortDate(dateStr: string): string {
  const dt = parseIsoDateUtc(dateStr);
  if (!dt) return "Date missing";
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatNumber(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return val.toLocaleString("en-US");
}

function addMonthsUtc(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const day = date.getUTCDate();
  const target = new Date(Date.UTC(year, month, 1));
  const lastDayOfTargetMonth = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDayOfTargetMonth));
  return target;
}

function calculateMonthsBetween(start: Date, end: Date): number {
  const diffDays = (end.getTime() - start.getTime()) / MS_PER_DAY;
  return Math.round((diffDays / 30.4375) * 10) / 10;
}

export function summarizeDefectGroups(visits: RepairVisit[]): DefectGroupSummary[] {
  const map = new Map<string, RepairVisit[]>();
  for (const visit of visits) {
    const groupKey = visit.defectGroup.trim() || "Ungrouped defect";
    const list = map.get(groupKey) || [];
    list.push(visit);
    map.set(groupKey, list);
  }

  const summaries: DefectGroupSummary[] = [];
  for (const [groupName, groupVisits] of map.entries()) {
    const sorted = [...groupVisits].sort((a, b) => {
      if (!a.dateIn && !b.dateIn) return 0;
      if (!a.dateIn) return 1;
      if (!b.dateIn) return -1;
      return a.dateIn.localeCompare(b.dateIn);
    });

    const validDates = sorted.map((v) => v.dateIn).filter((d) => Boolean(parseIsoDateUtc(d)));
    const validMileages = sorted
      .map((v) => v.mileage)
      .filter((m): m is number => m !== null && Number.isFinite(m) && m >= 0);

    const totalDaysOut = sorted.reduce((acc, v) => acc + computeVisitDaysOut(v), 0);

    summaries.push({
      groupName,
      attemptCount: sorted.length,
      totalDaysOut,
      earliestDate: validDates.length > 0 ? validDates[0] : null,
      earliestMileage: validMileages.length > 0 ? Math.min(...validMileages) : null,
      latestDate: validDates.length > 0 ? validDates[validDates.length - 1] : null,
      visits: sorted,
    });
  }

  summaries.sort((a, b) => {
    if (b.attemptCount !== a.attemptCount) return b.attemptCount - a.attemptCount;
    if (b.totalDaysOut !== a.totalDaysOut) return b.totalDaysOut - a.totalDaysOut;
    return a.groupName.localeCompare(b.groupName);
  });

  return summaries;
}

export function buildTimeline(visits: RepairVisit[]): TimelineEntry[] {
  const sorted = [...visits].sort((a, b) => {
    if (!a.dateIn && !b.dateIn) return 0;
    if (!a.dateIn) return 1;
    if (!b.dateIn) return -1;
    return a.dateIn.localeCompare(b.dateIn);
  });

  let runningTotalDays = 0;
  const groupCounter = new Map<string, number>();

  return sorted.map((visit) => {
    const daysOut = computeVisitDaysOut(visit);
    runningTotalDays += daysOut;
    const key = visit.defectGroup.trim() || "Ungrouped defect";
    const count = (groupCounter.get(key) || 0) + 1;
    groupCounter.set(key, count);

    return {
      visit,
      daysOut,
      runningTotalDays,
      attemptNumberInGroup: count,
    };
  });
}

export function evaluateCase(
  vehicle: VehicleInfo,
  visits: RepairVisit[],
  facts: CaseFacts,
  recalls: NhtsaRecall[]
): EvaluationResult {
  const rule = getStateRule(facts.stateCode);
  const defectGroups = summarizeDefectGroups(visits);
  const primaryDefectGroup = defectGroups.length > 0 ? defectGroups[0] : null;
  const timeline = buildTimeline(visits);
  const totalDaysOut = timeline.length > 0 ? timeline[timeline.length - 1].runningTotalDays : 0;
  const totalVisits = visits.length;
  const maxAttempts = primaryDefectGroup?.attemptCount ?? 0;

  const parsedCurrentMileage =
    facts.currentMileage.trim() !== "" && !Number.isNaN(Number(facts.currentMileage))
      ? Number(facts.currentMileage)
      : null;

  const allValidDates = visits
    .map((v) => v.dateIn)
    .filter((d) => Boolean(parseIsoDateUtc(d)))
    .sort();
  const allValidMileages = visits
    .map((v) => v.mileage)
    .filter((m): m is number => m !== null && Number.isFinite(m) && m >= 0);

  const firstRepairDateStr = primaryDefectGroup?.earliestDate || allValidDates[0] || null;
  const firstRepairMileage =
    primaryDefectGroup?.earliestMileage ??
    (allValidMileages.length > 0 ? Math.min(...allValidMileages) : parsedCurrentMileage);

  const deliveryDt = parseIsoDateUtc(facts.deliveryDate);
  const firstRepairDt = firstRepairDateStr ? parseIsoDateUtc(firstRepairDateStr) : null;

  const monthsFromDelivery =
    deliveryDt && firstRepairDt ? calculateMonthsBetween(deliveryDt, firstRepairDt) : null;

  // STEP 1 OF RULES ENGINE: CHECK STATE WINDOW FIRST
  let windowCheck: WindowCheckResult;
  const hasExplicitWindow = rule.windowMonths !== null || rule.windowMiles !== null;

  if (hasExplicitWindow) {
    const deadlineDate =
      deliveryDt && rule.windowMonths !== null ? addMonthsUtc(deliveryDt, rule.windowMonths) : null;
    const exceededMonths = Boolean(
      deadlineDate && firstRepairDt && firstRepairDt.getTime() > deadlineDate.getTime()
    );
    const exceededMiles = Boolean(
      rule.windowMiles !== null &&
        firstRepairMileage !== null &&
        firstRepairMileage > rule.windowMiles
    );

    if (exceededMonths || exceededMiles) {
      const reasons: string[] = [];
      if (exceededMonths && monthsFromDelivery !== null && rule.windowMonths !== null) {
        reasons.push(
          `first repair started ${monthsFromDelivery} months after delivery (past ${rule.windowMonths} months)`
        );
      }
      if (exceededMiles && firstRepairMileage !== null && rule.windowMiles !== null) {
        reasons.push(
          `first repair mileage was ${formatNumber(firstRepairMileage)} mi (past ${formatNumber(
            rule.windowMiles
          )} mi)`
        );
      }
      windowCheck = {
        hasExplicitWindow: true,
        windowLabel: rule.windowDescription,
        status: "likely_passed",
        summary: `The ${rule.name} window has likely passed: ${reasons.join(" and ")}.`,
        monthsFromDelivery,
        firstRepairMileage,
      };
    } else if (
      (rule.windowMonths !== null && !deliveryDt) &&
      (rule.windowMiles === null || firstRepairMileage === null)
    ) {
      const limitParts = [
        rule.windowMonths !== null ? `${rule.windowMonths} months` : "",
        rule.windowMiles !== null ? `${formatNumber(rule.windowMiles)} miles` : "",
      ].filter(Boolean);
      windowCheck = {
        hasExplicitWindow: true,
        windowLabel: rule.windowDescription,
        status: "needs_info",
        summary: `Delivery date${
          rule.windowMiles !== null ? " and repair mileage are" : " is"
        } missing — confirm the problem started within ${limitParts.join(" / ")}.`,
        monthsFromDelivery,
        firstRepairMileage,
      };
    } else if (facts.underWarranty === "no") {
      windowCheck = {
        hasExplicitWindow: true,
        windowLabel: rule.windowDescription,
        status: "likely_passed",
        summary: `Vehicle is marked outside the manufacturer's warranty period, so the ${rule.name} coverage window has likely passed.`,
        monthsFromDelivery,
        firstRepairMileage,
      };
    } else {
      const details: string[] = [];
      if (monthsFromDelivery !== null && rule.windowMonths !== null) {
        details.push(
          `${Math.max(0, monthsFromDelivery)} months from delivery (limit: ${rule.windowMonths} mo)`
        );
      }
      if (firstRepairMileage !== null && rule.windowMiles !== null) {
        details.push(
          `${formatNumber(firstRepairMileage)} mi at first visit (limit: ${formatNumber(
            rule.windowMiles
          )} mi)`
        );
      }
      windowCheck = {
        hasExplicitWindow: true,
        windowLabel: rule.windowDescription,
        status: "within",
        summary:
          details.length > 0
            ? `Problem started within ${rule.name}'s window: ${details.join(" · ")}.`
            : `Problem falls within ${rule.name}'s coverage window (${rule.windowDescription}).`,
        monthsFromDelivery,
        firstRepairMileage,
      };
    }
  } else {
    // Express warranty period states (e.g., NH, VT) or fallback
    if (facts.underWarranty === "no") {
      windowCheck = {
        hasExplicitWindow: false,
        windowLabel: rule.windowDescription,
        status: "likely_passed",
        summary: `The warranty window has likely passed — the vehicle is marked as outside the manufacturer's warranty period.`,
        monthsFromDelivery,
        firstRepairMileage,
      };
    } else if (facts.underWarranty === "not_sure") {
      windowCheck = {
        hasExplicitWindow: false,
        windowLabel: rule.windowDescription,
        status: "warranty_unconfirmed",
        summary:
          "Warranty status is marked 'Not sure' — verify that the documented repairs fell within the manufacturer's warranty period.",
        monthsFromDelivery,
        firstRepairMileage,
      };
    } else {
      windowCheck = {
        hasExplicitWindow: false,
        windowLabel: rule.windowDescription,
        status: "within",
        summary: `Vehicle is reported within the manufacturer's express warranty period (${rule.name}).`,
        monthsFromDelivery,
        firstRepairMileage,
      };
    }
  }

  // STEP 2: EVALUATE THRESHOLDS
  const attemptsMet = maxAttempts >= rule.attemptsThreshold;
  const daysMet = totalDaysOut >= rule.daysOutThreshold;
  const daysUnitLabel = rule.daysUnit === "business" ? "business days" : "days";

  let safetyMet = false;
  let safetyShortBy: number | null = null;
  let safetyResolvedNote: string | null = null;

  if (facts.isSafetyProblem && rule.safetyAttemptsThreshold !== null) {
    if (rule.safetyRequiresFailedAttempt) {
      if (maxAttempts >= rule.safetyAttemptsThreshold && facts.stillHappening) {
        safetyMet = true;
        safetyShortBy = 0;
      } else if (maxAttempts >= rule.safetyAttemptsThreshold && !facts.stillHappening) {
        safetyMet = false;
        safetyShortBy = null;
        safetyResolvedNote = `${rule.name}'s 1-attempt safety rule applies to a failed repair attempt. Because the problem is marked as not still happening, this safety threshold is not met.`;
      } else {
        safetyMet = false;
        safetyShortBy = rule.safetyAttemptsThreshold - maxAttempts;
      }
    } else {
      if (maxAttempts >= rule.safetyAttemptsThreshold) {
        safetyMet = true;
        safetyShortBy = 0;
      } else {
        safetyMet = false;
        safetyShortBy = rule.safetyAttemptsThreshold - maxAttempts;
      }
    }
  }

  const attemptsShortBy = Math.max(0, rule.attemptsThreshold - maxAttempts);
  const daysShortBy = Math.max(0, rule.daysOutThreshold - totalDaysOut);

  const metrics: RuleMetricRow[] = [
    {
      label: "Same-defect repair attempts",
      actualText: primaryDefectGroup
        ? `${maxAttempts} (${primaryDefectGroup.groupName})`
        : `${maxAttempts}`,
      thresholdText: `${rule.attemptsThreshold} or more`,
      met: attemptsMet,
      gapText: attemptsMet
        ? "Threshold reached"
        : `${attemptsShortBy} ${attemptsShortBy === 1 ? "attempt" : "attempts"} short`,
    },
    {
      label:
        rule.daysUnit === "business"
          ? "Cumulative days out (business-day rule)"
          : "Cumulative days out of service",
      actualText: `${totalDaysOut} ${totalDaysOut === 1 ? "day" : "days"}`,
      thresholdText: `${rule.daysOutThreshold} or more ${daysUnitLabel}`,
      met: daysMet,
      gapText: daysMet
        ? "Threshold reached"
        : `${daysShortBy} ${daysShortBy === 1 ? "day" : "days"} short`,
    },
  ];

  if (rule.safetyAttemptsThreshold !== null && rule.safetyLabel) {
    let safetyActualText = "Marked non-safety";
    let safetyGapText = "Not applicable";

    if (facts.isSafetyProblem) {
      if (rule.safetyRequiresFailedAttempt) {
        safetyActualText = `${maxAttempts} ${maxAttempts === 1 ? "attempt" : "attempts"} · ${
          facts.stillHappening ? "still happening" : "resolved"
        }`;
        safetyGapText = safetyMet
          ? "Threshold reached"
          : maxAttempts >= 1 && !facts.stillHappening
          ? "Resolved (not a failed attempt)"
          : "1 failed attempt needed";
      } else {
        safetyActualText = `${maxAttempts} ${maxAttempts === 1 ? "attempt" : "attempts"}`;
        safetyGapText = safetyMet
          ? "Threshold reached"
          : `${safetyShortBy ?? rule.safetyAttemptsThreshold} ${
              safetyShortBy === 1 ? "attempt" : "attempts"
            } short`;
      }
    }

    metrics.push({
      label: "Serious safety defect rule",
      actualText: safetyActualText,
      thresholdText: rule.safetyLabel,
      met: safetyMet,
      gapText: safetyGapText,
    });
  }

  // STEP 3: DETERMINE OUTCOME
  const ruleContextLabel = rule.isGeneralRule
    ? `the general rule for ${rule.name}`
    : `${rule.name}'s lemon law pattern`;

  const windowLimitParts = [
    rule.windowMonths !== null ? `${rule.windowMonths} months` : "",
    rule.windowMiles !== null ? `${formatNumber(rule.windowMiles)} miles` : "",
  ].filter(Boolean);

  const windowPhrase =
    windowLimitParts.length > 0
      ? `within ${windowLimitParts.join(" / ")}`
      : "within the express warranty period";

  let outcomeType: TriageOutcomeType;
  let headline: string;
  let explanation: string;

  if (windowCheck.status === "likely_passed") {
    outcomeType = "does_not_meet";
    headline = "Does not meet the pattern yet";
    const anyNumberMet = attemptsMet || daysMet || safetyMet;
    if (anyNumberMet) {
      explanation = `${windowCheck.summary} Even though repair counts reached ${maxAttempts} ${
        maxAttempts === 1 ? "attempt" : "attempts"
      } / ${totalDaysOut} days out of service, the ${rule.name} window has likely passed — verify exact delivery/first-symptom dates or warranty exceptions before escalating.`;
    } else {
      explanation = `${windowCheck.summary} Repair counts (${maxAttempts} ${
        maxAttempts === 1 ? "attempt" : "attempts"
      } for one defect, ${totalDaysOut} days out of service) also have not reached ${ruleContextLabel} thresholds.`;
    }
  } else if (safetyMet || attemptsMet || daysMet) {
    outcomeType = "meets_pattern";
    headline = "Meets the pattern — escalate for review";

    if (safetyMet && rule.safetyLabel) {
      const defectDesc = primaryDefectGroup ? ` (${primaryDefectGroup.groupName})` : "";
      explanation = `${maxAttempts} ${
        rule.safetyRequiresFailedAttempt ? "failed " : ""
      }repair ${maxAttempts === 1 ? "attempt" : "attempts"} for a serious safety defect${defectDesc} under ${ruleContextLabel}, ${windowPhrase}.`;
    } else if (attemptsMet && daysMet) {
      const defectDesc = primaryDefectGroup ? ` (${primaryDefectGroup.groupName})` : "";
      explanation = `${maxAttempts} repair attempts for the same defect${defectDesc} and ${totalDaysOut} cumulative days out of service under ${ruleContextLabel}, ${windowPhrase}.`;
    } else if (attemptsMet) {
      const defectDesc = primaryDefectGroup ? ` (${primaryDefectGroup.groupName})` : "";
      explanation = `${maxAttempts} repair attempts for the same defect${defectDesc} under ${ruleContextLabel}, ${windowPhrase}.`;
    } else {
      explanation = `${totalDaysOut} cumulative days out of service under ${ruleContextLabel} (${rule.daysOutThreshold} ${daysUnitLabel} threshold), ${windowPhrase}.`;
    }
  } else {
    const closeBySafety = safetyShortBy === 1;
    const closeByAttempts = attemptsShortBy === 1;
    const closeByDays = daysShortBy >= 1 && daysShortBy <= 5;

    if (closeBySafety || closeByAttempts || closeByDays) {
      outcomeType = "close";
      if (closeBySafety) {
        headline = "Close — 1 safety attempt short";
        explanation = `Needs 1 more repair attempt for the same safety defect${
          primaryDefectGroup ? ` (${primaryDefectGroup.groupName})` : ""
        } to reach ${rule.name}'s ${rule.safetyAttemptsThreshold}-attempt safety pattern${
          closeByDays
            ? `, or ${daysShortBy} more ${daysShortBy === 1 ? "day" : "days"} out of service`
            : ""
        }.`;
      } else if (closeByAttempts && closeByDays) {
        headline = "Close — 1 attempt short";
        explanation = `Needs 1 more repair attempt for the same defect${
          primaryDefectGroup ? ` (${primaryDefectGroup.groupName})` : ""
        } (currently ${maxAttempts} of ${rule.attemptsThreshold}), or ${daysShortBy} more ${
          daysShortBy === 1 ? "day" : "days"
        } out of service (currently ${totalDaysOut} of ${rule.daysOutThreshold} ${daysUnitLabel}) under ${ruleContextLabel}.`;
      } else if (closeByAttempts) {
        headline = "Close — 1 attempt short";
        explanation = `Needs 1 more repair attempt for the same defect${
          primaryDefectGroup ? ` (${primaryDefectGroup.groupName})` : ""
        } (currently ${maxAttempts} of ${rule.attemptsThreshold}) to meet ${ruleContextLabel}.`;
      } else {
        headline = `Close — ${daysShortBy} ${daysShortBy === 1 ? "day" : "days"} short`;
        explanation = `Needs ${daysShortBy} more cumulative ${
          daysShortBy === 1 ? "day" : "days"
        } out of service (currently ${totalDaysOut} of ${rule.daysOutThreshold} ${daysUnitLabel}) to meet ${ruleContextLabel}.`;
      }
    } else {
      outcomeType = "does_not_meet";
      headline = "Does not meet the pattern yet";
      const neededParts: string[] = [];
      neededParts.push(
        `${attemptsShortBy} more ${attemptsShortBy === 1 ? "attempt" : "attempts"} for the same defect (to reach ${rule.attemptsThreshold})`
      );
      neededParts.push(
        `${daysShortBy} more cumulative ${daysShortBy === 1 ? "day" : "days"} out of service (to reach ${rule.daysOutThreshold} ${daysUnitLabel})`
      );
      if (facts.isSafetyProblem && safetyShortBy !== null && safetyShortBy > 0) {
        neededParts.unshift(
          `${safetyShortBy} more ${safetyShortBy === 1 ? "attempt" : "attempts"} for the safety defect (to reach ${rule.safetyAttemptsThreshold})`
        );
      }
      explanation = `Under ${ruleContextLabel}, the case would need ${neededParts.join(" or ")} to meet the pattern.`;
    }
  }

  // Advisories for FSC context
  const advisories: string[] = [];
  if (rule.statuteNote) {
    advisories.push(rule.statuteNote);
  }
  if (rule.daysUnit === "business") {
    advisories.push(
      `${rule.name}'s out-of-service threshold is counted in business days (${rule.daysOutThreshold} business days). Calendar days from repair orders are shown — exclude weekends/holidays if the total is close.`
    );
  }
  if (safetyResolvedNote) {
    advisories.push(safetyResolvedNote);
  }
  if (facts.acquisitionType === "used") {
    advisories.push(
      "Vehicle is marked Used — coverage for used vehicles varies by state; confirm eligibility during legal/manufacturer review."
    );
  }
  if (!facts.stillHappening && outcomeType === "meets_pattern" && attemptsMet && !daysMet) {
    advisories.push(
      "The issue is marked as no longer happening now. Some state processes consider whether the defect remains unresolved."
    );
  }
  if (windowCheck.status === "warranty_unconfirmed" || windowCheck.status === "needs_info") {
    advisories.push(windowCheck.summary);
  }
  const uncertainVisitsCount = visits.filter(
    (v) => v.dateInUncertain || v.dateOutUncertain || v.mileageUncertain
  ).length;
  if (uncertainVisitsCount > 0) {
    advisories.push(
      `${uncertainVisitsCount} ${
        uncertainVisitsCount === 1 ? "visit still has" : "visits still have"
      } flagged dates or mileages from Step 2. Double-check those entries before sharing the summary.`
    );
  }

  const ruleSourceLabel = rule.isGeneralRule
    ? `General Rule`
    : `${rule.name} Lemon Law`;

  const plainTextSummary = buildPlainTextSummary({
    vehicle,
    facts,
    stateName: rule.name,
    ruleSourceLabel,
    statuteNote: rule.statuteNote,
    windowCheck,
    defectGroups,
    totalDaysOut,
    timeline,
    recalls,
    headline,
    explanation,
  });

  return {
    outcomeType,
    headline,
    explanation,
    stateName: rule.name,
    stateCode: rule.code,
    isGeneralRule: rule.isGeneralRule,
    ruleSourceLabel,
    daysUnit: rule.daysUnit,
    statuteNote: rule.statuteNote,
    windowCheck,
    metrics,
    defectGroups,
    primaryDefectGroup,
    totalDaysOut,
    totalVisits,
    timeline,
    advisories,
    plainTextSummary,
  };
}

function buildPlainTextSummary(params: {
  vehicle: VehicleInfo;
  facts: CaseFacts;
  stateName: string;
  ruleSourceLabel: string;
  statuteNote: string;
  windowCheck: WindowCheckResult;
  defectGroups: DefectGroupSummary[];
  totalDaysOut: number;
  timeline: TimelineEntry[];
  recalls: NhtsaRecall[];
  headline: string;
  explanation: string;
}): string {
  const {
    vehicle,
    facts,
    stateName,
    ruleSourceLabel,
    statuteNote,
    windowCheck,
    defectGroups,
    totalDaysOut,
    timeline,
    recalls,
    headline,
    explanation,
  } = params;

  const vehicleTitle = [vehicle.year, vehicle.make, vehicle.model, vehicle.trim]
    .filter(Boolean)
    .join(" ");

  const warrantyLabel =
    facts.underWarranty === "yes"
      ? "Yes"
      : facts.underWarranty === "no"
      ? "No"
      : "Not sure";

  const lines: string[] = [
    "LEMON CHECK — INTERNAL TRIAGE SUMMARY",
    "Internal triage only — not a legal determination.",
    "------------------------------------------------------------",
    `Result:        ${headline}`,
    `Summary:       ${explanation}`,
    "",
    "VEHICLE",
    `VIN:           ${vehicle.vin || "Not entered"}`,
    `Vehicle:       ${vehicleTitle || "Not entered"}`,
    `Acquisition:   ${facts.acquisitionType.charAt(0).toUpperCase() + facts.acquisitionType.slice(1)}`,
    `Delivery Date: ${facts.deliveryDate ? formatShortDate(facts.deliveryDate) : "Not provided"}`,
    `Current Miles: ${facts.currentMileage ? `${formatNumber(Number(facts.currentMileage))} mi` : "Not provided"}`,
    "",
    "STATE LEMON LAW & WINDOW",
    `State:         ${stateName} (${facts.stateCode})`,
    `Rule Applied:  ${ruleSourceLabel}`,
    `Statute Note:  ${statuteNote}`,
    `Window:        ${windowCheck.windowLabel}`,
    `Window Check:  ${windowCheck.summary}`,
    `Safety Issue:  ${facts.isSafetyProblem ? "Yes" : "No"}`,
    `Still Active:  ${facts.stillHappening ? "Yes" : "No"}`,
    `Under Warranty:${" " + warrantyLabel}`,
    "",
    "ATTEMPTS PER DEFECT",
  ];

  if (defectGroups.length === 0) {
    lines.push("  No repair visits recorded.");
  } else {
    for (const g of defectGroups) {
      lines.push(
        `  - ${g.groupName}: ${g.attemptCount} ${
          g.attemptCount === 1 ? "attempt" : "attempts"
        } (${g.totalDaysOut} ${g.totalDaysOut === 1 ? "day" : "days"} out)`
      );
    }
  }

  lines.push("");
  lines.push(`TOTAL DAYS OUT OF SERVICE: ${totalDaysOut} ${totalDaysOut === 1 ? "day" : "days"}`);
  lines.push("");
  lines.push("VISIT TIMELINE");

  if (timeline.length === 0) {
    lines.push("  No visits recorded.");
  } else {
    timeline.forEach((entry, idx) => {
      const v = entry.visit;
      const inStr = v.dateIn || "Date missing";
      const outStr = v.dateOut || "Date missing";
      const miStr = v.mileage !== null ? `${formatNumber(v.mileage)} mi` : "Mileage missing";
      const roPart = v.roNumber ? ` [RO #${v.roNumber}]` : "";
      lines.push(
        `  ${idx + 1}. ${inStr} to ${outStr} | ${miStr} | ${v.defectGroup || "Ungrouped"} | ${
          entry.daysOut
        }d out (Running total: ${entry.runningTotalDays}d)${roPart}`
      );
    });
  }

  if (recalls.length > 0) {
    lines.push("");
    lines.push(`OPEN NHTSA RECALLS (${recalls.length})`);
    lines.push("  Note: A recall alone does not make a car a lemon.");
    for (const r of recalls) {
      lines.push(`  - ${r.campaignNumber}: ${r.component}`);
    }
  }

  lines.push("------------------------------------------------------------");
  lines.push("Internal triage only — not a legal determination.");
  return lines.join("\n");
}
