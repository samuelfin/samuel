import type { ChannelType, DocumentRole, MilestoneType, OfferType, PostListingStatus, SecurityType } from "./types";

const CURRENCY_SYMBOLS: Record<string, string> = {
  NGN: "₦",
  USD: "$",
  GBP: "£",
  EUR: "€",
};

function currencySymbol(code: string): string {
  return CURRENCY_SYMBOLS[code] ?? code;
}

function decimalPlaces(value: number): number {
  const s = String(value);
  const dot = s.indexOf(".");
  return dot < 0 ? 0 : s.length - dot - 1;
}

export function formatOfferAmount(value: number, currency: string): string {
  const sym = currencySymbol(currency);
  const dp = Math.max(2, decimalPlaces(value));
  const formatted = value.toLocaleString("en-NG", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return `${sym}${formatted}`;
}

export function formatUnits(value: number): string {
  return value.toLocaleString("en-NG");
}

export function priceDescription(offer: {
  priceFixed: number | null;
  priceLow: number | null;
  priceHigh: number | null;
  priceCurrency: string | null;
}): string {
  if (!offer.priceCurrency) return "Pending verification";
  if (offer.priceFixed != null) return formatOfferAmount(offer.priceFixed, offer.priceCurrency);
  if (offer.priceLow != null && offer.priceHigh != null) {
    return `${formatOfferAmount(offer.priceLow, offer.priceCurrency)} – ${formatOfferAmount(offer.priceHigh, offer.priceCurrency)}`;
  }
  return "Pending verification";
}

export const OFFER_TYPE_DISPLAY: Readonly<Record<OfferType, string>> = {
  ipo: "Initial Public Offering",
  rights_issue: "Rights Issue",
  offer_for_sale: "Offer for Sale",
  supplementary: "Supplementary Offer",
};

export const SECURITY_TYPE_DISPLAY: Readonly<Record<SecurityType, string>> = {
  ordinary_shares: "Ordinary shares",
  preference_shares: "Preference shares",
  bonds: "Bonds",
};

export const MILESTONE_TYPE_DISPLAY: Readonly<Record<MilestoneType, string>> = {
  opening: "Offer opens",
  closing: "Offer closes",
  extension: "Extended to",
  allotment: "Allotment",
  listing: "Expected listing",
  book_build_open: "Book build opens",
  book_build_close: "Book build closes",
  refund: "Refund date",
};

export const DOCUMENT_ROLE_DISPLAY: Readonly<Record<DocumentRole, string>> = {
  prospectus: "Prospectus",
  abridged_particulars: "Abridged particulars",
  exchange_notice: "Exchange notice",
  regulator_approval: "Regulator approval",
  allotment_letter: "Allotment letter",
  pricing_supplement: "Pricing supplement",
  other: "Other",
};

export const CHANNEL_TYPE_DISPLAY: Readonly<Record<ChannelType, string>> = {
  stockbroker: "Stockbroker",
  receiving_bank: "Receiving bank",
  e_ipo_portal: "e-IPO portal",
  registrar: "Registrar",
};

export const POST_LISTING_DISPLAY: Readonly<Record<PostListingStatus, string>> = {
  listed: "Listed",
  withdrawn: "Withdrawn",
  lapsed: "Lapsed",
  oversubscribed_and_listed: "Oversubscribed and listed",
  undersubscribed: "Undersubscribed",
};
