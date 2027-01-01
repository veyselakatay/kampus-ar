// Gece görünümü: ay ışığı, yıldızlar, direk ve stadyum ışıkları, yanan pencereler, aydınlatılmış cepheler.
// Direklerin yere düşen ışığı tek bir dokuda toplanır; 300 ayrı ışık kaynağı telefonda çalışmazdı.
import * as THREE from 'three';

const KUTU = [-992, -672, 1704, 1896];   // ışık dokusunun kapladığı alan: x0, z0, en, boy (m)
const ortak = {
  uGece: { value: 0 }, uTers: { value: new THREE.Matrix4() }, uIsik: { value: null }, uYer: { value: null },
  uKutu: { value: new THREE.Vector4(...KUTU) }, uYerKutu: { value: new THREE.Vector4(0, 0, 1, 1) },
  uStad: { value: new THREE.Vector4(0, 0, 1, 0) }, uStadR: { value: new THREE.Vector2(1, 1) }, uOlcek: { value: 1 }, uBoy: { value: 800 }
};
const PENCERE = /^(cephe_|oy_|tp_cam|ne_(uzun|uc|sosyal)|kf_cephe|sr_bina|st_(on|yan|arka)|ak_kafe_on|ks_alin|cp_(tt|yd|ii|sp|zi|fe|mu|re|eg|ti|ko|ft|ss|ky|gs|kt)_)/;
// Camı çok olan yapılar: pencerelerinin az bir kısmı, kısık yanar (eğitim, yemekhane, mühendislik, fizik tedavi, yabancı diller)
const KISIK = new Set(['maket_04', 'bina_19', 'maket_03', 'maket_06', 'maket_07']);
const KENDI = /yazi|tabela|_tab$|sign|^a101_on|^c_a101|^ak_.*(ust|ic)$|^ak_corba|^tp_totem|^cp_logo/;

const VERTEX = `
vGeceP = (uTers * modelMatrix * vec4(transformed, 1.)).xyz;`;
const PARCA = `
if (uGece > .001) {
  vec3 gN = normalize(mat3(uTers) * (vec4(normal, 0.) * viewMatrix).xyz), gD = diffuseColor.rgb, gI = vec3(0.);
  float gYer = texture2D(uYer, (vGeceP.xz - uYerKutu.xy) / uYerKutu.zw).r, gH = max(0., vGeceP.y - gYer), gDik = 1. - abs(gN.y);
  vec3 gL = texture2D(uIsik, (vGeceP.xz - uKutu.xy) / uKutu.zw).rgb;
  gI += gD * gL * gL * 1.45 * (1. - smoothstep(3.5, 9.5, gH)) * (.4 + .6 * max(gN.y, 0.));
  vec2 gS = vGeceP.xz - uStad.xy; gS = vec2(gS.x * uStad.z - gS.y * uStad.w, gS.x * uStad.w + gS.y * uStad.z) / uStadR;
  gI += gD * vec3(.93, .97, 1.) * 1.25 * (1. - smoothstep(.72, 1.12, length(gS))) * (.45 + .55 * max(gN.y, 0.)) * (1. - smoothstep(16., 30., gH));
  if (uCephe > .5) {
    vec2 gT = normalize(vec2(-gN.z, gN.x) + 1e-5); float gU = dot(vGeceP.xz, gT), gV = vGeceP.y - uTaban;
    // alttan yukarı vuran sıcak cephe ışıkları
    float gA = pow(.5 + .5 * cos(gU * .785), 1.6 / (1. + gV * .22));
    gI += gD * uRenk * gDik * gA * exp(-gV / uBoyu) * .95;
    if (uPencere > .5) {
      vec3 c = sqrt(clamp(gD, 0., 1.)); float gP = smoothstep(.015, .09, max(c.b, c.g) - c.r) * (1. - smoothstep(.5, .68, dot(c, vec3(.3, .5, .2)))) * gDik;
      vec2 gK = vec2(floor(gU / 3.1), floor(gV / 3.3)); float r = fract(sin(dot(gK, vec2(12.99, 78.23)) + uTaban * 3.7 + floor(gN.x * 3.) * 5.1) * 43758.5);
      vec3 gR = mix(vec3(1., .66, .30), vec3(1., .88, .66), fract(r * 7.3));
      gI = mix(gI, gR * (.5 + .45 * fract(r * 13.7)) * (.62 + .55 * fract(gV / 3.3)) * (.6 + 1.3 * dot(c, vec3(.3, .5, .2))), gP * step(1. - uYanan.x, r) * uYanan.y);
    }
  }
  gI += uKendi * max(gD, vec3(.02)) * 1.15;
  totalEmissiveRadiance += gI * uGece;
}`;

function malzeme(m, u) {
  if (m.userData.gece) return; m.userData.gece = true;
  const k = { uCephe: { value: +!!u.cephe }, uPencere: { value: +!!u.pencere }, uKendi: { value: u.kendi || 0 }, uTaban: { value: u.taban || 0 }, uBoyu: { value: u.boy || 7 }, uYanan: { value: u.kisik ? new THREE.Vector2(.16, .5) : new THREE.Vector2(.58, 1) }, uRenk: { value: new THREE.Color(u.renk || 0xffb566) } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, ortak, k);
    s.vertexShader = 'uniform mat4 uTers; varying vec3 vGeceP;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + VERTEX);
    s.fragmentShader = `uniform float uGece, uCephe, uPencere, uKendi, uTaban, uBoyu; uniform vec3 uRenk; uniform vec2 uYanan; uniform sampler2D uIsik, uYer; uniform vec4 uKutu, uYerKutu, uStad; uniform vec2 uStadR; uniform mat4 uTers; varying vec3 vGeceP;\n` + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + PARCA);
  };
  m.customProgramCacheKey = () => 'gece'; m.needsUpdate = true;   // yükleme sürerken bir kez çizilmiş olabilir
}

// Arazinin yüksekliği: ağın 8 metrelik köşeleri küçük bir dokuya yazılır
function yerDokusu(zemin) {
  const A = 8, [x0, z0, w, h] = KUTU, nx = w / A + 1, nz = h / A + 1, v = new Float32Array(nx * nz).fill(NaN), p = new THREE.Vector3();
  zemin.traverse(m => {
    if (!m.isMesh || m.material.name === 'm_kenar') return; const q = m.geometry.attributes.position;
    for (let i = 0; i < q.count; i++) { p.fromBufferAttribute(q, i); const a = Math.round((p.x - x0) / A), b = Math.round((p.z - z0) / A); if (a >= 0 && b >= 0 && a < nx && b < nz) v[b * nx + a] = Math.max(p.y, Number.isNaN(v[b * nx + a]) ? -99 : v[b * nx + a]); }
  });
  const d = new Uint16Array(v.length); v.forEach((y, i) => { d[i] = THREE.DataUtils.toHalfFloat(Number.isNaN(y) ? 0 : y); });
  const t = new THREE.DataTexture(d, nx, nz, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  ortak.uYer.value = t; ortak.uYerKutu.value.set(x0 - A / 2, z0 - A / 2, nx * A, nz * A);
  return (x, z) => { const y = v[Math.round((z - z0) / A) * nx + Math.round((x - x0) / A)]; return Number.isNaN(y) || y === undefined ? 0 : y; };
}
function isikDokusu(liste) {   // [x, z, yarıçap, renk, güç]
  const c = document.createElement('canvas'), N = 2048, g = c.getContext('2d'); c.width = c.height = N;
  g.fillStyle = '#000'; g.fillRect(0, 0, N, N); g.globalCompositeOperation = 'lighter'; g.scale(N / KUTU[2], N / KUTU[3]); g.translate(-KUTU[0], -KUTU[1]);
  for (const [x, z, r, renk, guc] of liste) {
    const d = g.createRadialGradient(x, z, 0, x, z, r);
    for (const [t, a] of [[0, 1], [.25, .82], [.5, .46], [.75, .17], [1, 0]]) d.addColorStop(t, `rgba(${renk},${a * guc})`);
    g.fillStyle = d; g.fillRect(x - r, z - r, 2 * r, 2 * r);
  }
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 4; ortak.uIsik.value = t;
}

const EKLE = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
function huzmeler(liste) {   // her biri: tepe, taban (Vector3), yarıçaplar, renk, güç
  const P = [], N = [], K = [], R = [], I = [], S = 14, e = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  for (const h of liste) {
    e.subVectors(h.b, h.a).normalize(); a.set(Math.abs(e.y) > .9 ? 1 : 0, Math.abs(e.y) > .9 ? 0 : 1, 0).cross(e).normalize(); b.crossVectors(e, a); const o = P.length / 3;
    for (let i = 0; i <= S; i++) {
      const t = i / S * Math.PI * 2; n.copy(a).multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
      for (const [u, r, k] of [[h.a, h.r0, 1], [h.b, h.r1, 0]]) { P.push(u.x + n.x * r, u.y + n.y * r, u.z + n.z * r); N.push(n.x, n.y, n.z); K.push(k * h.guc); R.push(...h.renk); }
      if (i < S) I.push(o + 2 * i, o + 2 * i + 1, o + 2 * i + 2, o + 2 * i + 2, o + 2 * i + 1, o + 2 * i + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('guc', new THREE.Float32BufferAttribute(K, 1)); g.setAttribute('renk', new THREE.Float32BufferAttribute(R, 3)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    ...EKLE, side: THREE.DoubleSide, uniforms: { uGece: ortak.uGece },
    vertexShader: 'attribute float guc; attribute vec3 renk; varying float vG; varying vec3 vR, vN, vV; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); vG = guc; vR = renk; vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'uniform float uGece; varying float vG; varying vec3 vR, vN, vV; void main(){ float k = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vR, vG * k * k * uGece); }'
  }));
  m.raycast = () => {}; m.renderOrder = 5; m.frustumCulled = false; return m;
}
function parilti(liste) {   // ışık kaynağının çevresindeki hale: [x, y, z, çap, r, g, b]
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(liste.flatMap(l => l.slice(0, 3)), 3)); g.setAttribute('cap', new THREE.Float32BufferAttribute(liste.map(l => l[3]), 1)); g.setAttribute('renk', new THREE.Float32BufferAttribute(liste.flatMap(l => l.slice(4)), 3));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    ...EKLE, uniforms: { uGece: ortak.uGece, uOlcek: ortak.uOlcek, uBoy: ortak.uBoy },
    vertexShader: 'attribute float cap; attribute vec3 renk; uniform float uOlcek, uBoy; varying vec3 vR; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); p.xyz *= 1. - min(.4 * uOlcek / max(length(p.xyz), .01), .5); gl_Position = projectionMatrix * p; float b = cap * uOlcek * projectionMatrix[1][1] * uBoy * .5 / gl_Position.w; vR = renk * min(1., b / 3.); gl_PointSize = clamp(b, 3., 220.); }',
    fragmentShader: 'uniform float uGece; varying vec3 vR; void main(){ float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; float k = (1. - d); gl_FragColor = vec4(vR + smoothstep(.75, 1., k), (k * k * .55 + smoothstep(.72, .95, k)) * uGece); }'
  }));
  m.raycast = () => {}; m.renderOrder = 6; m.frustumCulled = false; return m;
}
function gokyuzu() {   // yıldızlar ve ay: kamerayla birlikte durur, yalnız bakış yönüyle döner
  const P = [], C = []; let s = 11; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 1100; i++) { const a = r() * Math.PI * 2, y = Math.pow(r(), 1.3); P.push(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y)); C.push(1 + 2.2 * Math.pow(r(), 5)); }
  const ay = new THREE.Vector3(-.62, .2, -.9).normalize(); P.push(ay.x, ay.y, ay.z); C.push(-1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('cap', new THREE.Float32BufferAttribute(C, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uGece: ortak.uGece, uBoy: ortak.uBoy },
    vertexShader: 'attribute float cap; uniform float uBoy; varying float vA, vC; void main(){ vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = vec4(p.xy, p.w * .99999, p.w); vC = cap; float k = max(1., uBoy / 900.); vA = smoothstep(.0, .12, position.y); gl_PointSize = cap < 0. ? 96. * k : cap * 1.5 * k; }',
    fragmentShader: 'uniform float uGece; varying float vA, vC; void main(){ vec2 q = gl_PointCoord - .5; float d = length(q) * 2.; if (d > 1.) discard; if (vC > 0.) { gl_FragColor = vec4(vec3(.86, .91, 1.), vA * (1. - d * d) * min(1., vC * .5) * uGece); return; } float a = 1. - smoothstep(.40, .44, d), l = .9 - .16 * smoothstep(.10, .0, length(q - vec2(.05, -.03))) - .12 * smoothstep(.07, .0, length(q - vec2(-.08, .05))); gl_FragColor = vec4(vec3(1., .97, .88) * l, max(a, pow(1. - d, 2.) * .5) * uGece); }'
  }));
  m.raycast = () => {}; m.renderOrder = -5; m.frustumCulled = false; return m;
}

// Sahneyi geceye hazırlar. isik: modelin içindeki lamba konumları
export function geceKur({ scene, dunya, model, binalar, isik, gunes, gokIsik, renderer }) {
  const nokta = a => new THREE.Vector3(...a), pismis = new Set([...binalar.map(b => b.dugum), 'maket_01b', 'cami_tackapi', 'kafeterya', 'sera_teknik', 'sbf_insaat']), sahip = new Set(binalar.map(b => b.dugum));
  const yer = yerDokusu(model.getObjectByName('zemin'));
  for (const o of model.children) {
    const bina = pismis.has(o.name) && !/^(durak_|atm_|maket_10|kapi_)/.test(o.name), cami = o.name === 'bina_13', y = bina || cami ? new THREE.Box3().setFromObject(o).min.y : 0;
    o.traverse(x => {
      if (!x.isMesh) return; if (bina && !sahip.has(o.name)) x.material = x.material.clone(); const ad = x.material.name;
      malzeme(x.material, {
        cephe: bina && o.name !== 'sera', pencere: PENCERE.test(ad), kisik: KISIK.has(o.name), taban: y, boy: cami ? 24 : 7, renk: cami ? 0xffd08a : 0xffb566,
        kendi: ad === 'm_lamba' ? 3 : KENDI.test(ad) ? 1 : /^(sr_cam|sr_cati)$/.test(ad) ? .5 : /^(c_membran|dk_cam)$/.test(ad) ? .35 : 0
      });
    });
  }
  const SICAK = '255,212,155', sicak = [1, .78, .47], beyaz = [.9, .95, 1];
  const merkez = ad => { const o = model.getObjectByName(ad); return o && new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()); };
  const kucuk = ['durak_1', 'durak_2', 'durak_3', 'atm_ziraat', 'atm_isbank', 'atm_halkbank', 'corba_evi', 'a101'].map(merkez).filter(Boolean);
  isikDokusu([...isik.lamba.map(([x, , z]) => [x, z, 17, SICAK, .62]), ...kucuk.map(c => [c.x, c.z, 9, '235,240,255', .55])]);
  const [sx, sz, sa, sr, sb] = isik.stad; ortak.uStad.value.set(sx, sz, Math.cos(sa * Math.PI / 180), Math.sin(sa * Math.PI / 180)); ortak.uStadR.value.set(sr, sb);

  const lamba = new THREE.Group(), stad = new THREE.Group(), gok = gokyuzu();
  lamba.add(huzmeler(isik.lamba.map(([x, y, z]) => ({ a: new THREE.Vector3(x, y, z), b: new THREE.Vector3(x, yer(x, z), z), r0: .15, r1: 4.2, renk: sicak, guc: .34 }))),
    parilti([...isik.lamba.map(l => [...l, 2.6, ...sicak]), ...(isik.vinc || []).map(l => [...l, 4, 1, .12, .08])]));
  const kule = new Map(); for (const l of isik.projektor) { const k = (l[0] > sx) + ',' + (l[2] > sz); if (!kule.has(k)) kule.set(k, []); kule.get(k).push(l); }
  stad.add(huzmeler([...kule.values()].flatMap(L => {
    const o = L.reduce((t, l) => t.add(nokta(l)), new THREE.Vector3()).divideScalar(L.length), c = new THREE.Vector3(sx, yer(sx, sz), sz);
    return [.35, .62, .9].map(k => { const h = o.clone().lerp(c, k); h.y = c.y; return { a: o, b: h, r0: 1.4, r1: 13 + 8 * k, renk: beyaz, guc: .2 }; });
  })), parilti(isik.projektor.map(l => [...l, 4.5, ...beyaz])));
  dunya.add(lamba, stad); scene.add(gok);

  const gunduz = { g: gunes.color.clone(), gi: gunes.intensity, h: gokIsik.color.clone(), hy: gokIsik.groundColor.clone(), hi: gokIsik.intensity };
  const ay = new THREE.Color(0x9db7ee), gh = new THREE.Color(0x6f8bc4), gy = new THREE.Color(0x2b3550); let hedef = 0, sira = '';
  const uygula = () => {
    const k = ortak.uGece.value;
    gunes.color.lerpColors(gunduz.g, ay, k); gunes.intensity = THREE.MathUtils.lerp(gunduz.gi, .62, k);
    gokIsik.color.lerpColors(gunduz.h, gh, k); gokIsik.groundColor.lerpColors(gunduz.hy, gy, k); gokIsik.intensity = THREE.MathUtils.lerp(gunduz.hi, .8, k);
  };
  return {
    ayarla(acik, hemen) { hedef = +acik; if (hemen) { ortak.uGece.value = hedef; uygula(); } },
    kare(dt, { tek, sema, gokVar }) {   // sema: tek yapı açıkken hangi düğüm
      const u = ortak.uGece; if (u.value !== hedef) { u.value = hedef > u.value ? Math.min(hedef, u.value + dt / .8) : Math.max(hedef, u.value - dt / .8); uygula(); }
      const a = u.value > 0; lamba.visible = a && !tek; stad.visible = a && (!tek || sema === 'maket_10'); gok.visible = a && gokVar;
      if (!a) return;
      dunya.updateWorldMatrix(true, false); ortak.uTers.value.copy(dunya.matrixWorld).invert(); ortak.uOlcek.value = dunya.matrixWorld.getMaxScaleOnAxis();
      ortak.uBoy.value = renderer.xr.isPresenting ? (renderer.xr.getBaseLayer()?.framebufferHeight || 1600) : renderer.domElement.height;
    }
  };
}
