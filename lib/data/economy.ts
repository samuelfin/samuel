import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

/**
 * Datasets with at least one approved, displayable observation. This is what the
 * terminal's data-sources table reports as live, instead of a hand-kept list.
 */
export async function getLiveDatasetIds(): Promise<ReadonlySet<string>> {
  await requireUser();
  const db = await createClient();
  const { data: observed, error } = await db.from("reader_economic_observations").select("series_id").limit(5000);
  if (error || !observed?.length) return new Set();
  const seriesIds = [...new Set(observed.map((row) => row.series_id as string))];
  const { data: series, error: seriesError } = await db.from("economic_series").select("id,dataset_id").in("id", seriesIds);
  if (seriesError || !series) return new Set();
  return new Set(series.map((row) => row.dataset_id as string));
}
