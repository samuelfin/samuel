import { listAlerts } from "@/lib/data/alerts";
import { listPublicCompanies } from "@/lib/data/public";
import { createAlert, deleteAlert, toggleAlert } from "./actions";

export const metadata = { title: "Alerts" };

export default async function AlertsPage() {
  const [alerts, companies] = await Promise.all([listAlerts(), listPublicCompanies().catch(() => [])]);
  return <section className="term-panel"><header className="term-panel-head"><div><span>ALRT</span><h1>Alerts</h1></div><small>RULES SAVED TO YOUR ACCOUNT</small></header>
    <p>Alert rules can be saved now. Automated monitoring and email delivery will be connected when a licensed data or notification provider is configured.</p>
    {companies.length > 0 && <form action={createAlert} className="workspace-form"><label>Company<select name="targetId" required defaultValue=""><option value="" disabled>Choose a company</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></label><label>Alert type<select name="alertType"><option value="announcement">Announcements</option><option value="filing">Company filings</option><option value="corporate_action">Corporate actions</option><option value="ipo">Public offers</option></select></label><input type="hidden" name="conditionType" value="new_item" /><button type="submit">Save alert rule</button></form>}
    {alerts.length === 0 ? <p>No alert rules yet.</p> : <ul className="workspace-alerts">{alerts.map((alert) => <li key={alert.id}><strong>{alert.targetName}</strong> · {alert.alertType} · {alert.isActive ? "Enabled" : "Paused"}<form action={toggleAlert}><input type="hidden" name="alertId" value={alert.id} /><input type="hidden" name="active" value={String(!alert.isActive)} /><button type="submit">{alert.isActive ? "Pause" : "Enable"}</button></form><form action={deleteAlert}><input type="hidden" name="alertId" value={alert.id} /><button type="submit">Delete</button></form></li>)}</ul>}
  </section>;
}
