"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import {
  recordAction,
  reviewAction,
  withdrawAction,
  type CorporateActionState,
} from "@/app/admin/corporate-actions/actions";
import {
  ACTION_TYPE_LABELS,
  DATE_LABELS,
  DATE_NAMES,
  DIVIDEND_KIND_LABELS,
  STATUS_LABELS,
  citedSource,
  correctableFor,
  describeVersion,
  fieldLabel,
  isSelfReviewed,
  reviewSummary,
  type ActionChain,
  type DeskActionVersion,
} from "@/lib/corporate-actions/corrections";
import { renderRatio } from "@/lib/corporate-actions/rendering";
import type { ActionType, DividendKind } from "@/lib/corporate-actions/types";
import type { DeskInstrument } from "@/lib/data/corporate-actions-desk";
import type { CitableAnnouncement, CitableFiling } from "@/lib/data/financials";

const EMPTY: CorporateActionState = {};
const PERIOD_TYPES = ["FY", "H1", "Q1", "Q2", "Q3", "Q4", "9M"] as const;

function Message({ state }: { state: CorporateActionState }) {
  return (
    <>
      {state.error ? (
        <p className="auth-message" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.notice ? (
        <p className="form-note" role="status">
          {state.notice}
        </p>
      ) : null}
      {state.warning ? (
        <p className="form-warning" role="status">
          {state.warning}
        </p>
      ) : null}
    </>
  );
}

function instrumentLabel(i: DeskInstrument): string {
  return `${i.companyName}${i.symbol ? ` (${i.symbol})` : ""}${i.verified ? "" : " — not yet verified against NGX"}`;
}

function subject(v: DeskActionVersion, instruments: ReadonlyMap<string, DeskInstrument>): string {
  const instrument = instruments.get(v.instrumentId);
  const who = instrument ? `${instrument.companyName}${instrument.symbol ? ` (${instrument.symbol})` : ""}` : "Unknown instrument";
  const kind = v.dividendKind ? ` — ${DIVIDEND_KIND_LABELS[v.dividendKind].toLowerCase()}` : "";
  const period = v.periodType ? `, ${v.periodType} to ${v.periodEnd}` : "";
  return `${who}: ${ACTION_TYPE_LABELS[v.actionType]}${kind}${period}`;
}

function valuesLine(v: DeskActionVersion): string {
  const parts: string[] = [];
  if (v.actionType === "cash_dividend") {
    parts.push(
      `Gross per share: ${v.grossPerShare != null ? `${v.currency ?? ""} ${v.grossPerShare}`.trim() : "Pending verification"}`,
    );
    if (v.whtRate != null) parts.push(`WHT ${v.whtRate}`);
    if (v.netPerShareReported != null) parts.push(`net ${v.currency ?? ""} ${v.netPerShareReported} as reported`);
  } else {
    parts.push(
      v.ratioNew && v.ratioPerExisting
        ? renderRatio(v.ratioNew, v.ratioPerExisting, v.actionType)
        : "Ratio pending verification",
    );
    if (v.subscriptionPrice != null) parts.push(`at ${v.currency ?? ""} ${v.subscriptionPrice}`);
  }
  for (const name of DATE_NAMES) {
    const d = v.dates[name];
    if (d) parts.push(`${DATE_LABELS[name]}: ${d.on}${d.precision === "day" ? "" : ` (to the ${d.precision})`}`);
  }
  return parts.join(" · ");
}

function chainStatus(chain: ActionChain): string {
  const waiting = chain.versions.some((v) => v.reviewStatus === "pending");
  if (chain.published?.reviewStatus === "withdrawn") return "withdrawn";
  if (chain.published) return waiting ? "published, with a correction waiting" : "published";
  return waiting ? "waiting for review" : STATUS_LABELS[chain.latest.reviewStatus];
}

function useLookups(
  instruments: readonly DeskInstrument[],
  filings: readonly CitableFiling[],
  announcements: readonly CitableAnnouncement[],
) {
  return useMemo(
    () => ({
      instruments: new Map(instruments.map((i) => [i.id, i])),
      documents: new Map(filings.map((f) => [f.id, f.title])),
      announcements: new Map(announcements.map((a) => [a.id, a.label])),
    }),
    [instruments, filings, announcements],
  );
}

export function ActionEntryForm({
  instruments,
  filings,
  announcements,
  correcting,
}: {
  instruments: readonly DeskInstrument[];
  filings: readonly CitableFiling[];
  announcements: readonly CitableAnnouncement[];
  correcting: DeskActionVersion | null;
}) {
  const [state, action, pending] = useActionState(recordAction, EMPTY);
  const [actionType, setActionType] = useState<ActionType>(correcting?.actionType ?? "cash_dividend");

  const isCash = actionType === "cash_dividend";
  const isRights = actionType === "rights_issue";
  const hasPeriod = actionType !== "share_split" && actionType !== "share_consolidation";
  const dateNames = DATE_NAMES.filter((n) => isRights || (n !== "rights_open" && n !== "rights_close"));
  const instrument = correcting ? instruments.find((i) => i.id === correcting.instrumentId) : undefined;
  const initialSource = correcting?.documentId
    ? `document:${correcting.documentId}`
    : correcting?.announcementId
      ? `announcement:${correcting.announcementId}`
      : "";
  const shown = (v: number | null | undefined) => (v == null ? "" : String(v));

  return (
    <form action={action} className="desk-form">
      <Message state={state} />

      {correcting ? (
        <>
          <input type="hidden" name="supersedesId" value={correcting.id} />
          <input type="hidden" name="instrumentId" value={correcting.instrumentId} />
          <input type="hidden" name="actionType" value={correcting.actionType} />
          {correcting.dividendKind ? <input type="hidden" name="dividendKind" value={correcting.dividendKind} /> : null}
          {correcting.periodType ? <input type="hidden" name="periodType" value={correcting.periodType} /> : null}
          {correcting.periodEnd ? <input type="hidden" name="periodEnd" value={correcting.periodEnd} /> : null}
          <p className="form-note">
            Correcting version {correcting.version} of {instrument ? instrumentLabel(instrument) : "this action"}:{" "}
            {ACTION_TYPE_LABELS[correcting.actionType]}
            {correcting.dividendKind ? `, ${DIVIDEND_KIND_LABELS[correcting.dividendKind].toLowerCase()}` : ""}
            {correcting.periodType ? `, ${correcting.periodType} to ${correcting.periodEnd}` : ""}. The instrument, type,
            kind and period cannot change in a correction — a different event is recorded as a new action.
          </p>
        </>
      ) : (
        <>
          <div className="form-row">
            <label>
              Company and instrument
              <select name="instrumentId" required defaultValue="">
                <option value="" disabled>
                  Choose…
                </option>
                {instruments.map((i) => (
                  <option key={i.id} value={i.id}>
                    {instrumentLabel(i)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Action
              <select
                name="actionType"
                value={actionType}
                onChange={(e) => setActionType(e.target.value as ActionType)}
              >
                {(Object.keys(ACTION_TYPE_LABELS) as ActionType[]).map((t) => (
                  <option key={t} value={t}>
                    {ACTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
            {isCash ? (
              <label>
                Kind
                <select name="dividendKind" required defaultValue="">
                  <option value="" disabled>
                    Choose…
                  </option>
                  {(Object.keys(DIVIDEND_KIND_LABELS) as DividendKind[]).map((k) => (
                    <option key={k} value={k}>
                      {DIVIDEND_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          {hasPeriod ? (
            <div className="form-row">
              <label>
                Period <small>{isCash ? "Required" : "Only if the notice ties it to one"}</small>
                <select name="periodType" defaultValue="">
                  <option value="">{isCash ? "Choose…" : "None"}</option>
                  {PERIOD_TYPES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Period ends
                <input type="date" name="periodEnd" />
              </label>
            </div>
          ) : null}
        </>
      )}

      {isCash ? (
        <div className="form-row">
          <label>
            Currency
            <input name="currency" defaultValue={correcting?.currency ?? "NGN"} maxLength={3} required />
          </label>
          <label>
            Gross per share <small>As printed</small>
            <input name="grossPerShare" inputMode="decimal" defaultValue={shown(correcting?.grossPerShare)} />
          </label>
          <label>
            Withholding tax rate <small>As a fraction: 10% is 0.10</small>
            <input name="whtRate" inputMode="decimal" defaultValue={shown(correcting?.whtRate)} />
          </label>
          <label>
            Net per share <small>Only if the notice states it</small>
            <input
              name="netPerShareReported"
              inputMode="decimal"
              defaultValue={shown(correcting?.netPerShareReported)}
            />
          </label>
        </div>
      ) : (
        <>
          <div className="form-row">
            <label>
              New shares
              <input name="ratioNew" inputMode="numeric" required defaultValue={shown(correcting?.ratioNew)} />
            </label>
            <label>
              For every … held
              <input
                name="ratioPerExisting"
                inputMode="numeric"
                required
                defaultValue={shown(correcting?.ratioPerExisting)}
              />
            </label>
            {isRights ? (
              <>
                <label>
                  Subscription price
                  <input
                    name="subscriptionPrice"
                    inputMode="decimal"
                    defaultValue={shown(correcting?.subscriptionPrice)}
                  />
                </label>
                <label>
                  Currency
                  <input name="currency" defaultValue={correcting?.currency ?? "NGN"} maxLength={3} />
                </label>
              </>
            ) : null}
          </div>
          <p className="form-note">
            Two whole numbers, as the notice states them: 1 new for every 4 held is 1 and 4; a split of one share into
            ten is 10 and 1. The ratio is never typed as text.
          </p>
        </>
      )}

      <fieldset className="figure-grid">
        <legend>Dates</legend>
        <p className="form-note">
          Leave a date blank if the notice does not give it; it reads &ldquo;Pending verification&rdquo;. Nothing is
          worked out from another date. For a notice that says only &ldquo;March 2026&rdquo;, enter 1 March 2026 and
          set the precision to month.
        </p>
        {dateNames.map((name) => (
          <div key={name} className="form-row">
            <label>
              {DATE_LABELS[name]}
              <input type="date" name={`date:${name}`} defaultValue={correcting?.dates[name]?.on ?? ""} />
            </label>
            <label>
              Known to the
              <select name={`precision:${name}`} defaultValue={correcting?.dates[name]?.precision ?? "day"}>
                <option value="day">day</option>
                <option value="month">month</option>
                <option value="year">year</option>
              </select>
            </label>
          </div>
        ))}
      </fieldset>

      <div className="form-row">
        <label>
          Source <small>Only sources the register will accept are offered</small>
          <select name="source" required defaultValue={initialSource}>
            <option value="" disabled>
              Choose…
            </option>
            <optgroup label="Approved, licensed documents">
              {filings.map((f) => (
                <option key={f.id} value={`document:${f.id}`}>
                  {f.title}
                  {f.periodEnd ? ` (${f.periodEnd})` : ""}
                </option>
              ))}
            </optgroup>
            <optgroup label="Published announcements">
              {announcements.map((a) => (
                <option key={a.id} value={`announcement:${a.id}`}>
                  {a.label}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label>
          Page <small>Required for a document</small>
          <input name="sourcePage" inputMode="numeric" defaultValue={shown(correcting?.sourcePage)} />
        </label>
      </div>

      <label>
        Note <small>Optional, 2–500 characters</small>
        <textarea name="note" maxLength={500} defaultValue={correcting?.note ?? ""} />
      </label>

      {correcting ? (
        <fieldset>
          <legend>What this version changes</legend>
          <p className="form-note">
            Tick every field whose value differs from version {correcting.version}. The register compares the
            declaration with the values and refuses one that hides a change or claims one that is not there.
          </p>
          {correctableFor(correcting.actionType).map((f) => (
            <label key={f} className="checkbox">
              <input type="checkbox" name="changedFields" value={f} /> {fieldLabel(f)}
            </label>
          ))}
          <label>
            Why it changes <small>Published with the version</small>
            <textarea name="correctionReason" required maxLength={500} />
          </label>
        </fieldset>
      ) : null}

      <p className="form-note">
        Recorded pending. Nothing on this form approves: someone reviews it below before a reader sees it.
      </p>
      <button type="submit" disabled={pending}>
        {correcting ? "Record correction" : "Record action"}
      </button>
    </form>
  );
}

export function PendingQueue({
  chains,
  instruments,
  filings,
  announcements,
  viewerId,
}: {
  chains: readonly ActionChain[];
  instruments: readonly DeskInstrument[];
  filings: readonly CitableFiling[];
  announcements: readonly CitableAnnouncement[];
  viewerId: string;
}) {
  const [state, action, pending] = useActionState(reviewAction, EMPTY);
  const lookups = useLookups(instruments, filings, announcements);
  const waiting = chains.flatMap((chain) =>
    chain.versions
      .filter((v) => v.reviewStatus === "pending")
      .map((v) => ({ v, previous: chain.versions.find((p) => p.id === v.supersedesId) ?? null })),
  );

  if (waiting.length === 0) return <p className="empty-state">Nothing is waiting for review.</p>;

  return (
    <div className="review-queue">
      <Message state={state} />
      {waiting.map(({ v, previous }) => (
        <article key={v.id} className="review-item">
          <h3>
            {subject(v, lookups.instruments)} — version {v.version}
          </h3>
          <p className="muted">{describeVersion(v, previous)}</p>
          <p className="muted">{valuesLine(v)}</p>
          <p className="muted">Source: {citedSource(v, lookups.documents, lookups.announcements)}</p>
          <p className="muted">
            {reviewSummary(v, viewerId)}
            {v.recordedBy === viewerId
              ? " You entered this. Approving it yourself is allowed while the team is small, and is recorded as self-approved."
              : ""}
          </p>
          <form action={action} className="inline-form">
            <input type="hidden" name="actionId" value={v.id} />
            <label>
              Reason <small>Required to reject</small>
              <input name="reason" maxLength={500} />
            </label>
            <button type="submit" name="decision" value="approved" disabled={pending}>
              Approve
            </button>
            <button type="submit" name="decision" value="rejected" disabled={pending}>
              Reject
            </button>
          </form>
        </article>
      ))}
    </div>
  );
}

export function CorrectionsView({
  chains,
  instruments,
  filings,
  announcements,
  viewerId,
}: {
  chains: readonly ActionChain[];
  instruments: readonly DeskInstrument[];
  filings: readonly CitableFiling[];
  announcements: readonly CitableAnnouncement[];
  viewerId: string;
}) {
  const [state, action, pending] = useActionState(withdrawAction, EMPTY);
  const lookups = useLookups(instruments, filings, announcements);

  if (chains.length === 0) return <p className="empty-state">No corporate actions recorded yet.</p>;

  return (
    <div className="review-queue">
      <Message state={state} />
      {chains.map((chain) => {
        const head = chain.published;
        const canAct =
          head?.reviewStatus === "approved" && !chain.versions.some((v) => v.reviewStatus === "pending");
        return (
          <details key={chain.rootActionId} className="review-item">
            <summary>
              <strong>{subject(chain.latest, lookups.instruments)}</strong> — {chainStatus(chain)} ·{" "}
              {chain.versions.length} version{chain.versions.length === 1 ? "" : "s"}
            </summary>
            <ol>
              {chain.versions.map((v) => (
                <li key={v.id}>
                  <strong>Version {v.version}</strong> ({STATUS_LABELS[v.reviewStatus]}).{" "}
                  {describeVersion(v, chain.versions.find((p) => p.id === v.supersedesId) ?? null)}
                  <br />
                  <span className="muted">
                    {valuesLine(v)}
                    <br />
                    Source: {citedSource(v, lookups.documents, lookups.announcements)}. {reviewSummary(v, viewerId)}
                  </span>
                  {isSelfReviewed(v) ? (
                    <span className="form-warning"> Reviewed by the person who recorded it.</span>
                  ) : null}
                </li>
              ))}
            </ol>
            {canAct && head ? (
              <>
                <Link className="correct-link" href={`/admin/corporate-actions?correct=${head.id}`}>
                  Record a correction
                </Link>
                <form action={action} className="inline-form">
                  <input type="hidden" name="actionId" value={head.id} />
                  <label>
                    Reason to withdraw <small>Stays visible to readers</small>
                    <input name="reason" required minLength={2} maxLength={500} />
                  </label>
                  <button type="submit" disabled={pending}>
                    Withdraw
                  </button>
                </form>
              </>
            ) : null}
          </details>
        );
      })}
    </div>
  );
}
