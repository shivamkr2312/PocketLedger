import test from "node:test";
import assert from "node:assert/strict";
import {localDb} from "../scripts/local-db.mjs";
import worker from "../dist/server/index.js";

test("Firebase signatures, verified email, provider policy, linked UID and isolation",async t=>{
 const DB=localDb(), projectId="fixture-only";
 const env={DB,FIREBASE_WEB_CONFIG:JSON.stringify({apiKey:"fake",projectId,authDomain:"fixture.invalid",appId:"fixture"})};
 const alg={name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"};
 const pair=await crypto.subtle.generateKey({...alg,modulusLength:2048,publicExponent:new Uint8Array([1,0,1])},true,["sign","verify"]);
 const {n,e}=await crypto.subtle.exportKey("jwk",pair.publicKey);
 const key={n,e,kty:"RSA",alg:"RS256",kid:"fixture",use:"sig"};
 const enc=obj=>Buffer.from(JSON.stringify(obj)).toString("base64url");
 const now=Math.floor(Date.now()/1000);
 const claims={sub:"one",email:"one@example.invalid",email_verified:true,firebase:{sign_in_provider:"password"},auth_time:now-10,iat:now,exp:now+600,aud:projectId,iss:"https://securetoken.google.com/"+projectId};
 let account={localId:"one",email:claims.email,emailVerified:true,validSince:String(now-10)};
 t.mock.method(globalThis,"fetch",async url=>{
  if(url.includes("/jwk/"))return Response.json({keys:[key]});
  assert.match(url,/accounts:lookup/);
  return Response.json({users:[account]});
 });
 async function call(overrides={},body,tamper=false){
  const input=enc({alg:"RS256",kid:"fixture"})+"."+enc({...claims,...overrides});
  const sig=Buffer.from(await crypto.subtle.sign(alg,pair.privateKey,Buffer.from(input)));
  if(tamper)sig[0]^=1;
  return worker.fetch(new Request("https://test.invalid/api/ledger",{method:body?"PUT":"GET",headers:{authorization:"Bearer "+input+"."+sig.toString("base64url"),"oai-authenticated-user-id":"other","content-type":"application/json"},body:JSON.stringify(body)}),env)
 }
 for(const bad of [{aud:"other"},{iss:"other"},{exp:now-1},{iat:now+600},{auth_time:now+300},{email_verified:false},{sub:"other"},{firebase:{sign_in_provider:"phone"}}])assert.equal((await call(bad)).status,401);
 assert.equal((await call({},undefined,true)).status,401);
 for(const bad of [{disabled:true},{emailVerified:false},{validSince:now},{email:"other@example.invalid"}]){
  const old=account;account={...old,...bad};assert.equal((await call()).status,401);account=old
 }
 for(const provider of ["password","google.com"]){
  const r=await call({iat:now+3,auth_time:now+3,firebase:{sign_in_provider:provider}});
  assert.equal(r.status,200);
  const fresh=await r.json();assert.equal(fresh.version,0);assert.ok(Array.isArray(fresh.state.splits));
 }
 assert.equal((await call({iat:now+30})).status,401);
 const ledger=await (await call()).json();
 ledger.state.currency="USD";
 assert.equal((await call({},ledger)).status,200);
 const google={firebase:{sign_in_provider:"google.com"}};
 assert.equal((await (await call(google)).json()).state.currency,"USD");
 account={...account,localId:"two",email:"two@example.invalid"};
 assert.equal((await (await call({...google,sub:"two",email:account.email})).json()).version,0);
});
