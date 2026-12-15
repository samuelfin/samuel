import "server-only";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export interface SavedReport { id: string; title: string; path: string; createdAt: string; }

export async function listSavedReports(): Promise<SavedReport[]> {
  const user = await requireUser();
  if (user.mode !== "authenticated") return [];
  const db = await createClient();
  const { data, error } = await db.from("saved_reports").select("id,title,report_path,created_at").order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load saved reports: ${error.message}`);
  return data.map((row) => ({ id: row.id, title: row.title, path: row.report_path, createdAt: row.created_at }));
}
