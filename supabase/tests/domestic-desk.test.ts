import { it, expect } from "vitest";
import { createTestDatabase, createUser, expectSqlError } from "./db";

it("keeps domestic proposals private, checks the original and rechecks rights on human approval", async () => {
  const db = await createTestDatabase();
  try {
    const actor = await createUser(db, {admin:true});
    const outsider = await createUser(db);
    const sha = "a".repeat(64);
    await db.exec(`insert into public.data_licences(provider_id,product,status,allows_display,allows_collection)
        values('cbn','test','active',true,true);
      update public.datasets set licence_id=(select id from public.data_licences where product='test'),is_active=true where id='cbn.publications';
      update public.platform_settings set value='true' where key='collector.cbn.rights_approved';`);
    await db.query("select * from public.record_collector_batch('cbn','cbn.publications',$1::jsonb,'manual')",[JSON.stringify([{
      title:"Test release", source_uri:"https://www.cbn.gov.ng/test.pdf",content_sha256:sha,
      metadata:{},quality_checks:[],document:{kind:"statistical_release",mime_type:"application/pdf",size_bytes:10,storage_path:"collector-pending/"+sha}
    }])]);
    const src = (await db.query<{id:string; document_id:string}>("select id,document_id from public.source_records where content_sha256=$1",[sha])).rows[0];
    const propose = {source:src.id,series:"usdngn-official",start:"2001-01-05",end:"2001-01-05",page:1,reported:"1.23",released:"2001-01-05T15:00Z"};
    const call = (action:string,fields:object,user=actor) => db.query<{id:string}>("select public.domestic_desk($1,$2,$3) id",[user,action,JSON.stringify(fields)]);
    await expectSqlError(call("propose",propose));
    await db.query("select public.review_document($2,$1,'approved')",[actor,src.document_id]);
    await expectSqlError(call("propose",propose,outsider));
    await expectSqlError(call("propose",{...propose,series:"cpi-food-yoy"}));
    await expectSqlError(call("propose",{...propose,start:"2001-01-01"}));
    // A rejection made by mistake must not block the same correct figure.
    const mistake=(await call("propose",propose)).rows[0];
    await expectSqlError(call("propose",propose));
    await call("reject",{id:mistake.id,reason:"Clicked by mistake"});
    const {id}=(await call("propose",propose)).rows[0];
    await expectSqlError(call("propose",propose));
    const decision={id,reason:"Compared with the original"};
    await db.exec("set role sfi_collector");
    await expectSqlError(call("approve",decision));
    await db.exec("reset role; set role authenticated");
    await expectSqlError(db.exec("select * from public.domestic_candidates"));
    await db.exec("reset role; update public.platform_settings set value='false' where key='domestic.allow_self_review'");
    await expectSqlError(call("approve",decision));
    await db.exec("update public.platform_settings set value='true' where key='domestic.allow_self_review'; update public.datasets set is_active=false where id='cbn.publications'");
    await expectSqlError(call("approve",decision));
    await db.exec("update public.datasets set is_active=true where id='cbn.publications'");
    expect((await db.query("select * from public.reader_economic_observations")).rows).toHaveLength(0);
    await call("approve",decision);
    await expectSqlError(call("approve",decision));
    await expectSqlError(call("propose",propose));
    // Approval records evidence against the same document; only the original may be offered again.
    expect((await db.query("select id from public.source_records where document_id=$1",[src.document_id])).rows).toHaveLength(2);
    await db.exec("set role service_role");
    expect((await db.query("select id,title,provider_id from public.domestic_originals")).rows).toEqual([{id:src.id,title:"Test release",provider_id:"cbn"}]);
    await db.exec("reset role; set role authenticated");
    await expectSqlError(db.exec("select * from public.domestic_originals"));
    await db.exec("reset role");
    expect((await db.query("select self_reviewed from public.domestic_decisions where decision='approve'")).rows).toEqual([{self_reviewed:true}]);
    await db.exec("set role anon");
    expect((await db.query("select source_page,value from public.reader_economic_observations")).rows).toEqual([{source_page:1,value:"1.23"}]);
  } finally {await db.close();}
},120000);
