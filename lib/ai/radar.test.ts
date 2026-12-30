import { expect,it } from "vitest";
import { detect,nextEdition,worksheet,type Impact } from "./radar";

it("keeps denials, context and repeated statements together",()=>{
  const hits=detect("We will not change tariffs. Details follow. We will not change tariffs.");
  expect(hits).toHaveLength(1);
  expect(hits[0].flag).toContain("denial");
  expect(hits[0].context).toContain("Details follow");
  expect(detect("We may review foreign exchange rules.")[0].flag).toContain("proposal");
  expect(detect("A taxicab.")).toHaveLength(0);
  for(const denial of ["We won\u2019t change tariffs.","We cannot raise tariffs.","We didn't raise tariffs.",
    "We haven\u2019t agreed tariffs.","Neither side will raise tariffs."])
    expect(detect(denial)[0].flag,denial).toContain("denial");
  expect(detect("We raised tariffs.")[0].flag).toBe("Verify policy status");
});
it("rolls forward in Lagos and selects Sunday",()=>{
  expect(nextEdition(new Date("2026-12-19T20:00:00Z"))).toEqual({date:"2026-12-20",slot:5});
});
it("keeps unrelated, unsafe and unreviewed material out of worksheets",()=>{
  const row:Impact={event_id:"test",event_title:"Tariffs",event_summary:"Test",occurred_at:null,
    event_source_uri:"https://example.org",company_name:"Test issuer",exposure_explanation:"Example only",
    exposure_source_uri:"https://example.org/report",source_page:3,exposure_basis:"sector"};
  expect(worksheet(0,"","Trade",[row])).toContain("p. 3");
  expect(worksheet(0,"","Energy",[row])).not.toContain("Test issuer");
  expect(worksheet(0,"","Trade",[{...row,event_source_uri:"javascript:alert(1)"}])).not.toContain("Test issuer");
  expect(detect("tariffs. ".repeat(50000))).toHaveLength(1);
});
