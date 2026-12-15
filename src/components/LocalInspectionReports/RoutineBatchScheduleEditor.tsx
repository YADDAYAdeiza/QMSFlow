"use client";

import React, { useEffect, useState } from "react";
import {
  useRoutineBatchScheduleManager,
  type InspectorOption,
} from "@/hooks/LocalInspectionReports/useRoutineBatchScheduleManager";

interface RoutineBatchScheduleEditorProps {
  inspectors: InspectorOption[];
  initialBatchId?: string;
  initialStartDate?: string;
  initialEndDate?: string;
}

const RISK_BADGE_STYLES: Record<string, string> = {
  C: "bg-rose-100 text-rose-800 border-rose-200",
  B: "bg-amber-100 text-amber-800 border-amber-200",
  A: "bg-emerald-100 text-emerald-800 border-emerald-200",
};

export default function RoutineBatchScheduleEditor({
  inspectors,
  initialBatchId,
  initialStartDate,
  initialEndDate,
}: RoutineBatchScheduleEditorProps) {
  const [riskFilter, setRiskFilter] = useState<string>("ALL");
  const [excludeScheduled, setExcludeScheduled] = useState<boolean>(true);

  const {
    batchId,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    remarks,
    setRemarks,
    candidates,
    rows,
    isLoadingCandidates,
    isSaving,
    errorMessage,
    successMessage,
    loadCandidates,
    addCandidateToBatch,
    removeRowFromBatch,
    updateRowField,
    toggleSecondaryInspector,
    saveRoutineBatch,
  } = useRoutineBatchScheduleManager({
    initialBatchId,
    initialStartDate,
    initialEndDate,
  });

  useEffect(() => {
    loadCandidates({
      excludeAlreadyScheduled: excludeScheduled,
      riskRatings: riskFilter === "ALL" ? undefined : [riskFilter],
    });
  }, [loadCandidates, excludeScheduled, riskFilter]);

  const selectedFacilityIds = new Set(rows.map((r) => r.facilityId));

  return (
    <div className="space-y-6">
      {/* Batch Metadata Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <span className="inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 mb-1">
              Routine GMP Oversight • Risk-Based Batching
            </span>
            <h2 className="text-lg font-bold text-slate-900">
              Routine Inspection Batch Scheduler
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Schedules risk-categorized facilities ordered by Risk Tier (C → B → A) and Next Inspection Date without requiring application records.
            </p>
          </div>

          {batchId && (
            <div className="text-xs font-mono bg-slate-100 text-slate-700 px-3 py-1.5 rounded-lg border border-slate-200">
              Batch ID: <span className="font-semibold">{batchId.slice(0, 8)}…</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1">
              Batch Start Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1">
              Batch End Date
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-1">
              Scheduling Notes / Routing Remarks
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional notes for batch history log..."
              className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>
        </div>

        {errorMessage && (
          <div className="mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
            {errorMessage}
          </div>
        )}

        {successMessage && (
          <div className="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
            {successMessage}
          </div>
        )}
      </div>

      {/* Step 1: Candidate Categorized Facilities */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-700">
              1. Categorized Facilities Due for Routine Inspection
            </h3>
            <p className="text-xs text-slate-500">
              Prioritized by highest risk tier first (C, then B, then A), then earliest next inspection date.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {["ALL", "C", "B", "A"].map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setRiskFilter(tier)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold border transition-colors cursor-pointer ${
                  riskFilter === tier
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                }`}
              >
                {tier === "ALL" ? "All Tiers" : `Tier ${tier}`}
              </button>
            ))}

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 ml-2 cursor-pointer">
              <input
                type="checkbox"
                checked={excludeScheduled}
                onChange={(e) => setExcludeScheduled(e.target.checked)}
                className="rounded border-slate-300"
              />
              Hide active scheduled
            </label>
          </div>
        </div>

        {isLoadingCandidates ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            Loading categorized facilities...
          </p>
        ) : candidates.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200">
            No categorized facilities match the current filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-3">Risk</th>
                  <th className="py-2.5 px-3">Company & Facility</th>
                  <th className="py-2.5 px-3">Next Inspection</th>
                  <th className="py-2.5 px-3">Current Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidates.map((cand) => {
                  const ratingKey = (cand.riskRating || "").toUpperCase();
                  const badgeClass =
                    RISK_BADGE_STYLES[ratingKey] ||
                    "bg-slate-100 text-slate-700 border-slate-200";
                  const isAdded = selectedFacilityIds.has(cand.facilityId);

                  return (
                    <tr key={cand.facilityId} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border font-bold text-[11px] ${badgeClass}`}
                        >
                          {cand.riskRating || "N/A"}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-800">
                          {cand.companyName}
                        </div>
                        <div className="text-slate-500">
                          {cand.facilityName}
                          {cand.facilityAddress ? ` • ${cand.facilityAddress}` : ""}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">
                        {cand.nextInspectionDate || "Not set"}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {cand.existingScheduleStatus || "Categorized / Unscheduled"}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          disabled={isAdded}
                          onClick={() => addCandidateToBatch(cand)}
                          className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-colors cursor-pointer ${
                            isAdded
                              ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                              : "bg-emerald-600 hover:bg-emerald-700 text-white"
                          }`}
                        >
                          {isAdded ? "In Batch" : "+ Add to Batch"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Step 2: Active Batch Assignment Table */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-700">
              2. Selected Routine Batch Items ({rows.length})
            </h3>
            <p className="text-xs text-slate-500">
              Assign inspection dates, inspection teams, and logistics details for each selected facility.
            </p>
          </div>

          <button
            type="button"
            disabled={isSaving || rows.length === 0}
            onClick={saveRoutineBatch}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
          >
            {isSaving ? "Saving Routine Batch..." : "Save Routine Schedule Batch"}
          </button>
        </div>

        {rows.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200">
            No facilities added to this routine batch yet. Click &ldquo;+ Add to Batch&rdquo; above.
          </p>
        ) : (
          <div className="space-y-4">
            {rows.map((row) => (
              <div
                key={row.rowKey}
                className="border border-slate-200 rounded-xl p-4 bg-slate-50/40 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <span className="font-bold text-sm text-slate-900">
                      {row.companyName}
                    </span>
                    <span className="text-xs text-slate-500 ml-2">
                      ({row.facilityName}) • Risk Tier:{" "}
                      <strong className="text-slate-800">
                        {row.riskRating || "N/A"}
                      </strong>
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeRowFromBatch(row.rowKey)}
                    className="text-xs font-bold text-rose-600 hover:text-rose-800 cursor-pointer self-start sm:self-auto"
                  >
                    Remove
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Scheduled Date *
                    </label>
                    <input
                      type="date"
                      value={row.scheduledDate}
                      onChange={(e) =>
                        updateRowField(row.rowKey, "scheduledDate", e.target.value)
                      }
                      className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Team Leader *
                    </label>
                    <select
                      value={row.teamLeaderId}
                      onChange={(e) =>
                        updateRowField(row.rowKey, "teamLeaderId", e.target.value)
                      }
                      className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      <option value="">-- Select Team Leader --</option>
                      {inspectors.map((ins) => (
                        <option key={ins.id} value={ins.id}>
                          {ins.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Inspection Type
                    </label>
                    <input
                      type="text"
                      value={row.inspectionType}
                      onChange={(e) =>
                        updateRowField(row.rowKey, "inspectionType", e.target.value)
                      }
                      className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Assigned Driver
                    </label>
                    <input
                      type="text"
                      value={row.driver}
                      onChange={(e) =>
                        updateRowField(row.rowKey, "driver", e.target.value)
                      }
                      placeholder="Optional driver name"
                      className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    />
                  </div>
                </div>

                {/* Co-Inspectors & Trainees */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                    <div className="text-[11px] font-bold text-slate-600 mb-1.5">
                      Co-Inspectors
                    </div>
                    <div className="flex flex-wrap gap-2 max-h-24 overflow-y-auto">
                      {inspectors.map((ins) => {
                        const checked = row.coInspectorIds.includes(ins.id);
                        return (
                          <label
                            key={ins.id}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={ins.id === row.teamLeaderId}
                              onChange={() =>
                                toggleSecondaryInspector(
                                  row.rowKey,
                                  "coInspectorIds",
                                  ins.id
                                )
                              }
                            />
                            {ins.name}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                    <div className="text-[11px] font-bold text-slate-600 mb-1.5">
                      Trainee Inspectors
                    </div>
                    <div className="flex flex-wrap gap-2 max-h-24 overflow-y-auto">
                      {inspectors.map((ins) => {
                        const checked = row.traineeIds.includes(ins.id);
                        return (
                          <label
                            key={ins.id}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={ins.id === row.teamLeaderId}
                              onChange={() =>
                                toggleSecondaryInspector(
                                  row.rowKey,
                                  "traineeIds",
                                  ins.id
                                )
                              }
                            />
                            {ins.name}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}