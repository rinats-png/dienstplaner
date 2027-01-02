#!/usr/bin/env node
/* ==========================================================================
   W182 (F25, docs/acc45/F25-LASTABNAHME.md §4) — EINSPIELWEG FÜR DEN SYNTHETISCHEN BESTAND

     CENTRIC_PFEFFER=<Pfeffer DER WEGWERFINSTANZ> \
     node werkzeug/last/einspielen.mjs --daten=<leerer Ordner> --codes=<datei außerhalb des Repos> \
          [--personen=150] [--monate=36] [--zugaenge=100] [--planraeume=3] [--planer=10]

   Schreibt offline eine Ablage, die die Wegwerfinstanz beim Start als ihr `data/` übernimmt:
   - Raum „wegwerf-gross“: ein Betrieb n × m aus dem Generator von werkzeug/wp48-messung.mjs (bestandErzeugen,
     Gestalt des Demobestands, Personen p1 … ohne Personendaten, p1 ist die Leitung);
   - Raum „wegwerf-b“: ein Nebenbetrieb 25 × 12 (Messung „anderer Betrieb“);
   - Räume „wegwerf-plan-1“ … (W184, L3): weitere kleine Betriebe 25 × 12, damit fünf Betriebe parallel planen;
   - je Raum `planer` Zugangscodes der Planenden (Leitungskonten von p1, eines je planendem Gerät; L3 und L6);
   - im großen Raum eine zweite Leitung p2 (sonst Subplaner) für die Vier-Augen-Freigabe der Korrekturrevision (L2)
     und Zuschläge (Nacht 23–6 Uhr, Feiertag, Sa, So wie werkzeug/wp16c-messung.mjs), damit der Lohnexport Zeilen hat
     und eine Korrektur eine lohnrelevante Differenz ergibt;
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
import { heuteBerlin, monatVor } from "./netz-szenarien.mjs";

const GENERATOR_HEUTE = "2026-11-03";
const ZYKLUS = ["F", "F", "S", "S", "N", "N", "-", "-", "-"];
const DIENSTE = {
  F: { start: "06:00", ende: "14:00" }, S: { start: "13:30", ende: "21:30" }, N: { start: "21:15", ende: "06:15" },
};

/** Ergänzt Ist-/Stempelhistorie nach GENERATOR_HEUTE (wp48-messung.mjs), damit L2 im Vormonat Ist-Zeiten vorfindet. */
function istHistorieNachfuellen(roh, monate, heute) {
  const m0 = roh.mandanten[0];
  const [aj, amo, at] = String(m0.anker || "2024-01-01").split("-").map(Number);
  const ankerTag = Math.floor(Date.UTC(aj, amo - 1, at) / 86400000);
  const abwesenheiten = Array.isArray(m0.abwesenheiten) ? m0.abwesenheiten : [];
  for (const monat of monate) {
    if (monat < GENERATOR_HEUTE.slice(0, 7)) continue;
    const [j, mo] = monat.split("-").map(Number);
    const nTage = new Date(Date.UTC(j, mo, 0)).getUTCDate();
    for (let tagNr = 1; tagNr <= nTage; tagNr += 1) {
      const d = `${monat}-${String(tagNr).padStart(2, "0")}`;
      if (d < GENERATOR_HEUTE || d >= heute) continue;
      const tag = Math.floor(Date.UTC(j, mo - 1, tagNr) / 86400000);
      for (let i = 0; i < m0.personen.length; i += 1) {
        const pid = m0.personen[i].id;
        if (abwesenheiten.some((a) => a && a.personId === pid && a.von <= d && d <= a.bis)) continue;
        const k = `${pid}|${d}`;
        const dienst = Object.hasOwn(m0.abweichungen, k)
          ? m0.abweichungen[k]
          : ZYKLUS[((tag - ankerTag) % ZYKLUS.length + ZYKLUS.length) % ZYKLUS.length];
        if (dienst === "-" || !DIENSTE[dienst] || m0.erfassung[k]) continue;
        const da = DIENSTE[dienst];
        m0.erfassung[k] = { start: da.start, ende: da.ende, bestaetigt: true, grund: "" };
        m0.einstempeln[k] = { start: da.start, startAm: `${d}T05:00:00.000Z`, ortStart: "innerhalb", innerhalbStart: true,
          geprueftStart: true, abstandStart: 42, ende: da.ende, endeAm: `${d}T13:00:00.000Z`, ortEnde: "innerhalb",
          innerhalbEnde: true, geprueftEnde: true, abstandEnde: 37, markierungen: [] };
      }
    }
  }
  return roh;
}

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
 * @param {{daten: string, codes: string, personen?: number, monate?: number, zugaenge?: number, planraeume?: number, planer?: number,
 *   env?: NodeJS.ProcessEnv}} o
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
  const planraeume = o.planraeume ?? 3, planer = o.planer ?? 10;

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

  const heute = heuteBerlin();
  const vormonat = monatVor(1);
  const LAUFEND = vormonat < "2026-11" ? "2026-11" : vormonat;   // mindestens bis GENERATOR_HEUTE, sonst Berliner Vormonat für L2
  const ohneMindest = (b) => { for (const d of b.mandanten[0].dienstarten) { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; d.mindestQual = {}; } return b; };
  const codes = { hinweis: "Synthetische Zugangscodes NUR für die Wegwerfinstanz. Nicht ins Repository, mit der Instanz löschen.",
    gross: RAUM_GROSS, raeume: {} };
  const bericht = { raeume: {} };
  const logAlt = console.log, warnAlt = console.warn;
  console.log = () => {}; console.warn = () => {};
  try {
    const liste = [[RAUM_GROSS, personen, monate, zugaenge], [RAUM_B, 25, 12, Math.min(zugaenge, 20)]];
    for (let i = 1; i <= planraeume; i++) liste.push([`wegwerf-plan-${i}`, 25, 12, Math.min(zugaenge, 5)]);
    for (const [raum, n, m, z] of liste) {
      const monateListe = monateBis(LAUFEND, m);
      const roh = ohneMindest(istHistorieNachfuellen(bestandErzeugen(n, monateListe), monateListe, heute));
      if (raum === RAUM_GROSS) {
        const m0 = roh.mandanten[0];
        if (m0.personen[1]) m0.personen[1].rolle = "leitung";   // p2: zweite Leitung (L2)
        m0.einstellungen = { ...m0.einstellungen, nachtVon: "23:00", nachtBis: "06:00" };
        m0.zuschlaege = [{ id: "z-n", art: "nacht", name: "Nacht", prozent: 25, aktiv: true }, { id: "z-f", art: "feiertag", name: "Feiertag", prozent: 100, aktiv: true },
          { id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }, { id: "z-so", art: "sonntag", name: "Sonntag", prozent: 50, aktiv: true }];
      }
      const b = personenAngleichen(roh);
      await bestandSchreiben(store, raum, b, { durch: "Lastabnahme (synthetisch)" });
      const mandant = b.mandanten[0];
      const konto = (rolle, person) => ({ name: `Last ${person}`, bestand: raum, rolle, person, betrieb: 0,
        mandantId: mandant.id, angelegt: new Date().toISOString() });
      const eintrag = { leitung: [], mitarbeiter: [], planer: [] };
      for (const p of mandant.personen.filter((x) => x.rolle === "leitung").slice(0, 2)) {
        const lc = zufallsCode();
        await kontoSchreiben(store, ablageSchluessel(lc), konto("leitung", p.id));
        eintrag.leitung.push(lc);
      }
      for (let k = 0; k < planer; k++) {
        const pc = zufallsCode();
        await kontoSchreiben(store, ablageSchluessel(pc), konto("leitung", "p1"));
        eintrag.planer.push(pc);
      }
      for (const p of mandant.personen.filter((x) => x.rolle === "mitarbeiter").slice(0, z)) {
        const c = zufallsCode();
        await kontoSchreiben(store, ablageSchluessel(c), konto("mitarbeiter", p.id));
        eintrag.mitarbeiter.push(c);
      }
      codes.raeume[raum] = eintrag;
      bericht.raeume[raum] = { personen: n, monate: m, zugaenge: eintrag.mitarbeiter.length + eintrag.leitung.length + eintrag.planer.length,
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
    monate: Number(arg("monate", 36)), zugaenge: Number(arg("zugaenge", 100)),
    planraeume: Number(arg("planraeume", 3)), planer: Number(arg("planer", 10)) })
    .then((b) => { process.stdout.write(`${JSON.stringify(b, null, 1)}\n`); process.exit(0); })
    .catch((e) => { console.error(String(e && e.message || e)); process.exit(2); });
}
