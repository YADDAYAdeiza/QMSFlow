"use client";

import React, { useEffect, useMemo, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Award,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  History,
  Layers,
  Loader2,
  Package,
  RotateCcw,
  Save,
  ShieldAlert,
  Upload,
  UserCheck,
} from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import {
  uploadRoutineReportFile,
  getStoragePublicUrl,
  DOCUMENTS_BUCKET,
} from "@/lib/utils/supabaseUpload";
import type {
  CategorizationInitialContext,
  EvidenceSource,
} from "@/lib/LocalInspectionReports/loadCategorizationContext";
import {
  computeNextInspectionSchedule,
  getInspectionFrequencyLabel,
  type AssessmentMode,
  type RiskRating,
} from "@/lib/LocalInspectionReports/riskScheduleMath";

interface ProductLocal {
  id: string;
  line_id: string;
  name: string;
  classification: string;
  target_species: string;
  vmd_approved: boolean;
}

interface ProductLineLocal {
  id: string;
  facility_id: string;
  name: string;
  sterility_level: string;
  containment_category: string;
  is_dedicated_line: boolean;
  products: ProductLocal[];
}

interface FacilityData {
  id: string;
  name: string;
  facility_type: string;
  address: string;
  is_categorized: boolean;
  product_lines: ProductLineLocal[];
}

interface TimelineTrailEntry {
  id: number | string;
  point: string;
  action?: string;
  remarks?: string;
  startTime?: string;
  endTime?: string | null;
}

type IntrinsicLevel = "Low" | "Medium" | "High";
type ComplianceLevel = "Low" | "Medium" | "High";

interface CategorizeClientProps {
  initialContext?: CategorizationInitialContext & {
    isRework?: boolean;
    latestReworkRemarks?: string | null;
    timelineHistory?: TimelineTrailEntry[];
  };
}

function mapInitialLines(
  ctx?: CategorizationInitialContext
): ProductLineLocal[] {
  if (!ctx?.productLines?.length) return [];
  return ctx.productLines.map((line) => ({
    id: line.id,
    facility_id: line.facilityId,
    name: line.name,
    sterility_level: line.sterilityLevel || "Non-Sterile",
    containment_category: line.containmentCategory || "Standard",
    is_dedicated_line: Boolean(line.isDedicatedLine),
    products: (line.products || []).map((p) => ({
      id: p.id,
      line_id: p.lineId,
      name: p.name,
      classification: p.classification || "",
      target_species: p.targetSpecies || "",
      vmd_approved: Boolean(p.vmdApproved),
    })),
  }));
}

function SpringProductsDrawer({ products }: { products: ProductLocal[] }) {
  const [open, setOpen] = useState(false);
  const [bounceKey, setBounceKey] = useState(0);

  const handleToggle = () => {
    setOpen((prev) => !prev);
    setBounceKey((k) => k + 1);
  };

  return (
    <div className="pt-2 border-t border-slate-200">
      <style>{`
        @keyframes springPop {
          0% { transform: scale(0.94); }
          45% { transform: scale(1.04); }
          75% { transform: scale(0.98); }
          100% { transform: scale(1); }
        }
      `}</style>

      <button
        key={bounceKey}
        type="button"
        aria-expanded={open}
        onClick={handleToggle}
        style={{
          animation: bounceKey
            ? "springPop 360ms cubic-bezier(0.34, 1.56, 0.64, 1)"
            : undefined,
        }}
        className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5">
          <Package className="w-3.5 h-3.5" />
          <span>
            {open ? "Hide Products" : "Show Products"} ({products.length})
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 transition-transform duration-300 ${
            open ? "rotate-180" : "rotate-0"
          }`}
        />
      </button>

      {open && (
        <div
          style={{
            animation: "springPop 320ms cubic-bezier(0.34, 1.56, 0.64, 1)",
          }}
          className="mt-2 rounded-lg bg-white border border-blue-200 p-3 space-y-2"
        >
          <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            Products Manufactured
          </div>
          {products.length === 0 ? (
            <p className="text-xs text-slate-500 italic">
              No products recorded under this line.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {products.map((p) => (
                <li
                  key={p.id}
                  className="text-xs text-slate-700 flex items-start justify-between gap-2 border-b last:border-b-0 border-slate-100 pb-1.5 last:pb-0"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{p.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {p.target_species || "Species N/A"}
                      {p.classification ? ` • ${p.classification}` : ""}
                    </div>
                  </div>
                  {p.vmd_approved && (
                    <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                      VMD Approved
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function CategorizationContent({ initialContext }: CategorizeClientProps) {
  const supabase = createClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramFromUrl =
    searchParams.get("facilityId") || searchParams.get("applicationId") || "";
  const resolvedParam =
    paramFromUrl ||
    initialContext?.facility?.id ||
    (initialContext?.application?.id ? String(initialContext.application.id) : "");
  const stepParam = searchParams.get("step") || "UNDER_CATEGORIZATION";

  const [timerSeconds, setTimerSeconds] = useState<number>(0);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  const seededLines = useMemo(
    () => mapInitialLines(initialContext),
    [initialContext]
  );

  const [facility, setFacility] = useState<FacilityData | null>(() =>
    initialContext?.facility
      ? {
          id: initialContext.facility.id,
          name: initialContext.facility.name,
          facility_type: initialContext.facility.facilityType,
          address: initialContext.facility.address || "",
          is_categorized: Boolean(initialContext.facility.isCategorized),
          product_lines: seededLines,
        }
      : null
  );
  const [isLoading, setIsLoading] = useState<boolean>(!initialContext?.facility);

  const [reportId] = useState<string | null>(
    initialContext?.latestReport?.reportId ?? null
  );
  const [reportDocNumber, setReportDocNumber] = useState<string | null>(
    initialContext?.latestReport?.reportDocNumber ?? null
  );
  const [reportViewerUrl, setReportViewerUrl] = useState<string | null>(
    initialContext?.latestReport?.signedUrl ||
      initialContext?.latestReport?.reportUrl ||
      null
  );
  const [isUploadingReport, setIsUploadingReport] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [evidenceSource, setEvidenceSource] = useState<EvidenceSource>(
    initialContext?.latestReport?.signedUrl ||
      initialContext?.latestReport?.reportUrl
      ? "DIGITAL_REPORT"
      : "HARDCOPY_REVIEWED"
  );
  const [hardcopyRef, setHardcopyRef] = useState<string>(
    initialContext?.latestReport?.reportDocNumber ?? ""
  );

  const [assessmentMode, setAssessmentMode] = useState<AssessmentMode>(
    "RETROSPECTIVE_BASELINE"
  );
  const [lastInspectionDate, setLastInspectionDate] = useState<string>(() => {
    const raw = initialContext?.latestReport?.createdAt;
    return raw ? raw.slice(0, 10) : "";
  });

  const [complexityScore, setComplexityScore] = useState<1 | 2 | 3>(
    (initialContext?.historicalRisk?.complexityScore as 1 | 2 | 3) || 3
  );
  const [criticalityScore, setCriticalityScore] = useState<1 | 2 | 3>(
    (initialContext?.historicalRisk?.criticalityScore as 1 | 2 | 3) || 2
  );

  const [criticalDeficiencies, setCriticalDeficiencies] = useState<number>(
    initialContext?.historicalRisk?.criticalDeficiencies ??
      initialContext?.latestReport?.criticalCount ??
      0
  );
  const [majorDeficiencies, setMajorDeficiencies] = useState<number>(
    initialContext?.historicalRisk?.majorDeficiencies ??
      initialContext?.latestReport?.majorCount ??
      0
  );
  const [otherDeficiencies, setOtherDeficiencies] = useState<number>(
    initialContext?.historicalRisk?.otherDeficiencies ??
      initialContext?.latestReport?.otherCount ??
      0
  );

  const [inspectionScopeNotes, setInspectionScopeNotes] = useState<string>(() => {
    const top = initialContext?.topObservationSystem;
    if (top) {
      return `Automated Scope Recommendation: Historical trends indicate recurrent deficiencies in "${top.qualitySystem}". Prioritize deep-dive verification during next audit cycle.`;
    }
    return "Focus on HVAC validation, cross-contamination controls, and line clearance.";
  });
  const [recommendedInspectors, setRecommendedInspectors] = useState<number>(3);
  const [recommendedDurationDays, setRecommendedDurationDays] = useState<number>(4);
  const [reviewerTitle] = useState<string>("Divisional Deputy Director");

  // Rework / comment trail state
  const [isRework, setIsRework] = useState<boolean>(
    Boolean(initialContext?.isRework)
  );
  const [latestReworkRemarks, setLatestReworkRemarks] = useState<string | null>(
    initialContext?.latestReworkRemarks ?? null
  );
  const [timelineHistory, setTimelineHistory] = useState<TimelineTrailEntry[]>(
    initialContext?.timelineHistory ?? []
  );

  const resolvedApplicationId = useMemo(() => {
    if (initialContext?.application?.id) return initialContext.application.id;
    if (/^\d+$/.test(paramFromUrl)) return Number(paramFromUrl);
    return null;
  }, [initialContext?.application?.id, paramFromUrl]);

  useEffect(() => {
    if (!isTimerRunning) return;
    const interval = setInterval(() => {
      setTimerSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [isTimerRunning]);

  useEffect(() => {
    async function loadTimelineTrail() {
      if (!resolvedApplicationId) return;
      try {
        const { data: rows } = await supabase
          .from("qms_timelines")
          .select("id, point, start_time, end_time, details")
          .eq("application_id", resolvedApplicationId)
          .order("id", { ascending: false })
          .limit(8);

        if (!rows || rows.length === 0) return;

        const parsed: TimelineTrailEntry[] = rows.map((r: any) => {
          let detailsObj: Record<string, any> = {};
          if (typeof r.details === "string") {
            try {
              detailsObj = JSON.parse(r.details);
            } catch {
              detailsObj = {};
            }
          } else if (r.details && typeof r.details === "object") {
            detailsObj = r.details;
          }
          return {
            id: r.id,
            point: r.point || "Unknown Step",
            action: detailsObj.action,
            remarks: detailsObj.remarks || detailsObj.scope_notes || undefined,
            startTime: r.start_time,
            endTime: r.end_time,
          };
        });

        setTimelineHistory(parsed);

        const openRow = parsed.find((entry) => !entry.endTime);
        if (openRow?.action === "REWORK") {
          setIsRework(true);
          if (openRow.remarks) {
            setLatestReworkRemarks(openRow.remarks);
          }
        }
      } catch {
        // Non-blocking trail fetch
      }
    }

    loadTimelineTrail();
  }, [resolvedApplicationId, supabase]);

  useEffect(() => {
    async function fetchFacilityData() {
      if (!resolvedParam) {
        setIsLoading(false);
        return;
      }

      const isUUID =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          resolvedParam
        );
      const isNumeric = /^\d+$/.test(resolvedParam);

      try {
        let resolvedFacilityId: string | null =
          initialContext?.facility?.id || null;

        if (!resolvedFacilityId && isUUID) {
          resolvedFacilityId = resolvedParam;
        } else if (!resolvedFacilityId && isNumeric) {
          const { data: appData } = await supabase
            .from("applications")
            .select("facility_id")
            .eq("id", parseInt(resolvedParam, 10))
            .maybeSingle();
          resolvedFacilityId = appData?.facility_id || null;
        }

        if (!resolvedFacilityId) return;

        const { data: facilityData } = await supabase
          .from("facilities")
          .select("id, name, facility_type, address, is_categorized")
          .eq("id", resolvedFacilityId)
          .maybeSingle();

        if (!facilityData) return;

        let lines: ProductLineLocal[] = seededLines;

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
          .eq("facility_id", facilityData.id);

        if (!linesError && linesData && linesData.length > 0) {
          lines = linesData.map((line: any) => ({
            id: String(line.id),
            facility_id: String(line.facility_id),
            name: String(line.name),
            sterility_level: line.sterility_level || "Non-Sterile",
            containment_category: line.containment_category || "Standard",
            is_dedicated_line: Boolean(line.is_dedicated_line),
            products: line.products_local ?? [],
          }));
        } else if (lines.length === 0) {
          const { data: flatLines } = await supabase
            .from("product_lines_local")
            .select(
              "id, facility_id, name, sterility_level, containment_category, is_dedicated_line"
            )
            .eq("facility_id", facilityData.id);

          if (flatLines && flatLines.length > 0) {
            const lineIds = flatLines.map((l: any) => l.id);
            const { data: flatProducts } = await supabase
              .from("products_local")
              .select(
                "id, line_id, name, classification, target_species, vmd_approved"
              )
              .in("line_id", lineIds);

            const byLine = new Map<string, ProductLocal[]>();
            for (const p of flatProducts ?? []) {
              const arr = byLine.get(String(p.line_id)) || [];
              arr.push(p as ProductLocal);
              byLine.set(String(p.line_id), arr);
            }

            lines = flatLines.map((line: any) => ({
              id: String(line.id),
              facility_id: String(line.facility_id),
              name: String(line.name),
              sterility_level: line.sterility_level || "Non-Sterile",
              containment_category: line.containment_category || "Standard",
              is_dedicated_line: Boolean(line.is_dedicated_line),
              products: byLine.get(String(line.id)) || [],
            }));
          }
        }

        setFacility({
          id: facilityData.id,
          name: facilityData.name,
          facility_type: facilityData.facility_type,
          address: facilityData.address || "",
          is_categorized: Boolean(facilityData.is_categorized),
          product_lines: lines,
        });
      } finally {
        setIsLoading(false);
      }
    }

    fetchFacilityData();
  }, [resolvedParam, initialContext?.facility?.id, seededLines, supabase]);

  const handleAttachReportFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !facility) return;

    setUploadError(null);
    setIsUploadingReport(true);
    try {
      const scheduleKey = resolvedApplicationId
        ? `app-${resolvedApplicationId}`
        : "preliminary-review";
      const storagePath = await uploadRoutineReportFile({
        facilityId: facility.id,
        scheduleId: scheduleKey,
        file,
        fileName: file.name,
      });

      const publicUrl = getStoragePublicUrl(DOCUMENTS_BUCKET, storagePath);
      setReportViewerUrl(publicUrl);
      setReportDocNumber(file.name);
      setEvidenceSource("DIGITAL_REPORT");
    } catch (err: any) {
      setUploadError(err?.message || "Failed to upload inspection report.");
    } finally {
      setIsUploadingReport(false);
      e.target.value = "";
    }
  };

  const intrinsicRisk: IntrinsicLevel = useMemo(() => {
    const score = complexityScore * criticalityScore;
    if (score >= 6) return "High";
    if (score >= 3) return "Medium";
    return "Low";
  }, [complexityScore, criticalityScore]);

  const complianceRisk: ComplianceLevel = useMemo(() => {
    const adjustedMajors = majorDeficiencies + Math.floor(otherDeficiencies / 5);
    if (criticalDeficiencies >= 1 || adjustedMajors > 5) return "High";
    if (adjustedMajors >= 1) return "Medium";
    return "Low";
  }, [criticalDeficiencies, majorDeficiencies, otherDeficiencies]);

  const overallRiskRating: RiskRating = useMemo(() => {
    if (intrinsicRisk === "High" || complianceRisk === "High") return "C";
    if (intrinsicRisk === "Medium" || complianceRisk === "Medium") return "B";
    return "A";
  }, [intrinsicRisk, complianceRisk]);

  const scheduleCalc = useMemo(
    () =>
      computeNextInspectionSchedule({
        rating: overallRiskRating,
        lastInspectionDate: lastInspectionDate || null,
        clampOverdueToReference: true,
      }),
    [overallRiskRating, lastInspectionDate]
  );

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const handleSaveCategorization = async () => {
    if (!facility) return;
    setIsSaving(true);
    setIsTimerRunning(false);

    try {
      const response = await fetch(
        "/api/LocalInspectionReports/inspectors/categorization",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            facilityId: facility.id,
            applicationId: resolvedApplicationId,
            complexityScore,
            criticalityScore,
            intrinsicLevel: intrinsicRisk,
            criticalDeficiencies,
            majorDeficiencies,
            otherDeficiencies,
            complianceLevel: complianceRisk,
            overallRiskRating,
            nextInspectionDate: scheduleCalc.nextInspectionDateIso,
            lastInspectionDate: lastInspectionDate || null,
            assessmentMode,
            timerSeconds,
            reviewerTitle,
            evidenceSource,
            hardcopyRef,
            inspectionScopeNotes,
            recommendedInspectors,
            recommendedDurationDays,
            reportId,
            reportUrl: reportViewerUrl,
          }),
        }
      );

      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Failed to save categorization.");
      }

      setSaveSuccess(true);
      setTimeout(() => {
        router.push("/LocalInspectionReports/Inspectors/Inbox?tab=unassigned");
      }, 1200);
    } catch (err: any) {
      alert(err?.message || "An error occurred while saving.");
      setIsTimerRunning(true);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading && !facility) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex items-center space-x-3 bg-white px-6 py-4 rounded-xl shadow-sm border border-slate-200">
          <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          <span className="text-sm font-medium text-slate-600">
            Loading facility &amp; report review workspace...
          </span>
        </div>
      </div>
    );
  }

  if (!facility) {
    return (
      <div className="min-h-screen bg-slate-50 p-6 flex items-center justify-center">
        <div className="max-w-md w-full bg-white p-6 rounded-xl border border-slate-200 shadow-sm text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-800">
            Facility Record Not Found
          </h2>
          <Link
            href="/LocalInspectionReports/Inspectors/Inbox"
            className="inline-flex items-center text-sm font-semibold text-blue-600 hover:text-blue-700"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Return to Inbox
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-6 font-sans text-slate-900">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/LocalInspectionReports/Inspectors/Inbox"
            className="inline-flex items-center text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Inbox
          </Link>

          <div className="flex items-center space-x-3 bg-white px-4 py-2 rounded-lg border border-slate-200 shadow-sm">
            <Clock className="w-4 h-4 text-blue-600" />
            <span className="text-xs font-semibold text-slate-500 uppercase">
              QMS Review Time:
            </span>
            <span className="font-mono font-bold text-slate-800">
              {formatTime(timerSeconds)}
            </span>
          </div>
        </div>

        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Building2 className="w-6 h-6 text-blue-600" />
              <h1 className="text-2xl font-bold text-slate-900">
                {facility.name}
              </h1>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                  isRework
                    ? "bg-rose-50 text-rose-700 border-rose-300"
                    : "bg-slate-100 text-slate-700 border-slate-200"
                }`}
              >
                {isRework ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" />
                    REWORK
                  </>
                ) : (
                  "FRESH TREATMENT"
                )}
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-1">
              {facility.address} • {facility.facility_type}
            </p>
            <div className="mt-2 inline-flex flex-wrap items-center gap-2 text-xs text-slate-600 font-mono bg-slate-100 px-2.5 py-1 rounded">
              <span>Facility: {facility.id}</span>
              {initialContext?.application?.applicationNumber && (
                <>
                  <span>•</span>
                  <span>{initialContext.application.applicationNumber}</span>
                </>
              )}
              <span>•</span>
              <span>Step: {stepParam}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {scheduleCalc.isOverdue && (
              <div className="px-4 py-3 rounded-xl border border-rose-300 bg-rose-50 text-rose-900 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <div>
                  <div className="text-[10px] font-bold uppercase">
                    Immediate Queue
                  </div>
                  <div className="text-xs font-extrabold">
                    Overdue ({scheduleCalc.overdueDays}d)
                  </div>
                </div>
              </div>
            )}

            <div
              className={`px-5 py-3 rounded-xl border flex items-center space-x-3 ${
                overallRiskRating === "C"
                  ? "bg-amber-50 border-amber-300 text-amber-900"
                  : overallRiskRating === "B"
                  ? "bg-blue-50 border-blue-300 text-blue-900"
                  : "bg-emerald-50 border-emerald-300 text-emerald-900"
              }`}
            >
              <ShieldAlert className="w-7 h-7 shrink-0" />
              <div>
                <div className="text-xs uppercase font-bold tracking-wider opacity-80">
                  PIC/S Risk Rating
                </div>
                <div className="text-xl font-black">
                  Rating {overallRiskRating}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Rework Notice & Compact QMS Comment Trail */}
        {(isRework || timelineHistory.length > 0) && (
          <div
            className={`p-4 rounded-xl border space-y-3 ${
              isRework
                ? "bg-rose-50/80 border-rose-300 text-rose-950"
                : "bg-white border-slate-200 text-slate-800"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                <History className="w-4 h-4" />
                <span>
                  {isRework
                    ? "Returned for Rework — DDD Remarks & Trail"
                    : "Recent QMS Timeline Trail"}
                </span>
              </div>
              {timelineHistory.length > 0 && (
                <span className="text-[11px] font-mono opacity-75">
                  {timelineHistory.length} recent step(s)
                </span>
              )}
            </div>

            {isRework && (
              <p className="text-sm font-medium bg-white/80 border border-rose-200 rounded-lg p-3 whitespace-pre-line">
                {latestReworkRemarks ||
                  "Returned by Divisional Deputy Director for rework (no specific remarks recorded)."}
              </p>
            )}

            {timelineHistory.length > 0 && (
              <div className="divide-y divide-slate-200/70 bg-white/70 rounded-lg border border-slate-200/80 px-3">
                {timelineHistory.slice(0, 4).map((entry) => (
                  <div
                    key={entry.id}
                    className="py-2 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                  >
                    <div className="space-y-0.5">
                      <span className="font-semibold text-slate-900">
                        {entry.point}
                      </span>
                      {entry.action && (
                        <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                          {entry.action}
                        </span>
                      )}
                      {entry.remarks && (
                        <div className="text-slate-600 whitespace-pre-line">
                          {entry.remarks}
                        </div>
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 shrink-0">
                      {entry.endTime ? "Closed" : "Active"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {saveSuccess && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-3 text-emerald-900 text-sm font-medium">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <span>
              Categorization saved and routed for endorsement. Redirecting...
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Pane: Live Report Review */}
          <section className="xl:col-span-6 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-blue-600" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Live Inspection Report Review
                  </h2>
                  <p className="text-xs text-slate-500">
                    {reportDocNumber
                      ? `Document: ${reportDocNumber}`
                      : "Hardcopy / preliminary categorization allowed without upload"}
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{isUploadingReport ? "Uploading..." : "Attach PDF"}</span>
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={handleAttachReportFile}
                  disabled={isUploadingReport}
                  className="hidden"
                />
              </label>
            </div>

            {uploadError && (
              <div className="m-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {uploadError}
              </div>
            )}

            <div className="px-5 pt-4 pb-3 border-b border-slate-100 bg-slate-50/60 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                    Evidence Basis
                  </label>
                  <select
                    value={evidenceSource}
                    onChange={(e) =>
                      setEvidenceSource(e.target.value as EvidenceSource)
                    }
                    className="w-full rounded-lg border border-slate-300 p-2 text-sm bg-white"
                  >
                    <option value="DIGITAL_REPORT">Digital Report Attached</option>
                    <option value="HARDCOPY_REVIEWED">Hardcopy Reviewed</option>
                    <option value="NONE_PENDING">None / Pending Report</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                    Document / Hardcopy Reference No.
                  </label>
                  <input
                    type="text"
                    value={hardcopyRef}
                    onChange={(e) => setHardcopyRef(e.target.value)}
                    placeholder="e.g. VMAP/HC/2026-014 or NAFDAC/GMP/..."
                    className="w-full rounded-lg border border-slate-300 p-2 text-sm bg-white"
                  />
                </div>
              </div>

              {reportViewerUrl && !hardcopyRef.trim() && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                  Tip: PDF is attached, but the official Document / Reference No.
                  is blank. You can still save and route.
                </p>
              )}
            </div>

            {reportViewerUrl ? (
              <div className="p-4 space-y-3">
                <iframe
                  src={reportViewerUrl}
                  title="Inspection Report Preview"
                  className="w-full h-[600px] rounded-lg border border-slate-200"
                />
                <div className="flex justify-end">
                  <a
                    href={reportViewerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    Open report in new tab
                  </a>
                </div>
              </div>
            ) : (
              <div className="p-6">
                <div className="p-5 rounded-xl border border-dashed border-amber-300 bg-amber-50/70 space-y-2">
                  <div className="text-sm font-bold text-amber-950">
                    No Digital Report Uploaded Yet
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    You can still complete categorization using the hardcopy
                    inspection report and route for endorsement. Attach the PDF
                    above whenever it becomes available.
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Right Pane: Product Lines + PIC/S Form */}
          <section className="xl:col-span-6 space-y-6">
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Layers className="w-5 h-5 text-blue-600" />
                Registered Product Lines
              </h2>
              {facility.product_lines.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No product lines registered for this facility yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {facility.product_lines.map((line) => (
                    <div
                      key={line.id}
                      className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2"
                    >
                      <div className="flex justify-between items-start gap-2">
                        <h3 className="font-bold text-sm text-slate-800">
                          {line.name}
                        </h3>
                        <span
                          className={`text-[10px] px-2 py-0.5 font-bold rounded ${
                            line.sterility_level === "Sterile"
                              ? "bg-purple-100 text-purple-800"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {line.sterility_level}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 space-y-0.5">
                        <div>
                          <strong>Containment:</strong>{" "}
                          {line.containment_category}
                        </div>
                        <div>
                          <strong>Dedicated Line:</strong>{" "}
                          {line.is_dedicated_line ? "Yes" : "No"}
                        </div>
                      </div>
                      <SpringProductsDrawer products={line.products ?? []} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Award className="w-4 h-4 text-blue-600" />
                  PIC/S Part B: Intrinsic Risk
                </h2>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Complexity (1–3)
                  </label>
                  <select
                    value={complexityScore}
                    onChange={(e) =>
                      setComplexityScore(Number(e.target.value) as 1 | 2 | 3)
                    }
                    className="w-full rounded-lg border border-slate-300 p-2 text-sm"
                  >
                    <option value={1}>1 - Low</option>
                    <option value={2}>2 - Moderate</option>
                    <option value={3}>3 - High</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Criticality (1–3)
                  </label>
                  <select
                    value={criticalityScore}
                    onChange={(e) =>
                      setCriticalityScore(Number(e.target.value) as 1 | 2 | 3)
                    }
                    className="w-full rounded-lg border border-slate-300 p-2 text-sm"
                  >
                    <option value={1}>1 - Low</option>
                    <option value={2}>2 - Medium</option>
                    <option value={3}>3 - High</option>
                  </select>
                </div>
                <div className="text-xs font-semibold text-blue-900 bg-blue-50 px-3 py-2 rounded-lg">
                  {intrinsicRisk} ({complexityScore * criticalityScore}/9)
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                  PIC/S Part C: Compliance Risk
                </h2>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Critical
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={criticalDeficiencies}
                      onChange={(e) =>
                        setCriticalDeficiencies(Number(e.target.value))
                      }
                      className="w-full rounded-lg border border-slate-300 p-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Major
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={majorDeficiencies}
                      onChange={(e) =>
                        setMajorDeficiencies(Number(e.target.value))
                      }
                      className="w-full rounded-lg border border-slate-300 p-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Other
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={otherDeficiencies}
                      onChange={(e) =>
                        setOtherDeficiencies(Number(e.target.value))
                      }
                      className="w-full rounded-lg border border-slate-300 p-2 text-sm"
                    />
                  </div>
                </div>
                <div className="text-xs font-semibold text-amber-900 bg-amber-50 px-3 py-2 rounded-lg">
                  {complianceRisk} Compliance Risk
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Calendar className="w-5 h-5 text-blue-600" />
                PIC/S Part E &amp; F: Scope, Anchor &amp; Frequency
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Assessment Mode
                  </label>
                  <select
                    value={assessmentMode}
                    onChange={(e) =>
                      setAssessmentMode(e.target.value as AssessmentMode)
                    }
                    className="w-full rounded-lg border border-slate-300 p-2 text-sm bg-white"
                  >
                    <option value="RETROSPECTIVE_BASELINE">
                      Retrospective Baseline
                    </option>
                    <option value="POST_INSPECTION">Post-Inspection</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Last Inspection Date
                  </label>
                  <input
                    type="date"
                    value={lastInspectionDate}
                    onChange={(e) => setLastInspectionDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 p-2 text-sm bg-white"
                  />
                </div>

                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                  <div className="text-[11px] font-bold uppercase text-blue-800">
                    Computed Next Date
                  </div>
                  <div className="text-xs font-extrabold text-blue-950 mt-0.5 font-mono">
                    {scheduleCalc.nextInspectionDateIso.slice(0, 10)}
                  </div>
                  <div className="text-[10px] text-blue-700 mt-0.5">
                    {scheduleCalc.anchoredTo === "LAST_INSPECTION"
                      ? `Anchored to last inspection (+${scheduleCalc.intervalMonths}m)`
                      : `Fallback: today (+${scheduleCalc.intervalMonths}m)`}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-[11px] font-bold uppercase text-slate-600">
                    Frequency
                  </div>
                  <div className="text-xs font-extrabold text-slate-900 mt-1">
                    {getInspectionFrequencyLabel(overallRiskRating)}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Team Size
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={recommendedInspectors}
                    onChange={(e) =>
                      setRecommendedInspectors(Number(e.target.value))
                    }
                    className="w-full rounded-lg border border-slate-300 p-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Duration (Days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={recommendedDurationDays}
                    onChange={(e) =>
                      setRecommendedDurationDays(Number(e.target.value))
                    }
                    className="w-full rounded-lg border border-slate-300 p-2 text-sm"
                  />
                </div>
              </div>

              <textarea
                rows={3}
                value={inspectionScopeNotes}
                onChange={(e) => setInspectionScopeNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-3 text-sm"
              />

              <div className="flex flex-wrap justify-between items-center gap-3 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <UserCheck className="w-4 h-4 text-slate-400" />
                  <span>
                    Sign-off Official: <strong>{reviewerTitle}</strong>
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleSaveCategorization}
                  disabled={isSaving}
                  className="py-2.5 px-6 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm rounded-lg shadow-sm flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {isSaving
                      ? "Saving..."
                      : "Save PIC/S Facility Categorization"}
                  </span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export default function CategorizeClient(props: CategorizeClientProps) {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-slate-500">
          Loading categorization assessment...
        </div>
      }
    >
      <CategorizationContent {...props} />
    </Suspense>
  );
}