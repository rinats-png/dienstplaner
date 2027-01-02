#!/usr/bin/env node
/* ==========================================================================
   VPS-MESSUNG, SAAT: synthetischer Ausgangsstand für die Messcontainer

   Erzeugt in --out einen frischen Datenstand (data/, zustand/) und tokens.json mit Sitzungen. Nur synthetische
   Daten, nur Schreiben unterhalb von --out; nichts liest Produktivdaten oder -Schlüssel. Der Pfeffer ist ein
   fester synthetischer Wert (gemeinsam.mjs), nie der der Produktion.

     node saat.mjs --out DIR --personen 150 --monate 24 [--code /app] [--parallel 60]
                   [--abschluss keiner|offen|abgeschlossen|export|korrektur]
                   [--buch N] [--buch-ablage K]

   --code     Ordner mit server/lib (im Messcontainer das Abbild: /app); der Stand entsteht so mit dem Code, der
              ihn später liest.
   --buch N   Widerrufbuch und Konto-Widerrufbuch mit je N Einträgen (Zustandsordner, gesiegelt), dazu die Anker
              in der Ablage; --buch-ablage K legt K davon zusätzlich als gesperrte Konten in der Ablage an
              (Vorgabe min(N, 500)).
   ========================================================================== */
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SYNTHETISCH, monatPlus, argumente } from "./gemeinsam.mjs";

const { wert } = argumente(process.argv.slice(2));
const out = path.resolve(wert("--out", ""));
if (!wert("--out", "")) { console.error("saat.mjs: --out fehlt"); process.exit(2); }
const N = Number(wert("--personen", 150)), M = Number(wert("--monate", 24));
const PARALLEL = Number(wert("--parallel", 60));
const ABSCHLUSS = wert("--abschluss", "keiner");
const BUCH = Number(wert("--buch", 0));
const BUCH_ABLAGE = Number(wert("--buch-ablage", Math.min(BUCH, 500)));
const CODE = path.resolve(wert("--code", "/app"));
if (![N, M, PARALLEL, BUCH, BUCH_ABLAGE].every((x) => Number.isInteger(x) && x >= 0) || N < 12 || M < 1)
  { console.error("saat.mjs: Zahlen ungültig (personen >= 12, monate >= 1)"); process.exit(2); }
if (!["keiner", "offen", "abgeschlossen", "export", "korrektur"].includes(ABSCHLUSS)) { console.error("saat.mjs: --abschluss unbekannt"); process.exit(2); }

await rm(out, { recursive: true, force: true });
const daten = path.join(out, "data"), zustand = path.join(out, "zustand");
await mkdir(daten, { recursive: true, mode: 0o700 });
await mkdir(zustand, { recursive: true, mode: 0o700 });
Object.assign(process.env, { CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: SYNTHETISCH.pfeffer, CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand });

const imp = (p) => import(pathToFileURL(path.join(CODE, p)).href);
const hier = path.dirname(fileURLToPath(import.meta.url));
const { bestandErzeugen, monateBis, LAUFEND } = await import(pathToFileURL(path.join(hier, "..", "wp48-messung.mjs")).href);
const { bestandSchreiben, bestandLesenStreng } = await imp("server/lib/bestand.mjs");
const { personenAngleichen } = await imp("server/lib/gestalt.mjs");
const { sitzungAnlegen } = await imp("server/lib/sitzungen.mjs");
const { getStore } = await imp("server/lib/ablage.mjs");
const laden = () => getStore({ name: "centric", consistency: "strong" });

const raum = SYNTHETISCH.raum;
const MONAT = monatPlus(LAUFEND, -1);
const meta = { personen: N, monate: M, abschluss: ABSCHLUSS, buch: BUCH, raum, monat: MONAT, erzeugt: new Date().toISOString() };
const b = personenAngleichen(bestandErzeugen(N, monateBis(monatPlus(LAUFEND, 2), M)));
let m = b.mandanten[0];
for (const d of m.dienstarten) { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; d.mindestQual = {}; }
const A = m.personen[0];
const B = m.personen[10]; B.rolle = "leitung"; B.bereich = "ALLE";
const ort = m.standorte[0];

if (ABSCHLUSS !== "keiner") {
  const ma = await imp("server/lib/monatsabschluss.mjs");
  const werA = { personId: A.id, name: "A", rolle: "leitung" };
  const heute = new Date().toISOString().slice(0, 10);
  const ok = (r) => { if ("status" in r) throw new Error(`Vorbereitung: ${r.status} ${r.grund}`); return r.mandant; };
  const stand = () => { const e = m.monatsabschluss[MONAT];
    return { trotzVormonat: true, vormonatKategorie: "sonstiges", vormonatGrund: "Messung: Vormonate offen", monat: MONAT, abdruck: e.abdruck,
      stand: e.stand, revision: e.revision ?? 1, zeilen: ma.datevZeilenAbdruck(ma.exportZeilenFuer(m, MONAT).zeilen) }; };
  if (ABSCHLUSS !== "offen") {
    m = ok(ma.abschliessen(m, { monat: MONAT, trotzPrueffaellen: true }, werA, new Date(), "ma-v1", heute));
    meta.exportRumpf = stand();
  }
  if (ABSCHLUSS === "export" || ABSCHLUSS === "korrektur") m = ok(ma.lohnexportBestaetigen(m, stand(), werA, new Date(), "ma-v2"));
  if (ABSCHLUSS === "korrektur") {
    m = ok(ma.korrekturBeginnen(m, { monat: MONAT, grund: "Messung mit offener Korrektur", anlass: "fehler" }, werA, new Date(), "ma-v3"));
    const k = Object.keys(m.erfassung).find((x) => x.startsWith(`p3|${MONAT}`));
    if (k) m.erfassung[k] = { ...m.erfassung[k], start: "05:00", ende: "17:00" };
  }
  b.mandanten[0] = m;
}
meta.bestandMB = Math.round(Buffer.byteLength(JSON.stringify(b)) / 10485.76) / 100;
await bestandSchreiben(laden(), raum, b, { durch: "Mess" });

const dauer = 6 * 3600 * 1000;
const sitzung = async (p) => ({ person: p.id, token: (await sitzungAnlegen({ bestand: raum, name: `S ${p.id}`, rolle: p.rolle, person: p.id, betrieb: 0,
  mandantId: m.id, einheit: p.rolle === "leitung" ? null : p.bereich }, dauer)).token });
const leitung = await sitzung(A), leitung2 = await sitzung(B);
const mitarbeiter = [];
for (const p of m.personen.filter((x) => x.rolle === "mitarbeiter").slice(0, PARALLEL)) mitarbeiter.push(await sitzung(p));
const feedGeheim = SYNTHETISCH.feedGeheim;
await laden().setJSON(`feed:${createHash("sha256").update(feedGeheim).digest("hex")}`, { bestand: raum, mandantId: m.id, personId: "p3", seit: new Date().toISOString() });
const gelesen = await bestandLesenStreng(laden(), raum);
meta.stand = gelesen.stand;

/* Widerrufbücher: gesiegelt, mit Anker in der Ablage (wie nach einem Betrieb mit vielen Widerrufen). */
if (BUCH > 0) {
  const wb = await imp("server/lib/widerrufbuch.mjs");
  const kw = await imp("server/lib/kontowiderrufbuch.mjs");
  const konten = await imp("server/lib/konten.mjs");
  const hex = (art, i) => createHash("sha256").update(`vm-messung-${art}-${i}`).digest("hex");
  const w = wb.buchNeu();
  const wSchluessel = Array.from({ length: BUCH }, (_, i) => hex("code", i));
  wb.eintragen(w, wSchluessel, "synthetisch");
  await wb.buchSchreiben(zustand, w);
  await laden().setJSON(wb.ANKER_SCHLUESSEL, { id: w.id });
  for (const h of wSchluessel.slice(0, BUCH_ABLAGE)) await konten.kontoSchreiben(laden(), h, wb.gesperrtesKonto({ name: "synthetisch" }));
  const k = kw.kontobuchNeu();
  kw.kontenEintragen(k, Array.from({ length: BUCH }, (_, i) => hex("konto", i)), "synthetisch");
  await kw.kontobuchSchreiben(zustand, k);
  await laden().setJSON(kw.KONTOBUCH_ANKER, { id: k.id });
}

await writeFile(path.join(out, "tokens.json"), JSON.stringify({ meta, raum, ort: { lat: ort.lat, lon: ort.lon }, leitung, leitung2, mitarbeiter, feedGeheim,
  personenZahl: m.personen.length }), { mode: 0o600 });
console.log(JSON.stringify({ saat: out, ...meta, mitarbeiterTokens: mitarbeiter.length }));
