"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Send, X } from "lucide-react";

interface RecommendRoutineBatchButtonProps {
  batchId: string;
  currentPoint: string;
  remarks?: string;
  onSuccess?: (newStatus: string, newPoint: string) => void;
}

export default function RecommendRoutineBatchButton({
  batchId,
  currentPoint,
  remarks: initialRemarks = "",
  onSuccess,
}: RecommendRoutineBatchButtonProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [remarks, setRemarks] = useState(initialRemarks);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const alreadyRoutedToDirector = currentPoint === "Director Routing";

  const handleRecommend = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch(
        "/api/LocalInspectionReports/routine-schedule/recommend",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            batchId,
            remarks: remarks.trim() || undefined,
          }),
        }
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to recommend routine batch.");
      }

      const nextStatus = data.batch?.status || "DRAFT";
      const nextPoint = data.batch?.currentPoint || "Director Routing";

      setIsOpen(false);
      onSuccess?.(nextStatus, nextPoint);
      router.refresh();
    } catch (err: any) {
      setError(err?.message || "Unexpected error recommending batch.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (alreadyRoutedToDirector) {
    return (
      <span className="px-3 py-1.5 bg-slate-100 text-slate-600 text-xs font-semibold rounded-md border border-slate-200 inline-flex items-center gap-1">
        Sent to Director
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setIsOpen(true);
        }}
        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-md shadow-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
      >
        <Send className="w-3.5 h-3.5" />
        Recommend to Director
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 text-left whitespace-normal">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Recommend Routine Batch to Director
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Routes this batch from IRSD to Director Routing for sign-off.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Endorsement Remarks (optional)
              </label>
              <textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Add notes on risk coverage, team balance, or rework fixes..."
                className="w-full text-xs border border-slate-300 rounded-lg p-2.5 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsOpen(false)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleRecommend}
                className="px-3.5 py-1.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white rounded-md cursor-pointer"
              >
                {isSubmitting ? "Sending..." : "Confirm Recommendation"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}