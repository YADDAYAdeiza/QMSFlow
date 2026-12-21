"use client";
// @/components/LocalInspectionReports/InspectionChecklistForm.tsx

import { useState, useEffect, useRef } from "react";
import { buildCompanyFilePath, uploadDossierFile } from "@/lib/utils/supabaseUpload";

export type QualitySystemKey =
  | "pqs"
  | "personnel"
  | "premises_equipment"
  | "qualification_validation"
  | "material_management"
  | "laboratory_control";

export type RootCauseCategory =
  | "SOP_Deficit"
  | "Training_Failure"
  | "Equipment_Breakdown"
  | "Design_Flaw"
  | "Human_Error"
  | "Vendor_Issue"
  | "Other";

export interface Observation {
  id: string;
  severity: "critical" | "major" | "other";
  system_category: QualitySystemKey | string;
  text: string;
  root_cause_category?: RootCauseCategory | string;
  pics_reference?: string;
  nafdac_gmp_2021_reference?: string;
  nafdac_cgmp_reg_2021_reference?: string;
}

export interface PersonnelMetEntry {
  id: string;
  sn: number;
  name: string;
  designation: string;
  qualification_year_institution: string;
  years_of_experience: string;
  contact_phone: string;
  contact_email: string;
}

export const TYPICAL_DESIGNATIONS: string[] = [
  "Managing Director / CEO",
  "General Manager",
  "Factory Manager / Plant Manager",
  "Superintendent Pharmacist",
  "Head of Quality Assurance (QAM)",
  "Quality  Assurance Manager (QAM)",
  "Quality Assurance Officer / Executive",
  "Head of Quality Control (QCM)",
  "Quality Control Manager (QCM)",
  "Quality Control Analyst / Microbiologist",
  "Head of Production / Production Manager",
  "Production Pharmacist / Supervisor",
  "Head of Engineering & Maintenance",
  "HVAC / Utilities Engineer",
  "Validation Manager / Officer",
  "Regulatory Affairs Manager / Officer",
  "Pharmacovigilance / Drug Safety Officer",
  "Warehouse / Supply Chain Manager",
  "Storekeeper / Materials Officer",
  "Research & Development (R&D) Manager",
  "Human Resources / Admin Manager",
  "EHS / Safety Officer",
  "Other (Specify)",
];

const QUALITY_SYSTEM_DOMAINS = [
  "General Quality System",
  "Premises & Equipment",
  "Personnel & Training",
  "Pharmaceutical Quality System (PQS)",
  "Material Management",
  "Laboratory Controls",
];

const ROOT_CAUSE_OPTIONS = [
  "SOP Deficit",
  "Training Failure",
  "Equipment Breakdown",
  "Design Flaw",
  "Human Error",
  "Vendor Issue",
  "Other",
];

const SEVERITY_RANK: Record<"critical" | "major" | "other", number> = {
  critical: 0,
  major: 1,
  other: 2,
};

export interface ChecklistData {
  report_doc_number: string;
  inspection_dates: string;
  type_of_inspection: string;
  application_type?: string;
  inspected_site_name: string;
  notificationEmail?: string;
  site_contact_details: { phone: string; email: string; website: string };
  latitude?: number | string | null;
  longitude?: number | string | null;
  activities_carried_out: string[];
  vicinity_assessment: string;
  lead_inspector: string;
  co_inspectors: string[];
  trainees: string[];
  signed_inspectors?: string[];
  historical_baseline: {
    prev_date_type: string;
    prev_team: string;
    past_capa_status: string;
    major_changes: string;
  };
  personnel_met: PersonnelMetEntry[];
  attendance_sheet_url?: string;
  attendance_sheet_filename?: string;
  pqs_score: number;
  pqs_notes: string;
  personnel_score: number;
  personnel_notes: string;
  premises_equipment_score: number;
  premises_equipment_notes: string;
  qualification_validation_score: number;
  qualification_validation_notes: string;
  material_management_score: number;
  material_management_notes: string;
  laboratory_control_score: number;
  laboratory_control_notes: string;
  critical_count: number;
  major_count: number;
  other_count: number;
  observations: Observation[];
  final_recommendation: string;
  capa_first_submitted_at?: string;
  capa_approved_at?: string;
  rework_cycle_count?: number;
}

interface ChecklistFormProps {
  initialData?: (Partial<ChecklistData> & Record<string, any>) | null;
  companyId?: string;
  applicationId?: string;
  companyName?: string;
  scheduledDate?: string;
  applicationType?: string;
  leadInspectorName?: string;
  coInspectors?: string[] | string;
  traineeInspectors?: string[] | string;
  currentInspector?: string;
  onSave?: (data: ChecklistData) => void | Promise<void>;
  onSaveDraft?: (data: ChecklistData) => void | Promise<void>;
  onChange?: (data: ChecklistData) => void;
  isReadOnly?: boolean;
}

interface QualitySystemConfig {
  key: QualitySystemKey;
  label: string;
  scoreKey: keyof ChecklistData & string;
  notesKey: keyof ChecklistData & string;
  placeholder: string;
}

interface EditableObservationDraft {
  id: string;
  severity: "critical" | "major" | "other";
  system_category: string;
  root_cause_category: string;
  text: string;
  pics_reference: string;
  nafdac_gmp_2021_reference: string;
  nafdac_cgmp_reg_2021_reference: string;
}

const Spinner = () => (
  <svg
    className="animate-spin h-3.5 w-3.5 text-current"
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
  >
    <circle
      className="opacity-25"
      cx="12"
      cy="12"
      r="10"
      stroke="currentColor"
      strokeWidth="4"
    ></circle>
    <path
      className="opacity-75"
      fill="currentColor"
      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
    ></path>
  </svg>
);

const resolveInitialEmail = (data?: Record<string, any> | null) => {
  return (
    data?.notificationEmail || data?.site_contact_details?.email || data?.applicant_email || ""
  );
};

const resolveInitialInspector = (
  data?: Record<string, any> | null,
  fallbackInspector?: string
) => {
  return (
    data?.lead_inspector ||
    data?.leadInspector ||
    data?.inspector_name ||
    fallbackInspector ||
    ""
  );
};

const parseInspectorList = (val: any): string[] => {
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  if (typeof val === "string" && val.trim()) {
    return val
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
};

const normalizeSeverity = (val: any): "critical" | "major" | "other" => {
  const s = String(val || "other").toLowerCase();
  if (s === "critical") return "critical";
  if (s === "major") return "major";
  return "other";
};

const sortObservationsBySeverity = (obsList: Observation[]): Observation[] => {
  return obsList
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const rankDiff =
        SEVERITY_RANK[normalizeSeverity(a.item.severity)] -
        SEVERITY_RANK[normalizeSeverity(b.item.severity)];
      return rankDiff !== 0 ? rankDiff : a.index - b.index;
    })
    .map(({ item }) => item);
};

const computeSeverityCounts = (obsList: Observation[]) => ({
  critical_count: obsList.filter((o) => normalizeSeverity(o.severity) === "critical").length,
  major_count: obsList.filter((o) => normalizeSeverity(o.severity) === "major").length,
  other_count: obsList.filter((o) => normalizeSeverity(o.severity) === "other").length,
});

const normalizePersonnelMet = (arr: any[]): PersonnelMetEntry[] => {
  if (!Array.isArray(arr)) return [];
  return arr.map((item, index) => ({
    id: item?.id ? String(item.id) : `person-${index}`,
    sn: index + 1,
    name: item?.name || "",
    designation: item?.designation || "Factory Manager / Plant Manager",
    qualification_year_institution:
      item?.qualification_year_institution || item?.qualification || "",
    years_of_experience: item?.years_of_experience || item?.experience || "",
    contact_phone: item?.contact_phone || item?.phone || "",
    contact_email: item?.contact_email || item?.email || "",
  }));
};

const normalizeObservations = (obsArray: any[]): Observation[] => {
  if (!Array.isArray(obsArray)) return [];
  return obsArray.map((item, index) => ({
    id: item?.id ? String(item.id) : `obs-${index}`,
    severity: normalizeSeverity(item?.severity),
    system_category:
      item?.system_category || item?.quality_system || item?.qualitySystem || "pqs",
    text: item?.text || item?.observation_text || "",
    root_cause_category: item?.root_cause_category || item?.rootCauseCategory || "",
    pics_reference: item?.pics_reference || item?.picsReference || item?.reference || "",
    nafdac_gmp_2021_reference:
      item?.nafdac_gmp_2021_reference || item?.nafdacGmp2021Reference || "",
    nafdac_cgmp_reg_2021_reference:
      item?.nafdac_cgmp_reg_2021_reference || item?.nafdacCgmpReg2021Reference || "",
  }));
};

const buildFormDataFromProps = (
  initialData: (Partial<ChecklistData> & Record<string, any>) | null | undefined,
  companyName?: string,
  scheduledDate?: string,
  applicationType = "",
  leadInspectorName?: string,
  coInspectors?: string[] | string,
  traineeInspectors?: string[] | string
): ChecklistData => {
  const resolvedEmail = resolveInitialEmail(initialData);
  const initialCoList = parseInspectorList(
    initialData?.co_inspectors || initialData?.coInspectors
  );
  const initialTraineeList = parseInspectorList(
    initialData?.trainee_inspectors ?? initialData?.trainees ?? initialData?.traineeInspectors
  );
  const resolvedAppType = applicationType || initialData?.application_type || "";

  return {
    report_doc_number: initialData?.report_doc_number || "OKL-LA-PRI-01-2026",
    inspection_dates: initialData?.inspection_dates || scheduledDate || "",
    type_of_inspection: initialData?.inspectionTypeMeta || "PRI",
    application_type: resolvedAppType,
    inspected_site_name:
      initialData?.inspected_site_name ||
      companyName ||
      initialData?.company_name ||
      "Orange Kalbe Limited",
    notificationEmail: resolvedEmail,
    site_contact_details: {
      phone: initialData?.site_contact_details?.phone || initialData?.phone || "",
      email: resolvedEmail,
      website: initialData?.site_contact_details?.website || initialData?.website || "",
    },
    latitude: initialData?.latitude ?? initialData?.facility?.latitude ?? "",
    longitude: initialData?.longitude ?? initialData?.facility?.longitude ?? "",
    activities_carried_out: Array.isArray(initialData?.activities_carried_out)
      ? initialData.activities_carried_out
      : [],
    vicinity_assessment: initialData?.vicinity_assessment || "",
    lead_inspector: resolveInitialInspector(initialData, leadInspectorName),
    co_inspectors: initialCoList.length > 0 ? initialCoList : parseInspectorList(coInspectors),
    trainees:
      initialTraineeList.length > 0 ? initialTraineeList : parseInspectorList(traineeInspectors),
    signed_inspectors: Array.isArray(initialData?.signed_inspectors)
      ? initialData.signed_inspectors
      : [],
    historical_baseline: initialData?.historical_baseline || {
      prev_date_type: "",
      prev_team: "",
      past_capa_status: "",
      major_changes: "",
    },
    personnel_met: normalizePersonnelMet(initialData?.personnel_met || []),
    attendance_sheet_url: initialData?.attendance_sheet_url || "",
    attendance_sheet_filename: initialData?.attendance_sheet_filename || "",
    pqs_score: initialData?.pqs_score ?? 100,
    pqs_notes: initialData?.pqs_notes || "",
    personnel_score: initialData?.personnel_score ?? 100,
    personnel_notes: initialData?.personnel_notes || "",
    premises_equipment_score: initialData?.premises_equipment_score ?? 100,
    premises_equipment_notes: initialData?.premises_equipment_notes || "",
    qualification_validation_score: initialData?.qualification_validation_score ?? 100,
    qualification_validation_notes: initialData?.qualification_validation_notes || "",
    material_management_score: initialData?.material_management_score ?? 100,
    material_management_notes: initialData?.material_management_notes || "",
    laboratory_control_score: initialData?.laboratory_control_score ?? 100,
    laboratory_control_notes: initialData?.laboratory_control_notes || "",
    critical_count: initialData?.critical_count ?? 0,
    major_count: initialData?.major_count ?? 0,
    other_count: initialData?.other_count ?? 0,
    observations: normalizeObservations(initialData?.observations),
    final_recommendation: initialData?.final_recommendation || "PENDING",
    capa_first_submitted_at: initialData?.capa_first_submitted_at || "",
    capa_approved_at: initialData?.capa_approved_at || "",
    rework_cycle_count: initialData?.rework_cycle_count ?? 0,
  };
};

export default function InspectionChecklistForm({
  initialData,
  companyId,
  applicationId,
  companyName,
  scheduledDate,
  applicationType = "",
  leadInspectorName,
  coInspectors,
  traineeInspectors,
  onSave,
  onSaveDraft,
  onChange,
  isReadOnly = false,
}: ChecklistFormProps) {
  const [activeTab, setActiveTab] = useState<1 | 2 | 3 | 4>(1);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isCompiling, setIsCompiling] = useState(false);
  const [isAiEnhancing, setIsAiEnhancing] = useState(false);
  const [isGeolocating, setIsGeolocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const [isUploadingAttendance, setIsUploadingAttendance] = useState(false);
  const [attendanceUploadError, setAttendanceUploadError] = useState<string | null>(null);
  const attendanceFileInputRef = useRef<HTMLInputElement | null>(null);

  const [newPersonName, setNewPersonName] = useState("");
  const [newPersonDesignation, setNewPersonDesignation] = useState("Factory Manager / Plant Manager");
  const [newPersonCustomDesignation, setNewPersonCustomDesignation] = useState("");
  const [newPersonQual, setNewPersonQual] = useState("");
  const [newPersonExp, setNewPersonExp] = useState("");
  const [newPersonPhone, setNewPersonPhone] = useState("");
  const [newPersonEmail, setNewPersonEmail] = useState("");

  const [newObsSystem, setNewObsSystem] = useState<string>("General Quality System");
  const [newObsSeverity, setNewObsSeverity] = useState<"CRITICAL" | "MAJOR" | "OTHER">("MAJOR");
  const [newObsRootCause, setNewObsRootCause] = useState<string>("SOP Deficit");
  const [newObsText, setNewObsText] = useState<string>("");

  const [editingObsId, setEditingObsId] = useState<string | null>(null);
  const [editObsDraft, setEditObsDraft] = useState<EditableObservationDraft | null>(null);
  const [groupOnSave, setGroupOnSave] = useState<boolean>(true);

  const initialPropsSig = JSON.stringify({
    initialData: initialData ?? null,
    companyName: companyName ?? "",
    scheduledDate: scheduledDate ?? "",
    applicationType: applicationType ?? "",
    leadInspectorName: leadInspectorName ?? "",
    coInspectors: coInspectors ?? "",
    traineeInspectors: traineeInspectors ?? "",
  });

  const [formData, setFormData] = useState<ChecklistData>(() =>
    buildFormDataFromProps(
      initialData,
      companyName,
      scheduledDate,
      applicationType,
      leadInspectorName,
      coInspectors,
      traineeInspectors
    )
  );

  const lastAppliedPropsSigRef = useRef<string>(initialPropsSig);
  const lastEmittedFormSigRef = useRef<string>(JSON.stringify(formData));
  const skipNextOnChangeRef = useRef<boolean>(false);

  useEffect(() => {
    if (initialPropsSig === lastAppliedPropsSigRef.current) {
      return;
    }
    lastAppliedPropsSigRef.current = initialPropsSig;

    const nextBuilt = buildFormDataFromProps(
      initialData,
      companyName,
      scheduledDate,
      applicationType,
      leadInspectorName,
      coInspectors,
      traineeInspectors
    );

    const nextSerialized = JSON.stringify(nextBuilt);
    if (nextSerialized !== lastEmittedFormSigRef.current) {
      lastEmittedFormSigRef.current = nextSerialized;
      skipNextOnChangeRef.current = true;
      setFormData(nextBuilt);
      setEditingObsId(null);
      setEditObsDraft(null);
    }
  }, [
    initialPropsSig,
    initialData,
    companyName,
    scheduledDate,
    applicationType,
    leadInspectorName,
    coInspectors,
    traineeInspectors,
  ]);

  useEffect(() => {
    if (skipNextOnChangeRef.current) {
      skipNextOnChangeRef.current = false;
      return;
    }
    const serialized = JSON.stringify(formData);
    if (serialized !== lastEmittedFormSigRef.current) {
      lastEmittedFormSigRef.current = serialized;
      onChange?.(formData);
    }
  }, [formData, onChange]);

  const handleAttendanceFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || isReadOnly) return;

    setAttendanceUploadError(null);
    setIsUploadingAttendance(true);

    try {
      const ext = file.name.split(".").pop() || "pdf";
      const safeDoc = (formData.report_doc_number || applicationId || "GMP").replace(
        /[^a-zA-Z0-9_-]/g,
        "_"
      );
      const targetFileName = `Attendance_Sheet_${safeDoc}_${Date.now()}.${ext}`;

      const storagePath = buildCompanyFilePath(
        companyId,
        "04_Correspondence",
        targetFileName,
        applicationId,
        companyName || formData.inspected_site_name
      );

      const publicUrl = await uploadDossierFile(file, storagePath);

      setFormData((prev) => ({
        ...prev,
        attendance_sheet_url: publicUrl,
        attendance_sheet_filename: file.name,
      }));
    } catch (err: any) {
      setAttendanceUploadError(err?.message || "Failed to upload scanned attendance sheet.");
    } finally {
      setIsUploadingAttendance(false);
      if (attendanceFileInputRef.current) {
        attendanceFileInputRef.current.value = "";
      }
    }
  };

  const handleRemoveAttendanceEvidence = () => {
    if (isReadOnly) return;
    setFormData((prev) => ({
      ...prev,
      attendance_sheet_url: "",
      attendance_sheet_filename: "",
    }));
  };

  const addPersonnelMet = () => {
    if (isReadOnly || !newPersonName.trim()) return;
    const resolvedDesignation =
      newPersonDesignation === "Other (Specify)"
        ? newPersonCustomDesignation.trim() || "Other"
        : newPersonDesignation;

    setFormData((prev) => {
      const nextList: PersonnelMetEntry[] = [
        ...prev.personnel_met,
        {
          id: `person-${prev.personnel_met.length}-${Date.now()}`,
          sn: prev.personnel_met.length + 1,
          name: newPersonName.trim(),
          designation: resolvedDesignation,
          qualification_year_institution: newPersonQual.trim(),
          years_of_experience: newPersonExp.trim(),
          contact_phone: newPersonPhone.trim(),
          contact_email: newPersonEmail.trim(),
        },
      ];
      return { ...prev, personnel_met: nextList };
    });

    setNewPersonName("");
    setNewPersonCustomDesignation("");
    setNewPersonQual("");
    setNewPersonExp("");
    setNewPersonPhone("");
    setNewPersonEmail("");
  };

  const updatePersonnelMetField = (
    id: string,
    field: keyof Omit<PersonnelMetEntry, "id" | "sn">,
    value: string
  ) => {
    if (isReadOnly) return;
    setFormData((prev) => ({
      ...prev,
      personnel_met: prev.personnel_met.map((person) =>
        person.id === id ? { ...person, [field]: value } : person
      ),
    }));
  };

  const removePersonnelMet = (id: string) => {
    if (isReadOnly) return;
    setFormData((prev) => ({
      ...prev,
      personnel_met: prev.personnel_met
        .filter((person) => person.id !== id)
        .map((person, index) => ({ ...person, sn: index + 1 })),
    }));
  };

  const handleInspectorChange = (
    type: "co_inspectors" | "trainees",
    index: number,
    value: string
  ) => {
    if (isReadOnly) return;
    setFormData((prev) => {
      const updated = [...(prev[type] || [])];
      updated[index] = value;
      return { ...prev, [type]: updated };
    });
  };

  const addInspectorField = (type: "co_inspectors" | "trainees") => {
    if (isReadOnly) return;
    setFormData((prev) => ({
      ...prev,
      [type]: [...(prev[type] || []), ""],
    }));
  };

  const removeInspectorField = (type: "co_inspectors" | "trainees", index: number) => {
    if (isReadOnly) return;
    setFormData((prev) => ({
      ...prev,
      [type]: (prev[type] || []).filter((_, i) => i !== index),
    }));
  };

  const handleGeolocate = () => {
    if (isReadOnly) return;
    setGeoError(null);

    if (!navigator.geolocation) {
      setGeoError("Geolocation is not supported by your browser.");
      return;
    }

    setIsGeolocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setFormData((prev) => ({
          ...prev,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }));
        setIsGeolocating(false);
      },
      (error) => {
        setIsGeolocating(false);
        switch (error.code) {
          case error.PERMISSION_DENIED:
            setGeoError("Location permission denied by user.");
            break;
          case error.POSITION_UNAVAILABLE:
            setGeoError("Location information is unavailable.");
            break;
          case error.TIMEOUT:
            setGeoError("Location request timed out.");
            break;
          default:
            setGeoError("An unknown error occurred while fetching location.");
            break;
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const toggleActivity = (activity: string) => {
    if (isReadOnly) return;
    setFormData((prev) => {
      const current = prev.activities_carried_out;
      return {
        ...prev,
        activities_carried_out: current.includes(activity)
          ? current.filter((a) => a !== activity)
          : [...current, activity],
      };
    });
  };

  const addObservation = () => {
    if (!newObsText.trim()) return;

    const uniqueId = `obs-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const severityLower = normalizeSeverity(newObsSeverity);

    const newObs = {
      id: uniqueId,
      severity: severityLower,
      system_category: newObsSystem,
      quality_system: newObsSystem,
      qualitySystem: newObsSystem,
      text: newObsText.trim(),
      observation_text: newObsText.trim(),
      root_cause_category: newObsRootCause || "Uncategorized",
      rootCauseCategory: newObsRootCause || "Uncategorized",
    } as unknown as Observation;

    setFormData((prev) => {
      const rawNext = [...prev.observations, newObs];
      const nextObs = groupOnSave ? sortObservationsBySeverity(rawNext) : rawNext;
      return {
        ...prev,
        observations: nextObs,
        ...computeSeverityCounts(nextObs),
      };
    });

    setNewObsText("");
    setNewObsRootCause("SOP Deficit");
  };

  const startEditingObservation = (obs: any) => {
    if (isReadOnly) return;
    setEditingObsId(obs.id);
    setEditObsDraft({
      id: obs.id,
      severity: normalizeSeverity(obs.severity),
      system_category:
        obs.quality_system ||
        obs.qualitySystem ||
        obs.system_category ||
        "General Quality System",
      root_cause_category:
        obs.root_cause_category || obs.rootCauseCategory || "SOP Deficit",
      text: obs.text || obs.observation_text || "",
      pics_reference: obs.pics_reference || obs.picsReference || obs.reference || "",
      nafdac_gmp_2021_reference:
        obs.nafdac_gmp_2021_reference || obs.nafdacGmp2021Reference || "",
      nafdac_cgmp_reg_2021_reference:
        obs.nafdac_cgmp_reg_2021_reference || obs.nafdacCgmpReg2021Reference || "",
    });
  };

  const cancelEditingObservation = () => {
    setEditingObsId(null);
    setEditObsDraft(null);
  };

  const saveEditedObservation = () => {
    if (isReadOnly || !editingObsId || !editObsDraft) return;
    const trimmedText = editObsDraft.text.trim();
    if (!trimmedText) return;

    setFormData((prev) => {
      const updated = prev.observations.map((item: any) => {
        if (item.id !== editingObsId) return item;
        return {
          ...item,
          severity: editObsDraft.severity,
          system_category: editObsDraft.system_category,
          quality_system: editObsDraft.system_category,
          qualitySystem: editObsDraft.system_category,
          root_cause_category: editObsDraft.root_cause_category,
          rootCauseCategory: editObsDraft.root_cause_category,
          text: trimmedText,
          observation_text: trimmedText,
          pics_reference: editObsDraft.pics_reference.trim(),
          nafdac_gmp_2021_reference: editObsDraft.nafdac_gmp_2021_reference.trim(),
          nafdac_cgmp_reg_2021_reference: editObsDraft.nafdac_cgmp_reg_2021_reference.trim(),
        };
      });

      const nextObs = groupOnSave ? sortObservationsBySeverity(updated) : updated;
      return {
        ...prev,
        observations: nextObs,
        ...computeSeverityCounts(nextObs),
      };
    });

    setEditingObsId(null);
    setEditObsDraft(null);
  };

  const moveObservation = (index: number, direction: "up" | "down") => {
    if (isReadOnly) return;
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= formData.observations.length) return;

    setGroupOnSave(false);
    setFormData((prev) => {
      const nextObs = [...prev.observations];
      const [moved] = nextObs.splice(index, 1);
      nextObs.splice(targetIndex, 0, moved);
      return {
        ...prev,
        observations: nextObs,
      };
    });
  };

  const handleGroupObservationsNow = () => {
    if (isReadOnly) return;
    setGroupOnSave(true);
    setFormData((prev) => {
      const nextObs = sortObservationsBySeverity(prev.observations);
      return {
        ...prev,
        observations: nextObs,
        ...computeSeverityCounts(nextObs),
      };
    });
  };

  const removeObservation = (id: string, _severity: "critical" | "major" | "other") => {
    if (isReadOnly) return;
    if (editingObsId === id) {
      setEditingObsId(null);
      setEditObsDraft(null);
    }
    setFormData((prev) => {
      const nextObs = prev.observations.filter((o) => o.id !== id);
      return {
        ...prev,
        observations: nextObs,
        ...computeSeverityCounts(nextObs),
      };
    });
  };

  const buildPayloadForSave = (source: ChecklistData): ChecklistData => {
    const nextObs = groupOnSave
      ? sortObservationsBySeverity(source.observations)
      : source.observations;
    return {
      ...source,
      observations: nextObs,
      ...computeSeverityCounts(nextObs),
    };
  };

  const handleAiEnhance = async () => {
    if (isReadOnly || isAiEnhancing || isCompiling) return;
    setIsAiEnhancing(true);
    try {
      const res = await fetch("/api/LocalInspectionReports/ai-synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      const data = await res.json();
      if (data.success && data.enhancedFields) {
        const normalizedAiObs = Array.isArray(data.enhancedFields.observations)
          ? normalizeObservations(data.enhancedFields.observations)
          : undefined;

        setFormData((prev) => {
          const rawObs = normalizedAiObs ?? prev.observations;
          const nextObservations = groupOnSave ? sortObservationsBySeverity(rawObs) : rawObs;
          return {
            ...prev,
            ...data.enhancedFields,
            personnel_met: prev.personnel_met,
            attendance_sheet_url: prev.attendance_sheet_url,
            attendance_sheet_filename: prev.attendance_sheet_filename,
            signed_inspectors: prev.signed_inspectors,
            observations: nextObservations,
            ...computeSeverityCounts(nextObservations),
          };
        });
        setEditingObsId(null);
        setEditObsDraft(null);
        alert(
          "AI successfully fleshed out and professionalized the report notes with PIC/S & NAFDAC references! You can now review and make any final edits."
        );
      } else {
        throw new Error(data.error || "Synthesis failed.");
      }
    } catch (err: any) {
      alert(`AI Enhancement Error: ${err.message}`);
    } finally {
      setIsAiEnhancing(false);
    }
  };

  const handleDraftSubmit = async () => {
    if (!onSaveDraft || isSavingDraft || isCompiling) return;
    const payload = buildPayloadForSave(formData);
    setFormData(payload);
    try {
      setIsSavingDraft(true);
      await onSaveDraft(payload);
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleFinalSubmit = async () => {
    if (!onSave || isCompiling || isSavingDraft) return;
    const payload = buildPayloadForSave(formData);
    setFormData(payload);
    try {
      setIsCompiling(true);
      await onSave(payload);
    } finally {
      setIsCompiling(false);
    }
  };

  const qualitySystemsConfigs: QualitySystemConfig[] = [
    {
      key: "pqs",
      label: "System 1: Pharmaceutical Quality System (PQS)",
      scoreKey: "pqs_score",
      notesKey: "pqs_notes",
      placeholder: "Sighted Site Master File Ref...",
    },
    {
      key: "personnel",
      label: "System 2: Personnel & Training Protocols",
      scoreKey: "personnel_score",
      notesKey: "personnel_notes",
      placeholder: "Key staff qualifications...",
    },
    {
      key: "premises_equipment",
      label: "System 3: Premises and Process Equipment",
      scoreKey: "premises_equipment_score",
      notesKey: "premises_equipment_notes",
      placeholder: "Zoning & layout check...",
    },
    {
      key: "qualification_validation",
      label: "System 4: Qualification and Validation",
      scoreKey: "qualification_validation_score",
      notesKey: "qualification_validation_notes",
      placeholder: "Validation Master Plan status...",
    },
    {
      key: "material_management",
      label: "System 5: Material Management & Storage",
      scoreKey: "material_management_score",
      notesKey: "material_management_notes",
      placeholder: "Vendor audits checklist...",
    },
    {
      key: "laboratory_control",
      label: "System 6: Laboratory Control (QC Operations)",
      scoreKey: "laboratory_control_score",
      notesKey: "laboratory_control_notes",
      placeholder: "Operations independence...",
    },
  ];

  const displayedAppType = formData.application_type || applicationType || "—";

  return (
    <div className="bg-slate-900 border border-slate-700/60 rounded-xl p-6 shadow-2xl space-y-6">
      <div className="flex flex-wrap border-b border-slate-700">
        <button
          type="button"
          onClick={() => setActiveTab(1)}
          className={`py-2 px-4 text-xs font-semibold uppercase tracking-wider transition border-b-2 ${
            activeTab === 1
              ? "border-blue-500 text-blue-400 bg-blue-950/20"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          1. Site Identification & Baseline
        </button>
        <button
          type="button"
          onClick={() => setActiveTab(2)}
          className={`py-2 px-4 text-xs font-semibold uppercase tracking-wider transition border-b-2 flex items-center gap-1.5 ${
            activeTab === 2
              ? "border-blue-500 text-blue-400 bg-blue-950/20"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <span>2. Attendance</span>
          <span className="bg-slate-800 text-slate-300 text-[10px] px-1.5 py-0.2 rounded-full border border-slate-700">
            {formData.personnel_met.length}
          </span>
          {formData.attendance_sheet_url && (
            <span className="bg-emerald-950 text-emerald-400 border border-emerald-500/40 text-[9px] px-1.5 py-0.2 rounded-full font-bold">
              📎 Scan Attached
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab(3)}
          className={`py-2 px-4 text-xs font-semibold uppercase tracking-wider transition border-b-2 ${
            activeTab === 3
              ? "border-blue-500 text-blue-400 bg-blue-950/20"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          3. The 6 Quality Systems
        </button>
        <button
          type="button"
          onClick={() => setActiveTab(4)}
          className={`py-2 px-4 text-xs font-semibold uppercase tracking-wider transition border-b-2 ${
            activeTab === 4
              ? "border-blue-500 text-blue-400 bg-blue-950/20"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          4. Synthesis & Recommendations
        </button>
      </div>

      {activeTab === 1 && (
        <div className="space-y-6 animate-fadeIn">
          <div className="bg-slate-800/40 border border-slate-700/60 p-4 rounded-lg space-y-4">
            <h3 className="text-xs font-semibold text-blue-400 uppercase tracking-wider">
              1.1 Primary Audit Metadata & Team Details
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1 font-medium">
                  Report Doc Number
                </label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  value={formData.report_doc_number}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, report_doc_number: e.target.value }))
                  }
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-50 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Inspected Site Name
                </label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  value={formData.inspected_site_name}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, inspected_site_name: e.target.value }))
                  }
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1 font-medium">
                  Application Type
                </label>
                <input
                  type="text"
                  readOnly
                  value={displayedAppType}
                  className="w-full bg-slate-950/90 border border-slate-700/90 rounded-md px-3 py-2 text-xs text-emerald-300 font-semibold cursor-default"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1 font-medium">
                  Inspection Dates
                </label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  placeholder="e.g. Oct 12 - Oct 14, 2026"
                  value={formData.inspection_dates}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, inspection_dates: e.target.value }))
                  }
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-50"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-700/50">
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold text-slate-300">
                  Site GPS Coordinates (Latitude & Longitude)
                </label>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={handleGeolocate}
                    disabled={isGeolocating}
                    className="flex items-center gap-1.5 bg-blue-600/20 text-blue-400 border border-blue-500/30 hover:bg-blue-600/30 text-[11px] font-medium px-2.5 py-1 rounded transition disabled:opacity-50"
                  >
                    {isGeolocating ? <Spinner /> : "📍 Fetch GPS Location"}
                  </button>
                )}
              </div>

              {geoError && (
                <p className="text-[11px] text-rose-400 mb-2 font-mono">⚠️ {geoError}</p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Latitude</label>
                  <input
                    type="number"
                    step="any"
                    disabled={isReadOnly}
                    value={formData.latitude ?? ""}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        latitude: e.target.value ? parseFloat(e.target.value) : null,
                      }))
                    }
                    placeholder="e.g. 8.950700"
                    className="w-full bg-slate-900 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500 disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Longitude</label>
                  <input
                    type="number"
                    step="any"
                    disabled={isReadOnly}
                    value={formData.longitude ?? ""}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        longitude: e.target.value ? parseFloat(e.target.value) : null,
                      }))
                    }
                    placeholder="e.g. 7.076800"
                    className="w-full bg-slate-900 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500 disabled:opacity-50"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-700/50">
              <label className="block text-xs text-slate-400 mb-1 font-medium">
                Lead Inspector
              </label>
              <input
                type="text"
                disabled={isReadOnly}
                value={formData.lead_inspector}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, lead_inspector: e.target.value }))
                }
                className="w-full bg-slate-900 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-50"
              />
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-700/50">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-300">
                  Co-Inspectors ({formData.co_inspectors?.length || 0})
                </label>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => addInspectorField("co_inspectors")}
                    className="text-[11px] bg-slate-800 hover:bg-slate-700 border border-slate-600 text-blue-400 px-2 py-0.5 rounded transition"
                  >
                    + Add Co-Inspector
                  </button>
                )}
              </div>

              {formData.co_inspectors?.length === 0 ? (
                <p className="text-[11px] text-slate-500 italic">No co-inspectors assigned.</p>
              ) : (
                <div className="space-y-2">
                  {formData.co_inspectors.map((inspector, index) => (
                    <div key={`co-inspector-${index}`} className="flex items-center gap-2">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        placeholder={`Co-Inspector #${index + 1} Name`}
                        value={inspector}
                        onChange={(e) =>
                          handleInspectorChange("co_inspectors", index, e.target.value)
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-50"
                      />
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => removeInspectorField("co_inspectors", index)}
                          className="text-rose-400 hover:text-rose-300 text-xs px-2 py-1 font-bold"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-700/50">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-300">
                  Trainees / Observers ({formData.trainees?.length || 0})
                </label>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => addInspectorField("trainees")}
                    className="text-[11px] bg-slate-800 hover:bg-slate-700 border border-slate-600 text-blue-400 px-2 py-0.5 rounded transition"
                  >
                    + Add Trainee
                  </button>
                )}
              </div>

              {formData.trainees?.length === 0 ? (
                <p className="text-[11px] text-slate-500 italic">No trainees attached.</p>
              ) : (
                <div className="space-y-2">
                  {formData.trainees.map((trainee, index) => (
                    <div key={`trainee-${index}`} className="flex items-center gap-2">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        placeholder={`Trainee #${index + 1} Name`}
                        value={trainee}
                        onChange={(e) => handleInspectorChange("trainees", index, e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-50"
                      />
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => removeInspectorField("trainees", index)}
                          className="text-rose-400 hover:text-rose-300 text-xs px-2 py-1 font-bold"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-slate-800/40 border border-slate-700/60 p-4 rounded-lg space-y-4">
            <h3 className="text-xs font-semibold text-blue-400 uppercase tracking-wider">
              1.2 Scope & Historical Baseline
            </h3>

            <div>
              <label className="block text-xs text-slate-400 mb-2 font-medium">
                Activities Evaluated
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  "Active Ingredient",
                  "Finished Product",
                  "Intermediate or bulk",
                  "Packaging",
                  "Importing",
                  "Laboratory Testing",
                  "Batch Control",
                  "Batch release",
                ].map((act) => {
                  const active = formData.activities_carried_out.includes(act);
                  return (
                    <label
                      key={act}
                      className={`flex items-center gap-2 text-xs px-3 py-1.5 rounded-md border font-medium transition cursor-pointer select-none ${
                        active
                          ? "bg-blue-600/30 border-blue-500 text-blue-300"
                          : "bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500"
                      } ${isReadOnly ? "cursor-not-allowed opacity-60" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        disabled={isReadOnly}
                        onChange={() => toggleActivity(act)}
                        className="rounded border-slate-700 bg-slate-800 text-blue-500 focus:ring-blue-500 focus:ring-offset-slate-900 cursor-pointer disabled:cursor-not-allowed"
                      />
                      <span>{act}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1 font-medium">
                Vicinity & Surrounding Environment Assessment
              </label>
              <textarea
                rows={2}
                disabled={isReadOnly}
                value={formData.vicinity_assessment}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, vicinity_assessment: e.target.value }))
                }
                placeholder="Details regarding adjacent facilities, potential environmental risks..."
                className="w-full bg-slate-900 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-50"
              />
            </div>
          </div>
        </div>
      )}

      {activeTab === 2 && (
        <div className="space-y-6 animate-fadeIn">
          <div className="bg-slate-950/90 p-4 rounded-lg border border-emerald-500/30 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                  <span>📎</span> Physical Signed Attendance Sheet (Scanned Evidence)
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Scan or capture a photo/PDF of the physically signed facility attendance sheet as
                  documentary proof (stored in{" "}
                  <span className="font-mono text-slate-300">04_Correspondence</span>).
                </p>
              </div>

              {!isReadOnly && (
                <div className="flex items-center gap-2">
                  <input
                    ref={attendanceFileInputRef}
                    type="file"
                    accept="image/*,application/pdf"
                    capture="environment"
                    onChange={handleAttendanceFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => attendanceFileInputRef.current?.click()}
                    disabled={isUploadingAttendance}
                    className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold px-3.5 py-2 rounded-md transition shadow-sm cursor-pointer"
                  >
                    {isUploadingAttendance ? (
                      <>
                        <Spinner />
                        <span>Uploading Scan...</span>
                      </>
                    ) : (
                      <>
                        <span>📷</span>
                        <span>
                          {formData.attendance_sheet_url
                            ? "Replace Scanned Sheet"
                            : "Scan / Upload Attendance Sheet"}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {attendanceUploadError && (
              <p className="text-[11px] text-rose-400 font-mono">⚠️ {attendanceUploadError}</p>
            )}

            {formData.attendance_sheet_url ? (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-emerald-500/30 rounded-md px-3 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-base">📄</span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-emerald-300 truncate">
                      {formData.attendance_sheet_filename || "Signed_Attendance_Sheet"}
                    </p>
                    <p className="text-[10px] font-mono text-slate-400">
                      Uploaded to Supabase Documents • 04_Correspondence
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={formData.attendance_sheet_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-semibold text-slate-200 transition"
                  >
                    ↗ View / Download
                  </a>
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={handleRemoveAttendanceEvidence}
                      className="px-2 py-1 rounded bg-rose-950/50 hover:bg-rose-900/60 border border-rose-500/30 text-[11px] font-semibold text-rose-300 transition cursor-pointer"
                      title="Remove attached scan"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 italic">
                No scanned attendance sheet uploaded yet.
              </p>
            )}
          </div>

          {!isReadOnly && (
            <div className="bg-slate-950 p-4 rounded-lg border border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-blue-400 uppercase tracking-wider">
                  2.1 Log Personnel Met During Inspection / Interview
                </h3>
                <span className="text-[11px] font-mono text-slate-400">
                  Next S/N: #{formData.personnel_met.length + 1}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Full Name *</label>
                  <input
                    type="text"
                    value={newPersonName}
                    onChange={(e) => setNewPersonName(e.target.value)}
                    placeholder="e.g. Adhik Gadade"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Designation *</label>
                  <select
                    value={newPersonDesignation}
                    onChange={(e) => setNewPersonDesignation(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  >
                    {TYPICAL_DESIGNATIONS.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Qualification / Year / Institution
                  </label>
                  <input
                    type="text"
                    value={newPersonQual}
                    onChange={(e) => setNewPersonQual(e.target.value)}
                    placeholder="e.g. B. Pharm / 2010 / UNILAG"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {newPersonDesignation === "Other (Specify)" && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Specify Custom Designation
                  </label>
                  <input
                    type="text"
                    value={newPersonCustomDesignation}
                    onChange={(e) => setNewPersonCustomDesignation(e.target.value)}
                    placeholder="Enter staff role / title..."
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Years of Experience
                  </label>
                  <input
                    type="text"
                    value={newPersonExp}
                    onChange={(e) => setNewPersonExp(e.target.value)}
                    placeholder="e.g. 15+"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Contact (Phone)</label>
                  <input
                    type="tel"
                    value={newPersonPhone}
                    onChange={(e) => setNewPersonPhone(e.target.value)}
                    placeholder="e.g. 08027818434"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Contact (Email)</label>
                  <input
                    type="email"
                    value={newPersonEmail}
                    onChange={(e) => setNewPersonEmail(e.target.value)}
                    placeholder="e.g. pm@globorg.net"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={addPersonnelMet}
                  disabled={!newPersonName.trim()}
                  className="bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium px-4 py-1.5 rounded transition-colors shadow-sm cursor-pointer"
                >
                  + Add Staff to Attendance
                </button>
              </div>
            </div>
          )}

          <div className="bg-slate-800/40 border border-slate-700/60 p-4 rounded-lg space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                2.2 Recorded Attendance Register ({formData.personnel_met.length})
              </h3>
              <span className="text-[11px] text-slate-400">
                Changes sync live to the GMP Report
              </span>
            </div>

            {formData.personnel_met.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-3">
                No facility personnel logged yet. Add staff met during the opening meeting, plant
                tour, or interviews above.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-700 rounded-lg">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-slate-950/80 border-b border-slate-700 text-[10px] uppercase tracking-wider text-slate-400">
                      <th className="p-2.5 w-12 text-center">S/N</th>
                      <th className="p-2.5 min-w-[140px]">Name</th>
                      <th className="p-2.5 min-w-[170px]">Designation</th>
                      <th className="p-2.5 min-w-[180px]">Qualification / Year / Institution</th>
                      <th className="p-2.5 w-28">Years of Exp.</th>
                      <th className="p-2.5 min-w-[130px]">Contact (Phone)</th>
                      <th className="p-2.5 min-w-[150px]">Contact (Email)</th>
                      {!isReadOnly && <th className="p-2.5 w-10 text-center">Del</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 bg-slate-900/70">
                    {formData.personnel_met.map((person, idx) => {
                      const isPresetRole = TYPICAL_DESIGNATIONS.includes(person.designation);
                      return (
                        <tr key={person.id} className="align-middle hover:bg-slate-800/40">
                          <td className="p-2 text-center font-mono text-slate-400 font-semibold">
                            {idx + 1}.
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              disabled={isReadOnly}
                              value={person.name}
                              onChange={(e) =>
                                updatePersonnelMetField(person.id, "name", e.target.value)
                              }
                              className="w-full bg-slate-950 border border-slate-700/80 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                            />
                          </td>
                          <td className="p-2">
                            <select
                              disabled={isReadOnly}
                              value={isPresetRole ? person.designation : "Other (Specify)"}
                              onChange={(e) => {
                                const val = e.target.value;
                                updatePersonnelMetField(
                                  person.id,
                                  "designation",
                                  val === "Other (Specify)" ? "" : val
                                );
                              }}
                              className="w-full bg-slate-950 border border-slate-700/80 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                            >
                              {TYPICAL_DESIGNATIONS.map((role) => (
                                <option key={role} value={role}>
                                  {role}
                                </option>
                              ))}
                            </select>
                            {!isPresetRole && (
                              <input
                                type="text"
                                disabled={isReadOnly}
                                value={person.designation}
                                placeholder="Specify role..."
                                onChange={(e) =>
                                  updatePersonnelMetField(person.id, "designation", e.target.value)
                                }
                                className="mt-1 w-full bg-slate-950 border border-slate-700/80 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                              />
                            )}
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              disabled={isReadOnly}
                              value={person.qualification_year_institution}
                              onChange={(e) =>
                                updatePersonnelMetField(
                                  person.id,
                                  "qualification_year_institution",
                                  e.target.value
                                )
                              }
                              className="w-full bg-slate-950 border border-slate-700/80 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              disabled={isReadOnly}
                              value={person.years_of_experience}
                              onChange={(e) =>
                                updatePersonnelMetField(
                                  person.id,
                                  "years_of_experience",
                                  e.target.value
                                )
                              }
                              className="w-full bg-slate-950 border border-slate-700/80 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-60"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="tel"
                              disabled={isReadOnly}
                              value={person.contact_phone}
                              onChange={(e) =>
                                updatePersonnelMetField(person.id, "contact_phone", e.target.value)
                              }
                              className="w-full bg-slate-950 border border-slate-700/80 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500 disabled:opacity-60"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="email"
                              disabled={isReadOnly}
                              value={person.contact_email}
                              onChange={(e) =>
                                updatePersonnelMetField(person.id, "contact_email", e.target.value)
                              }
                              className="w-full bg-slate-950 border border-slate-700/80 rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500 disabled:opacity-60"
                            />
                          </td>
                          {!isReadOnly && (
                            <td className="p-2 text-center">
                              <button
                                type="button"
                                onClick={() => removePersonnelMet(person.id)}
                                className="text-rose-400 hover:text-rose-300 text-xs font-bold px-1.5 py-0.5"
                                title="Remove staff member"
                              >
                                ✕
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 3 && (
        <div className="space-y-4 animate-fadeIn">
          {qualitySystemsConfigs.map((sys) => (
            <div
              key={sys.key}
              className="bg-slate-800/40 border border-slate-700/60 p-4 rounded-lg space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-200">{sys.label}</h4>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">Compliance Score:</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    disabled={isReadOnly}
                    value={formData[sys.scoreKey] as number}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        [sys.scoreKey]: Number(e.target.value),
                      }))
                    }
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-right text-blue-400 font-bold focus:outline-none focus:border-blue-500 disabled:opacity-50"
                  />
                  <span className="text-xs text-slate-500">%</span>
                </div>
              </div>
              <textarea
                rows={2}
                disabled={isReadOnly}
                placeholder={sys.placeholder}
                value={formData[sys.notesKey] as string}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, [sys.notesKey]: e.target.value }))
                }
                className="w-full bg-slate-900 border border-slate-700 rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 disabled:opacity-50"
              />
            </div>
          ))}
        </div>
      )}

      {activeTab === 4 && (
        <div className="space-y-6 animate-fadeIn">
          {!isReadOnly && (
            <div className="bg-slate-950 p-4 rounded-lg border border-slate-800 space-y-3 my-4">
              <h4 className="text-xs font-semibold text-blue-400 uppercase tracking-wider">
                Log New Audit Deficit / Observation
              </h4>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Quality System Domain
                  </label>
                  <select
                    value={newObsSystem}
                    onChange={(e) => setNewObsSystem(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  >
                    {QUALITY_SYSTEM_DOMAINS.map((domain) => (
                      <option key={domain} value={domain}>
                        {domain}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Severity</label>
                  <select
                    value={newObsSeverity}
                    onChange={(e) => setNewObsSeverity(e.target.value as any)}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  >
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="MAJOR">MAJOR</option>
                    <option value="OTHER">OTHER</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Root Cause Category
                  </label>
                  <select
                    value={newObsRootCause}
                    onChange={(e) => setNewObsRootCause(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  >
                    {ROOT_CAUSE_OPTIONS.map((rc) => (
                      <option key={rc} value={rc}>
                        {rc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Deficit Description
                </label>
                <textarea
                  rows={2}
                  value={newObsText}
                  onChange={(e) => setNewObsText(e.target.value)}
                  placeholder="Record clear objective evidence of non-compliance..."
                  className="w-full bg-slate-900 border border-slate-700 rounded p-2.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={addObservation}
                  className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-1.5 rounded transition-colors shadow-sm cursor-pointer"
                >
                  + Append Observation
                </button>
              </div>
            </div>
          )}

          <div className="bg-slate-800/40 border border-slate-700/60 p-4 rounded-lg space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Recorded Audit Findings ({formData.observations.length})
              </h3>
              {!isReadOnly && formData.observations.length > 1 && (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={groupOnSave}
                      onChange={(e) => setGroupOnSave(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-900 text-blue-500 cursor-pointer"
                    />
                    <span>Group by severity on save</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleGroupObservationsNow}
                    className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-700 border border-slate-600 text-[11px] text-emerald-300 font-medium cursor-pointer"
                    title="Agglomerate Critical, Major, and Other findings together"
                  >
                    Group Now
                  </button>
                </div>
              )}
            </div>

            {formData.observations.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-2">
                No findings or observations logged.
              </p>
            ) : (
              <div className="space-y-2">
                {formData.observations.map((obs: any, idx: number) => {
                  const sev = String(obs.severity || "OTHER").toLowerCase();
                  const sys =
                    obs.quality_system ||
                    obs.qualitySystem ||
                    obs.system_category ||
                    "General Quality System";
                  const rootCat = obs.root_cause_category || obs.rootCauseCategory;
                  const picsRef = obs.pics_reference || obs.picsReference;
                  const gmp2021Ref =
                    obs.nafdac_gmp_2021_reference || obs.nafdacGmp2021Reference;
                  const cgmp2021Ref =
                    obs.nafdac_cgmp_reg_2021_reference || obs.nafdacCgmpReg2021Reference;

                  const isEditing = !isReadOnly && editingObsId === obs.id && editObsDraft;

                  return (
                    <div
                      key={obs.id}
                      className={`bg-slate-900 border p-3 rounded-md transition ${
                        isEditing
                          ? "border-blue-500/70 ring-1 ring-blue-500/40"
                          : "border-slate-800 hover:border-slate-700"
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">
                                Quality System Domain
                              </label>
                              <select
                                value={editObsDraft.system_category}
                                onChange={(e) =>
                                  setEditObsDraft((prev) =>
                                    prev ? { ...prev, system_category: e.target.value } : prev
                                  )
                                }
                                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                              >
                                {!QUALITY_SYSTEM_DOMAINS.includes(
                                  editObsDraft.system_category
                                ) && (
                                  <option value={editObsDraft.system_category}>
                                    {editObsDraft.system_category}
                                  </option>
                                )}
                                {QUALITY_SYSTEM_DOMAINS.map((domain) => (
                                  <option key={domain} value={domain}>
                                    {domain}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">
                                Severity
                              </label>
                              <select
                                value={editObsDraft.severity}
                                onChange={(e) =>
                                  setEditObsDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          severity: normalizeSeverity(e.target.value),
                                        }
                                      : prev
                                  )
                                }
                                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                              >
                                <option value="critical">CRITICAL</option>
                                <option value="major">MAJOR</option>
                                <option value="other">OTHER</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-[10px] text-slate-400 mb-1">
                                Root Cause Category
                              </label>
                              <select
                                value={editObsDraft.root_cause_category}
                                onChange={(e) =>
                                  setEditObsDraft((prev) =>
                                    prev
                                      ? { ...prev, root_cause_category: e.target.value }
                                      : prev
                                  )
                                }
                                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                              >
                                {!ROOT_CAUSE_OPTIONS.includes(
                                  editObsDraft.root_cause_category
                                ) && (
                                  <option value={editObsDraft.root_cause_category}>
                                    {editObsDraft.root_cause_category}
                                  </option>
                                )}
                                {ROOT_CAUSE_OPTIONS.map((rc) => (
                                  <option key={rc} value={rc}>
                                    {rc}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">
                              Deficit Description
                            </label>
                            <textarea
                              rows={3}
                              value={editObsDraft.text}
                              onChange={(e) =>
                                setEditObsDraft((prev) =>
                                  prev ? { ...prev, text: e.target.value } : prev
                                )
                              }
                              className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                            />
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                            <div>
                              <label className="block text-[10px] text-emerald-400 mb-1">
                                PIC/S Reference
                              </label>
                              <input
                                type="text"
                                value={editObsDraft.pics_reference}
                                onChange={(e) =>
                                  setEditObsDraft((prev) =>
                                    prev ? { ...prev, pics_reference: e.target.value } : prev
                                  )
                                }
                                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-amber-400 mb-1">
                                NAFDAC GMP 2021 Ref
                              </label>
                              <input
                                type="text"
                                value={editObsDraft.nafdac_gmp_2021_reference}
                                onChange={(e) =>
                                  setEditObsDraft((prev) =>
                                    prev
                                      ? { ...prev, nafdac_gmp_2021_reference: e.target.value }
                                      : prev
                                  )
                                }
                                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-sky-400 mb-1">
                                NAFDAC cGMP Reg 2021 Ref
                              </label>
                              <input
                                type="text"
                                value={editObsDraft.nafdac_cgmp_reg_2021_reference}
                                onChange={(e) =>
                                  setEditObsDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          nafdac_cgmp_reg_2021_reference: e.target.value,
                                        }
                                      : prev
                                  )
                                }
                                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={cancelEditingObservation}
                              className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] text-slate-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={saveEditedObservation}
                              disabled={!editObsDraft.text.trim()}
                              className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              Save Edit
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex justify-between items-start gap-3">
                          <div
                            onClick={() => !isReadOnly && startEditingObservation(obs)}
                            className={`space-y-1.5 flex-1 ${
                              !isReadOnly ? "cursor-pointer" : ""
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[10px] font-mono text-slate-500">
                                #{idx + 1}
                              </span>
                              <span
                                className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded border ${
                                  sev === "critical"
                                    ? "bg-rose-950/60 border-rose-500/40 text-rose-400"
                                    : sev === "major"
                                    ? "bg-amber-950/60 border-amber-500/40 text-amber-400"
                                    : "bg-slate-800 border-slate-700 text-slate-300"
                                }`}
                              >
                                {sev}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400">{sys}</span>
                              {rootCat && (
                                <span className="text-[10px] text-blue-400 bg-blue-950/40 border border-blue-500/20 px-1.5 py-0.5 rounded">
                                  {rootCat}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-200">
                              {obs.text || obs.observation_text}
                            </p>
                            {(picsRef || gmp2021Ref || cgmp2021Ref) && (
                              <div className="text-[10px] font-mono text-slate-400 space-y-0.5 pt-1 border-t border-slate-800">
                                {picsRef && (
                                  <p>
                                    <span className="text-emerald-400">PIC/S:</span> {picsRef}
                                  </p>
                                )}
                                {gmp2021Ref && (
                                  <p>
                                    <span className="text-amber-400">NAFDAC GMP 2021:</span>{" "}
                                    {gmp2021Ref}
                                  </p>
                                )}
                                {cgmp2021Ref && (
                                  <p>
                                    <span className="text-sky-400">NAFDAC cGMP Reg 2021:</span>{" "}
                                    {cgmp2021Ref}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>

                          {!isReadOnly && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => moveObservation(idx, "up")}
                                disabled={idx === 0}
                                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 border border-slate-600 text-[11px] text-slate-200 cursor-pointer"
                                title="Move up"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                onClick={() => moveObservation(idx, "down")}
                                disabled={idx === formData.observations.length - 1}
                                className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 border border-slate-600 text-[11px] text-slate-200 cursor-pointer"
                                title="Move down"
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditingObservation(obs)}
                                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] text-blue-300 font-medium cursor-pointer"
                                title="Edit observation"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => removeObservation(obs.id, obs.severity)}
                                className="text-rose-400 hover:text-rose-300 text-xs font-bold px-1 cursor-pointer"
                                title="Remove observation"
                              >
                                ✕
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-slate-800/40 border border-slate-700/60 p-4 rounded-lg space-y-2">
            <label className="block font-bold text-xs text-slate-200 uppercase tracking-wider">
              Final Recommendation / Adjudication
            </label>
            <select
              disabled={isReadOnly}
              value={formData.final_recommendation || "PENDING"}
              onChange={(e) =>
                setFormData((prev: any) => ({ ...prev, final_recommendation: e.target.value }))
              }
              className="w-full bg-slate-900 border border-slate-700 rounded-md p-2.5 text-xs text-slate-200 font-semibold focus:outline-none focus:border-blue-500 disabled:opacity-50"
            >
              <option value="PENDING">
                Select / Awaiting Divisional Deputy Director Evaluation
              </option>
              <option value="APPROVED">
                Recommended for Approval / Issuance of Marketing Authorization
              </option>
              <option value="CAPA_PENDING">
                Compliance pending CAPA verification (Follow-up required)
              </option>
              <option value="REJECTED">Recommended for Rejection / Hold</option>
            </select>
          </div>
        </div>
      )}

      {!isReadOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-700">
          <button
            type="button"
            onClick={handleAiEnhance}
            disabled={isAiEnhancing || isCompiling || isSavingDraft}
            className="bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold uppercase tracking-wider py-2.5 px-4 rounded-md transition flex items-center gap-2 shadow-lg disabled:opacity-50 cursor-pointer"
          >
            {isAiEnhancing ? <Spinner /> : "✨"}
            {isAiEnhancing ? "Enhancing Notes..." : "AI Flesh Out & Professionalize Notes"}
          </button>

          <div className="flex items-center gap-3 ml-auto">
            {onSaveDraft && (
              <button
                type="button"
                onClick={handleDraftSubmit}
                disabled={isSavingDraft || isCompiling || isAiEnhancing}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 text-xs font-medium py-2.5 px-4 rounded-md transition flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isSavingDraft ? <Spinner /> : null}
                {isSavingDraft ? "Saving Draft..." : "Save Draft"}
              </button>
            )}

            <button
              type="button"
              onClick={handleFinalSubmit}
              disabled={isCompiling || isSavingDraft || isAiEnhancing}
              className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold uppercase tracking-wider py-2.5 px-5 rounded-md transition flex items-center gap-2 shadow-lg disabled:opacity-50 cursor-pointer"
            >
              {isCompiling ? <Spinner /> : null}
              {isCompiling ? "Saving..." : "Save & Sync Report"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}