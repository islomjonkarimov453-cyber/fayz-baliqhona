const API='/api/v1';
const FISH=['sazan','oq','buxarski','ilonbosh','amur'];
const ITEMS=[['sazan','Sazan','kg',0.5],['oq','Oq baliq','kg',0.5],['buxarski','Buxarski','kg',0.5],['ilonbosh','Ilonbosh','kg',0.5],['amur','Amur','kg',0.5],['non','Non','dona',1],['sous','Sous','dona',1],['fanta','Fanta','dona',1],['cola','Cola','dona',1],['tabaka','Tabaka','dona',1]];
const OTH=['non','sous','fanta','cola','tabaka'];
const ROOMS=7;
const DELIV_FEE=5000;
const DEF={prices:{sazan:80000,oq:90000,buxarski:100000,ilonbosh:110000,amur:95000,non:3000,sous:5000,fanta:12000,cola:12000,tabaka:45000},costs:{sazan:0,oq:0,buxarski:0,ilonbosh:0,amur:0,non:0,sous:0,fanta:0,cola:0,tabaka:0},tables:{},tickets:[],sales:[],seq:1,service:10,stock:{}};
let S=norm(JSON.parse(JSON.stringify(DEF))),rev=0,cur=null,draft={},pick=false,mutating=false,fishCat='sazan',pendFish=null,draftFish=[],curFish=[],fishDirty=false;
let lastReceiptSale=null,lastInventoryPrint=null,lastInventoryPrintData=null,lastSummaryPrint=null,lastSummaryPrintData=null,lastAdminStats=null,printBusy=false;
const f=n=>Math.round(n).toLocaleString('ru-RU');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const kg=n=>(Math.round(n*100)/100).toString();
const r2=n=>Math.round(n*100)/100;
const FISH_SET=new Set(FISH);
function normFish(x){const o={key:x.key,kg:r2(+x.kg||0),onion:x.onion==='sovusli'?'sovusli':'sovussiz',cut:x.cut==='kusok'?'kusok':'butun'};if(x.taken||x.reserved)o.taken=true;if(x.id!=null)o.id=x.id;return o}
function fishFromItems(items){const src=items||{};const det=((src._fish)||[]).filter(x=>x&&FISH_SET.has(x.key)&&(+x.kg>0)).map(normFish);const covered={};det.forEach(d=>covered[d.key]=r2((covered[d.key]||0)+d.kg));const out=det.slice();FISH.forEach(k=>{const qty=r2(src[k]||0);const rem=r2(qty-(covered[k]||0));if(rem>0.001)out.push({key:k,kg:rem,onion:'sovussiz',cut:'butun',legacy:true})});return out}
function fishQtyMap(list){const m={};(list||[]).forEach(d=>{if(d&&d.kg>0)m[d.key]=r2((m[d.key]||0)+d.kg)});return m}
function buildItems(base,draftItems,fish){const items={...(base||{})};delete items._fish;ITEMS.forEach(([k])=>{if(FISH_SET.has(k))return;const v=draftItems[k]||0;if(v!==0){const nv=r2((items[k]||0)+v);if(nv>0)items[k]=nv;else delete items[k]}});const fq=fishQtyMap(fish);FISH.forEach(k=>{if(fq[k]>0)items[k]=fq[k];else delete items[k]});if(fish&&fish.length)items._fish=fish.map(d=>{const o={key:d.key,kg:d.kg,onion:d.onion,cut:d.cut};if(d.taken)o.taken=true;return o});return items}
/* Oshpazga yuboriladigan ticket: baliq miqdorlari + tabaka soni + baliq tafsilotlari */
function ticketItems(items,fish){const ti=fishQtyMap(fish);const tabaka=r2((items||{}).tabaka||0);if(tabaka>0)ti.tabaka=tabaka;if(fish&&fish.length)ti._fish=fish.map(d=>{const o={key:d.key,kg:d.kg,onion:d.onion,cut:d.cut};if(d.taken)o.taken=true;return o});return ti}
const hasTicketContent=ti=>Object.keys(ti).some(k=>k!=='_fish'||(ti._fish&&ti._fish.length));
/* Bir xil ko'rinishdagi bir nechta baliqni to'g'ri sanash uchun multiset.
   Eski kod har xil baliqlarni bitta kalit bilan solishtirardi va bir xil
   og'irlikdagi 3 baliqdan faqat 1 tasini yuborardi. */
function fishKey(d){return (d.key||'')+'|'+r2(+d.kg||0)+'|'+(d.onion==='sovusli'?'sovusli':'sovussiz')+'|'+(d.cut==='kusok'?'kusok':'butun')}
function fishCounts(list){const m={};(list||[]).forEach(d=>{const k=fishKey(d);m[k]=(m[k]||0)+1});return m}
function fishRest(list,cooked){const left={...(cooked||{})};const out=[];(list||[]).forEach(d=>{const k=fishKey(d);if((left[k]||0)>0)left[k]-=1;else out.push(d)});return out}
const _p=location.pathname.replace(/\//g,'');
const LOCK=['admin','waiter','cook'].includes(_p)?_p:(_p===''?'admin':null);
const route=()=>LOCK||(['admin','waiter','cook'].includes(location.hash.slice(1))?location.hash.slice(1):'waiter');
const money=it=>ITEMS.reduce((s,[k])=>s+(it[k]||0)*S.prices[k],0);
const svc=()=>S.service==null?10:S.service;
const isS=k=>String(k)[0]==='S';
const lblx=(k,link)=>isS(k)?'Saboy '+String(k).slice(1)+(link?' · Hona '+link:''):'Hona '+k;
const lbl=k=>lblx(k,(S.tables[k]||{}).linked_table||((S.sales.find(s=>s.table===k)||{}).linked_table));
const pctFor=k=>isS(k)?0:svc();
const fee=(s,k)=>Math.round(s*pctFor(k)/100);
const grand=(it,k)=>money(it)+fee(money(it),k)+((S.tables[k]||{}).delivery?DELIV_FEE:0);
const hm=t=>new Date(t).toLocaleTimeString('uz',{hour:'2-digit',minute:'2-digit'});
function go(r){location.hash=r;cur=null;draft={};draftFish=[];curFish=[];fishDirty=false;render()}
window.addEventListener('hashchange',render);

function render(){setTimeout(checkRing,0);
  const r=route();
  document.getElementById('nav').innerHTML=LOCK?`<div style="font-weight:700;color:var(--pri)">${{waiter:'Ofitsiant sahifasi',cook:'Oshpaz sahifasi',admin:'Admin sahifasi'}[LOCK]}</div>`:[['waiter','Ofitsiant'],['cook','Oshpaz'],['admin','Admin']]
    .map(([k,t])=>`<button class="${r===k?'on':''}" onclick="go('${k}')">${t}</button>`).join('')
    +`<a href="/logout/" style="align-self:center;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--tx);font-weight:600;text-decoration:none;font-size:13px">Chiqish</a>`;
  document.getElementById('app').className=r==='admin'?'wide':'';document.getElementById('app').innerHTML=r==='admin'?admin():r==='cook'?cook():waiter();
}

/* ---------- OFITSIANT ---------- */
function waiter(){return soundBar()+alerts()+waiterMain()}
function alerts(){return S.tickets.filter(t=>t.done&&!t.seen).map(t=>`<div class="card" style="border-color:var(--ok);background:color-mix(in srgb,var(--ok) 15%,var(--card));margin-bottom:10px;display:flex;align-items:center;gap:10px;justify-content:space-between"><div><b>🔥 ${lbl(t.table)}: baliq pishdi!</b><br><small>${ITEMS.filter(([k])=>t.items[k]).map(([k,n,u])=>n+' '+kg(t.items[k])+' '+u).join(', ')} · ${hm(t.doneAt||t.time)}</small></div><button class="btn ok" onclick="ack(${t.id})">Olib bordim</button></div>`).join('')}
function ack(id){return runMutation(()=>api(`/tickets/${id}/seen/`,{method:'POST'}))}
function waiterMain(){
  if(!cur){
    let h='<div style="display:flex;gap:10px;margin-bottom:14px"><button class="btn" style="flex:1" onclick="askSaboyRoom()">🥡 SABOY (olib ketadi)</button></div><h2 style="margin-top:0">🍽 HONA (hona raqamini tanlang)</h2><div class="grid">';
    for(let i=1;i<=ROOMS;i++){
      const t=S.tables[i];
      h+=`<button class="card tbl ${t?'busy':''}" onclick="openT(${i})"><strong>Hona ${i}</strong>${t?'Band · '+f(money(t.items))+' soʻm':'<span style="color:var(--ok)">Boʻsh</span>'}</button>`;
    }
    Object.keys(S.tables).filter(k=>/^\d+$/.test(k)&&+k>ROOMS).sort((a,b)=>+a-+b).forEach(k=>{
      const t=S.tables[k];
      h+=`<button class="card tbl ${t?'busy':''}" onclick="openT('${k}')"><strong>Hona ${k}</strong>${t?'Band · '+f(money(t.items))+' soʻm':'<span style="color:var(--ok)">Boʻsh</span>'}</button>`;
    });
    h+='</div>';
    const saboys=Object.keys(S.tables).filter(isS).sort();
    if(saboys.length){
      h+='<h2 style="margin-top:18px">🥡 SABOY</h2><div class="grid">';
      saboys.forEach(k=>{const t=S.tables[k];h+=`<button class="card tbl ${t?'busy':''}" onclick="openT('${k}')"><strong>${lbl(k)}</strong>${t?'Band · '+f(money(t.items))+' soʻm':'<span style="color:var(--ok)">Boʻsh</span>'}</button>`});
      h+='</div>';
    }
    return h;
  }
  return orderEditor();
}
function orderEditor(){
  const t=S.tables[cur]||{items:{}};
  const fishAll=curFish.concat(draftFish);
  const all=buildItems(t.items,draft,fishAll);
  const sub=money(all),feeAmt=fee(sub,cur),delivFee=isS(cur)&&t.delivery?DELIV_FEE:0,total=sub+feeAmt+delivFee;
  const newAmt=money(draft)+draftFish.reduce((s,x)=>s+x.kg*(S.prices[x.key]||0),0);
  const canSend=(Object.values(draft).some(v=>v!==0)||draftFish.length>0||fishDirty)&&!mutating;
  const canClose=money(all)>0&&!mutating;
  let h=`<div class="card"><div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">${lbl(cur)}</h2><button class="btn ghost" onclick="back()">← Orqaga</button></div>`;
  if(isS(cur)){
    h+=`<div style="margin-bottom:15px"><label style="font-weight:bold">📍 Manzil:</label><input type="text" value="${esc(t.address||'')}" onchange="saveSaboAddress('${cur}',this.value)" style="width:100%;padding:8px;margin-top:5px;border:1px solid var(--mut);border-radius:5px"></div>`;
    if(route()==='cook')h+=`<div style="margin-bottom:15px;display:flex;justify-content:space-between;align-items:center;gap:10px"><div><b>${t.delivery?'🛵 Dastavka':'🥡 Olib ketadi'}</b>${t.delivery?' <small style="color:var(--mut)">+5 000 soʻm</small>':''}</div><button class="btn ghost" style="width:auto;padding:6px 12px" onclick="toggleDelivery()">${t.delivery?'Olib ketadi':'Dastavka'}</button></div>`;
  }
  h+=`<div style="padding:8px 0"><button class="btn ghost" style="width:100%" onclick="pick=!pick;render()">🐟 Baliq qoʻshish ${pick?'▲':'▼'}</button>${pick?fishPicker():''}</div>`;
  if(fishAll.length){
    h+='<div style="margin:4px 0 10px"><b>Buyurtmadagi baliqlar</b>';
    fishAll.forEach((d,i)=>{
      const isNew=i>=curFish.length;
      const label=`${ITEMS.find(x=>x[0]===d.key)?.[1]||d.key} — ${kg(d.kg)} kg · ${d.onion==='sovusli'?'🧅 Sovusli':'Sovussiz'} · ${d.cut==='kusok'?'Kusok':'Butun'}${isNew?' · yangi':''}`;
      h+=`<div class="row"><div class="n">${label}</div><div class="q">${isNew?`<button class="btn bad" style="padding:4px 10px" onclick="delDraftFish(${i-curFish.length})">✕</button>`:`<button class="btn ghost" style="padding:4px 10px" onclick="editFish(${i})">✎</button><button class="btn bad" style="padding:4px 10px" onclick="delFish(${i})">✕</button>`}</div></div>`;
    });
    h+='</div>';
  }
  ITEMS.forEach(([k,n,u,st])=>{
    if(FISH_SET.has(k))return;
    const d=draft[k]||0;if(k==='non')h+='<div style="color:var(--mut);font-size:13px;padding-top:12px">Boshqa</div>';
    const combined=(t.items[k]||0)+d;
    const del=t.items[k]?`<button class="btn bad" style="width:auto;height:auto;padding:4px 10px" onclick="delItem('${k}')">✕</button>`:'';
    h+=`<div class="row"><div class="n">${n}<small>${f(S.prices[k])} soʻm / ${u}${t.items[k]?' · buyurtmada: '+kg(t.items[k])+' '+u:''}${k==='tabaka'?' · qoldiq: '+kg((S.stock||{}).tabaka||0)+' dona':''}</small></div>
    <div class="q"><button onclick="chg('${k}',-${st})">−</button><input type="number" inputmode="decimal" min="0" step="${st}" value="${d}" onchange="setD('${k}',this.value)"><button onclick="chg('${k}',${st})">+</button>${del}</div>
    <div class="sum">${f(combined*S.prices[k])}</div></div>`;
  });
  h+=`<div style="display:flex;justify-content:space-between;color:var(--mut);padding-top:10px"><span>Taomlar</span><span>${f(sub)} soʻm</span></div><div style="display:flex;justify-content:space-between;color:var(--mut)"><span>Xizmat haqi (${pctFor(cur)}%)</span><span>${f(feeAmt)} soʻm</span></div>${delivFee?`<div style="display:flex;justify-content:space-between;color:var(--mut)"><span>Dastavka</span><span>${f(delivFee)} soʻm</span></div>`:''}<div class="total"><span>Jami</span><span>${f(total)} soʻm</span></div>
  <div class="acts"><button class="btn" onclick="send()" ${canSend?'':'disabled style="opacity:.5"'}>👨‍🍳 Yuborish (baliq → oshpaz)</button>
  <button class="btn ok" onclick="closeT()" ${canClose?'':'disabled style="opacity:.5"'}>🧾 Hisob va chek</button></div></div>`;
  return h;
}
function fishPicker(){
  if(pendFish)return `<div class="card" style="margin-top:8px;border-color:var(--warn)"><b>🐟 ${ITEMS.find(x=>x[0]===pendFish.key)[1]} — ${kg(pendFish.kg)} kg</b><div style="margin:8px 0;color:var(--mut);font-size:13px">Qanday tayyorlaymiz?</div><div class="grid"><button class="btn ok" onclick="confirmFish('sovusli','butun')">🧅 Sovusli · Butun</button><button class="btn" onclick="confirmFish('sovusli','kusok')">🧅 Sovusli · Kusok</button><button class="btn" onclick="confirmFish('sovussiz','butun')">Sovussiz · Butun</button><button class="btn" onclick="confirmFish('sovussiz','kusok')">Sovussiz · Kusok</button></div><div style="margin-top:10px"><button class="btn ghost" style="width:100%" onclick="cancelPickFish()">← Bekor qilish</button></div></div>`;
  const picked=new Set(draftFish.map(d=>d.id).filter(v=>v!=null));
  const list=(S.fishList||[]).filter(e=>!picked.has(e.id));
  let h=`<div style="margin-top:8px">`;
  FISH.forEach(k=>{
    const entries=list.filter(e=>e.key===k);
    if(!entries.length)return;
    h+=`<div style="font-weight:700;margin:8px 0 4px;color:var(--mut)">${ITEMS.find(x=>x[0]===k)[1]}</div><div class="grid">${entries.map(e=>`<button class="btn" onclick="pickFish(${e.id})">${kg(e.kg)} kg<br><small>${f(S.prices[e.key]||0)} soʻm/kg</small></button>`).join('')}</div>`;
  });
  if(!list.length)h+=`<div style="color:var(--mut);font-size:12px;margin-top:8px">${(S.fishList||[]).length?'Tanlash uchun baliq qolmadi':'Hali baliq kiritilmagan'}</div>`;
  return h+'</div>';
}
function pickFish(id){const e=(S.fishList||[]).find(x=>x.id===id);if(!e)return;if(draftFish.some(d=>d.id===e.id))return;pendFish={id:e.id,key:e.key,kg:e.kg};render()}
function cancelPickFish(){pendFish=null;render()}
async function confirmFish(onion,cut){
  if(!pendFish||mutating)return;
  const {id,key,kg:w}=pendFish;
  if(id!=null&&draftFish.some(d=>d.id===id)){pendFish=null;render();return}
  mutating=true;
  try{
    // Baliqni serverdagi qoldiq ro'yxatidan darhol olib tashlaymiz,
    // shunda boshqa ofitsant/oshpaz ekranida ham yo'qoladi.
    if(id!=null){
      await api('/settings/fish/?id='+encodeURIComponent(id),{method:'DELETE'});
      S.fishList=(S.fishList||[]).filter(e=>e.id!==id);
    }
    draftFish.push({id,key,kg:w,onion,cut,taken:!!(id!=null)});
    pendFish=null;pick=false;
  }catch(e){showError(e);try{await sync()}catch(_){}}
  finally{mutating=false;render()}
}
function editFish(i){
  const d=curFish[i];if(!d)return;
  document.getElementById('modal').innerHTML=`<div class="modal"><div><h3>🐟 Baliqni tahrirlash</h3><div class="pr"><div><label>Ogʻirligi (kg)</label><input id="fe_kg" type="number" inputmode="decimal" step="0.1" min="0" value="${kg(d.kg)}"></div><div><label>Piyoz</label><select id="fe_onion"><option value="sovusli" ${d.onion==='sovusli'?'selected':''}>🧅 Sovusli</option><option value="sovussiz" ${d.onion!=='sovusli'?'selected':''}>Sovussiz</option></select></div><div><label>Shakli</label><select id="fe_cut"><option value="butun" ${d.cut!=='kusok'?'selected':''}>Butun</option><option value="kusok" ${d.cut==='kusok'?'selected':''}>Kusok</option></select></div></div><div class="acts" style="margin-top:12px"><button class="btn" onclick="saveFishEdit(${i})">Saqlash</button><button class="btn ghost" onclick="document.getElementById('modal').innerHTML=''">Bekor qilish</button></div></div></div>`;
}
function saveFishEdit(i){
  const kgv=parseFloat(String(document.getElementById('fe_kg').value).replace(',','.'));
  if(!kgv||kgv<=0){alert('Ogʻirlikni toʻgʻri kiriting');return}
  curFish[i]={...curFish[i],kg:r2(kgv),onion:document.getElementById('fe_onion').value,cut:document.getElementById('fe_cut').value};
  fishDirty=true;document.getElementById('modal').innerHTML='';render();
}
function delFish(i){if(!confirm('Bu baliqni buyurtmadan oʻchirasizmi?'))return;curFish.splice(i,1);fishDirty=true;render()}
async function delDraftFish(i){
  const d=draftFish[i]; if(!d||mutating) return;
  mutating=true;
  try{
    if(d.taken && d.id!=null){
      const data=await api('/settings/fish/',{method:'POST',body:JSON.stringify({key:d.key,kg:d.kg})});
      if(data&&data.app_state&&data.app_state.fishList) S.fishList=data.app_state.fishList;
    }
    draftFish.splice(i,1);
  }catch(e){showError(e)}
  finally{mutating=false;render()}
}
function delItem(k){
  const t=S.tables[cur]||{items:{}};
  const qty=t.items[k]||0;
  if(!qty)return;
  if(!confirm('Buyurtmadagi bu mahsulotni o‘chirasizmi?'))return;
  draft[k]=r2((draft[k]||0)-qty);
  render();
}
function openT(i){cur=i;draft={};pick=false;fishCat='sazan';pendFish=null;draftFish=[];curFish=fishFromItems((S.tables[i]||{}).items);fishDirty=false;render()}
function chg(k,d){draft[k]=Math.max(0,Math.round(((draft[k]||0)+d)*100)/100);render()}
function setD(k,v){draft[k]=Math.max(0,parseFloat(v)||0);render()}
async function send(){
  const hasDraft=Object.values(draft).some(v=>v!==0);
  if((!hasDraft&&!draftFish.length&&!fishDirty)||mutating)return;
  const tb=String(cur);
  mutating=true;
  try{
    const t=S.tables[tb]||{items:{}};
    const fishAll=curFish.concat(draftFish);
    const items=buildItems(t.items,draft,fishAll);
    const empty=!money(items)&&!(items._fish&&items._fish.length);
    if(empty){
      if(S.tables[tb])await api(`/table-states/${encodeURIComponent(tb)}/`,{method:'DELETE'});
    }else{
      const body={items,address:t.address||'',saboy:!!t.saboy,delivery:!!t.delivery,linked_table:t.linked_table||''};
      if(S.tables[tb])await api(`/table-states/${encodeURIComponent(tb)}/`,{method:'PATCH',body:JSON.stringify(body)});
      else await api('/table-states/',{method:'POST',body:JSON.stringify({table_key:tb,...body})});
    }
    const newFish=draftFish.slice();
    const sentIds=new Set(newFish.map(d=>d.id).filter(v=>v!=null));
    const tabakaChanged=!!r2(draft.tabaka||0);
    if(newFish.length||fishDirty||tabakaChanged){
      const fresh=await api('/state/');
      let tickets=((fresh&&fresh.state&&fresh.state.tickets)||[]).filter(x=>x.table===tb);
      let created=null;
      if(fishDirty){
        // Mavjud baliq tahrirlandi/o'chirildi: ochiq ticketlarni qayta yig'amiz.
        const cooked=fishCounts(tickets.filter(y=>y.done).flatMap(y=>((y.items&&y.items._fish)||[])));
        const uncooked=fishRest(fishAll,cooked);
        for(const x of tickets.filter(y=>!y.done)){
          try{await api(`/tickets/${x.id}/`,{method:'DELETE'})}
          catch(e){if(!/404|Not found/i.test(String(e&&e.message||'')))throw e}
        }
        const ti=ticketItems(items,uncooked);
        if(hasTicketContent(ti))created=await api('/tickets/',{method:'POST',body:JSON.stringify({table:tb,items:ti})});
      }else if(newFish.length){
        // Faqat YANGI baliqlar yuboriladi. Eski ticket o'chirilmaydi, shuning
        // uchun bir xil og'irlikdagi 3 baliqdan hech biri yo'qolmaydi.
        const ti=ticketItems(items,newFish);
        delete ti.tabaka;
        if(hasTicketContent(ti))created=await api('/tickets/',{method:'POST',body:JSON.stringify({table:tb,items:ti})});
      }
      if(tabakaChanged&&!fishDirty){
        tickets=created?[...tickets,created.ticket]:tickets;
        const open=tickets.filter(y=>!y.done).sort((a,b)=>b.id-a.id);
        const target=created?created.ticket:(open[0]||null);
        for(const x of open){
          if(!target||x.id===target.id)continue;
          if(x.items&&('tabaka' in x.items)){
            const patched={...x.items};delete patched.tabaka;
            try{await api(`/tickets/${x.id}/`,{method:'PATCH',body:JSON.stringify({items:patched})})}catch(e){}
          }
        }
        const totalTabaka=r2(items.tabaka||0);
        if(target){
          const patched={...(target.items||{})};
          if(totalTabaka>0)patched.tabaka=totalTabaka;else delete patched.tabaka;
          try{await api(`/tickets/${target.id}/`,{method:'PATCH',body:JSON.stringify({items:patched})})}catch(e){}
        }else if(totalTabaka>0){
          await api('/tickets/',{method:'POST',body:JSON.stringify({table:tb,items:{tabaka:totalTabaka}})});
        }
      }
    }
    // Tanlangan baliqlar darhol ro'yxatdan yashirilsin (sync kelguncha qaytib chiqmasin).
    if(sentIds.size) S.fishList=(S.fishList||[]).filter(e=>!sentIds.has(e.id));
    draft={};draftFish=[];fishDirty=false;curFish=fishFromItems(items);
    await sync();
    return true;
  }catch(e){showError(e);return false}finally{mutating=false}
}
async function closeT(){
  if(mutating)return;
  const tb=String(cur);
  const t=S.tables[tb]||{items:{}};
  const sentIds=new Set((draftFish||[]).map(d=>d.id).filter(v=>v!=null));
  const items=buildItems(t.items,draft,curFish.concat(draftFish));
  if(!money(items))return;
  const sub=r2(money(items)),pct=pctFor(tb),feeAmt=fee(sub,tb),delivFee=isS(tb)&&t.delivery?DELIV_FEE:0;
  const sale={
    table:tb,items,sub,pct,fee:feeAmt,delivery:!!t.delivery,total:r2(sub+feeAmt+delivFee),
    prices:{...S.prices},address:t.address||'',linked_table:t.linked_table||'',clear_table:true
  };
  mutating=true;
  try{
    const data=await api('/sales/',{method:'POST',body:JSON.stringify(sale)});
    // Yopishda tanlangan baliqlar darhol ro'yxatdan yashirilsin.
    if(sentIds.size) S.fishList=(S.fishList||[]).filter(e=>!sentIds.has(e.id));
    cur=null;draft={};draftFish=[];curFish=[];fishDirty=false;
    await sync();
    if(data&&data.table)receipt(data);
  }catch(e){showError(e)}finally{mutating=false}
}
function receipt(s){
  lastReceiptSale=s;
  const lines=ITEMS.filter(([k])=>s.items[k]).map(([k,n,u])=>`<div class="l"><span>${n} ${kg(s.items[k])} ${u}</span><span>${f(s.items[k]*s.prices[k])}</span></div>`).join('');
  const address=s.address||S.tables[s.table]?.address||'';
  const dateStr=new Date(s.time).toLocaleString('uz');
  document.getElementById('modal').innerHTML=`<div class="modal"><div><div class="rc" id="receipt-print">
    <div class="r-header">
      <div class="r-title">FAYZ BALIQXONASI</div>
      <div class="r-subtitle">🐟 Baliqxonasi</div>
    </div>
    <div class="r-divider">══════════════════════</div>
    <div class="r-info">
      <div class="r-row"><span>Chek №:</span><span>${s.id}</span></div>
      <div class="r-row"><span>Sana:</span><span>${dateStr}</span></div>
      <div class="r-row"><span>Hona:</span><span>${lblx(s.table,s.linked_table||(S.tables[s.table]||{}).linked_table)}</span></div>
      ${address?`<div class="r-row"><span>Manzil:</span><span>${esc(address)}</span></div>`:''}
    </div>
    <div class="r-divider">──────────────────────</div>
    <div class="r-items">${lines}</div>
    <div class="r-divider">──────────────────────</div>
    <div class="r-totals">
      <div class="r-row"><span>Taomlar:</span><span>${f(s.sub??s.total)}</span></div>
      ${s.pct>0?`<div class="r-row"><span>Xizmat (${s.pct}%):</span><span>${f(s.fee||0)}</span></div>`:''}
      ${s.delivery?`<div class="r-row"><span>Dastavka:</span><span>${f(DELIV_FEE)}</span></div>`:''}
      <div class="r-divider">══════════════════════</div>
      <div class="r-total"><span>JAMI:</span><span>${f(s.total)} so'm</span></div>
    </div>
    <div class="r-divider">══════════════════════</div>
    <div class="r-footer">
      <div class="r-thanks">Rahmat! Yana kutamiz 🐟</div>
      <div class="r-contact">Tel: +998 50 125 14 64</div>
    </div>
  </div>
  <div class="acts" style="margin-top:10px"><button class="btn" onclick="printReceipt()">🖨 Chekni chop etish</button><button class="btn ghost" onclick="document.getElementById('modal').innerHTML=''">Yopish</button></div></div></div>`;
}
/* ---------- CHEK CHOP ETISH (termoprinter, 58/80 mm) ---------- */
function receiptWidth(){
  try{return localStorage.getItem('fb_receipt_width')==='80'?80:58}catch(e){return 58}
}
function setReceiptWidth(v){
  try{localStorage.setItem('fb_receipt_width',v==='80'?'80':'58')}catch(e){}
}
function printCss(mm){
  const fs=mm===58?9:10;
  return {
    page:`@page{size:${mm}mm auto;margin:0}`,
    body:`*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      html,body{margin:0;padding:0;background:#fff;color:#000}
      .p-root{width:${mm}mm;max-width:${mm}mm;padding:2mm 1mm;font-family:'Courier New',Courier,monospace;font-size:${fs}pt;line-height:1.25;color:#000}
      .p-c{text-align:center}
      .p-bold{font-weight:700}
      .p-big{font-size:${fs+2}pt;font-weight:700;letter-spacing:.3px}
      .p-sep{margin:2mm 0;white-space:nowrap;overflow:hidden;font-size:${fs-1}pt}
      .p-row{display:flex;justify-content:space-between;gap:2mm;white-space:nowrap;margin:1mm 0}
      .p-row>span:first-child{overflow:hidden;text-overflow:ellipsis}
      .p-row>span:last-child{text-align:right;flex:none}
      .p-total{font-size:${fs+2}pt;font-weight:700;margin-top:2mm}
      .p-footer{margin-top:3mm;text-align:center}
      .p-wrap{white-space:normal}
      table{width:100%;border-collapse:collapse;font-size:${fs-1}pt}
      th,td{padding:1mm .5mm;border-bottom:1px solid #999;text-align:left;vertical-align:top}
      .num{text-align:right}
      b{font-weight:700}`
  };
}
function wrapPrint(body,title){
  const c=printCss(receiptWidth());
  return `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8"><title>${esc(title||'Chek')}</title><style>${c.page}\n${c.body}</style></head><body>${body}</body></html>`;
}
function printHtml(body,title){
  const mm=receiptWidth(),c=printCss(mm);
  document.getElementById('fb-print-style')?.remove();
  document.getElementById('fb-print-host')?.remove();
  const host=document.createElement('div');
  host.id='fb-print-host';host.innerHTML=body;
  document.body.appendChild(host);
  const st=document.createElement('style');
  st.id='fb-print-style';
  st.textContent=`${c.page}
    @media print{${c.body}
      body>*:not(#fb-print-host){display:none !important}
      #fb-print-host{display:block !important}
    }
    @media screen{#fb-print-host{position:absolute;left:-10000px;top:0;width:${mm}mm}}`;
  document.head.appendChild(st);
  return new Promise((resolve,reject)=>{
    let done=false;
    const cleanup=()=>{if(done)return;done=true;st.remove();host.remove();resolve(true)};
    window.addEventListener('afterprint',cleanup,{once:true});
    try{
      window.focus();
      window.print();
    }catch(e){
      cleanup();
      const w=window.open('','_blank');
      if(!w){reject(new Error('Brauzer chop etish oynasini ochishga ruxsat bermadi.'));return}
      w.document.write(wrapPrint(body,title));w.document.close();
      setTimeout(()=>{w.focus();w.print();setTimeout(()=>w.close(),1500)},200);
      return;
    }
    setTimeout(cleanup,30000);
  });
}
function printErr(e){
  const msg=(e&&e.message)||e||'noma\'lum';
  const modal=document.getElementById('modal');
  if(modal&&modal.innerHTML){
    let box=document.getElementById('fb-print-error');
    if(!box){box=document.createElement('div');box.id='fb-print-error';
      box.style.cssText='background:#7a1f1f;color:#fff;padding:12px;border-radius:10px;margin:10px 0;font-weight:600;text-align:center';
      modal.querySelector('.modal')?.prepend(box);}
    if(box)box.textContent='⚠️ '+msg;
  }
  alert('Chop etishda xatolik: '+msg);
}
function receiptPrintBody(s){
  const mm=receiptWidth(),sep=ch=>`<div class="p-sep">${ch.repeat(mm===58?34:42)}</div>`;
  const lines=ITEMS.filter(([k])=>s.items[k]).map(([k,n,u])=>
    `<div class="p-row"><span>${esc(n)} ${kg(s.items[k])}${esc(u)}</span><span>${f(s.items[k]*(s.prices?.[k]||0))}</span></div>`).join('');
  const address=s.address||(S.tables[s.table]||{}).address||'';
  const dateStr=new Date(s.time).toLocaleString('uz');
  return `<div class="p-root">
    <div class="p-c p-big">FAYZ BALIQXONASI</div>
    <div class="p-c">Baliqxonasi</div>
    ${sep('=')}
    <div class="p-row"><span>Chek No:</span><span>${esc(s.id)}</span></div>
    <div class="p-row"><span>Sana:</span><span>${esc(dateStr)}</span></div>
    <div class="p-row"><span>Hona:</span><span>${esc(lblx(s.table,s.linked_table||(S.tables[s.table]||{}).linked_table))}</span></div>
    ${address?`<div class="p-row p-wrap"><span>Manzil:</span><span>${esc(address)}</span></div>`:''}
    ${sep('-')}
    ${lines}
    ${sep('-')}
    <div class="p-row"><span>Taomlar:</span><span>${f(s.sub??s.total)}</span></div>
    ${s.pct>0?`<div class="p-row"><span>Xizmat (${s.pct}%):</span><span>${f(s.fee||0)}</span></div>`:''}
    ${s.delivery?`<div class="p-row"><span>Dastavka:</span><span>${f(DELIV_FEE)}</span></div>`:''}
    ${sep('=')}
    <div class="p-row p-total"><span>JAMI:</span><span>${f(s.total)} so'm</span></div>
    ${sep('=')}
    <div class="p-footer"><div class="p-bold">Rahmat! Yana kutamiz</div><div>Tel: +998 50 125 14 64</div></div>
  </div>`;
}
async function printViaAgent(payload){
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),2500);
  try{
    const r=await fetch('http://127.0.0.1:17777/print',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload),signal:ctrl.signal
    });
    let d={};try{d=await r.json()}catch(e){}
    if(!r.ok){const err=new Error(d.error||'Mahalliy printer xatosi');err.fromAgent=true;throw err}
    return d;
  }finally{clearTimeout(timer)}
}
async function printReceipt(){
  if(printBusy)return;               // bir bosish — bitta chek, qayta bosishlar e'tiborga olinmaydi
  if(!lastReceiptSale){alert('Avval chek oching.');return}
  printBusy=true;
  const s=lastReceiptSale;
  const btn=document.querySelector('#modal [onclick="printReceipt()"]');
  if(btn){btn.disabled=true;btn.textContent='Chop etilmoqda...'}
  const payload={
    id:s.id,time:s.time,table:s.table,
    table_label:lblx(s.table,s.linked_table||(S.tables[s.table]||{}).linked_table),
    address:s.address||(S.tables[s.table]||{}).address||'',
    items:s.items||{},prices:s.prices||S.prices||{},
    sub:s.sub??s.total,pct:s.pct||0,fee:s.fee||0,
    delivery:!!s.delivery,total:s.total,width:receiptWidth()
  };
  try{
    let res;
    try{
      res=await printViaAgent(payload);
    }catch(e){
      // Agent ishlamayapti yoki bu qurilmada yo'q — sayt API ga o'tamiz.
      if(e&&e.fromAgent)throw e;
      res=await api('/print/receipt/',{method:'POST',body:JSON.stringify(payload)});
      if(res&&res.fallback)await printHtml(receiptPrintBody(s),'Chek');
    }
    document.getElementById('modal').innerHTML='';
    lastReceiptSale=null;
  }catch(e){printErr(e)}
  finally{
    printBusy=false;
    if(btn&&btn.isConnected){btn.disabled=false;btn.textContent='🖨 Chekni chop etish'}
  }
}
/* ---------- OSHPAZ ---------- */
function ticketLines(t){
  const items=(t&&t.items)||{},det=items._fish||[];
  const lines=det.length?det.map(x=>`<li><b>${ITEMS.find(i=>i[0]===x.key)?.[1]||x.key}</b> — ${kg(x.kg)} kg · ${x.onion==='sovusli'?' Sovusli':'Sovussiz'} · ${x.cut==='kusok'?'Kusok':'Butun'}</li>`):ITEMS.filter(([k])=>FISH_SET.has(k)&&items[k]).map(([k,n])=>`<li><b>${n}</b> — ${kg(items[k])} kg</li>`);
  OTH.forEach(k=>{if(items[k])lines.push(`<li><b>${nm(k)}</b> — ${kg(items[k])} dona</li>`)});
  return lines.join('');
}
function cook(){
  if(cur&&isS(cur))return soundBar()+orderEditor();
  const open=S.tickets.filter(t=>!t.done).reverse(),done=S.tickets.filter(t=>t.done).slice(-4).reverse();
  const tk=t=>`<div class="card tk ${t.done?'done':!t.acc?'new':''}" style="margin-bottom:10px"><h3>${lbl(t.table)} <small style="color:var(--mut);font-weight:400">· ${hm(t.time)}</small></h3>${isS(t.table)?`<div style="background:var(--warn);color:var(--bg);padding:10px;border-radius:5px;margin:10px 0"><label>📍 Manzil:</label><input type="text" id="address_${t.table}" value="${esc(S.tables[t.table]?.address||'')}" onchange="saveSaboAddress('${t.table}',this.value)" style="width:100%;padding:6px;margin-top:4px;border:none;border-radius:3px"></div>`:''}<ul style="margin:0 0 10px;padding-left:20px">${ticketLines(t)}</ul>${t.done?'':`${t.acc?`<button class="btn ok" style="width:100%;font-size:18px;padding:16px" onclick="ready(${t.id})">🔥 Baliq pishdi</button>`:`<button class="btn" style="width:100%;font-size:18px;padding:16px" onclick="accept(${t.id})">🔔 Qabul qildim</button>`}`}</div>`;
  const tkDone=t=>`<div class="card tk done" style="margin-bottom:10px"><h3>${lbl(t.table)} <small style="color:var(--mut);font-weight:400">· ${hm(t.time)}</small></h3>${isS(t.table)?`<div style="background:var(--warn);color:var(--bg);padding:10px;border-radius:5px;margin:10px 0"><label>📍 Manzil:</label><input type="text" id="address_${t.table}" value="${esc(S.tables[t.table]?.address||'')}" onchange="saveSaboAddress('${t.table}',this.value)" style="width:100%;padding:6px;margin-top:4px;border:none;border-radius:3px"></div>`:''}<ul style="margin:0 0 10px;padding-left:20px">${ticketLines(t)}</ul></div>`;
  const pending=S.tickets.some(t=>!t.done&&!t.acc);
  return soundBar()+(pending?`<div class="card" style="border-color:var(--warn);background:color-mix(in srgb,var(--warn) 15%,var(--card));margin-bottom:12px"><b>🔔 Yangi zakaz keldi!</b></div>`:'')+`<button class="btn" style="width:100%;margin-bottom:15px" onclick="askSaboyDelivery('')">🥡 SABOY (olib ketadi)</button><h2 style="margin-top:0">Yangi buyurtmalar (${open.length})</h2>${open.map(tk).join('')||'<div class="card" style="color:var(--mut)">Hozircha buyurtma yoʻq</div>'}
  ${done.length?'<h2>Tayyor boʻlganlar</h2>'+done.map(tkDone).join(''):''}`;
}
function ready(id){return runMutation(()=>api(`/tickets/${id}/ready/`,{method:'POST'}))}
async function saveSaboAddress(key,v){
  return runMutation(async()=>{
    if(S.tables[key])await api(`/table-states/${encodeURIComponent(key)}/`,{method:'PATCH',body:JSON.stringify({address:v})});
    else await api('/table-states/',{method:'POST',body:JSON.stringify({table_key:key,items:{},address:v,saboy:isS(key),delivery:!!(S.tables[key]||{}).delivery})});
  });
}
let actx=null,ringT=null;
function tone(fq,t,d){const o=actx.createOscillator(),g=actx.createGain();o.type='square';o.frequency.value=fq;g.gain.value=.3;o.connect(g);g.connect(actx.destination);o.start(actx.currentTime+t);o.stop(actx.currentTime+t+d)}
function beep(){try{if(actx)[1000,1300].forEach((q,i)=>tone(q,i*.2,.18))}catch(e){}}
function ring(){try{if(actx)[880,1100,880,1100,880].forEach((q,i)=>tone(q,i*.25,.2))}catch(e){}}
function ensureAudio(){try{if(!actx)actx=new(window.AudioContext||window.webkitAudioContext)();if(actx.state==='suspended')actx.resume();return true}catch(e){return false}}
function unlock(){if(ensureAudio()){try{localStorage.setItem('soundOn','1')}catch(e){}ring()}render()}
['pointerdown','keydown','touchstart'].forEach(ev=>window.addEventListener(ev,()=>{const had=!actx;if(ensureAudio()&&had)render()},{passive:true}));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)ensureAudio()});
const soundBar=()=>actx?'':'<button class="btn" style="width:100%;margin-bottom:10px;background:var(--warn)" onclick="unlock()">🔔 Ovozni yoqish (bir marta bosing)</button>';
function ringNeed(){
  const r=route();
  if(r==='cook')return S.tickets.some(t=>!t.done&&!t.acc);
  if(r==='waiter')return S.tickets.some(t=>t.done&&!t.seen);
  return false;
}
function checkRing(){
  const need=ringNeed();
  if(need&&!ringT){ring();ringT=setInterval(()=>{if(ringNeed())ring();else checkRing()},5000)}
  if(!need&&ringT){clearInterval(ringT);ringT=null}
}
function accept(id){return runMutation(()=>api(`/tickets/${id}/accept/`,{method:'POST'}))}
async function newSaboy(linked='',delivery=false){
  if(mutating)return;
  mutating=true;
  try{
    const settings=await api('/settings/');
    const next=(settings.seqS||0)+1;
    await api('/settings/',{method:'PATCH',body:JSON.stringify({seqS:next})});
    const key='S'+next;
    await api('/table-states/',{method:'POST',body:JSON.stringify({table_key:key,items:{},saboy:true,delivery:!!delivery,linked_table:linked||''})});
    cur=key;draft={};pick=false;fishCat='sazan';pendFish=null;draftFish=[];curFish=[];fishDirty=false;
    await sync();
  }catch(e){showError(e)}finally{mutating=false}
}
function askSaboyRoom(){
  const rooms=[];
  for(let i=1;i<=ROOMS;i++)rooms.push(String(i));
  Object.keys(S.tables).forEach(k=>{if(/^\d+$/.test(k)&&+k>ROOMS&&!rooms.includes(k))rooms.push(k)});
  rooms.sort((a,b)=>+a-+b);
  const busy=k=>S.tables[k]&&money(S.tables[k].items)>0;
  document.getElementById('modal').innerHTML=`<div class="modal"><div><h3>🥡 Qaysi hona uchun saboy?</h3><div class="grid">${rooms.map(k=>`<button class="btn ${busy(k)?'':'ghost'}" onclick="pickSaboyRoom('${k}')">Hona ${k}${busy(k)?' · band':''}</button>`).join('')}</div><div class="acts" style="margin-top:12px"><button class="btn ghost" onclick="document.getElementById('modal').innerHTML=''">Bekor qilish</button></div></div></div>`;
}
function pickSaboyRoom(k){document.getElementById('modal').innerHTML='';return newSaboy(k)}
function askSaboyDelivery(linked=''){
  document.getElementById('modal').innerHTML=`<div class="modal"><div><h3>🥡 Saboy qanday?</h3><div class="grid"><button class="btn" onclick="pickSaboyDelivery('${linked}',true)">🛵 Dastavka<br><small>+5 000 soʻm</small></button><button class="btn ghost" onclick="pickSaboyDelivery('${linked}',false)">🥡 Olib ketadi<br><small>Qoʻshimcha pul yoʻq</small></button></div><div class="acts" style="margin-top:12px"><button class="btn ghost" onclick="document.getElementById('modal').innerHTML=''">Bekor qilish</button></div></div></div>`;
}
function pickSaboyDelivery(linked,d){document.getElementById('modal').innerHTML='';return newSaboy(linked,d)}
async function toggleDelivery(){
  const k=cur;if(!k||!isS(k))return;
  const delivery=!((S.tables[k]||{}).delivery);
  return runMutation(async()=>{
    if(S.tables[k])await api(`/table-states/${encodeURIComponent(k)}/`,{method:'PATCH',body:JSON.stringify({delivery})});
    else await api('/table-states/',{method:'POST',body:JSON.stringify({table_key:k,items:{},saboy:true,delivery})});
  });
}
async function back(){
  const k=cur;const taken=(draftFish||[]).filter(d=>d.taken&&d.id!=null);
  cur=null;draft={};pick=false;fishCat='sazan';pendFish=null;draftFish=[];curFish=[];fishDirty=false;render();
  // Tanlangan-yu yuborilmagan baliqlarni qoldiq ro'yxatiga qaytaramiz.
  if(taken.length){
    for(const d of taken){
      try{await api('/settings/fish/',{method:'POST',body:JSON.stringify({key:d.key,kg:d.kg})});}catch(e){}
    }
    try{await sync();}catch(e){}
  }
  if(isS(k)&&S.tables[k]&&!money(S.tables[k].items)){
    runMutation(()=>api(`/table-states/${encodeURIComponent(k)}/`,{method:'DELETE'}));
  }
}

/* ---------- ADMIN ---------- */
let atab='home',aper='today',sdate='';
const SM=' soʻm';
function setTab(t){atab=t;render()}
function setPer(p){aper=p;render()}
function setDate(v){sdate=v||'';render()}
function dkey(t){const d=new Date(t);const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())}
function todayKey(){return dkey(Date.now())}
function isClosedDate(k){return (S.closedDates||[]).includes(k)}
function reprint(id){const x=S.sales.find(y=>y.id===id);if(x)receipt(x)}
const pr=(x,k)=>(x.prices||S.prices)[k]||0;
const nm=k=>ITEMS.find(i=>i[0]===k)[1];
function salesTable(list){
  const fi=x=>FISH.filter(k=>x.items[k]).map(k=>nm(k)+' '+kg(x.items[k])+' kg').join(', ')||'—';
  return `<div class="card scroll"><table class="tt"><thead><tr><th>№</th><th>Vaqt</th><th>Hona</th><th>Baliq</th><th>Non</th><th>Sous</th><th>Fanta</th><th>Cola</th><th>Tabaka</th><th class="num">Xizmat</th><th class="num">Jami</th><th></th></tr></thead><tbody>${list.map(x=>`<tr><td>${x.id}</td><td>${new Date(x.time).toLocaleString('uz',{dateStyle:'short',timeStyle:'short'})}</td><td>${lblx(x.table,x.linked_table)}</td><td>${fi(x)}</td><td>${x.items.non||0}</td><td>${x.items.sous||0}</td><td>${x.items.fanta||0}</td><td>${x.items.cola||0}</td><td>${x.items.tabaka||0}</td><td class="num">${f(x.fee||0)}</td><td class="num"><b>${f(x.total)}</b></td><td><button class="btn ghost" style="padding:4px 10px;font-size:13px" onclick="reprint(${x.id})">Chek</button> <button class="btn" style="padding:4px 10px;font-size:13px" onclick="reopenSale(${x.id})">Ochish</button></td></tr>`).join('')||'<tr><td colspan="12" style="color:var(--mut)">Sotuv yoʻq</td></tr>'}</tbody></table></div>`;
}
function admin(){
  const t0=new Date().setHours(0,0,0,0),from=aper==='today'?t0:aper==='week'?t0-6*864e5:0;
  const sl=sdate?S.sales.filter(x=>dkey(x.time)===sdate):S.sales.filter(x=>x.time>=from);
  const qty=k=>sl.reduce((a,x)=>a+(x.items[k]||0),0);
  const amt=k=>sl.reduce((a,x)=>a+(x.items[k]||0)*pr(x,k),0);
  const rev=sl.reduce((a,x)=>a+x.total,0),fees=sl.reduce((a,x)=>a+(x.fee||0),0);
  const fishKg=FISH.reduce((a,k)=>a+qty(k),0),fishSum=FISH.reduce((a,k)=>a+amt(k),0);
  const costOf=k=>qty(k)*((S.costs||{})[k]||0);
  const profit=ITEMS.reduce((a,[k])=>a+amt(k)-costOf(k),0),costSum=ITEMS.reduce((a,[k])=>a+costOf(k),0);
  lastAdminStats={rev,fees,profit,fishKg,sl};
  const tabs=[['home','📊 Umumiy'],['inventory','📦 Inventar hisobot'],['profit','💰 Foyda'],['costs','💸 Xarid narxlari'],['fish','🐟 Baliq hisoboti'],['weights','⚖️ Ogʻirliklar'],['other','🥤 Non va ichimlik'],['sales','🧾 Sotuvlar tarixi'],['set','⚙️ Sozlama']];
  const pers=[['today','Bugun'],['week','Oxirgi 7 kun'],['all','Hammasi']];
  const kpi=(v,l,c)=>`<div class="card stat kpi" style="border-top-color:${c}"><b>${v}</b><span>${l}</span></div>`;
  const inp=k=>`<div><label>${nm(k)} (soʻm)</label><input type="number" min="0" value="${S.prices[k]}" onchange="setP('${k}',this.value)"></div>`;
  const inpC=k=>`<div><label>${nm(k)} — xarid narxi (soʻm)</label><input type="number" min="0" value="${(S.costs||{})[k]||0}" onchange="setCost('${k}',this.value)"></div>`;
  let b='';
  if(atab==='inventory'){
    const day=sdate||todayKey();
    const daySales=S.sales.filter(x=>dkey(x.time)===day);
    const allQty=k=>daySales.reduce((a,x)=>a+(x.items[k]||0),0);
    const fishStock=(S.fishList||[]).reduce((a,e)=>a+(e.kg||0),0);
    const fishByType={};
    const fishCountByType={};
    (S.fishList||[]).forEach(e=>{fishByType[e.key]=(fishByType[e.key]||0)+(e.kg||0);fishCountByType[e.key]=(fishCountByType[e.key]||0)+1});
    const tabakaStock=(S.stock||{}).tabaka||0;
    b=`<div class="card" style="margin-bottom:15px;display:flex;justify-content:space-between;align-items:center;gap:10px">
      <div><b>📦 Inventar hisoboti</b><br><small style="color:var(--mut)">${day} — faqat shu kun (har kun alohida)</small></div>
      <button class="btn" onclick="printInventory()">🖨 Chop etish</button>
    </div>
    <h2 style="margin-top:0">🐟 Baliq inventari</h2>
    <div class="card scroll"><table class="tt"><thead><tr><th>Baliq turi</th><th class="num">Sotilgan (kg)</th><th class="num">Qolgan (kg, dona)</th><th class="num">Jami (kg)</th></tr></thead><tbody>${FISH.map(k=>{const sold=allQty(k);const remaining=fishByType[k]||0;const remainingCount=fishCountByType[k]||0;const total=sold+remaining;return `<tr><td><b>${nm(k)}</b></td><td class="num">${kg(sold)}</td><td class="num" style="color:${remaining>0?'var(--ok)':'var(--bad)'}">${kg(remaining)} (${remainingCount} dona)</td><td class="num">${kg(total)}</td></tr>`}).join('')}</tbody><tfoot><tr><td><b>Jami</b></td><td class="num">${kg(FISH.reduce((a,k)=>a+allQty(k),0))}</td><td class="num">${kg(fishStock)} (${Object.values(fishCountByType).reduce((a,b)=>a+b,0)} dona)</td><td class="num">${kg(FISH.reduce((a,k)=>a+allQty(k),0)+fishStock)}</td></tr></tfoot></table></div>
    <h2>🥤 Boshqa mahsulotlar</h2>
    <div class="card scroll"><table class="tt"><thead><tr><th>Mahsulot</th><th class="num">Sotilgan (dona)</th><th class="num">Qolgan (dona)</th><th class="num">Jami (dona)</th></tr></thead><tbody>${OTH.map(k=>{const sold=allQty(k);const remaining=k==='tabaka'?tabakaStock:'—';const total=k==='tabaka'?sold+tabakaStock:sold;return `<tr><td><b>${nm(k)}</b></td><td class="num">${sold}</td><td class="num" style="color:${k==='tabaka'?(tabakaStock>0?'var(--ok)':'var(--bad)'):'var(--mut)'}">${remaining}</td><td class="num">${total}</td></tr>`}).join('')}</tbody></table></div>`;
  }else if(atab==='home'){
    const busy=Object.entries(S.tables).filter(([n,t])=>money(t.items)>0);
    b=`<div class="card" style="margin-bottom:15px;display:flex;justify-content:space-between;align-items:center;gap:10px"><div><b>📊 Umumiy hisobot</b><br><small style="color:var(--mut)">Kunlik yakun va oxirgi cheklar</small></div><button class="btn" onclick="printSummary()">🖨 Chop etish</button></div>
    <div class="grid">${kpi(f(rev)+SM,'Umumiy tushum (xizmat bilan)','var(--pri)')}${kpi(f(rev-fees)+SM,'Taomlar summasi','var(--ok)')}${kpi(f(fees)+SM,'Xizmat haqi','var(--warn)')}${kpi(sl.length,'Chiqarilgan cheklar','var(--mut)')}${kpi(f(profit)+SM,'Sof foyda','var(--ok)')}${kpi(kg(fishKg)+' kg','Sotilgan baliq','var(--pri)')}${kpi(busy.filter(([n])=>!isS(n)).length+' / '+ROOMS,'Hozir band honalar','var(--bad)')}</div>
    <h2>Hozir band honalar</h2><div class="card">${busy.map(([n,t])=>`<div class="row"><div class="n"><b>${lbl(n)}</b>${t.address?`<br><small style="color:var(--mut)">📍 ${esc(t.address)}</small>`:''}</div><div class="sum">${f(grand(t.items,n))}${SM}</div></div>`).join('')||'<span style="color:var(--mut)">Hamma hona boʻsh</span>'}</div>
    <h2>Oxirgi cheklar</h2>${salesTable(sl.slice(-5).reverse())}`;
  }else if(atab==='fish'){
    b=`<div class="card scroll"><table class="tt"><thead><tr><th>Baliq turi</th><th class="num">Narxi (1 kg)</th><th class="num">Sotilgan</th><th class="num">Summa</th><th>Ulushi</th></tr></thead><tbody>${FISH.map(k=>{const p=fishKg?qty(k)/fishKg*100:0;return `<tr><td><b>${nm(k)}</b></td><td class="num">${f(S.prices[k])}</td><td class="num">${kg(qty(k))} kg</td><td class="num">${f(amt(k))}</td><td style="min-width:110px"><div class="bar"><i style="width:${p}%"></i></div><small>${Math.round(p)}%</small></td></tr>`}).join('')}</tbody><tfoot><tr><td colspan="2">Jami baliq</td><td class="num">${kg(fishKg)} kg</td><td class="num">${f(fishSum)}</td><td></td></tr></tfoot></table></div>`;
  }else if(atab==='weights'){
    b=`<h2 style="margin-top:0">⚖️ Baliq ogʻirliklari (kg)</h2><div class="card"><p style="color:var(--mut);font-size:13px;margin-top:0">Ofitsiant qidirishi uchun mavjud baliqlar roʻyxati. Har bir qator — bitta baliqning ogʻirligi.</p>
    <div class="pr" style="margin-bottom:12px"><div><label>Baliq turi</label><select onchange="fwKey=this.value">${FISH.map(k=>`<option value="${k}" ${fwKey===k?'selected':''}>${nm(k)}</option>`).join('')}</select></div>
    <div><label>Ogʻirligi (kg)</label><input type="number" inputmode="decimal" step="0.1" min="0" placeholder="1.3" value="${fwKg}" onchange="fwKg=this.value"></div>
    <div style="align-self:end"><button class="btn" onclick="addFishWeight()">➕ Qoʻshish</button></div></div>
    ${(S.fishList||[]).map(e=>`<div class="row"><div class="n"><b>${nm(e.key)}</b><small>${kg(e.kg)} kg</small></div><button class="btn bad" style="padding:4px 12px" onclick="delFishWeight(${e.id})">🗑</button></div>`).join('')||'<span style="color:var(--mut)">Hali baliq kiritilmagan</span>'}</div>`;
  }else if(atab==='other'){
    b=`<div class="card scroll"><table class="tt"><thead><tr><th>Mahsulot</th><th class="num">Narxi</th><th class="num">Sotilgan</th><th class="num">Summa</th></tr></thead><tbody>${OTH.map(k=>`<tr><td><b>${nm(k)}</b></td><td class="num">${f(S.prices[k])}</td><td class="num">${kg(qty(k))} dona</td><td class="num">${f(amt(k))}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Jami</td><td class="num">${f(OTH.reduce((a,k)=>a+amt(k),0))}</td></tr></tfoot></table></div>`;
  }else if(atab==='profit'){
    b=`<div class="grid">${kpi(f(ITEMS.reduce((a,[k])=>a+amt(k),0))+SM,'Jami tushum','var(--pri)')}${kpi(f(costSum)+SM,'Jami xarid (tan narx)','var(--warn)')}${kpi(f(profit)+SM,'Sof foyda','var(--ok)')}</div>
    <div class="card scroll"><table class="tt"><thead><tr><th>Mahsulot</th><th class="num">Sotilgan</th><th class="num">Sotuv narxi</th><th class="num">Tushum</th><th class="num">Xarid narxi</th><th class="num">Xarid summasi</th><th class="num">Foyda</th></tr></thead><tbody>${ITEMS.map(([k])=>{const pr2=amt(k)-costOf(k);return `<tr><td><b>${nm(k)}</b></td><td class="num">${FISH_SET.has(k)?kg(qty(k))+' kg':kg(qty(k))+' dona'}</td><td class="num">${f(S.prices[k]||0)}</td><td class="num">${f(amt(k))}</td><td class="num">${f((S.costs||{})[k]||0)}</td><td class="num">${f(costOf(k))}</td><td class="num" style="color:${pr2>=0?'var(--ok)':'var(--bad)'};font-weight:700">${f(pr2)}</td></tr>`}).join('')}</tbody><tfoot><tr><td colspan="4">Jami</td><td></td><td class="num">${f(costSum)}</td><td class="num" style="color:${profit>=0?'var(--ok)':'var(--bad)'}">${f(profit)}</td></tr></tfoot></table></div>
    <p style="color:var(--mut);font-size:13px">Xarid narxlarini "💸 Xarid narxlari" bo'limida kiriting. Baliq uchun 1 kg, boshqalar uchun 1 dona narxi.</p>`;
  }else if(atab==='costs'){
    b=`<h2 style="margin-top:0">💸 Xarid (tan) narxlari</h2><p style="color:var(--mut);font-size:13px;margin-top:0">Sof foydani hisoblash uchun mahsulotning sizga tushgan narxini kiriting. Baliq — 1 kg uchun, boshqalar — 1 dona uchun.</p><h2>🐟 Baliqlar (1 kg)</h2><div class="pr">${FISH.map(inpC).join('')}</div><h2>🥤 Non va ichimliklar (1 dona)</h2><div class="pr">${OTH.map(inpC).join('')}</div>`;
  }else if(atab==='sales'){
    const sel=sdate||todayKey();
    const closed=isClosedDate(sel);
    b=`<div class="card" style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div><b>${sel}</b>${closed?' · <span style="color:var(--ok)">Yopilgan</span>':''}<br><small style="color:var(--mut)">Oxirgi ${S.retentionDays||10} kun saqlanadi</small></div><button class="btn" onclick="closeDay()" ${closed?'disabled style="opacity:.5"':''}>🔒 Bugungi kunni yopish</button></div>`+salesTable(sl.slice().reverse());
  }else{
    b=`<h2 style="margin-top:0">🐟 Baliq narxlari (1 kg)</h2><div class="pr">${FISH.map(inp).join('')}</div><h2>🥤 Non va ichimliklar (1 dona)</h2><div class="pr">${OTH.map(inp).join('')}</div><h2>📦 Qoldiq</h2><div class="card"><p style="color:var(--mut);font-size:13px;margin-top:0">Tabaka — nechta dona qoldigʻi bor. Sotilganda avtomatik kamayadi.</p><div class="pr"><div><label>Tabaka qoldigʻi (dona)</label><input type="number" min="0" step="1" value="${(S.stock||{}).tabaka||0}" onchange="setStock('tabaka',this.value)"></div></div></div><h2>Xizmat haqi</h2><div class="pr"><div><label>Foiz (%)</label><input type="number" min="0" max="100" value="${svc()}" onchange="setSvc(this.value)"></div></div><h2>🖨 Chek printersi</h2><div class="pr"><div><label>Chek qogʻozi eni</label><select onchange="setReceiptWidth(this.value)"><option value="58" ${receiptWidth()===58?'selected':''}>58 mm</option><option value="80" ${receiptWidth()===80?'selected':''}>80 mm</option></select></div></div><p style="color:var(--mut);font-size:13px;margin-top:6px">Chop etish tugmasi termoprinterga toʻgʻri keladigan en bilan chek chiqaradi. Printer kompyuterda standart printer qilib oʻrnatilgan boʻlishi kerak.</p><h2>Xavfli boʻlim</h2><button class="btn bad" onclick="resetAll()">Barcha sotuvlarni tozalash</button><div style="height:10px"></div><button class="btn bad" onclick="clearSales()">Faqat barcha cheklarni o‘chirish</button>`;
  }
  const perBar=atab==='inventory'
    ? `<div class="per"><b style="align-self:center">Sana:</b><input type="date" value="${sdate||todayKey()}" onchange="setDate(this.value)" style="padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--tx)"><button class="btn ghost" style="width:auto;padding:6px 10px" onclick="setDate(todayKey())">Bugun</button><small style="color:var(--mut);align-self:center">Har kun alohida</small></div>`
    : `<div class="per">${pers.map(([k,t])=>`<button class="${aper===k?'on':''}" onclick="setPer('${k}')">${t}</button>`).join('')}<input type="date" value="${sdate}" onchange="setDate(this.value)" style="margin-left:auto;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--tx)"></div>`;
  return `<div class="adm"><aside class="side">${tabs.map(([k,t])=>`<button class="${atab===k?'on':''}" onclick="setTab('${k}')">${t}</button>`).join('')}</aside><section>${atab==='set'?'':perBar}${b}</section></div>`;
}
let fwKey='sazan',fwKg='';
function addFishWeight(){
  const kgv=parseFloat(String(fwKg).replace(',','.'));
  if(!kgv||kgv<=0){alert('Ogʻirlikni kiriting');return}
  fwKg='';
  return runMutation(()=>api('/settings/fish/',{method:'POST',body:JSON.stringify({key:fwKey,kg:kgv})}));
}
function delFishWeight(id){return runMutation(()=>api('/settings/fish/',{method:'DELETE',body:JSON.stringify({id})}))}
function setSvc(v){const n=Math.min(100,Math.max(0,parseFloat(v)||0));return runMutation(()=>api('/settings/',{method:'PATCH',body:JSON.stringify({service:n})}))}
function setP(k,v){const n=Math.max(0,parseFloat(v)||0);return runMutation(()=>api('/settings/',{method:'PATCH',body:JSON.stringify({prices:{[k]:n}})}))}
function setCost(k,v){const n=Math.max(0,parseFloat(v)||0);return runMutation(()=>api('/settings/',{method:'PATCH',body:JSON.stringify({costs:{[k]:n}})}))}
function setStock(k,v){const n=Math.max(0,parseFloat(v)||0);return runMutation(()=>api('/settings/',{method:'PATCH',body:JSON.stringify({stock:{[k]:n}})}))}
function resetAll(){
  if(!confirm('Hamma sotuvlar va buyurtmalar oʻchiriladi. Davom etasizmi?'))return;
  return runMutation(async()=>{await api('/settings/reset/',{method:'POST'});cur=null;draft={};draftFish=[];curFish=[];fishDirty=false});
}
function reopenSale(id){
  if(!confirm('Bu chek qayta ochilsinmi? Stol holati tiklanadi.'))return;
  return runMutation(()=>api(`/sales/${id}/reopen/`,{method:'POST'}));
}
function clearSales(){
  if(!confirm('Barcha cheklar oʻchiriladi. Davom etasizmi?'))return;
  return runMutation(()=>api('/sales/clear/',{method:'DELETE'}));
}
function closeDay(){
  if(!confirm('Bugungi kunlik yopilsinmi?'))return;
  return runMutation(async()=>{await api('/settings/close-day/',{method:'POST'});sdate=todayKey()});
}
function printInventory(){
  const day=sdate||todayKey();
  const daySales=S.sales.filter(x=>dkey(x.time)===day);
  const allQty=k=>daySales.reduce((a,x)=>a+(x.items[k]||0),0);
  const fishStock=(S.fishList||[]).reduce((a,e)=>a+(e.kg||0),0);
  const fishByType={};
  const fishCountByType={};
  (S.fishList||[]).forEach(e=>{fishByType[e.key]=(fishByType[e.key]||0)+(e.kg||0);fishCountByType[e.key]=(fishCountByType[e.key]||0)+1});
  const tabakaStock=(S.stock||{}).tabaka||0;
  const dateStr=day;
  const fishRows=FISH.map(k=>{const sold=allQty(k);const remaining=fishByType[k]||0;const remainingCount=fishCountByType[k]||0;const total=sold+remaining;return `<tr><td><b>${nm(k)}</b></td><td class="num">${kg(sold)}</td><td class="num">${kg(remaining)} (${remainingCount} dona)</td><td class="num">${kg(total)}</td></tr>`}).join('');
  const otherRows=OTH.map(k=>{const sold=allQty(k);const remaining=k==='tabaka'?tabakaStock:'—';const total=k==='tabaka'?sold+tabakaStock:sold;return `<tr><td><b>${nm(k)}</b></td><td class="num">${sold}</td><td class="num">${remaining}</td><td class="num">${total}</td></tr>`}).join('');
  const soldFish=FISH.reduce((a,k)=>a+allQty(k),0);
  lastInventoryPrint=`<div class="p-root">
    <div class="p-c p-big">FAYZ BALIQXONASI</div>
    <div class="p-c">Inventar hisoboti</div>
    <div class="p-sep">==================================</div>
    <div class="p-row"><span>Sana:</span><span>${esc(dateStr)}</span></div>
    <div class="p-sep">----------------------------------</div>
    <div class="p-bold">Baliq inventari</div>
    <table><thead><tr><th>Turi</th><th class="num">Sotilgan</th><th class="num">Qolgan</th><th class="num">Jami</th></tr></thead><tbody>${fishRows}</tbody>
      <tfoot><tr><td><b>Jami</b></td><td class="num">${kg(soldFish)}</td><td class="num">${kg(fishStock)}</td><td class="num">${kg(soldFish+fishStock)}</td></tr></tfoot></table>
    <div class="p-sep">----------------------------------</div>
    <div class="p-bold">Boshqa mahsulotlar</div>
    <table><thead><tr><th>Mahsulot</th><th class="num">Sotilgan</th><th class="num">Qolgan</th><th class="num">Jami</th></tr></thead><tbody>${otherRows}</tbody></table>
    <div class="p-sep">==================================</div>
    <div class="p-footer">Rahmat!</div>
  </div>`;
  lastInventoryPrintData={
    kind:'inventory',width:receiptWidth(),date:dateStr,
    fish:FISH.map(k=>({label:nm(k),sold:allQty(k),remaining:fishByType[k]||0,count:fishCountByType[k]||0})),
    other:OTH.map(k=>({label:nm(k),sold:allQty(k),remaining:k==='tabaka'?tabakaStock:'—'})),
    totals:{fishSold:soldFish,fishRemaining:fishStock}
  };
  document.getElementById('modal').innerHTML=`<div class="modal"><div><div class="acts" style="margin-bottom:10px;position:sticky;top:0;z-index:2;background:var(--card)"><button class="btn" onclick="printInventoryModal()">🖨 Chop etish</button><button class="btn ghost" onclick="document.getElementById('modal').innerHTML=''">Yopish</button></div><div class="rc" id="inventory-print">
    <div class="r-header">
      <div class="r-title">FAYZ BALIQXONASI</div>
      <div class="r-subtitle">🐟 Inventar Hisoboti</div>
    </div>
    <div class="r-divider">══════════════════════</div>
    <div class="r-info">
      <div class="r-row"><span>Sana:</span><span>${dateStr}</span></div>
    </div>
    <div class="r-divider">──────────────────────</div>
    <div style="margin:8px 0;font-weight:bold">🐟 Baliq Inventari</div>
    <table style="width:100%;border-collapse:collapse;margin:8px 0;font-size:11px">
      <thead><tr><th style="text-align:left;padding:2px">Turi</th><th style="text-align:right;padding:2px">Sotilgan (kg)</th><th style="text-align:right;padding:2px">Qolgan (kg, dona)</th><th style="text-align:right;padding:2px">Jami (kg)</th></tr></thead>
      <tbody>${fishRows}</tbody>
      <tfoot><tr><td style="font-weight:bold">Jami</td><td class="num">${kg(FISH.reduce((a,k)=>a+allQty(k),0))}</td><td class="num">${kg(fishStock)} (${Object.values(fishCountByType).reduce((a,b)=>a+b,0)} dona)</td><td class="num">${kg(FISH.reduce((a,k)=>a+allQty(k),0)+fishStock)}</td></tr></tfoot>
    </table>
    <div class="r-divider">──────────────────────</div>
    <div style="margin:8px 0;font-weight:bold">🥤 Boshqa Mahsulotlar</div>
    <table style="width:100%;border-collapse:collapse;margin:8px 0;font-size:11px">
      <thead><tr><th style="text-align:left;padding:2px">Mahsulot</th><th style="text-align:right;padding:2px">Sotilgan</th><th style="text-align:right;padding:2px">Qolgan</th><th style="text-align:right;padding:2px">Jami</th></tr></thead>
      <tbody>${otherRows}</tbody>
    </table>
    <div class="r-divider">══════════════════════</div>
    <div class="r-footer">
      <div class="r-thanks">Rahmat!</div>
    </div>
  </div></div></div>`;
}
async function printInventoryModal(){
  if(printBusy)return;
  if(!lastInventoryPrintData){alert('Avval inventar hisobotini oching.');return}
  printBusy=true;
  const btn=document.querySelector('#modal [onclick="printInventoryModal()"]');
  if(btn){btn.disabled=true;btn.textContent='Chop etilmoqda...'}
  try{
    let res;
    try{
      res=await printViaAgent(lastInventoryPrintData);
    }catch(e){
      if(e&&e.fromAgent)throw e;
      res=await api('/print/receipt/',{method:'POST',body:JSON.stringify(lastInventoryPrintData)});
      if(res&&res.fallback)await printHtml(lastInventoryPrint,'Inventar hisoboti');
    }
    document.getElementById('modal').innerHTML='';
    lastInventoryPrint=null;
    lastInventoryPrintData=null;
  }catch(e){printErr(e)}
  finally{
    printBusy=false;
    if(btn&&btn.isConnected){btn.disabled=false;btn.textContent='🖨 Chop etish'}
  }
}

function printSummary(){
  if(!lastAdminStats){alert('Avval Umumiy boʻlimini oching.');return}
  const {rev,fees,profit,fishKg,sl}=lastAdminStats;
  const dateStr=new Date().toLocaleString('uz');
  const busy=Object.entries(S.tables).filter(([n,t])=>money(t.items)>0);
  const payload={
    kind:'summary',width:receiptWidth(),date:dateStr,
    rows:[
      {label:'Umumiy tushum:',value:f(rev)+SM},
      {label:'Taomlar summasi:',value:f(rev-fees)+SM},
      {label:'Xizmat haqi:',value:f(fees)+SM},
      {label:'Chiqarilgan cheklar:',value:String(sl.length)},
      {label:'Sof foyda:',value:f(profit)+SM},
      {label:'Sotilgan baliq:',value:kg(fishKg)+' kg'}
    ],
    rooms:busy.map(([n,t])=>({label:lbl(n),value:f(grand(t.items,n))+SM,address:t.address||''})),
    sales:sl.slice(-5).reverse().map(s=>({id:s.id,table:lbl(s.table),value:f(s.total)+SM}))
  };
  lastSummaryPrintData=payload;
  const l=(a,b)=>`<div class="l"><span>${esc(a)}</span><span>${esc(b)}</span></div>`;
  const rowsHtml=payload.rows.map(r=>l(r.label,r.value)).join('');
  const roomsHtml=payload.rooms.length?payload.rooms.map(r=>l(r.label,r.value)+(r.address?`<div class="l"><span>${esc(r.address)}</span><span></span></div>`:'')).join(''):l('Hamma hona bo\'sh','');
  const salesHtml=payload.sales.length?payload.sales.map(s=>l('#'+s.id+' '+s.table,s.value)).join(''):l('Chek yo\'q','');
  lastSummaryPrint=`<div class="p-root"><div class="p-c p-big">FAYZ BALIQXONASI</div><div class="p-c">Umumiy hisobot</div><div class="p-sep">==================================</div><div class="p-row"><span>Sana:</span><span>${esc(dateStr)}</span></div>${rowsHtml}<div class="p-sep">----------------------------------</div><div class="p-bold">Band honalar</div>${roomsHtml}<div class="p-sep">----------------------------------</div><div class="p-bold">Oxirgi cheklar</div>${salesHtml}<div class="p-sep">==================================</div><div class="p-footer">Rahmat!</div></div>`;
  document.getElementById('modal').innerHTML=`<div class="modal"><div><div class="acts" style="margin-bottom:10px;position:sticky;top:0;z-index:2;background:var(--card)"><button class="btn" onclick="printSummaryModal()">🖨 Chop etish</button><button class="btn ghost" onclick="document.getElementById('modal').innerHTML=''">Yopish</button></div><div class="rc"><div class="r-header"><div class="r-title">FAYZ BALIQXONASI</div><div class="r-subtitle">📊 Umumiy hisobot</div></div><div class="r-divider">══════════════════════</div><div class="l"><span>Sana:</span><span>${esc(dateStr)}</span></div>${rowsHtml}<div class="r-divider">──────────────────────</div><div style="margin:8px 0;font-weight:bold">Band honalar</div>${roomsHtml}<div class="r-divider">──────────────────────</div><div style="margin:8px 0;font-weight:bold">Oxirgi cheklar</div>${salesHtml}<div class="r-divider">══════════════════════</div><div class="r-footer"><div class="r-thanks">Rahmat!</div></div></div></div></div>`;
}
async function printSummaryModal(){
  if(printBusy)return;
  if(!lastSummaryPrintData){alert('Avval umumiy hisobotni oching.');return}
  printBusy=true;
  const btn=document.querySelector('#modal [onclick="printSummaryModal()"]');
  if(btn){btn.disabled=true;btn.textContent='Chop etilmoqda...'}
  try{
    let res;
    try{
      res=await printViaAgent(lastSummaryPrintData);
    }catch(e){
      if(e&&e.fromAgent)throw e;
      res=await api('/print/receipt/',{method:'POST',body:JSON.stringify(lastSummaryPrintData)});
      if(res&&res.fallback)await printHtml(lastSummaryPrint,'Umumiy hisobot');
    }
    document.getElementById('modal').innerHTML='';
    lastSummaryPrint=null;
    lastSummaryPrintData=null;
  }catch(e){printErr(e)}
  finally{
    printBusy=false;
    if(btn&&btn.isConnected){btn.disabled=false;btn.textContent='🖨 Chop etish'}
  }
}

/* ---------- SERVER BILAN ALOQA ---------- */
function norm(x){x=x||{};x.prices={...DEF.prices,...(x.prices||{})};x.costs={...DEF.costs,...(x.costs||{})};x.tables=x.tables||{};x.tickets=x.tickets||[];x.sales=x.sales||[];x.seq=x.seq||1;if(x.service==null)x.service=10;x.fishList=x.fishList||[];x.stock=x.stock||{};x.closedDates=x.closedDates||[];x.retentionDays=x.retentionDays||10;for(const k in x.tables){const t=x.tables[k];if(t)t.items=t.items||{}}x.tickets.forEach(t=>{if(t)t.items=t.items||{}});x.sales.forEach(s=>{if(s){s.items=s.items||{};s.prices=s.prices||{}}});return x}
function apply(d){S=norm(d.state);rev=(d.rev!=null?d.rev:(d.state&&d.state._rev)||0)}
function status(ok){const e=document.getElementById('st');if(e){e.textContent=ok?'\u25cf onlayn':'\u25cf aloqa yoʻq';e.style.color=ok?'var(--ok)':'var(--bad)'}}
function errText(d,code){
  const p=code?'HTTP '+code+': ':'HTTP xato: ';
  if(!d)return p+'server javobi notoʻgʻri (JSON emas)';
  if(typeof d==='string')return p+d;
  if(d.error)return p+d.error;
  if(d.detail)return p+d.detail;
  const first=Object.entries(d)[0];
  return p+(first?first[0]+': '+[].concat(first[1]).join(', '):'nomaʼlum xato');
}
async function api(path,opts={}){
  let r;
  try{
    r=await fetch(API+path,{...opts,headers:{'Content-Type':'application/json',...(opts.headers||{})}});
  }catch(_){
    status(false);
    throw new Error('Server bilan aloqa yoʻq. Qayta urinib koʻring.');
  }
  let d=null;
  try{d=await r.json()}catch(_){}
  if(!r.ok)throw new Error(errText(d,r.status));
  status(true);
  return d;
}
function showError(e){status(false);console.error(e);alert('Saqlashda xatolik: '+(e&&e.message?e.message:e))}
async function sync(){
  const d=await api('/state/');
  apply(d);
  status(true);
  render();
  return true;
}
async function reload(){
  try{await sync();return true}catch(_){status(false);return false}
}
async function runMutation(fn){
  if(mutating)return false;
  mutating=true;
  try{await fn();await sync();return true}
  catch(e){showError(e);return false}
  finally{mutating=false}
}
function boot(){
  const countDone=x=>x.tickets.filter(t=>t.done).length;
  let pulling=false;
  window.__pullState=async function(){
    if(mutating||pulling)return;
    pulling=true;
    try{
      const d=await api('/state/');
      if(mutating||d.rev===rev||d.rev<rev)return;
      const o=S;
      apply(d);
      if(countDone(S)>countDone(o)&&route()!=='cook')beep();
      const ae=document.activeElement;
      if(!(ae&&/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)))render();
    }catch(e){status(false)}
    finally{pulling=false}
  };
  window.__checkRev=async function(){
    if(mutating||pulling)return;
    try{
      const d=await api('/rev/');
      status(true);
      if(d&&d.rev!=null&&d.rev!==rev)await window.__pullState();
    }catch(e){status(false)}
  };
  // Boshlang'ich yuklash
  (async()=>{
    try{await sync()}catch(e){status(false)}
    connectRealtime();
  })();
  // Yengil zaxira tekshiruv: faqat rev raqami so'raladi (to'liq holat emas).
  setInterval(()=>window.__checkRev(),1500);
}

/* ---------- REAL-TIME (Go server) ---------- */
let rtSource=null,rtFails=0;
function realtimeBase(){
  try{if(window.REALTIME_URL)return String(window.REALTIME_URL).replace(/\/+$/,'')}catch(e){}
  const meta=document.querySelector('meta[name="realtime-url"]');
  if(meta&&meta.content)return String(meta.content).replace(/\/+$/,'');
  // HTTPS sahifada bir xil domendagi `/rt/` nginx orqali Go serverga ulanadi
  // (aralash kontent bloklanmaydi). Lokal HTTP'da esa to'g'ridan-to'g'ri 8787.
  if(location.protocol==='https:')return location.origin+'/rt';
  return location.protocol+'//'+location.hostname+':8787';
}
function connectRealtime(){
  if(typeof EventSource==='undefined'||rtSource)return;
  const url=realtimeBase()+'/events?role='+encodeURIComponent(route());
  try{rtSource=new EventSource(url)}catch(e){rtSource=null;return}
  rtSource.addEventListener('hello',()=>{rtFails=0;window.__checkRev()});
  rtSource.addEventListener('rev',ev=>{
    rtFails=0;
    try{const d=JSON.parse(ev.data);if(d&&d.rev!=null&&d.rev!==rev)window.__pullState()}
    catch(e){}
  });
  rtSource.onerror=()=>{
    rtFails++;
    // Go server o'chirilgan bo'lsa, tez-tez urinishni to'xtatamiz: rev-polling
    // baribir 1.5 sekundda yangilab turadi.
    if(rtFails>=4&&rtSource){
      try{rtSource.close()}catch(e){}
      rtSource=null;
      setTimeout(connectRealtime,30000);
    }
  };
}
render();boot();
