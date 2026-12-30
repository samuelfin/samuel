import {createHash} from "node:crypto";
import {mkdir, readdir, readFile, writeFile, lstat} from "node:fs/promises";
import {join} from "node:path";
import {detect, editions, nextEdition} from "../lib/ai/signals.ts";

const [folder,out,permission]=process.argv.slice(2);
if (!folder || !out || permission!=="--authorised") {
  throw new Error("Supply a transcript folder, output folder and --authorised after checking extraction rights.");
}
await mkdir(out,{recursive:true});
const now=new Date();
const {date,slot}=nextEdition(now);
for(const name of await readdir(folder)){
  if (!name.endsWith(".json")) continue;
  try {
    const path=join(folder,name);
    const stat=await lstat(path);
    if(!stat.isFile() || stat.size>1000000) throw new Error();
    const {speaker,source,deliveredAt,retrievedAt,transcript}=JSON.parse(await readFile(path,"utf8"));
    const times=[deliveredAt,retrievedAt];
    if (![speaker,source,transcript,...times].every(x=>typeof x==="string" && x.trim()) ||
      times.some(x=>!/(Z|[+-]\d\d:\d\d)$/.test(x) || !(Date.parse(x)<=now.getTime())) ||
      Date.parse(deliveredAt)>Date.parse(retrievedAt) || speaker.length>120 || source.length>2000 ||
      transcript.length>100000 || new URL(source).protocol!=="https:") throw new Error();
    const revision=createHash("sha256").update(JSON.stringify([source,speaker,deliveredAt,transcript])).digest("hex");
    const hits=detect(transcript);
    const packet={status:"pending",speaker,source,deliveredAt,retrievedAt,revision,
      preparedAt:now.toISOString(),edition:editions[slot][1],date,timeZone:"Africa/Lagos",
      reviewQuestion:editions[slot][2],hits,limitReached:hits.length===50};
    await writeFile(join(out,revision+".json"),JSON.stringify(packet,null,2),{flag:"wx",mode:0o600});
    console.log(JSON.stringify({name,revision,matches:hits.length}));
  } catch(error) {
    if(error.code==="EEXIST") continue;
    process.exitCode=1;
    console.error(JSON.stringify({name,status:"Needs manual review"}));
  }
}
