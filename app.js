/* Naïade – application web (GitHub Pages + Supabase). Données, droits et journal : voir supabase/migrations. */
const ROLE={en_attente:"En attente de validation",etab:"Responsable d’établissement",secteur:"Responsable de secteur",admin:"Admin",superviseur:"Superviseur"};
const MOT=["Pollution","Analyse d’eau non conforme","Contamination bactériologique","Ressources humaines","Panne technique","Autre"];
const MOP=["Grand nettoyage","Travaux","Vidange","Maintenance","Saisonnière"];
const PC={"Grand nettoyage":"#1a9a8a","Travaux":"#d9822b","Vidange":"#8e5bd0","Maintenance":"#c2477f","Saisonnière":"#3a8fd6","Autre":"#7f8c8d"};
const MN=["janv.","févr.","mars","avr.","mai","juin","juil.","août","sept.","oct.","nov.","déc."],ZL=[3,6,12,24,36];
const $=s=>document.querySelector(s);
const today=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Paris"});   /* AAAA-MM-JJ, heure de Paris (comme la base) */
const fd=x=>new Date(x).toLocaleString("fr-FR",{dateStyle:"short",timeStyle:"short"});
const fdd=x=>new Date(x+"T00:00").toLocaleDateString("fr-FR");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

/* ===== État (cache local des données Supabase) ===== */
let sb=null,ME=null,CH=null,RT=null,bootedFor=null,pollT=null;
let S={pools:[],sectors:[],ev:[],evt:[],log:[],users:[],mgr:[],me:null},HOL=[];
const prevMonth=()=>{const t=new Date();return new Date(t.getFullYear(),t.getMonth()-1,1)};
let tab="sup",F="all",pend=null,pstart=prevMonth(),pspan=12;
const SY={on:false,n:0,defer:false,down:false};
const me=()=>ME;
const canD=()=>["etab","admin"].includes(ME.role),canP=()=>["secteur","admin"].includes(ME.role),canA=()=>["secteur","admin"].includes(ME.role);
const vis=()=>ME.role=="etab"?S.pools.filter(p=>ME.pools.includes(p.id)):S.pools;
/* Secteurs : regroupement de piscines. Valeur de filtre : "all" | id de piscine | "s:<id secteur>" */
const noSec=p=>!p.sid||!S.sectors.some(x=>x.id==p.sid);
function groups(Q){const g=S.sectors.map(x=>({s:x,P:Q.filter(p=>p.sid==x.id)})).filter(x=>x.P.length),o=Q.filter(noSec);if(o.length)g.push({s:null,P:o});return g}
const pset=(v,Q)=>v=="all"?Q:v.startsWith("s:")?Q.filter(p=>p.sid==v.slice(2)):Q.filter(p=>p.id==v);
const okSel=(v,Q)=>v=="all"||(v.startsWith("s:")?Q.some(p=>p.sid==v.slice(2)):Q.some(p=>p.id==v));
const selLbl=()=>S.sectors.length?"Piscine ou secteur":"Piscine";
function poolOpts(Q,cur,allL){const o=p=>`<option value="${p.id}" ${p.id==cur?"selected":""}>${esc(p.name)}</option>`,g=groups(Q);let h=`<option value="all" ${cur=="all"?"selected":""}>${allL}</option>`;
if(!g.some(x=>x.s))return h+Q.map(o).join("");
return h+g.map(x=>`<optgroup label="${x.s?esc(x.s.name):"Sans secteur"}">${x.s?`<option value="s:${x.s.id}" ${"s:"+x.s.id==cur?"selected":""}>Tout le secteur ${esc(x.s.name)}</option>`:""}${x.P.map(o).join("")}</optgroup>`).join("")}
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
async function setRole(id,role){const t=S.users.find(u=>u.id==id);if(ME.role!="admin"&&(role=="admin"||(t&&t.role=="admin"))){toast("⚠️ Seul un administrateur peut nommer un administrateur ou modifier ses droits.");return render()}
const{error}=await sb.from("profiles").update({role}).eq("id",id);if(error)toast("⚠️ "+error.message);await reload()}
async function togglePool(uid,pid,on){const q=on?sb.from("pool_managers").insert({user_id:uid,pool_id:pid}):sb.from("pool_managers").delete().eq("user_id",uid).eq("pool_id",pid);
const{error}=await q;if(error)toast("⚠️ "+error.message);await reload()}

/* ===== Administration des piscines et bassins (admin) ===== */
async function dbw(q){const{error}=await q;if(error)toast("⚠️ "+(/duplicate|unique/i.test(error.message)?"Ce nom existe déjà.":error.message));else toast("Enregistré");await reload()}
const PADM=["address","postcode","phone","email","manager_name","manager_phone","manager_email","deputy_name","deputy_phone","deputy_email","accounting_ref"],PTEL=["phone","manager_phone","deputy_phone"];
/* téléphones : chiffres uniquement à la saisie, affichage « 04 67 12 34 56 » */
const telDig=v=>String(v||"").replace(/\D/g,"");
const fmtTel=v=>{v=String(v||"").trim();if(!v)return"";let d=telDig(v);const pl=/^\s*\+/.test(v)||/^00/.test(d);if(/^00/.test(d))d=d.slice(2);
if(pl){if(/^33\d{9}$/.test(d))return"+33 "+d[2]+" "+d.slice(3).replace(/(\d\d)(?=\d)/g,"$1 ");return"+"+d.replace(/(\d\d)(?=\d)/g,"$1 ")}
if(/^0\d{9}$/.test(d))return d.replace(/(\d\d)(?=\d)/g,"$1 ");return d.replace(/(\d\d)(?=\d)/g,"$1 ")};
const telOk=v=>{const n=telDig(v).length;return n>=8&&n<=15};
const telIn='inputmode="tel" oninput="this.value=this.value.replace(/[^\\d +.()-]/g,\'\')"';
const updPool=(id,f,v)=>{v=typeof v=="string"?v.trim():v;if(f=="name"&&!v)return toast("Le nom ne peut pas être vide.");if(PADM.includes(f)){if(v==="")v=null;else if(PTEL.includes(f)){if(!telOk(v))return toast("⚠️ Numéro de téléphone invalide (8 à 15 chiffres).");v=fmtTel(v)}else if(/email$/.test(f)&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))return toast("⚠️ Adresse e-mail invalide.")}dbw(sb.from("pools").update({[f]:f=="sort"?+v||0:f=="sector_id"?(v||null):v}).eq("id",id))};
const addSector=()=>{const n=$("#ns").value.trim();if(!n)return toast("Indiquez un nom de secteur.");dbw(sb.from("sectors").insert({name:n,sort:Math.max(0,...S.sectors.map(s=>s.sort))+1}))};
const updSector=(id,f,v)=>{v=typeof v=="string"?v.trim():v;if(f=="name"&&!v)return toast("Le nom ne peut pas être vide.");dbw(sb.from("sectors").update({[f]:f=="sort"?+v||0:v}).eq("id",id))};
function delSector(id,name){if(confirm(`Supprimer le secteur « ${name} » ?\n\nLes piscines rattachées ne sont pas supprimées : elles passent « sans secteur ».`))dbw(sb.from("sectors").delete().eq("id",id))}
const BNUM=["length_m","width_m","area_m2","volume_m3","depth_min","depth_max","fmi"],SHAPES=[["rectangle","Rectangle"],["elliptique","Elliptique"],["elliptique_tronque","Elliptique tronqué"],["divers","Divers"]],OPB=new Set();
const updBasin=(id,f,v)=>{v=typeof v=="string"?v.trim():v;if(f=="name"&&!v)return toast("Le nom ne peut pas être vide.");
if(BNUM.includes(f)){if(v==="")v=null;else{v=parseFloat(String(v).replace(",","."));if(isNaN(v)||v<0)return toast("⚠️ Saisissez un nombre positif.");if(f=="fmi")v=Math.round(v)}}
if((f=="notes"||f=="shape")&&v==="")v=null;
dbw(sb.from("basins").update({[f]:f=="sort"?+v||0:v}).eq("id",id))};
const bTog=(id,o)=>{o?OPB.add(id):OPB.delete(id)},bTogB=id=>{const k="B"+id;OPB.has(k)?OPB.delete(k):OPB.add(k);render()};
/* volume calculé : bassin rectangulaire à profondeur constante = surface × profondeur */
const volCalc=b=>{if(b.shape&&b.shape!="rectangle")return null;const A=b.area_m2!=null?+b.area_m2:b.length_m!=null&&b.width_m!=null?b.length_m*b.width_m:null,x=b.depth_min,y=b.depth_max;
if(A==null||(x==null&&y==null)||(x!=null&&y!=null&&+x!=+y))return null;return Math.round(A*+(x!=null?x:y)*100)/100};
const nfr=v=>v==null||v===""?"":String(+v).replace(".",",");
function bSum(b){const L=b.length_m,l=b.width_m,a=[],sh=(SHAPES.find(x=>x[0]==b.shape)||[])[1];if(sh)a.push(sh);if(L!=null&&l!=null)a.push(nfr(L)+" × "+nfr(l)+" m");else if(L!=null||l!=null)a.push(nfr(L!=null?L:l)+" m");
if(b.depth_min!=null||b.depth_max!=null){const x=b.depth_min,y=b.depth_max;a.push("prof. "+(x!=null&&y!=null&&+x!=+y?nfr(x)+" à "+nfr(y)+" m (variable)":nfr(x!=null?x:y)+" m"))}if(b.volume_m3!=null)a.push(nfr(b.volume_m3)+" m³");if(b.fmi!=null)a.push("FMI "+b.fmi);return a.join(" · ")}
const EDP=new Set(),pEdit=id=>{EDP.has(id)?EDP.delete(id):EDP.add(id);render()};
const cfI=(ph,val,cb,ro,o={})=>`<input class="cf ${o.c||""}${o.req&&String(val)===""?" need":""}" ${o.tel?telIn:""} ${o.t?`type="${o.t}"`:""} ${o.i?`inputmode="${o.i}"`:""} maxlength="${o.m||200}" value="${esc(val)}" placeholder="${esc(ph)}" title="${esc(o.ti||ph)}" aria-label="${esc(ph)}"${ro&&String(val)!==""?" readonly":""} onchange="${cb}">`;
function pAdm(p,ed){const f=(k,ph,o={})=>cfI(ph,PTEL.includes(k)?fmtTel(p[k]):k=="city"?p.city||"":p[k]||"",`updPool('${p.id}','${k}',this.value)`,!ed,{...o,tel:PTEL.includes(k)});
return`<div class="cfr">${f("address","Adresse",{c:"w3",req:1})}${f("postcode","Code postal",{m:10,c:"w1",req:1})}${f("city","Ville",{m:100,c:"w2",req:1})}</div>
<div class="cfr">${f("phone","Téléphone",{c:"w2",req:1})}${f("email","E-mail de la piscine",{t:"email",c:"w3"})}</div>
<div class="cfr">${f("manager_name","Responsable de l’établissement",{c:"w3",req:1})}${f("manager_phone","Téléphone du responsable",{c:"w2",req:1})}${f("manager_email","E-mail du responsable",{t:"email",c:"w3",req:1})}</div>
<div class="cfr">${f("deputy_name","Responsable adjoint de l’établissement",{c:"w3"})}${f("deputy_phone","Téléphone de l’adjoint",{c:"w2"})}${f("deputy_email","E-mail de l’adjoint",{t:"email",c:"w3"})}</div>`}
function bRow(b,ed,admin){const k="B"+b.id,op=OPB.has(k),shp=b.shape||"",rect=!shp||shp=="rectangle",
f=(kk,ph,o={})=>cfI(ph,nfr(b[kk]),`updBasin('${b.id}','${kk}',this.value)`,!ed,{i:o.i||"decimal",m:o.m||8,c:o.c||"w1",ti:o.ti,req:o.req});
const sc=rect&&b.length_m!=null&&b.width_m!=null?Math.round(b.length_m*b.width_m*100)/100:null,vc=volCalc(b);
const miss=!shp||(shp=="rectangle"&&(b.length_m==null||b.width_m==null))||(b.area_m2==null&&sc==null)||(b.volume_m3==null&&vc==null);
return`<div class="row bro" style="gap:6px;flex-wrap:nowrap${b.active?"":";opacity:.6"}"><button class="arw" aria-expanded="${op}" title="${op?"Réduire":"Développer"}" aria-label="${op?"Réduire":"Développer"} les caractéristiques" onclick="bTogB('${b.id}')">${op?"▾":"▸"}</button>${cfI("Nom du bassin",b.name,`updBasin('${b.id}','name',this.value)`,!ed,{m:100,c:"bnm"+(miss&&!op?" miss":""),ti:miss&&!op?b.name+" — informations manquantes":b.name})}<span class="mu bsm">${esc(bSum(b))}</span>${cfI("N°",b.sort,`updBasin('${b.id}','sort',this.value)`,!ed,{t:"number",c:"wn"})}${b.active||!ed?"":`<button class="btn sm" onclick="updBasin('${b.id}','active',true)">Réactiver</button>`}${admin&&ed?`<button class="btn sm" title="Supprimer le bassin" aria-label="Supprimer le bassin" style="color:#c0392b" onclick="delBasin('${b.id}',this.dataset.n)" data-n="${esc(b.name)}">✕</button>`:""}</div>
${op?`<div class="bcar2"><div class="cfr"><select class="cf w2${shp?"":" need"}" aria-label="Forme du bassin" title="Forme du bassin"${ed||!shp?"":" disabled"} onchange="updBasin('${b.id}','shape',this.value)"><option value="">Forme du bassin</option>${SHAPES.map(([v,l])=>`<option value="${v}" ${v==shp?"selected":""}>${l}</option>`).join("")}</select>${f("length_m",rect?"Longueur (m)":"Longueur (m, facultatif)",{req:shp=="rectangle"})}${f("width_m",rect?"Largeur (m)":"Largeur (m, facultatif)",{req:shp=="rectangle"})}${f("area_m2",sc!=null?"Surface "+nfr(sc)+" (calc.)":"Surface (m²)",{ti:"Surface (m²)",req:sc==null})}${f("volume_m3",vc!=null?"Volume "+nfr(vc)+" (calc.)":"Volume (m³)",{m:10,ti:"Volume (m³)",req:vc==null})}</div>
<div class="cfr">${f("depth_min","Prof. mini (m)")}${f("depth_max","Prof. maxi (m)")}${f("fmi","FMI (pers.)",{i:"numeric",m:6})}${cfI("Particularités (toboggan, lignes d’eau…)",b.notes||"",`updBasin('${b.id}','notes',this.value)`,!ed,{m:300,c:"w3"})}</div>
${ed?`<p class="mu" style="margin:2px 0 0;font-size:12px">Longueur et largeur facultatives hors rectangle. Surface et volume calculés si vides (rectangle, profondeur constante). Deux profondeurs différentes = profondeur variable.</p>`:""}</div>`:""}`}
function delBasin(id,name){if(ME.role!="admin")return toast("⚠️ Seul un administrateur peut supprimer un bassin.");if(confirm(`Supprimer définitivement le bassin « ${name} » ?\n\nSes fermetures, ouvertures et planifications seront aussi supprimées (statistiques comprises). Cette action est irréversible.`))dbw(sb.from("basins").delete().eq("id",id))}
function addPool(){const n=$("#np").value.trim(),c=$("#nc").value.trim();if(!n)return toast("Indiquez un nom.");
dbw(sb.from("pools").insert({name:n,city:c,sort:Math.max(0,...S.all.map(p=>p.sort))+1}))}
function addBasin(pid){const i=$("#nb-"+pid),n=i.value.trim();if(!n)return toast("Indiquez un nom de bassin.");
const p=S.all.find(p=>p.id==pid);dbw(sb.from("basins").insert({pool_id:pid,name:n,sort:Math.max(0,...p.basins.map(b=>b.sort))+1}))}

/* ===== Chargement des données ===== */
async function loadMe(){const{data:{session}}=await sb.auth.getSession();if(!session)return false;
const{data:p,error}=await sb.from("profiles").select("id,email,full_name,role").eq("id",session.user.id).maybeSingle();
if(error||!p){authView("error","Profil introuvable. Contactez un administrateur."+(error?" ("+error.message+")":""));return false}
const old=ME&&ME.role;ME={id:p.id,email:p.email,name:p.full_name||p.email,role:p.role,pools:[]};S.me=p.id;
const A=((await sb.auth.mfa.getAuthenticatorAssuranceLevel()).data)||{};
if(A.nextLevel=="aal2"&&A.currentLevel!="aal2"){authView("mfa");return false}
if(p.role=="admin"&&A.nextLevel!="aal2"){authView("enroll");return false}
if(p.role=="en_attente"){authView("pending");return false}
if(p.role=="etab"){const{data}=await sb.from("pool_managers").select("pool_id").eq("user_id",p.id);ME.pools=(data||[]).map(x=>x.pool_id)}
if(!window.LGD){window.LGD=1;sb.rpc("log_login").then(()=>{},()=>{})}
return true}
async function reload(){if(!sb||!ME)return;
if(!(await loadMe()))return teardown(true);
const t=today(),since=new Date(Date.now()-400*864e5).toISOString();
const q=[sb.from("pools").select("id,name,city,sort,sector_id,address,postcode,phone,email,manager_name,manager_phone,manager_email,deputy_name,deputy_phone,deputy_email,accounting_ref,basins(id,name,sort,active,shape,length_m,width_m,area_m2,volume_m3,depth_min,depth_max,fmi,notes)").eq("active",true).order("sort"),
sb.from("openings").select("basin_id").eq("day",t),
sb.from("closures").select("id,basin_id,reason,note,start_date,end_date").eq("kind","planifiee"),
sb.from("closures").select("id,basin_id,reason,note,start_at,end_at").eq("kind","non_prevue").or(`end_at.is.null,end_at.gte.${since}`),
sb.from("activity_log").select("id,at,actor_name,message,pool_id").order("at",{ascending:false}).limit(300),
sb.from("holidays").select("label,start_date,resume_date").eq("zone","C").order("start_date"),
sb.from("sectors").select("id,name,sort").order("sort").order("name"),(async()=>{const x=await sb.from("events").select("*").order("start_date");return x.error?{data:[],error:null}:x})()];
if(canA())q.push(sb.from("pools").select("id,name,city,sort,active,sector_id,address,postcode,phone,email,manager_name,manager_phone,manager_email,deputy_name,deputy_phone,deputy_email,accounting_ref,basins(id,name,sort,active,shape,length_m,width_m,area_m2,volume_m3,depth_min,depth_max,fmi,notes)").order("sort"),sb.from("profiles").select("id,email,full_name,role,created_at").order("created_at"),sb.from("pool_managers").select("user_id,pool_id"),sb.rpc("login_stats"));
const r=await Promise.all(q),bad=r.find(x=>x.error);
if(bad){toast("⚠️ Chargement impossible : "+bad.error.message);return}
const[pl,op,pc,uc,lg,ho,sc,evr,ap,us,mg,ls]=r,opened=new Set((op.data||[]).map(x=>x.basin_id)),pidOf={};
S.sectors=(sc.data||[]).map(x=>({id:x.id,name:x.name,sort:x.sort}));
S.pools=(pl.data||[]).map(p=>({id:p.id,name:p.name,city:p.city||"",sid:p.sector_id||null,address:p.address,postcode:p.postcode,phone:p.phone,email:p.email,manager_name:p.manager_name,manager_phone:p.manager_phone,manager_email:p.manager_email,deputy_name:p.deputy_name,deputy_phone:p.deputy_phone,deputy_email:p.deputy_email,basins:(p.basins||[]).filter(b=>b.active).sort((a,b)=>a.sort-b.sort).map(b=>{pidOf[b.id]=p.id;return{id:b.id,name:b.name,sort:b.sort,active:true,shape:b.shape,length_m:b.length_m,width_m:b.width_m,area_m2:b.area_m2,volume_m3:b.volume_m3,depth_min:b.depth_min,depth_max:b.depth_max,fmi:b.fmi,notes:b.notes,declared:opened.has(b.id)?t:null}})}));
S.ev=[...(pc.data||[]).filter(c=>pidOf[c.basin_id]).map(c=>({id:c.id,pid:pidOf[c.basin_id],bid:c.basin_id,kind:"p",motif:c.reason,note:c.note,start:c.start_date,end:c.end_date})),
...(uc.data||[]).filter(c=>pidOf[c.basin_id]).map(c=>({id:c.id,pid:pidOf[c.basin_id],bid:c.basin_id,kind:"u",motif:c.reason,note:c.note,start:c.start_at,end:c.end_at}))];
S.evt=(evr.data||[]).map(e=>({id:e.id,pid:e.pool_id,title:e.title,kind:e.kind,start:e.start_date,end:e.end_date,st:e.start_time,et:e.end_time,bids:e.basin_ids||[],att:e.attendance,org:e.organizer,hr:e.hr_plan,fil:e.filtration,oth:e.other_plan,status:e.status,note:e.note})).filter(e=>S.pools.some(p=>p.id==e.pid));
S.log=(lg.data||[]).map(l=>({t:l.at,who:l.actor_name,msg:l.message,pid:l.pool_id||null}));
HOL=(ho.data||[]).map(h=>[h.label,h.start_date,h.resume_date]);
if(us){S.ls=Object.fromEntries((ls&&ls.data||[]).map(x=>[x.user_id,{last:x.last_login,n:x.n30}]));S.users=us.data||[];S.mgr=mg.data||[];S.all=(ap.data||[]).map(p=>({...p,basins:(p.basins||[]).sort((a,b)=>a.sort-b.sort)}))}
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
["closures","openings","pools","basins","profiles","pool_managers","sectors"].forEach(t=>CH.on("postgres_changes",{event:"*",schema:"public",table:t},kick));
CH.on("postgres_changes",{event:"INSERT",schema:"public",table:"activity_log"},p=>{onLog(p.new);kick()});
CH.on("presence",{event:"sync"},()=>{SY.n=Object.keys(CH.presenceState()).length;badge()});
CH.subscribe(async s=>{const was=SY.on;SY.on=s==="SUBSCRIBED";if(!SY.on)SY.down=true;badge();
if(SY.on){await CH.track({u:ME.name});if(SY.down&&!was){SY.down=false;reload()}}})}
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&ME&&sb)reload()});
function teardown(keepSession){clearTimeout(RT);if(CH){sb.removeChannel(CH);CH=null}SY.on=false;SY.n=0;if(!keepSession){ME=null;bootedFor=null}}

/* ===== Rendu ===== */
function softRender(){const a=document.activeElement;if(a&&a.closest&&a.closest("#v")&&(/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)||a.isContentEditable))SY.defer=true;else render()}
document.addEventListener("focusout",()=>{if(SY.defer&&ME){SY.defer=false;setTimeout(render,50)}});
function zoom(d){pspan=ZL[Math.min(4,Math.max(0,ZL.indexOf(pspan)+d))];const t=new Date(),e=new Date(pstart.getFullYear(),pstart.getMonth()+pspan,1);if(t<pstart||t>=e)pstart=prevMonth();render()}
function shift(k){pstart=new Date(pstart.getFullYear(),pstart.getMonth()+k,1);render()}
function goNow(){pstart=prevMonth();render()}
function goYear(){pstart=new Date(new Date().getFullYear(),0,1);render()}
const opts=a=>a.map(x=>`<option>${x}</option>`).join("");
const chip=(b,pid)=>{const s=st(b),t=`${s.l}${s.e?" · depuis le "+fd(s.e.start):""}`;return canD()&&pid?`<a href="#" class="ch lk t-${s.k}" title="${esc(t)} — ouvrir dans Déclarer" onclick="goDecl('${pid}');return false">${esc(b.name)}</a>`:`<span class="ch t-${s.k}" title="${esc(t)}">${esc(b.name)}</span>`};
let DD="all";
const goDecl=pid=>{DD=pid;pend=null;go("decl");scrollTo(0,0)},goDash=pid=>{DP=pid;go("dash");scrollTo(0,0)};

function vSup(){const Q=vis(),c={ok:0,ko:0,pl:0,na:0};Q.forEach(p=>p.basins.forEach(b=>c[st(b).k]++));
const tot=c.ok+c.ko+c.pl+c.na,fl=[["all","Tous les bassins",tot,""],["ko","Fermés non prévus",c.ko,"ko"],["pl","Fermés planifiés",c.pl,"pl"],["na","Non déclarés",c.na,"na"],["ok","Ouverts",c.ok,"ok"]];
const kp=fl.map(([k,l,n,cl])=>`<button class="kp ${F==k?"on":""}" onclick="F='${k}';render()"><b class="${cl?"c-"+cl:""}">${n}</b>${l}</button>`).join("");
const al=S.ev.filter(e=>e.kind=="u"&&!e.end&&Q.some(p=>p.id==e.pid)).map(e=>{const x=bas(e.bid);return`<div>🔴 <b>${esc(x.p.name)}</b> / ${esc(x.b.name)} — ${esc(e.motif)}${e.note?" ("+esc(e.note)+")":""} <span class="mu">depuis le ${fd(e.start)}</span></div>`}).join("");
const wk=p=>{const k=p.basins.map(b=>st(b).k);return["ko","pl","na"].find(x=>k.includes(x))||"ok"};
const L=Q.filter(p=>F=="all"||p.basins.some(b=>st(b).k==F)),h=Math.ceil(L.length/2);
const row=p=>`<tr><td class="nm" title="${esc(p.city)}"><span class="dot d-${wk(p)}"></span><a href="#" class="plk" title="Voir le tableau de bord de cette piscine" onclick="goDash('${p.id}');return false"><b>${esc(p.name)}</b></a>${evBadge(p)}</td><td>${p.basins.map(b=>chip(b,p.id)).join("")}</td></tr>`,
tbl=a=>`<div class="card sc" style="padding:4px 10px"><table>${a.map(row).join("")}</table></div>`,G=groups(L),
cnt=(x,k)=>x.P.flatMap(p=>p.basins).filter(b=>st(b).k==k).length,
sec=x=>{const ko=cnt(x,"ko"),pl=cnt(x,"pl");return`<section class="card sec"><header class="sech">${x.s?`<a href="#" class="plk" title="Voir le tableau de bord de ce secteur" onclick="goDash('s:${x.s.id}');return false"><b>${esc(x.s.name)}</b></a>`:`<b>Sans secteur</b>`}<span class="mu">${x.P.length} piscine${x.P.length>1?"s":""}</span><span class="sechs">${ko?tag({k:"ko",l:ko+" fermé"+(ko>1?"s":"")}):""}${pl?tag({k:"pl",l:pl+" planifié"+(pl>1?"s":"")}):""}</span></header><div class="sc2"><table>${x.P.map(row).join("")}</table></div></section>`};
const body=!L.length?'<p class="mu">Aucun établissement pour ce filtre.</p>':G.some(x=>x.s)?`<div class="sg">${G.map(sec).join("")}</div>`:`<div class="two">${tbl(L.slice(0,h))}${L.length>1?tbl(L.slice(h)):""}</div>`;
return`<div class="kps">${kp}</div>${al?`<div class="al"><b>Fermetures non prévues en cours</b>${al}</div>`:""}${body}`}
function vDecl(){const Q0=vis();if(!Q0.length)return"<p>Aucun établissement rattaché.</p>";if(!okSel(DD,Q0))DD="all";const Q=pset(DD,Q0);
const sel=Q0.length>1?`<div class="card dfl dc0"><label>${selLbl()} <select onchange="DD=this.value;render()">${poolOpts(Q0,DD,ME.role=="etab"?"Toutes mes piscines":"Toutes les piscines")}</select></label></div>`:"";
const pick=fn=>`<div class="mp"><b>Motif de la fermeture</b><div class="mpg">${MOT.map(m=>`<button class="btn ko" onclick="${fn(m)}">${m}</button>`).join("")}</div><button class="btn sm" onclick="pend=null;render()">Annuler</button></div>`;
const info=(b,s)=>s.k=="ko"?`⛔ Fermé · ${esc(s.e.motif)} <span class="mu">depuis ${fd(s.e.start)}</span>`:s.k=="pl"?`📅 Fermé (planifié) · ${esc(s.e.motif)} <span class="mu">jusqu’au ${fdd(s.e.end)}</span>`:s.k=="ok"?"✅ Ouvert aujourd’hui":"❔ Ouverture non déclarée";
const card=p=>{const ks=p.basins.map(b=>st(b).k),any=ks.includes("ko"),pp=pend=="p:"+p.id,n=ks.filter(k=>k=="ok").length;
return`<div class="card dp"><div class="dph"><div class="dpt"><h2>${esc(p.name)}</h2><span class="mu">${n} / ${p.basins.length} bassin${p.basins.length>1?"s":""} ouvert${n>1?"s":""}</span></div>
<div class="dpa"><button class="btn ok" onclick="declareAll('${p.id}')">Tout ouvert</button>${any?`<button class="btn okl" onclick="reopenAll('${p.id}')">Tout rouvrir</button>`:""}<button class="btn cl" onclick="pend=${pp?"null":`'p:${p.id}'`};render()">Fermer la piscine</button></div></div>${pp?pick(m=>`closeP('${p.id}','${m}')`):""}
${p.basins.map(b=>{const s=st(b),pb=pend=="b:"+b.id;return`<div class="db k-${s.k}"><div class="dbi"><b>${esc(b.name)}</b><span class="dbs">${info(b,s)}</span></div><div class="dba">${s.k=="ko"?`<button class="btn okl" onclick="reopen('${s.e.id}')">Rouvrir</button>`:`${s.k=="na"?`<button class="btn ok" onclick="declareOpen('${b.id}')">Ouvert</button>`:""}<button class="btn cl" onclick="pend=${pb?"null":`'b:${b.id}'`};render()">Fermer</button>`}</div></div>${pb?pick(m=>`closeB('${b.id}','${m}')`):""}`}).join("")}</div>`};
return sel+`<div class="two dc ${Q.length==2?"n2":Q.length>2?"nm":""}">${Q.map(card).join("")}</div>`}
/* ===== Planning (fermetures planifiées) + Événementiel ===== */
let PLF="all",PLO=new Set(),PLPAST=false,EF="all",EK="",EP="up",PM=null;
const EVK=[["Compétition de natation","#1a73c9"],["Championnat","#6f42c1"],["Match de water-polo","#0e9aa7"],["Manifestation","#d9822b"],["Formation","#2e9e5b"],["Autre","#7f8c8d"]],EVC=Object.fromEntries(EVK),EVS={prevu:"Prévu",confirme:"Confirmé",annule:"Annulé"};
const canE=()=>["etab","secteur","admin"].includes(ME.role),hm=t=>t?String(t).slice(0,5):"";
const iso=d=>d.toLocaleDateString("sv-SE"),addD=(s,n)=>iso(new Date(new Date(s+"T00:00").getTime()+n*864e5));
const openMod=h=>{$("#pmodc").innerHTML=h;$("#pmod").hidden=false;const f=$("#pmodc").querySelector("[data-af]");if(f)f.focus()};
const closeMod=()=>{PM=null;$("#pmod").hidden=true;$("#pmodc").innerHTML=""};
document.addEventListener("keydown",e=>{if(e.key=="Escape"&&$("#pmod")&&!$("#pmod").hidden)closeMod()});
const mv=id=>{const e=document.getElementById(id);return e?e.value:""};
const bckList=(p,sel)=>`<div class="mb">${p.basins.map(b=>`<label class="ck"><input type="checkbox" value="${b.id}" ${sel.has(b.id)?"checked":""}><span>${esc(b.name)}</span></label>`).join("")||'<span class="mu">Aucun bassin</span>'}</div><div class="mbt"><button type="button" class="btn sm" onclick="document.querySelectorAll('#pmodc .mb input').forEach(i=>i.checked=true)">Tout cocher</button><button type="button" class="btn sm" onclick="document.querySelectorAll('#pmodc .mb input').forEach(i=>i.checked=false)">Tout décocher</button></div>`;
const ckd=()=>[...document.querySelectorAll("#pmodc .mb input:checked")].map(i=>i.value);
/* ---- fermeture planifiée : création / modification ---- */
function planCur(){return{pid:mv("mp"),start:mv("mds"),end:mv("mde"),motif:mv("mm"),note:mv("mn"),ids:PM&&PM.ids,sel:ckd()}}
function planMod(o){if(!canP())return;o=o||{};PM=o;const ids=o.ids||null,g=ids?S.ev.filter(e=>ids.includes(e.id)):[],e0=g[0],pid=o.pid||(e0&&e0.pid)||(vis()[0]||{}).id,p=S.pools.find(x=>x.id==pid);if(!p)return;
const sel=o.sel&&o.pid?new Set(o.sel):ids?new Set(g.map(x=>x.bid)):o.bid?new Set([o.bid]):new Set(p.basins.map(b=>b.id)),mo=o.motif||(e0&&e0.motif)||MOP[0],s=o.start||(e0&&e0.start)||today(),e=o.end||(e0&&e0.end)||s,n=o.note!=null?o.note:(e0&&e0.note)||"";
openMod(`<button class="btn sm qrx" onclick="closeMod()" aria-label="Fermer">✕</button><h2>${ids?"Modifier la fermeture planifiée":"Planifier une fermeture"}</h2><div class="mf">
<label>Piscine<select id="mp" ${ids?"disabled":""} onchange="planMod({...planCur(),pid:this.value,sel:null})">${S.pools.map(q=>`<option value="${q.id}" ${q.id==pid?"selected":""}>${esc(q.name)}</option>`).join("")}</select></label>
<div class="mfl"><span>Bassins fermés</span>${bckList(p,sel)}</div>
<label>Motif<select id="mm">${MOP.map(m=>`<option ${m==mo?"selected":""}>${m}</option>`).join("")}</select></label>
<div class="mf2"><label>Du<input type="date" id="mds" value="${s}" data-af></label><label>Au<input type="date" id="mde" value="${e}"></label></div>
<label>Pré-remplir avec les vacances scolaires (zone C)<select onchange="preHol(this.value)"><option value="">—</option>${HOL.map((h,i)=>h[2]>=today()?`<option value="${i}">${esc(h[0])} ${h[1].slice(0,4)==h[2].slice(0,4)?h[1].slice(0,4):h[1].slice(0,4)+"-"+h[2].slice(0,4)}</option>`:"").join("")}</select></label>
<label>Précision (facultatif)<input id="mn" maxlength="300" value="${esc(n)}"></label></div>
<div class="mact">${ids?`<button class="btn ko" onclick="planDel()">Supprimer</button>`:""}<span class="sp"></span><button class="btn" onclick="closeMod()">Annuler</button><button class="btn pri" onclick="planSave()">Enregistrer</button></div>`)}
function preHol(i){if(i==="")return;const h=HOL[i];$("#mds").value=h[1];$("#mde").value=addD(h[2],-1)}
async function planSave(){const s=mv("mds"),e=mv("mde"),ids=PM&&PM.ids,b=ckd();if(!s||!e||e<s)return toast("⚠️ Dates invalides.");if(!b.length)return toast("⚠️ Cochez au moins un bassin.");
const a={p_basin_ids:b,p_reason:mv("mm"),p_note:mv("mn").trim(),p_start:s,p_end:e};closeMod();
if(await(ids?act("update_planned",{...a,p_old_ids:ids}):act("plan_closure",a)))toast(ids?"Fermeture modifiée":"Fermeture planifiée enregistrée")}
async function planDel(){const ids=PM&&PM.ids;if(!ids||!confirm("Supprimer cette fermeture planifiée ?"))return;closeMod();if(await delPlan(ids))toast("Fermeture supprimée")}
const delPlan=ids=>act("delete_planned",{p_closure_ids:ids});
function trClick(ev,pid,bid){if(!canP())return;const r=ev.currentTarget.getBoundingClientRect(),ws=pstart,we=new Date(ws.getFullYear(),ws.getMonth()+pspan,1),d=iso(new Date(+ws+(ev.clientX-r.left)/r.width*(we-ws)));planMod({pid,bid,start:d,end:d})}
function setZoom(n){pspan=n;const t=new Date(),e=new Date(pstart.getFullYear(),pstart.getMonth()+pspan,1);if(t<pstart||t>=e)pstart=prevMonth();render()}
const plTog=id=>{PLO.has(id)?PLO.delete(id):PLO.add(id);render()};
const plAll=(ids,on)=>{ids.forEach(i=>on?PLO.add(i):PLO.delete(i));render()};
function lanes(it){const L=[];it.sort((x,y)=>x.a-y.a).forEach(x=>{let k=L.findIndex(e=>e<=x.a+.01);if(k<0){k=L.length;L.push(0)}L[k]=x.b;x.k=k});return L.length||1}
function vPlan(){const ro=!canP(),ws=pstart,we=new Date(ws.getFullYear(),ws.getMonth()+pspan,1),T=we-ws,Q=pset(PLF,vis()),QI=new Set(Q.map(p=>p.id));if(!okSel(PLF,vis()))PLF="all";
const pcd=d=>(d-ws)/T*100,pc=s=>pcd(new Date(s+"T00:00")),pce=s=>pcd(new Date(new Date(s+"T00:00").getTime()+864e5));
const seg=(a,b,cls,t,tx="",sty="")=>{const l=Math.max(0,a),r=Math.min(100,b);return r>l?`<div class="${cls}" style="left:${l}%;width:${r-l}%;${sty}" title="${t}">${tx}</div>`:""};
const td=pc(today());let bands=HOL.map(h=>seg(pc(h[1]),pc(h[2]),"hol",`${esc(h[0])} (zone C) : ${fdd(h[1])} → reprise le ${fdd(h[2])}`)).join("");
for(let i=0;i<pspan;i++)bands+=`<i class="ml" style="left:${pcd(new Date(ws.getFullYear(),ws.getMonth()+i,1))}%"></i>`;
if(td>=0&&td<=100)bands+=`<div class="td" style="left:${td}%" title="Aujourd’hui"></div>`;
let yh="",mh="";for(let y=ws.getFullYear();y<=we.getFullYear();y++){const a=pcd(new Date(y,0,1)),b=pcd(new Date(y+1,0,1));yh+=seg(a,b,"yr",y,Math.min(100,b)-Math.max(0,a)>5?y:"")}
for(let i=0;i<pspan;i++){const a=new Date(ws.getFullYear(),ws.getMonth()+i,1),b=new Date(ws.getFullYear(),ws.getMonth()+i+1,1);mh+=`<div class="mo" style="left:${pcd(a)}%;width:${pcd(b)-pcd(a)}%">${pspan<=12?MN[a.getMonth()]:"JFMAMJJASOND"[a.getMonth()]}</div>`}
const G={};S.ev.filter(e=>e.kind=="p"&&QI.has(e.pid)).forEach(e=>{const k=[e.pid,e.start,e.end,e.motif,e.note].join("|");(G[k]=G[k]||[]).push(e)});const gl=Object.values(G).sort((a,b)=>a[0].start<b[0].start?-1:1);
const col=m=>PC[m]||PC.Autre,idl=g=>JSON.stringify(g.map(x=>x.id)).replace(/"/g,"'");
const bar=(g,txt,full)=>{const e=g[0],a=pc(e.start),b=pce(e.end),k=full===false?" part":"";return Math.min(100,b)>Math.max(0,a)?`<div class="bp${k}${ro?"":" clk"}" style="left:${Math.max(0,a)}%;width:${Math.min(100,b)-Math.max(0,a)}%;background:${col(e.motif)}" title="${esc(txt)} — ${esc(e.motif)} : ${fdd(e.start)} → ${fdd(e.end)}${e.note?" ("+esc(e.note)+")":""}${ro?"":" — cliquer pour modifier"}" ${ro?"":`onclick="event.stopPropagation();planMod({ids:${idl(g)}})"`}><span>${esc(e.motif)}</span></div>`:""};
const rows=Q.map(p=>{const open=PLO.has(p.id),pg=gl.filter(g=>g[0].pid==p.id),items=pg.map(g=>({g,a:Math.max(0,pc(g[0].start)),b:Math.min(100,pce(g[0].end))})).filter(x=>x.b>x.a),nl=lanes(items),
pbars=items.map(x=>{const full=x.g.length>=p.basins.length,w=`top:${x.k*22+3}px;`;return bar(x.g,full?p.name:x.g.map(y=>bas(y.bid).b.name).join(", "),full).replace('style="','style="'+w+"height:18px;")}).join(""),
ev=S.evt.filter(e=>e.pid==p.id&&e.status!="annule"&&pce(e.end)>0&&pc(e.start)<100),ei=ev.map(e=>({e,a:Math.max(0,pc(e.start)),b:Math.min(100,pce(e.end))})),el=ei.length?lanes(ei):0,
ebars=ei.map(x=>seg(x.a,x.b,"be",`${esc(x.e.title)} (${esc(x.e.kind)}) : ${fdd(x.e.start)}${x.e.end!=x.e.start?" → "+fdd(x.e.end):""} — cliquer pour ouvrir`,`<span>${esc(x.e.title)}</span>`,`top:${x.k*20+2}px;background:${EVC[x.e.kind]||EVC.Autre}`).replace('<div class="be"','<div class="be" role="button" onclick="event.stopPropagation();evMod({id:\''+x.e.id+'\'})"')).join("");
return`<div class="gr ph"><div class="gl" title="${esc(p.name)}"><button class="arw sm" aria-expanded="${open}" aria-label="${open?"Masquer":"Afficher"} les bassins" onclick="plTog('${p.id}')">${open?"▾":"▸"}</button><span onclick="plTog('${p.id}')">${esc(p.name)}</span></div><div class="tr ln ${ro?"":"add"}" style="height:${nl*22+6}px" ${ro?"":`onclick="trClick(event,'${p.id}','')" title="Cliquer pour planifier une fermeture"`}>${bands}${pbars}</div></div>`
+(ei.length?`<div class="gr ev"><div class="gl">🎟 Événements</div><div class="tr ln" style="height:${el*20+4}px">${bands}${ebars}</div></div>`:"")
+(open?p.basins.map(b=>{const bg=gl.filter(g=>g[0].pid==p.id).map(g=>g.filter(x=>x.bid==b.id)).filter(g=>g.length);return`<div class="gr pb"><div class="gl" title="${esc(b.name)}">${esc(b.name)}</div><div class="tr ln ${ro?"":"add"}" ${ro?"":`onclick="trClick(event,'${p.id}','${b.id}')" title="Cliquer pour planifier une fermeture"`}>${bands}${bg.map(g=>bar(g,b.name)).join("")}</div></div>`}).join(""):"")}).join("");
const lo=ws.toLocaleDateString("fr-FR",{month:"long",year:"numeric"}),hi=new Date(we-864e5).toLocaleDateString("fr-FR",{month:"long",year:"numeric"}),t0=today();
const list=gl.filter(g=>PLPAST||g[0].end>=t0).map(g=>{const e=g[0],p=S.pools.find(p=>p.id==e.pid),cur=e.start<=t0&&e.end>=t0,old=e.end<t0;return`<div class="row${old?" old":""}"><span class="n"><i class="sw" style="background:${col(e.motif)}"></i><b>${esc(p.name)}</b> · ${g.length>=p.basins.length?"tous bassins":g.map(x=>esc(bas(x.bid).b.name)).join(", ")}${cur?' <span class="evn">En cours</span>':""}<br><span class="mu">${fdd(e.start)} → ${fdd(e.end)} · ${esc(e.motif)}${e.note?" · "+esc(e.note):""}</span></span>${ro?"":`<button class="btn sm" onclick="planMod({ids:${idl(g)}})">Modifier</button><button class="btn sm ko" onclick="if(confirm('Supprimer cette fermeture planifiée ?'))delPlan(${idl(g)})">Supprimer</button>`}</div>`}).join("")||"<p class='mu'>Aucune fermeture planifiée.</p>";
const pids=Q.map(p=>p.id);
return`<div class="card ptool"><div class="ptr">${ro?"":`<button class="btn pri" onclick="planMod()">＋ Planifier une fermeture</button>`}${canE()?`<button class="btn" onclick="evMod()">＋ Événement</button>`:""}<label class="mu psel">${selLbl()} <select onchange="PLF=this.value;render()">${poolOpts(vis(),PLF,"Toutes les piscines")}</select></label></div>
<div class="ptr"><button class="btn sm" title="6 mois en arrière" onclick="shift(-6)">«</button><button class="btn sm" title="1 mois en arrière" onclick="shift(-1)">‹</button><b class="pper">${lo} → ${hi}</b><button class="btn sm" title="1 mois en avant" onclick="shift(1)">›</button><button class="btn sm" title="6 mois en avant" onclick="shift(6)">»</button><button class="btn sm" onclick="goNow()">Aujourd’hui</button><button class="btn sm" onclick="goYear()">Année en cours</button>
<span class="pseg" role="group" aria-label="Durée affichée">${ZL.map(n=>`<button class="${n==pspan?"on":""}" onclick="setZoom(${n})">${n<24?n+" mois":n/12+" ans"}</button>`).join("")}</span><button class="btn sm" onclick="plAll(${JSON.stringify(pids).replace(/"/g,"'")},${PLO.size<pids.length})">${PLO.size<pids.length?"Détailler les bassins":"Replier les bassins"}</button></div></div>
<div class="card"><div class="sc"><div class="gt"><div class="gr"><div class="gl"></div><div class="tr hd">${yh}</div></div><div class="gr"><div class="gl"></div><div class="tr hd">${mh}</div></div>${rows||"<p class='mu'>Aucune piscine.</p>"}</div></div>
<div class="lg">${MOP.map(m=>`<span><i style="background:${PC[m]}"></i>${m}</span>`).join("")}<span><i style="background:${EVC.Manifestation}"></i>Événement (piscine ouverte, dispositif spécial)</span><span><i style="background:var(--ac);opacity:.3"></i>Vacances scolaires zone C</span><span><i style="background:var(--ko);width:3px"></i>Aujourd’hui</span></div>
<p class="mu" style="margin:6px 0 0">${ro?"":"Cliquez sur une barre pour la modifier, ou dans une zone vide d’une ligne pour planifier une fermeture à cette date. "}Vacances zone C publiées jusqu’à l’été 2028.</p></div>
<div class="card"><div class="row" style="border:0;padding-top:0"><h2 class="n" style="margin:0">Fermetures planifiées (${gl.filter(g=>PLPAST||g[0].end>=t0).length})</h2><label class="mu"><input type="checkbox" ${PLPAST?"checked":""} onchange="PLPAST=this.checked;render()"> Afficher les terminées</label></div><div class="ls">${list}</div></div>`}
/* ---- Événementiel ---- */
const evNow=pid=>{const t=today();return S.evt.filter(e=>e.pid==pid&&e.status!="annule"&&e.start<=t&&e.end>=t)};
const evBadge=p=>{const l=evNow(p.id);return l.length?` <span class="evb" title="${esc(l.map(e=>e.title+" ("+e.kind+")").join(" · "))} — dispositif spécial en cours, piscine ouverte">🎟 ${esc(l[0].title)}${l.length>1?" +"+(l.length-1):""}</span>`:""};
const evPer=e=>(e.start==e.end?fdd(e.start):fdd(e.start)+" → "+fdd(e.end))+(e.st||e.et?" · "+(hm(e.st)||"…")+"–"+(hm(e.et)||"…"):"");
function evMod(o){o=o||{};const src=o.id?S.evt.find(x=>x.id==o.id):o.dup?S.evt.find(x=>x.id==o.dup):null,edit=!!(o.id&&src),Qp=vis(),pid=o.pid||(src&&src.pid)||(Qp[0]||{}).id,p=S.pools.find(x=>x.id==pid);if(!p)return;
const rw=canE()&&Qp.some(q=>q.id==pid),e=src||{},sel=o.sel?new Set(o.sel):new Set(e.bids||[]),v=k=>o[k]!=null?o[k]:e[k]!=null?e[k]:"",s=o.start||(src&&!o.dup?src.start:"")||today(),en=o.end||(src&&!o.dup?src.end:"")||s;PM={evId:edit?o.id:null};
const d=rw?"":" disabled",ta=(id,l,k,ph)=>`<label>${l}<textarea id="${id}" rows="3" maxlength="1500" placeholder="${esc(ph)}"${d}>${esc(v(k))}</textarea></label>`;
openMod(`<button class="btn sm qrx" onclick="closeMod()" aria-label="Fermer">✕</button><h2>${edit?(rw?"Modifier l’événement":"Événement"):"Nouvel événement"}</h2><div class="mf">
<label>Titre<input id="et" maxlength="150" value="${esc(v("title"))}" placeholder="Ex. : Championnat départemental de natation" data-af${d}></label>
<div class="mf2"><label>Type<select id="ek"${d}>${EVK.map(([k])=>`<option ${k==(v("kind")||"Compétition de natation")?"selected":""}>${k}</option>`).join("")}</select></label><label>Statut<select id="eu"${d}>${Object.entries(EVS).map(([k,l])=>`<option value="${k}" ${k==(v("status")||"prevu")?"selected":""}>${l}</option>`).join("")}</select></label></div>
<label>Piscine<select id="mp" ${rw&&!edit?"":"disabled"} onchange="evMod({...evCur(),pid:this.value,sel:null})">${(rw&&!edit?Qp:S.pools.filter(q=>q.id==pid)).map(q=>`<option value="${q.id}" ${q.id==pid?"selected":""}>${esc(q.name)}</option>`).join("")}</select></label>
<div class="mfl"><span>Bassins concernés <em class="mu">(aucun coché = tous les bassins)</em></span>${rw?bckList(p,sel):`<span class="mu">${sel.size?[...sel].map(i=>esc((bas(i)||{b:{name:"?"}}).b.name)).join(", "):"Tous les bassins"}</span>`}</div>
<div class="mf2"><label>Du<input type="date" id="mds" value="${s}"${d}></label><label>Au<input type="date" id="mde" value="${en}"${d}></label></div>
<div class="mf2"><label>Heure de début<input type="time" id="est" value="${hm(v("st"))}"${d}></label><label>Heure de fin<input type="time" id="eet" value="${hm(v("et"))}"${d}></label></div>
<div class="mf2"><label>Public attendu (personnes)<input id="eat" inputmode="numeric" maxlength="6" value="${esc(v("att"))}"${d}></label><label>Organisateur<input id="eo" maxlength="200" value="${esc(v("org"))}"${d}></label></div>
<h3 class="mh">Dispositif spécial <span class="mu">(la piscine reste ouverte)</span></h3>
${ta("ehr","👥 Gestion RH","hr","Surveillance renforcée, agents d’accueil, astreintes, plannings adaptés…")}${ta("efi","💧 Protocole de filtration","fil","Traitement de l’eau, vitesse de filtration, injection de produits, contrôles renforcés…")}${ta("eot","➕ Autres dispositifs","oth","Sécurité, accès public, vestiaires, matériel, signalétique…")}${ta("eno","Notes","note","")}</div>
<div class="mact">${edit&&rw?`<button class="btn ko" onclick="evDel()">Supprimer</button><button class="btn" onclick="evMod({dup:'${o.id}'})">Dupliquer</button>`:""}<span class="sp"></span><button class="btn" onclick="closeMod()">${rw?"Annuler":"Fermer"}</button>${rw?`<button class="btn pri" onclick="evSave()">Enregistrer</button>`:""}</div>`)}
function evCur(){return{title:mv("et"),kind:mv("ek"),status:mv("eu"),start:mv("mds"),end:mv("mde"),st:mv("est"),et:mv("eet"),att:mv("eat"),org:mv("eo"),hr:mv("ehr"),fil:mv("efi"),oth:mv("eot"),note:mv("eno"),sel:ckd(),id:PM&&PM.evId}}
async function evSave(){const c=evCur(),pid=mv("mp"),p=S.pools.find(x=>x.id==pid);if(!c.title.trim())return toast("⚠️ Indiquez un titre.");if(!c.start||!c.end||c.end<c.start)return toast("⚠️ Dates invalides.");
const att=c.att.trim()===""?null:parseInt(c.att,10);if(att!==null&&(isNaN(att)||att<0||att>100000))return toast("⚠️ Public attendu invalide.");
const all=!c.sel.length||c.sel.length>=p.basins.length,a={p_id:c.id||null,p_pool:pid,p_title:c.title.trim(),p_kind:c.kind,p_start:c.start,p_end:c.end,p_start_time:c.st||null,p_end_time:c.et||null,p_basins:all?[]:c.sel,p_attendance:att,p_organizer:c.org.trim(),p_hr:c.hr,p_filtration:c.fil,p_other:c.oth,p_status:c.status,p_note:c.note};
closeMod();if(await act("event_save",a))toast("Événement enregistré")}
async function evDel(){const id=PM&&PM.evId;if(!id||!confirm("Supprimer cet événement ?"))return;closeMod();if(await act("event_delete",{p_id:id}))toast("Événement supprimé")}
function vEvt(){const Q=pset(EF,vis()),ids=new Set(Q.map(p=>p.id)),t=today();if(!okSel(EF,vis()))EF="all";
let L=S.evt.filter(e=>ids.has(e.pid)&&(!EK||e.kind==EK));L=EP=="up"?L.filter(e=>e.end>=t):EP=="past"?L.filter(e=>e.end<t):L;L.sort((a,b)=>(a.start+(a.st||""))<(b.start+(b.st||""))?-1:1);if(EP=="past")L.reverse();
const mon={};L.forEach(e=>(mon[e.start.slice(0,7)]=mon[e.start.slice(0,7)]||[]).push(e));
const card=e=>{const p=S.pools.find(x=>x.id==e.pid),cur=e.start<=t&&e.end>=t&&e.status!="annule",bn=e.bids.length?e.bids.map(i=>(bas(i)||{b:{name:"?"}}).b.name).join(", "):"tous les bassins",d=new Date(e.start+"T00:00"),c=EVC[e.kind]||EVC.Autre,pl=(l,x)=>x?`<div class="evp"><b>${l}</b> ${esc(x)}</div>`:"";
return`<div class="evc${e.status=="annule"?" cx":""}" style="--c:${c}" tabindex="0" role="button" onclick="evMod({id:'${e.id}'})" onkeydown="if(event.key=='Enter')evMod({id:'${e.id}'})"><div class="evd"><b>${d.getDate()}</b><span>${MN[d.getMonth()]}</span></div><div class="evm"><div class="evt"><span class="evtt">${esc(e.title)}</span><span class="evk">${esc(e.kind)}</span><span class="evs s-${e.status}">${EVS[e.status]}</span>${cur?'<span class="evn">En cours</span>':""}</div>
<div class="mu">${evPer(e)} · ${esc(p.name)} · ${esc(bn)}${e.att!=null?" · "+e.att+" pers.":""}${e.org?" · "+esc(e.org):""}</div>${pl("👥 RH",e.hr)}${pl("💧 Filtration",e.fil)}${pl("➕ Autres",e.oth)}</div></div>`};
const ml=k=>{const d=new Date(k+"-01T00:00");return d.toLocaleDateString("fr-FR",{month:"long",year:"numeric"})};
return`<div class="card ptool"><div class="ptr">${canE()?`<button class="btn pri" onclick="evMod()">＋ Nouvel événement</button>`:""}<label class="mu psel">${selLbl()} <select onchange="EF=this.value;render()">${poolOpts(vis(),EF,"Toutes les piscines")}</select></label><label class="mu psel">Type <select onchange="EK=this.value;render()"><option value="">Tous</option>${EVK.map(([k])=>`<option ${k==EK?"selected":""}>${k}</option>`).join("")}</select></label>
<span class="pseg" role="group" aria-label="Période">${[["up","À venir"],["past","Passés"],["all","Tous"]].map(([k,l])=>`<button class="${k==EP?"on":""}" onclick="EP='${k}';render()">${l}</button>`).join("")}</span></div>
<p class="mu" style="margin:6px 0 0">Un événement n’entraîne pas de fermeture : la piscine reste ouverte, avec un dispositif spécial (gestion RH, protocole de filtration…). Il apparaît aussi dans le Planning et en Supervision le jour J.</p></div>
${Object.keys(mon).map(k=>`<div class="card"><h2 style="text-transform:capitalize">${ml(k)} <span class="mu">· ${mon[k].length}</span></h2><div class="evl">${mon[k].map(card).join("")}</div></div>`).join("")||`<div class="card"><p class="mu">Aucun événement ${EP=="up"?"à venir":EP=="past"?"passé":""}${EK?" de ce type":""}.</p></div>`}`}
let DP="all",DPER=90;
const fH=h=>h<1?Math.max(1,Math.round(h*60))+" min":h<48?String(Math.round(h*10)/10).replace(".",",")+" h":String(Math.round(h/24*10)/10).replace(".",",")+" j";
const tp=t=>`data-tip="${esc(t)}" tabindex="0"`;
const nice=mx=>{let k=1;for(;;k*=10){for(const m of [1,2,5]){const st=m*k/10>=1?m*k/10:0;if(st>=1&&Math.ceil(mx/st)<=5)return{step:st,top:st*Math.max(2,Math.ceil(mx/st))}}if(k>1e7)return{step:1,top:Math.max(2,mx)}}};
const hbars=(it,unit)=>{if(!it.length)return`<p class="mu">Aucune donnée sur la période.</p>`;const{step,top}=nice(Math.max(...it.map(i=>i.v))),n=top/step,tk=Array.from({length:n+1},(_,k)=>k*step);
return`<div class="hb" style="--n:${n}">${unit?`<div class="xcu">${unit}</div>`:""}${it.map(i=>{const w=i.v/top*100;return`<div class="hbr" ${tp(i.tip)}><span class="hbl" title="${esc(i.l)}">${esc(i.l)}</span><span class="hbt"><i class="bar" style="width:${Math.max(1.5,w)}%"></i><b class="${w>88?"in":""}" style="${w>88?`right:calc(100% - ${w}% + 6px)`:`left:${Math.max(1.5,w)}%`}">${i.v}</b></span></div>`}).join("")}<div class="hbr hbx"><span></span><span class="hbt2">${tk.map(t=>`<em style="left:${t/top*100}%">${t}</em>`).join("")}</span></div></div>`};
const cols=(it,c,unit)=>{const{step,top}=nice(Math.max(1,...it.map(i=>i.v))),n=top/step,tk=Array.from({length:n+1},(_,k)=>k*step);
return`<div class="cl" style="--c:${c}">${unit?`<div class="xcu">${unit}</div>`:""}<div class="clg"><div class="cly">${tk.map(t=>`<em style="bottom:${t/top*100}%">${t}</em>`).join("")}</div><div class="clp">${tk.map(t=>`<u style="bottom:${t/top*100}%"></u>`).join("")}${it.map(i=>`<div class="clc" ${tp(i.tip)}><span class="clv">${i.v?i.v:""}</span><i class="bar" style="height:${i.v?Math.max(1.5,i.v/top*100):0}%"></i></div>`).join("")}</div></div><div class="clx"><span></span><div class="cll">${it.map(i=>`<span>${esc(i.l)}</span>`).join("")}</div></div></div>`};
function vDash(){const Q=vis();if(!okSel(DP,Q))DP="all";
const one=DP!="all"&&!DP.startsWith("s:")?Q.find(p=>p.id==DP):Q.length==1?Q[0]:null,sc=one?[one]:pset(DP,Q),ids=new Set(sc.map(p=>p.id)),B=sc.flatMap(p=>p.basins);
const sel=`<div class="card dfl"><label>${selLbl()} <select onchange="DP=this.value;render()">${Q.length>1?poolOpts(Q,DP,ME.role=="etab"?"Toutes mes piscines":"Toutes les piscines"):poolOpts(Q,Q[0]?Q[0].id:"all","").replace(/<option value="all"[^>]*><\/option>/,"")}</select></label>
<label>Période <select onchange="DPER=+this.value;render()">${[[30,"30 derniers jours"],[90,"3 derniers mois"],[180,"6 derniers mois"],[365,"12 derniers mois"]].map(([v,l])=>`<option value="${v}" ${v==DPER?"selected":""}>${l}</option>`).join("")}</select></label></div>`;
const now=Date.now(),t1=now,t0=now-DPER*864e5,tp0=t0-DPER*864e5,dur=e=>((e.end?new Date(e.end).getTime():now)-new Date(e.start).getTime())/36e5;
const U=S.ev.filter(e=>e.kind=="u"&&ids.has(e.pid)),E=U.filter(e=>{const t=new Date(e.start).getTime();return t>=t0&&t<=t1}),nPrev=U.filter(e=>{const t=new Date(e.start).getTime();return t>=tp0&&t<t0}).length;
const hs=E.map(dur),tot=hs.reduce((a,b)=>a+b,0),avg=E.length?tot/E.length:0,touched=new Set(E.map(e=>e.bid)).size;
/* aujourd'hui */
const c={ok:0,ko:0,pl:0,na:0};B.forEach(b=>c[st(b).k]++);const nb=B.length||1;
const TD=[["ok","✅ Ouverts",c.ok],["ko","⛔ Fermés (non prévu)",c.ko],["pl","📅 Fermés (planifié)",c.pl],["na","❔ Non déclarés",c.na]];
const today=`<div class="card"><h2>Aujourd’hui · ${B.length} bassin${B.length>1?"s":""}</h2><div class="dtd"><div class="dhero"><b>${Math.round(c.ok/nb*100)} %</b><span>des bassins ouverts</span></div><div class="dseg"><div class="segbar">${TD.filter(x=>x[2]).map(([k,l,n])=>`<i class="sg-${k}" style="flex:${n}" ${tp(l+" : "+n)}></i>`).join("")}</div><div class="seglg">${TD.map(([k,l,n])=>`<span><i class="sg-${k}"></i>${l} <b>${n}</b></span>`).join("")}</div></div></div></div>`;
/* indicateurs de la période */
const cmp=DPER*2<=395,dl=cmp?E.length-nPrev:0,delta=!cmp?"":nPrev||E.length?(dl==0?"= à la période précédente":`${dl>0?"▲ +":"▼ −"}${Math.abs(dl)} vs période précédente (${nPrev})`):"Aucune fermeture";
const kpi=`<div class="dk"><div class="kpi"><small>Fermetures non prévues</small><b>${E.length}</b><span class="${dl>0?"c-ko":dl<0?"c-ok":"mu"}">${delta}</span></div>
<div class="kpi"><small>Bassins touchés</small><b>${touched} / ${B.length}</b><span class="mu">au moins une fermeture</span></div>
<div class="kpi"><small>Durée cumulée</small><b>${fH(tot)}</b><span class="mu">de fermeture non prévue</span></div>
<div class="kpi"><small>Durée moyenne</small><b>${E.length?fH(avg):"–"}</b><span class="mu">par fermeture</span></div></div>`;
/* évolution */
const wk=DPER<=90,bk=[],keyOf=d=>{const x=new Date(d);if(wk){const w=(x.getDay()+6)%7;x.setDate(x.getDate()-w);x.setHours(0,0,0,0);return x.getTime()}return new Date(x.getFullYear(),x.getMonth(),1).getTime()};
for(let d=new Date(keyOf(t0));d.getTime()<=t1;wk?d.setDate(d.getDate()+7):d.setMonth(d.getMonth()+1))bk.push({k:d.getTime(),n:0,h:0});
E.forEach(e=>{const b=bk.find(x=>x.k==keyOf(e.start));if(b){b.n++;b.h+=dur(e)}});
const evo=bk.map((b,i)=>{const d=new Date(b.k);return{v:b.n,l:wk?(i%2==0||bk.length<8?String(d.getDate()).padStart(2,"0")+"/"+String(d.getMonth()+1).padStart(2,"0"):""):MN[d.getMonth()],tip:(wk?"Semaine du "+d.toLocaleDateString("fr-FR"):d.toLocaleDateString("fr-FR",{month:"long",year:"numeric"}))+"\n"+b.n+" fermeture"+(b.n>1?"s":"")+(b.n?" · "+fH(b.h):"")}});
/* motifs, piscines/bassins */
const grp=(f,tipf)=>{const m={};E.forEach(e=>{const k=f(e);(m[k]=m[k]||{n:0,h:0}).n++;m[k].h+=dur(e)});return Object.entries(m).sort((a,b)=>b[1].n-a[1].n||b[1].h-a[1].h).slice(0,8).map(([k,x])=>({l:k,v:x.n,tip:k+"\n"+x.n+" fermeture"+(x.n>1?"s":"")+" · "+fH(x.h)}))};
const byM=grp(e=>e.motif),byP=one?grp(e=>bas(e.bid).b.name):grp(e=>S.pools.find(p=>p.id==e.pid).name);
/* durées, jours de semaine */
const DB=[["< 4 h",0,4],["4 h – 1 j",4,24],["1 – 3 j",24,72],["> 3 j",72,1e9]],dd=DB.map(([l,a,b])=>{const n=hs.filter(h=>h>=a&&h<b).length;return{v:n,l,tip:l+"\n"+n+" fermeture"+(n>1?"s":"")}});
const JS=["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"],jw=JS.map((l,i)=>{const n=E.filter(e=>(new Date(e.start).getDay()+6)%7==i).length;return{v:n,l,tip:["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"][i]+"\n"+n+" fermeture"+(n>1?"s":"")}});
/* fermetures planifiées à venir : journées de bassins fermées par mois */
const m0=new Date(new Date().getFullYear(),new Date().getMonth(),1),pm=[];
for(let i=0;i<13;i++){const a=new Date(m0.getFullYear(),m0.getMonth()+i,1),b=new Date(m0.getFullYear(),m0.getMonth()+i+1,1);let n=0;
S.ev.filter(e=>e.kind=="p"&&ids.has(e.pid)).forEach(e=>{const s=Math.max(a,new Date(e.start+"T00:00")),f=Math.min(b,new Date(new Date(e.end+"T00:00").getTime()+864e5));if(f>s)n+=Math.round((f-s)/864e5)});
pm.push({v:n,l:MN[a.getMonth()],tip:a.toLocaleDateString("fr-FR",{month:"long",year:"numeric"})+"\n"+n+" journée"+(n>1?"s":"")+" de bassin fermée"+(n>1?"s":"")})}
/* dernières fermetures */
const last=[...U].sort((a,b)=>new Date(b.start)-new Date(a.start)).slice(0,8);
const tbl=last.length?`<div class="sc"><table><thead><tr><th>Début</th><th>Piscine / bassin</th><th>Motif</th><th>Durée</th></tr></thead><tbody>${last.map(e=>{const r=bas(e.bid);return`<tr><td>${fd(e.start)}</td><td>${esc(r?r.p.name+" / "+r.b.name:"")}</td><td>${esc(e.motif)}</td><td>${e.end?fH(dur(e)):'<span class="tag t-ko">en cours</span>'}</td></tr>`}).join("")}</tbody></table></div>`:'<p class="mu">Aucune fermeture non prévue.</p>';
const unitW=wk?"par semaine":"par mois";
return sel+today+kpi+`<div class="two dgrid">
<div class="card"><h2>Fermetures non prévues ${unitW}</h2>${cols(evo,"var(--ac)","Nombre de fermetures")}</div>
<div class="card"><h2>Par motif</h2>${hbars(byM,"Nombre de fermetures")}</div>
<div class="card"><h2>${one?"Par bassin":"Par piscine"}</h2>${hbars(byP,"Nombre de fermetures")}</div>
<div class="card"><h2>Durée des fermetures</h2>${cols(dd,"var(--ac)","Nombre de fermetures")}</div>
<div class="card"><h2>Jour de début</h2>${cols(jw,"var(--ac)","Nombre de fermetures")}</div>
<div class="card"><h2>Fermetures planifiées à venir</h2><p class="mu" style="margin:0 0 6px">Par mois, sur les 13 prochains mois</p>${cols(pm,"var(--pl)","Journées de bassins fermées")}</div>
</div><div class="card"><h2>Dernières fermetures non prévues</h2>${tbl}</div>`}
/* info-bulle des graphiques */
(function(){const t=document.createElement("div");t.id="tip";t.hidden=true;document.body.appendChild(t);
const show=(el,x,y)=>{t.textContent=el.dataset.tip;t.hidden=false;const w=t.offsetWidth,h=t.offsetHeight;t.style.left=Math.max(6,Math.min(innerWidth-w-6,x+12))+"px";t.style.top=Math.max(6,y-h-12<6?y+16:y-h-12)+"px"};
document.addEventListener("pointermove",e=>{const el=e.target.closest&&e.target.closest("[data-tip]");el?show(el,e.clientX,e.clientY):t.hidden=true});
document.addEventListener("pointerdown",e=>{const el=e.target.closest&&e.target.closest("[data-tip]");el?show(el,e.clientX,e.clientY):t.hidden=true});
document.addEventListener("focusin",e=>{const el=e.target.closest&&e.target.closest("[data-tip]");if(el){const r=el.getBoundingClientRect();show(el,r.left+r.width/2,r.top)}});
document.addEventListener("focusout",()=>{t.hidden=true})})();
let LX=new Set(),LO=innerWidth>700;
const logSec=(k,on)=>{vis().filter(p=>k=="-"?noSec(p):p.sid==k).forEach(p=>on?LX.delete(p.id):LX.add(p.id));render()},
logToggle=(id,on)=>{on?LX.delete(id):LX.add(id);render()},logAll=on=>{LX=on?new Set():new Set(vis().map(p=>p.id));render()};
function vLog(){const Q=vis(),mine=new Set(Q.map(p=>p.id));[...LX].forEach(id=>{if(!mine.has(id))LX.delete(id)});
const okP=pid=>pid?(mine.has(pid)&&!LX.has(pid)):true,n=Q.filter(p=>!LX.has(p.id)).length;
const flt=`<details class="card lf" ${LO?"open":""} ontoggle="LO=this.open"><summary><b>Piscines affichées</b> <span class="tag t-${n==Q.length?"ok":n?"pl":"ko"}">${n} / ${Q.length}</span></summary>
<div class="lfb"><button class="btn sm" onclick="logAll(true)">Tout sélectionner</button><button class="btn sm" onclick="logAll(false)">Aucune</button></div>
${(()=>{const pc=p=>`<label class="lfc"><input type="checkbox" ${LX.has(p.id)?"":"checked"} onchange="logToggle('${p.id}',this.checked)"><span>${esc(p.name)}</span></label>`,g=groups(Q);
return g.some(x=>x.s)?g.map(x=>{const k=x.s?x.s.id:"-",m=x.P.filter(p=>!LX.has(p.id)).length;return`<div class="lfgr"><label class="lfc lfs"><input type="checkbox" ${m==x.P.length?"checked":""} onchange="logSec('${k}',this.checked)"><b>${x.s?esc(x.s.name):"Sans secteur"}</b><span class="mu">${m} / ${x.P.length}</span></label><div class="lfg">${x.P.map(pc).join("")}</div></div>`}).join(""):`<div class="lfg">${Q.map(pc).join("")}</div>`})()}
</details>`;
const E=S.ev.filter(e=>e.kind=="u"&&okP(e.pid)).sort((a,b)=>a.start<b.start?1:-1),A=S.log.filter(l=>okP(l.pid));
return flt+`<div class="card"><h2>Fermetures non prévues <span class="mu">(${E.length})</span></h2><div class="ls">${E.slice(0,100).map(e=>{const x=bas(e.bid);return`<div class="row"><span class="n"><b>${esc(x.p.name)} / ${esc(x.b.name)}</b> · ${esc(e.motif)}${e.note?" · "+esc(e.note):""}<br><span class="mu">Début ${fd(e.start)} · ${e.end?"fin "+fd(e.end):"en cours"}</span></span>${tag({k:e.end?"na":"ko",l:e.end?"Clos":"En cours"})}</div>`}).join("")||'<p class="mu">Aucune fermeture pour cette sélection.</p>'}</div></div>
<div class="card"><h2>Historique des actions <span class="mu">(${Math.min(A.length,100)})</span></h2><div class="ls">${A.slice(0,100).map(l=>`<div class="row"><span class="mu" style="width:115px">${fd(l.t)}</span><span class="n">${esc(l.who)} — ${esc(l.msg)}</span></div>`).join("")||'<p class="mu">Aucune action pour cette sélection.</p>'}</div></div>`}
let PKR=null;
const monthsAgo=(d,n)=>{const x=new Date(d);x.setMonth(x.getMonth()+n);return x};
function lcTag(t){if(!t)return'<span class="mu">Jamais</span>';const d=new Date(t),now=new Date();const c=monthsAgo(d,6)<now?"lc-r":monthsAgo(d,1)<now?"lc-o":"";
return`<span class="${c}" ${c?`title="${c=="lc-r"?"Plus de 6 mois":"Plus d’un mois"} sans connexion"`:""}>${c?(c=="lc-r"?"🔴 ":"🟠 "):""}${fd(t)}</span>`}
function openPk(uid,el){const r=el.getBoundingClientRect();PKR=PKR&&PKR.uid==uid?null:{uid,x:r.left,y:r.bottom};render()}
const closePk=()=>{PKR=null;render()};
async function setPools(uid,all){const{error}=await(all?sb.from("pool_managers").upsert(S.pools.map(p=>({user_id:uid,pool_id:p.id})),{onConflict:"user_id,pool_id",ignoreDuplicates:true}):sb.from("pool_managers").delete().eq("user_id",uid));if(error)toast("⚠️ "+error.message);await reload()}
function vUsers(){const U=[...S.users].sort((a,b)=>(a.role=="en_attente"?0:1)-(b.role=="en_attente"?0:1)||a.created_at.localeCompare(b.created_at));
const opts=cur=>Object.entries(ROLE).filter(([k])=>ME.role=="admin"||k!="admin"||cur=="admin").map(([k,l])=>`<option value="${k}" ${k==cur?"selected":""}>${l}</option>`).join("");
const np=S.users.filter(u=>u.role=="en_attente").length,LS=S.ls||{};
const row=u=>{const mine=S.mgr.filter(m=>m.user_id==u.id).map(m=>m.pool_id),self=u.id==ME.id,st=LS[u.id]||{};
const names=S.pools.filter(p=>mine.includes(p.id)).map(p=>p.name);
const pc=u.role=="etab"?`<td class="pkcell ${PKR&&PKR.uid==u.id?"on":""}" tabindex="0" role="button" aria-haspopup="listbox" aria-label="Choisir les piscines de ${esc(u.full_name||u.email)}" onclick="openPk('${u.id}',this)" onkeydown="if(event.key=='Enter'||event.key==' '){event.preventDefault();openPk('${u.id}',this)}">${names.length?names.map(n=>`<span class="chip">${esc(n)}</span>`).join(""):'<span class="mu">Choisir…</span>'}</td>`:"<td></td>";
return`<tr class="${u.role=="en_attente"?"pend":""}"><td class="un"><b>${esc(u.full_name||u.email)}</b>${self?" (vous)":""}<br><span class="mu">${esc(u.email)}</span></td>
<td><select onchange="setRole('${u.id}',this.value)" ${self||(u.role=="admin"&&ME.role!="admin")?"disabled":""} ${u.role=="admin"&&ME.role!="admin"?'title="Droits d’un administrateur : modification réservée aux administrateurs"':""}>${opts(u.role)}</select></td>${pc}
<td class="nw">${lcTag(st.last)}</td><td class="num">${st.n==null?'<span class="mu">–</span>':st.n}</td></tr>`};
const pu=PKR&&S.users.find(u=>u.id==PKR.uid),mineP=pu?new Set(S.mgr.filter(m=>m.user_id==pu.id).map(m=>m.pool_id)):null;
const pop=pu?`<div class="pkpop" role="listbox" aria-multiselectable="true" style="left:${Math.max(8,Math.min(PKR.x,innerWidth-336))}px;top:${Math.max(8,Math.min(PKR.y+4,innerHeight-340))}px"><div class="pkh"><b>${esc(pu.full_name||pu.email)}</b><button class="btn sm" onclick="closePk()">Fermer</button></div><div class="pkb"><button class="btn sm" onclick="setPools('${pu.id}',true)">Tout sélectionner</button><button class="btn sm" onclick="setPools('${pu.id}',false)">Aucune</button></div><div class="pkl">${S.pools.map(p=>`<label class="pk"><input type="checkbox" ${mineP.has(p.id)?"checked":""} onchange="togglePool('${pu.id}','${p.id}',this.checked)">${esc(p.name)}</label>`).join("")}</div></div>`:"";
return`<div class="card"><h2>Utilisateurs${np?` <span class="tag t-ko">${np} en attente</span>`:""}</h2><p class="mu" style="margin:0 0 6px">Validez les nouveaux comptes en leur attribuant un rôle. Un responsable d’établissement ne voit et ne déclare que sur les piscines qui lui sont rattachées (cliquez dans la colonne Piscines pour les choisir). <b>Les administrateurs doivent activer la double authentification (obligatoire, non désactivable).</b>${ME.role=="admin"?"":" <b>Vous ne pouvez ni nommer d’administrateur ni modifier les droits d’un administrateur.</b>"}</p>
<div class="tw"><table class="utb"><thead><tr><th>Utilisateur</th><th>Rôle</th><th>Piscines</th><th>Dernière connexion</th><th>Connexions<br><span class="mu">30 jours</span></th></tr></thead><tbody>${U.map(row).join("")}</tbody></table></div>
<p class="mu" style="margin:8px 0 0;font-size:12px">Dernière connexion : <span class="lc-o">orange</span> au-delà d’un mois, <span class="lc-r">rouge</span> au-delà de 6 mois. Les connexions sont comptées sur 30 jours glissants (une par session, historique conservé 12 mois).</p></div>${pop}`}
document.addEventListener("click",e=>{if(PKR&&!e.target.closest(".pkpop,.pkcell")){PKR=null;render()}});
window.addEventListener("scroll",e=>{if(PKR&&!(e.target.closest&&e.target.closest(".pkpop"))){PKR=null;render()}},true);
let atab="users";
function vAdmin(){const np=S.users.filter(u=>u.role=="en_attente").length;
const sub=[["users","Utilisateurs"+(np?` (${np})`:"")],["pools","Piscines"]].map(([k,l])=>`<button class="btn ${atab==k?"pri":""}" onclick="atab='${k}';render()">${l}</button>`).join(" ");
return`<div class="row" style="border:0;gap:8px;padding:0 0 10px">${sub}</div>`+(atab=="pools"?vPools():vUsers())}
function vPools(){const inp=(v,cb,w)=>`<input value="${esc(v)}" maxlength="100" style="${w}" onchange="${cb}">`;
const nb=id=>S.all.filter(p=>p.sector_id==id).length;
return`<div class="card fm"><h2>Secteurs</h2><p class="mu" style="margin:0 0 6px">Un secteur regroupe plusieurs piscines (groupes de l’écran Supervision, filtres). Rattachez chaque piscine à son secteur dans sa fiche ci-dessous.</p>
<div class="secl">${S.sectors.map(x=>`<div class="secb">${inp(x.name,`updSector('${x.id}','name',this.value)`,"width:150px;font-weight:600")}<span class="mu nw">${nb(x.id)} piscine${nb(x.id)>1?"s":""}</span></div>`).join("")}</div></div>
<div class="plist">${S.all.map(p=>{const ed=EDP.has(p.id),ro=ed?"":" readonly";return`<details class="card pdet" ${OPB.has("P"+p.id)?"open":""} ontoggle="bTog('P${p.id}',this.open)"${p.active?"":' style="opacity:.6"'}>
<summary class="psum"><b>${esc(p.name)}</b><span class="mu"> · ${esc(p.city||"—")}</span><button class="pen${ed?" on":""}" title="${ed?"Terminer la modification":"Modifier cette piscine"}" aria-label="${ed?"Terminer la modification":"Modifier cette piscine"}" aria-pressed="${ed}" onclick="event.preventDefault();event.stopPropagation();pEdit('${p.id}')">✎</button></summary>
<div class="cfr pe">${cfI("Nom de la piscine",p.name,`updPool('${p.id}','name',this.value)`,!ed,{m:100,c:"w3",req:1})}<select class="cf w2${p.sector_id?"":" need"}" aria-label="Secteur" title="Secteur"${ed||!p.sector_id?"":" disabled"} onchange="updPool('${p.id}','sector_id',this.value)"><option value="">Secteur</option>${S.sectors.map(x=>`<option value="${x.id}" ${x.id==p.sector_id?"selected":""}>${esc(x.name)}</option>`).join("")}</select>${cfI("Réf. compta",p.accounting_ref||"",`updPool('${p.id}','accounting_ref',this.value)`,!ed,{m:40,c:"w1"})}${p.active||!ed?"":`<button class="btn sm" onclick="updPool('${p.id}','active',true)">Réactiver</button>`}</div>
${pAdm(p,ed)}
${p.basins.map(b=>bRow(b,ed,ME.role=="admin")).join("")}
${ed?`<div class="cfr"><input class="cf w3" id="nb-${p.id}" maxlength="100" placeholder="Nouveau bassin"><button class="btn sm" onclick="addBasin('${p.id}')">+ Bassin</button></div>`:""}</details>`}).join("")}</div>`}
/* ===== P.O.S.S. : Plan d'Organisation de la Surveillance et des Secours =====
   Brouillon unique par piscine, enregistré champ par champ (poss_patch) ; « Publier » fige une version numérotée.
   Contenu : fields{…}, bassins[], materiel[], sections[], images{bloc:[…]}. En-tête / pied de page / logo : table poss_settings. */
const TPL0={fields:{
txt_personnel:"Surveillance assurée exclusivement par du personnel titulaire du diplôme requis (MNS ou équivalent, BNSSA selon la réglementation applicable), à jour de sa carte professionnelle et de sa formation aux premiers secours (PSE1 / PSE2 ou équivalent, recyclage régulier).\nLes diplômes et attestations sont tenus à la disposition de l’autorité de contrôle.",
txt_surveillance:"- Les surveillants sont affectés exclusivement à la surveillance : aucune autre tâche (entretien, accueil, animation) pendant leur poste.\n- Les postes de surveillance permettent de voir en permanence l’ensemble du plan d’eau, y compris le fond, sans angle mort.\n- Les surveillants se relaient à intervalles réguliers pour préserver leur vigilance ; les pauses sont organisées sans jamais laisser un bassin sans surveillance.\n- Un surveillant est présent en permanence au bord de chaque bassin ouvert au public.\n- Le surveillant dispose d’un sifflet et d’une tenue le rendant identifiable.\n- Le règlement intérieur et les consignes de sécurité sont affichés à l’entrée et aux abords des bassins.",
alerte_moyens:"Téléphone fixe relié au réseau extérieur, accessible en permanence, et téléphone portable du responsable de bassin.",
alerte_acces:"Accès des véhicules de secours par l’entrée principale, libre de tout obstacle pendant l’ouverture. Un agent est chargé d’ouvrir le portail et de guider les secours.",
alerte_rdv:"Entrée principale de l’établissement ; un agent accueille les secours et les conduit jusqu’au bassin.",
txt_alerte:"Après chaque intervention, l’événement est consigné (main courante / registre de sécurité) et le responsable d’établissement est informé sans délai."},
materiel:[["dae","Défibrillateur (DAE)"],["o2","Oxygénothérapie"],["brancard","Brancard / plan dur"],["bouees","Bouées, perches et gaffes"],["trousse","Trousse de secours"],["reanim","Matériel de réanimation (insufflateur, aspirateur de mucosités)"],["couv","Couverture de survie"],["sifflet","Sifflet / signal sonore d’alerte"],["tel","Téléphone / moyen d’alerte"]].map(([id,label])=>({id,label,pos:"",base:true})),
sections:[{id:"conduite",title:"Conduite à tenir en cas d’accident",body:"**Noyade ou malaise d’un baigneur :**\n- Le surveillant témoin donne l’alerte au sifflet ; les autres surveillants font évacuer le bassin.\n- Sauvetage et dégagement de la victime hors de l’eau.\n- Bilan, puis réanimation cardio-pulmonaire et utilisation du défibrillateur (DAE) si nécessaire ; oxygénothérapie.\n- Appel des secours : **15** (SAMU), **18** (pompiers) ou **112**, en précisant l’adresse, la nature de l’accident et le nombre de victimes.\n- Un agent attend et guide les secours.\n- Information du responsable d’établissement ; rédaction de la main courante."},
{id:"evac",title:"Évacuation et situations particulières",body:"- **Évacuation du bassin** au signal sonore : sortie de l’eau, regroupement des usagers au point de rassemblement.\n- **Incendie** : alarme, évacuation du bâtiment, accueil des pompiers.\n- **Orage** : évacuation des bassins extérieurs.\n- **Pollution de l’eau** (accident fécal, vomi, produit chimique) : évacuation du bassin concerné et information du responsable.\n- **Intrusion / comportement dangereux** : information du responsable, appel du 17 si nécessaire.\nInsérez les plans d’évacuation en image."},
{id:"formation",title:"Formation, exercices et entraînements",body:"- Exercices de sauvetage et d’évacuation réalisés régulièrement (fréquence à préciser) et consignés dans un registre.\n- Maintien des acquis des surveillants : entraînement aux gestes de réanimation et à l’utilisation du DAE.\n- Registre des formations et recyclages tenu à jour."},
{id:"annexes",title:"Annexes",body:"Plan d’évacuation, plan des postes de surveillance, plan de situation, numéros utiles, affichages réglementaires, registre de sécurité."}].map(x=>({...x,images:[]}))};
const PS={tpl:false,meta:null,cfg:null,ts:0,pid:null,mode:"list",cur:null,vers:null,viewVer:null,busy:false,sv:"",pub:false,note:""},SU={};let SQ=Promise.resolve();
const canPoss=pid=>ME.role=="admin"||ME.role=="secteur"||(ME.role=="etab"&&ME.pools.includes(pid));
const canCfg=()=>ME.role=="admin"||ME.role=="secteur";
const clone=o=>JSON.parse(JSON.stringify(o)),tplC=()=>{const t=(PS.cfg&&PS.cfg.template)||{};return{fields:{...TPL0.fields,...(t.fields||{})},materiel:t.materiel||TPL0.materiel,sections:t.sections||TPL0.sections}},
seed=p=>{const t=clone(tplC());return{fields:t.fields,materiel:t.materiel,sections:t.sections,images:{},bassins:liveB(p)}},
PC_=()=>(PS.cur.content=PS.cur.content||{}),fld=k=>((PC_().fields||{})[k])||"";
const BK=["forme","long","larg","surf","vol","pmin","pmax","fmi","obs"],shL=v=>(SHAPES.find(x=>x[0]==v)||[])[1]||"";
const bRaw=p=>[...p.basins].filter(b=>b.active!==false).sort((a,b)=>a.sort-b.sort).map(b=>({id:b.id,nom:b.name,forme:b.shape||"",long:nfr(b.length_m),larg:nfr(b.width_m),surf:nfr(b.area_m2),vol:nfr(b.volume_m3!=null?b.volume_m3:volCalc(b)),pmin:nfr(b.depth_min),pmax:nfr(b.depth_max),fmi:b.fmi==null?"":String(b.fmi),obs:b.notes||""}));
/* valeur d'administration prioritaire ; si elle est vide, valeur saisie dans le POSS */
const liveB=p=>{const sv=(PS.cur&&PS.cur.content&&PS.cur.content.bassins)||[];return bRaw(p).map(b=>{const o=sv.find(x=>x.id==b.id)||{};BK.forEach(k=>{if(!b[k])b[k]=o[k]||""});return b})};
const admVal=(p,k)=>{if(!p)return"";const v={adresse:p.address,cp_ville:[p.postcode,p.city].filter(Boolean).join(" "),telephone:fmtTel(p.phone),email:p.email,resp_nom:p.manager_name,resp_tel:fmtTel(p.manager_phone),resp_email:p.manager_email,resp_adj:p.deputy_name,adj_tel:fmtTel(p.deputy_phone),adj_email:p.deputy_email}[k];return v||""};
const PTELK=["telephone","resp_tel","adj_tel"],ADMK=["adresse","cp_ville","telephone","email","resp_nom","resp_tel","resp_email","resp_adj","adj_tel","adj_email"],curP=()=>S.pools.find(x=>x.id==PS.pid);
const pbv=(id,k,v)=>{const L=PC_().bassins=PC_().bassins||[];let x=L.find(y=>y.id==id);if(!x){x={id};L.push(x)}x[k]=v;pSave({bassins:L})};
const matL=()=>PC_().materiel||(PC_().materiel=clone(tplC().materiel));
const secL=()=>PC_().sections||(PC_().sections=clone(tplC().sections));
const rid=()=>"x"+Math.random().toString(36).slice(2,8);
function pFmt(t){const L=String(t||"").split("\n"),o=[];let ul=null,pa=[];const fl=()=>{if(pa.length){o.push("<p>"+pa.join("<br>")+"</p>");pa=[]}if(ul){o.push("<ul>"+ul.join("")+"</ul>");ul=null}},
b=x=>esc(x).replace(/\*\*(.+?)\*\*/g,"<b>$1</b>");
for(const l of L){if(/^\s*[-•]\s+/.test(l)){if(pa.length){o.push("<p>"+pa.join("<br>")+"</p>");pa=[]}(ul=ul||[]).push("<li>"+b(l.replace(/^\s*[-•]\s+/,""))+"</li>")}else if(!l.trim())fl();else{if(ul){o.push("<ul>"+ul.join("")+"</ul>");ul=null}pa.push(b(l))}}fl();return o.join("")}
const fdt=d=>d?new Date(d+(String(d).length==10?"T12:00":"")).toLocaleDateString("fr-FR",{timeZone:"Europe/Paris"}):"";
function revTag(d){if(!d)return"";const o=d<today();return`<span class="tag t-${o?"ko":"ok"}">${o?"Révision dépassée":"Révision prévue"} : ${fdt(d)}</span>`}
const isDirty=m=>m&&(m.dirty||m.version==0||(m.published_at&&new Date(m.updated_at)-new Date(m.published_at)>2000));
function dirtyTag(m){return!m?"":m.version==0?'<span class="tag t-pl">Brouillon non publié</span>':isDirty(m)?'<span class="tag t-pl">Modifications non publiées</span>':""}
/* ---- chargement ---- */
async function possMeta(force){if(PS.loading||(!force&&PS.meta&&Date.now()-PS.ts<30000))return;PS.loading=true;
const[a,c]=await Promise.all([sb.from("poss_docs").select("pool_id,version,review_date,updated_at,updated_by_name,published_at"),sb.from("poss_settings").select("org_name,subtitle,footer,logo_path").eq("id",1).maybeSingle()]);PS.loading=false;
if(!a.error)PS.meta=Object.fromEntries((a.data||[]).map(d=>[d.pool_id,d]));else{toast("⚠️ "+a.error.message);if(!PS.meta)PS.meta={}}
if(!c.error&&c.data)PS.cfg=c.data;else if(!PS.cfg)PS.cfg={org_name:"",subtitle:"",footer:"",logo_path:null};PS.ts=Date.now();
if(tab=="poss")softRender()}
async function possOpen(pid,m){await SQ;PS.pid=pid;PS.mode="wait";PS.vers=null;PS.viewVer=null;PS.pub=false;PS.sv="";PS.cur=undefined;render();
const{data,error}=await sb.from("poss_docs").select("version,content,review_date,updated_at,updated_by_name,published_at,published_by_name").eq("pool_id",pid).maybeSingle();
if(error)toast("⚠️ "+error.message);PS.cur=data||(canPoss(pid)?{version:0,content:seed(S.pools.find(x=>x.id==pid)),review_date:null,updated_at:null,virtual:true}:null);
PS.mode=canPoss(pid)&&PS.cur?(m||"form"):"doc";render()}
const possBack=()=>{PS.tpl=false;SQ.then(()=>possMeta(true));PS.mode="list";PS.pid=null;render()};
/* ---- enregistrement automatique ---- */
function pStat(){const e=document.getElementById("pstat");if(!e)return;const d=document.getElementById("pdty");if(d&&PS.cur)d.innerHTML=dirtyTag(PS.cur.virtual&&!PS.cur.dirty?{version:0}:PS.cur);const m={saving:["⏳ Enregistrement…",""],ok:["✓ Enregistré","pok"],err:["⚠️ Non enregistré – ","perr"]}[PS.sv];e.className="pstat "+(m?m[1]:"");e.innerHTML=m?m[0]+(PS.sv=="err"?'<a href="#" onclick="pRetry();return false">réessayer</a>':""):""}
function pSave(patch){if(PS.tpl)return tplSave();const pid=PS.pid;if(PS.cur&&PS.cur.virtual){const c=PS.cur.content;patch={fields:c.fields||{},images:c.images||{},bassins:c.bassins,materiel:c.materiel,sections:c.sections,...patch};patch.fields={...c.fields,...(patch.fields||{})}}PS.sv="saving";pStat();
SQ=SQ.then(async()=>{const{error}=await sb.rpc("poss_patch",{p_pool:pid,p_patch:patch});if(pid!=PS.pid)return;
if(error){PS.sv="err";toast("⚠️ "+error.message)}else{PS.sv="ok";if(PS.cur){PS.cur.updated_at=new Date().toISOString();PS.cur.virtual=false;PS.cur.dirty=true}}pStat()});return SQ}
function tplSave(){PS.sv="saving";pStat();const c=PS.cur.content,t={fields:c.fields||{},materiel:c.materiel||[],sections:c.sections||[]},g=PS.cfg||{};
SQ=SQ.then(async()=>{const{error}=await sb.rpc("poss_settings_save",{p_org:g.org_name||"",p_subtitle:g.subtitle||"",p_footer:g.footer||"",p_logo:g.logo_path||null,p_template:t});
if(error){PS.sv="err";toast("⚠️ "+error.message)}else{PS.sv="ok";PS.cfg.template=clone(t)}pStat()});return SQ}
async function possTpl(){await SQ;PS.tplv=false;PS.tpl=true;PS.mode="tpl";PS.pid="__tpl";PS.sv="";PS.cur={version:0,content:clone(tplC()),review_date:null};render()}
function pRetry(){if(PS.tpl)return tplSave();const c=PC_();pSave({fields:c.fields||{},images:c.images||{},...(c.bassins?{bassins:c.bassins}:{}),...(c.materiel?{materiel:c.materiel}:{}),...(c.sections?{sections:c.sections}:{}),review_date:PS.cur.review_date||""})}
const pf=(k,v)=>{if(PTELK.includes(k)){v=String(v||"").trim();if(v&&!telOk(v)){toast("⚠️ Numéro de téléphone invalide (8 à 15 chiffres).");return fld(k)}v=fmtTel(v)}(PC_().fields=PC_().fields||{})[k]=v;pSave({fields:{[k]:v}});return v};
const prv=v=>{PS.cur.review_date=v||null;pSave({review_date:v||""})};
const pm=(i,f,v)=>{const L=matL();L[i][f]=v;pSave({materiel:L})};
const ps=(i,f,v)=>{const L=secL();L[i][f]=v;pSave({sections:L})};
const pAdd=(w)=>{if(w=="m"){matL().push({id:rid(),label:"",pos:"",base:!!PS.tpl});pSave({materiel:PC_().materiel})}
else{secL().push({id:rid(),title:"Nouvelle section",hint:"",body:"",images:[]});pSave({sections:PC_().sections})}render()};
const pDel=(w,i)=>{const L=w=="m"?matL():secL();if(!confirm("Supprimer "+(w=="m"?"ce matériel":"cette section")+" ?"))return;L.splice(i,1);pSave(w=="m"?{materiel:L}:{sections:L});render()};
const pMove=(i,d)=>{const L=secL(),j=i+d;if(j<0||j>=L.length)return;[L[i],L[j]]=[L[j],L[i]];pSave({sections:L});render()};
/* ---- images (compression systématique) ---- */
const pIm=k=>k.startsWith("s:")?((secL().find(x=>x.id==k.slice(2))||{}).images||[]):((PC_().images||{})[k]||[]);
function pImSave(k,arr){if(k.startsWith("s:")){const L=secL(),s=L.find(x=>x.id==k.slice(2));if(s){s.images=arr;pSave({sections:L})}}else{(PC_().images=PC_().images||{})[k]=arr;pSave({images:{[k]:arr}})}}
const piCap=(k,j,v)=>{const a=pIm(k);a[j].caption=v;pImSave(k,a)};
const piDel=(k,j)=>{const a=pIm(k);a.splice(j,1);pImSave(k,a);render()};
const piMove=(k,j,d)=>{const a=pIm(k),n=j+d;if(n<0||n>=a.length)return;[a[j],a[n]]=[a[n],a[j]];pImSave(k,a);render()};
const kb=n=>n>=1048576?(n/1048576).toFixed(1).replace(".",",")+" Mo":Math.round(n/1024)+" Ko";
function shrink(file,o={}){return new Promise((ok,ko)=>{const im=new Image(),u=URL.createObjectURL(file);im.onerror=()=>{URL.revokeObjectURL(u);ko(new Error("« "+file.name+" » n’est pas une image lisible"))};
im.onload=async()=>{URL.revokeObjectURL(u);const png=o.png&&/png/i.test(file.type),maxKb=(o.kb||350)*1024;let best=null;
const dims=png?[o.max||480,360,240]:[1600,1400,1200,1000,800],qs=png?[1]:[.8,.7,.6,.5,.4];
for(const d of dims){const r=Math.min(1,d/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=Math.max(1,Math.round(im.width*r));c.height=Math.max(1,Math.round(im.height*r));const x=c.getContext("2d");if(!png){x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height)}x.drawImage(im,0,0,c.width,c.height);
for(const q of qs){const b=await new Promise(r=>c.toBlob(r,png?"image/png":"image/jpeg",q));if(!b)continue;if(!best||b.size<best.size)best=b;if(b.size<=maxKb){return ok({blob:best,type:png?"png":"jpg",from:file.size})}}}
best?ok({blob:best,type:png?"png":"jpg",from:file.size}):ko(new Error("Compression impossible"))};im.src=u})}
async function piUp(k,inp){const fs=[...inp.files];inp.value="";if(!fs.length)return;const arr=pIm(k).slice();
if(arr.length+fs.length>12)return toast("⚠️ 12 images maximum par bloc.");PS.busy=true;render();let from=0,to=0;
try{for(const f of fs){if(!/^image\//.test(f.type))throw new Error("« "+f.name+" » n’est pas une image");if(f.size>30*1048576)throw new Error("« "+f.name+" » est trop volumineuse (30 Mo maximum)");
const r=await shrink(f),path=PS.pid+"/"+(crypto.randomUUID?crypto.randomUUID():Date.now()+rid())+".jpg";
const{error}=await sb.storage.from("poss").upload(path,r.blob,{contentType:"image/jpeg"});if(error)throw error;arr.push({path,caption:""});from+=r.from;to+=r.blob.size}
toast(`🖼️ Image${fs.length>1?"s":""} compressée${fs.length>1?"s":""} : ${kb(from)} → ${kb(to)}`)}
catch(e){toast("⚠️ "+(e.message||e))}pImSave(k,arr);PS.busy=false;render()}
/* ---- en-tête / pied de page communs ---- */
function cfgSave(){const c=PS.cfg;sb.rpc("poss_settings_save",{p_org:c.org_name||"",p_subtitle:c.subtitle||"",p_footer:c.footer||"",p_logo:c.logo_path||null}).then(({error})=>{if(error)toast("⚠️ "+error.message);else{const e=document.getElementById("cstat");if(e){e.textContent="✓ Enregistré"}}})}
const cfgSet=(f,v)=>{PS.cfg[f]=v;const e=document.getElementById("cstat");if(e)e.textContent="⏳ Enregistrement…";cfgSave()};
async function cfgLogo(inp){const f=inp.files[0];inp.value="";if(!f)return;if(!/^image\//.test(f.type))return toast("⚠️ Ce fichier n’est pas une image.");
try{const r=await shrink(f,{png:true,max:480,kb:250}),path="_config/logo-"+Date.now()+"."+(r.type=="png"?"png":"jpg"),{error}=await sb.storage.from("poss").upload(path,r.blob,{contentType:r.type=="png"?"image/png":"image/jpeg"});if(error)throw error;
PS.cfg.logo_path=path;cfgSave();toast("Logo enregistré ("+kb(r.blob.size)+")");render()}catch(e){toast("⚠️ "+(e.message||e))}}
const cfgNoLogo=()=>{PS.cfg.logo_path=null;cfgSave();render()};
const pLogo=()=>PS.cfg&&PS.cfg.logo_path?`<img class="plogo" data-p="${esc(PS.cfg.logo_path)}" alt="Logo">`:'<img class="plogo" src="logo.png" alt="Logo">';
/* ---- publication, historique ---- */
async function possPublish(){const note=(PS.note||"").trim();PS.busy=true;render();const pl=S.pools.find(x=>x.id==PS.pid);if(pl){PS.cur.content.bassins=liveB(pl);const af={};ADMK.forEach(k=>{const v=admVal(pl,k);if(v)af[k]=v});Object.assign(PS.cur.content.fields=PS.cur.content.fields||{},af);await pSave({bassins:PS.cur.content.bassins,fields:af})}const{data,error}=await sb.rpc("poss_publish",{p_pool:PS.pid,p_note:note});PS.busy=false;
if(error){toast("⚠️ "+error.message);return render()}toast(`✅ Version ${data} publiée`);PS.pub=false;PS.note="";PS.ts=0;await possOpen(PS.pid,"doc")}
async function possHist(){PS.mode="hist";PS.vers=undefined;render();const{data,error}=await sb.from("poss_versions").select("version,review_date,note,saved_at,saved_by_name").eq("pool_id",PS.pid).order("version",{ascending:false});
if(error)toast("⚠️ "+error.message);PS.vers=data||[];render()}
async function possVer(v){const{data,error}=await sb.from("poss_versions").select("version,content,review_date,saved_at,saved_by_name,note").eq("pool_id",PS.pid).eq("version",v).maybeSingle();
if(error||!data)return toast("⚠️ Version introuvable");PS.viewVer=data;PS.mode="oldver";render();scrollTo(0,0)}
async function possRestore(){const v=PS.viewVer;if(!v||!confirm(`Reprendre le contenu de la version ${v.version} comme brouillon ?\n\nLe brouillon actuel sera remplacé (les versions publiées sont conservées).`))return;
const{error}=await sb.rpc("poss_restore",{p_pool:PS.pid,p_version:v.version});if(error)return toast("⚠️ "+error.message);toast("Brouillon remplacé par la version "+v.version);await possOpen(PS.pid)}
function possPrint(){if(PS.mode!="doc"){PS.mode="doc";render()}const t=document.title,p=S.pools.find(x=>x.id==PS.pid);document.title="POSS – "+(p?p.name:"")+(PS.cur&&PS.cur.version?" – v"+PS.cur.version:"");setTimeout(()=>{window.print();setTimeout(()=>document.title=t,500)},350)}
/* ---- rendu du document ---- */
function possImgs(a,edit,k){return a&&a.length?`<div class="pimgs">${a.map((m,j)=>`<figure class="pfig"><img data-p="${esc(m.path)}" alt="${esc(m.caption||"Image du POSS")}" loading="lazy">${edit?`<input class="pcap" maxlength="300" placeholder="Légende (facultatif)" value="${esc(m.caption||"")}" onchange="piCap('${k}',${j},this.value)"><div class="pact noprint"><button class="btn sm" onclick="piMove('${k}',${j},-1)" aria-label="Déplacer avant">←</button><button class="btn sm" onclick="piMove('${k}',${j},1)" aria-label="Déplacer après">→</button><button class="btn sm" style="color:#c0392b" onclick="piDel('${k}',${j})" aria-label="Retirer l’image">✕</button></div>`:m.caption?`<figcaption>${esc(m.caption)}</figcaption>`:""}</figure>`).join("")}</div>`:""}
/* ---- champs texte avec gras : saisie visuelle (Ctrl+B / bouton G), stockage « **gras** » ---- */
const bd=t=>esc(t).replace(/\*\*(.+?)\*\*/g,"<b>$1</b>"),rteH=t=>bd(t).replace(/\n/g,"<br>");
const rte=(h,k,v,o={})=>`<div class="rte${o.one?" one":""}${o.c?" "+o.c:""}" contenteditable="true" role="textbox"${o.one?"":' aria-multiline="true"'} aria-label="${esc(o.l||k)}" spellcheck="true" data-f="${k}" data-h="${h}" data-o="${esc(v||"")}" data-max="${o.max||20000}" data-ph="${esc(o.ph||"")}" ${o.one?'data-one="1" ':""}style="${o.r?"min-height:"+(o.r*22+18)+"px":""}" onkeydown="rteKey(event)" onpaste="rtePaste(event)" onblur="rteBlur(this)">${rteH(v||"")}</div>`;
function rteGet(el){const seg=[];const bold=n=>{const t=n.tagName;if(t=="B"||t=="STRONG")return true;const w=n.style&&n.style.fontWeight;return w=="bold"||parseInt(w)>=600};
const walk=(n,b)=>{for(const c of n.childNodes){if(c.nodeType==3)seg.push([c.nodeValue.replace(/\u00a0/g," "),b]);else if(c.nodeType==1){if(c.tagName=="BR"){seg.push(["\n",false]);continue}const blk=/^(DIV|P|LI)$/.test(c.tagName);if(blk&&seg.length&&!/\n$/.test(seg[seg.length-1][0]))seg.push(["\n",false]);walk(c,b||bold(c))}}};
walk(el,false);let o="",cur="";const fl=()=>{if(cur.trim())o+=cur.replace(/^(\s*)(.*?)(\s*)$/,"$1**$2**$3");else o+=cur;cur=""};
for(const[t,b]of seg){if(b&&t!="\n")cur+=t;else{fl();o+=t}}fl();o=o.replace(/\n+$/,"");return el.dataset.one?o.replace(/\n/g," "):o}
function rteKey(e){if(e.key=="Enter"&&e.target.dataset.one)e.preventDefault()}
function rtePaste(e){e.preventDefault();let t=(e.clipboardData||window.clipboardData).getData("text/plain");if(e.target.dataset.one)t=t.replace(/\s*\n\s*/g," ");document.execCommand("insertText",false,t)}
function rteBlur(el){let v=rteGet(el);const m=+el.dataset.max;if(v.length>m){v=v.slice(0,m);toast("⚠️ Texte limité à "+m+" caractères")}if(v==el.dataset.o)return;el.dataset.o=v;const[fn,...a]=el.dataset.h.split("|");({pf,pm,ps,pbv,cfgSet})[fn](...a,v)}
const gras=()=>{document.execCommand("bold")};
const pNone='<span class="pnone">Non renseigné</span>',ml=t=>bd(t).replace(/\n/g,"<br>");
const kv=r=>`<table class="pkv">${r.map(([k,v])=>`<tr><th>${k}</th><td>${v||pNone}</td></tr>`).join("")}</table>`;
const num=s=>{const n=parseFloat(String(s||"").replace(",","."));return isNaN(n)?null:n};
const fm=n=>String(Math.round(n*100)/100).replace(".",",");
function possBody(c,p,meta,old){const F=c.fields||{},f=k=>(old?"":admVal(p,k))||F[k]||"",im=k=>possImgs((c.images||{})[k]||[],false),txt=k=>f(k).trim()?`<div class="pbody">${pFmt(f(k))}</div>`:"",
B=c.bassins||[],M=c.materiel||tplC().materiel,S_=c.sections||tplC().sections,
H=(n,t)=>`<h3>${n}. ${t}</h3>`,sum=B.reduce((a,b)=>a+(num(b.fmi)||0),0);let n=0;
const m1=v=>num(v)!=null?fm(num(v))+" m":pNone,sur=b=>{const s=num(b.surf),L=num(b.long),l=num(b.larg);return s?fm(s)+" m²":L&&l&&(!b.forme||b.forme=="rectangle")?fm(L*l)+" m²":""},vol=b=>num(b.vol)!=null?fm(num(b.vol))+" m³":pNone,
prof=b=>{const a=num(b.pmin),z=num(b.pmax);return a!=null&&z!=null&&a!=z?`${fm(Math.min(a,z))} à ${fm(Math.max(a,z))} m<br><i class="mu">variable</i>`:a!=null?fm(a)+" m":z!=null?fm(z)+" m":""};
const ver=meta.version?`Version ${meta.version}${old?" (ancienne version)":""} · ${fdt(meta.published_at||meta.saved_at)}${meta.published_by_name||meta.saved_by_name?" · "+esc(meta.published_by_name||meta.saved_by_name):""}`:"Brouillon non publié";
return`<div class="pdtitle"><div class="pdkick">Plan d’Organisation de la Surveillance et des Secours</div><h2>P.O.S.S. – ${esc(p.name)}</h2><p class="mu">${ver}${meta.review_date?" · Prochaine révision : "+fdt(meta.review_date):""}</p></div>
<section class="psec">${H(++n,"Présentation de l’établissement")}${kv([["Établissement",esc(p.name)],["Adresse",[f("adresse"),f("cp_ville")].filter(Boolean).map(bd).join("<br>")],["Téléphone",bd(f("telephone"))],["E-mail",esc(f("email"))],["Responsable de l’établissement",bd(f("resp_nom"))],["Téléphone du responsable",esc(f("resp_tel"))],["E-mail du responsable",esc(f("resp_email"))],["Responsable adjoint de l’établissement",bd(f("resp_adj"))],["Téléphone de l’adjoint",esc(f("adj_tel"))],["E-mail de l’adjoint",esc(f("adj_email"))],["Horaires d’ouverture au public",ml(f("horaires"))],["Fréquentation maximale instantanée (FMI)",(f("fmi_total")||(sum?fm(sum):""))?esc(f("fmi_total")||fm(sum))+" personnes":""]])}${txt("txt_presentation")}${im("presentation")}</section>
<section class="psec">${H(++n,"Bassins et équipements")}${B.length?`<table class="ptb"><thead><tr><th>Bassin</th><th>Forme</th><th>Longueur</th><th>Largeur</th><th>Surface</th><th>Volume</th><th>Profondeur</th><th>FMI</th><th>Observations</th></tr></thead><tbody>${B.map(b=>`<tr><td><b>${esc(b.nom||"")}</b></td><td>${esc(shL(b.forme))||pNone}</td><td>${m1(b.long)}</td><td>${m1(b.larg)}</td><td>${sur(b)||pNone}</td><td>${vol(b)}</td><td>${prof(b)||pNone}</td><td>${b.fmi?esc(b.fmi):pNone}</td><td>${ml(b.obs||"")}</td></tr>`).join("")}${B.length>1&&sum?`<tr class="ptot"><td colspan="7">Total</td><td colspan="2"><b>${fm(sum)}</b></td></tr>`:""}</tbody></table>`:`<p class="mu pempty">Aucun bassin renseigné.</p>`}${txt("txt_bassins")}${im("bassins")}</section>
<section class="psec">${H(++n,"Personnel de surveillance")}${kv([["Effectif minimal de surveillants",esc(f("eff_total"))],["dont MNS",esc(f("eff_mns"))],["dont BNSSA ou équivalent",esc(f("eff_bnssa"))],["Agents d’accueil et autres personnels",bd(f("eff_accueil"))],["Responsable de la surveillance",bd(f("resp_surv"))]])}${txt("txt_personnel")}${im("personnel")}</section>
<section class="psec">${H(++n,"Organisation de la surveillance")}${txt("txt_surveillance")||'<p class="mu pempty">Section à compléter.</p>'}${im("surveillance")}</section>
<section class="psec">${H(++n,"Matériel de surveillance et de secours")}<table class="ptb"><thead><tr><th>Matériel</th><th>Localisation</th></tr></thead><tbody>${M.filter(m=>(m.label||"").trim()).map(m=>`<tr><td><b>${esc(m.label)}</b></td><td>${m.pos?ml(m.pos):pNone}</td></tr>`).join("")}</tbody></table>${im("materiel")}</section>
<section class="psec">${H(++n,"Organisation des secours et de l’alerte")}${kv([["Numéros d’urgence","<b>15</b> (SAMU) · <b>18</b> (pompiers) · <b>112</b> (urgence européenne)"],["Personne chargée de l’alerte",bd(f("alerte_qui"))],["Moyens d’alerte",ml(f("alerte_moyens"))],["Adresse à communiquer aux secours",bd(f("alerte_adresse")||[f("adresse"),f("cp_ville")].filter(Boolean).join(", "))],["Accès des secours",ml(f("alerte_acces"))],["Point de rendez-vous des secours",ml(f("alerte_rdv"))]])}${txt("txt_alerte")}${im("alerte")}</section>
${S_.map(x=>`<section class="psec">${H(++n,esc(x.title))}${x.body&&x.body.trim()?`<div class="pbody">${pFmt(x.body)}</div>`:'<p class="mu pempty">Section à compléter.</p>'}${possImgs(x.images,false)}</section>`).join("")}`}
const appV=()=>((document.querySelector(".ver")||{}).textContent||"").trim();
function possDoc(c,p,meta,old){const g=PS.cfg||{},fo=(g.footer||"").trim();
return`<article class="pdoc"><table class="pdt"><thead><tr><td><div class="pdhead">${pLogo()}<div class="pdorg"><b>${esc(g.org_name||"")}</b><span>${bd(g.subtitle||"")}</span></div></div></td></tr></thead>
<tfoot><tr><td><div class="pdfoot"><span class="pdnai"><img src="logo.png" alt="" class="pdnl"><span>Naïade<br>${esc(appV())}</span></span><span class="pdft">${fo?ml(fo):""}</span><span class="pdref">POSS – ${esc(p.name)}${meta.version?" – v"+meta.version:" – brouillon"}</span></div></td></tr></tfoot>
<tbody><tr><td>${possBody(c,p,meta,old)}</td></tr></tbody></table></article>`}
/* ---- saisie ---- */
const pI=(k,l,o={})=>ADMK.includes(k)&&(PS.tpl||admVal(curP(),k))?`<label class="pfl${o.w?" pw":""}">${l} <em class="mu">${PS.tpl?"(repris de l’administration, ou saisi dans chaque POSS)":"(renseigné dans l’administration)"}</em><input readonly tabindex="-1" class="ro" value="${esc(PS.tpl?"":admVal(curP(),k))}" placeholder="${PS.tpl?"Repris de l’administration":""}"></label>`:o.t||o.m?`<label class="pfl${o.w?" pw":""}">${l}<input ${o.t&&o.t!="tel"?`type="${o.t}"`:""} ${o.m?`inputmode="${o.m}"`:""} maxlength="${o.max||200}" ${PTELK.includes(k)?telIn:""} value="${esc(PTELK.includes(k)?fmtTel(fld(k)):fld(k))}" placeholder="${esc(o.ph||"")}" onchange="${PTELK.includes(k)?`this.value=pf('${k}',this.value)`:`pf('${k}',this.value)`}"></label>`:`<div class="pfl${o.w?" pw":""}"><span>${l}</span>${rte("pf|"+k,k,fld(k),{one:1,max:o.max||200,ph:o.ph,l})}</div>`;
const pT=(k,l,o={})=>`<div class="pfl pw"><span>${l}</span>${rte("pf|"+k,k,fld(k),{r:o.r||4,ph:o.ph,l})}</div>`;
const pIE=k=>{const a=pIm(k),full=a.length>=12;return`<div class="pfl pw">Images et plans${possImgs(a,true,k)}<label class="btn sm pup ${PS.busy||full?"off":""}">${PS.busy?"⏳ Compression en cours…":"🖼️ Ajouter des images"}<input type="file" accept="image/*" multiple hidden ${PS.busy||full?"disabled":""} onchange="piUp('${k}',this)"></label><span class="mu" style="font-size:12px">Les images sont compressées automatiquement avant enregistrement.</span></div>`};
const pBlk=(n,t,inner)=>`<div class="card pfc"><h3 class="pft"><span class="pn">${n}</span>${t}</h3>${inner}</div>`;
function possForm(p){const T=PS.tpl,B=T?[]:liveB(p),M=matL(),S_=secL();let n=0;
const BL={forme:"Forme du bassin",long:"Longueur (m)",larg:"Largeur (m)",surf:"Surface (m²)",vol:"Volume (m³)",pmin:"Profondeur mini (m)",pmax:"Profondeur maxi (m)",fmi:"FMI (personnes)"};
const bs=T?`<div class="pbas"><div class="pbh"><b>Nom du bassin <span class="mu">(repris de l’administration)</span></b></div><div class="pgrid g4">${Object.values(BL).concat(["Particularités"]).map(l=>`<label class="pfl">${l}<input class="ro" readonly tabindex="-1" placeholder="Repris de l’administration, sinon saisi dans le POSS"></label>`).join("")}</div></div>`:
(B.length?bRaw(p).map((r,bi)=>{const b=B[bi],cell=k=>r[k]?`<label class="pfl">${BL[k]||"Particularités"} <em class="mu">(administration)</em><input class="ro" readonly tabindex="-1" value="${esc(k=="forme"?shL(r[k]):r[k])}"></label>`:k=="forme"?`<label class="pfl">${BL[k]}<select onchange="pbv('${r.id}','forme',this.value)"><option value="">—</option>${SHAPES.map(([v,l])=>`<option value="${v}" ${v==b.forme?"selected":""}>${l}</option>`).join("")}</select></label>`:k=="obs"?`<div class="pfl pw2"><span>Particularités</span>${rte("pbv|"+r.id+"|obs","obs",b.obs,{one:1,max:300,l:"Particularités"})}</div>`:`<label class="pfl">${BL[k]}<input inputmode="${k=="fmi"?"numeric":"decimal"}" maxlength="8" value="${esc(b[k]||"")}" onchange="pbv('${r.id}','${k}',this.value)"></label>`;
return`<div class="pbas"><div class="pbh"><b>${esc(r.nom)}</b></div><div class="pgrid g4">${["forme","long","larg","surf","vol","pmin","pmax","fmi"].map(cell).join("")}${cell("obs")}</div></div>`}).join(""):'<p class="mu pempty">Aucun bassin déclaré pour cette piscine.</p>');
const ms=M.map((m,i)=>`<div class="pmat"><div class="pml">${m.base&&!T?`<b>${esc(m.label)}</b>`:`<input maxlength="150" value="${esc(m.label||"")}" placeholder="Désignation du matériel" onchange="pm(${i},'label',this.value)">`}</div>${T?'<input class="pmp ro" readonly tabindex="-1" placeholder="Localisation : saisie manuelle dans chaque POSS">':rte("pm|"+i+"|pos","pos",m.pos,{one:1,max:300,c:"pmp",ph:"Localisation (saisie manuelle) : hall d’accueil, poste P2…",l:"Localisation de "+(m.label||"l’équipement")})}${m.base&&!T?'<span class="pmx"></span>':`<button class="btn sm pmx" style="color:#c0392b" aria-label="Supprimer ce matériel" onclick="pDel('m',${i})">✕</button>`}</div>`).join("");
const ss=S_.map((s,i)=>`<div class="card psed"><div class="psh"><span class="pn">${(T?6:7)+i}</span><input class="pst" maxlength="200" value="${esc(s.title)}" placeholder="Titre de la section" onchange="ps(${i},'title',this.value)"><span class="pact"><button class="btn sm" ${i==0?"disabled":""} onclick="pMove(${i},-1)" aria-label="Monter">↑</button><button class="btn sm" ${i==S_.length-1?"disabled":""} onclick="pMove(${i},1)" aria-label="Descendre">↓</button><button class="btn sm" style="color:#c0392b" onclick="pDel('s',${i})" aria-label="Supprimer la section">✕</button></span></div>
${rte("ps|"+i+"|body","body",s.body,{r:9,ph:s.hint||"Contenu de la section",l:"Contenu de la section"})}${T?"":possImgs(s.images,true,"s:"+s.id)}${T?"":`<label class="btn sm pup ${PS.busy||(s.images||[]).length>=12?"off":""}">${PS.busy?"⏳ Compression…":"🖼️ Ajouter des images"}<input type="file" accept="image/*" multiple hidden ${PS.busy?"disabled":""} onchange="piUp('s:${s.id}',this)"></label>`}</div>`).join("");
return`<div class="card pintro"><p class="mu" style="margin:0">${T?"Ce <b>rapport type</b> sert de point de départ à chaque nouveau POSS : les textes, le matériel de base et les sections ci-dessous sont recopiés dans tout POSS vierge, qui n’a plus qu’à compléter les informations propres à l’établissement. Les POSS déjà créés ne sont pas modifiés. Enregistrement automatique à la sortie de chaque champ. ":""}Chaque champ est <b>enregistré automatiquement</b> dès que vous le quittez : vous pouvez remplir le POSS en plusieurs fois. Le document reste un <b>brouillon</b> tant que vous ne cliquez pas sur « Publier une version ». Mise en gras : sélectionnez le texte puis cliquez sur <b>G</b> (ou Ctrl+B). Une ligne commençant par « - » devient une puce.</p></div>`+
pBlk(++n,"Présentation de l’établissement",`<div class="pgrid">${pI("adresse","Adresse")}${pI("cp_ville","Code postal et ville")}${pI("telephone","Téléphone de l’établissement",{t:"tel",max:40})}${pI("email","E-mail",{t:"email"})}${pI("resp_nom","Responsable de l’établissement (nom)")}${pI("resp_tel","Téléphone du responsable",{t:"tel",max:40})}${pI("resp_email","E-mail du responsable",{t:"email"})}${pI("resp_adj","Responsable adjoint de l’établissement")}${pI("adj_tel","Téléphone de l’adjoint",{t:"tel",max:40})}${pI("adj_email","E-mail de l’adjoint",{t:"email"})}${T?"":`${pI("fmi_total","FMI totale (personnes)",{m:"numeric",max:20})}${pT("horaires","Horaires d’ouverture au public",{r:3,ph:"Ex. : lundi, mercredi, vendredi 12h–14h et 17h–20h"})}`}${pT("txt_presentation","Précisions complémentaires",{r:3})}
${T?"":`<label class="pfl">Prochaine révision prévue<input type="date" value="${esc(PS.cur.review_date||"")}" onchange="prv(this.value)"></label>`}</div>${T?"":pIE("presentation")}`)+
pBlk(++n,"Bassins et équipements",`<p class="mu" style="margin:0 0 8px">Les bassins et leurs caractéristiques (longueur, largeur, surface, profondeur mini / maxi, FMI) sont repris de l’administration${T?" pour chaque piscine":""}. ${T?"Une caractéristique laissée vide dans l’administration se saisit directement dans le POSS.":"Une caractéristique vide peut être saisie ici ; une valeur renseignée dans l’administration est modifiable uniquement depuis l’administration."}${!T&&canA()?' <button class="btn sm" onclick="go(\'admin\')">Ouvrir l’administration</button>':""}</p>${bs}<div class="pgrid" style="margin-top:10px">${pT("txt_bassins","Précisions sur les bassins et équipements",{r:3})}</div>${T?"":pIE("bassins")}`)+
pBlk(++n,"Personnel de surveillance",`<div class="pgrid g3">${T?"":`${pI("eff_total","Effectif minimal de surveillants",{m:"numeric",max:20})}${pI("eff_mns","dont MNS",{m:"numeric",max:20})}${pI("eff_bnssa","dont BNSSA ou équivalent",{m:"numeric",max:20})}${pI("eff_accueil","Agents d’accueil / autres personnels",{max:100})}${pI("resp_surv","Responsable de la surveillance")}`}${pT("txt_personnel","Qualifications, recyclage, remplacements",{r:3,ph:"Diplômes, dates de recyclage, règles de remplacement…"})}</div>${T?"":pIE("personnel")}`)+
pBlk(++n,"Organisation de la surveillance",`<div class="pgrid">${pT("txt_surveillance","Postes de surveillance, zones couvertes, rotations, pauses",{r:6,ph:"Ex. :\n- P1 : bord du bassin sportif, côté petit bain\n- Rotation toutes les 30 minutes"})}</div>${T?"":pIE("surveillance")}`)+
pBlk(++n,"Matériel de surveillance et de secours",`<p class="mu" style="margin:0 0 8px">${T?"Liste du matériel de base proposée dans chaque POSS (non supprimable dans les POSS) ; la localisation de chaque équipement est saisie manuellement dans le POSS.":"Indiquez la localisation de chaque équipement."} Ajoutez tout autre équipement utile.</p><div class="pmats">${ms}</div><div class="pact2"><button class="btn sm" onclick="pAdd('m')">+ Ajouter un matériel</button></div>${T?"":pIE("materiel")}`)+
pBlk(++n,"Organisation des secours et de l’alerte",`<p class="mu" style="margin:0 0 8px">Numéros d’urgence rappelés dans le document : <b>15</b> (SAMU), <b>18</b> (pompiers), <b>112</b>.</p><div class="pgrid">${T?"":pI("alerte_qui","Personne chargée de l’alerte")+pI("alerte_adresse","Adresse à communiquer aux secours",{ph:[fld("adresse"),fld("cp_ville")].filter(Boolean).join(", ")||"Par défaut : adresse de l’établissement"})}${pT("alerte_moyens","Moyens d’alerte",{r:2,ph:"Téléphone fixe du poste P2, mobile du MNS…"})}${pT("alerte_acces","Accès des secours",{r:2})}${pT("alerte_rdv","Point de rendez-vous des secours",{r:2})}${pT("txt_alerte","Précisions complémentaires",{r:3})}</div>${T?"":pIE("alerte")}`)+
`<div class="pgsec"><h3 class="pgs">Autres sections</h3>${ss}<div class="card pbar"><button class="btn sm" onclick="pAdd('s')">+ Ajouter une section</button></div></div>`}
/* ---- vues ---- */
function pCfgCard(){const c=PS.cfg||{};return`<div class="card pcfg"><h3 style="margin:0 0 8px">En-tête et pied de page</h3>
<div class="pgrid"><label class="pfl">Organisation<input maxlength="200" value="${esc(c.org_name||"")}" onchange="cfgSet('org_name',this.value)"></label><div class="pfl"><span>Sous-titre (service, direction…)</span>${rte("cfgSet|subtitle","sub",c.subtitle,{one:1,max:300,l:"Sous-titre"})}</div>
<div class="pfl pw"><span>Pied de page (adresse, contact, mentions…)</span>${rte("cfgSet|footer","footer",c.footer,{r:2,max:1000,l:"Pied de page"})}</div>
<div class="pfl pw">Logo<div class="pcl">${pLogo()}<label class="btn sm pup">Changer le logo<input type="file" accept="image/*" hidden onchange="cfgLogo(this)"></label>${c.logo_path?'<button class="btn sm" onclick="cfgNoLogo()">Utiliser le logo Naïade</button>':""}</div><span class="mu" style="font-size:12px">Le logo est compressé automatiquement. Sans logo, celui de Naïade est utilisé.</span></div></div>
<p class="mu" style="margin:8px 0 0"><span id="cstat"></span></p></div>`}
const gBtn='<button class="btn sm gbtn" title="Mettre en gras le texte sélectionné (Ctrl+B)" aria-label="Gras" onmousedown="event.preventDefault()" onpointerdown="event.preventDefault()" onclick="gras()"><b>G</b></button>';
function tplView(){const v=PS.tplv,sw=`<span class="pseg"><button class="${v?"":"on"}" onclick="PS.tplv=false;render()">✏️ Saisie</button><button class="${v?"on":""}" onclick="PS.tplv=true;render()">👁️ Aperçu</button></span>`,
top=`<div class="card noprint pbar"><button class="btn sm" onclick="possBack()">← Toutes les piscines</button><b style="flex:1">Rapport type</b><span id="pstat" class="pstat"></span>${v?"":gBtn}${sw}</div>`;
if(!v)return top+pCfgCard()+possForm(null);
const t=tplC(),pp=S.pools.find(x=>x.id==PS.tplp),sel=`<select onchange="PS.tplp=this.value;render()" aria-label="Piscine de l’aperçu"><option value="">Piscine fictive (exemple)</option>${vis().map(x=>`<option value="${x.id}" ${x.id==PS.tplp?"selected":""}>${esc(x.name)}</option>`).join("")}</select>`,
c={fields:t.fields,materiel:t.materiel,sections:t.sections,images:{},bassins:pp?liveB(pp):[{nom:"Bassin sportif",long:"25",larg:"12,5",pmin:"1,2",pmax:"2",fmi:"120"},{nom:"Bassin ludique",long:"15",larg:"8",pmin:"0,9",pmax:"0,9",fmi:"60"}]};
return top+`<div class="card pwarn noprint">Aperçu du rapport type pour : ${sel}<p class="mu" style="margin:6px 0 0">${pp?"Rapport complet tel qu’il s’ouvre pour cette piscine : renseignements administratifs et bassins repris de l’administration, textes et matériel du rapport type. Restent à saisir dans le POSS : effectifs, horaires, localisation du matériel, images.":"Piscine fictive : les informations propres à l’établissement apparaissent comme « Non renseigné »."}</p></div>`+possDoc(c,pp||{name:"Nom de la piscine",basins:[]},{version:0},false)}
function vPoss(){if(PS.mode=="tpl"&&canCfg()){if(!PS.cfg)possMeta(true);return PS.cfg?tplView():'<div class="card"><p class="mu">Chargement…</p></div>'}const Q=vis();if(!PS.meta)possMeta(true);else if(PS.mode=="list")possMeta();
const p=Q.find(x=>x.id==PS.pid);if(PS.mode!="list"&&!p){PS.mode="list";PS.pid=null}
if(PS.mode=="list"){if(!PS.meta)return'<div class="card"><p class="mu">Chargement…</p></div>';
const row=q=>{const m=PS.meta[q.id];return`<div class="row"><span class="n"><b>${esc(q.name)}</b><br><span class="mu">${m?(m.version?`Version ${m.version}`:"Brouillon")+` · modifié le ${fdt(m.updated_at)}${m.updated_by_name?" par "+esc(m.updated_by_name):""}`:"Aucun POSS rédigé"}</span></span>${m?dirtyTag(m)+revTag(m.review_date):""}<button class="btn ${m?"":"pri"} sm" onclick="possOpen('${q.id}')">${m?(canPoss(q.id)?"Ouvrir":"Consulter"):canPoss(q.id)?"Rédiger":"Ouvrir"}</button></div>`},G=groups(Q);
const done=Q.filter(x=>PS.meta[x.id]).length;
return`<div class="card"><h2>P.O.S.S. <span class="mu">(${done} / ${Q.length} rédigés)</span></h2><p class="mu" style="margin:0">Le Plan d’Organisation de la Surveillance et des Secours décrit, pour chaque piscine, l’organisation de la surveillance, les moyens de secours et la conduite à tenir en cas d’accident. La saisie est enregistrée automatiquement ; chaque publication crée une version conservée dans l’historique.</p></div>`+(canCfg()?`<div class="card"><h2>Rapport type</h2><p class="mu" style="margin:0 0 8px">Modèle commun à tous les POSS : logo, en-tête, pied de page, textes types, matériel de base et sections. Tout nouveau POSS démarre pré-rempli avec ce modèle ; il ne reste qu’à saisir les éléments propres à l’établissement (adresse, bassins, effectifs…).</p><button class="btn sm pri" onclick="possTpl()">Modifier le rapport type</button></div>`:"")+
(G.some(x=>x.s)?G.map(g=>`<div class="card"><h2>${g.s?esc(g.s.name):"Sans secteur"}</h2>${g.P.map(row).join("")}</div>`).join(""):`<div class="card">${Q.map(row).join("")}</div>`)}
const ed=canPoss(p.id),top=x=>`<div class="card noprint pbar"><button class="btn sm" onclick="possBack()">← Toutes les piscines</button><b style="flex:1">${esc(p.name)}</b>${x||""}</div>`;
if(PS.mode=="wait"||PS.cur===undefined)return top()+'<div class="card"><p class="mu">Chargement…</p></div>';
if(PS.mode=="hist")return top()+`<div class="card"><h2>Historique des versions publiées</h2>${PS.vers===undefined?'<p class="mu">Chargement…</p>':!PS.vers.length?'<p class="mu">Aucune version publiée pour le moment.</p>':PS.vers.map(v=>`<div class="row"><span class="n"><b>Version ${v.version}</b> · ${fdt(v.saved_at)} · ${esc(v.saved_by_name)}${v.note?`<br><span class="mu">${esc(v.note)}</span>`:""}</span><button class="btn sm" onclick="possVer(${v.version})">Consulter</button></div>`).join("")}<p style="margin:10px 0 0"><button class="btn sm" onclick="possOpen('${p.id}')">← Retour au POSS</button></p></div>`;
if(PS.mode=="oldver"&&PS.viewVer){const v=PS.viewVer;return top(`<button class="btn sm" onclick="possHist()">Historique</button>${ed?`<button class="btn sm pri" onclick="possRestore()">Reprendre cette version…</button>`:""}`)+`<div class="card pwarn noprint">Vous consultez une <b>ancienne version</b> (v${v.version}).${v.note?" Objet : "+esc(v.note):""}</div>`+possDoc(v.content||{},p,v,true)}
if(!PS.cur)return top()+`<div class="card"><h2>Aucun POSS pour cette piscine</h2><p class="mu">Le POSS de cette piscine n’a pas encore été rédigé.</p></div>`;
const c=PS.cur,tabs=ed?`<span class="pseg"><button class="${PS.mode=="form"?"on":""}" onclick="PS.mode='form';render()">✏️ Saisie</button><button class="${PS.mode=="doc"?"on":""}" onclick="PS.mode='doc';render()">👁️ Aperçu</button></span>`:"";
const bar=top(`${ed?'<span id="pstat" class="pstat"></span>':""}${ed&&PS.mode=="form"?gBtn:""}<span id="pdty">${dirtyTag(c.virtual?{version:0}:c)}</span>${revTag(c.review_date)}${tabs}<button class="btn sm" onclick="possHist()">Historique</button>${ed?`<button class="btn sm" onclick="PS.pub=!PS.pub;render()">📌 Publier une version</button>`:""}<button class="btn sm" onclick="possPrint()">🖨️ Imprimer / PDF</button>`);
const pub=ed&&PS.pub?`<div class="card psave noprint"><h3 style="margin:0 0 6px">Publier la version ${(c.version||0)+1}</h3><p class="mu" style="margin:0">La version publiée est conservée dans l’historique. Vous pourrez ensuite continuer à modifier le brouillon.</p><label class="pf">Objet de la version (facultatif)<input maxlength="300" value="${esc(PS.note)}" placeholder="Ex. : mise à jour de l’effectif et du plan des postes" onchange="PS.note=this.value"></label><div class="pact2"><button class="btn pri" ${PS.busy||c.virtual?"disabled":""} onclick="possPublish()">${PS.busy?"Publication…":"Publier"}</button><button class="btn" onclick="PS.pub=false;render()">Annuler</button></div>${c.virtual?'<p class="mu" style="margin:6px 0 0">Saisissez d’abord au moins un champ.</p>':""}</div>`:"";
if(PS.mode=="form"&&ed)return bar+pub+possForm(p);
return bar+pub+possDoc({...(c.content||{}),bassins:liveB(p)},p,c,false)}
async function possPost(){pStat();const im=[...document.querySelectorAll("#v img[data-p]:not([src])")];if(!im.length)return;
const need=[...new Set(im.map(i=>i.dataset.p).filter(p=>!SU[p]||SU[p].exp<Date.now()))];
if(need.length){const{data}=await sb.storage.from("poss").createSignedUrls(need,3600);(data||[]).forEach(d=>{if(d.signedUrl)SU[d.path]={u:d.signedUrl,exp:Date.now()+3300e3}})}
im.forEach(i=>{const s=SU[i.dataset.p];if(s)i.src=s.u})}

function render(){if(!ME)return;$("#me").textContent=`${ME.name} – ${ROLE[ME.role]}`;
const T=ME.role=="etab"?[]:[["sup","Supervision","📋","Supervision"]];if(canD())T.push(["decl","Déclarer","✏️","Déclarer"]);T.push(["plan","Planning","📅","Planning"],["evt","Événementiel","🎟️","Événements"],["poss","P.O.S.S.","🛟","POSS"],["dash","Tableau de bord","📈","Tableau"],["log","Journal","🕑","Journal"]);
if(canA()){const np=S.users.filter(u=>u.role=="en_attente").length;T.push(["admin","Administration"+(np?` (${np})`:""),"👤","Admin"+(np?` (${np})`:"")])}
if(!T.find(t=>t[0]==tab))tab=T[0][0];$("#nav").innerHTML=T.map(([k,l,ic,sh])=>`<button class="${k==tab?"on":""}" onclick="go('${k}')"><i class="ic">${ic}</i><span class="t1">${l}</span><span class="t2">${sh}</span></button>`).join("");
$("#v").className="t-"+tab;$("#v").innerHTML={sup:vSup,decl:vDecl,plan:vPlan,evt:vEvt,poss:vPoss,dash:vDash,log:vLog,admin:vAdmin}[tab]();
if(tab=="poss")possPost();}

/* ===== Connexion / inscription ===== */
function authView(mode,msg){document.body.dataset.s=mode=="app"?"app":"auth";clearInterval(pollT);if(mode=="app")return;
const box=$("#auth"),logo='<img src="logo.png" class="alogo" alt="">',m=msg?`<p class="amsg">${msg}</p>`:"";
if(mode=="setup")return box.innerHTML=`<div class="card authcard">${logo}<h2>Configuration requise</h2><p>Renseignez <code>SUPABASE_URL</code> et <code>SUPABASE_ANON_KEY</code> dans <code>config.js</code> (voir le README), puis rechargez la page.</p>${m}</div>`;
if(mode=="error")return box.innerHTML=`<div class="card authcard">${logo}<h2>Naïade</h2>${m}<button class="btn" onclick="signOut()">Se déconnecter</button></div>`;
if(mode=="pending"){pollT=setInterval(recheck,15000);return box.innerHTML=`<div class="card authcard">${logo}<h2>Compte en attente</h2><p>Votre compte <b>${esc(ME.email)}</b> est créé. Un administrateur doit valider votre accès et vous attribuer un rôle. Cette page se met à jour toute seule.</p><button class="btn pri" onclick="recheck()">Vérifier maintenant</button> <button class="btn" onclick="signOut()">Se déconnecter</button></div>`}
if(mode=="mfa"){setTimeout(()=>{const i=$("#auth input[name=code]");i&&i.focus()},50);return box.innerHTML=`<form class="card authcard" onsubmit="return doMfa(event)">${logo}<h2>Vérification en deux étapes</h2><p class="mu" style="margin-top:0">Mot de passe accepté. Saisissez maintenant le code à 6 chiffres affiché par votre application d’authentification.</p><label>Code à 6 chiffres<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required></label><button class="btn pri" type="submit">Valider</button>${m}<div class="alinks"><a href="#" onclick="signOut();return false">← Changer de compte</a></div></form>`}
if(mode=="enroll"){box.innerHTML=`<div class="card authcard">${logo}<h2>Sécurisez votre compte</h2><p class="mfn">🔒 La double authentification est <b>obligatoire pour les comptes administrateurs</b> et ne peut pas être désactivée.</p><div id="mfbody"></div><div class="alinks"><a href="#" onclick="signOut();return false">← Se déconnecter</a></div></div>`;return mfaStart($("#mfbody"),true)}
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
/* ===== Double authentification (TOTP) ===== */
async function doMfa(ev){ev.preventDefault();const btn=ev.target.querySelector("button[type=submit]"),code=(new FormData(ev.target).get("code")||"").trim();btn.disabled=true;
try{const{data:l}=await sb.auth.mfa.listFactors(),t=((l&&l.totp)||[])[0];if(!t)return authView("mfa","Aucun facteur d’authentification trouvé.");
const{error}=await sb.auth.mfa.challengeAndVerify({factorId:t.id,code});if(error)return authView("mfa","Code incorrect ou expiré. Réessayez.");
recheck()}catch(e){authView("mfa","Erreur : "+esc(e.message||e))}return false}
async function mfaStart(box,forced){box.innerHTML='<p class="mu">Préparation…</p>';
try{const{data:l}=await sb.auth.mfa.listFactors();for(const f of ((l&&l.all)||[]).filter(f=>f.status!="verified"))await sb.auth.mfa.unenroll({factorId:f.id});
const{data,error}=await sb.auth.mfa.enroll({factorType:"totp",friendlyName:"Naïade "+Date.now()});if(error)throw error;
box.innerHTML=`<ol class="mfs"><li>Installez une application d’authentification (Google Authenticator, Microsoft Authenticator, Aegis…).</li><li>Scannez ce QR code avec l’application.</li><li>Saisissez ensuite le code à 6 chiffres qu’elle affiche.</li></ol>
<div class="qrimg">${QR.svg(data.totp.uri,{border:2})}</div><p class="mu" style="margin:0">Scan impossible ? Clé de saisie manuelle : <code class="mfk">${esc(data.totp.secret)}</code></p>
<form class="mff" onsubmit="return mfaConfirm(event,'${esc(data.id)}',${forced})"><label>Code à 6 chiffres<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required></label><button class="btn pri" type="submit">Activer la double authentification</button><p class="amsg" id="mfe" hidden></p></form>`}
catch(e){box.innerHTML=`<p class="amsg">Erreur : ${esc(e.message||e)}</p>`}}
async function mfaConfirm(ev,id,forced){ev.preventDefault();const btn=ev.target.querySelector("button[type=submit]"),code=(new FormData(ev.target).get("code")||"").trim(),e=$("#mfe");btn.disabled=true;
const{error}=await sb.auth.mfa.challengeAndVerify({factorId:id,code});
if(error){btn.disabled=false;e.hidden=false;e.textContent="Code incorrect ou expiré. Réessayez.";return false}
if(forced)recheck();else{toast("Double authentification activée");showMfa()}return false}
async function showMfa(){$("#mfm").hidden=false;const b=$("#mfbox");b.innerHTML='<p class="mu">Chargement…</p>';
const{data:l}=await sb.auth.mfa.listFactors(),t=((l&&l.totp)||[])[0];
if(t)b.innerHTML=`<p><span class="tag t-ok">Activée</span></p><p class="mu">Un code à 6 chiffres vous est demandé à chaque connexion, après votre mot de passe.</p>`+(ME&&ME.role=="admin"?`<p class="mfn">🔒 Obligatoire pour les comptes administrateurs : elle ne peut pas être désactivée.</p>`:`<button class="btn" onclick="mfaOff('${esc(t.id)}')">Désactiver</button>`);
else b.innerHTML=`<p><span class="tag t-na">Désactivée</span></p><p class="mu">Ajoutez une seconde étape à la connexion : après votre mot de passe, vous saisirez un code à 6 chiffres généré par une application d’authentification.</p><button class="btn pri" onclick="mfaStart($('#mfbox'),false)">Activer</button>`}
async function mfaOff(id){if(ME&&ME.role=="admin")return;if(!confirm("Désactiver la double authentification de votre compte ?"))return;
const{error}=await sb.auth.mfa.unenroll({factorId:id});if(error)toast("⚠️ "+error.message);else toast("Double authentification désactivée");showMfa()}
const hideMfa=()=>{$("#mfm").hidden=true};
document.addEventListener("keydown",e=>{if(e.key=="Escape")hideMfa()});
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
/* bouton G flottant (accès rapide au gras, surtout sur téléphone) pendant la saisie d'un champ texte du POSS */
(function(){const g=document.createElement("button");g.id="gfab";g.className="btn gfab";g.type="button";g.setAttribute("aria-label","Gras");g.innerHTML="<b>G</b>";
g.addEventListener("mousedown",e=>e.preventDefault());g.addEventListener("pointerdown",e=>e.preventDefault());g.addEventListener("click",()=>document.execCommand("bold"));document.body.appendChild(g);
document.addEventListener("focusin",e=>{g.style.display=e.target.classList&&e.target.classList.contains("rte")?"block":"none"});
document.addEventListener("focusout",()=>setTimeout(()=>{if(!(document.activeElement&&document.activeElement.classList&&document.activeElement.classList.contains("rte")))g.style.display="none"},150))})();
