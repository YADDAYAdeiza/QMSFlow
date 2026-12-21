import nodemailer from "nodemailer";
import { db } from "@/db";
import {
  companies,
  facilities,
  inspectionSchedulesRoutine,
  inspectionTeamAssignmentsRoutine,
  scheduleBatchesRoutine,
  users,
} from "@/db/schema";
import { eq, inArray } from "drizzle-orm";
import { sendOversightEmail } from "../utils/mail";

export interface RoutineApprovalMailResult {
  sent: number;
  skipped: number;
  failed: number;
  errors: string[];
  oversightNotified?: boolean;
}

function createTransport() {
  const senderEmail = process.env.SMTP_USER;
  const senderPass = process.env.SMTP_PASS;
  if (!senderEmail || !senderPass) {
    return null;
  }

  return {
    senderEmail,
    transporter: nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: parseInt(process.env.SMTP_PORT || "465", 10),
      secure: true,
      auth: {
        user: senderEmail,
        pass: senderPass,
      },
      tls: {
        ciphers: "SSLv3",
        rejectUnauthorized: false,
      },
    }),
  };
}

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "TBD";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
}

function buildInspectorCardHtml(params: {
  inspectorName: string;
  roleLabel: string;
  companyName: string;
  facilityName: string;
  facilityAddress: string;
  inspectionLabel: string;
  scheduledDate: string;
  batchReference: string;
  workspaceUrl: string;
}): string {
  return `
    <div style="font-family: Arial, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: #065f46; color: #ffffff; padding: 16px 20px;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.9;">
          NAFDAC • VMAP Directorate
        </div>
        <div style="font-size: 17px; font-weight: 700; margin-top: 4px;">
          Routine GMP Inspection Assigned
        </div>
      </div>

      <div style="padding: 20px; font-size: 13px; line-height: 1.55;">
        <p style="margin: 0 0 12px 0;">Hello ${params.inspectorName},</p>
        <p style="margin: 0 0 16px 0; color: #334155;">
          The Director has approved your routine inspection schedule as <strong>${params.roleLabel}</strong>.
        </p>

        <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px 16px; margin-bottom: 18px;">
          <div style="font-size: 11px; font-family: monospace; color: #065f46; font-weight: 700;">
            ${params.inspectionLabel.toUpperCase()} • ${params.batchReference}
          </div>
          <div style="font-size: 16px; font-weight: 700; color: #0f172a; margin-top: 4px;">
            ${params.companyName}
          </div>
          <div style="font-size: 12px; color: #475569; margin-top: 2px;">
            ${params.facilityName}${params.facilityAddress ? ` — ${params.facilityAddress}` : ""}
          </div>
          <div style="font-size: 12px; color: #0f172a; margin-top: 10px;">
            <strong>Inspection Date:</strong> ${params.scheduledDate}
          </div>
        </div>

        <a
          href="${params.workspaceUrl}"
          style="display: inline-block; background: #059669; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 11px 20px; border-radius: 8px;"
        >
          Open Inspection Checklist
        </a>
      </div>
    </div>
  `;
}

export async function sendRoutineBatchApprovalEmails(
  batchId: string,
  options?: { notifyOversight?: boolean; remarks?: string }
): Promise<RoutineApprovalMailResult> {
  const result: RoutineApprovalMailResult = {
    sent: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  };

  const transportConfig = createTransport();
  if (!transportConfig) {
    result.errors.push("SMTP credentials are misconfigured.");
    return result;
  }

  const [batch] = await db
    .select({
      id: scheduleBatchesRoutine.id,
      batchReference: scheduleBatchesRoutine.batchReference,
    })
    .from(scheduleBatchesRoutine)
    .where(eq(scheduleBatchesRoutine.id, batchId))
    .limit(1);

  if (!batch) {
    result.errors.push(`Routine batch ${batchId} not found.`);
    return result;
  }

  const schedules = await db
    .select({
      scheduleId: inspectionSchedulesRoutine.id,
      scheduledDate: inspectionSchedulesRoutine.scheduledDate,
      details: inspectionSchedulesRoutine.details,
      facilityName: facilities.name,
      facilityAddress: facilities.address,
      companyName: companies.name,
    })
    .from(inspectionSchedulesRoutine)
    .innerJoin(facilities, eq(inspectionSchedulesRoutine.facilityId, facilities.id))
    .leftJoin(companies, eq(facilities.companyId, companies.id))
    .where(eq(inspectionSchedulesRoutine.batchId, batchId));

  if (schedules.length === 0) {
    return result;
  }

  const assignments = await db
    .select({
      scheduleId: inspectionTeamAssignmentsRoutine.scheduleId,
      role: inspectionTeamAssignmentsRoutine.role,
      inspectorName: users.name,
      inspectorEmail: users.email,
    })
    .from(inspectionTeamAssignmentsRoutine)
    .innerJoin(users, eq(inspectionTeamAssignmentsRoutine.inspectorId, users.id))
    .where(
      inArray(
        inspectionTeamAssignmentsRoutine.scheduleId,
        schedules.map((s) => s.scheduleId)
      )
    );

  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL || "https://qms-flow.vercel.app"
  ).replace(/\/+$/, "");
  const scheduleMap = new Map(schedules.map((s) => [s.scheduleId, s]));

  for (const assignment of assignments) {
    const email = assignment.inspectorEmail?.trim();
    const sch = scheduleMap.get(assignment.scheduleId);
    if (!email || !sch) {
      result.skipped += 1;
      continue;
    }

    let inspectionLabel = "Routine GMP Inspection";
    if (sch.details) {
      try {
        const parsed =
          typeof sch.details === "string" ? JSON.parse(sch.details) : sch.details;
        if (parsed?.inspectionType) {
          inspectionLabel = String(parsed.inspectionType);
        }
      } catch {
        // fallback to default label
      }
    }

    const companyName = sch.companyName || sch.facilityName || "Registered Facility";
    const facilityName = sch.facilityName || companyName;
    const formattedDate = formatDate(sch.scheduledDate);
    const roleLabel = String(assignment.role || "INSPECTOR").replace(/_/g, " ");
    const workspaceUrl = `${appUrl}/LocalInspectionReports/routine-workspace/${sch.scheduleId}`;

    try {
      await transportConfig.transporter.sendMail({
        from: `"VMAP Digital Portal" <${transportConfig.senderEmail}>`,
        to: email,
        subject: `Routine Inspection: ${companyName} (${formattedDate})`,
        text: [
          `Hello ${assignment.inspectorName || "Inspector"},`,
          `Role: ${roleLabel}`,
          `Company: ${companyName}`,
          `Facility: ${facilityName}`,
          `Inspection Type: ${inspectionLabel}`,
          `Date: ${formattedDate}`,
          `Open Inspection Checklist: ${workspaceUrl}`,
        ].join("\n"),
        html: buildInspectorCardHtml({
          inspectorName: assignment.inspectorName || "Inspector",
          roleLabel,
          companyName,
          facilityName,
          facilityAddress: sch.facilityAddress || "",
          inspectionLabel,
          scheduledDate: formattedDate,
          batchReference: batch.batchReference,
          workspaceUrl,
        }),
      });
      result.sent += 1;
    } catch (err: any) {
      result.failed += 1;
      result.errors.push(`${email}: ${err?.message || "send failed"}`);
    }
  }

  if (options?.notifyOversight) {
    const first = schedules[0];
    const oversightRes = await sendOversightEmail({
      appNumber: batch.batchReference,
      type: "Routine GMP Inspection Schedule Approved",
      companyName: first?.companyName || `${schedules.length} Routine Facilities`,
      facilityName: first?.facilityName || "Approved Routine Batch",
      lodRemarks: options.remarks,
      emailTitle: "Routine Batch Approved & Dispatched",
    });
    result.oversightNotified = Boolean(oversightRes?.success);
  }

  return result;
}