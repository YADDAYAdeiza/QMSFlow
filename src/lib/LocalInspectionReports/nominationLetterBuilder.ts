// @/lib/LocalInspectionReports/nominationLetterBuilder.ts
import { format, parseISO } from "date-fns";

export interface NominatedAssignmentDetail {
  scheduleId: string;
  companyName: string;
  companyAddress: string;
  country: string;
  scheduledDate: string;
  inspectionType: string;
  role: "TEAM_LEADER" | "CO_INSPECTOR" | "TRAINEE_INSPECTOR" | string;
  teammates: Array<{
    name: string;
    rank: string;
    role: string;
  }>;
}

export interface OfficerNominationLetter {
  officerId: string;
  officerName: string;
  officerRank: string;
  officerEmail: string;
  memoRef: string;
  formattedDate: string;
  batchTitle: string;
  batchReference: string;
  primaryCountry: string;
  assignments: NominatedAssignmentDetail[];
  htmlContent: string;
  textContent: string;
  attachmentFilename: string;
}

function formatRoleLabel(role: string): string {
  if (role === "TEAM_LEADER") return "Team Leader";
  if (role === "CO_INSPECTOR") return "Co-Inspector";
  if (role === "TRAINEE_INSPECTOR") return "Trainee Inspector";
  return role;
}

export function buildOfficerNominationLetter(params: {
  batchId: string;
  batchReference: string;
  batchTitle: string;
  officerId: string;
  officerName: string;
  officerRank: string;
  officerEmail: string;
  indexNumber: number;
  assignments: NominatedAssignmentDetail[];
  issueDate?: Date;
}): OfficerNominationLetter {
  const {
    batchReference,
    batchTitle,
    officerId,
    officerName,
    officerRank,
    officerEmail,
    indexNumber,
    assignments,
    issueDate = new Date(),
  } = params;

  const formattedDate = format(issueDate, "do MMMM yyyy");
  const cleanBatchTag = (batchReference || "BATCH")
    .replace(/[^A-Za-z0-9-]/g, "-")
    .toUpperCase();
  const memoRef = `NAFDAC/PRS/FGMPI/${cleanBatchTag}/${String(indexNumber).padStart(
    3,
    "0"
  )}`;

  const countries = Array.from(
    new Set(
      assignments
        .map((a) => (a.country || "").trim())
        .filter((c) => c && c.toLowerCase() !== "unspecified country")
    )
  );
  const primaryCountry =
    countries.length > 0 ? countries.join(" & ") : "designated foreign jurisdiction(s)";

  // Collect unique teammates across the officer's assignments
  const teammateMap = new Map<string, { name: string; rank: string; role: string }>();
  for (const item of assignments) {
    for (const tm of item.teammates) {
      if (!teammateMap.has(`${tm.name}-${tm.role}`)) {
        teammateMap.set(`${tm.name}-${tm.role}`, tm);
      }
    }
  }
  const teammatesList = Array.from(teammateMap.values());
  const teamSummary =
    teammatesList.length > 0
      ? teammatesList
          .map((t) => `${t.name} (${t.rank}, ${formatRoleLabel(t.role)})`)
          .join(", ")
      : "assigned team members";

  const facilitiesHtml = assignments
    .map(
      (item, idx) =>
        `<li><strong>${item.companyName}</strong>, ${item.companyAddress}, ${
          item.country
        } <em>(Scheduled: ${item.scheduledDate || "TBD"} — ${item.inspectionType})</em></li>`
    )
    .join("");

  const facilitiesText = assignments
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.companyName}, ${item.companyAddress}, ${item.country} (Date: ${
          item.scheduledDate || "TBD"
        } | ${item.inspectionType})`
    )
    .join("\n");

  const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${memoRef} - Nomination Letter</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #111827; line-height: 1.55; margin: 32px; font-size: 13px; }
  .header-banner { border: 1px solid #111827; padding: 8px 12px; margin-bottom: 18px; font-size: 11px; display: flex; justify-content: space-between; }
  .agency-title { text-align: center; margin-bottom: 18px; }
  .agency-title h1 { font-size: 16px; margin: 0; text-transform: uppercase; }
  .agency-title p { font-size: 12px; margin: 3px 0 0; color: #374151; }
  .memo-heading { text-align: center; font-weight: bold; text-decoration: underline; font-size: 14px; margin: 16px 0; }
  .meta-grid { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 12px; }
  .meta-grid td { padding: 4px 6px; vertical-align: top; }
  .meta-label { font-weight: bold; width: 140px; }
  .subject-line { font-weight: bold; text-transform: uppercase; border-top: 1px solid #d1d5db; border-bottom: 1px solid #d1d5db; padding: 8px 4px; margin: 14px 0; }
  ol { padding-left: 20px; }
  li { margin-bottom: 6px; }
  .notes-list { padding-left: 20px; }
  .notes-list li { margin-bottom: 8px; }
  .sign-off { margin-top: 28px; }
  .dg-note { margin-top: 16px; font-size: 11px; color: #065f46; background: #ecfdf5; border: 1px solid #a7f3d0; padding: 8px 10px; border-radius: 4px; }
</style>
</head>
<body>
  <div class="header-banner">
    <span><strong>ANNEXURE 5</strong> — Internal Memo (Format)</span>
    <span>SOP Ref: NAFDAC-QMS-023-03</span>
  </div>

  <div class="agency-title">
    <h1>National Agency for Food and Drug Administration and Control (NAFDAC)</h1>
    <p>Planning, Research and Statistics (PRS) Directorate, Plot 2032, Olusegun Obasanjo Way, Zone 7, Abuja</p>
  </div>

  <div class="memo-heading">INTERNAL MEMO</div>

  <table class="meta-grid">
    <tr>
      <td class="meta-label">From:</td>
      <td>Director (PRS) &nbsp;|&nbsp; <em>prs@nafdac.gov.ng</em></td>
      <td class="meta-label">Date:</td>
      <td>${formattedDate}</td>
    </tr>
    <tr>
      <td class="meta-label">To:</td>
      <td>${officerName} (${officerRank})</td>
      <td class="meta-label">Ref No:</td>
      <td>${memoRef}</td>
    </tr>
    <tr>
      <td class="meta-label">Through:</td>
      <td colspan="3">Director (VMAP)</td>
    </tr>
  </table>

  <div class="subject-line">
    Subject: NOMINATION FOR FOREIGN GMP INSPECTION (${batchTitle.toUpperCase()} — ${batchReference})
  </div>

  <p>
    This is to inform you that the Director-General has approved that you and ${teamSummary} should conduct foreign GMP inspections in ${primaryCountry}.
  </p>

  <p>The companies/facilities to be inspected by your team are as follows:</p>
  <ol>${facilitiesHtml}</ol>

  <p>
    Please contact the VMAP Directorate for confirmation of appointment with the company, and for travel arrangements, contact the Protocol Unit.
  </p>

  <p><strong>Further to the above, you are to note that:</strong></p>
  <ol class="notes-list">
    <li>Foreign GMP inspection is an important conformity assessment undertaken by the Agency to safeguard public health and should be conducted with diligence.</li>
    <li>Pre-inspection briefing by the relevant inspecting Directorate(s) is mandatory before embarking on a GMP inspection.</li>
    <li>Your team is expected to submit technically sound report with evidence(s) where applicable to the VMAP Directorate and copy the NC-FGI through the PRS Directorate not later than two weeks upon return.</li>
    <li>An Inspector must possess a valid International Passport (valid for at least 6 months) and must ensure that he/she meets the relevant travel requirements of the destination country (e.g. required vaccinations with proof).</li>
    <li>An Inspector must provide Six Months&apos; Pay Slips and Bank Account Statements (for a period to be determined by the Protocol Unit) and passport photographs (size and number to be determined by the Protocol Unit).</li>
    <li>You are expected to report back to your duty post not later than two (2) working days after arrival from the inspection.</li>
  </ol>

  <div class="sign-off">
    <p>Thank you.</p>
    <p style="margin-top: 20px;">
      <strong>Salihu Bello</strong><br/>
      Director (PRS)
    </p>
    <div class="dg-note">
      Cleared with Director-General Authorization (Ref: /DG_SIGN • Intended Recipient: ${officerEmail})
    </div>
  </div>
</body>
</html>`;

  const textContent = `ANNEXURE 5 | SOP Ref: NAFDAC-QMS-023-03
NATIONAL AGENCY FOR FOOD AND DRUG ADMINISTRATION AND CONTROL (NAFDAC)
Planning, Research and Statistics (PRS) Directorate, Plot 2032, Olusegun Obasanjo Way, Zone 7, Abuja

INTERNAL MEMO
From: Director (PRS) (prs@nafdac.gov.ng)
To: ${officerName} (${officerRank})
Through: Director (VMAP)
Date: ${formattedDate}
Ref No: ${memoRef}
Subject: NOMINATION FOR FOREIGN GMP INSPECTION (${batchTitle} - ${batchReference})

This is to inform you that the Director-General has approved that you and ${teamSummary} should conduct foreign GMP inspections in ${primaryCountry}.

The companies/facilities to be inspected by your team are as follows:
${facilitiesText}

Please contact the VMAP Directorate for confirmation of appointment with the company, and for travel arrangements, contact the Protocol Unit.

Further to the above, you are to note that:
1. Foreign GMP inspection is an important conformity assessment undertaken by the Agency to safeguard public health and should be conducted with diligence.
2. Pre-inspection briefing by the relevant inspecting Directorate(s) is mandatory before embarking on a GMP inspection.
3. Your team is expected to submit technically sound report with evidence(s) where applicable to the VMAP Directorate and copy the NC-FGI through the PRS Directorate not later than two weeks upon return.
4. An Inspector must possess a valid International Passport (valid for at least 6 months) and must ensure that he/she meets the relevant travel requirements of the destination country (e.g. required vaccinations with proof).
5. An Inspector must provide Six Months' Pay Slips and Bank Account Statements (for a period to be determined by the Protocol Unit) and passport photographs (size and number to be determined by the Protocol Unit).
6. You are expected to report back to your duty post not later than two (2) working days after arrival from the inspection.

Thank you.

Salihu Bello
Director (PRS)`;

  return {
    officerId,
    officerName,
    officerRank,
    officerEmail,
    memoRef,
    formattedDate,
    batchTitle,
    batchReference,
    primaryCountry,
    assignments,
    htmlContent,
    textContent,
    attachmentFilename: `${memoRef.replace(/\//g, "_")}.html`,
  };
}