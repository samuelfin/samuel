import { createHash } from "node:crypto";

// Frozen fingerprints of the 27 source comparisons from 17 December 2026.
// Later imports, including revisions for the same period, need fresh evidence.
const verified = new Set([
  "0a19fe194b22572bf06a41ee4c363c98aa9dabf3dbb42a0d3edbfb6a22db93f6",
  "0d3eb3f66b189207333890484af390e6c7e24b28408cb4d5526b280edf2ef04d",
  "28bc66f658cb77e4700445740274167299248719dc7af0d6b2f77eb0cc98e201",
  "31cfb74888460ae265483abd24117b938d69692b2cb27debbfe8a5ef2191f029",
  "3a6028dc1193fe958b6e9e98163412cff42bfa6aee292ed51943b1efe7fabaff",
  "45a7f48db183aaba0fd65715225f736fc5f281f01dc24598840b880fc00f2b7c",
  "521480101aeba31e5145e8e18cedee500b821946e824215b17796b3b55203532",
  "53d5648722313b311767d6a63d9d570f45a1f9a3229464b7e89b2150f31cc335",
  "6b39f44ce1aa857a85d46404bfb26c5a202f176e897f5d273c19782d3c7a82f3",
  "6c7c3164aa0e019230b87de5c9ba9a52c05f2dba8df8c1184ce340ba63acb2ae",
  "7a3a5a3624a259e46ca5cf37794189c8c518769702e366a95d7a22614ad5dd30",
  "7b95739e16cee202a1bbf84f934082e539bb917aca0cf950e8fe920214d58642",
  "86998d39541b4c2efb6e20d82a8590e7f8fda4884d8db2bb8174ecf06ecd6d8d",
  "8a8ca9cb4e1a3b688a250645ce86fa4997e43545105adff63c604be56144af2f",
  "8bee8d94c1180b1460eca9d0e85ce1944fab021675ba7be1f6dee56ece2f79ef",
  "90661b961c57226828039165d105990c89514fe2c4d0d27db0022fc14e9cd63a",
  "a4f4f3664db83fe9f309d705f8fb25396e4f42791abe3d86c69405f6a01e0394",
  "ab2d61653accac820a0376b688a4cafc8501f05fa28ac614739623b03c0a32a8",
  "b100bb5b9480a399a4e81aaec55c9e8a5cd489fb012cbaa0f55c642e12402a90",
  "be2d7f261ac127fc8bd4827ac5bfb60f681244e90f15b83ddf9ed4e1c9027cd7",
  "cba992b6d3a1d6238637a6503d5e711b59d349ced703e96d88911f7026a1fdb5",
  "d1242ecf80a5504c83f5d9ea215a70b4a23e6f04c620b9acb642ea329e2046b9",
  "de705bec4a4f3ba106cc7dc94b8a4b7bbf53eb13e4d1f04ac38d771676449c27",
  "e8e352b1e0037ae0265aeb04d40d4df37c828853796fca3098f67711215cb528",
  "eed18cea58122067dc387d7f31bb916116e1a1a29f1539ff8dad14dbc9388e6e",
  "f45b1d5be7b3d5cb14d669dbd3a4e4f96e9486a2dedabfcbc99170851ebdd012",
  "fa0bb901beaa77f6967d00e544ff14b5a04337135816fab32ceb626fd089324f",
]);

// Exact FEDFUNDS rows compared with the live FRED API on 18 December 2026.
const fredVerified = new Set([
  "b66410e43fde9972ad4b345d818085fb08ebd1bffc953060149018ff747fde00",
  "82c559d3bce764944bbc24f77149d81abb6389c404545755622a3afac6ea9a14",
  "41691889203b646e27e58bd067ccdc365fec561784709f9b7339e6d0312f5af5",
  "fa43f30b990f5e7b61192fc921155cc371010388df58e9a538d875a61c033165",
  "9e23344b13e095958a88367da39983e0c7418ca187b830f176e9131322e1cdb5",
  "232b54d8589be285f6ecd0c5e21152dcdc8d98e7a56f52fe03bc44bc315ede59",
  "950fd1ab4a4623adc88a8956a877bd6308af10807e9d4c56815e774aa0503a18",
  "d9d43fd5eb6508ccf1fe26740c0e6c226d34117352bef0a858061835bb6ec04b",
  "8eff591dc46fa0532327f6d4fe7422c693da9b14914a6889303c91b13f69e4cd",
  "928f37ed6d235a485474ea94e0fc119c88fdf0b86d1ee062423531766358f3be",
  "02ea55cef1d878ed3a8a2a4e32ac753b7c3dd52c3d1c29b92ab480088ddc03b4",
  "81e4ab37de4cea87903beaacdd796a4ed57fe67fdb564884d53f6a37e32fb87f",
]);

type Candidate = {
  series_id: string;
  period_start: string;
  reported: string;
  retrieved_at: string;
  source_uri: string;
  can_review_value: boolean;
  value_reviewed_at: string | null;
};

export function reviewDraft(row: Candidate): string {
  if (!row.can_review_value && !row.value_reviewed_at) return "";
  const time = Date.parse(row.retrieved_at);
  if (!Number.isFinite(time)) return "";
  const key = createHash("sha256").update([
    row.series_id, row.period_start, row.reported, new Date(time).toISOString(), row.source_uri,
  ].join("|")).digest("hex");
  if (row.series_id === "fred-us-fedfunds") {
    if (!row.can_review_value || row.value_reviewed_at || !fredVerified.has(key)) return "";
    return `US effective federal funds rate (FEDFUNDS), ${row.period_start.slice(0, 7)}, ${row.reported}%. Monthly average, not seasonally adjusted. Matched the FRED API on 18 December 2026. Source publication date pending verification. ${row.source_uri}`;
  }
  if (!verified.has(key)) return "";

  const year = row.period_start.slice(0, 4);
  if (row.series_id === "wb-nga-inflation") {
    if (row.value_reviewed_at) return "";
    return `Nigeria inflation, ${year}, ${row.reported}%. Exact match in the World Bank WDI edition of 8 October 2026 (FP.CPI.TOTL.ZG). Individual release date pending verification. https://datatopics.worldbank.org/world-development-indicators/wdi-archives.html`;
  }
  if (!["eia-nga-production", "eia-nga-consumption"].includes(row.series_id)) return "";
  const monthly = row.series_id === "eia-nga-production";
  const period = monthly ? row.period_start.slice(0, 7) : year;
  const series = monthly ? "crude production (INTL.57-1-NGA-TBPD.M)" : "petroleum consumption (INTL.5-2-NGA-TBPD.A)";
  return `Nigeria ${series}, ${period}, ${row.reported} thousand barrels/day. EIA International confirmed 3 December 2026 as the last revision date for this observation by email on 18 December 2026 UTC. https://www.eia.gov/international/data/csv/metadata.json`;
}
