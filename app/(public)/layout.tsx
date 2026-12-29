import type { ReactNode } from "react";
import Link from "next/link";
import { MainNav } from "@/components/public/main-nav";
import "../styles/public.css";
import "../styles/reader-navigation.css";

export const metadata = { title: { default: "Samuel Financial Intelligence", template: "%s" }, robots: { index: true, follow: true } };

export default function PublicLayout({ children }: { children: ReactNode }) {
  return <div className="pub">
    <a className="reader-skip" href="#reader-content">Skip to content</a>
    <header className="pub-header"><div className="pub-header-inner">
      <div className="pub-topbar"><Link href="/" className="pub-brand" aria-label="Samuel Financial Intelligence home"><span className="pub-brand-name"><strong>SAMUEL<span aria-hidden="true">.</span></strong><small>FINANCIAL INTELLIGENCE</small></span></Link><div className="pub-header-actions"><Link href="/membership" className="pub-enterprise-link pub-membership">Membership <span className="pub-soon">Coming soon</span></Link><Link href="/enterprise" className="pub-enterprise-link pub-enterprise-cta">Enterprise</Link></div></div>
      <MainNav />
    </div></header>
    <main id="reader-content" tabIndex={-1} className="pub-main">{children}</main>
    <footer className="pub-footer"><div className="pub-footer-inner"><div className="pub-footer-brand"><strong>SAMUEL FINANCIAL INTELLIGENCE</strong><span>Independent research. Reliable data. Better-informed decisions.</span></div><nav className="pub-footer-links"><Link href="/methodology">Methodology</Link><Link href="/corrections">Corrections</Link><Link href="/ipo">IPO centre</Link><Link href="/calendar">Economic calendar</Link><Link href="/membership">Membership (coming soon)</Link></nav></div></footer>
  </div>;
}
