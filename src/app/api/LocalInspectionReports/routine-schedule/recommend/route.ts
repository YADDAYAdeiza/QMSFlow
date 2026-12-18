import { NextResponse } from "next/server";
import { db } from "@/db";
import { scheduleBatchesRoutine } from "@/db/schema";
import { eq } from "drizzle-orm";
import { createClient } from "@/utils/supabase/server";
import { inspectionScheduleBatchWorkflow } from "@/config/workflows/inspectionScheduleBatchWorkflow";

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
    const { batchId, remarks } = body as { batchId?: string; remarks?: string };

    if (!batchId) {
      return NextResponse.json(
        { success: false, error: "Missing batchId." },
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

    const nextStep = inspectionScheduleBatchWorkflow.steps.SCHEDULE_DRAFT;
    const now = new Date();
    const prevHistory = Array.isArray(existing.history)
      ? (existing.history as any[])
      : [];

    const cleanComments =
      remarks?.trim() || "Recommended for Director approval.";

    const newEntry = {
      action: "RECOMMENDED_FOR_APPROVAL",
      actorId: user.id,
      actorRole: "Divisional Deputy Director",
      actorName:
        user.user_metadata?.name || user.email || "Divisional Deputy Director",
      fromStatus: existing.status,
      fromPoint: existing.currentPoint,
      toStatus: nextStep.statusLabel,
      toPoint: nextStep.currentPoint,
      fromStep: existing.currentPoint,
      toStep: nextStep.currentPoint,
      comments: cleanComments,
      remarks: cleanComments,
      timestamp: now.toISOString(),
    };

    const [updated] = await db
      .update(scheduleBatchesRoutine)
      .set({
        status: nextStep.statusLabel,
        currentPoint: nextStep.currentPoint,
        endorsedBy: user.id,
        history: [...prevHistory, newEntry],
        updatedAt: now,
      })
      .where(eq(scheduleBatchesRoutine.id, batchId))
      .returning({
        id: scheduleBatchesRoutine.id,
        status: scheduleBatchesRoutine.status,
        currentPoint: scheduleBatchesRoutine.currentPoint,
      });

    return NextResponse.json({
      success: true,
      batch: updated,
      message: "Routine batch recommended for Director approval.",
    });
  } catch (error: any) {
    console.error("Recommend routine batch error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Failed to recommend routine batch.",
      },
      { status: 500 }
    );
  }
}