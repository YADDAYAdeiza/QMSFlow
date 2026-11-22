// @/app/api/LocalInspectionReports/PRS/schedule/nomination-pdf/route.ts
import { NextResponse } from "next/server";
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
import {
  buildOfficerNominationLetter,
  type NominatedAssignmentDetail,
} from "@/lib/LocalInspectionReports/nominationLetterBuilder";
import { generateNominationLetterPdf } from "@/lib/LocalInspectionReports/nominationPdfGenerator";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const batchId = searchParams.get("batchId");
    const officerId = searchParams.get("officerId");

    if (!batchId || !officerId) {
      return NextResponse.json(
        { success: false, error: "batchId and officerId are required." },
        { status: 400 }
      );
    }

    const [batch] = await db
      .select({
        id: scheduleBatches.id,
        batchReference: scheduleBatches.batchReference,
        title: scheduleBatches.title,
        isForeign: scheduleBatches.isForeign,
      })
      .from(scheduleBatches)
      .where(eq(scheduleBatches.id, batchId))
      .limit(1);

    if (!batch) {
      return NextResponse.json(
        { success: false, error: "Batch not found." },
        { status: 404 }
      );
    }

    const localCompanies = aliasedTable(companies, "local_companies");
    const foreignCompanies = aliasedTable(companies, "foreign_companies");

    const rawSchedules = await db
      .select({
        scheduleId: inspectionSchedules.id,
        scheduledDate: inspectionSchedules.scheduledDate,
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
    const officer = usersById.get(officerId);
    if (!officer) {
      return NextResponse.json(
        { success: false, error: "Nominated officer not found." },
        { status: 404 }
      );
    }

    const nominatedIds = Array.from(
      new Set(assignments.map((a) => a.inspectorId).filter(Boolean))
    );
    const indexNumber = Math.max(1, nominatedIds.indexOf(officerId) + 1);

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
          .filter((a) => a.scheduleId === sId && a.inspectorId !== officerId)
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

    const letter = buildOfficerNominationLetter({
      batchId: batch.id,
      batchReference: batch.batchReference,
      batchTitle: batch.title,
      officerId,
      officerName: officer.name || "Nominated Officer",
      officerRank: officer.rank || officer.role || "ACRO",
      officerEmail: officer.email || "prs@nafdac.gov.ng",
      indexNumber,
      assignments: officerAssignments,
    });

    const pdfBytes = await generateNominationLetterPdf(letter);
    const pdfFilename = `${letter.memoRef.replace(/\//g, "_")}.pdf`;

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${pdfFilename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error: any) {
    console.error("Nomination PDF Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to generate PDF." },
      { status: 500 }
    );
  }
}