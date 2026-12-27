const $ = id => document.getElementById(id), say = t => $("msg").textContent = t;
const map = L.map("map").setView([47.19, 20.0], 14);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> közreműködők' }).addTo(map);
let S = { done: {}, bins: {}, track: [], start: null, time: 0, steps: [], at: 0, closed: true };
let net, db, E = {}, lines = {}, watch, prev, me, last, off = 0, picking, busy, lock, tick;
const worker = new Worker("worker.js");
const near = L.polyline([], { color: "#2f8cff", weight: 6 });
const trail = L.polyline([], { color: "#ff9a1f", weight: 2 });

let loaded = false, following = false, autoPlanned = false;
const openDB = () => new Promise((ok, no) => { const r = indexedDB.open("abony", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function idb(mode, fn) {
  for (let k = 0; ; k++) {
    try {
      db = db || await openDB();
      return await new Promise((ok, no) => {
        const r = fn(db.transaction("kv", mode).objectStore("kv"));
        r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
      });
    } catch (e) { db = null; if (k) throw e; }   // megszakadt kapcsolat: egyszer újranyitjuk
  }
}
const save = () => loaded && idb("readwrite", s => s.put(S, "state")).catch(e => say(`A mentés nem sikerült: ${e?.name} ${e?.message}`));
const xy = p => [p[1] * 111195 * Math.cos(47.19 * Math.PI / 180), p[0] * 111195];

function project(e, q) {           // legközelebbi pont a szakaszon
  let best = { d: 1e9 }, s = 0;
  for (let i = 1; i < e.xy.length; i++) {
    const [ax, ay] = e.xy[i - 1], dx = e.xy[i][0] - ax, dy = e.xy[i][1] - ay, l = Math.hypot(dx, dy);
    const t = l ? Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - ay) * dy) / (l * l))) : 0;
    const d = Math.hypot(q[0] - ax - t * dx, q[1] - ay - t * dy);
    if (d < best.d) best = { e, d, s: s + t * l, dir: [dx / (l || 1), dy / (l || 1)] };
    s += l;
  }
  return best;
}
function cover(e, a, b) {
  if (S.done[e.id]) return;
  const n = Math.max(1, Math.ceil(e.len / 10)), set = new Set(S.bins[e.id]);
  for (let i = Math.floor(Math.min(a, b) / e.len * n); i <= Math.min(n - 1, Math.floor(Math.max(a, b) / e.len * n)); i++) set.add(i);
  S.bins[e.id] = [...set];
  if (set.size >= .85 * n) { S.done[e.id] = 1; delete S.bins[e.id]; lines[e.id].setStyle({ color: "#35c46a" }); }
}
const ends = e => [e.u, e.v];
const endPos = (e, n) => n === e.u ? 0 : e.len;
function match(q, t) {
  if (!prev) { prev = { q, t }; return; }
  const mx = q[0] - prev.q[0], my = q[1] - prev.q[1], m = Math.hypot(mx, my), dt = (t - prev.t) / 1000;
  if (m < 4) return;
  let best = null, score = 20;
  for (const e of net.edges) {
    const c = project(e, q);
    if (c.d > 20 || Math.abs(c.dir[0] * mx + c.dir[1] * my) / m < .8) continue;
    const sc = c.d - (prev.hit && prev.hit.e === e ? 5 : 0);
    if (sc < score) { score = sc; best = c; }
  }
  const h = prev.hit; let run = false;
  if (best && h && dt < 15 && m / dt < 30) {
    if (h.e === best.e) { cover(best.e, h.s, best.s); run = true; }
    else if (dt < 5) {
      const n = ends(h.e).find(x => ends(best.e).includes(x));
      if (n) { if (prev.run) cover(h.e, h.s, endPos(h.e, n)); cover(best.e, endPos(best.e, n), best.s); run = true; }
      else for (const s of net.edges)   // rövid összekötő szakasz két fix között
        if (s.len < 25 && ends(s).some(x => ends(h.e).includes(x)) && ends(s).some(x => ends(best.e).includes(x))) cover(s, 0, s.len);
    }
  }
  prev = { q, t, hit: best, run };
}
function follow() {
  for (let i = S.at; i < Math.min(S.at + 6, S.steps.length); i++)
    if (prev?.hit && S.steps[i][0] === prev.hit.e.id) { S.at = i; break; }
  drawRoute();
}
const geom = ([id, u]) => u === E[id].u ? E[id].pts : [...E[id].pts].reverse();
const arrows = L.layerGroup();
function drawRoute() {
  const next = S.steps.slice(S.at, S.at + 8).map(geom);
  near.setLatLngs(next); arrows.clearLayers();
  for (const p of next) {
    const i = Math.max(1, Math.floor(p.length / 2)), a = xy(p[i - 1]), b = xy(p[i]);
    const deg = Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
    L.marker([(p[i - 1][0] + p[i][0]) / 2, (p[i - 1][1] + p[i][1]) / 2], { interactive: false, icon: L.divIcon({ className: "", iconSize: [16, 16],
      html: `<div style="transform:rotate(${deg}deg);color:#fff;font:14px/16px system-ui;text-align:center;text-shadow:0 0 3px #000">▲</div>` }) }).addTo(arrows);
  }
}
async function mask() {          // a városhatáron kívüli terület eltakarása
  try {
    let g = await idb("readonly", s => s.get("border"));
    if (!g) {
      const j = await (await fetch("https://nominatim.openstreetmap.org/search?q=Abony,Hungary&format=geojson&polygon_geojson=1&featureType=settlement")).json();
      g = j.features.map(f => f.geometry).find(x => /Polygon$/.test(x.type));
      await idb("readwrite", s => s.put(g, "border"));
    }
    const rings = (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map(p => p[0].map(([x, y]) => [y, x]));
    L.polygon([[[85, -180], [85, 180], [-85, 180], [-85, -180]], ...rings],
      { color: "#8fb3c9", weight: 2, fillColor: "#14202b", fillOpacity: 1, interactive: false }).addTo(map);
  } catch { say("A városhatár nem tölthető be, a környék látszik."); }
}
function stats() {
  let all = 0, got = 0, n = 0;
  const must = net.edges.filter(e => e.req !== false);
  for (const e of must) { all += e.len; if (S.done[e.id]) { got += e.len; n++; } }
  const p = all ? Math.floor(100 * got / all) : 0, s = Math.floor(S.time / 1000);
  $("pct").textContent = p; $("bar").value = p;
  $("stats").innerHTML = [`Bejárt út: ${(got / 1000).toFixed(1)} km`, `Hátralévő út: ${((all - got) / 1000).toFixed(1)} km`,
    `Bejárt szakaszok: ${n} / ${must.length}`, `Hátralévő szakaszok: ${must.length - n}`,
    `Eltelt idő: ${Math.floor(s / 3600)} ó ${Math.floor(s / 60) % 60} p`].map(x => `<span>${x}</span>`).join("");
}
const nearestNode = ll => Object.keys(net.nodes).reduce((a, b) =>
  map.distance(ll, net.nodes[a]) < map.distance(ll, net.nodes[b]) ? a : b);
function plan(from) {
  if (busy) return;
  const start = from || S.start;
  if (!start) return say("Előbb válassz kezdőpontot.");
  busy = true; say("Útvonal számítása… az első alkalommal ez percekig is tarthat.");
  S.closed = $("closed").checked;
  worker.postMessage({ net: JSON.stringify(net), start, visited: Object.keys(S.done), closed: S.closed });
}
worker.onmessage = ({ data: r }) => {
  busy = false;
  if (r.error) return say("Számítási hiba: " + r.error);
  S.steps = r.steps; S.at = 0; off = 0; drawRoute(); save();
  r.unreachable.forEach(id => lines[id].setStyle({ color: "#e0565b", dashArray: "4" }));
  say(`Terv: ${(r.total / 1000).toFixed(1)} km, ebből ismétlés ${(r.extra / 1000).toFixed(1)} km. ` +
    (r.optimal ? "Bizonyítottan optimális." : "Közelítő (heurisztikus) megoldás.") +
    (r.unreachable.length ? ` ${r.unreachable.length} szakasz nem érhető el oda-vissza (piros).` : ""));
};
worker.onerror = () => { busy = false; say("A számítómodul nem indult el (internet?)."); };

function fix({ coords: c, timestamp: t }) {
  const ll = [c.latitude, c.longitude]; last = ll;
  me = me || L.circleMarker(ll, { radius: 8, color: "#ff9a1f", fillOpacity: 1 }).addTo(map); me.setLatLng(ll);
  if (following) map.setView(ll, Math.max(map.getZoom(), 17));
  if (!autoPlanned && !S.steps.length && c.accuracy <= 30) {
    const n = nearestNode(ll);
    if (map.distance(ll, net.nodes[n]) < 500) { autoPlanned = true; S.start = n; plan(); }
  }
  S.track.push([+ll[0].toFixed(6), +ll[1].toFixed(6), t, Math.round(c.accuracy)]); trail.addLatLng(ll);
  if (c.accuracy > 30) { prev = null; return say(`Gyenge GPS (±${Math.round(c.accuracy)} m), nem jelölök.`); }
  match(xy(ll), t); follow(); stats();
  if (S.steps.length) {
    const d = Math.min(...S.steps.slice(S.at, S.at + 15).map(s => project(E[s[0]], xy(ll)).d));
    off = d > 40 ? off + 1 : 0;
    if (off >= 8) { off = 0; plan(nearestNode(ll)); }
  }
}
async function wake() { try { lock = await navigator.wakeLock?.request("screen"); } catch {} }
function stop() {
  navigator.geolocation.clearWatch(watch); watch = null; prev = null;
  clearInterval(tick); lock?.release(); $("go").textContent = "FOLYTATÁS"; save();
}
$("go").onclick = () => {
  if (watch != null) return stop();
  if (!navigator.geolocation) return say("Ez a böngésző nem ad GPS-adatot.");
  watch = navigator.geolocation.watchPosition(fix, e => { say("GPS hiba: " + e.message); if (e.code === 1) stop(); },
    { enableHighAccuracy: true, maximumAge: 0 });
  let t = Date.now(), k = 0;
  tick = setInterval(() => { S.time += Date.now() - t; t = Date.now(); stats(); if (++k % 5 === 0) save(); }, 1000);
  wake(); $("go").textContent = "STOP"; following = true; if (last) map.setView(last, 17);
  say("Követés fut. Tartsd az alkalmazást előtérben és a kijelzőt bekapcsolva: iPhone-on a háttérben a GPS leáll. Vezetés közben ne kezeld a telefont.");
};
document.addEventListener("visibilitychange", () => { prev = null; if (document.hidden) save(); else if (watch != null) wake(); });
$("pick").onclick = () => { picking = true; say("Koppints a térképre a kezdőponthoz."); };
map.on("click", ev => {
  if (!picking) return; picking = false; S.start = nearestNode(ev.latlng);
  L.marker(net.nodes[S.start]).addTo(map); save(); plan();
});
$("plan").onclick = () => plan();
map.on("dragstart", () => following = false);
$("me").onclick = () => (following = true, last) ? map.setView(last, 17) : map.locate({ setView: true, maxZoom: 17 });
$("all").onclick = () => (following = false, map).fitBounds(net.edges.filter(e => e.req !== false).flatMap(e => e.pts));
$("reset").onclick = async () => {
  if (!confirm("Minden haladás és GPS-adat törlődik. Biztos?")) return;
  if (watch != null) stop();
  await idb("readwrite", s => s.delete("state")); location.reload();
};
(async () => {
  S = { ...S, ...await idb("readonly", s => s.get("state")) };
  const res = await fetch("data/network.json");
  if (!res.ok) return say("Hiányzik a data/network.json. Futtasd: python build_data.py");
  net = await res.json();
  for (const e of net.edges) {
    E[e.id] = e; e.xy = e.pts.map(xy);
    lines[e.id] = L.polyline(e.pts, { color: S.done[e.id] ? "#35c46a" : "#8b969e", weight: e.req === false ? 2 : 4, opacity: e.req === false ? .35 : 1 }).bindTooltip(e.name).addTo(map);
  }
  near.addTo(map); arrows.addTo(map); trail.addTo(map).setLatLngs(S.track.map(p => [p[0], p[1]]));
  if (S.start && net.nodes[S.start]) L.marker(net.nodes[S.start]).addTo(map); else S.start = null;
  $("closed").checked = S.closed; $("all").onclick(); drawRoute(); stats(); loaded = true; mask();
  say("Kész. Válassz kezdőpontot.");
})().catch(e => say("Indítási hiba: " + e));
