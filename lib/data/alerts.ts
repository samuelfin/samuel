import "server-only";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export interface UserAlert { id: string; alertType: string; targetName: string; condition: Record<string, unknown>; isActive: boolean; createdAt: string; }

export async function listAlerts(): Promise<UserAlert[]> {
  const user = await requireUser();
  if (user.mode !== "authenticated") return [];
  const db = await createClient();
  const { data, error } = await db.from("alerts").select("id,alert_type,target_name,condition,is_active,created_at").order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load alerts: ${error.message}`);
  return data.map((row) => ({ id: row.id, alertType: row.alert_type, targetName: row.target_name, condition: row.condition ?? {}, isActive: row.is_active, createdAt: row.created_at }));
}
