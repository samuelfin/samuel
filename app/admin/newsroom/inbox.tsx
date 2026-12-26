import Link from "next/link";
import { listReviewQueue } from "@/lib/data/documents";
import { listAllAnnouncements, listPublishableDocuments } from "@/lib/data/announcements";
import { listApprovedCompanies } from "@/lib/data/companies";
import { disclosureDraft, repeatedTitles } from "@/lib/announcements/intake";
import { ANNOUNCEMENT_CATEGORY_LABELS } from "@/lib/announcements/validation";
import styles from "../releases/desk.module.css";

export async function NewsInbox() {
  const [incoming,ready,published,companies]=await Promise.all([
    listReviewQueue(),listPublishableDocuments(),listAllAnnouncements(),listApprovedCompanies(),
  ]);
  const duplicate=repeatedTitles([...incoming,...ready,...published.map(a=>({title:a.headline}))]);
  const documents=[...incoming.map(r=>({...r,canPublish:false})),...ready];
  return <div className={styles.desk}>
    <section><h2>Disclosure inbox</h2>
      <p>{incoming.length} awaiting document review · {ready.filter(r=>r.canPublish).length} available for drafting · {documents.filter(d=>duplicate(d.title)).length} possible duplicates</p>
      <p>Issuer and category matches are suggestions. Check the original, publication rights and date before publishing. <Link href="/admin/editorial">Write analysis →</Link></p>
      {!documents.length ? <p>No incoming disclosures yet. <Link href="/admin/documents">Add a source document →</Link></p> :
        <table><thead><tr><th>Source document</th><th>Possible issuer</th><th>Category</th><th>Next step</th></tr></thead>
          <tbody>{documents.map(d=>{
            const candidate=disclosureDraft(d.title);
            const company=companies.find(c=>d.title.toLowerCase().includes(c.name.toLowerCase()));
            return <tr key={d.id}><td>{d.title}{duplicate(d.title) && <strong> · Check duplicate</strong>}</td>
              <td>{company?.name ?? "Check issuer"}</td><td>{ANNOUNCEMENT_CATEGORY_LABELS[candidate.category]}</td>
              <td><Link href={d.canPublish?"/admin/announcements?draft="+d.id:"/admin/documents"}>
                {d.canPublish?"Review draft":("reviewStatus" in d ? "Review document":"Check source link")} →</Link></td></tr>;
          })}</tbody></table>}
    </section>
    <section><h2>Publication history</h2>
      {!published.length && <p>No published announcements yet.</p>}
      {published.slice(0,20).map(a=><p key={a.id}>{a.headline} · {a.status} · v{a.version} {a.withdrawalReason}
        {a.status==="published" && <Link href={"/admin/announcements?correct="+a.id}> Correct →</Link>}</p>)}
      <Link href="/admin/announcements">All announcements and withdrawals →</Link>
    </section>
  </div>;
}
