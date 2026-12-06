import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  scheduleBatches,
  inspectionSchedules,
  inspectionTeamAssignments,
  applications,
} from "@/db/schema";
import { inArray } from "drizzle-orm";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { applicationId, scheduledDate, inspectors, facilities, title } = body;

    const facilitiesId = Array.isArray(facilities)
      ? facilities.map((id) => String(id).trim()).filter(Boolean)
      : [];

    console.log("📥 [Server POST /batch] Incoming payload:", {
      facilitiesId,
      count: facilitiesId.length,
      applicationId,
      scheduledDate,
      title,
      inspectorsCount: Array.isArray(inspectors) ? inspectors.length : 0,
    });

    const targetAppIds: number[] = [];

    const addAppId = (val: unknown) => {
      const num = Number(val);
      if (
        val !== null &&
        val !== undefined &&
        val !== "" &&
        !Number.isNaN(num) &&
        !targetAppIds.includes(num)
      ) {
        targetAppIds.push(num);
      }
    };

    await db.transaction(async (tx) => {
      // 1. Support single applicationId if provided directly
      if (applicationId) {
        addAppId(applicationId);
      }

      // 2. Resolve facility UUIDs against applications.facilityId
      if (facilitiesId.length > 0) {
        const matchingApps = await tx
          .select({ id: applications.id })
          .from(applications)
          .where(inArray(applications.facilityId, facilitiesId));

        for (const app of matchingApps) {
          addAppId(app.id);
        }
      }

      console.log("🎯 [Server POST /batch] Resolved targetAppIds:", {
        targetAppIds,
        resolvedCount: targetAppIds.length,
      });

      if (targetAppIds.length === 0) {
        throw new Error(
          "Batch Creation Failed: No valid applications found for the selected facilities."
        );
      }

      // 3. Clean up any existing active schedules for these specific applications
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

      // 4. Generate a unique batch reference string
      const batchReference = `BATCH-${Date.now()}`;

      // 5. Create the schedule batch record
      const [newBatch] = await tx
        .insert(scheduleBatches)
        .values({
          batchReference,
          title: title || `Inspection Batch - ${new Date().toLocaleDateString()}`,
          startDate: scheduledDate,
          endDate: scheduledDate,
          status: "SCHEDULED",
          createdAt: new Date(),
        })
        .returning({ id: scheduleBatches.id });

      // 6. Insert individual schedules and team assignments for each target application
      for (const appId of targetAppIds) {
        const [newSchedule] = await tx
          .insert(inspectionSchedules)
          .values({
            batchId: newBatch.id,
            applicationId: appId,
            scheduledDate,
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
      message: "Inspection schedule successfully created and dispatched!",
    });
  } catch (error: any) {
    console.error("Batch Creation Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}