import { AdminShell } from "@/components/admin/admin-shell";
import { PageHeader, Panel } from "@/components/terminal/ui";
import { requireStaffRole } from "@/lib/auth/staff";
import { createClient } from "@/lib/supabase/server";
import { checkEntitlement } from "@/lib/entitlements/check";
import { nextEdition, type Impact } from "@/lib/ai/radar";
import { Radar } from "./radar";
import { NewsInbox } from "./inbox";

export default async function Newsroom(){
  await requireStaffRole(["editor","analyst"]);
  const db=await createClient();
  const enabled=await checkEntitlement("event_impact_map");
  const {data,error}=enabled?await db.rpc("reader_event_impact"):{data:[],error:null};
  if(error) throw new Error("Could not load reviewed exposure records");
  return <AdminShell title="Newsroom">
    <NewsInbox />
    <PageHeader code="ADMIN / NEWSROOM" title="Intelligence radar" description="Check a speech against reviewed events and prepare the next edition. Live monitoring is off."/>
    <Panel title="Speech review">
      {!enabled && <p>Event evidence is unavailable on this account.</p>}
      <Radar rows={data as Impact[]} edition={nextEdition(new Date())} ai={await checkEntitlement("ai_assistant")}/>
    </Panel>
  </AdminShell>;
}
