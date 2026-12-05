"use server";

import { db } from "@/db";
import { applications, companies, qmsTimelines, users } from "@/db/schema";
import { eq, and, isNull, ilike, or, desc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { inspectionReportWorkflow } from "@/config/workflows/inspectionReportWorkflow";

export interface SearchableAppItem {
  id: number;
  applicationNumber: string;
  type: string;
  companyName: string;
  currentPoint: string | null;
  status: string | null;
  currentStepKey: string | null;
  assignedInspectorId: string | null;
  updatedAt: string | null;
}

export async function searchApplicationsForJump(
  query?: string
): Promise<SearchableAppItem[]> {
  const trimmed = (query || "").trim();

  const whereClause = trimmed
    ? /^\d+$/.test(trimmed)
      ? or(
          eq(applications.id, Number(trimmed)),
          ilike(applications.applicationNumber, `%${trimmed}%`)
        )
      : or(
          ilike(applications.applicationNumber, `%${trimmed}%`),
          ilike(companies.name, `%${trimmed}%`)
        )
    : undefined;

  const rows = await db
    .select({
      id: applications.id,
      applicationNumber: applications.applicationNumber,
      type: applications.type,
      companyName: companies.name,
      currentPoint: applications.currentPoint,
      status: applications.status,
      details: applications.details,
      assignedInspectorId: applications.assignedVettingInspectorId,
      updatedAt: applications.updatedAt,
    })
    .from(applications)
    .leftJoin(companies, eq(applications.companyId, companies.id))
    .where(whereClause)
    .orderBy(desc(applications.updatedAt))
    .limit(25);

  return rows.map((r) => {
    const detailsObj =
      r.details && typeof r.details === "object"
        ? (r.details as Record<string, any>)
        : {};
    const stepFromPoint = r.currentPoint
      ? inspectionReportWorkflow.helpers.getStepByCurrentPoint(r.currentPoint)?.key
      : undefined;

    return {
      id: r.id,
      applicationNumber: r.applicationNumber,
      type: r.type,
      companyName: r.companyName || "Unlinked Company",
      currentPoint: r.currentPoint,
      status: r.status,
      currentStepKey:
        detailsObj?.inspectionWorkflowMeta?.currentStepKey || stepFromPoint || null,
      assignedInspectorId: r.assignedInspectorId,
      updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
    };
  });
}

export async function jumpApplicationWorkflowStage(params: {
  applicationId: number;
  targetStepKey: keyof typeof inspectionReportWorkflow.steps;
  targetUserId?: string | null;
  actingUserId: string;
  actingUserName: string;
  remarks?: string;
}) {
  try {
    const {
      applicationId,
      targetStepKey,
      targetUserId,
      actingUserId,
      actingUserName,
      remarks,
    } = params;

    const targetStep = inspectionReportWorkflow.steps[targetStepKey];
    if (!targetStep) {
      return { success: false, error: `Invalid step key: ${targetStepKey}` };
    }

    const [app] = await db
      .select()
      .from(applications)
      .where(eq(applications.id, applicationId))
      .limit(1);

    if (!app) {
      return { success: false, error: `Application #${applicationId} not found.` };
    }

    const now = new Date();
    const oldDetails =
      app.details && typeof app.details === "object"
        ? (app.details as Record<string, any>)
        : {};

    const formattedFrom = (app.currentPoint || "Unknown").replace(
      /DDD/g,
      "Divisional Deputy Director"
    );
    const formattedTo = targetStep.title.replace(
      /DDD/g,
      "Divisional Deputy Director"
    );

    // Resolve owner: Director & Archive desks are pool desks (null owner),
    // while staff/DDD desks take the explicitly chosen user or auto-match division DDD.
    const isPoolDesk =
      targetStepKey === "DIRECTOR_FINAL_SIGN_OFF" ||
      targetStepKey === "FINALIZED" ||
      targetStep.role === "Director" ||
      targetStep.role === "System";

    let resolvedOwnerId: string | null = isPoolDesk
      ? null
      : targetUserId || app.assignedVettingInspectorId || null;

    if (!isPoolDesk && !resolvedOwnerId && targetStep.role === "Divisional Deputy Director") {
      const [divDdd] = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.role, "Divisional Deputy Director"),
            eq(users.division, targetStep.division)
          )
        )
        .limit(1);
      resolvedOwnerId = divDdd?.id || null;
    }

    const noteText =
      (remarks || "").trim() ||
      `Administrative workflow jump to ${formattedTo} (${targetStepKey}).`;

    const logEntry = {
      fromStep: formattedFrom,
      toStep: formattedTo,
      actorName: actingUserName,
      actorId: actingUserId,
      actorRole: "ADMIN_TEST_OVERRIDE",
      assignedToId: resolvedOwnerId,
      action: "TEST_JUMP",
      text: noteText,
      timestamp: now.toISOString(),
    };

    await db.transaction(async (tx) => {
      await tx
        .update(applications)
        .set({
          currentPoint: formattedTo,
          status: targetStep.statusLabel,
          assignedVettingInspectorId: resolvedOwnerId,
          updatedAt: now,
          details: {
            ...oldDetails,
            comments: [...(oldDetails.comments || []), logEntry],
            inspectionWorkflowMeta: {
              ...(oldDetails.inspectionWorkflowMeta || {}),
              currentStepKey: targetStepKey,
              currentOwnerId: resolvedOwnerId,
              assignedVettingInspectorId: resolvedOwnerId,
              assignedAt: now.toISOString(),
              lastAction: "TEST_JUMP",
            },
          },
        })
        .where(eq(applications.id, applicationId));

      // Close any currently open QMS timeline interval
      await tx
        .update(qmsTimelines)
        .set({ endTime: now })
        .where(
          and(
            eq(qmsTimelines.applicationId, applicationId),
            isNull(qmsTimelines.endTime)
          )
        );

      // Open a new QMS timeline interval at the target stage
      await tx.insert(qmsTimelines).values({
        applicationId,
        point: formattedTo,
        division: targetStep.division || "VMD",
        staffId: resolvedOwnerId,
        startTime: now,
        details: {
          stepKey: targetStepKey,
          action: "TEST_JUMP",
          assignedBy: actingUserId,
          assignedByName: actingUserName,
          remarks: noteText,
        },
      });
    });

    revalidatePath("/LocalInspectionReports/ddd/inbox", "page");
    revalidatePath("/LocalInspectionReports/Director/Inbox", "page");
    revalidatePath("/LocalInspectionReports/Inspectors/Inbox", "page");
    revalidatePath("/LocalInspectionReports/admin/workflow-jump", "page");

    return {
      success: true,
      message: `Moved ${app.applicationNumber} (#${app.id}) to "${formattedTo}" (${targetStep.statusLabel}).`,
    };
  } catch (err: any) {
    console.error("WORKFLOW_JUMP_ERROR:", err);
    return {
      success: false,
      error: err.message || "Failed to update application workflow stage.",
    };
  }
}