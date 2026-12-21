"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Printer,
  Save,
  Trash2,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
} from "lucide-react";
import RecommendRoutineBatchButton from "@/components/LocalInspectionReports/RecommendRoutineBatchButton";

export interface RoutineDocumentScheduleItem {
  scheduleId: string;
  facilityId: string;
  companyName: string;
  facilityName: string;
  facilityAddress: string;
  riskRating: string | null;
  nextInspectionDate: string | null;
  inspectionType: string;
  scheduledDate: string;
  driver: string;
  teamLeaderId: string;
  coInspectorIds: string[];
  traineeInspectorIds: string[];
  reportId?: string | null;
  reportDocNumber?: string | null;
  reportUrl?: string | null;
  reportHref?: string | null;
}

export interface RoutineInspectorPoolItem {
  id: string;
  full_name: string;
  division: string;
}

interface RoutineBatchDocumentEditorProps {
  batchId?: string;
  batchReference?: string;
  batchStatus: string;
  currentPoint?: string;
  batchHistory?: any[];
  startDate: string;
  endDate: string;
  scheduleIds: string[];
  initialRows: RoutineDocumentScheduleItem[];
  inspectorPool: RoutineInspectorPoolItem[];
  formattedHeaderDate: string;
  isApproved?: boolean;
  userId?: string;
  isReadOnly?: boolean;
}

export default function RoutineBatchDocumentEditor({
  batchId,
  batchReference,
  batchStatus,
  currentPoint = "Divisional Deputy Director IRSD Routing",
  startDate,
  endDate,
  initialRows,
  inspectorPool,
  formattedHeaderDate,
  isApproved = false,
  isReadOnly = false,
}: RoutineBatchDocumentEditorProps) {
  const [rows, setRows] = useState<RoutineDocumentScheduleItem[]>(initialRows);
  const [batchStartDate, setBatchStartDate] = useState(startDate);
  const [batchEndDate, setBatchEndDate] = useState(endDate);
  const [statusState, setStatusState] = useState(batchStatus);
  const [currentPointState, setCurrentPointState] = useState(currentPoint);
  const [remarks, setRemarks] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [pendingDateWarning, setPendingDateWarning] = useState<string | null>(
    null
  );
  const [message, setMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const locked = isReadOnly || isApproved;

  const inspectorMap = useMemo(() => {
    const map = new Map<string, RoutineInspectorPoolItem>();
    for (const ins of inspectorPool) {
      map.set(ins.id, ins);
    }
    return map;
  }, [inspectorPool]);

  const updateRow = <K extends keyof RoutineDocumentScheduleItem>(
    scheduleId: string,
    field: K,
    value: RoutineDocumentScheduleItem[K]
  ) => {
    setMessage(null);
    setPendingDateWarning(null);
    setRows((prev) =>
      prev.map((row) =>
        row.scheduleId === scheduleId ? { ...row, [field]: value } : row
      )
    );
  };

  const toggleMember = (
    scheduleId: string,
    field: "coInspectorIds" | "traineeInspectorIds",
    inspectorId: string
  ) => {
    setMessage(null);
    setPendingDateWarning(null);
    setRows((prev) =>
      prev.map((row) => {
        if (row.scheduleId !== scheduleId) return row;
        const list = row[field] || [];
        const nextList = list.includes(inspectorId)
          ? list.filter((id) => id !== inspectorId)
          : [...list, inspectorId];
        return { ...row, [field]: nextList };
      })
    );
  };

  const removeRow = (scheduleId: string) => {
    setMessage(null);
    setPendingDateWarning(null);
    setRows((prev) => prev.filter((row) => row.scheduleId !== scheduleId));
  };

  const handleSave = async (bypassDateWarning = false) => {
    setMessage(null);
    if (rows.length === 0) {
      setMessage({
        type: "error",
        text: "Cannot save an empty routine inspection batch.",
      });
      return;
    }

    for (const row of rows) {
      if (!row.scheduledDate) {
        setMessage({
          type: "error",
          text: `Scheduled date is required for ${row.companyName}.`,
        });
        return;
      }
      if (!row.teamLeaderId) {
        setMessage({
          type: "error",
          text: `Please assign a Team Leader for ${row.companyName}.`,
        });
        return;
      }
    }

    const anomalousRows = rows.filter(
      (row) =>
        row.nextInspectionDate &&
        row.scheduledDate &&
        row.nextInspectionDate < row.scheduledDate
    );

    if (anomalousRows.length > 0 && !bypassDateWarning) {
      const summary = anomalousRows
        .map(
          (r) =>
            `${r.companyName} (Next: ${r.nextInspectionDate} < Scheduled: ${r.scheduledDate})`
        )
        .join("; ");
      setPendingDateWarning(
        `Next inspection date is earlier than the scheduled inspection date for: ${summary}. Adjust the date(s) or confirm to save anyway.`
      );
      return;
    }

    setPendingDateWarning(null);
    setIsSaving(true);
    try {
      const updates = rows.map((row) => {
        const inspectors: Array<{
          inspectorId: string;
          role: "TEAM_LEADER" | "CO_INSPECTOR" | "TRAINEE_INSPECTOR";
        }> = [];

        if (row.teamLeaderId) {
          inspectors.push({ inspectorId: row.teamLeaderId, role: "TEAM_LEADER" });
        }
        for (const id of row.coInspectorIds) {
          if (id && id !== row.teamLeaderId) {
            inspectors.push({ inspectorId: id, role: "CO_INSPECTOR" });
          }
        }
        for (const id of row.traineeInspectorIds) {
          if (
            id &&
            id !== row.teamLeaderId &&
            !row.coInspectorIds.includes(id)
          ) {
            inspectors.push({ inspectorId: id, role: "TRAINEE_INSPECTOR" });
          }
        }

        return {
          scheduleId: row.scheduleId,
          facilityId: row.facilityId,
          riskRating: row.riskRating,
          scheduledDate: row.scheduledDate,
          nextInspectionDate: row.nextInspectionDate,
          inspectionType: row.inspectionType,
          driver: row.driver,
          status: "SCHEDULED" as const,
          inspectors,
        };
      });

      const res = await fetch(
        "/api/LocalInspectionReports/routine-schedule/batch-update",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            batchId,
            updates,
            activeScheduleIds: rows.map((r) => r.scheduleId),
            startDate: batchStartDate,
            endDate: batchEndDate,
            remarks: remarks.trim() || undefined,
          }),
        }
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save routine inspection batch.");
      }

      if (data.startDate) setBatchStartDate(data.startDate);
      if (data.endDate) setBatchEndDate(data.endDate);
      if (data.status) setStatusState(data.status);
      if (data.currentPoint) setCurrentPointState(data.currentPoint);

      setMessage({
        type: "success",
        text: `Saved ${data.scheduledCount} routine facility schedule(s).`,
      });
    } catch (err: any) {
      setMessage({
        type: "error",
        text: err?.message || "Unexpected error saving routine batch.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto space-y-4">
      {/* Screen-only Action Toolbar */}
      <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/LocalInspectionReports/ddd/schedule?tab=routine"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Routine Tab
          </Link>
          {batchReference && (
            <span className="font-mono text-xs bg-slate-100 px-2.5 py-1 rounded border border-slate-200 text-slate-700">
              {batchReference}
            </span>
          )}
          <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
            {statusState}
          </span>
          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
            {currentPointState}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!locked && (
            <button
              type="button"
              onClick={() => handleSave(false)}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {isSaving ? "Saving..." : "Save Changes"}
            </button>
          )}

          {!locked && batchId && (
            <RecommendRoutineBatchButton
              batchId={batchId}
              currentPoint={currentPointState}
              remarks={remarks}
              onSuccess={(newStatus, newPoint) => {
                setStatusState(newStatus);
                setCurrentPointState(newPoint);
                setMessage({
                  type: "success",
                  text: "Batch recommended and routed to Director.",
                });
              }}
            />
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Schedule
          </button>
        </div>
      </div>

      {pendingDateWarning && (
        <div className="print:hidden p-3.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span className="font-medium">{pendingDateWarning}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPendingDateWarning(null)}
              className="px-2.5 py-1 rounded border border-amber-400 bg-white hover:bg-amber-100 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSave(true)}
              className="px-3 py-1 rounded bg-amber-700 hover:bg-amber-800 text-white font-bold cursor-pointer"
            >
              Save Anyway
            </button>
          </div>
        </div>
      )}

      {message && (
        <div
          className={`print:hidden p-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
            message.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          {message.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          {message.text}
        </div>
      )}

      {/* Printable Document Sheet */}
      <article className="bg-white border border-slate-300 shadow-sm p-8 print:border-0 print:shadow-none print:p-0 space-y-6">
        <header className="text-center border-b-2 border-slate-900 pb-4 space-y-1">
          <p className="text-xs font-bold uppercase tracking-widest text-slate-700">
            National Agency for Food and Drug Administration and Control (NAFDAC)
          </p>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Veterinary Medicines &amp; Allied Products Directorate (VMAP)
          </p>
          <h1 className="text-lg font-extrabold uppercase tracking-wide text-slate-900 pt-1">
            Routine GMP Inspection Schedule
          </h1>
          <p className="text-xs font-bold uppercase text-slate-800">
            {formattedHeaderDate}
          </p>
          {batchReference && (
            <p className="text-[11px] font-mono text-slate-600">
              Batch Reference: {batchReference}
            </p>
          )}
        </header>

        {/* Screen-only batch date / remarks controls */}
        {!locked && (
          <div className="print:hidden grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                Start Date
              </label>
              <input
                type="date"
                value={batchStartDate}
                onChange={(e) => setBatchStartDate(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded px-2 py-1.5 bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                End Date
              </label>
              <input
                type="date"
                value={batchEndDate}
                onChange={(e) => setBatchEndDate(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded px-2 py-1.5 bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                Update Remarks
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional note for history log..."
                className="w-full text-xs border border-slate-300 rounded px-2 py-1.5 bg-white"
              />
            </div>
          </div>
        )}

        {/* Document Schedule Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-slate-400 text-xs">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="border border-slate-400 p-2 text-center w-10">
                  S/N
                </th>
                <th className="border border-slate-400 p-2 text-left">
                  Company &amp; Facility Address
                </th>
                <th className="border border-slate-400 p-2 text-center w-16">
                  Risk
                </th>
                <th className="border border-slate-400 p-2 text-left w-36">
                  Inspection Type
                </th>
                <th className="border border-slate-400 p-2 text-center w-36">
                  Dates
                </th>
                <th className="border border-slate-400 p-2 text-left w-56">
                  Inspection Team
                </th>
                <th className="border border-slate-400 p-2 text-left w-28">
                  Driver
                </th>
                {!locked && (
                  <th className="print:hidden border border-slate-400 p-2 text-center w-12">
                    Del
                  </th>
                )}
                <th className="border border-slate-400 p-2 text-center w-32">
                  Uploaded Report
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={locked ? 8 : 9}
                    className="border border-slate-400 p-6 text-center text-slate-500"
                  >
                    No facilities in this routine batch.
                  </td>
                </tr>
              ) : (
                rows.map((row, index) => {
                  const leader = inspectorMap.get(row.teamLeaderId);
                  const coNames = row.coInspectorIds
                    .map((id) => inspectorMap.get(id)?.full_name)
                    .filter(Boolean);
                  const traineeNames = row.traineeInspectorIds
                    .map((id) => inspectorMap.get(id)?.full_name)
                    .filter(Boolean);
                  const isDateOrderInvalid = Boolean(
                    row.nextInspectionDate &&
                      row.scheduledDate &&
                      row.nextInspectionDate < row.scheduledDate
                  );

                  return (
                    <tr key={row.scheduleId} className="align-top">
                      <td className="border border-slate-400 p-2 text-center font-semibold">
                        {index + 1}
                      </td>
                      <td className="border border-slate-400 p-2">
                        <div className="font-bold text-slate-900">
                          {row.companyName}
                        </div>
                        <div className="text-[11px] text-slate-700">
                          {row.facilityName}
                        </div>
                        {row.facilityAddress && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {row.facilityAddress}
                          </div>
                        )}
                      </td>
                      <td className="border border-slate-400 p-2 text-center font-bold">
                        {row.riskRating || "N/A"}
                      </td>
                      <td className="border border-slate-400 p-2">
                        {locked ? (
                          row.inspectionType
                        ) : (
                          <>
                            <input
                              type="text"
                              value={row.inspectionType}
                              onChange={(e) =>
                                updateRow(
                                  row.scheduleId,
                                  "inspectionType",
                                  e.target.value
                                )
                              }
                              className="print:hidden w-full border border-slate-300 rounded px-1.5 py-1 text-xs"
                            />
                            <span className="hidden print:inline">
                              {row.inspectionType}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="border border-slate-400 p-2 text-center font-mono space-y-1.5">
                        {locked ? (
                          <div className="space-y-1">
                            <div>{row.scheduledDate}</div>
                            {row.nextInspectionDate && (
                              <div className="text-[10px] text-slate-500">
                                Next: {row.nextInspectionDate}
                              </div>
                            )}
                          </div>
                        ) : (
                          <>
                            <div className="print:hidden space-y-1 text-left">
                              <span className="block text-[9px] font-sans font-bold uppercase text-slate-500">
                                Scheduled
                              </span>
                              <input
                                type="date"
                                value={row.scheduledDate}
                                onChange={(e) =>
                                  updateRow(
                                    row.scheduleId,
                                    "scheduledDate",
                                    e.target.value
                                  )
                                }
                                className="w-full border border-slate-300 rounded px-1 py-1 text-[11px]"
                              />
                              <span className="block text-[9px] font-sans font-bold uppercase text-slate-500 pt-0.5">
                                Next Inspection
                              </span>
                              <input
                                type="date"
                                value={row.nextInspectionDate || ""}
                                onChange={(e) =>
                                  updateRow(
                                    row.scheduleId,
                                    "nextInspectionDate",
                                    e.target.value || null
                                  )
                                }
                                className={`w-full border rounded px-1 py-1 text-[11px] ${
                                  isDateOrderInvalid
                                    ? "border-amber-500 bg-amber-50 text-amber-900"
                                    : "border-slate-300"
                                }`}
                              />
                              {isDateOrderInvalid && (
                                <span className="block text-[9px] font-sans font-semibold text-amber-700">
                                  Earlier than scheduled
                                </span>
                              )}
                            </div>
                            <span className="hidden print:inline">
                              {row.scheduledDate}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="border border-slate-400 p-2 space-y-1.5">
                        {/* Print / Read-only view */}
                        <div className={locked ? "block" : "hidden print:block"}>
                          <div>
                            <strong>TL:</strong>{" "}
                            {leader?.full_name || "Unassigned"}
                          </div>
                          {coNames.length > 0 && (
                            <div>
                              <strong>Co:</strong> {coNames.join(", ")}
                            </div>
                          )}
                          {traineeNames.length > 0 && (
                            <div>
                              <strong>Trainee:</strong> {traineeNames.join(", ")}
                            </div>
                          )}
                        </div>

                        {/* Interactive edit controls */}
                        {!locked && (
                          <div className="print:hidden space-y-1.5">
                            <select
                              value={row.teamLeaderId}
                              onChange={(e) =>
                                updateRow(
                                  row.scheduleId,
                                  "teamLeaderId",
                                  e.target.value
                                )
                              }
                              className="w-full border border-slate-300 rounded px-1.5 py-1 text-[11px] bg-white"
                            >
                              <option value="">-- Team Leader --</option>
                              {inspectorPool.map((ins) => (
                                <option key={ins.id} value={ins.id}>
                                  {ins.full_name}
                                </option>
                              ))}
                            </select>

                            <details className="text-[11px]">
                              <summary className="cursor-pointer text-slate-600 font-semibold">
                                Co-Inspectors ({row.coInspectorIds.length})
                              </summary>
                              <div className="mt-1 max-h-24 overflow-y-auto space-y-0.5 pl-1 border-l border-slate-200">
                                {inspectorPool.map((ins) => (
                                  <label
                                    key={ins.id}
                                    className="flex items-center gap-1 cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={row.coInspectorIds.includes(
                                        ins.id
                                      )}
                                      disabled={ins.id === row.teamLeaderId}
                                      onChange={() =>
                                        toggleMember(
                                          row.scheduleId,
                                          "coInspectorIds",
                                          ins.id
                                        )
                                      }
                                    />
                                    <span>{ins.full_name}</span>
                                  </label>
                                ))}
                              </div>
                            </details>

                            <details className="text-[11px]">
                              <summary className="cursor-pointer text-slate-600 font-semibold">
                                Trainees ({row.traineeInspectorIds.length})
                              </summary>
                              <div className="mt-1 max-h-24 overflow-y-auto space-y-0.5 pl-1 border-l border-slate-200">
                                {inspectorPool.map((ins) => (
                                  <label
                                    key={ins.id}
                                    className="flex items-center gap-1 cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={row.traineeInspectorIds.includes(
                                        ins.id
                                      )}
                                      disabled={ins.id === row.teamLeaderId}
                                      onChange={() =>
                                        toggleMember(
                                          row.scheduleId,
                                          "traineeInspectorIds",
                                          ins.id
                                        )
                                      }
                                    />
                                    <span>{ins.full_name}</span>
                                  </label>
                                ))}
                              </div>
                            </details>
                          </div>
                        )}
                      </td>
                      <td className="border border-slate-400 p-2">
                        {locked ? (
                          row.driver || "—"
                        ) : (
                          <>
                            <input
                              type="text"
                              value={row.driver}
                              onChange={(e) =>
                                updateRow(
                                  row.scheduleId,
                                  "driver",
                                  e.target.value
                                )
                              }
                              placeholder="Driver"
                              className="print:hidden w-full border border-slate-300 rounded px-1.5 py-1 text-xs"
                            />
                            <span className="hidden print:inline">
                              {row.driver || "—"}
                            </span>
                          </>
                        )}
                      </td>
                      {!locked && (
                        <td className="print:hidden border border-slate-400 p-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeRow(row.scheduleId)}
                            className="text-rose-600 hover:text-rose-800 cursor-pointer"
                            title="Remove from batch"
                          >
                            <Trash2 className="w-4 h-4 mx-auto" />
                          </button>
                        </td>
                      )}
                      <td className="border border-slate-400 p-2 text-center">
                        {row.reportHref ? (
                          <div className="space-y-0.5">
                            <a
                              href={row.reportHref}
                              target={row.reportUrl ? "_blank" : undefined}
                              rel={
                                row.reportUrl ? "noopener noreferrer" : undefined
                              }
                              className="text-emerald-700 hover:underline font-semibold break-all"
                            >
                              {row.reportDocNumber || "View Report"}
                            </a>
                            <div className="text-[10px] text-slate-500">
                              Uploaded
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                              No Report Yet
                            </span>
                            {isApproved && (
                              <div className="print:hidden">
                                <Link
                                  href={`/LocalInspectionReports/routine-workspace/${row.scheduleId}`}
                                  className="text-[10px] text-indigo-600 hover:underline font-semibold"
                                >
                                  Start / Upload
                                </Link>
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </article>
    </div>
  );
}