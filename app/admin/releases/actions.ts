"use server";

import { redirect } from "next/navigation";
import { requireStaffRole } from "@/lib/auth/staff";
import { createAdminClient } from "@/lib/supabase/admin";

export async function reviewRelease(form: FormData) {
  const staff = await requireStaffRole([]);
  const admin = createAdminClient();
  if (!admin || !staff.isPlatformAdmin) throw new Error("Administrator access required");
  const action = String(form.get("decision"));
  const fields = Object.fromEntries(["source","series","start","end","page","reported","id","reason"]
    .map(key => [key,String(form.get(key) ?? "").trim()]));
  fields.released = String(form.get("released")) + "+01:00";
  const { error } = await admin.rpc("domestic_desk", { p_actor: staff.userId, p_action: action, p_fields: fields });
  redirect("/admin/releases?result=" + (error ? "blocked" : "saved"));
}
