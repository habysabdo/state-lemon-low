import type { NhtsaRecall, VehicleInfo } from "../types";

export interface VinValidationResult {
  valid: boolean;
  normalized: string;
  error: string | null;
}

export function normalizeVin(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 17);
}

export function validateVin(raw: string): VinValidationResult {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (!cleaned) {
    return { valid: false, normalized: "", error: "Enter a 17-character VIN." };
  }

  const forbidden = cleaned.match(/[IOQ]/g);
  if (forbidden && forbidden.length > 0) {
    const uniqueForbidden = Array.from(new Set(forbidden)).join(", ");
    return {
      valid: false,
      normalized: cleaned,
      error: `VINs cannot contain the letters I, O, or Q (found: ${uniqueForbidden}).`,
    };
  }

  if (/[^A-HJ-NPR-Z0-9]/.test(cleaned)) {
    return {
      valid: false,
      normalized: cleaned,
      error: "VIN can only contain letters (A–Z, excluding I, O, Q) and digits (0–9).",
    };
  }

  if (cleaned.length !== 17) {
    return {
      valid: false,
      normalized: cleaned,
      error: `VIN must be exactly 17 characters (currently ${cleaned.length}).`,
    };
  }

  return { valid: true, normalized: cleaned, error: null };
}

interface NhtsaDecodeResultItem {
  Variable: string;
  Value: string | null;
}

interface NhtsaDecodeResponse {
  Results?: NhtsaDecodeResultItem[];
}

function extractValue(results: NhtsaDecodeResultItem[], variableName: string): string {
  const item = results.find((r) => r.Variable === variableName);
  const val = (item?.Value || "").trim();
  if (!val || val.toLowerCase() === "not applicable" || val === "null") {
    return "";
  }
  return val;
}

export async function decodeVinFromNhtsa(vin: string): Promise<{
  vehicle: VehicleInfo;
  decodeWarning: string | null;
}> {
  const normalized = vin.trim().toUpperCase();
  const directUrl = `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVin/${encodeURIComponent(normalized)}?format=json`;

  let data: NhtsaDecodeResponse | null = null;

  try {
    const res = await fetch(directUrl);
    if (res.ok) {
      data = (await res.json()) as NhtsaDecodeResponse;
    }
  } catch {
    // Fallback to stateless proxy if browser blocks cross-origin fetch
  }

  if (!data) {
    try {
      const proxyRes = await fetch(`/api/nhtsa/decode/${encodeURIComponent(normalized)}`);
      if (proxyRes.ok) {
        data = (await proxyRes.json()) as NhtsaDecodeResponse;
      }
    } catch {
      // Handled below via manual entry fallback
    }
  }

  if (!data || !Array.isArray(data.Results) || data.Results.length === 0) {
    return {
      vehicle: {
        vin: normalized,
        year: "",
        make: "",
        model: "",
        trim: "",
        decodedFromNhtsa: false,
        manualOverride: true,
      },
      decodeWarning:
        "NHTSA VIN decoder returned no data. Enter Year, Make, Model, and Trim manually below to continue.",
    };
  }

  const results = data.Results;
  const year = extractValue(results, "Model Year");
  const make = extractValue(results, "Make");
  const model = extractValue(results, "Model");
  const trim = extractValue(results, "Trim") || extractValue(results, "Series");
  const bodyClass = extractValue(results, "Body Class");
  const driveType = extractValue(results, "Drive Type");
  const displacement = extractValue(results, "Displacement (L)");
  const cylinders = extractValue(results, "Engine Number of Cylinders");
  const fuelType = extractValue(results, "Fuel Type - Primary");

  const engineParts = [
    displacement ? `${Number(displacement).toFixed(1)}L` : "",
    cylinders ? `${cylinders}-cyl` : "",
    fuelType || "",
  ].filter(Boolean);

  const hasCoreFields = Boolean(year && make && model);

  return {
    vehicle: {
      vin: normalized,
      year,
      make,
      model,
      trim,
      bodyClass: bodyClass || undefined,
      driveType: driveType || undefined,
      engineInfo: engineParts.length > 0 ? engineParts.join(" ") : undefined,
      decodedFromNhtsa: hasCoreFields,
      manualOverride: !hasCoreFields,
    },
    decodeWarning: hasCoreFields
      ? null
      : "NHTSA did not return a complete Year, Make, and Model for this VIN. Fill in any missing fields manually below.",
  };
}

interface RawNhtsaRecall {
  NHTSACampaignNumber?: string;
  Component?: string;
  Summary?: string;
  Consequence?: string;
  Remedy?: string;
  ReportReceivedDate?: string;
  Manufacturer?: string;
}

interface RawNhtsaRecallsResponse {
  Count?: number;
  results?: RawNhtsaRecall[];
  Results?: RawNhtsaRecall[];
}

export async function fetchNhtsaRecalls(
  year: string,
  make: string,
  model: string
): Promise<{ recalls: NhtsaRecall[]; error: string | null }> {
  const cleanYear = year.trim();
  const cleanMake = make.trim();
  const cleanModel = model.trim();

  if (!cleanYear || !cleanMake || !cleanModel) {
    return { recalls: [], error: null };
  }

  const directUrl = `https://api.nhtsa.gov/recalls/recallsByVehicle?make=${encodeURIComponent(
    cleanMake
  )}&model=${encodeURIComponent(cleanModel)}&modelYear=${encodeURIComponent(cleanYear)}`;

  let data: RawNhtsaRecallsResponse | null = null;

  try {
    const res = await fetch(directUrl);
    if (res.ok) {
      data = (await res.json()) as RawNhtsaRecallsResponse;
    } else if (res.status === 400 || res.status === 404) {
      return { recalls: [], error: null };
    }
  } catch {
    // Fallback to stateless proxy if CORS blocks api.nhtsa.gov
  }

  if (!data) {
    try {
      const proxyRes = await fetch(
        `/api/nhtsa/recalls?make=${encodeURIComponent(cleanMake)}&model=${encodeURIComponent(
          cleanModel
        )}&modelYear=${encodeURIComponent(cleanYear)}`
      );
      if (proxyRes.ok) {
        data = (await proxyRes.json()) as RawNhtsaRecallsResponse;
      } else if (proxyRes.status === 400 || proxyRes.status === 404) {
        return { recalls: [], error: null };
      }
    } catch {
      return {
        recalls: [],
        error: "Could not reach the NHTSA recalls API right now. You can continue triage and retry recalls anytime.",
      };
    }
  }

  const rawList = data?.results || data?.Results || [];
  const recalls: NhtsaRecall[] = rawList.map((r, index) => ({
    campaignNumber: (r.NHTSACampaignNumber || `RECALL-${index + 1}`).trim(),
    component: (r.Component || "Unspecified component").trim(),
    summary: (r.Summary || "No summary provided by NHTSA.").trim(),
    consequence: (r.Consequence || "").trim(),
    remedy: (r.Remedy || "").trim(),
    reportReceivedDate: (r.ReportReceivedDate || "").trim(),
    manufacturer: r.Manufacturer?.trim(),
  }));

  return { recalls, error: null };
}
