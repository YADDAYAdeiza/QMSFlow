import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { getRoutineInspectionCandidates } from "@/lib/LocalInspectionReports/services/routineInspectionBatchService";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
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

    const { searchParams } = new URL(req.url);
    const startDate = searchParams.get("startDate") || undefined;
    const endDate = searchParams.get("endDate") || undefined;
    const excludeAlreadyScheduled =
      searchParams.get("excludeAlreadyScheduled") === "true";
    const riskRatingsParam = searchParams.get("riskRatings");
    const riskRatings = riskRatingsParam
      ? riskRatingsParam
          .split(",")
          .map((r) => r.trim().toUpperCase())
          .filter(Boolean)
      : undefined;

    const candidates = await getRoutineInspectionCandidates({
      startDate,
      endDate,
      excludeAlreadyScheduled,
      riskRatings,
    });

    return NextResponse.json({
      success: true,
      count: candidates.length,
      candidates,
    });
  } catch (error: any) {
    console.error("Routine candidates route error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Failed to load routine inspection candidates.",
      },
      { status: 500 }
    );
  }
}