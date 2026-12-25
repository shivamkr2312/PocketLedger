const categories=["Food & Dining","Groceries","Transportation","Fuel","Shopping","Clothing","Entertainment","Telephone & Internet","Education","Beauty & Personal Care","Sports & Fitness","Social & Events","Pets","Rent & Housing","Electricity & Water","Healthcare","Medicines","Travel","Gifts & Donations","Subscriptions","Electronics","Home & Furniture","Insurance","Loan & EMI","Taxes","Repairs & Maintenance","Family & Children","Hobbies","Business & Work","Other"];
const glyphs=["🍽","🛒","🚌","⛽","🛍","👕","🎬","☎","📚","✂","🏃","🎉","🐾","⌂","⚡","✚","💊","✈","🎁","◴","💻","🪑","🛡","▤","▧","🔧","👪","🎨","💼","•••"];
const colors=["#218867","#e1a34e","#6d8ccd","#ca786e","#a18ac5","#72b2a3","#a6aeb7"];
const currencies=["INR","USD","EUR","GBP","AED","CAD","AUD","SGD","JPY"];
const $=id=>document.getElementById(id);
const esc=(s="")=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid=()=>crypto.randomUUID();
const today=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};
const fresh=()=>({transactions:[],budgets:[],goals:[],members:[],splits:[],categories:[...categories],currency:"INR"});
const normalized=s=>({...fresh(),...s,members:Array.isArray(s?.members)?s.members:[],splits:Array.isArray(s?.splits)?s.splits:[]});
const readGuest=()=>{try{return normalized(JSON.parse(localStorage.getItem("pocketledger-guest-v1"))||{})}catch{return fresh()}};
let data=readGuest(),version=0,session={signedIn:false},view="home",month=today().slice(0,7),storageReady=true;
let authConfig={mode:"unconfigured"},firebaseAuth=null,authSdk=null;
let quickSearch="";
let filters={q:"",kind:"all",category:"all",review:false};
const content=$("content"),dialog=$("modal");let toastTimer;
function notify(s){$("toast").textContent=s;$("toast").style.display="block";clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").style.display="none",4200)}
const format=(n,code=data.currency)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:code,maximumFractionDigits:2}).format(n/100);
const paise=x=>{const n=Number(x);return n>0&&n<=1e9&&Number.isFinite(n)?Math.round(n*100):0};
const mlabel=m=>new Date(m+"-01T12:00:00").toLocaleDateString("en-IN",{month:"long",year:"numeric"});
const daylabel=d=>new Date(d+"T12:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"short"});
const catIcon=c=>glyphs[categories.indexOf(c)]||"◇";
const total=(arr)=>arr.reduce((s,t)=>s+t.amountPaise,0);
const syntheticSplit=b=>({id:"split_"+b.id,splitId:b.id,merchant:b.merchant,category:b.category,date:b.date,type:"expense",amountPaise:b.ownPaise,note:"Split bill paid "+format(b.totalPaise)+"; personal share "+format(b.ownPaise),source:"split",review:false});
const allTransactions=()=>[...data.transactions,...data.splits.map(syntheticSplit)];
const txOf=(m=month)=>allTransactions().filter(t=>t.date.startsWith(m));
const expenseOf=(m,c)=>total(txOf(m).filter(t=>t.type==="expense"&&(!c||t.category===c)&&!t.review));
const catOpts=(selected="Other")=>data.categories.map(c=>'<option '+(c===selected?"selected":"")+' value="'+esc(c)+'">'+esc(c)+'</option>').join("");
const monthControl=()=>'<div class="month-control"><label class="subtle" for="month">Period</label><input id="month" type="month" value="'+month+'"></div>';
async function request(path,method="GET",body){const headers={"content-type":"application/json"};if(session.signedIn&&(!activeUser||firebaseAuth?.currentUser!==activeUser))throw Error("Session ended. Reload to sign in.");if(firebaseAuth?.currentUser)headers.Authorization="Bearer "+await firebaseAuth.currentUser.getIdToken();const r=await fetch(path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:"no-store"});const stage=r.headers.get("X-Preview-Stage")||"";
 const preview=location.hostname==="localhost"&&/^[a-z0-9-]{1,35}$/.test(stage)?stage:"";
 let j;
 try{j=await r.json()}catch{throw Object.assign(Error("Invalid server response"),{status:r.status,preview:"response-format"})}
 if(!r.ok)throw Object.assign(Error(j.error||"Request failed"),{status:r.status,preview});
 if(path==="/api/session"&&preview)j.preview=preview;
 return j}
async function loadAccount(){const r=await request("/api/ledger");data=normalized(r.state);version=r.version}
let busy=false;
async function change(fn,success){if(busy||!storageReady){notify("Please wait or refresh to reconnect.");return false}busy=true;const before=structuredClone(data);try{fn(data);if(session.signedIn){const r=await request("/api/ledger","PUT",{state:data,version});version=r.version}else localStorage.setItem("pocketledger-guest-v1",JSON.stringify(data));render();notify(success);return true}catch(e){data=before;notify(e.message);if(session.signedIn&&e.message.includes("changed")){await loadAccount().catch(()=>{});render()}return false}finally{busy=false}}
function go(v){if(!["home","quick","transactions","splits","budgets","profile"].includes(v))v="home";view=v;history.replaceState(null,"","#"+v);render();window.scrollTo(0,0)}
function title(v){return {home:"Overview",quick:"Quick Expense",transactions:"Transactions",splits:"Split Expenses",budgets:"Budgets & goals",profile:"Settings"}[v]}
function empty(title,desc){return '<div class="empty"><strong>'+esc(title)+'</strong>'+esc(desc)+'</div>'}
function row(t,actions=false){return '<div class="transaction"><div class="tx-icon">'+(t.type==="income"?"↙":catIcon(t.category))+'</div><div><div class="tx-title">'+esc(t.merchant||t.category)+'</div><div class="tx-meta">'+esc(t.category)+' · '+daylabel(t.date)+(t.source!=="manual"?" · "+(t.source==="upi"?"UPI":t.source==="split"?"Split bill":"Import"):"")+'</div>'+(t.review?'<span class="badge review">Needs review</span>':'')+'</div><div class="tx-amount '+(t.type==="income"?"accent":"expense")+'">'+(t.type==="income"?"+":"−")+format(t.amountPaise)+'</div>'+(actions?(t.splitId?'<div class="tx-actions"><button class="text-btn" data-action="split-detail" data-id="'+esc(t.splitId)+'">View split bill</button></div>':'<div class="tx-actions"><button class="text-btn" data-action="edit" data-id="'+esc(t.id)+'">'+(t.review?"Review":"Edit")+'</button><button class="text-btn expense" data-action="delete" data-id="'+esc(t.id)+'">Delete</button></div>'):'')+'</div>'}
function budgetRow(b,actions=false){const spent=expenseOf(b.month,b.category),pct=Math.round(spent/b.limitPaise*100);return '<div class="budget-row"><div class="row"><strong>'+catIcon(b.category)+' '+esc(b.category)+'</strong><span class="subtle">'+format(spent)+' / '+format(b.limitPaise)+'</span></div><div class="progress '+(pct>=100?"over":pct>=80?"warn":"")+'"><i style="width:'+Math.min(100,pct)+'%"></i></div><div class="row"><span class="subtle">'+pct+'% used'+(pct>=100?" · Limit reached":pct>=80?" · Almost there":"")+'</span>'+(actions?'<button class="text-btn" data-action="budget-edit" data-cat="'+esc(b.category)+'">Edit</button><button class="text-btn expense" data-action="budget-delete" data-cat="'+esc(b.category)+'">Remove</button>':'')+'</div></div>'}
function alertBox(){let a=data.budgets.filter(b=>b.month===month).map(b=>({b,p:100*expenseOf(month,b.category)/b.limitPaise})).filter(x=>x.p>=80);return a.length?'<div class="alert"><strong>Budget alert</strong>'+a.map(x=>esc(x.b.category)+": "+Math.round(x.p)+"% used").join(" • ")+'</div>':""}
function home(){const all=txOf().filter(t=>!t.review),income=total(all.filter(t=>t.type==="income")),spend=total(all.filter(t=>t.type==="expense")),catTotals=data.categories.map(c=>({c,n:expenseOf(month,c)})).filter(x=>x.n).sort((a,b)=>b.n-a.n);const top=catTotals.slice(0,6);const remainder=catTotals.slice(6).reduce((a,x)=>a+x.n,0);if(remainder)top.push({c:"Other categories",n:remainder});let p=0,stops=top.map((x,i)=>{const start=p;p+=x.n/Math.max(spend,1)*100;return colors[i]+" "+start+"% "+p+"%"}).join(",");const now=new Date(month+"-01T12:00:00"),trend=[];for(let i=5;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1),m=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");trend.push({m,n:expenseOf(m),label:d.toLocaleDateString("en",{month:"short"})})}const max=Math.max(...trend.map(x=>x.n),1);const recent=[...txOf()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5);return '<div class="row"><p class="subtle">A clearer picture of your money.</p><button class="primary" data-action="quick-open">＋ Quick expense</button>'+monthControl()+'</div>'+alertBox()+'<div class="grid-3"><div class="card metric balance"><span class="label">NET BALANCE · '+mlabel(month).toUpperCase()+'</span><span class="amount">'+format(income-spend)+'</span><span class="subtle">Income less personal expenses</span></div><div class="card metric"><span class="label">Total income</span><span class="amount accent">'+format(income)+'</span><span class="subtle">↙ Money in</span></div><div class="card metric"><span class="label">Total expenses</span><span class="amount expense">'+format(spend)+'</span><span class="subtle">↗ Personal share of spending</span></div></div>'+(data.splits.length?splitCashSummary():'')+'<div class="wide-grid"><section class="card"><h2>Spending breakdown</h2>'+(spend?'<div class="chart-outer"><div class="donut" style="background:conic-gradient('+stops+')"><span>'+format(spend)+'<small>spent</small></span></div><div class="legend">'+top.map((x,i)=>'<div class="legend-row"><i class="swatch" style="background:'+colors[i]+'"></i><span>'+esc(x.c)+'</span><strong>'+Math.round(x.n/spend*100)+'%</strong></div>').join("")+'</div></div>':empty("No spending yet","Add your first expense to see a breakdown."))+'</section><section class="card"><h2>Six-month trend</h2><div class="trend-bars">'+trend.map(x=>'<div class="trend-item" title="'+esc(format(x.n))+'"><div class="bar" style="height:'+Math.max(3,Math.round(x.n/max*90))+'px"></div>'+x.label+'</div>').join("")+'</div><p class="subtle">Monthly expenses · '+data.currency+'</p></section></div><div class="wide-grid"><section class="card"><div class="row"><h2>Recent activity</h2><button class="text-btn" data-action="all-tx">See all</button></div>'+(recent.length?recent.map(t=>row(t)).join(""):empty("No transactions","Add income or expenses with the + button."))+'</section><section class="card"><div class="row"><h2>Monthly budgets</h2><button class="text-btn" data-action="all-budgets">Manage</button></div>'+(data.budgets.filter(b=>b.month===month).length?data.budgets.filter(b=>b.month===month).slice(0,4).map(b=>budgetRow(b)).join(""):empty("Set a spending limit","Create budgets for your main categories."))+'</section></div>'}
function memberName(id){return data.members.find(m=>m.id===id)?.name||"Member"}
const repaid=h=>h.payments.reduce((n,p)=>n+p.amountPaise,0);
const owed=h=>h.amountPaise-repaid(h);
function allMemberShares(id){return data.splits.flatMap(b=>b.shares.filter(h=>h.memberId===id).map(h=>({b,h})))}
function memberTotals(id){const rows=allMemberShares(id);return {rows,total:rows.reduce((n,x)=>n+x.h.amountPaise,0),received:rows.reduce((n,x)=>n+repaid(x.h),0),outstanding:rows.reduce((n,x)=>n+owed(x.h),0)}}
const billOutstanding=b=>b.shares.reduce((n,h)=>n+owed(h),0);
const allOutstanding=()=>data.splits.reduce((n,b)=>n+billOutstanding(b),0);
function splitCashSummary(){
 const monthlyBills=data.splits.filter(b=>b.date.startsWith(month));
 const full=monthlyBills.reduce((n,b)=>n+b.totalPaise,0);
 const reimbursed=data.splits.flatMap(b=>b.shares).flatMap(h=>h.payments).filter(p=>p.date.startsWith(month)).reduce((n,p)=>n+p.amountPaise,0);
 const cashOut=full+total(data.transactions.filter(t=>t.date.startsWith(month)&&t.type==="expense"&&!t.review));
 return `<section class="card"><div class="row"><h2>Split bill cash flow</h2><button class="text-btn" data-view="splits">View splits</button></div><div class="split-stats"><div><span>Actual cash paid this month</span><strong>${format(cashOut)}</strong></div><div><span>Repayments received this month</span><strong class="accent">${format(reimbursed)}</strong></div><div><span>Outstanding from friends (all time)</span><strong>${format(allOutstanding())}</strong></div></div><p class="support">Dashboard expenses and budgets count only your personal share of a split bill. Repayments do not count as income.</p></section>`;
}
function shareButton(m,message,label="WhatsApp"){
 if(!m?.phone)return '<span class="subtle">Add phone to share</span>';
 const href="https://wa.me/"+m.phone.replace(/\D/g,"")+"?text="+encodeURIComponent(message);
 return `<a class="secondary link-btn share" target="_blank" rel="noopener noreferrer" href="${esc(href)}">${esc(label)}</a>`;
}
function memberMessage(m,t){return `Hi ${m.name}! Your outstanding PocketLedger split balance is ${format(t.outstanding)} across ${t.rows.filter(x=>owed(x.h)>0).length} bill(s). Thanks!`}
function billMessage(m,b,h){return `Hi ${m.name}! Your share for "${b.merchant}" (${b.date}) is ${format(h.amountPaise)}. Paid: ${format(repaid(h))}. Outstanding: ${format(owed(h))}. Thanks!`}
function splits(){
 const outstanding=allOutstanding(), received=data.splits.flatMap(b=>b.shares).reduce((n,h)=>n+repaid(h),0), memberCount=data.members.length;
 const bills=[...data.splits].sort((a,b)=>b.date.localeCompare(a.date));
 return `<div class="row"><p class="subtle">Split bills, keep track of money owed, and settle with friends.</p><div class="row"><button class="secondary" data-action="member-add">＋ Add member</button><button class="primary" data-action="split-new">＋ Split a bill</button></div></div>
 <div class="grid-3"><div class="card metric balance"><span class="label">TOTAL OUTSTANDING</span><span class="amount">${format(outstanding)}</span><span class="subtle">Friends owe you</span></div><div class="card metric"><span class="label">Repayments received</span><span class="amount accent">${format(received)}</span><span class="subtle">All recorded repayments</span></div><div class="card metric"><span class="label">Saved members</span><span class="amount">${memberCount}</span><span class="subtle">Reuse on future bills</span></div></div>
 <section class="card"><div class="row"><h2>Members</h2><span class="badge">${memberCount} saved</span></div><p class="subtle">Tap a member for their full bill and repayment history.</p>
 ${memberCount?'<div class="member-grid">'+data.members.map(m=>{const t=memberTotals(m.id);return `<article class="member-card"><button class="member-name" data-action="member-detail" data-id="${esc(m.id)}"><span class="member-avatar">${esc(m.name.slice(0,1).toUpperCase())}</span><span>${esc(m.name)}<small>${m.phone?"Phone •••• "+esc(m.phone.slice(-4)):"No phone added"}</small></span></button><div class="member-money"><small>Outstanding</small><strong>${format(t.outstanding)}</strong></div><div class="row"><button class="text-btn" data-action="member-detail" data-id="${esc(m.id)}">History</button><button class="text-btn" data-action="member-edit" data-id="${esc(m.id)}">Edit</button></div>${t.outstanding>0?shareButton(m,memberMessage(m,t),"Share balance"):"<span class='badge'>Settled</span>"}</article>`}).join("")+'</div>':empty("Add your first member","Save names and optional mobile numbers to split bills repeatedly.")}</section>
 <section class="card"><h2>Split bill history</h2>${bills.length?bills.map(b=>`<div class="split-bill-row"><div><strong>${catIcon(b.category)} ${esc(b.merchant)}</strong><p class="tx-meta">${daylabel(b.date)} · ${esc(b.category)} · ${b.mode==="custom"?"Custom":"Equal"} split · ${b.shares.length+1} people</p><p class="subtle">You paid ${format(b.totalPaise)} · Your share ${format(b.ownPaise)}</p></div><div class="split-bill-right"><span class="badge ${billOutstanding(b)>0?"review":""}">${billOutstanding(b)>0?format(billOutstanding(b))+" owed":"Settled"}</span><button class="text-btn" data-action="split-detail" data-id="${esc(b.id)}">View bill</button></div></div>`).join(""):empty("No split bills","Add a bill after saving one or more members.")}</section>`;
}
function memberForm(m){
 if(dialog.open)dialog.close();
 modal(m?"Edit member":"Add member",form(field("Member name","name",input("name","text",m?.name||"",'required maxlength="80" placeholder="e.g. Ankit"'),true)+field("Mobile number (optional)","phone",input("phone","tel",m?.phone||"",'maxlength="25" inputmode="tel" placeholder="+91 98765 43210"'),true)+'<p class="support span-2">Only enter numbers you have permission to use. We store the number with your ledger; WhatsApp opens only when you tap a share button.</p>'+input("id","hidden",m?.id||uid()),"split-member"));
}
function normalizePhone(phone){const p=String(phone||"").trim().replace(/[\s()-]/g,"");if(!p)return "";if(/^[6-9]\d{9}$/.test(p))return "+91"+p;if(/^\+[1-9]\d{7,14}$/.test(p))return p;throw Error("Use an international number, e.g. +91 followed by 10 digits.")}
function splitForm(){
 if(dialog.open)dialog.close();
 if(!data.members.length){modal("Add a member first",'<p class="subtle">Save at least one friend before splitting a bill.</p><button class="primary" data-action="member-add">Add member</button>');return}
 const controls=field("Bill description","merchant",input("merchant","text","",'required maxlength="120" placeholder="e.g. Dinner"'),true)+field("Full amount paid","total",input("total","number","",'required min="0.01" max="1000000000" step="0.01" inputmode="decimal"'))+field("Date","date",input("date","date",today(),"required"))+field("Category","category",'<select name="category">'+catOpts("Food & Dining")+'</select>')+field("Split method","mode",'<select name="mode"><option value="equal">Equal share</option><option value="custom">Custom amounts</option></select>')+'<div class="span-2"><label>People sharing the bill</label><p class="support">You are included automatically. Select other members.</p><div class="split-select">'+data.members.map(m=>`<label class="split-check"><input type="checkbox" name="member" value="${esc(m.id)}"><span>${esc(m.name)}</span></label>`).join("")+'</div></div><div id="splitEstimate" class="span-2 notice">Enter the total and select participants.</div><div id="customShares" class="span-2 stack" hidden></div>';
 modal("Split a bill",form(controls,"split-bill","Save split"));
 document.querySelector("#editForm").addEventListener("input",updateSplitEstimate);
 document.querySelector("#editForm").addEventListener("change",updateSplitEstimate);
 updateSplitEstimate();
}
function splitSelections(f){return [...f.querySelectorAll("[name=member]:checked")].map(x=>x.value)}
function equalShares(total,n){const base=Math.floor(total/n),left=total%n;return Array.from({length:n},(_,i)=>base+(i<left?1:0))}
function updateSplitEstimate(){
 const f=$("editForm");if(!f||f.dataset.form!=="split-bill")return;
 const ids=splitSelections(f), n=paise(f.elements.total.value),custom=f.elements.mode.value==="custom",box=$("customShares");
 if(custom){
  const existing=Object.fromEntries([...box.querySelectorAll("input")].map(x=>[x.name,x.value]));
  const selectIds=["own",...ids].join("|");
  if(box.dataset.selectIds!==selectIds){box.dataset.selectIds=selectIds;box.innerHTML=['own',...ids].map(id=>field(id==="own"?"Your share":memberName(id),"share_"+id,input("share_"+id,"number",existing["share_"+id]??"",'required min="'+(id==="own"?"0":"0.01")+'" step="0.01" inputmode="decimal"'),true)).join("")}
  box.hidden=false;
  const sum=[...box.querySelectorAll("input")].reduce((a,x)=>a+Math.round(Number(x.value||0)*100),0);
  $("splitEstimate").textContent="Allocated "+format(sum)+" / "+format(n)+(sum===n&&n>0?" · Total matches":" · Shares must match the full amount");return;
 }
 box.hidden=true;box.innerHTML="";box.dataset.selectIds="";
 if(!ids.length||!n){$("splitEstimate").textContent="Enter the total and select participants.";return}
 const amounts=equalShares(n,ids.length+1);
 $("splitEstimate").textContent="Your share: "+format(amounts[0])+" · Friends owe: "+format(n-amounts[0])+" · "+(ids.length+1)+" people";
}
function splitDetail(id){
 const b=data.splits.find(x=>x.id===id);if(!b)return;
 if(dialog.open)dialog.close();
 modal("Split bill",`<div class="stack"><div class="notice"><strong>${esc(b.merchant)}</strong><br>Paid ${format(b.totalPaise)} · Your share ${format(b.ownPaise)}<br>Outstanding ${format(billOutstanding(b))} · ${daylabel(b.date)}</div>${b.shares.map(h=>{const m=data.members.find(x=>x.id===h.memberId);return `<div class="split-person"><div class="row"><strong>${esc(memberName(h.memberId))}</strong><span class="badge ${owed(h)>0?"review":""}">${owed(h)>0?format(owed(h))+" due":"Paid"}</span></div><p class="subtle">Share ${format(h.amountPaise)} · Repaid ${format(repaid(h))}</p>${h.payments.map(p=>`<p class="support">✓ ${format(p.amountPaise)} received ${daylabel(p.date)}</p>`).join("")}<div class="row">${owed(h)>0?`<button class="primary" data-action="repay" data-id="${esc(b.id)}" data-cat="${esc(h.memberId)}">Record repayment</button>${shareButton(m,billMessage(m,b,h),"Share bill")}`:""}</div></div>`}).join("")}<p class="support">Share opens WhatsApp with a pre-filled message. It does not send automatically or initiate any payment.</p><button class="danger" data-action="split-delete" data-id="${esc(b.id)}">Delete split bill</button></div>`);
}
function memberDetail(id){
 const m=data.members.find(x=>x.id===id);if(!m)return;const t=memberTotals(id);
 if(dialog.open)dialog.close();
 modal(m.name+" · Bill history",`<div class="stack"><div class="notice"><strong>Outstanding ${format(t.outstanding)}</strong><br>Total shares ${format(t.total)} · Received ${format(t.received)}</div>${t.rows.length?t.rows.map(({b,h})=>`<div class="split-person"><div class="row"><strong>${esc(b.merchant)}</strong><span class="badge ${owed(h)>0?"review":""}">${owed(h)>0?format(owed(h))+" due":"Settled"}</span></div><p class="subtle">${daylabel(b.date)} · Share ${format(h.amountPaise)} · Paid ${format(repaid(h))}</p>${h.payments.map(p=>`<p class="support">✓ ${format(p.amountPaise)} received ${daylabel(p.date)}</p>`).join("")}<div class="row"><button class="text-btn" data-action="split-detail" data-id="${esc(b.id)}">View bill</button>${owed(h)>0?`<button class="text-btn" data-action="repay" data-id="${esc(b.id)}" data-cat="${esc(m.id)}">Record repayment</button>`:""}</div></div>`).join(""):empty("No bills yet","This member has not been included in a split.")}<div class="row">${t.outstanding>0?shareButton(m,memberMessage(m,t),"Share total balance"):""}<button class="secondary" data-action="member-edit" data-id="${esc(m.id)}">Edit member</button>${!t.rows.length?`<button class="danger" data-action="member-delete" data-id="${esc(m.id)}">Remove member</button>`:""}</div></div>`);
}
function repayForm(billId,memberId){
 const b=data.splits.find(x=>x.id===billId),h=b?.shares.find(x=>x.memberId===memberId);if(!h||owed(h)<=0)return;
 if(dialog.open)dialog.close();
 modal("Record repayment",form('<p class="notice span-2">'+esc(memberName(memberId))+' owes '+format(owed(h))+' for '+esc(b.merchant)+'.</p>'+field("Amount received","amount",input("amount","number",owed(h)/100,'required min="0.01" max="'+owed(h)/100+'" step="0.01" inputmode="decimal"'))+field("Date received","date",input("date","date",today(),'required min="'+b.date+'"'))+input("billId","hidden",billId)+input("memberId","hidden",memberId),"split-repay","Record repayment"));
}
function confirmSplitDelete(id){const b=data.splits.find(x=>x.id===id);if(!b)return;if(dialog.open)dialog.close();confirmation("Delete split bill?","This removes the bill, your personal expense, all shares and associated repayment history.","confirm-split-delete",id)}
function removeMember(id){if(allMemberShares(id).length){notify("Members with bill history cannot be removed.");return}if(dialog.open)dialog.close();confirmation("Remove member?","This removes the saved name and phone number.","confirm-member-delete",id)}
function quick(){
 const d=today(), added=allTransactions().filter(t=>t.date===d&&t.type==="expense"&&!t.review), spent=total(added);
 const show=data.categories.filter(c=>c.toLowerCase().includes(quickSearch.toLowerCase()));
 return '<div class="quick-summary card"><div><p class="subtle">TODAY · '+daylabel(d)+'</p><strong>'+format(spent)+'</strong><p class="subtle">'+added.length+' expenses logged today</p></div><button class="secondary" data-action="all-tx">View transactions</button></div><section class="card"><div class="row"><h2>Choose an expense category</h2><button class="text-btn" data-action="category-add">＋ Custom category</button></div><p class="subtle">Tap a category, type the amount, and save. Today’s date is added automatically.</p><div class="quick-search"><input id="quickSearch" type="search" placeholder="Find a category…" aria-label="Find an expense category" value="'+esc(quickSearch)+'"></div><div class="quick-grid">'+show.map(c=>'<button class="quick-category" data-action="quick-category" data-cat="'+esc(c)+'"><span class="quick-icon">'+catIcon(c)+'</span><span>'+esc(c)+'</span></button>').join("")+'</div>'+(show.length?'':empty("No categories","Try a different search or add a category."))+'</section><section class="card"><h2>Today’s expenses</h2>'+(added.length?[...added].reverse().slice(0,8).map(t=>row(t)).join(""):empty("No expenses today","Choose a category above to record your first."))+'</section>';
}
function quickForm(c){
 if(!data.categories.includes(c))return;
 modal(catIcon(c)+' '+c,form('<div class="notice span-2">Expense date: <strong>'+daylabel(today())+'</strong> · Saved automatically to '+esc(c)+'</div>'+field("Enter amount ("+data.currency+")","amount",input("amount","number","",'required min="0.01" max="1000000000" step="0.01" inputmode="decimal" autofocus placeholder="0.00"'),true)+input("category","hidden",c),"quick","Save expense"));
 $("editForm").querySelector("[name=amount]").focus();
}
function transactions(){const list=txOf().filter(t=>(filters.kind==="all"||t.type===filters.kind)&&(filters.category==="all"||t.category===filters.category)&&(!filters.review||t.review)&&[t.merchant,t.category,t.note].join(" ").toLowerCase().includes(filters.q.toLowerCase())).sort((a,b)=>b.date.localeCompare(a.date));return '<div class="row">'+monthControl()+'<div class="row"><button class="secondary" data-action="import">Import</button><button class="secondary" data-action="export">Export CSV</button><button class="primary" data-action="add">＋ Add</button></div></div><section class="card"><div class="controls"><input id="search" type="search" placeholder="Search merchant, category…" value="'+esc(filters.q)+'"><select id="kindFilter"><option value="all">All types</option><option value="expense">Expenses</option><option value="income">Income</option></select><select id="catFilter"><option value="all">All categories</option>'+catOpts()+'</select><label class="subtle"><input id="reviewFilter" type="checkbox" '+(filters.review?"checked":"")+' style="width:auto;min-height:auto"> Needs review</label></div><p class="subtle" style="margin-top:10px">'+list.length+' transaction'+(list.length!==1?"s":"")+'</p>'+(list.length?list.map(t=>row(t,true)).join(""):empty("No matching transactions","Try another filter or add a transaction."))+'</section>'}
function budgets(){const b=data.budgets.filter(x=>x.month===month);return '<div class="row">'+monthControl()+'<button class="primary" data-action="budget-add">＋ Budget</button></div>'+alertBox()+'<section class="card"><h2>Category budgets</h2>'+(b.length?b.map(x=>budgetRow(x,true)).join(""):empty("Budget with purpose","Set a monthly amount for your categories."))+'</section><section class="card"><div class="row"><h2>Savings goals</h2><button class="primary" data-action="goal-add">＋ New goal</button></div>'+(data.goals.length?data.goals.map(g=>'<div class="goal-row"><div class="row"><strong>'+esc(g.name)+'</strong><span class="subtle">'+format(g.savedPaise)+' / '+format(g.targetPaise)+'</span></div><div class="progress"><i style="width:'+Math.round(g.savedPaise/g.targetPaise*100)+'%"></i></div><div class="row"><span class="subtle">'+Math.round(g.savedPaise/g.targetPaise*100)+'% saved</span><div><button class="text-btn" data-action="goal-contribute" data-id="'+esc(g.id)+'">Add savings</button><button class="text-btn" data-action="goal-edit" data-id="'+esc(g.id)+'">Edit</button><button class="text-btn expense" data-action="goal-delete" data-id="'+esc(g.id)+'">Delete</button></div></div></div>').join(""):empty("Save for something","Create a goal for a phone, trip, course or emergency fund."))+'<p class="support">Goal contributions are progress records, not separate expenses.</p></section>'}
function profile(){
 const login=session.signedIn?
 '<p class="subtle">Signed in as '+esc(session.name)+'. Your private ledger syncs across devices. You stay signed in on refresh. Sign out before leaving a shared device.</p>'+
 '<button class="secondary" data-action="logout">Sign out</button>'+
 (activeUser?.providerData.some(p=>p.providerId==="google.com")?'':'<button class="secondary" data-action="link">Link Google</button>')+
 (hasGuest()?(version===0?'<button class="secondary" data-action="copy">Copy guest records</button>':'<p class="subtle">Guest records remain separate. Copy is only available before your first account save.</p>'):''):
 '<p class="subtle">Guest mode saves records in this browser. Sign in with email or Google to use a private account.</p><button class="primary" data-action="account">Sign in or create account</button>';
 return '<div class="profile-grid"><section class="card stack"><h2>Account & data</h2>'+login+'<button class="secondary" data-action="export">Download all transactions</button><p class="support">No bank credentials, bank OTPs or UPI PINs are requested. UPI receipt text is parsed locally in the browser.</p></section><section class="card stack"><h2>Preferences</h2><label>Currency<select id="currency">'+currencies.map(c=>'<option '+(c===data.currency?"selected":"")+'>'+c+'</option>').join("")+'</select></label><p class="support">One currency per ledger. Changing currency after recording amounts is disabled to prevent incorrect totals.</p><button class="secondary" data-action="theme">Toggle light / dark</button><button class="secondary" data-action="demo">Load sample data</button><button class="danger" data-action="reset">Clear my ledger</button></section></div><section class="card"><div class="row"><h2>Categories ('+data.categories.length+')</h2><button class="primary" data-action="category-add">＋ Custom category</button></div><div class="category-chips">'+data.categories.map(c=>'<span class="chip">'+catIcon(c)+' '+esc(c)+'</span>').join("")+'</div></section><section class="card"><h2>UPI automation</h2><p class="subtle">Version 1 supports CSV and pasted payment receipt import, with automatic categorization and duplicate detection. Live Android notification tracking is planned for Version 2 and requires your explicit permission.</p><button class="secondary" data-action="import">Import a transaction</button></section>'}
function render(){document.querySelectorAll("[data-view]").forEach(b=>{b.classList.toggle("active",b.dataset.view===view);b.setAttribute("aria-current",b.dataset.view===view?"page":"false")});$("heading").textContent=title(view);$("sidebarAccount").textContent=session.signedIn?"Synced account":"Guest mode";$("accountButton").textContent=session.signedIn?"Account":"Sign in";content.innerHTML=({home,quick,transactions,splits,budgets,profile}[view])();if($("kindFilter"))$("kindFilter").value=filters.kind;if($("catFilter"))$("catFilter").value=filters.category}
let loadingAuth=true, authBusy=false, activeUser=null;
const hasGuest=()=>JSON.stringify(readGuest())!==JSON.stringify(fresh());
function authMessage(text){
 const out=$("authStatus");
 if(out)out.textContent=text;
}
function accountForm(mode="login",email=""){
 const verify=mode==="verify",reset=mode==="reset",create=mode==="create";
 const title=verify?"Verify your email":reset?"Reset password":create?"Create account":"Sign in";
 const ready=!!firebaseAuth;
 const html='<div class="stack account-panel">'+(location.hostname==="localhost"?'<small>Local preview &middot; '+esc(location.port)+'</small>':"")+'<p class="subtle">'+
 (verify?'Verify '+esc(email)+' using an email link. Check Spam and Promotions, then return here and tap I verified my email. Your password was set at registration.':reset?'Request a link to change the password for an existing account.':create?'Choose your password now. After registration, open the verification link in your email. No numeric code is needed.':'Guest records stay in this browser. Your private ledger opens separately for this session.')+
 '</p><div id="authStatus" role="status" aria-live="polite">'+(ready?"":loadingAuth?"Checking sign-in availability...":"Sign-in is unavailable on this site. Continue as guest.")+'</div>'+
 (verify?'<button class="primary" data-auth="check">I verified my email</button><button class="secondary" data-auth="resend">Resend verification</button>':
 '<form id="accountForm" class="stack" data-mode="'+mode+'" method="post"><label>Email address<input id="accountEmail" '+(ready?'':'disabled')+' type="email" autocomplete="email" required maxlength="254" value="'+esc(email)+'"></label>'+
 (reset?'':'<label>Password<input id="accountPassword" '+(ready?'':'disabled')+' type="password" autocomplete="'+(create?'new-password':'current-password')+'" required '+(create?'minlength="6" placeholder="At least 6 characters"':'')+'></label>')+
 '<button class="primary" type="submit" '+(ready?'':'disabled')+'>'+(reset?'Send reset link':title)+'</button></form>'+
 (!reset?'<button class="secondary" data-auth="google" '+(ready?'':'disabled')+'>Continue with Google</button>':'')+
 (mode==="login"?'<button class="secondary" data-auth="create">Create account</button><button class="secondary" data-auth="reset">Forgot password?</button>':'<button class="secondary" data-auth="login">Back to sign in</button>'))+
 '<button class="secondary" data-auth="guest">Continue as guest</button></div>';
 if(dialog.open){$("modalTitle").textContent=title;$("modalBody").innerHTML=html}
 else modal(title,html);
}
class SignInFailure extends Error{}
async function signInStep(stage,fn){
 try{return await fn()}
 catch(e){
  const code=/^auth\/[a-z-]{1,60}$/.test(e?.code||"")?e.code:e?.status?"HTTP "+e.status:"connection";
  const hint=e?.status===503?"The server could not reach Firebase. Try again shortly.":e?.code==="auth/user-token-expired"||e?.code==="auth/invalid-user-token"?"Close this window and sign in again.":"Try signing in again with your existing account.";
  throw new SignInFailure(stage+" failed ("+code+(e.preview?", "+e.preview:"")+"). "+hint)
 }
}
async function openLedger(user,restoring=false){
 if(!user.emailVerified){accountForm("verify",user.email);return}
 await signInStep("Firebase token refresh",()=>user.getIdToken(true));
 const info=await signInStep("Server session check",()=>request("/api/session"));
 if(!info?.signedIn)throw new SignInFailure("Server rejected the sign-in session"+(info?.preview?" ("+info.preview+")":"")+". Sign in again with your existing account.");
 if(firebaseAuth.currentUser!==user)throw new SignInFailure("Session changed during sign-in. Close this dialog and try again.");
 const ledger=await signInStep("Private ledger load",()=>request("/api/ledger"));
 if(!ledger?.state||!Number.isSafeInteger(ledger.version))throw new SignInFailure("Unexpected ledger response. No records were changed.");
 if(firebaseAuth.currentUser!==user)throw new SignInFailure("Session changed during ledger load. Sign in again.");
 const state=normalized(ledger.state);
 activeUser=user;session=info;version=ledger.version;data=state;
 clearView();dialog.close();if(!restoring){go("profile");notify("Signed in. Guest records remain separate.")}
}
function clearView(){
 filters={q:"",kind:"all",category:"all",review:false};quickSearch="";pendingCSV=[];
 $("modalBody").replaceChildren();
}
function emailFailure(e){
 const code=/^auth\/[a-z-]{1,60}$/.test(e?.code||"")?e.code:"unknown";
 const hint={
  "auth/network-request-failed":"Check your internet connection and try again.",
  "auth/too-many-requests":"Too many requests. Wait before trying again.",
  "auth/quota-exceeded":"The project has reached an email limit. Try again later.",
  "auth/operation-not-allowed":"Check the Email/Password provider in Firebase.",
  "auth/unauthorized-continue-uri":"Check the authorized domain for the email link.",
  "auth/invalid-user-token":"Sign in again to request a link.",
  "auth/user-token-expired":"Sign in again to request a link.",
  "auth/invalid-email":"Check the email address."
 }[code]||"Please try again later.";
 return "Could not confirm the email request. "+hint+" ("+code+")";
}
async function requestVerification(user,created=false){
 const prefix=created?"Account created. ":"";
 authMessage(prefix+"Requesting a verification link...");
 const buttons=[...dialog.querySelectorAll("[data-auth]")].filter(el=>!el.disabled);
 buttons.forEach(el=>el.disabled=true);
 try{
  await authSdk.sendEmailVerification(user);
  authMessage(prefix+"Firebase accepted the verification request. Allow a few minutes for delivery.");
 }catch(e){authMessage(prefix+emailFailure(e)+" Use Resend verification when ready.")}
 finally{buttons.forEach(el=>el.disabled=false)}
}
function authError(e){
 if(e instanceof SignInFailure)return e.message;
 switch(e.code){
 case "auth/account-exists-with-different-credential":return "Sign in with your original method first. You can link Google from Settings.";
 case "auth/email-already-in-use":return "This email already has an account. Sign in with your original method to continue. For a forgotten password, use Forgot password?";
 case "auth/credential-already-in-use":return "Use your original sign-in method. You can link Google from Settings with the same email.";
 case "auth/popup-blocked":return "Allow pop-ups for this site and try Google again, or sign in with email.";
 case "auth/popup-closed-by-user":return "Google sign-in cancelled.";
 case "auth/too-many-requests":return "Too many attempts. Please wait and try again.";
 case "auth/weak-password":case "auth/password-does-not-meet-requirements":return "Choose a stronger password with at least six characters.";
 case "auth/invalid-credential":case "auth/wrong-password":case "auth/user-not-found":return "Check your email and password or request a reset.";
 case "auth/unauthorized-domain":case "auth/operation-not-allowed":return "This sign-in method is unavailable on this site.";
 case "auth/web-storage-unsupported":case "auth/operation-not-supported-in-this-environment":return "Use a regular Chrome or Edge tab with site storage enabled.";
 case "auth/network-request-failed":return "Check your connection and whether the browser blocks Firebase requests.";
 default:return "Retry in a regular Chrome or Edge tab with pop-ups allowed for this site.";
 }
}
async function accountAction(action){
 if(authBusy||busy)return;
 const email=$("accountEmail")?.value.trim()||"";
 if(["login","create","reset"].includes(action)){accountForm(action,email);return}
 if(action==="guest"){dialog.close();return}
 if(!firebaseAuth)return;
 let step=({google:"Google popup",link:"Google linking","submit-login":"Email sign-in","submit-create":"Registration",logout:"Sign-out",check:"Email recheck"})[action]||"Account";
 authBusy=true; $("closeModal").disabled=true;
 const controls=[...dialog.querySelectorAll("input,button:not(:disabled)")];
 controls.forEach(el=>el.disabled=true);authMessage("Please wait...");
 try{
  const sdk=authSdk,auth=firebaseAuth;
  if(action==="logout"){
   await sdk.signOut(auth);activeUser=null;session={signedIn:false};data=readGuest();version=0;
   clearView();dialog.close();go("home");notify("Signed out. Guest mode active.");return
  }
  if(action==="link"){
   const provider=new sdk.GoogleAuthProvider();
   provider.setCustomParameters({login_hint:activeUser.email});
   await sdk.linkWithPopup(activeUser,provider);
   dialog.close();render();notify("Google linked to this account.");return
  }
  if(action==="submit-reset"){
   try{await sdk.sendPasswordResetEmail(auth,email)}catch(e){if(e.code!=="auth/user-not-found"){authMessage(emailFailure(e));return}}
   authMessage("If this account supports password reset, check your inbox and spam folder.");return
  }
  if(action==="resend"){await requestVerification(auth.currentUser);return}
  if(action==="check"){
   if(!auth.currentUser)throw new SignInFailure("Session ended. Close this window and sign in again.");
   await signInStep("Firebase email recheck",()=>sdk.reload(auth.currentUser));
   if(!auth.currentUser.emailVerified){authMessage("Email still unverified. Open the link first.");return}
   await openLedger(auth.currentUser);return
  }
  let user;
  if(action==="google"){
   const provider=new sdk.GoogleAuthProvider();provider.setCustomParameters({prompt:"select_account"});
   authMessage("Complete sign-in in the Google window...");
   user=(await sdk.signInWithPopup(auth,provider)).user;
   if(!user?.emailVerified)throw new SignInFailure("Google did not return a verified email. Use a verified Google account.");
  }else{
   const password=$("accountPassword").value;$("accountPassword").value="";
   const register=action==="submit-create";
   user=(await (register?sdk.createUserWithEmailAndPassword:sdk.signInWithEmailAndPassword)(auth,email,password)).user;
   if(!user.emailVerified){
    accountForm("verify",user.email);
    if(register)await requestVerification(user,true);
    else authMessage("Signing in does not send another email. Use Resend verification if needed.");
    return
   }
  }
  step="Opening private ledger";
  authMessage("Checking your session...");
  await openLedger(user);
 }catch(e){
  const code=/^auth\/[a-z-]{1,60}$/.test(e?.code||"")?e.code:"client-error";
  const message=e instanceof SignInFailure?e.message:step+" ("+code+"). "+authError(e);
  if(dialog.open)authMessage(message);else notify(message)
 }
 finally{controls.forEach(el=>el.disabled=false);$("closeModal").disabled=false;authBusy=false}
}
dialog.addEventListener("cancel",e=>{if(authBusy)e.preventDefault()});
dialog.addEventListener("close",()=>{
 if(!dialog.open){$("modalBody").replaceChildren();
 if(!session.signedIn&&firebaseAuth?.currentUser)authSdk.signOut(firebaseAuth).catch(()=>{})}
});
dialog.addEventListener("submit",e=>{
 if(e.target.id==="accountForm"){e.preventDefault();accountAction("submit-"+e.target.dataset.mode)}
});
dialog.addEventListener("click",e=>{const action=e.target.closest("[data-auth]")?.dataset.auth;if(action)accountAction(action)});
async function initAccounts(){
 authConfig=await request("/api/auth-config");
 if(authConfig.mode!=="firebase")return;
 const app=await import("https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js");
 authSdk=await import("https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js");
 const instance=authSdk.initializeAuth(app.initializeApp(authConfig.config),{
  persistence:authSdk.browserSessionPersistence,popupRedirectResolver:authSdk.browserPopupRedirectResolver
 });
 await instance.authStateReady();firebaseAuth=instance;
 const user=instance.currentUser;
 if(!user)return;
 if(!user.emailVerified){accountForm("verify",user.email);return}
 try{await openLedger(user,true)}
 catch{
  await authSdk.signOut(instance);
  notify("Session could not be verified. Guest mode active. Sign in again.");
 }
}

function modal(title,html){$("modalTitle").textContent=title;$("modalBody").innerHTML=html;dialog.showModal()}
function form(html,action,label="Save"){return '<form id="editForm" data-form="'+action+'"><div class="form-grid">'+html+'</div><div class="form-actions"><button type="button" class="secondary" data-action="cancel">Cancel</button><button class="primary" type="submit">'+label+'</button></div></form>'}
function field(label,name,input,wide=false){return '<label class="'+(wide?"span-2":"")+'">'+label+input+'</label>'}
function input(name,type,value="",extra=""){return '<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'>'}
function txForm(existing=null,prefill=null){const t=existing||prefill||{id:uid(),type:"expense",amountPaise:0,category:"Other",date:today(),merchant:"",note:"",source:"manual",review:false,externalId:""};modal(existing?"Edit transaction":"New transaction",form(field("Type","type",'<select name="type"><option value="expense" '+(t.type==="expense"?"selected":"")+'>Expense</option><option value="income" '+(t.type==="income"?"selected":"")+'>Income</option></select>')+field("Amount ("+data.currency+")","amount",input("amount","number",t.amountPaise?t.amountPaise/100:"",'required min="0.01" max="1000000000" step="0.01"'))+field("Date","date",input("date","date",t.date,"required"))+field("Category","category",'<select name="category">'+catOpts(t.category)+'</select>')+field("Merchant or description","merchant",input("merchant","text",t.merchant,'maxlength="120" required placeholder="e.g. Café"'),true)+field("Notes (optional)","note",'<textarea name="note" maxlength="250">'+esc(t.note||"")+'</textarea>',true)+input("id","hidden",t.id)+input("source","hidden",t.source)+input("externalId","hidden",t.externalId||""),"transaction",existing?.review?"Confirm transaction":"Save transaction"))}
function budgetForm(b){modal(b?"Edit budget":"New budget",form(field("Category","category",'<select name="category">'+catOpts(b?.category||"Food & Dining")+'</select>',true)+field("Monthly limit ("+data.currency+")","limit",input("limit","number",b?b.limitPaise/100:"",'required min="0.01" step="0.01"'))+field("Month","month",input("month","month",b?.month||month,"required"))+input("previous","hidden",b?.category||"")+input("prevMonth","hidden",b?.month||""),"budget"))}
function goalForm(g){modal(g?"Edit savings goal":"New savings goal",form(field("Goal name","name",input("name","text",g?.name||"",'required maxlength="80" placeholder="e.g. Emergency fund"'),true)+field("Target amount","target",input("target","number",g?g.targetPaise/100:"",'required min="0.01" step="0.01"'))+field("Already saved","saved",input("saved","number",g?g.savedPaise/100:0,'required min="0" step="0.01"'))+input("id","hidden",g?.id||uid()),"goal"))}
function contribute(g){modal("Add savings",form('<p class="span-2 subtle">'+esc(g.name)+' · '+format(g.savedPaise)+' of '+format(g.targetPaise)+'</p>'+field("Contribution amount","amount",input("amount","number","",'required min="0.01" step="0.01" max="'+(g.targetPaise-g.savedPaise)/100+'"'),true)+input("id","hidden",g.id),"contribute","Add savings"))}
function categoryForm(){modal("Custom category",form(field("Category name","name",input("name","text","",'required maxlength="50"'),true),"category"))}
function suggestCategory(merchant){const s=merchant.toLowerCase();const rules=[[/swiggy|zomato|restaurant|cafe|coffee|canteen|pizza|biryani|food|bakery/,"Food & Dining"],[/blinkit|zepto|bigbasket|grocery|supermarket|vegetable/,"Groceries"],[/uber|ola|rapido|metro|railway|bus|taxi/,"Transportation"],[/petrol|diesel|fuel|indian oil|bharat petroleum/,"Fuel"],[/amazon|flipkart|myntra|meesho/,"Shopping"],[/netflix|spotify|prime video|hotstar|cinema/,"Entertainment"],[/airtel|jio|vodafone|bsnl|recharge/,"Telephone & Internet"],[/school|college|course|udemy/,"Education"],[/hospital|clinic|doctor/,"Healthcare"],[/pharmacy|medical store/,"Medicines"],[/gym|fitness|sports/,"Sports & Fitness"],[/salon|beauty|barber/,"Beauty & Personal Care"],[/electricity|water bill/,"Electricity & Water"],[/hotel|flight|airline/,"Travel"]];return rules.find(([re])=>re.test(s))?.[1]||"Other"}
function receiptParse(raw){if(/\b(?:otp|verification code|upi pin)\b/i.test(raw))throw Error("Do not paste OTPs or PINs. Paste only a payment receipt.");if(/failed|declined|pending|unsuccessful|cancelled/i.test(raw))throw Error("This appears to be an unsuccessful or pending payment.");const amount=raw.match(/(?:₹|INR\s*|Rs\.?\s*)([\d,]+(?:\.\d{1,2})?)/i);if(!amount||!paise(amount[1].replaceAll(",","")))throw Error("Could not find the amount. Use a receipt containing ₹ or INR.");const direction=/\b(?:received|credited)\b/i.test(raw)?"income":"expense";const merchant=raw.match(/(?:paid\s+to|sent\s+to|to|from|merchant)\s*[:\-]?\s+([^\n.;]+?)(?=\s+(?:on|via|upi|ref|txn|transaction|using)\b|\n|$)/i)?.[1]?.trim()||"UPI payment";const ref=raw.match(/(?:UPI\s*(?:ref(?:erence)?|txn)|transaction\s*id|UTR|ref(?:erence)?)\s*[:#-]?\s*([a-z0-9]{6,40})/i)?.[1]||"";return {id:uid(),type:direction,amountPaise:paise(amount[1].replaceAll(",","")),category:suggestCategory(merchant),date:today(),merchant:merchant.slice(0,120),source:"import",note:"Imported payment receipt",review:true,externalId:ref?"receipt_"+ref:""}}
function importForm(){modal("Import payment",'<div class="stack"><p class="subtle">Paste a successful UPI receipt. We’ll extract the amount and suggest a category before saving. Do not include OTPs, PINs or account details.</p><form id="editForm" data-form="receipt"><label>UPI receipt<textarea name="receipt" required maxlength="1000" placeholder="Paid ₹50 to Café on UPI. Ref 123456789012"></textarea></label><button class="primary" type="submit">Preview transaction</button></form><hr><label>Import CSV <input type="file" id="csvFile" accept=".csv,text/csv"></label><p class="support">Expected columns: date,type,amount,merchant,category (optional),note (optional). Use YYYY-MM-DD dates and expense/income types. Review before import.</p></div>')}
function csvRows(raw){const rows=[];let row=[],field="",quoted=false;for(let i=0;i<raw.length;i++){const c=raw[i];if(quoted){if(c==='"'&&raw[i+1]==='"'){field+='"';i++}else if(c==='"')quoted=false;else field+=c}else if(c==='"'){quoted=true}else if(c===","){row.push(field);field=""}else if(c==="\n"){row.push(field.replace(/\r$/,""));rows.push(row);row=[];field=""}else field+=c}if(quoted)throw Error("Unclosed CSV quote");if(field||row.length){row.push(field.replace(/\r$/,""));rows.push(row)}return rows}
let pendingCSV=[];
async function parseCSV(file){if(file.size>500000)throw Error("Choose a CSV below 500 KB");const rows=csvRows(await file.text());const header=rows.shift().map(c=>c.trim().toLowerCase().replace(/^\uFEFF/,""));for(const k of ["date","type","amount","merchant"])if(!header.includes(k))throw Error("Missing CSV column: "+k);pendingCSV=[];let skipped=0;for(const values of rows){if(values.every(v=>!v.trim()))continue;const get=k=>values[header.indexOf(k)]?.trim()||"";const amount=paise(get("amount").replaceAll(",","")),d=get("date"),type=get("type").toLowerCase(),merchant=get("merchant").slice(0,120);if(!amount||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!["income","expense"].includes(type)||!merchant||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d){skipped++;continue}const category=data.categories.includes(get("category"))?get("category"):suggestCategory(merchant);const t={id:uid(),date:d,amountPaise:amount,type,merchant,category,note:get("note").slice(0,250),source:"import",review:category==="Other",externalId:""};if([...data.transactions,...pendingCSV].some(x=>x.date===d&&x.amountPaise===amount&&x.type===type&&x.merchant.toLowerCase()===merchant.toLowerCase())){skipped++;continue}pendingCSV.push(t);if(pendingCSV.length>=500)break}dialog.close();modal("Review CSV import",'<p class="subtle">'+pendingCSV.length+' new records · '+skipped+' invalid or possible duplicate rows skipped. Unknown categories will need review.</p><div style="max-height:45vh;overflow:auto">'+pendingCSV.slice(0,50).map(t=>row(t)).join("")+'</div><div class="form-actions"><button class="secondary" data-action="cancel">Cancel</button><button class="primary" data-action="confirm-csv" '+(!pendingCSV.length?"disabled":"")+'>Import '+pendingCSV.length+' records</button></div>')}
function csvEscape(x){let s=String(x??"");if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
function exportCSV(){const header=["date","type","amount","merchant","category","note","source","review"];const rows=allTransactions().map(t=>[t.date,t.type,(t.amountPaise/100).toFixed(2),t.merchant,t.category,t.note,t.source,t.review]);const blob=new Blob([header.join(",")+"\n"+rows.map(r=>r.map(csvEscape).join(",")).join("\n")],{type:"text/csv;charset=utf-8"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="pocketledger-transactions.csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);notify("CSV downloaded")}
function confirmation(title,desc,action,id="",cat=""){modal(title,'<p class="subtle">'+esc(desc)+'</p><div class="form-actions"><button class="secondary" data-action="cancel">Cancel</button><button class="danger" data-action="'+action+'" data-id="'+esc(id)+'" data-cat="'+esc(cat)+'">Confirm</button></div>')}
function theme(){const next=document.documentElement.dataset.theme==="dark"?"light":"dark";document.documentElement.dataset.theme=next;localStorage.setItem("pocketledger-theme",next);$("theme").textContent=next==="dark"?"☾":"☀"}
function demo(){const m=month;const samples=[["Part-time work","income",18000,"Other",1],["Campus café","expense",50,"Food & Dining",3],["Grocery store","expense",720,"Groceries",4],["Metro","expense",160,"Transportation",6],["Mobile recharge","expense",299,"Telephone & Internet",8],["Online course","expense",799,"Education",10],["Cinema","expense",350,"Entertainment",12],["Gym membership","expense",900,"Sports & Fitness",13]];change(s=>{for(const [merchant,type,amount,category,day] of samples)s.transactions.push({id:uid(),merchant,type,amountPaise:amount*100,category,date:m+"-"+String(day).padStart(2,"0"),note:"Sample data",source:"manual",review:false,externalId:""});s.budgets.push(...[["Food & Dining",2000],["Groceries",1000],["Transportation",1200]].filter(([c])=>!s.budgets.some(b=>b.category===c&&b.month===m)).map(([category,n])=>({category,month:m,limitPaise:n*100})));s.goals.push({id:uid(),name:"New headphones",targetPaise:500000,savedPaise:150000})},"Sample records added");go("home")}
document.addEventListener("click",async e=>{const b=e.target.closest("button,[data-action]");if(!b)return;if(b.dataset.view){go(b.dataset.view);return}const a=b.dataset.action,id=b.dataset.id,c=b.dataset.cat;if(!a)return;let t=data.transactions.find(x=>x.id===id),g=data.goals.find(x=>x.id===id);switch(a){case"add":txForm();break;case"quick-category":quickForm(c);break;case"split-new":splitForm();break;case"member-add":memberForm();break;case"member-edit":memberForm(data.members.find(x=>x.id===id));break;case"member-detail":memberDetail(id);break;case"split-detail":splitDetail(id);break;case"repay":repayForm(id,c);break;case"split-delete":confirmSplitDelete(id);break;case"confirm-split-delete":if(await change(s=>s.splits=s.splits.filter(x=>x.id!==id),"Split bill removed"))dialog.close();break;case"member-delete":removeMember(id);break;case"confirm-member-delete":if(await change(s=>s.members=s.members.filter(x=>x.id!==id),"Member removed"))dialog.close();break;case"quick-open":go("quick");break;case"edit":if(t)txForm(t);break;case"delete":if(t)confirmation("Delete transaction?","This removes "+t.merchant+" from your ledger.","confirm-delete",id);break;case"confirm-delete":if(await change(s=>s.transactions=s.transactions.filter(x=>x.id!==id),"Transaction deleted"))dialog.close();break;case"budget-add":budgetForm();break;case"budget-edit":budgetForm(data.budgets.find(x=>x.month===month&&x.category===c));break;case"budget-delete":confirmation("Remove budget?","Transactions remain unchanged.","confirm-budget-delete","",c);break;case"confirm-budget-delete":if(await change(s=>s.budgets=s.budgets.filter(x=>!(x.month===month&&x.category===c)),"Budget removed"))dialog.close();break;case"goal-add":goalForm();break;case"goal-edit":if(g)goalForm(g);break;case"goal-contribute":if(g&&g.savedPaise<g.targetPaise)contribute(g);else notify("Goal completed!");break;case"goal-delete":confirmation("Delete savings goal?","Only the savings goal record will be removed.","confirm-goal-delete",id);break;case"confirm-goal-delete":if(await change(s=>s.goals=s.goals.filter(x=>x.id!==id),"Goal removed"))dialog.close();break;case"category-add":categoryForm();break;case"import":importForm();break;case"export":exportCSV();break;case"confirm-csv":if(await change(s=>s.transactions.push(...pendingCSV),"Transactions imported")){dialog.close();pendingCSV=[];go("transactions")}break;case"cancel":dialog.close();break;case"all-tx":go("transactions");break;case"all-budgets":go("budgets");break;case"theme":theme();break;case"account":if(!busy){if(session.signedIn)go("profile");else accountForm()}break;
case"logout":case"link":
 modal(a==="logout"?"Sign out?":"Link Google?",'<div class="stack"><p>'+(a==="logout"?"Return to guest records on this browser.":"The Google account you select will get full access to this ledger. Choose only your own account. No other ledger will be merged.")+'</p><div id="authStatus" role="status"></div><button class="primary" data-auth="'+a+'">'+(a==="logout"?"Sign out":"Choose Google account")+'</button></div>');break;
case"demo":confirmation("Load example data?","Adds fictional transactions, budgets and a savings goal to your current ledger.","confirm-demo");break;case"confirm-demo":dialog.close();demo();break;case"reset":confirmation("Clear your ledger?","This deletes all transactions, split bills, members, budgets, goals and custom categories from this mode. Export first if you need a backup.","confirm-reset");break;case"confirm-reset":if(await change(s=>Object.assign(s,fresh()),"Ledger cleared"))dialog.close();break;case"copy":if(session.signedIn&&version===0&&hasGuest())confirmation("Copy guest records?","Copy all guest transactions, members, splits, budgets, goals and preferences to "+session.name+"? The original stays on this browser.","confirm-copy");break;
case"confirm-copy":if(session.signedIn&&version===0&&hasGuest()&&await change(s=>Object.assign(s,readGuest()),"Guest records copied. Originals kept."))dialog.close();break;}});
document.addEventListener("submit",async e=>{const f=e.target.closest("form[data-form]");if(!f)return;e.preventDefault();const x=Object.fromEntries(new FormData(f));let success=false;try{switch(f.dataset.form){case"split-member":{
 const name=x.name.trim(),phone=normalizePhone(x.phone);if(!name)throw Error("Enter a member name.");
 if(data.members.some(m=>m.id!==x.id&&(m.name.toLowerCase()===name.toLowerCase()||phone&&m.phone===phone)))throw Error("This member name or phone is already saved.");
 success=await change(s=>{const m={id:x.id,name,phone};const i=s.members.findIndex(v=>v.id===x.id);if(i<0)s.members.push(m);else s.members[i]=m},"Member saved");break
 }case"split-bill":{
 const total=paise(x.total),ids=splitSelections(f);if(!total||!ids.length||ids.length>30||!x.merchant.trim())throw Error("Enter an amount, description and at least one member.");
 let values;
 if(x.mode==="custom"){
  const read=id=>Math.round(Number(f.elements["share_"+id]?.value||0)*100);
  values=["own",...ids].map(read);
 }else values=equalShares(total,ids.length+1);
 if(values.some((n,i)=>!Number.isSafeInteger(n)||n<0||i>0&&n<1)||values.reduce((a,b)=>a+b,0)!==total)throw Error("Shares must be valid, positive for friends, and exactly match the full bill.");
 const bill={id:uid(),merchant:x.merchant.trim(),date:x.date,category:x.category,mode:x.mode,totalPaise:total,ownPaise:values[0],shares:ids.map((id,i)=>({memberId:id,amountPaise:values[i+1],payments:[]}))};
 success=await change(s=>s.splits.push(bill),"Split bill saved");if(success)month=x.date.slice(0,7);break
 }case"split-repay":{
 const b=data.splits.find(v=>v.id===x.billId),h=b?.shares.find(v=>v.memberId===x.memberId),n=paise(x.amount);
 if(!h||!n||n>owed(h)||x.date<b.date)throw Error("Repayment amount or date is invalid.");
 success=await change(s=>s.splits.find(v=>v.id===x.billId).shares.find(v=>v.memberId===x.memberId).payments.push({id:uid(),amountPaise:n,date:x.date}),"Repayment recorded");break
 }case"quick":{
 const n=paise(x.amount);if(!n||!data.categories.includes(x.category))throw Error("Enter a valid positive amount.");
 const d=today();const t={id:uid(),type:"expense",amountPaise:n,category:x.category,date:d,merchant:x.category,note:"",source:"manual",externalId:"",review:false};
 success=await change(s=>s.transactions.push(t),"Expense added: "+format(n));if(success){month=d.slice(0,7);quickSearch="";}break
 }case"transaction":{const n=paise(x.amount);if(!n)throw Error("Enter a positive amount");if(x.externalId&&data.transactions.some(t=>t.externalId===x.externalId&&t.id!==x.id))throw Error("This receipt reference was already recorded.");const t={id:x.id,type:x.type,amountPaise:n,category:x.category,date:x.date,merchant:x.merchant.trim(),note:x.note.trim(),source:x.source,externalId:x.externalId,review:false};success=await change(s=>{const i=s.transactions.findIndex(y=>y.id===t.id);if(i<0)s.transactions.push(t);else s.transactions[i]=t},"Transaction saved");if(success)month=t.date.slice(0,7);break}case"budget":{const n=paise(x.limit);if(!n)throw Error("Enter a positive limit");success=await change(s=>{s.budgets=s.budgets.filter(b=>!(b.category===x.previous&&b.month===x.prevMonth)&&!(b.category===x.category&&b.month===x.month));s.budgets.push({category:x.category,month:x.month,limitPaise:n})},"Budget saved");month=x.month;break}case"goal":{const target=paise(x.target),saved=Math.round(Number(x.saved)*100);if(!target||saved<0||saved>target)throw Error("Saved amount cannot exceed target.");success=await change(s=>{s.goals=s.goals.filter(g=>g.id!==x.id);s.goals.push({id:x.id,name:x.name.trim(),targetPaise:target,savedPaise:saved})},"Goal saved");break}case"contribute":{const n=paise(x.amount),g=data.goals.find(g=>g.id===x.id);if(!n||!g||g.savedPaise+n>g.targetPaise)throw Error("Contribution exceeds remaining goal.");success=await change(s=>s.goals.find(g=>g.id===x.id).savedPaise+=n,"Savings updated");break}case"category":{const c=x.name.trim();if(!c||data.categories.some(y=>y.toLowerCase()===c.toLowerCase()))throw Error("Choose a unique category name");success=await change(s=>s.categories.push(c),"Category added");break}case"receipt":{const t=receiptParse(x.receipt);if(t.externalId&&data.transactions.some(y=>y.externalId===t.externalId))throw Error("This receipt reference was already recorded.");dialog.close();txForm(null,t);return}}
if(success){dialog.close();render()}}catch(err){notify(err.message)}});
document.addEventListener("change",async e=>{const t=e.target;if(t.id==="month"){if(t.value){month=t.value;render()}}if(t.id==="kindFilter"){filters.kind=t.value;render()}if(t.id==="catFilter"){filters.category=t.value;render()}if(t.id==="reviewFilter"){filters.review=t.checked;render()}if(t.id==="csvFile"&&t.files[0]){try{await parseCSV(t.files[0])}catch(e){notify(e.message)}}if(t.id==="currency"){if(data.transactions.length||data.splits.length||data.goals.length||data.budgets.length){notify("Export and clear old amounts before changing currency.");render()}else await change(s=>s.currency=t.value,"Currency updated");}});
document.addEventListener("input",e=>{if(e.target.id==="quickSearch"){const pos=e.target.selectionStart;quickSearch=e.target.value;render();$("quickSearch").focus();$("quickSearch").setSelectionRange(pos,pos);return}if(e.target.id==="search"){const position=e.target.selectionStart;filters.q=e.target.value;render();$("search").focus();$("search").setSelectionRange(position,position)}});
$("theme").onclick=theme;$("quickAdd").onclick=()=>go("quick");$("mobileAdd").onclick=()=>go("quick");$("closeModal").onclick=()=>dialog.close();window.addEventListener("hashchange",()=>go(location.hash.slice(1)));document.documentElement.dataset.theme=localStorage.getItem("pocketledger-theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");$("theme").textContent=document.documentElement.dataset.theme==="dark"?"☾":"☀";

async function start(){
 document.body.inert=true;
 content.textContent="Checking your session...";
 storageReady=false;
 try{await initAccounts()}
 catch{notify("Sign-in unavailable. Guest mode active.")}
 finally{
  loadingAuth=false;storageReady=true;document.body.inert=false;
  go(location.hash.slice(1)||"home");
 }
}
start();
