import { beforeAll, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDatabase, createUser, expectSqlError } from "./db";

let db: PGlite;
let analyst: string;
let reader: string;
beforeAll(async () => {
  db = await createTestDatabase();
  analyst = await createUser(db, { staff: ["analyst"] });
  reader = await createUser(db);
}, 180_000);

async function role<T>(name: "anon" | "sfi_collector" | "service_role", fn: () => Promise<T>) {
  await db.exec("set role " + name);
  try { return await fn(); } finally { await db.exec("reset role"); }
}

it("keeps undated value approvals private until staff verify them and rechecks display rights", async () => {
  const series = "wb-nga-inflation";
  const licence = (await db.query<{id:string}>(`
    insert into public.data_licences(provider_id,product,contract_ref,status,allows_collection,allows_display)
    values('world_bank','test','test','active',true,true) returning id`)).rows[0].id;
  await db.query("update public.datasets set licence_id=$1,is_active=true where id='world_bank.nga_inflation'",[licence]);
  const stage = async (value:string) => {
    await role("sfi_collector",()=>db.query("select public.stage_international($1,$2,$3,'manual')",
      [series,licence,JSON.stringify([{period:"1998",value}])]));
    return (await db.query<{id:string}>("select id from international_queue where series_id=$1 and period_end='1998-12-31'",[series])).rows[0].id;
  };
  const approve = (id:string, actor=analyst, reason="checked source") =>
    db.query("select public.approve_international_value($1,$2,$3)",[actor,id,reason]);
  const read = async () => (await db.query<{id:string}>("select * from public.undated_international_history($1)",[series])).rows;
  const first = await stage("1");
  const desk = () => db.query("select can_review_value,value_reason from international_review_desk where id=$1",[first]);
  await expectSqlError(role("anon",desk));
  expect((await role("service_role",desk)).rows[0]).toMatchObject({can_review_value:true});
  await expectSqlError(role("sfi_collector",()=>approve(first)));
  await expectSqlError(asUser(db,reader,()=>approve(first)));
  await expectSqlError(role("service_role",()=>approve(first,reader)));
  await expectSqlError(approve(first,analyst,"  "));
  await expectSqlError(role("anon",()=>db.query("select * from international_value_reviews")));
  expect(await role("anon",read)).toEqual([]);
  await role("service_role",()=>approve(first));
  expect((await role("service_role",desk)).rows[0]).toMatchObject({can_review_value:false,value_reason:"checked source"});
  await expectSqlError(approve(first));
  const visible = await role("anon",read);
  expect(visible).toMatchObject([{value:"1",series_id:series,reviewed_at:expect.anything()}]);
  expect(visible[0]).not.toHaveProperty("reason");
  expect(visible[0]).not.toHaveProperty("reviewer");
  expect((await db.query("select published_at from source_records where id=$1",[visible[0].id])).rows).toEqual([{published_at:null}]);
  await db.query("update data_licences set allows_display=false where id=$1",[licence]);
  expect(await role("anon",read)).toEqual([]);
  await db.query("update data_licences set allows_display=true where id=$1",[licence]);
  const next = await stage("2");
  expect(await role("anon",read)).toEqual([]);
  await expectSqlError(approve(first));
  await approve(next);
  await db.query("select review_international($1,$2,'reject',null,'withdraw value')",[analyst,next]);
  expect(await role("anon",read)).toEqual([]);
  const last = await stage("3");
  await approve(last);
  await expectSqlError(db.query("select review_international($1,$2,'approve',null,'no date')",[analyst,last]));
  await db.query("select review_international($1,$2,'approve','1999-01-01','verified release')",[analyst,last]);
  expect(await role("anon",read)).toEqual([]);
  expect((await db.query<{n:number}>("select count(*)::int n from international_value_reviews where candidate_id=$1",[last])).rows[0].n).toBe(1);
  await expectSqlError(approve(await stage("4")));
});

for (const [provider, series, period] of [
  ["fred", "fred-us-fedfunds", "2001-02"],
  ["world_bank", "wb-nga-gdp-usd", "2001"],
  ["eia", "eia-us-crude-production", "2001-02"],
  ["eia", "eia-nga-production", "2001-02"],
  ["eia", "eia-nga-consumption", "2001"],
]) {
  it(provider + " enforces licences, separation of roles, revisions and revocation", async () => {
    const licence = (await db.query<{id:string}>(`
      insert into public.data_licences(provider_id,product,contract_ref,status,allows_display)
      values($1,'test','test','active',true) returning id`, [provider])).rows[0].id;
    await db.query("update public.datasets set licence_id=$1,is_active=true where id=(select dataset_id from economic_series where id=$2)",[licence,series]);
    const stage = (value: string, extra = {}) => role("sfi_collector", async () =>
      (await db.query<{n:number}>("select public.stage_international($1,$2,$3,'manual') n",
        [series,licence,JSON.stringify([{period,value,...extra}])])).rows[0].n);
    const queue = () => db.query<{id:string}>("select id from public.international_queue where series_id=$1",[series]);
    const review = (id: string, user = analyst, decision = "approve") =>
      db.query("select public.review_international($1,$2,$3,'2002-02-01','test review')",[user,id,decision]);
    const read = async () => (await db.query("select value from public.reader_economic_observations where series_id=$1",[series])).rows;

    await expectSqlError(stage("1"));
    await db.query("update public.data_licences set allows_collection=true where id=$1",[licence]);
    await expectSqlError(stage("1",{review_status:"approved"}));
    await expectSqlError(stage("NaN"));
    if (series.startsWith("eia-nga-")) {
      await expectSqlError(stage("1", {period: period === "2001" ? "2001-02" : "2001"}));
    }
    await expectSqlError(stage("-1"));
    await expectSqlError(stage("1",{period:"2999"}));
    expect(await stage("1")).toBe(1);
    expect(await stage("1.00")).toBe(0);
    expect(await role("anon",read)).toEqual([]);
    const first = (await role("service_role",queue)).rows[0].id;
    const valueOnly = () => role("service_role",()=>db.query("select approve_international_value($1,$2,'checked')",[analyst,first]));
    if (!series.startsWith("eia-nga-") && provider !== "fred") await expectSqlError(valueOnly());
    await expectSqlError(role("sfi_collector", () => review(first)));
    await expectSqlError(role("anon",queue));
    await expectSqlError(asUser(db,reader,()=>review(first)));
    await expectSqlError(role("service_role",()=>review(first,reader)));
    await db.query("update public.data_licences set allows_display=false where id=$1",[licence]);
    await expectSqlError(valueOnly());
    await expectSqlError(role("service_role",()=>review(first)));
    await db.query("update public.data_licences set allows_display=true where id=$1",[licence]);
    if (series.startsWith("eia-nga-")) await valueOnly();
    if (provider === "fred") {
      const pendingHistory = () => role("anon",()=>db.query(
        "select value,source_uri from undated_international_history($1)", [series]));
      expect((await pendingHistory()).rows).toEqual([]);
      expect((await role("service_role",()=>db.query(
        "select can_review_value from international_review_desk where id=$1",[first]))).rows)
        .toEqual([{can_review_value:true}]);
      await expectSqlError(role("sfi_collector",()=>db.query(
        "select approve_international_value($1,$2,'test')",[analyst,first])));
      await valueOnly();
      await expectSqlError(valueOnly());
      expect((await pendingHistory()).rows).toEqual([{value:"1",source_uri:"https://fred.stlouisfed.org/series/FEDFUNDS"}]);
      expect((await db.query("select provider_record_id,published_at from source_records where dataset_id='fred.us_fedfunds'")).rows)
        .toEqual([{provider_record_id:"FEDFUNDS/2001-02-28",published_at:null}]);
      await db.query("update data_licences set allows_display=false where id=$1",[licence]);
      expect((await pendingHistory()).rows).toEqual([]);
      await db.query("update data_licences set allows_display=true where id=$1",[licence]);
    }
    await role("service_role",()=>review(first));
    await expectSqlError(review(first));
    expect(await role("anon",read)).toEqual([{value:"1"}]);
    expect(await asUser(db,reader,read)).toEqual([{value:"1"}]);
    if (series.startsWith("eia-nga-")) {
      const citation = await role("anon",()=>db.query<{source_uri:string}>("select source_uri from reader_economic_observations where series_id=$1",[series]));
      expect(citation.rows[0].source_uri).toContain("eia.gov/opendata/browser/international?countryRegionId=NGA&productId=" +
        (series === "eia-nga-production" ? "57&activityId=1&unit=TBPD&frequency=monthly" : "5&activityId=2&unit=TBPD&frequency=annual"));
      if (series === "eia-nga-consumption") {
        const fix = (await db.query<{id:string}>(`
          insert into public.international_corrections(original_id,release_date,note,evidence)
          select observation_id,'2002-03-01','Confirmed revision','https://www.eia.gov/test'
          from public.international_reviews where candidate_id=$1 returning id`,[first])).rows[0].id;
        const apply = (actor:string, target=series) => role("service_role",()=>db.query(
          "select public.approve_international_corrections($1,$2,$3)",[actor,target,[fix]]));
        await expectSqlError(apply(reader));
        await expectSqlError(apply(analyst,"eia-nga-production"));
        await apply(analyst);
        await expectSqlError(apply(analyst));
        expect((await role("anon",read))).toEqual([{value:"1"}]);
      }
      await db.query("update public.data_licences set status='terminated' where id=$1",[licence]);
      expect(await role("anon",read)).toEqual([]);
      await expectSqlError(stage("5"));
      return;
    }
    if (provider === "fred") {
      expect((await role("anon",()=>db.query("select * from undated_international_history($1)",[series]))).rows).toEqual([]);
      const history = () => db.query("select source_uri,value from reader_economic_observations where series_id=$1",[series]);
      expect((await role("anon", history)).rows).toEqual([{source_uri:"https://fred.stlouisfed.org/series/FEDFUNDS",value:"1"}]);
      await expectSqlError(stage("100"));
      await expectSqlError(stage("1",{period:"2001"}));
      await db.query("update data_licences set status='terminated' where id=$1",[licence]);
      expect((await role("anon",history)).rows).toEqual([]);
      await expectSqlError(stage("2"));
      return;
    }
    const fix = (await db.query<{id:string}>(`
      insert into public.international_corrections(original_id,release_date,note,evidence)
      select observation_id,'2002-01-01','Correct source date','https://www.eia.gov/test'
      from public.international_reviews where candidate_id=$1 returning id`,[first])).rows[0].id;
    const correct = (actor = analyst, ids = [fix]) => db.query(
      "select public.approve_international_corrections($1,$2,$3)",[actor,series,ids]);
    const drafts = () => db.query("select * from public.international_correction_queue");
    await expectSqlError(role("anon",drafts));
    await expectSqlError(role("sfi_collector",()=>correct()));
    await expectSqlError(asUser(db,reader,()=>correct()));
    await expectSqlError(role("service_role",()=>correct(reader)));
    await expectSqlError(role("service_role",()=>correct(analyst,[fix,fix])));
    expect((await role("service_role",drafts)).rows).toHaveLength(1);
    await role("service_role",()=>correct());
    await expectSqlError(role("service_role",()=>correct()));
    expect((await role("service_role",drafts)).rows).toHaveLength(0);
    expect((await role("anon",()=>db.query(
      "select value,version,correction_reason,published_at::date::text as day from public.reader_economic_observations where series_id=$1",[series]))).rows)
      .toEqual([{value:"1",version:2,correction_reason:"Correct source date",day:"2002-01-01"}]);
    await stage("2");
    const stale = (await queue()).rows[0].id;
    await stage("3");
    await expectSqlError(review(stale));
    await review((await queue()).rows[0].id);
    expect(await role("anon",read)).toEqual([{value:"3"}]);
    await stage("4");
    await review((await queue()).rows[0].id,analyst,"reject");
    expect(await role("anon",read)).toEqual([{value:"3"}]);
    await db.query("update public.data_licences set status='terminated' where id=$1",[licence]);
    expect(await role("anon",read)).toEqual([]);
    await expectSqlError(stage("5"));
  });
}

it("isolates Nigeria licences and preserves negative growth and its source", async () => {
  const licence = (await db.query<{id:string}>(`
    insert into data_licences(provider_id,product,contract_ref,status,allows_display,allows_collection)
    values('world_bank','growth','test','active',true,true) returning id`)).rows[0].id;
  await db.query("update datasets set licence_id=$1,is_active=true where id='world_bank.nga_growth'",[licence]);
  const stage = (series:string) => role("sfi_collector",()=>db.query(
    "select stage_international($1,$2,$3,'scheduled')",[series,licence,JSON.stringify([{period:"2001",value:"-1.2"}])]));
  await expectSqlError(stage("wb-nga-inflation"));
  await stage("wb-nga-growth");
  const query = () => db.query("select value,source_uri from reader_economic_observations where series_id='wb-nga-growth'");
  expect((await role("anon",query)).rows).toHaveLength(0);
  await role("service_role",()=>db.query("select review_international($1,id,'approve','2002-03-01','test release') from international_queue where series_id='wb-nga-growth'",[analyst]));
  expect((await role("anon",query)).rows).toEqual([{value:"-1.2",source_uri:"https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG?locations=NG"}]);
});
