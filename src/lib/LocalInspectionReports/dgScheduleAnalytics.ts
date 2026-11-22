// @/lib/LocalInspectionReports/dgScheduleAnalytics.ts
import type {
  RankDistributionItem,
  CountryDistributionItem,
} from "@/components/LocalInspectionReports/DG/DGScheduleAnalyticsPanel";

export interface OfficerRankSource {
  id: string;
  rank?: string | null;
  division?: string | null;
  role?: string | null;
}

export interface FacilityCountrySource {
  facilityCountry?: string | null;
  facilityAddress?: string | null;
  foreignCompanyAddress?: string | null;
  localCompanyAddress?: string | null;
  appDetails?: unknown;
}

const KNOWN_COUNTRIES = [
  "China",
  "India",
  "Australia",
  "Germany",
  "France",
  "Italy",
  "Spain",
  "Netherlands",
  "Belgium",
  "Switzerland",
  "United Kingdom",
  "United States",
  "Canada",
  "Brazil",
  "Argentina",
  "Mexico",
  "South Korea",
  "Japan",
  "Vietnam",
  "Indonesia",
  "Thailand",
  "Malaysia",
  "Bangladesh",
  "Turkey",
  "Egypt",
  "South Africa",
  "Kenya",
  "Nigeria",
];

function toTitleCase(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function normalizeOfficerRank(rawRank?: string | null): string {
  const cleaned = (rawRank || "").trim();
  if (!cleaned) return "ACRO";

  const upper = cleaned.toUpperCase();
  if (
    upper === "DD" ||
    upper === "DEPUTY DIRECTOR" ||
    upper === "DIV. DEPUTY DIRECTOR" ||
    upper === "DIVISIONAL DEPUTY DIRECTOR"
  ) {
    return "DD";
  }
  if (upper === "AD" || upper === "ASSISTANT DIRECTOR") {
    return "AD";
  }
  if (upper === "ACRO" || upper.startsWith("ACRO")) {
    return "ACRO";
  }
  if (upper === "CRO" || upper.startsWith("CRO")) {
    return "CRO";
  }
  if (upper === "PRO" || upper.startsWith("PRO")) {
    return "PRO";
  }
  return cleaned;
}

export function computeRankDistribution(
  assignedInspectorIds: string[],
  usersById: Map<string, OfficerRankSource>
): RankDistributionItem[] {
  const safeIds = Array.isArray(assignedInspectorIds) ? assignedInspectorIds : [];
  const uniqueIds = Array.from(new Set(safeIds.filter(Boolean)));
  const counts = new Map<string, number>();

  for (const id of uniqueIds) {
    const u = usersById?.get(id);
    const rankLabel = normalizeOfficerRank(u?.rank || u?.division || u?.role);
    counts.set(rankLabel, (counts.get(rankLabel) || 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([rank, count]) => ({ rank, count }))
    .sort((a, b) => b.count - a.count || a.rank.localeCompare(b.rank));
}

export function extractCountryName(row: FacilityCountrySource): string {
  let detailsObj: Record<string, any> = {};
  if (row?.appDetails) {
    if (typeof row.appDetails === "string") {
      try {
        const parsed = JSON.parse(row.appDetails);
        if (parsed && typeof parsed === "object") {
          detailsObj = parsed;
        }
      } catch {
        detailsObj = {};
      }
    } else if (typeof row.appDetails === "object") {
      detailsObj = row.appDetails as Record<string, any>;
    }
  }

  // 1. Primary source: facilities.country (and explicit country keys in details)
  const explicitCountry =
    row?.facilityCountry ||
    detailsObj?.country ||
    detailsObj?.facilityCountry ||
    detailsObj?.factoryCountry;

  if (explicitCountry && String(explicitCountry).trim()) {
    return toTitleCase(String(explicitCountry));
  }

  // 2. Fallback: match a known country name in address/details text
  const searchableText = [
    row?.facilityAddress,
    row?.foreignCompanyAddress,
    row?.localCompanyAddress,
    detailsObj?.address,
    detailsObj?.facilityAddress,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  for (const country of KNOWN_COUNTRIES) {
    if (searchableText.includes(country.toLowerCase())) {
      return country;
    }
  }

  return "Unspecified Country";
}

export function computeCountryDistribution(
  rows: FacilityCountrySource[]
): CountryDistributionItem[] {
  const safeRows = Array.isArray(rows) ? rows : [];
  const counts = new Map<string, number>();

  for (const row of safeRows) {
    const country = extractCountryName(row);
    counts.set(country, (counts.get(country) || 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([country, facilityCount]) => ({ country, facilityCount }))
    .sort(
      (a, b) =>
        b.facilityCount - a.facilityCount || a.country.localeCompare(b.country)
    );
}