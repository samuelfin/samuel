export type ActionType =
  | "cash_dividend"
  | "bonus_issue"
  | "rights_issue"
  | "share_split"
  | "share_consolidation";

export type RatioActionType = Exclude<ActionType, "cash_dividend">;

export type DividendKind = "interim" | "final" | "special";

export type DatePrecision = "day" | "month" | "year";

export type NetBasis = "reported" | "derived" | null;

export interface ActionDate {
  on: string;
  precision: DatePrecision;
}

export interface CorporateActionInput {
  instrumentId: string;
  actionType: ActionType;
  dividendKind: DividendKind | null;
  periodType: string | null;
  periodEnd: string | null;
  currency: string | null;
  grossPerShare: number | null;
  whtRate: number | null;
  netPerShareReported: number | null;
  subscriptionPrice: number | null;
  ratioNew: number | null;
  ratioPerExisting: number | null;
  dates: Partial<Record<DateName, ActionDate>>;
  documentId: string | null;
  sourcePage: number | null;
  announcementId: string | null;
  note: string | null;
  supersedesId: string | null;
  changedFields: string[] | null;
  correctionReason: string | null;
}

export type DateName =
  | "declared"
  | "qualification"
  | "closure"
  | "agm"
  | "payment"
  | "rights_open"
  | "rights_close";

export interface PublishedAction {
  id: string;
  rootActionId: string;
  version: number;
  instrumentId: string;
  actionType: ActionType;
  dividendKind: DividendKind | null;
  periodType: string | null;
  periodEnd: string | null;
  currency: string | null;
  grossPerShare: number | null;
  whtRate: number | null;
  netPerShareReported: number | null;
  netPerShare: number | null;
  netPerShareBasis: NetBasis;
  subscriptionPrice: number | null;
  ratioNew: number | null;
  ratioPerExisting: number | null;
  declaredOn: string | null;
  declaredPrecision: DatePrecision | null;
  qualificationOn: string | null;
  qualificationPrecision: DatePrecision | null;
  closureOn: string | null;
  closurePrecision: DatePrecision | null;
  agmOn: string | null;
  agmPrecision: DatePrecision | null;
  paymentOn: string | null;
  paymentPrecision: DatePrecision | null;
  rightsOpenOn: string | null;
  rightsOpenPrecision: DatePrecision | null;
  rightsCloseOn: string | null;
  rightsClosePrecision: DatePrecision | null;
  documentId: string | null;
  sourcePage: number | null;
  announcementId: string | null;
  sourceRecordId: string | null;
  note: string | null;
  reviewStatus: "approved" | "withdrawn";
  withdrawalReason: string | null;
  withdrawnAt: string | null;
  recordedBy: string;
  reviewedBy: string;
  reviewSelfApproved: boolean;
  createdAt: string;
}

export interface DeclaredDividend {
  rootActionId: string;
  kind: DividendKind;
  currency: string;
  grossPerShare: number | null;
  withdrawn: boolean;
}

export interface FiledDps {
  currency: string;
  value: number;
}

export interface FieldSourceRow {
  rootActionId: string;
  fieldName: string;
  fromVersion: number;
  documentId: string | null;
  sourcePage: number | null;
  announcementId: string | null;
  citedAt: string;
}

export interface FieldSource {
  fieldName: string;
  fromVersion: number;
  documentId: string | null;
  sourcePage: number | null;
  announcementId: string | null;
}

export interface CompanyCorporateActions {
  actions: readonly PublishedAction[];
  fieldSources: ReadonlyMap<string, FieldSource>;
}
