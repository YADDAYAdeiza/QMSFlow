// @/app/LocalInspectionReports/PRS/schedules/batch/[id]/page.tsx
export const dynamic = "force-dynamic";

import { db } from "@/db";
import {
  inspectionSchedules,
  inspectionTeamAssignments,
  applications,
  companies,
  facilities,
  users,
  scheduleBatches,
} from "@/db/schema";
import { eq, and, asc, inArray, ne, lte, gte, or, isNull, aliasedTable, SQL } from "drizzle-orm";
import { format, parseISO } from "date-fns";
import { notFound } from "next/navigation";
import React from "react";
import Link from "next/link";
import { ArrowLeft, AlertTriangle, CheckCircle2, BarChart3 } from "lucide-react";

import BatchScheduleEditor, {
  EditableScheduleItem,
  InspectorPoolItem,
} from "@/components/LocalInspectionReports/BatchScheduleEditor";
import BatchHistoryModal from "@/components/LocalInspectionReports/BatchHistoryModal";
import PRSBatchActionModal from "./PRSBatchActionModal";
import { prsInspectionWorkflow } from "@/config/workflows/prsInspectionWorkflow";
import { createClient } from "@/utils/supabase/server";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{
    startDate?: string;
    endDate?: string;
    customRange?: string;
  }>;
}

export default async function PRSBatchWorkspacePage({
  params,
  searchParams,
}: PageProps) {
  const { id: batchId } = (await params) || {};
  if (!batchId) notFound();

  const resolvedSearchParams = (await searchParams) || {};
  const { startDate, endDate, customRange } = resolvedSearchParams;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const userId = user?.id;

  // 1. Fetch Batch Metadata
  const [activeBatch] = await db
    .select({
      id: scheduleBatches.id,
      batchReference: scheduleBatches.batchReference,
      title: scheduleBatches.title,
      startDate: scheduleBatches.startDate,
      endDate: scheduleBatches.endDate,
      status: scheduleBatches.status,
      currentPoint: scheduleBatches.currentPoint,
      history: scheduleBatches.history,
      isForeign: scheduleBatches.isForeign,
    })
    .from(scheduleBatches)
    .where(eq(scheduleBatches.id, batchId))
    .limit(1);

  if (!activeBatch) notFound();

  const todayStr = new Date().toISOString().split("T")[0];
  const filterStart = startDate || activeBatch.startDate || todayStr;
  const filterEnd = endDate || activeBatch.endDate || filterStart;

  // 2. Fetch Inspector Pool
  const rawUsers = await db
    .select({
      id: users.id,
      name: users.name,
      rank: users.rank,
      division: users.division,
    })
    .from(users);

  const inspectorPool: InspectorPoolItem[] = rawUsers.map((u) => ({
    id: u.id,
    full_name: u.name || "Unnamed Officer",
    division: u.rank || u.division || "VMAP",
  }));

  // 3. Query Schedules (strictly batchId by default, or expanded across [filterStart, filterEnd] when customRange === "true")
  const localCompanies = aliasedTable(companies, "local_companies");
  const foreignCompanies = aliasedTable(companies, "foreign_companies");

  const queryConditions: SQL[] = [];
  if (customRange === "true") {
    const rangeCondition = or(
      eq(inspectionSchedules.batchId, batchId),
      and(
        gte(inspectionSchedules.scheduledDate, filterStart),
        lte(inspectionSchedules.scheduledDate, filterEnd),
        or(
          isNull(inspectionSchedules.batchId),
          eq(inspectionSchedules.batchId, batchId)
        )
      )
    );
    if (rangeCondition) {
      queryConditions.push(rangeCondition);
    }
  } else {
    queryConditions.push(eq(inspectionSchedules.batchId, batchId));
  }

  let rawSchedules = await db
    .select({
      scheduleId: inspectionSchedules.id,
      scheduledDate: inspectionSchedules.scheduledDate,
      batchId: inspectionSchedules.batchId,
      applicationId: applications.id,
      applicationType: applications.type,
      foreignFactoryId: applications.foreignFactoryId,
      details: applications.details,
      localCompanyName: localCompanies.name,
      localCompanyAddress: localCompanies.address,
      foreignCompanyName: foreignCompanies.name,
      foreignCompanyAddress: foreignCompanies.address,
      facilityName: facilities.name,
      facilityAddress: facilities.address,
      facilityCountry: facilities.country,
    })
    .from(inspectionSchedules)
    .innerJoin(applications, eq(inspectionSchedules.applicationId, applications.id))
    .leftJoin(localCompanies, eq(applications.companyId, localCompanies.id))
    .leftJoin(foreignCompanies, eq(applications.foreignFactoryId, foreignCompanies.id))
    .leftJoin(facilities, eq(applications.facilityId, facilities.id))
    .where(and(...queryConditions))
    .orderBy(asc(inspectionSchedules.scheduledDate));

  const isForeignBatch = Boolean(activeBatch.isForeign ?? true);

  if (customRange === "true") {
    rawSchedules = rawSchedules.filter((row) => {
      if (row.batchId === batchId) return true;
      const typeLower = (row.applicationType || "").toLowerCase();
      const countryLower = (row.facilityCountry || "").trim().toLowerCase();
      const rowIsForeign =
        row.foreignFactoryId !== null ||
        typeLower.includes("foreign") ||
        typeLower.includes("facility verification") ||
        (countryLower !== "" && countryLower !== "nigeria");
      return rowIsForeign === isForeignBatch;
    });
  }

  // 4. Fetch Team Assignments
  const scheduleIds = rawSchedules.map((s) => s.scheduleId);
  let assignments: Array<{ scheduleId: string; inspectorId: string; role: string }> = [];
  const assignedInspectorIds: string[] = [];

  if (scheduleIds.length > 0) {
    assignments = await db
      .select({
        scheduleId: inspectionTeamAssignments.scheduleId,
        role: inspectionTeamAssignments.role,
        inspectorId: inspectionTeamAssignments.inspectorId,
      })
      .from(inspectionTeamAssignments)
      .where(inArray(inspectionTeamAssignments.scheduleId, scheduleIds));

    assignments.forEach((a) => {
      if (a.inspectorId && !assignedInspectorIds.includes(a.inspectorId)) {
        assignedInspectorIds.push(a.inspectorId);
      }
    });
  }

  // 5. Workload Double-Booking Detector across overlapping batches
  const overlappingConflicts: Record<string, string[]> = {};
  if (assignedInspectorIds.length > 0 && filterStart && filterEnd) {
    const conflicts = await db
      .select({
        inspectorId: inspectionTeamAssignments.inspectorId,
        batchRef: scheduleBatches.batchReference,
      })
      .from(inspectionTeamAssignments)
      .innerJoin(
        inspectionSchedules,
        eq(inspectionTeamAssignments.scheduleId, inspectionSchedules.id)
      )
      .innerJoin(scheduleBatches, eq(inspectionSchedules.batchId, scheduleBatches.id))
      .where(
        and(
          inArray(inspectionTeamAssignments.inspectorId, assignedInspectorIds),
          ne(scheduleBatches.id, batchId),
          lte(scheduleBatches.startDate, filterEnd),
          gte(scheduleBatches.endDate, filterStart)
        )
      );

    for (const c of conflicts) {
      if (!overlappingConflicts[c.inspectorId]) overlappingConflicts[c.inspectorId] = [];
      if (!overlappingConflicts[c.inspectorId].includes(c.batchRef)) {
        overlappingConflicts[c.inspectorId].push(c.batchRef);
      }
    }
  }

  // 6. Map Rows for BatchScheduleEditor
  const initialRows: EditableScheduleItem[] = rawSchedules.map((row) => {
    const rowAssignments = assignments.filter((a) => a.scheduleId === row.scheduleId);
    const teamLeader =
      rowAssignments.find((a) => a.role === "TEAM_LEADER")?.inspectorId || "";
    const coInspectors = rowAssignments
      .filter((a) => a.role === "CO_INSPECTOR")
      .map((a) => a.inspectorId);
    const trainees = rowAssignments
      .filter((a) => a.role === "TRAINEE_INSPECTOR")
      .map((a) => a.inspectorId);

    const detailsObj = (row.details as any) || {};

    return {
      scheduleId: row.scheduleId,
      applicationId: row.applicationId,
      companyName:
        row.foreignCompanyName ||
        row.facilityName ||
        row.localCompanyName ||
        "N/A",
      companyAddress:
        row.foreignCompanyAddress ||
        row.facilityAddress ||
        row.localCompanyAddress ||
        "N/A",
      inspectionType: row.applicationType || "FOREIGN GMP INSPECTION",
      scheduledDate: row.scheduledDate,
      driver: detailsObj.assignedDriver || "FLIGHT / EXECUTIVE SHUTTLE",
      teamLeaderId: teamLeader,
      coInspectorIds: coInspectors,
      traineeInspectorIds: trainees,
    };
  });

  const isBatchApproved =
    activeBatch.status === prsInspectionWorkflow.statuses.APPROVED ||
    activeBatch.status === prsInspectionWorkflow.statuses.COMPLETED ||
    activeBatch.currentPoint ===
      prsInspectionWorkflow.steps.NOMINATION_DISSEMINATION?.currentPoint;

  const isAtPRSReview =
    !isBatchApproved &&
    (activeBatch.currentPoint === prsInspectionWorkflow.steps.PRS_SCHEDULE.currentPoint ||
      activeBatch.currentPoint === prsInspectionWorkflow.steps.PRS_REVIEW.currentPoint ||
      activeBatch.status === "REWORK_REQUIRED");

  const formattedHeaderDate = `${format(parseISO(filterStart), "do MMM yyyy")} TO ${format(
    parseISO(filterEnd),
    "do MMM yyyy"
  )}`;

  return (
    <main className="min-h-screen bg-slate-100 p-4 print:p-0 print:bg-white text-black font-sans">
      {/* Top Navigation & PRS Action Controls */}
      <div className="max-w-5xl mx-auto mb-4 flex flex-wrap justify-between items-center gap-3 print:hidden">
        <Link
          href="/LocalInspectionReports/PRS/schedule/inbox"
          className="text-xs font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-2"
        >
          <ArrowLeft className="w-4 h-4" /> Back to PRS Inbox
        </Link>

        <div className="flex items-center gap-2">
          <BatchHistoryModal
            batchReference={activeBatch.batchReference || `BATCH-${batchId.slice(0, 8)}`}
            title={activeBatch.title || "Foreign Inspection Schedule"}
            history={(activeBatch.history as any[]) || []}
          />
          {isAtPRSReview && (
            <PRSBatchActionModal
              batchId={activeBatch.id}
              title={activeBatch.title || "Foreign Inspection Batch"}
              currentStepKey={activeBatch.currentPoint || ""}
            />
          )}
        </div>
      </div>

      {/* PRS Workload Equity & Conflict Banner */}
      <div className="max-w-5xl mx-auto mb-6 p-4 bg-indigo-900 text-white rounded-xl shadow-md print:hidden flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-indigo-200 text-xs font-bold uppercase tracking-wider">
            <BarChart3 className="w-4 h-4" /> PRS Workload Equity & Conflict Verification
          </div>
          <h2 className="text-sm font-semibold">
            Target Facilities: <span className="font-bold text-white">{initialRows.length}</span> |{" "}
            Personnel Assigned:{" "}
            <span className="font-bold text-white">{assignedInspectorIds.length}</span>
          </h2>
        </div>

        <div>
          {Object.keys(overlappingConflicts).length > 0 ? (
            <div className="bg-amber-500/20 border border-amber-400/30 px-3 py-1.5 rounded-lg text-amber-200 text-xs flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>
                Warning: {Object.keys(overlappingConflicts).length} inspector(s) have
                overlapping dates. Click "Edit Batch Schedule" below to re-assign.
              </span>
            </div>
          ) : (
            <div className="bg-emerald-500/20 border border-emerald-400/30 px-3 py-1.5 rounded-lg text-emerald-200 text-xs flex items-center gap-2 font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>Workload Equity Verified: Zero double-booking conflicts detected.</span>
            </div>
          )}
        </div>
      </div>

      {/* Reused Shared Schedule Editor */}
      <BatchScheduleEditor
        batchId={activeBatch.id}
        batchStatus={activeBatch.status || "PRS_SCHEDULE"}
        batchHistory={(activeBatch.history as any[]) || []}
        startDate={filterStart}
        endDate={filterEnd}
        scheduleIds={scheduleIds}
        initialRows={initialRows}
        inspectorPool={inspectorPool}
        formattedHeaderDate={formattedHeaderDate}
        isApproved={isBatchApproved}
        userId={userId}
        isReadOnly={!isAtPRSReview}
        isForeign={isForeignBatch}
        hideWorkflowModal={true}
        redirectPath={`/LocalInspectionReports/PRS/schedules/batch/${activeBatch.id}`}
        enableConflictDetection={true}
        sheetVariant="prs"
      />
    </main>
  );
}