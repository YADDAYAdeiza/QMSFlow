import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import {
  processRoutineInspectionBatch,
  RoutineBatchUpdateItem,
} from "@/lib/LocalInspectionReports/services/routineInspectionBatchService";

export async function PUT(req: Request) {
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
    const {
      batchId,
      updates,
      activeScheduleIds,
      startDate,
      endDate,
      remarks,
    } = body as {
      batchId?: string;
      updates?: RoutineBatchUpdateItem[];
      activeScheduleIds?: string[];
      startDate?: string;
      endDate?: string;
      remarks?: string;
    };

    if (!Array.isArray(updates) || updates.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "At least one routine schedule item is required in updates.",
        },
        { status: 400 }
      );
    }

    for (const item of updates) {
      if (!item.facilityId || !item.scheduledDate) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Each routine schedule item must include both facilityId and scheduledDate.",
          },
          { status: 400 }
        );
      }
    }

    const resolvedStartDate =
      startDate ||
      updates.map((u) => u.scheduledDate).sort()[0] ||
      new Date().toISOString().slice(0, 10);

    const resolvedEndDate =
      endDate ||
      updates.map((u) => u.scheduledDate).sort().slice(-1)[0] ||
      resolvedStartDate;

    const result = await processRoutineInspectionBatch({
      batchId,
      updates,
      activeScheduleIds: activeScheduleIds || [],
      startDate: resolvedStartDate,
      endDate: resolvedEndDate,
      userId: user.id,
      remarks,
    });

    return NextResponse.json({
      success: true,
      batchId: result.targetBatchId,
      scheduledCount: result.scheduledCount,
      scheduleIds: result.scheduleIds,
      startDate: result.startDate,
      endDate: result.endDate,
      status: result.status,
      currentPoint: result.currentPoint,
      message: "Routine inspection batch saved successfully.",
    });
  } catch (error: any) {
    console.error("Routine batch-update route error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Failed to process routine inspection batch.",
      },
      { status: 500 }
    );
  }
}