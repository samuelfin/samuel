import type { ReactNode } from "react";
import Link from "next/link";
import { MainNav } from "@/components/public/main-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import "../styles/public.css";

export const metadata = { robots: { index: true, follow: true } };

export default function PublicLayout({ children }: { children: ReactNode }) {
  return <div className="pub">
    <header className="pub-header"><div className="pub-header-inner">
      <div className="pub-topbar"><Link href="/" className="pub-brand" aria-label="Samuel Financial Intelligence home"><span className="pub-brand-name"><strong>SAMUEL<span aria-hidden="true">.</span></strong><small>FINANCIAL INTELLIGENCE</small></span></Link><div className="pub-header-actions"><ThemeToggle className="theme-toggle pub-theme-toggle" /><Link href="/membership" className="pub-enterprise-link pub-membership">Membership</Link><Link href="/enterprise" className="pub-enterprise-link pub-enterprise-cta">Enterprise</Link><Link href="/terminal" className="pub-enterprise-link pub-terminal-cta">Open Terminal <span aria-hidden="true">→</span></Link></div></div>
      <MainNav />
    </div></header>
    <main className="pub-main">{children}</main>
    <footer className="pub-footer"><div className="pub-footer-inner"><div className="pub-footer-brand"><strong>SAMUEL FINANCIAL INTELLIGENCE</strong><span>Independent research. Reliable data. Better-informed decisions.</span></div><nav className="pub-footer-links"><Link href="/terminal">Samuel Terminal</Link><Link href="/methodology">Methodology</Link><Link href="/corrections">Corrections</Link><Link href="/ipo">IPO centre</Link><Link href="/calendar">Economic calendar</Link><Link href="/membership">Membership</Link></nav></div></footer>
  </div>;
}
