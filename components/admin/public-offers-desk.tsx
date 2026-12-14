"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import {
  recordOffer,
  reviewOffer,
  withdrawOffer,
  type PublicOfferActionState,
} from "@/app/admin/public-offers/actions";
import {
  OFFER_TYPE_LABELS,
  STATUS_LABELS,
  CORRECTABLE_OFFER_FIELDS,
  offerFieldLabel,
  describeOfferVersion,
  offerReviewSummary,
  isSelfReviewed,
} from "@/lib/public-offers/corrections";
import { priceDescription, OFFER_TYPE_DISPLAY, SECURITY_TYPE_DISPLAY, POST_LISTING_DISPLAY } from "@/lib/public-offers/rendering";
import type { DeskOfferVersion, OfferChain, OfferType, PostListingStatus, SecurityType } from "@/lib/public-offers/types";
import type { DeskCompany, DeskDocument } from "@/lib/data/public-offers-desk";

const EMPTY: PublicOfferActionState = {};

const OFFER_TYPES: readonly OfferType[] = ["ipo", "rights_issue", "offer_for_sale", "supplementary"];
const SECURITY_TYPES: readonly SecurityType[] = ["ordinary_shares", "preference_shares", "bonds"];

function Message({ state }: { state: PublicOfferActionState }) {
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
    </>
  );
}

function companyLabel(id: string, companies: readonly DeskCompany[]): string {
  return companies.find((c) => c.id === id)?.name ?? "Unknown company";
}

function offerSubject(v: DeskOfferVersion, companies: readonly DeskCompany[]): string {
  const who = companyLabel(v.companyId, companies);
  return `${who}: ${OFFER_TYPE_LABELS[v.offerType]} — ${v.offerName}`;
}

// ---------------------------------------------------------------------------
// Entry form
// ---------------------------------------------------------------------------

export function OfferEntryForm({
  companies,
  documents,
  correcting,
  viewerId,
}: {
  companies: readonly DeskCompany[];
  documents: readonly DeskDocument[];
  correcting: DeskOfferVersion | null;
  viewerId: string;
}) {
  const [state, formAction, pending] = useActionState(recordOffer, EMPTY);

  return (
    <form className="entry-form" action={formAction}>
      <Message state={state} />

      {correcting ? (
        <>
          <input type="hidden" name="supersedesId" value={correcting.id} />
          <input type="hidden" name="companyId" value={correcting.companyId} />
          <input type="hidden" name="offerType" value={correcting.offerType} />
          <input type="hidden" name="securityType" value={correcting.securityType} />
          <p className="field-label">
            Correcting: {offerSubject(correcting, companies)}
          </p>
          <fieldset className="correction-fields">
            <legend className="field-label">What changed?</legend>
            {CORRECTABLE_OFFER_FIELDS.map((f) => (
              <label key={f} className="correction-check">
                <input type="checkbox" name="changedFields" value={f} />
                {offerFieldLabel(f)}
              </label>
            ))}
          </fieldset>
          <label className="field-label">
            Why
            <textarea name="correctionReason" className="form-input" rows={2} required />
          </label>
        </>
      ) : (
        <>
          <label className="field-label">
            Company
            <select name="companyId" className="form-input" required defaultValue="">
              <option value="" disabled>
                Choose a company
              </option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Offer type
            <select name="offerType" className="form-input" required defaultValue="">
              <option value="" disabled>
                Choose
              </option>
              {OFFER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {OFFER_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Security type
            <select name="securityType" className="form-input" required defaultValue="">
              <option value="" disabled>
                Choose
              </option>
              {SECURITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {SECURITY_TYPE_DISPLAY[t]}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      <label className="field-label">
        Offer name (as stated in the prospectus)
        <input
          type="text"
          name="offerName"
          className="form-input"
          required
          maxLength={500}
          defaultValue={correcting?.offerName ?? ""}
        />
      </label>

      <div className="field-row">
        <label className="field-label">
          Fixed price
          <input type="text" name="priceFixed" className="form-input" defaultValue={correcting?.priceFixed ?? ""} />
        </label>
        <label className="field-label">
          Price low
          <input type="text" name="priceLow" className="form-input" defaultValue={correcting?.priceLow ?? ""} />
        </label>
        <label className="field-label">
          Price high
          <input type="text" name="priceHigh" className="form-input" defaultValue={correcting?.priceHigh ?? ""} />
        </label>
        <label className="field-label">
          Currency
          <input
            type="text"
            name="priceCurrency"
            className="form-input"
            maxLength={3}
            defaultValue={correcting?.priceCurrency ?? "NGN"}
          />
        </label>
      </div>

      <div className="field-row">
        <label className="field-label">
          Units offered
          <input type="text" name="unitsOffered" className="form-input" defaultValue={correcting?.unitsOffered ?? ""} />
        </label>
        <label className="field-label">
          Min application units
          <input type="text" name="minApplicationUnits" className="form-input" defaultValue={correcting?.minApplicationUnits ?? ""} />
        </label>
        <label className="field-label">
          Min application value
          <input type="text" name="minApplicationValue" className="form-input" defaultValue={correcting?.minApplicationValue ?? ""} />
        </label>
      </div>

      <div className="field-row">
        <label className="field-label">
          Expected proceeds low
          <input type="text" name="expectedProceedsLow" className="form-input" defaultValue={correcting?.expectedProceedsLow ?? ""} />
        </label>
        <label className="field-label">
          Expected proceeds high
          <input type="text" name="expectedProceedsHigh" className="form-input" defaultValue={correcting?.expectedProceedsHigh ?? ""} />
        </label>
        <label className="field-label">
          Proceeds currency
          <input
            type="text"
            name="proceedsCurrency"
            className="form-input"
            maxLength={3}
            defaultValue={correcting?.proceedsCurrency ?? "NGN"}
          />
        </label>
      </div>

      <label className="field-label">
        Post-listing status
        <select name="postListingStatus" className="form-input" defaultValue={correcting?.postListingStatus ?? ""}>
          <option value="">Not yet known</option>
          {(Object.entries(POST_LISTING_DISPLAY) as [PostListingStatus, string][]).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </label>

      <label className="field-label">
        Source document
        <select name="documentId" className="form-input" required defaultValue="">
          <option value="" disabled>
            Choose a document
          </option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title} ({d.status})
            </option>
          ))}
        </select>
      </label>
      <label className="field-label">
        Source page
        <input type="text" name="sourcePage" className="form-input" required defaultValue={correcting?.sourcePage ?? ""} />
      </label>

      <label className="field-label">
        Note (optional)
        <textarea name="note" className="form-input" rows={2} maxLength={500} defaultValue={correcting?.note ?? ""} />
      </label>

      <button className="admin-action-btn" disabled={pending}>
        {pending ? "Saving…" : correcting ? "Record correction" : "Record offer"}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Pending queue
// ---------------------------------------------------------------------------

export function OfferPendingQueue({
  versions,
  companies,
  viewerId,
}: {
  versions: readonly DeskOfferVersion[];
  companies: readonly DeskCompany[];
  viewerId: string;
}) {
  return (
    <ul className="pending-queue">
      {versions.map((v) => (
        <PendingOfferRow key={v.id} version={v} companies={companies} viewerId={viewerId} />
      ))}
    </ul>
  );
}

function PendingOfferRow({
  version: v,
  companies,
  viewerId,
}: {
  version: DeskOfferVersion;
  companies: readonly DeskCompany[];
  viewerId: string;
}) {
  const [state, formAction, pending] = useActionState(reviewOffer, EMPTY);
  const [reason, setReason] = useState("");

  return (
    <li className="pending-row">
      <div className="pending-subject">{offerSubject(v, companies)}</div>
      <div className="pending-detail">
        Price: {priceDescription(v)} · {SECURITY_TYPE_DISPLAY[v.securityType]}
        {v.supersedesId ? ` · Correction v${v.version}` : ""}
      </div>
      <Message state={state} />
      <form className="review-form" action={formAction}>
        <input type="hidden" name="offerId" value={v.id} />
        <input type="hidden" name="reason" value={reason} />
        <input
          className="form-input"
          type="text"
          placeholder="Reason (required for rejection)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <button className="admin-approve-btn" name="decision" value="approved" disabled={pending}>
          Approve
        </button>
        <button className="admin-reject-btn" name="decision" value="rejected" disabled={pending}>
          Reject
        </button>
      </form>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Corrections view
// ---------------------------------------------------------------------------

export function OfferCorrectionsView({
  chains,
  companies,
  viewerId,
}: {
  chains: readonly OfferChain[];
  companies: readonly DeskCompany[];
  viewerId: string;
}) {
  if (chains.length === 0) {
    return <p className="empty-state">No public offers yet.</p>;
  }
  return (
    <ul className="corrections-list">
      {chains.map((chain) => (
        <OfferChainRow key={chain.rootOfferId} chain={chain} companies={companies} viewerId={viewerId} />
      ))}
    </ul>
  );
}

function OfferChainRow({
  chain,
  companies,
  viewerId,
}: {
  chain: OfferChain;
  companies: readonly DeskCompany[];
  viewerId: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const latest = chain.latest;
  const status = STATUS_LABELS[latest.reviewStatus];

  return (
    <li className="chain-row">
      <button className="chain-toggle" onClick={() => setExpanded(!expanded)}>
        <span className={`status-dot ${latest.reviewStatus}`} />
        <span className="chain-subject">{offerSubject(latest, companies)}</span>
        <span className="chain-status">{status}</span>
        <span className="chain-versions">v{chain.versions.length}</span>
        <span className="chain-arrow">{expanded ? "▾" : "▸"}</span>
      </button>

      {expanded ? (
        <div className="chain-detail">
          <div className="chain-price">
            Price: {priceDescription(latest)} · {SECURITY_TYPE_DISPLAY[latest.securityType]}
          </div>
          {chain.versions.map((v, i) => (
            <div key={v.id} className="version-row">
              <div className="version-heading">
                Version {v.version} — {STATUS_LABELS[v.reviewStatus]}
                {isSelfReviewed(v) ? <span className="self-reviewed-badge">self-reviewed</span> : null}
              </div>
              <div className="version-desc">
                {describeOfferVersion(v, i > 0 ? chain.versions[i - 1] : null)}
              </div>
              <div className="version-review">{offerReviewSummary(v, viewerId)}</div>
              {v.reviewStatus === "approved" ? (
                <div className="version-actions">
                  <Link className="correct-link" href={`/admin/public-offers?correct=${v.id}`}>
                    Correct this version
                  </Link>
                  <WithdrawButton offerId={v.id} />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function WithdrawButton({ offerId }: { offerId: string }) {
  const [state, formAction, pending] = useActionState(withdrawOffer, EMPTY);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button className="withdraw-toggle" onClick={() => setOpen(true)}>
        Withdraw…
      </button>
    );
  }

  return (
    <form className="withdraw-form" action={formAction}>
      <input type="hidden" name="offerId" value={offerId} />
      <Message state={state} />
      <input
        className="form-input"
        type="text"
        placeholder="Why is this being withdrawn?"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        name="reason"
        required
      />
      <button className="admin-reject-btn" disabled={pending}>
        {pending ? "Withdrawing…" : "Withdraw"}
      </button>
      <button type="button" className="cancel-btn" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}
