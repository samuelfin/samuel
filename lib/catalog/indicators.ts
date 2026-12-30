import type { Unit, Magnitude } from "@/lib/market-data/types";
import type { Frequency } from "@/lib/market-data/status";
import type { ProviderId } from "@/lib/providers/registry";

/**
 * Reference definitions for macroeconomic indicators. Metadata only — no values.
 * Values come from ingested, validated observations (Phase 2a). Source assignments
 * follow docs/DATA_PROVIDER_ASSESSMENT.md and must be confirmed per series.
 */
export interface IndicatorDefinition {
  id: string;
  name: string;
  category: "Prices" | "Growth" | "Monetary" | "Exchange rate" | "External" | "Fiscal & debt" | "Labour" | "Commodities" | "Population";
  unit: Unit;
  magnitude?: Magnitude;
  frequency: Frequency;
  source: ProviderId;
  definition: string;
  /** Known comparability caveats. */
  caveat?: string;
}

export const NIGERIA_WDI = [
  { id: "wb-nga-inflation", name: "Nigeria consumer price inflation", unit: "percent", category: "Prices",
    source: "world_bank", frequency: "annual", definition: "Annual percentage change in consumer prices.", credit: "IMF · International Financial Statistics" },
  { id: "wb-nga-population", name: "Nigeria population", unit: "count", category: "Population",
    source: "world_bank", frequency: "annual", definition: "Estimated midyear population in people.", credit: "UN Population Division, national statistical offices and Eurostat" },
  { id: "wb-nga-unemployment", name: "Nigeria unemployment (ILO modelled estimate)", unit: "percent", category: "Labour",
    source: "world_bank", frequency: "annual", definition: "ILO modelled estimate as a percentage of the labour force.", credit: "International Labour Organization · ILOSTAT, ILOEST" },
  { id: "wb-nga-growth", name: "Nigeria real GDP growth", unit: "percent", category: "Growth",
    source: "world_bank", frequency: "annual", definition: "Annual change in GDP at constant local currency prices.", credit: "National statistical offices, central banks, OECD and World Bank" },
  { id: "wb-nga-percapita", name: "Nigeria GDP per capita", unit: "USD", category: "Growth",
    source: "world_bank", frequency: "annual", definition: "GDP per person in current US dollars.", credit: "National statistical offices, central banks, OECD and World Bank" },
  { id: "wb-nga-deflator", name: "Nigeria inflation, GDP deflator", unit: "percent", category: "Prices",
    source: "world_bank", frequency: "annual", definition: "Annual change in the GDP implicit deflator.", credit: "National statistical offices, World Bank and OECD national accounts data" },
  { id: "wb-nga-lending-rate", name: "Nigeria lending interest rate", unit: "percent", category: "Monetary",
    source: "world_bank", frequency: "annual", definition: "Rate charged by banks on loans to the private sector, annual average.", credit: "IMF · International Financial Statistics" },
  { id: "wb-nga-real-interest", name: "Nigeria real interest rate", unit: "percent", category: "Monetary",
    source: "world_bank", frequency: "annual", definition: "Lending interest rate adjusted for inflation as measured by the GDP deflator.", credit: "IMF · International Financial Statistics and World Bank" },
  { id: "wb-nga-broad-money", name: "Nigeria broad money", unit: "percent", category: "Monetary",
    source: "world_bank", frequency: "annual", definition: "Broad money as a percentage of GDP.", credit: "IMF · International Financial Statistics and World Bank" },
  { id: "wb-nga-fx-rate", name: "Nigeria official exchange rate", unit: "NGN_per_USD", category: "Exchange rate",
    source: "world_bank", frequency: "annual", definition: "Official exchange rate in naira per US dollar, annual average.", credit: "IMF · International Financial Statistics" },
  { id: "wb-nga-reserves", name: "Nigeria total reserves including gold", unit: "USD", category: "External",
    source: "world_bank", frequency: "annual", definition: "Monetary gold, special drawing rights, IMF reserve position and foreign exchange, in current US dollars.", credit: "IMF · International Financial Statistics" },
  { id: "wb-nga-remittances", name: "Nigeria personal remittances received", unit: "USD", category: "External",
    source: "world_bank", frequency: "annual", definition: "Personal transfers and compensation of employees received, in current US dollars.", credit: "IMF balance of payments data and World Bank staff estimates" },
  { id: "wb-nga-fdi", name: "Nigeria foreign direct investment, net inflows", unit: "USD", category: "External",
    source: "world_bank", frequency: "annual", definition: "Net inflows of foreign direct investment (balance of payments), in current US dollars. Can be negative.", credit: "IMF · Balance of Payments database" },
  { id: "wb-nga-oil-rents", name: "Nigeria oil rents", unit: "percent", category: "Commodities",
    source: "world_bank", frequency: "annual", definition: "Value of crude oil production at regional prices minus total costs of production, as a percentage of GDP.", credit: "World Bank · The Changing Wealth of Nations" },
  { id: "wb-nga-agriculture", name: "Nigeria agriculture, value added", unit: "percent", category: "Growth",
    source: "world_bank", frequency: "annual", definition: "Agriculture, forestry and fishing value added as a percentage of GDP.", credit: "National statistical organizations and central banks, World Bank and OECD national accounts data" },
  { id: "wb-nga-manufacturing", name: "Nigeria manufacturing, value added", unit: "percent", category: "Growth",
    source: "world_bank", frequency: "annual", definition: "Manufacturing value added as a percentage of GDP.", credit: "National statistical offices, World Bank and OECD national accounts data" },
  { id: "wb-nga-urban", name: "Nigeria urban population", unit: "percent", category: "Population",
    source: "world_bank", frequency: "annual", definition: "Urban population as a percentage of the total population.", credit: "United Nations · World Urbanization Prospects" },
] as const;

export const FEDFUNDS = {
  id: "fred-us-fedfunds", name: "US effective federal funds rate", frequency: "monthly",
  source: "fred", category: "Monetary", unit: "percent", magnitude: "units",
  definition: "Monthly average of daily rates, expressed as a percentage and not seasonally adjusted.",
} as const;

export const NIGERIA_ENERGY = [
  { id: "eia-nga-production", name: "Nigeria crude oil production", frequency: "monthly",
    source: "eia", category: "Commodities", unit: "barrels_per_day", magnitude: "thousands",
    definition: "Crude oil including lease condensate. Monthly average in thousands of barrels per day." },
  { id: "eia-nga-consumption", name: "Nigeria petroleum consumption", frequency: "annual",
    source: "eia", category: "Commodities", unit: "barrels_per_day", magnitude: "thousands",
    definition: "Petroleum and other liquids. Annual average in thousands of barrels per day." },
] as const;

export const INDICATORS: readonly IndicatorDefinition[] = [
  FEDFUNDS,
  ...NIGERIA_ENERGY,
  ...NIGERIA_WDI,
  {
    id: "cpi-headline-yoy",
    name: "Headline inflation",
    category: "Prices",
    unit: "percent",
    frequency: "monthly",
    source: "nbs",
    definition: "Year-on-year change in the all-items Consumer Price Index for the reference month.",
    caveat: "NBS rebased the CPI in 2025. Compare across the rebasing only with the published linking method.",
  },
  {
    id: "cpi-food-yoy",
    name: "Food inflation",
    category: "Prices",
    unit: "percent",
    frequency: "monthly",
    source: "nbs",
    definition: "Year-on-year change in the food sub-index of the CPI for the reference month.",
  },
  {
    id: "gdp-real-growth-yoy",
    name: "Real GDP growth",
    category: "Growth",
    unit: "percent",
    frequency: "quarterly",
    source: "nbs",
    definition: "Year-on-year change in real gross domestic product for the reference quarter.",
    caveat: "Subject to revision and rebasing. Each published vintage is stored separately.",
  },
  {
    id: "mpr",
    name: "Monetary policy rate",
    category: "Monetary",
    unit: "percent_per_annum",
    frequency: "per_event",
    source: "cbn",
    definition: "Benchmark policy rate set by the CBN Monetary Policy Committee, effective from the decision date.",
  },
  {
    id: "usdngn-official",
    name: "USD/NGN official rate",
    category: "Exchange rate",
    unit: "NGN_per_USD",
    frequency: "daily",
    source: "cbn",
    definition: "Official naira per US dollar reference rate for the trading day.",
    caveat: "The exact official series to display must be confirmed with CBN/FMDQ before activation.",
  },
  {
    id: "fx-reserves-gross",
    name: "Gross external reserves",
    category: "External",
    unit: "USD",
    magnitude: "billions",
    frequency: "daily",
    source: "cbn",
    definition: "Gross foreign exchange reserves held by the CBN at the reference date.",
  },
  {
    id: "trade-balance",
    name: "Merchandise trade balance",
    category: "External",
    unit: "NGN",
    magnitude: "billions",
    frequency: "quarterly",
    source: "nbs",
    definition: "Value of merchandise exports minus imports for the reference quarter.",
  },
  {
    id: "public-debt-total",
    name: "Total public debt",
    category: "Fiscal & debt",
    unit: "NGN",
    magnitude: "trillions",
    frequency: "quarterly",
    source: "dmo",
    definition: "Total public debt stock (federal, state and FCT; domestic and external) at period end.",
  },
  {
    id: "ntb-364d-stop-rate",
    name: "364-day NTB stop rate",
    category: "Monetary",
    unit: "percent_per_annum",
    frequency: "per_event",
    source: "cbn",
    definition: "Marginal (stop) rate at the primary Nigerian Treasury Bills auction for the 364-day tenor.",
    caveat: "Primary auction result. Not a secondary-market yield.",
  },
  {
    id: "unemployment-rate",
    name: "Unemployment rate",
    category: "Labour",
    unit: "percent",
    frequency: "quarterly",
    source: "nbs",
    definition: "Share of the labour force without work and available for work in the reference period.",
    caveat: "NBS revised its labour-force methodology in 2023; earlier figures are not directly comparable.",
  },
  {
    id: "crude-oil-production",
    name: "Crude oil production",
    category: "Commodities",
    unit: "barrels_per_day",
    magnitude: "millions",
    frequency: "monthly",
    source: "nuprc",
    definition: "Average daily crude oil production for the reference month.",
    caveat: "Confirm whether condensate is included in the chosen series.",
  },
  {
    id: "wb-nga-gdp-usd",
    name: "Nigeria GDP (current US$)",
    category: "Growth",
    unit: "USD",
    frequency: "annual",
    source: "world_bank",
    definition: "Annual nominal GDP in current US dollars from World Development Indicators.",
    caveat: "Changes reflect both economic activity and prices, including exchange rate effects.",
  },
  {
    id: "eia-us-crude-production",
    name: "US crude oil field production",
    category: "Commodities",
    unit: "barrels_per_day",
    magnitude: "thousands",
    frequency: "monthly",
    source: "eia",
    definition: "Average US field production of crude oil in thousands of barrels per day.",
  },
];

/** Market figures with no display licence. Named so readers can see the gap; never given a value here. */
export const LICENCE_GATED = [
  { name: "Brent crude oil", reason: "Awaiting a provider with display rights." },
  { name: "NGX All-Share Index", reason: "Awaiting an NGX market data licence." },
  { name: "NGX market capitalisation", reason: "Awaiting an NGX market data licence." },
] as const;

/** Indicators shown on the Overview dashboard. */
export const HEADLINE_INDICATOR_IDS: readonly string[] = ["cpi-headline-yoy", "mpr", "usdngn-official", "gdp-real-growth-yoy", "fx-reserves-gross"];

const UNIT_SYMBOL: Record<Unit, string> = {
  NGN: "₦",
  USD: "US$",
  percent: "%",
  percent_per_annum: "% p.a.",
  index_points: "pts",
  shares: "shares",
  count: "count",
  NGN_per_USD: "₦ per US$",
  barrels_per_day: "bbl/day",
};

/** Human-readable unit, e.g. "US$ bn", "₦ tn", "% p.a.", "bbl/day (millions)". */
export function unitLabel(unit: Unit, magnitude?: Magnitude): string {
  const short: Partial<Record<Magnitude, string>> = { thousands: "k", millions: "m", billions: "bn", trillions: "tn" };
  if (!magnitude || magnitude === "units") return UNIT_SYMBOL[unit];
  if (unit === "NGN" || unit === "USD") return `${UNIT_SYMBOL[unit]} ${short[magnitude]}`;
  return `${UNIT_SYMBOL[unit]} (${magnitude})`;
}
