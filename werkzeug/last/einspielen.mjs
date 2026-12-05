#!/usr/bin/env node
/* ==========================================================================
   W182 (F25, docs/acc45/F25-LASTABNAHME.md §4) — EINSPIELWEG FÜR DEN SYNTHETISCHEN BESTAND

     CENTRIC_PFEFFER=<Pfeffer DER WEGWERFINSTANZ> \
     node werkzeug/last/einspielen.mjs --daten=<leerer Ordner> --codes=<datei außerhalb des Repos> \
          [--personen=150] [--monate=36] [--zugaenge=100]

   Schreibt offline eine Ablage, die die Wegwerfinstanz beim Start als ihr `data/` übernimmt:
   - Raum „wegwerf-gross“: ein Betrieb n × m aus dem Generator von werkzeug/wp48-messung.mjs (bestandErzeugen,
     Gestalt des Demobestands, Personen p1 … ohne Personendaten, p1 ist die Leitung);
   - Raum „wegwerf-b“: ein Nebenbetrieb 25 × 12 (Messung „anderer Betrieb“);
   - Zugangscodes: je Raum ein personengebundener Leitungscode (p1) und bis zu `--zugaenge` Codes von Beschäftigten,
     zufällig erzeugt, in der Ablage nur als gepfefferter Schlüssel (server/lib/codes.mjs, ablageSchluessel).
   Geschrieben wird mit dem echten Schreibweg (server/lib/bestand.mjs, bestandSchreiben) — Kern, Scherben, Vermerke,
   Zeiger wie in der Produktion.

   Der Pfeffer kommt nur aus der Umgebung und wird nirgends ausgegeben. Er muss der Pfeffer der Instanz sein,
   sonst findet sie die Codes nicht. Nie der Pfeffer der Produktion: Die Wegwerfinstanz hat eigene Geheimnisse.
   Die Codes (synthetisch, nur für diese Instanz) stehen in --codes, Rechte 0600. Die Datei darf nicht im Repository
   liegen (Abbruch) und wird mit der Instanz gelöscht.

   Danach (auf der Wegwerf-VM, nicht hier): den Ordner als data/ der Instanz einsetzen, Eigentümer 1000:1000,
   Container starten. `zustand/` bleibt leer — die Instanz legt Epoche und Bücher selbst an.
   ========================================================================== */
import { mkdirSync, readdirSync, writeFileSync, chmodSync, realpathSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const RAUM_GROSS = "wegwerf-gross";
export const RAUM_B = "wegwerf-b";
export const PFEFFER_MIN = 32;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Ein zufälliger Code der Form LAST-XXXX-XXXX-XXXX (60 Bit). */
export function zufallsCode() {
  const b = randomBytes(12);
  const z = Array.from(b, (x) => ALPHABET[x & 31]).join("");
  return `LAST-${z.slice(0, 4)}-${z.slice(4, 8)}-${z.slice(8, 12)}`;
}

/** Liegt `datei` innerhalb des Repositorys? (auch über Symlinks des Elternordners) */
export function imRepo(datei, wurzel = WURZEL) {
  const voll = path.resolve(datei);
  let eltern = path.dirname(voll);
  while (!existsSync(eltern) && eltern !== path.dirname(eltern)) eltern = path.dirname(eltern);
  const echt = path.join(realpathSync(eltern), path.relative(eltern, voll));
  const w = realpathSync(wurzel);
  const rel = path.relative(w, echt);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * @param {{daten: string, codes: string, personen?: number, monate?: number, zugaenge?: number, env?: NodeJS.ProcessEnv}} o
 * @returns {Promise<{raeume: Record<string, {personen: number, monate: number, zugaenge: number, mb: number}>}>}
 */
export async function einspielen(o) {
  const env = o.env || process.env;
  const pfeffer = env.CENTRIC_PFEFFER || "";
  if (pfeffer.length < PFEFFER_MIN) throw new Error(`CENTRIC_PFEFFER fehlt oder ist kürzer als ${PFEFFER_MIN} Zeichen (Pfeffer der Wegwerfinstanz)`);
  if (!o.daten || !o.codes) throw new Error("--daten und --codes sind Pflicht");
  if (imRepo(o.daten) || imRepo(o.codes)) throw new Error("--daten und --codes müssen außerhalb des Repositorys liegen");
  mkdirSync(o.daten, { recursive: true });
  if (readdirSync(o.daten).length) throw new Error(`Ordner nicht leer: ${o.daten}`);
  if (existsSync(o.codes)) throw new Error(`Codedatei gibt es schon: ${o.codes}`);
  const personen = o.personen || 150, monate = o.monate || 36, zugaenge = o.zugaenge || 100;

  process.env.CENTRIC_DATEN = path.resolve(o.daten);
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = pfeffer;
  const { bestandErzeugen, monateBis } = await import("../wp48-messung.mjs");
  const { bestandSchreiben } = await import("../../server/lib/bestand.mjs");
  const { personenAngleichen } = await import("../../server/lib/gestalt.mjs");
  const { getStore } = await import("../../server/lib/ablage.mjs");
  const { kontoSchreiben } = await import("../../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../../server/lib/codes.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });

  const LAUFEND = "2026-11";   // Ende der Historie wie im Generator (HEUTE 2026-11-03)
  const ohneMindest = (b) => { for (const d of b.mandanten[0].dienstarten) { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; d.mindestQual = {}; } return b; };
  const codes = { hinweis: "Synthetische Zugangscodes NUR für die Wegwerfinstanz. Nicht ins Repository, mit der Instanz löschen.",
    gross: RAUM_GROSS, raeume: {} };
  const bericht = { raeume: {} };
  const logAlt = console.log, warnAlt = console.warn;
  console.log = () => {}; console.warn = () => {};
  try {
    for (const [raum, n, m, z] of [[RAUM_GROSS, personen, monate, zugaenge], [RAUM_B, 25, 12, Math.min(zugaenge, 20)]]) {
      const b = personenAngleichen(ohneMindest(bestandErzeugen(n, monateBis(LAUFEND, m))));
      await bestandSchreiben(store, raum, b, { durch: "Lastabnahme (synthetisch)" });
      const mandant = b.mandanten[0];
      const konto = (rolle, person) => ({ name: `Last ${person}`, bestand: raum, rolle, person, betrieb: 0,
        mandantId: mandant.id, angelegt: new Date().toISOString() });
      const eintrag = { leitung: [], mitarbeiter: [] };
      const lc = zufallsCode();
      await kontoSchreiben(store, ablageSchluessel(lc), konto("leitung", "p1"));
      eintrag.leitung.push(lc);
      for (const p of mandant.personen.filter((x) => x.rolle === "mitarbeiter").slice(0, z)) {
        const c = zufallsCode();
        await kontoSchreiben(store, ablageSchluessel(c), konto("mitarbeiter", p.id));
        eintrag.mitarbeiter.push(c);
      }
      codes.raeume[raum] = eintrag;
      bericht.raeume[raum] = { personen: n, monate: m, zugaenge: eintrag.mitarbeiter.length + 1,
        mb: Math.round(Buffer.byteLength(JSON.stringify(b)) / 10485.76) / 100 };
    }
  } finally { console.log = logAlt; console.warn = warnAlt; }
  writeFileSync(o.codes, `${JSON.stringify(codes, null, 1)}\n`, { mode: 0o600, flag: "wx" });
  chmodSync(o.codes, 0o600);
  return bericht;
}

const arg = (n, v) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : v; };
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  einspielen({ daten: arg("daten", ""), codes: arg("codes", ""), personen: Number(arg("personen", 150)),
    monate: Number(arg("monate", 36)), zugaenge: Number(arg("zugaenge", 100)) })
    .then((b) => { process.stdout.write(`${JSON.stringify(b, null, 1)}\n`); process.exit(0); })
    .catch((e) => { console.error(String(e && e.message || e)); process.exit(2); });
}
