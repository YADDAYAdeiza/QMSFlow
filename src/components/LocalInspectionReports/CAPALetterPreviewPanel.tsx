"use client";

import React, { useMemo } from "react";
import { PDFViewer } from "@react-pdf/renderer";
import CAPALetterView from "./CAPALetterView";

interface CAPALetterPreviewPanelProps {
  applicationId: string;
  companyName: string;
  facilityAddress: string;
  checklistSnapshot?: any;
}

export default function CAPALetterPreviewPanel({
  applicationId,
  companyName,
  facilityAddress,
  checklistSnapshot,
}: CAPALetterPreviewPanelProps) {
  const letterData = useMemo(() => {
    return {
      ...(checklistSnapshot || {}),
      applicationId,
      effectiveCompanyName:
        checklistSnapshot?.inspected_site_name ||
        checklistSnapshot?.company_name ||
        companyName,
      effectiveAddress:
        facilityAddress ||
        checklistSnapshot?.inspected_site_address ||
        checklistSnapshot?.facilityAddress,
      referenceNumber:
        checklistSnapshot?.report_doc_number ||
        (applicationId ? `NAFDAC/VMAP/${applicationId}` : undefined),
      observations: checklistSnapshot?.observations || [],
      logoSrc: "/nafdac_logo2-removebg-preview.png",
      signatureSrc: "/Waheed_Proportional-removebg-preview.png",
    };
  }, [applicationId, companyName, facilityAddress, checklistSnapshot]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2 text-xs text-amber-950">
        <span>
          <strong>Director Preview:</strong> This shows the CAPA Directive Letter PDF that will be generated and emailed upon final CAPA sign-off.
        </span>
      </div>

      <div className="w-full h-[680px] rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
        <PDFViewer width="100%" height="100%" showToolbar={true}>
          <CAPALetterView data={letterData} />
        </PDFViewer>
      </div>
    </div>
  );
}