/* ==========================================================================
   CRYSTAL-R7 (V3 § 14 & § 15) — PNG-Integritäts- & Duplikatprüfer

   Reine Node-Prüfung ohne Chromium:
   - Berechnet SHA-256, Dateigröße (B) und IHDR-Dimensionen (B×H) je PNG
   - Erkennt byte-identische Duplikate (z. B. versehentlich identische
     dezent/standard/intensiv- oder 200%-Text-Aufnahmen)
   - Erkennt schwarze/leere Frames über `istSchwarzerFrame()`
   - Optional: prüft erwartete Dimensionen anhand von Dateinamen (`390x844`, `320x568` …)
   ========================================================================== */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { pngDekodieren } from "../crystal15-materialprobe.mjs";
import { istSchwarzerFrame } from "./pre-screenshot-gate.mjs";

const PNG_SIGNATUR = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** Liest Breite/Höhe direkt aus dem IHDR-Chunk (ohne vollständiges Entpacken). */
export function lesePngDimensionen(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
  if (!buf.subarray(0, 8).equals(PNG_SIGNATUR)) return null;
  if (buf.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  return {
    breite: buf.readUInt32BE(16),
    hoehe: buf.readUInt32BE(20),
  };
}

function findePngDateien(ordner, basis = ordner) {
  if (!existsSync(ordner)) return [];
  const out = [];
  for (const name of readdirSync(ordner).sort()) {
    const voll = path.join(ordner, name);
    const st = statSync(voll);
    if (st.isDirectory()) out.push(...findePngDateien(voll, basis));
    else if (/\.png$/i.test(name)) {
      out.push({ rel: path.relative(basis, voll).replace(/\\/g, "/"), voll });
    }
  }
  return out;
}

/**
 * Prüft alle PNGs eines Verzeichnisses auf SHA-256-Duplikate, Dimensions-Mismatches
 * und schwarze/leere Frames.
 * @param {string} ordner
 * @param {{ pruefeSchwarz?: boolean, pruefeDateinameGroesse?: boolean }} [opts]
 */
export function pruefePngVerzeichnis(ordner, { pruefeSchwarz = true, pruefeDateinameGroesse = true } = {}) {
  const dateien = findePngDateien(ordner);
  const eintraege = [];
  const nachHash = new Map();
  const schwarz = [];
  const kaputt = [];
  const massAbweichungen = [];

  for (const item of dateien) {
    const buf = readFileSync(item.voll);
    const sha256 = createHash("sha256").update(buf).digest("hex");
    const dim = lesePngDimensionen(buf);
    if (!dim) {
      kaputt.push({ datei: item.rel, grund: "Kein gültiger PNG-IHDR-Header" });
      eintraege.push({ datei: item.rel, bytes: buf.length, sha256, breite: null, hoehe: null, schwarz: null });
      continue;
    }

    let istSchwarz = null;
    if (pruefeSchwarz) {
      try {
        const img = pngDekodieren(buf);
        istSchwarz = istSchwarzerFrame(img);
        if (istSchwarz) schwarz.push(item.rel);
      } catch (err) {
        kaputt.push({ datei: item.rel, grund: String(err.message || err) });
      }
    }

    if (pruefeDateinameGroesse) {
      const m = item.rel.match(/(?:^|[^0-9])(\d{3,4})x(\d{3,4})(?:[^0-9]|$)/);
      if (m) {
        const erwB = Number(m[1]);
        const erwH = Number(m[2]);
        // Bei fullPage-Aufnahmen darf die Höhe größer sein; ganzzahlige Retina-DPR (1x/2x/3x) sind zulässig.
        const dpr = erwB > 0 ? dim.breite / erwB : 0;
        const dprOk = Number.isInteger(dpr) && dpr >= 1 && dpr <= 3 && dim.hoehe >= erwH * dpr;
        if (!dprOk) {
          massAbweichungen.push({
            datei: item.rel,
            erwartet: `${erwB}x${erwH}`,
            tatsaechlich: `${dim.breite}x${dim.hoehe}`,
          });
        }
      }
    }

    if (!nachHash.has(sha256)) nachHash.set(sha256, []);
    nachHash.get(sha256).push(item.rel);
    eintraege.push({ datei: item.rel, bytes: buf.length, sha256, breite: dim.breite, hoehe: dim.hoehe, schwarz: istSchwarz });
  }

  const duplikate = [...nachHash.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([sha256, gruppe]) => ({ sha256, anzahl: gruppe.length, dateien: gruppe }));

  const ok = duplikate.length === 0 && schwarz.length === 0 && kaputt.length === 0 && massAbweichungen.length === 0;
  return {
    ok,
    anzahl: eintraege.length,
    duplikate,
    schwarz,
    kaputt,
    massAbweichungen,
    eintraege,
  };
}

const istDirektAufruf = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (istDirektAufruf) {
  const dirs = process.argv.slice(2)
    .filter((a) => a.startsWith("--dir="))
    .map((a) => a.slice(6))
    .filter(Boolean);
  if (!dirs.length) {
    process.stderr.write("Nutzung: node pruefe-duplikate-png.mjs --dir=<ordner> [--dir=<ordner2>]\n");
    process.exitCode = 2;
  } else {
    const ergebnisse = dirs.map((d) => ({ ordner: path.basename(d), ...pruefePngVerzeichnis(d) }));
    const allesOk = ergebnisse.every((r) => r.ok);
    process.stdout.write(`${JSON.stringify({ ok: allesOk, ergebnisse }, null, 2)}\n`);
    if (!allesOk) process.exitCode = 1;
  }
}
