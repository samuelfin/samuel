import type { ReactNode } from "react";
import Link from "next/link";
import "../styles/public.css";

export const metadata = { robots: { index: true, follow: true } };

const links = [
  ["Home", "/"],
  ["Markets", "/markets"],
  ["Companies", "/companies"],
  ["Economy", "/economy"],
  ["Research", "/research"],
  ["Screeners", "/screeners"],
  ["Brief", "/brief"],
  ["Enterprise", "/enterprise"],
] as const;

export default function PublicLayout({ children }: { children: ReactNode }) {
  return <div className="pub">
    <header className="pub-header"><div className="pub-header-inner">
      <div className="pub-topbar"><Link href="/" className="pub-brand" data-logo-scheme="dark" aria-label="Samuel Financial Intelligence home"><span className="pub-brand-mark" aria-hidden="true"/><span className="pub-brand-name"><strong>SAMUEL</strong><small>FINANCIAL INTELLIGENCE</small></span></Link><div className="pub-header-actions"><Link href="/membership" className="pub-enterprise-link pub-membership">Membership</Link><Link href="/enterprise" className="pub-enterprise-link pub-enterprise-cta">Enterprise</Link></div></div>
      <nav className="pub-nav" aria-label="Main navigation">{links.map(([label, href]) => <Link key={href} href={href}>{label}</Link>)}</nav>
    </div></header>
    <main className="pub-main">{children}</main>
    <footer className="pub-footer"><div className="pub-footer-inner"><div className="pub-footer-brand"><strong>SAMUEL FINANCIAL INTELLIGENCE</strong><span>Independent research. Reliable data. Better-informed decisions.</span></div><nav className="pub-footer-links"><Link href="/methodology">Methodology</Link><Link href="/corrections">Corrections</Link><Link href="/ipo">IPO centre</Link><Link href="/calendar">Economic calendar</Link><Link href="/membership">Membership</Link><Link href="/login">Sign in</Link></nav></div></footer>
  </div>;
}
