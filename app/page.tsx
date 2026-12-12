import type { Metadata } from "next";
import Link from "next/link";
import "./styles/public.css";

export const metadata: Metadata = {
  title: "Samuel Financial Intelligence",
  description:
    "Nigerian financial market intelligence. Verified company data, economic indicators, research and analysis.",
  robots: { index: true, follow: true },
};

const PILOT_COMPANIES = [
  { name: "Zenith Bank", slug: "ZENITHBANK" },
  { name: "MTN Nigeria", slug: "MTNN" },
  { name: "Dangote Cement", slug: "DANGCEM" },
  { name: "Seplat Energy", slug: "SEPLAT" },
] as const;

const INDICATORS = [
  "Inflation",
  "Exchange rate",
  "GDP growth",
  "Interest rates",
] as const;

const NAV_ITEMS = [
  { label: "Markets", href: "/markets" },
  { label: "Companies", href: "/companies" },
  { label: "Economy", href: "/economy" },
  { label: "Research", href: "/research" },
  { label: "Screeners", href: "/equities" },
  { label: "Brief", href: "/news" },
] as const;

export default function HomePage() {
  return (
    <div className="pub">
      {/* Header */}
      <header className="pub-header">
        <div className="pub-header-inner">
          <div className="pub-topbar">
            <Link href="/" className="pub-brand">
              <div className="pub-brand-mark">
                <span>.</span>S
              </div>
              <div className="pub-brand-name">
                <strong>SAMUEL</strong>
                <small>FINANCIAL INTELLIGENCE</small>
              </div>
            </Link>
            <Link href="/login" className="pub-membership">
              Membership
            </Link>
          </div>
          <nav className="pub-nav">
            {NAV_ITEMS.map((item) => (
              <Link key={item.href} href={item.href}>
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      {/* Market data bar */}
      <div className="pub-ticker">
        <div className="pub-ticker-inner">
          <div className="pub-tick">
            <div className="pub-tick-label">NGX ASI</div>
            <div className="pub-tick-sub">Market data</div>
          </div>
          <div className="pub-tick">
            <div className="pub-tick-label">Market cap</div>
            <div className="pub-tick-sub">Market data</div>
          </div>
          <div className="pub-tick">
            <div className="pub-tick-label">USD/NGN</div>
            <div className="pub-tick-sub">Market data</div>
          </div>
          <div className="pub-tick">
            <div className="pub-tick-label">Inflation</div>
            <div className="pub-tick-sub">Market data</div>
          </div>
        </div>
      </div>

      {/* Main content */}
      <main className="pub-main">
        {/* Row 1: Special Coverage + SAMUEL Brief */}
        <div className="pub-row">
          <div className="pub-card-dark pub-hero">
            <div className="pub-hero-eyebrow">SPECIAL COVERAGE</div>
            <h2>Dangote Refinery Intelligence Centre</h2>
            <div className="pub-hero-bar" />
          </div>
          <div className="pub-card pub-brief">
            <h3>SAMUEL Brief</h3>
            <p>Newsletter registration</p>
            <div className="pub-brief-form">
              <input
                type="email"
                placeholder="your@email.com"
                aria-label="Email for newsletter"
                disabled
              />
              <button type="button" disabled>
                Subscribe
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: Market performance + Economic snapshot */}
        <div className="pub-row">
          <div className="pub-card">
            <h3>Market performance</h3>
            <svg
              viewBox="0 0 500 160"
              className="pub-chart"
              role="img"
              aria-label="NGX All-Share Index trend — no data yet"
            >
              <defs>
                <linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0d1b2a" stopOpacity={0.08} />
                  <stop offset="100%" stopColor="#0d1b2a" stopOpacity={0} />
                </linearGradient>
              </defs>
              <line x1="0" y1="40" x2="500" y2="40" stroke="#f0f1f3" strokeWidth={0.5} />
              <line x1="0" y1="80" x2="500" y2="80" stroke="#f0f1f3" strokeWidth={0.5} />
              <line x1="0" y1="120" x2="500" y2="120" stroke="#f0f1f3" strokeWidth={0.5} />
              <path
                d="M0,120 C40,115 80,100 120,95 C160,90 200,70 240,55 C280,40 320,50 360,42 C400,34 440,38 480,30 L500,28"
                fill="none"
                stroke="#0d1b2a"
                strokeWidth={1.5}
              />
              <path
                d="M0,120 C40,115 80,100 120,95 C160,90 200,70 240,55 C280,40 320,50 360,42 C400,34 440,38 480,30 L500,28 L500,160 L0,160 Z"
                fill="url(#cg)"
              />
              <circle cx={500} cy={28} r={3} fill="#0d1b2a" />
            </svg>
          </div>
          <div className="pub-card">
            <h3>Economic snapshot</h3>
            <div>
              {INDICATORS.map((name) => (
                <div key={name} className="pub-snap-row">
                  <span className="pub-snap-label">{name}</span>
                  <span className="pub-snap-val">—</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Row 3: Company intelligence + Partner placement */}
        <div className="pub-row">
          <div className="pub-card">
            <h3>Company intelligence</h3>
            <div>
              {PILOT_COMPANIES.map((co) => (
                <div key={co.slug} className="pub-company-row">
                  <Link href={`/companies/${co.slug}`} className="pub-company-name">
                    {co.name}
                  </Link>
                  <div className="pub-company-bars">
                    <div className="pub-company-bar" style={{ flex: 3, opacity: 0.15 }} />
                    <div className="pub-company-bar" style={{ flex: 2, opacity: 0.08 }} />
                    <div className="pub-company-bar" style={{ flex: 1, opacity: 0.08 }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="pub-card pub-ad">
            <div className="pub-ad-label">ADVERTISEMENT</div>
            <div className="pub-ad-text">Partner placement</div>
          </div>
        </div>

        {/* Row 4: Research + SAMUEL Professional */}
        <div className="pub-row">
          <div className="pub-card">
            <h3>Independent research &amp; analysis</h3>
            <div className="pub-research-items">
              <span>Academic contributors · Sector reports</span>
              <span>Company analysis · Financial education</span>
            </div>
          </div>
          <div className="pub-card-dark pub-pro">
            <h3>SAMUEL Professional</h3>
            <p>Premium analytical tools</p>
            <div className="pub-pro-bar" />
          </div>
        </div>

        <div className="pub-layout-note">
          Recommended desktop layout: approximately 70% financial and editorial content, 30%
          supplementary information and commercial features.
        </div>
      </main>

      {/* Footer */}
      <footer className="pub-footer">
        <div className="pub-footer-inner">
          <div className="pub-footer-brand">
            <strong>SAMUEL</strong>
            <span>Understanding Markets. Seeing Beyond Numbers.</span>
          </div>
          <nav className="pub-footer-links">
            <Link href="/about">About</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/contact">Contact</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
