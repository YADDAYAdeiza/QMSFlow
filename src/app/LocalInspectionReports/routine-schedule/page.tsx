import React from "react";
import { db } from "@/db";
import {
  users,
  scheduleBatchesRoutine,
  inspectionSchedulesRoutine,
  inspectionTeamAssignmentsRoutine,
  facilities,
  companies,
} from "@/db/schema";
import { asc, eq, inArray } from "drizzle-orm";
import RoutineBatchScheduleEditor from "@/components/LocalInspectionReports/RoutineBatchScheduleEditor";
import type { RoutineEditableRow } from "@/hooks/LocalInspectionReports/useRoutineBatchScheduleManager";

export const dynamic = "force-dynamic";

export interface InitialRoutineBatchPayload {
  batchId: string;
  batchReference: string;
  title: string;
  startDate: string;
  endDate: string;
  status: string;
  currentPoint: string;
  remarks?: string;
  rows: RoutineEditableRow[];
}

export default async function RoutineSchedulePage({
  searchParams,
}: {
  searchParams?: Promise<{
    batchId?: string;
    startDate?: string;
    endDate?: string;
  }>;
}) {
  const resolvedParams = searchParams ? await searchParams : {};

  const staffRows =
    (await db
      .select({
        id: users.id,
        name: users.name,
        role: users.role,
        division: users.division,
      })
      .from(users)
      .orderBy(asc(users.name))) ?? [];

  const inspectors = staffRows
    .filter((u) => Boolean(u?.id) && Boolean(u?.name))
    .map((u) => ({
      id: String(u.id),
      name: String(u.name),
      role: u.role ?? undefined,
      division: u.division ?? undefined,
    }));

  let initialBatch: InitialRoutineBatchPayload | undefined = undefined;

  if (resolvedParams?.batchId) {
    const batchRows = await db
      .select()
      .from(scheduleBatchesRoutine)
      .where(eq(scheduleBatchesRoutine.id, resolvedParams.batchId))
      .limit(1);

    const batch = batchRows[0];

    if (batch) {
      const scheduleRows = await db
        .select({
          schedule: inspectionSchedulesRoutine,
          facility: facilities,
          company: companies,
        })
        .from(inspectionSchedulesRoutine)
        .leftJoin(
          facilities,
          eq(inspectionSchedulesRoutine.facilityId, facilities.id)
        )
        .leftJoin(
          companies,
          eq(facilities.companyId, companies.id)
        )
        .where(eq(inspectionSchedulesRoutine.batchId, batch.id));

      const scheduleIds = scheduleRows.map((r) => String(r.schedule.id));

      const assignmentRows =
        scheduleIds.length > 0
          ? await db
              .select({
                scheduleId: inspectionTeamAssignmentsRoutine.scheduleId,
                inspectorId: inspectionTeamAssignmentsRoutine.inspectorId,
                role: inspectionTeamAssignmentsRoutine.role,
              })
              .from(inspectionTeamAssignmentsRoutine)
              .where(
                inArray(inspectionTeamAssignmentsRoutine.scheduleId, scheduleIds)
              )
          : [];

      const assignmentsBySchedule = new Map<
        string,
        {
          teamLeaderId: string;
          coInspectorIds: string[];
          traineeIds: string[];
        }
      >();

      for (const a of assignmentRows) {
        const sid = String(a.scheduleId);
        const current = assignmentsBySchedule.get(sid) || {
          teamLeaderId: "",
          coInspectorIds: [],
          traineeIds: [],
        };

        if (a.role === "TEAM_LEADER") {
          current.teamLeaderId = String(a.inspectorId);
        } else if (a.role === "CO_INSPECTOR") {
          current.coInspectorIds.push(String(a.inspectorId));
        } else if (a.role === "TRAINEE_INSPECTOR") {
          current.traineeIds.push(String(a.inspectorId));
        }

        assignmentsBySchedule.set(sid, current);
      }

      const historyArr = Array.isArray(batch.history)
        ? (batch.history as any[])
        : [];
      const latestRemarks =
        historyArr
          .slice()
          .reverse()
          .find((h) => typeof h?.remarks === "string" && h.remarks.trim())
          ?.remarks || "";

      const mappedRows: RoutineEditableRow[] = scheduleRows.map(
        ({ schedule, facility, company }, idx) => {
          const sid = String(schedule.id);
          const team = assignmentsBySchedule.get(sid);
          const details =
            schedule.details && typeof schedule.details === "object"
              ? (schedule.details as Record<string, any>)
              : {};

          const nextDateRaw =
            schedule.nextInspectionDate ?? facility?.nextInspectionDate ?? null;

          return {
            rowKey: `${schedule.facilityId}-${sid}-${idx}`,
            scheduleId: sid,
            facilityId: String(schedule.facilityId),
            facilityName: String(facility?.name || "Facility"),
            companyName: String(company?.name || "Company"),
            facilityAddress: String(facility?.address || ""),
            riskRating: schedule.riskRating ?? facility?.currentRiskRating ?? null,
            nextInspectionDate: nextDateRaw
              ? String(nextDateRaw).slice(0, 10)
              : null,
            scheduledDate: schedule.scheduledDate
              ? String(schedule.scheduledDate).slice(0, 10)
              : String(batch.startDate).slice(0, 10),
            inspectionType: String(
              details.inspectionType ||
                details.inspection_type ||
                "Routine GMP Inspection"
            ),
            driver: String(details.driver || ""),
            teamLeaderId:
              team?.teamLeaderId || String(details.teamLeaderId || ""),
            coInspectorIds:
              team && team.coInspectorIds.length > 0
                ? team.coInspectorIds
                : Array.isArray(details.coInspectorIds)
                ? details.coInspectorIds.map(String)
                : [],
            traineeIds:
              team && team.traineeIds.length > 0
                ? team.traineeIds
                : Array.isArray(details.traineeIds)
                ? details.traineeIds.map(String)
                : [],
          };
        }
      );

      initialBatch = {
        batchId: String(batch.id),
        batchReference: String(batch.batchReference),
        title: String(batch.title),
        startDate: String(batch.startDate).slice(0, 10),
        endDate: String(batch.endDate).slice(0, 10),
        status: String(batch.status),
        currentPoint: String(batch.currentPoint),
        remarks: latestRemarks,
        rows: mappedRows,
      };
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <RoutineBatchScheduleEditor
        inspectors={inspectors}
        initialBatch={initialBatch}
        initialBatchId={resolvedParams?.batchId ?? undefined}
        initialStartDate={
          initialBatch?.startDate || resolvedParams?.startDate || undefined
        }
        initialEndDate={
          initialBatch?.endDate || resolvedParams?.endDate || undefined
        }
      />
    </div>
  );
}