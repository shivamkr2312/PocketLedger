// All records are scoped by verified Firebase identity, never by client-supplied IDs.
const categories = ["Food & Dining","Groceries","Transportation","Fuel","Shopping","Clothing","Entertainment","Telephone & Internet","Education","Beauty & Personal Care","Sports & Fitness","Social & Events","Pets","Rent & Housing","Electricity & Water","Healthcare","Medicines","Travel","Gifts & Donations","Subscriptions","Electronics","Home & Furniture","Insurance","Loan & EMI","Taxes","Repairs & Maintenance","Family & Children","Hobbies","Business & Work","Other"];
const currencies = ["INR","USD","EUR","GBP","AED","CAD","AUD","SGD","JPY"];
const fresh = () => ({transactions:[],budgets:[],goals:[],members:[],splits:[],categories,currency:"INR"});
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const error=(message,status=400)=>json({error:message},status);
const clean=(s,n=120)=>typeof s==="string"?s.trim().slice(0,n):"";
const money=n=>Number.isSafeInteger(n)&&n>0&&n<=100000000000;
const dateOk=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+"T00:00:00Z"))&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;
const monthOk=s=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const ident=s=>typeof s==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(s);
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))).map(v=>v.toString(16).padStart(2,"0")).join("");
function token(){
 const arr=crypto.getRandomValues(new Uint8Array(32));
 return Array.from(arr).map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function body(request){
 if (Number(request.headers.get("content-length")||0)>1000000) throw new Error("Request too large");
 const raw=await request.text(); if(raw.length>1000000)throw new Error("Request too large");
 return JSON.parse(raw);
}
function validateState(s){
 if (!s||!Array.isArray(s.transactions)||!Array.isArray(s.budgets)||!Array.isArray(s.goals)||!Array.isArray(s.categories))throw new Error("Invalid ledger");
 if(s.transactions.length>5000||s.budgets.length>720||s.goals.length>100||s.categories.length>100)throw new Error("Ledger is too large");
 const cats=[...new Set([...categories,...s.categories.map(x=>clean(x,50)).filter(Boolean)])];
 const ids=new Set();
 const tx=s.transactions.map(t=>{
   if(!ident(t.id)||ids.has(t.id)||!money(t.amountPaise)||!dateOk(t.date)||!["income","expense"].includes(t.type)||!cats.includes(t.category))throw new Error("Invalid transaction");
   ids.add(t.id);
   const source=["manual","import","upi"].includes(t.source)?t.source:"manual";
   return {id:t.id,amountPaise:t.amountPaise,date:t.date,type:t.type,category:t.category,merchant:clean(t.merchant),note:clean(t.note,250),source,review:!!t.review,externalId:clean(t.externalId,128)};
 });
 const keys=new Set();
 const budgets=s.budgets.map(b=>{
   const key=b.month+"|"+b.category;
   if(!monthOk(b.month)||!cats.includes(b.category)||!money(b.limitPaise)||keys.has(key))throw new Error("Invalid budget");
   keys.add(key);return {month:b.month,category:b.category,limitPaise:b.limitPaise};
 });
 const goalIds=new Set();
 const goals=s.goals.map(g=>{
   if(!ident(g.id)||goalIds.has(g.id)||!money(g.targetPaise)||!Number.isSafeInteger(g.savedPaise)||g.savedPaise<0||g.savedPaise>g.targetPaise||!clean(g.name,80))throw new Error("Invalid goal");
   goalIds.add(g.id);return {id:g.id,name:clean(g.name,80),targetPaise:g.targetPaise,savedPaise:g.savedPaise};
 });
 const memberInput=s.members??[],splitInput=s.splits??[];
 if(!Array.isArray(memberInput)||!Array.isArray(splitInput)||memberInput.length>200||splitInput.length>2000)throw new Error("Invalid split records");
 const memberIds=new Set(),phones=new Set();
 const members=memberInput.map(m=>{
  if(!ident(m.id)||memberIds.has(m.id)||!clean(m.name,80))throw new Error("Invalid member");
  const phone=clean(m.phone,20);
  if(phone&&(!/^\+[1-9]\d{7,14}$/.test(phone)||phones.has(phone)))throw new Error("Invalid or duplicate member phone");
  memberIds.add(m.id);if(phone)phones.add(phone);return {id:m.id,name:clean(m.name,80),phone};
 });
 const splitIds=new Set();
 const splits=splitInput.map(b=>{
  if(!ident(b.id)||splitIds.has(b.id)||!money(b.totalPaise)||!Number.isSafeInteger(b.ownPaise)||b.ownPaise<0||b.ownPaise>b.totalPaise||!dateOk(b.date)||!cats.includes(b.category)||!clean(b.merchant)||!Array.isArray(b.shares)||!b.shares.length||b.shares.length>30)throw new Error("Invalid split bill");
  splitIds.add(b.id);
  const used=new Set();
  const shares=b.shares.map(h=>{
   if(!memberIds.has(h.memberId)||used.has(h.memberId)||!money(h.amountPaise)||!Array.isArray(h.payments)||h.payments.length>100)throw new Error("Invalid member share");
   used.add(h.memberId);const paymentIds=new Set();
   const payments=h.payments.map(p=>{if(!ident(p.id)||paymentIds.has(p.id)||!money(p.amountPaise)||!dateOk(p.date)||p.date<b.date)throw new Error("Invalid repayment");paymentIds.add(p.id);return {id:p.id,amountPaise:p.amountPaise,date:p.date}});
   if(payments.reduce((sum,p)=>sum+p.amountPaise,0)>h.amountPaise)throw new Error("Invalid repayment total");
   return {memberId:h.memberId,amountPaise:h.amountPaise,payments};
  });
  if(b.ownPaise+shares.reduce((sum,h)=>sum+h.amountPaise,0)!==b.totalPaise)throw new Error("Invalid split total");
  return {id:b.id,totalPaise:b.totalPaise,ownPaise:b.ownPaise,date:b.date,category:b.category,merchant:clean(b.merchant),mode:b.mode==="custom"?"custom":"equal",shares};
 });
 return {transactions:tx,budgets,goals,members,splits,categories:cats,currency:currencies.includes(s.currency)?s.currency:"INR"};
}
async function readLedger(db,user){
 await db.prepare("INSERT OR IGNORE INTO ledger(user_id,version,data) VALUES(?,0,?)").bind(user,JSON.stringify(fresh())).run();
 const row=await db.prepare("SELECT version,data FROM ledger WHERE user_id=?").bind(user).first();
 return {version:row.version,state:JSON.parse(row.data)};
}
async function saveLedger(db,user,version,state){
 const r=await db.prepare("UPDATE ledger SET version=version+1,data=? WHERE user_id=? AND version=?").bind(JSON.stringify(state),user,version).run();
 return r.meta.changes===1;
}
async function deviceImport(request,db){
 const auth=request.headers.get("authorization")||"";
 if(!/^Bearer [0-9a-f]{64}$/.test(auth))return error("Device authentication required",401);
 const owner=await db.prepare("SELECT user_id FROM device_token WHERE token_hash=?").bind(await hash(auth.slice(7))).first();
 if(!owner)return error("Device token invalid or revoked",401);
 const t=await body(request);
 if(!ident(t.externalId)||!money(t.amountPaise)||!dateOk(t.date)||!clean(t.merchant))return error("Invalid transaction");
 const id="upi_"+(await hash(t.externalId)).slice(0,48);
 for(let tries=0;tries<5;tries++){
   const ledger=await readLedger(db,owner.user_id);
   const state=ledger.state;
   if(state.currency!=="INR")return error("UPI requires an INR ledger",409);
   if(state.transactions.some(x=>x.id===id||x.externalId===t.externalId))return json({ok:true,duplicate:true});
   const category=state.categories.includes(t.category)?t.category:"Other";
   state.transactions.push({id,amountPaise:t.amountPaise,date:t.date,type:"expense",category,merchant:clean(t.merchant),note:"Detected on Android",source:"upi",review:!!t.review||category==="Other",externalId:t.externalId});
   if(state.transactions.length>5000)return error("Ledger transaction limit reached",409);
   if(await saveLedger(db,owner.user_id,ledger.version,state))return json({ok:true,duplicate:false},201);
 }
 return error("Ledger changed; retry",409);
}
// Firebase web configuration is public; service credentials are never returned.
function firebaseConfig(env){
 try{
  const c=JSON.parse(env.FIREBASE_WEB_CONFIG||"null");
  if(!c||!c.apiKey||!c.projectId||!c.authDomain||!c.appId)return null;
  return {apiKey:c.apiKey,projectId:c.projectId,authDomain:c.authDomain,appId:c.appId};
 }catch{return null}
}
// Only the test suite injects an identity. The HTTP server never binds this.
let signingKeys=[], validUntil=0;
const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
const decodePart=s=>JSON.parse(new TextDecoder().decode(bytes(s)));
async function verifiedIdentity(request,env){
 if(typeof env.LOCAL_TEST_AUTH==="function")return env.LOCAL_TEST_AUTH(request);
 const trace=typeof env.LOCAL_AUTH_STAGE==="function"?env.LOCAL_AUTH_STAGE:()=>{};
 trace("token-format");
 const cfg=firebaseConfig(env), auth=request.headers.get("authorization")||"";
 if(!cfg||auth.length>16000||!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth))return null;
 const idToken=auth.slice(7),[h,p,s]=idToken.split("."),now=Math.floor(Date.now()/1000);
 let header,c;
 try{header=decodePart(h);c=decodePart(p)}catch{return null}
 // A freshly refreshed Firebase token may be a few seconds ahead of the host.
 // Allow this only for issuance. Expiration and revocation stay strict.
 const issueSkewSeconds=10;
 trace("token-claims");
 if(header?.alg!=="RS256"||typeof header.kid!=="string"||!header.kid||
    c?.aud!==cfg.projectId||c.iss!=="https://securetoken.google.com/"+cfg.projectId||
    typeof c.sub!=="string"||!c.sub.trim()||c.sub.length>128||
    ![c.exp,c.iat,c.auth_time].every(Number.isSafeInteger)||c.exp<=now||c.exp<=c.iat||c.iat>now+issueSkewSeconds||
    c.auth_time>c.iat||c.auth_time<=0||c.email_verified!==true||typeof c.email!=="string"||!c.email||
    !["password","google.com"].includes(c.firebase?.sign_in_provider)||c.firebase?.tenant)return null;
 trace("google-keys");
 if(now>=validUntil){
  const response=await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
  if(!response.ok)throw Error("signing service");
  signingKeys=(await response.json()).keys;
  validUntil=now+Math.min(3600,Number(response.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1]||60));
 }
 const jwk=signingKeys.find(k=>k.kid===header.kid&&k.kty==="RSA"&&k.alg==="RS256");
 if(!jwk)return null;
 trace("signature");
 try{
  const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  if(!await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,bytes(s),new TextEncoder().encode(h+"."+p)))return null;
 }catch{return null}
 trace("firebase-lookup");
 // Also reject disabled, revoked, deleted or changed accounts.
 const r=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(cfg.apiKey),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken})});
 trace("firebase-lookup-"+r.status);
 if(r.status===403||r.status===429||r.status>=500)throw Error("account service");
 if(!r.ok)return null;
 const u=(await r.json()).users?.[0];
 trace("account-policy");
 if(!u||u.localId!==c.sub||u.disabled||u.emailVerified!==true||u.email!==c.email||Number(u.validSince)>c.auth_time)return null;
 trace("verified");
 return {id:"firebase:"+cfg.projectId+":"+u.localId,name:u.email};
}
export default {async fetch(request,env){
 const url=new URL(request.url), path=url.pathname;
 try{
  if(path==="/api/auth-config"){
   const config=firebaseConfig(env);return json(config?{mode:"firebase",config}:{mode:"unconfigured"});
  }
  let identity=null;
  if(path.startsWith("/api/")&&path!=="/api/device/transactions"){
   try{identity=await verifiedIdentity(request,env)}
   catch{return error("Identity service unavailable",503)}
  }
  const user=identity?.id;
  if(path==="/api/session")return json({signedIn:!!user,name:identity?.name||null});
  if(path==="/api/device/transactions"&&request.method==="POST")return await deviceImport(request,env.DB);
  if(path.startsWith("/api/")){
   if(!user)return error("Sign in required",401);
   if(!env.DB)return error("Database unavailable",503);
   // Reject cross-origin browser writes. Android endpoint authenticates separately.
   if(request.method!=="GET"&&request.headers.get("origin")&&request.headers.get("origin")!==url.origin)return error("Wrong origin",403);
   if(path==="/api/ledger"&&request.method==="GET")return json(await readLedger(env.DB,user));
   if(path==="/api/ledger"&&request.method==="PUT"){
    const input=await body(request);const state=validateState(input.state);
    if(!Number.isSafeInteger(input.version)||input.version<0)return error("Invalid version");
    if(!await saveLedger(env.DB,user,input.version,state))return error("Data changed on another device. Refresh and try again.",409);
    return json({ok:true,version:input.version+1});
   }
   if(path==="/api/devices"&&request.method==="GET"){
    const r=await env.DB.prepare("SELECT token_hash,device_name,created_at FROM device_token WHERE user_id=? ORDER BY created_at DESC").bind(user).all();
    return json({devices:r.results.map(x=>({id:x.token_hash, name:x.device_name,createdAt:x.created_at}))});
   }
   if(path==="/api/devices"&&request.method==="POST"){
    const input=await body(request), name=clean(input.name,60)||"Android phone";
    const row=await env.DB.prepare("SELECT count(*) AS count FROM device_token WHERE user_id=?").bind(user).first();
    if(row.count>=8)return error("Revoke an existing device first.",409);
    const value=token(), id=await hash(value);
    await env.DB.prepare("INSERT INTO device_token(token_hash,user_id,device_name,created_at) VALUES(?,?,?,?)").bind(id,user,name,new Date().toISOString()).run();
    return json({token:value,id},201);
   }
   if(path==="/api/devices"&&request.method==="DELETE"){
    const input=await body(request);
    if(!/^[0-9a-f]{64}$/.test(input.id||""))return error("Invalid device");
    await env.DB.prepare("DELETE FROM device_token WHERE user_id=? AND token_hash=?").bind(user,input.id).run();return json({ok:true});
   }
   return error("Not found",404);
  }
  const asset=path==="/"?"index.html":path==="/style.css"?"style.css":path==="/app.js"?"app.js":null;
  if(!asset)return new Response("Not found",{status:404});
  const types={"index.html":"text/html","style.css":"text/css","app.js":"application/javascript"};
  return new Response(ASSETS[asset],{headers:{"cross-origin-opener-policy":"same-origin-allow-popups","content-type":types[asset]+"; charset=utf-8","cache-control":"no-cache","x-content-type-options":"nosniff","referrer-policy":"no-referrer","content-security-policy":"default-src 'self'; script-src 'self' https://apis.google.com https://www.gstatic.com https://www.google.com https://www.recaptcha.net; style-src 'self' 'unsafe-inline'; connect-src 'self' https://*.googleapis.com https://www.google.com https://www.recaptcha.net https://*.firebaseapp.com; img-src 'self' data: https://www.gstatic.com https://www.google.com; frame-src https://www.google.com https://www.recaptcha.net https://*.firebaseapp.com; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'none'"}});
 }catch(e){return error(e instanceof SyntaxError?"Invalid JSON":e.message?.includes("Invalid")||e.message?.includes("large")?e.message:"Unable to complete request",400);}
}};
