/* ==========================================================================
   V4-3b (vierzehnter Schnitt) — Zeile „Selbsttest“: Form-Literal auf Radiusstufe, Farbliterale geprüft

   Akzeptanz (docs/acc45/work-packages.json, V4-3b): Inline-borderRadius/boxShadow-Literale der Hauptansicht durch
   Tokens ersetzt; keine Änderung an Fachlogik, Rollen, Accessible Names oder Klassennamen.
   Nur das bestehende V4-System: Radiusstufen V4_RADIEN (src/v4/tokens.js) als var(--v4-r-…). Keine Neugestaltung.
   Zuordnung wie in den Schnitten 1–13 (pruefungen/v4-radiusstufen.mjs): gleicher Wert → gleiche Stufe, sonst die
   nächste (Gleichstand: die größere), pille nur bei Radius >= halbe kleinere Kante.

   Zeile „Selbsttest“ (werkzeug/v4-inventar.mjs, HAUPTANSICHT_DATEIEN) = src/pruefung.jsx und
   src/ansichten/testablauf.jsx, gemessen auf fd9dea35: 2 Dateien, 7843 Zeilen, Form 1/2, 77 Farbliterale (alle in
   pruefung.jsx), 1 Form-Literal (testablauf.jsx), 5 Inline-Stile (alle in testablauf.jsx), „voll V4“ 0/2.

   Ergebnis: 1 Radius auf Stufe (Testablauf-Leiste 12 → mittel, 12 px, keine sichtbare Änderung). Die 77 Farbliterale
   bleiben: Keines ist eine Bildschirmfarbe. pruefung.jsx rendert kein JSX (kein Element, kein className, kein
   Inline-Stil); „sichtbar“ ist die Datei für das Inventar nur wegen HTML in Zeichenketten (Druckdokumente). Die
   Literale sind
     - 42 Fachdaten-Kopien (Rollen-, Abwesenheits-, Dienst- und Einheitsfarben der Prüfmandanten): gespeicherte Daten,
       die als Hex weiterverarbeitet werden; ein var(--v4-…) wäre dort kein Farbwert;
     - 21 Farben in Druckdokumenten (Rechnung, Handbuch): eigenes HTML-Dokument mit eigenem <style>, ohne die
       CSS-Variablen der Anwendung; var(--v4-…) bliebe dort ungelöst;
     - 14 Referenzwerte in Prüfaussagen (Kontrast gegen Weiß/Schwarz, Soll-Grundfläche): Sie prüfen gerade die
       Palette; ein Token an ihrer Stelle verfälscht die Aussage, und kontrastVon misst var(--v4-…) nicht (null).
   Deshalb Ausnahme „Messgrenze/Referenzpalette“ (V4-3d, offen, nicht entschieden).

   Beleg „nichts außer Radius“: Rückrechnung beider Dateien byte-gleich zur Basis fd9dea35 (SHA-256 aus der Fixture, ohne
   Git); die dreizehn früheren Schnitte der Fixture sind byte-gleich (SHA-256 über ihr JSON). Dazu ein Attributwächter.
   Grenze des Attributwächters (Hinweise aus #460/#463/#465/#466/#467): Er erfasst Boolean- und Spread-Attribute,
   Stilschlüssel, className und onClick nicht; das deckt die Rückrechnung (byte-gleich) ab. In testablauf.jsx findet
   er nur role="status", in pruefung.jsx nur name="theme-color" (Zeichenkette im Selektor).

   Keine Uhr im Prüfwert (der Darstellungstest rechnet das Ablaufdatum relativ zu heute()), kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inventar, jeHauptansicht, hauptansicht, ohneKommentare, zusammenfassung, HAUPTANSICHT_DATEIEN }
  from "../werkzeug/v4-inventar.mjs";
import { Testablauf } from "../src/ansichten/testablauf.jsx";
import { heute } from "../src/lib/datum.js";
import { pISO } from "../src/regelwerk.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { V4_RADIEN, v4AlsAltePalette } from "../src/v4/tokens.js";
import { regelStufe, ladeBasisFixture, abgleichMitFixture, gitGegenprobe, fixtureBefunde, sha256, SCHNITTE, ansichtVon }
  from "./v4-radiusstufen.mjs";
import { fruehereOhneW107 } from "./w107-nachtrag.mjs";   // W107: Verschiebung von schichtmodelle.jsx in der Fixture, genau zurückgenommen
import { ohneW20Nachtrag } from "./w20-nachtrag.mjs";   // W20: DST-Kalendertagsdifferenz über tagNr() in testablauf.jsx

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

/** Basis des Schnitts (origin/integration/release-v4 mit V4-3b Schnitt 1–13, #467). */
const BASIS = "fd9dea357091659345e5b53e5f9d1604bc453055";
const SCHNITT = "Selbsttest";
const ZEILE = "Selbsttest";
const PRUEF = "src/pruefung.jsx";
const ABLAUF = "src/ansichten/testablauf.jsx";

/** Bewusste Abweichung von der Basis, nicht Teil des Radiusschnitts: QS-2 Nachtrag (PR #478) ersetzt in
 *  src/pruefung.jsx die Wandzeit-Zusicherung „Erster Aufbau unter 500 ms“ (+32 Zeilen, Zähler `fehl` in memo).
 *  Zweite bewusste Abweichung (Planungsassistent, Gründe offener Stellen): die abweichende Kopie von planeMonat
 *  (53 Zeilen) entfällt, der Selbsttest nutzt planeMonat aus src/lib/fachlogik.js; +3 Zeilen (zwei Imports, eine
 *  Zusicherung): 7805 → 7755 Zeilen, zeilenMehr 32 → -18.
 *  Dritte bewusste Abweichung (Selbsttest vom Kalendertag unabhängig, 2026-11-28): vier Zusicherungen in selbsttest()
 *  wurden datumsfest gemacht (vier Zeilen ersetzt, Zeilenzahl unverändert 7755, zeilenMehr -18 bleibt); Prüfsumme
 *  a028bb17… → a2508984… (Nachweis: docs/acc45/QS-ZEITABHAENGIGKEIT.md, Abschnitt 1.4).
 *  Vierte bewusste Abweichung (Rufbereitschaft nur über die Form, P5, Betreiberentscheidung 2026-11-29, PR #645):
 *  Ruhezeit-Befund und Rufstunden der Selbsttest-Kopie nehmen nur noch Form „ruf“ aus bzw. zählen nur sie (zwei
 *  Zeilen ersetzt, wie ruhezeitAusgenommen in server/lib/regelwerk.mjs und fachlogik.js; Zeilenzahl unverändert,
 *  zeilenMehr -18 bleibt); Prüfsumme a2508984… → 2787a399….
 *  Fünfte bewusste Abweichung, zwei Teile: (a) W3 2026-12-03: die Kopie des Schnellsuche-Befehls „Prüfung öffnen“ zielt auf
 *  „pruef“ statt „pruefung“ (ein Wort); (b) V4-Tokens Version 2 (Designreferenz 2026-12-03): drei Farbzusicherungen folgen der
 *  neuen Palette (Grundfläche #d9e4e8; Kartenrand gegen die Kartenfläche; Hover-Akzent dunkler, geprüft Unterscheidbarkeit und
 *  Schrift >= 4,5:1). Zeilenzahl unverändert, zeilenMehr -18 bleibt; Prüfsumme 2787a399… → 43f3bde6… (beide Teile zusammen).
 *  Sechste bewusste Abweichung (V4-Tokens Version 3, Auftrag Koordinator 2026-12-03, Inter-Reste): die Schriftfamilie der
 *  Selbsttest-Oberfläche (FONT) und der Druckstil der Handbuch-Kopie nennen 'Instrument Sans' statt Inter (zwei Zeilen
 *  ersetzt, Zeilenzahl unverändert, zeilenMehr -18 bleibt); Prüfsumme 43f3bde6… → 8016ad1a….
 *  Siebte bewusste Abweichung (Betreiberentscheidung 04.12.2026 Nr. 13, W44): „sperreEigen“ ist kein Merkmal des Pakets
 *  Sicherheit mehr. sperreWirkt der Kopie lässt eigene Vorgaben in jeder Stufe wirken (E-21), das Sicherheitskapitel der
 *  Handbuch-Kopie hängt am gebuchten Paket statt am Merkmal (ohne Modulabfrage, G10), die Zusicherung „Sicherheitsbetrieb
 *  setzt eigene Vorgaben durch“ wird zu zwei Zusicherungen (kein Paketmerkmal mehr; wirkt ohne Paket). +5 Zeilen
 *  (7755 → 7760), zeilenMehr -18 → -13; Prüfsumme 8016ad1a… → 865776f1….
 *  Achte bewusste Abweichung (W80 F7, Betreiberentscheidung 04.12.2026 15:00 F7): die besetzung() der Selbsttest-Kopie
 *  erkennt nicht festgelegten Bedarf (mindestTagOffen aus server/lib/isteinfrieren.mjs, kein Absturz an fehlendem mindest)
 *  und urteilt über besetzungUrteil (server/lib/engine/plan.mjs): Status „offen“, nie „ok“; zwei Imports, Export
 *  besetzungSelbsttest für pruefungen/w80-f7-rest.test.js. +9 Zeilen (7760 → 7769), zeilenMehr -13 → -4;
 *  Prüfsumme 865776f1… → f746605a….
 *  Neunte bewusste Abweichung (Textabgleich Preisarchitektur, 11.12.2026, Beschluss 03.12. P-1/P-5): die Tour- und Handbuch-Kopien
 *  und die Kennzeichnung des Preismodells der Testkopie nennen nicht mehr „gerechnet wird je Standort“, Hochstufung und Mengenstaffel,
 *  sondern Grundpreis je Betrieb, Zusatzplaner und Zusatzstandorte (nur Zeichenketten und ein Kommentar; Zeilenzahl unverändert,
 *  zeilenMehr -4 bleibt); Prüfsumme f746605a… → 7b94ab96….
 *  Zehnte bewusste Abweichung (Betreiberentscheidung 12.12.2026 19:00 Nr. 6): die Handbuch-Kopie nennt bei der
 *  Organisationsleitung nicht mehr „Genau eine je Betrieb“, sondern mehrere gleichberechtigte Leitungspersonen und die
 *  Zugangsliste (eine Zeichenkette; Zeilenzahl unverändert, zeilenMehr -4 bleibt); Prüfsumme 7b94ab96… → 881d2939….
 *  Elfte bewusste Abweichung (Nachtrag Variante A, 12.12.2026): dieselbe Zeichenkette nennt die Identitätsklärung durch den
 *  Betreiber für die Zustimmung einer weiteren Leitung (Zeilenzahl unverändert); Prüfsumme 881d2939… → 30eb30e3….
 *  Zwölfte bewusste Abweichung (WP-19.R, 13.12.2026): paketeFuerBranche schlägt dem Rettungsdienst wie der Server das Paket
 *  „pflege“ vor (eine Zeichenkette; Zeilenzahl unverändert); Prüfsumme 30eb30e3… → 4d7a269b….
 *  Dreizehnte bewusste Abweichung (Betreiberentscheidung 15.12.2026, „alte Soll-Kopie in src/pruefung.jsx beseitigen“): die eigene
 *  Soll-Rechnung der Selbsttest-Kopie (Wochenstunden / 5 je Werktag Mo–Fr) und ihre Gutschrift (Wochenstunden / 5 je Plantag) entfallen;
 *  sollStunden und istStunden der Kopie lesen sollMonat und gutschriftTag aus server/lib/monatssoll.mjs (ein Import, ein Kommentar,
 *  sechs Zeilen Rechnung weniger). -2 Zeilen (7769 → 7767), zeilenMehr -4 → -6; Prüfsumme 4d7a269b… → b5c66863….
 *  Vierzehnte bewusste Abweichung (W35-ENTERPRISE-EINHEIT, 19.12.2026): PDF- und HTML-Rechnungserzeugung der Selbsttest-Kopie
 *  (WINANSI mit „−“, PDF_ERSATZ für →/≥/≤, bauePDFOps/bauePDFSeiten, pdfUmbruch, mehrseitiges rechnungPDF, escHtml in rechnungHTML;
 *  exakt 9 Hex-Farben unverändert, mandantPaketkosten-Aufruf für g9-verkauf.test.js unverändert) mit src/lib/fachlogik.js abgeglichen.
 *  +91 Zeilen (7767 → 7858), zeilenMehr -6 → 85; Prüfsumme b5c66863… → 9a892d39….
 *  Fünfzehnte bewusste Abweichung (W45-PARITAET-CLEANUP, 19.12.2026): rechnungPDF sichert rg.betreiber.anschrift mit
 *  `|| ""` ab (2 Stellen), baueRechnung nutzt exportiertes rechnungsIdHash aus src/lib/fachlogik.js statt m.id.slice(-4).
 *  Zeilenzahl unverändert (7858), zeilenMehr 85 bleibt; Prüfsumme 9a892d39… → 5a3f6a02….
 *  Sechzehnte bewusste Abweichung (W54-CRYSTAL15-CORE-PORT, Crystal 1.5 Designsystem Stufe b): die Soll-Grundfläche der Prüfung
 *  „Die helle Grundflaeche ist die V4-Grundflaeche“ ist der neue Token V4_FARBEN.hell.bg (#f0ece5 statt #d9e4e8; ein Farbliteral in
 *  src/pruefung.jsx, Zeilenzahl unverändert 7858, zeilenMehr 85 bleibt; die Prüfung bleibt gleich streng); Prüfsumme 5a3f6a02… → 58965995….
 *  Siebzehnte bewusste Abweichung (W69-DATEV-UND-RECHNUNG-AUDIT, 19.12.2026): rechnungPDF bricht lange Firmen-, Mandanten- und
 *  Anschriftenzeilen über pdfUmbruch um und kürzt die Fußzeile vor „Seite i / n“ mit Auslassungspunkten (Parität mit
 *  src/lib/fachlogik.js, 0 neue Farb-/Formliterale). +8 Zeilen (7858 → 7866), zeilenMehr 85 → 93; Prüfsumme 58965995… → b26d52e8….
 *  Achtzehnte bewusste Abweichung (P0-ABRECHNUNG-01, 20.12.2026, Pin-Neubasierung PR #757): src/pruefung.jsx:207 übergibt die
 *  kanonische Inklusivpaket-Zahl an branchenpaketeZeile(undefined, undefined, 2) (0 neue Farb-/Formliterale, 0 Attributänderungen).
 *  Zeilenzahl unverändert (7866), zeilenMehr 93 bleibt; Prüfsumme b26d52e8… → 39c9f28a….
 *  Neunzehnte bewusste Abweichung (CR-10-FIX, 20.12.2026): Druckdokument-Kopien rechnungHTML (9 Hex-Literale unverändert)
 *  und handbuchDruck (12 Hex-Literale unverändert, Geist statt Instrument Sans) in src/pruefung.jsx auf Crystal-1.5-Tokens
 *  (#302721, #625950, #8f412b, #d7cdc0, #e3dbd0, #e6f2e8, #2a644a) angeglichen (Parität zu src/lib/fachlogik.js und
 *  src/lib/handbuch.js, 0 neue Farb-/Formliterale, 0 Attributänderungen). Zeilenzahl unverändert (7866), zeilenMehr 93 bleibt;
 *  Prüfsumme 39c9f28a… → dbb29358….
 *  Zwanzigste bewusste Abweichung (W3-SYNC / D-18, 22.12.2026): Zwei veraltete DATEV-Hinweistexte in src/pruefung.jsx:3093,3709
 *  auf „CSV im DATEV-nahen Format (kein amtliches/herstellerzertifiziertes Importformat)“ angeglichen (0 neue Farb-/Formliterale,
 *  0 Attributänderungen, Zeilenzahl unverändert 7866, zeilenMehr 93 bleibt); Prüfsumme dbb29358… → 02dda394….
 *  Einundzwanzigste bewusste Abweichung (SI-P13 / Bundle-V, 24.12.2026): pdfText in src/pruefung.jsx bereinigt
 *  null/undefined, \r/\n/\t, \u202f und C0/DEL/C1-Steuerzeichen außerhalb von WINANSI; personenAus maskiert
 *  RegExp-Metazeichen via escRe (Parität mit src/lib/fachlogik.js, 0 neue Farb-/Formliterale, 0 Attributänderungen).
 *  +5 Zeilen (7866 → 7871), zeilenMehr 93 → 98; Prüfsumme 02dda394… → 31297764….
 *  Zweiundzwanzigste bewusste Abweichung (Wave-25Z / Z-ROLLOVER-2027-A, 27.12.2026): Brandenburg (BB) Ostersonntag und
 *  Pfingstsonntag nach § 2 Abs. 1 FTG Brandenburg in feiertage() (+2 Zeilen, 7871 → 7873, zeilenMehr 98 → 100);
 *  Prüfsumme 31297764… → 689cafd2….
 *  Dreiundzwanzigste bewusste Abweichung (PR #911, W02-A5 + W13-HYGIENE, 27.12.2026): imDienstImMonat für P05/A-5 Variante A
 *  sowie Farbabgleich #017070 → #1D4ED8 in leererMandant (0 neue Zeilen, 7873, zeilenMehr 100 bleibt, 77 Hex-Literale unverändert);
 *  Prüfsumme 689cafd2… → a8012f71….
 *  Vierundzwanzigste bewusste Abweichung (PR #968, W29-04B/pr967, 29.12.2026): ermuedung() in src/pruefung.jsx liest
 *  ausgleichGrenze über kontoGrenzen(m).warn (statt Tippfehler ausgleichsgrenze), sichert konto === null ab (ISTDATEN_TEXT / n1Ist)
 *  und ergänzt die Selbsttest-Zusicherung „Ermuedung nutzt ausgleichGrenze (20 h vs 60 h)“ (+20 Zeilen, 7873 → 7893,
 *  zeilenMehr 100 → 120, 0 neue Farb-/Formliterale, 77 Hex-Literale unverändert); Prüfsumme a8012f71… → 14236e1f….
 *  Fünfundzwanzigste bewusste Abweichung (Wave 8, ausgleich-defaults, 29.12.2026): leererMandant() in src/pruefung.jsx:5044
 *  setzt ausgleichGrenze: 40 statt ausgleichsgrenze: 40 (0 neue Zeilen, 7893 bleibt, zeilenMehr 120 bleibt,
 *  0 neue Farb-/Formliterale, 77 Hex-Literale unverändert); Prüfsumme 14236e1f… → fe447ec9….
 *  Sechsundzwanzigste bewusste Abweichung (PB-36-11 Parität, 29.12.2026): baueMandant() in src/pruefung.jsx:298-305
 *  entfernt den stillschweigenden §-34a-Fallback (wie src/lib/fachlogik.js:268-272), Sachkunde §34a (:514) und
 *  Staplerschein (:532) erhalten explizite Ebene/Bezug/Grundlage (DGUV Vorschrift 68 für Staplerschein; -2 Zeilen,
 *  7893 → 7891, zeilenMehr 120 → 118, 0 neue Farb-/Formliterale, 77 Hex-Literale unverändert);
 *  Prüfsumme fe447ec9… → 615ed143….
 *  Siebenundzwanzigste bewusste Abweichung (W22-04 / E7.2 A-7, 31.12.2026): ruhezeitVerletzt in src/pruefung.jsx
 *  delegiert auf ruhezeitStunden + ruhezeitWirksamFuer (12 h § 13 JArbSchG für Jugendliche; -3 Zeilen,
 *  7891 → 7888, zeilenMehr 118 → 115, 0 neue Farb-/Formliterale, 77 Hex-Literale unverändert);
 *  Prüfsumme 615ed143… → 347e5566….
 *  Achtundzwanzigste bewusste Abweichung (W30 / W15+W17, PR #1123, 31.12.2026): src/pruefung.jsx importiert
 *  csvText/csvFeld aus ./csvfeld.js, stellt datevCSV auf 8 Spalten (Monat/Jahr) mit CWE-1236-Maskierung um und
 *  nutzt csvText/csvFeld in tabelleCSV (+1 Zeile, 7888 → 7889, zeilenMehr 115 → 116, 0 neue Farb-/Formliterale,
 *  77 Hex-Literale unverändert); Prüfsumme 347e5566… → fd6292db….
 *  Die Datei bleibt byte-genau festgelegt: Prüfsumme der Datei mit diesen Änderungen. Jede weitere
 *  Änderung an der Datei macht die Prüfung rot, wie zuvor gegen die Basis. */
const NACHTRAG_QS2 = { [PRUEF]: { sha256: "fd6292dbf6f9406c8a4d3332e34b01caea6e64e8ab652c08a7758e920561f844", zeilenMehr: 116 } };
const erwartetSha = (fx, d) => (NACHTRAG_QS2[d] ? NACHTRAG_QS2[d].sha256 : fx.dateien[d].sha256);

/** Feste Zuordnung je Stelle (Quelltextreihenfolge). alt = Radius vorher (px); keine feste Kante (Höhe aus Inhalt). */
const SELBSTTEST_ZUORDNUNG = {
  [ABLAUF]: [{ wo: "Testablauf-Leiste (role=status, Höhe aus Inhalt und Innenabstand 14 px)", alt: 12, stufe: "mittel" }],
};

/** SHA-256 über JSON.stringify(schnitte) der Fixture auf der Basis fd9dea35 (dreizehn Schnitte, vor diesem Schnitt). */
const FRUEHERE_SCHNITTE_SHA256 = "39a960cfa281e2a2aa96726c23fcf533d2c0d54349c27caec61c1b1471356413";
const FRUEHERE_SCHNITTE = Object.keys(SCHNITTE).filter((s) => s !== SCHNITT);

/** Farbliterale (Hex, ohne Kommentare) in pruefung.jsx je Deklaration auf oberster Ebene, mit Art. */
const FARB_ARTEN = {
  Fachdaten: { ROLLEN: 6, ABW: 6, PALETTE: 8, baueMandant: 6, DIENST_VORLAGEN: 10, WUNSCH_ARTEN: 2, leererMandant: 4 },
  Druckdokument: { rechnungHTML: 9, handbuchDruck: 12 },
  Referenz: { selbsttest: 14 },
};
/** Druckdokumente: Herkunft in der Anwendung (die Kopie in pruefung.jsx trägt dieselben Farben). */
const DRUCK_QUELLE = { rechnungHTML: "src/lib/fachlogik.js", handbuchDruck: "src/lib/handbuch.js" };

const RE_HEX = /(?<![\w&/#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
/** Kommentare entfernen, Zeilen und Positionen erhalten. */
const ohneKommentareGleichlang = (t) => t.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
  .replace(/(^|[^:"'`\\])\/\/[^\n]*/gm, (m, a) => a + " ".repeat(m.length - a.length));
/** Hex-Literale (ohne Kommentare) mit Deklaration auf oberster Ebene und Quelltextzeile: [{ wert, decl, zeile }]. */
function hexLiterale(text) {
  const c = ohneKommentareGleichlang(text);
  const decl = [...c.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => [m.index, m[1]]);
  return [...c.matchAll(RE_HEX)].map((m) => {
    let n = null;
    for (const [i, name] of decl) { if (i < m.index) n = name; else break; }
    return { wert: m[0], decl: n, zeile: c.slice(c.lastIndexOf("\n", m.index) + 1, c.indexOf("\n", m.index)) };
  });
}
/** Hex-Literale je Deklaration auf oberster Ebene: { name: [literal, …] }. */
function hexJeDeklaration(text) {
  const je = {};
  for (const l of hexLiterale(text)) (je[l.decl] ||= []).push(l.wert);
  return je;
}
/** Quelltext einer Deklaration auf oberster Ebene (bis zur nächsten). */
function deklaration(text, name) {
  const c = ohneKommentareGleichlang(text);
  const a = c.search(new RegExp(`^(?:export\\s+)?(?:async\\s+)?function\\s+${name}\\b`, "m"));
  const rest = c.slice(a + 1);
  const e = rest.search(/^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let)\s+/m);
  return c.slice(a, e < 0 ? undefined : a + 1 + e);
}

/** Feld- und ARIA-Attribute in Quelltextreihenfolge (Name=Wert); wie v4-3b-querschnitt-2.test.js. */
const RE_ATTRIBUT = /\b(id|htmlFor|type|name|autoComplete|autoFocus|autoCapitalize|inputMode|role|aria-[a-z]+|placeholder|disabled|required|pattern|maxLength|minLength|tabIndex|onSubmit|onKeyDown)=(\{[^}]*\}|"[^"]*")/g;
const attributeIn = (text) => [...text.matchAll(RE_ATTRIBUT)].map((m) => `${m[1]}=${m[2]}`);
/** Basis fd9dea35 (LF): Anzahl und SHA-256 der Attributliste je Datei. */
const ATTRIBUTE_BASIS = {
  [ABLAUF]: [1, "838940f69ddd57e728f68873abb69818b34e71b87489025ece09fe3d23b645a2"],
  [PRUEF]: [1, "901913703ed2373883c4ccaecb6a627cfdfd775f68f739ad2474d1fe69c2c75c"],
};

/** Inline-Stufen (borderRadius: "var(--v4-r-…)") im Quelltext ohne Kommentare. */
const inlineStufen = (text) => [...ohneKommentare(text).matchAll(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g)].map((m) => m[1]);

/* Erststart 12.12.2026: testablauf.jsx zeigt ohne gültiges Datum nichts (stichtag 1 → „Noch NaN Tage“). Zwei Zeilen,
   wörtlich zurückgenommen (genau einmal, sonst Fehler). */
const ERSTSTART_ZEILEN = "  /* Bestandsbetriebe tragen aus der früheren Anlage noch die Zahl 1: kein Datum, also kein angekündigtes Ende. */\n"
  + "  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(tag)) return null;\n";
const P272_TESTABLAUF_NEU = "              + \"bleibt nach Ablauf 90 Tage gespeichert und kann in dieser Frist verlängert \"\n"
  + "              + \"werden; danach wird er automatisch gelöscht.\"\n";
const P272_TESTABLAUF_ALT = "              + \"bleibt vollständig erhalten und ist sofort wieder da, wenn der Zugang \"\n"
  + "              + \"verlängert wird — es geht nichts verloren.\"\n";
const ohneP272Testablauf = (datei, text) => {
  if (datei !== ABLAUF) return text;
  if (text.split(P272_TESTABLAUF_NEU).length !== 2) throw new Error("P27-2 90-Tage-Hinweis in testablauf.jsx nicht genau einmal");
  return text.replace(P272_TESTABLAUF_NEU, () => P272_TESTABLAUF_ALT);
};

const ohneErststart = (datei, text) => {
  if (datei !== ABLAUF) return text;
  const ohneP272 = ohneP272Testablauf(datei, text);
  if (ohneP272.split(ERSTSTART_ZEILEN).length !== 2) throw new Error("Erststart-Nachtrag in testablauf.jsx nicht genau einmal");
  return ohneP272.replace(ERSTSTART_ZEILEN, "");
};

/** Heutiger Quelltext einer Datei mit den alten Werten der Tabelle zurückgesetzt. */
function rueckgerechnet(datei, tabelle = SELBSTTEST_ZUORDNUNG, text = lies(datei)) {
  const stellen = tabelle[datei] || [];
  let i = 0, ersetzt = 0;
  const aus = ohneW20Nachtrag(datei, ohneErststart(datei, text)).replace(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g, (m, stufe) => {
    if (!stellen.length) return m;
    const st = stellen[i++];
    if (!(st && st.stufe === stufe)) return m;   // Fehler fällt über die Prüfsumme auf
    ersetzt++;
    return `borderRadius: ${st.quelle || st.alt}`;
  });
  return { text: aus, ersetzt };
}

/** Radien (border-radius) im Markup. */
const radien = (s) => [...s.matchAll(/border-radius:([^;"]*)/g)].map((m) => m[1]);
/** Datum (JJJJ-MM-TT) n Tage nach heute(). */
const inTagen = (n) => {
  const d = pISO(heute());
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

describe("V4-3b Selbsttest: Messung", () => {
  it("Zeile: Form-Literale 1 → 0, Farbliterale 77 (alle pruefung.jsx), Form 1/2, „voll V4“ 0/2 → 1/2; Inline-Stile 5", async () => {
    const inv = await inventar();
    const e = jeHauptansicht(inv)[ZEILE];
    expect([e.dateien, e.sichtbar, e.zeilen]).toEqual([2, 2, 7843 + NACHTRAG_QS2[PRUEF].zeilenMehr + 2]);
    expect(HAUPTANSICHT_DATEIEN[ZEILE]).toEqual([PRUEF, ABLAUF]);
    expect(e.formLiterale).toBe(0);
    expect(e.farbLiterale).toBe(77);
    expect(e.farbrein).toBe(1);
    expect(e.formErreicht).toBe(1);
    expect(e.ohneForm).toEqual([PRUEF]);
    /* „voll V4“ = Form und Farbe ohne Literale; Inline-Stile zählen nicht (separat: 5, V4-3d). Voll wird testablauf;
       pruefung.jsx nicht (keine V4-Form, 77 Farbliterale). */
    expect(e.voll).toBe(1);
    expect(e.inlineStil).toBe(5);
    const je = Object.fromEntries(inv.eintraege.filter((x) => hauptansicht(x) === ZEILE).map((x) => [x.datei, x]));
    expect([PRUEF, ABLAUF].map((d) => [je[d].formLiterale, je[d].rgb, je[d].hex, je[d].inlineStil]))
      .toEqual([[0, 0, 77, 0], [0, 0, 0, 5]]);
    /* Gesamt ohne src/v4: Form-Literale 19 → 18 (Dateien 14 → 13), Form erreicht 146, „voll“ 127 → 128 (von 159). */
    const z = zusammenfassung(inv).ohneV4;
    expect([z.formLiterale, z.mitFormLiteralen, z.formErreicht, z.sichtbarVoll, z.sichtbar]).toEqual([8, 4, 190, 184, 203]); /* W42 T1-5 (S2-28): -3 tote Altkomponenten (antraege.jsx, ansichtleiste.jsx, teamauslastungleiste.jsx: 0/0/-3/-3/-3); vorher 193, 187, 206. */ /* W-KIM-04: +betreiber-ki-kosten.jsx (+1/+1/+1); vorher 192, 186, 205. */ /* W25-UI (25.12.2026): +AltplanUploadPanel.jsx, +BranchenregelwerkeEditor.jsx (0/0/+2/+2/+2; vorher 190, 184, 203). */ /* BE-12 Bundle-S (24.12.2026): +4 Branchenmodul-Ansichten (Tourenplan/Lagerwellen/Revierkontrolle/Wechselschicht, 0 Form-/Farbliterale; vorher 186, 180, 199). */ /* M22 W10+W13 (22.12.2026): +betreiber-ki-loeschkontrolle.jsx, +supportzugriff.jsx (0/0/+2/+2/+2; vorher 184, 178, 197). */ /* W-CRYSTAL-A (20.12.2026): +src/ui/rueckfrage.jsx (0/0/+1/+1/+1, Querschnitt/Bausteine) */ /* FB6-14 (20.12.2026): +betreiber-governance.jsx (0/0/+1/+1/+1) */ /* W-CRYSTAL-B (20.12.2026): CR12-115/117/118/119/120/122/123/124 (-9 Formliterale, -8 Dateien, +7 voll V4; vorher 17, 12, 182, 169, 195). */ /* CR-12-APP-FIX + FB6-08 (20.12.2026): CR-12 (-1/-1/0/+5/0) + FB6-08 betreiberdienstmodelle.jsx (0/0/+1/+1/+1; Basis 18, 13, 181, 163, 194). */ /* PR #756 (20.12.2026): +5 src/ansichten/automatisierung/*.jsx (0 Form-/Farbliterale, V4-Overlay über CrystalKarte, zugeordnet lage/einstellung/standort/plan; vorher 176, 158, 189). */ /* W62-W65 Sammelintegration (19.12.2026): +betreibergrosskunden.jsx, +betreiberrabatte.jsx, +einrichtungszugriff.jsx (+3/+3; vorher 173, 155, 186). */ /* Stapeleinladung 18.12.: +src/ansichten/einladungen-stapel.jsx (ohne Inline-Stile und Form-/Farbliterale, zugeordnet Einstellungen/Verwaltung). */ /* WP-I34: +intelligence/Gutachten.jsx (ohne Inline-Stile und Form-/Farbliterale, plan). */ /* WP-I36: +src/ansichten/intelligence/Governance.jsx (ohne Form-/Farbliterale, zugeordnet plan). */ /* WP-I22: +intelligence/Erklaerer.jsx. */ /* F10/F14 13.12.: +personalansatz.jsx (ohne Literale). */ /* Rückmeldungen 13.12.: +rueckmeldungen.jsx. */ /* Meldungen 13.12.: +betreibermeldungen.jsx (ohne Form-/Farbliterale). */ /* Urlaubsfristen 13.12.: +urlaubsfristen.jsx (ohne Form-/Farbliterale). */ /* Urlaubsanspruch 12.12.: +urlaubsanspruch.jsx (Karte, ohne Form-/Farbliterale). */ /* § 34a 12.12.: +src/ansichten/s34a.jsx (Karte, ohne Form-/Farbliterale). */ /* Eigensperre 12.12.: +src/ansichten/eigenzugang.jsx (Karte, ohne Form-/Farbliterale); vorher 159, 141, 172. */ /* WP-I30/I31 Rest: +src/ansichten/intelligence/NachrichtenWerkstatt.jsx und FragenAnDaten.jsx (Karten, Token direkt, ohne Form-/Farbliterale; zugeordnet plan, werkzeug/v4-inventar.mjs): Form erreicht +2, sichtbar +2 */ /* WP-I20 Rest (Koordinator 10.12.2026): +src/ansichten/intelligence/AusfallVorschlag.jsx (Karte Ausfall-Vorschlag, Token direkt, ohne Form-/Farbliterale; vorher 18, 13, 156, 138, 169); W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 18, 13, 155, 137, 168. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 154, 136, 167); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, Token direkt, voll V4; vorher 153, 135, 166); E-14 W8 Resturlaub-Hinweise: +src/ansichten/resturlaub-hinweise.jsx (Band und Betriebsschalter, 53 Zeilen, ohne Form-/Farbliterale, Farben über C.*); Form erreicht, voll V4 (vorher 152, 134, 165); W5: +src/konto.jsx, Form erreicht (vorher 151/133/164);  A2: +import-schicht.jsx (vorher 150/132/163);  WP-I7 Stufe 3: +planer-vorschlag.jsx (vorher 149/131/162); WP-I16: +ki-steuerung.jsx, Form erreicht (vorher 146/128/159); WP-I7 Teil 6: +anheftungen.jsx (vorher 147/129/160); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (vorher 148/130/161) */
  }, 60000);

  it("Nicht alle Hauptansichten haben Form 100 %: offene Zeilen ausgewiesen (V4-3b bleibt offen)", async () => {
    const zeilen = jeHauptansicht(await inventar());
    const offen = Object.entries(zeilen).filter(([, x]) => x.formErreicht < x.sichtbar)
      .map(([n, x]) => `${n} ${x.formErreicht}/${x.sichtbar}`);
    /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher Einstieg 7/9, Einstellungen/Verwaltung 20/21, Querschnitt/Bausteine 31/34. */
    expect(offen).toEqual(["Einstieg 8/10", "Zeit/Abrechnung 22/23", "Einstellungen/Verwaltung 26/27", "Branchenmodule 12/17",
      "Querschnitt/Bausteine 24/27", "Selbsttest 1/2"]); /* W42 T1-5 (S2-28): -antraege.jsx in Zeit/Abrechnung (vorher 23/24), -ansichtleiste.jsx in Querschnitt/Bausteine (vorher 25/28). */ /* W25-UI: +AltplanUploadPanel.jsx, +BranchenregelwerkeEditor.jsx (vorher 23/26). */ /* BE-12 Bundle-S (24.12.2026): +4 Branchenmodul-Ansichten (vorher 8/13). */ /* M22 W13 (22.12.2026): +supportzugriff.jsx in Einstellungen/Verwaltung (vorher 25/26). */ /* W-CRYSTAL-A (20.12.2026): +src/ui/rueckfrage.jsx in Querschnitt/Bausteine (vorher 22/25). */ /* PR #756 (20.12.2026): +AutomatikEinstellungen.jsx in Einstellungen/Verwaltung (vorher 24/25). */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher Querschnitt/Bausteine 30/33. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 29/32); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, Token direkt, voll V4; vorher 28/31); E-14 W8 Resturlaub-Hinweise: +src/ansichten/resturlaub-hinweise.jsx (Band und Betriebsschalter, 53 Zeilen, ohne Form-/Farbliterale, Farben über C.*); (vorher 27/30); W5: +src/konto.jsx (vorher 26/29);  A2: +import-schicht.jsx (vorher 25/28);  WP-I7 Stufe 3: +planer-vorschlag.jsx (vorher 24/27); WP-I7 Teil 6: +anheftungen.jsx (vorher 22/25); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (vorher 23/26) */
  }, 60000);

  it("feste Tabelle: die Stelle trägt genau die Stufe der Zuordnungsregel; keine sichtbare Änderung (12 px → 12 px)", () => {
    for (const [datei, stellen] of Object.entries(SELBSTTEST_ZUORDNUNG)) {
      for (const s of stellen) expect(regelStufe(s.alt, s.kante), `${datei}: ${s.wo}`).toBe(s.stufe);
      expect(inlineStufen(lies(datei)), datei).toEqual(stellen.map((s) => s.stufe));
    }
    expect(inlineStufen(lies(PRUEF))).toEqual([]);
    expect(parseFloat(V4_RADIEN.mittel)).toBe(12);
    /* Die Leiste ist mindestens 2 × 14 px Innenabstand hoch: 12 bleibt unter der halben Höhe (keine Kapsel). */
    expect(lies(ABLAUF)).toContain('padding: "14px 18px", borderRadius: "var(--v4-r-mittel)", marginBottom: 20,');
  });

  it("Tabellenwerte stimmen mit der Basis überein, ohne Git aus der Fixture; dreizehn frühere Schnitte byte-gleich", async () => {
    expect(SCHNITTE[SCHNITT]).toBe(BASIS);
    expect(ansichtVon(SCHNITT)).toBe(ZEILE);
    const fx = ladeBasisFixture(WURZEL);
    expect(Object.keys(fx.schnitte)).toEqual(Object.keys(SCHNITTE));
    expect(FRUEHERE_SCHNITTE).toHaveLength(13);
    const frueher = Object.fromEntries(FRUEHERE_SCHNITTE.map((s) => [s, fx.schnitte[s]]));
    /* W107: schichtmodelle.jsx von den Querschnitt-Schnitten nach Plan/Dienstplan verschoben (Eintrag byte-gleich); die
       Rückrechnung nimmt genau diese Verschiebung zurück, die Prüfsumme bleibt die alte. Ohne Rückrechnung weicht sie ab. */
    expect(sha256(JSON.stringify(frueher))).not.toBe(FRUEHERE_SCHNITTE_SHA256);
    expect(sha256(JSON.stringify(fruehereOhneW107(frueher))), "frühere Schnitte gleich der Fixture auf fd9dea35").toBe(FRUEHERE_SCHNITTE_SHA256);
    const inv = await inventar();
    const alle = inv.eintraege.filter((x) => x.gruppe !== "V4" && hauptansicht(x) === ZEILE).map((x) => x.datei).sort();
    expect(Object.keys(fx.schnitte[SCHNITT].dateien).sort()).toEqual(alle);
    expect(fixtureBefunde(fx, SCHNITT, alle)).toEqual([]);
    expect(abgleichMitFixture(fx, SCHNITT, SELBSTTEST_ZUORDNUNG, lies)).toEqual([]);
    const d = fx.schnitte[SCHNITT].dateien;
    expect([d[ABLAUF].literale.length, d[PRUEF].literale.length]).toEqual([1, 0]);
  }, 60000);

  it("Gegenprobe: Fixture gleich dem Basis-Quelltext (git show); ohne Git-Verlauf übersprungen", (ctx) => {
    const fx = ladeBasisFixture(WURZEL);
    const g = gitGegenprobe(WURZEL, fx, SCHNITT);
    if (g === null) return ctx.skip("kein Git-Verlauf: der Fixture-Abgleich oben hat geprüft");
    expect(g).toEqual([]);
  });

  it("Rückrechnung: nur der Radiuswert geändert, sonst byte-gleich zur Basis fd9dea35 (beide Dateien, ohne Git)", () => {
    const fx = ladeBasisFixture(WURZEL).schnitte[SCHNITT];
    const dateien = Object.keys(fx.dateien);
    expect(dateien.sort()).toEqual([ABLAUF, PRUEF].sort());
    for (const d of dateien) {
      const r = rueckgerechnet(d);
      expect(r.ersetzt, `Anzahl Stufen in ${d}`).toBe((SELBSTTEST_ZUORDNUNG[d] || []).length);
      expect(sha256(r.text), `${d} zurückgerechnet = Basis${NACHTRAG_QS2[d] ? " + QS-2-Nachtrag" : ""}`).toBe(erwartetSha(fx, d));
    }
    /* pruefung.jsx trägt außer dem QS-2-Nachtrag keine Änderung: alle 77 Farbliterale stehen wie auf der Basis. */
    expect(sha256(lies(PRUEF))).toBe(erwartetSha(fx, PRUEF));
  });

  it("Feld- und ARIA-Attribute in Reihenfolge wie auf der Basis", () => {
    for (const [d, [n, summe]] of Object.entries(ATTRIBUTE_BASIS)) {
      const a = attributeIn(lies(d));
      expect(a, d).toHaveLength(n);
      expect(sha256(JSON.stringify(a)), `${d}: Attribute gleich der Basis`).toBe(summe);
    }
  });

  it("Mutation (alt, Stufe, Token, Text, Attribut, Klasse, Farbliteral, früherer Schnitt, Anzahl) fällt ohne Git auf", () => {
    const fx = ladeBasisFixture(WURZEL);
    const basisSumme = (d) => fx.schnitte[SCHNITT].dateien[d].sha256;
    const T = SELBSTTEST_ZUORDNUNG;
    const mit = (x) => ({ ...T, [ABLAUF]: [{ ...T[ABLAUF][0], ...x }] });
    expect(abgleichMitFixture(fx, SCHNITT, mit({ alt: 14 }), lies))
      .toEqual([`${ABLAUF}: ${T[ABLAUF][0].wo}: Basis 12, Tabelle alt 14`]);
    expect(abgleichMitFixture(fx, SCHNITT, { [ABLAUF]: [] }, lies)[0]).toBe(`${ABLAUF}: Anzahl: Basis 1, Tabelle 0`);
    expect(abgleichMitFixture(fx, SCHNITT, mit({ kante: 20 }), lies))
      .toEqual([`${ABLAUF}: ${T[ABLAUF][0].wo}: kante 20 nicht im Stilobjekt der Basis`]);
    /* Eine falsche Stufe in der Tabelle oder ein anderer Token im Quelltext ergibt nicht die Basis. */
    expect(sha256(rueckgerechnet(ABLAUF, mit({ stufe: "gross" })).text)).not.toBe(basisSumme(ABLAUF));
    const q = lies(ABLAUF);
    expect(sha256(rueckgerechnet(ABLAUF, undefined, q.replace("var(--v4-r-mittel)", "var(--v4-r-gross)")).text))
      .not.toBe(basisSumme(ABLAUF));
    /* Ein geänderter Text, ein geändertes Attribut oder eine neue Klasse ergibt nicht die Basis. */
    expect(sha256(rueckgerechnet(ABLAUF, undefined, q.replace("Verlängern</Btn>", "Jetzt verlängern</Btn>")).text))
      .not.toBe(basisSumme(ABLAUF));
    const a = q.replace('role="status"', 'role="alert"');
    expect(sha256(rueckgerechnet(ABLAUF, undefined, a).text)).not.toBe(basisSumme(ABLAUF));
    expect(sha256(JSON.stringify(attributeIn(a)))).not.toBe(ATTRIBUTE_BASIS[ABLAUF][1]);
    const k = q.replace('<div role="status" style', '<div className="leiste" role="status" style');
    expect(sha256(rueckgerechnet(ABLAUF, undefined, k).text)).not.toBe(basisSumme(ABLAUF));
    expect(sha256(JSON.stringify(attributeIn(k))), "Klasse: Attributwächter blind (Grenze)").toBe(ATTRIBUTE_BASIS[ABLAUF][1]);
    /* Ein Farbliteral in pruefung.jsx durch einen Token ersetzt ergibt nicht die Basis. */
    const p = lies(PRUEF).replace('kon("#FFFFFF", C.accent)', 'kon("var(--v4-text)", C.accent)');
    expect(p).not.toBe(lies(PRUEF));
    expect(sha256(p)).not.toBe(basisSumme(PRUEF));
    /* Ein veränderter früherer Schnitt fällt über die Prüfsumme auf. */
    const frueher = Object.fromEntries(FRUEHERE_SCHNITTE.map((s) => [s, fx.schnitte[s]]));
    frueher.Personal = { ...frueher.Personal, basis: frueher.Personal.basis.replace(/^./, "0") };
    expect(sha256(JSON.stringify(fruehereOhneW107(frueher)))).not.toBe(FRUEHERE_SCHNITTE_SHA256);   // W107: auch nach der Rückrechnung
    /* Regel: 12 ohne Kante → mittel; 12 bei Kante 24 → pille (Kapsel); 14 → mittel. */
    expect([regelStufe(12), regelStufe(12, 24), regelStufe(14)]).toEqual(["mittel", "pille", "mittel"]);
  });

  it("kein neuer Übergang (V4-2d), kein neuer Schatten: wie auf der Basis (0/0 je Datei)", () => {
    for (const d of [ABLAUF, PRUEF]) {
      const q = ohneKommentare(lies(d));
      expect((q.match(/transition/g) || []).length, d).toBe(0);
      expect((q.match(/boxShadow/g) || []).length, d).toBe(0);
    }
  });
});

describe("V4-3b Selbsttest: Farbliterale (Messgrenze/Referenzpalette, keine Umstellung)", () => {
  it("pruefung.jsx rendert kein JSX; „sichtbar“ nur über HTML in Zeichenketten der Druckdokumente", () => {
    const q = ohneKommentare(lies(PRUEF));
    expect(q).not.toMatch(/<[A-Z]\w*[\s/>]/);
    expect(q).not.toMatch(/className=|style=\{\{/);
    expect((q.match(/style=\{/g) || []).length).toBe(0);
    /* Das Markup der Datei steht nur in den Druckdokumenten (und im Meta-Selektor der Themenwahl). */
    const P = lies(PRUEF);
    const ohneDruck = ["rechnungHTML", "handbuchDruck"].reduce((t, n) => t.replace(deklaration(t, n), ""),
      ohneKommentareGleichlang(P));
    expect(ohneDruck).not.toMatch(/<[a-z][a-z0-9]*[\s>/]/);
  });

  it("77 Farbliterale: 42 Fachdaten-Kopien, 21 in Druckdokumenten, 14 Referenzwerte in Prüfaussagen", () => {
    const je = hexJeDeklaration(lies(PRUEF));
    const zaehl = Object.fromEntries(Object.entries(je).map(([k, v]) => [k, v.length]));
    expect(zaehl).toEqual(Object.assign({}, ...Object.values(FARB_ARTEN)));
    const summe = (o) => Object.values(o).reduce((s, n) => s + n, 0);
    expect(Object.fromEntries(Object.entries(FARB_ARTEN).map(([a, o]) => [a, summe(o)])))
      .toEqual({ Fachdaten: 42, Druckdokument: 21, Referenz: 14 });
    /* Fachdaten: jedes Literal steht als Wert eines Feldes `farbe` oder in der PALETTE der Prüfmandanten. */
    const fach = hexLiterale(lies(PRUEF)).filter((l) => l.decl in FARB_ARTEN.Fachdaten);
    expect(fach).toHaveLength(42);
    for (const l of fach) expect(/farbe:\s*"#|const PALETTE = \[/.test(l.zeile), l.zeile).toBe(true);
  });

  it("Druckdokumente: dieselben Farben wie die Dokumente der Anwendung (eigenes <style>, keine CSS-Variablen)", () => {
    const P = lies(PRUEF);
    for (const [name, quelle] of Object.entries(DRUCK_QUELLE)) {
      const kopie = deklaration(P, name);
      const farben = [...new Set(kopie.match(RE_HEX))].sort();
      const app = lies(quelle);
      for (const f of farben) expect(app.toLowerCase(), `${name}: ${f} in ${quelle}`).toContain(f.toLowerCase());
      expect(kopie).not.toContain("var(--v4-");
    }
  });

  it("Referenzwerte: Kontrastmessung braucht einen Farbwert; ein Token als var(--v4-…) ist nicht messbar", () => {
    const P = v4AlsAltePalette("hell");
    expect(kontrastVon("var(--v4-text)", "#ffffff")).toBeNull();
    expect(kontrastVon("#FFFFFF", P.accent)).toBeGreaterThan(1);
    /* Die Prüfaussagen nennen ausdrücklich Weiß, Schwarz und die Soll-Grundfläche: eben diese Werte werden geprüft. */
    const sel = deklaration(lies(PRUEF), "selbsttest");
    expect(sel).toContain('ok("Weisser Text auf Akzentflaeche", true, kon("#FFFFFF", C.accent) >= 4.5);');
    /* V4-Tokens Version 2 (Designreferenz 2026-12-03): Soll-Grundfläche #d9e4e8 (vorher #f0f3ed), Fünfte Abweichung oben. */
    /* Version 4 (Crystal 1.5): Soll-Grundfläche #f0ece5 (V4_FARBEN.hell.bg); dieselbe Prüfung gegen denselben Token. */
    expect(sel).toContain('ok("Die helle Grundflaeche ist die V4-Grundflaeche", "#f0ece5", C_HELL.bg);');
  });
});

describe("V4-3b Selbsttest: Darstellung (echte Komponente)", () => {
  it("Testablauf: Leiste mittel (12 px) in Warn- und Kritischstufe; role=status und Text unverändert", () => {
    const warn = renderToStaticMarkup(h(Testablauf, { mandant: { status: "test", laeuftAb: inTagen(5) }, darfEinrichten: true }));
    expect(radien(warn)).toEqual(["var(--v4-r-mittel)"]);
    expect(warn).toContain('role="status"');
    expect(warn).toContain("Noch 5 Tage im Testzeitraum");
    expect(warn).toContain("Verlängern");
    const kritisch = renderToStaticMarkup(h(Testablauf, { mandant: { status: "test", laeuftAb: inTagen(-1) } }));
    expect(radien(kritisch)).toEqual(["var(--v4-r-mittel)"]);
    expect(kritisch).toContain("Der Testzeitraum ist am");
    /* Außerhalb der 14 Tage und im aktiven Betrieb erscheint die Leiste nicht. */
    expect(renderToStaticMarkup(h(Testablauf, { mandant: { status: "test", laeuftAb: inTagen(20) } }))).toBe("");
    expect(renderToStaticMarkup(h(Testablauf, { mandant: { status: "aktiv", laeuftAb: inTagen(5) } }))).toBe("");
  });
});
