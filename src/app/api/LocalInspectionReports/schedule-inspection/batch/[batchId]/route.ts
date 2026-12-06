import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  scheduleBatches,
  inspectionSchedules,
  inspectionTeamAssignments,
  applications,
} from "@/db/schema";
import { eq, inArray } from "drizzle-orm";
import { inspectionScheduleBatchWorkflow } from "@/config/workflows/inspectionScheduleBatchWorkflow";

interface RouteParams {
  params: Promise<{ batchId: string }>;
}

export async function PATCH(request: Request, { params }: RouteParams) {
  try {
    const resolvedParams = await params;
    const batchId = resolvedParams?.batchId;
    const body = await request.json();
    const { title, startDate, endDate, inspectors, facilities } = body;

    if (!batchId) {
      return NextResponse.json(
        { success: false, error: "Batch ID is required." },
        { status: 400 }
      );
    }

    const draftStep = inspectionScheduleBatchWorkflow.steps.SCHEDULE_DRAFT;

    await db.transaction(async (tx) => {
      // 1. Capture existing schedules & application IDs for this batch BEFORE cleanup
      const existingBatchSchedules = await tx
        .select({
          id: inspectionSchedules.id,
          applicationId: inspectionSchedules.applicationId,
        })
        .from(inspectionSchedules)
        .where(eq(inspectionSchedules.batchId, batchId));

      const previousAppIds = Array.from(
        new Set(
          existingBatchSchedules
            .map((s) => s.applicationId)
            .filter((id): id is number => id !== null && id !== undefined)
        )
      );

      // 2. Update batch main details and reset workflow back to draft for review
      await tx
        .update(scheduleBatches)
        .set({
          title: title || `Inspection Batch`,
          startDate,
          endDate,
          status: draftStep.statusLabel,
          currentPoint: draftStep.currentPoint,
          updatedAt: new Date(),
        })
        .where(eq(scheduleBatches.id, batchId));

      // 3. Surgical Facility UUID Resolution
      let targetAppIds: number[] = [];
      if (Array.isArray(facilities) && facilities.length > 0) {
        const parsedFacilityIds = facilities.map((id) => String(id)).filter(Boolean);

        if (parsedFacilityIds.length > 0) {
          const matchingApps = await tx
            .select({ id: applications.id })
            .from(applications)
            .where(inArray(applications.facilityId, parsedFacilityIds));

          targetAppIds = Array.from(new Set(matchingApps.map((app) => app.id)));
        }
      }

      // 🛡️ CRITICAL GUARD: Never allow an update that results in zero schedules (orphaned batch shell)
      if (targetAppIds.length === 0) {
        throw new Error(
          "Batch Update Failed: The selected facilities do not map to any active regulatory applications."
        );
      }

      // 4. Identify any applications removed from this batch and restore their archived state
      const removedAppIds = previousAppIds.filter((id) => !targetAppIds.includes(id));
      if (removedAppIds.length > 0) {
        await tx
          .update(applications)
          .set({
            currentPoint: "Report Approved and Archived",
            status: "APPROVED_AND_ARCHIVED",
          })
          .where(inArray(applications.id, removedAppIds));
      }

      // 5. Clean up stale schedules for this batch ID or target apps
      const batchSchedIds = existingBatchSchedules.map((s) => s.id);
      if (batchSchedIds.length > 0) {
        await tx
          .delete(inspectionTeamAssignments)
          .where(inArray(inspectionTeamAssignments.scheduleId, batchSchedIds));
        await tx
          .delete(inspectionSchedules)
          .where(eq(inspectionSchedules.batchId, batchId));
      }

      const conflictingSchedules = await tx
        .select({ id: inspectionSchedules.id })
        .from(inspectionSchedules)
        .where(inArray(inspectionSchedules.applicationId, targetAppIds));

      const confScheduleIds = conflictingSchedules.map((s) => s.id);
      if (confScheduleIds.length > 0) {
        await tx
          .delete(inspectionTeamAssignments)
          .where(inArray(inspectionTeamAssignments.scheduleId, confScheduleIds));
        await tx
          .delete(inspectionSchedules)
          .where(inArray(inspectionSchedules.applicationId, targetAppIds));
      }

      // 6. Insert fresh schedules and team assignments
      for (const appId of targetAppIds) {
        const [newSchedule] = await tx
          .insert(inspectionSchedules)
          .values({
            batchId,
            applicationId: appId,
            scheduledDate: startDate,
            status: "SCHEDULED",
          })
          .returning({ id: inspectionSchedules.id });

        if (Array.isArray(inspectors)) {
          for (const ins of inspectors) {
            await tx.insert(inspectionTeamAssignments).values({
              scheduleId: newSchedule.id,
              inspectorId: ins.inspectorId,
              role: ins.role,
            });
          }
        }
      }
    });

    return NextResponse.json({
      success: true,
      message: "Inspection batch successfully updated and resubmitted!",
    });
  } catch (error: any) {
    console.error("Batch Patch Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  try {
    const resolvedParams = await params;
    const batchId = resolvedParams?.batchId;

    if (!batchId) {
      return NextResponse.json(
        { success: false, error: "Batch ID is required." },
        { status: 400 }
      );
    }

    await db.transaction(async (tx) => {
      // 1. Find all schedules linked to this batch
      const batchSchedules = await tx
        .select({
          id: inspectionSchedules.id,
          applicationId: inspectionSchedules.applicationId,
        })
        .from(inspectionSchedules)
        .where(eq(inspectionSchedules.batchId, batchId));

      const scheduleIds = batchSchedules.map((s) => s.id);
      const appIds = Array.from(
        new Set(
          batchSchedules
            .map((s) => s.applicationId)
            .filter((id): id is number => id !== null && id !== undefined)
        )
      );

      // 2. Delete team assignments & schedules for this batch
      if (scheduleIds.length > 0) {
        await tx
          .delete(inspectionTeamAssignments)
          .where(inArray(inspectionTeamAssignments.scheduleId, scheduleIds));

        await tx
          .delete(inspectionSchedules)
          .where(inArray(inspectionSchedules.id, scheduleIds));
      }

      // 3. Restore linked applications back to Report Approved and Archived
      if (appIds.length > 0) {
        await tx
          .update(applications)
          .set({
            currentPoint: "Report Approved and Archived",
            status: "APPROVED_AND_ARCHIVED",
          })
          .where(inArray(applications.id, appIds));
      }

      // 4. Delete the batch record itself (no audit trail kept)
      await tx.delete(scheduleBatches).where(eq(scheduleBatches.id, batchId));
    });

    return NextResponse.json({
      success: true,
      message: "Batch deleted and linked applications restored to archived status.",
    });
  } catch (error: any) {
    console.error("Batch Delete/Reset Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}