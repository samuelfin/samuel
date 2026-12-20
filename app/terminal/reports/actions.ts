"use server";
import { revalidatePath } from "next/cache";
import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { createClient } from "@/lib/supabase/server";

export async function saveReport(form: FormData) {
  const user = await requireTerminalUser();
  if (user.mode !== "authenticated") throw new Error("Sign in to save reports.");
  const titleValue = form.get("title"); const pathValue = form.get("path");
  const title = typeof titleValue === "string" ? titleValue.trim() : "";
  const path = typeof pathValue === "string" ? pathValue.trim() : "";
  if (!title || title.length > 160) throw new Error("Enter a title up to 160 characters.");
  if (!/^\/terminal\/[a-z0-9/_-]+$/i.test(path) || path.includes("//")) throw new Error("Choose an internal terminal report path.");
  const db = await createClient(); const { error } = await db.from("saved_reports").insert({ user_id: user.id, title, report_path: path });
  if (error) throw new Error(error.message); revalidatePath("/terminal/reports");
}

export async function removeSavedReport(form: FormData) {
  const user = await requireTerminalUser(); if (user.mode !== "authenticated") throw new Error("Sign in to manage saved reports.");
  const id = form.get("reportId"); if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid saved report.");
  const db = await createClient(); const { error } = await db.from("saved_reports").delete().eq("id", id);
  if (error) throw new Error(error.message); revalidatePath("/terminal/reports");
}
