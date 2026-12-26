import type { AnnouncementCategory } from "./validation";

const types: [RegExp, AnnouncementCategory][] = [
  [/\b(delisting|delisted)\b/i,"delisting"],
  [/\bsuspension\b/i,"suspension"],
  [/\b(dividends?|bonus issue|stock split)\b/i,"corporate_action"],
  [/\b(appointment|resignation|retirement|director change)\b/i,"board_change"],
  [/\b(annual general meeting|agm)\b/i,"agm"],
  [/\b(public offer|rights issue|ipo)\b/i,"offer"],
  [/\b(results?|annual report|financial statements?|earnings)\b/i,"results"],
  [/\b(circular|regulation|directive|policy)\b/i,"regulatory"],
];

export function disclosureDraft(title:string) {
  const headline=title.replace(/\s+/g," ").trim().replace(/\.pdf$/i,"");
  const category=types.find(([pattern])=>pattern.test(headline))?.[1] ?? "other";
  return { headline, category, summary:"The source document is titled “"+headline+"”." };
}

export function repeatedTitles(items:{title:string}[]) {
  const seen=new Set<string>(), duplicates=new Set<string>();
  for (const item of items) {
    const key=disclosureDraft(item.title).headline.toLowerCase();
    if(seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return (title:string)=>duplicates.has(disclosureDraft(title).headline.toLowerCase());
}
