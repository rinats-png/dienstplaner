/* E1 (WP-19, Browser-E2E der Branchenmodule): synthetischer Seed der isolierten Testumgebung der Module (e2e/module-testumgebung.mjs).
   Nur erfundene Daten. Zwei Teile:
   - moduleBestand(): rein, ohne Ablage (geprüft in pruefungen/e2e-module-testumgebung.test.js) — ein Betrieb je Raum mit allen vier
     Branchenpaketen gebucht (stellvertretend für die Buchung durch den Betreiber; im echten Betrieb geht sie nur bei Paketzustand 5 oder
     mit Pilot, server/lib/paketstand.mjs paketeNachServerregel), vier planbaren Personen und drei im Frühdienst am Abnahmetag
     (e2e/zeitbasis.mjs, 2026-11-14), damit die Moduloberflächen am Tag Personen im Dienst haben. KEIN Modul ist im Betrieb eingeschaltet:
     Das tut die Leitung im Test über die Oberfläche.
   - Als Kindprozess (`node e2e/module-seed.mjs <codedatei> <raum> …`, nur aus e2e/module-testumgebung.mjs, VOR dem Serverstart): schreibt
     die Markerdatei, je Raum den Bestand und je Rolle einen Zugang direkt in die Wegwerf-Ablage (CENTRIC_DATEN). Die Codes gehen nur in die
     Codedatei (Wegwerfordner des Elternprozesses) und werden nie ausgegeben. */
import { randomBytes } from "node:crypto";
import { writeFileSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { seedZielPruefen, MARKER_DATEI, MARKER_INHALT } from "./module-freigabe.mjs";

/** Abnahmetag der Suite (e2e/zeitbasis.mjs ABNAHME_ZEITPUNKT). */
export const MODULE_TAG = "2026-11-14";
const AM = "2026-11-14T08:00:00.000Z";
/** Alle vier Branchenpakete (server/lib/paketstand.mjs PAKET_MERKMALE). */
export const MODULE_PAKETE = Object.freeze(["sicherheit", "pflege", "klinik", "industrie"]);

/** Zugänge je Raum: Schlüssel → [Person, Rolle]. */
export const MODULE_ZUGAENGE = Object.freeze({ leitung: ["l1", "leitung"], planer: ["pl1", "planer"], betriebsrat: ["b1", "betriebsrat"] });

/** Zusätzliche Zugänge nur in den Räumen der Abnahme WP-19.13 (Präfix ABNAHME_PRAEFIX): eine Beschäftigte (vorhandene Person p1, keine neue Person). */
export const MODULE_ZUGAENGE_ABNAHME = Object.freeze({ mitarbeiter: ["p1", "mitarbeiter"] });
export const ABNAHME_PRAEFIX = "e2e-module-abnahme-";

/** Räume der Abnahme Pflege (WP-19.13, WP-19.4/19.5): Präfix, ein weiterer Zugang (Schichtverantwortung der Einheit e1) und Ergänzungen am Betrieb. */
export const ABNAHME_PFLEGE_PRAEFIX = "e2e-module-abnahme-pflege-";
export const MODULE_ZUGAENGE_PFLEGE = Object.freeze({ schichtverantwortung: ["sv1", "subplaner"] });
/** Qualifikationen der Pflege-Abnahme (erfundene Kennungen). */
export const PFLEGE_QUALIFIKATIONEN = Object.freeze([{ id: "pfk", name: "Pflegefachkraft", fachkraft: true }, { id: "pa", name: "Pflegeassistenz", fachkraft: false },
  { id: "bk", name: "Betreuungskraft § 43b", fachkraft: false }]);

/** Räume der Abnahme Geteilter Dienst (WP-19.7, Stempelpfade): Präfix (enthält ABNAHME_PRAEFIX, also auch die Beschäftigte p1), eine zweite Beschäftigte (p2). */
export const ABNAHME_GETEILT_PRAEFIX = "e2e-module-abnahme-geteilt-";
export const MODULE_ZUGAENGE_GETEILT = Object.freeze({ mitarbeiter2: ["p2", "mitarbeiter"] });

/** Erfundene Namen. */
const NAMEN = ["Lerche", "Ahorn", "Mohn", "Weide"];
export const MODULE_PERSONEN = Object.freeze(NAMEN.map((n, i) => ({ id: `p${i + 1}`, name: `Testwache ${n}` })));
/** Im Frühdienst am Abnahmetag (Abweichung „F“). */
export const IM_DIENST = Object.freeze(["p1", "p2", "p3"]);

/**
 * Der Betrieb eines Raums (Vorlage leerer Betriebe, Branche Sicherheit).
 * @param {(o: any) => any} baueLeerenBetrieb @param {string} id
 */
export function moduleBetrieb(baueLeerenBetrieb, id) {
  const g = baueLeerenBetrieb({ name: "Testobjektschutz Lerchenweg", branche: "sicherheit", email: "e2e@example.invalid", land: "HE", raum: "e2e" });
  const m = g.mandanten[0];
  m.id = id;
  m.status = "aktiv";
  m.pakete = [...MODULE_PAKETE];
  const e1 = m.einheiten[0].id;
  m.personen = [
    ...MODULE_PERSONEN.map((p) => ({ id: p.id, vorname: "Testwache", nachname: p.name.slice("Testwache ".length), eintritt: "2020-01-01",
      zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] })),
    ...Object.values(MODULE_ZUGAENGE).map(([pid, rolle]) => ({ id: pid, vorname: "Stab", nachname: `Lerchenstab-${pid}`, rolle, status: "aktiv",
      wochenstunden: 40, bereich: "ALLE", qualifikationen: [] })),
  ];
  m.abweichungen = Object.fromEntries(IM_DIENST.map((pid) => [`${pid}|${MODULE_TAG}`, "F"]));
  return m;
}

/**
 * Ergänzung für die Räume der Abnahme Pflege (rein): Qualifikationen, vier Personen im Frühdienst (zwei Fachkräfte, eine Assistenz, eine Betreuungskraft)
 * und eine Schichtverantwortung der Einheit e1 (Person sv1, Bereich e1, keine Schicht).
 * @param {any} m der Betrieb aus moduleBetrieb
 */
export function pflegeAbnahmeErgaenzen(m) {
  const e1 = m.einheiten[0].id;
  m.qualifikationen = PFLEGE_QUALIFIKATIONEN.map((q) => ({ ...q }));
  const quals = { p1: ["pfk"], p2: ["pfk"], p3: ["pa"], p4: ["bk"] };
  m.personen = m.personen.map((p) => (quals[p.id] ? { ...p, qualifikationen: quals[p.id] } : p));
  m.abweichungen = { ...m.abweichungen, [`p4|${MODULE_TAG}`]: "F" };
  m.personen.push({ id: "sv1", vorname: "Stab", nachname: "Lerchenstab-sv1", rolle: "subplaner", status: "aktiv", wochenstunden: 40, bereich: e1, qualifikationen: [],
    zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }] });
  return m;
}

/**
 * Ergänzung für die Räume der Abnahme Geteilter Dienst (rein): am Abnahmetag (Berliner Zeit, Winterzeit) drei Beschäftigte im geteilten Dienst
 * „GD“ (06:00–09:00 und 15:00–19:00) mit dem ersten Stempelpaar 06:00–09:00 und bestätigter Ist-Zeit —
 *   p1 (Lerche): zweites Paar begonnen (09:30), im Browser auszustempeln;
 *   p2 (Ahorn):  nur das erste Paar, im Browser für den zweiten Abschnitt einzustempeln;
 *   p3 (Mohn):   zweites Paar 09:30–09:45 mit Kennzeichen, die Ist-Zeit steht zur Prüfung (GETEILT_PRUEFEN) — die Leitung korrigiert im Browser;
 * dazu die Dienstart „Tagdienst“ (07:00–11:00, ohne zweiten Abschnitt) zum Anlegen des zweiten Abschnitts. Das Modul bleibt aus: die Leitung schaltet es ein.
 * @param {any} m der Betrieb aus moduleBetrieb
 * @param {(erf: any, alt: any, a2: any) => any} erfassungZweiterAbschnitt aus server/lib/modul-stempelabschnitt.mjs
 */
export function geteiltAbnahmeErgaenzen(m, erfassungZweiterAbschnitt) {
  const dienst = (id, name, start, ende, extra = {}) => ({ id, name, kurz: id, start, ende, pause: 0, farbe: "#3C7C8C", ort: "", faktor: 1, posten: false, quelle: null,
    ruhezeitNeutral: false, rufbereitschaft: false, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {}, ...extra });
  m.dienstarten = [...m.dienstarten, dienst("GD", "Geteilter Dienst", "06:00", "09:00", { zweiterAbschnitt: { start: "15:00", ende: "19:00" } }),
    dienst("TD", "Tagdienst", "07:00", "11:00")];
  const tag = MODULE_TAG;
  const zeit = (uhr) => `${tag}T${String(Number(uhr.slice(0, 2)) - 1).padStart(2, "0")}${uhr.slice(2)}:00.000Z`;     // Winterzeit: UTC = Berlin − 1 h
  const erstes = (n) => ({ start: "06:00", startAm: zeit("06:00"), ende: "09:00", endeAm: zeit("09:00"),
    ereignisStart: `00000000-0000-4000-8000-0000000019${n}1`, ereignisEnde: `00000000-0000-4000-8000-0000000019${n}2` });
  const ist = { start: "06:00", ende: "09:00", bestaetigt: true, grund: "" };
  const einstempeln = { [`p1|${tag}`]: { ...erstes(1), abschnitt2: { start: "09:30", startAm: zeit("09:30"), ereignisStart: "00000000-0000-4000-8000-000000001913" } },
    [`p2|${tag}`]: erstes(2) };
  const erfassung = { [`p1|${tag}`]: { ...ist }, [`p2|${tag}`]: { ...ist } };
  const a2 = { start: "09:30", startAm: zeit("09:30"), ende: "09:45", endeAm: zeit("09:45"), markierungen: ["GERAETEZEIT_ABWEICHEND"],
    ereignisStart: "00000000-0000-4000-8000-000000001933", ereignisEnde: "00000000-0000-4000-8000-000000001934" };
  einstempeln[`p3|${tag}`] = { ...erstes(3), abschnitt2: a2 };
  erfassung[`p3|${tag}`] = erfassungZweiterAbschnitt({ ...ist }, einstempeln[`p3|${tag}`], a2);
  m.abweichungen = { ...m.abweichungen, [`p1|${tag}`]: "GD", [`p2|${tag}`]: "GD", [`p3|${tag}`]: "GD" };
  m.einstempeln = einstempeln;
  m.erfassung = erfassung;
  return m;
}

/** Räume der Abnahme Rotation (WP-19.9): Präfix und eine zweite Einheit als Ziel von Einsatz und Wechsel. */
export const ABNAHME_ROTATION_PRAEFIX = "e2e-module-abnahme-rotation-";
export const ROTATION_ZIEL = Object.freeze({ id: "e2", name: "Testobjekt Süd" });
/** Ergänzung für die Räume der Abnahme Rotation (rein). Keine Rotation vorbelegt: die Leitung trägt sie im Browser ein. @param {any} m */
export function rotationAbnahmeErgaenzen(m) {
  m.einheiten = [...m.einheiten, { ...m.einheiten[0], ...ROTATION_ZIEL }];
  return m;
}

/** Räume der Prüfung „eigener Bereich“ (BP-B1, e2e/bp1-eigener-bereich.spec.mjs): Raumname „abnahme-pflege-bereich“, also auch Räume der Abnahme Pflege. */
export const EIGENER_BEREICH_PRAEFIX = "e2e-module-abnahme-pflege-bereich-";

/**
 * Ergänzung für die Räume „eigener Bereich“ (rein): die Beschäftigte (Person p1) trägt wie jede echte Beschäftigte die Rolle „mitarbeiter“ und ihre Einheit,
 * damit sie die Telefonansicht („Mein Plan“) bekommt — die Vorgabe der Beschäftigten im Schichtdienst. Die Räume der Abnahme Pflege bleiben unverändert.
 * @param {any} m der Betrieb aus moduleBetrieb
 */
export function eigenerBereichErgaenzen(m) {
  const e1 = m.einheiten[0].id;
  m.personen = m.personen.map((p) => (p.id === "p1" ? { ...p, rolle: "mitarbeiter", bereich: e1 } : p));
  return m;
}

/** Der ganze Raum: ein Betrieb (Index 0). @param {(o: any) => any} baueLeerenBetrieb */
export function moduleBestand(baueLeerenBetrieb) {
  const g = baueLeerenBetrieb({ name: "Testobjektschutz Lerchenweg", branche: "sicherheit", email: "e2e@example.invalid", land: "HE", raum: "e2e" });
  g.mandanten = [moduleBetrieb(baueLeerenBetrieb, "m-module")];
  g.version = 9;
  return g;
}

/** Zugangscode in der Form der Zugänge (daten.mjs): drei Blöcke aus dem Alphabet ohne verwechselbare Zeichen. */
export function moduleCode() {
  const alphabet = "ACDEFGHJKLMNPQRTUVWXY34679";
  const block = () => Array.from(randomBytes(4)).map((b) => alphabet[b % alphabet.length]).join("");
  return `${block()}-${block()}-${block()}`;
}

/* ------------------------------ Kindprozess ------------------------------ */
/** @param {string[]} raeume */
async function seedSchreiben(raeume) {
  const ziel = seedZielPruefen(process.env, { tmpdir, realpath: (p) => realpathSync(p), liste: (p) => readdirSync(p) });
  if (!ziel.ok) throw new Error(`Seed nur in einen frischen Wegwerf-Datenordner des Seeds (${ziel.grund}).`);
  /* Zuerst die Markerdatei: Ohne sie startet der Test-Einstieg nicht (e2e/module-testfreigabe.mjs). */
  writeFileSync(path.join(ziel.echt, MARKER_DATEI), JSON.stringify(MARKER_INHALT));
  const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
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
    const pflege = raum.startsWith(ABNAHME_PFLEGE_PRAEFIX);
    const b0 = moduleBestand(baueLeerenBetrieb);
    if (pflege) pflegeAbnahmeErgaenzen(b0.mandanten[0]);
    const geteilt = raum.startsWith(ABNAHME_GETEILT_PRAEFIX);
    if (geteilt) geteiltAbnahmeErgaenzen(b0.mandanten[0], (await import("../server/lib/modul-stempelabschnitt.mjs")).erfassungZweiterAbschnitt);
    if (raum.startsWith(ABNAHME_ROTATION_PRAEFIX)) rotationAbnahmeErgaenzen(b0.mandanten[0]);
    if (raum.startsWith(EIGENER_BEREICH_PRAEFIX)) eigenerBereichErgaenzen(b0.mandanten[0]);
    const g = G.personenAngleichen(b0);
    await B.bestandSchreiben(store, raum, g, { durch: "E2E-Seed Module (synthetisch)" });
    codes[raum] = {};
    for (const [k, [person, rolle]] of Object.entries({ ...MODULE_ZUGAENGE, ...(raum.startsWith(ABNAHME_PRAEFIX) ? MODULE_ZUGAENGE_ABNAHME : {}),
      ...(pflege ? MODULE_ZUGAENGE_PFLEGE : {}), ...(geteilt ? MODULE_ZUGAENGE_GETEILT : {}) })) {
      const code = moduleCode();
      await kontoSchreiben(store, ablageSchluessel(code), { name: `E2E Module ${k}`, bestand: raum, rolle, person, betrieb: 0, mandantId: g.mandanten[0].id,
        demo: false, gruppe: null, hinweis: null, angelegt: AM });
      codes[raum][k] = code;
    }
  }
  return codes;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [codedatei, ...raeume] = process.argv.slice(2);
  seedSchreiben(raeume).then((codes) => { writeFileSync(codedatei, JSON.stringify(codes), { mode: 0o600 }); }, (x) => {
    process.stderr.write(`E2E-Seed Module gescheitert: ${String(x && x.message ? x.message : x).split("\n")[0].slice(0, 200)}\n`);
    process.exitCode = 1;
  });
}
