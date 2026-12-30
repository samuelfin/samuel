import { safeCitationUrl } from "./policy";
import { editions, topics, type Impact } from "./signals";
export * from "./signals";

export function worksheet(slot:number, date:string, topic:string, rows:Impact[]) {
  const [,name,question] = editions[slot];
  const lines = [name+" · "+date+" WAT", "Internal working draft · Human review required", question, topic];
  const seen = new Set<string>();
  for (const row of rows) {
    const source = safeCitationUrl(row.event_source_uri);
    const evidence = safeCitationUrl(row.exposure_source_uri);
    if (!source || !evidence || !topics.some(([label,re])=>label===topic && re.test(row.event_title+" "+row.event_summary))) continue;
    if (!seen.has(row.event_id)) {
      lines.push("", "Related reviewed event · "+(row.occurred_at??"Date pending verification"),
        row.event_title, row.event_summary, source);
      seen.add(row.event_id);
    }
    lines.push(row.company_name+" ("+row.exposure_basis+") · "+row.exposure_explanation,
      evidence+(row.source_page?" · p. "+row.source_page:""));
  }
  if (!seen.size) lines.push("No matching reviewed company evidence yet.");
  lines.push("", "Shared keywords alone do not establish exposure to a new speech.",
    "Analyst opinion · Pending review", "Next check · "+topics.find(([label])=>label===topic)?.[2]);
  return lines.join("\n");
}
