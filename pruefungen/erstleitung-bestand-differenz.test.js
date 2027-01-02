/* ==========================================================================
   ABNAHME V4, A-3 — DIFFERENZGARANTIE FÜR BESTANDSBETRIEBE (PR #281)

   Frage des Betreibers (2026-11-14): Lässt sich #281 in integration/release-v4
   einbringen, ohne die strengeren Regeln für BESTEHENDE Betriebe vorzeitig zu
   aktivieren?

   Beweisweg: Der Szenarienkatalog (pruefungen/hilfen/erstleitung-bestand-
   szenarien.mjs) lief gegen die Basis OHNE #281; die maskierten Ausgaben
   stehen in pruefungen/fixtures/erstleitung-bestand-differenz.golden.json
   (Erzeugung: pruefungen/hilfen/erstleitung-bestand-golden.mjs). Hier läuft
   derselbe Katalog gegen DIESE Fassung, je Schalterwert (ungesetzt, „1“,
   „TRUE“, „ true“, „true “ — alle aus), und wird verglichen:
     gleich  Statuscodes, Antwortrümpfe, angelegte/geänderte/entfernte
             Ablagedateien (Bestand, Zugänge, Sitzungen, Protokoll, Marken,
             Sicherungen) müssen der Basis entsprechen — bis auf die unten
             einzeln benannten, dokumentierten Abweichungen (B-1, B-2, B-4, B-5, B-6, B-8, B-11, B-12, B-13;
             B-4 = Fachprüfungsbericht der Wiederherstellung, P2-21/PR #419;
             B-5 = Preisversion neuer Betriebe, Preisentscheidung 03.12.2026;
             B-11 = Höchststand des Widerrufstands als eigene Ablagedatei (P0, Rücksprungerkennung);
             B-12 = Crystal-1.5 Standard-Einheitsfarbe `#1D4ED8` statt `#017070` (CR-12, leerbetrieb.mjs);
             B-13 = GET /api/bestand und GET /api/teile melden `zweifaktor` boolesch (W-B20 FINDING-02, ohne 2FA exakt `false`);
             B-14 = Variante C (01.01.2027): GET /api/bestand meldet `lohn: { vierAugen: true }` für Leitung/Kunde; die Betreibersicht meldet `lohnFreigabeStandard` rein lesend (inaktiv ohne Regel);
             B-15 = W35-31: GET /api/vollausgabe mit Kundensitzung ohne serverseitige Betreiberfreigabe liefert 403 BETREIBER_FREIGABE_FEHLT (technischer Sicherungsschlüssel bleibt 200);
             B-6 = Serverstempel `angelegtAm` neuer Personen, W52 Nacharbeit 2
             Befund 2, Bericht 04.12. 09:00 Nr. 1 — fail-closed, ohne Schalter).
     kipp    die Vorgänge, die einen Betrieb auf das strenge Regime stellen,
             werden ausdrücklich geprüft (Marke, Wirkung).
   Dazu B-3 (Oberfläche, ohne Server): der bisherige Ablauf für die erste
   Person eines leeren Bestandsbetriebs, Feld für Feld gegen die Fassung vor
   #281.
   Bericht: docs/acc45/ABNAHME-V4-A3-BESTAND-GARANTIE.md

   Aufruf: npx vitest run pruefungen/erstleitung-bestand-differenz.test.js --testTimeout=600000 --hookTimeout=900000
   ========================================================================== */
import "./hilfen/ohne-produktschalter.mjs";   // Zustand „Schalter aus“ unabhängig von der Umgebung (Lohn, Tarifwechsel, Selbststart)
import { describe, it, expect, beforeAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lauf, SCHALTER, uhrgetrieben } from "./hilfen/erstleitung-bestand-szenarien.mjs";
import { sitzungAltweg } from "../src/app/zugangssitzung.js";
import { ROLLENBEZEICHNUNG } from "../src/lib/rollen.js";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";

/* Zeitgrenze nur als Schutz gegen Hänger, keine Aussage der Prüfung: echte Prozesse bzw. große Abläufe brauchen unter
   Last mehr als die Vorgabe von 5 s (die pruefung:*-Skripte setzen dafür eigene Werte, der Gesamtlauf nicht). */
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GOLDEN = JSON.parse(readFileSync(new URL("./fixtures/erstleitung-bestand-differenz.golden.json", import.meta.url), "utf8"));
const kopie = (x) => JSON.parse(JSON.stringify(x));
const NAMEN = Object.keys(GOLDEN.szenarien);
const GLEICH = NAMEN.filter((k) => GOLDEN.szenarien[k].klasse === "gleich");
const kipp = (praefix) => { const n = NAMEN.find((k) => k.startsWith(praefix)); if (!n) throw new Error(`Szenario ${praefix} fehlt`); return n; };
const OHNE_PERSON = "Dein Zugang ist keiner Person zugeordnet.";

/* --------------------------------------------------------------------------
   BEKANNTE, DOKUMENTIERTE ABWEICHUNGEN (Bericht, Abschnitt „Befunde“).
   Jede wird nur in genau der beschriebenen Form toleriert; jede andere Form
   bleibt ein Unterschied und lässt die Prüfung scheitern.
   -------------------------------------------------------------------------- */
/** B-1: GET /api/bestand meldet zusätzlich `erstleitungStreng` — für Bestandsbetriebe bei Schalter aus genau `false`. */
function ohneStrengAngabe(szenario, x) {
  for (const s of x.schritte) {
    const r = s.rumpf;
    if (r && typeof r === "object" && !Array.isArray(r) && Object.prototype.hasOwnProperty.call(r, "erstleitungStreng")) {
      expect(r.erstleitungStreng, `${szenario} / ${s.schritt}: erstleitungStreng`).toBe(false);
      delete r.erstleitungStreng;
    }
  }
}

/** B-13 (W-B20 FINDING-02): GET /api/bestand und GET /api/teile melden zusätzlich `zweifaktor` — ohne 2FA-Anmeldung genau `false`. */
function ohneZweifaktorAngabe(szenario, x) {
  for (const s of x.schritte) {
    const r = s.rumpf;
    if (r && typeof r === "object" && !Array.isArray(r) && Object.prototype.hasOwnProperty.call(r, "schreiben")
      && Object.prototype.hasOwnProperty.call(r, "zweifaktor")) {
      expect(r.zweifaktor, `${szenario} / ${s.schritt}: zweifaktor`).toBe(false);
      delete r.zweifaktor;
    }
  }
}

/** B-2: Umschlüsseln eines Altcodes ohne Betriebskennung — #281 behält die beim Anmelden geschriebene Bindung
 *  (mandantId, gebunden) am alten und am neuen Eintrag; die Basis überschrieb sie mit einer vorher gelesenen Kopie. */
const B2_SZENARIO = "Altcode unter alter Prüfsumme ohne Kennung: Bindung und Umschlüsseln";
/* Der neue Eintrag des Codes MIT Person wird in der Basis bei der zweiten Anmeldung erneut gebunden und gleicht dann #281. */
const B2_SCHLUESSEL = ["centric/konto:<KA:alt-leitung>", "centric/konto:<KA:alt-ohne>", "centric/konto:<KS:alt-ohne>"];
function bindungBeimUmschluesseln(szenario, x) {
  if (szenario !== B2_SZENARIO) return;
  let n = 0;
  for (const e of x.ablage) {
    const d = e.wert && e.wert.daten;
    if (!B2_SCHLUESSEL.includes(e.schluessel) || !d || typeof d !== "object") continue;
    if (d.mandantId === "bd-alt" && d.gebunden === "<ZEIT>" && (d.ersetztDurch || d.umgeschluesselt)) {
      d.mandantId = null; delete d.gebunden; n += 1;
    }
  }
  /* Genau drei Einträge: alter Schlüssel (Person), alter und neuer Schlüssel (ohne Person). */
  expect(n, "B-2: Zahl der Einträge mit erhaltener Bindung").toBe(3);
  x.ablage = x.ablage.map((e) => JSON.stringify(e)).sort().map((e) => JSON.parse(e));
}

/** B-4 (P2-21, PR #419): Die Wiederherstellung meldet einen Fachprüfungsbericht (Antwortfeld `fachpruefung`, Zusatz
 *  „ · Fachprüfung: …“ im Protokolleintrag „wiederhergestellt“). Der Lauf nimmt beides vor dem Maskieren heraus
 *  (p21Herausnehmen); hier wird geprüft, dass es GENAU das war: je erfolgreicher Wiederherstellung ein leerer Bericht
 *  (Bestandsbetrieb ohne neue Befunde) und nur der Zusatz „keine neuen Befunde“; ohne Wiederherstellung nichts. */
const LEERER_BERICHT = { einteilungen: 0, sperrend: 0, vergangen: 0, befunde: {}, dienstartUnbekannt: 0, begrenzt: false, konflikte: 0 };
function fachpruefungsbericht(szenario, x) {
  const p = x.p21 || { berichte: [], zusaetze: [], pruefzeilen: [] };
  const erfolgreich = x.schritte.filter((s) => s.schritt === "Wiederherstellen" && s.status === 200).length;
  expect(p.berichte, `${szenario}: B-4 Berichte`).toEqual(Array.from({ length: erfolgreich }, () => LEERER_BERICHT));
  for (const z of p.zusaetze) expect(z, `${szenario}: B-4 Zusatz`).toBe(" · Fachprüfung: keine neuen Befunde");
  /* Serverprotokoll: je erfolgreicher Wiederherstellung genau eine Prüfzeile (vor dem Tausch). */
  expect(p.pruefzeilen || [], `${szenario}: B-4 Prüfzeilen`).toEqual(Array.from({ length: erfolgreich }, () => "Fachprüfung: keine neuen Befunde"));
  /* … und genau ein Zusatz in der Erfolgszeile je Wiederherstellung. Der Zusatz am Protokolleintrag erscheint in jeder
     Kopie des Betriebs (Ablage, spätere Antworten) und wird darum oben nur in Form und Vorhandensein geprüft. */
  expect(p.erfolgszeilen || [], `${szenario}: B-4 Erfolgszeilen`).toEqual(Array.from({ length: erfolgreich }, () => " · Fachprüfung: keine neuen Befunde"));
  /* B-6 (W94/W96 F13): je erfolgreicher Wiederherstellung genau eine Angabe der Ist-Zeiten — aus dem jetzigen Stand, hier
     ohne Unterschied zur Sicherung (die Szenarien ändern keine Ist-Zeiten). */
  expect(p.istZeiten || [], `${szenario}: B-6 Ist-Zeiten`).toEqual(Array.from({ length: erfolgreich }, () => ({ quelle: "jetzt", anzahl: 0 })));
  expect(p.istZeilen || [], `${szenario}: B-6 Serverprotokoll`).toEqual(Array.from({ length: erfolgreich }, () => " · Ist-Zeiten aus dem jetzigen Stand: 0 behalten"));
  if (!erfolgreich) expect(p.zusaetze, `${szenario}: B-4 ohne Wiederherstellung kein Zusatz`).toEqual([]);
  else expect(p.zusaetze.length, `${szenario}: B-4 Zusatz im gespeicherten Betrieb`).toBeGreaterThan(0);
  delete x.p21;
}

/** B-5 (Preisentscheidung 03.12.2026 P-7, W14 M-2): Ein neu angelegter Betrieb trägt die Serverfelder `preisversion`
 *  (aktuelle Version) und `preisversionZustimmungen` (leer). Der Lauf nimmt beide vor dem Maskieren heraus
 *  (preisfelderHerausnehmen); hier wird geprüft, dass es GENAU diese Werte waren — nie eine andere Version, nie eine
 *  Zustimmung, die der Server nicht selbst geschrieben hätte. */
/** Genau zwei Formen: der gespeicherte Betrieb und die Sicht mit Preisgrundlage (Betreiber, Leitung) tragen beide Werte;
 *  die Sicht ohne Preisgrundlage (Planung, Beschäftigte, Betriebsrat …) bekommt nach der Katalogregel WEG nur die leere
 *  Liste und keine Version (sicht.mjs, wie die übrigen Vertragslisten). Jede andere Form oder ein anderer Wert ist rot. */
const B5_VOLL = { preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] };
const B5_VOLL_NEUKUNDE = { preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [], istNeukunde: true };
const B5_WEG = { preisversionZustimmungen: [] };   // nach der Kopie (JSON) ohne den Schlüssel preisversion
function preisfelder(szenario, x) {
  for (const f of x.b5 || []) {
    const form = f.preisversion === undefined
      ? B5_WEG
      : (Object.prototype.hasOwnProperty.call(f, "istNeukunde") ? B5_VOLL_NEUKUNDE : B5_VOLL);
    expect(f, `${szenario}: B-5 Preisfelder`).toStrictEqual(form);
  }
  delete x.b5;
}

/** B-6 (W52 Nacharbeit 2, Befund 2; Bericht 04.12. 09:00 Nr. 1): Jede neue Person trägt den Serverstempel `angelegtAm`
 *  (immer, ohne Schalter — fail-closed für das Mindestalter der Lohnfreigabe). Der Lauf nimmt genau dieses Feld der
 *  Personen vor dem Maskieren heraus (personenstempelHerausnehmen); hier wird geprüft, dass jeder Wert eine ISO-Zeit
 *  des Servers aus diesem Lauf ist und dass das Feld sonst nirgends mehr steht. Der Rest bleibt byte-gleich zur Basis. */
const ISO_ZEIT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
// zeit-ok: B-6 prüft, dass der Serverstempel aus diesem Lauf stammt (echte Serveruhr, Klammer Laufbeginn…jetzt).
const LAUF_BEGINN = Date.now();
function personenstempel(szenario, x) {
  for (const v of x.b6 || []) {
    expect(v, `${szenario}: B-6 Form`).toMatch(ISO_ZEIT);
    const t = Date.parse(v);
    expect(t >= LAUF_BEGINN - 60_000 && t <= Date.now(), `${szenario}: B-6 Serverzeit dieses Laufs (${v})`).toBe(true);
  }
  delete x.b6;
  expect(JSON.stringify(x), `${szenario}: B-6 nur an Personen`).not.toContain("\"angelegtAm\"");
}

/** B-7 (Betreiberentscheidung 12.12.2026): Die Anmeldung einer Leitung vermerkt `angemeldetAm` an ihrem Code
 *  (lib/eigensperre.mjs). Genau dieses Feld an Leitungscodes fällt aus dem Vergleich; anderswo darf es nicht stehen. */
function anmeldevermerk(szenario, x) {
  const gehe = (o) => {
    if (!o || typeof o !== "object") return;
    if (o.rolle === "leitung") delete o.angemeldetAm;
    Object.values(o).forEach(gehe);
  };
  gehe(x.ablage);
  expect(JSON.stringify(x), `${szenario}: B-7 nur an Leitungscodes`).not.toContain("\"angemeldetAm\"");
}

/** B-8 (Nr. 46, 13.12.2026): Sicherungsschlüssel tragen Umfang und Zweck; ohne Angabe enthält ein neuer Schlüssel keine
 *  Personaldaten (Inhalt „leitung“ statt „sicherung“, Kopffeld `personaldaten`). Genau diese Werte fallen aus dem Vergleich;
 *  jeder andere Wert ist rot. */
function schluesselumfang(szenario, x) {
  const nimm = (o, feld, soll) => { if (o && o[feld] !== undefined) { expect(o[feld], `${szenario}: B-8 ${feld}`).toBe(soll); delete o[feld]; } };
  for (const s of x.schritte || []) {
    if (s.schritt === "Sicherungsschlüssel anlegen" && s.status === 200) { nimm(s.rumpf, "umfang", "betrieb"); nimm(s.rumpf, "zweck", "datensicherung"); }
    if (/^Vollausgabe/.test(s.schritt) && s.status === 200 && s.rumpf) {
      nimm(s.rumpf, "personaldaten", false); nimm(s.rumpf, "zweck", "datensicherung");
      nimm(s.rumpf, "exportArt", s.schritt === "Vollausgabe mit Sicherungsschlüssel" ? "technische_sicherung" : "kunden_vollausgabe");
      if (s.schritt === "Vollausgabe mit Sicherungsschlüssel") { expect(s.rumpf.inhalt, `${szenario}: B-8 Inhalt`).toBe("leitung"); s.rumpf.inhalt = "sicherung"; }
    }
  }
  /* Ablage: dieselben Angaben am gespeicherten Schlüssel und in den zwei Protokollzeilen. */
  for (const e of x.ablage || []) {
    const d = e && e.wert && e.wert.daten; const w = e && e.wert;
    for (const k of [w, d]) if (k && k.nurSicherung === true) { nimm(k, "umfang", "betrieb"); nimm(k, "zweck", "datensicherung"); }
    for (const k of [w, d]) if (k && typeof k.zusatz === "string") k.zusatz = k.zusatz.replace(" · betrieb · datensicherung", "");
  }
}

/** B-7 (W14, 14.12.2026): Die Löschung braucht die Vorschau. Im Protokoll steht dafür GENAU eine Zeile „vorschau“, und die
 *  Erfolgszeile nennt zusätzlich die Art des Raums. Beides fällt aus dem Vergleich; gelöscht und geantwortet wird wie in der Basis. */
const B7_SZENARIO = "Raum löschen (Bestandsraum)";
function loeschvorschau(szenario, x) {
  const spur = (a) => (/^centric-spur\/.*\/loeschen\//.test(a.schluessel) && a.wert && a.wert.daten) || null;
  const vorschauen = x.ablage.filter((a) => spur(a) && spur(a).ausgang === "vorschau");
  if (szenario !== B7_SZENARIO) { expect(vorschauen, `${szenario}: B-7 keine Vorschau`).toEqual([]); return; }
  expect(vorschauen.map((a) => spur(a).zusatz), "B-7: Protokoll der Vorschau").toEqual(["bd-loesch: kunde"]);
  x.ablage = x.ablage.filter((a) => !vorschauen.includes(a));
  const erfolg = x.ablage.filter((a) => spur(a) && spur(a).ausgang === "erfolg" && String(spur(a).zusatz).startsWith("bd-loesch: "));
  expect(erfolg.map((a) => /^bd-loesch: kunde, \d+ Einträge$/.test(spur(a).zusatz)), "B-7: Erfolgszeile").toEqual([true]);
  spur(erfolg[0]).zusatz = spur(erfolg[0]).zusatz.replace("kunde, ", "");
}

/** B-9 (Betreiberentscheidung 14.12.2026): Ein neu ausgestellter Leitungscode trägt die Frist für die erste Anmeldung
 *  (lib/codes.mjs; der Wert selbst ist in leitungscode-frist-s1.test.js geprüft). Genau dieses Feld an Leitungscodes fällt
 *  aus dem Vergleich; anderswo darf es nicht stehen. */
function erstanmeldefrist(szenario, x) {
  const gehe = (o) => {
    if (!o || typeof o !== "object") return;
    if (o.rolle === "leitung" && o.erstanmeldungBis !== undefined) {
      expect(o.erstanmeldungBis, `${szenario}: B-9 ist eine Zeit`).toBe("<ZEIT>");
      delete o.erstanmeldungBis;
    }
    Object.values(o).forEach(gehe);
  };
  gehe(x.ablage);
  expect(JSON.stringify(x), `${szenario}: B-9 nur an Leitungscodes`).not.toContain("\"erstanmeldungBis\"");
}

/** B-10 (Betreiberentscheidung 15.12.2026 Nr. 9): Höchstlaufzeit eines Sicherungsschlüssels zur Datensicherung 180 statt
 *  365 Tage (lib/sicherungsschluessel.mjs; geprüft in sicherungsschluessel-laufzeit.test.js). Genau dieser Wert in der
 *  Antwort beim Anlegen fällt aus dem Vergleich; jeder andere Wert ist rot. */
function sicherungslaufzeit(szenario, x) {
  for (const s of x.schritte || []) {
    if (s.schritt === "Sicherungsschlüssel anlegen" && s.status === 200 && s.rumpf && s.rumpf.hoechstTage !== undefined) {
      expect(s.rumpf.hoechstTage, `${szenario}: B-10 hoechstTage`).toBe(180);
      s.rumpf.hoechstTage = 365;
    }
  }
}

/** B-11 (P0, Rücksprung des Widerrufstands): Der Server führt den Höchststand der Widerrufbücher als eigene Ablagedatei
 *  `centric/widerrufbuch:hoechststand` und zieht ihn bei jeder Änderung eines Buches nach (Zugang, Konto, Sitzung). Die
 *  Basis vor P0 kannte die Datei nicht. Sie ist reiner Betriebszustand: Statuscodes, Antwortrümpfe und alle übrigen
 *  Ablagedateien müssen weiter der Basis gleichen. Herausgenommen wird NUR diese eine Datei, und nur in dieser Form:
 *  höchstens ein Eintrag je Szenario, Art „neu“ oder „geaendert“, nur die Felder buch/codes/konten, die Zähler ganze Zahlen
 *  ab 0, die Buchkennungen Zeichenketten. Jede andere Form (weitere Felder, anderer Typ, Zähler als Text) bleibt rot. */
const HOECHSTSTAND_SCHLUESSEL = "centric/widerrufbuch:hoechststand";
function hoechststand(szenario, x) {
  const treffer = x.ablage.filter((a) => a.schluessel === HOECHSTSTAND_SCHLUESSEL);
  expect(treffer.length, `${szenario}: B-11 höchstens ein Höchststand`).toBeLessThanOrEqual(1);
  for (const t of treffer) {
    expect(["neu", "geaendert"], `${szenario}: B-11 Art`).toContain(t.art);
    const d = t.wert && t.wert.daten;
    expect(d && typeof d === "object" && !Array.isArray(d), `${szenario}: B-11 Form`).toBe(true);
    expect(Object.keys(d).filter((k) => !["buch", "codes", "konten"].includes(k)), `${szenario}: B-11 fremde Felder`).toEqual([]);
    for (const k of ["codes", "konten"]) if (k in d) expect(Number.isInteger(d[k]) && d[k] >= 0, `${szenario}: B-11 Zähler ${k}`).toBe(true);
    for (const v of Object.values(d.buch || {})) expect(typeof v, `${szenario}: B-11 Buchkennung`).toBe("string");
  }
  x.ablage = x.ablage.filter((a) => a.schluessel !== HOECHSTSTAND_SCHLUESSEL);
}

/** 18.12.2026 (Planhistorie freigegeben, server/lib/planhistorie.mjs): Die Sitzungsantwort der Leitung trägt das Angebotsfeld
 *  planhistorieArchiv (nur mit Wert true, nur Leitung mit Person). Genau dieses Feld fällt aus dem Vergleich mit dem Altbestand;
 *  jeder andere Unterschied bleibt Befund. */
function planhistorieAngebot(x) {
  const gehe = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { o.forEach(gehe); return; }
    if ("planhistorieArchiv" in o) { expect(o.planhistorieArchiv, "Angebotsfeld nur mit true").toBe(true); delete o.planhistorieArchiv; }
    Object.values(o).forEach(gehe);
  };
  gehe(x.schritte);
}

/** 19.12.2026 (W69/W212, CENTRIC_KLAERUNGSBERICHT Vorgabe an): Die Sitzungsantwort meldet das Angebotsfeld
 *  klaerungsbericht (nur mit Wert true) statt HTTP-400-Probe. Genau dieses Feld fällt aus dem Vergleich mit dem Altbestand;
 *  jeder andere Unterschied bleibt Befund. */
function klaerungsberichtAngebot(x) {
  const gehe = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { o.forEach(gehe); return; }
    if ("klaerungsbericht" in o) { expect(o.klaerungsbericht, "Angebotsfeld nur mit true").toBe(true); delete o.klaerungsbericht; }
    Object.values(o).forEach(gehe);
  };
  gehe(x.schritte);
}

/** 25.12.2026 (W26/18.02, server/funktionen/daten.mjs): GET /api/bestand meldet kiNotschalterAktiv (im Normalbetrieb false)
 *  für Leitung/Planer/Betriebsrat ohne Demo. Genau dieses neue boolesche Feld (nur mit Wert false) fällt aus dem Vergleich
 *  mit dem Altbestand; jeder andere Wert lässt die Prüfung scheitern. */
function kiNotschalterAngebot(x) {
  const gehe = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { o.forEach(gehe); return; }
    if ("kiNotschalterAktiv" in o) { expect(o.kiNotschalterAktiv, "W26/18.02 Normalbetrieb false").toBe(false); delete o.kiNotschalterAktiv; }
    Object.values(o).forEach(gehe);
  };
  gehe(x.schritte);
}

/** 18.12.2026 (T-04/T-05, server/lib/teilweg.mjs + daten.mjs): Die Teilweg-Fähigkeiten melden `eintraege: ["personen"]`
 *  und (für Rollen mit Vollschreibrecht) `anhaengen: ["protokoll"]`. Genau diese beiden neuen Felder in `rumpf.teile` fallen
 *  aus dem Vergleich mit dem Altbestand; jeder andere Unterschied bleibt Befund. */
const TEILE_ANHANG_ROLLEN = new Set(["leitung", "planer", "kunde"]);
function teilwegFaehigkeiten(szenario, x) {
  for (const s of x.schritte || []) {
    const r = s && s.rumpf;
    if (!r || !r.teile || typeof r.teile !== "object") continue;
    if ("eintraege" in r.teile) {
      expect(r.teile.eintraege, `${szenario}: T-05 eintraege`).toEqual(["personen"]);
      delete r.teile.eintraege;
    }
    if ("anhaengen" in r.teile) {
      expect(TEILE_ANHANG_ROLLEN.has(r.rolle), `${szenario}: T-04 Rolle ${r.rolle}`).toBe(true);
      expect(r.teile.anhaengen, `${szenario}: T-04 anhaengen`).toEqual(["protokoll"]);
      delete r.teile.anhaengen;
    }
  }
}

/** B-12 (CR-12, Crystal-1.5 Standard-Einheitsfarbe in server/lib/leerbetrieb.mjs): `baueLeerenBetrieb` setzt
 *  `einheiten[id="e1"].farbe` auf `#1D4ED8` statt Alt-Petrol `#017070`. Genau dieser Wert wird vor verdichten()
 *  auf `#017070` zurückgestellt; jeder andere Wert lässt die Prüfung scheitern. */
function einheitFarbeCR12(szenario, x) {
  for (const v of x.b12 || []) expect(v, `${szenario}: B-12 CR-12 Einheitsfarbe`).toBe("#1D4ED8");
  delete x.b12;
}

/** B-14 (Variante C, 01.01.2027, ID 08.04 Lohnfreigabe): GET /api/bestand meldet für Leitung/Kunde immer
 *  `lohn: { vierAugen: true }`; die Betreibersicht meldet `lohnFreigabeStandard` rein lesend und ohne Personenbezug
 *  (`{ aktiv: false, version: 0, seit: null, vorgemerkt: null }` ohne Regel). Nur exakt diese beiden Werte in `schritte`
 *  fallen aus dem Vergleich mit dem Altbestand; jede andere Form oder jeder Fund in `ablage` bleibt rot. */
function varianteCAngebot(szenario, x) {
  const gehe = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { o.forEach(gehe); return; }
    if ("lohn" in o) {
      if ("rolle" in o) expect(["leitung", "kunde"], `${szenario}: B-14 lohn Rolle`).toContain(o.rolle);
      expect(o.lohn, `${szenario}: B-14 lohn`).toEqual({ vierAugen: true });
      delete o.lohn;
    }
    if ("lohnFreigabeStandard" in o) {
      expect(o.lohnFreigabeStandard, `${szenario}: B-14 lohnFreigabeStandard`).toEqual({ aktiv: false, version: 0, seit: null, vorgemerkt: null });
      delete o.lohnFreigabeStandard;
    }
    Object.values(o).forEach(gehe);
  };
  gehe(x.schritte);
}

const B15_SZENARIO = "M2 Personen ohne Leitungsperson: Leitung nur über Altcode ohne Person — alle Wege";
/** B-15 (W35-31): Eine Kunden-Vollausgabe per Sitzung ohne hinterlegte Betreiberfreigabe wird mit 403
 *  BETREIBER_FREIGABE_FEHLT abgewiesen und entsprechend protokolliert; die technische Sicherung über den
 *  Sicherungsschlüssel bleibt 200 und wird unverändert gegen die Golden geprüft. */
function vollausgabeFreigabeW3531(szenario, i, g) {
  if (szenario !== B15_SZENARIO) return { iSchritte: i.schritte, gSchritte: g.schritte, iAblage: i.ablage, gAblage: g.ablage };
  const istVs = i.schritte.filter((s) => s.schritt === "Vollausgabe");
  expect(istVs, `${szenario}: B-15 Vollausgabe`).toEqual([{
    schritt: "Vollausgabe",
    status: 403,
    rumpf: {
      code: "BETREIBER_FREIGABE_FEHLT",
      fehler: "Für diesen vollständigen Export liegt keine vom Betreiber hinterlegte Freigabe vor.",
    },
  }]);
  const istSpur = (a) => /^centric-spur\/.*\/vollausgabe\//.test(a.schluessel) && a.wert && a.wert.daten
    && a.wert.daten.ausgang === "abgewiesen" && a.wert.daten.zusatz === "Exportfreigabe: BETREIBER_FREIGABE_FEHLT";
  const goldSpur = (a) => /^centric-spur\/.*\/vollausgabe\//.test(a.schluessel) && a.wert && a.wert.daten
    && a.wert.daten.ausgang === "erfolg" && a.wert.daten.zusatz === "Sitzung · bd-m2";
  const gefunden = i.ablage.filter(istSpur);
  expect(gefunden.map((a) => a.wert.daten), `${szenario}: B-15 Protokoll`).toEqual([{
    art: "vollausgabe",
    ausgang: "abgewiesen",
    kennung: "s:<ZUFALL>",
    zeit: "<ZEIT>",
    zusatz: "Exportfreigabe: BETREIBER_FREIGABE_FEHLT",
  }]);
  expect(g.ablage.filter(goldSpur)).toHaveLength(1);
  return {
    iSchritte: i.schritte.filter((s) => s.schritt !== "Vollausgabe"),
    gSchritte: g.schritte.filter((s) => s.schritt !== "Vollausgabe"),
    iAblage: i.ablage.filter((a) => !istSpur(a)),
    gAblage: g.ablage.filter((a) => !goldSpur(a)),
  };
}

function bereinigt(szenario, ist) {
  const x = kopie(ist);
  planhistorieAngebot(x);
  klaerungsberichtAngebot(x);
  kiNotschalterAngebot(x);
  varianteCAngebot(szenario, x);
  teilwegFaehigkeiten(szenario, x);
  personenstempel(szenario, x);
  preisfelder(szenario, x);
  einheitFarbeCR12(szenario, x);
  ohneStrengAngabe(szenario, x);
  ohneZweifaktorAngabe(szenario, x);
  bindungBeimUmschluesseln(szenario, x);
  fachpruefungsbericht(szenario, x);
  anmeldevermerk(szenario, x);
  erstanmeldefrist(szenario, x);
  schluesselumfang(szenario, x);
  sicherungslaufzeit(szenario, x);
  loeschvorschau(szenario, x);
  hoechststand(szenario, x);
  return x;
}

const marken = (e) => e.ablage.filter((a) => /^centric\/erstleitung-(regime|marke):/.test(a.schluessel));
const schritt = (e, name) => { const s = e.schritte.find((x) => x.schritt === name); if (!s) throw new Error(`Schritt ${name} fehlt`); return s; };
/** Für die Kipp-Szenarien: die bekannte Marke, Vermerk und Kennzeichen herausnehmen — der Rest muss der Basis gleichen. */
function ohneRegime(x) {
  const y = kopie(x);
  kiNotschalterAngebot(y);
  personenstempel("kipp", y);
  preisfelder("kipp", y);
  einheitFarbeCR12("kipp", y);
  fachpruefungsbericht("kipp", y);                                          // B-4: in den Kipp-Szenarien ohne Wiederherstellung leer
  erstanmeldefrist("kipp", y);
  hoechststand("kipp", y);                                                  // B-11: Höchststand des Widerrufstands (P0)
  y.ablage = y.ablage.filter((a) => !/^centric\/erstleitung-regime:/.test(a.schluessel)).map((a) => {
    if (a.wert && a.wert.daten && a.wert.daten.erstleitung) { const c = kopie(a); delete c.wert.daten.erstleitung; return c; }
    return a;
  }).map((e) => JSON.stringify(e)).sort().map((e) => JSON.parse(e));
  for (const s of y.schritte) if (s.rumpf && Array.isArray(s.rumpf.zugaenge))
    for (const z of s.rumpf.zugaenge) delete z.erstanmeldung;
  ohneStrengAngabe("kipp", y);
  ohneZweifaktorAngabe("kipp", y);
  anmeldevermerk("kipp", y);
  return y;
}

describe.each(SCHALTER)("Bestandsbetriebe, Schalter %s", (_name, wert) => {
  /** @type {Record<string, any>} */
  let ist;
  beforeAll(async () => { ist = await lauf({ wurzel: WURZEL, schalter: wert }); }, 900_000);

  it("Katalog vollständig: dieselben Szenarien wie die Golden-Aufzeichnung", () => {
    expect(Object.keys(ist).sort()).toEqual([...NAMEN].sort());
  });

  it.each(GLEICH)("gleich: %s", (name) => {
    const g = GOLDEN.szenarien[name];
    const i = bereinigt(name, ist[name]);
    /* Kein Bestandsbetrieb bekommt eine Marke. */
    expect(marken(i)).toEqual([]);
    const vgl = vollausgabeFreigabeW3531(name, i, g);
    expect(vgl.iSchritte).toEqual(vgl.gSchritte);
    expect(vgl.iAblage).toEqual(vgl.gAblage);
  });

  /* ---------------- KIPP: was einen Betrieb streng macht ---------------- */
  it("KIPP-1 /api/zugaenge (nur Betreiber): leerer Bestandsbetrieb ohne Zugänge — Regime-Marke, Erstanmeldecode", () => {
    const n = kipp("KIPP-1"); const g = GOLDEN.szenarien[n]; const i = ist[n];
    expect(marken(g)).toEqual([]);
    expect(marken(i).map((m) => [m.schluessel, m.wert.daten.durch])).toEqual([["centric/erstleitung-regime:bd-k1:bd-k1", "Erstanmeldecode"]]);
    expect(schritt(i, "Zugänge").rumpf.zugaenge[0].erstanmeldung).toBe(true);
    expect(ohneRegime(i)).toEqual(g);
  });

  it("KIPP-2 /api/zugaenge im offenen Fenster: ein schon ausgegebener Leitungscode ohne Person wird abgewiesen (Aussperrung)", () => {
    const n = kipp("KIPP-2"); const g = GOLDEN.szenarien[n]; const i = ist[n];
    expect(marken(g)).toEqual([]);
    expect(marken(i).map((m) => m.schluessel)).toEqual(["centric/erstleitung-regime:bd-k2:bd-k2"]);
    expect(schritt(g, "anmelden alter Leitungscode").status).toBe(200);
    expect(schritt(i, "anmelden alter Leitungscode").status).toBe(403);
    expect(schritt(i, "anmelden alter Leitungscode").rumpf.fehler).toBe(OHNE_PERSON);
    /* Nur der Leitungscode ohne Person wird Erstanmeldecode, der Planungscode nicht. */
    expect(schritt(i, "Zugänge").rumpf.zugaenge.map((z) => z.erstanmeldung === true)).toEqual([false, true]);
  });

  it("KIPP-3 /einrichten (Verwaltungsgeheimnis/Verwalter): leerer Bestandsbetrieb ohne Zugänge — Regime-Marke", () => {
    const n = kipp("KIPP-3"); const g = GOLDEN.szenarien[n]; const i = ist[n];
    expect(marken(g)).toEqual([]);
    expect(marken(i).map((m) => [m.schluessel, m.wert.daten.durch])).toEqual([["centric/erstleitung-regime:bd-k3:bd-k3", "Erstanmeldecode"]]);
    expect(ohneRegime(i)).toEqual(g);
  });

  it("KIPP-4 Betreiber-PUT: Betrieb entfernt und mit derselben Kennung wieder eingefügt — streng, Leitungscode ohne Person ausgesperrt", () => {
    const n = kipp("KIPP-4"); const g = GOLDEN.szenarien[n]; const i = ist[n];
    expect(schritt(g, "PUT B wieder").status).toBe(200);
    expect(schritt(i, "PUT B wieder").status).toBe(200);
    expect(marken(g)).toEqual([]);
    expect(marken(i).map((m) => [m.schluessel, m.wert.daten.durch])).toEqual([["centric/erstleitung-regime:bd-k4:bd-k4-b", "Betreiber"]]);
    expect(schritt(g, "anmelden Leitung B nachher").status).toBe(200);
    expect(schritt(i, "anmelden Leitung B nachher").status).toBe(403);
    expect(schritt(i, "anmelden Leitung B nachher").rumpf.fehler).toBe(OHNE_PERSON);
  });

  it("KIPP-5 Betreiber-PUT: neuer Betrieb im Bestandsraum — nur er wird streng, der Bestandsbetrieb bleibt", () => {
    const n = kipp("KIPP-5"); const g = GOLDEN.szenarien[n]; const i = ist[n];
    expect(marken(i).map((m) => m.schluessel)).toEqual(["centric/erstleitung-regime:bd-k5:bd-k5-neu"]);
    expect(schritt(i, "anmelden Leitung A (Bestandsbetrieb)")).toEqual(schritt(g, "anmelden Leitung A (Bestandsbetrieb)"));
    expect(ohneRegime(i)).toEqual(g);
  });

  it("KIPP-6 /api/bestand-anlegen: ein neuer Raum ist streng ab der Anlage (kein Bestandsbetrieb)", () => {
    const n = kipp("KIPP-6"); const g = GOLDEN.szenarien[n]; const i = ist[n];
    expect(marken(i).map((m) => m.schluessel)).toEqual(["centric/erstleitung-regime:bd-k6:bd-k6"]);
    expect(ohneRegime(i)).toEqual(g);
  });
});

/* --------------------------------------------------------------------------
   UHRGETRIEBEN (pruefungen/hilfen/erstleitung-bestand-szenarien.mjs): Nur genau
   die beiden Schreibvorgänge nach der Uhr fallen aus dem Vergleich — jede
   andere Form bleibt ein Unterschied. Nachstellen unter Last:
   BDIFF_PAUSE_MS=61000 BDIFF_PAUSE_VOR="^KIPP-(1|3|6)" (Aufruf wie oben).
   -------------------------------------------------------------------------- */
describe("UHRGETRIEBEN: nur genau diese Form fällt aus dem Vergleich", () => {
  it("Bindung (geändert) und Sitzungsaktivität (neu/geändert) — sonst nichts", () => {
    const h = (daten) => ({ daten, etag: "\"<ZUFALL>\"", fassung: 1, metadata: {}, typ: "json" });
    const bindung = { art: "geaendert", schluessel: "centric-sitzungen/skbindung", wert: h({ bindung: "<ZUFALL>" }) };
    const ta = (art) => ({ art, schluessel: "centric-sitzungen/ta:<ZUFALL>", wert: h({ zuletzt: "<MS>" }) });
    expect([bindung, ta("neu"), ta("geaendert")].map(uhrgetrieben)).toEqual([true, true, true]);
    const nein = [
      { ...bindung, art: "neu" },                                                     /* erstes Anlegen (M2) bleibt verglichen */
      { ...bindung, wert: h({ bindung: "<ZUFALL>", raum: "bd-m1" }) },                 /* weiteres Feld */
      { ...ta("neu"), wert: h({ zuletzt: "<MS>", erstleitung: true }) },              /* weiteres Feld */
      { ...ta("neu"), wert: { ...h({ zuletzt: "<MS>" }), metadata: { durch: "x" } } }, /* andere Hülle */
      { art: "weg", schluessel: "centric-sitzungen/ta:<ZUFALL>" },                     /* Entfernen */
      { ...ta("neu"), schluessel: "centric-sitzungen/t:<ZUFALL>" },                    /* die Sitzung selbst */
      { ...ta("neu"), schluessel: "centric/erstleitung-regime:bd-m1:bd-m1" },          /* eine Marke */
      { ...bindung, schluessel: "centric/skbindung" },                                 /* andere Ablage */
    ];
    expect(nein.map(uhrgetrieben)).toEqual(nein.map(() => false));
  });
});

/* --------------------------------------------------------------------------
   B-3 (Oberfläche): Die erste Person eines leeren Bestandsbetriebs entsteht
   im bisherigen Ablauf (sitzungAltweg) Feld für Feld wie vor #281 (inline in
   src/App.jsx der Basis, hier abgeschrieben) — mit EINER Abweichung: `email`
   ist leer statt der Kontaktadresse des Betriebs (Betreiberentscheidung
   E-Mail, 2026-11-13).
   -------------------------------------------------------------------------- */
describe("B-3: bisheriger Ablauf der Oberfläche für Bestandsbetriebe", () => {
  /** Der Ablauf vor #281 (src/App.jsx, integration/release-v4 bcddf680), nur der Zweig „Betrieb ohne Personen“. */
  function basisErstePerson(mand, zugang, tag, id) {
    const ersteEinheit = (mand.einheiten || [])[0];
    return { id, vorname: "", nachname: ROLLENBEZEICHNUNG[zugang.rolle] || "Leitung", funktion: ROLLENBEZEICHNUNG[zugang.rolle] || "Leitung",
      email: mand.kontakt || "", zugehoerigkeit: ersteEinheit ? [{ ab: mand.seit || tag, einheitId: ersteEinheit.id }] : [],
      eintritt: mand.seit || tag, austritt: null, wochenstunden: (mand.einstellungen || {}).wochenstunden || 40,
      urlaubsanspruch: (mand.einstellungen || {}).urlaubsanspruch || 30, urlaubsuebertrag: 0, stundenuebertrag: 0,
      qualifikationen: [], teilzeit: null, springer: false, einschraenkungen: {}, rolle: zugang.rolle, rolleSeit: tag,
      rolleVerlauf: [], bereich: "ALLE", status: "aktiv", imSchichtdienst: false };
  }
  it.each(["leitung", "planer", "betriebsrat"])("Code %s ohne Person, Betrieb leer: gleich bis auf email", (rolle) => {
    const mand = { id: "m1", name: "Haus", kontakt: "kontakt@beispiel.invalid", seit: "2026-01-01", einheiten: [{ id: "e1" }],
      einstellungen: {}, personen: [] };
    const zugang = { rolle, person: null, betrieb: 0, demo: false, erstleitungStreng: false };
    const r = sitzungAltweg({ mandanten: [mand] }, zugang, "2026-11-14", () => "p_fest01");
    expect(r.fehler).toBeNull();
    const p = r.bestand.mandanten[0].personen[0];
    const basis = basisErstePerson(mand, zugang, "2026-11-14", "p_fest01");
    expect(p.email).toBe("");
    expect(basis.email).toBe("kontakt@beispiel.invalid");
    expect({ ...p, email: null }).toEqual({ ...basis, email: null });
    expect(r.bestand.session).toEqual({ rolle: "kunde", mandantId: "m1", personId: "p_fest01" });
  });
});
