"use server";

import { requireStaffRole } from "@/lib/auth/staff";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

export async function reviewSectorTag(formData: FormData) {
  const staff = await requireStaffRole(["analyst", "editor"]);
  const tagId = formData.get("tagId") as string;
  const decision = formData.get("decision") as string;
  const reason = formData.get("reason") as string | null;

  if (!tagId || !decision) {
    throw new Error("Tag ID and decision are required");
  }
  if (!["approved", "rejected", "withdrawn"].includes(decision)) {
    throw new Error("Decision must be approved, rejected, or withdrawn");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("review_sector_tag", {
    p_tag_id: tagId,
    p_actor: staff.userId,
    p_decision: decision,
    p_reason: reason || null,
  });

  if (error) throw new Error(error.message);

  revalidatePath("/admin/vault");
  revalidatePath("/admin/vault/sector-review");
}
