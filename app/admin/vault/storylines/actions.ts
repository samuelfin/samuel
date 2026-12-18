"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requestSectorStoryline } from "@/lib/ai/sector-storyline";
import { requireStaffRole } from "@/lib/auth/staff";

const KNOWN_ERRORS: Record<string, string> = {
  "Sector storylines are switched off.": "switched_off",
  "Choose a valid sector.": "invalid_sector",
};

export async function requestStoryline(formData: FormData): Promise<void> {
  // Outside the try: an auth redirect must not be swallowed as a request error.
  await requireStaffRole(["analyst", "editor"]);
  let target: string;
  try {
    const result = await requestSectorStoryline(formData.get("sectorId"));
    target = `/admin/vault/storylines?outcome=${result.outcome}`;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    target = `/admin/vault/storylines?error=${KNOWN_ERRORS[message] ?? "failed"}`;
  }
  revalidatePath("/admin/vault/storylines");
  redirect(target);
}
