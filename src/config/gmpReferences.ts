// src/config/gmpReferences.ts

export interface GmpReferenceEntry {
  id: string;
  system:
    | "PQS"
    | "Personnel"
    | "Premises & Equipment"
    | "Documentation"
    | "Production"
    | "Quality Control"
    | "Outsourced Activities"
    | "Complaints & Recalls"
    | "Self Inspection";
  picsReference: string;
  topic: string;
  summary: string;
}

/**
 * Curated PIC/S PE 009-17 (Guide to GMP for Medicinal Products - Part I)
 * high-frequency reference index for AI observation mapping.
 * Add/edit clauses here directly from your official PDF copy as needed.
 */
export const PICS_PART_I_REFERENCES: GmpReferenceEntry[] = [
  // Chapter 1: Pharmaceutical Quality System (PQS)
  {
    id: "PICS-1.1",
    system: "PQS",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 1, 1.1–1.4",
    topic: "PQS & Management Responsibility",
    summary: "Senior management responsibility for PQS, quality objectives, and ensuring medicinal products are fit for intended use.",
  },
  {
    id: "PICS-1.8",
    system: "PQS",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 1, 1.8",
    topic: "Change Control, Deviations & CAPA",
    summary: "Systems for deviation investigation, root cause analysis, CAPA effectiveness, and change control management.",
  },
  {
    id: "PICS-1.10",
    system: "PQS",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 1, 1.10",
    topic: "Product Quality Review (PQR)",
    summary: "Periodic/annual quality reviews of all licensed products to verify consistency of existing processes.",
  },
  {
    id: "PICS-1.12",
    system: "PQS",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 1, 1.12–1.13",
    topic: "Quality Risk Management (QRM)",
    summary: "Systematic process for assessment, control, communication, and review of risks to medicinal product quality.",
  },

  // Chapter 2: Personnel
  {
    id: "PICS-2.1",
    system: "Personnel",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 2, 2.1–2.4",
    topic: "Sufficient Qualified Personnel & Organogram",
    summary: "Adequate number of qualified, experienced personnel with clear written job descriptions and defined reporting lines.",
  },
  {
    id: "PICS-2.5",
    system: "Personnel",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 2, 2.5–2.9",
    topic: "Key Personnel (Production, QC, QA/QP)",
    summary: "Heads of Production and Quality Control must be independent of each other with clearly allocated responsibilities.",
  },
  {
    id: "PICS-2.10",
    system: "Personnel",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 2, 2.10–2.14",
    topic: "Training & Continuing Education",
    summary: "Initial and ongoing GMP training with documented training records and periodic effectiveness evaluation.",
  },
  {
    id: "PICS-2.15",
    system: "Personnel",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 2, 2.15–2.22",
    topic: "Personnel Hygiene & Health",
    summary: "Hygiene programs, protective gowning, health checks, and prohibitions on eating/drinking in production and storage areas.",
  },

  // Chapter 3: Premises and Equipment
  {
    id: "PICS-3.1",
    system: "Premises & Equipment",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 3, 3.1–3.5",
    topic: "Premises Design, Maintenance & Pest Control",
    summary: "Premises located, designed, constructed, adapted, and maintained to minimize contamination and allow effective cleaning.",
  },
  {
    id: "PICS-3.6",
    system: "Premises & Equipment",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 3, 3.6–3.11",
    topic: "Cross-Contamination Prevention & Dedicated Facilities",
    summary: "Segregation/dedicated facilities for high-risk products (e.g., beta-lactams, biologicals) and HVAC/air-handling controls.",
  },
  {
    id: "PICS-3.12",
    system: "Premises & Equipment",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 3, 3.12–3.17",
    topic: "Production Area Finishes, Lighting & Drains",
    summary: "Smooth, impervious surfaces free of cracks; adequate lighting, ventilation, and trapped/cleanable drains.",
  },
  {
    id: "PICS-3.18",
    system: "Premises & Equipment",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 3, 3.18–3.25",
    topic: "Storage Areas & Segregation",
    summary: "Sufficient capacity and segregation for quarantined, approved, rejected, returned, and recalled materials with temp/RH monitoring.",
  },
  {
    id: "PICS-3.34",
    system: "Premises & Equipment",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 3, 3.34–3.44",
    topic: "Equipment Design, Cleaning & Calibration",
    summary: "Equipment designed for easy cleaning, clearly labeled status, maintained on schedule, and measuring devices calibrated.",
  },

  // Chapter 4: Documentation
  {
    id: "PICS-4.1",
    system: "Documentation",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 4, 4.1–4.9",
    topic: "Good Documentation Practices (ALCOA+)",
    summary: "Legible, contemporaneous, attributable, accurate, complete, and controlled documents with secure change/audit trails.",
  },
  {
    id: "PICS-4.10",
    system: "Documentation",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 4, 4.10–4.21",
    topic: "Specifications, Master Formula & BMR/BPR",
    summary: "Approved specifications, manufacturing formulae, processing instructions, and complete batch manufacturing/packaging records.",
  },
  {
    id: "PICS-4.29",
    system: "Documentation",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 4, 4.29",
    topic: "Retention of Batch Documentation",
    summary: "Batch documentation retained for at least one year after expiry date or five years after certification, whichever is longer.",
  },

  // Chapter 5: Production
  {
    id: "PICS-5.18",
    system: "Production",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 5, 5.18–5.21",
    topic: "Prevention of Cross-Contamination in Production",
    summary: "Technical and organizational measures to prevent mix-ups and cross-contamination during processing.",
  },
  {
    id: "PICS-5.22",
    system: "Production",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 5, 5.22–5.25",
    topic: "Process Validation",
    summary: "Validation of manufacturing processes and re-validation upon significant changes to equipment or materials.",
  },
  {
    id: "PICS-5.27",
    system: "Production",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 5, 5.27–5.36",
    topic: "Starting Materials & Supplier Qualification",
    summary: "Purchasing from approved suppliers, incoming verification, identity testing, and proper quarantine/release labeling.",
  },
  {
    id: "PICS-5.44",
    system: "Production",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 5, 5.44–5.57",
    topic: "Packaging Operations & Line Clearance",
    summary: "Documented line clearance before packaging, control of printed packaging materials, and reconciliation.",
  },

  // Chapter 6: Quality Control
  {
    id: "PICS-6.1",
    system: "Quality Control",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 6, 6.1–6.10",
    topic: "QC Independence & Lab Resources",
    summary: "QC independent from Production with adequate staff, validated methods, calibrated instruments, and reference standards.",
  },
  {
    id: "PICS-6.11",
    system: "Quality Control",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 6, 6.11–6.21",
    topic: "Sampling, Testing & Raw Data Integrity",
    summary: "Representative sampling, adherence to approved test procedures, and complete traceable laboratory raw data.",
  },
  {
    id: "PICS-6.26",
    system: "Quality Control",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 6, 6.26–6.36",
    topic: "On-Going Stability Programme",
    summary: "Documented stability protocol and ongoing monitoring of marketed products across shelf life.",
  },
  {
    id: "PICS-6.37",
    system: "Quality Control",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 6, 6.37–6.41",
    topic: "OOS / OOT Investigation & Technical Transfer",
    summary: "Formal investigation of Out-of-Specification (OOS) results before invalidation or retesting.",
  },

  // Chapter 7, 8, 9
  {
    id: "PICS-7.1",
    system: "Outsourced Activities",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 7, 7.1–7.17",
    topic: "Written Technical / Quality Agreements",
    summary: "Written contracts clearly defining GMP responsibilities for contract manufacturing or testing.",
  },
  {
    id: "PICS-8.1",
    system: "Complaints & Recalls",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 8, 8.1–8.29",
    topic: "Complaints, Quality Defects & Recall Procedure",
    summary: "Documented complaint handling, defect investigation, and mock/actual recall capability.",
  },
  {
    id: "PICS-9.1",
    system: "Self Inspection",
    picsReference: "PIC/S PE 009-17 Part I, Ch. 9, 9.1–9.4",
    topic: "Self-Inspection Program",
    summary: "Scheduled independent internal GMP audits with documented reports and tracked corrective actions.",
  },
];

export function formatPicsReferenceIndexForPrompt(): string {
  return PICS_PART_I_REFERENCES.map(
    (ref) =>
      `- [${ref.system}] ${ref.picsReference} — ${ref.topic}: ${ref.summary}`
  ).join("\n");
}