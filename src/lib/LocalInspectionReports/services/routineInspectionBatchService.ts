import { db } from "@/db";
import {
  scheduleBatchesRoutine,
  inspectionSchedulesRoutine,
  inspectionTeamAssignmentsRoutine,
  facilities,
  companies,
} from "@/db/schema";
import { eq, and, asc, desc, inArray, notInArray, ne, sql } from "drizzle-orm";
import { inspectionScheduleBatchWorkflow } from "@/config/workflows/inspectionScheduleBatchWorkflow";

export interface RoutineCandidateFacility {
  facilityId: string;
  facilityName: string;
  facilityAddress: string;
  facilityType: string | null;
  country: string | null;
  companyId: number | null;
  companyName: string;
  riskRating: string | null;
  riskRank: number;
  nextInspectionDate: string | null;
  latestAssessmentId: number | null;
  latestAssessmentSource: string | null;
  existingScheduleId: string | null;
  existingScheduledDate: string | null;
  existingScheduleStatus: string | null;
  existingBatchId: string | null;
}

export interface GetRoutineCandidatesOptions {
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  excludeAlreadyScheduled?: boolean;
  riskRatings?: string[]; // e.g. ["C", "B"]
}

export interface RoutineBatchUpdateItem {
  scheduleId?: string | null;
  facilityId: string;
  riskRating?: string | null;
  scheduledDate: string; // YYYY-MM-DD
  nextInspectionDate?: string | null; // YYYY-MM-DD
  inspectionType?: string;
  driver?: string;
  status?:
    | "PENDING_SCHEDULE"
    | "SCHEDULED"
    | "IN_PROGRESS"
    | "COMPLETED"
    | "CANCELLED";
  inspectors: Array<{
    inspectorId: string;
    role: "TEAM_LEADER" | "CO_INSPECTOR" | "TRAINEE_INSPECTOR";
  }>;
}

export interface ProcessRoutineBatchParams {
  batchId?: string;
  updates: RoutineBatchUpdateItem[];
  activeScheduleIds?: string[];
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  userId: string;
  remarks?: string;
}

function getRiskPriorityRank(rating?: string | null): number {
  switch ((rating || "").trim().toUpperCase()) {
    case "C":
    case "HIGH":
      return 1;
    case "B":
    case "MEDIUM":
      return 2;
    case "A":
    case "LOW":
      return 3;
    default:
      return 4;
  }
}

function toDateOnlyString(
  value: Date | string | null | undefined
): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    return value.slice(0, 10) || null;
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return value.toISOString().slice(0, 10);
  }
  const coerced = new Date(String(value));
  if (Number.isNaN(coerced.getTime())) return null;
  return coerced.toISOString().slice(0, 10);
}

/**
 * Fetches risk-categorized facilities eligible for routine inspection scheduling,
 * ordered by risk priority (C -> B -> A) and next_inspection_date ascending.
 */
export async function getRoutineInspectionCandidates(
  options: GetRoutineCandidatesOptions = {}
): Promise<RoutineCandidateFacility[]> {
  const safeOptions = options ?? {};
  const {
    startDate,
    endDate,
    excludeAlreadyScheduled = false,
    riskRatings,
  } = safeOptions;

  const conditions = [eq(facilities.isCategorized, true)];

  if (Array.isArray(riskRatings) && riskRatings.length > 0) {
    const normalized = riskRatings
      .map((r) => String(r || "").trim().toUpperCase())
      .filter(Boolean);
    if (normalized.length > 0) {
      conditions.push(inArray(facilities.currentRiskRating, normalized));
    }
  }

  const facilityRows = await db
    .select({
      facilityId: facilities.id,
      facilityName: facilities.name,
      facilityAddress: facilities.address,
      facilityType: facilities.facilityType,
      country: facilities.country,
      companyId: facilities.companyId,
      companyName: companies.name,
      currentRiskRating: facilities.currentRiskRating,
      nextInspectionDate: facilities.nextInspectionDate,
    })
    .from(facilities)
    .leftJoin(companies, eq(facilities.companyId, companies.id))
    .where(and(...conditions))
    .orderBy(asc(facilities.nextInspectionDate), asc(facilities.name));

  if (!Array.isArray(facilityRows) || facilityRows.length === 0) {
    return [];
  }

  const facilityIds = facilityRows
    .map((f) => f?.facilityId)
    .filter((id): id is string => Boolean(id));

  if (facilityIds.length === 0) {
    return [];
  }

  // Pull latest non-cancelled routine schedule per facility
  const existingSchedules = await db
    .select({
      id: inspectionSchedulesRoutine.id,
      facilityId: inspectionSchedulesRoutine.facilityId,
      scheduledDate: inspectionSchedulesRoutine.scheduledDate,
      status: inspectionSchedulesRoutine.status,
      batchId: inspectionSchedulesRoutine.batchId,
      createdAt: inspectionSchedulesRoutine.createdAt,
    })
    .from(inspectionSchedulesRoutine)
    .where(
      and(
        inArray(inspectionSchedulesRoutine.facilityId, facilityIds),
        ne(inspectionSchedulesRoutine.status, "CANCELLED")
      )
    )
    .orderBy(desc(inspectionSchedulesRoutine.createdAt));

  const latestScheduleByFacility = new Map<
    string,
    (typeof existingSchedules)[number]
  >();
  for (const sch of existingSchedules ?? []) {
    if (sch?.facilityId && !latestScheduleByFacility.has(sch.facilityId)) {
      latestScheduleByFacility.set(sch.facilityId, sch);
    }
  }

  const candidates: RoutineCandidateFacility[] = [];

  for (const fac of facilityRows) {
    if (!fac?.facilityId) continue;

    const existingSch = latestScheduleByFacility.get(fac.facilityId);

    if (
      excludeAlreadyScheduled &&
      existingSch &&
      (existingSch.status === "SCHEDULED" ||
        existingSch.status === "IN_PROGRESS")
    ) {
      continue;
    }

    const effectiveRating = fac.currentRiskRating || null;
    const effectiveNextDate = toDateOnlyString(fac.nextInspectionDate);

    if (startDate && effectiveNextDate && effectiveNextDate < startDate) {
      continue;
    }
    if (endDate && effectiveNextDate && effectiveNextDate > endDate) {
      continue;
    }

    candidates.push({
      facilityId: fac.facilityId,
      facilityName: fac.facilityName || "Unnamed Facility",
      facilityAddress: fac.facilityAddress || "",
      facilityType: fac.facilityType ?? null,
      country: fac.country ?? null,
      companyId: fac.companyId ?? null,
      companyName: fac.companyName || fac.facilityName || "Unnamed Facility",
      riskRating: effectiveRating,
      riskRank: getRiskPriorityRank(effectiveRating),
      nextInspectionDate: effectiveNextDate,
      latestAssessmentId: null,
      latestAssessmentSource: null,
      existingScheduleId: existingSch?.id ?? null,
      existingScheduledDate: toDateOnlyString(existingSch?.scheduledDate),
      existingScheduleStatus: existingSch?.status ?? null,
      existingBatchId: existingSch?.batchId ?? null,
    });
  }

  // Sort by Risk Tier (C -> B -> A -> other), then nextInspectionDate ascending
  candidates.sort((a, b) => {
    if (a.riskRank !== b.riskRank) {
      return a.riskRank - b.riskRank;
    }
    if (a.nextInspectionDate && b.nextInspectionDate) {
      return a.nextInspectionDate.localeCompare(b.nextInspectionDate);
    }
    if (a.nextInspectionDate && !b.nextInspectionDate) return -1;
    if (!a.nextInspectionDate && b.nextInspectionDate) return 1;
    return a.companyName.localeCompare(b.companyName);
  });

  return candidates;
}

/**
 * Creates or updates a routine inspection batch, upserts routine schedule rows,
 * syncs routine inspection team assignments, and rolls batch workflow back to
 * DDD_SCHEDULE_ROUTING when an existing batch is modified.
 */
export async function processRoutineInspectionBatch({
  batchId,
  updates = [],
  activeScheduleIds = [],
  startDate,
  endDate,
  userId,
  remarks,
}: ProcessRoutineBatchParams) {
  let targetBatchId = batchId;
  const now = new Date();
  const safeUpdates = Array.isArray(updates) ? updates : [];
  const safeActiveScheduleIds = Array.isArray(activeScheduleIds)
    ? activeScheduleIds
    : [];

  const dddStep = inspectionScheduleBatchWorkflow.steps.DDD_SCHEDULE_ROUTING;

  const allScheduledDates = safeUpdates
    .map((u) => u.scheduledDate)
    .filter(Boolean);
  const calculatedStartDate =
    allScheduledDates.length > 0
      ? allScheduledDates.reduce(
          (min, d) => (d < min ? d : min),
          allScheduledDates[0]
        )
      : startDate;
  const calculatedEndDate =
    allScheduledDates.length > 0
      ? allScheduledDates.reduce(
          (max, d) => (d > max ? d : max),
          allScheduledDates[0]
        )
      : endDate;

  let resolvedStatus: string = dddStep.statusLabel;
  let resolvedCurrentPoint: string = dddStep.currentPoint;

  // 1. Resolve or create schedule_batches_routine container
  if (!targetBatchId) {
    if (safeActiveScheduleIds.length > 0) {
      const [linked] = await db
        .select({ batchId: inspectionSchedulesRoutine.batchId })
        .from(inspectionSchedulesRoutine)
        .where(
          and(
            inArray(inspectionSchedulesRoutine.id, safeActiveScheduleIds),
            sql`${inspectionSchedulesRoutine.batchId} IS NOT NULL`
          )
        )
        .limit(1);

      if (linked?.batchId) {
        targetBatchId = linked.batchId;
      }
    }

    if (!targetBatchId) {
      const [existingBatch] = await db
        .select({ id: scheduleBatchesRoutine.id })
        .from(scheduleBatchesRoutine)
        .where(
          and(
            eq(scheduleBatchesRoutine.startDate, startDate),
            eq(scheduleBatchesRoutine.endDate, endDate)
          )
        )
        .limit(1);

      if (existingBatch) {
        targetBatchId = existingBatch.id;
      }
    }

    if (!targetBatchId) {
      const batchRef = `ROUTINE-BATCH-${calculatedStartDate}-${calculatedEndDate}-${Date.now().toString(36)}`;
      const [createdBatch] = await db
        .insert(scheduleBatchesRoutine)
        .values({
          batchReference: batchRef,
          title: `Routine GMP Inspection Schedule (${calculatedStartDate} to ${calculatedEndDate})`,
          startDate: calculatedStartDate,
          endDate: calculatedEndDate,
          status: dddStep.statusLabel,
          currentPoint: dddStep.currentPoint,
          history: [
            {
              action: "BATCH_CREATED",
              actorId: userId,
              toStatus: dddStep.statusLabel,
              toPoint: dddStep.currentPoint,
              remarks: remarks?.trim() || "Created routine inspection batch.",
              timestamp: now.toISOString(),
            },
          ],
        })
        .returning({
          id: scheduleBatchesRoutine.id,
          status: scheduleBatchesRoutine.status,
          currentPoint: scheduleBatchesRoutine.currentPoint,
        });

      targetBatchId = createdBatch.id;
      resolvedStatus = createdBatch.status;
      resolvedCurrentPoint = createdBatch.currentPoint;
    }
  }

  // 2. Transactional upsert of schedules + team assignments + batch unlinking + workflow rollback
  const savedScheduleIds = await db.transaction(async (tx) => {
    const keptIds: string[] = [];

    for (const item of safeUpdates) {
      let currentScheduleId = item.scheduleId || null;

      if (!currentScheduleId && item.facilityId) {
        const [existingSchedule] = await tx
          .select({ id: inspectionSchedulesRoutine.id })
          .from(inspectionSchedulesRoutine)
          .where(
            and(
              eq(inspectionSchedulesRoutine.facilityId, item.facilityId),
              sql`${inspectionSchedulesRoutine.status} IN ('PENDING_SCHEDULE', 'SCHEDULED')`
            )
          )
          .orderBy(desc(inspectionSchedulesRoutine.createdAt))
          .limit(1);

        if (existingSchedule) {
          currentScheduleId = existingSchedule.id;
        }
      }

      const [fac] = await tx
        .select({
          currentRiskRating: facilities.currentRiskRating,
          nextInspectionDate: facilities.nextInspectionDate,
        })
        .from(facilities)
        .where(eq(facilities.id, item.facilityId))
        .limit(1);

      const resolvedRiskRating =
        item.riskRating ?? fac?.currentRiskRating ?? null;

      const resolvedNextDate =
        item.nextInspectionDate ??
        toDateOnlyString(fac?.nextInspectionDate) ??
        null;

      if (currentScheduleId) {
        if (
          safeActiveScheduleIds.length > 0 &&
          !safeActiveScheduleIds.includes(currentScheduleId)
        ) {
          continue;
        }

        await tx
          .update(inspectionSchedulesRoutine)
          .set({
            riskRating: resolvedRiskRating,
            scheduledDate: item.scheduledDate,
            nextInspectionDate: resolvedNextDate,
            status: item.status || "SCHEDULED",
            batchId: targetBatchId,
            details: sql`
              COALESCE(${inspectionSchedulesRoutine.details}, '{}'::jsonb)
              || ${JSON.stringify({
                ...(item.driver !== undefined
                  ? { assignedDriver: item.driver }
                  : {}),
                ...(item.inspectionType !== undefined
                  ? { inspectionType: item.inspectionType }
                  : {}),
              })}::jsonb
            `,
            updatedAt: now,
          })
          .where(eq(inspectionSchedulesRoutine.id, currentScheduleId));
      } else {
        const [inserted] = await tx
          .insert(inspectionSchedulesRoutine)
          .values({
            facilityId: item.facilityId,
            riskRating: resolvedRiskRating,
            scheduledDate: item.scheduledDate,
            nextInspectionDate: resolvedNextDate,
            status: item.status || "SCHEDULED",
            createdBy: userId,
            batchId: targetBatchId,
            details: {
              assignedDriver: item.driver || "",
              inspectionType: item.inspectionType || "Routine GMP Inspection",
            },
          })
          .returning({ id: inspectionSchedulesRoutine.id });

        currentScheduleId = inserted.id;
      }

      keptIds.push(currentScheduleId);

      // Sync team assignments
      await tx
        .delete(inspectionTeamAssignmentsRoutine)
        .where(
          eq(inspectionTeamAssignmentsRoutine.scheduleId, currentScheduleId)
        );

      if (Array.isArray(item.inspectors) && item.inspectors.length > 0) {
        const uniqueTeam = Array.from(
          new Map(
            item.inspectors.map((ins) => [ins.inspectorId, ins])
          ).values()
        );

        await tx.insert(inspectionTeamAssignmentsRoutine).values(
          uniqueTeam.map((ins) => ({
            scheduleId: currentScheduleId!,
            inspectorId: ins.inspectorId,
            role: ins.role,
          }))
        );
      }
    }

    // Unlink any schedules previously in this batch that were removed
    if (targetBatchId) {
      const unlinkFilters = [
        eq(inspectionSchedulesRoutine.batchId, targetBatchId),
      ];
      if (keptIds.length > 0) {
        unlinkFilters.push(notInArray(inspectionSchedulesRoutine.id, keptIds));
      }

      await tx
        .update(inspectionSchedulesRoutine)
        .set({
          batchId: null,
          status: "PENDING_SCHEDULE",
          updatedAt: now,
        })
        .where(and(...unlinkFilters));

      const [existingBatch] = await tx
        .select({
          status: scheduleBatchesRoutine.status,
          currentPoint: scheduleBatchesRoutine.currentPoint,
          history: scheduleBatchesRoutine.history,
        })
        .from(scheduleBatchesRoutine)
        .where(eq(scheduleBatchesRoutine.id, targetBatchId))
        .limit(1);

      const prevHistory = Array.isArray(existingBatch?.history)
        ? (existingBatch.history as any[])
        : [];

      const shouldRollback =
        existingBatch &&
        (existingBatch.currentPoint !== dddStep.currentPoint ||
          existingBatch.status ===
            inspectionScheduleBatchWorkflow.statuses.REWORK_REQUIRED ||
          existingBatch.status ===
            inspectionScheduleBatchWorkflow.statuses.INSPECTION_SCHEDULED ||
          existingBatch.status ===
            inspectionScheduleBatchWorkflow.statuses.APPROVED);

      resolvedStatus = dddStep.statusLabel;
      resolvedCurrentPoint = dddStep.currentPoint;

      const historyEntry = shouldRollback
        ? {
            action: "BATCH_UPDATED_ROLLED_BACK",
            actorId: userId,
            fromStatus: existingBatch.status,
            fromPoint: existingBatch.currentPoint,
            toStatus: dddStep.statusLabel,
            toPoint: dddStep.currentPoint,
            remarks:
              remarks?.trim() ||
              "Batch modified and saved; rolled back to Divisional Deputy Director IRSD Routing for re-recommendation.",
            timestamp: now.toISOString(),
          }
        : {
            action: "BATCH_UPDATED",
            actorId: userId,
            toStatus: dddStep.statusLabel,
            toPoint: dddStep.currentPoint,
            remarks: remarks?.trim() || "Batch schedule and assignments updated.",
            timestamp: now.toISOString(),
          };

      await tx
        .update(scheduleBatchesRoutine)
        .set({
          startDate: calculatedStartDate,
          endDate: calculatedEndDate,
          title: `Routine GMP Inspection Schedule (${calculatedStartDate} to ${calculatedEndDate})`,
          status: dddStep.statusLabel,
          currentPoint: dddStep.currentPoint,
          history: [...prevHistory, historyEntry],
          updatedAt: now,
        })
        .where(eq(scheduleBatchesRoutine.id, targetBatchId));
    }

    return keptIds;
  });

  return {
    targetBatchId,
    scheduledCount: savedScheduleIds.length,
    scheduleIds: savedScheduleIds,
    startDate: calculatedStartDate,
    endDate: calculatedEndDate,
    status: resolvedStatus,
    currentPoint: resolvedCurrentPoint,
  };
}