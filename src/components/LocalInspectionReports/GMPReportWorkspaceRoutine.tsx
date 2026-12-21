"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowLeft, FileCheck2, Save, Send, RotateCcw, Upload } from "lucide-react";
import {
  executeRoutineReportTransition,
  type RoutineReportObservationInput,
} from "@/lib/LocalInspectionReports/routineReportWorkflow";
import { buildRoutineReportFilePath } from "@/lib/utils/supabaseUpload";
import { createClient } from "@/utils/supabase/client";
import InspectionChecklistForm, { type ChecklistData } from "./InspectionChecklistForm";
import GMPReportStructuredView from "./GMPReportStructuredView";

const CAPALetterPreviewPanel = dynamic(() => import("./CAPALetterPreviewPanel"), {
  ssr: false,
  loading: () => (
    <div className="h-[420px] rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-500">
      Loading CAPA Letter PDF preview...
    </div>
  ),
});

interface WorkspaceErrorBoundaryState {
  error: Error | null;
  componentStack: string;
}

class WorkspaceErrorBoundary extends React.Component<
  { children: React.ReactNode },
  WorkspaceErrorBoundaryState
> {
  state: WorkspaceErrorBoundaryState = {
    error: null,
    componentStack: "",
  };

  static getDerivedStateFromError(error: Error): WorkspaceErrorBoundaryState {
    return { error, componentStack: "" };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("GMPReportWorkspaceRoutine caught error:", error, info.componentStack);
    this.setState({ componentStack: info.componentStack || "" });
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 space-y-2">
          <div className="font-bold">Runtime TypeError inside Routine Workspace</div>
          <div className="font-mono">{this.state.error.message}</div>
          {this.state.componentStack && (
            <pre className="rounded border border-rose-200 bg-white p-2 text-[10px] overflow-x-auto whitespace-pre-wrap">
              {this.state.componentStack}
            </pre>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}

function safeJsonObject(value: unknown): Record<string, any> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch {
      return {};
    }
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, any>;
  }
  return {};
}

interface GMPReportWorkspaceRoutineProps {
  schedule: {
    scheduleId: string;
    facilityId: string;
    batchId: string | null;
    companyId: number | null;
    companyName: string;
    facilityName: string;
    facilityAddress: string;
    facilityState: string | null;
    riskRating: string | null;
    scheduledDate: string;
    status: string;
    details: Record<string, any> | string | null;
  };
  team: Array<{
    role: string;
    inspectorId: string;
    inspectorName: string | null;
  }>;
  existingReport: {
    id: string;
    reportDocNumber: string;
    reportUrl: string | null;
    finalRecommendation: string;
    capaRequired: boolean;
    criticalCount: number;
    majorCount: number;
    otherCount: number;
  } | null;
  signedReportUrl: string | null;
  actorId: string | null;
  actorRole: string | null;
}

type WorkspaceTab = "checklist" | "report" | "capa";

function toRoutineObservations(rawObs: unknown): RoutineReportObservationInput[] {
  if (!Array.isArray(rawObs)) return [];
  return rawObs
    .map((obs: any) => {
      if (!obs || typeof obs !== "object") return null;
      const sev = String(obs.severity || "OTHER").toUpperCase();
      const severity: "CRITICAL" | "MAJOR" | "OTHER" =
        sev === "CRITICAL" ? "CRITICAL" : sev === "MAJOR" ? "MAJOR" : "OTHER";
      const finding = String(obs.text || obs.observation_text || "").trim();
      if (!finding) return null;
      return {
        section: obs.system_category || obs.quality_system || undefined,
        clause:
          obs.pics_reference ||
          obs.nafdac_gmp_2021_reference ||
          obs.nafdac_cgmp_reg_2021_reference ||
          undefined,
        severity,
        finding,
      };
    })
    .filter(Boolean) as RoutineReportObservationInput[];
}

export default function GMPReportWorkspaceRoutine({
  schedule,
  team,
  existingReport,
  signedReportUrl,
  actorId,
  actorRole,
}: GMPReportWorkspaceRoutineProps) {
  const details = useMemo(() => safeJsonObject(schedule.details), [schedule.details]);
  const meta = useMemo(
    () => safeJsonObject(details.inspectionWorkflowMeta),
    [details.inspectionWorkflowMeta]
  );

  const workspaceRefId = `ROUTINE-${schedule.scheduleId}`;

  const teamNames = useMemo(() => {
    const safeTeam = Array.isArray(team) ? team : [];
    const lead =
      safeTeam.find((t) => t.role === "TEAM_LEADER")?.inspectorName || "";
    const co = safeTeam
      .filter((t) => t.role === "CO_INSPECTOR")
      .map((t) => t.inspectorName || t.inspectorId)
      .filter(Boolean);
    const trainees = safeTeam
      .filter((t) => t.role === "TRAINEE_INSPECTOR")
      .map((t) => t.inspectorName || t.inspectorId)
      .filter(Boolean);
    return { lead, co, trainees };
  }, [team]);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("checklist");
  const [stage, setStage] = useState<string>(meta.stage || "DRAFT");
  const [reportDocNumber, setReportDocNumber] = useState<string>(
    existingReport?.reportDocNumber ||
      details.reportDocNumber ||
      `RTN-GMP-${schedule.scheduleId.slice(0, 8).toUpperCase()}`
  );
  const [storagePath, setStoragePath] = useState<string>(
    existingReport?.reportUrl || details.reportStoragePath || ""
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(signedReportUrl);
  const [comment, setComment] = useState("");
  const [capaRequired, setCapaRequired] = useState<boolean>(
    existingReport?.capaRequired ?? false
  );
  const [finalRecommendation, setFinalRecommendation] = useState<string>(
    existingReport?.finalRecommendation || "PENDING"
  );
  const [isBusy, setIsBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [checklistSnapshot, setChecklistSnapshot] = useState<Record<string, any>>(() => {
    const saved = safeJsonObject(details.savedChecklistSnapshot);
    const merged: Record<string, any> = {
      report_doc_number:
        saved.report_doc_number ||
        existingReport?.reportDocNumber ||
        `RTN-GMP-${schedule.scheduleId.slice(0, 8).toUpperCase()}`,
      inspection_dates: saved.inspection_dates || schedule.scheduledDate || "",
      type_of_inspection: saved.type_of_inspection || "ROUTINE_GMP",
      inspected_site_name:
        saved.inspected_site_name || schedule.companyName || schedule.facilityName,
      facility_address: saved.facility_address || schedule.facilityAddress || "",
      lead_inspector: saved.lead_inspector || teamNames.lead,
      co_inspectors: Array.isArray(saved.co_inspectors)
        ? saved.co_inspectors
        : teamNames.co,
      trainees: Array.isArray(saved.trainees) ? saved.trainees : teamNames.trainees,
      final_recommendation:
        saved.final_recommendation || existingReport?.finalRecommendation || "PENDING",
      ...saved,
    };

    if (!Array.isArray(merged.observations)) {
      merged.observations = [];
    }
    return merged;
  });

  const isReadOnly = stage === "COMPLETED";

  const syncSnapshotMeta = (
    nextSnapshot: Record<string, any>,
    nextDocNumber?: string,
    nextRec?: string
  ) => {
    const safeNext = safeJsonObject(nextSnapshot);
    const docNo = nextDocNumber ?? safeNext.report_doc_number ?? reportDocNumber;
    const rec = nextRec ?? safeNext.final_recommendation ?? finalRecommendation;
    const obsList = Array.isArray(safeNext.observations)
      ? safeNext.observations
      : [];

    const criticalCount = obsList.filter(
      (o: any) => String(o?.severity || "").toLowerCase() === "critical"
    ).length;
    const majorCount = obsList.filter(
      (o: any) => String(o?.severity || "").toLowerCase() === "major"
    ).length;
    const otherCount = obsList.length - criticalCount - majorCount;

    const merged = {
      ...safeNext,
      observations: obsList,
      report_doc_number: docNo,
      final_recommendation: rec,
      critical_count: criticalCount,
      major_count: majorCount,
      other_count: otherCount,
    };

    setChecklistSnapshot(merged);
    if (docNo) setReportDocNumber(docNo);
    if (rec) setFinalRecommendation(rec);
    if (criticalCount > 0 || majorCount > 0) {
      setCapaRequired(true);
    }
    return merged;
  };

  const runTransition = async (
    action: "SAVE_DRAFT" | "FORWARD" | "RETURN_FOR_REWORK",
    snapshotOverride?: Record<string, any>
  ) => {
    const snap = safeJsonObject(snapshotOverride ?? checklistSnapshot);
    const observations = toRoutineObservations(snap.observations);

    setIsBusy(true);
    setFeedback(null);
    try {
      const result = await executeRoutineReportTransition({
        scheduleId: schedule.scheduleId,
        action,
        actorId,
        actorRole,
        comment,
        reportDocNumber: snap.report_doc_number || reportDocNumber,
        typeOfInspection: "ROUTINE_GMP",
        facilityState: schedule.facilityState,
        finalRecommendation: snap.final_recommendation || finalRecommendation,
        capaRequired,
        storagePath: storagePath || null,
        savedChecklistSnapshot: snap,
        observations,
      });

      if (!result.success) {
        throw new Error(result.error || "Transition failed.");
      }

      if (result.stage) setStage(result.stage);
      if (result.reportDocNumber) setReportDocNumber(result.reportDocNumber);
      setComment("");
      setFeedback({
        type: "success",
        text:
          action === "SAVE_DRAFT"
            ? "Routine report draft saved."
            : `Workflow moved to ${result.stage}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.message || "Error updating routine report workflow.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsBusy(true);
    setFeedback(null);
    try {
      const supabase = createClient();
      const objectPath = buildRoutineReportFilePath({
        facilityId: schedule.facilityId,
        scheduleId: schedule.scheduleId,
        fileName: file.name,
      });

      const { error } = await supabase.storage
        .from("documents")
        .upload(objectPath, file, {
          contentType: file.type || "application/pdf",
          upsert: true,
        });

      if (error) throw new Error(error.message);

      setStoragePath(objectPath);

      const { data: signed } = await supabase.storage
        .from("documents")
        .createSignedUrl(objectPath, 60 * 60);
      if (signed?.signedUrl) setPreviewUrl(signed.signedUrl);

      await executeRoutineReportTransition({
        scheduleId: schedule.scheduleId,
        action: "SAVE_DRAFT",
        actorId,
        actorRole,
        reportDocNumber,
        storagePath: objectPath,
        savedChecklistSnapshot: checklistSnapshot,
        observations: toRoutineObservations(checklistSnapshot?.observations),
        capaRequired,
        finalRecommendation,
      });

      setFeedback({
        type: "success",
        text: `Uploaded PDF to documents/${objectPath}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.message || "Failed to upload PDF report.",
      });
    } finally {
      setIsBusy(false);
    }
  };

  const safeTeam = Array.isArray(team) ? team : [];

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Header & Workflow Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href={
              schedule.batchId
                ? `/LocalInspectionReports/routine-schedule/print?batchId=${schedule.batchId}`
                : "/LocalInspectionReports/ddd/schedule?tab=routine"
            }
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Routine Schedule
          </Link>
          <h1 className="text-lg font-bold text-slate-900">
            {schedule.companyName} — {schedule.facilityName}
          </h1>
          <p className="text-xs text-slate-500">
            {schedule.facilityAddress || "Address pending"} • Scheduled:{" "}
            <span className="font-mono">{schedule.scheduledDate || "N/A"}</span> •
            Stage: <span className="font-semibold text-slate-700">{stage}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Upload PDF
            <input
              type="file"
              accept="application/pdf"
              onChange={handlePdfUpload}
              disabled={isBusy}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => runTransition("SAVE_DRAFT")}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save Draft
          </button>

          <button
            type="button"
            onClick={() => runTransition("RETURN_FOR_REWORK")}
            disabled={isBusy || stage === "DRAFT"}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Rework
          </button>

          <button
            type="button"
            onClick={() => runTransition("FORWARD")}
            disabled={isBusy || stage === "COMPLETED"}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            {stage === "DIRECTOR_FINAL_SIGN_OFF" ? "Sign Off & Ledger" : "Forward"}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg border text-xs font-medium ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Ledger Metadata & Transition Remarks */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div>
          <label className="block font-semibold text-slate-600 mb-1">
            Report Document No.
          </label>
          <input
            type="text"
            value={reportDocNumber}
            onChange={(e) => {
              const val = e.target.value;
              setReportDocNumber(val);
              setChecklistSnapshot((prev) => ({ ...prev, report_doc_number: val }));
            }}
            className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono"
          />
        </div>

        <div>
          <label className="block font-semibold text-slate-600 mb-1">
            Recommendation
          </label>
          <select
            value={finalRecommendation}
            onChange={(e) => {
              const val = e.target.value;
              setFinalRecommendation(val);
              setChecklistSnapshot((prev) => ({ ...prev, final_recommendation: val }));
            }}
            className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
          >
            <option value="PENDING">Pending</option>
            <option value="SATISFACTORY">Satisfactory</option>
            <option value="CAPA_REQUIRED">CAPA Required</option>
            <option value="NOT_RECOMMENDED">Not Recommended</option>
          </select>
        </div>

        <div className="flex items-end pb-1.5">
          <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={capaRequired}
              onChange={(e) => setCapaRequired(e.target.checked)}
            />
            CAPA Required
          </label>
        </div>

        <div className="md:col-span-3">
          <label className="block font-semibold text-slate-600 mb-1">
            Transition / Review Comment
          </label>
          <textarea
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Add notes for team review, Divisional Deputy Director recommendation, or final sign-off..."
            className="w-full border border-slate-300 rounded px-2.5 py-1.5"
          />
        </div>

        <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
          <div>
            <strong>Team:</strong>{" "}
            {safeTeam.length > 0
              ? safeTeam
                  .map((t) => `${t.inspectorName || t.inspectorId} (${t.role})`)
                  .join(", ")
              : "No team assignments recorded"}
          </div>
          {previewUrl && (
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-emerald-700 font-semibold hover:underline"
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              Open Stored PDF
            </a>
          )}
        </div>
      </div>

      {/* Workspace Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab("checklist")}
          className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer ${
            activeTab === "checklist"
              ? "bg-slate-900 text-white"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          1. Inspection Checklist
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("report")}
          className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer ${
            activeTab === "report"
              ? "bg-slate-900 text-white"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          2. Structured GMP Report
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("capa")}
          className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer ${
            activeTab === "capa"
              ? "bg-slate-900 text-white"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          3. CAPA Letter Preview
        </button>
      </div>

      {/* Active Workspace View */}
      <WorkspaceErrorBoundary>
        {activeTab === "checklist" && (
          <InspectionChecklistForm
            initialData={checklistSnapshot as Partial<ChecklistData>}
            companyId={schedule.facilityId}
            applicationId={workspaceRefId}
            companyName={schedule.companyName}
            scheduledDate={schedule.scheduledDate}
            applicationType="ROUTINE_GMP"
            leadInspectorName={teamNames.lead}
            coInspectors={teamNames.co}
            traineeInspectors={teamNames.trainees}
            currentInspector={actorRole || undefined}
            isReadOnly={isReadOnly}
            onChange={(data) => {
              syncSnapshotMeta(data as Record<string, any>);
            }}
            onSaveDraft={async (data) => {
              const merged = syncSnapshotMeta(data as Record<string, any>);
              await runTransition("SAVE_DRAFT", merged);
            }}
            onSave={async (data) => {
              const merged = syncSnapshotMeta(data as Record<string, any>);
              await runTransition("FORWARD", merged);
            }}
          />
        )}

        {activeTab === "report" && (
          <GMPReportStructuredView
            checklistSnapshot={checklistSnapshot}
            companyName={schedule.companyName}
            applicationId={workspaceRefId}
            docNumber={reportDocNumber}
            isEditable={!isReadOnly}
            onUpdateSnapshot={(updated) => {
              syncSnapshotMeta(updated);
            }}
          />
        )}

        {activeTab === "capa" && (
          <CAPALetterPreviewPanel
            applicationId={workspaceRefId}
            companyName={schedule.companyName}
            facilityAddress={schedule.facilityAddress}
            checklistSnapshot={checklistSnapshot}
          />
        )}
      </WorkspaceErrorBoundary>
    </div>
  );
}