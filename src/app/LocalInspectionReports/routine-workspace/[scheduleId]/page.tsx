export const dynamic = "force-dynamic";

import React from "react";
import { notFound } from "next/navigation";
import { eq, desc } from "drizzle-orm";
import { db } from "@/db";
import {
  inspectionSchedulesRoutine,
  inspectionTeamAssignmentsRoutine,
  facilities,
  companies,
  localInspectionReports,
  users,
} from "@/db/schema";
import { createClient } from "@/utils/supabase/server";
import GMPReportWorkspaceRoutine from "@/components/LocalInspectionReports/GMPReportWorkspaceRoutine";

const ROUTINE_REPORTS_BUCKET = "documents";

function safeJsonObject(value: unknown): Record<string, any> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch {
      return {};
    }
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, any>;
  }
  return {};
}

export default async function GMPReportWorkspaceRoutinePage({
  params,
  searchParams,
}: {
  params: Promise<{ scheduleId: string }>;
  searchParams: Promise<{ reportId?: string }>;
}) {
  const { scheduleId } = await params;
  const { reportId } = await searchParams;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [schedule] = await db
    .select({
      scheduleId: inspectionSchedulesRoutine.id,
      facilityId: inspectionSchedulesRoutine.facilityId,
      batchId: inspectionSchedulesRoutine.batchId,
      riskRating: inspectionSchedulesRoutine.riskRating,
      scheduledDate: inspectionSchedulesRoutine.scheduledDate,
      nextInspectionDate: inspectionSchedulesRoutine.nextInspectionDate,
      status: inspectionSchedulesRoutine.status,
      details: inspectionSchedulesRoutine.details,
      facilityName: facilities.name,
      facilityAddress: facilities.address,
      facilityCountry: facilities.country,
      companyId: companies.id,
      companyName: companies.name,
    })
    .from(inspectionSchedulesRoutine)
    .innerJoin(facilities, eq(inspectionSchedulesRoutine.facilityId, facilities.id))
    .leftJoin(companies, eq(facilities.companyId, companies.id))
    .where(eq(inspectionSchedulesRoutine.id, scheduleId))
    .limit(1);

  if (!schedule) {
    notFound();
  }

  const [assignments, reports] = await Promise.all([
    db
      .select({
        role: inspectionTeamAssignmentsRoutine.role,
        inspectorId: inspectionTeamAssignmentsRoutine.inspectorId,
        inspectorName: users.name,
      })
      .from(inspectionTeamAssignmentsRoutine)
      .leftJoin(users, eq(inspectionTeamAssignmentsRoutine.inspectorId, users.id))
      .where(eq(inspectionTeamAssignmentsRoutine.scheduleId, scheduleId)),
    db
      .select({
        id: localInspectionReports.id,
        reportDocNumber: localInspectionReports.reportDocNumber,
        reportUrl: localInspectionReports.reportUrl,
        typeOfInspection: localInspectionReports.typeOfInspection,
        facilityState: localInspectionReports.facilityState,
        finalRecommendation: localInspectionReports.finalRecommendation,
        capaRequired: localInspectionReports.capaRequired,
        criticalCount: localInspectionReports.criticalCount,
        majorCount: localInspectionReports.majorCount,
        otherCount: localInspectionReports.otherCount,
      })
      .from(localInspectionReports)
      .where(eq(localInspectionReports.routineScheduleId, scheduleId))
      .orderBy(desc(localInspectionReports.createdAt))
      .limit(5),
  ]);

  const rawExisting =
    (reportId ? reports.find((r) => r.id === reportId) : null) ||
    reports[0] ||
    null;

  const existingReport = rawExisting
    ? {
        id: String(rawExisting.id),
        reportDocNumber: rawExisting.reportDocNumber || "",
        reportUrl: rawExisting.reportUrl ?? null,
        finalRecommendation: rawExisting.finalRecommendation || "PENDING",
        capaRequired: Boolean(rawExisting.capaRequired),
        criticalCount: Number(rawExisting.criticalCount ?? 0),
        majorCount: Number(rawExisting.majorCount ?? 0),
        otherCount: Number(rawExisting.otherCount ?? 0),
      }
    : null;

  const details = safeJsonObject(schedule.details);

  const rawStorageRef = String(
    existingReport?.reportUrl ||
      details.reportStoragePath ||
      details.reportUrl ||
      ""
  ).trim();

  let signedReportUrl: string | null = null;
  if (rawStorageRef) {
    if (/^https?:\/\//i.test(rawStorageRef)) {
      signedReportUrl = rawStorageRef;
    } else {
      const { data } = await supabase.storage
        .from(ROUTINE_REPORTS_BUCKET)
        .createSignedUrl(rawStorageRef, 60 * 60);
      signedReportUrl = data?.signedUrl ?? null;
    }
  }

  const normalizedTeam = (assignments || []).map((a) => ({
    role: String(a.role || "CO_INSPECTOR"),
    inspectorId: String(a.inspectorId),
    inspectorName: a.inspectorName ?? null,
  }));

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <GMPReportWorkspaceRoutine
        schedule={{
          scheduleId: String(schedule.scheduleId),
          facilityId: String(schedule.facilityId),
          batchId: schedule.batchId ? String(schedule.batchId) : null,
          companyId: schedule.companyId ?? null,
          companyName: schedule.companyName || schedule.facilityName,
          facilityName: schedule.facilityName,
          facilityAddress: schedule.facilityAddress || "",
          facilityState: rawExisting?.facilityState ?? null,
          riskRating: schedule.riskRating,
          scheduledDate: schedule.scheduledDate
            ? String(schedule.scheduledDate).slice(0, 10)
            : "",
          status: schedule.status || "SCHEDULED",
          details,
        }}
        team={normalizedTeam}
        existingReport={existingReport}
        signedReportUrl={signedReportUrl}
        actorId={user?.id ?? null}
        actorRole={(user?.user_metadata?.role as string | undefined) ?? null}
      />
    </main>
  );
}