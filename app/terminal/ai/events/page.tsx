import type { Metadata } from "next";
import { Notice, PageHeader, Panel } from "@/components/terminal/ui";
import { requireTerminalUser } from "@/lib/auth/terminal-access";
import { checkEntitlement } from "@/lib/entitlements/check";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Event impact map" };

interface EventImpactRow {
  event_id: string;
  event_title: string;
  event_type: string;
  event_summary: string;
  region: string | null;
  occurred_at: string | null;
  event_source_uri: string | null;
  event_retrieved_at: string;
  exposure_id: string;
  exposure_basis: string;
  exposure_explanation: string;
  source_page: number | null;
  company_id: string;
  company_name: string;
  exposure_source_uri: string | null;
  exposure_retrieved_at: string;
}

export default async function EventImpactPage() {
  const user = await requireTerminalUser();
  const enabled = user.mode === "authenticated" && await checkEntitlement("event_impact_map");
  const db = enabled ? await createClient() : null;
  const { data, error } = db
    ? await db.rpc("reader_event_impact")
    : { data: [], error: null };
  if (error) throw new Error("Could not load the event-impact map.");
  const rows = (data ?? []) as EventImpactRow[];

  return <>
    <PageHeader code="AI / EVENTS" title="Event impact map" description="Sourced event-to-company exposure records. This map records exposure evidence; it does not forecast outcomes or claim causation." />
    <Panel title="Reviewed exposures">
      {!enabled ? <Notice tone="caution">This feature is not available to this account.</Notice> : rows.length === 0
        ? <Notice tone="info">No reviewed event exposure records yet. No events or company exposures are invented or inferred.</Notice>
        : <div className="table-wrap"><table className="dtable"><thead><tr><th>Event</th><th>Company</th><th>Exposure evidence</th><th>Sources</th></tr></thead><tbody>
          {rows.map((row) => <tr key={row.exposure_id}>
            <th scope="row"><strong>{row.event_title}</strong><br /><span className="muted">{row.event_type}{row.region ? ` · ${row.region}` : ""}{row.occurred_at ? ` · ${row.occurred_at}` : ""}</span><p>{row.event_summary}</p></th>
            <td>{row.company_name}</td>
            <td>{row.exposure_explanation}<br /><span className="muted">Basis: {row.exposure_basis}{row.source_page ? ` · page ${row.source_page}` : ""}</span></td>
            <td>{row.event_source_uri && <><a href={row.event_source_uri} target="_blank" rel="noreferrer">Event source</a><br /></>}{row.exposure_source_uri && <><a href={row.exposure_source_uri} target="_blank" rel="noreferrer">Exposure source</a><br /></>}<small>Checked {new Date(row.exposure_retrieved_at).toLocaleDateString()}</small></td>
          </tr>)}
        </tbody></table></div>}
    </Panel>
  </>;
}
