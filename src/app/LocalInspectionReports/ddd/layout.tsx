// src/app/LocalInspectionReports/ddd/layout.tsx
import React from "react";
import { requireRoleAccess } from "@/lib/auth/rbac";

export default async function DDDLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Restricts /LocalInspectionReports/ddd/* to Divisional Deputy Director (and Admin) only
  await requireRoleAccess(["DIVISIONAL_DEPUTY_DIRECTOR"], "/LocalInspectionReports");

  return <>{children}</>;
}