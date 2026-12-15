import Link from "next/link";
import { listWatchlists } from "@/lib/data/watchlists";
import { listPublicCompanies } from "@/lib/data/public";
import { addWatchlistItem, createWatchlist, deleteWatchlist, removeWatchlistItem } from "./actions";
import { PageHeader, Panel, PanelGrid } from "@/components/terminal/ui";

export const metadata = { title: "Watchlists" };

export default async function WatchlistsPage() {
  const [lists, companies] = await Promise.all([listWatchlists(), listPublicCompanies().catch(() => [])]);
  return <><PageHeader code="WL" title="Watchlists" description="Follow approved companies in your saved lists." /><PanelGrid><Panel title="Your watchlists" span={12}>
    <form action={createWatchlist} className="workspace-form"><label>New watchlist<input name="name" maxLength={80} placeholder="My watchlist" /></label><button type="submit">Create list</button></form>
    {lists.length === 0 ? <p>No watchlists yet. Create a list to follow approved companies.</p> : lists.map((list) => <section className="workspace-list" key={list.id}><h2>{list.name}</h2><form action={deleteWatchlist}><input type="hidden" name="watchlistId" value={list.id} /><button type="submit">Delete list</button></form>
      {list.items.length ? <ul>{list.items.map((item) => <li key={item.id}><Link href={`/terminal/companies/${item.slug}`}>{item.companyName}</Link><form action={removeWatchlistItem}><input type="hidden" name="itemId" value={item.id} /><button type="submit">Remove</button></form></li>)}</ul> : <p>This list is empty.</p>}
      {companies.length > 0 && <form action={addWatchlistItem} className="workspace-form"><input type="hidden" name="watchlistId" value={list.id} /><label>Add approved company<select name="companyId" required defaultValue=""><option value="" disabled>Choose a company</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></label><button type="submit">Add</button></form>}
    </section>)}
  </Panel></PanelGrid></>;
}
