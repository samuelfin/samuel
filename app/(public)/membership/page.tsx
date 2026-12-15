import Link from "next/link";

export const metadata = { title: "Membership | SAMUEL", description: "Free access to SAMUEL Financial Intelligence." };

export default function MembershipPage() {
  return <div className="section-page"><header className="section-hero"><p className="section-eyebrow">OPEN ACCESS</p><h1>SAMUEL membership is free.</h1><p>Browse public market context, company profiles, disclosures, approved economic observations and published research without a paid subscription.</p></header><section className="membership-panel"><div><p className="section-eyebrow">FREE ACCOUNT</p><h2>Create an account for free</h2><p>Account access is available at no charge. Payment and subscription features are not connected.</p></div><div className="membership-actions"><Link className="section-cta" href="/signup">Create account <span aria-hidden="true">→</span></Link><Link href="/login">Already have an account? Sign in</Link></div></section><p className="membership-footnote">Company financial history and market data remain subject to their source licences and approval status.</p></div>;
}
