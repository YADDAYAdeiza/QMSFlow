import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  applications,
  companies,
  facilities,
  qmsTimelines,
  riskAssessments,
} from "@/db/schema";
import { facilityCategorizationWorkflow } from "@/config/workflows/facilityCategorizationWorkflow";
import { sendOversightEmail } from "@/lib/utils/mail";
import { createClient as createServerSupabase } from "@/utils/supabase/server";
import {
  computeNextInspectionSchedule,
  type AssessmentMode,
  type RiskRating,
} from "@/lib/LocalInspectionReports/riskScheduleMath";

type EvidenceSource =
  | "DIGITAL_REPORT"
  | "HARDCOPY_REVIEWED"
  | "NONE_PENDING";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeRating(value: unknown): RiskRating {
  const upper = String(value || "B").toUpperCase();
  if (upper === "A" || upper === "B" || upper === "C") return upper;
  return "B";
}

function normalizeUuid(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      facilityId,
      applicationId,
      complexityScore,
      criticalityScore,
      intrinsicLevel,
      criticalDeficiencies = 0,
      majorDeficiencies = 0,
      otherDeficiencies = 0,
      complianceLevel,
      overallRiskRating,
      nextInspectionDate,
      lastInspectionDate = null,
      assessmentMode = "RETROSPECTIVE_BASELINE",
      timerSeconds = 0,
      reviewerTitle = "Divisional Deputy Director",
      reviewerUserId = null,
      categorizedByUserId = null,
      evidenceSource = "NONE_PENDING",
      hardcopyRef = "",
      inspectionScopeNotes = "",
      recommendedInspectors = 3,
      recommendedDurationDays = 4,
      reportId = null,
      reportUrl = null,
    } = body as {
      facilityId?: string;
      applicationId?: number | string | null;
      complexityScore?: number;
      criticalityScore?: number;
      intrinsicLevel?: string;
      criticalDeficiencies?: number;
      majorDeficiencies?: number;
      otherDeficiencies?: number;
      complianceLevel?: string;
      overallRiskRating?: RiskRating | string;
      nextInspectionDate?: string | null;
      lastInspectionDate?: string | null;
      assessmentMode?: AssessmentMode;
      timerSeconds?: number;
      reviewerTitle?: string;
      reviewerUserId?: string | null;
      categorizedByUserId?: string | null;
      evidenceSource?: EvidenceSource;
      hardcopyRef?: string;
      inspectionScopeNotes?: string;
      recommendedInspectors?: number;
      recommendedDurationDays?: number;
      reportId?: string | null;
      reportUrl?: string | null;
    };

    if (!facilityId) {
      return NextResponse.json(
        { success: false, error: "Missing facilityId." },
        { status: 400 }
      );
    }

    // Resolve UUID for facilities.categorized_by (FK -> users.id)
    let resolvedCategorizedBy: string | null =
      normalizeUuid(categorizedByUserId) ?? normalizeUuid(reviewerUserId);

    if (!resolvedCategorizedBy) {
      try {
        const supabase = await createServerSupabase();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        resolvedCategorizedBy = normalizeUuid(user?.id);
      } catch {
        // Non-blocking fallback if called without an active cookie session
        resolvedCategorizedBy = null;
      }
    }

    const numericAppId =
      applicationId !== null &&
      applicationId !== undefined &&
      String(applicationId).trim() !== "" &&
      /^\d+$/.test(String(applicationId).trim())
        ? Number(applicationId)
        : null;

    const now = new Date();
    const rating = normalizeRating(overallRiskRating);

    const scheduleCalc = computeNextInspectionSchedule({
      rating,
      lastInspectionDate,
      referenceDate: now,
      clampOverdueToReference: true,
    });

    const parsedNextDate = nextInspectionDate
      ? new Date(nextInspectionDate)
      : null;
    const validNextDate =
      parsedNextDate && !Number.isNaN(parsedNextDate.getTime())
        ? parsedNextDate
        : new Date(scheduleCalc.nextInspectionDateIso);

    const currentStep = facilityCategorizationWorkflow.steps.UNDER_CATEGORIZATION;
    const nextStep =
      facilityCategorizationWorkflow.steps.DDD_CATEGORIZATION_ENDORSEMENT;

    const reviewRemarks = [
      `Mode: ${assessmentMode}.`,
      `Risk Rating ${rating} (Intrinsic: ${intrinsicLevel}, Compliance: ${complianceLevel}).`,
      `Next Date: ${validNextDate.toISOString().slice(0, 10)} (Anchored: ${
        scheduleCalc.anchoredTo
      }${scheduleCalc.isOverdue ? `, OVERDUE by ${scheduleCalc.overdueDays}d` : ""}).`,
      `Evidence: ${evidenceSource}${
        hardcopyRef ? ` (Ref: ${hardcopyRef.trim()})` : ""
      }.`,
      inspectionScopeNotes ? `Scope: ${inspectionScopeNotes.trim()}` : "",
    ]
      .filter(Boolean)
      .join(" ");

    const emailPayload = await db.transaction(async (tx) => {
      // 1. Upsert into risk_assessments (no dual-write to risk_assessments_routine)
      if (numericAppId !== null) {
        await tx
          .insert(riskAssessments)
          .values({
            facilityId,
            applicationId: numericAppId,
            complexityScore,
            criticalityScore,
            intrinsicLevel,
            criticalDeficiencies,
            majorDeficiencies,
            otherDeficiencies,
            complianceLevel,
            overallRiskRating: rating,
            nextInspectionDate: validNextDate,
            status: "COMPLETED",
            updatedAt: now,
          } as any)
          .onConflictDoUpdate({
            target: riskAssessments.applicationId,
            set: {
              facilityId,
              complexityScore,
              criticalityScore,
              intrinsicLevel,
              criticalDeficiencies,
              majorDeficiencies,
              otherDeficiencies,
              complianceLevel,
              overallRiskRating: rating,
              nextInspectionDate: validNextDate,
              status: "COMPLETED",
              updatedAt: now,
            } as any,
          });
      } else {
        await tx.insert(riskAssessments).values({
          facilityId,
          applicationId: null,
          complexityScore,
          criticalityScore,
          intrinsicLevel,
          criticalDeficiencies,
          majorDeficiencies,
          otherDeficiencies,
          complianceLevel,
          overallRiskRating: rating,
          nextInspectionDate: validNextDate,
          status: "COMPLETED",
          updatedAt: now,
        } as any);
      }

      // 2. Update facilities table status + audit stamps
      await tx
        .update(facilities)
        .set({
          isCategorized: true,
          currentRiskRating: rating,
          nextInspectionDate: validNextDate,
          categorizedAt: now,
          ...(resolvedCategorizedBy ? { categorizedBy: resolvedCategorizedBy } : {}),
          updatedAt: now,
        })
        .where(eq(facilities.id, facilityId));

      // 3. Update applications + qmsTimelines ONLY when a concrete applicationId exists
      if (numericAppId === null) {
        return null;
      }

      await tx
        .update(qmsTimelines)
        .set({
          endTime: now,
          details: {
            time_spent_seconds: timerSeconds,
            action: "FORWARD_TO_ENDORSEMENT",
            categorized_by_title: reviewerTitle,
            categorized_by_user_id: resolvedCategorizedBy,
            assessment_mode: assessmentMode,
            last_inspection_date: lastInspectionDate || null,
            anchored_to: scheduleCalc.anchoredTo,
            candidate_next_date: scheduleCalc.candidateDateIso,
            is_overdue: scheduleCalc.isOverdue,
            overdue_days: scheduleCalc.overdueDays,
            evidence_source: evidenceSource,
            hardcopy_ref: hardcopyRef || null,
            report_id: reportId,
            report_url: reportUrl,
            recommended_inspectors: recommendedInspectors,
            recommended_duration_days: recommendedDurationDays,
            scope_notes: inspectionScopeNotes,
          },
        })
        .where(
          and(
            eq(qmsTimelines.applicationId, numericAppId),
            isNull(qmsTimelines.endTime)
          )
        );

      await tx.insert(qmsTimelines).values({
        applicationId: numericAppId,
        point: nextStep.currentPoint,
        division: nextStep.division,
        startTime: now,
        endTime: null,
        details: {
          routed_from: currentStep.key,
          assigned_role: nextStep.role,
          assessment_mode: assessmentMode,
          evidence_source: evidenceSource,
        },
      });

      const [updatedApp] = await tx
        .update(applications)
        .set({
          currentPoint: nextStep.currentPoint,
          status: nextStep.statusLabel,
          updatedAt: now,
        })
        .where(eq(applications.id, numericAppId))
        .returning();

      if (!updatedApp) {
        return null;
      }

      const [comp] = await tx
        .select({ name: companies.name })
        .from(companies)
        .where(eq(companies.id, updatedApp.companyId));

      const [fac] = await tx
        .select({ name: facilities.name })
        .from(facilities)
        .where(eq(facilities.id, facilityId));

      return {
        applicationNumber: updatedApp.applicationNumber,
        type: updatedApp.type,
        companyName: comp?.name || "Registered Establishment",
        facilityName: fac?.name || "Manufacturing Site",
        notificationEmail: (updatedApp.details as Record<string, any> | null)
          ?.notificationEmail,
      };
    });

    if (emailPayload) {
      await sendOversightEmail({
        appNumber: emailPayload.applicationNumber,
        type: emailPayload.type || "Routine",
        companyName: emailPayload.companyName,
        facilityName: emailPayload.facilityName,
        lodRemarks: reviewRemarks,
        customRecipient: emailPayload.notificationEmail || undefined,
        emailTitle: "Facility Categorization Completed",
      });
    }

    return NextResponse.json({
      success: true,
      assessmentMode,
      evidenceSource,
      anchoredTo: scheduleCalc.anchoredTo,
      isOverdue: scheduleCalc.isOverdue,
      overdueDays: scheduleCalc.overdueDays,
      nextInspectionDate: validNextDate.toISOString(),
      categorizedAt: now.toISOString(),
      categorizedBy: resolvedCategorizedBy,
      applicationUpdated: Boolean(emailPayload),
      message: "Facility categorization saved and routed for endorsement.",
    });
  } catch (error: any) {
    console.error("Categorization endpoint error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}