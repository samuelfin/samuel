"use client";

import Link from "next/link";
import { useState } from "react";
import { detect, editions, topics, worksheet, type Impact } from "@/lib/ai/radar";
import { AssistantForm } from "@/app/terminal/ai/assistant-form";

export function Radar({rows,edition,ai}:{rows:Impact[];edition:{date:string;slot:number};ai:boolean}){
  const [hits,setHits]=useState<ReturnType<typeof detect>|null>(null);
  const [slot,setSlot]=useState(edition.slot);
  const [date,setDate]=useState(edition.date);
  const [topic,setTopic]=useState<string>(topics[0][0]);
  const [selected,setSelected]=useState<number|null>(null);
  const hit=selected===null?null:hits?.[selected];
  const [source,setSource]=useState("");
  const draft=worksheet(slot,date,topic,rows);
  return <>
    <p>Use an authorised transcript. Scanning runs in this browser. The AI evidence check below receives a separate question.</p>
    <form className="admin-form" onChange={()=>{setHits(null);setSelected(null);}} onSubmit={event=>{
      event.preventDefault();
      const form=new FormData(event.currentTarget);
      setSource([form.get("speaker"),form.get("time")+" WAT",form.get("source")].join(" · "));
      const matches=detect(String(form.get("transcript")));
      setHits(matches);
      if(matches.length){setSelected(0);setTopic(matches[0].topic);}
    }}>
      <label>Speaker<input name="speaker" required maxLength={120}/></label>
      <label>Delivered at (WAT)<input name="time" type="datetime-local" required/></label>
      <label>Official transcript URL<input name="source" type="url" required pattern="https://.+" maxLength={1000}/></label>
      <label>Transcript (up to 100,000 characters)<textarea name="transcript" rows={7} required maxLength={100000}/></label>
      <button className="btn btn-primary">Find relevant passages</button>
    </form>
    {hits && <section aria-live="polite">
      <h3>{hits.length===50?"First 50 matches":hits.length+" matches"}</h3>
      {!hits.length && <p>No tracked terms found. Review the original for other relevant statements.</p>}
      {hits.map((h,i)=><details key={i}>
        <summary>{h.topic} · “{h.word}” · Passage {h.passage} · {h.flag}</summary>
        <blockquote>{h.context}</blockquote><p>{h.question}</p>
        <button type="button" className="btn" onClick={()=>{setTopic(h.topic);setSelected(i);}}>Use this passage</button>
      </details>)}
    </section>}
    <hr/>
    <h2>Edition worksheet</h2>
    <div className="admin-form">
      <label>Edition<select value={slot} onChange={e=>setSlot(Number(e.target.value))}>
        {editions.map(([hour,name],i)=><option key={name} value={i}>{name} · {i===5?"Sunday ":""}{String(hour).padStart(2,"0")}:00 WAT</option>)}
      </select></label>
      <label>Edition date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
      <label>Topic<select value={topic} onChange={e=>{setTopic(e.target.value);setSelected(null);}}>
        {topics.map(([label])=><option key={label}>{label}</option>)}
      </select></label>
      {hit && <label>Unverified passage for the event desk<textarea readOnly rows={5} value={[source,"Passage "+hit.passage,hit.flag,hit.context].join("\n")}/></label>}
      <p><Link target="_blank" href="/admin/ai-events">Record a pending event and cite its approved source ↗</Link></p>
      <label>Reviewed background · Copy to the editorial desk after checking relevance<textarea readOnly rows={13} value={draft}/></label>
      <p><Link target="_blank" href="/admin/editorial">Write a cited article ↗</Link> · <Link href="/admin/publications">Publication centre</Link></p>
    </div>
    <h3>AI evidence check</h3>
    <AssistantForm key={topic+slot} enabled={ai} initialQuestion={"Prepare a briefing on "+topic+" in Nigeria for the "+editions[slot][1]+". Cite approved disclosures and flag missing evidence."}
      statusMessage={ai?"Only AI-licensed evidence qualifies. Generated briefings require human review.":"AI evidence is unavailable on this account."}/>
    <Link href="/admin/ai-briefings">Review generated briefings</Link>
  </>;
}
