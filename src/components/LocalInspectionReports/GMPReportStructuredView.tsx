// src/components/LocalInspectionReports/GMPReportStructuredView.tsx
"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";

interface CustomSectionRow {
  id: string;
  anchor: "general" | "references" | "introduction" | "personnel" | "qsit" | "deficiencies" | "conclusion";
  leftHtml: string;
  rightHtml: string;
}

interface GMPReportStructuredViewProps {
  checklistSnapshot: any;
  companyName: string;
  applicationId: string;
  docNumber?: string;
  onUpdateSnapshot?: (updated: any) => void;
  isEditable?: boolean;
}

const ALL_ACTIVITIES = [
  "Active Ingredient",
  "Finished Product",
  "Intermediate or bulk",
  "Packaging",
  "Importing",
  "Laboratory Testing",
  "Batch Control",
  "Batch release",
];

const DEFAULT_REFERENCES = [
  "Reference 1 - NAFDAC cGMP for Medicinal Products Regulations 2021",
  "Reference 2 - NAFDAC Good Manufacturing Practices (GMP) Guidelines for Pharmaceutical Products 2021",
  "Reference 3 - PIC/S Guide to Good Manufacturing Practice for Medicinal Products",
];

const parseList = (val: any): string[] => {
  if (Array.isArray(val)) return val.filter((v) => typeof v === "string" && v.trim().length > 0);
  if (typeof val === "string" && val.trim()) {
    return val
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
};

const escapeHtml = (str: string): string =>
  str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const plainTextToHtml = (text: string): string => {
  const clean = (text || "").trim();
  if (!clean) return "<p></p>";
  return clean
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br/>")}</p>`)
    .join("");
};

interface EditableNarrativeBlockProps {
  htmlValue?: string;
  fallbackText: string;
  isEditable: boolean;
  className?: string;
  onChangeHtml: (nextHtml: string) => void;
}

function EditableNarrativeBlock({
  htmlValue,
  fallbackText,
  isEditable,
  className = "",
  onChangeHtml,
}: EditableNarrativeBlockProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const [activeTable, setActiveTable] = useState<HTMLTableElement | null>(null);
  const [activeRow, setActiveRow] = useState<HTMLTableRowElement | null>(null);
  const [activeCell, setActiveCell] = useState<HTMLTableCellElement | null>(null);

  const effectiveHtml =
    typeof htmlValue === "string" && htmlValue.trim().length > 0
      ? htmlValue
      : plainTextToHtml(fallbackText);

  const syncTableSelection = useCallback(() => {
    const editorEl = editorRef.current;
    const selection = typeof window !== "undefined" ? window.getSelection() : null;
    if (!editorEl) return;

    if (selection && selection.rangeCount > 0) {
      let node: Node | null = selection.getRangeAt(0).startContainer;
      if (node.nodeType === Node.TEXT_NODE) {
        node = node.parentElement;
      }

      if (node instanceof Element && editorEl.contains(node)) {
        const tableEl = node.closest("table") as HTMLTableElement | null;
        const cellEl = node.closest("td, th") as HTMLTableCellElement | null;
        const rowEl =
          (cellEl?.parentElement instanceof HTMLTableRowElement
            ? cellEl.parentElement
            : (node.closest("tr") as HTMLTableRowElement | null)) || null;

        if (tableEl) {
          setActiveTable(tableEl);
          setActiveRow(rowEl || tableEl.rows[tableEl.rows.length - 1] || null);
          setActiveCell(
            cellEl ||
              rowEl?.cells[rowEl.cells.length - 1] ||
              tableEl.rows[0]?.cells[0] ||
              null
          );
          return;
        }
      }
    }

    const firstTable = editorEl.querySelector("table") as HTMLTableElement | null;
    if (firstTable) {
      setActiveTable((prev) => (prev && editorEl.contains(prev) ? prev : firstTable));
    }
  }, []);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (!isFocused && el.innerHTML !== effectiveHtml) {
      el.innerHTML = effectiveHtml;
    }
  }, [effectiveHtml, isFocused]);

  useEffect(() => {
    if (!isFocused) return;
    const handleSelectionChange = () => syncTableSelection();
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => document.removeEventListener("selectionchange", handleSelectionChange);
  }, [isFocused, syncTableSelection]);

  const runCommand = (command: string, value?: string) => {
    if (!isEditable) return;
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    syncTableSelection();
    if (editorRef.current) {
      onChangeHtml(editorRef.current.innerHTML);
    }
  };

  const insertTable = () => {
    if (!isEditable || !editorRef.current) return;
    editorRef.current.focus();

    const tableHtml = `
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><br></td>
            <td><br></td>
          </tr>
        </tbody>
      </table>
      <p><br></p>
    `;

    document.execCommand("insertHTML", false, tableHtml);
    syncTableSelection();
    if (editorRef.current) {
      onChangeHtml(editorRef.current.innerHTML);
    }
  };

  const resolveTargetTableAndRow = (): {
    tableEl: HTMLTableElement | null;
    rowEl: HTMLTableRowElement | null;
    cellEl: HTMLTableCellElement | null;
  } => {
    const editorEl = editorRef.current;
    const tableEl =
      activeTable && editorEl?.contains(activeTable)
        ? activeTable
        : (editorEl?.querySelector("table") as HTMLTableElement | null);

    if (!tableEl) {
      return { tableEl: null, rowEl: null, cellEl: null };
    }

    const rowEl =
      activeRow && tableEl.contains(activeRow)
        ? activeRow
        : tableEl.rows[tableEl.rows.length - 1] || null;

    const cellEl =
      activeCell && tableEl.contains(activeCell)
        ? activeCell
        : rowEl?.cells[rowEl.cells.length - 1] || null;

    return { tableEl, rowEl, cellEl };
  };

  const insertRowRelative = (position: "above" | "below") => {
    if (!isEditable) return;
    const { tableEl, rowEl } = resolveTargetTableAndRow();
    if (!tableEl || !rowEl || !rowEl.parentNode) return;

    const cellCount = Math.max(1, rowEl.cells.length);
    const newRow = document.createElement("tr");

    for (let i = 0; i < cellCount; i++) {
      const sourceCell = rowEl.cells[i];
      const tagName = sourceCell?.tagName === "TH" ? "th" : "td";
      const newCell = document.createElement(tagName);
      newCell.innerHTML = "<br>";
      if (sourceCell?.getAttribute("style")) {
        newCell.setAttribute("style", sourceCell.getAttribute("style")!);
      }
      if (sourceCell?.className) {
        newCell.className = sourceCell.className;
      }
      newRow.appendChild(newCell);
    }

    if (position === "above") {
      rowEl.parentNode.insertBefore(newRow, rowEl);
    } else {
      rowEl.parentNode.insertBefore(newRow, rowEl.nextSibling);
    }

    setActiveTable(tableEl);
    setActiveRow(newRow);
    const firstCell = newRow.cells[0] || null;
    setActiveCell(firstCell);

    if (firstCell && typeof window !== "undefined") {
      const range = document.createRange();
      range.setStart(firstCell, 0);
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }

    if (editorRef.current) {
      onChangeHtml(editorRef.current.innerHTML);
    }
  };

  const insertColumnRelative = (side: "left" | "right") => {
    if (!isEditable) return;
    const { tableEl, rowEl, cellEl } = resolveTargetTableAndRow();
    if (!tableEl) return;

    const referenceRow = rowEl || tableEl.rows[0];
    if (!referenceRow) return;

    const colIndex =
      cellEl && cellEl.parentElement === referenceRow
        ? cellEl.cellIndex
        : Math.max(0, referenceRow.cells.length - 1);
    const insertIdx = side === "left" ? colIndex : colIndex + 1;
    let newlyInsertedInTargetRow: HTMLTableCellElement | null = null;

    Array.from(tableEl.rows).forEach((row) => {
      const refCell = row.cells[colIndex] || row.cells[row.cells.length - 1];
      const tagName = refCell?.tagName === "TH" ? "th" : "td";
      const newCell = document.createElement(tagName);
      newCell.innerHTML = "<br>";

      const targetBefore = row.cells[insertIdx] || null;
      row.insertBefore(newCell, targetBefore);

      if (row === referenceRow) {
        newlyInsertedInTargetRow = newCell;
      }
    });

    setActiveTable(tableEl);
    setActiveRow(referenceRow);
    if (newlyInsertedInTargetRow) {
      setActiveCell(newlyInsertedInTargetRow);
      if (typeof window !== "undefined") {
        const range = document.createRange();
        range.setStart(newlyInsertedInTargetRow, 0);
        range.collapse(true);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }

    if (editorRef.current) {
      onChangeHtml(editorRef.current.innerHTML);
    }
  };

  if (!isEditable) {
    return (
      <div
        className={`gmp-rich-content ${className}`}
        dangerouslySetInnerHTML={{ __html: effectiveHtml }}
      />
    );
  }

  const hasTableInEditor =
    Boolean(activeTable) || Boolean(editorRef.current?.querySelector("table"));

  return (
    <div className="space-y-1.5">
      {isFocused && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="flex flex-wrap items-center gap-1 bg-slate-100 border border-slate-300 rounded px-2 py-1 text-[10px] font-sans text-slate-800 select-none"
        >
          <button
            type="button"
            onClick={() => runCommand("bold")}
            className="px-1.5 py-0.5 rounded hover:bg-slate-200 font-bold cursor-pointer"
            title="Bold"
          >
            B
          </button>
          <button
            type="button"
            onClick={() => runCommand("italic")}
            className="px-1.5 py-0.5 rounded hover:bg-slate-200 italic cursor-pointer"
            title="Italic"
          >
            I
          </button>
          <button
            type="button"
            onClick={() => runCommand("underline")}
            className="px-1.5 py-0.5 rounded hover:bg-slate-200 underline cursor-pointer"
            title="Underline"
          >
            U
          </button>
          <span className="text-slate-300 mx-0.5">|</span>
          <button
            type="button"
            onClick={() => runCommand("formatBlock", "P")}
            className="px-1.5 py-0.5 rounded hover:bg-slate-200 font-semibold cursor-pointer"
            title="Paragraph"
          >
            ¶ P
          </button>
          <button
            type="button"
            onClick={() => runCommand("insertUnorderedList")}
            className="px-1.5 py-0.5 rounded hover:bg-slate-200 cursor-pointer"
            title="Bulleted List"
          >
            • List
          </button>
          <button
            type="button"
            onClick={() => runCommand("insertOrderedList")}
            className="px-1.5 py-0.5 rounded hover:bg-slate-200 cursor-pointer"
            title="Numbered List"
          >
            1. List
          </button>
          <button
            type="button"
            onClick={insertTable}
            className="px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-semibold cursor-pointer"
            title="Insert Table"
          >
            + Table
          </button>

          {hasTableInEditor && (
            <>
              <span className="text-slate-300 mx-0.5">|</span>
              <button
                type="button"
                onClick={() => insertRowRelative("above")}
                className="px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold cursor-pointer"
                title="Add Row Above"
              >
                + Row Above
              </button>
              <button
                type="button"
                onClick={() => insertRowRelative("below")}
                className="px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold cursor-pointer"
                title="Add Row Below"
              >
                + Row Below
              </button>
              <span className="text-slate-300 mx-0.5">|</span>
              <button
                type="button"
                onClick={() => insertColumnRelative("left")}
                className="px-1.5 py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-semibold cursor-pointer"
                title="Add Column Left"
              >
                + Col Left
              </button>
              <button
                type="button"
                onClick={() => insertColumnRelative("right")}
                className="px-1.5 py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-semibold cursor-pointer"
                title="Add Column Right"
              >
                + Col Right
              </button>
            </>
          )}

          <span className="text-slate-300 mx-0.5">|</span>
          <button
            type="button"
            onClick={() => runCommand("removeFormat")}
            className="px-1.5 py-0.5 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
            title="Clear Formatting"
          >
            Clear
          </button>
        </div>
      )}

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onFocus={() => {
          setIsFocused(true);
          syncTableSelection();
        }}
        onClick={syncTableSelection}
        onKeyUp={syncTableSelection}
        onBlur={(e) => {
          const nextFocused = e.relatedTarget as Node | null;
          if (nextFocused && e.currentTarget.parentElement?.contains(nextFocused)) {
            return;
          }
          setIsFocused(false);
          if (editorRef.current) {
            onChangeHtml(editorRef.current.innerHTML);
          }
        }}
        onInput={() => {
          syncTableSelection();
          if (editorRef.current) {
            onChangeHtml(editorRef.current.innerHTML);
          }
        }}
        className={`gmp-rich-content outline-none rounded transition ${
          isFocused
            ? "ring-2 ring-emerald-500/50 bg-emerald-50/20 px-1.5 py-1"
            : "hover:bg-slate-50"
        } ${className}`}
      />
    </div>
  );
}

const isCardSigned = (signedInspectors: string[], normalizedCardName: string): boolean => {
  return signedInspectors.some((signedName) => {
    const cleanSigned = String(signedName || "").trim().toLowerCase();
    if (!cleanSigned || !normalizedCardName) return false;
    return (
      cleanSigned === normalizedCardName ||
      normalizedCardName.includes(cleanSigned) ||
      cleanSigned.includes(normalizedCardName)
    );
  });
};

export default function GMPReportStructuredView({
  checklistSnapshot,
  companyName,
  applicationId,
  docNumber,
  onUpdateSnapshot,
  isEditable = true,
}: GMPReportStructuredViewProps) {
  const data = checklistSnapshot || {};
  const effectiveDocNo = docNumber || data.report_doc_number || `OKL-LA-PRI-01-2026`;
  const auditDate = data.inspection_dates || "Inspection Dates Pending";
  const siteName = data.inspected_site_name || companyName || "Registered Establishment";
  const facilityAddress =
    data.facility_address || data.inspected_site_address || "Registered Facility Address";

  const activitiesCarriedOut = parseList(data.activities_carried_out);
  const personnelMet = Array.isArray(data.personnel_met) ? data.personnel_met : [];
  const signedInspectors: string[] = Array.isArray(data.signed_inspectors)
    ? data.signed_inspectors.map((s: any) => String(s).trim().toLowerCase()).filter(Boolean)
    : [];

  const customSections: CustomSectionRow[] = Array.isArray(data.custom_sections)
    ? data.custom_sections
    : [];

  const referencesList: string[] =
    Array.isArray(data.references) && data.references.length > 0
      ? data.references
      : DEFAULT_REFERENCES;

  const updateField = (key: string, value: any) => {
    if (!onUpdateSnapshot) return;
    onUpdateSnapshot({
      ...data,
      [key]: value,
    });
  };

  const insertBlankTwoColumnRowAbove = (anchor: CustomSectionRow["anchor"]) => {
    if (!isEditable || !onUpdateSnapshot) return;
    const newRow: CustomSectionRow = {
      id: `sec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      anchor,
      leftHtml: "<p></p>",
      rightHtml: "<p></p>",
    };
    onUpdateSnapshot({
      ...data,
      custom_sections: [...customSections, newRow],
    });
  };

  const updateCustomSectionRow = (
    id: string,
    side: "leftHtml" | "rightHtml",
    html: string
  ) => {
    if (!onUpdateSnapshot) return;
    onUpdateSnapshot({
      ...data,
      custom_sections: customSections.map((row) =>
        row.id === id ? { ...row, [side]: html } : row
      ),
    });
  };

  const removeCustomSectionRow = (id: string) => {
    if (!isEditable || !onUpdateSnapshot) return;
    onUpdateSnapshot({
      ...data,
      custom_sections: customSections.filter((row) => row.id !== id),
    });
  };

  const renderCustomRowsForAnchor = (anchor: CustomSectionRow["anchor"]) => {
    const matching = customSections.filter((row) => row.anchor === anchor);
    if (matching.length === 0) return null;

    return (
      <div className="space-y-2 my-2">
        {matching.map((row) => (
          <div
            key={row.id}
            className="grid grid-cols-2 border border-black bg-white relative group"
          >
            <div className="border-r border-black p-2.5 min-h-[56px]">
              <EditableNarrativeBlock
                htmlValue={row.leftHtml}
                fallbackText=""
                isEditable={isEditable}
                onChangeHtml={(html) => updateCustomSectionRow(row.id, "leftHtml", html)}
              />
            </div>
            <div className="p-2.5 min-h-[56px] relative">
              <EditableNarrativeBlock
                htmlValue={row.rightHtml}
                fallbackText=""
                isEditable={isEditable}
                onChangeHtml={(html) => updateCustomSectionRow(row.id, "rightHtml", html)}
              />
              {isEditable && (
                <button
                  type="button"
                  onClick={() => removeCustomSectionRow(row.id)}
                  className="mt-1 text-[10px] text-rose-700 hover:underline font-semibold cursor-pointer"
                  title="Remove custom row"
                >
                  Remove Row
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderSectionHeader = (
    title: string,
    anchor: CustomSectionRow["anchor"]
  ) => (
    <div className="flex items-center justify-between bg-slate-200 border border-black px-2 py-1.5">
      <h3 className="font-bold uppercase text-slate-900">{title}</h3>
      {isEditable && (
        <button
          type="button"
          onClick={() => insertBlankTwoColumnRowAbove(anchor)}
          className="text-[10px] font-sans font-semibold bg-white hover:bg-emerald-50 text-emerald-900 border border-slate-400 px-2 py-0.5 rounded cursor-pointer"
          title="Insert a blank 2-column row above this section"
        >
          + Blank Row Above
        </button>
      )}
    </div>
  );

  const leadInspectorName = data.lead_inspector?.trim();
  const coInspectorsList = parseList(data.co_inspectors);
  const traineesList = parseList(data.trainees || data.trainee_inspectors);

  const userSignaturesMap = data.user_signatures || data.signatures || {};

  const signatureCards: Array<{ name: string; role: string; signatureUrl?: string }> = [];

  if (leadInspectorName && leadInspectorName !== "Unassigned") {
    signatureCards.push({
      name: leadInspectorName,
      role: "Lead Inspector, VMAP/IRSD",
      signatureUrl: userSignaturesMap[leadInspectorName] || userSignaturesMap["lead_inspector"],
    });
  }
  coInspectorsList.forEach((name) => {
    signatureCards.push({
      name,
      role: "Co-Inspector, VMAP",
      signatureUrl: userSignaturesMap[name],
    });
  });
  traineesList.forEach((name) => {
    signatureCards.push({
      name,
      role: "Trainee Inspector / Observer",
      signatureUrl: userSignaturesMap[name],
    });
  });

  const dddCardName = "pharm. (mrs.) uba florence";
  const dddSigned = isCardSigned(signedInspectors, dddCardName);

  const observations = Array.isArray(data.observations) ? data.observations : [];

  const qsitRows = [
    {
      label: "1. Pharmaceutical Quality System (PQS)",
      textKey: "pqs_notes",
      htmlKey: "pqs_notes_html",
      fallback: "Compliant baseline parameters observed.",
    },
    {
      label: "2. Personnel & Training",
      textKey: "personnel_notes",
      htmlKey: "personnel_notes_html",
      fallback: "Staff qualifications verified.",
    },
    {
      label: "3. Premises & Equipment",
      textKey: "premises_equipment_notes",
      htmlKey: "premises_equipment_notes_html",
      fallback: "Facility layouts and HVAC systems checked.",
    },
    {
      label: "4. Qualification & Validation",
      textKey: "qualification_validation_notes",
      htmlKey: "qualification_validation_notes_html",
      fallback: "Protocols and validation status reviewed.",
    },
    {
      label: "5. Material Management",
      textKey: "material_management_notes",
      htmlKey: "material_management_notes_html",
      fallback: "Warehouse and storage controls satisfactory.",
    },
    {
      label: "6. Laboratory Control / QC",
      textKey: "laboratory_control_notes",
      htmlKey: "laboratory_control_notes_html",
      fallback: "QC instrumentation and testing records verified.",
    },
  ];

  const defaultConclusionText =
    "Based on the areas inspected, personnel met, documents reviewed, and findings noted, the establishment is judged to have demonstrated compliance satisfactory to support manufacturing operations under regulatory supervision.";

  const introductionValue = data.introduction_notes || data.vicinity_assessment || "";

  return (
    <div className="bg-white p-8 max-w-4xl mx-auto border border-slate-300 shadow-sm font-sans text-xs text-slate-900 leading-normal">
      <style>{`
        .gmp-rich-content p { margin: 0 0 0.45rem 0; }
        .gmp-rich-content p:last-child { margin-bottom: 0; }
        .gmp-rich-content ul { list-style-type: disc; padding-left: 1.25rem; margin: 0.35rem 0; }
        .gmp-rich-content ol { list-style-type: decimal; padding-left: 1.25rem; margin: 0.35rem 0; }
        .gmp-rich-content table { width: 100%; border-collapse: collapse; margin: 0.5rem 0; }
        .gmp-rich-content th, .gmp-rich-content td { border: 1px solid #475569; padding: 0.35rem 0.5rem; }
      `}</style>

      {/* Top Header Metadata Banner */}
      <div className="flex justify-between border-b border-black pb-2 mb-4 font-semibold text-[10px] text-slate-600">
        <span>Annexure - 2 | SOP Ref. No. DER-800-03</span>
        <span>Title of Annexure: DER Pharmaceutical GMP Inspection Report Format</span>
      </div>

      {/* NAFDAC Header Block */}
      <div className="text-center space-y-1 mb-6">
        <div className="flex justify-center mb-2">
          <img
            src="/nafdac_logo2-removebg-preview.png"
            alt="NAFDAC Logo"
            className="w-12 h-12 object-contain"
          />
        </div>
        <h2 className="font-bold text-xs uppercase tracking-wide">
          NATIONAL AGENCY FOR FOOD AND DRUG ADMINISTRATION AND CONTROL (NAFDAC)
        </h2>
        <h3 className="font-bold text-[11px] uppercase tracking-wide text-slate-700">
          DRUG EVALUATION AND RESEARCH (DER) / VMAP DIRECTORATE
        </h3>
        <h1 className="font-extrabold text-sm uppercase underline mt-3">
          GOOD MANUFACTURING PRACTICE (GMP) INSPECTION REPORT
        </h1>
        <h2 className="font-bold text-xs text-emerald-800 mt-1 uppercase">
          {siteName}
        </h2>
      </div>

      {/* Distribution & Metadata Box */}
      <div className="grid grid-cols-2 border border-black p-3 mb-6 bg-slate-50/50 text-[11px]">
        <div>
          <p>
            <span className="font-bold">Report Doc. No:</span> {effectiveDocNo}
          </p>
          <p>
            <span className="font-bold">Audit Date:</span> {auditDate}
          </p>
          <p>
            <span className="font-bold">Application ID:</span> #{applicationId}
          </p>
          {data.latitude && data.longitude && (
            <p className="mt-1 font-mono text-[10px] text-slate-600">
              <span className="font-bold">GPS:</span> {data.latitude}, {data.longitude}
            </p>
          )}
        </div>
        <div>
          <p className="font-bold underline">Distribution List:</p>
          <ul className="list-disc list-inside text-slate-700">
            <li>Director (DER) / Director (VMAP)</li>
            <li>Director (State Zonal Office)</li>
            <li>Company's Copy & File</li>
          </ul>
        </div>
      </div>

      {/* General Information Section */}
      <div className="mb-6 space-y-3">
        {renderCustomRowsForAnchor("general")}
        {renderSectionHeader("1. General Information & Inspection Scope", "general")}
        <div className="border border-black p-3 space-y-2.5">
          <p>
            <span className="font-bold">Inspected Site Address:</span> {facilityAddress}
          </p>
          <p>
            <span className="font-bold">Type of Inspection:</span>{" "}
            {data.type_of_inspection || "Pre-Registration Inspection (PRI)"}
          </p>

          <div>
            <p className="font-bold">Inspection Team Members:</p>
            <ul className="list-disc list-inside pl-2 text-slate-700">
              <li>
                Lead Inspector:{" "}
                <span className="font-semibold text-black">{leadInspectorName || "Unassigned"}</span>
              </li>
              <li>
                Co-Inspectors:{" "}
                <span className="font-semibold text-black">
                  {coInspectorsList.length > 0 ? coInspectorsList.join(", ") : "None"}
                </span>
              </li>
              <li>
                Trainee Inspectors:{" "}
                <span className="font-semibold text-black">
                  {traineesList.length > 0 ? traineesList.join(", ") : "None"}
                </span>
              </li>
            </ul>
          </div>

          {/* Activities Evaluated */}
          <div className="pt-1 border-t border-slate-200">
            <p className="font-bold mb-1.5">Activities Evaluated (Scope):</p>
            {activitiesCarriedOut.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {ALL_ACTIVITIES.map((act) => {
                  const checked = activitiesCarriedOut.includes(act);
                  return (
                    <span
                      key={act}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium ${
                        checked
                          ? "bg-emerald-50 border-emerald-700 text-emerald-900 font-semibold"
                          : "bg-slate-50 border-slate-300 text-slate-400"
                      }`}
                    >
                      <span>{checked ? "☑" : "☐"}</span>
                      <span>{act}</span>
                    </span>
                  );
                })}
              </div>
            ) : (
              <p className="text-slate-500 italic text-[11px]">No specific activities selected.</p>
            )}
          </div>
        </div>
      </div>

      {/* References Row (Directly before Introduction) */}
      <div className="mb-6 space-y-3">
        {renderCustomRowsForAnchor("references")}
        {renderSectionHeader("1A. References", "references")}
        <div className="border border-black p-3">
          <ul className="list-disc list-inside space-y-1 text-slate-800 font-medium">
            {referencesList.map((ref, idx) => (
              <li key={idx}>{ref}</li>
            ))}
          </ul>
        </div>
      </div>

      {/* Introduction Section (Renamed from Vicinity Assessment) */}
      <div className="mb-6 space-y-3">
        {renderCustomRowsForAnchor("introduction")}
        {renderSectionHeader("1B. Introduction", "introduction")}
        <div className="border border-black p-3">
          <EditableNarrativeBlock
            htmlValue={data.introduction_notes_html || data.vicinity_assessment_html}
            fallbackText={introductionValue || "No introduction notes entered."}
            isEditable={isEditable}
            className="text-slate-700"
            onChangeHtml={(html) => {
              if (!onUpdateSnapshot) return;
              onUpdateSnapshot({
                ...data,
                introduction_notes_html: html,
                vicinity_assessment_html: html,
              });
            }}
          />
        </div>
      </div>

      {/* Personnel Met During Inspection (Attendance) */}
      <div className="mb-6 space-y-3">
        {renderCustomRowsForAnchor("personnel")}
        {renderSectionHeader("2. Personnel Met During the Inspection", "personnel")}
        <table className="w-full border-collapse border border-black text-[11px]">
          <thead>
            <tr className="bg-slate-100 border-b border-black text-left">
              <th className="border-r border-black p-2 w-10 text-center">S/N</th>
              <th className="border-r border-black p-2">Name</th>
              <th className="border-r border-black p-2">Designation</th>
              <th className="border-r border-black p-2">Qualification / Year / Institution</th>
              <th className="border-r border-black p-2 w-24">Years of Exp.</th>
              <th className="border-r border-black p-2">Contact (Phone)</th>
              <th className="p-2">Contact (Email)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black">
            {personnelMet.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-3 text-center text-slate-500 italic">
                  No facility personnel recorded.
                </td>
              </tr>
            ) : (
              personnelMet.map((person: any, idx: number) => (
                <tr key={person.id || idx} className="align-top">
                  <td className="border-r border-black p-2 text-center font-semibold">{idx + 1}.</td>
                  <td className="border-r border-black p-2 font-medium text-slate-900">
                    {person.name || "—"}
                  </td>
                  <td className="border-r border-black p-2 text-slate-800">
                    {person.designation || "—"}
                  </td>
                  <td className="border-r border-black p-2 text-slate-700">
                    {person.qualification_year_institution || person.qualification || "—"}
                  </td>
                  <td className="border-r border-black p-2 text-slate-700">
                    {person.years_of_experience || person.experience || "—"}
                  </td>
                  <td className="border-r border-black p-2 font-mono text-[10px] text-slate-700">
                    {person.contact_phone || person.phone || "—"}
                  </td>
                  <td className="p-2 font-mono text-[10px] text-slate-700">
                    {person.contact_email || person.email || "—"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {data.attendance_sheet_url && (
          <div className="flex items-center justify-between border border-black bg-emerald-50/60 px-3 py-2 text-[11px]">
            <span>
              <span className="font-bold text-emerald-950">
                Documentary Evidence (04_Correspondence):
              </span>{" "}
              Signed Physical Attendance Sheet ({data.attendance_sheet_filename || "Attached Scan"})
            </span>
            <a
              href={data.attendance_sheet_url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-emerald-800 underline hover:text-emerald-950"
            >
              View Scanned Sheet ↗
            </a>
          </div>
        )}
      </div>

      {/* Quality Systems Evaluation */}
      <div className="mb-6 space-y-3">
        {renderCustomRowsForAnchor("qsit")}
        {renderSectionHeader("3. Core Quality Systems Evaluation Summary (QSIT)", "qsit")}
        <table className="w-full border-collapse border border-black text-xs">
          <thead>
            <tr className="bg-slate-100 border-b border-black text-left">
              <th className="border-r border-black p-2 w-1/3">Quality System Element</th>
              <th className="p-2">Evaluator Notes & Observations</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black">
            {qsitRows.map((row) => (
              <tr key={row.textKey} className="align-top">
                <td className="border-r border-black p-2 font-semibold">{row.label}</td>
                <td className="p-2 text-slate-700">
                  <EditableNarrativeBlock
                    htmlValue={data[row.htmlKey]}
                    fallbackText={data[row.textKey] || row.fallback}
                    isEditable={isEditable}
                    onChangeHtml={(html) => updateField(row.htmlKey, html)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Deficiencies Matrix Summary & Observations */}
      <div className="mb-6 space-y-3">
        {renderCustomRowsForAnchor("deficiencies")}
        {renderSectionHeader("4. Deficiencies Matrix Summary & Observations", "deficiencies")}
        <div className="grid grid-cols-3 gap-2 text-center mb-3">
          <div className="border border-black p-2 bg-rose-50">
            <p className="font-bold text-rose-800">Critical</p>
            <p className="text-base font-extrabold">{data.critical_count ?? 0}</p>
          </div>
          <div className="border border-black p-2 bg-amber-50">
            <p className="font-bold text-amber-800">Major</p>
            <p className="text-base font-extrabold">{data.major_count ?? 0}</p>
          </div>
          <div className="border border-black p-2 bg-blue-50">
            <p className="font-bold text-blue-800">Other / Minor</p>
            <p className="text-base font-extrabold">{data.other_count ?? 0}</p>
          </div>
        </div>

        {/* Tabular Deficiencies Matrix */}
        <table className="w-full border-collapse border border-black text-xs">
          <thead>
            <tr className="bg-slate-100 border-b border-black text-left">
              <th className="border-r border-black p-2 w-20 text-center">Class</th>
              <th className="border-r border-black p-2">Audit Narrative / Observation Finding</th>
              <th className="border-r border-black p-2 w-1/4">Reference (PIC/S Guide)</th>
              <th className="p-2 w-1/4">Reference (NAFDAC GMP Guide)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black">
            {observations.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-4 text-center text-slate-500 italic">
                  No deficiencies or observations logged.
                </td>
              </tr>
            ) : (
              observations.map((obs: any, idx: number) => {
                const sev = String(obs.severity || "OTHER").toUpperCase();
                const textDesc = obs.text || obs.observation_text || "";
                const picsRef = obs.pics_reference || obs.picsReference || obs.reference || "";
                const gmp2021Ref =
                  obs.nafdac_gmp_2021_reference || obs.nafdacGmp2021Reference || "";
                const cgmp2021Ref =
                  obs.nafdac_cgmp_reg_2021_reference || obs.nafdacCgmpReg2021Reference || "";

                return (
                  <tr key={obs.id || idx} className="align-top">
                    <td className="border-r border-black p-2 text-center font-bold">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded border text-[10px] uppercase ${
                          sev === "CRITICAL"
                            ? "bg-rose-100 text-rose-800 border-rose-300"
                            : sev === "MAJOR"
                            ? "bg-amber-100 text-amber-800 border-amber-300"
                            : "bg-blue-100 text-blue-800 border-blue-300"
                        }`}
                      >
                        {sev}
                      </span>
                    </td>
                    <td className="border-r border-black p-2 text-slate-900 leading-relaxed">
                      {textDesc}
                    </td>
                    <td className="border-r border-black p-2 font-mono text-[10px] text-slate-700 bg-slate-50/50">
                      {picsRef || "PIC/S Part I / II (Standard Compliance)"}
                    </td>
                    <td className="p-2 font-mono text-[10px] text-slate-700 bg-slate-50/50 space-y-1">
                      {gmp2021Ref && (
                        <p>
                          <span className="font-semibold text-slate-900">
                            GMP Guidelines (2021):
                          </span>{" "}
                          {gmp2021Ref}
                        </p>
                      )}
                      {cgmp2021Ref && (
                        <p>
                          <span className="font-semibold text-slate-900">
                            cGMP Regulations (2021):
                          </span>{" "}
                          {cgmp2021Ref}
                        </p>
                      )}
                      {!gmp2021Ref && !cgmp2021Ref && (
                        <span>NAFDAC GMP Guidelines / cGMP Regs 2021</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Final Recommendations & Conclusion */}
      <div className="mb-8 space-y-3">
        {renderCustomRowsForAnchor("conclusion")}
        {renderSectionHeader("5. Recommendations & Adjudication Stance", "conclusion")}
        <div className="border border-black p-3 space-y-2">
          <p>
            <span className="font-bold">Final Adjudication Status:</span>{" "}
            <span className="font-extrabold uppercase text-emerald-700">
              {data.final_recommendation || "PENDING"}
            </span>
          </p>
          <EditableNarrativeBlock
            htmlValue={data.conclusion_narrative_html}
            fallbackText={data.conclusion_narrative || defaultConclusionText}
            isEditable={isEditable}
            className="text-slate-700"
            onChangeHtml={(html) => updateField("conclusion_narrative_html", html)}
          />
        </div>
      </div>

      {/* Dynamic Signatures Footer Block */}
      <div className="border border-black p-4 mt-6 page-break-inside-avoid">
        <p className="font-bold uppercase mb-4 text-[11px]">Signatures and Date</p>
        <div className="grid grid-cols-2 gap-6 pt-2 items-end">
          {signatureCards.map((sig, idx) => {
            const normalizedCardName = sig.name.trim().toLowerCase();
            const cardSigned = isCardSigned(signedInspectors, normalizedCardName);

            return (
              <div
                key={idx}
                className="text-center p-2 flex flex-col justify-end"
                data-card-name={normalizedCardName}
              >
                <div className="border-b border-black pb-1 mb-1 min-h-[140px] flex items-center justify-center relative">
                  <div
                    className="signature-display-box w-full flex items-center justify-center py-2"
                    style={{ display: cardSigned ? "flex" : "none" }}
                    data-signed={cardSigned ? "true" : "false"}
                  >
                    {sig.signatureUrl ? (
                      <img
                        src={sig.signatureUrl}
                        alt={`${sig.name} Signature`}
                        className="max-h-36 max-w-[420px] object-contain mx-auto"
                      />
                    ) : (
                      <span className="font-serif text-base font-bold text-emerald-800 italic">
                        Signed by {sig.name}
                      </span>
                    )}
                  </div>
                  <span
                    className="text-[10px] text-slate-400 italic unsigned-placeholder"
                    style={{ display: cardSigned ? "none" : "block" }}
                  >
                    [{sig.name} Signature Pending]
                  </span>
                </div>
                <p className="font-bold mt-1">{sig.name}</p>
                <p className="text-[10px] text-slate-600">{sig.role}</p>
                <p className="text-[10px] text-slate-500">Date: {auditDate}</p>
              </div>
            );
          })}

          {/* Divisional Deputy Director Endorsement Card */}
          {/* <div
            className="text-center p-2 flex flex-col justify-end"
            data-card-name={dddCardName}
          >
            <div className="border-b border-black pb-1 mb-1 min-h-[140px] flex items-center justify-center relative">
              <div
                className="signature-display-box w-full flex items-center justify-center py-2"
                style={{ display: dddSigned ? "flex" : "none" }}
                data-signed={dddSigned ? "true" : "false"}
              >
                <span className="font-serif text-base font-bold text-emerald-800 italic">
                  Signed by Pharm. (Mrs.) Uba Florence
                </span>
              </div>
              <span
                className="text-[10px] text-slate-400 italic unsigned-placeholder"
                style={{ display: dddSigned ? "none" : "block" }}
              >
                [DDD Signature Pending]
              </span>
            </div>
            <p className="font-bold mt-1">Pharm. (Mrs.) Uba Florence</p>
            <p className="text-[10px] text-slate-600">Divisional Deputy Director (VMD)</p>
            <p className="text-[10px] text-slate-500">Date: {auditDate}</p>
          </div> */}
        </div>
      </div>
    </div>
  );
}