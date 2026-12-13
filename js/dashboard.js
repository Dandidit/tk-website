import { getAppUser, logout } from "./auth-guard.js";
import { apiFetch } from "./api.js";
import { getJWT } from "./auth.js";
import { initReviews } from "./dashboard-reviews.js";
import { initQueries } from "./dashboard-queries.js";
import { initWork } from "./dashboard-work.js";
import { emptyState, isNewClient, deadlineList, serviceDeadlines } from "./portal-render.js";
import { ITEMS, ID_ORDER, SETTLED, status as itemStatus, stats as itemStats } from "./onboarding-model.js";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const user = await getAppUser();
if (!user) throw new Error("Authentication required");

const state = { onboarding:null, events:[], clients:[], selected:null,off:{}, statements:[], month:new Date(new Date().getFullYear(),new Date().getMonth(),1), documentFilter:"all", documentClientFilter:"all", reviews:[], openQueries:0, filings:[] };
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
$("#sidebar-name").textContent = $("#topbar-name").textContent = user.name||user.email||"Client";
$("#user-avatar").textContent = $("#topbar-avatar").textContent = initials(user.name||user.email);
$("#today-label").textContent = new Date().toLocaleDateString("en-MY",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
$("#logout-button").addEventListener("click",logout);
if(isAdmin){
  document.body.classList.add("is-admin");
  $("#upload-form").closest(".card").hidden=true;
  const link=document.createElement("a");link.href="/admin.html";link.className="text-link";link.textContent="Admin Page";$(".sidebar-user")?.append(link);
}
$("#mobile-logout")?.addEventListener("click",logout);

let profileOpened=false;
// Loaded on first open only, so unsaved typing survives switching tabs.
function openProfile(){
  if(profileOpened)return;profileOpened=true;
  const root=$("#portal-profile");
  // An admin viewing a client is read-only here; editing happens on the profile page.
  if(isAdmin){root.innerHTML=`<section class="card"><a class="btn" data-variant="outline" href="/profile.html${clientId?`?userId=${encodeURIComponent(clientId)}`:""}">Open the full profile</a></section>`;return;}
  import("./profile.js").then(m=>m.initProfile({root,userId:user.id,onSaved:section=>{if(section==="banks")loadBankAccounts();}})).then(ok=>{if(!ok)profileOpened=false;}).catch(e=>{profileOpened=false;loadFailed(root,e);});
}
const loadFailed=(el,e)=>{console.error(e);el.innerHTML='<p class="muted">Could not load this section. Refresh the page to try again.</p>';};
// "Transactions to explain" is switched off for now. Set to true to bring it back.
const SHOW_TRANSACTIONS=false;
if(SHOW_TRANSACTIONS)$('.nav-item[data-view="transactions"]').hidden=false;
else $("#view-transactions").remove();

// Things only one tab needs are fetched the first time that tab is opened.
const opened=new Set();
const onFirstOpen={
  docs:()=>{if(!isAdmin)loadBankAccounts();},
  payroll:()=>{if(!isAdmin)import("./dashboard-staff.js").then(m=>m.initStaffChanges({root:$("#staff-changes"),userId:user.id,onFileSent:loadCoreData})).catch(e=>loadFailed($("#staff-changes"),e));}
};
function switchView(view){
  if(!document.getElementById(`view-${view}`))return;
  if(view==="profile")openProfile();
  if(onFirstOpen[view]&&!opened.has(view)){opened.add(view);onFirstOpen[view]();}
  $$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
  $$(".view").forEach(s=>s.classList.toggle("active",s.id===`view-${view}`));
  history.replaceState(null,"",`${location.pathname}${location.search}#${view}`);
  window.scrollTo(0,0);
}
$$(".nav-item[data-view]").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.view)));
document.addEventListener("click",e=>{const go=e.target.closest("[data-go]");if(go){e.preventDefault();switchView(go.dataset.go);}});
window.addEventListener("hashchange",()=>switchView(location.hash.slice(1)));
let heroUploadEvent=null; // the first waiting request that needs a file, set by renderPending
$("#hero-upload").addEventListener("click",()=>{
  switchView("docs");
  if(heroUploadEvent){$("#upload-event").value=heroUploadEvent;applyEventPreset();}
});

function renderCore(){
  const company=state.onboarding?.onboarding?.co?.name;if(company)$("#sidebar-company").textContent=company;
  const tin=state.onboarding?.onboarding?.co?.tin;if(tin)$("#tax-subheading").textContent=`TIN: ${tin}`;
  renderCalendar();renderPending();renderTracker();renderLatestActivity();renderDocuments();renderUploadOptions();
}
async function loadCoreData(){
  const results = await Promise.allSettled([
    apiFetch("/api/client?action=onboarding"),
    apiFetch(`/api/client?action=events${clientId?`&userId=${encodeURIComponent(clientId)}`:""}`),
    isAdmin?apiFetch("/api/client?action=events&clients=1"):Promise.resolve([]),
    apiFetch("/api/finance?action=statements")
  ]);
  if(results[0].status==="fulfilled")state.onboarding=results[0].value;else console.warn("Onboarding:",results[0].reason);
  state.loadFailed=results[0].status==="rejected"||results[1].status==="rejected"||results[3].status==="rejected";
  $("#calendar-error").hidden=results[1].status==="fulfilled";
  state.filesFailed=results[3].status==="rejected";
  if(results[1].status==="fulfilled")state.events=Array.isArray(results[1].value)?results[1].value:[];else console.warn("Events:",results[1].reason);
  if(results[2].status==="fulfilled")state.clients=Array.isArray(results[2].value)?results[2].value:[];
  if(results[3].status==="fulfilled")state.statements=Array.isArray(results[3].value)?results[3].value:[];else console.warn("Statements:",results[3].reason);
  if(clientId){const c=state.clients.find(x=>x.id===clientId);$("#client-banner").hidden=false;$("#client-banner-text").textContent=`Viewing client: ${c?(c.name||c.email):"Unknown client"}`;}
  state.coreLoaded=true;
  cacheSet("core",{onboarding:state.onboarding,events:state.events,clients:state.clients,statements:state.statements});
  renderCore();
}
function calendarItems(){
  // Tax filings recorded under Client work show up as deadlines.
  const out=state.filings.map(f=>({date:f.dueOn,type:"deadline",ev:{id:f.id,type:"deadline",title:f.title},label:f.title,done:["Filed","Paid"].includes(f.status)}));
  for(const e of state.events){
    if(e.status==="cancelled")continue;
    const date=String(e.event_date).slice(0,10);
    out.push({date,type:e.type,ev:e,label:e.type==="bookkeeping"?`Submit: ${eventTitle(e)}`:e.title,done:!!(e.submitted_at||e.done_at)});
    if(e.type==="bookkeeping"&&e.return_date)out.push({date:String(e.return_date).slice(0,10),type:"bookkeeping",ev:e,label:"Bookkeeper Report due",report:true});
  }
  return out;
}
const TYPE_COLOR = {bookkeeping:"var(--portal-brand)",appointment:"var(--portal-ink)",adhoc:"var(--portal-warning)",reminder:"var(--portal-muted)",deadline:"var(--portal-negative)"};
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
    html+=`<button type="button" class="day${key===todayKey?" today":""}${key===state.selected?" selected":""}${its.length?" has-items":""}" data-day="${key}" aria-pressed="${key===state.selected}" aria-label="${escapeHtml(dayLabel(key))}${its.length?`, ${its.length} item${its.length>1?"s":""}`:""}"><span class="day-num" aria-hidden="true">${day}</span>${its.slice(0,2).map(i=>`<span class="day-task${i.done?" done":isOver(i)?" overdue":""}" style="--tc:${TYPE_COLOR[i.type]||"var(--portal-muted)"}" title="${escapeHtml(i.label)}">${itemMark(i)}${escapeHtml(i.label)}</span>`).join("")}${its.length>2?`<span class="day-more">+${its.length-2} more</span>`:""}</button>`;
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
  const todayKey=ymd(new Date()),in14=new Date();in14.setDate(in14.getDate()+14);const deadlineEnd=ymd(in14),upcoming=calendarItems().filter(i=>i.date>=todayKey&&!i.done&&!i.report&&(i.type!=="deadline"||i.date<=deadlineEnd)).sort((a,b)=>a.date.localeCompare(b.date)).filter((i,n,all)=>all.findIndex(x=>(x.ev.series_id||x.ev.id)===(i.ev.series_id||i.ev.id))===n).slice(0,3).map(i=>({title:i.label,detail:`${TYPE_LABEL[i.type]} · due ${dayLabel(i.date)}`,action:canUploadFor(i.ev)?{text:"Upload",view:"docs",eventId:i.ev.id}:{text:"View",day:i.date}}));
  const again=isAdmin?[]:state.statements.filter(d=>d.doc_status==="Rejected").map(d=>({title:`Upload ${String(d.doc_type||"file").toLowerCase()} again${d.reject_note?`: ${d.reject_note}`:""}`,detail:`${d.service} · rejected ${dayLabel(d.rejected_at)}`,action:{text:"Upload again",view:"docs"}}));
  const toReview=state.reviews.map(r=>({title:`Review ${r.fileName}`,detail:`${r.service}${r.dueOn?` · due ${dayLabel(r.dueOn)}`:""}`,action:{text:"Review",view:"reviews"}}));
  if(state.openQueries)toReview.push({title:`Answer ${state.openQueries} bank transaction${state.openQueries===1?"":"s"}`,detail:"Bookkeeping · your bookkeeper needs your help",action:{text:"Answer",view:"transactions"}});
  const pending=getOnboardingTasks().slice(0,3).map(t=>({...t,action:{text:"Open",href:"/onboarding.html"}}));
  const all=[...again,...toReview,...pending,...upcoming],entries=all.slice(0,5);
  heroUploadEvent=entries.find(x=>x.action?.eventId)?.action.eventId||null;
  $("#pending-count").textContent=entries.length?`(${all.length})`:"";
  $("#hero-title").textContent=entries.length?`${entries.length} ${entries.length===1?"thing needs":"things need"} your attention`:"You’re all caught up";
  $("#hero-next").textContent=entries.length?`Next: ${entries[0].title} · ${entries[0].detail}`:"Nothing is waiting on you. We’ll add requests here when we need something.";
  $("#pending-list").innerHTML=entries.length?entries.map((x,n)=>`<div class="todo-item"><div class="activity-copy"><strong>${escapeHtml(x.title)}</strong><small>${escapeHtml(x.detail)}</small></div>${x.action.href?`<a class="btn todo-action" data-variant="outline" href="${x.action.href}">${x.action.text}</a>`:`<button type="button" class="btn todo-action" data-variant="outline" data-todo="${n}">${x.action.text}</button>`}</div>`).join(""):emptyState({title:"Nothing to do right now",text:"When we need something from you — a document, an answer or an approval — it shows up here and we email you."});
  $$("#pending-list [data-todo]").forEach(b=>b.addEventListener("click",()=>{const a=entries[b.dataset.todo].action;if(a.view){switchView(a.view);if(a.eventId){$("#upload-event").value=a.eventId;applyEventPreset();}}else{state.selected=a.day;state.month=new Date(`${a.day}T00:00:00`);state.month.setDate(1);renderCalendar();}}));
  renderNewClient();renderDeadlines();
}
function renderDeadlines(){
  const today=ymd(new Date()),items=calendarItems();
  $$("[data-deadlines]").forEach(el=>el.innerHTML=deadlineList(serviceDeadlines(items,el.dataset.deadlines),today));
}
function renderQueryNotice(){
  const n=state.openQueries;
  $$("[data-query-notice]").forEach(el=>{el.hidden=!n;el.querySelector("span").textContent=`${n} bank transaction${n===1?" needs":"s need"} your answer before we can finish your books.`;});
}
function renderNewClient(){
  const fresh=!isAdmin&&state.coreLoaded&&isNewClient({completed:!!state.onboarding?.completed,events:state.events,statements:state.statements,reviews:state.reviews,filings:state.filings,failed:!!state.loadFailed});
  $("#getting-started").hidden=!fresh;
  $("#calendar-empty").hidden=!fresh;$("#calendar-body").hidden=fresh;$("#calendar-controls").hidden=fresh;
  const S=getOnboardingState();
  if(S){const {done,total}=itemStats(S);$("#gs-onboarding").textContent=`${total-done} item${total-done===1?"":"s"} still open`;}
}
function renderTracker(){
  const y=new Date().getFullYear(),todayKey=ymd(new Date()),thisMonth=new Date().getMonth();
  $("#tracker-year").textContent=y;
  const books=state.events.filter(e=>e.type==="bookkeeping"&&e.period&&e.status!=="cancelled");
  const LABEL={done:"Submitted",due:"Due",overdue:"Overdue",none:"No request",later:"Not yet due"};
  $("#bookkeeping-tracker").innerHTML=Array.from({length:12},(_,m)=>{
    const key=`${y}-${String(m+1).padStart(2,"0")}`,evs=books.filter(e=>String(e.period).slice(0,7)===key);
    const st=!evs.length?(m>thisMonth?"later":"none"):evs.every(e=>e.submitted_at)?"done":evs.some(e=>!e.submitted_at&&String(e.event_date).slice(0,10)<todayKey)?"overdue":"due";
    const name=new Date(y,m,1).toLocaleDateString("en-MY",{month:"short"}),open=evs.find(e=>!e.submitted_at);
    const detail=open?` · due ${dayLabel(open.event_date)}`:"";
    return `<li class="tracker-month${m===thisMonth?" current":""}" title="${escapeHtml(`${name} ${y}: ${LABEL[st]}${detail}`)}"><span>${escapeHtml(name)}</span><i class="tk-dot ${st==="later"?"none":st}" aria-hidden="true"></i><span class="sr-only">${escapeHtml(`${LABEL[st]}${detail}`)}</span></li>`;
  }).join("");
}
function renderLatestActivity(){
  const latest=[...state.statements].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0];
  const next=calendarItems().filter(i=>i.type==="appointment"&&i.date>=ymd(new Date())).sort((a,b)=>a.date.localeCompare(b.date))[0];
  const rows=[];if(latest)rows.push({title:latest.original_filename,detail:`Bank statement uploaded ${formatDate(latest.created_at)}`});if(next)rows.push({title:next.label,detail:`Next appointment · ${dayLabel(next.date)}${next.ev.start_time?` ${String(next.ev.start_time).slice(0,5)}`:""}`});
  $("#latest-activity").innerHTML=rows.length?rows.map(x=>`<div class="activity-item"><div class="activity-copy"><strong>${escapeHtml(x.title)}</strong><small>${escapeHtml(x.detail)}</small></div></div>`).join(""):'<p class="muted">Your latest updates will appear here.</p>';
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
const plAmount=new Intl.NumberFormat("en-MY",{minimumFractionDigits:2,maximumFractionDigits:2});
const plCell=v=>v===null||v===undefined||!Number.isFinite(Number(v))?"—":plAmount.format(Number(v));
// Large figure with raised currency and cents, e.g. RM 8,750.09
function bigAmount(v){const n=Number(v)||0,[whole,cents]=plAmount.format(Math.abs(n)).split(".");return `<span class="big-amount${n<0?" neg":""}">${n<0?"−":""}<sup>RM</sup>${whole}<sup>.${cents}</sup></span>`;}
const plMoney=v=>v===null||v===undefined?"—":money(v);
function renderProfit(data){
  const months=(data.profitAndLossMonths||[]).filter(m=>m.netProfit!==null).slice(-6);
  if(!months.length){$("#profit-chart").innerHTML='<div class="chart-empty">Profit &amp; Loss data is not available from Xero yet.</div>';return;}
  const sum=k=>months.reduce((a,m)=>a+(Number(m[k])||0),0),st=data.profitAndLoss;
  // Headline figures come from the period statement when it is there, so they match the lines below it.
  const stNet=st?.rows?.filter(r=>r.type==="summary"&&/net (profit|income|loss)/i.test(r.name)).at(-1)?.amount;
  const stIncome=st?.rows?.find(r=>r.type==="section"&&/income|revenue|sales/i.test(r.title))?.total;
  const useSt=Number.isFinite(stNet)&&Number.isFinite(stIncome);
  const net=useSt?stNet:sum("netProfit"),income=useSt?stIncome:sum("income"),expenses=income-net;
  const from=st?.fromDate||months[0].fromDate,to=st?.toDate||months.at(-1).toDate;
  $("#pl-period").textContent=from&&to?`${dayLabel(from)} – ${dayLabel(to)}`:"Last six months";
  const head=`<div class="pl-head"><div>${bigAmount(net)}<small>Net profit</small></div><div class="pl-stats"><div><strong>${escapeHtml(plMoney(income))}</strong><small>Income</small></div><div><strong>${escapeHtml(plMoney(expenses))}</strong><small>Expenses</small></div></div></div>`;
  const rows=st?.rows||[],lastSummary=rows.map(r=>r.type).lastIndexOf("summary");
  const statement=rows.length?`<div class="pl-statement">${rows.map((r,i)=>r.type==="section"
    ?`<details class="pl-section" open><summary><span>${escapeHtml(r.title)}</span><strong class="${r.total<0?"neg":""}">${escapeHtml(plMoney(r.total))}</strong></summary>${r.lines.map(l=>`<div class="pl-line"><span>${escapeHtml(l.name)}</span><span class="${l.amount<0?"neg":""}">${escapeHtml(plMoney(l.amount))}</span></div>`).join("")}</details>`
    :`<div class="pl-summary${i===lastSummary?" net":""}"><span>${escapeHtml(r.name)}</span><strong class="${r.amount<0?"neg":""}">${escapeHtml(plMoney(r.amount))}</strong></div>`).join("")}</div>`:"";
  const table=`<div class="table-wrap"><table class="table pl-table"><thead><tr><th>Month</th><th>Income (RM)</th><th>Expenses (RM)</th><th>Profit (RM)</th></tr></thead><tbody>${[...months].reverse().map(m=>`<tr><td>${escapeHtml(m.label)}</td><td>${plCell(m.income)}</td><td>${plCell(m.expenses)}</td><td class="${m.netProfit<0?"neg":""}">${plCell(m.netProfit)}</td></tr>`).join("")}</tbody></table></div>`;
  $("#profit-chart").innerHTML=head+statement+`<details class="pl-section pl-months"${statement?"":" open"}><summary><span>By month</span></summary>${table}</details>`;
}
function setXeroState(text,error=false){const el=$("#xero-state");el.innerHTML=`<i></i>${escapeHtml(text)}`;el.classList.toggle("error",error);}
async function loadXero(){
  if(user.role==="admin"){
    setXeroState("Admin account",true);$("#cash-balance").textContent="—";$("#invoice-total").textContent="—";$("#cash-caption").textContent="Open a client account to view its financial data.";$("#invoice-caption").textContent="This admin account has no client organisation mapping.";$("#profit-chart").innerHTML='<div class="chart-empty">Open a client account to view its Xero financial data.</div>';return;
  }
  try{
    const data=await apiFetch("/api/xero?action=dashboard");cacheSet("xero",data);applyXero(data);
  }catch(error){
    showXeroError(error);
  }
}
function showXeroFigures(connected){$("#xero-figures").hidden=!connected;$("#xero-empty").hidden=connected;$("#xero-state").hidden=!connected;$("#gs-xero").hidden=connected;}
function applyXero(data){
    showXeroFigures(true);setXeroState("Synced from Xero");if(data.organisation)$("#bk-subheading").textContent=`Xero file: ${data.organisation}`;
    const bankRows=data.bankSummaryRows?.length?data.bankSummaryRows:flattenReport(data.bankSummary),cash=cashFromRows(bankRows);
    $("#cash-balance").textContent=cash===null?"—":money(cash);$("#cash-caption").textContent=cash===null?"Balance not available in Xero report":`Xero · ${data.organisation||"Connected organisation"}`;
    $("#invoice-total").textContent=money(data.outstandingInvoices?.total);$("#invoice-caption").textContent=`${Number(data.outstandingInvoices?.count||0)} invoices · ${Number(data.outstandingInvoices?.overdueCount||0)} overdue`;
    renderProfit(data);
}
function showXeroError(error){
    const unmapped=/no xero organisation/i.test(error.message||"");showXeroFigures(!unmapped);
    setXeroState("Xero unavailable",true);$("#cash-balance").textContent="—";$("#invoice-total").textContent="—";$("#invoice-caption").textContent=error.message||"Unable to retrieve Xero data.";$("#cash-caption").textContent="Xero data could not be loaded.";$("#profit-chart").innerHTML=`<div class="chart-empty">${escapeHtml(error.message||"Xero financial data is unavailable.")}</div>`;
}
const TYPES_BY={Bookkeeping:["Bank statement","Sales invoices","Purchase receipts","Other"],Tax:["CP204 acknowledgement","Tax computation","SST-02 return","Other"],Payroll:["Overtime sheet","Staff changes","Payroll records","Other"]};
const MIME={pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",xls:"application/vnd.ms-excel",csv:"text/csv",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",zip:"application/zip"};
const MAX_BYTES=25*1024*1024,PAGE=10,STATUS_COLOR={Received:"",Processed:"",Rejected:"error"};
const docs={q:"",service:"",type:"",status:"",from:"",to:"",sort:"up_desc",page:0,banks:[],again:null};
const fileExt=name=>String(name).toLowerCase().split(".").pop();
const lastDayOfMonth=ym=>{const [y,m]=ym.split("-").map(Number);return ymd(new Date(y,m,0));};
const docNote=d=>d.doc_status==="Rejected"?{t:`Rejected: ${d.reject_reason}${d.reject_note?` – “${d.reject_note}”`:""}`,err:true}:d.replaces_id?{t:"Uploaded again · replaces the rejected file"}:d.bank_nickname?{t:`${d.bank_nickname} ···${d.bank_last4}`}:null;

async function loadBankAccounts(){
  try{state.banks=await apiFetch("/api/finance?action=bank-accounts");}catch(e){state.banks=[];}
  renderUploadForm();
}
function renderUploadForm(){
  const svc=$("#upload-service").value,typSel=$("#upload-type"),cur=typSel.value;
  typSel.innerHTML=TYPES_BY[svc].map(t=>`<option>${escapeHtml(t)}</option>`).join("");
  if(TYPES_BY[svc].includes(cur))typSel.value=cur;
  const bank=typSel.value==="Bank statement";
  $("#upload-bank-wrap").hidden=!bank;
  const b=$("#upload-bank"),sel=b.value;
  b.innerHTML='<option value="">Choose an account</option>'+(state.banks||[]).map(a=>`<option value="${escapeHtml(a.id)}">${escapeHtml(a.nickname)}${a.bank_name?` · ${escapeHtml(a.bank_name)}`:""} ···${escapeHtml(a.last4)}</option>`).join("");
  b.value=sel;
  const blocked=bank&&!b.value;
  $("#browse-label").classList.toggle("disabled",blocked);$("#browse-label").setAttribute("aria-disabled",String(blocked));
  $("#statement-file").disabled=blocked;$("#browse-hint").hidden=!blocked;
}
["#upload-service","#upload-type","#upload-bank"].forEach(s=>$(s).addEventListener("change",renderUploadForm));
$("#upload-service").addEventListener("change",()=>{$("#upload-type").value="";renderUploadForm();});
$("#upload-event").addEventListener("change",applyEventPreset);
// A bookkeeping request already says the service and the month, so those are filled in and locked. The document type stays open: the monthly pack can include invoices and receipts too.
function showUploadingFor(){
  const ev=state.events.find(e=>e.id===$("#upload-event").value);
  $("#uploading-for").hidden=!ev;if(ev)$("#uploading-for strong").textContent=`${eventTitle(ev)} (due ${dayLabel(ev.event_date)})`;
  const fixed=ev?.type==="bookkeeping",month=fixed&&!!ev.period;
  $("#upload-service").disabled=fixed;
  $$("input[name=cover], #upload-date, #upload-month").forEach(el=>el.disabled=month);
  $("#uploading-locked").hidden=!fixed;
}
function applyEventPreset(){
  const ev=state.events.find(e=>e.id===$("#upload-event").value);
  if(ev?.type==="bookkeeping"){
    $("#upload-service").value="Bookkeeping";renderUploadForm();
    if(!$("#upload-type").value||$("#upload-type").value==="Other")$("#upload-type").value="Bank statement";renderUploadForm();
    if(ev.period){document.querySelector('input[name=cover][value=month]').checked=true;$("#upload-month").value=String(ev.period).slice(0,7);}
  }
  showUploadingFor();
}
// A request can be answered once its month has started. Next month's occurrence of a recurring request stays out of the list until then.
const canUploadFor=e=>["bookkeeping","adhoc"].includes(e.type)&&String(e.event_date).slice(0,7)<=ymd(new Date()).slice(0,7);
function renderUploadOptions(){
  const sel=$("#upload-event");if(!sel||isAdmin)return;
  const open=state.events.filter(e=>canUploadFor(e)&&!e.submitted_at&&e.status!=="cancelled").sort((a,b)=>String(a.event_date).localeCompare(String(b.event_date))).filter((e,n,all)=>all.findIndex(x=>(x.series_id||x.id)===(e.series_id||e.id))===n);
  const cur=sel.value;
  sel.innerHTML='<option value="">Not for a specific request</option>'+open.map(e=>`<option value="${escapeHtml(e.id)}">${escapeHtml(eventTitle(e))} (due ${escapeHtml(dayLabel(e.event_date))})</option>`).join("");
  sel.value=open.some(e=>e.id===cur)?cur:"";showUploadingFor();
  $("#upload-event-wrap").hidden=!open.length;
}
function filteredDocs(){
  const q=docs.q.toLowerCase();
  const list=state.statements.filter(d=>(!docs.service||d.service===docs.service)&&(!docs.type||d.doc_type===docs.type)&&(!docs.status||d.doc_status===docs.status)&&(!docs.from||d.doc_date>=docs.from)&&(!docs.to||d.doc_date<=docs.to)&&(!q||String(d.original_filename).toLowerCase().includes(q)));
  const by={up_desc:(a,b)=>b.created_at.localeCompare(a.created_at),up_asc:(a,b)=>a.created_at.localeCompare(b.created_at),doc_desc:(a,b)=>b.doc_date.localeCompare(a.doc_date),name:(a,b)=>String(a.original_filename).localeCompare(String(b.original_filename))}[docs.sort];
  return list.sort(by);
}
function renderDocuments(){
  const typeSel=$("#doc-type"),types=[...new Set(state.statements.map(d=>d.doc_type))].sort(),cur=docs.type;
  typeSel.innerHTML='<option value="">All types</option>'+types.map(t=>`<option>${escapeHtml(t)}</option>`).join("");typeSel.value=types.includes(cur)?cur:"";docs.type=typeSel.value;
  const rejected=state.statements.filter(d=>d.doc_status==="Rejected");
  $("#reupload-card").hidden=!rejected.length;
  $("#reupload-list").innerHTML=rejected.map(d=>`<div class="reupload-item"><div><strong>${escapeHtml(d.original_filename)}</strong><small>${escapeHtml(d.service)} · ${escapeHtml(d.doc_type)} · ${escapeHtml(dayLabel(d.doc_date))} · rejected ${escapeHtml(dayLabel(d.rejected_at))}</small><small>${escapeHtml(d.reject_reason||"")}${d.reject_note?` – “${escapeHtml(d.reject_note)}”`:""}</small><small>Reminder emails until it is uploaded</small></div><button class="btn" data-variant="outline" type="button" data-again="${escapeHtml(d.id)}">Upload again</button></div>`).join("");
  const list=filteredDocs(),pages=Math.max(1,Math.ceil(list.length/PAGE));docs.page=Math.min(docs.page,pages-1);
  const shown=list.slice(docs.page*PAGE,docs.page*PAGE+PAGE),body=$("#document-rows");
  const filtered=docs.q||docs.service||docs.type||docs.status||docs.from||docs.to;
  $("#doc-clear").hidden=!filtered;
  $("#doc-count").textContent=!list.length?"0 results":list.length>PAGE?`${docs.page*PAGE+1}–${docs.page*PAGE+shown.length} of ${list.length}`:`${list.length} shown`;
  body.innerHTML=shown.length?shown.map(d=>{const n=docNote(d);return `<tr><td>${escapeHtml(d.original_filename||"Untitled document")}${n?`<span class="doc-note-line${n.err?" error":""}">${escapeHtml(n.t)}</span>`:""}</td><td>${escapeHtml(d.service)}</td><td>${escapeHtml(dayLabel(d.doc_date))}</td><td>${escapeHtml(formatDate(d.created_at))}</td><td><span class="document-status ${STATUS_COLOR[d.doc_status]??"warning"}">${escapeHtml(d.doc_status)}</span></td><td>${d.doc_status==="Rejected"?`<button class="btn" data-variant="outline" type="button" data-again="${escapeHtml(d.id)}">Upload again</button>`:`<button class="file-action" type="button" data-open-statement="${escapeHtml(d.id)}">Open</button>`}</td></tr>`;}).join(""):`<tr><td colspan="6" class="empty-cell">${state.filesFailed?'<p class="section-error" role="alert">Could not load your files. Refresh the page to try again.</p>':filtered?'<div class="empty-state"><strong>No files match these filters</strong><p>Try another service, type or date.</p><button type="button" class="btn" data-variant="outline" data-clear-filters>Clear filters</button></div>':emptyState({title:"No files yet",text:"Upload bank statements, invoices and receipts here."})}</td></tr>`;
  $("#doc-pager").hidden=pages<2;$("#doc-page").textContent=`Page ${docs.page+1} of ${pages}`;$("#doc-prev").disabled=docs.page===0;$("#doc-next").disabled=docs.page>=pages-1;
  $$("[data-open-statement]").forEach(b=>b.addEventListener("click",()=>openStatement(b.dataset.openStatement,b)));
  $$("[data-again]").forEach(b=>b.addEventListener("click",()=>openAgain(b.dataset.again)));
  $$("[data-clear-filters]").forEach(b=>b.addEventListener("click",()=>$("#doc-clear").click()));
}
[["#doc-q","q"],["#doc-service","service"],["#doc-type","type"],["#doc-status","status"],["#doc-from","from"],["#doc-to","to"],["#doc-sort","sort"]].forEach(([sel,key])=>$(sel).addEventListener("input",e=>{docs[key]=e.target.value;docs.page=0;renderDocuments();}));
$("#doc-clear").addEventListener("click",()=>{Object.assign(docs,{q:"",service:"",type:"",status:"",from:"",to:"",page:0});["#doc-q","#doc-service","#doc-type","#doc-status","#doc-from","#doc-to"].forEach(s=>$(s).value="");renderDocuments();});
$("#doc-prev").addEventListener("click",()=>{docs.page--;renderDocuments();});
$("#doc-next").addEventListener("click",()=>{docs.page++;renderDocuments();});
async function openStatement(id,button){
  const original=button.textContent;button.disabled=true;button.textContent="Opening…";
  // Open the tab synchronously, while the click still counts as a user gesture; fill it in once the file is fetched.
  const win=window.open("","_blank");
  try{if(!win)throw new Error("Pop-up blocked. Allow pop-ups and try again.");win.opener=null;const token=await getJWT();if(!token)throw new Error("Your session has expired. Please sign in again.");const response=await fetch(`/api/client?action=onboarding-file&id=${encodeURIComponent(id)}`,{headers:{Authorization:`Bearer ${token}`}});if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Unable to open this document.");}const url=URL.createObjectURL(await response.blob());win.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),60000);}
  catch(e){if(win&&!win.closed)win.close();alert(e.message);}finally{button.disabled=false;button.textContent=original;}
}
async function uploadFile(file,extra){
  if(!MIME[fileExt(file.name)])throw new Error(`${file.name}: this file type is not allowed.`);
  if(file.size>MAX_BYTES)throw new Error(`${file.name}: files can be up to 25 MB.`);
  const {upload}=await import("https://cdn.jsdelivr.net/npm/@vercel/blob@2.8.0/client/+esm"),token=await getJWT();if(!token)throw new Error("Your session has expired. Please sign in again.");
  const blob=await upload(`bank-statements/${user.id}/${Date.now()}-${file.name}`,file,{access:"private",contentType:MIME[fileExt(file.name)],handleUploadUrl:`${location.origin}/api/upload`,headers:{Authorization:`Bearer ${token}`}});
  const statement=await apiFetch("/api/finance?action=statements",{method:"POST",body:JSON.stringify({originalFilename:file.name,storageUrl:blob.url,storagePath:blob.pathname,fileSize:file.size,...extra})});
  if(statement.doc_type==="Bank statement"&&fileExt(file.name)==="pdf")apiFetch("/api/finance?action=transactions",{method:"POST",body:JSON.stringify({statementId:statement.id})}).catch(e=>console.warn("Parse:",e));
  return statement;
}
$("#statement-file").addEventListener("change",async()=>{
  const files=[...$("#statement-file").files],msg=$("#upload-message");if(!files.length)return;
  const typ=$("#upload-type").value,mode=document.querySelector("input[name=cover]:checked").value,bank=$("#upload-bank").value;
  const docDate=mode==="month"?($("#upload-month").value&&lastDayOfMonth($("#upload-month").value)):$("#upload-date").value;
  const fail=m=>{setMessage(msg,m,true);$("#statement-file").value="";};
  if(typ==="Bank statement"&&!bank)return fail("Choose the bank account first.");
  if(!docDate)return fail(mode==="month"?"Choose the month.":"Choose the document date.");
  const extra={service:$("#upload-service").value,docType:typ,docDate,bankAccountId:typ==="Bank statement"?bank:null,eventId:$("#upload-event").value||null};
  let done=0;
  try{
    for(const file of files){setMessage(msg,`Uploading ${done+1} of ${files.length}…`);await uploadFile(file,extra);done++;extra.eventId=null;}
    setMessage(msg,`${done} file${done===1?"":"s"} uploaded. We'll let you know when ${done===1?"it's":"they're"} processed.`);
  }catch(error){console.error(error);setMessage(msg,error.message||"Upload failed.",true);}
  finally{$("#statement-file").value="";await loadCoreData();}
});
function openAgain(id){
  const d=state.statements.find(x=>x.id===id);if(!d)return;docs.again=d;
  $("#ru-file").textContent=d.original_filename;$("#ru-by").textContent=`Rejected on ${dayLabel(d.rejected_at)}`;
  $("#ru-reason").textContent=d.reject_reason||"";$("#ru-note").textContent=d.reject_note?`“${d.reject_note}”`:"";
  $("#ru-keep").textContent=`The new file keeps the same details: ${d.service} · ${d.doc_type} · ${dayLabel(d.doc_date)}`;
  $("#ru-picked").textContent="";setMessage($("#ru-message"),"");$("#reupload-dialog").showModal();
}
$("#ru-cancel").addEventListener("click",()=>$("#reupload-dialog").close());
$("#ru-input").addEventListener("change",async()=>{
  const file=$("#ru-input").files?.[0],msg=$("#ru-message");if(!file||!docs.again)return;
  $("#ru-picked").textContent=file.name;setMessage(msg,"Uploading…");
  try{await uploadFile(file,{replacesId:docs.again.id});$("#reupload-dialog").close();await loadCoreData();setMessage($("#upload-message"),"Sent. Your bookkeeper will check the new file.");}
  catch(error){console.error(error);setMessage(msg,error.message||"Upload failed.",true);}
  finally{$("#ru-input").value="";}
});

const cachedCore=cacheGet("core");
if(cachedCore){Object.assign(state,cachedCore,{coreLoaded:true});renderCore();}
// An admin only has documents to review when viewing a particular client.
if(isAdmin&&!clientId){
  $$('.nav-item[data-view="reviews"],.nav-item[data-view="transactions"]').forEach(b=>b.hidden=true);
  $$("[data-work-root]").forEach(el=>el.innerHTML='<section class="card"><p class="muted">Open a client from the admin page to see their records, or edit them under Client work.</p></section>');
}else{
  initWork({userId:clientId||user.id,onFilings:filings=>{state.filings=filings;renderCalendar();renderPending();}});
  initReviews({clientId,readOnly:isAdmin,onChange:waiting=>{state.reviews=isAdmin?[]:waiting;renderPending();}});
  if(SHOW_TRANSACTIONS)initQueries({userId:user.id,clientId,readOnly:isAdmin,onChange:open=>{state.openQueries=isAdmin?0:open;renderQueryNotice();renderPending();}});
}
if(location.hash)switchView(location.hash.slice(1));
await Promise.all([loadCoreData(),loadXero()]);
renderUploadForm();
