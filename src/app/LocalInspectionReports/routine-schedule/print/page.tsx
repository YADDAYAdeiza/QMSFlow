export const dynamic = "force-dynamic";

import React from "react";
import { db } from "@/db";
import {
  scheduleBatchesRoutine,
  inspectionSchedulesRoutine,
  inspectionTeamAssignmentsRoutine,
  localInspectionReports,
  facilities,
  companies,
  users,
} from "@/db/schema";
import { eq, and, gte, lte, asc, desc, inArray, or } from "drizzle-orm";
import { format, parseISO } from "date-fns";
import { createClient } from "@/utils/supabase/server";
import RoutineBatchDocumentEditor, {
  type RoutineDocumentScheduleItem,
  type RoutineInspectorPoolItem,
} from "@/components/LocalInspectionReports/RoutineBatchDocumentEditor";

export default async function PrintRoutineInspectionSchedulePage({
  searchParams,
}: {
  searchParams: Promise<{
    batchId?: string;
    startDate?: string;
    endDate?: string;
    readOnly?: string;
  }>;
}) {
  const resolvedParams = await searchParams;
  const { batchId, startDate, endDate, readOnly } = resolvedParams || {};

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const userId = user?.id;
  const userRole = user?.user_metadata?.role || "";
  const isReadOnly =
    readOnly === "true" ||
    userRole === "Director" ||
    userRole === "Director VMAP" ||
    userRole === "DIRECTOR";

  // 1. Fetch routine batch metadata
  let activeBatch: {
    id: string;
    batchReference: string;
    title: string;
    startDate: string;
    endDate: string;
    status: string;
    currentPoint: string;
    history: unknown;
  } | null = null;

  if (batchId) {
    const [found] = await db
      .select({
        id: scheduleBatchesRoutine.id,
        batchReference: scheduleBatchesRoutine.batchReference,
        title: scheduleBatchesRoutine.title,
        startDate: scheduleBatchesRoutine.startDate,
        endDate: scheduleBatchesRoutine.endDate,
        status: scheduleBatchesRoutine.status,
        currentPoint: scheduleBatchesRoutine.currentPoint,
        history: scheduleBatchesRoutine.history,
      })
      .from(scheduleBatchesRoutine)
      .where(eq(scheduleBatchesRoutine.id, batchId))
      .limit(1);
    activeBatch = found || null;
  }

  // 2. Resolve date range
  const today = new Date();
  const filterStart =
    startDate ||
    activeBatch?.startDate ||
    new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
  const filterEnd =
    endDate ||
    activeBatch?.endDate ||
    new Date(today.getFullYear(), today.getMonth() + 1, 0).toISOString().slice(0, 10);

  // 3. Fetch inspector pool
  const rawUsers = await db
    .select({
      id: users.id,
      name: users.name,
      rank: users.rank,
      directorate: users.directorate,
    })
    .from(users)
    .orderBy(asc(users.name));

  const inspectorPool: RoutineInspectorPoolItem[] = rawUsers.map((u) => ({
    id: u.id,
    full_name: u.name || "Unnamed Officer",
    division: u.rank || u.directorate || "VMAP",
  }));

  // 4. Query routine schedules
  const rawSchedules = await db
    .select({
      scheduleId: inspectionSchedulesRoutine.id,
      facilityId: inspectionSchedulesRoutine.facilityId,
      riskRating: inspectionSchedulesRoutine.riskRating,
      scheduledDate: inspectionSchedulesRoutine.scheduledDate,
      nextInspectionDate: inspectionSchedulesRoutine.nextInspectionDate,
      details: inspectionSchedulesRoutine.details,
      facilityName: facilities.name,
      facilityAddress: facilities.address,
      companyName: companies.name,
    })
    .from(inspectionSchedulesRoutine)
    .leftJoin(facilities, eq(inspectionSchedulesRoutine.facilityId, facilities.id))
    .leftJoin(companies, eq(facilities.companyId, companies.id))
    .where(
      batchId
        ? eq(inspectionSchedulesRoutine.batchId, batchId)
        : and(
            gte(inspectionSchedulesRoutine.scheduledDate, filterStart),
            lte(inspectionSchedulesRoutine.scheduledDate, filterEnd)
          )
    )
    .orderBy(asc(inspectionSchedulesRoutine.scheduledDate));

  const scheduleIds = rawSchedules.map((s) => s.scheduleId);
  const facilityIds = Array.from(
    new Set(rawSchedules.map((s) => s.facilityId).filter(Boolean))
  );

  // 5. Fetch routine team assignments & matching reports in parallel
  const [assignments, matchingReports] = await Promise.all([
    scheduleIds.length > 0
      ? db
          .select({
            scheduleId: inspectionTeamAssignmentsRoutine.scheduleId,
            inspectorId: inspectionTeamAssignmentsRoutine.inspectorId,
            role: inspectionTeamAssignmentsRoutine.role,
          })
          .from(inspectionTeamAssignmentsRoutine)
          .where(inArray(inspectionTeamAssignmentsRoutine.scheduleId, scheduleIds))
      : Promise.resolve([]),
    scheduleIds.length > 0 || facilityIds.length > 0
      ? db
          .select({
            id: localInspectionReports.id,
            routineScheduleId: localInspectionReports.routineScheduleId,
            facilityId: localInspectionReports.facilityId,
            reportDocNumber: localInspectionReports.reportDocNumber,
            reportUrl: localInspectionReports.reportUrl,
            createdAt: localInspectionReports.createdAt,
          })
          .from(localInspectionReports)
          .where(
            and(
              scheduleIds.length > 0 && facilityIds.length > 0
                ? or(
                    inArray(localInspectionReports.routineScheduleId, scheduleIds),
                    inArray(localInspectionReports.facilityId, facilityIds)
                  )
                : scheduleIds.length > 0
                ? inArray(localInspectionReports.routineScheduleId, scheduleIds)
                : inArray(localInspectionReports.facilityId, facilityIds)
            )
          )
          .orderBy(desc(localInspectionReports.createdAt))
      : Promise.resolve([]),
  ]);

  const reportByScheduleId = new Map<string, (typeof matchingReports)[number]>();
  const reportsByFacilityId = new Map<string, (typeof matchingReports)[number][]>();

  for (const rep of matchingReports) {
    if (rep.routineScheduleId && !reportByScheduleId.has(rep.routineScheduleId)) {
      reportByScheduleId.set(rep.routineScheduleId, rep);
    }
    if (rep.facilityId) {
      const list = reportsByFacilityId.get(rep.facilityId) || [];
      list.push(rep);
      reportsByFacilityId.set(rep.facilityId, list);
    }
  }

  // 6. Map rows for RoutineBatchDocumentEditor
  const initialRows: RoutineDocumentScheduleItem[] = rawSchedules.map((row) => {
    const rowAssignments = assignments.filter((a) => a.scheduleId === row.scheduleId);
    const details =
      row.details && typeof row.details === "object"
        ? (row.details as Record<string, any>)
        : {};

    const scheduledDateStr = String(row.scheduledDate).slice(0, 10);
    const scheduledTime = Date.parse(scheduledDateStr);

    const directReport = reportByScheduleId.get(row.scheduleId);
    const facilityCandidates = reportsByFacilityId.get(row.facilityId) || [];
    const fallbackReport =
      directReport ||
      facilityCandidates
        .filter((r) => !r.routineScheduleId)
        .sort((a, b) => {
          const diffA = Math.abs(new Date(a.createdAt).getTime() - scheduledTime);
          const diffB = Math.abs(new Date(b.createdAt).getTime() - scheduledTime);
          return diffA - diffB;
        })[0] ||
      null;

    const detailsReportUrl =
      typeof details.reportUrl === "string" && details.reportUrl.trim()
        ? details.reportUrl.trim()
        : null;
    const resolvedReportUrl = fallbackReport?.reportUrl || detailsReportUrl || null;
    const resolvedHref =
      resolvedReportUrl ||
      (fallbackReport
        ? `/LocalInspectionReports/routine-workspace/${row.scheduleId}?reportId=${fallbackReport.id}`
        : null);

    return {
      scheduleId: row.scheduleId,
      facilityId: row.facilityId,
      companyName: row.companyName || row.facilityName || "N/A",
      facilityName: row.facilityName || "N/A",
      facilityAddress: row.facilityAddress || "",
      riskRating: row.riskRating ?? null,
      nextInspectionDate: row.nextInspectionDate
        ? String(row.nextInspectionDate).slice(0, 10)
        : null,
      inspectionType: String(details.inspectionType || "Routine GMP Inspection"),
      scheduledDate: scheduledDateStr,
      driver: String(details.assignedDriver || details.driver || ""),
      teamLeaderId:
        rowAssignments.find((a) => a.role === "TEAM_LEADER")?.inspectorId || "",
      coInspectorIds: rowAssignments
        .filter((a) => a.role === "CO_INSPECTOR")
        .map((a) => a.inspectorId),
      traineeInspectorIds: rowAssignments
        .filter((a) => a.role === "TRAINEE_INSPECTOR")
        .map((a) => a.inspectorId),
      reportId: fallbackReport?.id ?? null,
      reportDocNumber: fallbackReport?.reportDocNumber ?? null,
      reportUrl: resolvedReportUrl,
      reportHref: resolvedHref,
    };
  });

  const formattedHeaderDate = `${format(parseISO(filterStart), "do MMM yyyy")} TO ${format(
    parseISO(filterEnd),
    "do MMM yyyy"
  )}`;

  return (
    <main className="min-h-screen bg-slate-100 p-4 print:p-0 print:bg-white text-black font-sans">
      <RoutineBatchDocumentEditor
        batchId={activeBatch?.id || batchId}
        batchReference={activeBatch?.batchReference}
        batchStatus={activeBatch?.status || "PENDING_RECOMMENDATION"}
        currentPoint={activeBatch?.currentPoint}
        batchHistory={(activeBatch?.history as any[]) || []}
        startDate={filterStart}
        endDate={filterEnd}
        scheduleIds={scheduleIds}
        initialRows={initialRows}
        inspectorPool={inspectorPool}
        formattedHeaderDate={formattedHeaderDate}
        isApproved={activeBatch?.status === "APPROVED"}
        userId={userId}
        isReadOnly={isReadOnly}
      />
    </main>
  );
}