// @/app/LocalInspectionReports/DG/schedule/batch/[id]/page.tsx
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
import { eq, asc, inArray, aliasedTable } from "drizzle-orm";
import { format, parseISO } from "date-fns";
import { notFound } from "next/navigation";
import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import BatchScheduleEditor, {
  EditableScheduleItem,
  InspectorPoolItem,
} from "@/components/LocalInspectionReports/BatchScheduleEditor";
import BatchHistoryModal from "@/components/LocalInspectionReports/BatchHistoryModal";
import DGBatchActionModal from "./DGBatchActionModal";
import DGScheduleAnalyticsPanel from "@/components/LocalInspectionReports/DG/DGScheduleAnalyticsPanel";
import {
  computeRankDistribution,
  computeCountryDistribution,
} from "@/lib/LocalInspectionReports/dgScheduleAnalytics";
import { prsInspectionWorkflow } from "@/config/workflows/prsInspectionWorkflow";
import { createClient } from "@/utils/supabase/server";

export default async function DGBatchReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: batchId } = (await params) || {};
  if (!batchId) notFound();

  let userId: string | undefined;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    userId = user?.id;
  } catch {
    userId = undefined;
  }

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
  const filterStart = activeBatch.startDate || todayStr;
  const filterEnd = activeBatch.endDate || filterStart;

  const rawUsers = await db
    .select({
      id: users.id,
      name: users.name,
      rank: users.rank,
      division: users.division,
      role: users.role,
    })
    .from(users);

  const safeUsers = Array.isArray(rawUsers) ? rawUsers : [];
  const usersById = new Map(safeUsers.map((u) => [u.id, u]));

  const inspectorPool: InspectorPoolItem[] = safeUsers.map((u) => ({
    id: u.id,
    full_name: u.name || "Unnamed Officer",
    division: u.rank || u.division || "VMAP",
  }));

  const localCompanies = aliasedTable(companies, "local_companies");
  const foreignCompanies = aliasedTable(companies, "foreign_companies");

  const rawSchedules = await db
    .select({
      scheduleId: inspectionSchedules.id,
      scheduledDate: inspectionSchedules.scheduledDate,
      applicationId: applications.id,
      applicationType: applications.type,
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
    .where(eq(inspectionSchedules.batchId, batchId))
    .orderBy(asc(inspectionSchedules.scheduledDate));

  const safeSchedules = Array.isArray(rawSchedules) ? rawSchedules : [];
  const scheduleIds = safeSchedules.map((s) => s.scheduleId).filter(Boolean);

  let assignments: Array<{
    scheduleId: string;
    inspectorId: string;
    role: string;
  }> = [];

  if (scheduleIds.length > 0) {
    const rawAssignments = await db
      .select({
        scheduleId: inspectionTeamAssignments.scheduleId,
        role: inspectionTeamAssignments.role,
        inspectorId: inspectionTeamAssignments.inspectorId,
      })
      .from(inspectionTeamAssignments)
      .where(inArray(inspectionTeamAssignments.scheduleId, scheduleIds));

    assignments = Array.isArray(rawAssignments) ? rawAssignments : [];
  }

  const allAssignedIds = assignments.map((a) => a.inspectorId).filter(Boolean);
  const uniqueNominatedCount = new Set(allAssignedIds).size;
  const rankDistribution = computeRankDistribution(allAssignedIds, usersById);
  const countryDistribution = computeCountryDistribution(
    safeSchedules.map((s) => ({
      facilityCountry: s.facilityCountry,
      facilityAddress: s.facilityAddress,
      foreignCompanyAddress: s.foreignCompanyAddress,
      localCompanyAddress: s.localCompanyAddress,
      appDetails: s.details,
    }))
  );

  const initialRows: EditableScheduleItem[] = safeSchedules.map((row) => {
    const rowAssignments = assignments.filter((a) => a.scheduleId === row.scheduleId);
    const teamLeader =
      rowAssignments.find((a) => a.role === "TEAM_LEADER")?.inspectorId || "";
    const coInspectors = rowAssignments
      .filter((a) => a.role === "CO_INSPECTOR")
      .map((a) => a.inspectorId);
    const trainees = rowAssignments
      .filter((a) => a.role === "TRAINEE_INSPECTOR")
      .map((a) => a.inspectorId);

    const detailsObj =
      row.details && typeof row.details === "object"
        ? (row.details as Record<string, any>)
        : {};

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
      scheduledDate: row.scheduledDate || filterStart,
      driver: detailsObj.assignedDriver || "FLIGHT / EXECUTIVE SHUTTLE",
      teamLeaderId: teamLeader,
      coInspectorIds: coInspectors,
      traineeInspectorIds: trainees,
    };
  });

  const safeHistory = Array.isArray(activeBatch.history)
    ? (activeBatch.history as any[])
    : [];

  const dgStep = prsInspectionWorkflow.steps.DG_SCHEDULE;
  const isApproved =
    activeBatch.status === prsInspectionWorkflow.statuses.APPROVED ||
    activeBatch.status === prsInspectionWorkflow.statuses.COMPLETED ||
    activeBatch.currentPoint ===
      prsInspectionWorkflow.steps.NOMINATION_DISSEMINATION.currentPoint;

  const isAtDGReview =
    !isApproved &&
    (activeBatch.currentPoint === dgStep.currentPoint ||
      activeBatch.status === dgStep.statusLabel);

  let formattedHeaderDate = `${filterStart} TO ${filterEnd}`;
  try {
    formattedHeaderDate = `${format(parseISO(filterStart), "do MMM yyyy")} TO ${format(
      parseISO(filterEnd),
      "do MMM yyyy"
    )}`;
  } catch {
    formattedHeaderDate = `${filterStart} TO ${filterEnd}`;
  }

  return (
    <main className="min-h-screen bg-slate-100 p-4 print:p-0 print:bg-white text-black font-sans">
      <div className="max-w-5xl mx-auto mb-4 flex flex-wrap justify-between items-center gap-3 print:hidden">
        <Link
          href="/LocalInspectionReports/DG/schedule/inbox"
          className="text-xs font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-2"
        >
          <ArrowLeft className="w-4 h-4" /> Back to DG Inbox
        </Link>

        <div className="flex items-center gap-2">
          <BatchHistoryModal
            batchReference={activeBatch.batchReference || `BATCH-${batchId.slice(0, 8)}`}
            title={activeBatch.title || "Inspection Schedule"}
            history={safeHistory}
          />
          {isAtDGReview && (
            <DGBatchActionModal
              batchId={activeBatch.id}
              title={activeBatch.title || "Inspection Schedule Batch"}
              userId={userId}
            />
          )}
        </div>
      </div>

      {/* DG Oversight Analytics: Rank Mix & Foreign GMP Country Bar Chart */}
      <DGScheduleAnalyticsPanel
        totalFacilities={safeSchedules.length}
        uniqueNominatedOfficers={uniqueNominatedCount}
        totalAssignmentSlots={allAssignedIds.length}
        rankDistribution={rankDistribution}
        countryDistribution={countryDistribution}
      />

      <BatchScheduleEditor
        batchId={activeBatch.id}
        batchStatus={activeBatch.status || ""}
        batchHistory={safeHistory}
        startDate={filterStart}
        endDate={filterEnd}
        scheduleIds={scheduleIds}
        initialRows={initialRows}
        inspectorPool={inspectorPool}
        formattedHeaderDate={formattedHeaderDate}
        isApproved={isApproved}
        userId={userId}
        isReadOnly={true}
        isForeign={Boolean(activeBatch.isForeign)}
        hideWorkflowModal={true}
        sheetVariant="prs"
      />

      {isApproved && (
        <div className="max-w-5xl mx-auto mt-4 p-4 bg-white border border-emerald-200 rounded-lg flex items-center justify-between text-xs">
          <div>
            <span className="font-bold text-emerald-800 uppercase">
              DG Approval Signature Applied (/DG_SIGN)
            </span>
            <p className="text-slate-600 mt-0.5">
              Authorized for PRS Nomination Letter dissemination.
            </p>
          </div>
          <img
            src="/DG_SIGN.png"
            alt="Director General Signature"
            className="h-14 object-contain"
          />
        </div>
      )}
    </main>
  );
}