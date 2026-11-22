// @/app/LocalInspectionReports/PRS/schedules/batch/[id]/disseminate/page.tsx
export const dynamic = "force-dynamic";

import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock } from "lucide-react";
import { db } from "@/db";
import {
  scheduleBatches,
  inspectionSchedules,
  inspectionTeamAssignments,
  applications,
  companies,
  facilities,
  users,
} from "@/db/schema";
import { eq, asc, inArray, aliasedTable } from "drizzle-orm";
import { prsInspectionWorkflow } from "@/config/workflows/prsInspectionWorkflow";
import { createClient } from "@/utils/supabase/server";
import {
  buildOfficerNominationLetter,
  type NominatedAssignmentDetail,
} from "@/lib/LocalInspectionReports/nominationLetterBuilder";
import DisseminateLettersClient from "./DisseminateLettersClient";

export default async function DisseminateNominationLettersPage({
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

  const [batch] = await db
    .select({
      id: scheduleBatches.id,
      batchReference: scheduleBatches.batchReference,
      title: scheduleBatches.title,
      status: scheduleBatches.status,
      currentPoint: scheduleBatches.currentPoint,
      isForeign: scheduleBatches.isForeign,
    })
    .from(scheduleBatches)
    .where(eq(scheduleBatches.id, batchId))
    .limit(1);

  if (!batch) notFound();

  const isDgApproved =
    batch.status === prsInspectionWorkflow.statuses.APPROVED ||
    batch.status === prsInspectionWorkflow.statuses.COMPLETED ||
    batch.currentPoint ===
      prsInspectionWorkflow.steps.NOMINATION_DISSEMINATION.currentPoint;

  if (!isDgApproved) {
    return (
      <main className="min-h-screen bg-slate-100 p-6 font-sans">
        <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">
            Nomination Letter Dissemination Locked
          </h1>
          <p className="text-sm text-slate-600">
            Batch <span className="font-mono font-bold">{batch.batchReference}</span> must
            be approved by the Director General before nomination letters can be
            disseminated.
          </p>
          <Link
            href="/LocalInspectionReports/PRS/schedule/inbox"
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-xs font-bold rounded-lg"
          >
            <ArrowLeft className="w-4 h-4" /> Back to PRS Inbox
          </Link>
        </div>
      </main>
    );
  }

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

  const scheduleIds = rawSchedules.map((s) => s.scheduleId).filter(Boolean);

  const assignments =
    scheduleIds.length > 0
      ? await db
          .select({
            scheduleId: inspectionTeamAssignments.scheduleId,
            inspectorId: inspectionTeamAssignments.inspectorId,
            role: inspectionTeamAssignments.role,
          })
          .from(inspectionTeamAssignments)
          .where(inArray(inspectionTeamAssignments.scheduleId, scheduleIds))
      : [];

  const allUsers = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      rank: users.rank,
      role: users.role,
    })
    .from(users);

  const usersById = new Map(allUsers.map((u) => [u.id, u]));
  const nominatedIds = Array.from(
    new Set(assignments.map((a) => a.inspectorId).filter(Boolean))
  );

  const letters = nominatedIds.map((officerId, idx) => {
    const officer = usersById.get(officerId);
    const officerName = officer?.name || "Nominated Officer";
    const officerRank = officer?.rank || officer?.role || "ACRO";
    const officerEmail = officer?.email || "prs@nafdac.gov.ng";

    const officerScheduleIds = Array.from(
      new Set(
        assignments
          .filter((a) => a.inspectorId === officerId)
          .map((a) => a.scheduleId)
      )
    );

    const officerAssignments: NominatedAssignmentDetail[] = officerScheduleIds
      .map((sId) => {
        const sched = rawSchedules.find((s) => s.scheduleId === sId);
        if (!sched) return null;

        const myRole =
          assignments.find(
            (a) => a.scheduleId === sId && a.inspectorId === officerId
          )?.role || "CO_INSPECTOR";

        const teammates = assignments
          .filter(
            (a) => a.scheduleId === sId && a.inspectorId !== officerId
          )
          .map((a) => {
            const mate = usersById.get(a.inspectorId);
            return {
              name: mate?.name || "Assigned Officer",
              rank: mate?.rank || mate?.role || "Officer",
              role: a.role,
            };
          });

        const detailsObj =
          sched.details && typeof sched.details === "object"
            ? (sched.details as Record<string, any>)
            : {};

        return {
          scheduleId: sId,
          companyName:
            sched.foreignCompanyName ||
            sched.facilityName ||
            sched.localCompanyName ||
            "Registered Establishment",
          companyAddress:
            sched.foreignCompanyAddress ||
            sched.facilityAddress ||
            sched.localCompanyAddress ||
            "Address on file",
          country:
            sched.facilityCountry ||
            detailsObj.country ||
            (batch.isForeign ? "Foreign Jurisdiction" : "Nigeria"),
          scheduledDate: sched.scheduledDate || "",
          inspectionType: sched.applicationType || "Foreign GMP Inspection",
          role: myRole,
          teammates,
        };
      })
      .filter((item): item is NominatedAssignmentDetail => Boolean(item));

    return buildOfficerNominationLetter({
      batchId: batch.id,
      batchReference: batch.batchReference,
      batchTitle: batch.title,
      officerId,
      officerName,
      officerRank,
      officerEmail,
      indexNumber: idx + 1,
      assignments: officerAssignments,
    });
  });

  return (
    <main className="min-h-screen bg-slate-100 p-6 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap justify-between items-center gap-4">
          <Link
            href="/LocalInspectionReports/PRS/schedule/inbox"
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" /> Back to PRS Schedule Inbox
          </Link>
          <div className="text-xs text-slate-500 font-mono">
            Batch: <span className="font-bold text-slate-800">{batch.batchReference}</span>
          </div>
        </div>

        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Nomination Letters Dissemination (Annexure 5 — NAFDAC-QMS-023-03)
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Review generated internal memo nomination letters for each assigned officer and send attachments.
          </p>
        </div>

        <DisseminateLettersClient
          batchId={batch.id}
          batchReference={batch.batchReference}
          batchTitle={batch.title}
          letters={letters}
          userId={userId}
        />
      </div>
    </main>
  );
}