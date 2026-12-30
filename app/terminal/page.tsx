import { connection } from "next/server";
import { SnapshotRefresh } from "@/components/public/snapshot-refresh";
import { displayFigure, figureStatus, headlines, periodLabel } from "@/lib/indicator-display";
import { FreshnessBadge } from "@/components/public/freshness-badge";
import { INDICATORS } from "@/lib/catalog/indicators";
import type { Metadata } from "next";
import Link from "next/link";
import { EconomicSnapshot, OVERVIEW_SERIES } from "@/components/terminal/economic-snapshot";
import { listPublicIndicatorHistory, dashboardIndicators } from "@/lib/data/public";
import { Change, DataTable, MetricTile, PageHeader, Panel, PanelGrid, Unavailable } from "@/components/terminal/ui";
import { getIndexQuotes, getMarketActivity, getMarketBreadth, getMovers, getSectorPerformance, type EquityQuote } from "@/lib/data/markets";
import { getLiveDatasetIds } from "@/lib/data/economy";
import { getAiAssistantStatus } from "@/lib/data/content";
import { listWatchlists, type Watchlist } from "@/lib/data/watchlists";
import { listPublishedAnnouncements } from "@/lib/data/announcements";
import { NGX_SECTORS } from "@/lib/catalog/markets";
import { ACCESS_LABEL, DATASETS, PROVIDERS, RIGHTS_LABEL, type DatasetId } from "@/lib/providers/registry";
import { EMPTY, formatAsOf, formatDecimal } from "@/lib/format";
import type { DataResult } from "@/lib/market-data/types";
import { unstable_rethrow } from "next/navigation";

export const metadata: Metadata = { title: "Overview" };

const MOVER_COLUMNS = [
  { key: "symbol", label: "Symbol" },
  { key: "last", label: "Last ₦", numeric: true },
  { key: "chg", label: "Chg %", numeric: true },
  { key: "volume", label: "Volume", numeric: true },
];

function moverRows(result: DataResult<EquityQuote[]>) {
  if (result.state !== "ok") return [];
  return result.data.slice(0, 8).map((q) => ({
    key: q.symbol,
    cells: {
      symbol: <Link className="sym" href={`/terminal/companies/${q.symbol}`}>{q.symbol}</Link>,
      last: formatDecimal(q.last.value),
      chg: <Change value={q.changePct.value} />,
      volume: formatDecimal(q.volume.value, 0),
    },
  }));
}

export default async function OverviewPage() {
  await connection();
  const [indices, activity, breadth, gainers, losers, active, sectors, indicators, news, watchlists, ai, liveDatasets, histories] = await Promise.all([
    getIndexQuotes(),
    getMarketActivity(),
    getMarketBreadth(),
    getMovers("gainers"),
    getMovers("losers"),
    getMovers("active"),
    getSectorPerformance(),
    dashboardIndicators(),
    // One panel must not take the whole dashboard down. The loader throws so a
    // broken query is never mistaken for an empty feed; here that is caught and
    // shown as a failure in this panel, which is neither silent nor fatal.
    // A failing feed is reported in its own panel rather than taking the
    // Overview down — but Next signals redirect(), notFound() and prerender
    // bailouts by throwing, and swallowing one of those would strand a reader on
    // a half-rendered page instead of sending them to the login screen.
    listPublishedAnnouncements(5).catch((error: unknown) => {
      unstable_rethrow(error);
      return null;
    }),
    listWatchlists().catch((error: unknown): Watchlist[] => { unstable_rethrow(error); return []; }),
    getAiAssistantStatus(),
    getLiveDatasetIds().catch((error: unknown): ReadonlySet<string> => { unstable_rethrow(error); return new Set(); }),
    Promise.allSettled(OVERVIEW_SERIES.map(id => listPublicIndicatorHistory(id, 12))),
  ]);

  const latestFigures = histories.flatMap(result => result.status === "fulfilled" ? result.value.slice(-1) : []);
  const checked = indicators.checked;
  const domestic = indicators.indicators;
  const hasSummary = [indices, activity, breadth].some(result => result.state === "ok");
  const hasMovers = [gainers, losers, active].some(result => result.state === "ok");
  const asi = indices.state === "ok" ? indices.data.find((q) => q.indexId === "ngx-asi") : undefined;
  const indicesMissing = indices.state === "unavailable" ? indices : undefined;
  const activityMissing = activity.state === "unavailable" ? activity : undefined;
  const act = activity.state === "ok" ? activity.data : undefined;

  const providerRows = Object.values(PROVIDERS).map((p) => {
    const datasets = (Object.keys(DATASETS) as DatasetId[]).filter((d) => DATASETS[d] === p.id);
    // Live = at least one approved, displayable observation in the database.
    const connected = datasets.filter((d) => liveDatasets.has(d)).length;
    return {
      key: p.id,
      cells: {
        provider: p.shortName,
        coverage: p.coverage,
        access: ACCESS_LABEL[p.access],
        rights: RIGHTS_LABEL[p.rights],
        datasets: datasets.length ? `${connected} / ${datasets.length}` : EMPTY,
      },
    };
  });

  return (
    <>
      <PageHeader code="OVR" title="Overview" description="Latest reported figures by period and source." />
      <SnapshotRefresh checked={checked} failed={indicators.failed || histories.some(r => r.status === "rejected")} />
      <PanelGrid>
        <EconomicSnapshot items={latestFigures} failed={histories.some(result => result.status === "rejected")} />
        {hasSummary ? <Panel title="Market summary" code="MKT" span={8} meta={<Link href="/terminal/markets">Markets →</Link>}>
          <div className="metric-row">
            <MetricTile label="NGX All-Share Index" observation={asi?.level} missing={indicesMissing} />
            <MetricTile label="ASI change" observation={asi?.changePct} missing={indicesMissing} suffix="%" />
            <MetricTile label="Market cap ₦" observation={act?.marketCap} missing={activityMissing} dp={0} />
            <MetricTile label="Volume (shares)" observation={act?.volume} missing={activityMissing} dp={0} />
            <MetricTile label="Value traded ₦" observation={act?.value} missing={activityMissing} dp={0} />
          </div>
          <div className="breadth">
            <span className="breadth-item is-up">Advancing <b className="num">{breadth.state === "ok" ? breadth.data.advancing : EMPTY}</b></span>
            <span className="breadth-item is-down">Declining <b className="num">{breadth.state === "ok" ? breadth.data.declining : EMPTY}</b></span>
            <span className="breadth-item">Unchanged <b className="num">{breadth.state === "ok" ? breadth.data.unchanged : EMPTY}</b></span>
            {breadth.state === "ok" ? <span className="breadth-asof">As of {formatAsOf(breadth.asOf)}</span> : <span className="breadth-asof">Breadth unavailable — {breadth.message}</span>}
          </div>
        </Panel> : (
          <Panel title="NGX market data" span={8} meta={<Link href="/terminal/markets">Markets →</Link>}>
            {indicesMissing?.message ?? "Market data is temporarily unavailable."}
          </Panel>
        )}

        <Panel title="AI market briefing" code="AI" span={4}>
          {ai.state === "unavailable" && <Unavailable result={ai} compact />}
          <p className="panel-note">When enabled, the briefing summarises the session from connected data only, with a citation and as-of time on every figure.</p>
        </Panel>

        {hasMovers && <>
          <Panel title="Top gainers" span={4} flush>
            <DataTable caption="Top gainers" columns={MOVER_COLUMNS} rows={moverRows(gainers)} empty={gainers.state === "unavailable" && <Unavailable result={gainers} compact />} />
          </Panel>
          <Panel title="Top losers" span={4} flush>
            <DataTable caption="Top losers" columns={MOVER_COLUMNS} rows={moverRows(losers)} empty={losers.state === "unavailable" && <Unavailable result={losers} compact />} />
          </Panel>
          <Panel title="Most active" span={4} flush>
            <DataTable caption="Most active by volume" columns={MOVER_COLUMNS} rows={moverRows(active)} empty={active.state === "unavailable" && <Unavailable result={active} compact />} />
          </Panel>
        </>}
        <Panel title="Current market indicators" code="ECO" span={sectors.state === "ok" ? 7 : 12} flush meta={<Link href="/terminal/economy">Economy →</Link>}>
          <DataTable
            caption="Headline Nigerian economic indicators"
            columns={[
              { key: "name", label: "Indicator" },
              { key: "latest", label: "Latest", numeric: true },
              { key: "period", label: "Period" },
              { key: "source", label: "Source" },
              { key: "status", label: "Status" },
            ]}
            rows={headlines.map(id => {
              const series = INDICATORS.find(entry => entry.id === id)!;
              const item = domestic.find(row => row.seriesId === id);
              return {
                key: id,
                cells: {
                  name: <Link href={"/economy/" + id}>{series.name}</Link>,
                  latest: item ? displayFigure(item) : EMPTY,
                  period: item ? periodLabel(item) : EMPTY,
                  source: item ? <a href={item.sourceUri} target="_blank" rel="noreferrer">{PROVIDERS[series.source].shortName} ↗</a> : PROVIDERS[series.source].shortName,
                  status: <FreshnessBadge status={figureStatus(item, checked, { failed: indicators.unavailable.includes(id), held: indicators.review.includes(id) })} />,
                },
              };
            })}
          />
        </Panel>

        {sectors.state === "ok" && <Panel title="Sector overview" span={5} flush>
          <DataTable
            caption="NGX sector performance"
            columns={[
              { key: "sector", label: "Sector" },
              { key: "chg", label: "Chg %", numeric: true },
            ]}
            rows={NGX_SECTORS.map((sector) => {
              const row = sectors.data.find((s) => s.sector === sector);
              return { key: sector, cells: { sector, chg: row ? <Change value={row.changePct.value} /> : EMPTY } };
            })}
          />
        </Panel>}

        <Panel title="Watchlist" code="WL" span={6}>
          {watchlists.length === 0 ? <p className="panel-note">No watchlists yet. <Link href="/terminal/watchlists">Create one →</Link></p> : <ul className="story-list">{watchlists[0].items.slice(0, 5).map((item) => <li key={item.id}><Link href={`/terminal/companies/${item.slug}`}>{item.companyName}</Link></li>)}</ul>}
        </Panel>
        <Panel title="Recent news" code="NEWS" span={6}>
          {news === null ? (
            <p className="panel-note">Recent news could not be loaded.</p>
          ) : news.length === 0 ? (
            <p className="panel-note">No announcements have been published yet.</p>
          ) : (
            <ul className="story-list">
              {news.map((item) => (
                <li key={item.id}>
                  <a href={item.sourceUri} rel="noopener noreferrer" target="_blank">{item.headline}</a>
                  <span>
                    {item.status === "withdrawn" ? "Withdrawn · " : item.version > 1 ? "Corrected · " : ""}
                    {formatAsOf(item.announcedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Data sources" span={12} flush meta="Rights status per docs/DATA_PROVIDER_ASSESSMENT.md">
          <DataTable
            caption="Data providers, access model and rights status"
            columns={[
              { key: "provider", label: "Provider" },
              { key: "coverage", label: "Coverage" },
              { key: "access", label: "Access" },
              { key: "rights", label: "Rights" },
              { key: "datasets", label: "Datasets with approved data", numeric: true },
            ]}
            rows={providerRows}
          />
        </Panel>
      </PanelGrid>
    </>
  );
}
