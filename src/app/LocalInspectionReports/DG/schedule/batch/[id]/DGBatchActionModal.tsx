// @/app/LocalInspectionReports/DG/schedule/batch/[id]/DGBatchActionModal.tsx
"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, RotateCcw, AlertCircle, X } from "lucide-react";

interface DGBatchActionModalProps {
  batchId: string;
  title: string;
  userId?: string;
}

export default function DGBatchActionModal({
  batchId,
  title,
  userId,
}: DGBatchActionModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [actionType, setActionType] = useState<"APPROVE" | "RETURN_TO_PRS">("APPROVE");
  const [comments, setComments] = useState("");
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  const handleOpen = (type: "APPROVE" | "RETURN_TO_PRS") => {
    setActionType(type);
    setIsOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    startTransition(async () => {
      try {
        const res = await fetch(
          "/api/LocalInspectionReports/DG/schedule/dg-action",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              batchId,
              action: actionType,
              comments,
              userId,
              userRole: "Director General",
            }),
          }
        );

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to process DG decision.");
        }

        setIsOpen(false);
        setComments("");
        alert(
          actionType === "APPROVE"
            ? "Schedule Approved! Director PRS can now disseminate Nomination Letters."
            : "Schedule returned to Director PRS (PRS Director Review) for rework."
        );
        router.push("/LocalInspectionReports/DG/schedule/inbox");
        router.refresh();
      } catch (err: any) {
        alert(err.message || "An error occurred while processing DG action.");
      }
    });
  };

  return (
    <>
      <div className="inline-flex items-center gap-2">
        <button
          type="button"
          onClick={() => handleOpen("APPROVE")}
          className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-md shadow-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
        >
          <CheckCircle2 className="w-4 h-4" /> Approve Schedule
        </button>

        <button
          type="button"
          onClick={() => handleOpen("RETURN_TO_PRS")}
          className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-md shadow-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
        >
          <RotateCcw className="w-4 h-4" /> Return to PRS
        </button>
      </div>

      {isOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex justify-between items-center border-b pb-3 border-slate-200">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                {actionType === "APPROVE" ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    Approve Inspection Schedule
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-5 h-5 text-amber-600" />
                    Return Schedule to Director PRS
                  </>
                )}
              </h3>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200">
              <span className="font-semibold text-slate-800">Schedule Batch: </span>
              {title}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {actionType === "APPROVE"
                    ? "Director General Approval Remarks (Optional):"
                    : "Rework Directives for Director PRS:"}
                </label>
                <textarea
                  required={actionType === "RETURN_TO_PRS"}
                  rows={4}
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  placeholder={
                    actionType === "APPROVE"
                      ? "e.g., Approved with DG_SIGN. PRS may proceed to issue nomination letters to assigned officers."
                      : "e.g., Please review team composition and resubmit."
                  }
                  className="w-full text-xs p-3 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-800 text-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  disabled={isPending}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className={`px-4 py-1.5 text-white text-xs font-bold rounded-md shadow-xs cursor-pointer disabled:opacity-50 ${
                    actionType === "APPROVE"
                      ? "bg-emerald-600 hover:bg-emerald-700"
                      : "bg-amber-600 hover:bg-amber-700"
                  }`}
                >
                  {isPending
                    ? "Processing..."
                    : actionType === "APPROVE"
                    ? "Confirm DG Approval"
                    : "Send Back to PRS"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}