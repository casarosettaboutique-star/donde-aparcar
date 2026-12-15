import CONFIG from './config.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CITIES = {xativa:{n:'Xàtiva',c:[38.9898,-0.5196],r:8,z:15}, valencia:{n:'València',c:[39.4699,-0.3763],r:14,z:14}};
const ZONAS = {azul:'Azul', blanca:'Blanca', pmr:'Plaza PMR', parking:'Parking', otra:'Otra'};
const ZONAS_L = {azul:'Zona azul', blanca:'Zona blanca', pmr:'Plaza PMR (movilidad reducida)', parking:'Parking', otra:'Otra zona'};
const PMR_BLUE = '#0b4fb3';
const DIAS = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const ls = {get(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}, set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};

let city = ls.get('aparca.city') || 'xativa';
let pmrOn = ls.get('aparca.pmr') === true;   // ¿el usuario tiene tarjeta de estacionamiento PMR?
let entries = [], store = null, plan = null, near = false, me = null, uid = 'local';
let isAdmin = false, listening = false, blocked = [];
let confirmId = null, savedTimer = null;
let form = {tipo:'hueco', zona: ls.get('aparca.zona') || 'blanca'};

const tipo = d => d===0 ? 'dom' : d===6 ? 'sab' : 'lab';
const norm = s => (s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/\b(calle|carrer|c\/|avenida|avinguda|av\.?|plaza|placa|pl\.)\b/g,'').replace(/\s+/g,' ').trim();
const hm = h => {const H=Math.floor(h), M=Math.round((h-H)*60)%60; return String(H).padStart(2,'0')+':'+String(M).padStart(2,'0')};
const nowDH = () => {const d=new Date(); return {dia:d.getDay(), hora:d.getHours()+d.getMinutes()/60}};
const isHueco = e => e.tipo === 'hueco';
const cnt = e => Math.max(1, Math.min(5, Number(e.n) || 1));            // nº de huecos vistos juntos (1–5+)
const qf = q => Math.min(3.2, 1 + Math.log2(q) * 0.95);                 // peso con tope: 3 huecos ≈ 2,5×, 5+ ≈ 3,2×
const km = (a,b) => {const R=6371, t=Math.PI/180, dl=(b[0]-a[0])*t, dg=(b[1]-a[1])*t; const x=Math.sin(dl/2)**2+Math.cos(a[0]*t)*Math.cos(b[0]*t)*Math.sin(dg/2)**2; return 2*R*Math.asin(Math.sqrt(x))};
const cityOf = (lat,lng) => {for (const [k,v] of Object.entries(CITIES)) if (km([lat,lng],v.c) < v.r) return k; return 'otra'};
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const badge = (p,z) => z==='pmr' ? PMR_BLUE : p >= .7 ? '#158552' : p >= .45 ? '#9a6700' : '#c0392b';
const dot = p => p >= .7 ? '#1f9d63' : p >= .45 ? '#f0a91b' : '#e2483a';
const fmtDist = d => d==null ? '' : d<1 ? Math.round(d*1000/10)*10+' m' : d.toFixed(1)+' km';
const status = t => { $('#status').textContent = t };
const mapsUrl = g => g.pos ? `https://www.google.com/maps/dir/?api=1&destination=${g.pos[0].toFixed(6)},${g.pos[1].toFixed(6)}` : 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(g.calle+', '+CITIES[city].n);
const ICON_CHEV = '<svg class="chev" width="9" height="15" viewBox="0 0 9 15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 1.5l6 6-6 6"/></svg>';

/* ---------- datos de ejemplo (solo mientras no hay datos reales) ---------- */
const SAMPLE = (() => {
  const s = [['Albereda Jaume I','azul',38.98895,-0.52185],['Carrer Montcada','blanca',38.98710,-0.51980],['Avinguda de Selgas','azul',38.99185,-0.52050],['Carrer de la Reina','azul',38.98835,-0.51820],["Plaça de l'Espanyoleto",'blanca',38.98990,-0.52320],['Avinguda Jaume Beltran','blanca',38.99430,-0.52480]];
  const out=[]; let r=7; const rnd=()=>(r=(r*9301+49297)%233280)/233280;
  for (let i=0;i<70;i++){const k=Math.floor(rnd()*s.length), dia=Math.floor(rnd()*7), hora=8+rnd()*13;
    const busy=(hora>9&&hora<10.5)||(hora>13&&hora<14.5)||(hora>18&&hora<20); const base=[3,9,6,12,4,2][k];
    out.push({id:'s'+i,ciudad:'xativa',calle:s[k][0],zona:s[k][1],min:Math.max(0,Math.round(base*(busy?1.8:.7)*(.5+rnd()))),dia,hora,ts:0,tipo:'aparcado',lat:s[k][2]+(rnd()-.5)*.0005,lng:s[k][3]+(rnd()-.5)*.0005});}
  for (let i=0;i<50;i++){const k=[0,4,5,2,4,5,1][Math.floor(rnd()*7)], dia=Math.floor(rnd()*7), hora=8+rnd()*13;
    out.push({id:'h'+i,ciudad:'xativa',calle:s[k][0],zona:s[k][1],dia,hora,ts:0,tipo:'hueco',lat:s[k][2]+(rnd()-.5)*.0005,lng:s[k][3]+(rnd()-.5)*.0005});}
  for (let i=0;i<8;i++){ const dia=Math.floor(rnd()*7), hora=9+rnd()*11;
    out.push({id:'p'+i,ciudad:'xativa',calle:'Albereda Jaume I',zona:'pmr',dia,hora,ts:0,tipo:'hueco',lat:38.98930+(rnd()-.5)*.0002,lng:-0.52120+(rnd()-.5)*.0002}); }
  return out;
})();
function data(){const real=entries.filter(e=>e.ciudad===city); return real.length?{list:real,demo:false}:{list:city==='xativa'?SAMPLE:[],demo:city==='xativa'}}

/* ---------- modelo de probabilidad ---------- */
// Agrupa los registros por CALLE y CERCANÍA: los de la misma calle a menos de ~100 m
// forman un solo punto (aunque se marcaran andando, cada uno con su GPS).
// Las plazas PMR van siempre aparte. Sin GPS: se agrupan solo por nombre de calle.
const CLUSTER_KM = 0.1;
function clusterKeys(list){
  const keys = new Map(), groups = {};
  const named = list.filter(e=>e.lat!=null && e.calle && e.calle!=='Punto sin nombre');
  const guess = e => { let best='', bd=0.06; for (const o of named){ const d=km([e.lat,e.lng],[o.lat,o.lng]); if (d<bd){ bd=d; best=norm(o.calle); } } return best; };
  for (const e of list){
    let nombre = e.calle && e.calle!=='Punto sin nombre' ? norm(e.calle) : '';
    if (!nombre && e.lat!=null) nombre = guess(e);   // sin nombre: toma el de la calle marcada más cercana (<60 m)
    const base = (e.zona==='pmr' ? 'p:' : '') + (nombre || '~');
    if (e.lat==null || e.lng==null){ keys.set(e, 'c'+base); continue; }
    (groups[base] || (groups[base] = [])).push(e);
  }
  for (const [base, arr] of Object.entries(groups)){
    const cl = [];
    arr.sort((a,b)=> (a.ts-b.ts) || (a.lat-b.lat));
    for (const e of arr){
      let best = null, bd = Infinity;
      for (const c of cl){ const d = km([e.lat,e.lng],[c.la/c.k, c.lo/c.k]); if (d < bd){ bd = d; best = c; } }
      if (best && bd <= CLUSTER_KM){ best.la += e.lat; best.lo += e.lng; best.k++; keys.set(e, best.id); }
      else { const c = {id:'g'+base+'#'+cl.length, la:e.lat, lo:e.lng, k:1}; cl.push(c); keys.set(e, c.id); }
    }
  }
  return keys;
}
function rank(list, dia, hora){
  const by = {}, K = clusterKeys(list);
  for (const e of list){
    let d = Math.abs(e.hora-hora); d = Math.min(d, 24-d);
    let w = Math.exp(-(d*d)/(2*1.5*1.5));                       // parecido de hora (±1,5 h)
    w *= e.dia===dia ? 1.2 : (tipo(e.dia)===tipo(dia) ? 1 : .35); // mismo día / laborable-finde
    const k = K.get(e);
    const g = by[k] || (by[k] = {k, calles:{}, z:{}, W:0, Wf:0, Wm:0, Wp:0, n:0, nh:0, mx:1, la:0, lo:0, ng:0});
    if (isHueco(e)) { const q = cnt(e); w *= .7 * qf(q); g.W += w; g.Wf += w; g.nh += q; g.mx = Math.max(g.mx, q); }   // huecos vistos: cuentan como "fácil", más si eran varios
    else if (e.min==null) { w *= .8; g.W += w; g.Wf += w; g.n++; }   // aparcó, sin saber cuánto tardó
    else { g.W += w; g.Wf += w*(e.min<=5?1:0); g.Wm += w*e.min; g.Wp += w; g.n++; }
    if (e.calle && e.calle!=='Punto sin nombre') g.calles[e.calle] = (g.calles[e.calle]||0)+1;
    g.z[e.zona] = (g.z[e.zona]||0)+1;
    if (e.lat!=null){ g.la+=e.lat; g.lo+=e.lng; g.ng++; }
  }
  const top = o => (Object.entries(o).sort((a,b)=>b[1]-a[1])[0]||[''])[0];
  return Object.values(by).filter(g=>g.W>.05).map(g=>({...g,
    p:(g.Wf+1)/(g.W+2), m:g.Wp>.05?g.Wm/g.Wp:null, zona:top(g.z)||'otra', calle:top(g.calles)||'Punto sin nombre',
    pos:g.ng?[g.la/g.ng,g.lo/g.ng]:null}))
    .map(g=>({...g, dist: me&&g.pos ? km(me,g.pos) : null}))
    .filter(g=>!near || (g.dist!=null && g.dist<=1))
    .sort((a,b)=>b.p-a.p || (a.m??99)-(b.m??99));
}
const metaOf = g => [ZONAS_L[g.zona]||g.zona, fmtDist(g.dist), g.m!=null?`unos ${Math.max(1,Math.round(g.m))} min`:''].filter(Boolean).join(' · ');

/* ---------- mapa ---------- */
const PMR_SVG = '<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect x="1.5" y="1.5" width="27" height="27" rx="7" fill="#0b4fb3" stroke="#fff" stroke-width="3"/><g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="14" cy="8.3" r="1.6" fill="#fff" stroke="none"/><path d="M13.5 11v5h5l2 4.5"/><path d="M11 13.6a5 5 0 1 0 6.4 6.2"/></g></svg>';
let map=null, layer=null, meMarker=null, mapCity=null;
function initMap(){
  if (!window.L) { status('No se ha podido cargar el mapa.'); return; }
  map = L.map('map', {zoomControl:false, attributionControl:true}).setView(CITIES[city].c, CITIES[city].z);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19, attribution:'© OpenStreetMap'}).addTo(map);
  layer = L.layerGroup().addTo(map); mapCity = city;
}
function renderMap(r){
  if (!map) return;
  if (mapCity !== city){ map.setView(CITIES[city].c, CITIES[city].z); mapCity = city; }
  layer.clearLayers();
  for (const g of r){ if (!g.pos) continue;
    if (g.zona==='pmr'){
      const icon = L.divIcon({className:'pmr-pin', iconSize:[30,30], iconAnchor:[15,15], html:PMR_SVG});
      const pm = L.marker(g.pos, {icon, title:'Plaza PMR'});
      pm.bindPopup(`<b>Plaza PMR · ${esc(g.calle)}</b><br>Reservada para personas con tarjeta de estacionamiento de movilidad reducida.<br>Vista libre: ${g.nh} ${g.nh===1?'vez':'veces'} · ${Math.round(g.p*100)}% a esta hora<br><a href="${mapsUrl(g)}" target="_blank" rel="noopener">Cómo llegar ›</a>`);
      layer.addLayer(pm); continue;
    }
    const m = g.mx >= 2
      ? L.marker(g.pos, {icon: L.divIcon({className:'n-pin', iconSize:[30,30], iconAnchor:[15,15], html:`<div style="width:30px;height:30px;border-radius:50%;background:${dot(g.p)};border:3px solid #fff;box-sizing:border-box;color:#fff;font:700 13px/24px -apple-system,system-ui,sans-serif;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.3)">${g.mx>=5?'5+':g.mx}</div>`}), title:`Hasta ${g.mx} huecos a la vez`})
      : L.circleMarker(g.pos, {radius:7+Math.min(9,(g.n+g.nh)/2), color:'#fff', weight:3, fillColor:dot(g.p), fillOpacity:1});
    m.bindPopup(`<b>${esc(g.calle)}</b><br>${Math.round(g.p*100)}% de encontrar sitio en 5 min o menos<br>${esc(metaOf(g))}<br><a href="${mapsUrl(g)}" target="_blank" rel="noopener">Cómo llegar ›</a>`);
    layer.addLayer(m);
  }
  if (me){ if(!meMarker) meMarker=L.circleMarker(me,{radius:8,color:'#fff',weight:3.5,fillColor:'#1257c4',fillOpacity:1}).addTo(map); else meMarker.setLatLng(me); }
}

/* ---------- pintar ---------- */
function current(){ const {dia,hora} = plan || nowDH(); const {list,demo} = data(); const all = rank(list,dia,hora); return {dia,hora,list,demo,all,r:all.filter(g=>g.zona!=='pmr' || pmrOn)}; }
function render(){
  const {dia,hora,list,demo,r,all} = current();
  $('#cities').innerHTML = Object.entries(CITIES).map(([k,v])=>`<button data-c="${k}" aria-pressed="${k===city}">${v.n}</button>`).join('');
  $('#whenLbl').textContent = (plan ? 'El ' : 'Ahora · ') + DIAS[dia] + ' ' + hm(hora) + (near ? ' · cerca de ti' : '');
  $('#btnWhen').textContent = plan ? 'Volver a ahora' : 'Otra hora';
  for (const [d,h] of [['#pDia','#pHora'],['#pDia2','#pHora2']]) { if (document.activeElement!==$(d)) $(d).value = dia; if (document.activeElement!==$(h)) $(h).value = hm(hora); }
  renderMap(all);
  const g = r[0];
  $('#best').innerHTML = g
    ? `<div class="pick"><div class="badge" style="background:${badge(g.p,g.zona)}">${Math.round(g.p*100)}%</div><div class="t"><span class="sub">${demo?'Ejemplo · ':''}Mejor opción</span><b>${esc(g.calle)}</b><span class="sub">${esc(metaOf(g))}</span></div><a class="go" href="${mapsUrl(g)}" target="_blank" rel="noopener">Ir</a></div>`
    : `<div class="pick"><div class="t"><b>Aún no hay datos aquí</b><span class="sub">${near?'Nada a menos de 1 km para esta hora.':'Marca los huecos que veas y, en unos días, la app te dirá dónde aparcar.'}</span></div></div>`;
  renderRank(r, list, demo, dia, hora); renderHist();
}
function renderRank(r, list, demo, dia, hora){
  const np = list.filter(e=>!isHueco(e) && e.min!=null).length;
  $('#dataCount').textContent = demo ? 'Datos de ejemplo' : `${list.length} datos`;
  $('#rankSub').textContent = `${CITIES[city].n} · ${plan?'':'ahora, '}${DIAS[dia]} ${hm(hora)}${near?' · a menos de 1 km':''}`;
  $('#demo').hidden = !demo;
  $('#recs').innerHTML = r.length ? r.slice(0,10).map(g=>`<a class="li" href="${mapsUrl(g)}" target="_blank" rel="noopener"><div class="badge" style="background:${badge(g.p,g.zona)}">${Math.round(g.p*100)}%</div><div class="t"><b>${esc(g.calle)}</b><span class="sub">${esc(metaOf(g))}</span></div>${ICON_CHEV}</a>`).join('')
    : `<div class="empty">${near?'No hay datos a menos de 1 km de ti para esta hora.':'Todavía no hay datos en '+esc(CITIES[city].n)+'. Cada hueco que marquéis suma.'}</div>`;
  const ap = list.filter(e=>!isHueco(e) && e.min!=null), hs=[];
  for (let h=7;h<=23;h++){ const xs=ap.filter(e=>Math.floor(e.hora)===h); hs.push({h, v:xs.length?xs.reduce((a,e)=>a+e.min,0)/xs.length:null}); }
  const vals = hs.filter(x=>x.v!=null).map(x=>x.v), max = Math.max(1,...vals);
  const cut = [...vals].sort((a,b)=>b-a)[Math.min(2,vals.length-1)] ?? Infinity;
  $('#hours').innerHTML = hs.map(x=>`<i title="${x.h} h: ${x.v==null?'sin datos':Math.round(x.v)+' min'}" class="${x.v!=null&&x.v>=cut&&vals.length>3?'hot':''}" style="height:${x.v==null?0:Math.max(4,x.v/max*100)}%"></i>`).join('');
  $('#hoursHdr').textContent = np ? `Minutos buscando sitio según la hora (${np} aparcamientos)` : 'Minutos buscando sitio según la hora (aún sin aparcamientos cronometrados)';
}
function renderHist(){
  const real = entries.filter(e=>e.ciudad===city).sort((a,b)=>b.ts-a.ts);
  $('#histHdr').textContent = real.length ? `Últimos registros (${real.length})` : 'Últimos registros';
  $('#hist').innerHTML = real.length ? real.slice(0,30).map(e=>{const d=new Date(e.ts); const mine = !store?.cloud || isAdmin || e.autor===uid;
    return `<div class="li"><div class="t"><b style="font-size:16px">${esc(e.calle||'Localizando calle…')}</b><span class="sub">${isHueco(e)?(cnt(e)>1?(cnt(e)>=5?'5 o más':cnt(e))+' huecos vistos':'Hueco visto'):e.min==null?'Aparcado':'Aparcado tras '+Number(e.min)+' min'} · ${esc(ZONAS_L[e.zona]||e.zona)} · ${DIAS[e.dia].slice(0,3)} ${d.getDate()}/${d.getMonth()+1} ${hm(e.hora)}</span></div>${mine?`<button class="del ${confirmId===e.id?'sure':''}" data-del="${esc(e.id)}">${confirmId===e.id?'¿Borrar?':'Borrar'}</button>`:''}</div>`}).join('')
    : '<div class="empty">Aún no hay registros en esta ciudad.</div>';
  $('#calles').innerHTML = [...new Set(real.map(e=>e.calle).filter(Boolean))].map(c=>`<option value="${esc(c)}">`).join('');
}

/* ---------- tiempo buscando: se estima solo ---------- */
// Momento en que se abrió (o se volvió a abrir) la app: si alguien la abre mientras busca sitio
// y luego pulsa "He aparcado", ese intervalo es una buena estimación del tiempo buscando.
let openedAt = Date.now(), hiddenAt = null;
document.addEventListener('visibilitychange', ()=>{ if (document.hidden) hiddenAt = Date.now(); else { if (!hiddenAt || Date.now()-hiddenAt > 5*60000) openedAt = Date.now(); hiddenAt = null; } });
const estimateMin = () => { const m = (Date.now()-openedAt)/60000; return m >= 1 && m <= 40 ? Math.round(m) : null; };
const TARDE = [['Nada',1],['2–5 min',3],['5–10 min',7],['10–20 min',15],['Más de 20',25]];
const tardeIdx = m => m==null ? -1 : m<=1 ? 0 : m<=5 ? 1 : m<=10 ? 2 : m<=20 ? 3 : 4;
function tick(){}

/* ---------- GPS y calle ---------- */
function gps(){
  return new Promise((res,rej)=>{
    if (!navigator.geolocation) return rej(new Error('Este móvil no da acceso al GPS'));
    navigator.geolocation.getCurrentPosition(p=>res({lat:p.coords.latitude,lng:p.coords.longitude,acc:Math.round(p.coords.accuracy)}), rej, {enableHighAccuracy:true, timeout:15000, maximumAge:10000});
  });
}
async function streetOf(lat,lng, intento=0){
  try{
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=17&accept-language=es`, {headers:{'Accept':'application/json'}});
    if (!r.ok) throw new Error(r.status);
    const a = (await r.json()).address || {};
    const n = a.road || a.pedestrian || a.square || a.footway || a.neighbourhood || '';
    if (n || intento) return n;
  }catch(e){ if (intento) return ''; }
  await new Promise(r=>setTimeout(r, 1500));   // el servicio de calles admite ~1 consulta por segundo: reintenta una vez
  return streetOf(lat, lng, 1);
}
function zonaFor(lat,lng){ // la zona más usada a menos de ~60 m; si no, la última que usaste
  const c = {}; entries.filter(e=>e.lat!=null && e.zona!=='pmr' && km([lat,lng],[e.lat,e.lng])<.06).forEach(e=>c[e.zona]=(c[e.zona]||0)+1);
  return (Object.entries(c).sort((a,b)=>b[1]-a[1])[0]||[form.zona])[0];
}

/* ---------- guardar con un toque ---------- */
async function quickSave(kind, btn){
  if (!store){ showError('La app aún se está cargando. Prueba en un segundo.'); return; }
  const label = btn.innerHTML; btn.disabled = true; btn.textContent = 'Localizando…';
  try{
    const g = await gps(); me = [g.lat,g.lng];
    const est = kind==='aparcado' ? estimateMin() : null;
    const t = est ? new Date(Date.now()-est*60000) : new Date();
    const e = {id:newId(), tipo:kind, ciudad:cityOf(g.lat,g.lng), calle:'', zona:zonaFor(g.lat,g.lng),
      dia:t.getDay(), hora:t.getHours()+t.getMinutes()/60, ts:Date.now(), lat:+g.lat.toFixed(6), lng:+g.lng.toFixed(6), acc:g.acc, autor:uid};
    if (kind==='aparcado') e.min = est;   // null = aún no sabemos cuánto tardó
    if (e.ciudad!=='otra' && e.ciudad!==city){ city=e.ciudad; ls.set('aparca.city',city); }
    await store.put(e); showSaved(e);
    const calle = await streetOf(e.lat,e.lng);
    const cur = entries.find(x=>x.id===e.id) || e;
    if (cur && !cur.calle){ const n={...cur, calle: calle || 'Punto sin nombre'}; await store.put(n); if (!$('#saved').hidden && $('#saved').dataset.id===e.id) showSaved(n, true); }
  }catch(err){
    showError(err && err.code===1 ? 'No has dado permiso para usar tu ubicación. Actívalo en los ajustes del navegador o apúntalo a mano.' : 'No se ha podido obtener tu posición. Prueba otra vez o apúntalo a mano.');
  }finally{ btn.disabled=false; btn.innerHTML=label; }
}
function openModal(id){ $('#scrim').hidden=false; $(id).hidden=false; }
function closeModals(){ clearTimeout(savedTimer); $('#scrim').hidden=true; $('#saved').hidden=true; $('#manual').hidden=true; }
function showSaved(e, keepTimer){
  const m = $('#saved'); m.dataset.id = e.id;
  const today = new Date().toDateString();
  const nToday = entries.filter(x=>isHueco(x) && x.ciudad===e.ciudad && new Date(x.ts).toDateString()===today).length;
  m.innerHTML = `<div class="grab"></div>
    <div style="display:flex;flex-direction:column;gap:8px"><div class="ok"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg></div>
    <h2>${isHueco(e)?(cnt(e)>1?(cnt(e)>=5?'5+':cnt(e))+' huecos guardados':'Hueco guardado'):'Aparcamiento guardado'}</h2>
    <div class="sub center">${esc(e.calle||'Buscando el nombre de la calle…')} · ${hm(e.hora)}${e.acc?' · precisión '+e.acc+' m':''}</div></div>
    ${!isHueco(e) ? `<div><div class="flbl">¿Cuánto has tardado en encontrar sitio?</div><div class="seg big tarde" role="group" aria-label="Tiempo buscando">${TARDE.map(([l,v],i)=>`<button data-tm="${v}" aria-pressed="${i===tardeIdx(e.min)}">${l}</button>`).join('')}</div></div>` : ''}
    ${isHueco(e) ? `<div><div class="flbl">¿Cuántos huecos hay?</div><div class="seg big" role="group" aria-label="Cuántos huecos">${[1,2,3,4,5].map(q=>`<button data-hn="${q}" aria-pressed="${q===cnt(e)}">${q===5?'5+':q}</button>`).join('')}</div></div>` : ''}
    <div><div class="flbl">Tipo de zona</div><div class="seg big zonas" role="group" aria-label="Tipo de zona">${Object.entries(ZONAS).map(([k,v])=>`<button data-tz="${k}" aria-pressed="${k===e.zona}">${v}</button>`).join('')}</div></div>
    ${store?.cloud ? `<div class="note"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--blue)" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><circle cx="17" cy="9" r="2.5"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M15 14c3 0 6 1.6 6 4.5"/></svg><span>Ya lo ve todo el grupo. Hoy lleváis ${nToday} ${nToday===1?'hueco':'huecos'} en ${esc(CITIES[e.ciudad]?.n||'esta zona')}.</span></div>` : ''}
    <div style="display:flex;flex-direction:column;gap:4px"><button class="cap c-dark" data-close>Listo</button><button class="link" data-undo="${esc(e.id)}">Deshacer</button></div>`;
  openModal('#saved');
  if (!keepTimer){ clearTimeout(savedTimer); savedTimer = setTimeout(closeModals, 10000); }
}
function showError(msg){
  const m=$('#saved'); m.dataset.id='';
  m.innerHTML = `<div class="grab"></div><h2 style="font-size:20px">${esc(msg)}</h2><div style="display:flex;flex-direction:column;gap:4px"><button class="cap c-dark" data-manual>Apuntar a mano</button><button class="link" data-close style="color:var(--blue)">Cerrar</button></div>`;
  clearTimeout(savedTimer); openModal('#saved');
}

/* ---------- formulario manual ---------- */
function renderForm(){
  $('#fTipo').innerHTML = [['hueco','Hueco visto'],['aparcado','He aparcado']].map(([k,v])=>`<button type="button" data-ft="${k}" aria-pressed="${k===form.tipo}">${v}</button>`).join('');
  $('#fZona').innerHTML = Object.entries(ZONAS).map(([k,v])=>`<button type="button" data-z="${k}" aria-pressed="${k===form.zona}">${v}</button>`).join('');
  $('#lMin').hidden = form.tipo==='hueco';
}
function openManual(){
  closeModals(); const t = new Date(); $('#fHora').value = hm(t.getHours()+t.getMinutes()/60);
  $('#fMin').value = '';
  form.tipo = 'hueco'; renderForm(); openModal('#manual'); setTimeout(()=>$('#fCalle').focus(),50);
}

/* ---------- almacenamiento ---------- */
async function initStore(){
  const fb = CONFIG && CONFIG.firebase;
  if (!(fb && fb.apiKey && !String(fb.apiKey).includes('...'))) return localStore();
  const V = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const [{initializeApp}, fs, au] = await Promise.all([import(V+'firebase-app.js'), import(V+'firebase-firestore.js'), import(V+'firebase-auth.js')]);
  const app = initializeApp(fb);
  const auth = au.getAuth(app);
  try { await au.getRedirectResult(auth); } catch(e){}
  await new Promise(r=>{ const un=au.onAuthStateChanged(auth,u=>{ un(); r(u); }); });
  if (!auth.currentUser) await au.signInAnonymously(auth);
  const u = auth.currentUser; uid = u.uid;
  isAdmin = !!u.email && !!CONFIG.adminEmail && u.email.toLowerCase()===String(CONFIG.adminEmail).toLowerCase();
  let db; try { db = fs.initializeFirestore(app, {localCache: fs.persistentLocalCache()}); } catch(e){ db = fs.getFirestore(app); }
  const col = fs.collection(db, 'registros');
  const bdoc = id => fs.doc(db, 'bloqueados', id);
  return {cloud:true,
    put: e => fs.setDoc(fs.doc(col, e.id), e),
    del: id => fs.deleteDoc(fs.doc(col, id)),
    listen: cb => fs.onSnapshot(col, s => cb(s.docs.map(d=>({...d.data(), id:d.id}))), err => { listening=false; status('Sin acceso a los datos: '+err.code); }),
    watchBlocked: cb => fs.onSnapshot(fs.collection(db,'bloqueados'), s => cb(s.docs.map(d=>({...d.data(), id:d.id})))),
    block: id => fs.setDoc(bdoc(id), {ts:Date.now()}),
    unblock: id => fs.deleteDoc(bdoc(id)),
    login: async () => { const p = new au.GoogleAuthProvider(); p.setCustomParameters({prompt:'select_account'});
      try { await au.signInWithPopup(auth, p); } catch(e){ if (/popup|environment|cancelled/.test(e.code||'')) await au.signInWithRedirect(auth, p); else throw e; }
      location.reload(); },
    logout: async () => { await au.signOut(auth); location.reload(); }
  };
}
function localStore(){
  return {cloud:false,
    put: async e => { const i=entries.findIndex(x=>x.id===e.id); if(i>=0) entries[i]=e; else entries.push(e); ls.set('aparca.entries',entries); render(); },
    del: async id => { entries=entries.filter(x=>x.id!==id); ls.set('aparca.entries',entries); render(); },
    listen: cb => cb(ls.get('aparca.entries')||[])};
}

/* ---------- eventos ---------- */
$('#cities').addEventListener('click', ev=>{const b=ev.target.closest('[data-c]'); if(!b) return; city=b.dataset.c; ls.set('aparca.city',city); near=false; setSeg('now'); render();});
$('#btnPark').addEventListener('click', e=>quickSave('aparcado', e.currentTarget));
$('#btnSeen').addEventListener('click', e=>quickSave('hueco', e.currentTarget));
$('#btnWhen').addEventListener('click', ()=>{ if (plan){ plan=null; $('#timepick').hidden=true; setSeg('now'); } else { $('#timepick').hidden=!$('#timepick').hidden; } render(); });
$('#btnList').addEventListener('click', ()=>{ $('#rank').hidden=false; });
$('#btnBack').addEventListener('click', ()=>{ $('#rank').hidden=true; });
$('#btnLoc').addEventListener('click', async ()=>{ try{ const g=await gps(); me=[g.lat,g.lng]; const c=cityOf(g.lat,g.lng); if(c!=='otra'&&c!==city){city=c; ls.set('aparca.city',city);} render(); map&&map.setView(me,17); }catch(e){ showError('No se ha podido obtener tu posición.'); } });
$('#btnManual').addEventListener('click', openManual);
$('#btnClose').addEventListener('click', closeModals);
$('#scrim').addEventListener('click', closeModals);
$('#btnShare').addEventListener('click', async ()=>{ const url=location.href.split('#')[0];
  try{ if (navigator.share){ await navigator.share({title:'Dónde aparcar', text:'Únete a nuestra app para encontrar aparcamiento', url}); return; } await navigator.clipboard.writeText(url); $('#btnShare').textContent='Enlace copiado'; setTimeout(()=>$('#btnShare').textContent='Copiar enlace',2000);}catch(e){} });
$('#fTipo').addEventListener('click', ev=>{const b=ev.target.closest('[data-ft]'); if(!b) return; form.tipo=b.dataset.ft; renderForm();});
$('#fZona').addEventListener('click', ev=>{const b=ev.target.closest('[data-z]'); if(!b) return; form.zona=b.dataset.z; if (form.zona!=='pmr') ls.set('aparca.zona',form.zona); renderForm();});
$('#form').addEventListener('submit', async ev=>{
  ev.preventDefault(); if(!store) return; const calle=$('#fCalle').value.trim(); if(!calle) return;
  const [H,M] = $('#fHora').value.split(':').map(Number); const t=new Date(); t.setHours(H,M,0,0);
  const e = {id:newId(), tipo:form.tipo, ciudad:city, calle, zona:form.zona, dia:t.getDay(), hora:H+M/60, ts:Date.now(), autor:uid};
  if (form.tipo==='aparcado') e.min = $('#fMin').value==='' ? null : Math.max(0,Number($('#fMin').value));
  try{ await store.put(e); $('#form').reset(); closeModals(); showSaved(e); }catch(err){ status('No se ha podido guardar: '+err.message); }
});
$('#saved').addEventListener('click', async ev=>{
  const z=ev.target.closest('[data-tz]'), u=ev.target.closest('[data-undo]'), m=ev.target.closest('[data-manual]'), c=ev.target.closest('[data-close]');
  if (c){ closeModals(); return; }
  if (m){ openManual(); return; }
  if (u){ try{ await store.del(u.dataset.undo); }catch(e){} closeModals(); return; }
  const hn=ev.target.closest('[data-hn]');
  if (hn){ clearTimeout(savedTimer); const e=entries.find(x=>x.id===$('#saved').dataset.id); if(!e) return; const n={...e, n:Number(hn.dataset.hn)}; await store.put(n); showSaved(n,true); return; }
  const tm=ev.target.closest('[data-tm]');
  if (tm){ clearTimeout(savedTimer); const e=entries.find(x=>x.id===$('#saved').dataset.id); if(!e) return; const n={...e, min:Number(tm.dataset.tm)}; await store.put(n); showSaved(n,true); return; }
  if (z){ clearTimeout(savedTimer); const e=entries.find(x=>x.id===$('#saved').dataset.id); if(!e) return; const n={...e, zona:z.dataset.tz}; if (n.zona!=='pmr'){ form.zona=n.zona; ls.set('aparca.zona',n.zona); } await store.put(n); showSaved(n,true); }
});
$('#hist').addEventListener('click', async ev=>{const b=ev.target.closest('[data-del]'); if(!b) return; const id=b.dataset.del;
  if (confirmId!==id){ confirmId=id; renderHist(); return; } confirmId=null; try{ await store.del(id); }catch(e){ status('No se ha podido borrar.'); }});

function setSeg(f){ for (const b of $('#rankSeg').children) b.setAttribute('aria-pressed', b.dataset.f===f); $('#timepick2').hidden = f!=='other'; }
$('#rankSeg').addEventListener('click', async ev=>{
  const b=ev.target.closest('[data-f]'); if(!b) return; const f=b.dataset.f;
  if (f==='now'){ plan=null; near=false; setSeg('now'); render(); }
  if (f==='other'){ near=false; setSeg('other'); setPlanFrom('#pDia2','#pHora2'); }
  if (f==='near'){ try{ const g=await gps(); me=[g.lat,g.lng]; near=true; plan=null; setSeg('near'); const c=cityOf(g.lat,g.lng); if(c!=='otra') city=c; render(); }catch(e){ showError('No se ha podido obtener tu posición.'); } }
});
const DOPTS = [1,2,3,4,5,6,0].map(d=>`<option value="${d}">${DIAS[d][0].toUpperCase()+DIAS[d].slice(1)}</option>`).join('');
$('#pDia').innerHTML = DOPTS; $('#pDia2').innerHTML = DOPTS;
function setPlanFrom(d,h){ const [H,M]=($(h).value||'12:00').split(':').map(Number); plan={dia:Number($(d).value), hora:H+M/60}; render(); }
$('#pDia').addEventListener('change', ()=>setPlanFrom('#pDia','#pHora')); $('#pHora').addEventListener('change', ()=>setPlanFrom('#pDia','#pHora'));
$('#pDia2').addEventListener('change', ()=>setPlanFrom('#pDia2','#pHora2')); $('#pHora2').addEventListener('change', ()=>setPlanFrom('#pDia2','#pHora2'));
setInterval(()=>{ if(!plan) render(); }, 60000);
$('#pmrToggle').checked = pmrOn;
$('#pmrToggle').addEventListener('change', e=>{ pmrOn = e.target.checked; ls.set('aparca.pmr', pmrOn); render(); });

/* ---------- arranque ---------- */
function startData(){ if (listening) return; listening=true; store.listen(list=>{ entries=list; render(); renderAdmin(); }); }
const shortId = id => 'Usuario ' + String(id).slice(0,5).toUpperCase();
function renderAdmin(){
  $('#adminBox').hidden = !isAdmin; if (!isAdmin) return;
  const byA = {};
  for (const e of entries){ if (!e.autor || e.autor===uid) continue; const a = byA[e.autor] || (byA[e.autor] = {id:e.autor, n:0, last:0, calle:''}); a.n++; if (e.ts>a.last){ a.last=e.ts; a.calle=e.calle; } }
  const bl = new Set(blocked.map(b=>b.id));
  const users = Object.values(byA).filter(u=>!bl.has(u.id)).sort((a,b)=>b.last-a.last);
  $('#pendHdr').textContent = `Colaboradores (${users.length})`;
  $('#pend').innerHTML = users.length ? users.slice(0,50).map(u=>`<div class="li"><div class="t"><b style="font-size:16px">${esc(shortId(u.id))}</b><span class="sub">${u.n} registros · último: ${esc(u.calle||'sin calle')}, ${new Date(u.last).toLocaleDateString('es-ES')}</span></div><div class="acts"><button class="warn" data-block="${esc(u.id)}">Bloquear</button></div></div>`).join('') : '<div class="empty">Todavía no ha aportado nadie más.</div>';
  $('#membHdr').textContent = `Bloqueados (${blocked.length})`;
  $('#memb').innerHTML = blocked.length ? blocked.map(b=>`<div class="li"><div class="t"><b style="font-size:16px">${esc(shortId(b.id))}</b><span class="sub">Bloqueado el ${new Date(b.ts).toLocaleDateString('es-ES')}</span></div><div class="acts"><button data-unblock="${esc(b.id)}">Desbloquear</button></div></div>`).join('') : '<div class="empty">No hay nadie bloqueado.</div>';
}
$('#adminBox').addEventListener('click', async ev=>{
  const bk=ev.target.closest('[data-block]'), ub=ev.target.closest('[data-unblock]');
  try{
    if (bk){ if (bk.dataset.sure!=='1'){ bk.dataset.sure='1'; bk.textContent='¿Bloquear y borrar sus datos?'; return; }
      bk.disabled=true; const id=bk.dataset.block; await store.block(id);
      for (const e of entries.filter(x=>x.autor===id)) await store.del(e.id);
      status('Usuario bloqueado y sus registros borrados.'); }
    if (ub){ ub.disabled=true; await store.unblock(ub.dataset.unblock); }
  }catch(e){ status('No se ha podido completar: '+(e.code||e.message)); }
});
document.addEventListener('click', async ev=>{ const b=ev.target.closest('[data-admin-login]'); if(!b) return;
  if (!store?.cloud){ status('El acceso de administrador funciona cuando Firebase está conectado.'); return; }
  try{ isAdmin ? await store.logout() : await store.login(); }catch(e){ status('No se ha podido iniciar sesión: '+(e.code||e.message)); } });

initMap(); tick(); render();
initStore().then(s=>{
  store = s;
  if (!s.cloud){ startData(); status('Modo local: los registros se guardan solo en este móvil. Para compartirlos, rellena config.js con los datos de Firebase.'); return; }
  startData();
  if (isAdmin){
    s.watchBlocked(l=>{ blocked=l; renderAdmin(); });
    $('#btnAdmin').textContent='Cerrar sesión de administrador';
    status('Has entrado como administrador: puedes bloquear usuarios y borrar cualquier registro.');
  } else status('Conectado: los huecos se comparten con todos los que usan la app.');
}).catch(err=>{ status('No se ha podido conectar con Firebase ('+err.message+'). Funcionando en modo local.'); store=localStore(); startData(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
