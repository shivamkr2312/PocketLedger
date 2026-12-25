// Run after npm run build with node tests/session.browser.mjs (Windows Edge).
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {mkdtempSync,rmSync,realpathSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import worker from "../dist/server/index.js";
import {localDb} from "../scripts/local-db.mjs";

const DB=localDb(":memory:");
const sdk=`
export const initializeApp=()=>({}),browserSessionPersistence={};
const user={email:"account@example.invalid",emailVerified:true,providerData:[],
 getIdToken:async force=>{if(force){parent.refreshes++;user.token=parent.reject?"denied":"fixture"}return user.token}};
export function initializeAuth(app,opts){
 if(opts.persistence!==browserSessionPersistence)throw Error("wrong persistence");
 return {currentUser:sessionStorage.fixture?user:null,authStateReady:async()=>{}}
}
export class GoogleAuthProvider{setCustomParameters(){}}
export async function signInWithPopup(auth){if(parent.popupError)throw {code:parent.popupError,message:"PRIVATE_FIXTURE_DATA"};sessionStorage.fixture="present";auth.currentUser=user;return {user}}
export const signInWithEmailAndPassword=signInWithPopup;
export async function createUserWithEmailAndPassword(auth){
 user.emailVerified=false;parent.created++;return signInWithPopup(auth)
}
export async function sendEmailVerification(u){
 if(u!==user)throw Error("wrong identity");
 parent.attempts++;
 if(parent.failure)throw {code:parent.failure};
}
export async function reload(u){u.emailVerified=!!parent.verified}
export async function sendPasswordResetEmail(){if(parent.failure)throw {code:parent.failure}}
export async function signOut(auth){delete sessionStorage.fixture;auth.currentUser=null}
`;
async function scenario(){
 const frame=document.querySelector("iframe"),key="pocketledger-guest-v1";
 const guest=JSON.stringify({currency:"GBP",members:[{name:"Guest Only",id:"guest"}]});
 localStorage.setItem(key,guest);
 const doc=()=>frame.contentDocument;
 const find=s=>doc().querySelector(s);
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const wait=async(fn,label)=>{
  for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,20))}
  throw Error(label);
 };
 const reload=async()=>{
  const loaded=new Promise(resolve=>frame.onload=resolve);
  if(frame.hasAttribute("src"))frame.contentWindow.location.reload();
  else frame.src="/#profile";
  await loaded;await wait(()=>!doc().body.inert&&find("#currency"),"startup");
  check(localStorage.getItem(key)===guest,"guest changed");
 };
 const logged=()=>doc().body.textContent.includes("account@example.invalid");
 window.refreshes=0;
 await reload();
 check(!logged()&&find("#currency").value==="GBP","guest");
 window.created=window.attempts=0;window.failure="auth/too-many-requests";
 const status=()=>find("#authStatus")?.textContent||"";
 find("#accountButton").click();find("[data-auth=create]").click();
 find("#accountEmail").value="fictional@example.invalid";find("#accountPassword").value="fictional-only";
 find("#accountForm").requestSubmit();
 await wait(()=>status().includes("auth/too-many-requests"),"registration error");
 check(window.created===1&&window.attempts===1&&!/sent|accepted/i.test(status()),"misleading failure");
 window.failure="auth/network-request-failed";find("[data-auth=resend]").click();
 await wait(()=>status().includes("auth/network-request-failed"),"network error");
 window.failure=null;find("[data-auth=resend]").click();
 await wait(()=>status().includes("Firebase accepted"),"retry");
 check(window.created===1&&window.attempts===3,"duplicate creation");
 find("[data-auth=check]").click();await wait(()=>status().includes("still unverified"),"unverified");
 window.verified=true;window.reject=true;find("[data-auth=check]").click();
 await wait(()=>status().includes("Server rejected"),"session rejection feedback");
 check(!find("[data-action=logout]"),"unverified account shown");
 window.reject=false;find("[data-auth=check]").click();
 await wait(()=>find("[data-action=logout]"),"verified");
 find("[data-action=logout]").click();find("[data-auth=logout]").click();
 await wait(()=>!sessionStorage.fixture&&!find("dialog").open,"verification logout");
 find("#accountButton").click();find("[data-auth=reset]").click();
 find("#accountEmail").value="fictional@example.invalid";window.failure="auth/quota-exceeded";find("#accountForm").requestSubmit();
 await wait(()=>status().includes("auth/quota-exceeded"),"reset failure");
 window.failure=null;find("#accountForm").requestSubmit();await wait(()=>status().includes("inbox"),"reset retry");
 find("[data-auth=login]").click();window.refreshes=0;
 window.popupError="auth/internal-error";find("[data-auth=google]").click();
 await wait(()=>status().includes("Google popup (auth/internal-error)"),"popup diagnostics");
 check(!status().includes("PRIVATE_FIXTURE_DATA"),"sensitive details leaked");
 window.popupError=null;find("[data-auth=google]").click();
 await wait(logged,"google login");
 const currency=find("#currency");currency.value="USD";currency.dispatchEvent(new Event("change",{bubbles:true}));
 await wait(()=>find("#currency")!==currency,"account save");
 await reload();
 check(logged()&&find("#currency").value==="USD"&&window.refreshes===2,"restore");
 find("[data-action=logout]").click();find("[data-auth=logout]").click();
 await wait(()=>!logged()&&!sessionStorage.fixture,"logout");
 frame.contentWindow.location.hash="profile";await wait(()=>find("#currency"),"guest settings");
 await reload();check(!logged()&&find("#currency").value==="GBP","signed out reload");
 find("#accountButton").click();find("#accountEmail").value="account@example.invalid";
 find("#accountPassword").value="fictional-only";find("#accountForm").requestSubmit();
 await wait(logged,"email login");
 await reload();check(logged()&&find("#currency").value==="USD","email restore");
 window.reject=true;
 await reload();check(!logged()&&!sessionStorage.fixture&&find("#currency").value==="GBP","rejected token");
 document.title="PASS";
}
const server=createServer(async(req,res)=>{
 if(req.url==="/test")return res.end('<title>pending</title><iframe width="375"></iframe><script>('+scenario.toString()+')().catch(e=>document.title="FAIL "+e.message)</script>');
 if(req.url==="/sdk.js"){res.setHeader("Content-Type","application/javascript");return res.end(sdk)}
 if(req.url==="/api/auth-config")return res.end('{"mode":"firebase","config":{}}');
 const chunks=[];for await(const c of req)chunks.push(c);
 const result=await worker.fetch(new Request("http://"+req.headers.host+req.url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined}),{DB,LOCAL_TEST_AUTH:r=>r.headers.get("authorization")==="Bearer fixture"?{id:"fixture",name:"account@example.invalid"}:null});
 let body=await result.text();
 if(req.url==="/app.js")body=body.replace(/https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+/g,"/sdk.js");
 res.writeHead(result.status,Object.fromEntries(result.headers));res.end(body);
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const profile=mkdtempSync(join(realpathSync("."),".session-test-"));
try{
 const edge=spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",["--headless","--no-first-run","--disable-background-networking","--disable-sync","--user-data-dir="+profile,"--virtual-time-budget=20000","--dump-dom","http://127.0.0.1:"+server.address().port+"/test"],{windowsHide:true,timeout:45000});
 let output="";edge.stdout.on("data",x=>output+=x);edge.stderr.resume();
 await new Promise((resolve,reject)=>{edge.on("error",reject);edge.on("close",resolve)});
 assert.equal(output.match(/<title>(.*?)<\/title>/)?.[1],"PASS");
 console.log("PASS verification failure/resend/recheck, reset failure/retry, Google and email reload, separate guest, sign-out, denied refresh");
}finally{
 server.close();server.closeAllConnections();
 if(realpathSync(profile)===profile&&profile.startsWith(join(realpathSync("."),".session-test-")))rmSync(profile,{recursive:true,force:true,maxRetries:4});
}
