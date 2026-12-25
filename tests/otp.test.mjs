import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
test("preview rejects previous OTP routes and spoofed sessions",async()=>{
 const port=56783, base="http://127.0.0.1:"+port;
 const child=spawn(process.execPath,["scripts/dev.mjs","--port",String(port)],{stdio:["ignore","pipe","pipe"]});
 try{
  await Promise.race([once(child.stdout,"data"),once(child,"exit").then(()=>{throw Error("Preview exited")})]);

  for(const route of ["send-code","verify-code","signout"])assert.equal((await fetch(base+"/api/demo/"+route,{method:"POST"})).status,401);
  assert.equal((await fetch(base+"/api/ledger",{headers:{cookie:"local_demo=fake"}})).status,401);
  assert.equal((await (await fetch(base+"/api/auth-config")).json()).mode,"unconfigured");
  assert.match(await (await fetch(base+"/")).text(),/Sign in/);
 }finally{child.kill();await once(child,"exit").catch(()=>{})}
});
