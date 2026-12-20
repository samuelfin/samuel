"use server";
import { revalidatePath } from "next/cache";
import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { createClient } from "@/lib/supabase/server";
function value(form: FormData, key: string): string { const item = form.get(key); return typeof item === "string" ? item.trim() : ""; }
function uuid(input: string): boolean { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input); }
async function signedIn() { const user = await requireTerminalUser(); if (user.mode !== "authenticated") throw new Error("Sign in to use watchlists."); return user; }
export async function createWatchlist(form: FormData) {
  const user = await signedIn(); const name = value(form, "name") || "My watchlist";
  if (name.length > 80) throw new Error("Watchlist name must be 80 characters or fewer.");
  const db = await createClient(); const { data, error } = await db.from("watchlists").insert({ user_id: user.id, name }).select("id").single();
  if (error) throw new Error(error.message); revalidatePath("/terminal/watchlists"); return data.id;
}
export async function addWatchlistItem(form: FormData) {
  await signedIn(); const watchlistId = value(form, "watchlistId"); const companyId = value(form, "companyId");
  if (!uuid(watchlistId) || !uuid(companyId)) throw new Error("Choose a valid company and watchlist.");
  const db = await createClient(); const { error } = await db.from("watchlist_items").insert({ watchlist_id: watchlistId, company_id: companyId });
  if (error) throw new Error(error.message); revalidatePath("/terminal/watchlists");
}
export async function removeWatchlistItem(form: FormData) {
  await signedIn(); const id = value(form, "itemId"); if (!uuid(id)) throw new Error("Invalid watchlist item.");
  const db = await createClient(); const { error } = await db.from("watchlist_items").delete().eq("id", id);
  if (error) throw new Error(error.message); revalidatePath("/terminal/watchlists");
}
export async function deleteWatchlist(form: FormData) {
  await signedIn(); const id = value(form, "watchlistId"); if (!uuid(id)) throw new Error("Invalid watchlist.");
  const db = await createClient(); const { error } = await db.from("watchlists").delete().eq("id", id);
  if (error) throw new Error(error.message); revalidatePath("/terminal/watchlists");
}
