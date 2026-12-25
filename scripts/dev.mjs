// Guest by default. Explicit opt-in for Firebase on loopback only.
import {readFileSync} from "node:fs";
import {createServer} from "node:http";
import {localDb} from "./local-db.mjs";
import worker from "../dist/server/index.js";
const DB=localDb(process.env.LOCAL_DB||":memory:");
const arg=(key)=>{const i=process.argv.indexOf(key);return i>=0?process.argv[i+1]:null};
const port=Number(arg("--port")||process.env.PORT||5173);
const host=arg("--host")||"127.0.0.1";
const useFirebase=process.argv.includes("--firebase");
if(useFirebase&&host!=="127.0.0.1")throw Error("Use the default loopback host for Firebase");
const FIREBASE_WEB_CONFIG=useFirebase?readFileSync(new URL("../data/firebase-local.json",import.meta.url),"utf8"):undefined;
const server=createServer(async(req,res)=>{
 try{
  if(useFirebase&&req.headers.host!=="localhost:"+port){res.writeHead(403);res.end("Use localhost");return}
  const url=new URL(req.url,"http://localhost:"+port);
  const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>1000000){res.writeHead(413);res.end("Request too large");return}chunks.push(c)}
  const raw=Buffer.concat(chunks);
  const headers=new Headers(req.headers);
  for (const key of ["oai-authenticated-user-id","oai-authenticated-user-email","oai-authenticated-user-full-name"])headers.delete(key);
  // Translate reverse proxy origin for the local preview only.
  if(headers.has("origin")&&new URL(headers.get("origin")).host===req.headers.host)headers.set("origin",url.origin);
  const request=new Request(url,{method:req.method,headers,body:["GET","HEAD"].includes(req.method)?undefined:raw});
  let stage="request";
  const response=await worker.fetch(request,{DB,FIREBASE_WEB_CONFIG,LOCAL_AUTH_STAGE:value=>{stage=value}});
  if(useFirebase&&["/api/session","/api/ledger"].includes(url.pathname)&&headers.has("authorization")){
   const label=stage==="verified"&&url.pathname==="/api/ledger"?"ledger":stage;
   res.setHeader("X-Preview-Stage",label);
   if(stage!=="verified"||!response.ok)console.warn("Preview auth",label,response.status);
  }
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){res.statusCode=500;res.end("Local preview failed");console.error('Local request failed')}
});
server.listen(port,host,()=>console.log("PocketLedger preview on port",port));
