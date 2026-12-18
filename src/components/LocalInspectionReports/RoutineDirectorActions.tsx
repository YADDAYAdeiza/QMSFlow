"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, RotateCcw, X } from "lucide-react";

interface RoutineDirectorActionsProps {
  batchId: string;
  title: string;
  currentPoint: string;
  status: string;
}

type ModalMode = "APPROVE" | "REWORK" | null;

export default function RoutineDirectorActions({
  batchId,
  title,
  currentPoint,
  status,
}: RoutineDirectorActionsProps) {
  const router = useRouter();
  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [remarks, setRemarks] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isApproved =
    status === "INSPECTION_SCHEDULED" ||
    status === "APPROVED" ||
    currentPoint === "Staff Technical Field Review";
  const isAlreadyRework = status === "REWORK_REQUIRED";

  const openModal = (mode: ModalMode) => {
    setError(null);
    setRemarks("");
    setModalMode(mode);
  };

  const closeModal = () => {
    if (isSubmitting) return;
    setModalMode(null);
    setRemarks("");
    setError(null);
  };

  const sendDecision = async () => {
    if (!modalMode) return;

    const trimmedRemarks = remarks.trim();
    if (modalMode === "REWORK" && !trimmedRemarks) {
      setError("Remarks are required when returning a batch for rework.");
      return;
    }

    const finalRemarks =
      trimmedRemarks ||
      (modalMode === "APPROVE" ? "Approved by Director." : "Returned for rework.");

    setError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch(
        "/api/LocalInspectionReports/routine-schedule/decision",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            batchId,
            decision: modalMode,
            remarks: finalRemarks,
            comments: finalRemarks,
          }),
        }
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Action failed.");
      }

      setModalMode(null);
      setRemarks("");
      router.refresh();
    } catch (err: any) {
      setError(err?.message || "Unexpected error.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isApproved) return null;

  const isApproveMode = modalMode === "APPROVE";

  return (
    <>
      <button
        type="button"
        disabled={isSubmitting}
        onClick={() => openModal("APPROVE")}
        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-md inline-flex items-center gap-1 cursor-pointer"
      >
        <CheckCircle2 className="w-3.5 h-3.5" />
        Approve
      </button>

      {!isAlreadyRework && (
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => openModal("REWORK")}
          className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-md inline-flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Rework
        </button>
      )}

      {modalMode && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 text-left whitespace-normal">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {isApproveMode
                    ? "Approve Routine Batch"
                    : "Return Routine Batch for Rework"}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{title}</p>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={closeModal}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isApproveMode ? "Approval Remarks (optional)" : "Rework Remarks *"}
              </label>
              <textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder={
                  isApproveMode
                    ? "Add sign-off notes, dispatch instructions, or confirmations..."
                    : "Specify team, date, or risk-tier adjustments required..."
                }
                className="w-full text-xs border border-slate-300 rounded-lg p-2.5 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
            </div>

            {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={closeModal}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting || (!isApproveMode && !remarks.trim())}
                onClick={sendDecision}
                className={`px-3.5 py-1.5 text-xs font-bold disabled:bg-slate-300 text-white rounded-md cursor-pointer ${
                  isApproveMode
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-amber-600 hover:bg-amber-700"
                }`}
              >
                {isSubmitting
                  ? isApproveMode
                    ? "Approving..."
                    : "Sending..."
                  : isApproveMode
                  ? "Confirm Approval"
                  : "Confirm Rework"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}