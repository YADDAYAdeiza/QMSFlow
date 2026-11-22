// @/lib/LocalInspectionReports/nominationPdfGenerator.ts
import fs from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { OfficerNominationLetter } from "@/lib/LocalInspectionReports/nominationLetterBuilder";

function formatRoleLabel(role: string): string {
  if (role === "TEAM_LEADER") return "Team Leader";
  if (role === "CO_INSPECTOR") return "Co-Inspector";
  if (role === "TRAINEE_INSPECTOR") return "Trainee Inspector";
  return role;
}

// Replace characters outside standard WinAnsi so pdf-lib never throws encoding errors
function toWinAnsiSafe(input: string): string {
  return (input || "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u25AA/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");
}

function wrapLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safeText = toWinAnsiSafe(text);
  const words = safeText.replace(/\s+/g, " ").trim().split(" ");
  if (words.length === 0 || (words.length === 1 && words[0] === "")) return [""];

  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

async function tryLoadImageBytes(relativePublicPath: string): Promise<Uint8Array | null> {
  try {
    const fullPath = path.join(process.cwd(), "public", relativePublicPath);
    const buf = await fs.readFile(fullPath);
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

export async function generateNominationLetterPdf(
  letter: OfficerNominationLetter
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  // Standard A4 size in points: 595.28 x 841.89
  const page: PDFPage = pdfDoc.addPage([595.28, 841.89]);
  const { width, height } = page.getSize();

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const marginLeft = 56;
  const marginRight = 56;
  const contentWidth = width - marginLeft - marginRight;
  let y = height - 36;

  // 1. Top SOP / Annexure Header Line
  const topBarSize = 8.5;
  const leftTop = "ANNEXURE 5";
  const midTop = "NAFDAC SOP Ref Number: NAFDAC-QMS-023-03";
  const rightTop = "Internal Memo (Format)";

  page.drawText(leftTop, {
    x: marginLeft,
    y,
    size: topBarSize,
    font: fontBold,
    color: rgb(0, 0, 0),
  });
  const midWidth = fontBold.widthOfTextAtSize(midTop, topBarSize);
  page.drawText(midTop, {
    x: (width - midWidth) / 2,
    y,
    size: topBarSize,
    font: fontBold,
    color: rgb(0, 0, 0),
  });
  const rightWidth = fontBold.widthOfTextAtSize(rightTop, topBarSize);
  page.drawText(rightTop, {
    x: width - marginRight - rightWidth,
    y,
    size: topBarSize,
    font: fontBold,
    color: rgb(0, 0, 0),
  });

  y -= 24;

  // 2. NAFDAC Logo + PRS Directorate Letterhead
  const logoBytes =
    (await tryLoadImageBytes("images/nafdac-logo.jpg")) ||
    (await tryLoadImageBytes("nafdac_logo2-removebg-preview.png"));

  if (logoBytes) {
    try {
      const embeddedLogo =
        logoBytes[0] === 0xff && logoBytes[1] === 0xd8
          ? await pdfDoc.embedJpg(logoBytes)
          : await pdfDoc.embedPng(logoBytes);
      const dims = embeddedLogo.scaleToFit(54, 54);
      page.drawImage(embeddedLogo, {
        x: marginLeft,
        y: y - dims.height + 6,
        width: dims.width,
        height: dims.height,
      });
    } catch {
      // Ignore if image bytes cannot be decoded
    }
  }

  const headerLines: Array<{ text: string; font: PDFFont; size: number }> = [
    {
      text: "National Agency for Food and Drug Administration and Control (NAFDAC)",
      font: fontBold,
      size: 11.5,
    },
    {
      text: "Planning, Research and Statistics (PRS) Directorate,",
      font: fontRegular,
      size: 9.5,
    },
    {
      text: "Plot 2032, Olusegun Obasanjo Way, Zone 7, Abuja",
      font: fontRegular,
      size: 9.5,
    },
    {
      text: "prs@nafdac.gov.ng",
      font: fontRegular,
      size: 9,
    },
  ];

  let headerY = y;
  for (const hLine of headerLines) {
    const safeLine = toWinAnsiSafe(hLine.text);
    const lineWidth = hLine.font.widthOfTextAtSize(safeLine, hLine.size);
    page.drawText(safeLine, {
      x: (width - lineWidth) / 2,
      y: headerY,
      size: hLine.size,
      font: hLine.font,
      color: rgb(0, 0, 0),
    });
    headerY -= hLine.size + 4;
  }

  y = Math.min(y - 54, headerY) - 10;

  // 3. INTERNAL MEMO Title
  const memoTitle = "INTERNAL MEMO";
  const memoTitleSize = 11;
  const memoTitleWidth = fontBold.widthOfTextAtSize(memoTitle, memoTitleSize);
  const memoTitleX = (width - memoTitleWidth) / 2;
  page.drawText(memoTitle, {
    x: memoTitleX,
    y,
    size: memoTitleSize,
    font: fontBold,
    color: rgb(0, 0, 0),
  });
  page.drawLine({
    start: { x: memoTitleX, y: y - 2 },
    end: { x: memoTitleX + memoTitleWidth, y: y - 2 },
    thickness: 1,
    color: rgb(0, 0, 0),
  });

  y -= 22;

  // 4. Memo Metadata Block (From, To, ufs, Date & Ref No, Subject)
  const labelX = marginLeft;
  const colonX = marginLeft + 88;
  const valueX = marginLeft + 102;
  const bodySize = 10;

  const drawMetaRow = (
    label: string,
    value: string,
    extraRightText?: string
  ) => {
    page.drawText(toWinAnsiSafe(label), {
      x: labelX,
      y,
      size: bodySize,
      font: fontRegular,
      color: rgb(0, 0, 0),
    });
    page.drawText(":", {
      x: colonX,
      y,
      size: bodySize,
      font: fontBold,
      color: rgb(0, 0, 0),
    });

    if (extraRightText) {
      const safeLeftVal = toWinAnsiSafe(value);
      const safeRightVal = toWinAnsiSafe(extraRightText);
      page.drawText(safeLeftVal, {
        x: valueX,
        y,
        size: bodySize,
        font: fontBold,
        color: rgb(0, 0, 0),
      });
      const rightValWidth = fontBold.widthOfTextAtSize(safeRightVal, bodySize);
      page.drawText(safeRightVal, {
        x: width - marginRight - rightValWidth,
        y,
        size: bodySize,
        font: fontBold,
        color: rgb(0, 0, 0),
      });
      y -= 16;
      return;
    }

    const wrapped = wrapLines(value, fontBold, bodySize, contentWidth - 102);
    for (const line of wrapped) {
      page.drawText(line, {
        x: valueX,
        y,
        size: bodySize,
        font: fontBold,
        color: rgb(0, 0, 0),
      });
      y -= 15;
    }
  };

  drawMetaRow("From", "Director (PRS)");
  drawMetaRow("To", `${letter.officerName} (${letter.officerRank})`);
  drawMetaRow("ufs", "Director (VMAP)");
  drawMetaRow("Date & Ref No", letter.formattedDate, letter.memoRef);
  drawMetaRow(
    "Subject",
    `NOMINATION FOR FOREIGN GMP INSPECTION (${letter.batchTitle.toUpperCase()} - ${
      letter.batchReference
    })`
  );

  y -= 6;

  const drawParagraph = (text: string, bold = false, spacingAfter = 8) => {
    const fontToUse = bold ? fontBold : fontRegular;
    const wrapped = wrapLines(text, fontToUse, bodySize, contentWidth);
    for (const line of wrapped) {
      page.drawText(line, {
        x: marginLeft,
        y,
        size: bodySize,
        font: fontToUse,
        color: rgb(0, 0, 0),
      });
      y -= 14;
    }
    y -= spacingAfter;
  };

  // 5. Opening & Team Approval Sentence
  const uniqueTeammates = Array.from(
    new Map(
      letter.assignments.flatMap((a) =>
        a.teammates.map((t) => [
          `${t.name}-${t.role}`,
          `${t.name} (${t.rank}, ${formatRoleLabel(t.role)})`,
        ])
      )
    ).values()
  );
  const teamText =
    uniqueTeammates.length > 0 ? uniqueTeammates.join(", ") : "assigned team members";

  drawParagraph(
    `This is to inform you that the Director-General has approved that you and ${teamText} should conduct foreign GMP inspections in ${letter.primaryCountry}.`
  );

  // 6. Numbered Facilities List
  drawParagraph(
    "The companies to be inspected by your team are as follows:",
    false,
    4
  );

  letter.assignments.forEach((item, idx) => {
    const entryText = `${idx + 1}. ${item.companyName}, ${item.companyAddress}, ${
      item.country
    }.`;
    const wrapped = wrapLines(entryText, fontRegular, bodySize, contentWidth - 14);
    for (const line of wrapped) {
      page.drawText(line, {
        x: marginLeft + 14,
        y,
        size: bodySize,
        font: fontRegular,
        color: rgb(0, 0, 0),
      });
      y -= 13.5;
    }
    y -= 2;
  });

  y -= 4;

  drawParagraph(
    "Please contact the VMAP Directorate for confirmation of appointment with the company, and for travel arrangements, contact the Protocol Unit."
  );

  // 7. Mandatory Inspector Notes (drawn with a vector square bullet)
  drawParagraph("Further to the above, you are to note that:", false, 4);

  const notes = [
    "Foreign GMP inspection is an important conformity assessment undertaken by the Agency to safeguard public health and should be conducted with diligence.",
    "Pre-inspection briefing by the relevant inspecting Directorate(s) is mandatory before embarking on a GMP inspection.",
    "Your team is expected to submit technically sound report with evidence(s) where applicable to the VMAP Directorate and copy the NC-FGI through the PRS Directorate not later than two weeks upon return.",
    "An Inspector must possess a valid International Passport (valid for at least 6 months) and must ensure that he/she meets the relevant travel requirements of the destination country (e.g. required vaccinations with proof).",
    "An Inspector must provide Six Months' Pay Slips and Bank Account Statements (for a period to be determined by the Protocol Unit) and passport photographs (size and number to be determined by the Protocol Unit).",
    "You are expected to report back to your duty post not later than two (2) working days after arrival from the inspection.",
  ];

  for (const note of notes) {
    const wrapped = wrapLines(note, fontRegular, 9.5, contentWidth - 24);
    page.drawRectangle({
      x: marginLeft + 11,
      y: y + 1.5,
      width: 4.5,
      height: 4.5,
      color: rgb(0, 0, 0),
    });
    for (const line of wrapped) {
      page.drawText(line, {
        x: marginLeft + 22,
        y,
        size: 9.5,
        font: fontRegular,
        color: rgb(0, 0, 0),
      });
      y -= 12.5;
    }
    y -= 2;
  }

  y -= 6;

  // 8. Sign-Off & Signature Block
  page.drawText("Thank you.", {
    x: marginLeft,
    y,
    size: bodySize,
    font: fontRegular,
    color: rgb(0, 0, 0),
  });
  y -= 10;

  const sigBytes =
    (await tryLoadImageBytes("images/prs-signature.jpg")) ||
    (await tryLoadImageBytes("Signature-removebg-preview.png"));

  if (sigBytes) {
    try {
      const embeddedSig =
        sigBytes[0] === 0xff && sigBytes[1] === 0xd8
          ? await pdfDoc.embedJpg(sigBytes)
          : await pdfDoc.embedPng(sigBytes);
      const sigDims = embeddedSig.scaleToFit(120, 36);
      page.drawImage(embeddedSig, {
        x: marginLeft,
        y: y - sigDims.height,
        width: sigDims.width,
        height: sigDims.height,
      });
      y -= sigDims.height + 4;
    } catch {
      y -= 24;
    }
  } else {
    y -= 24;
  }

  page.drawText("Salihu Bello", {
    x: marginLeft,
    y,
    size: bodySize,
    font: fontRegular,
    color: rgb(0, 0, 0),
  });
  y -= 13;
  page.drawText("Director (PRS)", {
    x: marginLeft,
    y,
    size: bodySize,
    font: fontRegular,
    color: rgb(0, 0, 0),
  });

  return pdfDoc.save();
}