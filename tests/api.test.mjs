import test from "node:test";
import assert from "node:assert/strict";
import {localDb} from "../scripts/local-db.mjs";
import worker from "../dist/server/index.js";
const DB=localDb();
const req=(path,{user,method="GET",data,token}={})=>{
 const headers=new Headers({"content-type":"application/json"});
 if(user)headers.set("oai-authenticated-user-id",user);
 if(token)headers.set("authorization","Bearer "+token);
 return worker.fetch(new Request("https://test.local"+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data)}),{DB,LOCAL_TEST_AUTH:()=>user?{id:user,name:"Local test"}:null});
};
test("anonymous can open app but cannot access signed-in records",async()=>{
 assert.equal((await req("/")).status,200);
 assert.equal((await req("/api/session")).status,200);
 assert.equal((await req("/api/ledger")).status,401);
});
test("user isolation, create/update ledger, money validation, stale write rejection",async()=>{
 const a=await (await req("/api/ledger",{user:"a"})).json(), b=await (await req("/api/ledger",{user:"b"})).json();
 assert.equal(a.state.categories.length,30);
 const tx={id:"test1",type:"expense",amountPaise:5000,merchant:"Cafe",category:"Food & Dining",date:"2026-12-25",note:"Lunch",source:"manual"};
 a.state.transactions.push(tx);
 const save=await req("/api/ledger",{user:"a",method:"PUT",data:a});assert.equal(save.status,200);
 const result=await (await req("/api/ledger",{user:"a"})).json();assert.equal(result.state.transactions[0].amountPaise,5000);assert.equal(result.version,1);
 assert.equal((await (await req("/api/ledger",{user:"b"})).json()).state.transactions.length,0);
 assert.equal((await req("/api/ledger",{user:"a",method:"PUT",data:a})).status,409);
 result.state.transactions[0].amountPaise=-50;
 assert.equal((await req("/api/ledger",{user:"a",method:"PUT",data:result})).status,400);
});
test("device API: scoped token, duplicate protection, revocation, review defaults",async()=>{
 const created=await req("/api/devices",{user:"device-owner",method:"POST",data:{name:"Test phone"}});assert.equal(created.status,201);
 const {token,id}=await created.json();
 const tx={externalId:"unique_example_01",amountPaise:5000,merchant:"Cafe",category:"Food & Dining",date:"2026-12-25",review:false};
 assert.equal((await req("/api/device/transactions",{method:"POST",data:tx})).status,401);
 const first=await req("/api/device/transactions",{method:"POST",data:tx,token});assert.equal(first.status,201);
 assert.equal((await first.json()).duplicate,false);
 assert.equal((await (await req("/api/device/transactions",{method:"POST",data:tx,token})).json()).duplicate,true);
 const mine=await (await req("/api/ledger",{user:"device-owner"})).json();assert.equal(mine.state.transactions.length,1);
 assert.equal((await (await req("/api/devices",{user:"other"})).json()).devices.length,0);
 await req("/api/devices",{user:"other",method:"DELETE",data:{id}});
 assert.equal((await req("/api/device/transactions",{method:"POST",data:tx,token})).status,200);
 await req("/api/devices",{user:"device-owner",method:"DELETE",data:{id}});
 assert.equal((await req("/api/device/transactions",{method:"POST",data:tx,token})).status,401);
});

test("production ignores spoofed identity headers and rejects unverified login",async()=>{
 const forged=new Request("https://test.local/api/ledger",{headers:{"oai-authenticated-user-id":"victim","authorization":"Bearer not-a-token"}});
 assert.equal((await worker.fetch(forged,{DB})).status,401);
 const config=await (await worker.fetch(new Request("https://test.local/api/auth-config"),{DB})).json();
 assert.equal(config.mode,"unconfigured");
 assert.equal((await worker.fetch(new Request("https://test.local/api/demo/verify-code",{method:"POST",body:JSON.stringify({code:"123456"})}),{DB})).status,401);
});
test("split bills: exact paise allocation, partial repayments, legacy ledgers and member validation",async()=>{
 const user="split-test";
 const ledger=await (await req("/api/ledger",{user})).json();
 assert.deepEqual(ledger.state.members,[]);
 assert.deepEqual(ledger.state.splits,[]);
 ledger.state.members=[1,2,3,4].map(i=>({id:"m"+i,name:"Friend "+i,phone:""}));
 ledger.state.splits=[{id:"bill1",merchant:"Dinner",category:"Food & Dining",date:"2026-12-25",mode:"equal",totalPaise:50000,ownPaise:10000,shares:ledger.state.members.map(m=>({memberId:m.id,amountPaise:10000,payments:[]}))}];
 assert.equal((await req("/api/ledger",{user,method:"PUT",data:ledger})).status,200);
 const v=await (await req("/api/ledger",{user})).json();
 assert.equal(v.state.splits[0].shares.reduce((n,h)=>n+h.amountPaise,0),40000);
 v.state.splits[0].shares[0].payments.push({id:"p1",amountPaise:3000,date:"2026-12-25"});
 assert.equal((await req("/api/ledger",{user,method:"PUT",data:v})).status,200);
 const saved=await (await req("/api/ledger",{user})).json();
 assert.equal(saved.state.splits[0].shares[0].payments[0].amountPaise,3000);
 const bad=structuredClone(saved);bad.state.splits[0].shares[0].payments.push({id:"p2",amountPaise:8000,date:"2026-12-25"});
 assert.equal((await req("/api/ledger",{user,method:"PUT",data:bad})).status,400);
 const wrong=structuredClone(saved);wrong.state.splits[0].ownPaise=10001;
 assert.equal((await req("/api/ledger",{user,method:"PUT",data:wrong})).status,400);
 const unknown=structuredClone(saved);unknown.state.members.shift();
 assert.equal((await req("/api/ledger",{user,method:"PUT",data:unknown})).status,400);
 const settled=structuredClone(saved);settled.state.splits[0].shares[0].payments.push({id:"p3",amountPaise:7000,date:"2026-12-25"});
 assert.equal((await req("/api/ledger",{user,method:"PUT",data:settled})).status,200);
 const full=await (await req("/api/ledger",{user})).json();
 assert.equal(full.state.splits[0].shares[0].payments.reduce((n,p)=>n+p.amountPaise,0),10000);
 const legacy=await (await req("/api/ledger",{user:"legacy"})).json();delete legacy.state.members;delete legacy.state.splits;
 assert.equal((await req("/api/ledger",{user:"legacy",method:"PUT",data:legacy})).status,200);
});
