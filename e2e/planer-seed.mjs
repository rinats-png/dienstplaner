/* WP-I7/WP-I8-Abnahme: synthetischer Seed der isolierten Testumgebung des Planers (Betreiberentscheidung 2026-11-28).
   Nur erfundene Daten. Zwei Teile:
   - planerBestand(): rein, ohne Ablage (geprüft in pruefungen/intelligence-planer-testumgebung.test.js) — Betrieb A (planungsreif, Planer
     im Betrieb an, Knopfdruck) und Betrieb B (zweiter Mandant im selben Raum, für die Mandantentrennung) in der Form der Prüfungen
     (pruefungen/intelligence-planer-bericht-aktion.test.js bestandFuer).
   - Als Kindprozess (`node e2e/planer-seed.mjs <codedatei> <raum> … [--ohne-steuerung <raum> …]`; alle Räume NACH `--ohne-steuerung` ohne Steuerung, nur aus e2e/planer-testumgebung.mjs und
     pruefungen/intelligence-planer-testumgebung.test.js, VOR dem Serverstart): schreibt je Raum den Bestand und je Rolle einen Zugang
     (Konto mit Prüfsumme des Codes) direkt in die Wegwerf-Ablage (CENTRIC_DATEN). Die Codes gehen nur in die Codedatei (Wegwerfordner des
     Elternprozesses) und werden nie ausgegeben.
   Die Intelligence-Steuerung (STEUERUNG_FREI) setzt der Seed direkt, damit die Planer-Specs nicht vom Bedienweg abhängen; die Karte
   „Intelligence: Steuerung“ ist seit 2026-12-02 sichtbar (KI_STEUERUNG_PROZESS = "an", src/ansichten/ki-steuerung.jsx), ihren Bedienweg
   prüft e2e/intelligence-ki-grundlagen.spec.mjs. `--ohne-steuerung` lässt sie weg: Dann richtet die Leitung
   sie über PUT /api/bestand ein (Einrichtungsweg des Testbetriebs, docs/acc45/WP-33-PLAYWRIGHT-AXE.md Abschn. 7). */
import { randomBytes } from "node:crypto";
import { writeFileSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { seedZielPruefen } from "./planer-freigabe.mjs";
import { tauschBestand, TAUSCH_ARTEN, TAUSCH_ZUGAENGE } from "./tausch-seed.mjs";

/** Planungsmonat der Abnahme: der Monat nach dem Abnahmetag (e2e/zeitbasis.mjs, 2026-11-14), nie vergangen. */
export const PLANER_YM = "2026-12";
/** Folgemonat für den Monatswechsel. */
export const PLANER_YM_FOLGE = "2027-01";
const AM = "2026-11-14T09:00:00.000Z";
const st = { am: AM, vonRolle: "leitung" };
/** Intelligence im Betrieb an, Frage nach der Vertretung beantwortet, Planer-Schalter an; Modus nicht gesetzt = Knopfdruck. */
export const STEUERUNG_FREI = Object.freeze({ betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } });

/** Zugänge je Raum: Schlüssel → [Person, Rolle, Betrieb-Index]. leitungB gehört zu Betrieb B (zweiter Mandant). */
export const PLANER_ZUGAENGE = Object.freeze({
  leitung: ["l1", "leitung", 0], planer: ["pl1", "planer", 0], subplaner: ["s1", "subplaner", 0], betriebsrat: ["b1", "betriebsrat", 0],
  mitarbeiter: ["a1", "mitarbeiter", 0], leitungB: ["l1", "leitung", 1],
});
/** Rollen, die den Planvorschlag sehen (Leitung, Planung) bzw. nie sehen. */
export const SEHEN = Object.freeze(["leitung", "planer", "leitungB"]);
export const NIE = Object.freeze(["subplaner", "betriebsrat", "mitarbeiter"]);

/** Erfundene Namen: A und B ohne gemeinsame Bestandteile (die Mandantentrennung prüft, dass B keinen Namen von A sieht). */
const NAMEN_A = ["Amsel", "Birke", "Clematis", "Distel", "Esche", "Flieder"];
const NAMEN_B = ["Nordlicht", "Ostwind", "Polarstern", "Quarzsand", "Reifglanz", "Sturmhaube"];
export const PERSONEN_NAMEN = Object.freeze({ A: NAMEN_A.map((n) => `Testperson ${n}`), B: NAMEN_B.map((n) => `Probeperson ${n}`) });

/**
 * Ein Betrieb nach der Vorlage leerer Betriebe: sechs planbare Personen (gemischte Qualifikation: drei Pflegefachkräfte q1, zwei
 * Pflegeassistenz q3, eine ohne), Stab je Rolle, Frühdienst mit Bedarf 2 und mindestens einer Fachkraft je Tag (lösbare Lücken; an zwei Tagen sind alle Fachkräfte in einer Schulung: offen),
 * Spätdienst Bedarf 1, zwei aktive Verteilungsvorgaben (`regelart`, Status aktiv — Planungsreife #619/#620): Nachtdienste im Betrieb und
 * dieselbe Größe für eine kleine Teilgruppe (zwei Personen, kleineGruppe im Erfüllungsbericht), eine angeheftete Einteilung.
 * @param {(o: any) => any} baueLeerenBetrieb @param {"A" | "B"} welcher @param {string} id
 * @param {{ steuerung?: boolean }} [o] steuerung: false = ohne Intelligence-Steuerung (die Leitung richtet sie ein)
 */
export function planerBetrieb(baueLeerenBetrieb, welcher, id, { steuerung = true } = {}) {
  const g = baueLeerenBetrieb({ name: welcher === "A" ? "Testhaus Amselweg" : "Probehaus Nordlicht", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: "e2e" });
  const m = g.mandanten[0];
  m.id = id;
  m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  const namen = welcher === "A" ? NAMEN_A : NAMEN_B;
  const quals = [["q1"], ["q1"], ["q1"], ["q3"], ["q3"], []];
  m.personen = [
    ...namen.map((n, i) => ({ id: `p${i + 1}`, vorname: welcher === "A" ? "Testperson" : "Probeperson", nachname: n, eintritt: "2020-01-01",
      zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: quals[i] })),
    ...Object.values(PLANER_ZUGAENGE).filter(([, , b]) => b === 0).map(([pid, rolle]) => ({ id: pid, vorname: welcher === "A" ? "Stab" : "Probestab",
      nachname: `${welcher === "A" ? "Amselstab" : "Nordstab"}-${pid}`, rolle, status: "aktiv", wochenstunden: 40, bereich: rolle === "subplaner" ? e1 : "ALLE", qualifikationen: [] })),
  ];
  m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 }, mindestQual: { q1: 1 } }
    : d.id === "S" ? { ...d, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } } : d));
  if (steuerung) m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(STEUERUNG_FREI) };
  const vorgabe = (vid, name, geltung) => ({ id: vid, name, regelart: "verteilungsregel", parameter: { groesse: "nachtdienste", maxAbweichung: 1 }, geltung,
    staerke: "soll", prioritaet: 1, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat" });
  m.vorgaben = [vorgabe("vt-betrieb", "Nächte gleichmäßig", { art: "betrieb" }), vorgabe("vt-klein", "Nächte in der kleinen Gruppe", { art: "personen", personen: ["p5", "p6"] })];
  m.abweichungen = { ...(m.abweichungen || {}), "p6|2026-12-20": "-" };
  m.angeheftet = { "p6|2026-12-20": { am: AM, vonRolle: "leitung" } };
  /* Offene Lücke, die kein Vorschlag schließen kann: alle drei Fachkräfte sind an zwei Tagen in einer Schulung, dem Frühdienst fehlt dort
     die Fachkraft. Bis zur Soll-orientierten Höchstzahl des Planvorschlags (server/lib/engine/planer.mjs, `sollOrientiert`) blieben Stellen
     schon deshalb offen, weil jede Person höchstens drei Dienste bekam. */
  m.abwesenheiten = [...(m.abwesenheiten || []), ...["p1", "p2", "p3"].map((pid) => ({ id: `ab-schulung-${pid}`, personId: pid, art: "schulung", von: "2026-12-29", bis: "2026-12-30", notiz: "" }))];
  return m;
}

/** W67 (R13): Räume mit diesem Präfix bekommen die Folge für die Verbessern-Probe (e2e/intelligence-planer-verbessern-uebernahme.spec.mjs). */
export const VERBESSERN_RAUM_PRAEFIX = "e2e-planer-verb-";
/** W67 (R13): sieben Frühdienste in Folge für p1 in Betrieb A (Montag bis Sonntag im Planungsmonat) — der Verbessern-Modus schlägt
    eine Ersetzung vor (wie die Live-Probe W32 P5: 7 × Früh, Grenze 6). */
export const VERBESSERN_FOLGE = Object.freeze(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);

/** Der ganze Raum: Betrieb A (Index 0) und Betrieb B (Index 1). @param {(o: any) => any} baueLeerenBetrieb
    @param {{ steuerung?: boolean, folge?: boolean }} [o] folge: VERBESSERN_FOLGE für p1 in Betrieb A (W67 R13) */
export function planerBestand(baueLeerenBetrieb, o = {}) {
  const g = baueLeerenBetrieb({ name: "Testhaus Amselweg", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: "e2e" });
  g.mandanten = [planerBetrieb(baueLeerenBetrieb, "A", "m-a", o), planerBetrieb(baueLeerenBetrieb, "B", "m-b", o)];
  if (o.folge) for (const t of VERBESSERN_FOLGE) g.mandanten[0].abweichungen[`p1|${t}`] = "F";
  g.version = 9;
  return g;
}

/** Zugangscode in der Form der Zugänge (daten.mjs): drei Blöcke aus dem Alphabet ohne verwechselbare Zeichen. */
export function planerCode() {
  const alphabet = "ACDEFGHJKLMNPQRTUVWXY34679";
  const block = () => Array.from(randomBytes(4)).map((b) => alphabet[b % alphabet.length]).join("");
  return `${block()}-${block()}-${block()}`;
}

/* ------------------------------ Kindprozess ------------------------------ */
/** @param {Array<[string, boolean]>} raeume je Raum: [Name, mit Intelligence-Steuerung] */
async function seedSchreiben(raeume) {
  /* Dieselbe Prüfung des Datenordners wie der Test-Einstieg (direkt im Temp-Verzeichnis, Präfix), dazu: leer, nie production (Review #622 C1). */
  const ziel = seedZielPruefen(process.env, { tmpdir, realpath: (p) => realpathSync(p), liste: (p) => readdirSync(p) });
  if (!ziel.ok) throw new Error(`Seed nur in einen frischen Wegwerf-Datenordner des Seeds (${ziel.grund}).`);
  const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const G = await import("../server/lib/gestalt.mjs");
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });
  /** @type {Record<string, Record<string, string>>} */
  const codes = {};
  for (const [raum, steuerung] of raeume) {
    if (!/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raum)) throw new Error("Kein gültiger Raumname.");
    const g = G.personenAngleichen(planerBestand(baueLeerenBetrieb, { steuerung, folge: raum.startsWith(VERBESSERN_RAUM_PRAEFIX) }));
    await B.bestandSchreiben(store, raum, g, { durch: "E2E-Seed (synthetisch)" });
    codes[raum] = {};
    for (const [k, [person, rolle, betrieb]] of Object.entries(PLANER_ZUGAENGE)) {
      const code = planerCode();
      await kontoSchreiben(store, ablageSchluessel(code), { name: `E2E ${k}`, bestand: raum, rolle, person, betrieb, mandantId: g.mandanten[betrieb].id,
        demo: false, gruppe: null, hinweis: null, angelegt: AM });
      codes[raum][k] = code;
    }
    /* Begleiträume der Verbessern-Räume für „Tauschen und Verschieben“ (e2e/tausch-seed.mjs), ohne Aufbau-Übernahme. */
    if (raum.startsWith(VERBESSERN_RAUM_PRAEFIX)) for (const art of TAUSCH_ARTEN) {
      const name = `${raum}-${art}`;
      const t = G.personenAngleichen(tauschBestand(baueLeerenBetrieb, art, STEUERUNG_FREI));
      await B.bestandSchreiben(store, name, t, { durch: "E2E-Seed (synthetisch)" });
      codes[name] = {};
      for (const [k, [person, rolle]] of Object.entries(TAUSCH_ZUGAENGE)) {
        const code = planerCode();
        await kontoSchreiben(store, ablageSchluessel(code), { name: `E2E ${k}`, bestand: name, rolle, person, betrieb: 0, mandantId: t.mandanten[0].id,
          demo: false, gruppe: null, hinweis: null, angelegt: AM });
        codes[name][k] = code;
      }
    }
  }
  return codes;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [codedatei, ...rest] = process.argv.slice(2);
  /* Räume vor `--ohne-steuerung` mit, danach ohne Intelligence-Steuerung (die Leitung richtet sie in der Oberfläche oder über die API ein). */
  const marke = rest.indexOf("--ohne-steuerung");
  const raeume = marke < 0 ? rest.map((x) => [x, true]) : [...rest.slice(0, marke).map((x) => [x, true]), ...rest.slice(marke + 1).map((x) => [x, false])];
  seedSchreiben(raeume).then((codes) => { writeFileSync(codedatei, JSON.stringify(codes), { mode: 0o600 }); }, (x) => {
    process.stderr.write(`E2E-Seed gescheitert: ${String(x && x.message ? x.message : x).split("\n")[0].slice(0, 200)}\n`);
    process.exitCode = 1;
  });
}
