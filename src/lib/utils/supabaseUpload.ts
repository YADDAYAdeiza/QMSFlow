import { createClient } from "@/utils/supabase/client";

export const DOCUMENTS_BUCKET = "documents";

export type CompanySubFolder =
  | "01_Local_Inspection_Reports"
  | "02_Dossiers"
  | "03_Certificates"
  | "04_Correspondence"
  | "05_CAPA_Evidence"
  | "06_Facility_Verification";

const sanitizeSegment = (val: string) =>
  val.trim().replace(/[^a-zA-Z0-9_-]/g, "_");

const sanitizeFileName = (fileName: string) =>
  fileName.trim().replace(/[^a-zA-Z0-9_.-]/g, "_");

/**
 * Constructs standardized, safe storage paths inside the `documents` bucket.
 * Path structure: companies/{companyId}/{applicationId}/{folder}/{fileName}
 */
export function buildCompanyFilePath(
  companyId: string | null | undefined,
  folder: CompanySubFolder,
  fileName: string,
  applicationId?: string,
  companyName?: string
): string {
  let companyFolder = "Unassigned_Company";
  if (companyId) {
    companyFolder = sanitizeSegment(String(companyId));
  } else if (companyName && companyName.trim() !== "") {
    companyFolder = sanitizeSegment(companyName);
  }

  const cleanAppId = applicationId ? sanitizeSegment(applicationId) : "New_Intake";
  const cleanFileName = sanitizeFileName(fileName);

  return `companies/${companyFolder}/${cleanAppId}/${folder}/${cleanFileName}`;
}

/**
 * Constructs storage paths for routine GMP reports (no applicationId).
 * Path structure: routine-gmp-reports/{facilityId}/{scheduleId}/{fileName}
 */
export function buildRoutineReportFilePath(params: {
  facilityId: string;
  scheduleId: string;
  fileName?: string;
}): string {
  const cleanFacilityId = sanitizeSegment(params.facilityId);
  const cleanScheduleId = sanitizeSegment(params.scheduleId);
  const cleanFileName = sanitizeFileName(
    params.fileName || "routine-gmp-report.pdf"
  );

  return `routine-gmp-reports/${cleanFacilityId}/${cleanScheduleId}/${cleanFileName}`;
}

export function getStoragePublicUrl(bucketName: string, path: string): string {
  const supabase = createClient();
  const { data } = supabase.storage.from(bucketName).getPublicUrl(path);
  return data.publicUrl;
}

/**
 * Primary function for uploading any file/document to the `documents` bucket.
 */
export async function uploadDossierFile(
  file: File | Blob,
  path: string
): Promise<string> {
  const supabase = createClient();

  const { data, error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .upload(path, file, {
      cacheControl: "3600",
      upsert: true,
      contentType: file.type || "application/pdf",
    });

  if (error) {
    throw error;
  }

  return getStoragePublicUrl(DOCUMENTS_BUCKET, data.path);
}

/**
 * Uploads a routine GMP inspection PDF to `documents` and returns the object path
 * (store this path in `local_inspection_reports.report_url` / `details.reportStoragePath`).
 */
export async function uploadRoutineReportFile(params: {
  facilityId: string;
  scheduleId: string;
  file: File | Blob;
  fileName?: string;
}): Promise<string> {
  const supabase = createClient();
  const path = buildRoutineReportFilePath(params);

  const { data, error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .upload(path, params.file, {
      cacheControl: "3600",
      upsert: true,
      contentType: params.file.type || "application/pdf",
    });

  if (error) {
    throw error;
  }

  return data.path;
}

/**
 * Alias export to support existing components like GMPReportWorkspace.tsx
 */
export const uploadDossierPdf = uploadDossierFile;