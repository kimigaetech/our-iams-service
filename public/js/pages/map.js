// Map of sites. OpenStreetMap: a small tile map of our own (no libraries). Google Maps: the official
// JavaScript API with your key (settings → map). The same markers and popups in both.
import { h, icon, fmtNum, empty, select } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books } from "../api.js";
import { S, go, can } from "../state.js";
import { SITE_KINDS } from "/shared/model.js";

const TILE = 256;
const clampLat = (v) => Math.max(-85, Math.min(85, v));
const project = (lat, lng, z) => {
  const s = TILE * 2 ** z, r = (clampLat(lat) * Math.PI) / 180;
  return [((lng + 180) / 360) * s, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * s];
};
const unproject = (x, y, z) => {
  const s = TILE * 2 ** z;
  const lng = (x / s) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / s;
  return [(180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lng];
};

/** A map element. opts: { sites, center:[lat,lng], zoom, counts, pick(point), picked, provider, onSelect(site) } */
export async function mapView(opts) {
  const provider = opts.provider ?? S.boot.settings.map.provider;
  const key = S.boot.settings.map.googleKey;
  if (provider === "google" && key) {
    try { return await googleMap(opts, key); } catch { /* falls back to OSM below */ }
  }
  return osmMap(opts);
}

function markerEl(site, onClick) {
  return h("div", { class: `marker k-${site.kind}`, title: L(site.name), onclick: (e) => { e.stopPropagation(); onClick(site); } }, h("div", { class: "pin" }, icon(site.kind)));
}
function popupBody(site, counts) {
  const c = counts?.[site.id];
  return h("div", { class: "stack tight", style: "gap:4px" }, h("b", {}, L(site.name)), h("div", { class: "small muted" }, [t(`kind.${site.kind}`), site.code, site.address].filter(Boolean).join(" · ")),
    c ? h("div", { class: "small" }, tn("n.units", c.total)) : null, h("a", { class: "small", href: `#/sites/${site.id}` }, t("map.open"), " →"));
}

function osmMap({ sites = [], center, zoom = 7, counts, pick, picked, onSelect }) {
  let z = Math.round(zoom);
  let [cx, cy] = project(center[0], center[1], z);
  let W = 0, H = 0;
  const tiles = h("div", { class: "tiles-layer" });
  const marks = h("div", {});
  let pop = null, pickMark = null, selected = null;
  const el = h("div", { class: "map" }, tiles, marks,
    h("div", { class: "zoom" }, h("button", { class: "icon-btn bordered", type: "button", title: "+", onclick: (e) => { e.stopPropagation(); zoomAt(1, W / 2, H / 2); } }, icon("plus", "sm")),
      h("button", { class: "icon-btn bordered", type: "button", title: "−", onclick: (e) => { e.stopPropagation(); zoomAt(-1, W / 2, H / 2); } }, icon("minus", "sm")),
      sites.length > 1 ? h("button", { class: "icon-btn bordered", type: "button", title: t("map.fit"), onclick: (e) => { e.stopPropagation(); fit(); } }, icon("fit", "sm")) : null),
    h("div", { class: "attrib", html: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }));

  const draw = () => {
    W = el.clientWidth; H = el.clientHeight;
    if (!W || !H) return;
    const x0 = cx - W / 2, y0 = cy - H / 2, n = 2 ** z;
    const imgs = [];
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + W) / TILE); tx++) {
      for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + H) / TILE); ty++) {
        if (ty < 0 || ty >= n) continue;
        const wx = ((tx % n) + n) % n;
        imgs.push(h("img", { src: `https://tile.openstreetmap.org/${z}/${wx}/${ty}.png`, alt: "", draggable: "false", style: `left:${tx * TILE - x0}px;top:${ty * TILE - y0}px` }));
      }
    }
    tiles.replaceChildren(...imgs);
    marks.replaceChildren(...sites.filter((s) => s.lat != null && s.lng != null).map((s) => {
      const [x, y] = project(s.lat, s.lng, z);
      const m = markerEl(s, (site) => { selected = site; onSelect?.(site); drawPop(); });
      m.style.left = `${x - x0}px`; m.style.top = `${y - y0}px`;
      if (selected?.id === s.id) m.classList.add("on");
      return m;
    }));
    if (picked) {
      const [x, y] = project(picked[0], picked[1], z);
      pickMark = h("div", { class: "marker", style: `left:${x - x0}px;top:${y - y0}px` }, h("div", { class: "pin" }, icon("pin")));
      marks.append(pickMark);
    }
    drawPop();
  };
  const drawPop = () => {
    pop?.remove(); pop = null;
    if (!selected) return;
    const [x, y] = project(selected.lat, selected.lng, z);
    pop = h("div", { class: "map-pop", style: `left:${x - (cx - W / 2)}px;top:${y - (cy - H / 2)}px`, onpointerdown: (e) => e.stopPropagation() }, popupBody(selected, counts));
    el.append(pop);
  };
  const zoomAt = (dz, px, py) => {
    const nz = Math.max(2, Math.min(19, z + dz));
    if (nz === z) return;
    const [lat, lng] = unproject(cx - W / 2 + px, cy - H / 2 + py, z);
    z = nz;
    const [wx, wy] = project(lat, lng, z);
    cx = wx - px + W / 2; cy = wy - py + H / 2;
    draw();
  };
  const fit = () => {
    const pts = sites.filter((s) => s.lat != null);
    if (!pts.length) return;
    for (z = 17; z > 2; z--) {
      const xs = pts.map((s) => project(s.lat, s.lng, z));
      const w = Math.max(...xs.map((p) => p[0])) - Math.min(...xs.map((p) => p[0])), hh = Math.max(...xs.map((p) => p[1])) - Math.min(...xs.map((p) => p[1]));
      if (w < W - 80 && hh < H - 100) { cx = (Math.max(...xs.map((p) => p[0])) + Math.min(...xs.map((p) => p[0]))) / 2; cy = (Math.max(...xs.map((p) => p[1])) + Math.min(...xs.map((p) => p[1]))) / 2; break; }
    }
    draw();
  };

  let drag = null;
  el.addEventListener("pointerdown", (e) => { if (e.target.closest(".zoom,.attrib,.map-pop")) return; drag = { x: e.clientX, y: e.clientY, cx, cy, moved: false }; el.setPointerCapture(e.pointerId); });
  el.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    cx = drag.cx - dx; cy = drag.cy - dy;
    draw();
  });
  el.addEventListener("pointerup", (e) => {
    if (drag && !drag.moved && !e.target.closest(".marker,.zoom,.map-pop")) {
      const r = el.getBoundingClientRect();
      if (pick) { picked = unproject(cx - W / 2 + (e.clientX - r.left), cy - H / 2 + (e.clientY - r.top), z); pick(picked); }
      selected = null;
      draw();
    }
    drag = null;
  });
  el.addEventListener("wheel", (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  el.addEventListener("dblclick", (e) => { const r = el.getBoundingClientRect(); zoomAt(1, e.clientX - r.left, e.clientY - r.top); });
  new ResizeObserver(() => { const first = !W; draw(); if (first && sites.length > 1 && !opts_fixed) fit(); }).observe(el);
  const opts_fixed = !!picked;
  el.fit = fit;
  el.select = (site) => { selected = site; if (site?.lat != null) { [cx, cy] = project(site.lat, site.lng, z); } draw(); };
  return el;
}

let gmLoad = null;
function loadGoogle(key) {
  gmLoad ??= new Promise((ok, no) => {
    window.__iamsGm = () => ok(window.google);
    const s = h("script", { src: `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&callback=__iamsGm&loading=async`, async: true });
    s.onerror = () => { gmLoad = null; no(new Error("google")); };
    document.head.append(s);
  });
  return gmLoad;
}
async function googleMap({ sites = [], center, zoom = 7, counts, pick, picked, onSelect }, key) {
  const g = await loadGoogle(key);
  const box = h("div", { style: "position:absolute;inset:0" });
  const el = h("div", { class: "map" }, box);
  const map = new g.maps.Map(box, { center: { lat: center[0], lng: center[1] }, zoom, mapTypeControl: false, streetViewControl: false, fullscreenControl: false });
  const info = new g.maps.InfoWindow();
  const markers = new Map();
  for (const s of sites.filter((x) => x.lat != null)) {
    const m = new g.maps.Marker({ map, position: { lat: s.lat, lng: s.lng }, title: L(s.name) });
    m.addListener("click", () => { info.setContent(popupBody(s, counts)); info.open({ map, anchor: m }); onSelect?.(s); });
    markers.set(s.id, m);
  }
  let pm = picked ? new g.maps.Marker({ map, position: { lat: picked[0], lng: picked[1] } }) : null;
  if (pick) map.addListener("click", (e) => { const p = [e.latLng.lat(), e.latLng.lng()]; pm?.setMap(null); pm = new g.maps.Marker({ map, position: e.latLng }); pick(p); });
  el.fit = () => { const b = new g.maps.LatLngBounds(); let n = 0; for (const s of sites) if (s.lat != null) { b.extend({ lat: s.lat, lng: s.lng }); n++; } if (n > 1) map.fitBounds(b); };
  el.select = (s) => { const m = markers.get(s.id); if (m) { map.panTo(m.getPosition()); g.maps.event.trigger(m, "click"); } };
  if (sites.length > 1) setTimeout(el.fit, 50);
  return el;
}

export async function map(route) {
  const d = await books("GET", "dashboard");
  let kind = route.query.get("kind") ?? "";
  let provider = route.query.get("p") ?? S.boot.settings.map.provider;
  const all = S.boot.sites.filter((s) => !s.archived);
  const list = all.filter((s) => !kind || s.kind === kind);
  const withCoords = list.filter((s) => s.lat != null && s.lng != null);
  const m = await mapView({ sites: withCoords, center: S.boot.settings.map.center, zoom: S.boot.settings.map.zoom, counts: d.bySite, provider });
  m.classList.add("tall");
  const hasGoogle = !!S.boot.settings.map.googleKey;
  return h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("nav.map")), h("p", { class: "sub" }, t("map.sub", { n: withCoords.length, total: list.length }))),
      h("div", { class: "actions" },
        select("kind", [["", t("map.allKinds")], ...SITE_KINDS.map((k) => [k, t(`kind.${k}`)])], kind, { onchange: (e) => go(`#/map?kind=${e.target.value}&p=${provider}`), style: "width:auto" }),
        h("div", { class: "seg" }, ["osm", "google"].map((p) => h("button", { class: p === provider ? "on" : "", disabled: p === "google" && !hasGoogle, title: p === "google" && !hasGoogle ? t("map.noKey") : "", onclick: () => go(`#/map?kind=${kind}&p=${p}`) }, p === "osm" ? "OpenStreetMap" : "Google Maps"))))),
    !hasGoogle && can("settings") ? h("p", { class: "tiny faint" }, t("map.googleHint"), " ", h("a", { href: "#/settings/map" }, t("nav.settings"))) : null,
    h("div", { class: "cols-2-1", style: "grid-template-columns:minmax(0,1fr) 300px" }, m,
      h("div", { class: "card", style: "max-height:calc(100vh - 210px);overflow:auto" },
        list.length ? h("div", { class: "list" }, list.map((s) => h("button", { class: "list-item", style: "all:unset;display:flex;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line);cursor:pointer", onclick: () => (s.lat != null ? m.select(s) : go(`#/sites/${s.id}`)) },
          h("span", { class: `ic k-${s.kind}`, style: "color:var(--c);width:34px;height:34px;display:grid;place-items:center;background:var(--hover);border-radius:var(--r-sm)" }, icon(s.kind, "sm")),
          h("span", { class: "grow" }, h("div", { class: "t1" }, L(s.name)), h("div", { class: "t2 small muted" }, s.lat == null ? t("map.noCoords") : [s.city, tn("n.units", d.bySite[s.id]?.total ?? 0)].filter(Boolean).join(" · "))))))
          : empty("map", t("site.empty"), null))));
}
void fmtNum;
