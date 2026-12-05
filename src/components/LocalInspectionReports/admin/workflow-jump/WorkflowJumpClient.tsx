"use client";

import React, { useState, useTransition } from "react";
import {
  Search,
  RotateCcw,
  FastForward,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ArrowRight,
  ExternalLink,
} from "lucide-react";
import { inspectionReportWorkflow } from "@/config/workflows/inspectionReportWorkflow";
import { searchApplicationsForJump, jumpApplicationWorkflowStage, type SearchableAppItem } from "@/lib/LocalInspectionReports/admin/workflow-jump/actions";

interface StaffOption {
  id: string;
  name: string;
  role: string | null;
  division: string | null;
}

interface WorkflowJumpClientProps {
  initialApplications: SearchableAppItem[];
  staffList: StaffOption[];
  actingUserId: string;
  actingUserName: string;
}

const ORDERED_STEPS = Object.values(inspectionReportWorkflow.steps);

export default function WorkflowJumpClient({
  initialApplications,
  staffList,
  actingUserId,
  actingUserName,
}: WorkflowJumpClientProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [apps, setApps] = useState<SearchableAppItem[]>(initialApplications);
  const [selectedAppId, setSelectedAppId] = useState<number | null>(
    initialApplications[0]?.id ?? null
  );
  const [targetStepKey, setTargetStepKey] =
    useState<keyof typeof inspectionReportWorkflow.steps>("DIRECTOR_FINAL_SIGN_OFF");
  const [targetUserId, setTargetUserId] = useState<string>("");
  const [remarks, setRemarks] = useState<string>("");
  const [isSearching, startSearchTransition] = useTransition();
  const [isJumping, startJumpTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const selectedApp = apps.find((a) => a.id === selectedAppId) || null;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    startSearchTransition(async () => {
      const results = await searchApplicationsForJump(searchQuery);
      setApps(results);
      if (results.length > 0 && !results.some((r) => r.id === selectedAppId)) {
        setSelectedAppId(results[0].id);
      }
    });
  };

  const handleExecuteJump = () => {
    if (!selectedApp) return;
    setFeedback(null);

    startJumpTransition(async () => {
      const res = await jumpApplicationWorkflowStage({
        applicationId: selectedApp.id,
        targetStepKey,
        targetUserId: targetUserId || null,
        actingUserId,
        actingUserName,
        remarks,
      });

      if (!res.success) {
        setFeedback({ type: "error", text: res.error || "Transition failed." });
        return;
      }

      setFeedback({ type: "success", text: res.message || "Stage updated." });
      setRemarks("");

      const refreshed = await searchApplicationsForJump(searchQuery);
      setApps(refreshed);
    });
  };

  const currentIdx = selectedApp?.currentStepKey
    ? ORDERED_STEPS.findIndex((s) => s.key === selectedApp.currentStepKey)
    : -1;
  const targetIdx = ORDERED_STEPS.findIndex((s) => s.key === targetStepKey);
  const isRollback = currentIdx !== -1 && targetIdx !== -1 && targetIdx < currentIdx;

  return (
    <div className="space-y-6">
      {/* Warning Banner */}
      <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-950">
        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <p className="font-bold uppercase tracking-wide">
            Rapid Testing &amp; Stage Override Utility
          </p>
          <p className="mt-0.5 leading-relaxed">
            Promotes or rolls back an application across{" "}
            <span className="font-mono font-semibold">inspection_review_report</span>{" "}
            stages, updates <span className="font-mono">applications</span> &amp;{" "}
            <span className="font-mono">qms_timelines</span>, and logs an audit entry.
            Skipping forward bypasses intermediate checklist/observation writes.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Application Lookup by Application Number, ID, or Company */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4 h-fit">
          <form onSubmit={handleSearch} className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
              Find by Application Number, ID, or Company
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="e.g. APP-2026-8801 or 42"
                className="flex-1 text-xs border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                disabled={isSearching}
                className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                Search
              </button>
            </div>
          </form>

          <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
            {apps.length === 0 ? (
              <p className="text-xs text-slate-400 italic py-6 text-center">
                No matching applications found.
              </p>
            ) : (
              apps.map((app) => {
                const isSelected = app.id === selectedAppId;
                return (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => {
                      setSelectedAppId(app.id);
                      if (app.assignedInspectorId) {
                        setTargetUserId(app.assignedInspectorId);
                      }
                    }}
                    className={`w-full text-left p-3 rounded-lg border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-indigo-50 border-indigo-400 ring-1 ring-indigo-300"
                        : "bg-white border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-xs text-slate-900">
                        {app.applicationNumber}
                      </span>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        ID #{app.id}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-700 mt-1 truncate">
                      {app.companyName}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                        {app.currentPoint || "Unset"}
                      </span>
                      <span className="font-mono text-slate-500">
                        ({app.status || "PENDING"})
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Target Stage Selector & Action Panel */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-5 h-fit">
          {!selectedApp ? (
            <p className="text-sm text-slate-400 italic py-12 text-center">
              Select an application on the left to change its workflow stage.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap justify-between items-start gap-3 pb-4 border-b border-slate-200">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                    Selected Dossier
                  </span>
                  <h2 className="text-lg font-bold text-slate-900">
                    {selectedApp.applicationNumber} — {selectedApp.companyName}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Current Desk:{" "}
                    <span className="font-semibold text-slate-800">
                      {selectedApp.currentPoint || "N/A"}
                    </span>{" "}
                    • Status:{" "}
                    <span className="font-mono font-semibold text-slate-800">
                      {selectedApp.status || "N/A"}
                    </span>
                  </p>
                </div>

                <a
                  href={`/LocalInspectionReports/${selectedApp.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg inline-flex items-center gap-1.5"
                >
                  Open Workspace <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              {/* Visual Step Track */}
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                  1. Choose Destination Workflow Stage
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {ORDERED_STEPS.map((step, idx) => {
                    const isCurrent = step.key === selectedApp.currentStepKey;
                    const isTarget = step.key === targetStepKey;

                    return (
                      <button
                        key={step.key}
                        type="button"
                        onClick={() =>
                          setTargetStepKey(
                            step.key as keyof typeof inspectionReportWorkflow.steps
                          )
                        }
                        className={`text-left p-3 rounded-lg border transition-all cursor-pointer ${
                          isTarget
                            ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                            : isCurrent
                            ? "bg-emerald-50 border-emerald-300 text-emerald-950"
                            : "bg-slate-50/70 border-slate-200 hover:bg-slate-100 text-slate-800"
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span>STEP {idx + 1}</span>
                          {isCurrent && (
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold uppercase ${
                                isTarget
                                  ? "bg-white/20 text-white"
                                  : "bg-emerald-600 text-white"
                              }`}
                            >
                              Current
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold mt-1 leading-snug">
                          {step.title.replace(/DDD/g, "Divisional Deputy Director")}
                        </div>
                        <div
                          className={`text-[10px] mt-1 font-mono ${
                            isTarget ? "text-indigo-100" : "text-slate-500"
                          }`}
                        >
                          {step.division} • {step.statusLabel}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Assignee Override */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                  2. Target Officer Assignment (Optional — Ignored for Director / Archive)
                </label>
                <select
                  value={targetUserId}
                  onChange={(e) => setTargetUserId(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg p-2.5 bg-white text-slate-800"
                >
                  <option value="">
                    -- Auto-resolve (or keep existing assignee) --
                  </option>
                  {staffList.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} — {u.role || "Staff"} ({u.division || "VMAP"})
                    </option>
                  ))}
                </select>
              </div>

              {/* Remarks */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                  3. Audit / Test Minute Note (Optional)
                </label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="e.g. Rolling back from FINALIZED to re-test Director CAPA directive"
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>

              {/* Submit Button */}
              <div className="pt-2 flex items-center justify-between gap-4">
                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                  <span className="font-semibold text-slate-700">
                    {selectedApp.currentStepKey || "CURRENT"}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span className="font-bold text-indigo-700">{targetStepKey}</span>
                </div>

                <button
                  type="button"
                  onClick={handleExecuteJump}
                  disabled={isJumping}
                  className={`px-5 py-2.5 text-white text-xs font-bold rounded-lg shadow-xs inline-flex items-center gap-2 cursor-pointer ${
                    isRollback
                      ? "bg-amber-600 hover:bg-amber-700"
                      : "bg-indigo-600 hover:bg-indigo-700"
                  }`}
                >
                  {isJumping ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isRollback ? (
                    <RotateCcw className="w-4 h-4" />
                  ) : (
                    <FastForward className="w-4 h-4" />
                  )}
                  {isJumping
                    ? "Updating Stage..."
                    : isRollback
                    ? "Roll Back Application"
                    : "Promote / Move Application"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}