import { NextResponse } from "next/server";
import { db } from "@/db";
import { scheduleBatchesRoutine } from "@/db/schema";
import { eq } from "drizzle-orm";
import { createClient } from "@/utils/supabase/server";
import { inspectionScheduleBatchWorkflow } from "@/config/workflows/inspectionScheduleBatchWorkflow";
import {
  sendRoutineBatchApprovalEmails,
  type RoutineApprovalMailResult,
} from "@/lib/LocalInspectionReports/sendRoutineBatchApprovalEmails";

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { batchId, decision, remarks, comments } = body as {
      batchId?: string;
      decision?: "APPROVE" | "REWORK";
      remarks?: string;
      comments?: string;
    };

    if (!batchId || (decision !== "APPROVE" && decision !== "REWORK")) {
      return NextResponse.json(
        {
          success: false,
          error: "batchId and valid decision (APPROVE | REWORK) are required.",
        },
        { status: 400 }
      );
    }

    const rawComment =
      typeof remarks === "string"
        ? remarks
        : typeof comments === "string"
          ? comments
          : "";
    const trimmedComment = rawComment.trim();

    if (decision === "REWORK" && !trimmedComment) {
      return NextResponse.json(
        {
          success: false,
          error: "Remarks are required when returning a batch for rework.",
        },
        { status: 400 }
      );
    }

    const [existing] = await db
      .select({
        id: scheduleBatchesRoutine.id,
        status: scheduleBatchesRoutine.status,
        currentPoint: scheduleBatchesRoutine.currentPoint,
        history: scheduleBatchesRoutine.history,
      })
      .from(scheduleBatchesRoutine)
      .where(eq(scheduleBatchesRoutine.id, batchId))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Routine schedule batch not found." },
        { status: 404 }
      );
    }

    const targetStep =
      decision === "APPROVE"
        ? inspectionScheduleBatchWorkflow.steps.INSPECTION_SCHEDULED
        : inspectionScheduleBatchWorkflow.steps.REWORK_REQUIRED;

    const now = new Date();
    const prevHistory = Array.isArray(existing.history)
      ? (existing.history as any[])
      : [];

    const cleanComment =
      trimmedComment ||
      (decision === "APPROVE"
        ? "Approved by Director."
        : "Returned for rework.");

    const entry = {
      action:
        decision === "APPROVE" ? "APPROVED_BY_DIRECTOR" : "RETURNED_FOR_REWORK",
      actorId: user.id,
      actorRole: "Director",
      actorName: user.user_metadata?.name || user.email || "Director",
      fromStatus: existing.status,
      fromPoint: existing.currentPoint,
      toStatus: targetStep.statusLabel,
      toPoint: targetStep.currentPoint,
      fromStep: existing.currentPoint,
      toStep: targetStep.currentPoint,
      comments: cleanComment,
      remarks: cleanComment,
      timestamp: now.toISOString(),
    };

    const [updated] = await db
      .update(scheduleBatchesRoutine)
      .set({
        status: targetStep.statusLabel,
        currentPoint: targetStep.currentPoint,
        endorsedBy: user.id,
        history: [...prevHistory, entry],
        updatedAt: now,
      })
      .where(eq(scheduleBatchesRoutine.id, batchId))
      .returning({
        id: scheduleBatchesRoutine.id,
        status: scheduleBatchesRoutine.status,
        currentPoint: scheduleBatchesRoutine.currentPoint,
      });

    if (decision === "APPROVE") {
      let mailSummary: RoutineApprovalMailResult | null = null;
      try {
        mailSummary = await sendRoutineBatchApprovalEmails(batchId, {
          notifyOversight: true,
          remarks: cleanComment,
        });
      } catch (mailErr) {
        console.error("Routine batch approval email error:", mailErr);
      }

      return NextResponse.json({
        success: true,
        batch: updated,
        mailSummary,
        message: "Routine batch approved.",
      });
    }

    return NextResponse.json({
      success: true,
      batch: updated,
      message: "Routine batch returned for rework.",
    });
  } catch (error: any) {
    console.error("Routine batch decision error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to record decision." },
      { status: 500 }
    );
  }
}