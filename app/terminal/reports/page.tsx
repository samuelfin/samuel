import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel, PanelGrid } from "@/components/terminal/ui";
import { listPublicCompanies } from "@/lib/data/public";
import { listSavedReports } from "@/lib/data/saved-reports";
import { removeSavedReport, saveReport } from "./actions";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  const [reports, companies] = await Promise.all([listSavedReports(), listPublicCompanies().catch(() => [])]);
  return <>
    <PageHeader code="RPT" title="Saved reports" description="Save links to company reports for quick return. Export files remain generated from the approved data and provenance available at download time." />
    <PanelGrid>
      <Panel title="Your saved reports" span={8}>
        {reports.length ? <ul>{reports.map((report) => <li key={report.id}><Link href={report.path}>{report.title}</Link><form action={removeSavedReport}><input type="hidden" name="reportId" value={report.id} /><button type="submit">Remove</button></form></li>)}</ul> : <p>No reports saved yet.</p>}
        <form action={saveReport} className="workspace-form"><label>Report title<input name="title" maxLength={160} required placeholder="My company comparison" /></label><label>Company five-year report<select name="path" required defaultValue=""><option value="" disabled>Choose a company</option>{companies.map((company) => <option key={company.id} value={`/terminal/companies/${company.slug}/five-year`}>{company.name}</option>)}</select></label><button type="submit">Save report link</button></form>
      </Panel>
      <Panel title="Available exports" span={4}><p>Company financial comparisons can be downloaded in Excel and PDF from the company workspace when approved figures are available.</p><Link href="/terminal/companies">Browse companies →</Link></Panel>
    </PanelGrid>
  </>;
}
