import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { PROVIDERS, notConnected, type ProviderId } from "@/lib/providers/registry";
import { INDICATORS, type IndicatorDefinition } from "@/lib/catalog/indicators";
import { unavailable, type DataResult, type Observation } from "@/lib/market-data/types";

export interface IndicatorRow {
  definition: IndicatorDefinition;
  latest: DataResult<Observation>;
}

interface ReaderObservationRow {
  series_id: string;
  provider_id: string;
  unit: string;
  magnitude: string | null;
  period_start: string;
  period_end: string;
  value: string | number;
  published_at: string | null;
  retrieved_at: string;
  source_uri: string | null;
}

/**
 * Latest approved, displayable observation per indicator, read through the same
 * reader view as the public site, so row-level security and display rights apply.
 * An indicator with nothing approved stays "not connected"; a failed query is
 * reported per indicator as a provider error rather than as an empty feed.
 */
export async function getIndicatorRows(ids?: readonly string[]): Promise<IndicatorRow[]> {
  await requireUser();
  const definitions = ids ? INDICATORS.filter((i) => ids.includes(i.id)) : INDICATORS;
  if (!definitions.length) return [];

  const db = await createClient();
  const { data, error } = await db
    .from("reader_economic_observations")
    .select("series_id,provider_id,unit,magnitude,period_start,period_end,value,published_at,retrieved_at,source_uri,version")
    .in("series_id", definitions.map((d) => d.id))
    .order("period_end", { ascending: false })
    .order("version", { ascending: false, nullsFirst: false })
    .limit(500);

  const latest = new Map<string, ReaderObservationRow>();
  for (const row of (data ?? []) as ReaderObservationRow[]) if (!latest.has(row.series_id)) latest.set(row.series_id, row);

  return definitions.map((definition) => {
    if (error) {
      return { definition, latest: unavailable("economy.observations", "provider_error", "Approved observations could not be loaded. Try again shortly.") };
    }
    const row = latest.get(definition.id);
    if (!row) return { definition, latest: notConnected("economy.observations", definition.source) };
    const provider = PROVIDERS[row.provider_id as ProviderId];
    return {
      definition,
      latest: {
        state: "ok",
        status: "historical",
        asOf: row.period_end,
        data: {
          value: String(row.value),
          unit: definition.unit,
          magnitude: definition.magnitude,
          asOf: row.period_end,
          period: { type: definition.frequency === "annual" ? "FY" : definition.frequency === "quarterly" ? "quarter" : definition.frequency === "daily" ? "day" : "month", start: row.period_start, end: row.period_end },
          status: "historical",
          provenance: {
            providerId: row.provider_id,
            providerName: provider?.name ?? row.provider_id,
            sourceRef: row.source_uri ?? undefined,
            publishedAt: row.published_at ?? undefined,
            retrievedAt: row.retrieved_at,
            licence: "public_official",
          },
        },
      },
    } satisfies IndicatorRow;
  });
}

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
