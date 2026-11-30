// Photos of acts (several, taken with the phone camera or chosen from files) and the scanner of labels.
import { h, icon, dialog, toast } from "./ui.js";
import { t } from "./i18n.js";
import { upload, photo, photoUrl } from "./api.js";

const MAX = 10;

/** A photo report: thumbnails, "add photo", removal; value() uploads what is new and returns ids. */
export function photosInput({ required = false, value = [] } = {}) {
  const items = value.map((id) => ({ id }));
  const box = h("div", { class: "photos-in" });
  const file = h("input", { type: "file", accept: "image/*", multiple: true, capture: "environment", style: "display:none", onchange: () => {
    for (const f of [...file.files].slice(0, MAX - items.length)) items.push({ file: f, url: URL.createObjectURL(f) });
    file.value = "";
    draw();
  } });
  const draw = () => box.replaceChildren(
    ...items.map((x, i) => h("div", { class: "ph" }, x.url ? h("img", { src: x.url, alt: "" }) : photo(x.id),
      h("button", { type: "button", class: "ph-x", title: t("ui.remove"), onclick: () => { items.splice(i, 1); draw(); } }, icon("x", "sm")))),
    items.length < MAX ? h("button", { type: "button", class: "ph-add", onclick: () => file.click() }, icon("camera"), h("span", { class: "tiny" }, t("photo.add"))) : null,
    file);
  draw();
  return {
    el: box,
    count: () => items.length,
    required,
    async value() {
      for (const x of items) if (!x.id && x.file) x.id = await upload(x.file);
      return items.map((x) => x.id).filter(Boolean);
    },
  };
}

/** Thumbnails that open the full photo. */
export function gallery(ids) {
  if (!ids?.length) return null;
  return h("div", { class: "photos-in" }, ids.map((id) => h("a", { class: "ph", href: "#", onclick: async (e) => { e.preventDefault(); window.open(await photoUrl(id), "_blank", "noopener"); } }, photo(id))));
}

// ---------- scanner ----------
let jsQRLoad = null;
const loadJsQR = () => (jsQRLoad ??= new Promise((ok, no) => {
  if (window.jsQR) return ok(window.jsQR);
  const s = document.createElement("script");
  s.src = "/vendor/jsQR.js";
  s.onload = () => ok(window.jsQR);
  s.onerror = no;
  document.head.append(s);
}));

/** The code inside what a label carries: our label URL (…/#/scan/<code>) or the plain text. */
export function codeOf(text) {
  const m = String(text).match(/#\/scan\/([^?#\s]+)/);
  return m ? decodeURIComponent(m[1]) : String(text).trim();
}

/**
 * Opens the camera and reads QR codes and barcodes. With `onCode` it keeps scanning (an audit) and calls it for
 * every new code; without it the first code closes the dialog and is returned.
 */
export function scanDialog({ title, onCode, hint } = {}) {
  return dialog((close) => {
    const video = h("video", { playsinline: true, muted: true, autoplay: true, class: "scan-video" });
    const msg = h("div", { class: "small muted" }, t("scan.starting"));
    const manual = h("input", { placeholder: t("scan.manualPh"), autocomplete: "off", onkeydown: (e) => { if (e.key === "Enter" && manual.value.trim()) { e.preventDefault(); hit(manual.value.trim()); manual.value = ""; } } });
    let stream = null, timer = null, last = "", lastAt = 0, stopped = false;
    const stop = () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((tr) => tr.stop()); };
    const finish = (v) => { stop(); close(v); };
    const hit = async (raw) => {
      const code = codeOf(raw);
      if (code === last && Date.now() - lastAt < 2500) return;
      last = code; lastAt = Date.now();
      navigator.vibrate?.(60);
      if (!onCode) return finish(code);
      const r = await onCode(code);
      msg.replaceChildren(r ?? `✓ ${code}`);
    };
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped) return stop();
        video.srcObject = stream;
        await video.play().catch(() => {});
        const formats = ["qr_code", "code_128", "code_39", "ean_13", "ean_8", "data_matrix"];
        let detector = null;
        if ("BarcodeDetector" in window) {
          const ok = await window.BarcodeDetector.getSupportedFormats().catch(() => []);
          if (ok.length) detector = new window.BarcodeDetector({ formats: formats.filter((f) => ok.includes(f)) });
        }
        const jsQR = detector ? null : await loadJsQR().catch(() => null);
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        msg.textContent = hint ?? t("scan.point");
        const tick = async () => {
          if (stopped) return;
          // Closed with Escape: the camera goes off too.
          if (!video.isConnected) return stop();
          try {
            if (video.readyState >= 2) {
              if (detector) {
                const found = await detector.detect(video);
                if (found[0]?.rawValue) await hit(found[0].rawValue);
              } else if (jsQR) {
                const w = Math.min(640, video.videoWidth), k = w / video.videoWidth;
                canvas.width = w; canvas.height = Math.round(video.videoHeight * k);
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const r = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
                if (r?.data) await hit(r.data);
              }
            }
          } catch { /* a frame that cannot be read */ }
          timer = setTimeout(tick, 200);
        };
        tick();
      } catch {
        msg.textContent = t("scan.noCamera");
      }
    })();
    return h("div", { class: "stack" },
      h("h2", {}, title ?? t("scan.title")),
      h("div", { class: "scan-box" }, video, h("div", { class: "scan-frame" })),
      msg,
      h("div", { class: "row nowrap" }, manual, h("button", { type: "button", class: "btn", onclick: () => { if (manual.value.trim()) { hit(manual.value.trim()); manual.value = ""; } } }, t("scan.find"))),
      h("div", { class: "dlg-foot" }, h("button", { type: "button", class: "btn", onclick: () => finish(null) }, onCode ? t("ui.done") : t("ui.cancel"))));
  });
}
void toast;
