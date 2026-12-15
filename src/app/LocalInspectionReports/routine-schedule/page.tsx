import React from "react";
import { db } from "@/db";
import { users } from "@/db/schema";
import { asc } from "drizzle-orm";
import RoutineBatchScheduleEditor from "@/components/LocalInspectionReports/RoutineBatchScheduleEditor";

export const dynamic = "force-dynamic";

export default async function RoutineSchedulePage({
  searchParams,
}: {
  searchParams: Promise<{
    batchId?: string;
    startDate?: string;
    endDate?: string;
  }>;
}) {
  const resolvedParams = await searchParams;

  const staffRows = await db
    .select({
      id: users.id,
      name: users.name,
      role: users.role,
      division: users.division,
    })
    .from(users)
    .orderBy(asc(users.name));

  const inspectors = staffRows
    .filter((u) => Boolean(u.id) && Boolean(u.name))
    .map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role ?? undefined,
      division: u.division ?? undefined,
    }));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <RoutineBatchScheduleEditor
        inspectors={inspectors}
        initialBatchId={resolvedParams?.batchId}
        initialStartDate={resolvedParams?.startDate}
        initialEndDate={resolvedParams?.endDate}
      />
    </div>
  );
}