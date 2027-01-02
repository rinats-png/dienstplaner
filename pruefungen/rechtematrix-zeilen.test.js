/* ==========================================================================
   RECHTEMATRIX ↔ CODE, Zeile für Zeile aus dem Markdown (WP-43)

   pruefungen/rechtematrix.test.js führt eine eigene Tabelle von Markern.
   Diese Prüfung liest dagegen die Tabelle in Abschnitt 1 von RECHTEMATRIX.md
   selbst: Für jede Datenklassen-Zeile und jede Spalte (MA, BR, SV, PL, LT —
   dazu die Kundenrolle mit der Spalte LT —, BT, VA-LT, VA-SK) prüft sie die
   Antwort von bestandFuerRolle bzw. der Vollausgabe:

     ✓  → jede Sonde der Zeile findet ihren Wert im Payload,
     –  → keine,
     Text („abwesend", „nur eigene Einheit" …) → eine eigene Prüfung dieser
          Zeile für genau diesen Wortlaut.

   Eine neue Zeile ohne Prüfung, eine geänderte Zelle ohne passende Prüfung
   und eine Prüfung ohne Zeile machen den Test rot. Matrix und Test werden
   zusammen geändert. Hochgestellte Fußnotenziffern zählen nicht zum Wortlaut;
   die Fußnoten zum eigenen Bereich der Schichtverantwortung (¹ ³ ⁴ ⁵ ¹⁵) und
   zu Beschäftigten/Betriebsrat (² ¹⁴) prüft der zweite Block.

   Rot auf dem Stand vor WP-43: „Notfallkontakt" für PL, LT, Kunde und VA-LT
   (das Personenfeld `notfall` ging hinaus; siehe docs/acc45/wp43-nachweis.md).
   ========================================================================== */

import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as RECHTE from "../server/lib/rechte.mjs";
const { bestandFuerRolle, zusammenfuehren } = RECHTE;
/* Rechte am Monatsabschluss (WP-16); fehlt die Funktion, ist das Ergebnis null (rot, nicht Ladefehler). */
const abschlussRecht = (rolle, aktion) => (typeof RECHTE.abschlussRecht === "function" ? RECHTE.abschlussRecht(rolle, aktion) : null);
import { vollausgabeBetrieb } from "../server/lib/sicherungen.mjs";
import { PERSONENFELDER } from "../server/lib/sicht.mjs";
import { ABGELEITETE_PERSONENFELDER } from "../server/lib/planungsregeln.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { EINSATZ_ANDERE } from "../server/lib/einsatzbereiche.mjs";

const HEUTE = heuteBerlin();
const tag = (n) => tagePlus(HEUTE, n);

/* ------------------------------------------------------------------------
   Die Matrix aus dem Markdown
   ------------------------------------------------------------------------ */
const MATRIX_DATEI = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "RECHTEMATRIX.md");
const SPALTEN = ["MA", "BR", "SV", "PL", "LT", "BT", "VA-LT", "VA-SK"];
const HOCH = /[⁰¹²³⁴⁵⁶⁷⁸⁹]/g;
const zelle = (roh) => roh.replace(HOCH, "").replace(/\s+/g, " ").replace(/ \)/g, ")").trim();

function matrixZeilen() {
  const text = fs.readFileSync(MATRIX_DATEI, "utf8");
  const abschnitt = text.split(/^## 1\./m)[1].split(/^## 2\./m)[0];
  const zeilen = abschnitt.split(/\r?\n/).filter((l) => l.startsWith("|"));
  const kopf = zeilen.findIndex((l) => /^\|\s*Datenklasse\s*\|/.test(l));
  if (kopf < 0) throw new Error("Tabellenkopf „Datenklasse“ nicht gefunden");
  const teile = (l) => l.trim().slice(1, -1).split(/(?<!\\)\|/).map((x) => x.trim().replace(/\\\|/g, "|"));
  const spalten = teile(zeilen[kopf]).slice(1, 1 + SPALTEN.length);
  if (JSON.stringify(spalten) !== JSON.stringify(SPALTEN)) throw new Error(`Spalten geändert: ${spalten.join(" ")}`);
  return zeilen.slice(kopf + 2).map((l) => {
    const t = teile(l);
    return { klasse: zelle(t[0]), zellen: Object.fromEntries(SPALTEN.map((s, i) => [s, zelle(t[i + 1] || "")])), einordnung: t[9] };
  });
}

/* ------------------------------------------------------------------------
   Ein Bestand, in dem jede Datenklasse eindeutige Marker trägt
   ------------------------------------------------------------------------ */
const M = (x) => `«${x}»`;
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit,
  status: "aktiv", funktion: "Fachkraft", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...extra });

/* IMP-6 Q4: eine eigene Zuordnung von m0/s1/r1 auf das eigene Modell sm-<X>; der Stempel ist Marker. */
const EIGENE_ZUORDNUNG = (x) => ({ id: `z-${x}`, modellId: `sm-${x}`, gueltigAb: "2026-01-01", gueltigBis: null, geaendertVon: M(`SMZ-VON-${x}`) });

/* b1 (Bereich e2) ist für jede Rolle eine fremde Person aus einem anderen Bereich. */
const B1 = () => person("b1", "mitarbeiter", "e2", {
  nachname: M("NACHNAME-B1"), funktion: M("FUNKTION-B1"), rolleSeit: M("ROLLESEIT-B1"), eintritt: M("EINTRITT-B1"), unterbrechungen: M("LUECKE-B1"),
  rolleVerlauf: [{ ab: "2020-01-01", rolle: M("ROLLEVERLAUF-B1") }],
  telefon: M("TELEFON-B1"), mobil: M("MOBIL-B1"), anschrift: M("ANSCHRIFT-B1"), email: `${M("EMAIL-B1")}@x.de`,
  notfallkontakt: M("NOTFALLKONTAKT-B1"), notfall: M("NOTFALL-B1"),
  iban: M("IBAN-B1"), steuerId: M("STEUER-B1"), sozialversicherung: M("SVNR-B1"), lohn: M("LOHN-B1"), gehalt: M("GEHALT-B1"),
  emailVorher: M("EMAILVORHER-B1"), emailGeaendert: M("EMAILGEAENDERT-B1"),
  mutterschutz: M("MUTTERSCHUTZ-B1"), schwerbehindert: M("SCHWERBEHINDERT-B1"), geburtstag: M("GEBURTSTAG-B1"),
  geburtsdatum: M("GEBURTSDATUM-B1"), nachtvorsorge: M("NACHTVORSORGE-B1"), schutz: M("SCHUTZ-B1"),
  mutterschutzEinwilligungen: [{ art: "nacht", ab: "2026-01-01", bis: null, geaendertVon: M("EINWILLIGUNG-B1") }],
  bereitschaftOptOut: { erteilt: true, schriftlich: true, seit: "2026-01-01", widerrufenAm: null, wirksamBis: null },
  einschraenkungen: { wiedereingliederung: M("WIEDEREINGLIEDERUNG-B1") },
  qualifikationen: ["pfk", "masern"],
  kalenderGeheim: M("KALGEHEIM-B1"), kalenderVerweis: M("KALVERWEIS-B1"), kalenderStand: M("KALSTAND-B1"),
  pushSchluessel: { endpoint: M("PUSH-B1") }, zustellung: { planGeaendert: { mail: M("ZUSTELLUNG-B1") } },
  notiz: M("LEITUNGSNOTIZ-B1"), unbekanntesPersonenfeld: M("UNBEKANNT-PERSON"),
  /* Auflage B3: jedes übrige Feld aus PERSONENFELDER, damit jede Zuordnung geprüft wird. */
  vorname: M("VORNAME-B1"), imSchichtdienst: true, schichtdienstAb: "2020-01-01", springer: false, teilzeit: false, wochenstunden: 38.5, anonym: false,
  austritt: M("AUSTRITT-B1"),
  qualNachweise: [{ qualId: "pfk", ablauf: "2030-01-01", datei: M("DATEI-B1") }, { qualId: "masern", vorhanden: true }],
  kompetenzNachweise: [{ id: M("KOMPETENZ-B1") }], verfuegbarkeit: { aktiv: M("VERFUEGBARKEIT-B1") },
  wunschfrei: [M("WUNSCHFREI-B1")], stundenuebertrag: M("STUNDEN-B1"), startsaldo: { ab: "2026-11-01", stunden: 5, am: M("STARTSALDO-B1"), von: "l1" }, kontobuchungen: [{ id: M("BUCHUNG-B1"), datum: "2026-11-02", art: "korrektur", stunden: 1, grund: "Probe", am: "2026-11-02T00:00:00.000Z", von: "l1" }], urlaubsanspruch: M("URLAUB-B1"), urlaubsanspruchJahr: { 2099: M("URLAUBJAHR-B1") },
  zusatzurlaubSbv: { ab: M("SBV-B1") }, urlaubVorarbeitgeber: { 2099: M("VORURLAUB-B1") },
  urlaubFrueher: M("URLAUBFRUEHER-B1"), urlaubsuebertrag: M("URLAUBSUEBERTRAG-B1"), einarbeitung: { bis: M("EINARBEITUNG-B1") },
  /* Arbeitszeitverteilung (Entscheidung 2026-12-12): gültige Form, sonst wiese der Server das Schreiben ab (422). */
  arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 1, 2] }],
  notizen: [{ text: M("NOTIZEN-AN-B1") }], urlaubshinweis: M("URLAUBSHINWEIS-B1"), personalnummer: M("PERSONALNUMMER-B1"), frueherePersonalnummern: [M("FRUEHERE-NR-B1")],
  zuschlaege: [{ art: M("ZUSCHLAG-B1") }], nachweise: [M("NACHWEISE-B1")], neuerZugang: M("NEUERZUGANG-B1"), s34aRuht: M("S34ARUHT-B1"),
  anonymSeit: M("ANONYMSEIT-B1"),
  beschaeftigungsmodell: M("MODELL-B1"), stundenGrenzeMonat: M("MONATSGRENZE-B1"),
  /* IMP-6 Teil 2: Zuordnungen zu Schichtmodellen (Kennungen als Marker). */
  schichtmodellZuordnungen: [{ id: "z1", modellId: "sm1", gueltigAb: "2026-01-01", gueltigBis: null, geaendertVon: M("SMZ-VON-B1") }],
  ...Object.fromEntries(["weckzeit", "benachrichtigung", "thema", "glasIntensitaet", "dichte", "kontrastmodus", "feldmodus", "tour",
    "einfuehrung", "handbuch", "startansicht", "wenigerBewegung"].map((f) => [f, M(`EINSTELLUNG-${f}-B1`)])),
});
/* a1 im Bereich der Schichtverantwortung (e1): echte Schutzmerkmale, aus denen Einsatzregeln entstehen. */
const A1 = () => person("a1", "mitarbeiter", "e1", {
  telefon: M("TELEFON-A1"), mobil: M("MOBIL-A1"), anschrift: M("ANSCHRIFT-A1"), email: `${M("EMAIL-A1")}@x.de`,
  notfallkontakt: M("NOTFALL-A1"), iban: M("IBAN-A1"),
  stundenuebertrag: M("STUNDEN-A1"), verfuegbarkeit: { aktiv: M("VERFUEGBARKEIT-A1") },
  kompetenzNachweise: [{ id: M("KOMPETENZ-A1") }],
  qualNachweise: [{ qualId: "masern", vorhanden: true, datei: M("DATEI-A1") }],
  mutterschutz: true, schwerbehindert: true, geburtstag: "2010-07-17", nachtvorsorge: "2024-11-13",
  mutterschutzEinwilligungen: [{ art: "sonntag", ab: tag(-20), bis: tag(40) }],
  einschraenkungen: { keineNacht: true, wiedereingliederung: { von: tag(-5), bis: tag(30), stundenWoche: 20 } },
});

const bestand = () => ({
  version: 9, stand: 1, session: { personId: M("SESSION-OBEN") },
  betreiber: { firma: M("BETREIBERSTAMM") },
  tarife: [{ id: "tarif-eigen", name: M("PREISLISTE-EIGEN") }, { id: "tarif-andere", name: M("PREISLISTE-ANDERE") }],
  rechnungen: [{ id: M("RECHNUNG-EIGEN"), mandantId: "m1" }, { id: M("RECHNUNG-FREMD"), mandantId: "m2" }],
  protokoll: [{ id: "bp", zeit: "1", text: M("BETREIBERPROTOKOLL") }], selbststarts: [{ raum: M("SELBSTSTART") }],
  unbekanntOben: M("UNBEKANNT-OBEN"),
  mandanten: [{
    id: "m1", name: "Haus", einheiten: [{ id: "e1", bereiche: [{ id: "be1", name: M("BEREICH-NAME-E1"), soll: { F: 1 } }],
      /* E-15: Bedarf je Einheit — die Dienstart-Kennung trägt den Marker (e1 = Einheit der Schichtverantwortung). */
      bedarf: { [M("BEDARF-E1")]: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
    { id: "e2", bedarf: { [M("BEDARF-E2")]: { mo_do: 2, fr: 2, sa: 2, so: 2 } } }, { id: "pool", pool: true }],
    /* Branchenmodule (WP-19): Objekte mit Posten, Einteilung auf Posten, Zuordnung zu Bereichen. m0 (e1), a1 (e1), b1 (e2). */
    objekte: [
      { id: "ob1", name: M("OBJEKT-EIGEN-M0"), posten: [{ id: "po1", name: "Pforte", soll: { F: 2 }, qualifikationen: ["pfk"] }] },
      { id: "ob2", name: M("OBJEKT-FREMD-B1"), posten: [{ id: "po2", name: "Tor", soll: { F: 1 } }] },
      { id: "ob3", name: M("OBJEKT-BEREICH-A1"), posten: [{ id: "po3", name: "Rundgang", soll: { F: 1 } }] },
      { id: "ob4", name: M("OBJEKT-OHNE-EINTEILUNG"), posten: [] }],
    postenPlan: { [`m0|${tag(1)}`]: "po1", [`b1|${tag(1)}`]: "po2", [`a1|${tag(1)}`]: "po3" },
    bereichsPlan: { [`m0|${tag(1)}`]: "be1", [`b1|${tag(1)}`]: "be9", [`a1|${tag(1)}`]: "be1" },
    /* E-15: Tageszuordnung zum Einsatzbereich — m0 in die Einheit der Schichtverantwortung (e1), a1 (e1) und b1 nach e2. */
    einsatzbereiche: { [`m0|${tag(1)}`]: "e1", [`a1|${tag(1)}`]: "e2", [`b1|${tag(1)}`]: "e2", [`sp1|${tag(1)}`]: "e2" },
    /* Branchenmodule (WP-19, Rechte): Wachbuch, Bereitschaft, Funktionsdienst, Rotation, Pflegeniveaus. s1 ist die Schichtverantwortung (e1). */
    wachbuch: {
      [`w-m0|${tag(1)}`]: { id: "w-m0", vonId: "m0", einheitId: "e1", text: M("WACHBUCH-EIGEN-M0") },
      [`w-a1|${tag(1)}`]: { id: "w-a1", vonId: "a1", einheitId: "e1", text: M("WACHBUCH-BEREICH-A1") },
      [`w-b1|${tag(1)}`]: { id: "w-b1", vonId: "b1", einheitId: "e2", text: M("WACHBUCH-FREMD-B1") },
      [`w-o1|${tag(1)}`]: { id: "w-o1", vonId: "b1", text: M("WACHBUCH-OHNE-EINHEIT") } },
    bereitschaft: { [`m0|${tag(1)}`]: { art: M("BEREITSCHAFT-M0") }, [`s1|${tag(1)}`]: { art: M("BEREITSCHAFT-S1") },
      [`a1|${tag(1)}`]: { art: M("BEREITSCHAFT-A1") }, [`b1|${tag(1)}`]: { art: M("BEREITSCHAFT-B1") } },
    bereitschaftStufen: [{ id: "st1", name: M("BEREITSCHAFTSSTUFE-NAME") }],
    funktionsPlan: { [`m0|${tag(1)}`]: "fb1", [`b1|${tag(1)}`]: "fb2", [`a1|${tag(1)}`]: "fb1" },
    funktionsbereiche: [{ id: "fb1", name: M("FUNKTIONSBEREICH-NAME") }],
    rotationen: {
      [`r-m0|${tag(1)}`]: { id: "r-m0", personId: "m0", art: "einsatz", einheitId: M("ROTATION-M0") },
      [`r-s1|${tag(1)}`]: { id: "r-s1", personId: "s1", art: "einsatz", einheitId: M("ROTATION-S1") },
      [`r-a1|${tag(1)}`]: { id: "r-a1", personId: "a1", art: "einsatz", einheitId: M("ROTATION-A1") },
      [`r-b1|${tag(1)}`]: { id: "r-b1", personId: "b1", art: "einsatz", einheitId: M("ROTATION-B1") } },
    pflegeNiveaus: [{ id: "n1", name: M("PFLEGENIVEAU-NAME") }],
    /* Schichtmodelle (IMP-6 Teil 2): nur Planung, Leitung, Kundenrolle. */
    schichtmodelle: [{ id: "sm1", name: M("SCHICHTMODELL-NAME"), tage: ["-"], geaendertVon: M("SCHICHTMODELL-VON") },
      ...["M0", "S1", "R1"].map((x) => ({ id: `sm-${x}`, name: M(`SCHICHTMODELL-NAME-${x}`), tage: ["-"], geaendertVon: M(`SCHICHTMODELL-VON-${x}`) }))],
    /* Interne Vorgaben (WP-I4): nur org.edit (Leitung, Kundenrolle) liest sie; für den Betriebsrat gibt es keine Lesesicht. */
    vorgaben: [{ id: "v1", name: M("VORGABE-NAME"), regelart: "grenzregel", staerke: "muss", prioritaet: 1, bezug: "monat", status: "aktiv",
      geltung: { art: "personen", personen: [M("VORGABE-PERSON")] }, grundlage: { art: "hausregel" },
      parameter: { groesse: M("VORGABE-PARAMETER"), hoechstens: 3 }, ausnahmen: { personen: [M("VORGABE-AUSNAHME")] },
      geaendertAm: "2026-11-01T00:00:00.000Z", geaendertVon: M("VORGABE-VON") }],
    /* Branchenmodule (WP-19.0): Schalter mit Mitbestimmungsbestätigung, betrieblicher Regelwert, Modulprotokoll. */
    einstellungen: { ruhezeit: 11,
      branchenmodule: { wachbuch: { an: false, geaendertAm: M("MODUL-AM"), geaendertVon: M("MODUL-VON"),
        mitbestimmung: { grundlage: M("MB-GRUNDLAGE"), bestaetigtAm: M("MB-AM"), bestaetigtVon: M("MB-VON") } } },
      regelwerte: { "POSTEN-QUAL-01": { quelle: M("RW-QUELLE"), fundstelle: "f", version: "1", gueltigAb: "2026-01-01", gueltigBis: null,
        pruefstatus: "verified", stufe: "achtung", geprueftAm: M("RW-AM"), geprueftVon: M("RW-VON"), geaendertAm: "t", geaendertVon: M("RW-AENDERER") } },
      modulprotokoll: [{ art: "eingeschaltet", modul: "wachbuch", am: "t", von: M("PROTOKOLL-VON"), grundlage: M("PROTOKOLL-GRUNDLAGE") }] },
    qualifikationen: [{ id: "pfk", name: "PFK" }, { id: "masern", name: "Masern", nurStatus: true }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    /* IMP-6 Q4: m0, s1 und r1 tragen je eine eigene Zuordnung (eigenes Modell, Stempel als Marker). */
    personen: [person("m0", "mitarbeiter", "e1", { schichtmodellZuordnungen: [EIGENE_ZUORDNUNG("M0")] }),
      person("r1", "betriebsrat", "ALLE", { schichtmodellZuordnungen: [EIGENE_ZUORDNUNG("R1")] }),
      person("s1", "subplaner", "e1", { schichtmodellZuordnungen: [EIGENE_ZUORDNUNG("S1")] }),
      person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE"), person("ku1", "kunde", "ALLE"),
      person("sp1", "mitarbeiter", "pool", { springer: true, telefon: M("TELEFON-SP1"),
        stundenuebertrag: M("STUNDEN-SP1"), verfuegbarkeit: { aktiv: M("VERFUEGBARKEIT-SP1") }, kompetenzNachweise: [{ id: M("KOMPETENZ-SP1") }] }), A1(), B1()],
    abweichungen: { [`b1|${tag(1)}`]: "F", [`m0|${tag(1)}`]: "F" },
    /* Anheftungen (WP-I7 Teil 6/7): Karte nur Planung/Leitung; Beschäftigte nur das Kennzeichen „Fest eingeplant“ an eigenen Einteilungen. */
    angeheftet: { [`m0|${tag(1)}`]: { am: M("ANH-AM-M0"), vonRolle: M("ANH-ROLLE-M0") }, [`b1|${tag(1)}`]: { am: M("ANH-AM-B1"), vonRolle: M("ANH-ROLLE-B1") } },
    /* Einsatzorte (WP-20): Koordinate und Umkreis gehen nur an Planung und Leitung. */
    einsatzorte: [{ id: "es1", name: M("EINSATZORT-NAME"), lat: M("EINSATZORT-LAT"), lon: M("EINSATZORT-LON"), radius: M("EINSATZORT-UMKREIS") }],
    einsatzorteGeaendertAm: M("EINSATZORTE-AM"), einsatzorteGeaendertVon: M("EINSATZORTE-VON"),
    /* Eingefrorenes Ist (WP-16, Review H1): wie die Erfassung. */
    istEingefroren: { [`b1|${tag(-2)}`]: { std: M("FREEZE-STD-B1"), a: [M("FREEZE-ART-B1")] },
      /* Schema 3 (WP-16, Nachtrag vierter Review N-4): Monatseintrag mit Konto, Übertrag, Personalangaben, Summen,
         Bereitschaft/Ruf — wie das eingefrorene Ist fremder Personen; das Verzeichnis mit den Lohnarten wie `lohnarten`. */
      [`b1|${tag(-2).slice(0, 7)}`]: { s: 1, i: 1, u: "e2", k: M("FREEZE-K-B1"), ue: M("FREEZE-UE-B1"),
        nm: [M("FREEZE-NM-B1"), "B", "V"], g: M("FREEZE-G-B1"), br: [M("FREEZE-BR-B1"), 0] },
      [`*|${tag(-2).slice(0, 7)}`]: { v: 3, da: {}, zs: [], rv: 2, la: { mehrarbeit: { nr: M("FREEZE-LA"), text: "Mehrarbeit" } } } },
    erfassung: {
      [`b1|${tag(-2)}`]: { start: M("ERF-ZEIT-B1"), ende: "14:00", bestaetigt: true, grund: M("ERF-GRUND-B1") },
      [`a1|${tag(-2)}`]: { start: M("ERF-ZEIT-A1"), ende: "14:00", bestaetigt: true, grund: M("ERF-GRUND-A1") },
      [`r1|${tag(-2)}`]: { start: M("ERF-ZEIT-R1"), ende: "14:00", bestaetigt: true },
    },
    einstempeln: {
      [`b1|${tag(-2)}`]: { start: "06:00", ortStart: M("ORTSURTEIL-B1"), geoStart: { status: M("GEO-B1") } },
      ...Object.fromEntries(["m0", "r1", "s1", "p1", "l1", "ku1"].map((id) => [`${id}|${tag(-1)}`,
        { start: "06:00", ortStart: M(`STEMPEL-EIGEN-${id}`) }])),
    },
    abwesenheiten: [
      { id: M("ABW-ID-B1"), personId: "b1", art: "krank", von: tag(1), bis: tag(2), notiz: M("ABW-NOTIZ-B1") },
      { id: M("ABW-URLAUB-ID-B1"), personId: "b1", art: "urlaub", von: tag(20), bis: tag(22), notiz: M("ABW-URLAUB-NOTIZ-B1") },
      { id: "ab-a1", personId: "a1", art: "krank", von: tag(1), bis: tag(2), notiz: M("ABW-NOTIZ-A1") },
      /* Review WP-11, F1: Arten aus src/abwesenheitsarten.js, die die SV im
         Bereich nicht im Klartext sehen darf. */
      ...["mutterschutz", "pflegezeit", "familienpflegezeit", "elternzeit", "arbeitsverhinderung", "berufsschule"]
        .map((art, i) => ({ id: `ab-a1-neu${i}`, personId: "a1", art, von: tag(3 + i), bis: tag(3 + i) }))],
    /* RB-2: Fälle der zweistufigen Krankmeldung — b1 fremd, a1 im Bereich der SV, m0 die eigene Person der Beschäftigten. */
    krankmeldungen: [
      { id: M("KM-ID-B1"), personId: "b1", von: tag(1), bis: tag(2), notiz: M("KM-NOTIZ-B1"), status: "eingegangen",
        verlauf: [{ schritt: "eingegangen", von: "b1", rolle: "mitarbeiter", zeit: M("KM-VERLAUF-B1") }] },
      { id: "km-a1", personId: "a1", von: tag(1), bis: tag(2), notiz: M("KM-NOTIZ-A1"), status: "vorlaeufig_bestaetigt",
        verlauf: [{ schritt: "vorlaeufig", von: "s1", rolle: "subplaner", zeit: M("KM-VERLAUF-A1") }] },
      { id: "km-m0", personId: "m0", von: tag(1), bis: tag(1), notiz: M("KM-NOTIZ-M0"), status: "eingegangen",
        verlauf: [{ schritt: "eingegangen", von: "m0", rolle: "mitarbeiter", zeit: M("KM-VERLAUF-M0") }] }],
    anfragen: [
      { id: "an-b1", personId: "b1", typ: "abwesenheit", art: "urlaub", status: "offen", von: tag(10), bis: tag(11), text: M("ANTRAG-URLAUB-B1") },
      { id: "t-b1", personId: "b1", typ: "tausch", status: "offen", partnerId: null, von: tag(9), bis: tag(9), text: M("ANTRAG-TAUSCH-B1"), interessenten: [] },
      { id: "an-a1", personId: "a1", typ: "abwesenheit", art: "urlaub", status: "offen", von: tag(10), bis: tag(11), text: M("ANTRAG-URLAUB-A1") }],
    nachrichten: [{ id: "n", personId: "b1", art: "info", titel: M("NACHRICHT-B1") }],
    /* Selbstplanung mit Hinweisen (WP-10 d.3): b1 fremd, a1 im Bereich der SV. */
    selbstplanung: [{ id: "spr", monat: tag(1).slice(0, 7), status: "offen",
      /* Review K1: Gründe noch als Text gespeichert (Altbestand) und ein unbekanntes Kopffeld. */
      kopfGeheim: M("RUNDENKOPF-UNBEKANNT"),
      nichtUebernommen: [
        { personId: "b1", datum: tag(1), dienstId: "F", grund: M("NU-GRUND-B1") },
        { personId: "a1", datum: tag(1), dienstId: "F", grund: M("NU-GRUND-A1") },
        { personId: "m0", datum: tag(1), dienstId: "F", grund: M("NU-GRUND-M0") }],
      eintraege: [
      { personId: "b1", datum: tag(1), dienstId: "F", hinweise: [M("SP-HINWEIS-B1")] },
      { personId: "a1", datum: tag(1), dienstId: "F", hinweise: [M("SP-HINWEIS-A1")] }] }],
    /* Bestätigungsprotokoll (WP-10 d.1): b1 fremd, a1 im Bereich der SV. */
    bestaetigungen: [
      { id: "bs-b1", personId: "b1", datum: tag(1), dienstId: "F", aktion: "einsprung", stufe: "recht",
        befunde: [{ stufe: "recht", text: M("BEST-BEFUND-B1"), quelle: "§ 5 ArbZG" },
          { stufe: "recht", text: M("BEST-SCHUTZ-B1"), quelle: "Schutzvorschrift oder Einsatzregel für diese Person" }],
        grundArt: "sonstiges", grund: M("BEST-GRUND-B1"), ohneGrund: false, gelesen: true,
        durch: M("BEST-DURCH-B1"), durchId: "p1", rolle: "planer", zeit: "2026-01-01T00:00:00.000Z", regelstand: "x", behoben: null },
      { id: "bs-a1", personId: "a1", datum: tag(1), dienstId: "F", aktion: "einsprung", stufe: "achtung",
        befunde: [{ stufe: "achtung", text: M("BEST-BEFUND-A1"), quelle: "Teilzeitvereinbarung" }],
        grundArt: null, grund: "", ohneGrund: true, gelesen: true,
        durch: M("BEST-DURCH-A1"), durchId: "s1", rolle: "subplaner", zeit: "2026-01-01T00:00:00.000Z", regelstand: "x", behoben: null }],
    notrufe: [
      { id: "nr-b1", personId: "b1", datum: HEUTE, art: "medizin", notiz: M("NOTRUF-B1"), empfaenger: ["l1"], bestaetigt: null },
      { id: "nr-b1-sv", personId: "b1", datum: HEUTE, art: "hilfe", notiz: M("NOTRUF-AN-SV"), empfaenger: ["s1"], bestaetigt: null },
      { id: "nr-a1", personId: "a1", datum: HEUTE, art: "hilfe", notiz: M("NOTRUF-BEREICH"), empfaenger: [], bestaetigt: null }],
    dienstbuch: [{ id: "db1", einheitId: "e2", text: M("DIENSTBUCH-E2") }, { id: "db0", text: M("DIENSTBUCH-OHNE") },
      { id: "db2", einheitId: "e1", text: M("DIENSTBUCH-E1") }],
    uebergaben: [{ id: "ue1", einheitId: "e2", lage: M("UEBERGABE-E2") }, { id: "ue0", lage: M("UEBERGABE-OHNE") },
      { id: "ue2", einheitId: "e1", lage: M("UEBERGABE-E1") }],
    notizen: {
      [`tag|${tag(1)}`]: [{ id: "tn1", einheitId: "e2", text: M("TAGESNOTIZ-E2") }, { id: "tn0", text: M("TAGESNOTIZ-OHNE") },
        { id: "tn2", einheitId: "e1", text: M("TAGESNOTIZ-E1") }],
      "person|b1": [{ id: "pn", text: M("PERSONENNOTIZ-B1") }],
    },
    tagesnotizen: { [tag(1)]: M("TOTFELD") },
    ausschreibungen: [
      { id: "as0", datum: tag(5), dienstId: "F", status: "offen", hinweis: M("AUSSCHREIBUNG-KOPF"),
        bewerbungen: [{ personId: "b1", text: M("BEWERBUNG-FREMD") }, { personId: "m0", text: M("BEWERBUNG-EIGEN-MA") }] },
      { id: "as1", datum: tag(6), dienstId: "F", status: "offen", einheitId: "e1",
        bewerbungen: [{ personId: "b1", text: M("BEWERBUNG-E1") }] }],
    protokoll: [{ id: "bl", zeit: "2026-01-01", text: M("BETRIEBSPROTOKOLL") }],
    /* Monatsabschluss (WP-16): Status für alle Rollen des Betriebs, Details nur Planung und Leitung. */
    monatsabschluss: { "2026-09": { abgeschlossen: true, am: M("ABSCHLUSS-AM"), wer: { personId: "l1", name: M("ABSCHLUSS-WER") },
      abdruck: M("ABSCHLUSS-ABDRUCK"), verlauf: [{ id: "ma", art: "abschluss", grund: M("ABSCHLUSS-GRUND") }],
      abgewiesen: [{ personId: "b1", datum: "2026-09-30", art: "start", ereignis: M("ABSCHLUSS-ABGEWIESEN") }] } },
    adressAenderungen: [{ personId: "b1", zeit: "1", von: M("ADRESSE-ALT"), nach: M("ADRESSE-NEU") }],
    lohnarten: [{ id: M("LOHNART") }],
    tarif: "tarif-eigen", rabattGrund: M("RABATTGRUND"),
    preisgestaltung: { grund: M("KONDITION"), pilot: { seit: "2026-11-03", von: M("PILOT-VON"), grund: M("PILOT-GRUND") } },
    pakete: ["pflege"],
    paketZustimmungen: [{ paket: "pflege", datum: "2026-12-01", preis: 89, intervall: "monatlich", von: M("ZUSTIMMUNG-VON") }],
    paketGrundlage: [{ paket: "pflege", datum: "2026-12-01", preis: 89, intervall: "monatlich", von: "B", notiz: M("GRUNDLAGE-NOTIZ") }],
    ustId: M("USTID"), kontakt: M("KONTAKT"), kontaktName: M("KONTAKTNAME"), anschrift: M("FIRMENANSCHRIFT"),
    notiz: M("BETRIEBSNOTIZ"), raum: M("RAUMKENNUNG"), status: "aktiv",
    unbekanntImBetrieb: M("UNBEKANNT-BETRIEB"),
    session: { personId: M("SESSION-BETRIEB") },
  }, { id: "m2", name: M("FREMDBETRIEB"),
    personen: [person("f1", "leitung", "ALLE", { nachname: M("FREMD-NACHNAME"), iban: M("FREMD-IBAN") })] }],
});

/* ------------------------------------------------------------------------
   Die Lesepfade
   ------------------------------------------------------------------------ */
const SITZ = {
  MA: { rolle: "mitarbeiter", person: "m0", betrieb: 0 },
  BR: { rolle: "betriebsrat", person: "r1", betrieb: 0 },
  SV: { rolle: "subplaner", person: "s1", betrieb: 0 },
  PL: { rolle: "planer", person: "p1", betrieb: 0 },
  LT: { rolle: "leitung", person: "l1", betrieb: 0 },
  KU: { rolle: "kunde", person: "ku1", betrieb: 0 },
  BT: { rolle: "betreiber", person: null, betrieb: 0 },
};
const PFADE = {
  ...Object.fromEntries(Object.entries(SITZ).map(([k, s]) => [k, () => bestandFuerRolle(bestand(), s)])),
  "VA-LT": () => vollausgabeBetrieb(bestand(), SITZ.LT, { freigabePflicht: false }).betrieb,
  "VA-SK": () => vollausgabeBetrieb(bestand(), { nurSicherung: true, mandantId: "m1" }, { freigabePflicht: false }).betrieb,
};
/* Die Kundenrolle liest wie die Leitung (Spalte LT, „ebenso Kundenrolle"). */
const PRUEFSPALTEN = [...SPALTEN.slice(0, 5), "KU", ...SPALTEN.slice(5)];
const matrixSpalte = (s) => (s === "KU" ? "LT" : s);

const sichten = Object.fromEntries(Object.entries(PFADE).map(([k, f]) => {
  const v = f();
  const betrieb = v && Array.isArray(v.mandanten) ? v.mandanten.find((m) => m && m.id === "m1") || null : v;
  return [k, { json: JSON.stringify(v), betrieb }];
}));
const hat = (o, k) => !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
const personIn = (b, id) => (b && Array.isArray(b.personen) ? b.personen.find((p) => p && p.id === id) : null);

/* Sonden: (Sicht) → steht der Wert im Payload? Jeder Marker wird vermerkt;
   am Ende prüft ein Test, dass er im Testbestand wirklich steht — sonst wäre
   „fehlt im Payload" trivial wahr. */
const MARKER = new Set();
const mk = (x) => { MARKER.add(x); return Object.assign((s) => s.json.includes(M(x)), { titel: x }); };
const feld = (pid, f) => Object.assign((s) => hat(personIn(s.betrieb, pid), f), { titel: `${pid}.${f}` });
const wiedereingliederung = (pid) => Object.assign((s) => {
  const p = personIn(s.betrieb, pid);
  return !!p && hat(p.einschraenkungen, "wiedereingliederung");
}, { titel: `${pid}.einschraenkungen.wiedereingliederung` });

const alle = (sonden, s) => sonden.map((f) => [f.titel, f(s)]);
const erwarte = (sonden, s, soll, info) => {
  for (const [name, ist] of alle(sonden, s)) expect(ist, `${info}: ${name}`).toBe(soll);
};

/* ------------------------------------------------------------------------
   Je Zeile der Matrix: die Sonden und, für Zellen mit Text, die Prüfung
   genau dieses Wortlauts. Schlüssel ist der Wortlaut der ersten Spalte.
   ------------------------------------------------------------------------ */
const EIGENE_STEMPEL = { MA: "m0", BR: "r1", SV: "s1", PL: "p1", LT: "l1", KU: "ku1" };
const ZEILEN = {
  "Personendaten für den Plan (Name, Zugehörigkeit, Rolle, Qualifikationen …)": {
    sonden: [mk("NACHNAME-B1"), mk("FUNKTION-B1")] },
  "Personengerüst für die Betreiberabrechnung (Rolle auch im Verlauf, Status, Ein-/Austritt, Zugehörigkeit)": {
    sonden: [mk("ROLLESEIT-B1"), mk("ROLLEVERLAUF-B1"), mk("EINTRITT-B1")],
    /* ¹⁶: Rolle, Status, Ein-/Austritt, Zugehörigkeit ja — Rollenverlauf nicht (fachlich offen). */
    bedingt: { "ohne Rollenverlauf": (s) => {
      expect(mk("EINTRITT-B1")(s), "Eintritt").toBe(true);
      const b1 = personIn(s.betrieb, "b1");
      for (const f of ["id", "rolle", "status", "eintritt", "austritt", "zugehoerigkeit"]) expect(hat(b1, f), f).toBe(true);
      for (const f of ["rolleSeit", "rolleVerlauf"]) expect(hat(b1, f), f).toBe(false);
      expect(mk("ROLLESEIT-B1")(s), "rolleSeit").toBe(false);
      expect(mk("ROLLEVERLAUF-B1")(s), "rolleVerlauf").toBe(false);
    } } },
  "Kontakt: Telefon, Anschrift": { sonden: [mk("TELEFON-B1"), mk("MOBIL-B1"), mk("ANSCHRIFT-B1")] },
  "Kontakt: E-Mail (Kontaktangabe für Planung und Leitung)": { sonden: [mk("EMAIL-B1")] },
  "Notfallkontakt": { sonden: [mk("NOTFALLKONTAKT-B1"), mk("NOTFALL-B1")] },
  "Bank, Steuer, Sozialversicherung, Lohn/Gehalt": {
    sonden: [mk("IBAN-B1"), mk("STEUER-B1"), mk("SVNR-B1"), mk("LOHN-B1"), mk("GEHALT-B1")] },
  "frühere Anmeldeadresse": { sonden: [mk("EMAILVORHER-B1"), mk("EMAILGEAENDERT-B1")] },
  "Gesundheits-/Schutzmerkmale (fremder Bereich)": {
    sonden: [mk("MUTTERSCHUTZ-B1"), mk("SCHWERBEHINDERT-B1"), mk("GEBURTSTAG-B1"), mk("GEBURTSDATUM-B1"),
      mk("NACHTVORSORGE-B1"), mk("SCHUTZ-B1"), mk("WIEDEREINGLIEDERUNG-B1"), mk("EINWILLIGUNG-B1"), feld("b1", "bereitschaftOptOut")] },
  "Gesundheits-/Schutzmerkmale (eigener Bereich der SV)": {
    sonden: [feld("a1", "mutterschutz"), feld("a1", "schwerbehindert"), feld("a1", "geburtstag"),
      feld("a1", "nachtvorsorge"), wiedereingliederung("a1")],
    bedingt: { "nur abgeleitete Einsatzregeln": (s, z) => {
      erwarte(z.sonden, s, false, "Schutzmerkmal");
      const a1 = personIn(s.betrieb, "a1");
      expect(a1.planungsregeln, "planungsregeln").toBeDefined();
      expect(JSON.stringify(a1.planungsregeln)).not.toMatch(/mutterschutz|schwerbehind|wiedereingliederung/i);
    } } },
  "Qualifikationen": {
    sonden: [Object.assign((s) => { const p = personIn(s.betrieb, "b1"); return !!p && (p.qualifikationen || []).includes("pfk"); },
      { titel: "b1.qualifikationen pfk" })] },
  "Qualifikationsnachweise (`qualNachweise`: Datei, Status-Nachweise)": {
    sonden: [mk("DATEI-B1")],
    bedingt: { "nur Qualifikation und Ablauf": (s) => {
      expect(personIn(s.betrieb, "b1").qualNachweise).toEqual([{ qualId: "pfk", ablauf: "2030-01-01" }]);
      expect(mk("DATEI-B1")(s), "Datei").toBe(false);
    } } },
  "Kompetenznachweise (`kompetenzNachweise`)": { sonden: [mk("KOMPETENZ-B1")] },
  "Zuständigkeitsbereich, Verfügbarkeit, operative Einschränkungen (`bereich`, `verfuegbarkeit`, `einschraenkungen` ohne Wiedereingliederung)": {
    sonden: [mk("VERFUEGBARKEIT-B1")] },
  "Konten, Wünsche, Einarbeitung (`stundenuebertrag`, `startsaldo`, `kontobuchungen` – deren Grund nur LT/KD und die Person, `urlaubsanspruch`, `urlaubsanspruchJahr`, `urlaubsuebertrag`, `arbeitszeitverteilung`, `wunschfrei`, `einarbeitung`)": {
    sonden: [mk("STUNDEN-B1"), mk("STARTSALDO-B1"), mk("BUCHUNG-B1"), mk("URLAUB-B1"), mk("URLAUBJAHR-B1"), mk("URLAUBSUEBERTRAG-B1"), mk("WUNSCHFREI-B1"), mk("EINARBEITUNG-B1")] },
  "Zeitraum Schwerbehinderung für den Zusatzurlaub und Urlaub vom früheren Arbeitgeber (`zusatzurlaubSbv`, `urlaubVorarbeitgeber`; lesen und schreiben nur LT, eigene Daten über die Auskunft nach Art. 15)": {
    sonden: [mk("SBV-B1"), mk("VORURLAUB-B1")] },
  "Beschäftigungsmodell und Monatsstundengrenze (`beschaeftigungsmodell`, `stundenGrenzeMonat`)": {
    sonden: [mk("MODELL-B1"), mk("MONATSGRENZE-B1")] },
  "Personalnummer (`personalnummer`, Lohnexport)": { sonden: [mk("PERSONALNUMMER-B1"), mk("FRUEHERE-NR-B1")] },
  "Zuschläge an der Person (`personen[].zuschlaege`) — fachliche Entscheidung offen (Lohnbestandteil?); nicht die Zuschlagsregeln des Betriebs (`zuschlaege` am Betrieb; schreiben nur mit `org.edit`, sonst 403 — `pruefungen/client-sperren-server.test.js`)": { sonden: [mk("ZUSCHLAG-B1")] },
  "Verwaltungsangaben zur Person (`nachweise`, `urlaubshinweis`, `neuerZugang`, `anonymSeit`, `s34aRuht`)": {
    sonden: [mk("NACHWEISE-B1"), mk("URLAUBSHINWEIS-B1"), mk("NEUERZUGANG-B1"), mk("ANONYMSEIT-B1"), mk("S34ARUHT-B1")] },
  "Einstellungen der Anwendung an der Person (`weckzeit`, `benachrichtigung`, `thema`, `glasIntensitaet`, `dichte`, `kontrastmodus`, `feldmodus`, `tour`, `einfuehrung`, `handbuch`, `startansicht`, `wenigerBewegung`)": {
    sonden: [mk("EINSTELLUNG-weckzeit-B1"), mk("EINSTELLUNG-glasIntensitaet-B1"), mk("EINSTELLUNG-wenigerBewegung-B1")] },
  "Zeiterfassung (fremd; Grund)": { sonden: [mk("ERF-ZEIT-B1"), mk("ERF-GRUND-B1")] },
  "Stempeldaten, Ortsurteil (seit Geo V1 `geoStart`/`geoEnde`: Status, gerundete Entfernung, Genauigkeit, Referenzstandort; nie Koordinaten)": {
    sonden: [mk("ORTSURTEIL-B1"), mk("GEO-B1")] },
  "Einsatzorte (`einsatzorte`: Name, Koordinate, Umkreis; WP-20)": {
    sonden: [mk("EINSATZORT-NAME"), mk("EINSATZORT-LAT"), mk("EINSATZORT-LON"), mk("EINSATZORT-UMKREIS"),
      mk("EINSATZORTE-AM"), mk("EINSATZORTE-VON")] },
  "Stempeldaten der eigenen Person (für die eigene Zeiterfassung)": {
    sondenFuer: (spalte) => (EIGENE_STEMPEL[spalte] ? [mk(`STEMPEL-EIGEN-${EIGENE_STEMPEL[spalte]}`)]
      : Object.values(EIGENE_STEMPEL).map((id) => mk(`STEMPEL-EIGEN-${id}`))) },
  "Monatsabschluss: Status je Monat (`monatsabschluss`, nur „abgeschlossen“)": {
    sonden: [Object.assign((s) => !!(s.betrieb && s.betrieb.monatsabschluss && s.betrieb.monatsabschluss["2026-09"]
      && s.betrieb.monatsabschluss["2026-09"].abgeschlossen === true), { titel: "monatsabschluss 2026-09 abgeschlossen" })] },
  "Monatsabschluss: Wer, Wann, Grund, Verlauf, Prüfsumme, abgewiesene Stempel": {
    sonden: [mk("ABSCHLUSS-AM"), mk("ABSCHLUSS-WER"), mk("ABSCHLUSS-ABDRUCK"), mk("ABSCHLUSS-GRUND"), mk("ABSCHLUSS-ABGEWIESEN")] },
  "Monatsabschluss: eingefrorenes Ist fremder Personen (`istEingefroren`, je Tag Dienst, Dauer, Abwesenheitsart)": {
    sonden: [mk("FREEZE-STD-B1"), mk("FREEZE-ART-B1"), mk("FREEZE-K-B1"), mk("FREEZE-UE-B1"), mk("FREEZE-NM-B1"), mk("FREEZE-G-B1"),
      mk("FREEZE-BR-B1")] },
  "Abwesenheiten mit Anmerkung": {
    sonden: [mk("ABW-ID-B1"), mk("ABW-NOTIZ-B1"), mk("ABW-URLAUB-ID-B1"), mk("ABW-URLAUB-NOTIZ-B1")],
    /* Auflage B2: Krankheit und jede andere Kategorie werden zu „abwesend";
       Urlaub und frei bleiben als solche lesbar (bisheriger Stand, sicht.mjs
       abwesenheiten). Keine Anmerkung. */
    bedingt: { "„abwesend\" (Urlaub/frei offen)": (s) => {
      expect(mk("ABW-NOTIZ-B1")(s), "Anmerkung").toBe(false);
      expect(mk("ABW-URLAUB-NOTIZ-B1")(s), "Anmerkung zum Urlaub").toBe(false);
      const art = (id) => ((s.betrieb.abwesenheiten || []).find((x) => x.id === M(id)) || {}).art;
      expect(art("ABW-ID-B1"), "krank").toBe("abwesend");
      expect(art("ABW-URLAUB-ID-B1"), "urlaub").toBe("urlaub");
      /* F1: auch im eigenen Bereich der SV keine neuen Arten im Klartext. */
      for (const [i, x] of ["mutterschutz", "pflegezeit", "familienpflegezeit", "elternzeit", "arbeitsverhinderung", "berufsschule"].entries()) {
        const e = (s.betrieb.abwesenheiten || []).find((y) => y.id === `ab-a1-neu${i}`);
        expect(e && e.art, x).toBe("abwesend");
      }
      expect(JSON.stringify(s.betrieb.abwesenheiten)).not.toMatch(/mutterschutz|pflegezeit|elternzeit|arbeitsverhinderung|berufsschule/);
    } } },
  "Krankmeldungen in Bearbeitung (`krankmeldungen`: Zeitraum, Anmerkung, Status, Verlauf; RB-2)": {
    sonden: [mk("KM-ID-B1"), mk("KM-NOTIZ-B1"), mk("KM-VERLAUF-B1")],
    bedingt: {
      "nur eigene, ohne Verlauf": (s) => {
        for (const x of ["KM-ID-B1", "KM-NOTIZ-B1", "KM-VERLAUF-B1", "KM-NOTIZ-A1", "KM-VERLAUF-A1", "KM-VERLAUF-M0"]) expect(mk(x)(s), x).toBe(false);
        expect(mk("KM-NOTIZ-M0")(s), "eigene Anmerkung").toBe(true);
        expect((s.betrieb.krankmeldungen || []).map((f) => f.id)).toEqual(["km-m0"]);
      },
      "nur eigener Bereich, ohne Anmerkung und Verlauf": (s) => {
        for (const x of ["KM-ID-B1", "KM-NOTIZ-B1", "KM-VERLAUF-B1", "KM-NOTIZ-A1", "KM-VERLAUF-A1", "KM-NOTIZ-M0"]) expect(mk(x)(s), x).toBe(false);
        expect((s.betrieb.krankmeldungen || []).map((f) => f.id).sort()).toEqual(["km-a1", "km-m0"]);
        expect((s.betrieb.krankmeldungen || []).find((f) => f.id === "km-a1")).toEqual({ id: "km-a1", personId: "a1", von: tag(1), bis: tag(2), status: "vorlaeufig_bestaetigt" });
      },
    } },
  "Anträge (fremd)": {
    sonden: [mk("ANTRAG-URLAUB-B1"), mk("ANTRAG-TAUSCH-B1")],
    bedingt: { "nur offene Tauschgesuche": (s) => {
      expect(mk("ANTRAG-URLAUB-B1")(s), "Urlaubsantrag").toBe(false);
      expect(mk("ANTRAG-TAUSCH-B1")(s), "offenes Tauschgesuch").toBe(true);
    } } },
  "Nachrichten anderer": { sonden: [mk("NACHRICHT-B1")] },
  "Notrufe anderer": {
    sonden: [mk("NOTRUF-B1"), mk("NOTRUF-AN-SV"), mk("NOTRUF-BEREICH")],
    bedingt: { "nur Bereich und an sie": (s) => {
      expect(mk("NOTRUF-B1")(s), "fremder Notruf").toBe(false);
      expect(mk("NOTRUF-AN-SV")(s), "an sie gerichtet").toBe(true);
      expect(mk("NOTRUF-BEREICH")(s), "aus dem Bereich").toBe(true);
    } } },
  "Bereiche an der Einheit (`einheiten[].bereiche`: Name, Soll je Dienstart; Branchenmodul Bereichsplan)": { sonden: [mk("BEREICH-NAME-E1")] },
  "Bedarf je Einheit (`einheiten[].bedarf`: Tageswerte je Dienstart; E-15, `server/lib/einheitsbedarf.mjs`)": {
    sonden: [mk("BEDARF-E1"), mk("BEDARF-E2")],
    bedingt: { "nur eigene Einheit": (s) => {
      expect(mk("BEDARF-E1")(s), "eigene Einheit").toBe(true);
      expect(mk("BEDARF-E2")(s), "fremde Einheit").toBe(false);
    } } },
  "Objekte und Posten (`objekte`: Name, Sollbesetzung, verlangte Qualifikationen; Branchenmodul Posten) — Sicht der Beschäftigten fachlich offen": {
    sonden: [mk("OBJEKT-EIGEN-M0"), mk("OBJEKT-FREMD-B1"), mk("OBJEKT-BEREICH-A1"), mk("OBJEKT-OHNE-EINTEILUNG")],
    bedingt: {
      "nur eingeteilte Objekte": (s) => {
        expect(mk("OBJEKT-EIGEN-M0")(s), "Objekt der eigenen Einteilung").toBe(true);
        for (const x of ["OBJEKT-FREMD-B1", "OBJEKT-BEREICH-A1", "OBJEKT-OHNE-EINTEILUNG"]) expect(mk(x)(s), x).toBe(false);
      },
      "nur Objekte mit Einteilung im eigenen Bereich": (s) => {
        expect(mk("OBJEKT-EIGEN-M0")(s), "Kollege im Bereich").toBe(true);
        expect(mk("OBJEKT-BEREICH-A1")(s), "Kollegin im Bereich").toBe(true);
        for (const x of ["OBJEKT-FREMD-B1", "OBJEKT-OHNE-EINTEILUNG"]) expect(mk(x)(s), x).toBe(false);
      },
    } },
  "Einteilung auf Posten (`postenPlan`; Branchenmodul Posten)": planZeile("postenPlan"),
  "Zuordnung zu Bereichen (`bereichsPlan`; Branchenmodul Bereichsplan)": planZeile("bereichsPlan"),
  "Tageszuordnung zum Einsatzbereich (`einsatzbereiche`: Person und Tag → Einheit; E-15, außerhalb des Entwurfsmodells)": (() => {
    const z = planZeile("einsatzbereiche");
    const b1 = z.sonden[2];
    const wert = (s, k) => (s.betrieb.einsatzbereiche || {})[`${k}|${tag(1)}`];
    return { sonden: z.sonden, bedingt: { "nur eigene": z.bedingt["nur eigene"],
      /* W13 M-1, Fall B: Kollegin aus dem eigenen Bereich (und Springer), anderswo eingesetzt, nur als Marker — nie die fremde Einheit. */
      "eigene Einheit; eigener Bereich und Springer anderswo ohne Einheit": (s) => {
        expect(wert(s, "m0"), "in die eigene Einheit").toBe("e1");
        expect(wert(s, "a1"), "Kollegin, anderswo eingesetzt").toBe(EINSATZ_ANDERE);
        /* W14 L-2: Fall B — der Springer aus dem Pool, anderswo eingesetzt, ebenfalls nur als Marker. */
        expect(wert(s, "sp1"), "Springer, anderswo eingesetzt").toBe(EINSATZ_ANDERE);
        expect(b1(s), "fremd").toBe(false);
        expect(JSON.stringify(s.betrieb.einsatzbereiche || {}), "fremde Einheit").not.toContain('"e2"');
      } } };
  })(),
  /* WP-19 Rechte: Wachbuch, Bereitschaft, Funktionsdienst, Rotation, Pflegeniveaus. */
  "Wachbuch (`wachbuch`: Einträge mit Objekt, Uhrzeit, Art, Text; Branchenmodul Wachbuch) — Sicht fachlich offen (WB-2)": {
    sonden: [mk("WACHBUCH-EIGEN-M0"), mk("WACHBUCH-BEREICH-A1"), mk("WACHBUCH-FREMD-B1"), mk("WACHBUCH-OHNE-EINHEIT")],
    bedingt: {
      "nur eigene Einträge": (s) => {
        expect(mk("WACHBUCH-EIGEN-M0")(s), "selbst verfasst").toBe(true);
        for (const x of ["WACHBUCH-BEREICH-A1", "WACHBUCH-FREMD-B1", "WACHBUCH-OHNE-EINHEIT"]) expect(mk(x)(s), x).toBe(false);
      },
      "nur eigene Einheit": (s) => {
        for (const x of ["WACHBUCH-EIGEN-M0", "WACHBUCH-BEREICH-A1"]) expect(mk(x)(s), x).toBe(true);
        for (const x of ["WACHBUCH-FREMD-B1", "WACHBUCH-OHNE-EINHEIT"]) expect(mk(x)(s), x).toBe(false);
      },
    } },
  "Bereitschaftsdienste (`bereitschaft`: Dienst je Person und Tag; Branchenmodul Bereitschaftsdienst) — vorläufig": {
    sonden: [mk("BEREITSCHAFT-M0"), mk("BEREITSCHAFT-S1"), mk("BEREITSCHAFT-A1"), mk("BEREITSCHAFT-B1")],
    bedingt: {
      "nur eigene": (s) => { expect(mk("BEREITSCHAFT-M0")(s), "eigene").toBe(true); for (const x of ["S1", "A1", "B1"]) expect(mk(`BEREITSCHAFT-${x}`)(s), x).toBe(false); },
      "nur die eigene Person": (s) => { expect(mk("BEREITSCHAFT-S1")(s), "eigene").toBe(true); for (const x of ["M0", "A1", "B1"]) expect(mk(`BEREITSCHAFT-${x}`)(s), x).toBe(false); },
    } },
  "Bereitschaftsstufen (`bereitschaftStufen`: Anrechnungsfaktoren; Branchenmodul Bereitschaftsdienst) — vorläufig": { sonden: [mk("BEREITSCHAFTSSTUFE-NAME")] },
  "Einteilung auf Funktionsbereiche (`funktionsPlan`; Branchenmodul Funktionsdienst)": planZeile("funktionsPlan"),
  "Funktionsbereiche (`funktionsbereiche`: Name, Soll, Qualifikationen; Branchenmodul Funktionsdienst) — vorläufig": { sonden: [mk("FUNKTIONSBEREICH-NAME")] },
  "Rotationen (`rotationen`: Einsatz, Zugehörigkeitswechsel, Ziel; Branchenmodul Rotation) — tagesgenaue Sicht offen (RO-3)": {
    sonden: [mk("ROTATION-M0"), mk("ROTATION-S1"), mk("ROTATION-A1"), mk("ROTATION-B1")],
    bedingt: {
      "nur eigene Einträge": (s) => { expect(mk("ROTATION-M0")(s), "eigene").toBe(true); for (const x of ["S1", "A1", "B1"]) expect(mk(`ROTATION-${x}`)(s), x).toBe(false); },
      "nur die eigene Person": (s) => { expect(mk("ROTATION-S1")(s), "eigene").toBe(true); for (const x of ["M0", "A1", "B1"]) expect(mk(`ROTATION-${x}`)(s), x).toBe(false); },
    } },
  "Interne Vorgaben (`vorgaben`: Name, Beschreibung, Regelart und Parameter, Geltung, Zeitraum, Stärke, Priorität, Grundlage, Ausnahmen, Status, Wann/Wer/Version; WP-I4)": {
    sonden: [mk("VORGABE-NAME"), mk("VORGABE-PERSON"), mk("VORGABE-PARAMETER"), mk("VORGABE-AUSNAHME"), mk("VORGABE-VON")],
    bedingt: {
      "ohne Personenbezug und Wer": (s) => {
        expect(mk("VORGABE-NAME")(s), "Name").toBe(true);
        expect(mk("VORGABE-PARAMETER")(s), "Parameter").toBe(true);
        for (const x of ["PERSON", "AUSNAHME", "VON"]) expect(mk(`VORGABE-${x}`)(s), x).toBe(false);
      },
    } },
  "Anheftungen (`angeheftet`: Einteilung je Person und Tag, Wann, Rolle, Aufhebe-Vermerk; WP-I7)": {
    sonden: [mk("ANH-AM-M0"), mk("ANH-ROLLE-M0"), mk("ANH-AM-B1"), mk("ANH-ROLLE-B1")],
    bedingt: {
      /* WP-I7 Teil 7: nur das Kennzeichen an der eigenen Einteilung, ohne Wann/Rolle, ohne fremde, nie die Karte. */
      "nur Hinweis „Fest eingeplant“ an eigenen Einteilungen": (s, def) => {
        for (const [name, ist] of alle(def.sonden, s)) expect(ist, name).toBe(false);
        expect(hat(s.betrieb, "angeheftet"), "keine Karte").toBe(false);
        expect(s.betrieb.festEingeplant).toEqual({ [`m0|${tag(1)}`]: true });
      },
    } },
  "Pflegeniveaus (`pflegeNiveaus`: Niveaus je Betrieb; Branchenmodul Pflegequalifikation) — vorläufig": { sonden: [mk("PFLEGENIVEAU-NAME")] },
  "Schichtmodelle und Zuordnungen je Person (`schichtmodelle`: Name, Zyklustage, Wann/Wer/Version; `schichtmodellZuordnungen` an der Person: Modell, Gültigkeit, Versatz, Wann/Wer/Version; IMP-6 Teil 2)": {
    /* IMP-6 Q4 (Betreiberentscheidung 2026-11-14): Die eigene Person (Beschäftigte, Schichtverantwortung) sieht ihre
       Zuordnungen und deren Modelle ohne Wann/Wer/Version; der Betriebsrat auch an der eigenen Person nichts (r1). */
    sonden: [mk("SCHICHTMODELL-NAME"), mk("SCHICHTMODELL-VON"), mk("SMZ-VON-B1"), feld("b1", "schichtmodellZuordnungen"),
      mk("SCHICHTMODELL-NAME-R1"), mk("SCHICHTMODELL-VON-R1"), mk("SMZ-VON-R1"), feld("r1", "schichtmodellZuordnungen")],
    bedingt: Object.fromEntries([["nur eigene, ohne Stempel", ["M0", "m0"]], ["nur die eigene Person, ohne Stempel", ["S1", "s1"]]]
      .map(([wortlaut, [x, pid]]) => [wortlaut, (s, def) => {
        expect(mk(`SCHICHTMODELL-NAME-${x}`)(s), "eigenes Modell").toBe(true);
        expect(feld(pid, "schichtmodellZuordnungen")(s), "eigene Zuordnung").toBe(true);
        expect(personIn(s.betrieb, pid).schichtmodellZuordnungen, "eigene ohne Stempel")
          .toEqual([{ id: `z-${x}`, modellId: `sm-${x}`, gueltigAb: "2026-01-01", gueltigBis: null }]);
        for (const y of [`SMZ-VON-${x}`, `SCHICHTMODELL-VON-${x}`]) expect(mk(y)(s), y).toBe(false);
        const andere = ["M0", "S1"].filter((z) => z !== x);
        for (const z of andere) for (const y of [`SCHICHTMODELL-NAME-${z}`, `SMZ-VON-${z}`]) expect(mk(y)(s), y).toBe(false);
        for (const [name, ist] of alle(def.sonden, s)) expect(ist, `fremd/Betriebsrat: ${name}`).toBe(false);
      }])) },
  /* WP-19.0 (²⁹): Moduleinstellungen in `einstellungen`. */
  "Branchenmodule: Schalter, Parameter, Zeitpunkte (`einstellungen.branchenmodule`: `an`, `parameter`, `geaendertAm`, `mitbestimmung.bestaetigtAm`)": {
    sonden: [mk("MODUL-AM"), mk("MB-AM"), Object.assign((s) => {
      const e = s.betrieb && s.betrieb.einstellungen;
      return !!e && !!e.branchenmodule && hat(e.branchenmodule.wachbuch, "an");
    }, { titel: "branchenmodule.wachbuch.an" })] },
  "Branchenmodule: wer geschaltet, bestätigt oder geprüft hat, Grundlage der Mitbestimmung, Modulprotokoll (`geaendertVon`, `mitbestimmung.grundlage`/`bestaetigtVon`, `regelwerte[].geprueftVon`/`geaendertVon`, `einstellungen.modulprotokoll`)": {
    sonden: [mk("MODUL-VON"), mk("MB-GRUNDLAGE"), mk("MB-VON"), mk("RW-VON"), mk("RW-AENDERER"), mk("PROTOKOLL-VON"), mk("PROTOKOLL-GRUNDLAGE")] },
  "Betriebliche Regelwerte (`einstellungen.regelwerte`: Wert, Quelle, Fundstelle, Fassung, Gültigkeit, Prüfstatus, Stufe, Prüf- und Änderungszeitpunkt)": {
    sonden: [mk("RW-QUELLE"), mk("RW-AM")] },
  "Dienstbuch": einheitZeile("DIENSTBUCH"),
  "Übergaben": einheitZeile("UEBERGABE"),
  "Tagesnotizen (`notizen` „tag|…\")": einheitZeile("TAGESNOTIZ"),
  "`tagesnotizen` (totes Feld, keine Ansicht)": { sonden: [mk("TOTFELD")] },
  "Personennotizen (`notizen` „person|…\"; Notiz der Leitung `notiz` an der Person)": {
    sonden: [mk("PERSONENNOTIZ-B1"), mk("LEITUNGSNOTIZ-B1"), mk("NOTIZEN-AN-B1")] },
  "Ausschreibungen: Kopf (Tag, Dienst, Status, verantwortende Einheit)": { sonden: [mk("AUSSCHREIBUNG-KOPF")] },
  "Ausschreibungen: Bewerbungen anderer": {
    sonden: [mk("BEWERBUNG-FREMD"), mk("BEWERBUNG-E1")],
    bedingt: {
      "nur eigene": (s) => {
        expect(mk("BEWERBUNG-FREMD")(s)).toBe(false);
        expect(mk("BEWERBUNG-E1")(s)).toBe(false);
        expect(mk("BEWERBUNG-EIGEN-MA")(s), "eigene Bewerbung").toBe(true);
      },
      "nur bei Ausschreibung der eigenen Einheit": (s) => {
        expect(mk("BEWERBUNG-FREMD")(s), "Ausschreibung ohne Einheit").toBe(false);
        expect(mk("BEWERBUNG-E1")(s), "Ausschreibung der eigenen Einheit").toBe(true);
      },
    } },
  "Selbstplanung: Einträge anderer samt `hinweise`": {
    sonden: [mk("SP-HINWEIS-B1"), mk("SP-HINWEIS-A1")],
    bedingt: {
      "nur Tag und Dienst": (s) => {
        const e = (s.betrieb.selbstplanung || [])[0].eintraege;
        expect(e).toHaveLength(2);
        for (const x of e) expect(Object.keys(x).sort()).toEqual(["datum", "dienstId"]);
      },
      "nur eigener Bereich am Tag": (s) => {
        expect(mk("SP-HINWEIS-A1")(s), "Bereich").toBe(true);
        expect(mk("SP-HINWEIS-B1")(s), "fremd").toBe(false);
        const fremd = (s.betrieb.selbstplanung || [])[0].eintraege.find((x) => !x.personId);
        expect(Object.keys(fremd).sort()).toEqual(["datum", "dienstId"]);
      },
    } },
  "Selbstplanung: nicht übernommene Einträge (`nichtUebernommen`) und unbekannte Felder am Rundenkopf": {
    sonden: [mk("NU-GRUND-B1"), mk("NU-GRUND-A1"), mk("NU-GRUND-M0"), mk("RUNDENKOPF-UNBEKANNT")],
    bedingt: {
      "nur eigene": (s) => {
        const r = (s.betrieb.selbstplanung || [])[0];
        expect(r.nichtUebernommen).toEqual([{ personId: "m0", datum: tag(1), dienstId: "F", grund: "befund" }]);
        for (const x of ["NU-GRUND-B1", "NU-GRUND-A1", "NU-GRUND-M0", "RUNDENKOPF-UNBEKANNT"]) expect(mk(x)(s), x).toBe(false);
      },
      "nur eigener Bereich am Tag": (s) => {
        const r = (s.betrieb.selbstplanung || [])[0];
        /* a1 und m0 gehören zum Bereich e1, b1 nicht. */
        expect(r.nichtUebernommen).toEqual([{ personId: "a1", datum: tag(1), dienstId: "F", grund: "befund" },
          { personId: "m0", datum: tag(1), dienstId: "F", grund: "befund" }]);
        for (const x of ["NU-GRUND-B1", "NU-GRUND-A1", "NU-GRUND-M0", "RUNDENKOPF-UNBEKANNT"]) expect(mk(x)(s), x).toBe(false);
      },
    } },
  "Bestätigungsprotokoll (`bestaetigungen`: bewusst bestätigte Abweichungen)": {
    sonden: [mk("BEST-BEFUND-B1"), mk("BEST-SCHUTZ-B1"), mk("BEST-GRUND-B1"), mk("BEST-DURCH-B1"),
      mk("BEST-BEFUND-A1"), mk("BEST-DURCH-A1")],
    bedingt: {
      "nur Zählwerte je Monat, Regel und Stufe": (s) => {
        /* Nachprüfung WP-10 (M1-Rest): keine Einträge — nur Zählwerte, unter 5
           als „<5“ (k = 5 seit 2026-11-29, vorher „<3“); keine Kennung, keine Aktion, keine Rolle, kein Wortlaut. */
        /* W211 (N-09 b/c, Betreiberentscheidung 06.12.2026): Zähler gibt es nur für abschließende Monate (abgeschlossen, Frist vorbei,
           nie wiedergeöffnet); im Probebestand ist kein Monat abgeschlossen, also keine Zeile — und erst recht keine Kennung, Aktion,
           Rolle oder Wortlaut. Das Zählformat und die „<5“-Grenze pinnen datenschutz-schutz.test.js und w211-bestaetigungszaehler.test.js. */
        expect(s.betrieb.bestaetigungen || []).toEqual([]);
        /* G2 (Opus W211): Mit abgeschlossenem Monat und abgelaufener Frist stehen die Zählwerte wieder, unter 5 als „<5“. */
        const monat = tag(1).slice(0, 7), g = bestand();
        g.mandanten[0].monatsabschluss[monat] = { abgeschlossen: true, am: "2026-01-02T00:00:00.000Z", verlauf: [{ art: "abschluss" }] };
        vi.useFakeTimers({ now: new Date(`${tagePlus(HEUTE, 120)}T10:00:00Z`), toFake: ["Date"] });
        let z; try { z = bestandFuerRolle(g, SITZ.BR).mandanten[0].bestaetigungen; } finally { vi.useRealTimers(); }
        expect(z).toEqual([
          { monat, regel: "schutz", stufe: "recht", anzahl: "<5" },
          { monat, regel: "sonstiges", stufe: "achtung", anzahl: "<5" },
          { monat, regel: "sonstiges", stufe: "recht", anzahl: "<5" }]);
        for (const x of ["BEST-DURCH-B1", "BEST-DURCH-A1", "BEST-GRUND-B1", "BEST-BEFUND-B1", "BEST-BEFUND-A1", "BEST-SCHUTZ-B1"])
          expect(mk(x)(s), x).toBe(false);
      },
      "nur eigener Bereich am Tag": (s) => {
        expect((s.betrieb.bestaetigungen || []).map((b) => b.id)).toEqual(["bs-a1"]);
        expect(mk("BEST-BEFUND-A1")(s), "Bereich").toBe(true);
        expect(mk("BEST-DURCH-A1")(s), "Bereich").toBe(true);
        for (const x of ["BEST-BEFUND-B1", "BEST-SCHUTZ-B1", "BEST-GRUND-B1", "BEST-DURCH-B1"])
          expect(mk(x)(s), `fremd: ${x}`).toBe(false);
      },
    } },
  "Kalendergeheimnis, -verweis, -stand": { sonden: [mk("KALGEHEIM-B1"), mk("KALVERWEIS-B1"), mk("KALSTAND-B1")] },
  "Push-Schlüssel, Zustelleinstellungen": { sonden: [mk("PUSH-B1"), mk("ZUSTELLUNG-B1")] },
  "Adressänderungen im Betrieb": { sonden: [mk("ADRESSE-ALT"), mk("ADRESSE-NEU")] },
  /* Dazu die eingefrorenen Lohnarten im Verzeichnis „*|JJJJ-MM“ (`la`, WP-16 Nachtrag vierter Review N-4). */
  "Lohnarten": { sonden: [mk("LOHNART"), mk("FREEZE-LA")] },
  "Betriebsprotokoll": { sonden: [mk("BETRIEBSPROTOKOLL")] },
  "Billing: Preisgrundlage des eigenen Betriebs (`tarif`, `preisgestaltung`, `rabattGrund`, `preisversion`, `preisversionZustimmungen`; keine Tarifkopie, W14 I-1) — nur lesend, für die Kostenanzeige (B2)": {
    sonden: [mk("KONDITION"), mk("RABATTGRUND"),
      Object.assign((s) => hat(s.betrieb, "tarif"), { titel: "tarif" })] },
  "Billing: Zustimmungen und Grundlagen zu Paketen (`paketZustimmungen`, `paketGrundlage`) — nur Betreiber; Leitung und Kundenrolle bekommen vom Pilot nur `seit`/`bis`": {
    sonden: [mk("ZUSTIMMUNG-VON"), mk("GRUNDLAGE-NOTIZ"), mk("PILOT-GRUND"), mk("PILOT-VON")] },
  "Billing: übriger Vertrag, Rechnungsangaben, USt-ID": {
    sonden: [mk("USTID"), mk("KONTAKT"), mk("KONTAKTNAME"), mk("FIRMENANSCHRIFT")] },
  "Betreiberfelder: Raumkennung, Firmenstamm, Preisliste, Selbststarts": {
    /* W14 I-1: auch der Eintrag des eigenen Tarifs geht nur noch an den Betreiber (die Kopie bestimmt keinen Preis). */
    sonden: [mk("RAUMKENNUNG"), mk("BETREIBERSTAMM"), mk("PREISLISTE-ANDERE"), mk("PREISLISTE-EIGEN"), mk("SELBSTSTART")] },
  "Betriebsnotiz `notiz` (keine Oberfläche liest sie)": { sonden: [mk("BETRIEBSNOTIZ")] },
  "`session` ganz oben im Bestand — Legacy-Feld, kein Bestandsfeld mehr": { sonden: [mk("SESSION-OBEN")] },
  "`session` am Betrieb (`mandanten[].session`) — Legacy-Feld, kein Bestandsfeld mehr": { sonden: [mk("SESSION-BETRIEB")] },
  "Rechnungen (eigener und anderer Betriebe)": { sonden: [mk("RECHNUNG-EIGEN"), mk("RECHNUNG-FREMD")] },
  "Betreiberprotokoll": { sonden: [mk("BETREIBERPROTOKOLL")] },
  "andere Betriebe des Raums": {
    sonden: [mk("FREMDBETRIEB")],
    bedingt: { "✓ (gekürzt)": (s) => {
      expect(mk("FREMDBETRIEB")(s), "anderer Betrieb").toBe(true);
      expect(mk("FREMD-IBAN")(s), "Bankdaten im anderen Betrieb").toBe(false);
      expect(mk("FREMD-NACHNAME")(s), "Namen im anderen Betrieb").toBe(false);
    } } },
  "unbekannte neue Felder (Person, Betrieb, oben)": {
    sonden: [mk("UNBEKANNT-PERSON"), mk("UNBEKANNT-BETRIEB"), mk("UNBEKANNT-OBEN")] },
};
/* Einteilungen „Person|Tag": m0 (eigene Person der Beschäftigten), a1 (Bereich der SV), b1 (fremd). */
function planZeile(feldName) {
  const schl = (k) => Object.assign((s) => hat(s.betrieb[feldName], `${k}|${tag(1)}`), { titel: `${feldName}.${k}` });
  const [m0, a1, b1] = [schl("m0"), schl("a1"), schl("b1")];
  return {
    sonden: [m0, a1, b1],
    bedingt: {
      "nur eigene": (s) => { expect(m0(s), "eigene").toBe(true); expect(a1(s), "Kollegin").toBe(false); expect(b1(s), "fremd").toBe(false); },
      "nur eigener Bereich am Tag": (s) => { expect(m0(s), "Bereich").toBe(true); expect(a1(s), "Bereich").toBe(true); expect(b1(s), "fremd").toBe(false); },
    },
  };
}
/* Dienstbuch, Übergaben, Tagesnotizen: fremde Einheit, ohne Einheit, eigene Einheit (e1). */
function einheitZeile(name) {
  return {
    sonden: [mk(`${name}-E2`), mk(`${name}-OHNE`), mk(`${name}-E1`)],
    bedingt: { "nur eigene Einheit": (s) => {
      expect(mk(`${name}-E2`)(s), "fremde Einheit").toBe(false);
      expect(mk(`${name}-OHNE`)(s), "ohne Einheit").toBe(false);
      expect(mk(`${name}-E1`)(s), "eigene Einheit").toBe(true);
    } },
  };
}

/* ------------------------------------------------------------------------
   Auflage B3: Jedes Personenfeld (PERSONENFELDER) gehört zu genau einer
   Zeile. Die Zelle prüft dann zusätzlich, ob das Feld an b1 in der Antwort
   steht. Ein neues Feld ohne Zuordnung macht den Test rot. Ausgenommen sind
   nur die abgeleiteten Felder (sichtbereich, planungsregeln): Sie entstehen
   in der Antwort und werden beim Schreiben entfernt, nie gespeichert.
   ------------------------------------------------------------------------ */
const FELD_ZEILE = {
  "Personendaten für den Plan (Name, Zugehörigkeit, Rolle, Qualifikationen …)":
    ["vorname", "nachname", "funktion", "imSchichtdienst", "schichtdienstAb", "springer", "teilzeit", "wochenstunden", "anonym", "unterbrechungen"],
  "Personengerüst für die Betreiberabrechnung (Rolle auch im Verlauf, Status, Ein-/Austritt, Zugehörigkeit)":
    ["id", "rolle", "status", "eintritt", "austritt", "zugehoerigkeit", "rolleSeit", "rolleVerlauf"],
  "Kontakt: Telefon, Anschrift": ["telefon", "mobil", "anschrift"],
  "Kontakt: E-Mail (Kontaktangabe für Planung und Leitung)": ["email"],
  "Notfallkontakt": ["notfallkontakt", "notfall"],
  "Bank, Steuer, Sozialversicherung, Lohn/Gehalt": ["iban", "steuerId", "sozialversicherung", "lohn", "gehalt"],
  "frühere Anmeldeadresse": ["emailVorher", "emailGeaendert"],
  "Gesundheits-/Schutzmerkmale (fremder Bereich)":
    ["mutterschutz", "schwerbehindert", "geburtstag", "geburtsdatum", "nachtvorsorge", "schutz", "mutterschutzEinwilligungen", "bereitschaftOptOut"],
  "Qualifikationen": ["qualifikationen"],
  "Qualifikationsnachweise (`qualNachweise`: Datei, Status-Nachweise)": ["qualNachweise"],
  "Kompetenznachweise (`kompetenzNachweise`)": ["kompetenzNachweise"],
  "Zuständigkeitsbereich, Verfügbarkeit, operative Einschränkungen (`bereich`, `verfuegbarkeit`, `einschraenkungen` ohne Wiedereingliederung)":
    ["bereich", "verfuegbarkeit", "einschraenkungen"],
  "Konten, Wünsche, Einarbeitung (`stundenuebertrag`, `startsaldo`, `kontobuchungen` – deren Grund nur LT/KD und die Person, `urlaubsanspruch`, `urlaubsanspruchJahr`, `urlaubsuebertrag`, `arbeitszeitverteilung`, `wunschfrei`, `einarbeitung`)":
    ["stundenuebertrag", "startsaldo", "kontobuchungen", "urlaubsanspruch", "urlaubsanspruchJahr", "urlaubsuebertrag", "urlaubFrueher", "arbeitszeitverteilung", "wunschfrei", "einarbeitung"],
  "Beschäftigungsmodell und Monatsstundengrenze (`beschaeftigungsmodell`, `stundenGrenzeMonat`)":
    ["beschaeftigungsmodell", "stundenGrenzeMonat"],
  "Personalnummer (`personalnummer`, Lohnexport)": ["personalnummer", "frueherePersonalnummern"],   // W204: frühere Nummern (Serverfeld) wie die Nummer
  "Zuschläge an der Person (`personen[].zuschlaege`) — fachliche Entscheidung offen (Lohnbestandteil?); nicht die Zuschlagsregeln des Betriebs (`zuschlaege` am Betrieb; schreiben nur mit `org.edit`, sonst 403 — `pruefungen/client-sperren-server.test.js`)": ["zuschlaege"],
  "Verwaltungsangaben zur Person (`nachweise`, `urlaubshinweis`, `neuerZugang`, `anonymSeit`, `s34aRuht`)":
    ["nachweise", "urlaubshinweis", "neuerZugang", "anonymSeit", "s34aRuht"],
  "Einstellungen der Anwendung an der Person (`weckzeit`, `benachrichtigung`, `thema`, `glasIntensitaet`, `dichte`, `kontrastmodus`, `feldmodus`, `tour`, `einfuehrung`, `handbuch`, `startansicht`, `wenigerBewegung`)":
    ["weckzeit", "benachrichtigung", "thema", "glasIntensitaet", "dichte", "kontrastmodus", "feldmodus", "tour", "einfuehrung", "handbuch",
      "startansicht", "wenigerBewegung"],
  "Personennotizen (`notizen` „person|…\"; Notiz der Leitung `notiz` an der Person)": ["notiz", "notizen"],
  "Kalendergeheimnis, -verweis, -stand": ["kalenderGeheim", "kalenderVerweis", "kalenderStand"],
  "Push-Schlüssel, Zustelleinstellungen": ["pushSchluessel", "zustellung"],
  "Schichtmodelle und Zuordnungen je Person (`schichtmodelle`: Name, Zyklustage, Wann/Wer/Version; `schichtmodellZuordnungen` an der Person: Modell, Gültigkeit, Versatz, Wann/Wer/Version; IMP-6 Teil 2)": ["schichtmodellZuordnungen"],
};
const feldSonden = (klasse) => (FELD_ZEILE[klasse] || []).map((f) => feld("b1", f));

/* ------------------------------------------------------------------------
   Die Prüfung
   ------------------------------------------------------------------------ */
const ZEILEN_MD = matrixZeilen();

describe("Auflage B3: jedes Personenfeld gehört zu genau einer Matrixzeile", () => {
  const zuordnung = Object.entries(FELD_ZEILE).flatMap(([z, felder]) => felder.map((f) => [f, z]));
  it("jedes Feld aus PERSONENFELDER ist zugeordnet (außer den abgeleiteten)", () => {
    const zugeordnet = new Set(zuordnung.map(([f]) => f));
    const ohne = PERSONENFELDER.filter((f) => !zugeordnet.has(f) && !ABGELEITETE_PERSONENFELDER.includes(f));
    expect(ohne, "Personenfelder ohne Matrixzeile — Zeile in RECHTEMATRIX.md und Zuordnung hier ergänzen").toEqual([]);
  });
  it("kein Feld doppelt, kein unbekanntes Feld, jede Zeile gibt es", () => {
    const felder = zuordnung.map(([f]) => f);
    expect(felder.length).toBe(new Set(felder).size);
    expect(felder.filter((f) => !PERSONENFELDER.includes(f))).toEqual([]);
    const klassen = new Set(ZEILEN_MD.map((z) => z.klasse));
    expect(Object.keys(FELD_ZEILE).filter((k) => !klassen.has(k) || !ZEILEN[k])).toEqual([]);
  });
  it("b1 trägt jedes zugeordnete Feld (sonst prüfte die Sonde nichts)", () => {
    const b1 = B1();
    expect(zuordnung.map(([f]) => f).filter((f) => !hat(b1, f))).toEqual([]);
  });
  it("die abgeleiteten Felder werden beim Schreiben entfernt", () => {
    const g = bestand();
    const sicht = JSON.parse(JSON.stringify(bestandFuerRolle(g, SITZ.LT)));
    for (const f of ABGELEITETE_PERSONENFELDER) sicht.mandanten[0].personen.find((p) => p.id === "b1")[f] = "gespeichert?";
    const e = zusammenfuehren(g, sicht, SITZ.LT);
    const b1 = e.mandanten[0].personen.find((p) => p.id === "b1");
    for (const f of ABGELEITETE_PERSONENFELDER) expect(hat(b1, f), f).toBe(false);
  });
});

describe("RECHTEMATRIX.md, Abschnitt 1: jede Zeile hat eine Prüfung und umgekehrt", () => {
  it("die Tabelle ist da", () => {
    expect(ZEILEN_MD.length).toBeGreaterThan(30);
  });
  it("jede Matrixzeile ist hier geprüft", () => {
    const ohne = ZEILEN_MD.map((z) => z.klasse).filter((k) => !ZEILEN[k]);
    expect(ohne, "Matrixzeilen ohne Prüfung — Prüfung in pruefungen/rechtematrix-zeilen.test.js ergänzen").toEqual([]);
  });
  it("jede Prüfung hat ihre Matrixzeile", () => {
    const klassen = new Set(ZEILEN_MD.map((z) => z.klasse));
    expect(Object.keys(ZEILEN).filter((k) => !klassen.has(k))).toEqual([]);
  });
  it("jeder Marker steht im Bestand genau einmal (die Prüfung meint, was sie prüft)", () => {
    const roh = JSON.stringify(bestand());
    const marker = [...roh.matchAll(/«[^»]+»/g)].map((x) => x[0]);
    expect(marker.length).toBe(new Set(marker).size);
  });
});

describe("RECHTEMATRIX.md, Abschnitt 1: jede Zelle gegen die Antwort des Servers", () => {
  for (const z of ZEILEN_MD) {
    const def = ZEILEN[z.klasse];
    if (!def) continue;
    for (const spalte of PRUEFSPALTEN) {
      const wert = z.zellen[matrixSpalte(spalte)];
      it(`${z.klasse} · ${spalte}: ${wert}`, () => {
        const s = sichten[spalte];
        const sonden = [...(def.sondenFuer ? def.sondenFuer(spalte) : def.sonden), ...feldSonden(z.klasse)];
        if (wert === "✓") erwarte(sonden, s, true, `${spalte} ✓`);
        else if (wert === "–") erwarte(sonden, s, false, `${spalte} –`);
        else {
          const f = def.bedingt && def.bedingt[wert];
          expect(f, `keine Prüfung für den Wortlaut „${wert}“`).toBeTypeOf("function");
          f(s, { ...def, sonden });
        }
      });
    }
  }
});

/* ------------------------------------------------------------------------
   Die Fußnoten: eigener Bereich der Schichtverantwortung (a1 in e1, sp1 im
   Pool), Status-Qualifikationen (²), Betriebsrat (¹⁴).
   ------------------------------------------------------------------------ */
describe("RECHTEMATRIX.md, Fußnoten", () => {
  const sv = sichten.SV;
  it("¹ Telefon und Mobil im eigenen Bereich und im Pool — Anschrift, E-Mail, Notfall, Bank nicht", () => {
    for (const x of ["TELEFON-A1", "MOBIL-A1", "TELEFON-SP1"]) expect(mk(x)(sv), x).toBe(true);
    for (const x of ["ANSCHRIFT-A1", "EMAIL-A1", "NOTFALL-A1", "IBAN-A1"]) expect(mk(x)(sv), x).toBe(false);
  });
  it("² ohne Status-Qualifikationen (Beschäftigte, Betriebsrat, Schichtverantwortung für fremde Personen)", () => {
    for (const k of ["MA", "BR", "SV"]) {
      const b1 = personIn(sichten[k].betrieb, "b1");
      expect(b1.qualifikationen, k).toEqual(["pfk"]);
    }
    for (const k of ["PL", "LT", "KU", "VA-LT", "VA-SK"])
      expect(personIn(sichten[k].betrieb, "b1").qualifikationen, k).toEqual(["pfk", "masern"]);
  });
  it("³ im eigenen Bereich Zeiten ohne Grund", () => {
    expect(mk("ERF-ZEIT-A1")(sv)).toBe(true);
    expect(mk("ERF-GRUND-A1")(sv)).toBe(false);
  });
  it("⁴ im eigenen Bereich Kategorie ohne Anmerkung", () => {
    const a = sv.betrieb.abwesenheiten.find((x) => x.id === "ab-a1");
    expect(a.art).toBe("krank");
    expect(mk("ABW-NOTIZ-A1")(sv)).toBe(false);
  });
  it("¹⁸ Bereich und Pool: Zuständigkeitsbereich, Verfügbarkeit, Kompetenznachweise", () => {
    for (const x of ["VERFUEGBARKEIT-A1", "VERFUEGBARKEIT-SP1", "KOMPETENZ-A1", "KOMPETENZ-SP1"]) expect(mk(x)(sv), x).toBe(true);
    expect(personIn(sv.betrieb, "a1").bereich).toBe("e1");
    /* Nachprüfung 9717ddf (M1-Rest) und 948a4ba (A1): „keine Nacht“ nur noch als Einsatzregel keinNachtdienst. */
    expect(personIn(sv.betrieb, "a1").einschraenkungen).toEqual({});
    expect(personIn(sv.betrieb, "a1").planungsregeln.map((r) => r.regel)).toContain("keinNachtdienst");
  });
  it("¹⁹ Konten im eigenen Bereich, nicht im Pool", () => {
    expect(mk("STUNDEN-A1")(sv)).toBe(true);
    expect(mk("STUNDEN-SP1")(sv)).toBe(false);
  });
  it("²⁰ Nachweise im Bereich: Qualifikation, Ablauf, vorhanden — nie die Datei", () => {
    expect(personIn(sv.betrieb, "a1").qualNachweise).toEqual([{ qualId: "masern", vorhanden: true }]);
    expect(mk("DATEI-A1")(sv)).toBe(false);
  });
  it("⁵ Anträge im eigenen Bereich vollständig", () => {
    expect(mk("ANTRAG-URLAUB-A1")(sv)).toBe(true);
  });
  it("¹⁴ Betriebsrat: keine Ist-Erfassung, auch nicht die eigene; Beschäftigte nur die eigene", () => {
    expect(mk("ERF-ZEIT-R1")(sichten.BR)).toBe(false);
    expect(sichten.BR.betrieb.sichtIstDaten).toEqual({ umfang: "keine" });
    expect(sichten.MA.betrieb.sichtIstDaten).toEqual({ umfang: "eigene", person: "m0" });
  });
  it("³³ persönliche Einstellungen: an fremden Personen nur in der Vollausgabe mit Sicherungsschlüssel; die eigene Person sieht ihre in jeder Rolle", () => {
    const felder = ["weckzeit", "benachrichtigung", "thema", "glasIntensitaet", "dichte", "kontrastmodus", "feldmodus", "tour", "einfuehrung", "handbuch",
      "startansicht", "wenigerBewegung"];
    for (const k of ["MA", "BR", "SV", "PL", "LT", "KU", "BT", "VA-LT"])
      for (const f of felder) expect(mk(`EINSTELLUNG-${f}-B1`)(sichten[k]), `${k} b1.${f}`).toBe(false);
    for (const f of felder) expect(mk(`EINSTELLUNG-${f}-B1`)(sichten["VA-SK"]), `VA-SK b1.${f}`).toBe(true);
    /* Die eigene Person (b1 als Planung angemeldet) sieht alle ihre Einstellungen. */
    const eigen = bestandFuerRolle(bestand(), { rolle: "planer", person: "b1", betrieb: 0 }).mandanten[0];
    for (const f of felder) expect(hat(personIn(eigen, "b1"), f), `eigene b1.${f}`).toBe(true);
  });
  it("oben: alle Rollen außer dem Betreiber nur Zähler, Sitzungsmarke und genau den eigenen Betrieb", () => {
    for (const k of ["MA", "BR", "SV", "PL", "LT", "KU"]) {
      const v = JSON.parse(sichten[k].json);
      expect(Object.keys(v).filter((x) => !["tarife"].includes(x)).sort(), k).toEqual(["mandanten", "session", "stand", "version"]);
      expect(v.mandanten.map((m) => m.id), k).toEqual(["m1"]);
    }
  });
});

/* ------------------------------------------------------------------------
   Rundreise je Rolle mit Schreibrecht: Die gefilterte Sicht unverändert
   zurückschreiben verliert nichts; ein mitgeschickter verborgener Wert
   ändert nichts (abgewiesen oder wirkungslos).
   ------------------------------------------------------------------------ */
describe("Rundreise: gefilterte Sicht zurück — nichts verloren, nichts Verborgenes überschrieben", () => {
  const SCHREIBER = ["MA", "SV", "PL", "LT", "KU", "BT"];
  const kopie = (x) => JSON.parse(JSON.stringify(x));
  /* Vergleichsform: session ist kein Bestandsfeld (D1b/D1c) und wird beim Schreiben null bzw. entfernt.
     Listen mit Kennung zählen als Menge — die Zusammenführung der Beschäftigten (eigenesZusammen) stellt
     verborgene Anträge hinter die sichtbaren; verloren geht dabei nichts. */
  const nachId = (x) => (Array.isArray(x) ? (x.every((e) => e && typeof e === "object" && "id" in e)
    ? [...x].sort((a, b) => String(a.id).localeCompare(String(b.id))) : x).map(nachId)
    : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, nachId(v)])) : x);
  const vergleich = (b) => {
    const k = kopie(b);
    k.session = null;
    for (const m of k.mandanten) delete m.session;
    return nachId(k);
  };

  for (const k of SCHREIBER) {
    it(`${k}: unverändert zurück — der gespeicherte Stand bleibt wertgleich`, () => {
      const g = bestand();
      const e = zusammenfuehren(g, kopie(bestandFuerRolle(g, SITZ[k])), SITZ[k]);
      expect(e && e.verweigert, `${k}: ${e && e.verweigert}`).toBeFalsy();
      expect(vergleich(e), k).toEqual(vergleich(g));
    });
  }

  /* Verborgene Werte, die eine Rolle mitschicken könnte — an b1 bzw. am Betrieb. */
  const anB1 = (f, wert) => (m) => {
    const b1 = (m.personen || []).find((p) => p && p.id === "b1");
    if (b1) b1[f] = wert;
    return !!b1;
  };
  const VERBORGEN = {
    "Bank (iban)": anB1("iban", "DE00 ANGRIFF"),
    "Notfallangabe (notfall)": anB1("notfall", "ANGRIFF"),
    "Notfallkontakt": anB1("notfallkontakt", "ANGRIFF"),
    "Kalendergeheimnis": anB1("kalenderGeheim", "ANGRIFF"),
    /* Fußnote ³³ (2026-12-01): persönliche Anzeige- und Benachrichtigungseinstellungen fremder Personen. */
    "Anzeigeeinstellung (thema)": anB1("thema", "ANGRIFF"),
    "Barrierefreiheit (wenigerBewegung)": anB1("wenigerBewegung", "ANGRIFF"),
    "Weckruf (weckzeit)": anB1("weckzeit", { aktiv: "ANGRIFF" }),
    "frühere Anmeldeadresse": anB1("emailVorher", "angriff@x.de"),
    "Betriebsnotiz": (m) => { m.notiz = "ANGRIFF"; return true; },
  };
  for (const k of SCHREIBER) {
    for (const [name, aendern] of Object.entries(VERBORGEN)) {
      /* Die Betriebsnotiz schreibt der Betreiber selbst (Kaufmännisches, Fußnote ¹¹) — lesen tut sie niemand. */
      if (k === "BT" && name === "Betriebsnotiz") continue;
      it(`${k}: ${name} mitschicken — abgewiesen oder wirkungslos`, () => {
        const g = bestand();
        const sicht = kopie(bestandFuerRolle(g, SITZ[k]));
        const m = sicht.mandanten.find((x) => x && x.id === "m1");
        expect(aendern(m), "b1 steht in jeder Sicht").toBe(true);
        const e = zusammenfuehren(g, sicht, SITZ[k]);
        if (e && e.verweigert) return;
        expect(JSON.stringify(e), `${k}: ${name}`).not.toMatch(/ANGRIFF|angriff@x\.de/);
      });
    }
  }
});

/* Abschnitt 2, WP-22: Dienstarten legt an und ändert nur, wer org.edit hat
   (Leitung, Kundenrolle). Für alle anderen schreibenden Rollen: abgewiesen
   oder wirkungslos — gespeichert bleibt der alte Name. */
describe("RECHTEMATRIX.md, Abschnitt 2: Dienstarten mit org.edit oder pattern.edit (WP-22)", () => {
  it("die Zeile steht in der Matrix", () => {
    const text = fs.readFileSync(MATRIX_DATEI, "utf8");
    expect(text.split(/^## 2\./m)[1]).toMatch(/Dienstarten \(`dienstarten`\)[^\n]*pattern\.edit/);
  });
  const umbenennen = (m) => { const d = (m.dienstarten || []).find((x) => x && x.id); if (d) d.name = "SONDE-ORG-EDIT"; return !!d; };
  const DUERFEN = ["PL", "LT", "KU"];
  for (const k of ["MA", "BR", "SV", "PL", "LT", "KU"]) {
    it(`${k}: Dienstart umbenennen — ${DUERFEN.includes(k) ? "gespeichert" : "abgewiesen oder wirkungslos"}`, () => {
      const g = bestand();
      const sicht = JSON.parse(JSON.stringify(bestandFuerRolle(g, SITZ[k])));
      const m = sicht.mandanten.find((x) => x && x.id === "m1");
      expect(umbenennen(m), "eine Dienstart steht in jeder Sicht").toBe(true);
      const e = zusammenfuehren(g, sicht, SITZ[k]);
      const gespeichert = !!e && !e.verweigert && JSON.stringify(e).includes("SONDE-ORG-EDIT");
      expect(gespeichert, `${k}: ${e && e.verweigert}`).toBe(DUERFEN.includes(k));
    });
  }
});

/* Abschnitt 2, WP-16: Monatsabschluss. Abschließen Leitung, Planung, Kundenrolle; Wiederöffnen nur Leitung und
   Kundenrolle; alle anderen nicht. Dazu: der Abschluss lässt sich über das Speichern für keine Rolle ändern. */
describe("RECHTEMATRIX.md, Abschnitt 2: Monatsabschluss (WP-16)", () => {
  it("die Zeile steht in der Matrix", () => {
    const text = fs.readFileSync(MATRIX_DATEI, "utf8");
    expect(text.split(/^## 2\./m)[1]).toMatch(/`POST \/api\/monatsabschluss`[^\n]*Wiederöffnen: nur Leitung und Probierraum \(`org\.edit`\)/);
  });
  const SOLL = { abschliessen: ["PL", "LT", "KU"], wiederoeffnen: ["LT", "KU"] };
  for (const aktion of Object.keys(SOLL)) {
    for (const k of Object.keys(SITZ)) {
      it(`${k}: ${aktion} — ${SOLL[aktion].includes(k) ? "erlaubt" : "nicht erlaubt"}`, () => {
        expect(abschlussRecht(SITZ[k].rolle, aktion), k).toBe(SOLL[aktion].includes(k));
      });
    }
  }
  it("unbekannte Rolle und unbekannte Aktion: nie", () => {
    for (const r of ["gast", "", null, undefined]) for (const a of ["abschliessen", "wiederoeffnen"]) expect(abschlussRecht(r, a)).toBe(false);
    expect(abschlussRecht("leitung", "loeschen")).toBe(false);
  });
  for (const k of ["MA", "SV", "PL", "LT", "KU", "BT"]) {
    it(`${k}: Monatsabschluss über das Speichern öffnen oder setzen — abgewiesen oder wirkungslos`, () => {
      const g = bestand();
      const sicht = JSON.parse(JSON.stringify(bestandFuerRolle(g, SITZ[k])));
      const m = sicht.mandanten.find((x) => x && x.id === "m1");
      m.monatsabschluss = { "2026-09": { abgeschlossen: false }, "2026-08": { abgeschlossen: true, grund: "SONDE-ABSCHLUSS" } };
      const e = zusammenfuehren(g, sicht, SITZ[k]);
      if (e && e.verweigert) return;
      const m1 = e.mandanten.find((x) => x && x.id === "m1");
      expect(m1.monatsabschluss, k).toEqual(g.mandanten[0].monatsabschluss);
    });
  }
});

/* Review M1 (Art. 9 DSGVO): Die Einsatzregeln der Schichtverantwortung
   verraten weder vergangene Grenzen noch über ihren Namen ein Merkmal. a1
   hat Mutterschutz und eine Einwilligung seit 20 Tagen. */
describe("Einsatzregeln der Schichtverantwortung: keine vergangenen Grenzen, kein merkmalsbezogener Name (Review M1)", () => {
  it("a1: Abschnitte nur ab heute, Namen ohne Mutterschutz-Bezug", () => {
    const a1 = personIn(sichten.SV.betrieb, "a1");
    expect(Array.isArray(a1.planungsregeln)).toBe(true);
    for (const r of a1.planungsregeln) {
      if (r.regel === "stundengrenzeWoche" || r.regel === "hoechstens8hTag" || r.regel === "wochenendePruefen" || r.regel === "nachtAb23NichtZulaessig") continue;
      if (r.von) expect(r.von > HEUTE, JSON.stringify(r)).toBe(true);
      if (r.bis) expect(r.bis >= HEUTE, JSON.stringify(r)).toBe(true);
    }
    expect(JSON.stringify(a1.planungsregeln)).not.toMatch(/mutter|muschg|schwanger|einwilligung|ab22/i);
    expect(JSON.stringify(sichten.SV.betrieb)).not.toMatch(/mutterschutzEinwilligungen/);
  });
});

/* Zuletzt (alle Sonden sind jetzt angelegt, auch die in den Wortlaut-Prüfungen):
   Jeder abgefragte Marker steht im Testbestand — ein Tippfehler im Marker
   machte „fehlt im Payload" sonst trivial wahr. */
describe("Sonden: jeder Marker steht im Testbestand", () => {
  it("kein Marker ohne Gegenstück", () => {
    const roh = JSON.stringify(bestand());
    expect([...MARKER].filter((x) => !roh.includes(M(x)))).toEqual([]);
    expect(MARKER.size).toBeGreaterThan(90);
  });
});
