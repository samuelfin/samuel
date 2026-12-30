import { mkdir, readFile, readdir, writeFile, link, unlink, stat, statfs } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { requireStaffRole } from "@/lib/auth/staff";
import { safeRoot, validId, partSize, PART } from "@/lib/documents/spool";

export const dynamic = "force-dynamic";
const headers={"Cache-Control":"private, no-store"};
function reply(value:unknown,status=200){return Response.json(value,{status,headers});}
async function folder(){
  const user=await requireStaffRole(["analyst","editor","financial_analyst"]);
  const root=safeRoot(process.env.SFI_VAULT_SPOOL ||
    (process.env.NODE_ENV==="development" ? join(process.cwd(),"exports","private-vault") : undefined));
  if(!root || !/^[0-9a-f-]{36}$/i.test(user.userId)) return null;
  const path=join(root,user.userId);
  await mkdir(path,{recursive:true,mode:0o700});
  return path;
}
async function json(path:string){
  try { return JSON.parse(await readFile(path,"utf8")); }
  catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return null;throw e;}
}
async function once(path:string,data:Uint8Array|string){
  const temp=path+"."+randomUUID();
  await writeFile(temp,data,{flag:"wx",mode:0o600});
  try {await link(temp,path);}
  catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
  finally {await unlink(temp);}
}

export async function GET(request:Request){
  const root=await folder();
  if(!root)return reply({error:"Private processing storage is not configured."},503);
  const q=new URL(request.url).searchParams;
  const id=q.get("id");
  if(q.has("worker")){
    const status=await json(join(root,"..","worker.json"));
    return reply({online:!!status && Date.now()/1000-status.checked<60,ocr:status?.ocr===true});
  }
  if(id===null){
    const jobs=[];
    for(const key of (await readdir(root)).filter(validId)){
      const dir=join(root,key);
      const meta=await json(join(dir,"ready.json"));
      if(!meta)continue;
      // A requested retry waits for the worker, which clears the old result itself.
      const state=await json(join(dir,"retry.json"))?null:await json(join(dir,"state.json"));
      jobs.push({id:key,...meta,state:state?.state??"queued",count:state?.count,total:state?.total});
    }
    return reply(jobs);
  }
  if(!validId(id))return reply({},400);
  const dir=join(root,id);
  if(q.has("resume")){
    const parts:string[]=await readdir(dir).catch((e:NodeJS.ErrnoException)=>{if(e.code==="ENOENT")return [];throw e;});
    return reply({ready:parts.includes("ready.json"),parts:parts.filter(x=>/^\d{3}\.part$/.test(x)).map(x=>Number(x.slice(0,3)))});
  }
  const page=q.get("page");
  if(!page){
    const logs=join(dir,"reviews");
    const files=await readdir(logs).catch((e:NodeJS.ErrnoException)=>{if(e.code==="ENOENT")return [];throw e;});
    const reviews=await Promise.all(files.filter(f=>f.endsWith(".json")).map(f=>json(join(logs,f))));
    return reply({state:await json(join(dir,"retry.json"))?null:await json(join(dir,"state.json")),reviews:reviews.sort((a,b)=>b.at.localeCompare(a.at))});
  }
  if(!/^[1-9]\d{0,3}$/.test(page))return reply({},400);
  if(q.has("image")){
    const image=await readFile(join(dir,page+".jpg")).catch(()=>null);
    return image?new Response(new Uint8Array(image),{headers:{...headers,"Content-Type":"image/jpeg"}}):reply({},404);
  }
  return reply(await json(join(dir,page+".json")));
}

export async function POST(request:Request){
  const origin=request.headers.get("origin");
  if(request.headers.get("x-sfi-vault")!=="1" || !origin || !URL.canParse(origin) ||
      new URL(origin).host!==request.headers.get("host") || !/^https?:$/.test(new URL(origin).protocol))
    return reply({},403);
  const root=await folder();
  if(!root)return reply({},503);
  const q=new URL(request.url).searchParams;
  const id=q.get("id")??"";
  if(!validId(id))return reply({},400);
  const dir=join(root,id);
  const length=Number(request.headers.get("content-length"));
  if(!Number.isInteger(length)||length<1||length>PART)return reply({},413);
  if(q.has("review")){
    if(length>4096)return reply({},413);
    const {first,last,desk,note}=await request.json();
    const state=await json(join(dir,"state.json"));
    if(!state?.sections?.some((s:{first:number;last:number})=>s.first===first && s.last===last)
       || !["financials","companies","people","actions","newsroom","sectors","economy","governance","audit","risk","library","reject"].includes(desk)
       || typeof note!=="string" || !note.trim() || note.length>500)return reply({},400);
    const record={first,last,desk,note,at:new Date().toISOString()};
    await mkdir(join(dir,"reviews"),{recursive:true,mode:0o700});
    await once(join(dir,"reviews",randomUUID()+".json"),JSON.stringify(record));
    return reply(record);
  }
  if(q.has("retry")){
    const [meta,state,waiting]=await Promise.all(["ready.json","state.json","retry.json"].map(f=>json(join(dir,f))));
    if(!meta||waiting||!["failed","manual_review","pending"].includes(state?.state))return reply({},409);
    await once(join(dir,"retry.json"),JSON.stringify({ocr:q.get("ocr")==="1",at:new Date().toISOString()}));
    return reply({queued:true});
  }
  const bytes=Number(q.get("size"));
  if(!partSize(bytes,0)||request.headers.get("x-sfi-rights")!=="confirmed")return reply({},400);
  const name=request.headers.get("x-sfi-name");
  if(!name||name.length>1500)return reply({},400);
  const title=decodeURIComponent(name);
  if(!/\.pdf$/i.test(title)||title.length>250)return reply({},400);
  const space=await statfs(root);
  if(space.bavail*space.bsize<bytes+1024**3)return reply({},507);
  await mkdir(dir,{recursive:true,mode:0o700});
  if(await json(join(dir,"ready.json")))return reply({ready:true});
  const index=Number(q.get("part"));
  if(q.has("finish")){
    for(let i=0;i<Math.ceil(bytes/PART);i++){
      const part=await stat(join(dir,String(i).padStart(3,"0")+".part")).catch(()=>null);
      if(part?.size!==partSize(bytes,i))return reply({},409);
    }
    await once(join(dir,"ready.json"),JSON.stringify({name:title,bytes,ocr:q.get("ocr")==="1",rightsConfirmedAt:new Date().toISOString()}));
    return reply({ready:true});
  }
  if(!q.has("part")||length!==partSize(bytes,index))return reply({},400);
  const body=Buffer.from(await request.arrayBuffer());
  if(body.length!==length||(!index && body.subarray(0,5).toString()!=="%PDF-"))return reply({},400);
  await once(join(dir,String(index).padStart(3,"0")+".part"),body);
  return reply({part:index});
}
