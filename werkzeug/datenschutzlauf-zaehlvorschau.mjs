#!/usr/bin/env node
/* ==========================================================================
   ZÄHLVORSCHAU DATENSCHUTZLAUF (S-8, Betreiberentscheidung Datensicherung 2026-12-03) — nur lesend, nur auf einer Kopie

     node werkzeug/datenschutzlauf-zaehlvorschau.mjs <Sicherung oder Kopie einer Ablage> [--stichtag JJJJ-MM-TT]

   Rechnet mit derselben Logik wie der Datenschutzlauf (aufbewahrung.mjs vorschau, datenschutzlauf.mjs sicherungsPlan,
   loeschregeln.mjs), was der Lauf im Modus „an“ heute löschen würde — getrennt nach Regel und Datenart:
     fällig           nach der Frist fällig
     würde löschen    davon an einer bestätigten Regel
     zurückgehalten   davon an einer vorläufigen Regel (vorläufige Fristen löschen nichts)
   Je Regel: Kennung, Status, Frist, gesetzliche Aufbewahrung, was nach dem Zurückspielen einer Sicherung geschieht.

   Eingabe wie bei erkennung-lohnexport.mjs: eine Sicherung (Ordner mit MANIFEST.json) oder die Kopie einer Ablage — nie
   die Ablage aus CENTRIC_DATEN, nie eine Ablage in Benutzung. Keine Schreibzugriffe, kein Netz; Abdruck der Eingabe vor und
   nach dem Lauf. Ausgabe nur Zahlen: keine Namen, keine Raum- oder Betriebskennungen.

   Ausgang: 0 = gerechnet, 1 = Fehler (Lesefehler, abgelehnte Eingabe, Eingabe verändert).
   ========================================================================== */
import path from "node:path";
import { stat } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bestandLesenStreng } from "../server/lib/bestand.mjs";
import { vorschau, stichtage, aufbewahrungFehler, bestaetigungenFaellig, kalenderTagGueltig } from "../server/lib/aufbewahrung.mjs";
import { sicherungsPlan, sicherungsplanAusUmgebung } from "../server/lib/datenschutzlauf.mjs";
import { kontingent } from "../server/lib/sicherungen.mjs";
import { LOESCHREGELN, regelStatus, loeschtRegel, gesperrteArten } from "../server/lib/loeschregeln.mjs";
import { altlinkBereinigenAb } from "../server/lib/kalender-altlinks.mjs";
import { TESTANSPRUCH_MONATE } from "../server/lib/provisionierung.mjs";
import { abdruck, eingabeBestimmen, ErkennungsFehler, lesendeAblage } from "./erkennung-gestrandete-betriebe.mjs";

export const AUSGANG = { GERECHNET: 0, FEHLER: 1 };
const SPUR_TAGE = 30;
const objekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);
const heuteBerlin = (/** @type {Date} */ d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(d);

/**
 * Zählt auf der Ablage unter `wurzel` (nur lesend).
 * @param {string} wurzel @param {{ heute: string, jetzt: Date, regeln?: Record<string, any>, env?: NodeJS.ProcessEnv | Record<string, string | undefined> }} o
 */
export async function zaehlen(wurzel, { heute, jetzt, regeln = LOESCHREGELN, env = process.env }) {
  const store = lesendeAblage(path.join(wurzel, "centric"));
  const gesperrt = gesperrteArten(regeln, heute);
  const darf = (/** @type {string} */ n) => loeschtRegel(regeln, n, heute);
  /** @type {Record<string, { faellig: number, loeschen: number, teile: Record<string, number> }>} */
  const z = Object.fromEntries(Object.keys(regeln).map((n) => [n, { faellig: 0, loeschen: 0, teile: {} }]));
  const add = (/** @type {string} */ n, /** @type {number} */ f, /** @type {number} */ w, /** @type {Record<string, number>} */ teile = {}) => {
    if (!z[n]) return;
    z[n].faellig += f; z[n].loeschen += w;
    for (const [k, v] of Object.entries(teile)) z[n].teile[k] = (z[n].teile[k] || 0) + v;
  };
  let raeume = 0, betriebe = 0, uebersprungen = 0, bestaetigungen = 0;
  const kerne = (await store.list({ prefix: "kern:" })).blobs.map((/** @type {{key: string}} */ b) => b.key.slice("kern:".length));
  for (const raum of kerne) {
    raeume++;
    let g;
    try { g = await bestandLesenStreng(store, raum); }
    catch { throw new ErkennungsFehler("Lesefehler: Bestand eines Raums nicht lesbar (Kern, Scherbe oder Journal).", AUSGANG.FEHLER); }
    const mandanten = g && objekt(g.bestand) && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
    for (const m of mandanten) {
      if (!objekt(m) || !Array.isArray(m.personen)) continue;
      if (aufbewahrungFehler(m.aufbewahrung)) { uebersprungen++; continue; }
      betriebe++;
      bestaetigungen += bestaetigungenFaellig(m, heute);   // A32: nur gezählt, in keiner Regel und nie gelöscht
      const f = vorschau(m, heute);
      const w = vorschau(m, heute, { gesperrt });
      add("plandaten", f.planSumme + f.aenderungen + (f.planNachtraege || 0), w.planSumme + w.aenderungen + (w.planNachtraege || 0),
        { "Plan-, Zeit- und Stempeldaten": f.planSumme, "Änderungsvermerke": f.aenderungen,
          ...(f.planNachtraege ? { "Nachtragsprotokoll": f.planNachtraege } : {}) });
      add("stammdaten", f.personen.length, w.personen.length);
      add("gruende", f.gruende + f.standort + f.krankmeldungen + f.abgewiesen, w.gruende + w.standort + w.krankmeldungen + w.abgewiesen,
        { "Abwesenheitsgründe": f.gruende, "Standort-Ergebnisse": f.standort, "Krankmeldungsfälle": f.krankmeldungen, "abgewiesene Stempel/Lohnzeilen": f.abgewiesen });
      add("moduldaten", f.moduldaten + f.moduldatenZurueckgehalten, f.moduldaten);
      add("modulprotokoll", f.modulprotokoll + f.modulprotokollZurueckgehalten, f.modulprotokoll);
      add("lohnunterlagen", f.lohnunterlagenZurueckgehalten || 0, 0);
      add("uebergaben", (f.uebergaben || 0) + (f.uebergabenZurueckgehalten || 0), f.uebergaben || 0);
      add("planerRueckgaengig", f.planerRueckgaengig, w.planerRueckgaengig);
    }
    /* Abbilder veröffentlichter Planversionen (wie datenschutzlauf.mjs abbilderRaeumen). */
    let abbilder = 0;
    for (const b of (await store.list({ prefix: `veroeffentlicht:${raum}:` })).blobs) {
      const teile = String(b.key).slice(`veroeffentlicht:${raum}:`.length).split(":");
      if (teile.length !== 3 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(teile[1])) continue;
      const m = mandanten.find((/** @type {any} */ x) => objekt(x) && String(x.id) === teile[0]);
      if (!m) { abbilder++; continue; }
      if (aufbewahrungFehler(m.aufbewahrung)) continue;
      const [j, mo] = teile[1].split("-").map(Number);
      if (new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10) < stichtage(m, heute).plan) abbilder++;
    }
    add("plandaten", abbilder, darf("plandaten") ? abbilder : 0, { "Abbilder veröffentlichter Planversionen": abbilder });
    /* In-App-Sicherungen nach festem Plan; Vorlaufkopien nach ihrer eigenen Regel. */
    const eintraege = [];
    for (const b of (await store.list({ prefix: `sicherung:${raum}:` })).blobs) {
      const meta = await store.getMetadata(b.key).catch(() => null);
      eintraege.push({ key: b.key, marke: b.key.split(":").pop(), meta: (meta && meta.metadata) || {} });
    }
    const planAuswahl = sicherungsplanAusUmgebung(env.CENTRIC_RESTIC_STAFFEL);
    const plan = sicherungsPlan(eintraege, jetzt, planAuswahl.gewahlterPlan);
    const vorlauf = new Set(eintraege.filter((e) => kontingent(e.meta) === "vorlauf").map((e) => e.key));
    const v = plan.weg.filter((k) => vorlauf.has(k)).length;
    const i = plan.weg.length - v;
    add("vorlauf", v, darf("vorlauf") ? v : 0);
    add("inAppSicherungen", i, darf("inAppSicherungen") ? i : 0,
      { "ohne erkennbares Alter (bleiben immer)": plan.ohneAlter.length, "älter als das Höchstalter, als neueste behalten": plan.behaltenTrotzAlter.length });
  }
  const feed = (await store.list({ prefix: "feeddaten:" })).blobs.length;
  add("feeddaten", feed, darf("feeddaten") ? feed : 0);
  /* W87 F16: gesperrte Kalender-Altlinks (nur lesend, wie kalender-altlinks.mjs). */
  let altlinks = 0;
  for (const b of (await store.list({ prefix: "feed:" })).blobs) {
    const eintrag = await store.get(b.key, { type: "json" }).catch(() => null);
    const f = altlinkBereinigenAb(eintrag);
    if (f && heute >= f.ab) altlinks++;
  }
  add("kalenderAltlinks", altlinks, darf("kalenderAltlinks") ? altlinks : 0);
  /* W205 (A-8): Anspruchsvermerke der Testbetriebe (nur lesend, wie provisionierung.mjs testansprueche). */
  const testGrenze = new Date(jetzt.getTime());
  testGrenze.setUTCMonth(testGrenze.getUTCMonth() - TESTANSPRUCH_MONATE);
  let testanspruch = 0;
  for (const b of (await store.list({ prefix: "testanspruch:" })).blobs) {
    const v = await store.get(b.key, { type: "json" }).catch(() => null);
    const t = v && typeof v.zeit === "string" ? Date.parse(v.zeit) : NaN;
    if (Number.isFinite(t) && t < testGrenze.getTime()) testanspruch++;
  }
  add("testanspruch", testanspruch, darf("testanspruch") ? testanspruch : 0);
  /* RECHT-1 R-06: Kürzel `herkunft` in selbststarts (nur lesend, wie spurfrist.mjs herkunftKuerzen — ohne Raumsperre). */
  const herkunftGrenze = jetzt.getTime() - SPUR_TAGE * 86400000;
  const selbststarts = await store.get("selbststarts", { type: "json" }).catch(() => null);
  let selbststartHerkunft = 0;
  if (Array.isArray(selbststarts)) {
    for (const e of selbststarts) {
      if (!objekt(e) || !Object.prototype.hasOwnProperty.call(e, "herkunft")) continue;
      const t = new Date(e.angelegt).getTime();
      if (Number.isFinite(t) && t < herkunftGrenze) selbststartHerkunft++;
    }
  }
  add("selbststartHerkunft", selbststartHerkunft, darf("selbststartHerkunft") ? selbststartHerkunft : 0);
  const grenze = new Date(jetzt.getTime() - SPUR_TAGE * 86400000).toISOString().slice(0, 10);
  const spur = (await lesendeAblage(path.join(wurzel, "centric-spur")).list({})).blobs
    .filter((/** @type {{key: string}} */ b) => b.key.split("/")[0] < grenze).length;
  add("spur", spur, darf("spur") ? spur : 0);
  return { raeume, betriebe, uebersprungen, bestaetigungen, zaehlung: z };
}

/** @param {Awaited<ReturnType<typeof zaehlen>>} erg @param {string} heute @param {Record<string, any>} regeln */
export function alsText(erg, heute, regeln = LOESCHREGELN) {
  const zeilen = [`Zählvorschau Datenschutzlauf (Stichtag ${heute}): ${erg.raeume} Räume, ${erg.betriebe} Betriebe`
    + (erg.uebersprungen ? `, ${erg.uebersprungen} mit ungültigen Fristen übersprungen` : "") + "."];
  for (const [n, r] of Object.entries(regeln)) {
    const c = erg.zaehlung[n];
    zeilen.push("", `${r.regelId} · ${regelStatus(r, heute)} · Frist: ${r.frist}`,
      `  gesetzliche Aufbewahrung: ${r.gesetzlich || "keine besondere"} · nach dem Zurückspielen: ${r.wiederherstellung}`,
      `  ${r.arten.join(", ")}: fällig ${c.faellig} · würde löschen ${c.loeschen} · zurückgehalten ${c.faellig - c.loeschen}`);
    const teile = Object.entries(c.teile).filter(([, v]) => v > 0);
    if (teile.length) zeilen.push(`    davon ${teile.map(([k, v]) => `${k} ${v}`).join(", ")}`);
  }
  if (erg.bestaetigungen) zeilen.push("", `Bestätigungsprotokoll (A32, ohne freigegebene Frist, löscht nichts): ${erg.bestaetigungen === 1 ? "1 Eintrag läge" : `${erg.bestaetigungen} Einträge lägen`} vor dem Plandaten-Stichtag.`);
  zeilen.push("", "Vorläufige Regeln löschen nichts. Vor dem Einschalten (CENTRIC_DATENSCHUTZLAUF=an): Sicherung ziehen und",
    "Restore-Probe (docs/RESTORE-ANLEITUNG.md); erste produktive Löschvorschau mit Empfehlung an den Betreiber.",
    "Nichts gelöscht (nur gezählt, Eingabe unverändert).", "");
  return zeilen.join("\n");
}

/** @param {string[]} argv */
export async function main(argv, { aus = (/** @type {string} */ s) => process.stdout.write(s), fehler = (/** @type {string} */ s) => process.stderr.write(s + "\n"), env = process.env } = {}) {
  try {
    const args = [...argv];
    let stichtag = null;
    const si = args.indexOf("--stichtag");
    if (si >= 0) { stichtag = args[si + 1]; args.splice(si, 2); }
    if (args.length !== 1 || !args[0].trim() || args[0].startsWith("--"))
      throw new ErkennungsFehler("Aufruf: node werkzeug/datenschutzlauf-zaehlvorschau.mjs <Sicherung oder Kopie> [--stichtag JJJJ-MM-TT]", AUSGANG.FEHLER);
    if (stichtag !== null && !kalenderTagGueltig(stichtag))
      throw new ErkennungsFehler("Ungültiger Stichtag (--stichtag): erwartet wird ein gültiger Kalendertag JJJJ-MM-TT (1970–2999).", AUSGANG.FEHLER);
    const istSicherung = await stat(path.join(path.resolve(args[0]), "MANIFEST.json")).then(() => true, () => false);
    let ein;
    try { ein = await eingabeBestimmen(istSicherung ? { sicherung: args[0], env } : { daten: args[0], kopie: true, env }); }
    catch (e) { throw e instanceof ErkennungsFehler ? new ErkennungsFehler(e.message, AUSGANG.FEHLER) : e; }
    const vorher = await abdruck(ein.eingabe);
    const jetzt = stichtag ? new Date(`${stichtag}T12:00:00Z`) : new Date();
    const heute = stichtag || heuteBerlin(jetzt);
    const erg = await zaehlen(ein.wurzel, { heute, jetzt, env });
    if ((await abdruck(ein.eingabe)) !== vorher)
      throw new ErkennungsFehler("Die Eingabe hat sich während des Laufs verändert — Ergebnis verworfen.", AUSGANG.FEHLER);
    aus(alsText(erg, heute));
    return AUSGANG.GERECHNET;
  } catch (e) {
    if (e instanceof ErkennungsFehler) { fehler(`FEHLER: ${e.message}`); return AUSGANG.FEHLER; }
    fehler(`FEHLER: unerwarteter Fehler (${/** @type {any} */ (e)?.name || "Error"}). Nichts geschrieben.`);
    return AUSGANG.FEHLER;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
  && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2));
}
