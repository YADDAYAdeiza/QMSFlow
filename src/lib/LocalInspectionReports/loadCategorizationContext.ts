import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  applications,
  companies,
  facilities,
  inspectionObservationsAnalytics,
  localInspectionReports,
  riskAssessments,
} from "@/db/schema";
import { createClient as createServerSupabase } from "@/utils/supabase/server";

export type EvidenceSource =
  | "DIGITAL_REPORT"
  | "HARDCOPY_REVIEWED"
  | "NONE_PENDING";

export interface ProductLocalContext {
  id: string;
  lineId: string;
  name: string;
  classification: string | null;
  targetSpecies: string | null;
  vmdApproved: boolean;
}

export interface ProductLineLocalContext {
  id: string;
  facilityId: string;
  name: string;
  sterilityLevel: string | null;
  containmentCategory: string | null;
  isDedicatedLine: boolean;
  products: ProductLocalContext[];
}

export interface CategorizationReportContext {
  reportId: string | null;
  reportDocNumber: string | null;
  reportUrl: string | null;
  storagePath: string | null;
  signedUrl: string | null;
  typeOfInspection: string | null;
  finalRecommendation: string | null;
  capaRequired: boolean;
  criticalCount: number;
  majorCount: number;
  otherCount: number;
  createdAt: string | null;
}

export interface CategorizationInitialContext {
  application: {
    id: number;
    applicationNumber: string;
    type: string | null;
    status: string | null;
    currentPoint: string | null;
    companyId: number | null;
    companyName: string | null;
  } | null;
  facility: {
    id: string;
    name: string;
    address: string | null;
    facilityType: string;
    isCategorized: boolean;
    currentRiskRating: string | null;
    companyId: number | null;
    companyName: string | null;
  } | null;
  productLines: ProductLineLocalContext[];
  latestReport: CategorizationReportContext | null;
  historicalRisk: {
    complexityScore: number | null;
    criticalityScore: number | null;
    criticalDeficiencies: number;
    majorDeficiencies: number;
    otherDeficiencies: number;
  } | null;
  topObservationSystem: {
    qualitySystem: string;
    count: number;
  } | null;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractStoragePath(
  reportUrl: string | null | undefined,
  buckets: string[]
): { bucket: string; path: string } | null {
  if (!reportUrl) return null;
  const trimmed = reportUrl.trim();
  if (!trimmed) return null;

  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    return {
      bucket: buckets[0] || "documents",
      path: trimmed.replace(/^\/+/, ""),
    };
  }

  for (const bucket of buckets) {
    const publicMarker = `/object/public/${bucket}/`;
    const signMarker = `/object/sign/${bucket}/`;

    const publicIdx = trimmed.indexOf(publicMarker);
    if (publicIdx !== -1) {
      return {
        bucket,
        path: decodeURIComponent(
          trimmed.slice(publicIdx + publicMarker.length).split("?")[0]
        ),
      };
    }

    const signIdx = trimmed.indexOf(signMarker);
    if (signIdx !== -1) {
      return {
        bucket,
        path: decodeURIComponent(
          trimmed.slice(signIdx + signMarker.length).split("?")[0]
        ),
      };
    }
  }

  return null;
}

export async function loadCategorizationContext(
  param: string
): Promise<CategorizationInitialContext> {
  const supabase = await createServerSupabase();
  const buckets = [
    process.env.NEXT_PUBLIC_DOCUMENTS_BUCKET || "documents",
    "Documents",
  ];

  let resolvedFacilityId: string | null = null;
  let appRecord: CategorizationInitialContext["application"] = null;

  if (UUID_RE.test(param)) {
    resolvedFacilityId = param;

    const [linkedApp] = await db
      .select({
        id: applications.id,
        applicationNumber: applications.applicationNumber,
        type: applications.type,
        status: applications.status,
        currentPoint: applications.currentPoint,
        companyId: applications.companyId,
        companyName: companies.name,
      })
      .from(applications)
      .leftJoin(companies, eq(applications.companyId, companies.id))
      .where(eq(applications.facilityId, param))
      .orderBy(desc(applications.id))
      .limit(1);

    if (linkedApp) {
      appRecord = linkedApp;
    }
  } else if (/^\d+$/.test(param)) {
    const appId = Number(param);

    const [appRow] = await db
      .select({
        id: applications.id,
        applicationNumber: applications.applicationNumber,
        type: applications.type,
        status: applications.status,
        currentPoint: applications.currentPoint,
        companyId: applications.companyId,
        facilityId: applications.facilityId,
        companyName: companies.name,
      })
      .from(applications)
      .leftJoin(companies, eq(applications.companyId, companies.id))
      .where(eq(applications.id, appId))
      .limit(1);

    if (appRow) {
      resolvedFacilityId = appRow.facilityId ? String(appRow.facilityId) : null;
      appRecord = {
        id: appRow.id,
        applicationNumber: appRow.applicationNumber,
        type: appRow.type,
        status: appRow.status,
        currentPoint: appRow.currentPoint,
        companyId: appRow.companyId,
        companyName: appRow.companyName,
      };
    }
  }

  if (!resolvedFacilityId || !UUID_RE.test(resolvedFacilityId)) {
    return {
      application: appRecord,
      facility: null,
      productLines: [],
      latestReport: null,
      historicalRisk: null,
      topObservationSystem: null,
    };
  }

  const [facRow] = await db
    .select({
      id: facilities.id,
      name: facilities.name,
      address: facilities.address,
      facilityType: facilities.facilityType,
      isCategorized: facilities.isCategorized,
      currentRiskRating: facilities.currentRiskRating,
      companyId: facilities.companyId,
      companyName: companies.name,
    })
    .from(facilities)
    .leftJoin(companies, eq(facilities.companyId, companies.id))
    .where(eq(facilities.id, resolvedFacilityId))
    .limit(1);

  if (!facRow) {
    return {
      application: appRecord,
      facility: null,
      productLines: [],
      latestReport: null,
      historicalRisk: null,
      topObservationSystem: null,
    };
  }

  const { data: linesData, error: linesError } = await supabase
    .from("product_lines_local")
    .select(
      `
      id,
      facility_id,
      name,
      sterility_level,
      containment_category,
      is_dedicated_line,
      products_local (
        id,
        line_id,
        name,
        classification,
        target_species,
        vmd_approved
      )
    `
    )
    .eq("facility_id", facRow.id);

  if (linesError) {
    console.error("loadCategorizationContext product lines error:", linesError.message);
  }

  const productLines: ProductLineLocalContext[] = (linesData ?? []).map(
    (line: any) => ({
      id: String(line.id),
      facilityId: String(line.facility_id),
      name: String(line.name),
      sterilityLevel: line.sterility_level ?? null,
      containmentCategory: line.containment_category ?? null,
      isDedicatedLine: Boolean(line.is_dedicated_line),
      products: (line.products_local ?? []).map((p: any) => ({
        id: String(p.id),
        lineId: String(p.line_id),
        name: String(p.name),
        classification: p.classification ?? null,
        targetSpecies: p.target_species ?? null,
        vmdApproved: Boolean(p.vmd_approved),
      })),
    })
  );

  const [latestRisk] = await db
    .select()
    .from(riskAssessments)
    .where(eq(riskAssessments.facilityId, facRow.id))
    .orderBy(desc(riskAssessments.updatedAt))
    .limit(1);

  const observations = await db
    .select({
      qualitySystem: inspectionObservationsAnalytics.qualitySystem,
      severity: inspectionObservationsAnalytics.severity,
    })
    .from(inspectionObservationsAnalytics)
    .where(eq(inspectionObservationsAnalytics.facilityId, facRow.id));

  const systemCounts = new Map<string, number>();
  for (const obs of observations) {
    const sev = (obs.severity || "").toUpperCase();
    if (sev === "CRITICAL" || sev === "MAJOR") {
      systemCounts.set(
        obs.qualitySystem,
        (systemCounts.get(obs.qualitySystem) || 0) + 1
      );
    }
  }
  const topEntry = Array.from(systemCounts.entries()).sort(
    (a, b) => b[1] - a[1]
  )[0];

  const [reportRow] = await db
    .select({
      id: localInspectionReports.id,
      reportDocNumber: localInspectionReports.reportDocNumber,
      reportUrl: localInspectionReports.reportUrl,
      typeOfInspection: localInspectionReports.typeOfInspection,
      finalRecommendation: localInspectionReports.finalRecommendation,
      capaRequired: localInspectionReports.capaRequired,
      criticalCount: localInspectionReports.criticalCount,
      majorCount: localInspectionReports.majorCount,
      otherCount: localInspectionReports.otherCount,
      createdAt: localInspectionReports.createdAt,
    })
    .from(localInspectionReports)
    .where(eq(localInspectionReports.facilityId, facRow.id))
    .orderBy(desc(localInspectionReports.createdAt))
    .limit(1);

  let signedUrl: string | null = null;
  let storagePath: string | null = null;

  if (reportRow?.reportUrl) {
    const parsed = extractStoragePath(reportRow.reportUrl, buckets);
    if (parsed) {
      storagePath = parsed.path;
      const { data: signed } = await supabase.storage
        .from(parsed.bucket)
        .createSignedUrl(parsed.path, 60 * 30);
      signedUrl = signed?.signedUrl || null;
    } else if (/^https?:\/\//i.test(reportRow.reportUrl)) {
      signedUrl = reportRow.reportUrl;
    }
  }

  return {
    application: appRecord,
    facility: {
      id: facRow.id,
      name: facRow.name,
      address: facRow.address,
      facilityType: facRow.facilityType,
      isCategorized: Boolean(facRow.isCategorized),
      currentRiskRating: facRow.currentRiskRating,
      companyId: facRow.companyId,
      companyName: facRow.companyName,
    },
    productLines,
    latestReport: reportRow
      ? {
          reportId: String(reportRow.id),
          reportDocNumber: reportRow.reportDocNumber ?? null,
          reportUrl: reportRow.reportUrl ?? null,
          storagePath,
          signedUrl,
          typeOfInspection: reportRow.typeOfInspection ?? null,
          finalRecommendation: reportRow.finalRecommendation ?? null,
          capaRequired: Boolean(reportRow.capaRequired),
          criticalCount: Number(reportRow.criticalCount ?? 0),
          majorCount: Number(reportRow.majorCount ?? 0),
          otherCount: Number(reportRow.otherCount ?? 0),
          createdAt: reportRow.createdAt
            ? new Date(reportRow.createdAt).toISOString()
            : null,
        }
      : null,
    historicalRisk: latestRisk
      ? {
          complexityScore: (latestRisk as any).complexityScore ?? null,
          criticalityScore: (latestRisk as any).criticalityScore ?? null,
          criticalDeficiencies: Number(
            (latestRisk as any).criticalDeficiencies ?? 0
          ),
          majorDeficiencies: Number((latestRisk as any).majorDeficiencies ?? 0),
          otherDeficiencies: Number((latestRisk as any).otherDeficiencies ?? 0),
        }
      : null,
    topObservationSystem: topEntry
      ? { qualitySystem: topEntry[0], count: topEntry[1] }
      : null,
  };
}