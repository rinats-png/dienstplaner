/* P18-13: synthetischer Seed der isolierten Testumgebung des Entwurfsmodells (e2e/entwurf-testumgebung.mjs). Nur erfundene Daten.
   - entwurfBestand(): rein, ohne Ablage (geprüft in pruefungen/e2e-entwurf-testumgebung.test.js) — der Betrieb des Ablaufs, für das
     Entwurfsmodell markiert (einstellungen.entwurfsmodell.aktiv, wie nach der Aktivierung A-4), mit veröffentlichter Version 1 des
     Abnahmemonats (e2e/zeitbasis.mjs, 2026-11). Zwei Beschäftigte im Frühdienst an zwei Tagen nach dem Abnahmetag; Planung, Leitung
     und Schichtverantwortung als Personen mit eigenem Zugang, dazu der Betriebsrat (W25). Kein Entwurf: den legt die Planung im Test
     über die Oberfläche an. Dazu ein zweiter, ebenfalls markierter Betrieb (Index 1, eigene Personen und Planung), der getrennt bleibt.
   - Als Kindprozess (`node e2e/entwurf-seed.mjs <codedatei> <raum> …`, nur aus e2e/entwurf-testumgebung.mjs, VOR dem Serverstart):
     schreibt die Markerdatei, je Raum den Bestand und je Rolle einen Zugang direkt in die Wegwerf-Ablage (CENTRIC_DATEN). Die Codes
     gehen nur in die Codedatei (Wegwerfordner des Elternprozesses) und werden nie ausgegeben. */
import { randomBytes } from "node:crypto";
import { writeFileSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { seedZielPruefen, MARKER_DATEI, MARKER_INHALT } from "./entwurf-freigabe.mjs";

/** Abnahmemonat (e2e/zeitbasis.mjs ABNAHME_ZEITPUNKT 2026-11-14). */
export const ENTWURF_YM = "2026-11";
/** Tag des ersten Entwurfs (vor der Freigabe) und Tag der Änderung nach der Freigabe; beide nach dem Abnahmetag. */
export const TAG_ENTWURF = "2026-11-20";
export const TAG_DANACH = "2026-11-21";
const AM = "2026-11-01T08:00:00.000Z";

/** Zugänge je Raum: Schlüssel → [Person, Rolle]. */
export const ENTWURF_ZUGAENGE = Object.freeze({ leitung: ["l1", "leitung"], planer: ["pl1", "planer"], subplaner: ["s1", "subplaner"],
  mitarbeiter: ["a1", "mitarbeiter"], betriebsrat: ["br1", "betriebsrat"] });
/** Zweiter Betrieb im selben Raum (Index 1, W25): bleibt vom Entwurf des ersten getrennt. Zugang der Planung dort. */
export const ZWEITER_BETRIEB = "m-entwurf-2";
export const ZWEITER_ZUGAENGE = Object.freeze({ planerZwei: ["pl2", "planer"] });
/** Die Beschäftigte, deren Plan sich ändert, und eine zweite ohne Änderung. Erfundene Namen. */
export const BESCHAEFTIGTE = Object.freeze([{ id: "a1", vorname: "Testkraft", nachname: "Ahorn" }, { id: "a2", vorname: "Testkraft", nachname: "Birke" }]);

/**
 * Der Betrieb eines Raums: Vorlage leerer Betriebe (Branche Pflege, Schichtfolge ganz frei), dazu die Personen, die Frühdienste,
 * die Marke des Entwurfsmodells und die veröffentlichte Version 1 des Monats.
 * @param {{ baueLeerenBetrieb: (o: any) => any, planInhaltHash: Function, aufgeloesterMonat: Function, dienstzeitenFuerVersion: Function }} k
 */
export function entwurfBetrieb(k) {
  const g = k.baueLeerenBetrieb({ name: "Testhaus Ahornweg", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: "e2e" });
  const m = g.mandanten[0];
  m.id = "m-entwurf";
  m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  m.personen = [
    ...BESCHAEFTIGTE.map((p) => ({ ...p, rolle: "mitarbeiter", eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }],
      wochenstunden: 40, status: "aktiv", qualifikationen: [] })),
    ...Object.values(ENTWURF_ZUGAENGE).filter(([pid]) => !BESCHAEFTIGTE.some((b) => b.id === pid)).map(([pid, rolle]) => ({ id: pid,
      vorname: "Stab", nachname: `Ahornstab-${pid}`, rolle, status: "aktiv", wochenstunden: 40, eintritt: "2020-01-01",
      bereich: rolle === "subplaner" ? e1 : "ALLE", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], qualifikationen: [] })),
  ];
  /* Keine erledigte Tour vorbelegt (W25): Das Schließen der Tour schreibt einen PUT, der sich mit dem ersten Serverweg des Tests
     kreuzt — genau der Fall von Befund P18-13 F-1 (docs/acc45/P18-SCHNITT.md); der Entwurfsweg schließt die eigene
     Speicherwarteschlange vorher ab (src/lib/entwurfsweg.js). */
  m.abweichungen = Object.fromEntries(BESCHAEFTIGTE.flatMap((p) => [TAG_ENTWURF, TAG_DANACH].map((t) => [`${p.id}|${t}`, "F"])));
  m.einstellungen = { ...m.einstellungen, entwurfsmodell: { aktiv: true, am: "2026-10-01T08:00:00.000Z", von: "l1" } };
  const inhalt = k.planInhaltHash(k.aufgeloesterMonat(m, ENTWURF_YM));
  m.veroeffentlichung = { [ENTWURF_YM]: { version: 1, inhalt, am: AM, von: "pl1", rolle: "planer", art: "veroeffentlichung",
    dienstzeiten: k.dienstzeitenFuerVersion(m, null), verlauf: [{ version: 1, art: "veroeffentlichung", am: AM, von: "pl1", inhalt, geaendert: 0 }] } };
  m.freigaben = { [ENTWURF_YM]: { stand: 1, zeit: AM, durch: null } };
  m.entwuerfe = {};
  m.entwurfAbweichungen = {};
  return { g, m };
}

/**
 * Der zweite Betrieb (W25): ebenfalls markiert, eigene veröffentlichte Version 1, eigene Personen (andere Kennungen), kein Entwurf.
 * @param {{ baueLeerenBetrieb: (o: any) => any, planInhaltHash: Function, aufgeloesterMonat: Function, dienstzeitenFuerVersion: Function }} k
 */
export function zweiterBetrieb(k) {
  const m = k.baueLeerenBetrieb({ name: "Testhaus Birkenweg", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: "e2e" }).mandanten[0];
  m.id = ZWEITER_BETRIEB;
  m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  const stamm = { status: "aktiv", wochenstunden: 40, eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], qualifikationen: [] };
  m.personen = [{ id: "b1", vorname: "Testkraft", nachname: "Buche", rolle: "mitarbeiter", ...stamm },
    { id: "pl2", vorname: "Stab", nachname: "Birkenstab-pl2", rolle: "planer", bereich: "ALLE", ...stamm }];
  m.abweichungen = { [`b1|${TAG_ENTWURF}`]: "F" };
  m.einstellungen = { ...m.einstellungen, entwurfsmodell: { aktiv: true, am: "2026-10-01T08:00:00.000Z", von: "pl2" } };
  const inhalt = k.planInhaltHash(k.aufgeloesterMonat(m, ENTWURF_YM));
  m.veroeffentlichung = { [ENTWURF_YM]: { version: 1, inhalt, am: AM, von: "pl2", rolle: "planer", art: "veroeffentlichung",
    dienstzeiten: k.dienstzeitenFuerVersion(m, null), verlauf: [{ version: 1, art: "veroeffentlichung", am: AM, von: "pl2", inhalt, geaendert: 0 }] } };
  m.freigaben = { [ENTWURF_YM]: { stand: 1, zeit: AM, durch: null } };
  m.entwuerfe = {};
  m.entwurfAbweichungen = {};
  return m;
}

/** Der ganze Raum: der Betrieb des Ablaufs (Index 0) und der zweite Betrieb (Index 1). */
export function entwurfBestand(k) {
  const { g, m } = entwurfBetrieb(k);
  g.mandanten = [m, zweiterBetrieb(k)];
  g.version = 9;
  return g;
}

/** Zugangscode in der Form der Zugänge (daten.mjs): drei Blöcke aus dem Alphabet ohne verwechselbare Zeichen. */
export function entwurfCode() {
  const alphabet = "ACDEFGHJKLMNPQRTUVWXY34679";
  const block = () => Array.from(randomBytes(4)).map((b) => alphabet[b % alphabet.length]).join("");
  return `${block()}-${block()}-${block()}`;
}

/* ------------------------------ Kindprozess ------------------------------ */
/** @param {string[]} raeume */
async function seedSchreiben(raeume) {
  const ziel = seedZielPruefen(process.env, { tmpdir, realpath: (p) => realpathSync(p), liste: (p) => readdirSync(p) });
  if (!ziel.ok) throw new Error(`Seed nur in einen frischen Wegwerf-Datenordner des Seeds (${ziel.grund}).`);
  /* Zuerst die Markerdatei: Ohne sie startet der Test-Einstieg nicht (e2e/entwurf-testfreigabe.mjs). */
  writeFileSync(path.join(ziel.echt, MARKER_DATEI), JSON.stringify(MARKER_INHALT));
  const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
  const E = await import("../server/lib/entwurfsmodell.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const G = await import("../server/lib/gestalt.mjs");
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });
  /** @type {Record<string, Record<string, string>>} */
  const codes = {};
  for (const raum of raeume) {
    if (!/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raum)) throw new Error("Kein gültiger Raumname.");
    const g = G.personenAngleichen(entwurfBestand({ baueLeerenBetrieb, planInhaltHash: E.planInhaltHash, aufgeloesterMonat: E.aufgeloesterMonat,
      dienstzeitenFuerVersion: E.dienstzeitenFuerVersion }));
    for (const m of g.mandanten) {
      const fehler = E.pruefeEntwurfsmodell(m);
      if (fehler) throw new Error(`Seed des Entwurfsmodells ungültig: ${String(fehler).slice(0, 120)}`);
    }
    await B.bestandSchreiben(store, raum, g, { durch: "E2E-Seed Entwurfsmodell (synthetisch)" });
    codes[raum] = {};
    for (const [k, [person, rolle]] of Object.entries(ENTWURF_ZUGAENGE)) {
      const code = entwurfCode();
      await kontoSchreiben(store, ablageSchluessel(code), { name: `E2E Entwurf ${k}`, bestand: raum, rolle, person, betrieb: 0, mandantId: g.mandanten[0].id,
        demo: false, gruppe: null, hinweis: null, angelegt: AM });
      codes[raum][k] = code;
    }
    for (const [k, [person, rolle]] of Object.entries(ZWEITER_ZUGAENGE)) {
      const code = entwurfCode();
      await kontoSchreiben(store, ablageSchluessel(code), { name: `E2E Entwurf ${k}`, bestand: raum, rolle, person, betrieb: 1, mandantId: g.mandanten[1].id,
        demo: false, gruppe: null, hinweis: null, angelegt: AM });
      codes[raum][k] = code;
    }
  }
  return codes;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [codedatei, ...raeume] = process.argv.slice(2);
  seedSchreiben(raeume).then((codes) => { writeFileSync(codedatei, JSON.stringify(codes), { mode: 0o600 }); }, (x) => {
    process.stderr.write(`E2E-Seed Entwurfsmodell gescheitert: ${String(x && x.message ? x.message : x).split("\n")[0].slice(0, 200)}\n`);
    process.exitCode = 1;
  });
}
