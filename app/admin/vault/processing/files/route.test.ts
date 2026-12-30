import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { GET, POST } from "./route";
import { MAX_BYTES, PART, partSize, safeRoot, validId } from "@/lib/documents/spool";
import { disclosureDraft, repeatedTitles } from "@/lib/announcements/intake";

const session=vi.hoisted(()=>({userId:"11111111-1111-1111-1111-111111111111"}));
vi.mock("@/lib/auth/staff",()=>({requireStaffRole:vi.fn(async()=>session)}));
const base="https://localhost/admin/vault/processing/files?id=";
const key="a".repeat(64);
const url=base+key+"&size=6";
function post(query:string,body:string,origin="https://localhost"){
  return POST(new Request(url+query,{method:"POST",headers:{origin,host:"localhost","x-sfi-vault":"1",
    "x-sfi-rights":"confirmed","x-sfi-name":"test.pdf","content-length":String(body.length)},body}));
}
afterEach(()=>{vi.unstubAllEnvs();});
it("prevents cross-origin, oversized, incomplete and cross-user PDF access",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"sfi-test-"));
  vi.stubEnv("SFI_VAULT_SPOOL",dir);
  try {
    expect((await post("&part=0","%PDF-1","https://other.invalid")).status).toBe(403);
    expect((await post("&part=0","badpdf")).status).toBe(400);
    expect((await post("&finish","1")).status).toBe(409);
    expect((await post("&part=0","%PDF-1")).status).toBe(200);
    expect((await (await GET(new Request(url+"&resume"))).json()).parts).toEqual([0]);
    expect((await post("&finish","1")).status).toBe(200);
    await writeFile(join(dir,session.userId,key,"state.json"),JSON.stringify({sections:[{first:1,last:2}]}));
    expect((await post("&review",JSON.stringify({first:1,last:5,desk:"people",note:"test"}))).status).toBe(400);
    expect((await post("&review",JSON.stringify({first:1,last:2,desk:"people",note:"test"}))).status).toBe(200);
    expect((await (await GET(new Request(url))).json()).reviews).toHaveLength(1);
    session.userId="22222222-2222-2222-2222-222222222222";
    expect((await (await GET(new Request(url))).json()).reviews).toHaveLength(0);
    expect((await GET(new Request(base+"../../test"))).status).toBe(400);
  }finally{await rm(dir,{recursive:true,force:true});}
});
it("queues a finished PDF again on request, only for its owner and only once",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"sfi-test-"));
  vi.stubEnv("SFI_VAULT_SPOOL",dir);
  session.userId="33333333-3333-3333-3333-333333333333";
  const job=join(dir,session.userId,key);
  const list=async()=>(await (await GET(new Request("https://localhost/admin/vault/processing/files"))).json())[0];
  try {
    expect((await post("&retry","1")).status).toBe(409);
    await post("&part=0","%PDF-1");await post("&finish","1");
    expect((await post("&retry","1")).status).toBe(409);
    await writeFile(join(job,"state.json"),JSON.stringify({state:"processing"}));
    expect((await post("&retry","1")).status).toBe(409);
    await writeFile(join(job,"state.json"),JSON.stringify({state:"failed",count:3,total:9,message:"Check file"}));
    expect((await post("&retry&ocr=1","1","https://other.invalid")).status).toBe(403);
    session.userId="22222222-2222-2222-2222-222222222222";
    expect((await post("&retry&ocr=1","1")).status).toBe(409);
    session.userId="33333333-3333-3333-3333-333333333333";
    expect((await post("&retry&ocr=1","1")).status).toBe(200);
    expect(JSON.parse(await readFile(join(job,"retry.json"),"utf8"))).toMatchObject({ocr:true});
    expect(await list()).toMatchObject({state:"queued"});
    expect((await list()).count).toBeUndefined();
    expect((await (await GET(new Request(url))).json()).state).toBeNull();
    expect((await post("&retry","1")).status).toBe(409);
  }finally{await rm(dir,{recursive:true,force:true});}
});
it("bounds individual parts and disallows public paths",()=>{
  expect(safeRoot(join(process.cwd(),"public"))).toBeNull();
  expect(validId("a".repeat(63)+"/")).toBe(false);
  expect(partSize(MAX_BYTES+1,0)).toBe(0);
  expect(partSize(PART+3,1)).toBe(3);
  expect(partSize(8,-1)).toBe(0);
});
it("suggests categories and flags duplicates without discarding disclosures",()=>{
  expect(disclosureDraft("Dividend notice.pdf").category).toBe("corporate_action");
  expect(disclosureDraft("Board appointment").category).toBe("board_change");
  expect(repeatedTitles([{title:"  AGM notice"},{title:"agm  NOTICE.pdf"}])("AGM notice")).toBe(true);
});
