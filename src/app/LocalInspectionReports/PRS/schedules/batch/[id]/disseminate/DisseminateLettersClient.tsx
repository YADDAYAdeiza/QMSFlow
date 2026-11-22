// @/app/LocalInspectionReports/PRS/schedules/batch/[id]/disseminate/DisseminateLettersClient.tsx
"use client";

import React, { useState, useTransition } from "react";
import {
  Send,
  Paperclip,
  CheckCircle2,
  Mail,
  FileText,
  ShieldAlert,
  Loader2,
  ExternalLink,
  Eye,
  Download,
} from "lucide-react";
import type { OfficerNominationLetter } from "@/lib/LocalInspectionReports/nominationLetterBuilder";

interface DisseminateLettersClientProps {
  batchId: string;
  batchReference: string;
  batchTitle: string;
  letters: OfficerNominationLetter[];
  userId?: string;
}

const DEV_TEST_EMAIL = "adeiza.yusuf@nafadac.gov.ng";

function toPdfFilename(letter: OfficerNominationLetter): string {
  const base = (letter.memoRef || letter.attachmentFilename || "NOMINATION_LETTER")
    .replace(/\.html$/i, "")
    .replace(/\.pdf$/i, "")
    .replace(/\//g, "_");
  return `${base}.pdf`;
}

export default function DisseminateLettersClient({
  batchId,
  batchReference,
  batchTitle,
  letters,
  userId,
}: DisseminateLettersClientProps) {
  const [selectedOfficerId, setSelectedOfficerId] = useState<string>(
    letters[0]?.officerId || ""
  );
  const [isPending, startTransition] = useTransition();
  const [sendingSingleId, setSendingSingleId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const activeLetter =
    letters.find((l) => l.officerId === selectedOfficerId) || letters[0];

  const activePdfUrl = activeLetter
    ? `/api/LocalInspectionReports/PRS/schedule/nomination-pdf?batchId=${encodeURIComponent(
        batchId
      )}&officerId=${encodeURIComponent(activeLetter.officerId)}`
    : "";

  const dispatchLetters = async (
    subset: OfficerNominationLetter[],
    singleId?: string
  ) => {
    setStatusMessage(null);
    if (singleId) setSendingSingleId(singleId);

    try {
      const res = await fetch(
        "/api/LocalInspectionReports/PRS/schedule/disseminate-letters",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            batchId,
            userId,
            userRole: "Director PRS",
            letters: subset.map((l) => ({
              officerId: l.officerId,
              officerName: l.officerName,
              officerRank: l.officerRank,
              officerEmail: l.officerEmail,
              memoRef: l.memoRef,
              formattedDate: l.formattedDate,
              batchTitle: l.batchTitle,
              batchReference: l.batchReference,
              primaryCountry: l.primaryCountry,
              assignments: l.assignments,
              subject: `NOMINATION FOR FOREIGN GMP INSPECTION (${l.batchTitle} — ${l.batchReference})`,
              htmlContent: l.htmlContent,
              textContent: l.textContent,
              attachmentFilename: toPdfFilename(l),
            })),
          }),
        }
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to disseminate PDF letters.");
      }

      setStatusMessage({
        type: "success",
        text: data.message,
      });
    } catch (err: any) {
      setStatusMessage({
        type: "error",
        text: err.message || "Error sending nomination PDF letters.",
      });
    } finally {
      setSendingSingleId(null);
    }
  };

  const handleSendAll = () => {
    startTransition(async () => {
      await dispatchLetters(letters);
    });
  };

  const handleSendSingle = (letter: OfficerNominationLetter) => {
    startTransition(async () => {
      await dispatchLetters([letter], letter.officerId);
    });
  };

  return (
    <div className="space-y-6">
      {/* Dev Restriction Notice & Dispatch Bar */}
      <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-start gap-3 text-xs text-amber-950">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold uppercase tracking-wide">
              Development Dispatch Restriction Active (PDF Attachments)
            </p>
            <p className="mt-0.5">
              All outgoing letters are currently routed with PDF attachments to{" "}
              <span className="font-mono font-bold underline">{DEV_TEST_EMAIL}</span>{" "}
              ({letters.length} nominated officer PDF
              {letters.length === 1 ? "" : "s"} prepared for{" "}
              <span className="font-semibold">{batchReference}</span>).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSendAll}
          disabled={isPending || letters.length === 0}
          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-xs font-bold rounded-lg shadow-xs inline-flex items-center gap-2 cursor-pointer shrink-0"
        >
          {isPending && !sendingSingleId ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
          {isPending && !sendingSingleId
            ? "Disseminating PDFs..."
            : `Send All (${letters.length}) PDFs to Test Inbox`}
        </button>
      </div>

      {statusMessage && (
        <div
          className={`p-4 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            statusMessage.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      {letters.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No nominated inspectors found in this batch ({batchTitle}).
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Officer Selector for Single-Officer PDF Preview */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-2 h-fit">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-indigo-600" />
                Select Officer PDF to Preview ({letters.length})
              </h2>
            </div>

            {letters.map((letter) => {
              const isSelected = letter.officerId === activeLetter?.officerId;
              const pdfFile = toPdfFilename(letter);

              return (
                <button
                  key={letter.officerId}
                  type="button"
                  onClick={() => setSelectedOfficerId(letter.officerId)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-indigo-50 border-indigo-400 text-indigo-950 ring-1 ring-indigo-300"
                      : "bg-white border-slate-200 hover:bg-slate-50 text-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs">{letter.officerName}</span>
                    {isSelected && (
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-600 text-white">
                        Previewing PDF
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {letter.officerRank} • {letter.assignments.length} facility assignment(s)
                  </div>
                  <div className="flex items-center justify-between mt-1.5 text-[10px] text-slate-500 font-mono gap-2">
                    <span className="inline-flex items-center gap-1 truncate">
                      <Mail className="w-3 h-3 shrink-0" /> {letter.officerEmail}
                    </span>
                    <span className="inline-flex items-center gap-1 text-indigo-700 font-semibold shrink-0">
                      <Paperclip className="w-3 h-3" /> {pdfFile}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Column: Single-Officer PDF Preview & Actions */}
          {activeLetter && (
            <div className="lg:col-span-8 bg-white border border-slate-300 rounded-xl p-6 shadow-sm space-y-4">
              {/* Single-Officer PDF Toolbar */}
              <div className="flex flex-wrap justify-between items-center gap-3 pb-3 border-b border-slate-200 text-xs">
                <div>
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    <span>
                      Single-Officer PDF Preview: {activeLetter.officerName} (
                      {activeLetter.officerRank})
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                    Ref: {activeLetter.memoRef} • PDF File:{" "}
                    {toPdfFilename(activeLetter)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={activePdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-md inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open PDF
                  </a>

                  <a
                    href={activePdfUrl}
                    download={toPdfFilename(activeLetter)}
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-md inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> Download PDF
                  </a>

                  <button
                    type="button"
                    onClick={() => handleSendSingle(activeLetter)}
                    disabled={isPending}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-xs font-bold rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {sendingSingleId === activeLetter.officerId ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Send Only This PDF
                  </button>
                </div>
              </div>

              {/* Embedded Real PDF Viewer for Single Officer */}
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-100">
                <iframe
                  key={activePdfUrl}
                  src={activePdfUrl}
                  title={`Annexure 5 PDF Preview for ${activeLetter.officerName}`}
                  className="w-full h-[780px] bg-white"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}