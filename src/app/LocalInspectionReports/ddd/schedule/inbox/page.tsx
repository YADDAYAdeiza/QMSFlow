import { db } from "@/db";
import { scheduleBatches, scheduleBatchesRoutine, users } from "@/db/schema";
import { inspectionScheduleBatchWorkflow } from "@/config/workflows/inspectionScheduleBatchWorkflow";
import { eq, or, and, desc, inArray } from "drizzle-orm";
import React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle,
  Clock,
  Edit3,
  Eye,
  Globe,
  PlusCircle,
} from "lucide-react";
import BatchHistoryModal from "@/app/LocalInspectionReports/Director/schedules/BatchHistoryModal";
import RecommendRoutineBatchButton from "@/components/LocalInspectionReports/RecommendRoutineBatchButton";

export const dynamic = "force-dynamic";

export default async function DivisionalDeputyDirectorScheduleInboxPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = (await searchParams) || {};
  const activeTab = tab || "rework";

  const { steps, statuses } = inspectionScheduleBatchWorkflow;

  const dddRoutineRelevantPoints = [
    steps.DDD_SCHEDULE_ROUTING.currentPoint,
    steps.REWORK_REQUIRED.currentPoint,
    steps.INSPECTION_SCHEDULED.currentPoint,
  ];

  // 1. Fetch routine batches relevant to the Divisional Deputy Director
  const allRoutineBatches = await db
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
    .where(inArray(scheduleBatchesRoutine.currentPoint, dddRoutineRelevantPoints))
    .orderBy(desc(scheduleBatchesRoutine.createdAt));

  const routineDraftBatches = allRoutineBatches.filter(
    (b) => b.currentPoint === steps.DDD_SCHEDULE_ROUTING.currentPoint
  );

  const routineReworkBatches = allRoutineBatches.filter(
    (b) =>
      b.status === statuses.REWORK_REQUIRED ||
      b.currentPoint === steps.REWORK_REQUIRED.currentPoint
  );

  const routineApprovedBatches = allRoutineBatches.filter(
    (b) =>
      b.status === statuses.INSPECTION_SCHEDULED ||
      b.currentPoint === steps.INSPECTION_SCHEDULED.currentPoint
  );

  // 2. Fetch non-routine batches from public.schedule_batches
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
      isForeign: scheduleBatches.isForeign,
      endorsedByName: users.name,
    })
    .from(scheduleBatches)
    .leftJoin(users, eq(scheduleBatches.endorsedBy, users.id))
    .where(
      or(
        and(
          eq(scheduleBatches.status, statuses.REWORK_REQUIRED),
          eq(scheduleBatches.currentPoint, steps.REWORK_REQUIRED.currentPoint)
        ),
        and(
          eq(scheduleBatches.status, steps.SCHEDULE_DRAFT.statusLabel),
          eq(scheduleBatches.currentPoint, steps.SCHEDULE_DRAFT.currentPoint)
        ),
        and(
          eq(scheduleBatches.status, statuses.INSPECTION_SCHEDULED),
          eq(
            scheduleBatches.currentPoint,
            steps.INSPECTION_SCHEDULED.currentPoint
          )
        )
      )
    )
    .orderBy(desc(scheduleBatches.createdAt));

  const localReworkBatches = rawBatches.filter(
    (b) => !b.isForeign && b.status === statuses.REWORK_REQUIRED
  );

  const foreignReworkBatches = rawBatches.filter(
    (b) => Boolean(b.isForeign) && b.status === statuses.REWORK_REQUIRED
  );

  const pendingBatches = rawBatches.filter(
    (b) =>
      b.status === steps.SCHEDULE_DRAFT.statusLabel &&
      b.currentPoint === steps.SCHEDULE_DRAFT.currentPoint
  );

  const approvedBatches = rawBatches.filter(
    (b) =>
      b.status === statuses.INSPECTION_SCHEDULED ||
      b.currentPoint === steps.INSPECTION_SCHEDULED.currentPoint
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
    isForeign?: boolean | null;
    isRoutine?: boolean;
    endorsedByName: string | null;
  };

  let currentList: InboxRow[] = localReworkBatches.map((b) => ({
    ...b,
    isRoutine: false,
  }));

  if (activeTab === "routine") {
    currentList = routineDraftBatches.map((b) => ({
      ...b,
      isForeign: false,
      isRoutine: true,
    }));
  } else if (activeTab === "routine_rework") {
    currentList = routineReworkBatches.map((b) => ({
      ...b,
      isForeign: false,
      isRoutine: true,
    }));
  } else if (activeTab === "routine_approved") {
    currentList = routineApprovedBatches.map((b) => ({
      ...b,
      isForeign: false,
      isRoutine: true,
    }));
  } else if (activeTab === "foreign_rework") {
    currentList = foreignReworkBatches.map((b) => ({ ...b, isRoutine: false }));
  } else if (activeTab === "pending") {
    currentList = pendingBatches.map((b) => ({ ...b, isRoutine: false }));
  } else if (activeTab === "approved") {
    currentList = approvedBatches.map((b) => ({ ...b, isRoutine: false }));
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 font-sans">
      <header className="border-b pb-5 border-slate-200 flex flex-wrap justify-between items-end gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Divisional Deputy Director Inspection Schedule Management
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Track, revise, and resubmit batch inspection schedules for Directorate endorsement.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/LocalInspectionReports/ddd/inbox"
            className="px-4 py-2 bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold rounded-lg shadow-xs inline-flex items-center gap-1.5 transition-colors"
          >
            <Edit3 className="w-4 h-4" />
            Set Inspection
          </Link>
          <Link
            href="/LocalInspectionReports/ddd/schedule/print"
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-xs inline-flex items-center gap-1.5 transition-colors"
          >
            <PlusCircle className="w-4 h-4" />
            Create / Draft New Schedule
          </Link>
        </div>
      </header>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 gap-2 overflow-x-auto">
        <Link
          href="?tab=rework"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === "rework"
              ? "border-amber-600 text-amber-600 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-amber-500" />
          Returned for Rework ({localReworkBatches.length})
        </Link>

        <Link
          href="?tab=routine"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === "routine"
              ? "border-emerald-600 text-emerald-700 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <CalendarClock className="w-4 h-4 text-emerald-600" />
          Routine Inspections ({routineDraftBatches.length})
        </Link>

        <Link
          href="?tab=routine_rework"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === "routine_rework"
              ? "border-amber-600 text-amber-700 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          Routine Rework ({routineReworkBatches.length})
        </Link>

        <Link
          href="?tab=routine_approved"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === "routine_approved"
              ? "border-teal-600 text-teal-700 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <CheckCircle className="w-4 h-4 text-teal-600" />
          Routine Approved ({routineApprovedBatches.length})
        </Link>

        <Link
          href="?tab=foreign_rework"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === "foreign_rework"
              ? "border-purple-600 text-purple-600 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <Globe className="w-4 h-4 text-purple-600" />
          Pending GMP (Foreign) Schedules ({foreignReworkBatches.length})
        </Link>

        <Link
          href="?tab=pending"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === "pending"
              ? "border-blue-600 text-blue-600 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <Clock className="w-4 h-4 text-blue-500" />
          Pending Director Review ({pendingBatches.length})
        </Link>

        <Link
          href="?tab=approved"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === "approved"
              ? "border-emerald-600 text-emerald-600 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <CheckCircle className="w-4 h-4 text-emerald-500" />
          Director Approved ({approvedBatches.length})
        </Link>
      </div>

      {/* Routine Inspection Banner */}
      {activeTab === "routine" && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-start gap-3">
          <CalendarClock className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Routine GMP Inspection Batches:</span> Showing draft batches awaiting Divisional Deputy Director routing. Open any batch to edit dates or inspector teams, and recommend it for Director approval.
          </div>
        </div>
      )}

      {/* Routine Rework Alert Banner */}
      {activeTab === "routine_rework" && routineReworkBatches.length > 0 && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Routine Rework Required:</span> The Director returned one or more routine inspection batches with remarks. Click <strong>&ldquo;Modify &amp; Resubmit&rdquo;</strong> to revise and re-recommend for approval.
          </div>
        </div>
      )}

      {/* Routine Approved Banner */}
      {activeTab === "routine_approved" && (
        <div className="p-4 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-900 flex items-start gap-3">
          <CheckCircle className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Approved Routine Batches:</span> View-only archive of routine GMP inspection schedules approved by the Director.
          </div>
        </div>
      )}

      {/* Foreign GMP Rework Alert Banner */}
      {activeTab === "foreign_rework" && foreignReworkBatches.length > 0 && (
        <div className="p-4 bg-purple-50 border border-purple-200 rounded-xl text-xs text-purple-900 flex items-start gap-3">
          <Globe className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Foreign GMP Inspection Rework:</span> Director / PRS returned one or more foreign inspection batches. Click <strong>&ldquo;Modify &amp; Resubmit&rdquo;</strong> to adjust factory allocations or inspector teams.
          </div>
        </div>
      )}

      {/* Standard Rework Alert Header Banner */}
      {activeTab === "rework" && localReworkBatches.length > 0 && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Attention Required:</span> The Director has returned one or more schedule batches with notes. Click <strong>&ldquo;Modify &amp; Resubmit&rdquo;</strong> to adjust assignments or dates and re-recommend for approval.
          </div>
        </div>
      )}

      {/* Table Display */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        {currentList.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-sm">
            No schedule batches found matching this criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="p-4">Batch Ref</th>
                  <th className="p-4">Schedule Title</th>
                  <th className="p-4">Scope</th>
                  <th className="p-4">Current Desk / Status</th>
                  <th className="p-4">Latest Director / PRS Notes</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {currentList.map((batch) => {
                  const historyArr = Array.isArray(batch.history) ? (batch.history as any[]) : [];
                  const lastReworkNote = historyArr
                    .slice()
                    .reverse()
                    .find(
                      (h) =>
                        h.action === "RETURNED_FOR_REWORK" ||
                        h.action === "REWORK" ||
                        h.action === "REWORK_REQUIRED" ||
                        h.action === "PRS_REWORK_REQUESTED"
                    )?.comments;

                  const isBatchApproved =
                    batch.status === statuses.INSPECTION_SCHEDULED ||
                    batch.currentPoint === steps.INSPECTION_SCHEDULED.currentPoint;

                  return (
                    <tr key={batch.id} className="hover:bg-slate-50/50">
                      <td className="p-4 font-mono font-medium text-slate-900">
                        {batch.batchReference}
                      </td>
                      <td className="p-4 font-semibold text-slate-800">
                        <div>{batch.title}</div>
                        <div className="text-xs font-normal text-slate-500">
                          {String(batch.startDate)} to {String(batch.endDate)}
                        </div>
                      </td>
                      <td className="p-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                            batch.isRoutine
                              ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                              : batch.isForeign
                              ? "bg-purple-100 text-purple-800 border border-purple-200"
                              : "bg-slate-100 text-slate-700 border border-slate-200"
                          }`}
                        >
                          {batch.isRoutine ? (
                            <>
                              <CalendarClock className="w-3 h-3 text-emerald-700" /> Routine GMP
                            </>
                          ) : batch.isForeign ? (
                            <>
                              <Globe className="w-3 h-3 text-purple-600" /> Foreign GMP
                            </>
                          ) : (
                            "Local Facility"
                          )}
                        </span>
                      </td>
                      <td className="p-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                            isBatchApproved
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : batch.status === statuses.REWORK_REQUIRED
                              ? "bg-amber-50 text-amber-700 border-amber-200"
                              : "bg-blue-50 text-blue-700 border-blue-200"
                          }`}
                        >
                          {isBatchApproved ? "APPROVED" : batch.status}
                        </span>
                      </td>
                      <td className="p-4 max-w-xs text-xs text-slate-600 truncate">
                        {lastReworkNote ? (
                          <span className="italic text-amber-900 font-medium bg-amber-50 px-2 py-1 rounded border border-amber-200 block truncate">
                            &ldquo;{lastReworkNote}&rdquo;
                          </span>
                        ) : (
                          <span className="text-slate-400">None</span>
                        )}
                      </td>
                      <td className="p-4 text-right space-x-2 whitespace-nowrap">
                        <BatchHistoryModal
                          batchReference={batch.batchReference}
                          title={batch.title}
                          history={historyArr}
                        />

                        {batch.isRoutine ? (
                          isBatchApproved ? (
                            <Link
                              href={`/LocalInspectionReports/routine-schedule/print?batchId=${batch.id}&readOnly=true`}
                              target="_blank"
                              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-md border border-slate-300 inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" /> View Sheet
                            </Link>
                          ) : (
                            <>
                              <Link
                                href={`/LocalInspectionReports/routine-schedule/print?batchId=${batch.id}`}
                                className={`px-3 py-1.5 text-white text-xs font-bold rounded-md shadow-xs inline-flex items-center gap-1.5 transition-colors ${
                                  batch.status === statuses.REWORK_REQUIRED
                                    ? "bg-amber-600 hover:bg-amber-700"
                                    : "bg-emerald-600 hover:bg-emerald-700"
                                }`}
                              >
                                <Edit3 className="w-3.5 h-3.5" />{" "}
                                {batch.status === statuses.REWORK_REQUIRED
                                  ? "Modify & Resubmit"
                                  : "View / Edit Batch"}
                              </Link>
                              <RecommendRoutineBatchButton
                                batchId={batch.id}
                                currentPoint={batch.currentPoint}
                              />
                            </>
                          )
                        ) : batch.status === statuses.REWORK_REQUIRED ? (
                          <Link
                            href={
                              batch.isForeign
                                ? `/LocalInspectionReports/ddd/schedule/print?batchId=${batch.id}&foreign=true`
                                : `/LocalInspectionReports/ddd/schedule/print?batchId=${batch.id}`
                            }
                            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-md shadow-xs inline-flex items-center gap-1.5 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Modify &amp; Resubmit
                          </Link>
                        ) : (
                          <Link
                            href={`/LocalInspectionReports/ddd/schedule/batch/${batch.id}`}
                            target="_blank"
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-md border border-slate-300 inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" /> View Sheet
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}