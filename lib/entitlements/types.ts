export type PlanSlug = "free" | (string & {});
export type EntitlementFeature = "companies" | "financials" | "news" | "ipo" | "methodology" | "corrections" | "research" | "ai_assistant" | "event_impact_map" | "watchlists" | "alerts" | "watchlist_items" | "exports" | "api_access";
export interface UserEntitlements { tier: PlanSlug; }
