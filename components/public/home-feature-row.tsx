import Link from "next/link";

export function HomeFeatureRow() {
  return <section className="home-feature-row" aria-label="Featured intelligence">
    <article className="coverage home-dangote">
      <p className="home-kicker">SPECIAL COVERAGE</p>
      <h1>Dangote Refinery Intelligence Centre</h1>
      <p>Explore source-reviewed refinery disclosures and the economic context behind them.</p>
      <Link className="dashboard-action" href="/intelligence-centre">Explore the intelligence centre &rarr;</Link>
    </article>
    <section className="brief-panel dashboard-panel">
      <p className="home-kicker">SAMUEL BRIEF</p>
      <h2>Intelligence in your inbox.</h2>
      <p>Follow Nigerian companies, market disclosures and economic releases with SAMUEL Brief.</p>
      <Link className="dashboard-action" href="/brief">Explore SAMUEL Brief &rarr;</Link>
      <small>Newsletter delivery is not connected yet.</small>
    </section>
    <section className="dashboard-panel home-figures">
      <p className="home-kicker">NIGERIA &middot; DATA &amp; ANALYSIS</p>
      <h2>Nigeria in figures</h2>
      <p>Compare inflation, output and exchange rates over time. Follow each figure to its source.</p>
      <Link className="dashboard-action" href="/economy">Explore the data &rarr;</Link>
    </section>
  </section>;
}
