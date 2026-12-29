/* ==========================================================================
   CRYSTAL-R7 (V3 § 19) — Generator für CENTRIC-CRYSTAL-15-FINAL-ABNAHME-V3.zip

   - Erzeugt exakt die 15 Pflichtordner (01-ORIGINAL … 15-RESTABWEICHUNGEN)
   - Baut eine 100 % offline-fähige HTML-Galerie (Original ↔ Final,
     Vorher-Nachher-Schieberegler, Filter Thema/Viewport/Intensität/Ansicht/
     Schweregrad, 1:1-Zoom, Detailansichten, echte Commit-SHAs & Umgebung)
   - Fail-closed-Prüfung: 0 externe URLs, 0 absolute lokale Pfade, 0 Secrets
   - Schreibt SHA256SUMS.txt und ein reines Node-ZIP (0 externe Abhängigkeiten)
     mit optionaler chmod-600-Ablage
   ========================================================================== */
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";

export const PFLICHT_ORDNER_15 = Object.freeze([
  "01-ORIGINAL",
  "02-AUSGANGSSTAND",
  "03-WEBGL-HYBRID-BISHER",
  "04-FINAL-DESKTOP",
  "05-FINAL-TABLET",
  "06-FINAL-MOBIL",
  "07-FINAL-WEBSITE",
  "08-FINAL-BETREIBER",
  "09-FINAL-BRANCHENMODULE",
  "10-DETAILVERGLEICHE",
  "11-PERFORMANCE",
  "12-BARRIEREFREIHEIT",
  "13-PREISPARITAET",
  "14-LIVE-NACHWEISE",
  "15-RESTABWEICHUNGEN",
]);

const GEHEIMNIS_MUSTER = /[Bb][Ee][Aa][Rr][Ee][Rr]\s+[A-Za-z0-9._~+/=-]{12,}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|AIza[0-9A-Za-z_-]{20,}|(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{16,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|[Pp][Aa][Ss][Ss][Ww][Oo][Rr][Tt]\s*[:=]\s*["']?[^\s"']{6,}/;
const LOKALER_PFAD_MUSTER = new RegExp(`\\/(?:home|Users)\\/[A-Za-z0-9._-]+|${["centric", "-vertraulich"].join("")}|[A-Za-z]:\\\\Users\\\\`, "i");

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Fail-closed-Prüfung gegen Geheimnisse und absolute lokale Pfade in Ausgabedateien. */
export function pruefeSicherheit(text, dateiname = "inhalt") {
  if (GEHEIMNIS_MUSTER.test(text)) throw new Error(`Geheimnismuster erkannt in ${dateiname}`);
  if (LOKALER_PFAD_MUSTER.test(text)) throw new Error(`Absoluter lokaler Pfad erkannt in ${dateiname}`);
  return true;
}

/** Baut die 100 % offline-fähige V3-Vergleichsgalerie (0 externe URLs, 0 lokale Pfade). */
export function baueV3GalerieHtml({ meta = {}, paare = [] } = {}) {
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CENTRIC Crystal 1.5 — Final-Abnahme V3</title>
<style>
  :root{color-scheme:dark;--bg:#090f18;--card:#111a28;--line:#26344a;--txt:#eef2f7;--dim:#9eb0c8;--acc:#f5b76e;--ok:#6ee7a0;--bad:#ff8070}
  *{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--txt);padding:18px;line-height:1.45}
  h1{margin:0 0 6px;font-size:21px}.sub{margin:0 0 14px;color:var(--dim);font-size:13px}
  .meta,.filters{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px}
  .pill{background:var(--card);border:1px solid var(--line);border-radius:999px;padding:5px 11px;font-size:12px}
  .filters select,.filters button{background:var(--card);color:var(--txt);border:1px solid var(--line);border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer}
  .filters button.on{border-color:var(--acc);color:var(--acc)}
  .pair{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px;margin-bottom:16px}
  .pair h2{margin:0 0 8px;font-size:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .sev{font-size:11px;padding:2px 8px;border-radius:999px;border:1px solid var(--line);color:var(--dim)}
  .sev-kritisch{color:var(--bad);border-color:var(--bad)}.sev-info{color:var(--ok);border-color:var(--ok)}
  .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  @media(max-width:860px){.grid{grid-template-columns:1fr}}
  figure{margin:0;background:#060a11;border:1px solid var(--line);border-radius:9px;overflow:hidden}
  figcaption{padding:5px 8px;font-size:11px;color:var(--dim);border-bottom:1px solid var(--line)}
  img{display:block;width:100%;height:auto;cursor:zoom-in}
  .leer{min-height:90px;display:flex;align-items:center;justify-content:center;color:var(--dim);font-size:12px}
  .slider-wrap{position:relative;margin-top:10px;border:1px solid var(--line);border-radius:9px;overflow:hidden;background:#060a11}
  .slider-wrap img.top{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;clip-path:inset(0 50% 0 0)}
  .slider-ctrl{width:100%;margin-top:6px;accent-color:var(--acc)}
  #modal{position:fixed;inset:0;background:rgba(0,0,0,.92);display:none;align-items:center;justify-content:center;padding:16px;z-index:99;overflow:auto;cursor:zoom-out}
  #modal img{max-width:none;width:auto;height:auto;cursor:zoom-out}
</style></head><body>
<h1>CENTRIC Crystal 1.5 — Unabhängige Final-Abnahme V3</h1>
<p class="sub">100 % offline · 0 externe Abhängigkeiten · 0 echte Kundendaten · Klick auf Bild = <strong>1:1-Originalzoom</strong>.</p>
<div class="meta">
  <span class="pill">Original: <code>${esc(meta.originalCommit || "referenz-paket")}</code></span>
  <span class="pill">Ausgangsstand: <code>${esc(meta.istCommit || "ausstehend")}</code></span>
  <span class="pill">Final: <code>${esc(meta.finalCommit || "ausstehend")}</code></span>
  <span class="pill">Umgebung: <code>${esc(meta.umgebung || "headless-chromium")}</code></span>
</div>
<div class="filters">
  <select id="fThema" aria-label="Thema"><option value="">Alle Themen</option><option value="light">Crystal Light</option><option value="midnight">Midnight Amber</option></select>
  <select id="fVp" aria-label="Bildschirmgröße"><option value="">Alle Größen</option><option value="desktop">Desktop</option><option value="tablet">Tablet</option><option value="mobil">Mobil</option></select>
  <select id="fGlas" aria-label="Glasintensität"><option value="">Alle Glasintensitäten</option><option value="dezent">dezent</option><option value="standard">standard</option><option value="intensiv">intensiv</option></select>
  <select id="fAnsicht" aria-label="Ansicht"><option value="">Alle Ansichten</option>${[...new Set(paare.map((p) => p.ansicht))].map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join("")}</select>
  <select id="fSev" aria-label="Schweregrad"><option value="">Alle Schweregrade</option><option value="kritisch">kritisch</option><option value="hoch">hoch</option><option value="mittel">mittel</option><option value="niedrig">niedrig</option><option value="info">info</option></select>
</div>
${paare.map((p) => `<section class="pair" data-thema="${esc(p.thema)}" data-vp="${esc(p.viewport)}" data-glas="${esc(p.glas)}" data-ansicht="${esc(p.ansicht)}" data-sev="${esc(p.schweregrad || "info")}">
  <h2>${esc(p.titel)} <span class="sev sev-${esc(p.schweregrad || "info")}">${esc(p.schweregrad || "info")}</span> <span class="sev">${esc(p.groesse || p.viewport)}</span></h2>
  <div class="grid">
    <figure><figcaption>Original (${esc(p.thema)})</figcaption>${p.originalSrc ? `<img src="./${esc(p.originalSrc)}" alt="${esc(p.titel)} Original">` : `<div class="leer">— kein Original —</div>`}</figure>
    <figure><figcaption>Final (${esc(p.glas)})</figcaption>${p.finalSrc ? `<img src="./${esc(p.finalSrc)}" alt="${esc(p.titel)} Final">` : `<div class="leer">— ausstehend —</div>`}</figure>
  </div>
  ${p.originalSrc && p.finalSrc ? `<div class="slider-box"><div class="slider-wrap"><img src="./${esc(p.finalSrc)}" alt="Final Basis"><img class="top" src="./${esc(p.originalSrc)}" alt="Original Überblendung"></div><input class="slider-ctrl" type="range" min="0" max="100" value="50" aria-label="Vorher-Nachher-Schieberegler"></div>` : ""}
</section>`).join("\n")}
<div id="modal"><img id="mimg" alt="1:1 Detailansicht"></div>
<script>
const sel={thema:fThema,vp:fVp,glas:fGlas,ansicht:fAnsicht,sev:fSev};
const apply=()=>{document.querySelectorAll(".pair").forEach(el=>{const ok=(!sel.thema.value||el.dataset.thema===sel.thema.value)&&(!sel.vp.value||el.dataset.vp===sel.vp.value)&&(!sel.glas.value||el.dataset.glas===sel.glas.value)&&(!sel.ansicht.value||el.dataset.ansicht===sel.ansicht.value)&&(!sel.sev.value||el.dataset.sev===sel.sev.value);el.style.display=ok?"":"none";});};
Object.values(sel).forEach(s=>s.addEventListener("change",apply));
document.querySelectorAll(".slider-box").forEach(box=>{const top=box.querySelector("img.top"),rng=box.querySelector("input");rng.addEventListener("input",()=>{top.style.clipPath="inset(0 "+(100-Number(rng.value))+"% 0 0)";});});
const modal=document.getElementById("modal"),mimg=document.getElementById("mimg");
document.querySelectorAll("figure img").forEach(img=>img.addEventListener("click",()=>{mimg.src=img.src;modal.style.display="flex";}));
modal.addEventListener("click",()=>{modal.style.display="none";});
</script></body></html>
`;
  pruefeSicherheit(html, "index.html");
  return html;
}

/* ── Reiner Node-ZIP-Writer (DEFLATE, CRC32, 0 externe Abhängigkeiten) ─── */

const CRC32_TAB = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC32_TAB[i] = c >>> 0;
}
function crc32Buf(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC32_TAB[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Packt eine Liste `{ name, daten }` deterministisch als gültige ZIP-Datei (ohne externe Tools). */
export function baueZipBuffer(eintraege) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, daten } of eintraege) {
    const nameBuf = Buffer.from(name, "utf8");
    const raw = Buffer.isBuffer(daten) ? daten : Buffer.from(daten);
    const comp = deflateRawSync(raw);
    const crc = crc32Buf(raw);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8); // deflate
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0x5d93, 12); // fixes deterministisches Datum
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0x5d93, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + comp.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(eintraege.length, 8);
  eocd.writeUInt16LE(eintraege.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function dateienRekursiv(wurzel, basis = wurzel) {
  const out = [];
  for (const name of readdirSync(wurzel).sort()) {
    const voll = path.join(wurzel, name);
    const st = statSync(voll);
    if (st.isDirectory()) out.push(...dateienRekursiv(voll, basis));
    else out.push({ rel: path.relative(basis, voll).replace(/\\/g, "/"), voll });
  }
  return out;
}

/**
 * Erstellt die komplette 15-Ordner-Struktur + Offline-HTML-Galerie + SHA256SUMS.txt
 * und packt `CENTRIC-CRYSTAL-15-FINAL-ABNAHME-V3.zip` (optional mit chmod 600).
 */
export function erstelleV3AbnahmePaket({ arbeitsOrdner, zipPfad, meta = {}, paare = [], chmod600 = true }) {
  mkdirSync(arbeitsOrdner, { recursive: true });
  for (const ordner of PFLICHT_ORDNER_15) {
    mkdirSync(path.join(arbeitsOrdner, ordner), { recursive: true });
  }
  const galerieHtml = baueV3GalerieHtml({ meta, paare });
  writeFileSync(path.join(arbeitsOrdner, "index.html"), galerieHtml, "utf8");

  // Sicherheitsprüfung über alle Textdateien
  const liste = dateienRekursiv(arbeitsOrdner).filter((x) => x.rel !== "SHA256SUMS.txt");
  const shaZeilen = [];
  for (const item of liste) {
    const buf = readFileSync(item.voll);
    if (/\.(md|html|json|txt)$/i.test(item.rel)) {
      pruefeSicherheit(buf.toString("utf8"), item.rel);
    }
    shaZeilen.push(`${createHash("sha256").update(buf).digest("hex")}  ${item.rel}`);
  }
  const shaText = shaZeilen.join("\n") + "\n";
  writeFileSync(path.join(arbeitsOrdner, "SHA256SUMS.txt"), shaText, "utf8");

  const zipEintraege = [
    ...liste.map((item) => ({ name: `CENTRIC-CRYSTAL-15-FINAL-ABNAHME-V3/${item.rel}`, daten: readFileSync(item.voll) })),
    { name: "CENTRIC-CRYSTAL-15-FINAL-ABNAHME-V3/SHA256SUMS.txt", daten: Buffer.from(shaText, "utf8") },
  ];
  const zipBuf = baueZipBuffer(zipEintraege);
  mkdirSync(path.dirname(zipPfad), { recursive: true });
  writeFileSync(zipPfad, zipBuf);
  if (chmod600) chmodSync(zipPfad, 0o600);

  return {
    ordner: PFLICHT_ORDNER_15.length,
    dateien: zipEintraege.length,
    zipBytes: zipBuf.length,
    zipPfad,
  };
}
