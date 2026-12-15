import Link from "next/link";

export const metadata = { title: "Membership | SAMUEL", description: "SAMUEL membership features are coming soon. Public content is free to browse." };

export default function MembershipPage() {
  return <div className="section-page"><header className="section-hero"><p className="section-eyebrow">SAMUEL MEMBERSHIP</p><h1>Membership is coming soon.</h1><p>SAMUEL’s public market intelligence, company profiles, approved economic data and research are free to browse. Membership features are still being prepared.</p></header><section className="membership-panel"><div><p className="section-eyebrow">OPEN ACCESS</p><h2>Explore SAMUEL today</h2><p>There are no paid plans or payment steps. Browse the public sections while we prepare membership features.</p></div><div className="membership-actions"><Link href="/companies">Browse companies →</Link><Link href="/research">Explore research →</Link></div></section></div>;
}
