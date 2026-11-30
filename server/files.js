// Photos of models, units and acts: any image in, WebP out (sharp), a full size and a thumbnail.
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const MAX_BYTES = 15 * 1024 * 1024;

export function makeFiles(db, dir) {
  mkdirSync(dir, { recursive: true });
  const path = (id, size) => join(dir, `${id}${size === "thumb" ? ".t" : ""}.webp`);

  async function save(file, newId) {
    if (!file || typeof file.arrayBuffer !== "function") throw Object.assign(new Error("file"), { status: 400, code: "err.file" });
    if (file.size > MAX_BYTES) throw Object.assign(new Error("big"), { status: 413, code: "err.fileTooBig" });
    const buf = Buffer.from(await file.arrayBuffer());
    let img;
    try { img = sharp(buf, { failOn: "error" }).rotate(); await img.metadata(); }
    catch { throw Object.assign(new Error("image"), { status: 400, code: "err.fileImage" }); }
    const id = newId();
    const full = await img.clone().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    await Bun.write(path(id), full.data);
    await Bun.write(path(id, "thumb"), await img.clone().resize({ width: 360, height: 360, fit: "cover" }).webp({ quality: 76 }).toBuffer());
    db.query("INSERT INTO files(id, mime, w, h, size, created_at) VALUES (?, 'image/webp', ?, ?, ?, ?)").run(id, full.info.width, full.info.height, full.data.length, Date.now());
    return { id, w: full.info.width, h: full.info.height };
  }

  function serve(id, size) {
    if (!/^\w{8,40}$/.test(id) || !db.query("SELECT 1 FROM files WHERE id = ?").get(id)) return new Response("Not found", { status: 404 });
    return new Response(Bun.file(path(id, size)), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=31536000, immutable" } });
  }

  return { save, serve };
}
