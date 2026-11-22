// @/app/api/LocalInspectionReports/PRS/schedule/disseminate-letters/route.ts
import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { db } from "@/db";
import { scheduleBatches } from "@/db/schema";
import { eq } from "drizzle-orm";
import { prsInspectionWorkflow } from "@/config/workflows/prsInspectionWorkflow";
import { generateNominationLetterPdf } from "@/lib/LocalInspectionReports/nominationPdfGenerator";
import type { OfficerNominationLetter } from "@/lib/LocalInspectionReports/nominationLetterBuilder";

const DEV_TEST_RECIPIENT = "hiscript@gmail.com";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { batchId, letters, userId, userRole } = body as {
      batchId?: string;
      letters?: OfficerNominationLetter[];
      userId?: string;
      userRole?: string;
    };

    if (!batchId || !Array.isArray(letters) || letters.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Batch ID and at least one nomination letter are required.",
        },
        { status: 400 }
      );
    }

    const [batch] = await db
      .select()
      .from(scheduleBatches)
      .where(eq(scheduleBatches.id, batchId))
      .limit(1);

    if (!batch) {
      return NextResponse.json(
        { success: false, error: "Schedule batch not found." },
        { status: 404 }
      );
    }

    const isDgApproved =
      batch.status === prsInspectionWorkflow.statuses.APPROVED ||
      batch.status === prsInspectionWorkflow.statuses.COMPLETED ||
      batch.currentPoint ===
        prsInspectionWorkflow.steps.NOMINATION_DISSEMINATION.currentPoint;

    if (!isDgApproved) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Nomination letters can only be disseminated after Director General approval.",
        },
        { status: 403 }
      );
    }

    const smtpHost = process.env.SMTP_HOST || process.env.MAIL_HOST;
    const smtpPort = Number(process.env.SMTP_PORT || process.env.MAIL_PORT || 587);
    const smtpUser = process.env.SMTP_USER || process.env.MAIL_USER;
    const smtpPass = process.env.SMTP_PASS || process.env.MAIL_PASS;
    const fromAddress =
      process.env.MAIL_FROM || smtpUser || "prs@nafdac.gov.ng";

    let transporter: nodemailer.Transporter | null = null;
    if (smtpHost && smtpUser && smtpPass) {
      transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
    }

    const dispatches: Array<{
      officerId: string;
      officerName: string;
      intendedEmail: string;
      deliveredTo: string;
      memoRef: string;
      pdfFilename: string;
      mailSent: boolean;
    }> = [];

    for (const letter of letters) {
      const pdfBytes = await generateNominationLetterPdf(letter);
      const pdfFilename = `${(letter.memoRef || "NOMINATION").replace(
        /\//g,
        "_"
      )}.pdf`;
      const subject = `NOMINATION FOR FOREIGN GMP INSPECTION (${letter.batchTitle} — ${letter.batchReference})`;

      let mailSent = false;
      if (transporter) {
        await transporter.sendMail({
          from: `"NAFDAC PRS Directorate" <${fromAddress}>`,
          to: DEV_TEST_RECIPIENT,
          subject: `[DEV TEST -> ${letter.officerEmail || letter.officerName}] ${subject}`,
          text: `DEVELOPMENT MODE: This email is restricted to ${DEV_TEST_RECIPIENT}.\nIntended Nominated Officer: ${letter.officerName} (${letter.officerRank}) <${letter.officerEmail}>\nAttached PDF: ${pdfFilename}\n\n${letter.textContent}`,
          html: `<p><strong>DEV TEST MODE:</strong> Restricted to <strong>${DEV_TEST_RECIPIENT}</strong>.</p><p>Intended Nominated Officer: <strong>${letter.officerName}</strong> (${letter.officerRank}) — <em>${letter.officerEmail}</em></p><p>Please find the official Annexure 5 nomination letter attached as <strong>${pdfFilename}</strong>.</p>`,
          attachments: [
            {
              filename: pdfFilename,
              content: Buffer.from(pdfBytes),
              contentType: "application/pdf",
            },
          ],
        });
        mailSent = true;
      }

      dispatches.push({
        officerId: letter.officerId,
        officerName: letter.officerName,
        intendedEmail: letter.officerEmail,
        deliveredTo: DEV_TEST_RECIPIENT,
        memoRef: letter.memoRef,
        pdfFilename,
        mailSent,
      });
    }

    const now = new Date();
    const currentHistory = Array.isArray(batch.history) ? batch.history : [];
    const nextStep = prsInspectionWorkflow.steps.NOMINATION_DISSEMINATION;

    const historyEntry = {
      action: "NOMINATION_LETTERS_DISSEMINATED",
      actorRole: userRole || "Director PRS",
      actorId: userId || "PRS_DIRECTOR",
      comments: `Disseminated ${dispatches.length} PDF nomination letter(s) (restricted to ${DEV_TEST_RECIPIENT}).`,
      dispatches,
      timestamp: now.toISOString(),
    };

    await db
      .update(scheduleBatches)
      .set({
        currentPoint: nextStep.currentPoint,
        history: [...currentHistory, historyEntry],
        updatedAt: now,
      })
      .where(eq(scheduleBatches.id, batchId));

    return NextResponse.json({
      success: true,
      testRecipient: DEV_TEST_RECIPIENT,
      dispatchedCount: dispatches.length,
      smtpConfigured: Boolean(transporter),
      dispatches,
      message: transporter
        ? `Sent ${dispatches.length} PDF nomination letter attachment(s) to ${DEV_TEST_RECIPIENT}.`
        : `Generated ${dispatches.length} PDF nomination letter(s) for ${DEV_TEST_RECIPIENT} (configure SMTP_HOST/SMTP_USER/SMTP_PASS to send live emails).`,
    });
  } catch (error: any) {
    console.error("Disseminate Letters Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Failed to disseminate nomination letters.",
      },
      { status: 500 }
    );
  }
}