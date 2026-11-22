// @/app/api/LocalInspectionReports/DG/schedule/dg-action/route.ts
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  scheduleBatches,
  inspectionSchedules,
  applications,
  qmsTimelines,
} from "@/db/schema";
import { eq, inArray, and, isNull, sql } from "drizzle-orm";
import { prsInspectionWorkflow } from "@/config/workflows/prsInspectionWorkflow";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { batchId, action, comments, userId, userRole } = body;

    if (!batchId || !action) {
      return NextResponse.json(
        { success: false, error: "Missing required DG action payload parameters." },
        { status: 400 }
      );
    }

    const [batch] = await db
      .select()
      .from(scheduleBatches)
      .where(eq(scheduleBatches.id, batchId));

    if (!batch) {
      return NextResponse.json(
        { success: false, error: "Target schedule batch record not found." },
        { status: 404 }
      );
    }

    const currentHistory = Array.isArray(batch.history) ? batch.history : [];
    const now = new Date();

    const getBatchApplicationIds = async (tx: any, targetBatchId: string) => {
      const scheduledItems = await tx
        .select({ applicationId: inspectionSchedules.applicationId })
        .from(inspectionSchedules)
        .where(eq(inspectionSchedules.batchId, targetBatchId));

      return scheduledItems
        .map((item: any) => item.applicationId)
        .filter((id: any): id is number => id !== null);
    };

    // --- ACTION 1: DG APPROVE SCHEDULE ---
    if (action === "APPROVE") {
      const finalStep = prsInspectionWorkflow.steps.NOMINATION_DISSEMINATION;

      const newHistoryEntry = {
        action: "DG_SCHEDULE_APPROVED",
        actorRole: userRole || "Director General",
        actorId: userId || "DG_OFFICE",
        comments:
          comments ||
          "Approved by Director General. Authorized for PRS nomination letter dissemination.",
        signatureAsset: "/DG_SIGN.png",
        timestamp: now.toISOString(),
      };

      await db.transaction(async (tx) => {
        await tx
          .update(scheduleBatches)
          .set({
            status: prsInspectionWorkflow.statuses.APPROVED,
            currentPoint: finalStep.currentPoint,
            history: [...currentHistory, newHistoryEntry],
            updatedAt: now,
          })
          .where(eq(scheduleBatches.id, batchId));

        const applicationIds = await getBatchApplicationIds(tx, batchId);

        if (applicationIds.length > 0) {
          await tx
            .update(qmsTimelines)
            .set({ endTime: now })
            .where(
              and(
                inArray(qmsTimelines.applicationId, applicationIds),
                isNull(qmsTimelines.endTime)
              )
            );

          for (const appId of applicationIds) {
            await tx.insert(qmsTimelines).values({
              applicationId: appId,
              point: finalStep.currentPoint,
              division: finalStep.division,
              startTime: now,
              details: {
                routed_from: prsInspectionWorkflow.steps.DG_SCHEDULE.key,
                assigned_role: finalStep.role,
                dg_remarks: comments,
                nomination_letters_unlocked: true,
              },
            });
          }

          await tx
            .update(applications)
            .set({
              currentPoint: finalStep.currentPoint,
              status: prsInspectionWorkflow.statuses.APPROVED,
              details: sql`jsonb_set(
                COALESCE(${applications.details}, '{}'::jsonb),
                '{inspectionWorkflowMeta,currentStepKey}',
                ${JSON.stringify(finalStep.key)}::jsonb
              )`,
              updatedAt: now,
            })
            .where(inArray(applications.id, applicationIds));
        }
      });

      return NextResponse.json({
        success: true,
        message:
          "Schedule approved by DG. Director PRS can now disseminate Nomination Letters.",
      });
    }

    // --- ACTION 2: RETURN TO PRS_REVIEW ---
    if (action === "RETURN_TO_PRS") {
      const prsReviewStep = prsInspectionWorkflow.steps.PRS_REVIEW;

      const newHistoryEntry = {
        action: "DG_RETURNED_TO_PRS_REVIEW",
        actorRole: userRole || "Director General",
        actorId: userId || "DG_OFFICE",
        comments: comments || "Returned to Director PRS for review and adjustment.",
        timestamp: now.toISOString(),
      };

      await db.transaction(async (tx) => {
        await tx
          .update(scheduleBatches)
          .set({
            status: "REWORK_REQUIRED",
            currentPoint: prsReviewStep.currentPoint,
            history: [...currentHistory, newHistoryEntry],
            updatedAt: now,
          })
          .where(eq(scheduleBatches.id, batchId));

        const applicationIds = await getBatchApplicationIds(tx, batchId);

        if (applicationIds.length > 0) {
          await tx
            .update(qmsTimelines)
            .set({ endTime: now })
            .where(
              and(
                inArray(qmsTimelines.applicationId, applicationIds),
                isNull(qmsTimelines.endTime)
              )
            );

          for (const appId of applicationIds) {
            await tx.insert(qmsTimelines).values({
              applicationId: appId,
              point: prsReviewStep.currentPoint,
              division: prsReviewStep.division,
              startTime: now,
              details: {
                routed_from: prsInspectionWorkflow.steps.DG_SCHEDULE.key,
                assigned_role: prsReviewStep.role,
                dg_directive: comments,
              },
            });
          }

          await tx
            .update(applications)
            .set({
              currentPoint: prsReviewStep.currentPoint,
              status: "REWORK_REQUIRED",
              details: sql`jsonb_set(
                COALESCE(${applications.details}, '{}'::jsonb),
                '{inspectionWorkflowMeta,currentStepKey}',
                ${JSON.stringify(prsReviewStep.key)}::jsonb
              )`,
              updatedAt: now,
            })
            .where(inArray(applications.id, applicationIds));
        }
      });

      return NextResponse.json({
        success: true,
        message: "Schedule batch returned to Director PRS (PRS_REVIEW) for rework.",
      });
    }

    return NextResponse.json(
      { success: false, error: "Invalid DG action type." },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("DG Action Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal server error." },
      { status: 500 }
    );
  }
}