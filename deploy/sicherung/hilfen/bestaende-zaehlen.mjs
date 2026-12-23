/* ==========================================================================
   Bestände lesbar zählen — im Probe-Container (docker exec), gegen die
   wiederhergestellte Ablage unter CENTRIC_DATEN (/data).

   Nutzt dieselbe Leseschicht wie der Server (server/lib/bestand.mjs im
   Bild): Ein Bestand gilt als lesbar, wenn Kern und Scherben sich wieder
   zusammensetzen lassen. Zählt außerdem Mandanten, Konten und Zugänge:

     konten    E-Mail-Konten `account:*` (server/lib/accounts.mjs), jeder
               Datensatz gelesen
     zugaenge  Zugänge über Zugangscode `konto:*` und der alte Sammelblob
               `konten` (server/lib/konten.mjs, alleKontenStreng — das
               Präfix kommt aus dem Server-Code)

   Bis W40 zählte die Hilfe nur `account:*`: Eine Ablage nur mit
   Codezugängen ergab immer „Konten: 0“.
   D03 (Basis-Konsistenzprüfung, ohne V4-14-Sicherungserweiterung): Prüft
   `vertrag:*`-Einträge (Integrität, Schlüssel) und — soweit in `CENTRIC_ZUSTAND`
   vorhanden — die Konsistenz von `vertragsstatus-anker.json` mit `CENTRIC_PFEFFER`
   sowie fehlende/zurückgerollte Verträge. Fehlt die Ankerdatei im leeren
   Probe-Zustandsverzeichnis, wird dies als `vertragsstatusAnker: "fehlt"`
   ausgewiesen (kein Abbruch), bei fehlendem/falschem Pfeffer oder defektem Anker
   scheitert die Prüfung fail-closed (Exit 1).
   In älteren Bildern ohne Vertragsmodule (`werkzeug/k4-ablauf.sh`, `$ALT_BILD`)
   meldet die Hilfe `"nicht-pruefbar"` — ohne Verträge/Anker Exit 0, sobald
   `vertrag:*` oder `vertragsstatus-anker.json` vorliegen fail-closed Exit 1.

   Ausgabe: letzte Zeile ist JSON. Exit 0 nur ohne Lesefehler.
   ========================================================================== */
import { access } from "node:fs/promises";
import path from "node:path";

const { getStore } = await import("/app/server/lib/ablage.mjs");
const { bestandLesen } = await import("/app/server/lib/bestand.mjs");
const { alleKontenStreng } = await import("/app/server/lib/konten.mjs");
let vertragPruefen = null;
let vertragAnkerKennung = null;
let vertragAnkerLesen = null;
let vertragAnkerPruefen = null;
let vertragSchluessel = null;
let vertragModuleVorhanden = true;
const istFehlendeVertragsAblage = (e) => {
  if (!e || (e.code !== "ERR_MODULE_NOT_FOUND" && e.code !== "MODULE_NOT_FOUND")) return false;
  const msg = String(e.message || "");
  return /Cannot find module '[^']*[\\/]server[\\/]lib[\\/]vertragsstatus-ablage\.mjs'(?: imported from |$)/.test(msg);
};
try {
  ({
    vertragAnkerKennung,
    vertragAnkerLesen,
    vertragAnkerPruefen,
    vertragSchluessel,
  } = await import("/app/server/lib/vertragsstatus-ablage.mjs"));
  ({ vertragPruefen } = await import("/app/server/lib/vertragsstatus.mjs"));
} catch (e) {
  if (istFehlendeVertragsAblage(e)) {
    vertragModuleVorhanden = false;
  } else {
    throw e;
  }
}

const store = getStore({ name: "centric", consistency: "strong" });
const raeume = new Set();
for (const p of ["kern:", "bestand:"]) {
  const { blobs } = await store.list({ prefix: p });
  for (const b of blobs) raeume.add(b.key.slice(p.length));
}

let lesbar = 0, fehler = 0, mandanten = 0;
for (const r of raeume) {
  try {
    const b = await bestandLesen(store, r);
    if (b && b.bestand && Array.isArray(b.bestand.mandanten)) {
      lesbar++;
      mandanten += b.bestand.mandanten.length;
    } else fehler++;
  } catch { fehler++; }
}

let konten = 0;
for (const b of (await store.list({ prefix: "account:" })).blobs) {
  try {
    if (await store.get(b.key, { type: "json" })) konten++;
    else fehler++;
  } catch { fehler++; }
}

let zugaenge = 0;
try { zugaenge = Object.keys(await alleKontenStreng(store)).length; }
catch { fehler++; }

let vertraege = 0;
let vertragsstatusAnker = "nicht-vorhanden";
let anker = null;
let ankerFehler = false;
const vertragBlobs = (await store.list({ prefix: "vertrag:" })).blobs;
const zustandBasis = process.env.CENTRIC_ZUSTAND
  || (process.env.CENTRIC_DATEN ? `${process.env.CENTRIC_DATEN}-zustand` : "");
if (!vertragModuleVorhanden) {
  vertragsstatusAnker = "nicht-pruefbar";
  let ankerDateiVorhanden = false;
  if (zustandBasis) {
    try { await access(path.join(zustandBasis, "vertragsstatus-anker.json")); ankerDateiVorhanden = true; }
    catch (e) { if (!e || e.code !== "ENOENT") ankerDateiVorhanden = true; }
  }
  if (vertragBlobs.length > 0 || ankerDateiVorhanden) fehler++;
} else {
  const pfefferGesetzt = typeof process.env.CENTRIC_PFEFFER === "string" && process.env.CENTRIC_PFEFFER.trim() !== "";
  try {
    anker = await vertragAnkerLesen();
  } catch {
    ankerFehler = true;
    fehler++;
    vertragsstatusAnker = "fehler";
  }
  if (!ankerFehler && vertragBlobs.length > 0 && !pfefferGesetzt) {
    ankerFehler = true;
    fehler++;
    vertragsstatusAnker = "pfeffer-fehlt";
  }
  const geseheneAnker = new Set();
  let vertragAbweichend = false;
  for (const b of vertragBlobs) {
    let roh = null;
    try { roh = await store.get(b.key, { type: "json" }); } catch { fehler++; continue; }
    let schluesselOk = false;
    if (roh && vertragPruefen(roh).ok === true) {
      try { schluesselOk = b.key === vertragSchluessel(roh.raum, roh.mandantId); } catch { schluesselOk = false; }
    }
    if (!schluesselOk) { fehler++; continue; }
    vertraege++;
    if (anker !== null) {
      geseheneAnker.add(vertragAnkerKennung(roh.raum, roh.mandantId));
      if (!vertragAnkerPruefen(roh, anker).ok) {
        fehler++;
        vertragAbweichend = true;
      }
    }
  }
  if (!ankerFehler) {
    if (anker !== null) {
      if (Object.keys(anker.vertraege).some((k) => !geseheneAnker.has(k))) {
        fehler++;
        vertragAbweichend = true;
      }
      vertragsstatusAnker = vertragAbweichend ? "abweichend" : "ok";
    } else if (vertraege > 0) {
      vertragsstatusAnker = "fehlt";
    }
  }
}

console.log(JSON.stringify({ bestaende: raeume.size, lesbar, fehler, mandanten, konten, zugaenge, vertraege, vertragsstatusAnker }));
process.exit(fehler ? 1 : 0);
