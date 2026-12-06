// src/lib/auth/rbac.ts
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";

export type NormalizedRole =
  | "ADMIN"
  | "DIRECTOR"
  | "DIVISIONAL_DEPUTY_DIRECTOR"
  | "LOD"
  | "STAFF";

export interface UserAccessProfile {
  id: string;
  name: string;
  email: string;
  rawRole: string;
  normalizedRole: NormalizedRole;
  division: string | null;
  directorate: string | null;
  rank: string | null;
  isAdmin: boolean;
}

export function normalizeUserRole(rawRole?: string | null): NormalizedRole {
  const cleaned = (rawRole || "Staff").trim().toLowerCase();

  if (cleaned === "admin" || cleaned === "super_admin" || cleaned === "system_admin") {
    return "ADMIN";
  }

  // Check Divisional Deputy Director / DDD BEFORE Director so "Deputy Director" isn't treated as Director
  if (
    cleaned === "ddd" ||
    cleaned.includes("deputy director") ||
    cleaned.includes("divisional deputy director")
  ) {
    return "DIVISIONAL_DEPUTY_DIRECTOR";
  }

  if (cleaned === "director" || cleaned === "directorate") {
    return "DIRECTOR";
  }

  if (cleaned === "lod") {
    return "LOD";
  }

  return "STAFF";
}

export async function getAuthenticatedAccessProfile(): Promise<UserAccessProfile> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("users")
    .select("id, name, email, role, division, directorate, rank")
    .eq("id", user.id)
    .maybeSingle();

  const rawRole = profile?.role || "Staff";
  const normalizedRole = normalizeUserRole(rawRole);

  return {
    id: user.id,
    name: profile?.name || user.email || "Authenticated User",
    email: profile?.email || user.email || "",
    rawRole,
    normalizedRole,
    division: profile?.division ?? null,
    directorate: profile?.directorate ?? null,
    rank: profile?.rank ?? null,
    isAdmin: normalizedRole === "ADMIN",
  };
}

/**
 * Enforces route-level role access.
 * Admins always pass automatically.
 */
export async function requireRoleAccess(
  allowedRoles: NormalizedRole[],
  fallbackPath = "/LocalInspectionReports"
): Promise<UserAccessProfile> {
  const profile = await getAuthenticatedAccessProfile();

  if (profile.isAdmin) {
    return profile;
  }

  if (!allowedRoles.includes(profile.normalizedRole)) {
    redirect(fallbackPath);
  }

  return profile;
}