// @/app/LocalInspectionReports/DG/schedule/inbox/page.tsx
export const dynamic = "force-dynamic";

import React from "react";
import Link from "next/link";
import { db } from "@/db";
import { scheduleBatches, users } from "@/db/schema";
import { eq, or, desc } from "drizzle-orm";
import { prsInspectionWorkflow } from "@/config/workflows/prsInspectionWorkflow";
import BatchHistoryModal from "@/components/LocalInspectionReports/BatchHistoryModal";
import { CheckCircle2, Clock, Eye, Globe, ShieldCheck } from "lucide-react";

export default async function DGScheduleDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = (await searchParams) || {};
  const activeTab = tab || "pending_dg";

  const dgStep = prsInspectionWorkflow.steps.DG_SCHEDULE;

  const batches = await db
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
      createdAt: scheduleBatches.createdAt,
      endorsedByName: users.name,
    })
    .from(scheduleBatches)
    .leftJoin(users, eq(scheduleBatches.endorsedBy, users.id))
    .where(
      or(
        eq(scheduleBatches.currentPoint, dgStep.currentPoint),
        eq(scheduleBatches.status, dgStep.statusLabel),
        eq(scheduleBatches.status, "APPROVED")
      )
    )
    .orderBy(desc(scheduleBatches.createdAt));

  const pendingDgBatches = batches.filter(
    (b) =>
      b.status !== "APPROVED" &&
      (b.currentPoint === dgStep.currentPoint || b.status === dgStep.statusLabel)
  );

  const approvedBatches = batches.filter((b) => b.status === "APPROVED");

  const visibleBatches =
    activeTab === "approved" ? approvedBatches : pendingDgBatches;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 font-sans">
      <header className="border-b border-slate-200 pb-5 flex flex-wrap justify-between items-end gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-700 mb-1">
            <ShieldCheck className="w-4 h-4" /> Office of the Director General
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            DG Inspection Schedule Clearance Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Review PRS-verified inspection schedule batches and grant final Director General approval.
          </p>
        </div>
      </header>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 gap-2 overflow-x-auto">
        <Link
          href="?tab=pending_dg"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === "pending_dg"
              ? "border-indigo-600 text-indigo-700 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <Clock className="w-4 h-4 text-indigo-600" />
          Pending DG Clearance ({pendingDgBatches.length})
        </Link>

        <Link
          href="?tab=approved"
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === "approved"
              ? "border-emerald-600 text-emerald-700 font-semibold"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          DG Approved ({approvedBatches.length})
        </Link>
      </div>

      {/* Batches Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        {visibleBatches.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-sm">
            No schedule batches in this DG queue.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="p-4">Batch Ref</th>
                  <th className="p-4">Schedule Title</th>
                  <th className="p-4">Scope</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Latest PRS Briefing Notes</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {visibleBatches.map((batch) => {
                  const historyArr = Array.isArray(batch.history)
                    ? (batch.history as any[])
                    : [];
                  const latestPrsNote = historyArr
                    .slice()
                    .reverse()
                    .find((h) => h.action === "PRS_STATISTICAL_VERIFIED")?.comments;

                  return (
                    <tr key={batch.id} className="hover:bg-slate-50/60">
                      <td className="p-4 font-mono font-medium text-slate-900">
                        {batch.batchReference || batch.id.slice(0, 8)}
                      </td>
                      <td className="p-4 font-semibold text-slate-800">
                        <div>{batch.title}</div>
                        <div className="text-xs font-normal text-slate-500">
                          {batch.startDate} to {batch.endDate}
                        </div>
                      </td>
                      <td className="p-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                            batch.isForeign
                              ? "bg-purple-100 text-purple-800 border border-purple-200"
                              : "bg-slate-100 text-slate-700 border border-slate-200"
                          }`}
                        >
                          {batch.isForeign ? (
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
                            batch.status === "APPROVED"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-indigo-50 text-indigo-700 border-indigo-200"
                          }`}
                        >
                          {batch.status}
                        </span>
                      </td>
                      <td className="p-4 max-w-xs text-xs text-slate-600 truncate">
                        {latestPrsNote ? (
                          <span className="italic text-slate-800 bg-slate-100 px-2 py-1 rounded border border-slate-200 block truncate">
                            &quot;{latestPrsNote}&quot;
                          </span>
                        ) : (
                          <span className="text-slate-400">None</span>
                        )}
                      </td>
                      <td className="p-4 text-right space-x-2 whitespace-nowrap">
                        <BatchHistoryModal
                          batchReference={batch.batchReference || batch.id}
                          title={batch.title || "Inspection Schedule"}
                          history={historyArr}
                        />
                        <Link
                          href={`/LocalInspectionReports/DG/schedule/batch/${batch.id}`}
                          className="px-3 py-1.5 bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold rounded-md inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" /> Review &amp; Decide
                        </Link>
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