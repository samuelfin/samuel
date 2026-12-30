export const topics = [
  ["Trade", /\b(?:tariffs?|import dut(?:y|ies)|exports?|trade sanctions?)\b/i, "Which products, origins and exemptions are specified? Check Nigerian exporters and importers."],
  ["Currency", /\b(?:forex|foreign exchange|fx|naira|dollars?|exchange rates?)\b/i, "Compare disclosed foreign-currency obligations with foreign-currency income."],
  ["Banking", /\b(?:monetary policy|interest rates?|bank capital|recapitalisation|recapitalization|mpr|cash reserve ratio)\b/i, "Check effective dates and which lenders or borrowers are covered."],
  ["Energy", /\b(?:crude oil|petroleum|fuel subsidies|fuel subsidy|opec|natural gas|electricity)\b/i, "Check production, fuel and power costs separately for producers and users."],
  ["Prices", /\b(?:inflation|consumer prices?|cpi|food prices?)\b/i, "Check comparable periods and distinguish slower inflation from falling prices."],
  ["Fiscal policy", /\b(?:budget|tax(?:es|ation)?|vat|public spending|levies)\b/i, "Check the enacted text, commencement date and affected sectors."],
  ["Capital markets", /\b(?:ngx|nigerian exchange|capital markets?|stock exchange|securities and exchange commission|listed companies)\b/i, "Check the official circular, affected instruments and compliance deadlines."],
] as const;

export type Impact = {
  event_id:string; event_title:string; event_summary:string; occurred_at:string|null;
  event_source_uri:string; company_name:string; exposure_explanation:string;
  exposure_source_uri:string; source_page:number|null; exposure_basis:string;
};

export function detect(text:string) {
  const parts = text.slice(0,100000).split(/(?<=[.!?])\s+|\n+/).map(s=>s.trim()).filter(Boolean);
  const found = new Set<string>();
  const hits = [];
  for (const [index,sentence] of parts.entries()) {
    for (const [topic,pattern,question] of topics) {
      const word = sentence.match(pattern)?.[0];
      const key = topic+" "+sentence.toLowerCase();
      if (!word || found.has(key)) continue;
      found.add(key);
      const context = parts.slice(Math.max(0,index-1),index+2).join(" ");
      // Published transcripts often use curly apostrophes.
      const flag = /\b(?:no|never|not|cannot|none|neither|nor|den(?:y|ies|ied)|without|\w+n't)\b/i.test(context.replace(/[\u2018\u2019\u02bc]/g,"'"))
        ? "Check for denial or exclusion"
        : /\b(?:propos\w*|may|might|could|would|if|consider\w*)\b/i.test(context)
          ? "Check for a proposal or condition" : "Verify policy status";
      hits.push({topic,word,question,context,flag,passage:index+1});
      if (hits.length===50) return hits;
    }
  }
  return hits;
}

export const editions = [
  [6,"Samuel Morning Brief","What changed overnight and what needs confirmation?"],
  [8,"Nigerian Market Outlook","Which confirmed developments are relevant before trading?"],
  [12,"Economic Intelligence Update","Which official indicators have changed?"],
  [16,"Market Review","What was confirmed today by issuers or regulators?"],
  [20,"Tomorrow’s Key Developments","Which scheduled releases have a confirmed date?"],
  [6,"Weekly Intelligence Report","Which developments this week have supporting evidence?"],
] as const;

export function nextEdition(now:Date) {
  const wat = new Date(now.getTime()+3600000);
  const slot = editions.slice(0,5).findIndex(([hour])=>hour>wat.getUTCHours());
  if (slot===-1) wat.setUTCDate(wat.getUTCDate()+1);
  return {date:wat.toISOString().slice(0,10),slot:slot<=0 && wat.getUTCDay()===0 ? 5 : Math.max(slot,0)};
}
