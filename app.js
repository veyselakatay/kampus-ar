import * as THREE from 'three';
import { OrbitControls } from './lib/controls/OrbitControls.js';
import { GLTFLoader } from './lib/loaders/GLTFLoader.js';
import { geceKur } from './gece.js?v=3';

const $ = s => document.querySelector(s);
const ui = $('#arayuz'), video = $('#kamera'), durumEl = $('#durum');
const derece = Math.PI / 180;
const sakin = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- sahne ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('#sahne'), antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.xr.enabled = true;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 5, 9000);
const controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: !sakin, maxPolarAngle: 82 * derece, minDistance: 70, maxDistance: 4200, zoomToCursor: true });
const gokIsik = new THREE.HemisphereLight(0xf4fbff, 0xc9b48e, 1.75); scene.add(gokIsik);
const gunes = new THREE.DirectionalLight(0xffedd0, 2.5);
renderer.shadowMap.autoUpdate = false;
scene.add(gunes, gunes.target);

// sahneKok: AR'da ölçek/konum alan grup; dunya: metre cinsinden kampüs (x doğu, y yukarı, -z kuzey)
const sahneKok = new THREE.Group(), dunya = new THREE.Group();
sahneKok.add(dunya); scene.add(sahneKok);

const ODAK = 'merlab';         // açılışta ve AR'da ortaya gelen yapı: AHILAB - Teknoloji Transfer Ofisi
let mod = 'harita', binalar = [], merkez, secili = null, tek = null, model = null;
const dugumler = new Map();   // düğüm adı -> Object3D
let gece = null, geceMi = false;   // gece.js: ışıklı gece görünümü
const ALT = 10;                // arazi bloğunun model sıfırının altındaki kalınlığı (m)
const TURLER = [['', 'Tümü'], ['fakulte', 'Fakülte', 'Fakülteler'], ['saglik', 'Sağlık', 'Sağlık'], ['yasam', 'Yerleşke', 'Yerleşke'], ['spor', 'Spor', 'Spor alanları'], ['yurt', 'Yurt', 'Yurtlar'], ['kafe', 'Kafe', 'Kafeler'], ['durak', 'Durak', 'Otobüs durakları'], ['atm', 'ATM', 'ATM’ler'], ['market', 'Market', 'Marketler'], ['diger', 'Diğer', 'Diğer yapılar']];
const etiketler = new Map();  // id -> button

let durumZaman;
function durum(metin, ms = 0) {
  clearTimeout(durumZaman);
  durumEl.textContent = metin || ''; durumEl.hidden = !metin;
  if (metin && ms) durumZaman = setTimeout(() => { durumEl.hidden = true; }, ms);
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const logoYolu = b => `logo/nokta/${b.logo}${b.logo.includes('.') ? '' : '.webp'}`;
const bul = id => binalar.find(b => b.id === id);

// ---------- yükleme ----------
// QR kod girişi: ?ar (tüm kampüs) ya da ?ar#egitim (tek yapı). Kamera ancak dokunuşla açılabildiği için tek düğme gösterilir.
let girisAcik = new URLSearchParams(location.search).has('ar');
function girisKapat() { girisAcik = false; $('#giris').hidden = true; }
if (girisAcik) $('#giris').hidden = false;
$('#giris-harita').onclick = () => { girisKapat(); const h = decodeURIComponent(location.hash.slice(1)); if (bul(h)) sec(h, true); };
async function yukle() {
  durum('Kampüs yükleniyor…');
  const inen = [0, 0], tam = [8.4e6, 8.3e6], ilerle = i => e => {   // dokular kampus.glb, geometri kampus.bin: aynı anda iner
    inen[i] = e.loaded; if (e.total) tam[i] = e.total;
    if (girisAcik) $('#giris-ar span').textContent = `Yükleniyor %${Math.min(99, Math.round((inen[0] + inen[1]) / (tam[0] + tam[1]) * 100))}`;
  };
  THREE.Cache.enabled = true;   // GLTFLoader aynı .bin dosyasını ikinci kez indirmesin
  const geo = new THREE.FileLoader().setResponseType('arraybuffer').loadAsync('model/kampus.bin?v=2', ilerle(1)); geo.catch(() => {});
  const [veri, gltf] = await Promise.all([
    fetch('binalar.json').then(r => { if (!r.ok) throw Error('binalar.json'); return r.json(); }),
    new GLTFLoader().loadAsync('model/kampus.glb?v=2', ilerle(0))]);
  THREE.Cache.clear(); THREE.Cache.enabled = false;
  merkez = veri.merkez; binalar = veri.binalar; model = gltf.scene; dunya.add(model);
  model.updateMatrixWorld(true);
  for (const o of [...model.children]) {
    dugumler.set(o.name, o);
    const bina = binalar.find(b => b.dugum === o.name);
    o.traverse(m => {
      if (!m.isMesh) return;
      m.castShadow = o.name !== 'zemin'; m.receiveShadow = true;
      if (bina) { m.userData.id = bina.id; m.material = m.material.clone(); }
      if (m.material.map) m.material.map.anisotropy = 8;
    });
    if (bina) {
      const k = new THREE.Box3().setFromObject(o), c = k.getCenter(new THREE.Vector3());
      bina.kutu = k; bina.tepe = new THREE.Vector3(c.x, k.max.y + 3, c.z);
      bina.haritada = bina.enlem != null;
    }
  }
  for (const b of binalar) if (b.nokta) {   // kendi yapısı olmayan yer (caminin altındaki merkez): yapıyı paylaşır, işareti verilen noktada durur
    const [x, y, k] = b.nokta; b.kutu = binalar.find(a => a.dugum === b.dugum).kutu; b.tepe = new THREE.Vector3(x, b.kutu.min.y + y, -k); b.haritada = true;
  }
  const isin = new THREE.Raycaster(), hedefler = model.children.filter(o => o.name !== 'agaclar');
  for (const b of binalar) if (b.yer) {   // modeli olmayan nokta (kafe): işareti o noktadaki zeminin ya da çatının üstünde durur
    const [x, k] = b.yer; isin.set(new THREE.Vector3(x, 900, -k), new THREE.Vector3(0, -1, 0));
    const y = isin.intersectObjects(hedefler, true)[0]?.point.y ?? 20, m = new THREE.Vector3(x, y, -k);
    b.kutu = new THREE.Box3().setFromCenterAndSize(m, new THREE.Vector3(30, 8, 30)); b.tepe = m.clone().setY(y + 2); b.haritada = true;
  }
  for (const b of binalar) for (const p of b.parca || []) {   // yapının ayrı işaretlenen kanadı ya da direkleri
    const k = binalar.find(x => x.dugum === p); if (k) b.kutu.union(k.kutu); else dugumler.get(p)?.traverse(m => { if (m.isMesh) m.userData.id = b.id; });
  }
  { const m = bul('mta'), g = m.kutu.getSize(new THREE.Vector3()); m.tepe.x += g.x * .2; m.tepe.z += g.z * .25; }   // etiketi TTO'nunkiyle çakışmasın
  for (const b of binalar) {
    const e = document.createElement('button');
    e.dataset.id = b.id; e.dataset.tur = b.sinif; e.classList.toggle('odak', b.id === ODAK);
    e.hidden = true; e.onclick = () => { if (!(mod === 'kamera' && kaydi)) sec(b.id); }; $('#etiketler').append(e); etiketler.set(b.id, e);
  }
  await Promise.all(binalar.filter(b => b.logo).map(b => { const g = new Image(); g.src = logoYolu(b); return g.decode().catch(() => { b.logo = null; }); }));   // boyları ölçülmeden hazır olsun
  $('#turler').innerHTML = TURLER.filter(([k]) => !k || binalar.some(b => b.sinif === k)).map(([k, ad]) => `<button data-t="${k}" aria-pressed="${!k}">${ad}</button>`).join('');
  const satir = b => `<li><button data-id="${b.id}"><i class="rozet">${b.logo ? `<img src="${logoYolu(b)}" alt="">` : '<i class="nokta"></i>'}</i><span>${esc(b.ad)}<small>${esc(b.tur)}${b.haritada ? '' : ', haritada değil'}</small></span></button></li>`;
  $('#yapilar').innerHTML = TURLER.filter(([k]) => k && binalar.some(b => b.sinif === k)).map(([k, , ad]) => `<section data-tur="${k}"><h3>${ad}<span></span></h3><ul>${binalar.filter(b => b.sinif === k).map(satir).join('')}</ul></section>`).join('');
  for (const b of binalar) b._ara = sade([b.ad, b.tur, ...(TURLER.find(t => t[0] === b.sinif) || []), b.ozet, ...(b.bolumler?.liste || []), b.alt?.tur, ...(b.alt?.bolumler?.liste || [])].join(' '));
  suz();
  gece = geceKur({ scene, dunya, model, binalar, isik: gltf.scene.userData.isik, gunes, gokIsik, renderer });
  let kayitli; try { kayitli = localStorage.getItem('isik'); } catch { /* gizli sekme */ }
  isikSec(new URLSearchParams(location.search).get('isik') || kayitli, false); $('#isik').hidden = false;
  izole(null); bakis('odak', true); durum('');
  const h = decodeURIComponent(location.hash.slice(1));
  if (girisAcik) {
    const b = bul(h), d = $('#giris-ar');
    if (b) { $('#giris-ad').textContent = b.ad; $('#giris-alt').textContent = 'Bağbaşı Yerleşkesi'; }
    d.querySelector('span').textContent = "AR'ı başlat"; d.disabled = false;
    d.onclick = () => { girisKapat(); arBaslat(b ? b.id : null); };
  } else if (bul(h)) sec(h, true);
  else {
    if (!sakin) { const k = camera.position.clone(), h0 = controls.target.clone(); camera.position.set(k.x + 900, k.y * 1.25, k.z + 500); ucus = { t: 0, sure: 2.2, k0: camera.position.clone(), h0, k1: k, h1: h0 }; }
    durum('Bilgi almak için bir yapıya dokunun', 5000);
  }
}

// ---------- rehber ----------
const sade = m => m.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
let turSec = '';
function suz() {
  const kelime = sade($('#arama input').value.trim()).split(/\s+/).filter(Boolean); let n = 0;
  for (const grup of $('#yapilar').children) {
    let m = 0;
    for (const li of grup.querySelectorAll('li')) {
      const b = bul(li.firstChild.dataset.id), g = (!turSec || b.sinif === turSec) && kelime.every(k => b._ara.includes(k));
      li.hidden = !g; m += g;
    }
    grup.hidden = !m; grup.querySelector('h3 span').textContent = m; n += m;
  }
  $('#sayi').textContent = n; $('#yapilar').scrollTop = 0;
  $('#bos').hidden = n > 0;
}
$('#arama input').oninput = suz;
$('#turler').onclick = e => {
  const d = e.target.closest('button'); if (!d) return; turSec = d.dataset.t;
  for (const x of $('#turler').children) x.setAttribute('aria-pressed', x === d); suz();
};
$('#yapilar').onclick = e => { const d = e.target.closest('button'); if (d) { listeAc(false); sec(d.dataset.id, true); } };
$('#kuzey').onclick = () => { sec(null); if (tek) izole(null); bakis(null); };

// Gündüz / gece
function isikSec(r, sakla = true) {
  geceMi = r === 'gece'; gece.ayarla(geceMi, !sakla || sakin); document.body.classList.toggle('gece', geceMi);
  if (secili) vurgula(secili, true);
  for (const d of $('#isik').children) d.setAttribute('aria-pressed', d.dataset.r === (geceMi ? 'gece' : 'gunduz'));
  if (sakla) try { localStorage.setItem('isik', geceMi ? 'gece' : 'gunduz'); } catch { /* gizli sekme */ }
}
$('#isik').onclick = e => { const d = e.target.closest('button'); if (d) isikSec(d.dataset.r); };

// Tek yapı ya da tüm kampüs görünür
function izole(id) {
  tek = id;
  const b = id && bul(id);
  for (const [ad, o] of dugumler) {
    const bb = binalar.find(x => x.dugum === ad);
    o.visible = b ? ad === b.dugum || !!b.parca?.includes(ad) : bb ? bb.haritada : ad === 'zemin' || mod !== 'yerinde' || sanal;
  }
  if (b) { const c = b.kutu.getCenter(new THREE.Vector3()); dunya.position.set(-c.x, -b.kutu.min.y, -c.z); }
  else if (mod === 'xr' || mod === 'kamera') { const c = bul(ODAK).kutu.getCenter(new THREE.Vector3()); dunya.position.set(-c.x, ALT, -c.z); }   // yerleştirme, döndürme ve büyütme bu yapının çevresinde
  else dunya.position.set(0, 0, 0);
  renderer.shadowMap.needsUpdate = true;
  $('#b-cik').hidden = mod === 'harita' && !tek;
  $('#b-cik span').textContent = mod === 'harita' ? 'Tüm kampüs' : 'Haritaya dön';
}

// Sol panel (geniş ekran): düğmeyle açılır kapanır, son durumu hatırlanır
let panelAcik = false; try { panelAcik = localStorage.getItem('panel') === 'acik'; } catch { /* gizli sekme */ }
const panelEni = () => innerWidth > 860 && panelAcik ? 348 : 0;
function panelDurum(ac, sakla = true) {
  panelAcik = ac; document.body.classList.toggle('panel-acik', ac);
  const d = $('#b-panel'), ad = ac ? 'Yapı listesini kapat' : 'Yapı listesini aç'; d.setAttribute('aria-expanded', ac); d.setAttribute('aria-label', ad); d.title = ad;
  if (sakla) try { localStorage.setItem('panel', ac ? 'acik' : 'kapali'); } catch { /* gizli sekme */ }
}
$('#b-panel').onclick = () => panelDurum(!panelAcik);
panelDurum(panelAcik, false);

// ---------- kamera hareketi (harita) ----------
let ucus = null, bazUzak = 1e9;   // bazUzak: genel görünümün uzaklığı; bundan yaklaşınca isimler açılır
const genis = () => (innerWidth - panelEni()) / innerHeight;
function bakis(id, hemen = false) {
  let hedef, konum;
  if (id === 'odak') {
    const c = bul(ODAK).kutu.getCenter(new THREE.Vector3());
    hedef = new THREE.Vector3(c.x, c.y, c.z);
    konum = new THREE.Vector3(120, 330, 420).multiplyScalar(camera.aspect < .8 ? .62 / camera.aspect : Math.max(1, 1.2 / genis())).add(hedef);
  } else if (id) {
    const b = bul(id), c = b.kutu.getCenter(new THREE.Vector3()).add(dunya.position), r = b.kutu.getSize(new THREE.Vector3()).length();
    const dar = innerWidth <= 860;
    hedef = new THREE.Vector3(c.x, c.y, c.z);
    const y = new THREE.Vector3(...(b.bakis || [.55, .75, .95])).normalize();
    konum = hedef.clone().addScaledVector(y, Math.max(r, b.enaz || 60) * (dar ? 2.7 : 2.1));
    if (dar) { const k = Math.max(r, b.enaz || 60) * .55 * .563 / y.y, d = new THREE.Vector3(y.x, 0, y.z).setLength(k); hedef.add(d); konum.add(d); }   // yapı, alttaki panelin üstünde kalsın
  } else {
    hedef = new THREE.Vector3(-110, 10, 230);
    konum = (camera.aspect < .8 ? new THREE.Vector3(60, 1180, 900).multiplyScalar(1.08 / camera.aspect) : new THREE.Vector3(330, 800, 1120).multiplyScalar(1.3 * Math.max(1, 1.2 / genis()))).add(hedef);
  }
  if (id === 'odak' || !id) bazUzak = konum.distanceTo(hedef);
  if (hemen || sakin) { camera.position.copy(konum); controls.target.copy(hedef); controls.update(); ucus = null; }
  else ucus = { t: 0, k0: camera.position.clone(), h0: controls.target.clone(), k1: konum, h1: hedef };
}
controls.addEventListener('start', () => { ucus = null; });
// Haritada gezerken kamera da baktığı nokta da zeminin altına inmez; yere gelince durur
const YERDEN = 5;   // kameranın zeminden en az yüksekliği (m)
function yerdeKal() {
  if (!model) return;
  if (!tek && !tZemin) { dunya.updateWorldMatrix(true, true); tZemin = tabloYap(['zemin']); }
  const yer = (x, z) => tek ? 0 : zeminY(x, z), k = camera.position, h = controls.target;
  controls.minDistance = secili && ufak(bul(secili)) ? 30 : THREE.MathUtils.clamp(k.distanceTo(h), 30, 70);   // ATM, durak gibi küçük yerlere daha çok yaklaşılır; seçim kalkınca sıçramaz
  const d = yer(h.x, h.z) - h.y; if (d > 0 && !ucus) { h.y += d; k.y += d; }
  for (let i = 0; i < 3; i++) {
    const a = yer(k.x, k.z) + YERDEN; if (k.y >= a - .001) return;
    const r = k.distanceTo(h), y = a - h.y, yatay = Math.hypot(k.x - h.x, k.z - h.z), o = Math.abs(y) < r && yatay > .1 ? Math.sqrt(r * r - y * y) / yatay : 1;   // uzaklık değişmesin: kamera yerin üstünde kayar
    k.set(h.x + (k.x - h.x) * o, a, h.z + (k.z - h.z) * o); camera.lookAt(h);
  }
  k.y = Math.max(k.y, yer(k.x, k.z) + YERDEN); camera.lookAt(h);
}

// ---------- seçim ve bilgi paneli ----------
const GUVEN = {
  kesin: 'Eşleştirme kesin.', bildirim: 'Adı ve yeri yerleşkeden bildirildi.', yuksek: 'Eşleştirme güçlü.', yok: 'Konumu bulunamadı.',
  resmi: 'Adı ve yeri üniversitenin sanal tur haritasında doğrulandı.', olasi: 'Ad büyük olasılıkla doğru, resmî kaynakta görülmedi.', adsiz: 'Bu binanın adı doğrulanmadı.'
};
function vurgula(id, ac) {
  const o = dugumler.get(bul(id)?.dugum);
  o?.traverse(m => { if (m.isMesh) { m.userData.isi ??= m.material.emissive.getHex(); m.material.emissive.set(ac ? 0x0b8a8c : m.userData.isi); m.material.emissiveIntensity = ac ? (geceMi ? .035 : .13) : 1; } });
  etiketler.get(id)?.classList.toggle('secili', ac);
  $(`#yapilar button[data-id="${id}"]`)?.classList.toggle('secili', ac);
  if (ac) $(`#yapilar button[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
}
function sec(id, git = false) {
  if (secili) vurgula(secili, false);
  secili = id;
  const p = $('#bilgi');
  if (!id) { p.hidden = true; if (mod === 'harita') history.replaceState(null, '', location.pathname + location.search); return; }
  const b = bul(id); vurgula(id, true); listeAc(false);
  if (innerWidth <= 860) git = true;   // telefonda panel ekranın altını kaplar
  if (mod === 'harita') {
    history.replaceState(null, '', '#' + id);
    if (!b.haritada) { izole(id); git = true; } else if (tek && tek !== id) { izole(null); git = true; }
    if (git) bakis(id);
  }
  const uyar = b.guven === 'yok' || b.guven === 'adsiz', ik = n => `<svg><use href="#i-${n}"/></svg>`;
  const dis = (u, ic) => `<a href="${esc(u)}" target="_blank" rel="noopener">${ic}</a>`, uzun = m => m.length > 11 ? ' class="uzun"' : '';
  const kul = (bas, l) => l?.length ? `<details><summary>${bas}</summary><ul>${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : '';
  const kunye = b => { const il = b.iletisim || {}, satir = [b.yonetici && [ 'kisi', `${esc(b.yonetici[0])}<small>${esc(b.yonetici[1])}</small>`], il.telefon && ['tel', `<a href="tel:+9${il.telefon.replace(/\D/g, '')}">${esc(il.telefon)}</a>`],
    il.eposta && ['posta', `<a href="mailto:${esc(il.eposta)}">${esc(il.eposta)}</a>`], il.adres && ['yer', esc(il.adres)]].filter(Boolean);
    return satir.length ? `<ul class="iletisim">${satir.map(([i, m]) => `<li>${ik(i)}<span>${m}</span></li>`).join('')}</ul>` : ''; };
  const sayilar = b => b.bilgi?.length ? `<dl class="sayilar">${b.bilgi.map(([a, c]) => `<div><dt>${esc(a)}</dt><dd${uzun(c)}>${esc(c)}</dd></div>`).join('')}</dl>` : '';
  const bolum = b => b.bolumler ? `<h3>${esc(b.bolumler.baslik)}</h3><ul class="bolum">${b.bolumler.liste.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const alt = a => a ? `<section class="alt"><h2>${esc(a.ad)}</h2><p class="tur">${esc(a.tur)}</p><p>${esc(a.ozet)}</p>${sayilar(a)}${bolum(a)}${kunye(a)}${a.web ? `<div class="islem">${dis(a.web, ik('web') + esc(a.ad) + ' web sitesi')}</div>` : ''}${kul('Bunları biliyor muydunuz?', a.notlar)}</section>` : '';
  p.dataset.tur = b.sinif;
  p.innerHTML = `<div class="bas"><button class="tut" aria-label="Pencereyi küçült ya da aç"></button><h2>${esc(b.baslik || b.ad)}</h2><p class="tur">${esc(b.tur)}${b.kurulus ? `, kuruluş ${esc(b.kurulus)}` : ''}</p><button class="kapat" aria-label="Kapat">${ik('kapat')}</button></div><div class="ic">
   ${uyar ? `<p class="uyari">${esc(b.not || GUVEN[b.guven])}</p>` : ''}${b.ozet ? `<p>${esc(b.ozet)}</p>` : ''}
   ${sayilar(b)}
   <div class="islem">${mod === 'harita' && !b.yer ? `<button class="ana" data-is="tek-ar">${ik('ar')}Bu yapıyı AR'da aç</button>` : ''}
   ${b.web ? dis(b.web, ik('web') + 'Web sitesi') : ''}${b.haritada ? dis(`https://www.google.com/maps/dir/?api=1&destination=${b.enlem},${b.boylam}&travelmode=walking`, ik('yol') + 'Yol tarifi') : ''}${b.sokak ? dis(`https://www.google.com/maps/@?api=1&map_action=pano&${b.sokak}`, ik('sokak') + 'Sokak görünümü') : ''}</div>
   ${bolum(b)}${kunye(b)}${alt(b.alt)}
   ${b.ilgili ? `<h3>${b.id === 'merlab' || b.id === 'mta' || b.nokta || b.id === 'cami' ? 'Aynı yapıda' : 'İlgili yerler'}</h3><div class="islem">${b.ilgili.map(i => `<button data-git="${i}">${esc(bul(i).baslik || bul(i).ad)}</button>`).join('')}</div>` : ''}
   ${kul('Lisansüstü programlar', b.lisansustu)}${kul('Bunları biliyor muydunuz?', b.notlar)}
   ${b.yer ? '' : `<details><summary>Model ve kaynaklar</summary><p>${esc(b.model)}${b.kot ? ` Zemin kotu yaklaşık ${esc(b.kot)} m.` : ''}</p><p>${GUVEN[b.guven]} ${esc(uyar ? '' : b.not || '')}</p>
   <ul>${b.kaynak.map(([a, u]) => `<li>${u ? dis(u, esc(a)) : esc(a)}</li>`).join('')}</ul></details>`}</div>`;
  p.hidden = false; bilgiCek.kur();
  p.querySelector('.kapat').onclick = () => sec(null);
  for (const d of p.querySelectorAll('[data-git]')) d.onclick = () => sec(d.dataset.git, true);
  p.querySelector('[data-is=tek-ar]')?.addEventListener('click', () => arBaslat(id));
}
// Alttan açılan pencere (bilgi, telefonda ayrıca yapı listesi): tutamaktan ya da içerik en üstteyken aşağı çekilince küçülür, yukarı çekilince büyür
function cekmece(el, { bas, ic, boy, etkin = () => true }) {
  let hal = 'orta', c = null, cekildi = 0;
  const acik = () => !el.hidden && etkin();
  function ayarla(h) { hal = h; el.style.maxHeight = 'none'; el.style.height = boy(h) + 'px'; el.classList.toggle('kucuk', h === 'kucuk'); }
  const basla = (x, y, b) => { c = { x, y0: y, y, t: performance.now(), hiz: 0, h: el.offsetHeight, bas: b, acik: false }; };
  function cek(x, y) {   // true: pencere hareket ediyor, içerik kaymasın
    if (!c) return false;
    const dy = y - c.y0;
    if (!c.acik) {
      if (Math.abs(dy) < 6 && Math.abs(x - c.x) < 6) return false;
      if (!c.bas && (Math.abs(x - c.x) > Math.abs(dy) || dy < 0 || el.querySelector(ic).scrollTop > 0)) { c = null; return false; }
      c.acik = true; el.classList.add('surukle');
    }
    const t = performance.now(); c.hiz = (y - c.y) / Math.max(1, t - c.t) * .6 + c.hiz * .4; c.y = y; c.t = t;
    el.style.maxHeight = 'none'; el.style.height = THREE.MathUtils.clamp(c.h - dy, boy('kucuk'), boy('tam')) + 'px';
    return true;
  }
  function bitir() {
    const k = c; c = null; if (!k?.acik) return;
    cekildi = performance.now(); el.classList.remove('surukle');
    const S = ['kucuk', 'orta', 'tam'], h = el.offsetHeight, uzak = s => Math.abs(boy(s) - h);
    let s = S.reduce((a, b) => uzak(b) < uzak(a) ? b : a);
    if (Math.abs(k.hiz) > .45) { const aday = S.filter(d => k.hiz > 0 ? boy(d) < h - 2 : boy(d) > h + 2); if (aday.length) s = k.hiz > 0 ? aday.at(-1) : aday[0]; }
    ayarla(s);
  }
  const basta = e => e.target.closest(bas) && !e.target.closest('.kapat');
  el.addEventListener('touchstart', e => { if (!acik()) return; if (e.touches.length > 1) return bitir(); if (!e.target.closest('.kapat')) basla(e.touches[0].clientX, e.touches[0].clientY, !!e.target.closest(bas)); }, { passive: true });
  el.addEventListener('touchmove', e => { if (cek(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable) e.preventDefault(); }, { passive: false });
  el.addEventListener('touchend', bitir); el.addEventListener('touchcancel', bitir);
  el.addEventListener('mousedown', e => { if (acik() && basta(e)) { basla(e.clientX, e.clientY, true); e.preventDefault(); } });
  addEventListener('mousemove', e => { if (c) cek(e.clientX, e.clientY); }); addEventListener('mouseup', bitir);
  el.addEventListener('click', e => { if (acik() && basta(e) && performance.now() - cekildi > 350) ayarla(hal === 'kucuk' ? 'orta' : 'kucuk'); });
  const tazele = () => { if (acik()) ayarla(hal); else if (!etkin()) { el.style.height = el.style.maxHeight = ''; el.classList.remove('kucuk'); } };
  addEventListener('resize', tazele);
  return { ayarla, tazele, kur() { el.classList.add('surukle'); ayarla('orta'); el.offsetHeight; el.classList.remove('surukle'); } };
}
const panel = $('#bilgi'), rehber = $('#rehber'), YARIM = .56;   // YARIM: açılan pencerenin telefonda kapladığı ekran payı
const bilgiCek = cekmece(panel, {
  bas: '.bas', ic: '.ic', boy(h) {
    const bas = panel.querySelector('.bas'), ic = panel.querySelector('.ic'), dar = innerWidth <= 860;
    let boy = 0; for (const x of ic.children) boy = Math.max(boy, x.offsetTop + x.offsetHeight);
    const alt = parseFloat(getComputedStyle(panel).paddingBottom) || 0, icerik = boy + 24 + alt, tam = Math.min(icerik, innerHeight - (dar ? 84 : 118));
    const tur = bas.querySelector('.tur').offsetHeight;   // küçükken tür satırı gizlenir
    return h === 'kucuk' ? bas.offsetHeight - (tur && tur + 4) + alt : h === 'tam' ? tam : Math.min(tam, dar ? innerHeight * YARIM : tam);
  }
});
panel.addEventListener('toggle', bilgiCek.tazele, true);
const listeCek = cekmece(rehber, {
  bas: 'header', ic: '#yapilar', etkin: () => innerWidth <= 860 && rehber.classList.contains('acik'),
  boy: h => h === 'kucuk' ? rehber.querySelector('header').offsetHeight + (parseFloat(getComputedStyle(rehber).paddingBottom) || 0) : h === 'tam' ? innerHeight - 84 : innerHeight * YARIM
});
function listeAc(ac) { rehber.classList.toggle('acik', ac); $('#b-liste').setAttribute('aria-expanded', ac); if (ac) listeCek.kur(); else listeCek.tazele(); }
$('#b-liste').onclick = () => { sec(null); listeAc(true); };
$('#rehber-kapat').onclick = () => listeAc(false);
$('#arama input').addEventListener('focus', () => { if (innerWidth <= 860 && rehber.classList.contains('acik')) listeCek.ayarla('tam'); });   // klavye listeyi örtmesin
addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#rehber').classList.contains('acik')) listeAc(false); else sec(null); } });

// ---------- dokunma ----------
const isin = new THREE.Raycaster();
function isabet() {
  const adaylar = [...dugumler.values()].filter(o => o.visible && o.name !== 'agaclar');
  return isin.intersectObjects(adaylar, true)[0]?.object.userData.id || null;
}
const isaretciler = new Map(); let basla = null, kaydi = false;   // kaydi: son dokunuş sürükleme ya da iki parmaktı
const tuval = renderer.domElement;
const ndc = p => new THREE.Vector2(p.x / innerWidth * 2 - 1, 1 - p.y / innerHeight * 2);

// AR'da parmak hareketleri (masaya sabit ve kamera modunda ortak). Parmaklar ekran koordinatında (-1..1) verilir.
// Tek parmak: döndür. İki parmak: yaklaştır, çevir, taşı; parmakların arasındaki nokta parmakların altında kalır.
let jestOnce = null;
const masa = new THREE.Plane(new THREE.Vector3(0, 1, 0)), yYukari = new THREE.Vector3(0, 1, 0);
function masada(n) {   // ekrandaki noktanın modelin durduğu düzlemdeki karşılığı
  isin.setFromCamera(n, camera); masa.constant = -sahneKok.position.y;
  return isin.ray.direction.y < -.12 ? isin.ray.intersectPlane(masa, new THREE.Vector3()) : null;
}
function jest(p) {
  const o = jestOnce; jestOnce = p.map(v => v.clone());
  if (!o || o.length !== p.length || !p.length) return;
  if (p.length === 1) { sahneKok.rotation.y += (p[0].x - o[0].x) * innerWidth / 2 * .008; return; }
  const olc = ([a, b]) => { const x = (b.x - a.x) * innerWidth, y = (b.y - a.y) * innerHeight; return [Math.max(24, Math.hypot(x, y)), Math.atan2(y, x)]; };
  const [r0, t0] = olc(o), [r1, t1] = olc(p), eski = olcek; olcekle(r1 / r0);
  const k = olcek / eski, d = Math.atan2(Math.sin(t1 - t0), Math.cos(t1 - t0)), orta = ([a, b]) => a.clone().add(b).multiplyScalar(.5);
  sahneKok.rotation.y += d;
  const n0 = masada(orta(o)), n1 = masada(orta(p));
  if (n0 && n1 && n0.distanceTo(n1) < .6) { const f = sahneKok.position.clone().sub(n0).applyAxisAngle(yYukari, d).multiplyScalar(k), y = sahneKok.position.y; sahneKok.position.copy(n1).add(f).setY(y); }
}
for (const alan of [tuval, $('#etiketler')]) {
alan.addEventListener('pointerdown', e => {
  if (mod === 'xr' || alan !== tuval && mod !== 'kamera') return;
  isaretciler.set(e.pointerId, { x: e.clientX, y: e.clientY }); kaydi = isaretciler.size > 1;
  basla = isaretciler.size === 1 ? { x: e.clientX, y: e.clientY } : null; jestOnce = null;
});
}
let uzerinde = 0;
addEventListener('pointermove', e => {
  if (mod === 'harita' && e.pointerType === 'mouse' && !e.buttons && e.timeStamp - uzerinde > 60) {
    uzerinde = e.timeStamp; isin.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), camera); tuval.classList.toggle('isaret', !!isabet());
  }
  const p = isaretciler.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y, acik = () => { const [a, b] = [...isaretciler.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const once = mod === 'yerinde' && isaretciler.size === 2 ? acik() : 0; p.x = e.clientX; p.y = e.clientY;
  if (basla && Math.hypot(e.clientX - basla.x, e.clientY - basla.y) > 7) { basla = null; kaydi = true; }
  if (mod === 'harita') return;
  if (mod === 'kamera') { if (!basla) jest([...isaretciler.values()].slice(0, 2).map(ndc)); }
  else if (isaretciler.size === 2) yuru(0, (acik() - once) * .06);   // iki parmak açılınca ileri, kapanınca geri yürünür
  else if (isaretciler.size === 1 && !basla) {
    yonDuzelt += dx * camera.fov * camera.aspect / innerWidth * derece;
    if (!yon) egim = THREE.MathUtils.clamp(egim + dy * camera.fov / innerHeight * derece, -50 * derece, 50 * derece);
  }
});
const birak = e => {
  if (!isaretciler.delete(e.pointerId)) return;
  jestOnce = null;
  if (basla && e.type === 'pointerup' && e.target === tuval) {
    const v = new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2);
    isin.setFromCamera(v, camera); listeAc(false); sec(isabet());
  }
  basla = null;
};
addEventListener('pointerup', birak); addEventListener('pointercancel', birak);

// ---------- AR ortak ----------
let arBaz = 0, olcek = 1 / 1500, yerlesti = false, oturum = null, hitKaynak = null;
const nisan = new THREE.Mesh(new THREE.RingGeometry(.07, .085, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0b8a8c }));
nisan.visible = false; nisan.matrixAutoUpdate = false; scene.add(nisan);
function olcekle(k) { olcek = THREE.MathUtils.clamp(olcek * k, 1 / 6000, 1 / 40); sahneKok.scale.setScalar(olcek); }
function arOlcegi(id) {
  const g = id ? bul(id).kutu.getSize(new THREE.Vector3()) : { x: 1360, z: 1416 };
  olcek = 1; olcekle((id ? .45 : mod === 'kamera' ? .7 : .9) / Math.max(g.x, g.z)); arBaz = 0;
}
function modAyarla(m) {
  mod = m; document.body.dataset.mod = m;
  const ar = m !== 'harita';
  controls.enabled = !ar; ucus = null; listeAc(false);
  $('#b-ar').hidden = $('#b-yerinde').hidden = $('#b-liste').hidden = ar;
  $('#arac').hidden = !(m === 'xr' || m === 'kamera');
  $('#yuru').hidden = m !== 'yerinde'; elle = false; sonGps = null; egim = 0; if (m === 'yerinde') tablolariKur(); cubukBirak(); tuslar.clear(); $('#konuma').hidden = true;
  gunes.castShadow = !ar;
  camera.fov = ar ? 60 : 40; camera.near = m === 'harita' ? 5 : m === 'yerinde' ? .5 : .01; camera.far = m === 'harita' || m === 'yerinde' ? 9000 : 60;
  camera.clearViewOffset(); boyut();
  sahneKok.position.set(0, 0, 0); sahneKok.rotation.set(0, 0, 0); sahneKok.scale.setScalar(1); sahneKok.visible = true;
  kameraVar = yakin = false; gorunum();
}
// Kampüsteyim: kamera açık ve kullanıcı kampüsteyse yapılar ile zemin kamera görüntüsünün üstünde yarı saydam,
// değilse (kamera yok ya da kampüs dışında) sahne zemini, ağaçları ve gölgeleriyle tam görünür.
let kameraVar = false, yakin = false, sanal = true;
function gorunum() {
  const yerinde = mod === 'yerinde'; sanal = !(kameraVar && yakin) || elle;   // elle yürürken kamera görüntüsü yer tutmaz, sahne tam çizilir
 
  const saydam = yerinde && !sanal;
  for (const o of dugumler.values()) o.traverse(x => {
    if (!x.isMesh) return;
    if (o.name === 'zemin') x.renderOrder = saydam ? -1 : 0;   // önce zemin: tepenin ardındaki yapı görünmesin
    const cam = x.material.userData.cam ??= x.material.transparent;   // sera camı her zaman saydam
    x.material.transparent = saydam || cam; x.material.opacity = saydam ? (o.name === 'zemin' ? .35 : .5) : 1; x.material.needsUpdate = true;
  });
  if (yerinde) { gunes.castShadow = sanal; video.hidden = sanal; izole(null); }
}
function haritayaDon() {
  if (oturum) { oturum.end(); return; }
  kameraKapat(); removeEventListener('deviceorientationabsolute', yonOku); removeEventListener('deviceorientation', yonOku);
  if (konumIzle != null) navigator.geolocation.clearWatch(konumIzle); konumIzle = null;
  nisan.visible = false; modAyarla('harita'); durum('');
  const s = secili; sec(null); izole(null); boyut(); bakis('odak', true); if (s && bul(s).haritada) sec(s, true);
}
$('#b-cik').onclick = haritayaDon;
$('#arac').onclick = e => ({ sola: () => { sahneKok.rotation.y += .26; }, saga: () => { sahneKok.rotation.y -= .26; }, kucult: () => olcekle(1 / 1.25), buyut: () => olcekle(1.25),
  yerlestir: () => { if (mod === 'xr') { yerlesti = false; sahneKok.visible = false; durum('Telefonu yavaşça masaya doğru gezdirin'); } else onuneKoy(); } })[e.target.closest('button')?.dataset.is]?.();

// ---------- AR görüntüsü ----------
$('#b-ar').onclick = () => arBaslat(null);
async function arBaslat(id) {
  if (!isSecureContext) return durum('AR ve kamera için sayfa https:// üzerinden açılmalı', 7000);
  const xr = navigator.xr && await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
  if (xr) return xrBaslat(id);
  return kameraBaslat(id);
}
let xrHareket = false, xrIlk = null;
const ekranda = m => { const v = new THREE.Vector3(0, 0, -1).applyMatrix4(m).project(camera); return new THREE.Vector2(v.x, v.y); };
// Parmaklar önce ekranın dokunma olaylarından okunur; tarayıcı bunları AR'da vermezse WebXR girdisinin ışınlarından bulunur
let dokunan = [];
const basili = new Set();   // sahneye basan parmaklar; panel ve düğmelerdekiler buraya girmez
for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) ui.addEventListener(t, e => {
  dokunan = mod === 'xr' ? [...e.touches].filter(d => !d.target.closest?.('#bilgi, footer, #arac, #isik')).map(d => ndc({ x: d.clientX, y: d.clientY })) : [];
}, { passive: true });
function xrParmak(kare) {
  renderer.xr.updateCamera(camera);
  const uzay = renderer.xr.getReferenceSpace(), p = [...dokunan];
  if (!p.length) for (const g of basili) {
    if (g.targetRayMode !== 'screen') continue;
    const poz = kare.getPose(g.targetRaySpace, uzay); if (poz) p.push(ekranda(new THREE.Matrix4().fromArray(poz.transform.matrix)));
  }
  if (!p.length) { jestOnce = null; return; }
  if (p.length > 1) xrHareket = true;
  else { xrIlk ??= p[0].clone(); if (Math.hypot((p[0].x - xrIlk.x) * innerWidth, (p[0].y - xrIlk.y) * innerHeight) / 2 > 9) xrHareket = true; }
  if (xrHareket) jest(p.slice(0, 2)); else jestOnce = null;
}
async function xrBaslat(id) {
  let s;
  try { s = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay'], domOverlay: { root: ui } }); }
  catch (e) { return durum('AR oturumu açılamadı: ' + e.message, 7000); }
  oturum = s; sec(null); modAyarla('xr'); izole(id); arOlcegi(id); yerlesti = false; sahneKok.visible = false;
  s.addEventListener('end', () => { oturum = null; hitKaynak = null; setTimeout(haritayaDon, 0); });   // three.js kendi temizliğini önce bitirsin
  // Dokunuş mu hareket mi: parmak kaydıysa ya da ikinci parmak değdiyse bilgi açılmaz
  basili.clear(); xrHareket = false; jestOnce = null; dokunan = [];
  s.addEventListener('selectstart', e => { if (!basili.size) { xrHareket = false; xrIlk = null; } else xrHareket = true; basili.add(e.inputSource); });
  s.addEventListener('selectend', e => basili.delete(e.inputSource));
  s.addEventListener('select', e => {
    if (yerlesti && xrHareket) return;
    if (!yerlesti) {
      if (!nisan.visible) return;
      sahneKok.position.setFromMatrixPosition(nisan.matrix);
      const k = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
      sahneKok.rotation.y = Math.atan2(k.x - sahneKok.position.x, k.z - sahneKok.position.z);
      sahneKok.visible = true; yerlesti = true; nisan.visible = false; xrHareket = true; durum('Döndürmek için sürükleyin, yaklaştırmak ve taşımak için iki parmağınızı kullanın. Bilgi için yapıya dokunun.', 8000); return;
    }
    const poz = e.frame.getPose(e.inputSource.targetRaySpace, renderer.xr.getReferenceSpace()); if (!poz) return;
    const m = new THREE.Matrix4().fromArray(poz.transform.matrix);
    const n = ekranda(m), x = (n.x + 1) / 2 * innerWidth, y = (1 - n.y) / 2 * innerHeight;
    if (s.domOverlayState) for (const [id, el] of etiketler) {   // etiketler XR'da dokunmayı geçirir, burada yakalanır
      if (el.hidden) continue; const k = el.getBoundingClientRect();
      if (x > k.left - 6 && x < k.right + 6 && y > k.top - 6 && y < k.bottom + 6) return sec(id);
    }
    isin.ray.origin.setFromMatrixPosition(m); isin.ray.direction.set(0, 0, -1).transformDirection(m);
    sec(isabet());
  });
  renderer.xr.setReferenceSpaceType('local'); await renderer.xr.setSession(s);
  hitKaynak = await s.requestHitTestSource({ space: await s.requestReferenceSpace('viewer') });
  durum('Telefonu yavaşça masaya doğru gezdirin');
}
for (const el of [$('#bilgi'), $('footer'), $('#arac'), $('#isik')]) el.addEventListener('beforexrselect', e => e.preventDefault());

// WebXR yoksa (iPhone vb.): kamera görüntüsü + hareket algılayıcısı
let akis = null;
async function kameraAc() {
  akis = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  video.srcObject = akis; video.hidden = false; await video.play();
}
function kameraKapat() { akis?.getTracks().forEach(t => t.stop()); akis = null; video.hidden = true; }
const algiIzni = async mutlak => { try { return !window.DeviceOrientationEvent?.requestPermission || await DeviceOrientationEvent.requestPermission(mutlak) === 'granted'; } catch { return false; } };
async function kameraBaslat(id) {
  const izin = await algiIzni(false);
  sec(null); modAyarla('kamera'); izole(id); arOlcegi(id); yon = null; yonDuzelt = 0; pusulaFark = null; onuneKoy();
  if (izin) addEventListener('deviceorientation', yonOku);
  try { await kameraAc(); durum('Döndürmek için sürükleyin, yaklaştırmak ve taşımak için iki parmağınızı kullanın', 7000); }
  catch { durum('Kamera açılamadı; model kamerasız gösteriliyor', 6000); }
}
function onuneKoy() {
  camera.position.set(0, 0, 0); if (!yon) camera.rotation.set(-.42, 0, 0);
  const d = camera.getWorldDirection(new THREE.Vector3()), a = Math.atan2(-d.x, -d.z);
  sahneKok.position.set(-Math.sin(a) * .95, -.45, -Math.cos(a) * .95); sahneKok.rotation.y = a;
}

// ---------- yön algılayıcı ----------
let yon = null, yonDuzelt = 0, pusulaFark = null, mutlakVar = false;
const E = new THREE.Euler(), qDik = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), qEkran = new THREE.Quaternion(), Zek = new THREE.Vector3(0, 0, 1), Yek = new THREE.Vector3(0, 1, 0);
function yonOku(e) {
  if (e.alpha == null) return;
  if (e.type === 'deviceorientationabsolute') mutlakVar = true; else if (mutlakVar && mod === 'yerinde') return;
  const ilk = !yon; yon ??= new THREE.Quaternion();
  E.set(e.beta * derece, e.alpha * derece, -e.gamma * derece, 'YXZ');
  yon.setFromEuler(E).multiply(qDik).multiply(qEkran.setFromAxisAngle(Zek, -(screen.orientation?.angle ?? window.orientation ?? 0) * derece));
  if (mod === 'yerinde' && e.webkitCompassHeading != null) {
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(yon), ham = Math.atan2(d.x, -d.z), f = ham - e.webkitCompassHeading * derece;
    pusulaFark = pusulaFark == null ? f : pusulaFark + Math.atan2(Math.sin(f - pusulaFark), Math.cos(f - pusulaFark)) * .08;
  }
  yonUygula(); if (ilk && mod === 'kamera') onuneKoy();
}
const qY = new THREE.Quaternion();
function yonUygula() { if (yon) camera.quaternion.copy(yon).premultiply(qY.setFromAxisAngle(Yek, (pusulaFark || 0) + yonDuzelt)); }

// ---------- kampüste: GPS + pusula ----------
// Yükseklikler Kampüsteyim ilk açılırken 1 metrelik tablolara dökülür; yürürken üç boyutlu ağ taranmaz
const TX = -994, TZ = -674, TW = 1708, TH = 1900;
let tZemin = null, tYapi = null;
function tabloYap(adlar) {   // her karenin ortasında, verilen düğümlerin en üst yüzeyi
  const T = new Float32Array(TW * TH).fill(-Infinity), ters = dunya.matrixWorld.clone().invert(), M = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const ad of adlar) { const gecit = ad === 'cami_tackapi' || binalar.some(b => b.gecit && b.dugum === ad); dugumler.get(ad)?.traverse(o => {
    if (!o.isMesh) return;
    const P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count; M.multiplyMatrices(ters, o.matrixWorld);
    for (let t = 0; t < n; t += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(P, I ? I.getX(t + k) : t + k).applyMatrix4(M));
      if (ad === 'sinir_duvari') {   // ince duvar: kare aralarında kaybolmasın diye üst kenarı boyunca işaretlenir
        if (Math.abs(a.y - b.y) + Math.abs(b.y - c.y) < .01) for (let s = 0; s <= 8; s++) { const k = (Math.round(THREE.MathUtils.lerp(a.z, c.z, s / 8)) - TZ) * TW + Math.round(THREE.MathUtils.lerp(a.x, c.x, s / 8)) - TX; T[k] = Math.max(T[k], a.y + 1); }
        continue;
      }
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (Math.abs(d) < 1e-6) continue;   // düşey yüz
      if (gecit && Math.min(a.y, b.y, c.y) > zeminY((a.x + b.x + c.x) / 3, (a.z + b.z + c.z) / 3) + 2.2) continue;   // giriş kapısının kirişi: altından geçilir
      const i0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x) - TX)), i1 = Math.min(TW - 1, Math.floor(Math.max(a.x, b.x, c.x) - TX));
      const j0 = Math.max(0, Math.ceil(Math.min(a.z, b.z, c.z) - TZ)), j1 = Math.min(TH - 1, Math.floor(Math.max(a.z, b.z, c.z) - TZ));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = i + TX - c.x, z = j + TZ - c.z, u = ((b.z - c.z) * x + (c.x - b.x) * z) / d, w = ((c.z - a.z) * x + (a.x - c.x) * z) / d;
        if (u < -1e-4 || w < -1e-4 || u + w > 1.0001) continue;
        const y = u * a.y + w * b.y + (1 - u - w) * c.y; if (y > T[j * TW + i]) T[j * TW + i] = y;
      }
    }
  }); }
  return T;
}
function tablolariKur() {
  dunya.updateWorldMatrix(true, true);
  tZemin ??= tabloYap(['zemin']); tYapi ??= tabloYap([...binalar.filter(b => b.haritada).flatMap(b => [b.dugum, ...(b.parca || []).filter(p => ['sera_teknik', 'tto_on_yol', 'cami_tackapi'].includes(p))]), 'cevre_yapilar', 'sinir_duvari']);
}
function zeminY(x, z) {   // arazi yüzeyinin o noktadaki yüksekliği (blok dışında en yakın kenar)
  x = THREE.MathUtils.clamp(x, -988, 708) - TX; z = THREE.MathUtils.clamp(z, -668, 1220) - TZ;
  const i = Math.floor(x), j = Math.floor(z), u = x - i, w = z - j, k = j * TW + i;
  return (tZemin[k] * (1 - u) + tZemin[k + 1] * u) * (1 - w) + (tZemin[k + TW] * (1 - u) + tZemin[k + TW + 1] * u) * w;
}
const yapiUstu = (x, z) => tYapi[(Math.round(z) - TZ) * TW + Math.round(x) - TX] ?? -Infinity;   // yapı yoksa -Infinity
const yapiVar = (x, z) => yapiUstu(x, z) > zeminY(x, z) + 1.2;   // adımla çıkılamayacak bir yapı var mı (saha ve pist sayılmaz)
const CEVRE = [[0, 0], ...[1, 2].flatMap(r => [...Array(16).keys()].map(i => [Math.cos(i * Math.PI / 8) * r, Math.sin(i * Math.PI / 8) * r]))];
const sinirda = (x, z) => x > -988 && x < 708 && z > -668 && z < 1220;
const bosYer = (x, z) => sinirda(x, z) && !CEVRE.some(([a, b]) => yapiVar(x + a, z + b));   // duvara 2 m'den fazla yaklaşılmaz
const gozY = (x, z) => { const y = yapiUstu(x, z), t = zeminY(x, z); return (y > t && y < t + 1.2 ? y : t) + 1.7; };
// Elle yürüme: yalnız yerde ilerlenir, göz yerden 1,7 m yüksekte kalır; duvara gelince duvar boyunca kayılır
const YURUME = 4;   // m/sn, kol sonuna kadar itilince
let elle = false, sonGps = null, egim = 0;
const cubuk = { x: 0, y: 0, no: null }, tuslar = new Set();
function yuru(yan, ileri) {
  if (mod !== 'yerinde' || !yan && !ileri) return;
  const d = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  if (Math.hypot(d.x, d.z) < .3) { const s = d.y < 0 ? 1 : -1; d.set(0, s, 0).applyQuaternion(camera.quaternion); }   // telefon yere ya da göğe bakıyor
  const n = Math.hypot(d.x, d.z) || 1, ix = d.x / n, iz = d.z / n, dx = ix * ileri - iz * yan, dz = iz * ileri + ix * yan, adim = Math.ceil(Math.hypot(dx, dz) / .4);
  if (!elle) { elle = true; if (kameraVar && yakin) gorunum(); $('#konuma').hidden = !sonGps; }
  let { x, z } = camera.position;
  for (let i = 0; i < adim; i++) {
    const a = dx / adim, b = dz / adim;
    if (bosYer(x + a, z + b)) { x += a; z += b; } else if (bosYer(x + a, z)) x += a; else if (bosYer(x, z + b)) z += b; else break;
  }
  camera.position.set(x, gozY(x, z), z);
}
function cubukBirak() { cubuk.x = cubuk.y = 0; cubuk.no = null; $('#cubuk i').style.transform = ''; }
function cubukCek(e) {
  const k = $('#cubuk').getBoundingClientRect(), x = e.clientX - k.left - k.width / 2, y = e.clientY - k.top - k.height / 2, u = Math.max(1, Math.hypot(x, y) / 40);
  cubuk.x = x / u / 40; cubuk.y = -y / u / 40; $('#cubuk i').style.transform = `translate(${x / u}px,${y / u}px)`;
}
$('#cubuk').addEventListener('pointerdown', e => { if (cubuk.no != null) return; cubuk.no = e.pointerId; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* yapay olay */ } cubukCek(e); e.preventDefault(); });
$('#cubuk').addEventListener('pointermove', e => { if (e.pointerId === cubuk.no) cubukCek(e); });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) $('#cubuk').addEventListener(t, e => { if (e.pointerId === cubuk.no) cubukBirak(); });
const TUS = { ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
addEventListener('keydown', e => { if (mod === 'yerinde' && TUS[e.code]) { tuslar.add(e.code); e.preventDefault(); } });
addEventListener('keyup', e => tuslar.delete(e.code)); addEventListener('blur', () => tuslar.clear());
$('#konuma').onclick = () => { elle = false; sonYer = null; $('#konuma').hidden = true; gorunum(); if (sonGps) dur(...sonGps); };
// Göz hizasına yerleş. Konum bir yapının içine düşerse en yakın açık yere çık; üç boyutlu görünümde ayrıca yapıya sırtını dön.
let sonYer = null;
function dur(x, z) {
  if (elle) return;   // elle yürünürken GPS geri çekmesin
  if (sonYer && sonYer.sanal === sanal && Math.hypot(x - sonYer.x, z - sonYer.z) < 3) return;   // GPS titremesi
  const ilk = !sonYer; sonYer = { x, z, sanal };
  const yon8 = [...Array(8).keys()].map(i => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
  const kapali = (a, b) => yapiVar(a, b) || yon8.filter(([c, s]) => yapiVar(a + c * 22, b + s * 22)).length > 4;   // yapı içi ya da iç avlu
  const acik = (a, b) => !kapali(a, b) && yon8.every(([c, s]) => !yapiVar(a + c * 14, b + s * 14));
  if (sanal && kapali(x, z)) ara: for (let r = 8; r <= 160; r += 8) for (const [c, s] of yon8) {
    if (!acik(x + c * r, z + s * r)) continue;
    x += c * r; z += s * r; if (!yon && (ilk || !yonDuzelt)) yonDuzelt = Math.atan2(-c, -s); break ara;
  }
  if (!bosYer(x, z)) disari: for (let r = 1; r <= 120; r++) for (let i = 0; i < 24; i++) {
    const a = x + Math.cos(i * Math.PI / 12) * r, b = z + Math.sin(i * Math.PI / 12) * r; if (bosYer(a, b)) { x = a; z = b; break disari; }
  }
  camera.position.set(x, gozY(x, z), z);
}
let konumIzle = null;
const enuya = (la, lo) => [(lo - merkez.boylam) * 111320 * Math.cos(merkez.enlem * derece), (la - merkez.enlem) * 111050];
$('#b-yerinde').onclick = async () => {
  if (!isSecureContext) return durum('Kamera ve konum için sayfa https:// üzerinden açılmalı', 7000);
  const izin = await algiIzni(true);
  sec(null); modAyarla('yerinde'); izole(null); yon = null; yonDuzelt = 0; pusulaFark = null; mutlakVar = false;
  camera.rotation.set(0, 0, 0); sonYer = null; dur(-20, 150);   // konum gelene dek kampüsün ortasında açık bir nokta
  if (izin) { addEventListener('deviceorientationabsolute', yonOku); addEventListener('deviceorientation', yonOku); }
  kameraAc().then(() => { if (mod === 'yerinde') { kameraVar = true; gorunum(); } else if (mod === 'harita') kameraKapat(); })
    .catch(() => { if (mod === 'yerinde') durum('Kamera açılamadı; kampüs üç boyutlu gösteriliyor', 6000); });
  durum('Konumunuz alınıyor…');
  let bildirildi = false;
  if (!navigator.geolocation) return durum('Bu tarayıcı konum bilgisi vermiyor', 7000);
  konumIzle = navigator.geolocation.watchPosition(p => {
    if (mod !== 'yerinde') return;
    const [x, y] = enuya(p.coords.latitude, p.coords.longitude), uz = Math.hypot(x, y);
    if (yakin !== (uz <= 2500)) { yakin = uz <= 2500; gorunum(); }
    if (uz > 2500) { sonGps = null; $('#konuma').hidden = true; if (!bildirildi) durum(`Kampüsten ${(uz / 1000).toLocaleString('tr', { maximumFractionDigits: 0 })} km uzaktasınız. Kampüs merkezinden başlıyorsunuz; yürümek için sağ alttaki kolu itin.`, 9000); bildirildi = true; return; }
    sonGps = [x, -y]; $('#konuma').hidden = !elle; dur(x, -y);
    if (!bildirildi) durum(`Konum doğruluğu ±${Math.round(p.coords.accuracy)} m. ${yon ? 'Etiketler kaymışsa' : 'Yön algılayıcısı kapalı; çevreye bakmak için'} ekranı yana sürükleyin. Yürümek için sağ alttaki kolu itin.`, 8000); bildirildi = true;
  }, () => durum('Konum alınamadı. Kampüs merkezinden başlıyorsunuz; yürümek için sağ alttaki kolu itin.', 9000), { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 });
};

// ---------- etiketler ----------
let markaKutu = [0, 0, 0, 0];
const ONCE = { fakulte: 0, saglik: 1, yasam: 1, spor: 1, yurt: 2, kafe: 5, durak: 6, atm: 6, market: 5 };
const ufak = b => ['kafe', 'durak', 'atm', 'market'].includes(b.sinif);   // yalnız küçük simgesi olan, yaklaşınca görünen yerler
const v = new THREE.Vector3(), kd = new THREE.Vector3();
// Genel görünümde logo (logosu olmayan yapıda küçük nokta), ilk yakınlaştırmadan sonra isim. İsim sığmıyorsa logo kalır.
const YAKIN = 2.5;   // Kampüsteyim'de isim eşiği: yapının bir metresi ekranda kaç piksel
let zoomlu = false;
function zoomBak(pay) {
  if (mod === 'harita') { if (!ucus) zoomlu = camera.position.distanceTo(controls.target) < bazUzak * (zoomlu ? .985 : .965); }
  else if (mod !== 'yerinde' && sahneKok.visible) {
    const y = pay / dunya.localToWorld(bul(ODAK).kutu.getCenter(v)).distanceTo(kd); arBaz ||= y; zoomlu = y > arBaz * (zoomlu ? 1.08 : 1.15);
  }
}
function etiketle() {
  const W = innerWidth, H = innerHeight, sira = [], sol = mod === 'harita' ? panelEni() : 0, dolu = mod === 'harita' && W > 860 ? [markaKutu, [14, 92, 62, 140]] : mod !== 'harita' ? [markaKutu] : [markaKutu, [0, H - 164, 232, H], [0, H - 110, W, H]];
  if (sahneKok.visible) camera.getWorldPosition(kd);
  const pay = H / 2 * camera.projectionMatrix.elements[5] * sahneKok.scale.x; zoomBak(pay);
  for (const b of binalar) {
    const o = dugumler.get(b.dugum), e = etiketler.get(b.id);
    if (!o && !b.yer || !sahneKok.visible || b.guven === 'adsiz' && b.id !== secili || (ufak(b) || b.ikonsuz) && mod !== 'yerinde' && !zoomlu && b.id !== secili && tek !== b.id || (tek ? tek !== b.id : !b.haritada)) {   // kafe, durak ve kapı adları yaklaşınca görünür
      e.hidden = true; continue; }
    v.copy(b.tepe); if (mod === 'yerinde') v.y += 6; dunya.localToWorld(v);
    const uz = v.distanceTo(kd); v.project(camera);
    if (v.z > 1 || v.z < -1 || v.x > 1.05 || (v.x + 1) / 2 * W < (sol ? sol - 8 : -20) || Math.abs(v.y) > 1.05) { e.hidden = true; continue; }
    const ppm = pay / uz; b.isimli = tek === b.id || b.id === secili || !ufak(b) && (mod === 'yerinde' ? ppm > YAKIN * (b.isimli ? .92 : 1) : zoomlu);   // eşikte gidip gelmesin
    sira.push({ b, e, uz, x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H });
  }
  const puan = s => (s.b.id === secili ? -1e9 : s.b.id === ODAK ? -1e8 : s.b.id === 'mta' ? -1e7 : s.b.logo && s.b.logo !== 'ahievran' && !ufak(s.b) ? -1e6 : 0) + (ONCE[s.b.sinif] ?? 3) * 1e5 + s.uz;
  sira.sort((a, b) => puan(a) - puan(b));
  for (const s of sira) {
    const { b, e } = s, ad = esc(b.kisa || b.ad), im = b.ikonsuz ? '' : b.logo ? `<img src="${logoYolu(b)}" alt="">` : '<i class="nokta"></i>', kucuk = b.logo ? 'logo' : 'uzak';
    let sigdi = false;
    for (const bicim of b.ikonsuz ? b.isimli ? ['isim'] : [] : b.isimli ? ['isim', kucuk] : [kucuk]) {
      const ic = bicim === 'isim' ? im + `<b>${ad}</b>` + (mod === 'yerinde' ? `<small>${Math.round(s.uz / 5) * 5} m</small>` : '') : im, olcu = e._olcu ??= new Map();
      const giy = () => {
        if (e._ic === ic) return;
        e.innerHTML = ic; e._ic = ic; e.classList.toggle('logo', bicim === 'logo'); e.classList.toggle('uzak', bicim === 'uzak');
        if (bicim === 'isim') e.removeAttribute('aria-label'); else e.setAttribute('aria-label', b.kisa || b.ad);
      };
      if (!olcu.has(ic)) { giy(); e.hidden = false; olcu.set(ic, [e.offsetWidth, e.offsetHeight]); }
      const [g, h] = olcu.get(ic), x = THREE.MathUtils.clamp(s.x - g / 2, sol + 4, W - g - 4), y = s.y - h - 9;
      if (dolu.some(d => x < d[2] + 4 && x + g + 4 > d[0] && y < d[3] + 4 && y + h + 4 > d[1])) continue;
      giy(); e.hidden = false; sigdi = true;
      dolu.push([x, y, x + g, y + h]); e.style.transform = `translate(${x | 0}px,${y | 0}px)`; e.style.setProperty('--uc', THREE.MathUtils.clamp(s.x - x, 6, g - 6) + 'px'); break;
    }
    if (!sigdi) e.hidden = true;
  }
}

// ---------- döngü ----------
let kayma = -panelEni() / 2;   // sahne merkezi, rehber ile bilgi paneli arasındaki boşluğa kayar
function boyut() {
  for (const e of etiketler.values()) e._olcu = null;
  const k = $('#marka').getBoundingClientRect(); markaKutu = [k.left, k.top, k.right, k.bottom];
  if (renderer.xr.isPresenting) return; camera.aspect = innerWidth / innerHeight;
  // geniş ekranda soldaki rehberin kapladığı kadar sahne sağa kayar
  if (mod === 'harita' && innerWidth > 860) camera.setViewOffset(innerWidth, innerHeight, kayma, 0, innerWidth, innerHeight); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  const o = renderer.getSize(new THREE.Vector2()); if (o.x !== innerWidth || o.y !== innerHeight) renderer.setSize(innerWidth, innerHeight, false); }
addEventListener('resize', boyut); boyut();
gunes.castShadow = true; gunes.target.position.set(-140, 0, 276); gunes.position.set(480, 900, 696); gunes.shadow.mapSize.set(4096, 4096); gunes.shadow.bias = -.0006; gunes.shadow.normalBias = 1.2;
Object.assign(gunes.shadow.camera, { left: -1280, right: 1280, top: 1180, bottom: -1180, near: 50, far: 3000 });
let onceki = 0, sonAci;
renderer.setAnimationLoop((t, kare) => {
  const dt = Math.min((t - onceki) / 1000, .05); onceki = t;
  if (mod === 'harita') {
    if (ucus) {
      ucus.t = Math.min(1, ucus.t + dt / (ucus.sure || .9)); const k = 1 - Math.pow(1 - ucus.t, 3);
      camera.position.lerpVectors(ucus.k0, ucus.k1, k); controls.target.lerpVectors(ucus.h0, ucus.h1, k); if (ucus.t === 1) ucus = null;
    }
    const kh = ($('#bilgi').hidden ? 0 : 204) - panelEni() / 2;
    if (innerWidth > 860 && Math.abs(kh - kayma) > .5) { kayma += (kh - kayma) * (sakin ? 1 : Math.min(1, dt * 6)); boyut(); }
    controls.update(); yerdeKal();
    const a = controls.getAzimuthalAngle(); if (a !== sonAci) { sonAci = a; $('#kuzey svg').style.transform = `rotate(${a}rad)`; }
  } else if (mod === 'yerinde') {
    if (yon) yonUygula(); else camera.quaternion.setFromEuler(E.set(egim, yonDuzelt, 0, 'YXZ'));
    let a = cubuk.x, b = cubuk.y; for (const k of tuslar) { a += TUS[k][0]; b += TUS[k][1]; }
    const n = Math.max(1, Math.hypot(a, b)) / YURUME / dt; yuru(a / n, b / n);
  }
  else if (kare && hitKaynak && !yerlesti) {
    const h = kare.getHitTestResults(hitKaynak)[0], p = h?.getPose(renderer.xr.getReferenceSpace());
    if (p) { if (!nisan.visible) durum('Yerleştirmek için ekrana dokunun'); nisan.matrix.fromArray(p.transform.matrix); }
    nisan.visible = !!p;
  } else if (kare && yerlesti && oturum) xrParmak(kare);
  gece?.kare(dt, { tek, sema: tek && bul(tek).dugum, gokVar: mod === 'harita' || mod === 'yerinde' && sanal });
  renderer.render(scene, camera);
  if (model) etiketle();
});
yukle().catch(e => { console.error(e); durum(location.protocol === 'file:' ? 'Bu sayfayı dosyadan değil, baslat.bat ile açın' : 'Kampüs verisi yüklenemedi: ' + e.message); });
