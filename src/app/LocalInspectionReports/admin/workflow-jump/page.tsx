export const dynamic = "force-dynamic";

import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { db } from "@/db";
import { users } from "@/db/schema";
import { asc } from "drizzle-orm";
import { createClient } from "@/utils/supabase/server";
import WorkflowJumpClient from "@/components/LocalInspectionReports/admin/workflow-jump/WorkflowJumpClient";
import { searchApplicationsForJump } from "@/lib/LocalInspectionReports/admin/workflow-jump/actions";

export default async function WorkflowJumpAdminPage() {
  let actingUserId = "SYSTEM_ADMIN";
  let actingUserName = "Admin Tester";

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user?.id) {
      actingUserId = user.id;
      actingUserName = user.email || "Admin Tester";
    }
  } catch {
    // Fallback to default test actor
  }

  const [initialApplications, staffList] = await Promise.all([
    searchApplicationsForJump(""),
    db
      .select({
        id: users.id,
        name: users.name,
        role: users.role,
        division: users.division,
      })
      .from(users)
      .orderBy(asc(users.name)),
  ]);

  return (
    <main className="min-h-screen bg-slate-100 p-6 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href="/LocalInspectionReports"
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Local Inspection Hub
          </Link>
        </div>

        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Inspection Workflow Stage Controller (Rollback &amp; Fast-Forward)
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Look up any application by Application Number or ID to move it backward or forward across review desks for testing.
          </p>
        </div>

        <WorkflowJumpClient
          initialApplications={initialApplications}
          staffList={staffList}
          actingUserId={actingUserId}
          actingUserName={actingUserName}
        />
      </div>
    </main>
  );
}