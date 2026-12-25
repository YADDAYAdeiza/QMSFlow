export type RiskRating = "A" | "B" | "C";
export type AssessmentMode = "RETROSPECTIVE_BASELINE" | "POST_INSPECTION";

export interface NextInspectionCalculation {
  intervalMonths: number;
  anchorDateIso: string;
  anchoredTo: "LAST_INSPECTION" | "ASSESSMENT_DATE";
  candidateDateIso: string;
  nextInspectionDateIso: string;
  isOverdue: boolean;
  overdueDays: number;
}

export function getTierIntervalMonths(rating: RiskRating): number {
  switch (rating) {
    case "C":
      return 12;
    case "B":
      return 24;
    case "A":
    default:
      return 36;
  }
}

export function getInspectionFrequencyLabel(rating: RiskRating): string {
  switch (rating) {
    case "C":
      return "Increased Frequency (< 12 months)";
    case "B":
      return "Moderate Frequency (12 to 24 months)";
    case "A":
    default:
      return "Reduced Frequency (24 to 36 months)";
  }
}

function parseValidDate(value?: string | Date | null): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function addMonthsUtc(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();

  const targetMonthIndex = month + months;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;

  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0)
  ).getUTCDate();

  return new Date(
    Date.UTC(targetYear, targetMonth, Math.min(day, lastDayOfTargetMonth))
  );
}

export function computeNextInspectionSchedule(params: {
  rating: RiskRating;
  lastInspectionDate?: string | Date | null;
  referenceDate?: string | Date | null;
  clampOverdueToReference?: boolean;
}): NextInspectionCalculation {
  const intervalMonths = getTierIntervalMonths(params.rating);
  const refDate = parseValidDate(params.referenceDate) ?? new Date();
  const refDayStart = new Date(
    Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate())
  );

  const lastInsp = parseValidDate(params.lastInspectionDate);
  const anchoredTo: NextInspectionCalculation["anchoredTo"] = lastInsp
    ? "LAST_INSPECTION"
    : "ASSESSMENT_DATE";
  const anchorDate = lastInsp ?? refDayStart;

  const candidateDate = addMonthsUtc(anchorDate, intervalMonths);
  const diffMs = refDayStart.getTime() - candidateDate.getTime();
  const isOverdue = diffMs > 0;
  const overdueDays = isOverdue ? Math.ceil(diffMs / (1000 * 60 * 60 * 24)) : 0;

  const nextInspectionDate =
    isOverdue && params.clampOverdueToReference !== false
      ? refDayStart
      : candidateDate;

  return {
    intervalMonths,
    anchorDateIso: anchorDate.toISOString(),
    anchoredTo,
    candidateDateIso: candidateDate.toISOString(),
    nextInspectionDateIso: nextInspectionDate.toISOString(),
    isOverdue,
    overdueDays,
  };
}