"use client";
// @/components/LocalInspectionReports/GMPReportWorkspace.tsx

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { inspectionReportWorkflow } from "@/config/workflows/inspectionReportWorkflow";
import { executeInspectionReportTransition } from "@/lib/LocalInspectionReports/inspectionReportsEngine";
import InspectionChecklistForm from "./InspectionChecklistForm";
import ReportRichTextEditor from "./ReportRichTextEditor";
import GMPReportStructuredView from "./GMPReportStructuredView";
import { uploadDossierPdf, buildCompanyFilePath } from "@/lib/utils/supabaseUpload";
import CertificateOrCapaPreviewTab from "@/components/LocalInspectionReports/CertificateOrCapaPreviewTab";
import CAPALetterPreviewPanel from "@/components/LocalInspectionReports/CAPALetterPreviewPanel";

const BASE_CHECKLIST_TEMPLATE = {
  report_doc_number: "OKL-LA-PRI-01-2026",
  inspection_dates: "",
  type_of_inspection: "PRI",
  application_type: "",
  inspected_site_name: "Orange Kalbe Limited",
  site_contact_details: { phone: "", email: "", website: "" },
  activities_carried_out: [] as string[],
  vicinity_assessment: "",
  vicinity_assessment_html: "",
  lead_inspector: "",
  lead_inspector_id: "",
  co_inspectors: [] as string[],
  trainees: [] as string[],
  signed_inspectors: [] as string[],
  signatures: {} as Record<string, string>,
  user_signatures: {} as Record<string, string>,
  signatures_by_id: {} as Record<string, string>,
  user_signatures_by_id: {} as Record<string, string>,
  inspector_ids_by_name: {} as Record<string, string>,
  historical_baseline: {
    prev_date_type: "",
    prev_team: "",
    past_capa_status: "",
    major_changes: "",
  },
  personnel_met: [] as any[],
  attendance_sheet_url: "",
  attendance_sheet_filename: "",
  pqs_score: 100,
  pqs_notes: "",
  pqs_notes_html: "",
  personnel_score: 100,
  personnel_notes: "",
  personnel_notes_html: "",
  premises_equipment_score: 100,
  premises_equipment_notes: "",
  premises_equipment_notes_html: "",
  qualification_validation_score: 100,
  qualification_validation_notes: "",
  qualification_validation_notes_html: "",
  material_management_score: 100,
  material_management_notes: "",
  material_management_notes_html: "",
  laboratory_control_score: 100,
  laboratory_control_notes: "",
  laboratory_control_notes_html: "",
  conclusion_narrative: "",
  conclusion_narrative_html: "",
  critical_count: 0,
  major_count: 0,
  other_count: 0,
  observations: [] as Array<{ id: string; severity: "critical" | "major" | "other"; text: string }>,
  final_recommendation: "PENDING",
};

interface CommentTrailItem {
  text: string;
  action: "FORWARD" | "REWORK" | "RECALL" | "TARGETED_REWORK";
  fromStep: string;
  toStep: string;
  actorName: string;
  timestamp: string;
  processingDurationSeconds?: number;
  actorId?: string;
  actorRole?: string;
  assignedToId?: string;
}

interface WorkspaceProps {
  applicationId: string;
  companyId: string;
  companyName: string;
  applicationType?: string;
  activeUserId: string;
  activeUserRole: string;
  activeUserName?: string;
  globalStructuralRole?: string;
  notificationEmail?: string;
  applicantEmail?: string;
  scheduledDate?: string;
  leadInspectorName?: string;
  coInspectors?: string | string[];
  traineeInspectors?: string | string[];
  initialStepKey?: keyof typeof inspectionReportWorkflow.steps;
  initialReportHtml?: string | null;
  initialChecklistSnapshot?: any;
  initialComments?: CommentTrailItem[];
  facilityAddressState?: string;
  productLinesState?: string[];
}

const formatDeskTitle = (title?: string) => {
  if (!title) return "Unlabeled Desk";
  return title.replace(/DDD/g, "Divisional Deputy Director");
};

const normalizeNameKey = (val: any): string => String(val || "").trim().toLowerCase();

const parseInitialList = (val: any): string[] => {
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  if (typeof val === "string" && val.trim()) {
    return val
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
};

const normalizeSignatureMap = (snapshot: any): Record<string, string> => {
  const merged: Record<string, string> = {};
  const sources = [snapshot?.signatures, snapshot?.user_signatures];
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const [key, value] of Object.entries(src)) {
      const normKey = normalizeNameKey(key);
      if (normKey && typeof value === "string" && value.trim()) {
        merged[normKey] = value.trim();
      }
    }
  }
  return merged;
};

const normalizeIdSignatureMap = (snapshot: any): Record<string, string> => {
  const merged: Record<string, string> = {};
  const sources = [snapshot?.signatures_by_id, snapshot?.user_signatures_by_id];
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const [id, value] of Object.entries(src)) {
      const cleanId = String(id || "").trim();
      if (cleanId && typeof value === "string" && value.trim()) {
        merged[cleanId] = value.trim();
      }
    }
  }
  return merged;
};

const normalizeIdsByNameMap = (snapshot: any): Record<string, string> => {
  const merged: Record<string, string> = {};
  const src = snapshot?.inspector_ids_by_name;
  if (!src || typeof src !== "object") return merged;
  for (const [key, value] of Object.entries(src)) {
    const normKey = normalizeNameKey(key);
    const cleanId = String(value || "").trim();
    if (normKey && cleanId) {
      merged[normKey] = cleanId;
    }
  }
  return merged;
};

const syncCardSignatureInHtml = (
  html: string,
  cardName: string,
  signatureUrl: string,
  signed: boolean
): string => {
  if (!html || !cardName || !signatureUrl) return html;
  const escapedName = cardName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tdRegex = new RegExp(
    `(<td[^>]*data-card-name="${escapedName}"[\\s\\S]*?<img[^>]*src=")([^"]*)("[^>]*data-signed=")([^"]*)(")`,
    "i"
  );
  if (tdRegex.test(html)) {
    return html.replace(
      tdRegex,
      `$1${signatureUrl}$3${signed ? "true" : "false"}$5`
    );
  }
  const srcOnlyRegex = new RegExp(
    `(<td[^>]*data-card-name="${escapedName}"[\\s\\S]*?<img[^>]*src=")([^"]*)(")`,
    "i"
  );
  return html.replace(srcOnlyRegex, `$1${signatureUrl}$3`);
};

const HTML_PAIRED_TEXT_KEYS: Record<string, string> = {
  vicinity_assessment_html: "vicinity_assessment",
  pqs_notes_html: "pqs_notes",
  personnel_notes_html: "personnel_notes",
  premises_equipment_notes_html: "premises_equipment_notes",
  qualification_validation_notes_html: "qualification_validation_notes",
  material_management_notes_html: "material_management_notes",
  laboratory_control_notes_html: "laboratory_control_notes",
};

const mergeSnapshotPreservingHtml = (prevSnap: any, incomingSnap: any, canonicalAppType?: string) => {
  if (!prevSnap && !incomingSnap) {
    return {
      ...BASE_CHECKLIST_TEMPLATE,
      application_type: canonicalAppType || "",
    };
  }
  const basePrev = prevSnap || {};
  const baseInc = incomingSnap || {};
  const merged: Record<string, any> = {
    ...BASE_CHECKLIST_TEMPLATE,
    ...basePrev,
    ...baseInc,
  };

  if (canonicalAppType || baseInc.application_type || basePrev.application_type) {
    merged.application_type = canonicalAppType || baseInc.application_type || basePrev.application_type;
  }

  if (Array.isArray(baseInc.signed_inspectors)) {
    merged.signed_inspectors = baseInc.signed_inspectors.map(normalizeNameKey).filter(Boolean);
  } else if (Array.isArray(basePrev.signed_inspectors)) {
    merged.signed_inspectors = basePrev.signed_inspectors.map(normalizeNameKey).filter(Boolean);
  } else {
    merged.signed_inspectors = [];
  }

  const prevSigs = normalizeSignatureMap(basePrev);
  const incSigs = normalizeSignatureMap(baseInc);
  const mergedSignatures: Record<string, string> = { ...prevSigs, ...incSigs };
  merged.signatures = mergedSignatures;
  merged.user_signatures = mergedSignatures;

  const prevSigsById = normalizeIdSignatureMap(basePrev);
  const incSigsById = normalizeIdSignatureMap(baseInc);
  const mergedSigsById: Record<string, string> = { ...prevSigsById, ...incSigsById };
  merged.signatures_by_id = mergedSigsById;
  merged.user_signatures_by_id = mergedSigsById;

  const mergedIdsByName: Record<string, string> = {
    ...normalizeIdsByNameMap(basePrev),
    ...normalizeIdsByNameMap(baseInc),
  };
  merged.inspector_ids_by_name = mergedIdsByName;

  for (const [htmlKey, textKey] of Object.entries(HTML_PAIRED_TEXT_KEYS)) {
    const prevHtml = basePrev[htmlKey];
    const incHtml = baseInc[htmlKey];

    if (incHtml === undefined || incHtml === "") {
      const textChanged =
        textKey in baseInc &&
        baseInc[textKey] !== undefined &&
        baseInc[textKey] !== basePrev[textKey];

      if (!textChanged && typeof prevHtml === "string" && prevHtml.trim().length > 0) {
        merged[htmlKey] = prevHtml;
      } else if (textChanged) {
        merged[htmlKey] = "";
      }
    }
  }

  if (!merged.conclusion_narrative_html && basePrev.conclusion_narrative_html) {
    merged.conclusion_narrative_html = basePrev.conclusion_narrative_html;
  }

  return merged;
};

export default function GMPReportWorkspace({
  applicationId,
  companyId,
  companyName,
  applicationType = "",
  activeUserId,
  activeUserRole: initialActiveUserRole,
  activeUserName = "Roseline",
  globalStructuralRole = "",
  notificationEmail = "",
  applicantEmail = "",
  scheduledDate = "",
  leadInspectorName = "",
  coInspectors = "",
  traineeInspectors = "",
  initialStepKey = "STAFF_TECHNICAL_REVIEW",
  initialReportHtml = null,
  initialChecklistSnapshot = null,
  initialComments = [],
  facilityAddressState = "",
  productLinesState = [],
}: WorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryStep = searchParams.get("step") as keyof typeof inspectionReportWorkflow.steps;

  const expectedUserRaw = activeUserName;

  const [currentStep, setCurrentStep] = useState<keyof typeof inspectionReportWorkflow.steps>(
    queryStep && inspectionReportWorkflow.steps[queryStep] ? queryStep : initialStepKey
  );
  const [activeUserRole, setActiveUserRole] = useState<string>(initialActiveUserRole);
  const [remarks, setRemarks] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);

  const [activeDocTab, setActiveDocTab] = useState<
    "PDF" | "RTF" | "CERTIFICATE" | "CAPA_LETTER" | "STRUCTURED"
  >("STRUCTURED");

  const [pdfStorageUrl, setPdfStorageUrl] = useState<string | null>(
    initialChecklistSnapshot?.pdfStorageUrl || null
  );
  const [pdfCertificateUrl, setPdfCertificateUrl] = useState<string | null>(
    initialChecklistSnapshot?.pdfCertificateUrl || null
  );
  const [isRenderingPdf, setIsRenderingPdf] = useState(false);

  const [stepEntryTime, setStepEntryTime] = useState<number>(Date.now());

  const [staffDirectory, setStaffDirectory] = useState<any[]>([]);
  const [selectedStaff, setSelectedStaff] = useState<string>("");
  const [isLoadingStaff, setIsLoadingStaff] = useState<boolean>(false);

  const [commentsList, setCommentsList] = useState<CommentTrailItem[]>(initialComments);
  const [reportHtml, setReportHtml] = useState<string | null>(initialReportHtml);

  const [checklistSnapshot, setChecklistSnapshot] = useState<any>(() => {
    const base = initialChecklistSnapshot || BASE_CHECKLIST_TEMPLATE;
    const resolvedLead = String(base.lead_inspector || leadInspectorName || "").trim();
    const resolvedCo = parseInitialList(base.co_inspectors || coInspectors);
    const resolvedTrainees = parseInitialList(
      base.trainees || base.trainee_inspectors || traineeInspectors
    );
    const resolvedSigned = Array.isArray(base.signed_inspectors)
      ? base.signed_inspectors.map(normalizeNameKey).filter(Boolean)
      : [];
    const normalizedSigs = normalizeSignatureMap(base);
    const normalizedSigsById = normalizeIdSignatureMap(base);
    const normalizedIdsByName = normalizeIdsByNameMap(base);

    return {
      ...BASE_CHECKLIST_TEMPLATE,
      ...base,
      application_type: applicationType || base.application_type || "",
      lead_inspector: resolvedLead,
      co_inspectors: resolvedCo,
      trainees: resolvedTrainees,
      signed_inspectors: resolvedSigned,
      signatures: normalizedSigs,
      user_signatures: normalizedSigs,
      signatures_by_id: normalizedSigsById,
      user_signatures_by_id: normalizedSigsById,
      inspector_ids_by_name: normalizedIdsByName,
    };
  });

  const latestSnapshotRef = useRef<any>(checklistSnapshot);
  useEffect(() => {
    latestSnapshotRef.current = checklistSnapshot;
  }, [checklistSnapshot]);

  const resolvedApplicationType =
    applicationType || checklistSnapshot?.application_type || "";

  const handleSnapshotUpdate = useCallback(
    (incoming: any) => {
      if (currentStep !== "STAFF_TECHNICAL_REVIEW") return;
      setChecklistSnapshot((prev: any) => {
        const next = mergeSnapshotPreservingHtml(prev, incoming, resolvedApplicationType);
        latestSnapshotRef.current = next;
        return next;
      });
    },
    [currentStep, resolvedApplicationType]
  );

  const activeStepWorkflowConfig = inspectionReportWorkflow.steps[currentStep];

  const stepsWithPdfPreview = ["DDD_IRSD_REVIEW", "DIRECTOR_FINAL_SIGN_OFF", "FINALIZED"];
  const isPdfViewAuthorized = stepsWithPdfPreview.includes(currentStep);

  useEffect(() => {
    const resolvedStep =
      queryStep && inspectionReportWorkflow.steps[queryStep]
        ? queryStep
        : initialStepKey && inspectionReportWorkflow.steps[initialStepKey]
        ? initialStepKey
        : "STAFF_TECHNICAL_REVIEW";

    setCurrentStep(resolvedStep);

    const targetConfig = inspectionReportWorkflow.steps[resolvedStep];
    if (targetConfig?.role) {
      setActiveUserRole(targetConfig.role);
    }
  }, [queryStep, initialStepKey]);

  useEffect(() => {
    setCommentsList(initialComments);
  }, [initialComments]);

  useEffect(() => {
    if (
      !isPdfViewAuthorized &&
      (activeDocTab === "PDF" ||
        activeDocTab === "CERTIFICATE" ||
        activeDocTab === "CAPA_LETTER")
    ) {
      setActiveDocTab("STRUCTURED");
    }
  }, [isPdfViewAuthorized, activeDocTab]);

  useEffect(() => {
    async function fetchStaffMembers() {
      if (!applicationId) return;
      setIsLoadingStaff(true);
      try {
        const res = await fetch(
          `/api/LocalInspectionReports/VettingInspectors?application_id=${applicationId}`
        );
        if (!res.ok) throw new Error("Failed to load staff directory");

        const data = await res.json();
        const rawList = data.inspectors || (Array.isArray(data) ? data : []);

        const normalizeDivision = (div?: string) => {
          if (!div) return "VMD";
          if (div === "Biologics") return "VMD";
          if (div === "Pharmacovigilance") return "PAD";
          if (div === "Post-Registration") return "AFPD";
          return div;
        };

        const mappedStaff = rawList.map((user: any) => ({
          id: String(user.id || "").trim(),
          name: String(user.name || "").trim(),
          email: user.email,
          division: normalizeDivision(user.division),
          role: user.role,
          signatureUrl: String(user.signature_url || user.signatureUrl || "").trim(),
          isAvailable: user.is_available,
          statusLabel: user.status_label,
          availabilityStatus: user.availability_status,
        }));

        setStaffDirectory(mappedStaff);

        const directorySigMap: Record<string, string> = {};
        const directorySigById: Record<string, string> = {};
        const directoryIdsByName: Record<string, string> = {};

        for (const staff of mappedStaff) {
          const normName = normalizeNameKey(staff.name);
          if (normName && staff.id) {
            directoryIdsByName[normName] = staff.id;
          }
          if (staff.id && staff.signatureUrl) {
            directorySigById[staff.id] = staff.signatureUrl;
          }
          if (normName && staff.signatureUrl) {
            directorySigMap[normName] = staff.signatureUrl;
          }
        }

        if (Object.keys(directorySigById).length > 0 || Object.keys(directorySigMap).length > 0) {
          setChecklistSnapshot((prev: any) => {
            const currentSigs = normalizeSignatureMap(prev);
            const currentSigsById = normalizeIdSignatureMap(prev);
            const next = mergeSnapshotPreservingHtml(
              prev,
              {
                signatures: { ...currentSigs, ...directorySigMap },
                user_signatures: { ...currentSigs, ...directorySigMap },
                signatures_by_id: { ...currentSigsById, ...directorySigById },
                user_signatures_by_id: { ...currentSigsById, ...directorySigById },
                inspector_ids_by_name: {
                  ...normalizeIdsByNameMap(prev),
                  ...directoryIdsByName,
                },
              },
              resolvedApplicationType
            );
            latestSnapshotRef.current = next;
            return next;
          });
        }
      } catch (err) {
        console.error("Error fetching live staff directory:", err);
      } finally {
        setIsLoadingStaff(false);
      }
    }

    fetchStaffMembers();
  }, [applicationId, resolvedApplicationType]);

  useEffect(() => {
    setStepEntryTime(Date.now());
  }, [currentStep]);

  const resolvedNotificationEmail =
    notificationEmail ||
    applicantEmail ||
    checklistSnapshot?.notificationEmail ||
    checklistSnapshot?.site_contact_details?.email ||
    checklistSnapshot?.applicantEmail ||
    "";

  const resolvedAddress =
    facilityAddressState ||
    checklistSnapshot?.inspected_site_address ||
    checklistSnapshot?.facilityAddress ||
    "";

  const resolvedProductLines =
    productLinesState && productLinesState.length > 0
      ? productLinesState
      : checklistSnapshot?.productLines || [];

  const applicationData = {
    company_name: companyName,
    company_id: companyId,
    application_type: resolvedApplicationType,
    facility_address: resolvedAddress,
    product_lines: resolvedProductLines,
    applicant_email: resolvedNotificationEmail,
    checklistSnapshot: checklistSnapshot,
  };

  const isAuthorizedToForward = !!activeUserId && !!activeUserRole;
  const canDispatchForward = true;
  const availableDivisions = ["VMD", "PAD", "AFPD", "IRSD"];

  const handleSaveDraft = async (draftPayload: any, skipRefresh = false) => {
    if (currentStep !== "STAFF_TECHNICAL_REVIEW") return;

    const mergedPayload = mergeSnapshotPreservingHtml(
      latestSnapshotRef.current,
      draftPayload || latestSnapshotRef.current,
      resolvedApplicationType
    );
    if (!mergedPayload) return;

    setIsSavingDraft(true);
    try {
      const currentReportHtml = reportHtml || mergedPayload?.compiledReportHtml || "";
      const normalizedSignatures = normalizeSignatureMap(mergedPayload);
      const normalizedSignaturesById = normalizeIdSignatureMap(mergedPayload);
      const normalizedIdsByName = normalizeIdsByNameMap(mergedPayload);

      const snapshotToPersist = {
        ...mergedPayload,
        application_type: resolvedApplicationType || mergedPayload.application_type || "",
        signed_inspectors: Array.isArray(mergedPayload.signed_inspectors)
          ? mergedPayload.signed_inspectors.map(normalizeNameKey).filter(Boolean)
          : [],
        signatures: normalizedSignatures,
        user_signatures: normalizedSignatures,
        signatures_by_id: normalizedSignaturesById,
        user_signatures_by_id: normalizedSignaturesById,
        inspector_ids_by_name: normalizedIdsByName,
        compiledReportHtml: currentReportHtml,
      };

      const res = await fetch(`/api/LocalInspectionReports/generate/Reports/Drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId,
          applicationType: resolvedApplicationType,
          compiledReportHtml: currentReportHtml,
          checklistSnapshot: snapshotToPersist,
          savedBy: expectedUserRaw,
          savedById: activeUserId,
          savedByRole: activeUserRole,
          inspectionWorkflowMeta: {
            lastAction: "DRAFT_SAVE",
            currentStepKey: currentStep,
          },
        }),
      });

      const outcome = await res.json();
      if (res.ok && outcome.success) {
        const persistedSnapshot =
          outcome?.data?.details?.checklistSnapshot ||
          outcome?.data?.details?.savedChecklistSnapshot ||
          outcome?.data?.data?.details?.checklistSnapshot ||
          snapshotToPersist;

        const finalSnapshot = mergeSnapshotPreservingHtml(
          snapshotToPersist,
          persistedSnapshot,
          resolvedApplicationType
        );
        latestSnapshotRef.current = finalSnapshot;
        setChecklistSnapshot(finalSnapshot);

        if (!skipRefresh) {
          alert(`Draft snapshot saved successfully by ${expectedUserRaw}!`);
          router.refresh();
        }
      } else {
        throw new Error(outcome.error || "Draft storage structural rejection.");
      }
    } catch (err: any) {
      alert(`Draft Save Error: ${err.message}`);
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleClientSignDocument = async () => {
    if (currentStep !== "STAFF_TECHNICAL_REVIEW") return;
    const currentUserName = normalizeNameKey(expectedUserRaw);
    const cleanUserId = String(activeUserId || "").trim();

    const currentSnap = latestSnapshotRef.current || {};
    const idsByName = normalizeIdsByNameMap(currentSnap);

    const structuredContainer = document.querySelector(".max-w-4xl.mx-auto");
    const editorContainer = document.querySelector(".ProseMirror");

    let matchedCardName: string | null = null;

    const findExactCard = (root: Element | null): string | null => {
      if (!root) return null;
      const cards = Array.from(root.querySelectorAll("[data-card-name]"));
      for (const card of cards) {
        const cardName = normalizeNameKey(card.getAttribute("data-card-name"));
        const cardId = String(card.getAttribute("data-inspector-id") || "").trim();
        if (
          (cleanUserId && cardId && cardId === cleanUserId) ||
          (cleanUserId && idsByName[cardName] === cleanUserId) ||
          (currentUserName && cardName === currentUserName)
        ) {
          return cardName;
        }
      }
      return null;
    };

    matchedCardName = findExactCard(structuredContainer) || findExactCard(editorContainer);

    if (!matchedCardName) {
      const traineeList = parseInitialList(
        currentSnap.trainees || currentSnap.trainee_inspectors || traineeInspectors
      ).map(normalizeNameKey);
      const coList = parseInitialList(currentSnap.co_inspectors || coInspectors).map(
        normalizeNameKey
      );
      const leadNorm = normalizeNameKey(currentSnap.lead_inspector || leadInspectorName);

      const candidateNames = [leadNorm, ...coList, ...traineeList].filter(Boolean);
      matchedCardName =
        candidateNames.find(
          (n) =>
            (cleanUserId && idsByName[n] === cleanUserId) ||
            (currentUserName && n === currentUserName)
        ) || null;
    }

    if (!matchedCardName) {
      alert(
        `Could not locate an exact signature block matching "${expectedUserRaw}". Ensure your name/ID matches the Lead, Co-Inspector, or Trainee roster.`
      );
      return;
    }

    const existingSigned: string[] = Array.isArray(currentSnap.signed_inspectors)
      ? currentSnap.signed_inspectors.map(normalizeNameKey).filter(Boolean)
      : [];

    const alreadySigned = existingSigned.includes(matchedCardName);
    const nextSignedInspectors = alreadySigned
      ? existingSigned.filter((name) => name !== matchedCardName)
      : [...existingSigned, matchedCardName];

    const matchedStaff = staffDirectory.find((s) => {
      const staffId = String(s.id || "").trim();
      const staffNorm = normalizeNameKey(s.name);
      return (
        (cleanUserId && staffId === cleanUserId) ||
        (idsByName[matchedCardName!] && staffId === idsByName[matchedCardName!]) ||
        (staffNorm && staffNorm === matchedCardName)
      );
    });

    const targetId = String(matchedStaff?.id || cleanUserId || idsByName[matchedCardName] || "").trim();
    const existingSigMap = normalizeSignatureMap(currentSnap);
    const existingSigById = normalizeIdSignatureMap(currentSnap);

    const resolvedSigUrl =
      matchedStaff?.signatureUrl ||
      (targetId ? existingSigById[targetId] : "") ||
      existingSigMap[matchedCardName] ||
      "";

    const nextSignatures: Record<string, string> = { ...existingSigMap };
    const nextSignaturesById: Record<string, string> = { ...existingSigById };
    const nextIdsByName: Record<string, string> = {
      ...idsByName,
      ...(targetId ? { [matchedCardName]: targetId } : {}),
    };

    if (resolvedSigUrl) {
      nextSignatures[matchedCardName] = resolvedSigUrl;
      if (targetId) {
        nextSignaturesById[targetId] = resolvedSigUrl;
      }
    }

    const baseHtml = editorContainer ? editorContainer.innerHTML : reportHtml || currentSnap.compiledReportHtml || "";
    const syncedHtml =
      baseHtml && resolvedSigUrl
        ? syncCardSignatureInHtml(baseHtml, matchedCardName, resolvedSigUrl, !alreadySigned)
        : baseHtml;

    if (syncedHtml) {
      setReportHtml(syncedHtml);
    }

    const updatedSnapshot = mergeSnapshotPreservingHtml(
      currentSnap,
      {
        signed_inspectors: nextSignedInspectors,
        signatures: nextSignatures,
        user_signatures: nextSignatures,
        signatures_by_id: nextSignaturesById,
        user_signatures_by_id: nextSignaturesById,
        inspector_ids_by_name: nextIdsByName,
        ...(syncedHtml ? { compiledReportHtml: syncedHtml } : {}),
      },
      resolvedApplicationType
    );

    latestSnapshotRef.current = updatedSnapshot;
    setChecklistSnapshot(updatedSnapshot);
    await handleSaveDraft(updatedSnapshot, true);

    alert(
      alreadySigned
        ? `Signature removed for ${expectedUserRaw}.`
        : `Signature applied for ${expectedUserRaw}!`
    );
  };

  const handleAICorrelationCompile = async (completedFormPayload: any) => {
    if (currentStep !== "STAFF_TECHNICAL_REVIEW") return;
    if (!completedFormPayload) return;
    try {
      const mergedPayload = mergeSnapshotPreservingHtml(
        latestSnapshotRef.current,
        completedFormPayload,
        resolvedApplicationType
      );
      setChecklistSnapshot(mergedPayload);
      latestSnapshotRef.current = mergedPayload;

      const normalizedSignatures = normalizeSignatureMap(mergedPayload);
      const normalizedSignaturesById = normalizeIdSignatureMap(mergedPayload);
      const normalizedIdsByName = normalizeIdsByNameMap(mergedPayload);
      const leadNorm = normalizeNameKey(mergedPayload.lead_inspector);
      const leadId = String(
        mergedPayload.lead_inspector_id || normalizedIdsByName[leadNorm] || ""
      ).trim();

      const leadSignature =
        (leadId ? normalizedSignaturesById[leadId] : "") ||
        normalizedSignatures[leadNorm] ||
        mergedPayload.lead_signature_url ||
        mergedPayload.leadSignatureUrl ||
        "";

      const dddSignature =
        mergedPayload.ddd_signature_url || mergedPayload.dddSignatureUrl || "";

      const res = await fetch("/api/LocalInspectionReports/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...mergedPayload,
          application_id: applicationId,
          application_type: resolvedApplicationType,
          report_doc_number: `NAFDAC/VMD/GMP/${applicationId}/2026`,
          inspected_site_name: companyName,
          company_name: companyName,
          facility_address: resolvedAddress,
          inspected_site_address: resolvedAddress,
          product_lines: resolvedProductLines,
          productLines: resolvedProductLines,
          applicant_email: resolvedNotificationEmail,
          lead_signature_url: leadSignature,
          lead_inspector_signature_url: leadSignature,
          ddd_signature_url: dddSignature,
          divisional_deputy_director_signature_url: dddSignature,
          signatures: normalizedSignatures,
          user_signatures: normalizedSignatures,
          signatures_by_id: normalizedSignaturesById,
          user_signatures_by_id: normalizedSignaturesById,
          inspector_ids_by_name: normalizedIdsByName,
        }),
      });

      const outcome = await res.json();
      if (outcome.success) {
        const finalReportHtml = outcome.report_html;
        setReportHtml(finalReportHtml);

        const updatedSnapshot = mergeSnapshotPreservingHtml(
          mergedPayload,
          {
            compiledReportHtml: finalReportHtml,
            signatures: normalizedSignatures,
            user_signatures: normalizedSignatures,
            signatures_by_id: normalizedSignaturesById,
            user_signatures_by_id: normalizedSignaturesById,
            inspector_ids_by_name: normalizedIdsByName,
          },
          resolvedApplicationType
        );

        latestSnapshotRef.current = updatedSnapshot;
        setChecklistSnapshot(updatedSnapshot);
        await handleSaveDraft(updatedSnapshot, true);

        alert("Technical Report framework synced successfully!");
      } else {
        alert("Synthesis aborted: " + outcome.error);
      }
    } catch (err: any) {
      alert(`Execution Error: ${err.message}`);
    }
  };

  const buildStructuredReportSnapshotHtml = (): string | null => {
    if (typeof document === "undefined") return null;
    const structuredEl =
      document.getElementById("gmp-structured-report-print") ||
      document.getElementById("gmp-structured-report-print-fallback");
    if (!structuredEl) return null;

    const clone = structuredEl.cloneNode(true) as HTMLElement;
    clone.removeAttribute("id");
    clone.querySelectorAll(".print\\:hidden").forEach((el) => el.remove());

    return `
      <div data-report-source="STRUCTURED_REPORT">
        ${clone.outerHTML}
      </div>
    `;
  };

  const handleCommitPdfToStorage = async (): Promise<string | null> => {
    const activeSnapshot = latestSnapshotRef.current;
    const structuredHtml = buildStructuredReportSnapshotHtml();
    const htmlToRender = structuredHtml || reportHtml;

    if (!htmlToRender) {
      alert("No structured report or compiled report content available to commit to PDF.");
      return null;
    }

    setIsRenderingPdf(true);
    try {
      const docNo = activeSnapshot?.report_doc_number || `NAFDAC-GMP-${applicationId}`;
      const baseUrl = typeof window !== "undefined" ? window.location.origin : "";

      const pdfRes = await fetch("/api/LocalInspectionReports/export-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportHtml: htmlToRender,
          applicationId: applicationId,
          docNumber: docNo,
          baseUrl: baseUrl,
          source: structuredHtml ? "STRUCTURED_REPORT" : "TIPTAP_LEGACY",
        }),
      });

      if (!pdfRes.ok) {
        const errorData = await pdfRes.json().catch(() => ({}));
        throw new Error(
          errorData.error || "Failed to render official PDF binary from structured report."
        );
      }

      const pdfBlob = await pdfRes.blob();
      const fileName = `Local_Inspection_Report_${docNo}.pdf`;
      const pdfFile = new File([pdfBlob], fileName, {
        type: "application/pdf",
      });

      const storagePath = buildCompanyFilePath(
        companyId,
        "01_Local_Inspection_Reports",
        fileName,
        applicationId
      );

      const uploadedUrl = await uploadDossierPdf(pdfFile, storagePath);

      if (!uploadedUrl) {
        throw new Error("Failed to retrieve public storage URL after upload.");
      }

      const cacheBustedUrl = `${uploadedUrl}?v=${Date.now()}`;
      setPdfStorageUrl(cacheBustedUrl);

      const updatedSnapshot = mergeSnapshotPreservingHtml(
        activeSnapshot,
        {
          pdfStorageUrl: cacheBustedUrl,
          pdfReportSource: structuredHtml ? "STRUCTURED_REPORT" : "TIPTAP_LEGACY",
        },
        resolvedApplicationType
      );
      latestSnapshotRef.current = updatedSnapshot;
      setChecklistSnapshot(updatedSnapshot);
      await handleSaveDraft(updatedSnapshot);

      alert("Official Structured Report PDF compiled and committed to Supabase 'Documents' bucket!");
      return cacheBustedUrl;
    } catch (err: any) {
      alert(`PDF Storage Error: ${err.message}`);
      return null;
    } finally {
      setIsRenderingPdf(false);
    }
  };

  const handleTransition = async (
    direction: "FORWARD" | "REWORK" | "TARGETED_REWORK",
    targetStepOverride?: keyof typeof inspectionReportWorkflow.steps
  ) => {
    if (direction === "FORWARD" && !canDispatchForward) {
      alert(
        "Unauthorized Operation: Forward transitions require appropriate leadership or assigned role authority."
      );
      return;
    }

    if (!remarks.trim()) {
      alert("Please provide official directives/minutes before moving this file.");
      return;
    }

    const activeSnapshot = latestSnapshotRef.current;
    const now = Date.now();
    const durationSeconds = Math.round((now - stepEntryTime) / 1000);

    setIsSubmitting(true);
    try {
      if (currentStep === "DIRECTOR_FINAL_SIGN_OFF" && direction === "FORWARD") {
        let finalReportPdfUrl = pdfStorageUrl;

        if (!finalReportPdfUrl) {
          finalReportPdfUrl = await handleCommitPdfToStorage();
        }

        if (!finalReportPdfUrl) {
          throw new Error(
            "Official Structured Inspection Report PDF is missing or could not be committed to storage."
          );
        }

        const transitionRes = await fetch("/api/LocalInspectionReports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            applicationId,
            companyId: companyId || applicationId,
            applicationType: resolvedApplicationType,
            currentStepKey: currentStep,
            direction,
            companyName,
            facilityAddress: resolvedAddress,
            productLines: resolvedProductLines,
            notificationEmail: resolvedNotificationEmail,
            remarks,
            processingDurationSeconds: durationSeconds,
            checklistSnapshot: activeSnapshot,
            finalRecommendation: activeSnapshot?.final_recommendation,
            observations: activeSnapshot?.observations || [],
            executedByUserId: activeUserId,
            executedByUserRole: activeUserRole,
            pdfStorageUrl: finalReportPdfUrl,
            pdfReportUrl: finalReportPdfUrl,
            pdfCertificateUrl: pdfCertificateUrl || null,
          }),
        });

        const transitionData = await transitionRes.json();
        if (!transitionRes.ok || !transitionData.success) {
          throw new Error(transitionData.error || "Integrated endpoint transition rejected.");
        }
      }

      const activeDivision =
        activeStepWorkflowConfig && availableDivisions.includes(activeStepWorkflowConfig.division)
          ? activeStepWorkflowConfig.division
          : "VMD";

      const targetStepKey =
        direction === "TARGETED_REWORK"
          ? targetStepOverride || "STAFF_TECHNICAL_REVIEW"
          : undefined;

      const assignedTeam =
        activeSnapshot?.inspectionWorkflowMeta?.assignedTeam || activeSnapshot?.assignedTeam;

      const teamLeaderId = assignedTeam?.teamLeaderId;

      const resolvedTargetUserId =
        direction === "FORWARD" ? selectedStaff || null : teamLeaderId || null;

      const res = await executeInspectionReportTransition({
        applicationId: Number(applicationId),
        currentStepKey: currentStep,
        direction,
        targetStepKey,
        actingUserId: activeUserId,
        actingUserRole: activeUserRole,
        actingUserName: `${expectedUserRaw} (${activeDivision})`,
        targetUserId: resolvedTargetUserId,
        remarks,
        checklistSnapshot: activeSnapshot,
      });

      if (res.success && "arrivedAt" in res && res.arrivedAt) {
        const nextStepKey = res.arrivedAt as keyof typeof inspectionReportWorkflow.steps;

        let targetStepTitle =
          inspectionReportWorkflow.steps[nextStepKey]?.title || "Archived Desk";
        if (currentStep === "DIRECTOR_FINAL_SIGN_OFF" && direction === "FORWARD") {
          targetStepTitle =
            activeSnapshot?.final_recommendation === "CAPA_PENDING"
              ? "Applicant Notification Hub - CAPA Request Issued"
              : "Applicant Notification Hub - Final Approval Certified";
        }

        alert(`Dossier successfully routed to: ${formatDeskTitle(targetStepTitle)}`);

        setRemarks("");
        setSelectedStaff("");

        router.refresh();

        const loggedInRole = globalStructuralRole || "";

        if (
          loggedInRole.includes("Director") &&
          !loggedInRole.includes("Deputy") &&
          !loggedInRole.includes("Divisional")
        ) {
          router.push("/LocalInspectionReports/Director/Inbox");
        } else if (
          loggedInRole.includes("DDD") ||
          loggedInRole.includes("Divisional Deputy Director")
        ) {
          router.push("/LocalInspectionReports/ddd/inbox");
        } else {
          router.push("/LocalInspectionReports/Inspectors/Inbox");
        }
      } else {
        const errorMsg =
          "error" in res && res.error ? String(res.error) : "Unknown routing sequence breakdown";
        alert(`Routing Matrix Error: ${errorMsg}`);
      }
    } catch (err: any) {
      alert(`Execution Error: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentRecommendation = checklistSnapshot?.final_recommendation || "PENDING";
  const structuredSnapshotInput = {
    ...checklistSnapshot,
    facility_address: checklistSnapshot?.facility_address || resolvedAddress,
    productLines: checklistSnapshot?.productLines || resolvedProductLines,
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {activeDocTab !== "STRUCTURED" && (
        <div
          id="gmp-structured-report-print-fallback"
          aria-hidden="true"
          className="fixed -left-[99999px] top-0 w-[900px] pointer-events-none opacity-0"
        >
          <GMPReportStructuredView
            checklistSnapshot={structuredSnapshotInput}
            companyName={companyName}
            applicationId={applicationId}
            isEditable={false}
          />
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden mb-6">
        <div className="p-6 border-b border-slate-100 bg-gradient-to-r from-slate-900 to-slate-800 text-white">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500 text-white mb-2 shadow-sm uppercase tracking-wider">
                ⚙️ Status: {activeStepWorkflowConfig?.statusLabel || "Processing"}
              </span>
              <h1 className="text-2xl font-bold tracking-tight">{companyName}</h1>
              <p className="text-slate-300 text-xs mt-1">
                Dossier Tracking Number:{" "}
                <span className="font-mono bg-slate-700 px-1.5 py-0.5 rounded text-amber-300">
                  # {applicationId}
                </span>{" "}
                • Company Code: {companyId}
                {resolvedApplicationType ? ` • Application Type: ${resolvedApplicationType}` : ""}
              </p>
            </div>

            <div className="bg-slate-800 p-4 rounded-xl border border-slate-700 max-w-sm w-full">
              <p className="text-[11px] text-slate-400 font-bold uppercase tracking-wider">
                Current Custody Desk
              </p>
              <p className="text-sm font-bold text-emerald-400 mt-0.5 font-sans">
                {formatDeskTitle(activeStepWorkflowConfig?.title)}
              </p>
              <div className="text-[11px] text-slate-300 mt-1 space-y-0.5">
                <p>
                  Division:{" "}
                  <span className="font-bold text-white">
                    {activeStepWorkflowConfig?.division || "VMD"}
                  </span>
                </p>
                <p>
                  Authorized Actor:{" "}
                  <span className="italic text-white">
                    {formatDeskTitle(activeStepWorkflowConfig?.role) || "Reviewer"}
                  </span>
                </p>
                <p>
                  Role Parameter:{" "}
                  <span className="font-bold text-sky-400 font-mono text-[10px]">
                    {activeUserRole}
                  </span>
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 p-6 bg-slate-50">
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden mb-6">
              {[
                "DDD_IRSD_REVIEW",
                "DIRECTOR_FINAL_SIGN_OFF",
                "STAFF_TECHNICAL_REVIEW",
                "DDD_TECHNICAL_REVIEW",
                "DDD_IRSD_INTAKE",
                "IRSD_STAFF_VETTING",
              ].includes(currentStep) && (
                <div className="bg-slate-100 border-b border-slate-200 px-4 pt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setActiveDocTab("STRUCTURED")}
                      className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold rounded-t-lg transition-all border-t border-x whitespace-nowrap cursor-pointer ${
                        activeDocTab === "STRUCTURED"
                          ? "bg-white text-emerald-900 border-slate-200 shadow-sm"
                          : "bg-slate-200/60 text-slate-600 border-transparent hover:bg-slate-200"
                      }`}
                    >
                      <span>📊</span> Official Structured Report (Sagar Layout)
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveDocTab("RTF")}
                      className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold rounded-t-lg transition-all border-t border-x whitespace-nowrap cursor-pointer ${
                        activeDocTab === "RTF"
                          ? "bg-white text-emerald-900 border-slate-200 shadow-sm"
                          : "bg-slate-200/60 text-slate-600 border-transparent hover:bg-slate-200"
                      }`}
                    >
                      <span>📝</span> Legacy Tiptap Editor (DER-800-06)
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveDocTab("PDF")}
                      className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold rounded-t-lg transition-all border-t border-x whitespace-nowrap cursor-pointer ${
                        activeDocTab === "PDF"
                          ? "bg-white text-slate-800 border-slate-200 shadow-sm"
                          : "bg-slate-200/60 text-slate-600 border-transparent hover:bg-slate-200"
                      }`}
                    >
                      <span>📄</span> Primary Inspection PDF
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveDocTab("CERTIFICATE")}
                      className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold rounded-t-lg transition-all border-t border-x whitespace-nowrap cursor-pointer ${
                        activeDocTab === "CERTIFICATE"
                          ? "bg-white text-amber-900 border-slate-200 shadow-sm"
                          : "bg-slate-200/60 text-slate-600 border-transparent hover:bg-slate-200"
                      }`}
                    >
                      <span>📜</span> Certificate / CAPA Preview
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveDocTab("CAPA_LETTER")}
                      className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold rounded-t-lg transition-all border-t border-x whitespace-nowrap cursor-pointer ${
                        activeDocTab === "CAPA_LETTER"
                          ? "bg-white text-amber-900 border-slate-200 shadow-sm"
                          : "bg-slate-200/60 text-slate-600 border-transparent hover:bg-slate-200"
                      }`}
                    >
                      <span>✉️</span> CAPA Letter Preview
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                          currentRecommendation === "CAPA_PENDING" ||
                          currentRecommendation === "PENDING"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {currentRecommendation}
                      </span>
                    </button>
                  </div>

                  <div className="pb-2.5 flex flex-wrap items-center gap-2">
                    {reportHtml &&
                      activeDocTab === "RTF" &&
                      currentStep === "STAFF_TECHNICAL_REVIEW" && (
                        <button
                          type="button"
                          onClick={handleCommitPdfToStorage}
                          disabled={isRenderingPdf}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-md shadow-sm transition-all cursor-pointer"
                        >
                          <span>🔄</span>{" "}
                          {isRenderingPdf ? "Rendering PDF..." : "Reflect Changes...and Upload"}
                        </button>
                      )}

                    <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                      {activeDocTab === "PDF" ? (
                        <>
                          <span className="truncate max-w-[150px] sm:max-w-[200px]">
                            {pdfStorageUrl
                              ? `${applicationId}_Final.pdf`
                              : "Draft_Compilation.pdf"}
                          </span>
                          {pdfStorageUrl && (
                            <a
                              href={pdfStorageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold rounded bg-white text-slate-700 hover:bg-slate-50 transition-all border border-slate-300 shadow-sm"
                            >
                              ↗ Pop Out Fullscreen
                            </a>
                          )}
                        </>
                      ) : activeDocTab === "STRUCTURED" ? (
                        <span className="font-sans text-xs text-emerald-700 font-semibold">
                          📊 Official NAFDAC Annexure-2 Layout Active
                        </span>
                      ) : activeDocTab === "CERTIFICATE" ? (
                        <span className="font-sans text-xs text-amber-700 font-semibold">
                          📜 Certificate & CAPA Issuance Review
                        </span>
                      ) : activeDocTab === "CAPA_LETTER" ? (
                        <span className="font-sans text-xs text-amber-800 font-semibold">
                          ✉️ CAPA Directive Letter Preview ({currentRecommendation})
                        </span>
                      ) : (
                        <span className="font-sans text-xs text-slate-600 font-semibold">
                          {currentStep === "STAFF_TECHNICAL_REVIEW"
                            ? "✏️ Active Editing Mode"
                            : "🔒 Read-Only Desk View"}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="p-5 min-h-[600px] bg-white">
                {activeDocTab === "STRUCTURED" && (
                  <div className="animate-fadeIn min-h-[600px] bg-slate-50/50 p-4 rounded-lg border border-slate-200">
                    <GMPReportStructuredView
                      checklistSnapshot={structuredSnapshotInput}
                      companyName={companyName}
                      applicationId={applicationId}
                      isEditable={currentStep === "STAFF_TECHNICAL_REVIEW"}
                      onUpdateSnapshot={handleSnapshotUpdate}
                    />
                  </div>
                )}

                {activeDocTab === "RTF" && (
                  <div>
                    {reportHtml ? (
                      <div className="animate-fadeIn">
                        <ReportRichTextEditor
                          contentHtml={reportHtml}
                          onChange={(updatedHtml) => setReportHtml(updatedHtml)}
                          readOnly={currentStep !== "STAFF_TECHNICAL_REVIEW"}
                        />
                      </div>
                    ) : (
                      <div className="bg-slate-50 rounded-xl p-12 border border-dashed border-slate-300 flex flex-col items-center justify-center text-center my-6">
                        <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-xl mb-3">
                          📝
                        </div>
                        <p className="text-sm font-bold text-slate-700 mb-1">
                          No DER-800-06 Narrative Compiled Yet
                        </p>
                        <p className="text-xs text-slate-500 max-w-sm">
                          Complete and save the inspection matrix checklist below to generate the
                          initial automated narrative draft.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {activeDocTab === "PDF" && (
                  <div className="min-h-[650px] w-full bg-slate-100 rounded-lg overflow-hidden border border-slate-200 animate-fadeIn relative flex flex-col">
                    {pdfStorageUrl ? (
                      <iframe
                        src={`${pdfStorageUrl}#toolbar=0`}
                        className="w-full h-[650px] border-none"
                        title="Primary Inspection Report PDF"
                      />
                    ) : (
                      <div className="p-8 my-auto flex flex-col items-center justify-center bg-white text-center">
                        <div className="w-16 h-16 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-2xl mb-4 shadow-sm">
                          📄
                        </div>
                        <h3 className="text-base font-bold text-slate-800 mb-1">
                          No Committed PDF Document Found
                        </h3>
                        <p className="text-xs text-slate-500 max-w-md mb-6 leading-relaxed">
                          The primary report PDF for dossier{" "}
                          <span className="font-mono font-semibold text-slate-700">
                            #{applicationId}
                          </span>{" "}
                          has not been generated and saved to the{" "}
                          <span className="font-mono text-amber-800 bg-amber-50 px-1 py-0.5 rounded border border-amber-200">
                            Documents
                          </span>{" "}
                          storage bucket yet.
                        </p>

                        {currentStep === "STAFF_TECHNICAL_REVIEW" && (
                          <button
                            type="button"
                            onClick={handleCommitPdfToStorage}
                            disabled={isRenderingPdf}
                            className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 text-white text-xs font-bold rounded-lg shadow-sm transition-all cursor-pointer"
                          >
                            <span>💾</span>{" "}
                            {isRenderingPdf ? "Rendering PDF..." : "Reflect Changes...and Upload"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {activeDocTab === "CERTIFICATE" && (
                  <div className="animate-fadeIn min-h-[600px]">
                    <CertificateOrCapaPreviewTab
                      applicationData={applicationData}
                      applicationId={applicationId}
                    />
                  </div>
                )}

                {activeDocTab === "CAPA_LETTER" && (
                  <div className="animate-fadeIn min-h-[600px]">
                    <CAPALetterPreviewPanel
                      applicationId={applicationId}
                      companyName={companyName}
                      facilityAddress={resolvedAddress}
                      checklistSnapshot={checklistSnapshot}
                    />
                  </div>
                )}
              </div>
            </div>

            <InspectionChecklistForm
              initialData={checklistSnapshot}
              companyId={companyId}
              applicationId={applicationId}
              companyName={companyName}
              scheduledDate={scheduledDate}
              applicationType={resolvedApplicationType}
              leadInspectorName={leadInspectorName}
              coInspectors={coInspectors}
              traineeInspectors={traineeInspectors}
              onSave={
                currentStep === "STAFF_TECHNICAL_REVIEW" ? handleAICorrelationCompile : undefined
              }
              onSaveDraft={currentStep === "STAFF_TECHNICAL_REVIEW" ? handleSaveDraft : undefined}
              onChange={handleSnapshotUpdate}
              isReadOnly={currentStep !== "STAFF_TECHNICAL_REVIEW"}
            />

            <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm">
              <h3 className="text-sm font-bold border-b border-slate-100 pb-3 mb-4 uppercase tracking-wider text-slate-700">
                📋 Official QMS Minute Sheet Log
              </h3>

              {commentsList.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-2">
                  No tracking entries found on this ledger yet.
                </p>
              ) : (
                <div className="relative border-l border-slate-200 pl-4 space-y-4 ml-2 mt-2">
                  {commentsList.map((item, index) => {
                    const isRework =
                      item.action === "REWORK" || item.action === "TARGETED_REWORK";
                    const durationText = item.processingDurationSeconds
                      ? `${Math.floor(item.processingDurationSeconds / 60)}m ${
                          item.processingDurationSeconds % 60
                        }s`
                      : "N/A";
                    return (
                      <div key={index} className="relative text-xs">
                        <span
                          className={`absolute -left-[21px] top-1 flex h-[13px] w-[13px] rounded-full border-2 bg-white ${
                            isRework ? "border-rose-500" : "border-emerald-500"
                          }`}
                        />

                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 shadow-sm">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-200/60 pb-1.5 mb-2">
                            <div>
                              <span className="font-bold text-slate-800">{item.actorName}</span>
                              <span
                                className={`ml-2 inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-inset ${
                                  isRework
                                    ? "bg-rose-50 text-rose-700 ring-rose-600/20"
                                    : "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                                }`}
                              >
                                {item.action}
                              </span>
                            </div>
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="text-[10px] font-mono text-slate-400">
                                {new Date(item.timestamp).toLocaleString("en-GB")}
                              </span>
                              {item.processingDurationSeconds !== undefined && (
                                <span className="text-[10px] text-slate-500 font-mono">
                                  ⏱️ QMS Duration:{" "}
                                  <span className="font-semibold text-slate-700">
                                    {durationText}
                                  </span>
                                </span>
                              )}
                            </div>
                          </div>

                          <p className="text-slate-700 font-medium whitespace-pre-wrap leading-relaxed">
                            {item.text}
                          </p>

                          <div className="mt-2 pt-1 border-t border-dashed border-slate-200 text-[10px] text-slate-500 flex flex-wrap gap-x-3 text-ellipsis overflow-hidden">
                            <p>
                              From:{" "}
                              <span className="font-semibold text-slate-600">
                                {item.fromStep?.replace(/DDD/g, "Divisional Deputy Director")}
                              </span>
                            </p>
                            <p>
                              ➔ Destination:{" "}
                              <span className="font-semibold text-slate-600">
                                {item.toStep?.replace(/DDD/g, "Divisional Deputy Director")}
                              </span>
                            </p>
                            {item.actorRole && (
                              <p>
                                Role:{" "}
                                <span className="font-semibold text-sky-700">{item.actorRole}</span>
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-6">
            {currentStep === "STAFF_TECHNICAL_REVIEW" && (
              <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm relative overflow-hidden">
                <div className="absolute top-0 left-0 right-0 h-1 bg-amber-500" />
                <h3 className="text-xs font-bold mb-2 uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  💾 Team Draft Status
                </h3>
                <p className="text-[11px] text-slate-500 mb-3 leading-normal">
                  Working in a technical trio? Save continuous drafts to share field findings without
                  forwarding ownership custody.
                </p>
                <button
                  type="button"
                  disabled={isSavingDraft}
                  onClick={() => handleSaveDraft(latestSnapshotRef.current)}
                  className="w-full inline-flex justify-center items-center px-3 py-2 bg-amber-50 border border-amber-300 hover:bg-amber-100 disabled:bg-slate-50 text-amber-800 text-xs font-bold rounded-lg transition-all shadow-sm cursor-pointer"
                >
                  {isSavingDraft ? "Saving Draft Matrix..." : "💾 Save Collaborative Draft"}
                </button>
              </div>
            )}

            <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-1 bg-emerald-500" />
              <h3 className="text-sm font-bold mb-4 uppercase tracking-wider text-slate-700">
                ⚡ Desk Operations Control
              </h3>

              {currentStep === "DDD_TECHNICAL_ASSIGNMENT" && (
                <div className="mb-4 animate-fadeIn">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1.5 uppercase tracking-wide">
                    Assign Technical Desk Officer
                  </label>
                  <select
                    value={selectedStaff}
                    onChange={(e) => setSelectedStaff(e.target.value)}
                    className="w-full text-xs bg-white border border-slate-300 rounded-lg p-2.5 font-medium focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 focus:outline-none text-slate-800 cursor-pointer"
                  >
                    <option value="">-- Choose VMD Officer --</option>
                    {staffDirectory
                      .filter((s) => s.division === "VMD")
                      .map((staff) => (
                        <option key={staff.id} value={staff.id}>
                          {staff.name} ({staff.role})
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {currentStep === "DDD_IRSD_INTAKE" && (
                <div className="mb-4 animate-fadeIn">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Assign Vetting Inspector
                    </label>
                    <select
                      value={selectedStaff}
                      onChange={(e) => setSelectedStaff(e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                      disabled={isLoadingStaff}
                    >
                      <option value="">
                        {isLoadingStaff
                          ? "Checking inspector availability..."
                          : "-- Select IRSD Vetting Inspector --"}
                      </option>
                      {staffDirectory
                        .filter((staff) => staff.division === "IRSD")
                        .map((staff) => {
                          const isConflict =
                            staff.availabilityStatus === "WORKED_ON_INSPECTION";
                          const isBusy = staff.availabilityStatus === "ON_ANOTHER_INSPECTION";

                          return (
                            <option
                              key={staff.id}
                              value={staff.id}
                              disabled={isConflict}
                              className={
                                isConflict
                                  ? "text-red-500 bg-red-50"
                                  : isBusy
                                  ? "text-amber-600"
                                  : "text-slate-900"
                              }
                            >
                              {staff.name} — {staff.division}{" "}
                              {staff.isAvailable
                                ? " [Available]"
                                : ` [⚠️ ${staff.statusLabel}]`}
                            </option>
                          );
                        })}
                    </select>
                  </div>
                </div>
              )}

              {currentStep === "STAFF_TECHNICAL_REVIEW" && (
                <div className="mb-4">
                  <button
                    type="button"
                    onClick={handleClientSignDocument}
                    className="w-full inline-flex justify-center items-center px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all text-center cursor-pointer"
                  >
                    ✍️ Toggle My Inspector Signature ({expectedUserRaw})
                  </button>
                </div>
              )}

              {currentStep === "DIRECTOR_FINAL_SIGN_OFF" && (
                <div className="mb-4 p-3 bg-amber-50 rounded-lg border border-amber-200 text-[11px] text-amber-900 leading-relaxed animate-fadeIn">
                  <strong>📋 Adjudication Check:</strong> The checklist snapshot current
                  recommendation reads:{" "}
                  <span className="font-bold underline text-amber-800">
                    {checklistSnapshot?.final_recommendation || "PENDING"}
                  </span>
                  .
                </div>
              )}

              <div className="mb-4">
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5 uppercase tracking-wide">
                  Official Minutes / Directives
                </label>
                <textarea
                  rows={4}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder={
                    currentStep === "DIRECTOR_FINAL_SIGN_OFF"
                      ? "Enter validation clearance minutes for final certified sign-off..."
                      : `Provide dynamic feedback or instructions as ${formatDeskTitle(
                          activeStepWorkflowConfig?.role
                        )}...`
                  }
                  className="w-full text-xs bg-white border border-slate-300 rounded-lg p-2.5 focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 focus:outline-none text-slate-800 placeholder:text-slate-400 font-medium"
                />
              </div>

              <div className="space-y-2">
                {currentStep === "DIRECTOR_FINAL_SIGN_OFF" ? (
                  <>
                    <button
                      type="button"
                      disabled={isSubmitting || !isAuthorizedToForward}
                      onClick={() => {
                        const recommendation =
                          checklistSnapshot?.final_recommendation || "PENDING";
                        const msg =
                          recommendation === "CAPA_PENDING"
                            ? "Confirm sign-off on inspection report and dispatch CAPA Directive to applicant profile?"
                            : "Confirm absolute final certification and release of official GMP Certificate?";
                        if (window.confirm(msg)) handleTransition("FORWARD");
                      }}
                      className={`w-full inline-flex justify-center items-center px-4 py-2.5 text-white text-xs font-bold rounded-lg shadow-sm transition-all text-center border disabled:bg-slate-200 disabled:cursor-not-allowed cursor-pointer ${
                        checklistSnapshot?.final_recommendation === "CAPA_PENDING"
                          ? "bg-amber-600 hover:bg-amber-700 border-amber-700"
                          : "bg-emerald-600 hover:bg-emerald-700 border-emerald-700"
                      }`}
                    >
                      {isSubmitting
                        ? "Processing Action..."
                        : !isAuthorizedToForward
                        ? "🔒 Forwarding Restricted"
                        : checklistSnapshot?.final_recommendation === "CAPA_PENDING"
                        ? "✍️ Approve & Issue CAPA Directive"
                        : "✍ Concur & Grant Final Approval"}
                    </button>

                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Are you sure you want to revert this report to the technical pool desk for revision?"
                          )
                        ) {
                          handleTransition("REWORK");
                        }
                      }}
                      className="w-full inline-flex justify-center items-center px-4 py-2.5 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 text-xs font-bold rounded-lg transition-all text-center cursor-pointer"
                    >
                      ↩️ Return to Previous Desk for Rework
                    </button>
                  </>
                ) : (
                  <>
                    {activeStepWorkflowConfig?.nextStepKey && (
                      <button
                        type="button"
                        disabled={
                          isSubmitting ||
                          !canDispatchForward ||
                          (currentStep === "DDD_TECHNICAL_ASSIGNMENT" && !selectedStaff) ||
                          (currentStep === "DDD_IRSD_INTAKE" && !selectedStaff)
                        }
                        onClick={() => handleTransition("FORWARD")}
                        className="w-full inline-flex justify-center items-center px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-sm transition-all text-center cursor-pointer"
                      >
                        {isSubmitting
                          ? "Routing..."
                          : !isAuthorizedToForward
                          ? "🔒 Incomplete Session Context"
                          : !canDispatchForward
                          ? "🔒 Requires Desk Authority"
                          : currentStep.includes("DDD")
                          ? "✍ Sign Minutes & Forward Desk"
                          : "🚀 Dispatch Dossier Forward"}
                      </button>
                    )}

                    {activeStepWorkflowConfig?.prevStepKey && (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => handleTransition("REWORK")}
                        className="w-full inline-flex justify-center items-center px-4 py-2.5 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 disabled:bg-slate-100 disabled:text-slate-400 text-xs font-bold rounded-lg transition-all text-center cursor-pointer"
                      >
                        ↩️ Return to Previous Desk for Rework
                      </button>
                    )}
                  </>
                )}
              </div>

              {[
                "DDD_TECHNICAL_REVIEW",
                "DDD_IRSD_INTAKE",
                "IRSD_STAFF_VETTING",
                "DDD_IRSD_REVIEW",
                "DIRECTOR_FINAL_SIGN_OFF",
              ].includes(currentStep) && (
                <div className="mt-4 pt-4 border-t border-slate-200">
                  <label className="block text-[11px] font-bold text-rose-800 mb-1.5 uppercase tracking-wide">
                    🚨 Direct Rework Assignment
                  </label>
                  <p className="text-[10px] text-slate-500 mb-2 leading-tight">
                    Bypass intermediate steps and return this report directly to the field inspection
                    team for corrections.
                  </p>

                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      if (!remarks.trim()) {
                        alert(
                          "Please provide official minutes/reasons for returning the report."
                        );
                        return;
                      }
                      if (
                        window.confirm(
                          "Return dossier directly to the technical field inspection team (Team Leader & Co-Inspectors)?"
                        )
                      ) {
                        handleTransition("TARGETED_REWORK", "STAFF_TECHNICAL_REVIEW");
                      }
                    }}
                    className="w-full inline-flex justify-center items-center px-4 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 text-white text-xs font-bold rounded-lg shadow-sm transition-all text-center cursor-pointer"
                  >
                    ↩️ Return to Previous Desk for Rework
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}