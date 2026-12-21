"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  inspectionSchedulesRoutine,
  facilities,
  localInspectionReports,
} from "@/db/schema";
import { createClient } from "@/utils/supabase/server";

export type RoutineWorkflowStage =
  | "DRAFT"
  | "TEAM_REVIEW"
  | "DDD_RECOMMENDATION"
  | "DIRECTOR_FINAL_SIGN_OFF"
  | "COMPLETED";

export interface RoutineReportObservationInput {
  section?: string;
  clause?: string;
  severity: "CRITICAL" | "MAJOR" | "OTHER";
  finding: string;
}

export interface ExecuteRoutineReportTransitionInput {
  scheduleId: string;
  action: "SAVE_DRAFT" | "FORWARD" | "RETURN_FOR_REWORK";
  actorId?: string | null;
  actorRole?: string | null;
  comment?: string;
  reportDocNumber?: string;
  typeOfInspection?: string;
  facilityState?: string | null;
  finalRecommendation?: string;
  capaRequired?: boolean;
  capaIssuedAt?: string | Date | null;
  capaSubmittedAt?: string | Date | null;
  capaClosedAt?: string | Date | null;
  reportUrl?: string | null;
  storagePath?: string | null;
  savedChecklistSnapshot?: unknown;
  comments?: unknown;
  observations?: RoutineReportObservationInput[];
}

const STAGE_ORDER: RoutineWorkflowStage[] = [
  "DRAFT",
  "TEAM_REVIEW",
  "DDD_RECOMMENDATION",
  "DIRECTOR_FINAL_SIGN_OFF",
  "COMPLETED",
];

function computeCounts(observations: RoutineReportObservationInput[] = []) {
  let criticalCount = 0;
  let majorCount = 0;
  let otherCount = 0;

  for (const obs of observations) {
    if (obs.severity === "CRITICAL") criticalCount += 1;
    else if (obs.severity === "MAJOR") majorCount += 1;
    else otherCount += 1;
  }

  return {
    criticalCount,
    majorCount,
    otherCount,
    totalObservations: criticalCount + majorCount + otherCount,
  };
}

function toDateOrNull(value?: string | Date | null): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function executeRoutineReportTransition(
  input: ExecuteRoutineReportTransitionInput
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const actorId = input.actorId || user?.id || null;
  const actorRole =
    input.actorRole || (user?.user_metadata?.role as string | undefined) || "USER";

  const [scheduleRow] = await db
    .select({
      scheduleId: inspectionSchedulesRoutine.id,
      facilityId: inspectionSchedulesRoutine.facilityId,
      batchId: inspectionSchedulesRoutine.batchId,
      scheduledDate: inspectionSchedulesRoutine.scheduledDate,
      status: inspectionSchedulesRoutine.status,
      details: inspectionSchedulesRoutine.details,
      companyId: facilities.companyId,
    })
    .from(inspectionSchedulesRoutine)
    .innerJoin(facilities, eq(inspectionSchedulesRoutine.facilityId, facilities.id))
    .where(eq(inspectionSchedulesRoutine.id, input.scheduleId))
    .limit(1);

  if (!scheduleRow) {
    return {
      success: false,
      error: `Routine schedule not found: ${input.scheduleId}`,
    };
  }

  if (scheduleRow.companyId == null) {
    return {
      success: false,
      error: "Facility is missing a company_id; cannot ledger routine report.",
    };
  }

  const existingDetails =
    scheduleRow.details && typeof scheduleRow.details === "object"
      ? (scheduleRow.details as Record<string, any>)
      : {};

  const existingMeta =
    existingDetails.inspectionWorkflowMeta &&
    typeof existingDetails.inspectionWorkflowMeta === "object"
      ? (existingDetails.inspectionWorkflowMeta as Record<string, any>)
      : {};

  const currentStage: RoutineWorkflowStage =
    existingMeta.stage || "DRAFT";
  const currentIndex = STAGE_ORDER.indexOf(currentStage);

  let nextStage: RoutineWorkflowStage = currentStage;
  if (input.action === "FORWARD") {
    nextStage =
      STAGE_ORDER[Math.min(currentIndex + 1, STAGE_ORDER.length - 1)] ||
      "COMPLETED";
  } else if (input.action === "RETURN_FOR_REWORK") {
    nextStage =
      STAGE_ORDER[Math.max(currentIndex - 1, 0)] || "DRAFT";
  }

  const history = Array.isArray(existingMeta.history)
    ? [...existingMeta.history]
    : [];

  history.push({
    at: new Date().toISOString(),
    action: input.action,
    fromStage: currentStage,
    toStage: nextStage,
    actorId,
    actorRole,
    comment: input.comment?.trim() || "",
  });

  const resolvedStoragePath =
    input.storagePath ?? existingDetails.reportStoragePath ?? null;
  const resolvedReportUrl =
    input.reportUrl ?? existingDetails.reportUrl ?? null;

  const nextDetails: Record<string, any> = {
    ...existingDetails,
    savedChecklistSnapshot:
      input.savedChecklistSnapshot !== undefined
        ? input.savedChecklistSnapshot
        : existingDetails.savedChecklistSnapshot ?? null,
    comments:
      input.comments !== undefined
        ? input.comments
        : existingDetails.comments ?? [],
    reportStoragePath: resolvedStoragePath,
    reportUrl: resolvedReportUrl,
    inspectionWorkflowMeta: {
      ...existingMeta,
      stage: nextStage,
      lastUpdatedAt: new Date().toISOString(),
      lastActorId: actorId,
      lastActorRole: actorRole,
      history,
    },
  };

  const nextScheduleStatus =
    nextStage === "COMPLETED" ? "COMPLETED" : "IN_PROGRESS";

  await db
    .update(inspectionSchedulesRoutine)
    .set({
      status: nextScheduleStatus,
      details: nextDetails,
      updatedAt: new Date(),
    })
    .where(eq(inspectionSchedulesRoutine.id, input.scheduleId));

  // Upsert master ledger on final sign-off / completion (or when explicit reportUrl is attached)
  let reportRecord: { id: string; reportDocNumber: string } | null = null;
  const shouldLedgerReport =
    (input.action === "FORWARD" && nextStage === "COMPLETED") ||
    Boolean(input.reportDocNumber);

  if (shouldLedgerReport) {
    const docNumber =
      input.reportDocNumber?.trim() ||
      existingDetails.reportDocNumber ||
      `RTN-GMP-${String(scheduleRow.scheduleId).slice(0, 8).toUpperCase()}`;

    const counts = computeCounts(input.observations);
    const recommendation =
      input.finalRecommendation ||
      (counts.criticalCount > 0 ? "CAPA_REQUIRED" : "SATISFACTORY");
    const capaRequired =
      input.capaRequired ?? (counts.criticalCount > 0 || counts.majorCount > 0);

    const [upserted] = await db
      .insert(localInspectionReports)
      .values({
        applicationId: null,
        companyId: scheduleRow.companyId,
        facilityId: scheduleRow.facilityId,
        routineScheduleId: scheduleRow.scheduleId,
        reportDocNumber: docNumber,
        typeOfInspection: input.typeOfInspection || "ROUTINE_GMP",
        facilityState: input.facilityState ?? null,
        reportUrl: resolvedReportUrl || resolvedStoragePath,
        criticalCount: counts.criticalCount,
        majorCount: counts.majorCount,
        otherCount: counts.otherCount,
        totalObservations: counts.totalObservations,
        finalRecommendation: recommendation,
        capaRequired,
        capaIssuedAt: toDateOrNull(input.capaIssuedAt),
        capaSubmittedAt: toDateOrNull(input.capaSubmittedAt),
        capaClosedAt: toDateOrNull(input.capaClosedAt),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: localInspectionReports.reportDocNumber,
        set: {
          facilityId: scheduleRow.facilityId,
          routineScheduleId: scheduleRow.scheduleId,
          reportUrl: resolvedReportUrl || resolvedStoragePath,
          criticalCount: counts.criticalCount,
          majorCount: counts.majorCount,
          otherCount: counts.otherCount,
          totalObservations: counts.totalObservations,
          finalRecommendation: recommendation,
          capaRequired,
          capaIssuedAt: toDateOrNull(input.capaIssuedAt),
          capaSubmittedAt: toDateOrNull(input.capaSubmittedAt),
          capaClosedAt: toDateOrNull(input.capaClosedAt),
          updatedAt: new Date(),
        },
      })
      .returning({
        id: localInspectionReports.id,
        reportDocNumber: localInspectionReports.reportDocNumber,
      });

    reportRecord = upserted || null;

    if (reportRecord) {
      await db
        .update(inspectionSchedulesRoutine)
        .set({
          details: {
            ...nextDetails,
            reportId: reportRecord.id,
            reportDocNumber: reportRecord.reportDocNumber,
          },
        })
        .where(eq(inspectionSchedulesRoutine.id, input.scheduleId));
    }
  }

  revalidatePath("/LocalInspectionReports/routine-schedule/print");
  revalidatePath(`/LocalInspectionReports/routine-workspace/${input.scheduleId}`);
  revalidatePath("/LocalInspectionReports/ddd/schedule");

  return {
    success: true,
    stage: nextStage,
    scheduleStatus: nextScheduleStatus,
    reportId: reportRecord?.id ?? existingDetails.reportId ?? null,
    reportDocNumber:
      reportRecord?.reportDocNumber ?? existingDetails.reportDocNumber ?? null,
  };
}