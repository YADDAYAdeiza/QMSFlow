import { db } from "@/db";
import { scheduleBatches, scheduleBatchesRoutine, users } from "@/db/schema";
import { inspectionScheduleBatchWorkflow } from "@/config/workflows/inspectionScheduleBatchWorkflow";
import { eq, or, and, desc } from "drizzle-orm";
import React from "react";
import Link from "next/link";
import DirectorBatchActionModal from "./DirectorBatchActionModal";
import BatchHistoryModal from "./BatchHistoryModal";
import RoutineDirectorActions from "@/components/LocalInspectionReports/RoutineDirectorActions";

export const dynamic = "force-dynamic";

export default async function DirectorScheduleInboxPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = (await searchParams) || {};
  const activeTab = tab || "pending_local";

  const { steps, statuses } = inspectionScheduleBatchWorkflow;

  // 1. Fetch only Director-relevant routine batches using inspectionScheduleBatchWorkflow
  const routineBatches = await db
    .select({
      id: scheduleBatchesRoutine.id,
      batchReference: scheduleBatchesRoutine.batchReference,
      title: scheduleBatchesRoutine.title,
      startDate: scheduleBatchesRoutine.startDate,
      endDate: scheduleBatchesRoutine.endDate,
      status: scheduleBatchesRoutine.status,
      currentPoint: scheduleBatchesRoutine.currentPoint,
      history: scheduleBatchesRoutine.history,
      createdAt: scheduleBatchesRoutine.createdAt,
      endorsedByName: users.name,
    })
    .from(scheduleBatchesRoutine)
    .leftJoin(users, eq(scheduleBatchesRoutine.endorsedBy, users.id))
    .where(
      or(
        and(
          eq(scheduleBatchesRoutine.currentPoint, steps.SCHEDULE_DRAFT.currentPoint),
          eq(scheduleBatchesRoutine.status, steps.SCHEDULE_DRAFT.statusLabel)
        ),
        and(
          eq(scheduleBatchesRoutine.status, statuses.REWORK_REQUIRED),
          eq(scheduleBatchesRoutine.currentPoint, steps.REWORK_REQUIRED.currentPoint)
        ),
        and(
          eq(scheduleBatchesRoutine.status, statuses.INSPECTION_SCHEDULED),
          eq(
            scheduleBatchesRoutine.currentPoint,
            steps.INSPECTION_SCHEDULED.currentPoint
          )
        )
      )
    )
    .orderBy(desc(scheduleBatchesRoutine.createdAt));

  const pendingRoutineBatches = routineBatches.filter(
    (b) =>
      b.currentPoint === steps.SCHEDULE_DRAFT.currentPoint &&
      b.status === steps.SCHEDULE_DRAFT.statusLabel
  );

  const reworkRoutineBatches = routineBatches.filter(
    (b) =>
      b.status === statuses.REWORK_REQUIRED &&
      b.currentPoint === steps.REWORK_REQUIRED.currentPoint
  );

  const approvedRoutineBatches = routineBatches.filter(
    (b) =>
      b.status === statuses.INSPECTION_SCHEDULED &&
      b.currentPoint === steps.INSPECTION_SCHEDULED.currentPoint
  );

  // 2. Fetch non-routine (requested) batches
  const rawBatches = await db
    .select({
      id: scheduleBatches.id,
      batchReference: scheduleBatches.batchReference,
      title: scheduleBatches.title,
      startDate: scheduleBatches.startDate,
      endDate: scheduleBatches.endDate,
      status: scheduleBatches.status,
      currentPoint: scheduleBatches.currentPoint,
      history: scheduleBatches.history,
      createdAt: scheduleBatches.createdAt,
      endorsedByName: users.name,
      isForeign: scheduleBatches.isForeign,
    })
    .from(scheduleBatches)
    .leftJoin(users, eq(scheduleBatches.endorsedBy, users.id))
    .where(
      or(
        and(
          eq(scheduleBatches.currentPoint, steps.SCHEDULE_DRAFT.currentPoint),
          eq(scheduleBatches.status, statuses.PENDING_APPROVAL)
        ),
        eq(scheduleBatches.status, statuses.INSPECTION_SCHEDULED),
        eq(scheduleBatches.status, statuses.REWORK_REQUIRED)
      )
    )
    .orderBy(desc(scheduleBatches.createdAt));

  const pendingLocalBatches = rawBatches.filter(
    (b) => b.status === statuses.PENDING_APPROVAL && !b.isForeign
  );
  const pendingForeignBatches = rawBatches.filter(
    (b) => b.status === statuses.PENDING_APPROVAL && b.isForeign
  );
  const approvedBatches = rawBatches.filter(
    (b) => b.status === statuses.INSPECTION_SCHEDULED
  );
  const reworkBatches = rawBatches.filter(
    (b) => b.status === statuses.REWORK_REQUIRED
  );

  type InboxRow = {
    id: string;
    batchReference: string;
    title: string;
    startDate: string;
    endDate: string;
    status: string;
    currentPoint: string;
    history: unknown;
    createdAt: Date | string | null;
    endorsedByName: string | null;
    isForeign?: boolean | null;
    isRoutine?: boolean;
  };

  let currentList: InboxRow[] = pendingLocalBatches.map((b) => ({
    ...b,
    isRoutine: false,
  }));
  if (activeTab === "pending_foreign") {
    currentList = pendingForeignBatches.map((b) => ({ ...b, isRoutine: false }));
  } else if (activeTab === "routine") {
    currentList = pendingRoutineBatches.map((b) => ({
      ...b,
      isForeign: false,
      isRoutine: true,
    }));
  } else if (activeTab === "routine_rework") {
    currentList = reworkRoutineBatches.map((b) => ({
      ...b,
      isForeign: false,
      isRoutine: true,
    }));
  } else if (activeTab === "routine_approved") {
    currentList = approvedRoutineBatches.map((b) => ({
      ...b,
      isForeign: false,
      isRoutine: true,
    }));
  } else if (activeTab === "rework") {
    currentList = reworkBatches.map((b) => ({ ...b, isRoutine: false }));
  } else if (activeTab === "approved") {
    currentList = approvedBatches.map((b) => ({ ...b, isRoutine: false }));
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 font-sans">
      <header className="border-b pb-5 border-slate-200">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Directorate Inspection Schedule Approvals
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Review, approve, or return proposed inspection schedule batches recommended by the Divisional Deputy Director.
        </p>
      </header>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 gap-2 flex-wrap">
        <Link
          href="?tab=pending_local"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "pending_local"
              ? "border-blue-600 text-blue-600 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          Pending Local Schedules ({pendingLocalBatches.length})
        </Link>
        <Link
          href="?tab=pending_foreign"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "pending_foreign"
              ? "border-indigo-600 text-indigo-600 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          Pending GMP (Foreign) Schedules ({pendingForeignBatches.length})
        </Link>
        <Link
          href="?tab=routine"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "routine"
              ? "border-emerald-600 text-emerald-700 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          Routine Pending Sign-Off ({pendingRoutineBatches.length})
        </Link>
        <Link
          href="?tab=routine_rework"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "routine_rework"
              ? "border-amber-600 text-amber-700 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          Routine Rework ({reworkRoutineBatches.length})
        </Link>
        <Link
          href="?tab=routine_approved"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "routine_approved"
              ? "border-teal-600 text-teal-700 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          Routine Approved ({approvedRoutineBatches.length})
        </Link>
        <Link
          href="?tab=rework"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "rework"
              ? "border-amber-600 text-amber-600 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          Out for Rework ({reworkBatches.length})
        </Link>
        <Link
          href="?tab=approved"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "approved"
              ? "border-emerald-600 text-emerald-600 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          Approved Logs ({approvedBatches.length})
        </Link>
      </div>

      {/* Table Display */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        {currentList.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-sm">
            No schedule batches found matching this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="p-4">Batch Ref</th>
                  <th className="p-4">Schedule Title</th>
                  <th className="p-4">Endorsed By</th>
                  <th className="p-4">Type</th>
                  <th className="p-4">Status</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {currentList.map((batch) => (
                  <tr key={batch.id} className="hover:bg-slate-50/50">
                    <td className="p-4 font-mono font-medium text-slate-900">
                      {batch.batchReference}
                    </td>
                    <td className="p-4 font-semibold text-slate-800">
                      <div>{batch.title}</div>
                      <div className="text-xs font-normal text-slate-500">
                        {batch.currentPoint}
                      </div>
                    </td>
                    <td className="p-4 text-slate-600">
                      {batch.endorsedByName || "Divisional Deputy Director"}
                    </td>
                    <td className="p-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                          batch.isRoutine
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : batch.isForeign
                            ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                            : "bg-slate-100 text-slate-700 border border-slate-200"
                        }`}
                      >
                        {batch.isRoutine
                          ? "Routine GMP"
                          : batch.isForeign
                          ? "GMP Foreign"
                          : "Local Inspection"}
                      </span>
                    </td>
                    <td className="p-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                          batch.status === statuses.INSPECTION_SCHEDULED
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : batch.status === statuses.REWORK_REQUIRED
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : "bg-blue-50 text-blue-700 border-blue-200"
                        }`}
                      >
                        {batch.status}
                      </span>
                    </td>
                    <td className="p-4 text-right space-x-2 whitespace-nowrap">
                      {batch.isRoutine ? (
                        <>
                          <Link
                            href={`/LocalInspectionReports/routine-schedule/print?batchId=${batch.id}&readOnly=true`}
                            target="_blank"
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-md border border-slate-300 inline-flex items-center gap-1"
                          >
                            👁️ View
                          </Link>

                          <BatchHistoryModal
                            batchReference={batch.batchReference}
                            title={batch.title}
                            history={batch.history as any}
                          />

                          {activeTab === "routine" && (
                            <RoutineDirectorActions
                              batchId={batch.id}
                              title={batch.title}
                              currentPoint={batch.currentPoint}
                              status={batch.status}
                            />
                          )}
                        </>
                      ) : (
                        <>
                          <Link
                            href={`/LocalInspectionReports/Director/schedules/batch/${batch.id}`}
                            target="_blank"
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-md border border-slate-300 inline-flex items-center gap-1"
                          >
                            👁️ View Inspection Schedules
                          </Link>

                          <BatchHistoryModal
                            batchReference={batch.batchReference}
                            title={batch.title}
                            history={batch.history as any}
                          />

                          {(activeTab === "pending_local" ||
                            activeTab === "pending_foreign" ||
                            activeTab === "rework") && (
                            <DirectorBatchActionModal
                              batchId={batch.id}
                              title={batch.title}
                            />
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}