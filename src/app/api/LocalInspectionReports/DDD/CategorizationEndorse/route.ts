import { NextResponse } from "next/server";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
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

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const appId = searchParams.get("appId");

    if (!appId) {
      return NextResponse.json(
        { success: false, error: "Missing applicationId." },
        { status: 400 }
      );
    }

    const appIdNum = Number(appId);

    const [assessment] = await db
      .select()
      .from(riskAssessments)
      .where(eq(riskAssessments.applicationId, appIdNum));

    const [lastReviewerRow] = await db
      .select({
        staffId: qmsTimelines.staffId,
        point: qmsTimelines.point,
      })
      .from(qmsTimelines)
      .where(
        and(
          eq(qmsTimelines.applicationId, appIdNum),
          isNotNull(qmsTimelines.staffId)
        )
      )
      .orderBy(desc(qmsTimelines.startTime), desc(qmsTimelines.id))
      .limit(1);

    return NextResponse.json({
      success: true,
      riskAssessment: assessment || null,
      assignedStaffId: lastReviewerRow?.staffId ?? null,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const { applicationId, facilityId, action, remarks } = await req.json();

    if (!applicationId || !action) {
      return NextResponse.json(
        { success: false, error: "Missing required parameters." },
        { status: 400 }
      );
    }

    if (action !== "ENDORSE" && action !== "REWORK") {
      return NextResponse.json(
        { success: false, error: "Invalid action. Expected ENDORSE or REWORK." },
        { status: 400 }
      );
    }

    const appIdNum = Number(applicationId);
    const currentStep =
      facilityCategorizationWorkflow.steps.DDD_CATEGORIZATION_ENDORSEMENT;

    const nextStepKey =
      action === "ENDORSE" ? currentStep.nextStepKey : currentStep.prevStepKey;
    const nextStep =
      nextStepKey ? facilityCategorizationWorkflow.steps[nextStepKey] : null;

    if (!nextStep) {
      return NextResponse.json(
        { success: false, error: "Target workflow step not configured." },
        { status: 500 }
      );
    }

    const now = new Date();
    const trimmedRemarks = typeof remarks === "string" ? remarks.trim() : "";

    const { appRecord, assignedStaffId } = await db.transaction(async (tx) => {
      // 1. Close active QMS timeline entry for DDD Endorsement
      await tx
        .update(qmsTimelines)
        .set({ endTime: now })
        .where(
          and(
            eq(qmsTimelines.applicationId, appIdNum),
            isNull(qmsTimelines.endTime)
          )
        );

      // 2. Fetch application details and company name
      const [appRow] = await tx
        .select({
          id: applications.id,
          applicationNumber: applications.applicationNumber,
          type: applications.type,
          details: applications.details,
          companyName: companies.name,
        })
        .from(applications)
        .innerJoin(companies, eq(applications.companyId, companies.id))
        .where(eq(applications.id, appIdNum));

      // 3. On REWORK, find the technical staff member who last worked on this application
      let targetStaffId: string | null = null;
      if (action === "REWORK") {
        const [deskReviewRow] = await tx
          .select({ staffId: qmsTimelines.staffId })
          .from(qmsTimelines)
          .where(
            and(
              eq(qmsTimelines.applicationId, appIdNum),
              eq(
                qmsTimelines.point,
                facilityCategorizationWorkflow.steps.UNDER_CATEGORIZATION
                  .currentPoint
              ),
              isNotNull(qmsTimelines.staffId)
            )
          )
          .orderBy(desc(qmsTimelines.startTime), desc(qmsTimelines.id))
          .limit(1);

        if (deskReviewRow?.staffId) {
          targetStaffId = deskReviewRow.staffId;
        } else {
          const [anyStaffRow] = await tx
            .select({ staffId: qmsTimelines.staffId })
            .from(qmsTimelines)
            .where(
              and(
                eq(qmsTimelines.applicationId, appIdNum),
                isNotNull(qmsTimelines.staffId)
              )
            )
            .orderBy(desc(qmsTimelines.startTime), desc(qmsTimelines.id))
            .limit(1);

          targetStaffId = anyStaffRow?.staffId ?? null;
        }
      }

      // 4. Update Application Status & Point
      await tx
        .update(applications)
        .set({
          currentPoint: nextStep.currentPoint,
          status: nextStep.statusLabel,
          updatedAt: now,
        })
        .where(eq(applications.id, appIdNum));

      // 5. If endorsed, ensure facility is formally marked as categorized
      if (action === "ENDORSE" && facilityId) {
        await tx
          .update(facilities)
          .set({ isCategorized: true, updatedAt: now })
          .where(eq(facilities.id, facilityId));
      }

      // 6. Open new QMS timeline record for the subsequent step (with staffId on REWORK)
      await tx.insert(qmsTimelines).values({
        applicationId: appIdNum,
        staffId: action === "REWORK" ? targetStaffId : null,
        point: nextStep.currentPoint,
        division: nextStep.division,
        startTime: now,
        endTime: null,
        details: {
          action,
          remarks: trimmedRemarks,
          reworked_from_step:
            action === "REWORK" ? currentStep.key : undefined,
          assigned_staff_id: action === "REWORK" ? targetStaffId : null,
          needs_manual_reassignment: action === "REWORK" && !targetStaffId,
        },
      });

      return { appRecord: appRow, assignedStaffId: targetStaffId };
    });

    // Context-Aware Email Dispatch Post-Transaction
    if (appRecord) {
      const details = (appRecord.details as Record<string, any>) || {};
      const notificationEmail = details.notificationEmail;
      const actionTitle =
        action === "ENDORSE"
          ? "Categorization Endorsed"
          : "Categorization Returned for Review";

      await sendOversightEmail({
        appNumber: appRecord.applicationNumber,
        type: appRecord.type || "Pre-Registration",
        companyName: appRecord.companyName || "Registered Establishment",
        facilityName:
          details.facilityName || `${appRecord.companyName} Facility`,
        lodRemarks: `${actionTitle}: "${trimmedRemarks || "No specific remarks provided."}"`,
        customRecipient: notificationEmail || undefined,
      });
    }

    return NextResponse.json({
      success: true,
      assignedStaffId,
      needsManualReassignment: action === "REWORK" && !assignedStaffId,
      message: `Application successfully processed as ${action}.`,
    });
  } catch (error: any) {
    console.error("Endorsement processing error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}