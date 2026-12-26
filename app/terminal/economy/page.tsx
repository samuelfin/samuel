import type { Metadata } from "next";
import { ChartFrame, DataTable, DefinitionList, Notice, PageHeader, Panel, PanelGrid } from "@/components/terminal/ui";
import { RangeSelector } from "@/components/terminal/range-selector";
import Link from "next/link";
import { connection } from "next/server";
import { FreshnessBadge } from "@/components/public/freshness-badge";
import { INDICATORS } from "@/lib/catalog/indicators";
import { requireUser } from "@/lib/auth/session";
import { checkedHistories } from "@/lib/data/public";
import { displayFigure, figureStatus, periodLabel, publishedDate, seriesTitle } from "@/lib/indicator-display";
import { PROVIDERS } from "@/lib/providers/registry";
import { FREQUENCY_LABEL } from "@/lib/market-data/status";
import { EMPTY } from "@/lib/format";
import { unavailable } from "@/lib/market-data/types";

export const metadata: Metadata = { title: "Economy" };

export default async function EconomyPage() {
  await connection();
  await requireUser();
  const { results, held, checked } = await checkedHistories(INDICATORS.map((definition) => definition.id), 1);
  const rows = INDICATORS.map((definition, index) => {
    const result = results[index];
    return { definition, failed: result.status === "rejected", latest: result.status === "fulfilled" ? result.value.at(-1) : undefined };
  });
  const anyConnected = rows.some((r) => r.latest);
  const anyFailed = rows.some((r) => r.failed);

  return (
    <>
      <PageHeader code="ECO" title="Economy" description="Nigerian macroeconomic indicators from official sources. The period a figure describes and the date it was published are always shown separately." />
      <PanelGrid>
        <Panel title="Indicators" span={12} flush>
          <DataTable
            caption="Nigerian macroeconomic indicators"
            columns={[
              { key: "name", label: "Indicator" },
              { key: "latest", label: "Latest", numeric: true },
              { key: "period", label: "Reference period" },
              { key: "published", label: "Published" },
              { key: "frequency", label: "Frequency" },
              { key: "source", label: "Source" },
              { key: "status", label: "Status" },
            ]}
            rows={rows.map(({ definition, latest, failed }) => {
              return {
                key: definition.id,
                cells: {
                  name: <Link href={"/economy/" + definition.id}>{seriesTitle(definition)}</Link>,
                  latest: latest ? displayFigure(latest) : EMPTY,
                  period: latest ? periodLabel(latest) : EMPTY,
                  published: latest ? publishedDate(latest) ?? "Pending verification" : EMPTY,
                  frequency: FREQUENCY_LABEL[definition.frequency],
                  source: PROVIDERS[definition.source].shortName,
                  status: <FreshnessBadge status={figureStatus(latest, checked, { failed, held: held.has(definition.id) })} />,
                },
              };
            })}
          />
          {!anyConnected && !anyFailed && (
            <div className="panel-foot">
              <Notice>No official series has been ingested yet. Phase 2a adds controlled imports of CBN, NBS and DMO releases, each with source link, reference period and publication date.</Notice>
            </div>
          )}
        </Panel>

        <Panel title="Indicator history" span={12} actions={<RangeSelector disabled={!anyConnected} initial="1Y" />}>
          <ChartFrame label="Indicator history" missing={anyConnected ? undefined : unavailable("economy.observations", "no_provider", "Select an indicator once official series are ingested.")} />
        </Panel>

        <Panel title="Definitions and caveats" span={12}>
          <DefinitionList
            items={rows.map(({ definition }) => ({
              id: definition.id,
              term: definition.name,
              tag: `${definition.category} · ${PROVIDERS[definition.source].shortName}`,
              detail: (
                <>
                  {definition.definition}
                  {definition.caveat && <span className="caveat"> Caveat: {definition.caveat}</span>}
                </>
              ),
            }))}
          />
        </Panel>
      </PanelGrid>
    </>
  );
}
