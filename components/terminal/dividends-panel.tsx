import type { CompanyMetricValue } from "@/lib/data/metrics";
import type { ReaderStatement } from "@/lib/data/financials";
import type { MetricDefinition } from "@/lib/metrics/definitions";
import { formatMetricValue } from "@/lib/metrics/definitions";
import { formatReported, formatSourceDate } from "@/lib/financials/validation";
import type { PublishedAction, FieldSource, DeclaredDividend, FiledDps, DatePrecision } from "@/lib/corporate-actions/types";
import { renderRatio, netBasisLabel, reconciliationSentence } from "@/lib/corporate-actions/rendering";

interface Props {
  companyName: string;
  statements: readonly ReaderStatement[];
  metrics: readonly CompanyMetricValue[];
  definitions: readonly MetricDefinition[];
  actions: readonly PublishedAction[];
  fieldSources: ReadonlyMap<string, FieldSource>;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  NGN: "₦",
  USD: "$",
  GBP: "£",
  EUR: "€",
};

function sym(code: string): string {
  return CURRENCY_SYMBOLS[code] ?? code;
}

function fmtAmount(value: number, currency: string): string {
  const s = String(value);
  const dot = s.indexOf(".");
  const dp = Math.max(2, dot < 0 ? 0 : s.length - dot - 1);
  return `${sym(currency)}${value.toLocaleString("en-NG", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}

function fmtDate(date: string | null, precision: DatePrecision | null): string {
  if (!date || !precision) return "Pending verification";
  return formatSourceDate(date, precision);
}

const DATE_LABELS: Record<string, string> = {
  declared: "Declared",
  qualification: "Qualification",
  closure: "Book closure",
  agm: "AGM",
  payment: "Payment",
  rights_open: "Rights open",
  rights_close: "Rights close",
};

const DATE_FIELDS = ["declared", "qualification", "closure", "agm", "payment", "rights_open", "rights_close"] as const;

type DateField = (typeof DATE_FIELDS)[number];

function dateFromAction(action: PublishedAction, name: DateField): { on: string | null; precision: DatePrecision | null } {
  switch (name) {
    case "declared": return { on: action.declaredOn, precision: action.declaredPrecision };
    case "qualification": return { on: action.qualificationOn, precision: action.qualificationPrecision };
    case "closure": return { on: action.closureOn, precision: action.closurePrecision };
    case "agm": return { on: action.agmOn, precision: action.agmPrecision };
    case "payment": return { on: action.paymentOn, precision: action.paymentPrecision };
    case "rights_open": return { on: action.rightsOpenOn, precision: action.rightsOpenPrecision };
    case "rights_close": return { on: action.rightsCloseOn, precision: action.rightsClosePrecision };
  }
}

function sourceLabel(source: FieldSource | undefined): string {
  if (!source) return "";
  if (source.documentId && source.sourcePage != null) return `v${source.fromVersion}, page ${source.sourcePage}`;
  if (source.announcementId) return `v${source.fromVersion}, announcement`;
  return `v${source.fromVersion}`;
}

function sourceKey(rootActionId: string, fieldName: string): string {
  return `${rootActionId}:${fieldName}`;
}

function isRelevantDate(action: PublishedAction, name: DateField): boolean {
  if (action.actionType === "cash_dividend") {
    return ["declared", "qualification", "closure", "payment"].includes(name);
  }
  if (action.actionType === "rights_issue") {
    return ["declared", "rights_open", "rights_close"].includes(name);
  }
  return name === "declared";
}

const ACTION_LABELS: Record<string, string> = {
  bonus_issue: "Bonus issue",
  rights_issue: "Rights issue",
  share_split: "Share split",
  share_consolidation: "Share consolidation",
  cash_dividend: "Cash dividend",
};

export function DividendsPanel({ companyName, statements, metrics, definitions, actions, fieldSources: sources }: Props) {
  const perShare = statements
    .filter((s) => s.periodType === "FY")
    .flatMap((s) =>
      s.figures
        .filter((f) => f.lineItem === "dividend_per_share")
        .map((f) => ({
          financialYear: Number(s.periodEnd.slice(0, 4)),
          audited: s.audited,
          consolidated: s.consolidated,
          currency: s.currency,
          reported: formatReported(f.valueReported, f.reportedMagnitude, f.unitLabel),
          page: f.sourcePage,
          sourceTitle: s.sourceTitle,
          sourceUri: s.sourceUri,
          value: f.valueReported,
        })),
    )
    .sort((a, b) => b.financialYear - a.financialYear);

  const payout = definitions.find((d) => d.code === "payout_ratio");
  const payoutValues = metrics
    .filter((v) => v.code === "payout_ratio")
    .sort((a, b) => b.financialYear - a.financialYear);

  const cashDividends = actions.filter((a) => a.actionType === "cash_dividend");
  const otherActions = actions.filter((a) => a.actionType !== "cash_dividend");

  const fyGroups = new Map<number, PublishedAction[]>();
  for (const a of cashDividends) {
    if (a.periodEnd) {
      const fy = Number(a.periodEnd.slice(0, 4));
      const group = fyGroups.get(fy) ?? [];
      group.push(a);
      fyGroups.set(fy, group);
    }
  }

  const filedByYear = new Map<number, FiledDps>();
  for (const entry of perShare) {
    if (!filedByYear.has(entry.financialYear)) {
      filedByYear.set(entry.financialYear, { currency: entry.currency, value: entry.value });
    }
  }

  const reconciliationYears = [...new Set([...fyGroups.keys(), ...filedByYear.keys()])].sort((a, b) => b - a);

  const hasAnyData = perShare.length > 0 || actions.length > 0;

  if (!hasAnyData) {
    return (
      <div className="dividends-panel">
        <p className="empty-state">
          No data yet. No dividend per share has been entered and checked for {companyName}, and no
          corporate actions have been recorded. An empty panel here means nothing has been verified,
          not that nothing was paid.
        </p>
        <p className="form-note">
          Dividend yield needs a share price, and so waits for a market-data licence from the Nigerian
          Exchange. Nothing else on this page waits on it.
        </p>
      </div>
    );
  }

  return (
    <div className="dividends-panel">
      {perShare.length > 0 && (
        <table className="figure-table">
          <caption>Dividend per share, as reported in the filings</caption>
          <thead>
            <tr>
              <th>Year</th>
              <th>Per share</th>
              <th>Basis</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {perShare.map((entry) => (
              <tr key={entry.financialYear}>
                <th scope="row">FY{entry.financialYear}</th>
                <td className="num">{entry.reported}</td>
                <td>
                  {entry.audited ? "Audited" : "Unaudited"} ·{" "}
                  {entry.consolidated ? "Consolidated" : "Company only"} · {entry.currency}
                </td>
                <td>
                  {entry.sourceUri ? (
                    <a href={entry.sourceUri} rel="noopener noreferrer nofollow" target="_blank">
                      {entry.sourceTitle ?? "the filing"}
                    </a>
                  ) : (
                    (entry.sourceTitle ?? "the filing")
                  )}
                  , page {entry.page}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {payout && payoutValues.length > 0 && (
        <PayoutRatio definition={payout} years={payoutValues} />
      )}

      {cashDividends.length > 0 && (
        <>
          <h4>Declared dividends</h4>
          <table className="figure-table declared-dividends">
            <caption>Dividends declared by notice</caption>
            <thead>
              <tr>
                <th>Period</th>
                <th>Kind</th>
                <th>Gross</th>
                <th>WHT</th>
                <th>Net</th>
                <th>Dates</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {cashDividends.map((a) => {
                const isWithdrawn = a.reviewStatus === "withdrawn";
                return (
                  <tr key={a.id} className={isWithdrawn ? "withdrawn" : undefined}>
                    <th scope="row">
                      {a.periodType && a.periodEnd
                        ? `${a.periodType}${a.periodEnd.slice(0, 4)}`
                        : "Pending verification"}
                    </th>
                    <td>
                      {a.dividendKind ?? "Pending verification"}
                      {isWithdrawn && (
                        <span className="withdrawn-badge" title={a.withdrawalReason ?? undefined}>
                          {" "}(withdrawn{a.withdrawalReason ? `: ${a.withdrawalReason}` : ""})
                        </span>
                      )}
                    </td>
                    <td className="num">
                      {a.grossPerShare != null && a.currency
                        ? fmtAmount(a.grossPerShare, a.currency)
                        : "Pending verification"}
                      <SourceCite sources={sources} rootId={a.rootActionId} field="gross_per_share" />
                    </td>
                    <td className="num">
                      {a.whtRate != null
                        ? `${parseFloat((a.whtRate * 100).toPrecision(10))}%`
                        : "Pending verification"}
                    </td>
                    <td className="num">
                      {a.netPerShare != null && a.currency ? (
                        <>
                          {fmtAmount(a.netPerShare, a.currency)}
                          <span className="basis-label"> ({netBasisLabel(a.netPerShareBasis)})</span>
                        </>
                      ) : (
                        "Pending verification"
                      )}
                    </td>
                    <td>
                      <DatesTimeline action={a} sources={sources} />
                    </td>
                    <td>
                      <SourceCite sources={sources} rootId={a.rootActionId} field="declared_on" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {reconciliationYears.length > 0 && (
            <div className="reconciliation">
              {reconciliationYears.map((fy) => {
                const fyActions = fyGroups.get(fy) ?? [];
                const declared: DeclaredDividend[] = fyActions.map((a) => ({
                  rootActionId: a.rootActionId,
                  kind: a.dividendKind ?? "final",
                  currency: a.currency ?? "NGN",
                  grossPerShare: a.grossPerShare,
                  withdrawn: a.reviewStatus === "withdrawn",
                }));
                const filed = filedByYear.get(fy) ?? null;
                return (
                  <p key={fy} className="form-note reconciliation-line">
                    {reconciliationSentence({ financialYear: fy, declared, filed })}
                  </p>
                );
              })}
            </div>
          )}
        </>
      )}

      {otherActions.length > 0 && (
        <>
          <h4>Other corporate actions</h4>
          <table className="figure-table">
            <caption>Bonus issues, rights issues, splits and consolidations</caption>
            <thead>
              <tr>
                <th>Type</th>
                <th>Ratio</th>
                <th>Price</th>
                <th>Dates</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {otherActions.map((a) => {
                const isWithdrawn = a.reviewStatus === "withdrawn";
                const ratioText =
                  a.ratioNew != null && a.ratioPerExisting != null
                    ? renderRatio(a.ratioNew, a.ratioPerExisting, a.actionType as Exclude<typeof a.actionType, "cash_dividend">)
                    : "Pending verification";
                return (
                  <tr key={a.id} className={isWithdrawn ? "withdrawn" : undefined}>
                    <td>
                      {ACTION_LABELS[a.actionType] ?? a.actionType}
                      {isWithdrawn && (
                        <span className="withdrawn-badge" title={a.withdrawalReason ?? undefined}>
                          {" "}(withdrawn{a.withdrawalReason ? `: ${a.withdrawalReason}` : ""})
                        </span>
                      )}
                    </td>
                    <td>{ratioText}</td>
                    <td className="num">
                      {a.actionType === "rights_issue" && a.subscriptionPrice != null && a.currency
                        ? fmtAmount(a.subscriptionPrice, a.currency)
                        : a.actionType === "rights_issue"
                          ? "Pending verification"
                          : "—"}
                    </td>
                    <td>
                      <DatesTimeline action={a} sources={sources} />
                    </td>
                    <td>
                      <SourceCite sources={sources} rootId={a.rootActionId} field="declared_on" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}

      <p className="form-note">
        Dividend yield needs a share price, and so waits for a market-data licence from the Nigerian
        Exchange. Nothing else on this page waits on it.
      </p>
    </div>
  );
}

function DatesTimeline({ action, sources }: { action: PublishedAction; sources: ReadonlyMap<string, FieldSource> }) {
  const dates: { name: string; label: string; text: string; source?: FieldSource }[] = [];
  for (const name of DATE_FIELDS) {
    const { on, precision } = dateFromAction(action, name);
    if (on || isRelevantDate(action, name)) {
      dates.push({
        name,
        label: DATE_LABELS[name],
        text: fmtDate(on, precision),
        source: sources.get(sourceKey(action.rootActionId, `${name}_on`)),
      });
    }
  }
  if (dates.length === 0) return <span>Pending verification</span>;
  return (
    <ul className="dates-timeline">
      {dates.map((d) => (
        <li key={d.name}>
          <strong>{d.label}:</strong> {d.text}
        </li>
      ))}
    </ul>
  );
}

function SourceCite({ sources, rootId, field }: { sources: ReadonlyMap<string, FieldSource>; rootId: string; field: string }) {
  const source = sources.get(sourceKey(rootId, field));
  if (!source) return null;
  const label = sourceLabel(source);
  return label ? <span className="source-ref"> [{label}]</span> : null;
}

function PayoutRatio({ definition, years }: { definition: MetricDefinition; years: readonly CompanyMetricValue[] }) {
  const latest = years[0];
  return (
    <article className="ratio">
      <header>
        <h4>{definition.label}</h4>
        <span className="basis-label">Derived: filing DPS ÷ filing EPS</span>
      </header>
      <p className="ratio-latest">
        {latest.status === "not_available" ? (
          <span className="ratio-unavailable">Pending verification</span>
        ) : (
          <>
            <strong className="num">
              {formatMetricValue(latest.value, latest.resultUnit, definition.decimals, latest.currency)}
            </strong>
            <span> FY{latest.financialYear}</span>
          </>
        )}
      </p>
      {years.length > 1 && (
        <ul className="ratio-series">
          {years.map((y) => (
            <li key={y.financialYear}>
              <span>FY{y.financialYear}</span>
              {y.status === "not_available" ? (
                <em>n/a</em>
              ) : (
                <strong className="num">
                  {formatMetricValue(y.value, y.resultUnit, definition.decimals, y.currency)}
                </strong>
              )}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
