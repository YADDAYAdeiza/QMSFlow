// src/app/LocalInspectionReports/Director/layout.tsx
import React from "react";
import { requireRoleAccess } from "@/lib/auth/rbac";

export default async function DirectorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Restricts /LocalInspectionReports/Director/* to Director and Admin only
  await requireRoleAccess(["DIRECTOR"], "/LocalInspectionReports");

  return <>{children}</>;
}