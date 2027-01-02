/* ==========================================================================
   Variante C, Ausgangsstand (Schritt C0 in docs/acc45/VARIANTE-C-PLAN.md)

   Charakterisierung des HEUTIGEN Speicherwegs, an dem die Umsetzung von Variante C (F22) gemessen wird. Kein Produktcode,
   kein Schalter, nur synthetische Daten. Ergänzt das Prüfnetz W147/W177 und die N-14-Orakel W216/W218/W228; es ersetzt
   keines davon.

   1. Kette (reiner Textpin): Welche Funktionen die Schreibkette (Voll-PUT, Teilweg, Löschweg) im Sperrblock DIREKT aufruft
      — importierte Bibliotheksfunktionen und Helfer aus daten.mjs selbst (oberste Ebene und Hüllen wie gestaltVorab) —
      und welchen Datenumfang jede braucht (Klasse). Kommt eine hinzu oder fällt weg, ist das rot, bis sie hier und in der
      Planung (Anhang A) eingeordnet ist. GRENZE: Aufrufe innerhalb dieser Funktionen (transitiv) werden nicht verfolgt;
      deren Umfang steht nur in der Klasse der aufrufenden Funktion.
   2. Schreiber-Parität (reiner Textpin, kein Verhaltensnachweis): Welche Invarianten-Funktionen im Quelltext von
      bestandSchreiben stehen und welche im Segmentschreiber (teileSchreiben) fehlen. Belegt ist damit nur, dass der Aufruf
      im Text steht; ob er wirkt, belegt für F36 allein Teil 3. Weitere, nicht über einen Funktionsnamen erkennbare
      Unterschiede stehen in VARIANTE-C-PLAN.md §1.3 Nr. 1 (Liste dort ist die maßgebliche, nicht diese).
   3. Verhalten F36 (Plandatenfrist) auf beiden Schreibern, feste Uhr.
   4. Lesemenge heute: Ein Teil-PUT einer Zelle liest jede Scherbe des Raums (auch die des anderen Betriebs) und schreibt
      nur die berührte. Variante C liest nur Kern und Auswahl des eigenen Betriebs (Schritt C1 stellt die Erwartung um).
   5. Horizont (Verhalten): strukturAenderung erfasst eine reine Änderung der Abwesenheiten NICHT, obwohl die Fachprüfung
      dafür Tage bis heute + 120 prüft (B-H5). Die Auswahl von C darf sich deshalb nicht auf strukturAenderung stützen.

   Aufruf: npx vitest run pruefungen/varc-ausgangsstand.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const lesen = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

/* ---- Zählende Ablage: jeder Zugriff auf eine Scherbe wird mitgeschrieben (nur solange __varc gesetzt ist) ---- */
vi.mock("../server/lib/ablage.mjs", async (orig) => {
  const o = await orig();
  const getStore = (angabe) => {
    const s = o.getStore(angabe);
    const merke = (art, k) => {
      const z = globalThis.__varc;
      if (z && String(k).startsWith("scherbe:")) z[art].push(String(k));
    };
    return new Proxy(s, { get(t, p) {
      if (p === "get" || p === "getWithMetadata") return (k, ...r) => { merke("gelesen", k); return t[p](k, ...r); };
      if (p === "setJSON" || p === "set") return (k, ...r) => { merke("geschrieben", k); return t[p](k, ...r); };
      if (p === "delete") return (k, ...r) => { merke("geloescht", k); return t[p](k, ...r); };
      const w = t[p];
      return typeof w === "function" ? w.bind(t) : w;
    } });
  };
  return { ...o, getStore };
});

/* =====================================================================================================
   1. Kette: Klassen je Funktion (Datenumfang, den sie heute braucht, und was Variante C damit tut)
   ===================================================================================================== */

/** Klassen, siehe VARIANTE-C-PLAN.md Anhang A. */
const KLASSEN = Object.freeze({
  R: "Rahmen: Sperre, Häppchen, Uhr, Schalter, Protokoll, Antworttexte; kein Datenumfang",
  A: "Ablage: Lesen, Schreiben, Vermerke; wird in C ersetzt bzw. auf die Auswahl beschränkt",
  K: "nur Kern (Stammdaten, Einstellungen, Listen); bleibt ganz, Kern wird immer ganz gelesen",
  M: "Monatsdaten der Änderung; in C auf die Auswahl beschränkt, alt und neu mit derselben Auswahl",
  U: "Umfeld der Fachprüfung (± 7 Tage, Strukturhorizont ab heute); Auswahl muss das Umfeld enthalten",
  G: "heute ganzer Bestand mit fachlicher Wirkung; in C nur mit Regel aus der Planung (Auswahl, F22 oder Rückfall Stufe 1)",
  L: "nur Löschweg der Leitung; bleibt in C auf Stufe 1",
});

const KETTE = Object.freeze({
  /* R */
  absageText: "R", betriebstag: "R", darf: "R", eintragFestFehler: "R", heuteBerlin: "R", inHaeppchen: "R", istAnlage: "R",
  loeschwegKontrolliertAn: "R", nachgeben: "R", personalnummerText: "R", planNachtragAn: "R", protokoll: "R",
  schichtmodellWirkungWirksam: "R", schreibumfang: "R", letzteSpeicherung: "R", sperreAntwort: "R", tarifbindungDarfAendern: "R",   // unterRaumsperre: seit C2 um `kette` herum
  vollsichtSchichtmodelle: "R", vorgangAusKopf: "R", zuVielAntwort: "R",
  /* R, C2: Rückfall vor dem Lesen, Protokoll des Versuchs (gepuffert bzw. freigegeben) */
  c2Rueckfall: "R", protokollDirekt: "R", cFreigeben: "R",
  /* A */
  anfrageMerken: "A", anfragePruefen: "A", bestandLesenStreng: "A", bestandSchreiben: "A", erstleitungRegimeVermerken: "A",
  platzhalterPersonen: "A", pruefePersonalzuwachs: "A", sicherungAnlegen: "A", unveraenderteScherben: "A", istNachfolger: "A", schreibvorgangMerken: "A",
  zustellpruefungImStoreBelegt: "A",
  /* A, C2: Auswahl lesen und über den Segmentschreiber mit Parität schreiben */
  teilwegAuswahl: "A", bestandLesenAuswahlStreng: "A", teilwegTeile: "A", teileSchreiben: "A",
  /* K */
  archivAngleichen: "K", archivFehler: "K", archivGeaendert: "K", aufgabenOhnePlatzhalter: "K", austrittFehler: "K",
  austrittProtokollZeilen: "K", letzteLeitungFehler: "K", bestandDienstartOrtFehler: "K", bestandEinsatzortAmFehler: "K", bestandFachkraftquoteFehler: "K", bestandKontoregelnFehler: "K", bestandGrenzenFehler: "K", bestandKleingruppeFehler: "K",
  bestandRufmerkerFehler: "K", bestandRuhezeitFehler: "K", bestandStandorteFehler: "K", bestandTarifbindungFehler: "K", tarifbindungGeaendert: "K",
  betriebslisteAendernPruefen: "K", betriebsratKontenZeilen: "K", dienstartenAngleichen: "K", dienstartenFehler: "K",
  eigenerMandant: "K", einheitenBedarfAngleichen: "K", einheitenBedarfFehler: "K", einsatzbereicheAngleichen: "K", einsatzortAmAngleichen: "K",
  einwilligungsAenderungen: "K", freigabeRuecknahmen: "K", gleicheIdentitaet: "K", eigenIdentitaeten: "K", jugendschutzProtokollZeilen: "K",
  kiSteuerungProtokollZeilen: "K", kontobeginnProtokollZeilen: "K", kontobuchungProtokollZeilen: "K", krankBenachrichtigungZeilen: "K",
  krankProtokollZeilen: "K", modellKuerzungFehlerBestand: "K", modelleMitDienstartBetrieb: "K", modulProtokollZeilen: "K",
  neueBetriebsKennungen: "K", personalnummerFristNeu: "K", personalnummerKonflikt: "K", personalnummerVerlaufVoll: "K", paketKuendigungenFehler: "K",
  rechnungenPruefen: "K", schichtzuordnungProtokollZeilen: "K", startsaldoEintragProtokollZeilen: "K", startsaldoProtokollZeilen: "K",
  uebertragProtokollZeilen: "K", vertretungArtProtokollZeilen: "K",
  /* M */
  abschlussWiderspruch: "M", abweichungenTeilrollen: "M", aenderungAusserhalbFenster: "M", anonymeKennungen: "M",
  beruehrteVersionenSchritte: "M", direkteAenderungGesperrt: "M", erfassungPauseFehlerSchritte: "M", erfassungZweiterAbschnittFehlerSchritte: "M",
  kalendertagFehlerSchritte: "M", nachtraegeKuerzen: "M", nachtragFormFehler: "M", nachtragVermerken: "M",
  nachtragsfeldSetzen: "M", planNachtragPruefen: "M", selbstErfassungWiderspruchSchritte: "M", sichtBetrieb: "M",
  antragTagFehltSchritte: "M", veraltet: "M", veraltetIn: "M", stempelSichernSchritte: "M", stempelWiderspruchSchritte: "M", teileAnwenden: "M", teileVersionenSchritte: "M", teilVersion: "M",
  bestandZuordnungenBereinigen: "M",
  /* U */
  fachpruefungOffen: "U", fachpruefungUebermittlungAsync: "U", sammelAnzahlSetzen: "U", schutzEntferntAnzahl: "U",
  schutzKonfliktMitteilungen: "U", strukturAenderung: "U", strukturBremse: "U",
  /* G */
  bestandFuerAntwort: "G", personenAngleichen: "G", pruefeGestaltSchritte: "G", schrumpfung: "G", speicherwegAnonym: "G",
  uebergabenAngleichen: "G", zusammenfuehren: "G", konfliktAntwort: "G",
  /* L */
  loeschfreigabePruefen: "L", loeschlaufVorbereiten: "L", nachweiseFaellig: "L", ohneWirkung: "L", pilotRichtlinieLesen: "L", standortLoeschen: "L", stichtage: "L",
  /* Helfer aus daten.mjs selbst (oberste Ebene und Hüllen im Handler); Inhalt transitiv NICHT verfolgt */
  altZu: "K", antwort: "R", entscheidetKorrekturen: "L", entscheidetL: "L", entscheidetSE: "L", finde: "L", gestaltVorab: "K",
  groesseMerken: "R", kiSteuerungNurEntfernt: "K", listeNurEntfernt: "K", pilotNrGeaendert: "K", pilotNummernGlobalPruefen: "A", sicherungenAusduennen: "A", sichtbarIn: "M",
  sitzungEntscheidetAlt: "L", tarifAntwortAus: "R", tarifZugriffListePruefen: "K",
  arrayFeldTarifModus: "K", personenListenTarifModus: "K", schichtmodellFassungenTarifModus: "K", selbstplanungNurEntfernt: "K",
});

/** Die Kette von daten.mjs: vom Eintritt in die Raumsperre des Schreibwegs bis zu ihrem Ergebnis. */
function ketteAus(text) {
  /* C2: Die Kette ist die Funktion `kette` (Versuch auf der Auswahl und Stufe 1 laufen dieselbe Kette). */
  const anfang = text.indexOf("const kette = async (c) => {");
  const ende = text.indexOf("return { erg, jetzt, zuSchreiben, stempelVerworfen, teilAntwort, rechnungenNeu };", anfang);
  if (anfang < 0 || ende < 0) return null;
  const importiert = new Map();
  for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"(\.\.\/lib\/[^"]+)"/g))
    for (const n of m[1].split(",").map((x) => x.trim().split(/\s+as\s+/).pop()).filter(Boolean)) importiert.set(n, m[2]);
  /* Helfer aus daten.mjs: Funktionen auf oberster Ebene und Pfeilfunktionen (auch Hüllen im Handler, etwa gestaltVorab). */
  const lokal = new Set([...text.matchAll(/^(?:export )?(?:async )?function\*?\s+([\w$]+)\s*\(/gm)].map((m) => m[1]));
  for (const m of text.matchAll(/^\s*(?:const|let) ([\w$]+) = (?:async )?(?:\([^)]*\)|[\w$]+) =>/gm)) lokal.add(m[1]);
  const rumpf = text.slice(anfang, ende).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const namen = new Set();
  for (const m of rumpf.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) if (importiert.has(m[1]) || lokal.has(m[1])) namen.add(m[1]);
  return [...namen].sort();
}

describe("Variante C, Ausgangsstand 1: Kette des Schreibwegs ist vollständig eingeordnet", () => {
  const namen = ketteAus(lesen("server/funktionen/daten.mjs"));

  it("die Kette ist in daten.mjs auffindbar", () => {
    expect(namen, "Anfang/Ende der Kette in daten.mjs nicht gefunden; ketteAus() anpassen").not.toBeNull();
    expect(namen.length).toBeGreaterThan(50);
  });

  it("jede direkt aufgerufene Funktion (Bibliothek und Helfer) hat eine Klasse, und keine Klasse steht für eine entfallene Funktion", () => {
    const neu = namen.filter((n) => !(n in KETTE));
    const weg = Object.keys(KETTE).filter((n) => !namen.includes(n));
    expect({ neu, weg }, "Kette geändert: Funktion in KETTE und VARIANTE-C-PLAN.md Anhang A einordnen bzw. streichen")
      .toEqual({ neu: [], weg: [] });
  });

  it("nur bekannte Klassen", () => {
    expect(Object.values(KETTE).filter((k) => !(k in KLASSEN))).toEqual([]);
  });

  it("die Planung nennt jede Funktion der Kette (Anhang A)", () => {
    const plan = lesen("docs/acc45/VARIANTE-C-PLAN.md");
    const anhang = plan.slice(plan.indexOf("## Anhang A"));
    expect(Object.keys(KETTE).filter((n) => !anhang.includes(`\`${n}\``))).toEqual([]);
  });
});

/* =====================================================================================================
   2. Schreiber-Parität: Invarianten von bestandSchreiben gegen den Segmentschreiber
   ===================================================================================================== */

/** Rumpf einer Funktion auf oberster Ebene: von ihrer Zeile bis zur nächsten Funktion auf oberster Ebene. */
function funktionsrumpf(text, kopf) {
  const a = text.indexOf(kopf);
  if (a < 0) return "";
  const rest = text.slice(a + kopf.length);
  const n = rest.search(/\n(export )?(async )?function[ *]/);
  return text.slice(a, a + kopf.length + (n < 0 ? rest.length : n));
}

/** Invarianten, die bestandSchreiben heute für JEDEN Schreibweg herstellt (Name der Funktion, die sie herstellt). */
const INVARIANTEN = Object.freeze({
  ohneSitzung: "Sitzung ist kein Bestandsfeld (D1b/D1c)",
  berichtigungenAbgleichen: "Nachträge nach Art. 16 als überholt vermerken (W86 F9)",
  journalAbschliessen: "liegendes Journal zuerst zu Ende schreiben",
  wirkungsbeginnFestschreiben: "Wirkungsbeginn der Schichtmodelle (E-9)",
  plandatenFristSichern: "Plandaten jenseits der Frist kommen nicht zurück (F36)",
  betriebsfolgeFortschreiben: "Verlauf der Betriebsliste (W225)",
  korrekturMitwirkendeEintragen: "Mitwirkende an einer laufenden Korrekturrevision (WP-16c)",
  loeschungenVermerken: "Löschbuch für jeden Schreibweg (S-4)",
  verknuepfungenMerken: "Verknüpfungen gleicher Personalnummer (Variante A, 12.12.2026)",
});

describe("Variante C, Ausgangsstand 2: Schreiber-Parität (heute)", () => {
  const b = lesen("server/lib/bestand.mjs");
  /* C5: die Nebenspuren (F36-Zeile, Löschbuch, Verknüpfungen) liegen in einer gemeinsamen Hilfe beider Schreiber. */
  const nebenspuren = funktionsrumpf(b, "async function nebenspurenNachSchreiben(");
  const voll = funktionsrumpf(b, "export function bestandSchreiben(") + funktionsrumpf(b, "async function bestandSchreibenGesperrt(")
    + nebenspuren;
  const teil = funktionsrumpf(b, "export function teileSchreiben(") + funktionsrumpf(b, "async function teileSchreibenGesperrt(")
    + funktionsrumpf(b, "function teileGeprueft(") + funktionsrumpf(b, "async function paritaetHerstellen(") + nebenspuren;
  /* Aufruf oder Übergabe als Funktion (`.map(berichtigungenAbgleichen)`), Kommentare nicht gewertet. */
  const ohneKommentar = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const hat = (rumpf) => Object.keys(INVARIANTEN).filter((n) => new RegExp(`\\b${n}\\b`).test(ohneKommentar(rumpf)));

  it("die Rümpfe sind auffindbar", () => {
    expect(voll.length).toBeGreaterThan(2000);
    expect(teil.length).toBeGreaterThan(1000);
  });

  it("bestandSchreiben stellt alle Invarianten her", () => {
    expect(hat(voll)).toEqual(Object.keys(INVARIANTEN));
  });

  it("C5: der Segmentschreiber mit Parität stellt alle her außer den Mitwirkenden einer Korrektur (dort Stufe 1, teilweg-auswahl.mjs)", () => {
    expect(nebenspuren.length).toBeGreaterThan(500);
    const fehlt = Object.keys(INVARIANTEN).filter((n) => !hat(teil).includes(n));
    expect(fehlt).toEqual(["korrekturMitwirkendeEintragen"]);
    /* Ohne die Option bleibt der Segmentschreiber (Stempeln, Abschluss, Wirkungsbeginn) wie bisher. */
    expect(funktionsrumpf(b, "export function teileSchreiben(")).toContain("if (opt.paritaet !== true) return unterRaumsperre(raum, () => teileSchreibenGesperrt(store, raum, teile, opt));");
  });
});

/* =====================================================================================================
   3. und 4. Verhalten (feste Uhr, Wegwerfablage)
   ===================================================================================================== */

const JETZT = "2026-12-09T09:00:00.000Z";
const WIRT = "127.0.0.1:3000";
const kopie = (x) => JSON.parse(JSON.stringify(x));
let wurzel, laden, B, G, daten, sitzungAnlegen;

/** Ein Betrieb mit Plan, Ist und Stempeln in den Monaten `monate` (Tage 03, 04, 17). */
function betrieb(id, monate, personen = 4) {
  const abweichungen = {}, erfassung = {}, einstempeln = {};
  for (const mon of monate) for (let p = 0; p < personen; p++) for (const t of ["03", "04", "17"]) {
    const k = `${id}p${p}|${mon}-${t}`;
    abweichungen[k] = t === "17" ? "N" : "F";
    erfassung[k] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
    einstempeln[k] = { start: "05:58", ende: "14:02", quelle: "app" };
  }
  const person = (pid, rolle) => ({ id: pid, vorname: "V", nachname: `N${pid}`, rolle, bereich: rolle === "leitung" ? "ALLE" : "e1",
    qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
  return { id, name: `Haus ${id}`, einheiten: [{ id: "e1", name: "Station" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
    personen: [person(`${id}l`, "leitung"), ...Array.from({ length: personen }, (_, p) => person(`${id}p${p}`, "mitarbeiter"))],
    abweichungen, erfassung, einstempeln, anfragen: [], nachrichten: [], abwesenheiten: [] };
}
const MONATE = ["2026-09", "2026-10", "2026-11", "2026-12"];
const bestandZwei = () => ({ version: 9, mandanten: [betrieb("m1", MONATE), betrieb("m2", MONATE)] });

let raumNr = 0;
async function angelegt(was, b = bestandZwei()) {
  const raum = `varc-${was}-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(b)), { durch: "Pruefung" });
  return raum;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-varc-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, 60000);
afterAll(async () => {
  globalThis.__varc = null;
  vi.useRealTimers();
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Variante C, Ausgangsstand 3: Plandatenfrist (F36) auf beiden Schreibern", () => {
  /* Feste Uhr 2026-12-09: Plan-Stichtag = heute − 24 Monate (PLANDATEN_MINDEST). 2023-03 liegt weit davor. */
  const ALT_K = "m1p0|2023-03-08";

  it("bestandSchreiben übernimmt einen nicht gespeicherten Planeintrag jenseits der Frist nicht", async () => {
    const raum = await angelegt("f36-voll");
    const g = await B.bestandLesenStreng(laden(), raum);
    const neu = kopie(g.bestand);
    neu.mandanten[0].abweichungen[ALT_K] = "F";
    const erg = await B.bestandSchreiben(laden(), raum, neu, { erwarteterStand: g.stand, durch: "Pruefung" });
    expect(erg.ok).toBe(true);
    expect(erg.planVerworfen).toBe(1);
    const nach = await B.bestandLesenStreng(laden(), raum);
    expect(Object.prototype.hasOwnProperty.call(nach.bestand.mandanten[0].abweichungen, ALT_K)).toBe(false);
  });

  it("heute: teileSchreiben schreibt, was der Aufrufer bringt (die Frist sichert der Aufrufer; C5 stellt das um)", async () => {
    const raum = await angelegt("f36-teil");
    const g = await B.bestandLesenStreng(laden(), raum);
    const erg = await B.teileSchreiben(laden(), raum,
      { scherben: [{ mandantId: "m1", monat: "2023-03", felder: { abweichungen: { [ALT_K]: "F" } } }] },
      { erwarteterStand: g.stand, erwarteteEpoche: g.epoche, durch: "Pruefung" });
    expect(erg.ok).toBe(true);
    const nach = await B.bestandLesenStreng(laden(), raum);
    expect(nach.bestand.mandanten[0].abweichungen[ALT_K]).toBe("F");
  });
});

describe("Variante C, Ausgangsstand 4: Lesemenge des Teil-PUT heute", () => {
  it("eine Zelle in m1: gelesen werden alle Scherben des Raums (auch m2), geschrieben nur die berührte", async () => {
    const raum = await angelegt("lesemenge");
    const token = (await sitzungAnlegen({ bestand: raum, name: "V Nm1l", rolle: "leitung", person: "m1l", betrieb: 0, mandantId: "m1" },
      3600 * 1000)).token;
    let n = 0;
    const anfrage = async (pfad, methode, rumpf) => {
      n += 1;
      const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: { host: WIRT, origin: `http://${WIRT}`,
        "x-forwarded-for": `10.77.1.${n}`, "content-type": "application/json", authorization: `Bearer ${token}` },
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
      return { status: a.status, ...(await a.json().catch(() => ({}))) };
    };
    const g = await anfrage("/api/bestand", "GET");
    expect(g.status, JSON.stringify(g).slice(0, 300)).toBe(200);
    expect(g.teile && typeof g.teile.epoche).toBe("string");

    const { blobs } = await laden().list({ prefix: `scherbe:${raum}:` });
    const alle = blobs.map((x) => x.key).sort();
    expect(alle.length).toBe(2 * MONATE.length);

    const z = { gelesen: [], geschrieben: [], geloescht: [] };
    globalThis.__varc = z;
    let p;
    try {
      p = await anfrage("/api/bestand/teile", "POST", { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
        zellen: [{ feld: "abweichungen", k: "m1p1|2026-12-21", alt: null, neu: "F" }] });
    } finally { globalThis.__varc = null; }
    expect(p.status, JSON.stringify(p).slice(0, 400)).toBe(200);

    const gelesen = [...new Set(z.gelesen)].sort();
    expect(gelesen).toEqual(alle);                                          // heute O(Bestand), beide Betriebe
    expect(gelesen.some((k) => k.includes(":m2:"))).toBe(true);              // C: keine Scherbe von m2 (Plan I2)
    expect([...new Set(z.geschrieben)].sort()).toEqual([`scherbe:${raum}:m1:2026-12`]);
    expect(z.geloescht).toEqual([]);
  });
});

describe("Variante C, Ausgangsstand 5: Horizont der Fachprüfung reicht weiter als strukturAenderung (Auflage Review 1)", () => {
  /* Die Fachprüfung (schutzdurchsetzung.mjs, B-H5) prüft beim Aufheben oder Kürzen einer Abwesenheit die Tage ab heute bis
     heute + SCHUTZ_HORIZONT_TAGE mit Monatsdaten; strukturAenderung (planStrukturSchritte) kennt abwesenheiten nicht.
     C1 muss den Horizont deshalb bei JEDER Kernänderung lesen, die nicht auf einer geprüften Liste wirkungsloser Felder
     steht — nicht nur bei strukturAenderung. Mutante im Testplan: „Horizont nur bei strukturAenderung“. */
  it("eine reine Änderung der Abwesenheiten ist keine strukturAenderung, eine Dienstartänderung schon", async () => {
    const S = await import("../server/lib/schutzdurchsetzung.mjs");
    const alt = betrieb("m1", ["2026-12"]);
    alt.abwesenheiten = [{ id: "ab1", personId: "m1p0", von: "2027-02-01", bis: "2027-02-28", art: "urlaub" }];
    const ohneAbw = { ...kopie(alt), abwesenheiten: [] };
    expect(S.strukturAenderung(alt, ohneAbw)).toBe(false);
    expect(S.SCHUTZ_HORIZONT_TAGE).toBe(120);
    const dienstart = { ...kopie(alt), dienstarten: alt.dienstarten.map((d) => (d.id === "F" ? { ...d, ende: "14:30" } : d)) };
    expect(S.strukturAenderung(alt, dienstart)).toBe(true);
  });
});
