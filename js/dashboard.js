import { getAppUser, logout } from "./auth-guard.js";
import { apiFetch } from "./api.js";
import { getJWT } from "./auth.js";
import { ITEMS, ID_ORDER, SETTLED, status as itemStatus, stats as itemStats } from "./onboarding-model.js";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const user = await getAppUser();
if (!user) throw new Error("Authentication required");

const state = { onboarding:null, events:[], clients:[], selected:null,off:{}, statements:[], month:new Date(new Date().getFullYear(),new Date().getMonth(),1), documentFilter:"all", documentClientFilter:"all" };
const isAdmin = user.role === "admin";
const clientId = isAdmin ? new URLSearchParams(location.search).get("client") : null;
const TYPE_LABEL = {bookkeeping:"Bookkeeping",appointment:"Appointment",adhoc:"Ad hoc upload",reminder:"Reminder",deadline:"Deadline"};
const ymd = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const dayLabel = v => v ? new Date(`${String(v).slice(0,10)}T00:00:00`).toLocaleDateString("en-MY",{day:"numeric",month:"short",year:"numeric"}) : "—";
const eventTitle = e => e.type==="bookkeeping"&&e.period ? `${e.title} – ${new Date(`${e.period}T00:00:00`).toLocaleDateString("en-MY",{month:"short",year:"numeric"})}` : e.title;
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
const formatDate = value => { if(!value)return "—"; const d=new Date(value); return Number.isNaN(d.getTime())?"—":d.toLocaleDateString("en-MY",{day:"numeric",month:"short",year:"numeric"}); };
const formatDateTime = value => { if(!value)return "—"; const d=new Date(value); return Number.isNaN(d.getTime())?"—":d.toLocaleString("en-MY",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}); };
const money = value => Number.isFinite(Number(value)) ? new Intl.NumberFormat("en-MY",{style:"currency",currency:"MYR"}).format(Number(value)) : "—";
const initials = value => String(value||"TK").trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
const cacheKey = name => `tk:${user.id||user.email}:${clientId||""}:${name}`;
const cacheGet = name => { try { return JSON.parse(localStorage.getItem(cacheKey(name))); } catch { return null; } };
const cacheSet = (name,value) => { try { localStorage.setItem(cacheKey(name),JSON.stringify(value)); } catch {} };
const setMessage = (el,msg,error=false) => { if(el){el.textContent=msg;el.classList.toggle("error",error);} };

$("#welcome-title").textContent = `Welcome back, ${(user.name||user.email||"there").split(" ")[0]}`;
$("#sidebar-name").textContent = user.name||user.email||"Client";
$("#user-avatar").textContent = initials(user.name||user.email);
$("#today-label").textContent = new Date().toLocaleDateString("en-MY",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
$("#logout-button").addEventListener("click",logout);
if(isAdmin){
  $("#upload-form").hidden=true;
  $("#document-client-filter-wrap").hidden=false;
  $("#document-client-heading").hidden=false;
  const link=document.createElement("a");link.href="/admin.html";link.className="text-link";link.textContent="Admin Page";$(".sidebar-user")?.append(link);
  const navLink=document.createElement("a");navLink.href="/admin.html";navLink.className="nav-item admin-nav-link";navLink.textContent="Admin Page";$("#portal-nav")?.append(navLink);
}
$("#mobile-logout")?.addEventListener("click",logout);

function switchView(view){
  $$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
  $$(".view").forEach(s=>s.classList.toggle("active",s.id===`view-${view}`));
}
$$(".nav-item").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.view)));

function renderCore(){
  const company=state.onboarding?.onboarding?.co?.name;if(company)$("#sidebar-company").textContent=company;
  renderCalendar();renderPending();renderChecklist();renderLatestActivity();renderProfile();renderClientFilter();renderDocuments();renderUploadOptions();
}
async function loadCoreData(){
  const results = await Promise.allSettled([
    apiFetch("/api/client?action=onboarding"),
    apiFetch(`/api/client?action=events${clientId?`&userId=${encodeURIComponent(clientId)}`:""}`),
    isAdmin?apiFetch("/api/client?action=events&clients=1"):Promise.resolve([]),
    apiFetch("/api/finance?action=statements")
  ]);
  if(results[0].status==="fulfilled")state.onboarding=results[0].value;else console.warn("Onboarding:",results[0].reason);
  if(results[1].status==="fulfilled")state.events=Array.isArray(results[1].value)?results[1].value:[];else console.warn("Events:",results[1].reason);
  if(results[2].status==="fulfilled")state.clients=Array.isArray(results[2].value)?results[2].value:[];
  if(results[3].status==="fulfilled")state.statements=Array.isArray(results[3].value)?results[3].value:[];else console.warn("Statements:",results[3].reason);
  if(clientId){const c=state.clients.find(x=>x.id===clientId);$("#client-banner").hidden=false;$("#client-banner-text").textContent=`Viewing client: ${c?(c.name||c.email):"Unknown client"}`;}
  cacheSet("core",{onboarding:state.onboarding,events:state.events,clients:state.clients,statements:state.statements});
  renderCore();
}
function calendarItems(){
  const out=[];
  for(const e of state.events){
    if(e.status==="cancelled")continue;
    const date=String(e.event_date).slice(0,10);
    out.push({date,type:e.type,ev:e,label:e.type==="bookkeeping"?`Submit: ${eventTitle(e)}`:e.title,done:!!(e.submitted_at||e.done_at)});
    if(e.type==="bookkeeping"&&e.return_date)out.push({date:String(e.return_date).slice(0,10),type:"bookkeeping",ev:e,label:"Bookkeeper Report due",report:true});
  }
  return out;
}
const TYPE_COLOR = {bookkeeping:"#17703C",appointment:"#2456D6",adhoc:"#B45309",reminder:"#0E7490",deadline:"#7C3AED"};
const isOver = i => !i.done && !i.report && i.date < ymd(new Date());
const visibleItems = () => calendarItems().filter(i=>!state.off[i.type]);
const itemMark = i => i.done ? "✓ " : isOver(i) ? "! " : "";
function renderCalendar(){
  const d=state.month,y=d.getFullYear(),m=d.getMonth(),first=(new Date(y,m,1).getDay()+6)%7,days=new Date(y,m+1,0).getDate(),todayKey=ymd(new Date());
  $("#calendar-month").textContent=d.toLocaleDateString("en-MY",{month:"long",year:"numeric"});
  const byDay=new Map();for(const it of visibleItems()){if(!byDay.has(it.date))byDay.set(it.date,[]);byDay.get(it.date).push(it);}
  let html=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(x=>`<div class="weekday">${x}</div>`).join("");
  for(let i=0;i<first;i++)html+='<div class="day empty"></div>';
  for(let day=1;day<=days;day++){
    const key=ymd(new Date(y,m,day)),its=byDay.get(key)||[];
    html+=`<div class="day${key===todayKey?" today":""}${key===state.selected?" selected":""}" data-day="${key}"><span class="day-num">${day}</span>${its.slice(0,2).map(i=>`<span class="day-task${i.done?" done":isOver(i)?" overdue":""}" style="--tc:${TYPE_COLOR[i.type]||"#5A6475"}" title="${escapeHtml(i.label)}">${itemMark(i)}${escapeHtml(i.label)}</span>`).join("")}${its.length>2?`<span class="day-more">+${its.length-2} more</span>`:""}</div>`;
  }
  $("#calendar-grid").innerHTML=html;
  $$("#calendar-grid [data-day]").forEach(el=>el.addEventListener("click",()=>{state.selected=state.selected===el.dataset.day?null:el.dataset.day;renderCalendar();}));
  $("#calendar-legend").innerHTML=Object.keys(TYPE_LABEL).map(t=>`<label><input type="checkbox" data-type="${t}" ${state.off[t]?"":"checked"} style="accent-color:${TYPE_COLOR[t]}">${TYPE_LABEL[t]}</label>`).join("")+'<span class="legend-key"><s>✓ Done</s><b>! Overdue</b></span>';
  $$("#calendar-legend [data-type]").forEach(el=>el.addEventListener("change",()=>{state.off[el.dataset.type]=!el.checked;renderCalendar();}));
  const end=new Date();end.setDate(end.getDate()+7);const wk=visibleItems().filter(i=>i.date>=todayKey&&i.date<=ymd(end)).sort((a,b)=>a.date.localeCompare(b.date));
  $("#week-events").innerHTML=wk.length?wk.map(i=>`<div class="week-row"><span class="week-date">${escapeHtml(new Date(`${i.date}T00:00:00`).toLocaleDateString("en-MY",{weekday:"short",day:"numeric",month:"short"}))}</span><i class="legend-dot" style="background:${TYPE_COLOR[i.type]}"></i><span class="week-title">${escapeHtml(i.label)}</span><small>${escapeHtml(TYPE_LABEL[i.type])}</small></div>`).join(""):'<p class="muted">Nothing due in the next 7 days.</p>';
  renderDayEvents();
}
function renderDayEvents(){
  const box=$("#day-events");
  if(!state.selected){box.innerHTML="";return;}
  const items=visibleItems().filter(i=>i.date===state.selected);
  box.innerHTML=items.length?items.map(i=>`<div class="day-event"><i class="legend-dot" style="background:${TYPE_COLOR[i.type]}"></i><div><strong${i.done?' class="struck"':""}>${escapeHtml(i.label)}</strong><small>${escapeHtml(TYPE_LABEL[i.type])}${i.ev.start_time?` · ${escapeHtml(String(i.ev.start_time).slice(0,5))}`:""}${isAdmin&&!clientId?` · ${escapeHtml(i.ev.user_name||i.ev.user_email||"")}`:""}${i.done?" · Submitted":""}${i.ev.notes?` · ${escapeHtml(i.ev.notes)}`:""}</small></div></div>`).join(""):`<p class="muted">Nothing on ${escapeHtml(dayLabel(state.selected))}.</p>`;
}
$("#calendar-prev").addEventListener("click",()=>{state.month.setMonth(state.month.getMonth()-1);renderCalendar();});
$("#calendar-next").addEventListener("click",()=>{state.month.setMonth(state.month.getMonth()+1);renderCalendar();});

function getOnboardingState(){
  const o=state.onboarding?.onboarding;if(!o)return null;
  return {ans:o.ans||{},co:{holders:[{name:"",pct:""}],...(o.co||{})},items:o.items||{},comms:o.comms||"",sig:o.sig||""};
}
function getOnboardingTasks(){
  const S=getOnboardingState();if(!S)return [];
  return ID_ORDER.filter(id=>!SETTLED.includes(itemStatus(S,id))).map(id=>({title:ITEMS[id].label,detail:S.items[id]?.note||"Onboarding item requires attention",warning:false}));
}
function renderPending(){
  const todayKey=ymd(new Date()),in14=new Date();in14.setDate(in14.getDate()+14);const deadlineEnd=ymd(in14),upcoming=calendarItems().filter(i=>i.date>=todayKey&&!i.done&&!i.report&&(i.type!=="deadline"||i.date<=deadlineEnd)).sort((a,b)=>a.date.localeCompare(b.date)).filter((i,n,all)=>all.findIndex(x=>(x.ev.series_id||x.ev.id)===(i.ev.series_id||i.ev.id))===n).slice(0,3).map(i=>({title:i.label,detail:`${TYPE_LABEL[i.type]} · ${dayLabel(i.date)}`,action:i.type==="bookkeeping"||i.type==="adhoc"?{text:"Upload",view:"docs"}:{text:"View",day:i.date}}));
  const pending=getOnboardingTasks().slice(0,3).map(t=>({...t,action:{text:"Open",href:"/onboarding.html"}}));
  const entries=[...pending,...upcoming].slice(0,5);$("#pending-count").textContent=entries.length;
  $("#pending-list").innerHTML=entries.length?entries.map((x,n)=>`<div class="todo-item"><div class="activity-copy"><strong>${escapeHtml(x.title)}</strong><small>${escapeHtml(x.detail)}</small></div>${x.action.href?`<a class="button button-outline todo-action" href="${x.action.href}">${x.action.text}</a>`:`<button type="button" class="button button-outline todo-action" data-todo="${n}">${x.action.text}</button>`}</div>`).join(""):'<p class="muted">You’re all caught up. No pending tasks or upcoming appointments.</p>';
  $$("#pending-list [data-todo]").forEach(b=>b.addEventListener("click",()=>{const a=entries[b.dataset.todo].action;if(a.view)switchView(a.view);else{state.selected=a.day;state.month=new Date(`${a.day}T00:00:00`);state.month.setDate(1);renderCalendar();}}));
}
function renderChecklist(){
  const S=getOnboardingState(),{done,total}=S?itemStats(S):{done:0,total:ID_ORDER.length};
  $("#checklist-count").textContent=S?`${done} / ${total}`:"Not started";
  $("#checklist-summary").innerHTML=S?`<div class="checkline ${done===total?"done":""}">${done} of ${total} checklist items settled</div><div class="checkline ${state.onboarding?.completed?"done":""}">${state.onboarding?.completed?"Onboarding completed":"Onboarding in progress"}</div>`:'<p class="muted">Your onboarding checklist has not been started.</p>';
}
function renderLatestActivity(){
  const latest=[...state.statements].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0];
  const next=calendarItems().filter(i=>i.type==="appointment"&&i.date>=ymd(new Date())).sort((a,b)=>a.date.localeCompare(b.date))[0];
  const rows=[];if(latest)rows.push({title:latest.original_filename,detail:`Bank statement uploaded ${formatDate(latest.created_at)}`});if(next)rows.push({title:next.label,detail:`Next appointment · ${dayLabel(next.date)}${next.ev.start_time?` ${String(next.ev.start_time).slice(0,5)}`:""}`});
  $("#latest-activity").innerHTML=rows.length?rows.map(x=>`<div class="activity-item"><div class="activity-copy"><strong>${escapeHtml(x.title)}</strong><small>${escapeHtml(x.detail)}</small></div></div>`).join(""):'<p class="muted">Your latest updates will appear here.</p>';
}
function renderProfile(){
  const co=state.onboarding?.onboarding?.co||{},fields=[["Full name",user.name],["Email",user.email],["Phone",co.phone],["Company name",co.name],["Entity type",co.entity],["SSM registration no.",co.ssm],["Tax ID (TIN)",co.tin],["Registered address",co.addr],["Contact person",co.contact],["Business email",co.email],["Financial year end",co.fye]];
  $("#profile-details").innerHTML=fields.map(([k,v])=>`<div class="profile-field"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v||"Not provided")}</strong></div>`).join("");
}
function flattenReport(report){
  if(Array.isArray(report))return report;const out=[];
  const walk=rows=>{for(const row of rows||[]){if(row.RowType==="Row"&&Array.isArray(row.Cells))out.push(row.Cells.map(c=>c?.Value??""));if(Array.isArray(row.Rows))walk(row.Rows);}};
  walk(report?.Rows||[]);return out;
}
function numeric(value){
  if(value==null||value==="")return null;
  let text=String(value).replace(/[,\sRM$]/g,"");if(text.startsWith("(")&&text.endsWith(")"))text="-"+text.slice(1,-1);
  const n=Number(text);return Number.isFinite(n)?n:null;
}
function cashFromRows(rows){
  const total=rows.find(r=>/^total$/i.test(String(r[0]||"").trim()));
  if(total)return numeric(total.at(-1));
  const accountRows=rows.filter(r=>r.length>=3&&String(r[0]||"").trim()&&!/^(bank account|account|closing balance)$/i.test(String(r[0]).trim()));
  const amounts=accountRows.map(r=>numeric(r.at(-1))).filter(v=>v!==null);
  return amounts.length?amounts.reduce((a,b)=>a+b,0):null;
}
function renderProfit(data){
  const months=(data.profitAndLossMonths||[]).filter(m=>m.netProfit!==null).slice(-6).reverse();
  if(!months.length){$("#profit-chart").innerHTML='<div class="chart-empty">Profit &amp; Loss data is not available from Xero yet.</div>';return;}
  const cell=v=>v===null||v===undefined?"—":money(v);
  $("#profit-chart").innerHTML=`<div class="table-wrap"><table class="pl-table"><thead><tr><th>Month</th><th>Income</th><th>Expenses</th><th>Profit</th></tr></thead><tbody>${months.map(m=>`<tr><td>${escapeHtml(m.label)}</td><td>${cell(m.income)}</td><td>${cell(m.expenses)}</td><td class="${m.netProfit<0?"neg":""}">${money(m.netProfit)}</td></tr>`).join("")}</tbody></table></div>`;
}
function setXeroState(text,error=false){const el=$("#xero-state");el.innerHTML=`<i></i>${escapeHtml(text)}`;el.classList.toggle("error",error);}
async function loadXero(){
  if(user.role==="admin"){
    setXeroState("Admin account",true);$("#cash-caption").textContent="Open a client account to view its financial data.";$("#invoice-caption").textContent="This admin account has no client organisation mapping.";$("#profit-chart").innerHTML='<div class="chart-empty">Open a client account to view its Xero financial data.</div>';$("#profile-xero-name").textContent="Managed by TeraKira";$("#profile-xero-caption").textContent="Organisation connections are managed in the admin portal.";return;
  }
  // const cachedXero=cacheGet("xero");if(cachedXero){try{applyXero(cachedXero);}catch{}}
  try{
    const data=await apiFetch("/api/xero?action=dashboard");cacheSet("xero",data);applyXero(data);
  }catch(error){
    if(cachedXero)return;
    showXeroError(error);
  }
}
function applyXero(data){
    setXeroState("Synced from Xero");
    const bankRows=data.bankSummaryRows?.length?data.bankSummaryRows:flattenReport(data.bankSummary),cash=cashFromRows(bankRows);
    $("#cash-balance").textContent=cash===null?"—":money(cash);$("#cash-caption").textContent=cash===null?"Balance not available in Xero report":`Xero · ${data.organisation||"Connected organisation"}`;
    $("#invoice-total").textContent=money(data.outstandingInvoices?.total);$("#invoice-caption").textContent=`${Number(data.outstandingInvoices?.count||0)} invoices · ${Number(data.outstandingInvoices?.overdueCount||0)} overdue`;
    $("#profile-xero-name").textContent=data.organisation||"Xero connected";$("#profile-xero-caption").textContent=`Last retrieved ${formatDateTime(data.syncedAt)}`;renderProfit(data);
}
function showXeroError(error){
    setXeroState("Xero unavailable",true);$("#cash-balance").textContent="—";$("#invoice-total").textContent="—";$("#invoice-caption").textContent=error.message||"Unable to retrieve Xero data.";$("#cash-caption").textContent="Xero data could not be loaded.";$("#profile-xero-name").textContent="Not connected";$("#profile-xero-caption").textContent=error.message||"No Xero organisation is assigned.";$("#profile-xero-indicator").classList.add("error");$("#profit-chart").innerHTML=`<div class="chart-empty">${escapeHtml(error.message||"Xero financial data is unavailable.")}</div>`;
}
function statementClientKey(statement){
  return String(statement.user_id ?? statement.user_email ?? "unknown");
}
function renderClientFilter(){
  if(!isAdmin)return;
  const select=$("#document-client-filter");
  const clients=new Map();
  for(const statement of state.statements){
    const key=statementClientKey(statement);
    if(key==="unknown")continue;
    if(!clients.has(key))clients.set(key,{name:statement.user_name||statement.user_email||"Unnamed client",email:statement.user_email||""});
  }
  const selected=state.documentClientFilter;
  select.innerHTML='<option value="all">All clients</option>'+[...clients.entries()]
    .sort((a,b)=>a[1].name.localeCompare(b[1].name))
    .map(([key,client])=>`<option value="${escapeHtml(key)}">${escapeHtml(client.name)}${client.email&&client.email!==client.name?` · ${escapeHtml(client.email)}`:""}</option>`).join("");
  select.value=clients.has(selected)?selected:"all";
  state.documentClientFilter=select.value;
}
function renderDocuments(){
  let docs=state.statements.filter(()=>state.documentFilter==="all"||state.documentFilter==="Uploads");
  if(isAdmin&&state.documentClientFilter!=="all")docs=docs.filter(d=>statementClientKey(d)===state.documentClientFilter);
  const body=$("#document-rows");
  if(!docs.length){
    const message=state.documentFilter==="Reports"||state.documentFilter==="Tax"?"No documents in this category yet.":"No uploaded bank statements found for this selection.";
    body.innerHTML=`<tr><td colspan="${isAdmin?6:5}" class="empty-cell">${message}</td></tr>`;return;
  }
  body.innerHTML=docs.map(d=>{
    const raw=String(d.parse_status||"pending").toLowerCase();
    const done=["completed","complete","success","parsed","succeeded"].includes(raw);
    const failed=["failed","error"].includes(raw);
    const cls=done?"":failed?"error":"warning";
    const label=done?"Processed":failed?"Failed":raw.replaceAll("_"," ");
    const clientCell=isAdmin?`<td><strong>${escapeHtml(d.user_name||"Unnamed client")}</strong>${d.user_email?`<small class="document-client-email">${escapeHtml(d.user_email)}</small>`:""}</td>`:"";
    return `<tr><td>${escapeHtml(d.original_filename||"Untitled document")}</td><td>${escapeHtml(d.event_title?eventTitle({type:"bookkeeping",title:d.event_title,period:d.event_period}):"Uploads")}</td><td>${escapeHtml(formatDate(d.created_at))}</td><td><span class="document-status ${cls}">${escapeHtml(label)}</span></td>${clientCell}<td><button class="file-action" type="button" data-open-statement="${escapeHtml(d.id)}">Open</button></td></tr>`;
  }).join("");
  body.querySelectorAll("[data-open-statement]").forEach(b=>b.addEventListener("click",()=>openStatement(b.dataset.openStatement,b)));
}
$$("[data-filter]").forEach(b=>b.addEventListener("click",()=>{state.documentFilter=b.dataset.filter; $$("[data-filter]").forEach(x=>x.classList.toggle("active",x===b));renderDocuments();}));
$("#document-client-filter")?.addEventListener("change",event=>{state.documentClientFilter=event.target.value;renderDocuments();});
async function openStatement(id,button){
  const original=button.textContent;button.disabled=true;button.textContent="Opening…";
  try{const token=await getJWT();if(!token)throw new Error("Your session has expired. Please sign in again.");const response=await fetch(`/api/client?action=onboarding-file&id=${encodeURIComponent(id)}`,{headers:{Authorization:`Bearer ${token}`}});if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Unable to open this document.");}const url=URL.createObjectURL(await response.blob());const win=window.open(url,"_blank","noopener,noreferrer");if(!win)throw new Error("Pop-up blocked. Please allow pop-ups and try again.");setTimeout(()=>URL.revokeObjectURL(url),60000);}
  catch(e){alert(e.message);}finally{button.disabled=false;button.textContent=original;}
}
$("#statement-file").addEventListener("change",async()=>{
  const file=$("#statement-file").files?.[0];if(!file)return;const msg=$("#upload-message"),eventId=$("#upload-event").value,allowed=["application/pdf","image/jpeg","image/png"];
  if(!eventId){setMessage(msg,"Select what this upload is for first.",true);$("#statement-file").value="";return;}
  if(!allowed.includes(file.type)){setMessage(msg,"Only PDF, JPG and PNG files are allowed.",true);$("#statement-file").value="";return;}
  setMessage(msg,"Uploading…");
  try{
    const {upload}=await import("https://cdn.jsdelivr.net/npm/@vercel/blob@2.8.0/client/+esm"),token=await getJWT();if(!token)throw new Error("Your session has expired. Please sign in again.");
    const blob=await upload(`bank-statements/${user.id}/${Date.now()}-${file.name}`,file,{access:"private",handleUploadUrl:`${location.origin}/api/upload`,headers:{Authorization:`Bearer ${token}`}});
    const statement=await apiFetch("/api/finance?action=statements",{method:"POST",body:JSON.stringify({originalFilename:file.name,storageUrl:blob.url,storagePath:blob.pathname,fileSize:file.size,eventId})});
    setMessage(msg,"Upload complete. Processing statement…");await apiFetch("/api/finance?action=transactions",{method:"POST",body:JSON.stringify({statementId:statement.id})});setMessage(msg,"Document uploaded and sent for processing.");await loadCoreData();
  }catch(error){console.error(error);setMessage(msg,error.message||"Upload failed.",true);}finally{$("#statement-file").value="";}
});

function renderUploadOptions(){
  const sel=$("#upload-event");if(!sel||isAdmin)return;
  const open=state.events.filter(e=>["bookkeeping","adhoc"].includes(e.type)&&!e.submitted_at&&e.status!=="cancelled").sort((a,b)=>String(a.event_date).localeCompare(String(b.event_date))).filter((e,n,all)=>all.findIndex(x=>(x.series_id||x.id)===(e.series_id||e.id))===n);
  sel.innerHTML=open.length?'<option value="">Select what you are uploading for…</option>'+open.map(e=>`<option value="${escapeHtml(e.id)}">${escapeHtml(eventTitle(e))} (due ${escapeHtml(dayLabel(e.event_date))})</option>`).join(""):'<option value="">No uploads requested yet</option>';
  $("#upload-form").classList.toggle("disabled",!open.length);
}

const cachedCore=cacheGet("core");
if(cachedCore){Object.assign(state,cachedCore);renderCore();}
await Promise.all([loadCoreData(),loadXero()]);
