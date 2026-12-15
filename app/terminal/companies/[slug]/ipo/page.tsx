import type { Metadata } from "next";
import { Notice, Panel, PanelGrid } from "@/components/terminal/ui";
import { publicOffersForCompany } from "@/lib/data/public-offers";
import {
  priceDescription,
  formatOfferAmount,
  formatUnits,
  OFFER_TYPE_DISPLAY,
  SECURITY_TYPE_DISPLAY,
  MILESTONE_TYPE_DISPLAY,
  DOCUMENT_ROLE_DISPLAY,
  CHANNEL_TYPE_DISPLAY,
  POST_LISTING_DISPLAY,
} from "@/lib/public-offers/rendering";
import type { PublishedOffer } from "@/lib/public-offers/types";
import { CompanyFrame, companyForTab, companyTabMetadata, panel } from "../shared";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return companyTabMetadata(slug, "IPO");
}

export default async function CompanyIpoPage({ params }: Props) {
  const { slug } = await params;
  const company = await companyForTab(slug, "ipo");

  const result = await panel(
    publicOffersForCompany(company.id),
    "Could not load public offer data.",
  );

  return (
    <CompanyFrame company={company} tab="ipo">
      <PanelGrid>
        <Panel title="Public offers" span={12} meta="As reported in the prospectus, with the page for every figure">
          {!result.ok ? (
            <Notice tone="caution">{result.error}</Notice>
          ) : result.data.offers.length === 0 ? (
            <p className="empty-state">No public offers yet.</p>
          ) : (
            <div className="offer-list">
              {result.data.offers.map((offer) => (
                <OfferCard
                  key={offer.id}
                  offer={offer}
                  milestones={result.data.milestones.filter((m) => m.offerId === offer.id)}
                  documents={result.data.documents.filter((d) => d.offerId === offer.id)}
                  risks={result.data.risks.filter((r) => r.offerId === offer.id)}
                  channels={result.data.channels.filter((c) => c.offerId === offer.id)}
                />
              ))}
            </div>
          )}
        </Panel>
      </PanelGrid>
    </CompanyFrame>
  );
}

function OfferCard({
  offer,
  milestones,
  documents,
  risks,
  channels,
}: {
  offer: PublishedOffer;
  milestones: readonly { milestoneType: string; onDate: string; datePrecision: string; note: string | null }[];
  documents: readonly { role: string; documentId: string; note: string | null }[];
  risks: readonly { riskCategory: string; riskSummary: string; sourcePage: number }[];
  channels: readonly { channelName: string; channelType: string; link: string | null; note: string | null }[];
}) {
  return (
    <div className="offer-card">
      <h3 className="offer-card-title">{offer.offerName}</h3>
      <dl className="offer-card-details">
        <dt>Type</dt>
        <dd>{OFFER_TYPE_DISPLAY[offer.offerType]}</dd>
        <dt>Security</dt>
        <dd>{SECURITY_TYPE_DISPLAY[offer.securityType]}</dd>
        <dt>Price</dt>
        <dd>{priceDescription(offer)}</dd>
        {offer.unitsOffered != null && (
          <>
            <dt>Units offered</dt>
            <dd>{formatUnits(offer.unitsOffered)}</dd>
          </>
        )}
        {offer.minApplicationUnits != null && (
          <>
            <dt>Min. application</dt>
            <dd>{formatUnits(offer.minApplicationUnits)} units</dd>
          </>
        )}
        {offer.minApplicationValue != null && offer.priceCurrency && (
          <>
            <dt>Min. application value</dt>
            <dd>{formatOfferAmount(offer.minApplicationValue, offer.priceCurrency)}</dd>
          </>
        )}
        {offer.expectedProceedsLow != null && offer.proceedsCurrency && (
          <>
            <dt>Expected proceeds</dt>
            <dd>
              {offer.expectedProceedsHigh != null
                ? `${formatOfferAmount(offer.expectedProceedsLow, offer.proceedsCurrency)} – ${formatOfferAmount(offer.expectedProceedsHigh, offer.proceedsCurrency)}`
                : formatOfferAmount(offer.expectedProceedsLow, offer.proceedsCurrency)}
            </dd>
          </>
        )}
        {offer.postListingStatus && (
          <>
            <dt>Post-listing</dt>
            <dd>{POST_LISTING_DISPLAY[offer.postListingStatus]}</dd>
          </>
        )}
        {offer.withdrawalReason && (
          <>
            <dt>Withdrawn</dt>
            <dd>{offer.withdrawalReason}</dd>
          </>
        )}
      </dl>

      {milestones.length > 0 && (
        <div className="offer-section">
          <h4>Key dates</h4>
          <ul className="offer-milestones">
            {milestones.map((m, i) => (
              <li key={i}>
                <strong>{MILESTONE_TYPE_DISPLAY[m.milestoneType as keyof typeof MILESTONE_TYPE_DISPLAY] ?? m.milestoneType}:</strong>{" "}
                {m.onDate}
                {m.note ? ` — ${m.note}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {documents.length > 0 && (
        <div className="offer-section">
          <h4>Documents</h4>
          <ul className="offer-documents">
            {documents.map((d, i) => (
              <li key={i}>
                {DOCUMENT_ROLE_DISPLAY[d.role as keyof typeof DOCUMENT_ROLE_DISPLAY] ?? d.role}
                {d.note ? ` — ${d.note}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {risks.length > 0 && (
        <div className="offer-section">
          <h4>Key risks</h4>
          <ul className="offer-risks">
            {risks.map((r, i) => (
              <li key={i}>
                <strong>{r.riskCategory}:</strong> {r.riskSummary}
                <span className="provenance"> (p. {r.sourcePage})</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {channels.length > 0 && (
        <div className="offer-section">
          <h4>Participation channels</h4>
          <p className="channel-disclaimer">
            SFI never collects funds. These channels are reported from official documents and may change. Verify independently.
          </p>
          <ul className="offer-channels">
            {channels.map((c, i) => (
              <li key={i}>
                {CHANNEL_TYPE_DISPLAY[c.channelType as keyof typeof CHANNEL_TYPE_DISPLAY] ?? c.channelType}:{" "}
                {c.channelName}
                {c.link ? (
                  <>
                    {" — "}
                    <a href={c.link} target="_blank" rel="noopener noreferrer">
                      {c.link}
                    </a>
                  </>
                ) : null}
                {c.note ? ` (${c.note})` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {offer.note && (
        <p className="offer-note">
          <em>{offer.note}</em>
        </p>
      )}

      <p className="offer-provenance">
        Source: document {offer.documentId.slice(0, 8)}…, page {offer.sourcePage}.
        {offer.reviewSelfApproved ? " Self-reviewed." : ""}
      </p>
    </div>
  );
}
