/* Naïade – application web (GitHub Pages + Supabase). Données, droits et journal : voir supabase/migrations. */
const ROLE={en_attente:"En attente de validation",etab:"Responsable d’établissement",secteur:"Responsable de secteur",admin:"Admin",superviseur:"Superviseur"};
const MOT=["Pollution","Analyse d’eau non conforme","Contamination bactériologique","Ressources humaines","Panne technique","Autre"];
const MOP=["Grand nettoyage","Travaux","Vidange","Maintenance","Autre"];
const PC={"Grand nettoyage":"#1a9a8a","Travaux":"#d9822b","Vidange":"#8e5bd0","Maintenance":"#c2477f","Autre":"#7f8c8d"};
const MN=["janv.","févr.","mars","avr.","mai","juin","juil.","août","sept.","oct.","nov.","déc."],ZL=[3,6,12,24,36];
const $=s=>document.querySelector(s);
const today=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Paris"});   /* AAAA-MM-JJ, heure de Paris (comme la base) */
const fd=x=>new Date(x).toLocaleString("fr-FR",{dateStyle:"short",timeStyle:"short"});
const fdd=x=>new Date(x+"T00:00").toLocaleDateString("fr-FR");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

/* ===== État (cache local des données Supabase) ===== */
let sb=null,ME=null,CH=null,RT=null,bootedFor=null,pollT=null;
let S={pools:[],ev:[],log:[],users:[],mgr:[],me:null},HOL=[];
const prevMonth=()=>{const t=new Date();return new Date(t.getFullYear(),t.getMonth()-1,1)};
let tab="sup",F="all",pend=null,pstart=prevMonth(),pspan=12;
const SY={on:false,n:0,defer:false,down:false};
const me=()=>ME;
const canD=()=>["etab","admin"].includes(ME.role),canP=()=>["secteur","admin"].includes(ME.role);
const vis=()=>ME.role=="etab"?S.pools.filter(p=>ME.pools.includes(p.id)):S.pools;
const bas=id=>{for(const p of S.pools)for(const b of p.basins)if(b.id==id)return{p,b}};
function st(b){const t=Date.now();let e=S.ev.find(e=>e.bid==b.id&&e.kind=="u"&&!e.end);if(e)return{k:"ko",l:"Fermé – "+e.motif,e};
e=S.ev.find(e=>e.bid==b.id&&e.kind=="p"&&t>=new Date(e.start+"T00:00")&&t<=new Date(e.end+"T23:59:59"));if(e)return{k:"pl",l:"Fermé (planifié) – "+e.motif,e};
return b.declared==today()?{k:"ok",l:"Ouvert"}:{k:"na",l:"Ouverture non déclarée"}}
const tag=s=>`<span class="tag t-${s.k}">${s.l}</span>`;
function toast(m){const d=document.createElement("div");d.textContent=m;$("#toast").appendChild(d);setTimeout(()=>d.remove(),5000)}
function go(t){tab=t;pend=null;render()}

/* ===== Actions : toutes passent par des fonctions SQL qui contrôlent les droits ===== */
async function act(fn,args){const{error}=await sb.rpc(fn,args);if(error){toast("⚠️ "+error.message);await reload();return false}await reload();return true}
const declareOpen=id=>act("declare_open",{p_basin_ids:[id]});
const declareAll=pid=>act("declare_open",{p_basin_ids:S.pools.find(p=>p.id==pid).basins.filter(b=>st(b).k=="na").map(b=>b.id)});
const closeB=async(bid,motif)=>{pend=null;if(st(bas(bid).b).k=="ko")return render();await act("close_unplanned",{p_basin_ids:[bid],p_reason:motif,p_note:""})};
const closeP=async(pid,motif)=>{pend=null;await act("close_unplanned",{p_basin_ids:S.pools.find(p=>p.id==pid).basins.filter(b=>st(b).k!="ko").map(b=>b.id),p_reason:motif,p_note:""})};
const reopen=eid=>act("reopen_closures",{p_closure_ids:[eid]});
const reopenAll=pid=>act("reopen_closures",{p_closure_ids:S.ev.filter(e=>e.pid==pid&&e.kind=="u"&&!e.end).map(e=>e.id)});
async function addPlan(){const pid=$("#pp").value,bid=$("#pb").value,s=$("#ps").value,e=$("#pe").value,motif=$("#pm").value,note=$("#pn").value.trim();
if(!s||!e||e<s)return toast("Dates invalides.");const p=S.pools.find(p=>p.id==pid);
const ids=(bid=="all"?p.basins:p.basins.filter(b=>b.id==bid)).map(b=>b.id);
if(await act("plan_closure",{p_basin_ids:ids,p_reason:motif,p_note:note,p_start:s,p_end:e})){$("#pn").value="";toast("Fermeture planifiée enregistrée")}}
const delPlan=ids=>act("delete_planned",{p_closure_ids:ids});
async function setRole(id,role){const{error}=await sb.from("profiles").update({role}).eq("id",id);if(error)toast("⚠️ "+error.message);await reload()}
async function togglePool(uid,pid,on){const q=on?sb.from("pool_managers").insert({user_id:uid,pool_id:pid}):sb.from("pool_managers").delete().eq("user_id",uid).eq("pool_id",pid);
const{error}=await q;if(error)toast("⚠️ "+error.message);await reload()}

/* ===== Administration des piscines et bassins (admin) ===== */
async function dbw(q){const{error}=await q;if(error)toast("⚠️ "+(/duplicate|unique/i.test(error.message)?"Ce nom existe déjà.":error.message));else toast("Enregistré");await reload()}
const updPool=(id,f,v)=>{v=v.trim();if(f=="name"&&!v)return toast("Le nom ne peut pas être vide.");dbw(sb.from("pools").update({[f]:f=="sort"?+v||0:v}).eq("id",id))};
const updBasin=(id,f,v)=>{v=typeof v=="string"?v.trim():v;if(f=="name"&&!v)return toast("Le nom ne peut pas être vide.");dbw(sb.from("basins").update({[f]:f=="sort"?+v||0:v}).eq("id",id))};
function delBasin(id,name){if(confirm(`Supprimer définitivement le bassin « ${name} » ?\n\nSes fermetures, ouvertures et planifications seront aussi supprimées (statistiques comprises). Cette action est irréversible.`))dbw(sb.from("basins").delete().eq("id",id))}
function addPool(){const n=$("#np").value.trim(),c=$("#nc").value.trim();if(!n)return toast("Indiquez un nom.");
dbw(sb.from("pools").insert({name:n,city:c,sort:Math.max(0,...S.all.map(p=>p.sort))+1}))}
function addBasin(pid){const i=$("#nb-"+pid),n=i.value.trim();if(!n)return toast("Indiquez un nom de bassin.");
const p=S.all.find(p=>p.id==pid);dbw(sb.from("basins").insert({pool_id:pid,name:n,sort:Math.max(0,...p.basins.map(b=>b.sort))+1}))}

/* ===== Chargement des données ===== */
async function loadMe(){const{data:{session}}=await sb.auth.getSession();if(!session)return false;
const{data:p,error}=await sb.from("profiles").select("id,email,full_name,role").eq("id",session.user.id).maybeSingle();
if(error||!p){authView("error","Profil introuvable. Contactez un administrateur."+(error?" ("+error.message+")":""));return false}
const old=ME&&ME.role;ME={id:p.id,email:p.email,name:p.full_name||p.email,role:p.role,pools:[]};S.me=p.id;
if(p.role=="en_attente"){authView("pending");return false}
if(p.role=="etab"){const{data}=await sb.from("pool_managers").select("pool_id").eq("user_id",p.id);ME.pools=(data||[]).map(x=>x.pool_id)}
return true}
async function reload(){if(!sb||!ME)return;
if(!(await loadMe()))return teardown(true);
const t=today(),since=new Date(Date.now()-400*864e5).toISOString();
const q=[sb.from("pools").select("id,name,city,sort,basins(id,name,sort,active)").eq("active",true).order("sort"),
sb.from("openings").select("basin_id").eq("day",t),
sb.from("closures").select("id,basin_id,reason,note,start_date,end_date").eq("kind","planifiee"),
sb.from("closures").select("id,basin_id,reason,note,start_at,end_at").eq("kind","non_prevue").or(`end_at.is.null,end_at.gte.${since}`),
sb.from("activity_log").select("id,at,actor_name,message").order("at",{ascending:false}).limit(40),
sb.from("holidays").select("label,start_date,resume_date").eq("zone","C").order("start_date")];
if(ME.role=="admin")q.push(sb.from("pools").select("id,name,city,sort,active,basins(id,name,sort,active)").order("sort"),sb.from("profiles").select("id,email,full_name,role,created_at").order("created_at"),sb.from("pool_managers").select("user_id,pool_id"));
const r=await Promise.all(q),bad=r.find(x=>x.error);
if(bad){toast("⚠️ Chargement impossible : "+bad.error.message);return}
const[pl,op,pc,uc,lg,ho,ap,us,mg]=r,opened=new Set((op.data||[]).map(x=>x.basin_id)),pidOf={};
S.pools=(pl.data||[]).map(p=>({id:p.id,name:p.name,city:p.city||"",basins:(p.basins||[]).filter(b=>b.active).sort((a,b)=>a.sort-b.sort).map(b=>{pidOf[b.id]=p.id;return{id:b.id,name:b.name,declared:opened.has(b.id)?t:null}})}));
S.ev=[...(pc.data||[]).filter(c=>pidOf[c.basin_id]).map(c=>({id:c.id,pid:pidOf[c.basin_id],bid:c.basin_id,kind:"p",motif:c.reason,note:c.note,start:c.start_date,end:c.end_date})),
...(uc.data||[]).filter(c=>pidOf[c.basin_id]).map(c=>({id:c.id,pid:pidOf[c.basin_id],bid:c.basin_id,kind:"u",motif:c.reason,note:c.note,start:c.start_at,end:c.end_at}))];
S.log=(lg.data||[]).map(l=>({t:l.at,who:l.actor_name,msg:l.message}));
HOL=(ho.data||[]).map(h=>[h.label,h.start_date,h.resume_date]);
if(us){S.users=us.data||[];S.mgr=mg.data||[];S.all=(ap.data||[]).map(p=>({...p,basins:(p.basins||[]).sort((a,b)=>a.sort-b.sort)}))}
softRender()}

/* ===== Temps réel (Supabase Realtime) ===== */
function badge(){const b=$("#sync");if(!b)return;b.className="sync"+(SY.on?" on":"");
b.textContent=SY.on?`● En direct${SY.n>1?" · "+SY.n+" connectés":""}`:"○ Hors ligne";
b.title=SY.on?"Les modifications des autres utilisateurs apparaissent en direct.":"Connexion temps réel interrompue : reconnexion en cours."}
/* ===== Bandeaux d'alerte (événements des autres utilisateurs, page ouverte) ===== */
function banner(cls,title,msg,at,sticky){const box=$("#alerts"),d=document.createElement("div");d.className="bn "+cls;
d.innerHTML=`<div class="bi"><b>${esc(title)}</b><span>${esc(msg)}</span><small>${esc(at)}</small></div><button class="bx" aria-label="Fermer" title="Fermer">×</button>`;
d.querySelector(".bx").onclick=()=>d.remove();
box.prepend(d);while(box.children.length>5)box.lastChild.remove();if(!sticky)setTimeout(()=>d.remove(),12000)}
function onLog(l){if(!ME||!l||l.actor_id===ME.id)return;
if(ME.role=="etab"&&!ME.pools.includes(l.pool_id))return;
const h=new Date(l.at).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Paris"})+" · "+l.actor_name;
if(l.kind=="close")banner("bn-ko","⚠️ Fermeture non prévue",l.message.replace(/^Fermeture non prévue( \(piscine entière\))? : /,"")+(/piscine entière/.test(l.message)?" (piscine entière)":""),h,true);
else if(l.kind=="reopen")banner("bn-ok","✅ Réouverture",l.message.replace(/^Réouverture( \(tous bassins\))? : /,""),h,false);
else if(l.kind=="plan")toast("📅 "+l.message)}
function subscribe(){if(CH)return;CH=sb.channel("naiade",{config:{presence:{key:ME.id+"-"+Math.random().toString(36).slice(2,6)}}});
const kick=()=>{clearTimeout(RT);RT=setTimeout(reload,250)};
["closures","openings","pools","basins","profiles","pool_managers"].forEach(t=>CH.on("postgres_changes",{event:"*",schema:"public",table:t},kick));
CH.on("postgres_changes",{event:"INSERT",schema:"public",table:"activity_log"},p=>{onLog(p.new);kick()});
CH.on("presence",{event:"sync"},()=>{SY.n=Object.keys(CH.presenceState()).length;badge()});
CH.subscribe(async s=>{const was=SY.on;SY.on=s==="SUBSCRIBED";if(!SY.on)SY.down=true;badge();
if(SY.on){await CH.track({u:ME.name});if(SY.down&&!was){SY.down=false;reload()}}})}
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&ME&&sb)reload()});
function teardown(keepSession){clearTimeout(RT);if(CH){sb.removeChannel(CH);CH=null}SY.on=false;SY.n=0;if(!keepSession){ME=null;bootedFor=null}}

/* ===== Rendu ===== */
function softRender(){const a=document.activeElement;if(a&&a.closest&&a.closest("#v")&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))SY.defer=true;else render()}
document.addEventListener("focusout",()=>{if(SY.defer&&ME){SY.defer=false;setTimeout(render,50)}});
function fillB(){const p=S.pools.find(p=>p.id==$("#pp").value)||S.pools[0];$("#pb").innerHTML='<option value="all">Tous les bassins</option>'+p.basins.map(b=>`<option value="${b.id}">${b.name}</option>`).join("")}
function preHol(i){if(i==="")return;const h=HOL[i];$("#ps").value=h[1];$("#pe").value=new Date(new Date(h[2]+"T00:00:00Z")-864e5).toISOString().slice(0,10)}
function zoom(d){pspan=ZL[Math.min(4,Math.max(0,ZL.indexOf(pspan)+d))];const t=new Date(),e=new Date(pstart.getFullYear(),pstart.getMonth()+pspan,1);if(t<pstart||t>=e)pstart=prevMonth();render()}
function shift(k){pstart=new Date(pstart.getFullYear(),pstart.getMonth()+k,1);render()}
function goNow(){pstart=prevMonth();render()}
function goYear(){pstart=new Date(new Date().getFullYear(),0,1);render()}
const opts=a=>a.map(x=>`<option>${x}</option>`).join("");
const chip=b=>{const s=st(b);return`<span class="ch t-${s.k}" title="${s.l}${s.e?" · depuis le "+fd(s.e.start):""}">${b.name}</span>`};

function vSup(){const Q=vis(),c={ok:0,ko:0,pl:0,na:0};Q.forEach(p=>p.basins.forEach(b=>c[st(b).k]++));
const tot=c.ok+c.ko+c.pl+c.na,fl=[["all","Tous les bassins",tot,""],["ko","Fermés non prévus",c.ko,"ko"],["pl","Fermés planifiés",c.pl,"pl"],["na","Non déclarés",c.na,"na"],["ok","Ouverts",c.ok,"ok"]];
const kp=fl.map(([k,l,n,cl])=>`<button class="kp ${F==k?"on":""}" onclick="F='${k}';render()"><b class="${cl?"c-"+cl:""}">${n}</b>${l}</button>`).join("");
const al=S.ev.filter(e=>e.kind=="u"&&!e.end&&Q.some(p=>p.id==e.pid)).map(e=>{const x=bas(e.bid);return`<div>🔴 <b>${x.p.name}</b> / ${x.b.name} — ${e.motif}${e.note?" ("+e.note+")":""} <span class="mu">depuis le ${fd(e.start)}</span></div>`}).join("");
const wk=p=>{const k=p.basins.map(b=>st(b).k);return["ko","pl","na"].find(x=>k.includes(x))||"ok"};
const L=Q.filter(p=>F=="all"||p.basins.some(b=>st(b).k==F)),h=Math.ceil(L.length/2);
const tbl=a=>`<div class="card sc" style="padding:4px 10px"><table>${a.map(p=>`<tr><td class="nm" title="${p.city}"><span class="dot d-${wk(p)}"></span><b>${p.name}</b></td><td>${p.basins.map(chip).join("")}</td></tr>`).join("")}</table></div>`;
return`<div class="kps">${kp}</div>${al?`<div class="al"><b>Fermetures non prévues en cours</b>${al}</div>`:""}${L.length?`<div class="two">${tbl(L.slice(0,h))}${L.length>1?tbl(L.slice(h)):""}</div>`:'<p class="mu">Aucun établissement pour ce filtre.</p>'}`}
function vDecl(){const Q=vis();if(!Q.length)return"<p>Aucun établissement rattaché.</p>";
const pick=fn=>`<div class="mp"><b>Motif de la fermeture</b><div class="mpg">${MOT.map(m=>`<button class="btn ko" onclick="${fn(m)}">${m}</button>`).join("")}</div><button class="btn sm" onclick="pend=null;render()">Annuler</button></div>`;
const info=(b,s)=>s.k=="ko"?`⛔ Fermé · ${esc(s.e.motif)} <span class="mu">depuis ${fd(s.e.start)}</span>`:s.k=="pl"?`📅 Fermé (planifié) · ${esc(s.e.motif)} <span class="mu">jusqu’au ${fdd(s.e.end)}</span>`:s.k=="ok"?"✅ Ouvert aujourd’hui":"❔ Ouverture non déclarée";
const card=p=>{const ks=p.basins.map(b=>st(b).k),any=ks.includes("ko"),pp=pend=="p:"+p.id,n=ks.filter(k=>k=="ok").length;
return`<div class="card dp"><div class="dph"><div class="dpt"><h2>${esc(p.name)}</h2><span class="mu">${n} / ${p.basins.length} bassin${p.basins.length>1?"s":""} ouvert${n>1?"s":""}</span></div>
<div class="dpa"><button class="btn ok" onclick="declareAll('${p.id}')">Tout ouvert</button>${any?`<button class="btn okl" onclick="reopenAll('${p.id}')">Tout rouvrir</button>`:""}<button class="btn cl" onclick="pend=${pp?"null":`'p:${p.id}'`};render()">Fermer la piscine</button></div></div>${pp?pick(m=>`closeP('${p.id}','${m}')`):""}
${p.basins.map(b=>{const s=st(b),pb=pend=="b:"+b.id;return`<div class="db k-${s.k}"><div class="dbi"><b>${esc(b.name)}</b><span class="dbs">${info(b,s)}</span></div><div class="dba">${s.k=="ko"?`<button class="btn okl" onclick="reopen('${s.e.id}')">Rouvrir</button>`:`${s.k=="na"?`<button class="btn ok" onclick="declareOpen('${b.id}')">Ouvert</button>`:""}<button class="btn cl" onclick="pend=${pb?"null":`'b:${b.id}'`};render()">Fermer</button>`}</div></div>${pb?pick(m=>`closeB('${b.id}','${m}')`):""}`}).join("")}</div>`};
return`<div class="two dc ${Q.length==2?"n2":Q.length>2?"nm":""}">${Q.map(card).join("")}</div>`}
function vPlan(){const ro=!canP(),ws=pstart,we=new Date(ws.getFullYear(),ws.getMonth()+pspan,1),T=we-ws;
const pcd=d=>(d-ws)/T*100,pc=s=>pcd(new Date(s+"T00:00"));
const seg=(a,b,cls,t,tx="",sty="")=>{const l=Math.max(0,a),r=Math.min(100,b);return r>l?`<div class="${cls}" style="left:${l}%;width:${r-l}%;${sty}" title="${t}">${tx}</div>`:""};
const td=pc(today()),bands=HOL.map(h=>seg(pc(h[1]),pc(h[2]),"hol",`${h[0]} (zone C) : ${fdd(h[1])} → reprise le ${fdd(h[2])}`)).join("")+(td>=0&&td<=100?`<div class="td" style="left:${td}%" title="Aujourd’hui"></div>`:"");
let yh="",mh="";for(let y=ws.getFullYear();y<=we.getFullYear();y++){const a=pcd(new Date(y,0,1)),b=pcd(new Date(y+1,0,1));yh+=seg(a,b,"yr",y,Math.min(100,b)-Math.max(0,a)>5?y:"")}
for(let i=0;i<pspan;i++){const a=new Date(ws.getFullYear(),ws.getMonth()+i,1),b=new Date(ws.getFullYear(),ws.getMonth()+i+1,1);mh+=`<div class="mo" style="left:${pcd(a)}%;width:${pcd(b)-pcd(a)}%">${pspan<=12?MN[a.getMonth()]:"JFMAMJJASOND"[a.getMonth()]}</div>`}
const G={};S.ev.filter(e=>e.kind=="p").forEach(e=>{const k=[e.pid,e.start,e.end,e.motif].join("|");(G[k]=G[k]||[]).push(e)});const gl=Object.values(G).sort((a,b)=>a[0].start<b[0].start?-1:1);
const bbars=b=>S.ev.filter(e=>e.kind=="p"&&e.bid==b.id).sort((x,y)=>x.start<y.start?-1:1).map(e=>seg(pc(e.start),pcd(new Date(new Date(e.end+"T00:00").getTime()+864e5)),"bp",`${esc(b.name)} — ${e.motif} : ${fdd(e.start)} → ${fdd(e.end)}${e.note?" ("+esc(e.note)+")":""}`,"",`background:${PC[e.motif]||PC.Autre}`)).join("");
const lo=ws.toLocaleDateString("fr-FR",{month:"long",year:"numeric"}),hi=new Date(we-864e5).toLocaleDateString("fr-FR",{month:"long",year:"numeric"});
const form=ro?"":`<div class="card fm"><h2>Planifier une fermeture</h2><div class="f"><label>Piscine<select id="pp" onchange="fillB()">${S.pools.map(p=>`<option value="${p.id}">${p.name}</option>`).join("")}</select></label><label>Bassin<select id="pb"></select></label><label>Pré-remplir : vacances zone C<select onchange="preHol(this.value)"><option value="">—</option>${HOL.map((h,i)=>h[2]>=today()?`<option value="${i}">${h[0]} ${h[1].slice(0,4)==h[2].slice(0,4)?h[1].slice(0,4):h[1].slice(0,4)+"-"+h[2].slice(0,4)}</option>`:"").join("")}</select></label><label>Du<input type="date" id="ps"></label><label>Au<input type="date" id="pe"></label><label>Motif<select id="pm">${opts(MOP)}</select></label><label>Précision<input id="pn"></label><button class="btn pri" onclick="addPlan()">Ajouter</button></div></div>`;
return form+`<div class="card"><div class="row" style="border:0;padding-top:0"><h2 class="n" style="margin:0">Planning <span class="mu">· ${lo} → ${hi}</span></h2><button class="btn sm" onclick="goYear()">Année en cours</button><button class="btn sm" onclick="goNow()">Mois en cours</button><button class="btn sm" title="6 mois en arrière" onclick="shift(-6)">«</button><button class="btn sm" title="1 mois en arrière" onclick="shift(-1)">←</button><button class="btn sm" title="1 mois en avant" onclick="shift(1)">→</button><button class="btn sm" title="6 mois en avant" onclick="shift(6)">»</button><span class="mu">Zoom ${pspan} mois</span><button class="btn sm" title="Afficher moins de mois" onclick="zoom(-1)" ${pspan==ZL[0]?"disabled":""}>＋</button><button class="btn sm" title="Afficher plus de mois" onclick="zoom(1)" ${pspan==ZL[4]?"disabled":""}>－</button></div>
<div class="sc"><div class="gt"><div class="gr"><div class="gl"></div><div class="tr hd">${yh}</div></div><div class="gr"><div class="gl"></div><div class="tr hd">${mh}</div></div>
${vis().map(p=>`<div class="gr ph"><div class="gl" title="${esc(p.name)}">${esc(p.name)}</div><div class="tr ln">${bands}</div></div>`+p.basins.map(b=>`<div class="gr pb"><div class="gl" title="${esc(b.name)}">${esc(b.name)}</div><div class="tr ln">${bands}${bbars(b)}</div></div>`).join("")).join("")}</div></div>
<div class="lg">${MOP.map(m=>`<span><i style="background:${PC[m]}"></i>${m}</span>`).join("")}<span><i style="background:var(--ac);opacity:.3"></i>Vacances scolaires zone C</span><span><i style="background:var(--ko);width:3px"></i>Aujourd’hui</span></div>
<p class="mu" style="margin:6px 0 0">Vacances zone C publiées officiellement jusqu’à l’été 2028 ; au-delà, à compléter à la parution des arrêtés (fin de l’été 2028 indicative).</p></div>
<div class="card"><h2>Fermetures planifiées (${gl.length})</h2><div class="ls">${gl.map(g=>{const e=g[0],p=S.pools.find(p=>p.id==e.pid);return`<div class="row"><span class="n"><i class="sw" style="background:${PC[e.motif]||PC.Autre}"></i><b>${p.name}</b> · ${g.length>=p.basins.length?"tous bassins":g.map(x=>bas(x.bid).b.name).join(", ")}<br><span class="mu">${fdd(e.start)} → ${fdd(e.end)} · ${e.motif}${e.note?" · "+e.note:""}</span></span>${ro?"":`<button class="btn sm ko" onclick="delPlan(${JSON.stringify(g.map(x=>x.id)).replace(/"/g,"'")})">Supprimer</button>`}</div>`}).join("")||"<p class='mu'>Aucune.</p>"}</div></div>`}
let DP="all";
function vDash(){const Q=vis();if(DP!="all"&&!Q.some(p=>p.id==DP))DP="all";const one=DP!="all"?Q.find(p=>p.id==DP):Q.length==1?Q[0]:null,ids=new Set((DP=="all"?Q:[one]).map(p=>p.id));
const sel=Q.length>1?`<div class="card"><label class="row" style="border:0;padding:0;gap:8px;flex-wrap:wrap"><b>Piscine</b><select onchange="DP=this.value;render()"><option value="all">${ME.role=="etab"?"Toutes mes piscines":"Toutes les piscines"}</option>${Q.map(p=>`<option value="${p.id}" ${p.id==DP?"selected":""}>${esc(p.name)}</option>`).join("")}</select></label></div>`:"";
const t0=Date.now()-30*864e5,E=S.ev.filter(e=>e.kind=="u"&&ids.has(e.pid)&&new Date(e.end||Date.now())>=t0);
const dur=e=>(new Date(e.end||Date.now())-new Date(e.start))/36e5,tot=E.reduce((a,e)=>a+dur(e),0);
const grp=f=>{const m={};E.forEach(e=>{const k=f(e);m[k]=m[k]||{n:0,h:0};m[k].n++;m[k].h+=dur(e)});return Object.entries(m).sort((a,b)=>b[1].h-a[1].h)};
const bars=a=>{const mx=Math.max(1,...a.map(x=>x[1].h));return a.slice(0,8).map(([k,v])=>`<div class="bar"><span>${k}</span><i style="width:${Math.max(2,v.h/mx*50)}%"></i><span class="mu">${v.n} × · ${v.h.toFixed(1)} h</span></div>`).join("")||"<p class='mu'>Aucune donnée.</p>"};
return sel+`<div class="grid"><div class="kpi"><small>Fermetures non prévues (30 j)</small><b>${E.length}</b></div><div class="kpi"><small>Heures de fermeture</small><b>${tot.toFixed(0)} h</b></div><div class="kpi"><small>Durée moyenne</small><b>${E.length?(tot/E.length).toFixed(1):0} h</b></div><div class="kpi"><small>En cours</small><b>${E.filter(e=>!e.end).length}</b></div></div><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(380px,1fr))"><div class="card"><h2>Par motif</h2>${bars(grp(e=>e.motif))}</div><div class="card"><h2>${one?"Par bassin":"Par établissement (top 8)"}</h2>${bars(grp(e=>one?bas(e.bid).b.name:S.pools.find(p=>p.id==e.pid).name))}</div></div>`}
function vLog(){return`<div class="card"><h2>Journal horodaté des fermetures non prévues</h2><div class="ls">${S.ev.filter(e=>e.kind=="u").sort((a,b)=>a.start<b.start?1:-1).map(e=>{const x=bas(e.bid);return`<div class="row"><span class="n"><b>${x.p.name} / ${x.b.name}</b> · ${e.motif}${e.note?" · "+e.note:""}<br><span class="mu">Début ${fd(e.start)} · ${e.end?"fin "+fd(e.end):"en cours"}</span></span>${tag({k:e.end?"na":"ko",l:e.end?"Clos":"En cours"})}</div>`}).join("")}</div></div><div class="card"><h2>Historique des actions</h2><div class="ls">${S.log.slice(0,40).map(l=>`<div class="row"><span class="mu" style="width:115px">${fd(l.t)}</span><span class="n">${l.who} — ${l.msg}</span></div>`).join("")}</div></div>`}

function vUsers(){const U=[...S.users].sort((a,b)=>(a.role=="en_attente"?0:1)-(b.role=="en_attente"?0:1)||a.created_at.localeCompare(b.created_at));
const opts=cur=>Object.entries(ROLE).map(([k,l])=>`<option value="${k}" ${k==cur?"selected":""}>${l}</option>`).join("");
const np=S.users.filter(u=>u.role=="en_attente").length;
return`<div class="card"><h2>Utilisateurs${np?` <span class="tag t-ko">${np} en attente</span>`:""}</h2><p class="mu" style="margin:0 0 6px">Validez les nouveaux comptes en leur attribuant un rôle. Un responsable d’établissement ne voit et ne déclare que sur les piscines qui lui sont rattachées.</p></div>
<div class="two">${U.map(u=>{const mine=new Set(S.mgr.filter(m=>m.user_id==u.id).map(m=>m.pool_id)),self=u.id==ME.id;
return`<div class="card"><div class="row" style="border:0;padding-top:0"><span class="n"><b>${esc(u.full_name||u.email)}</b>${self?" (vous)":""}<br><span class="mu">${esc(u.email)}</span></span><select onchange="setRole('${u.id}',this.value)" ${self?"disabled":""}>${opts(u.role)}</select></div>
${u.role=="etab"?`<div class="pks">${S.pools.map(p=>`<label class="pk"><input type="checkbox" ${mine.has(p.id)?"checked":""} onchange="togglePool('${u.id}','${p.id}',this.checked)">${esc(p.name)}</label>`).join("")}</div>`:""}</div>`}).join("")}</div>`}
let atab="users";
function vAdmin(){const np=S.users.filter(u=>u.role=="en_attente").length;
const sub=[["users","Utilisateurs"+(np?` (${np})`:"")],["pools","Piscines"]].map(([k,l])=>`<button class="btn ${atab==k?"pri":""}" onclick="atab='${k}';render()">${l}</button>`).join(" ");
return`<div class="row" style="border:0;gap:8px;padding:0 0 10px">${sub}</div>`+(atab=="pools"?vPools():vUsers())}
function vPools(){const inp=(v,cb,w)=>`<input value="${esc(v)}" style="${w}" onchange="${cb}">`;
return`<div class="card"><h2>Piscines et bassins</h2><p class="mu" style="margin:0">Modifiez les noms directement dans les champs (enregistrement automatique en quittant le champ). Les noms servent aussi dans l’historique. Une piscine peut être <b>archivée</b> (historique conservé). Un bassin peut être supprimé avec ✕ : <b>suppression définitive</b>, historique du bassin compris.</p></div>
<div class="card fm"><h2>Ajouter une piscine</h2><div class="row" style="border:0;gap:8px;flex-wrap:wrap"><input id="np" placeholder="Nom de la piscine"><input id="nc" placeholder="Commune"><button class="btn pri" onclick="addPool()">Ajouter</button></div></div>
<div class="two">${S.all.map(p=>`<div class="card"${p.active?"":' style="opacity:.6"'}>
<div class="row pe" style="border:0;padding-top:0;gap:6px;flex-wrap:wrap">${inp(p.name,`updPool('${p.id}','name',this.value)`,"flex:1 1 160px;font-weight:600")}${inp(p.city||"",`updPool('${p.id}','city',this.value)`,"flex:1 1 110px")}<label class="mu" title="Ordre d’affichage">N°<input type="number" value="${p.sort}" style="width:56px" onchange="updPool('${p.id}','sort',this.value)"></label>
<button class="btn sm" onclick="updPool('${p.id}','active',${!p.active})">${p.active?"Archiver":"Réactiver"}</button></div>
${p.basins.map(b=>`<div class="row" style="gap:6px;flex-wrap:wrap${b.active?"":";opacity:.6"}">${inp(b.name,`updBasin('${b.id}','name',this.value)`,"flex:1 1 140px")}<input type="number" value="${b.sort}" title="Ordre" style="width:56px" onchange="updBasin('${b.id}','sort',this.value)">${b.active?"":`<button class="btn sm" onclick="updBasin('${b.id}','active',true)">Réactiver</button>`}<button class="btn sm" title="Supprimer le bassin" aria-label="Supprimer le bassin" style="color:#c0392b" onclick="delBasin('${b.id}',this.dataset.n)" data-n="${esc(b.name)}">✕</button></div>`).join("")}
<div class="row" style="gap:6px;border:0"><input id="nb-${p.id}" placeholder="Nouveau bassin" style="flex:1"><button class="btn sm" onclick="addBasin('${p.id}')">+ Bassin</button></div></div>`).join("")}</div>`}
function render(){if(!ME)return;$("#me").textContent=`${ME.name} – ${ROLE[ME.role]}`;
const keep=tab=="plan"?["pp","pb","ps","pe","pm","pn"].map(i=>{const e=document.getElementById(i);return e?[i,e.value]:null}).filter(Boolean):[];
const T=ME.role=="etab"?[]:[["sup","Supervision","📋","Supervision"]];if(canD())T.push(["decl","Déclarer","✏️","Déclarer"]);T.push(["plan","Planning","📅","Planning"],["dash","Tableau de bord","📈","Tableau"],["log","Journal","🕑","Journal"]);
if(ME.role=="admin"){const np=S.users.filter(u=>u.role=="en_attente").length;T.push(["admin","Administration"+(np?` (${np})`:""),"👤","Admin"+(np?` (${np})`:"")])}
if(!T.find(t=>t[0]==tab))tab=T[0][0];$("#nav").innerHTML=T.map(([k,l,ic,sh])=>`<button class="${k==tab?"on":""}" onclick="go('${k}')"><i class="ic">${ic}</i><span class="t1">${l}</span><span class="t2">${sh}</span></button>`).join("");
$("#v").className="t-"+tab;$("#v").innerHTML={sup:vSup,decl:vDecl,plan:vPlan,dash:vDash,log:vLog,admin:vAdmin}[tab]();
if(tab=="plan"&&canP()){fillB();keep.forEach(([i,v])=>{const e=document.getElementById(i);if(e){e.value=v;if(i=="pp")fillB()}})}}

/* ===== Connexion / inscription ===== */
function authView(mode,msg){document.body.dataset.s=mode=="app"?"app":"auth";clearInterval(pollT);if(mode=="app")return;
const box=$("#auth"),logo='<img src="logo.png" class="alogo" alt="">',m=msg?`<p class="amsg">${msg}</p>`:"";
if(mode=="setup")return box.innerHTML=`<div class="card authcard">${logo}<h2>Configuration requise</h2><p>Renseignez <code>SUPABASE_URL</code> et <code>SUPABASE_ANON_KEY</code> dans <code>config.js</code> (voir le README), puis rechargez la page.</p>${m}</div>`;
if(mode=="error")return box.innerHTML=`<div class="card authcard">${logo}<h2>Naïade</h2>${m}<button class="btn" onclick="signOut()">Se déconnecter</button></div>`;
if(mode=="pending"){pollT=setInterval(recheck,15000);return box.innerHTML=`<div class="card authcard">${logo}<h2>Compte en attente</h2><p>Votre compte <b>${esc(ME.email)}</b> est créé. Un administrateur doit valider votre accès et vous attribuer un rôle. Cette page se met à jour toute seule.</p><button class="btn pri" onclick="recheck()">Vérifier maintenant</button> <button class="btn" onclick="signOut()">Se déconnecter</button></div>`}
const T={in:["Connexion","Se connecter"],up:["Créer un compte","Créer mon compte"],forgot:["Mot de passe oublié","Envoyer le lien"],recover:["Nouveau mot de passe","Enregistrer"]}[mode];
box.innerHTML=`<form class="card authcard" onsubmit="return doAuth(event,'${mode}')">${logo}<h2>${T[0]}</h2><p class="mu" style="margin-top:0">Suivi de l’ouverture des piscines</p>
${mode=="up"?'<label>Nom complet<input name="name" autocomplete="name" required></label>':""}
${mode!="recover"?'<label>E-mail<input name="email" type="email" autocomplete="email" required></label>':""}
${mode!="forgot"?`<label>${mode=="recover"?"Nouveau mot de passe":"Mot de passe"}<input name="pw" type="password" minlength="8" autocomplete="${mode=="in"?"current-password":"new-password"}" required></label>`:""}
<button class="btn pri" type="submit">${T[1]}</button>${m}
<div class="alinks">${mode=="in"?'<a href="#" onclick="authView(\'up\');return false">Créer un compte</a><a href="#" onclick="authView(\'forgot\');return false">Mot de passe oublié</a>':'<a href="#" onclick="authView(\'in\');return false">← Retour à la connexion</a>'}</div></form>`}
async function doAuth(ev,mode){ev.preventDefault();const f=new FormData(ev.target),email=(f.get("email")||"").trim(),pw=f.get("pw"),btn=ev.target.querySelector("button[type=submit]");btn.disabled=true;
const back=(m)=>{btn.disabled=false;authView(mode,m)};
try{
if(mode=="in"){const{error}=await sb.auth.signInWithPassword({email,password:pw});if(error)return back("Identifiants incorrects ou e-mail non confirmé.")}
else if(mode=="up"){const{data,error}=await sb.auth.signUp({email,password:pw,options:{data:{full_name:(f.get("name")||"").trim()},emailRedirectTo:location.origin+location.pathname}});
if(error)return back(esc(error.message));if(!data.session)return authView("in","Compte créé. Confirmez votre adresse via le lien reçu par e-mail ; un administrateur validera ensuite votre accès.")}
else if(mode=="forgot"){const{error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});return error?back(esc(error.message)):authView("in","Si ce compte existe, un lien de réinitialisation vient d’être envoyé.")}
else if(mode=="recover"){const{error}=await sb.auth.updateUser({password:pw});if(error)return back(esc(error.message));authView("in","Mot de passe modifié.");await sb.auth.signOut()}
}catch(e){back("Erreur : "+esc(e.message||e))}
return false}
async function recheck(){const s=(await sb.auth.getSession()).data.session;if(!s)return;bootedFor=null;ME=null;boot(s)}
async function signOut(){teardown();await sb.auth.signOut();authView("in")}
async function boot(session){if(bootedFor===session.user.id&&ME&&ME.role!="en_attente")return;bootedFor=session.user.id;
if(!(await loadMe()))return;authView("app");await reload();subscribe();badge()}

/* ===== QR code : ouvrir Naïade sur un autre appareil ===== */
function showQR(){const u=location.origin+location.pathname;$("#qrm").hidden=false;
$("#qrbody").innerHTML=`<div id="qrimg" class="qrimg">${QR.svg(u,{border:2})}</div><p class="qrurl">${u}</p><p class="mu">Scannez ce code avec l’appareil photo du téléphone, puis connectez-vous avec votre compte.</p>`}
const hideQR=()=>{$("#qrm").hidden=true};
document.addEventListener("keydown",e=>{if(e.key=="Escape")hideQR()});
$("#toast").addEventListener("click",e=>{const d=e.target.closest("#toast div");if(d)d.remove()});

/* ===== Historique des versions (lu dans CHANGELOG.md, source unique) ===== */
let VH=null;
function parseLog(t){const out=[];let cur=null;t.split("\n").forEach(l=>{let m=l.match(/^##\s+(\d+\.\d+\.\d+)\s*[–-]\s*(.*)$/);if(m){cur={v:m[1],d:m[2].trim(),items:[]};out.push(cur)}else if(cur&&/^\s*-\s+/.test(l))cur.items.push(l.replace(/^\s*-\s+/,""))});return out}
const md=x=>esc(x).replace(/\*\*(.+?)\*\*/g,"<b>$1</b>").replace(/`(.+?)`/g,"<code>$1</code>");
async function showVer(){$("#vm").hidden=false;const b=$("#vbody");
if(!VH){b.innerHTML='<p class="mu">Chargement…</p>';try{const r=await fetch("CHANGELOG.md",{cache:"no-cache"});if(!r.ok)throw 0;VH=parseLog(await r.text())}catch(e){b.innerHTML='<p class="mu">Historique indisponible.</p>';return}}
b.innerHTML=VH.map((v,i)=>`<div class="vv"><h3>v${v.v} <span class="mu">${esc(v.d)}</span>${i==0?' <span class="tag t-ok">actuelle</span>':""}</h3><ul>${v.items.map(x=>`<li>${md(x)}</li>`).join("")}</ul></div>`).join("")||'<p class="mu">Aucun historique.</p>'}
const hideVer=()=>{$("#vm").hidden=true};
document.addEventListener("keydown",e=>{if(e.key=="Escape")hideVer()});
/* ===== Démarrage ===== */
(function init(){const c=window.NAIADE_CONFIG||{};
if(!c.SUPABASE_URL||!c.SUPABASE_ANON_KEY||/VOTRE|xxxx/i.test(c.SUPABASE_URL+c.SUPABASE_ANON_KEY))return authView("setup");
if(!window.supabase)return authView("setup","Impossible de charger la bibliothèque Supabase (connexion Internet ?).");
sb=window.supabase.createClient(c.SUPABASE_URL,c.SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
sb.auth.onAuthStateChange((ev,session)=>{
 if(ev==="PASSWORD_RECOVERY")return setTimeout(()=>authView("recover"),0);
 if(ev==="SIGNED_OUT"){return setTimeout(()=>{teardown();authView("in")},0)}
 if(session&&(ev==="INITIAL_SESSION"||ev==="SIGNED_IN"))return setTimeout(()=>boot(session),0);
 if(!session&&ev==="INITIAL_SESSION")setTimeout(()=>authView("in"),0)})})();
