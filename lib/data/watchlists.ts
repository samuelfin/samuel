import "server-only";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export interface Watchlist { id: string; name: string; items: { id: string; companyId: string; companyName: string; slug: string }[]; }

export async function listWatchlists(): Promise<Watchlist[]> {
  const user = await requireUser();
  if (user.mode !== "authenticated") return [];
  const db = await createClient();
  const { data, error } = await db.from("watchlists").select("id,name,watchlist_items(id,company_id,companies(name,slug))").order("created_at");
  if (error) throw new Error(`Could not load watchlists: ${error.message}`);
  return data.map((list) => ({ id: list.id, name: list.name, items: (list.watchlist_items ?? []).flatMap((item) => {
    const company = Array.isArray(item.companies) ? item.companies[0] : item.companies;
    return company ? [{ id: item.id, companyId: item.company_id, companyName: company.name, slug: company.slug }] : [];
  }) }));
}
