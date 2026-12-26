"use client";
import { useEffect, useState, useRef } from "react";
import styles from "../../releases/desk.module.css";

const path="/admin/vault/processing/files";
const chunk=2*1024*1024;
const desks:Record<string,[string,string]>={
  library:["Document review","/admin/documents"],financials:["Financials","/admin/financials"],
  people:["Leadership","/admin/people"],companies:["Company profiles","/admin/companies"],
  governance:["Governance","/admin/companies"],risk:["Risk","/admin/vault"],audit:["Audit","/admin/documents"],
  sectors:["Sector review","/admin/vault/sector-review"],newsroom:["Newsroom","/admin/newsroom"],
  economy:["Economic releases","/admin/releases"],actions:["Corporate actions","/admin/corporate-actions"],
  reject:["Reject suggestion","/admin/documents"]
};
type Job={id:string;name:string;state:string;ocr?:boolean;count?:number;total?:number};
type Section={title:string;first:number;last:number;desk:string};
type Review=Omit<Section,"title">&{note:string;at:string};
type Info={state:{sections?:Section[];errors?:number[];scans?:number[];message?:string}|null;reviews:Review[]};
type Page={page:number;text:string;method:string;rows:string[][]};
async function request(url:string,init?:RequestInit){
  const res=await fetch(path+url,{cache:"no-store",...init});
  if(!res.ok || !res.headers.get("content-type")?.includes("application/json"))
    throw Error(res.status===503?"Private worker storage is not configured.": "Request failed ("+res.status+"). Check your session and worker storage.");
  return res.json();
}

export function Processing(){
  const [jobs,setJobs]=useState<Job[]>([]);
  const [worker,setWorker]=useState<{online:boolean;ocr:boolean}>();
  const [id,select]=useState("");
  const [detail,setDetail]=useState<Info>();
  const [page,go]=useState(1);
  const [record,setRecord]=useState<Page>();
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const [errors,setErrors]=useState<string[]>([]);
  const [error,setError]=useState("");
  const [version,refresh]=useState(0);
  const [filter,search]=useState("");
  const stop=useRef(false);
  const key="?id="+id;
  const selected=jobs.find(j=>j.id===id);
  const section=detail?.state?.sections?.find(s=>s.first<=page&&s.last>=page);
  const total=selected?.count??0;
  useEffect(()=>{
    let active=true;
    async function load(){
      try {
        const [list,health]=await Promise.all([request(""),request("?worker")]);
        const data=id?await request("?id="+id):undefined;
        if(active){setWorker(health);setJobs(list); setDetail(data);setError("");}
      } catch(e){if(active)setError((e as Error).message);}
    }
    void load();
    const timer=setInterval(()=>void load(),15000);
    return ()=>{active=false;clearInterval(timer);};
  },[id,version]);
  useEffect(()=>{
    if(!id||!total)return;
    let active=true;
    request("?id="+id+"&page="+page).then(p=>{if(active)setRecord(p);})
      .catch(()=>{if(active)setError("Page unavailable");});
    return ()=>{active=false;};
  },[id,page,total]);

  async function upload(form:HTMLFormElement){
    const files=Array.from((form.elements.namedItem("files") as HTMLInputElement).files??[]);
    const ocr=(form.elements.namedItem("ocr") as HTMLInputElement).checked;
    stop.current=false;setBusy(true);setErrors([]);
    let accepted=0,present=0;
    for(const file of files){
      if(stop.current)break;
      try {
        setStatus("Checking "+file.name);
        if(!file.size||file.size>256*1024*1024||!file.name.toLowerCase().endsWith(".pdf"))throw Error("Expected PDF up to 256 MB");
        const digest=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
        const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
        const url="?id="+hash+"&size="+file.size+"&ocr="+Number(ocr);
        const headers={"x-sfi-vault":"1","x-sfi-rights":"confirmed","x-sfi-name":encodeURIComponent(file.name)};
        const existing=await request(url+"&resume");
        if(!existing.ready){
          for(let i=0;i*chunk<file.size&&!stop.current;i++){
            if(existing.parts.includes(i))continue;
            setStatus(file.name+" · part "+(i+1)+" of "+Math.ceil(file.size/chunk));
            for(let attempt=0;attempt<3;attempt++){
              try{await request(url+"&part="+i,{method:"POST",headers,body:file.slice(i*chunk,(i+1)*chunk)});break;}
              catch(e){if(attempt===2)throw e;}
            }
          }
          if(stop.current)break;
          await request(url+"&finish",{method:"POST",headers,body:"1"});
          accepted++;
        }else present++;
      }catch(e){setErrors(prev=>[...prev,file.name+" · "+(e as Error).message]);}
    }
    setBusy(false);setStatus(accepted+" of "+files.length+" queued."+(present?" "+present+" already present and not processed again. Open one below to retry it or add OCR.":"")+" Select the same files to resume interrupted uploads.");
    refresh(v=>v+1);
  }

  async function retry(ocr:boolean){
    setBusy(true);setError("");
    try{
      await request(key+"&retry&ocr="+Number(ocr),{method:"POST",headers:{"x-sfi-vault":"1"},body:"1"});
      setRecord(undefined);setDetail(undefined);go(1);refresh(v=>v+1);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }

  return <>
    <section><h2>Batch intake</h2>
      <p role="status">{worker?.online ? "Worker connected" : "Waiting for processing worker. Uploads stay queued."}
        {worker?.online && !worker.ocr && " Tesseract unavailable. Scans require manual review."}</p>
      <p>Select PDFs up to 256 MB and 5,000 pages each. Files upload sequentially. Matching content reuses its original job.</p>
      <form onSubmit={event=>{event.preventDefault();void upload(event.currentTarget);}}>
        <input type="file" accept=".pdf" multiple required name="files" aria-label="PDF files"/>
        <label><span><input type="checkbox" required/> I have rights to store and process every file</span></label>
        <label><span><input type="checkbox" name="ocr" disabled={!worker?.online||!worker.ocr}/> OCR blank pages with Tesseract</span></label>
        <button disabled={busy}>Queue PDFs</button>
        {busy&&<button type="button" onClick={()=>stop.current=true}>Stop after part</button>}
      </form>
      <p role="status">{status}</p>{error&&<p role="alert">{error}</p>}
      {errors.map((e,i)=><p role="alert" key={i}>{e}</p>)}
    </section>
    <section><h2>Processing queue · {jobs.length}</h2>
      <div className={styles.tools}><input placeholder="Find file or status" aria-label="Filter jobs" value={filter} onChange={e=>search(e.target.value)}/>
        <button onClick={()=>refresh(v=>v+1)}>Refresh</button></div>
      <div style={{maxHeight:320,overflow:"auto"}}>{jobs.filter(j=>(j.name+" "+j.state).toLowerCase().includes(filter.toLowerCase())).map(j=>
        <p key={j.id}><button onClick={()=>{select(j.id);go(1);setRecord(undefined);setDetail(undefined);refresh(v=>v+1);}}>{j.name}</button>
          {" · "}{j.state.replaceAll("_"," ")} {j.total?j.count+" / "+j.total+" pages":""}</p>)}</div>
    </section>
    {selected&&<section><h2>{selected.name}</h2><small>SHA-256 · {id}</small>
      <p>{detail?.state?.message ?? selected.state} · {detail?.state?.scans?.length??0} scans · {detail?.state?.errors?.length??0} page issues</p>
      {["failed","manual_review","pending"].includes(selected.state)&&<>
        <div className={styles.tools}>
          <button disabled={busy} onClick={()=>void retry(false)}>Process again</button>
          {!selected.ocr&&<button disabled={busy||!worker?.online||!worker.ocr} onClick={()=>void retry(true)}>Process again with OCR</button>}
        </div>
        <p>Keeps the original and the routing history. Extracted pages are replaced.</p>
      </>}
      {total>0&&<>
        <div className={styles.tools}>
          <select aria-label="Document section" value={section?.first??1} onChange={e=>go(Number(e.target.value))}>
            {detail?.state?.sections?.map(s=><option key={s.first} value={s.first}>{s.first}–{s.last} · {s.title}</option>)}
          </select>
          <button disabled={page<=1} onClick={()=>go(page-1)}>Previous</button>
          <label>Original page<input type="number" min={1} max={total} value={page} onChange={e=>go(Math.max(1,Math.min(total,Number(e.target.value)||1)))}/></label>
          <button disabled={page>=total} onClick={()=>go(page+1)}>Next</button>
        </div>
        <div className={styles.split}>
          <div>{/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={path+key+"&page="+page+"&image"} alt={"Original PDF · page "+page} style={{width:"100%"}}/>
          </div>
          <div><h3>Page {page} · extracted evidence</h3>
            {record?.page===page&&<><p>{record.method}</p><pre>{record.text||"Manual inspection required"}</pre>
              <h3>Candidate rows</h3><table><tbody>{record.rows.map((r,i)=><tr key={i}>{r.map((cell,k)=><td key={k}>{cell}</td>)}</tr>)}</tbody></table></>}
          </div>
        </div>
        {section&&<form key={id+section.first} onSubmit={async event=>{
          event.preventDefault();
          const data=new FormData(event.currentTarget);
          try {
            await request(key+"&review",{method:"POST",headers:{"x-sfi-vault":"1"},body:JSON.stringify({...section,desk:data.get("desk"),note:data.get("note")})});
            refresh(v=>v+1);
          }catch(e){setError((e as Error).message);}
        }}>
          <label>Route pages {section.first}–{section.last}<select name="desk" defaultValue={section.desk}>{Object.entries(desks).map(([k,[label]])=><option key={k} value={k}>{label}</option>)}</select></label>
          <label>Review note<input name="note" maxLength={500} required/></label>
          <button disabled={selected.state==="processing"}>Record routing</button>
        </form>}
        <h3>Routing history · pending staff entry</h3>
        {detail?.reviews.map(r=><p key={r.at}>{r.at} · pp. {r.first}–{r.last} · {r.note} · <a href={desks[r.desk][1]}>{desks[r.desk][0]} →</a></p>)}
      </>}
    </section>}
  </>;
}
