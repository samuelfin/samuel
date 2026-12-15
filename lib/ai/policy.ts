import type { AiRequestKind } from "./types";

const STOP_WORDS = new Set([
  "a", "about", "after", "all", "an", "and", "are", "as", "at", "be", "been", "before", "between",
  "by", "can", "company", "compare", "did", "do", "does", "for", "from", "give", "has", "have", "how",
  "i", "in", "into", "is", "it", "its", "latest", "me", "of", "on", "or", "our", "please", "show", "tell",
  "than", "that", "the", "their", "them", "there", "this", "to", "us", "was", "we", "what", "when", "where",
  "were", "which", "who", "why", "will", "with", "would", "year", "years",
]);

export function normalizeQuestion(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.normalize("NFKC").replace(/[\u0000-\u001f\u007f]/g, " ").trim().replace(/\s+/g, " ").slice(0, 2000);
}

export function classifyQuestion(question: string): AiRequestKind {
  const text = question.toLowerCase();
  if (/\b(ceo|chief executive|director|chairman|chairperson|executive|leadership)\b/.test(text)) return "person";
  if (/\b(prospectus|offer document|offer circular|ipo document)\b/.test(text)) return "prospectus";
  if (/\b(briefing|daily brief|morning note)\b/.test(text)) return "briefing";
  if (/\b(company|companies|bank|issuer|listed|gtco|zenith|dangote|seplat|airtel|nestle|access|uba)\b/.test(text)) return "company";
  return "general";
}

/** Keep advice and predictions outside the initial explain-only release. */
export function isUnsupportedAdvice(question: string): boolean {
  return /\b(should i|should we|recommend(?:ation)?|buy|sell|hold|short|price target|target price|will .* (?:rise|fall|outperform|underperform)|best stock|guaranteed return|success rate|portfolio allocation|what to invest in)\b/i.test(question);
}

export function retrievalTerms(question: string): string[] {
  const terms = question.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]{1,79}/gu) ?? [];
  return [...new Set(terms.filter((term) => !STOP_WORDS.has(term)))].slice(0, 12);
}

/** Citation URLs must be HTTPS; the UI renders them as links only after this check. */
export function safeCitationUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}
