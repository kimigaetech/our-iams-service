// Labels: the QR encoder is checked by decoding its output with an independent reader (jsQR).
import { test, expect } from "bun:test";
import jsQR from "jsqr";
import { qr, code128, CODE128_TABLE } from "../shared/qr.js";

function decode(text, ecl) {
  const m = qr(text, ecl);
  const scale = 4, q = 4, n = m.length, w = (n + q * 2) * scale;
  const px = new Uint8ClampedArray(w * w * 4).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) {
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const i = (((y + q) * scale + dy) * w + (x + q) * scale + dx) * 4;
      px[i] = px[i + 1] = px[i + 2] = 0;
    }
  }
  return jsQR(px, w, w)?.data;
}

test("QR codes of every size used by labels decode back", () => {
  const samples = ["TB01-00001", "http://iams.localhost:8790/#/scan/TB01-00042", "ბათუმი · Батуми · Batumi", "x".repeat(300), "https://iams.example.ge/#/scan/" + "DC1-".repeat(40)];
  for (const s of samples) for (const ecl of ["L", "M", "Q", "H"]) expect(decode(s, ecl)).toBe(s);
});

test("Code 128 table: every symbol is 11 modules, the stop 13; checksum and frame", () => {
  CODE128_TABLE.forEach((p, i) => expect([...p].reduce((a, b) => a + Number(b), 0)).toBe(i === 106 ? 13 : 11));
  expect(new Set(CODE128_TABLE).size).toBe(107);
  const w = code128("TB01-00001");
  // start + 10 characters + checksum + stop
  expect(w.reduce((a, b) => a + b, 0)).toBe(11 * 12 + 13);
  expect(w.slice(0, 6).join("")).toBe("211214");
});
