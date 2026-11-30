// The plan of a floor: every room of the site on that floor at its place, with the equipment placed in it.
// Rooms are dragged into position; a click opens the room's own plan.
import { h, icon, empty } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books } from "../api.js";
import { S, can, go, act, siteName } from "../state.js";

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v); for (const c of kids.flat()) if (c != null) el.append(c); return el; };

export async function floor(route) {
  const [siteId, fl] = route.params;
  const floorName = decodeURIComponent(fl);
  const rooms = S.boot.rooms.filter((r) => r.siteId === siteId && (r.floor || "1") === floorName);
  if (!rooms.length) return h("div", { class: "page" }, empty("grid", t("floor.none"), ""));
  const { items } = await books("GET", `units?site=${siteId}&limit=5000`);
  const edit = can("sites");
  // Rooms without a place yet are put in a row.
  let x0 = 0;
  const pos = new Map(rooms.map((r) => { const p = { x: r.fx ?? x0, y: r.fy ?? 0 }; if (r.fx == null) x0 += r.w + 100; return [r.id, p]; }));
  const bounds = () => {
    let maxX = 0, maxY = 0;
    for (const r of rooms) { const p = pos.get(r.id); maxX = Math.max(maxX, p.x + r.w); maxY = Math.max(maxY, p.y + r.h); }
    return [maxX + 100, maxY + 100];
  };
  const [W, H] = bounds();
  const svg = s("svg", { viewBox: `-50 -50 ${W + 50} ${H + 50}`, class: "floor-svg" });
  const fs = Math.max(W, H) / 60;
  const groups = new Map();
  for (const r of rooms) {
    const inRoom = items.filter((u) => u.roomId === r.id);
    const g = s("g", { class: "floor-room", transform: `translate(${pos.get(r.id).x} ${pos.get(r.id).y})` },
      s("rect", { width: r.w, height: r.h, rx: Math.min(r.w, r.h) / 60 }),
      ...inRoom.filter((u) => u.pos).map((u) => s("rect", { class: "floor-unit", x: u.pos.x, y: u.pos.y, width: u.pos.w ?? 60, height: u.pos.d ?? 40, transform: u.pos.r ? `rotate(${u.pos.r} ${u.pos.x + (u.pos.w ?? 60) / 2} ${u.pos.y + (u.pos.d ?? 40) / 2})` : null })),
      s("text", { x: fs * 0.6, y: fs * 1.4, "font-size": fs }, L(r.name)),
      s("text", { x: fs * 0.6, y: fs * 2.7, "font-size": fs * 0.75, class: "sub" }, `${tn("n.units", inRoom.length)} · ${(r.w / 100).toFixed(1)}×${(r.h / 100).toFixed(1)} ${t("ui.m")}`));
    groups.set(r.id, g);
    svg.append(g);
    let drag = null, moved = false;
    g.addEventListener("pointerdown", (e) => {
      if (!edit) return;
      const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      drag = { dx: p.x - pos.get(r.id).x, dy: p.y - pos.get(r.id).y };
      moved = false;
      g.setPointerCapture(e.pointerId);
    });
    g.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      const grid = 25;
      const nx = Math.round((p.x - drag.dx) / grid) * grid, ny = Math.round((p.y - drag.dy) / grid) * grid;
      if (nx !== pos.get(r.id).x || ny !== pos.get(r.id).y) moved = true;
      pos.set(r.id, { x: nx, y: ny });
      g.setAttribute("transform", `translate(${nx} ${ny})`);
    });
    g.addEventListener("pointerup", async () => {
      if (!drag) { go(`#/sites/${siteId}/plan/${r.id}`); return; }
      drag = null;
      if (!moved) { go(`#/sites/${siteId}/plan/${r.id}`); return; }
      const p = pos.get(r.id);
      await act(() => books("PATCH", `rooms/${r.id}`, { fx: p.x, fy: p.y }));
      const room = S.maps.room.get(r.id);
      if (room) Object.assign(room, { fx: p.x, fy: p.y });
    });
  }
  return h("div", { class: "page" },
    h("div", { class: "crumbs" }, h("a", { href: "#/sites" }, t("nav.sites")), h("span", { class: "sep" }, "›"), h("a", { href: `#/sites/${siteId}` }, siteName(siteId)), h("span", { class: "sep" }, "›"), t("floor.title", { n: floorName })),
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, t("floor.title", { n: floorName })), h("p", { class: "sub" }, edit ? t("floor.hintEdit") : t("floor.hint")))),
    h("div", { class: "card floor-card" }, svg));
}
void icon;
