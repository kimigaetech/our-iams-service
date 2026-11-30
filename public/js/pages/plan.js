// Room plan: where each unit stands. Units are placed by dragging from the list; sizes come from the model.
// Move (snaps to the grid, Alt — free), rotate (R or the button), remove from plan (Delete). Saves by itself.
import { h, icon, badge, empty, toast } from "../ui.js";
import { t, L, tn } from "../i18n.js";
import { books } from "../api.js";
import { S, can, go, act, mdlName, siteName } from "../state.js";
import { TONE } from "/shared/model.js";

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v); for (const k of kids) if (k != null) el.append(k); return el; };
const COLOR = { good: "var(--good)", info: "var(--info)", warn: "var(--warn)", bad: "var(--bad)", accent: "var(--accent)", mute: "var(--mute)" };

export async function plan(route) {
  const [siteId, roomId] = route.params;
  const room = S.maps.room.get(roomId);
  if (!room || room.siteId !== siteId) throw Object.assign(new Error(), { code: "err.notFound" });
  const { items } = await books("GET", `units?site=${siteId}&limit=5000`);
  const edit = can("sites") && matchMedia("(pointer: fine)").matches;
  const grid = room.grid ?? 10;
  const placed = new Map(items.filter((u) => u.roomId === roomId && u.pos).map((u) => [u.id, { ...u.pos }]));
  const removed = new Set();
  const byId = new Map(items.map((u) => [u.id, u]));
  let sel = null, dirty = false, timer = null;
  const status = h("span", { class: "small muted" }, edit ? t("plan.saved") : t("plan.viewOnly"));

  const sizeOf = (u, p) => {
    const d = S.maps.mdl.get(u.modelId)?.dims;
    return [p?.w || d?.w || 80, p?.d || d?.d || 60];
  };
  const save = () => {
    dirty = true; status.textContent = t("plan.saving");
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const r = await act(() => books("PUT", `rooms/${roomId}/layout`, { items: [...placed.entries()].map(([unitId, p]) => ({ unitId, ...p })), removed: [...removed] }));
      if (r) { removed.clear(); dirty = false; status.textContent = t("plan.saved"); }
    }, 700);
  };

  // View box in centimetres; pan and zoom change it.
  const pad = Math.max(room.w, room.h) * 0.08;
  let vb = { x: -pad, y: -pad, w: room.w + pad * 2, h: room.h + pad * 2 };
  const svg = s("svg", { role: "img", "aria-label": L(room.name) });
  const setVB = () => svg.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  const layer = s("g");
  const fs = Math.max(room.w, room.h) / 50;
  const draw = () => {
    const step = room.w > 4000 ? 100 : 50;
    const lines = [];
    for (let x = 0; x <= room.w; x += step) lines.push(s("line", { x1: x, y1: 0, x2: x, y2: room.h }));
    for (let y = 0; y <= room.h; y += step) lines.push(s("line", { x1: 0, y1: y, x2: room.w, y2: y }));
    const eqs = [...placed.entries()].map(([id, p]) => {
      const u = byId.get(id);
      if (!u) return null;
      const [w, d] = sizeOf(u, p);
      const g = s("g", { class: `eq${sel === id ? " sel" : ""}`, transform: `translate(${p.x} ${p.y}) rotate(${p.r || 0})`, style: `--c:${COLOR[TONE[u.state]] ?? "var(--accent)"}`, "data-id": id },
        s("rect", { x: -w / 2, y: -d / 2, width: w, height: d, rx: 4 }),
        s("text", { x: 0, y: 4, "text-anchor": "middle", style: `font-size:${Math.max(fs * 0.7, Math.min(w, d) / 3)}px` }, document.createTextNode(u.invNo)));
      g.append(s("title", {}, document.createTextNode(`${u.invNo} · ${mdlName(u.modelId)} · ${t(`state.${u.state}`)}`)));
      return g;
    });
    layer.replaceChildren(
      s("rect", { class: "room", x: 0, y: 0, width: room.w, height: room.h }),
      s("g", { class: "grid" }, ...lines),
      s("text", { class: "dim", x: room.w / 2, y: -fs * 0.6, "text-anchor": "middle", style: `font-size:${fs}px` }, document.createTextNode(`${(room.w / 100).toFixed(2)} ${t("ui.m")}`)),
      s("text", { class: "dim", x: -fs * 0.6, y: room.h / 2, "text-anchor": "middle", style: `font-size:${fs}px`, transform: `rotate(-90 ${-fs * 0.6} ${room.h / 2})` }, document.createTextNode(`${(room.h / 100).toFixed(2)} ${t("ui.m")}`)),
      ...eqs.filter(Boolean));
    drawSide();
  };
  svg.append(layer);
  setVB();

  const toRoom = (cx, cy) => {
    const pt = svg.createSVGPoint(); pt.x = cx; pt.y = cy;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [p.x, p.y];
  };
  const snap = (v, free) => (free ? Math.round(v) : Math.round(v / grid) * grid);

  let drag = null;
  svg.addEventListener("pointerdown", (e) => {
    const g = e.target.closest(".eq");
    svg.setPointerCapture(e.pointerId);
    if (g && edit) {
      sel = g.dataset.id;
      const [x, y] = toRoom(e.clientX, e.clientY);
      const p = placed.get(sel);
      drag = { mode: "move", dx: x - p.x, dy: y - p.y };
      draw();
    } else {
      if (g) { sel = g.dataset.id; draw(); }
      else if (sel) { sel = null; draw(); }
      drag = { mode: "pan", x: e.clientX, y: e.clientY, vb: { ...vb } };
      svg.classList.add("panning");
    }
  });
  svg.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (drag.mode === "pan") {
      const k = vb.w / svg.clientWidth;
      vb.x = drag.vb.x - (e.clientX - drag.x) * k; vb.y = drag.vb.y - (e.clientY - drag.y) * k; setVB();
    } else {
      const [x, y] = toRoom(e.clientX, e.clientY);
      const p = placed.get(sel);
      p.x = Math.max(0, Math.min(room.w, snap(x - drag.dx, e.altKey)));
      p.y = Math.max(0, Math.min(room.h, snap(y - drag.dy, e.altKey)));
      drag.moved = true;
      draw();
    }
  });
  svg.addEventListener("pointerup", () => { if (drag?.mode === "move" && drag.moved) save(); drag = null; svg.classList.remove("panning"); });
  svg.addEventListener("dblclick", (e) => { const g = e.target.closest(".eq"); if (g) go(`#/units/${g.dataset.id}`); });
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    const [x, y] = toRoom(e.clientX, e.clientY);
    const k = e.deltaY < 0 ? 0.85 : 1.18;
    const nw = Math.max(200, Math.min(room.w * 6, vb.w * k));
    const kk = nw / vb.w;
    vb = { x: x - (x - vb.x) * kk, y: y - (y - vb.y) * kk, w: nw, h: vb.h * kk };
    setVB();
  }, { passive: false });
  // Drop from the list.
  svg.addEventListener("dragover", (e) => { if (edit) e.preventDefault(); });
  svg.addEventListener("drop", (e) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/unit");
    if (!id) return;
    const [x, y] = toRoom(e.clientX, e.clientY);
    place(id, x, y);
  });
  const place = (id, x, y) => {
    placed.set(id, { x: snap(Math.max(0, Math.min(room.w, x)), false), y: snap(Math.max(0, Math.min(room.h, y)), false), r: 0 });
    removed.delete(id); sel = id; draw(); save();
  };
  const rotate = (deg) => { if (!sel) return; const p = placed.get(sel); p.r = ((p.r || 0) + deg + 360) % 360; draw(); save(); };
  const unplace = () => { if (!sel) return; placed.delete(sel); removed.add(sel); sel = null; draw(); save(); };
  const onKey = (e) => {
    if (!edit || !document.body.contains(svg) || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    if (e.key === "r" || e.key === "R" || e.key === "к" || e.key === "რ") rotate(e.shiftKey ? -15 : 15);
    if (e.key === "Delete" || e.key === "Backspace") unplace();
    if (sel && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const p = placed.get(sel), st = e.shiftKey ? grid * 5 : grid;
      if (e.key === "ArrowLeft") p.x -= st; if (e.key === "ArrowRight") p.x += st; if (e.key === "ArrowUp") p.y -= st; if (e.key === "ArrowDown") p.y += st;
      draw(); save();
    }
  };
  document.addEventListener("keydown", onKey);
  addEventListener("hashchange", () => document.removeEventListener("keydown", onKey), { once: true });
  addEventListener("beforeunload", (e) => { if (dirty) e.preventDefault(); });

  const fit = () => { vb = { x: -pad, y: -pad, w: room.w + pad * 2, h: room.h + pad * 2 }; setVB(); };
  const side = h("div", { class: "card plan-side stack tight" });
  const drawSide = () => {
    const free = items.filter((u) => !placed.has(u.id) && u.state !== "in_transit");
    const cur = sel ? byId.get(sel) : null;
    side.replaceChildren(
      cur ? h("div", { class: "stack tight" }, h("div", { class: "row" }, h("span", { class: "inv" }, cur.invNo), badge(cur.state)), h("b", {}, mdlName(cur.modelId)),
        edit ? h("div", { class: "row" },
          h("button", { class: "btn sm", onclick: () => rotate(90) }, icon("rotate", "sm"), "90°"),
          h("button", { class: "btn sm", onclick: () => rotate(-15) }, "−15°"), h("button", { class: "btn sm", onclick: () => rotate(15) }, "+15°"),
          h("button", { class: "btn sm danger-ghost", onclick: unplace }, icon("x", "sm"), t("plan.unplace"))) : null,
        h("a", { class: "btn sm", href: `#/units/${cur.id}` }, t("plan.openUnit")), h("hr", { style: "margin:6px 0" })) : null,
      h("h3", {}, t("plan.notPlaced"), " ", h("span", { class: "faint" }, free.length)),
      edit ? h("p", { class: "tiny faint" }, t("plan.dragHint")) : null,
      free.length ? h("div", { style: "max-height:calc(100vh - 380px);overflow:auto" }, free.map((u) => h("div", { class: "item", draggable: edit ? "true" : null,
        ondragstart: (e) => e.dataTransfer.setData("text/unit", u.id),
        ondblclick: () => edit && place(u.id, room.w / 2, room.h / 2) },
        h("span", { class: "inv" }, u.invNo), h("span", { class: "grow ellipsis small" }, mdlName(u.modelId)), u.roomId && u.roomId !== roomId ? h("span", { class: "tag" }, L(S.maps.room.get(u.roomId)?.name)) : null)))
        : h("p", { class: "small muted" }, t("plan.allPlaced")));
  };
  draw();

  return h("div", { class: "page" },
    h("div", { class: "crumbs" }, h("a", { href: "#/sites" }, t("nav.sites")), h("span", { class: "sep" }, "›"), h("a", { href: `#/sites/${siteId}` }, siteName(siteId))),
    h("div", { class: "page-head" }, h("div", {}, h("h1", {}, L(room.name)), h("p", { class: "sub" }, `${t(`room.kind.${room.kind}`)} · ${(room.w / 100).toFixed(1)} × ${(room.h / 100).toFixed(1)} ${t("ui.m")} · ${tn("n.units", placed.size)}`)), status),
    items.length ? h("div", { class: "plan-wrap" }, side, h("div", { class: "plan" },
      h("div", { class: "plan-tools" }, h("button", { class: "btn sm", onclick: fit }, icon("fit", "sm"), t("map.fit")), edit ? h("span", { class: "tag", style: "align-self:center" }, t("plan.keys")) : null), svg))
      : h("div", { class: "card" }, empty("plan", t("site.noUnits"), t("plan.noUnits"))));
}
void toast;
