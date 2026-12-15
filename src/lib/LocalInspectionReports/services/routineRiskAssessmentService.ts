import { db } from "@/db";
import { riskAssessmentsRoutine, facilities } from "@/db/schema";
import { eq } from "drizzle-orm";

export interface PostInspectionRiskInput {
  facilityId: string;
  applicationId?: number | null;
  criticalDeficiencies?: number;
  majorDeficiencies?: number;
  otherDeficiencies?: number;
  overallRiskRating?: string | null;
  complianceLevel?: string | null;
  nextInspectionDate?: Date | string | null;
  sourceStage?: "RETROSPECTIVE_CATEGORIZATION" | "POST_INSPECTION_RE_CATEGORIZATION";
}

function deriveRiskRatingFromFindings(params: {
  explicitRating?: string | null;
  criticalCount: number;
  majorCount: number;
}): "C" | "B" | "A" {
  const normalized = (params.explicitRating || "").trim().toUpperCase();
  if (normalized === "C" || normalized === "B" || normalized === "A") {
    return normalized;
  }
  if (params.criticalCount > 0 || params.majorCount >= 5) {
    return "C";
  }
  if (params.majorCount > 0) {
    return "B";
  }
  return "A";
}

function deriveComplianceLevel(criticalCount: number, majorCount: number): string {
  if (criticalCount > 0) return "NON_COMPLIANT";
  if (majorCount > 0) return "PARTIAL";
  return "COMPLIANT";
}

function computeDefaultNextInspectionDate(
  riskRating: "C" | "B" | "A",
  explicitDate?: Date | string | null
): Date {
  if (explicitDate) {
    const parsed = new Date(explicitDate);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  const next = new Date();
  // Higher risk (C) -> shorter re-inspection interval (6 months); B -> 12 months; A -> 24 months
  const monthsToAdd = riskRating === "C" ? 6 : riskRating === "B" ? 12 : 24;
  next.setMonth(next.getMonth() + monthsToAdd);
  return next;
}

/**
 * Inserts a routine risk assessment record (retrospective or post-inspection)
 * and syncs the facility's current risk rating and next inspection date.
 */
export async function recordRoutineRiskAssessment(
  input: PostInspectionRiskInput
) {
  const criticalCount = Number(input.criticalDeficiencies ?? 0);
  const majorCount = Number(input.majorDeficiencies ?? 0);
  const otherCount = Number(input.otherDeficiencies ?? 0);

  const overallRiskRating = deriveRiskRatingFromFindings({
    explicitRating: input.overallRiskRating,
    criticalCount,
    majorCount,
  });

  const complianceLevel =
    input.complianceLevel || deriveComplianceLevel(criticalCount, majorCount);

  const resolvedNextDate = computeDefaultNextInspectionDate(
    overallRiskRating,
    input.nextInspectionDate
  );

  const sourceStage =
    input.sourceStage || "POST_INSPECTION_RE_CATEGORIZATION";

  const now = new Date();

  const [createdAssessment] = await db
    .insert(riskAssessmentsRoutine)
    .values({
      facilityId: input.facilityId,
      applicationId: input.applicationId ?? null,
      criticalDeficiencies: criticalCount,
      majorDeficiencies: majorCount,
      otherDeficiencies: otherCount,
      complianceLevel,
      overallRiskRating,
      nextInspectionDate: resolvedNextDate,
      status: "COMPLETED",
      sourceStage,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await db
    .update(facilities)
    .set({
      isCategorized: true,
      currentRiskRating: overallRiskRating,
      nextInspectionDate: resolvedNextDate,
      updatedAt: now,
    })
    .where(eq(facilities.id, input.facilityId));

  return createdAssessment;
}