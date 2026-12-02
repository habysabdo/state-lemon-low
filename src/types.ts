export type WizardStep = 1 | 2 | 3 | 4;
export type AppView = "triage" | "fsc_hub";

export interface VehicleInfo {
  vin: string;
  year: string;
  make: string;
  model: string;
  trim: string;
  bodyClass?: string;
  driveType?: string;
  engineInfo?: string;
  decodedFromNhtsa: boolean;
  manualOverride: boolean;
}

export interface NhtsaRecall {
  campaignNumber: string;
  component: string;
  summary: string;
  consequence: string;
  remedy: string;
  reportReceivedDate: string;
  manufacturer?: string;
}

export interface RepairVisit {
  id: string;
  roNumber: string;
  dateIn: string;
  dateOut: string;
  daysOutOverride: number | null;
  mileage: number | null;
  customerComplaint: string;
  techFindingsAndCause: string;
  partsReplaced: string;
  defectGroup: string;
  dateInUncertain: boolean;
  dateOutUncertain: boolean;
  mileageUncertain: boolean;
  uncertaintyNote: string;
}

export interface RoExtractionHints {
  detectedStateCode: string;
  detectedDeliveryDate: string;
  safetyIndicatorDetected: boolean;
  safetyIndicatorReason: string;
}

export type AcquisitionType = "new" | "used" | "leased";
export type WarrantyStatus = "yes" | "no" | "not_sure";

export interface CaseFacts {
  stateCode: string;
  deliveryDate: string;
  currentMileage: string;
  acquisitionType: AcquisitionType;
  isSafetyProblem: boolean;
  stillHappening: boolean;
  underWarranty: WarrantyStatus;
}

export interface DefectGroupSummary {
  groupName: string;
  attemptCount: number;
  totalDaysOut: number;
  earliestDate: string | null;
  earliestMileage: number | null;
  latestDate: string | null;
  visits: RepairVisit[];
}

export interface TimelineEntry {
  visit: RepairVisit;
  daysOut: number;
  runningTotalDays: number;
  attemptNumberInGroup: number;
}

export type TriageOutcomeType = "meets_pattern" | "close" | "does_not_meet";

export interface WindowCheckResult {
  hasExplicitWindow: boolean;
  windowLabel: string;
  status: "within" | "likely_passed" | "needs_info" | "warranty_unconfirmed";
  summary: string;
  monthsFromDelivery: number | null;
  firstRepairMileage: number | null;
}

export interface RuleMetricRow {
  label: string;
  actualText: string;
  thresholdText: string;
  met: boolean;
  gapText: string;
}

export interface EvaluationResult {
  outcomeType: TriageOutcomeType;
  headline: string;
  explanation: string;
  stateName: string;
  stateCode: string;
  isGeneralRule: boolean;
  ruleSourceLabel: string;
  daysUnit: "calendar" | "business";
  statuteNote: string;
  windowCheck: WindowCheckResult;
  metrics: RuleMetricRow[];
  defectGroups: DefectGroupSummary[];
  primaryDefectGroup: DefectGroupSummary | null;
  totalDaysOut: number;
  totalVisits: number;
  timeline: TimelineEntry[];
  advisories: string[];
  plainTextSummary: string;
}

export interface FscHubRecord {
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

export interface FscHubSummary {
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

export interface FscHubSearchResponse {
  summary: FscHubSummary;
  totalMatched: number;
  page: number;
  pageSize: number;
  totalPages: number;
  records: FscHubRecord[];
}
