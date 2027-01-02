/* ==========================================================================
   V4-3b (siebter Schnitt) — Hauptansicht Import: Form-Literale und Farbliterale auf Tokens

   Akzeptanz (docs/acc45/work-packages.json, V4-3b): Inline-borderRadius/boxShadow-Literale der Hauptansicht durch
   Tokens ersetzt; keine Änderung an Fachlogik, Rollen, Accessible Names oder Klassennamen.
   Nur das bestehende V4-System: Radiusstufen V4_RADIEN (src/v4/tokens.js) als var(--v4-r-…), Farben aus der Palette C.
   Keine Neugestaltung. Zuordnung wie Plan bis Betreiberkonsole (pruefungen/v4-radiusstufen.mjs).

   Die Hauptansicht umfasst zwei Dateien: den Textimport (src/ansichten/import.jsx, Blatt „Personal importieren“) und
   den Dateiimport (src/ansichten/import-datei.jsx, nur sichtbar mit IMPORT_DATEI_AKTIV = true; seit 2026-11-29 an). Datenschutz-
   und Rechteprüfungen laufen serverseitig und sind nicht berührt. Beleg „nichts außer Radius und Farbe“: Rückrechnung
   je Datei — der heutige Quelltext, mit den alten Werten aus der festen Tabelle zurückgesetzt, ergibt byte-gleich den
   Basis-Quelltext (SHA-256 aus der eingecheckten Fixture, ohne Git).

   Farbe: Von den drei Farbliteralen geht eines auf ein Token (Prüfpunkt „ja“ → C.okLight). Die zwei roten Tönungen
   (Prüfpunkt „nein“, Fehlermeldung des Dateiimports) bleiben begründete Ausnahmen (V4-3d): Kein Token der Palette hält
   den Schriftkontrast hell UND dunkel und behält zugleich die Fehlertönung; C.dangerLight senkt ihn hell
   (5,91 → 5,68 und 6,09 → 5,68). Was den Kontrast hält (C.bg, C.flaeche, C.aufAkzent), ist neutral und nähme die
   Fehlertönung weg (Neugestaltung). Die Tabelle der zulässigen Tokens ist unten festgeschrieben.

   Keine Uhr im Prüfwert, kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { ohneCodexIntegration } from "./codex-integration-nachtrag.mjs";   // Codex-Integration App #214, Kommentar dort
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inventar, jeHauptansicht, hauptansicht, ohneKommentare } from "../werkzeug/v4-inventar.mjs";
import { v4AlsAltePalette } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { Import } from "../src/ansichten/import.jsx";
import { ImportDateiAnsicht } from "../src/ansichten/import-datei.jsx";
import { erzeugeAblauf } from "../src/lib/import-ablauf.js";
import { erzeugeAttrappe } from "./hilfen/import-schnittstelle-attrappe.mjs";
import { demobestand } from "../src/lib/fachlogik.js";
import { regelStufe, stufenIn, ladeBasisFixture, abgleichMitFixture, gitGegenprobe, sha256 } from "./v4-radiusstufen.mjs";
import { ohneImportVorlage } from "./import-vorlage-nachtrag.mjs";   // 17.12.: Knopf „Vorlage herunterladen“ im Dateiimport (Kommentar dort)
import { ohneW19aImport } from "./w19a-import-nachtrag.mjs";   // W19-A: aria-label und Leerzeilen-Hinweis im Textimport (Kommentar dort)
import { ohneFrage1212 } from "./frage-1212-nachtrag.mjs";   // Rückfrage nach abgeschlossenem Import (Kommentar dort)
import { neuW107, ohneNeuW107, befundeNeuW107 } from "./w107-nachtrag.mjs";   // W107: Zuordnung nach dem ersten Navigationsweg
import { ohneCr12LegacyCss } from "./cr12-legacy-css-nachtrag.mjs";   // CR-12-APP-FIX: C.dangerLight statt rgba(179,38,30,…)

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => ohneCodexIntegration(d, readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n"));

/** Basis des Schnitts (origin/integration/release-v4 mit V4-3b Plan bis Betreiberkonsole, A11Y-2 und #456). */
const BASIS = "5f1dc861";
const SCHNITT = "Import";

/** Feste Zuordnung je Stelle (Quelltextreihenfolge). alt = Radius vorher (px); kante = kleinere Kante, falls fest. */
const IMPORT_ZUORDNUNG = {
  "src/ansichten/import-datei.jsx": [{ wo: "Fehlermeldung (role=alert)", alt: 8, stufe: "klein" }],
  "src/ansichten/import.jsx": [{ wo: "Prüfpunkt je Zeile 20×20", alt: 10, kante: 20, stufe: "pille" }],
};

/** Das eine ersetzte Farbliteral (Prüfpunkt „ja“ der Vorschau) und sein Token. */
const FARBE = { datei: "src/ansichten/import.jsx",
  vorher: 'background: z.ok ? "rgba(46,107,79,.14)" : "rgba(179,38,30,.12)",',
  nachher: 'background: z.ok ? C.okLight : "rgba(179,38,30,.12)",' };

/** Dokumentierte Abweichung von der Basis (A2, Pin-Erweiterung vom Betreiber am 2026-11-30 16:33 genehmigt, 191 → 195 Zeilen):
    die vier Zeilen des Einhängepunkts „Schichtmodelle aus Datei“. Sie berühren weder Radius noch Farbe; die Rückrechnung entfernt
    sie ausdrücklich (jede Zeile muss genau einmal vorkommen) und prüft danach weiter byte-gleich zur Basis. */
const EINHAENGUNG = { datei: "src/ansichten/import.jsx", zeilen: [
  'import { ImportSchicht } from "./import-schicht.jsx";',
  "  const [schicht, setSchicht] = useState(false);",
  /* W5 (2026-12-03): die beiden Einhängezeilen in ihrer heutigen Form — Landepunkt nach der Übernahme (nachUebernahme, s. u.) und
     Knopf nach der Import-Regel des Servers (schichtImportErlaubt, pruefungen/import-recht-w5.test.js). */
  '  if (schicht && schnittstelle && schichtImportErlaubt(sitz)) return <ImportSchicht schnittstelle={schnittstelle} onClose={onClose} nachUebernahme={nachUebernahme} personen={m.personen} />;',
  '              {schnittstelle && schichtImportErlaubt(sitz) && <Btn kind="quiet" onClick={() => setSchicht(true)}>Schichtmodelle aus Datei</Btn>}'] };

/** Dokumentierte Abweichung von der Basis (P-1, docs/acc45/IMPORT-RESTLISTE-2026-12.md; Betreiber 01.12.2026: nicht sicherheitsrelevante
    Pins bei begrenztem Umfang genehmigt; 243 → 247 Zeilen): die vier Zeilen der Hinweisliste zur Datei im Schritt „Prüfen“ (feste Sätze
    aus src/lib/import-ablauf.js `dateiHinweiseText`, kein Text des Servers). Weder Radius noch Farbliteral (Farbe C.warn aus der Palette);
    die Rückrechnung entfernt sie wie EINHAENGUNG (jede Zeile genau einmal) und prüft danach byte-gleich zur Basis. */
const DATEI_HINWEISE = { datei: "src/ansichten/import-datei.jsx", zeilen: [
  'import { dateiHinweiseText } from "../lib/import-ablauf.js";',
  "  const dateiHinweise = dateiHinweiseText(z.dateiHinweise, z.format);",
  '    {dateiHinweise.length > 0 && <ul aria-label="Hinweise zur Datei" style={{ margin: "0 0 14px", paddingLeft: 18, fontSize: 13, color: C.warn, lineHeight: 1.55 }}>',
  "      {dateiHinweise.map((t) => <li key={t}>{t}</li>)}</ul>}"] };
/** Dokumentierte Abweichung von der Basis (W5, Beobachtungen aus dem Import-Browsernachweis, Auftrag 2026-12-03):
    nach einer Übernahme lädt die Seite mit der Verknüpfung von „Personal“ statt nackt neu (vorher Landung auf „Start“,
    pruefungen/push-klickziel-w5.test.js), und der Knopf „Schichtmodelle aus Datei“ folgt der Regel des Servers
    (pruefungen/import-recht-w5.test.js). Zwei Importzeilen und zwei Zeilen „nachUebernahme“ fallen weg; die eine
    Basiszeile des Dateiwegs wird wörtlich zurückgesetzt (ersetzt). Weder Radius noch Farbe. */
const LANDEPUNKT_W5 = { datei: "src/ansichten/import.jsx", zeilen: [
  'import { verknuepfungsAdresse } from "../verknuepfung.js";',
  'import { schichtImportErlaubt } from "../lib/import-recht.js";',
  "  /* W5: Der Server hat übernommen; neu laden — und wieder bei „Personal“ landen, nicht auf „Start“ (Verknüpfung, src/verknuepfung.js). */",
  '  const nachUebernahme = () => window.location.assign(verknuepfungsAdresse("personal"));'],
ersetzt: [[
  "    return <ImportDatei schnittstelle={schnittstelle} onClose={onClose} nachUebernahme={nachUebernahme} darfAnlegen={darfAnlegen} />;",
  "    return <ImportDatei schnittstelle={schnittstelle} onClose={onClose} nachUebernahme={() => window.location.reload()} />;"]] };
/** Dokumentierte Abweichung von der Basis (W188 X2, Opus-Prüfung 2026-12-05, Auftrag des Koordinators): das Ergebnis des
    Personenimports nennt, wie viele Einträge wegen der Plandatenfrist nicht übernommen wurden (Zähler planFristNichtUebernommen,
    server/lib/plandaten-frist.mjs). Ein angehängter Ausdruck in derselben Zeile — gleiche Zeilenzahl, weder Radius noch Farbe noch
    Inline-Stil; die Rückrechnung setzt die Zeile wörtlich zurück (genau einmal) und prüft danach byte-gleich zur Basis. */
const FRIST_W188 = { datei: "src/ansichten/import-datei.jsx", zeilen: [], ersetzt: [[
  "{e.uebersprungen || 0} übersprungen.{e.planFristNichtUebernommen ? ` ${e.planFristNichtUebernommen} Einträge vor dem Beginn der Aufbewahrungsfrist wurden wegen der Plandatenfrist nicht übernommen.` : \"\"}</div>",
  "{e.uebersprungen || 0} übersprungen.</div>"]] };
/** Dokumentierte Abweichung von der Basis (Anwenderabnahme ANW-T03-3, 09.12.2026): eine Zeile je neuer Person mit Eintritt,
    Wochenstunden und Funktion (Farbe C.dim aus der Palette, weder Radius noch Farbliteral). Prüfung:
    pruefungen/anw-desktop-befunde.test.js. */
const VORSCHAU_ANW = { datei: "src/ansichten/import-datei.jsx", zeilen: [
  '            <div style={{ color: C.dim }}>Eintritt: {wert(n.eintrittAnzeige)} · Wochenstunden: {wert(n.wochenstunden).replace(".", ",")}{n.wochenstundenVorgabe ? " (Vorgabe des Betriebs)" : ""} · Funktion: {wert(n.funktion)}{n.funktionVorgabe ? " (Vorgabe)" : ""}</div>'] };
/* Zwischenabnahme 2026-12-11 (B-1, Anrede Du-Form, D-25): ein Satz im Hinweistext; gleiche Zeilenzahl, weder Radius noch Farbe. */
const ANREDE_1112 = { datei: "src/ansichten/import-datei.jsx", zeilen: [], ersetzt: [[
  "Nichts wird übernommen, bevor du die Vorschau ausdrücklich bestätigt hast.",
  "Nichts wird übernommen, bevor Sie die Vorschau ausdrücklich bestätigt haben."]] };
/* Störungsprüfung Stammdaten 12.12.2026 (pruefungen/stoerung-stammdaten.test.js): Eine laufende Übernahme lässt sich nicht
   abbrechen — die Fußzeile sagt das und sperrt den Knopf; nach Übernahme oder offenem Ausgang lädt das Schließen neu.
   Weder Radius noch Farbe noch Inline-Stil. */
const FUSS_1212 = { datei: "src/ansichten/import-datei.jsx", zeilen: [], ersetzt: [
  [[
    "/** Fußzeile der Importblätter. Eine laufende Übernahme lässt sich nicht abbrechen — dann wird das auch nicht angeboten. */",
    "export function ImportFuss({ z, onSchliessen }) {",
    "  if (z.schritt === \"fertig\") return null;",
    "  return (<>",
    "    {z.uebernimmt && <p role=\"status\">Die Übernahme läuft auf dem Server und lässt sich nicht mehr abbrechen. Bitte auf das Ergebnis warten.</p>}",
    "    <p><Btn kind=\"quiet\" disabled={!!z.uebernimmt} onClick={onSchliessen}>",
    "      {z.ausgangOffen && !z.uebernimmt ? \"Schließen und Stand neu laden\" : \"Abbrechen\"}</Btn></p>",
    "  </>);",
    "}",
    "",
    "/** Blatt mit Ablauf."].join("\n"), "/** Blatt mit Ablauf."],
  ["const schliessen = () => { const r = a.beenden(); if (!r.zu) return; onClose(); if (r.neuLaden && nachUebernahme) nachUebernahme(); };",
    "const schliessen = () => { a.verwerfen(); onClose(); };"],
  ["      <ImportFuss z={z} onSchliessen={schliessen} />",
    '      {z.schritt !== "fertig" && <div style={{ display: "flex", justifyContent: "flex-start", marginTop: 16 }}>\n        <Btn kind="quiet" onClick={schliessen}>Abbrechen</Btn></div>}']] };
/* W-INC-SCHALTER: Ein Kommentar in import.jsx stellt klar, dass IMPORT_DATEI_AKTIV seit 2026-11-29 true ist. */
const W_INC_SCHALTER_IMPORT = { datei: "src/ansichten/import.jsx", zeilen: [], ersetzt: [[
  "/* IMP-4: Dateiimport über den Import-Endpunkt (IMP-3). IMPORT_DATEI_AKTIV ist seit 2026-11-29 true; maßgeblich bleibt CENTRIC_IMPORT_AKTIV. */",
  "/* IMP-4: Dateiimport über den Import-Endpunkt (IMP-3). IMPORT_DATEI_AKTIV bleibt false, bis der Import freigegeben ist. */"]] };
/* W8 FB1-11: ImportDatei prüft serverseitiges importAktiv (fail-closed) und zeigt IMPORT_AUS_TEXT statt aktivem Upload-Feld. */
const W8_FB1_11_IMPORT_DATEI = { datei: "src/ansichten/import-datei.jsx", zeilen: [
  'import { IMPORT_AUS_TEXT } from "../lib/import-schnittstelle.js";',
  'import { auswertungAn } from "../lib/auswertung-schalter.js";',
  '  if (!auswertungAn("importAktiv"))',
  '    return <Sheet open onClose={onClose} titel="Personal aus Datei importieren" width={900}>',
  '      <p role="status">{IMPORT_AUS_TEXT}</p>',
  '      <p><Btn kind="quiet" onClick={onClose}>Schließen</Btn></p>',
  '    </Sheet>;'] };
/* 07.02 (Import-Recht-Parität): Datei-Upload-Knopf sowie datei/schicht-Ansichten folgen importErlaubt/schichtImportErlaubt. */
const W9_IMPORT_ERLAUBT = { datei: "src/ansichten/import.jsx", zeilen: [], ersetzt: [
  ['import { importErlaubt, schichtImportErlaubt } from "../lib/import-recht.js";', 'import { schichtImportErlaubt } from "../lib/import-recht.js";'],
  ["  if (datei && schnittstelle && importErlaubt(sitz))", "  if (datei && schnittstelle)"],
  ['              {schnittstelle && importErlaubt(sitz) && <Btn kind="quiet" onClick={() => setDatei(true)}>Datei hochladen</Btn>}',
    '              {schnittstelle && <Btn kind="quiet" onClick={() => setDatei(true)}>Datei hochladen</Btn>}']] };
/* W11-12 UX-Audit: Datei-Auswahl zurücksetzen (gleiche korrigierte Datei erneut wählbar), Ladehinweis und „Andere Datei wählen“
   im Schritt „Prüfen“ sowie `darfAnlegen`-Abgleich mit dem Textimport (ohne neue Radius- oder Farbliterale). */
const W11_12_IMPORT_DATEI_UX = { datei: "src/ansichten/import-datei.jsx", zeilen: [
  '    {z.laeuft && <p role="status">Wird geprüft …</p>}',
  '      <Btn kind="quiet" disabled={z.laeuft} onClick={() => a.verwerfen()}>Andere Datei wählen</Btn>'],
ersetzt: [
  ['onChange={(e) => { const d = e.target.files && e.target.files[0]; e.target.value = ""; if (d) a.hochladen(d); }}',
    'onChange={(e) => { const d = e.target.files && e.target.files[0]; if (d) a.hochladen(d); }}'],
  ["function Pruefen({ z, a, darfAnlegen = false }) {", "function Pruefen({ z, a }) {"],
  [[
    "        {darfAnlegen ? (",
    '          <label style={{ display: "flex", alignItems: "center", gap: 11, cursor: "pointer" }}>',
    '            <input type="checkbox" checked={z.einheitenAnlegen} disabled={z.laeuft} onChange={(e) => a.einheitenAnlegen(e.target.checked)} />',
    '            <span style={{ fontSize: 13.5 }}>Fehlende Einheiten, Standorte und Qualifikationen mit anlegen (nur Leitung)</span>',
    "          </label>) : (",
    '          <div style={{ fontSize: 13.5 }}>',
    "            Fehlende Einheiten, Standorte und Qualifikationen legt nur die Leitung an. Bitte vorher anlegen lassen oder die Zeile überspringen.</div>)}"].join("\n"),
    [
      '        <label style={{ display: "flex", alignItems: "center", gap: 11, cursor: "pointer" }}>',
      '          <input type="checkbox" checked={z.einheitenAnlegen} disabled={z.laeuft} onChange={(e) => a.einheitenAnlegen(e.target.checked)} />',
      '          <span style={{ fontSize: 13.5 }}>Fehlende Einheiten, Standorte und Qualifikationen mit anlegen (nur Leitung)</span>',
      "        </label>"].join("\n")],
  ["export function ImportDateiAnsicht({ z, a, onClose, nachUebernahme, darfAnlegen = false }) {",
    "export function ImportDateiAnsicht({ z, a, onClose, nachUebernahme }) {"],
  ["    {z.schritt === \"pruefen\" && <Pruefen z={z} a={a} darfAnlegen={darfAnlegen} />}",
    "    {z.schritt === \"pruefen\" && <Pruefen z={z} a={a} />}"],
  ["export function ImportDatei({ schnittstelle, onClose, nachUebernahme, darfAnlegen = false }) {",
    "export function ImportDatei({ schnittstelle, onClose, nachUebernahme }) {"],
  ["      <ImportDateiAnsicht z={z} a={a} onClose={onClose} nachUebernahme={nachUebernahme} darfAnlegen={darfAnlegen} />",
    "      <ImportDateiAnsicht z={z} a={a} onClose={onClose} nachUebernahme={nachUebernahme} />"]] };
const ABWEICHUNGEN = [EINHAENGUNG, W9_IMPORT_ERLAUBT, DATEI_HINWEISE, LANDEPUNKT_W5, FRIST_W188, VORSCHAU_ANW, ANREDE_1112, FUSS_1212, W_INC_SCHALTER_IMPORT, W8_FB1_11_IMPORT_DATEI, W11_12_IMPORT_DATEI_UX];

/** Begründete Ausnahmen (V4-3d): CR-12-APP-FIX hat beide roten rgba-Literale auf C.dangerLight umgestellt (0 Restliterale). */
const AUSNAHMEN = [];
const ERSETZTE_ROT_TOENUNGEN = [
  { datei: "src/ansichten/import.jsx", wo: "Prüfpunkt „nein“", rgb: [179, 38, 30], a: 0.12 },
  { datei: "src/ansichten/import-datei.jsx", wo: "Fehlermeldung (role=alert)", rgb: [179, 38, 30], a: 0.10 },
];

/** Deckende Mischung von rgba(r,g,b,a) auf `grund` (Hex), wie vorher dargestellt. */
const altMisch = (rgb, a, grund) => {
  const g = [1, 3, 5].map((i) => parseInt(grund.slice(i, i + 2), 16));
  return "#" + rgb.map((c, i) => Math.round(c * a + g[i] * (1 - a)).toString(16).padStart(2, "0")).join("");
};
const r3 = (x) => Math.round(x * 1000) / 1000;

/** Heutiger Quelltext mit den alten Werten der Tabelle (und dem alten Farbliteral) zurückgesetzt. */
function rueckgerechnet(datei) {
  const stellen = IMPORT_ZUORDNUNG[datei];
  let i = 0;
  let t = ohneW19aImport(datei, ohneFrage1212(datei, ohneImportVorlage(datei, ohneCr12LegacyCss(datei, lies(datei))))).replace(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g, (m, stufe) => {
    const s = stellen[i++];
    if (!s || s.stufe !== stufe) return m;          // fällt unten über die Prüfsumme auf
    return `borderRadius: ${s.alt}`;
  });
  if (datei === FARBE.datei) t = t.replace(FARBE.nachher, FARBE.vorher);
  const NL = "\n";
  for (const abw of ABWEICHUNGEN.filter((x) => x.datei === datei)) {
    for (const z of abw.zeilen) {
      if (t.split(z + NL).length !== 2) throw new Error("Abweichungszeile nicht genau einmal: " + z);
      t = t.replace(z + NL, () => "");
    }
    for (const [neu, alt] of abw.ersetzt || []) {
      if (t.split(neu).length !== 2) throw new Error("Ersetzte Zeile nicht genau einmal: " + neu);
      t = t.replace(neu, () => alt);
    }
  }
  return { text: t, ersetzt: i };
}

describe("V4-3b Import: Messung", () => {
  it("keine Form-Literale; Farbliterale nur die zwei begründeten Ausnahmen; Form 2/2; „voll V4“ ehrlich 0/2", async () => {
    const inv = await inventar();
    const e = jeHauptansicht(inv)[SCHNITT];
    /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs NEU_SEIT_BASIS_W107): +src/ansichten/import-schicht.jsx (Import, Schichtzyklus-Zweig; ohne Form- und Farbliteral), vorher 2 / 2 / 0 / 0. */
    expect(e.sichtbar).toBe(3);
    expect(e.ohneForm).toEqual([]);
    expect(e.formErreicht).toBe(3);
    const mitLiteral = inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT && x.formLiterale > 0).map((x) => x.datei);
    expect(mitLiteral).toEqual([]);
    expect(e.farbLiterale).toBe(AUSNAHMEN.length);
    /* „voll V4“ = Form und Farbe ohne Literale; beide Dateien tragen je eine Ausnahme, also 0/2 (Inline-Stile zählen nicht). */
    expect(e.farbrein).toBe(3);   // CR-12-APP-FIX: alle drei Import-Dateien frei von Farbliteralen (C.dangerLight)
    expect(e.voll).toBe(3);       // CR-12-APP-FIX: alle drei Import-Dateien voll V4/Crystal
  }, 60000);

  it("feste Tabelle: jede Stelle trägt genau die Stufe der Zuordnungsregel", async () => {
    const inv = await inventar();
    const dateien = ohneNeuW107(SCHNITT, inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT).map((x) => x.datei).sort());
    /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs NEU_SEIT_BASIS_W107): import-schicht.jsx hat keine Basis (kein alter Wert); streng geprüft in befundeNeuW107. */
    expect(neuW107(SCHNITT)).toEqual(["src/ansichten/import-schicht.jsx"]);
    expect(befundeNeuW107(SCHNITT, inv, ladeBasisFixture(WURZEL), lies)).toEqual([]);
    expect(Object.keys(IMPORT_ZUORDNUNG).sort()).toEqual(dateien);
    for (const [datei, stellen] of Object.entries(IMPORT_ZUORDNUNG)) {
      for (const s of stellen) expect(regelStufe(s.alt, s.kante), `${datei}: ${s.wo} (${s.alt})`).toBe(s.stufe);
      expect(stufenIn(lies(datei)), datei).toEqual(stellen.map((s) => s.stufe));
    }
    expect(Object.values(IMPORT_ZUORDNUNG).flat()).toHaveLength(2);
  }, 60000);

  it("Tabellenwerte alt/kante stimmen mit der Basis überein, ohne Git aus der Fixture", () => {
    const fx = ladeBasisFixture(WURZEL);
    expect(fx.schnitte[SCHNITT].basis.startsWith(BASIS)).toBe(true);
    expect(abgleichMitFixture(fx, SCHNITT, IMPORT_ZUORDNUNG, lies)).toEqual([]);
  });

  it("Gegenprobe: Fixture gleich dem Basis-Quelltext (git show); ohne Git-Verlauf sichtbar übersprungen", (ctx) => {
    const g = gitGegenprobe(WURZEL, ladeBasisFixture(WURZEL), SCHNITT);
    if (g === null) return ctx.skip("kein Git-Verlauf: der Fixture-Abgleich oben hat geprüft");
    expect(g).toEqual([]);
  });

  it("Rückrechnung: nur Radiuswerte und das eine Farbliteral geändert, sonst byte-gleich zur Basis (ohne Git)", () => {
    const fx = ladeBasisFixture(WURZEL).schnitte[SCHNITT];
    for (const datei of Object.keys(IMPORT_ZUORDNUNG)) {
      const r = rueckgerechnet(datei);
      expect(r.ersetzt, `${datei}: Anzahl Stufen`).toBe(IMPORT_ZUORDNUNG[datei].length);
      expect(sha256(r.text), `${datei}: zurückgerechnet = Basis`).toBe(fx.dateien[datei].sha256);
    }
  });

  it("Mutation der Tabelle (alt, kante, Stufe) fällt ohne Git auf; Kreis bleibt Kreis", () => {
    const fx = ladeBasisFixture(WURZEL);
    const d = "src/ansichten/import.jsx";
    const echt = IMPORT_ZUORDNUNG[d];
    expect(abgleichMitFixture(fx, SCHNITT, { [d]: [{ ...echt[0], alt: 12 }] }, lies))
      .toEqual([`${d}: Prüfpunkt je Zeile 20×20: Basis 10, Tabelle alt 12`]);
    expect(abgleichMitFixture(fx, SCHNITT, { [d]: [{ ...echt[0], kante: 22 }] }, lies))
      .toEqual([`${d}: Prüfpunkt je Zeile 20×20: kante 22 nicht im Stilobjekt der Basis`]);
    /* 10 ist die halbe Kante 20: der Punkt war ein Kreis; pille hält ihn rund (mittel 12 px wäre ebenfalls rund,
       aber nur zufällig; die Regel nimmt pille). Die Meldung (8) bleibt klein. */
    expect(regelStufe(10, 20)).toBe("pille");
    expect(regelStufe(10)).toBe("mittel");
    expect(regelStufe(8)).toBe("klein");
  });

  it("kein neuer Übergang (V4-2d): keine Datei der Hauptansicht hat einen Übergang", () => {
    for (const datei of Object.keys(IMPORT_ZUORDNUNG)) {
      expect((ohneKommentare(lies(datei)).match(/transition/gi) || []).length, datei).toBe(0);
    }
  });
});

describe("V4-3b Import: Farbe", () => {
  it("Prüfpunkte „ja“/„nein“ und Fehlermeldung: C.okLight / C.dangerLight statt rgba-Literalen", () => {
    const q = ohneKommentare(lies(FARBE.datei));
    expect(q.split("background: z.ok ? C.okLight : C.dangerLight,")).toHaveLength(2);
    expect(q).not.toContain("rgba(46,107,79");
    expect(q).not.toContain("rgba(179,38,30");
    const rest = Object.keys(IMPORT_ZUORDNUNG).flatMap((d) => (ohneKommentare(lies(d)).match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}\b/g) || [])
      .map((l) => `${d}: ${l}`));
    expect(rest).toEqual([]);
  });

  it("Prüfpunkt „ja“: Haken (C.ok) auf C.okLight hell und dunkel nicht schlechter als vorher (1.4.3/1.4.11)", () => {
    const werte = {};
    for (const thema of ["hell", "dunkel"]) {
      const p = v4AlsAltePalette(thema);
      const vorher = altMisch([46, 107, 79], 0.14, p.flaeche);
      expect(kontrastVon(p.ok, p.okLight), thema).toBeGreaterThanOrEqual(kontrastVon(p.ok, vorher));
      werte[thema] = { vorher: r3(kontrastVon(p.ok, vorher)), jetzt: r3(kontrastVon(p.ok, p.okLight)),
        punktVorher: r3(kontrastVon(vorher, p.flaeche)), punktJetzt: r3(kontrastVon(p.okLight, p.flaeche)) };
    }
    /* Der Punkt gegen die Kartenfläche war und bleibt eine leichte Tönung (kein 1.4.11-Fall: Bedeutung tragen Haken
       und Lesetext „ja“). */
    /* V4-Tokens Version 2 (Designreferenz): neu festgeschrieben; Version 1 hell 5,273/5,432/1,225/1,189,
       dunkel 7,828/8,343/1,106/1,037. */
    /* Version 4 (Crystal 1.5): neu festgeschrieben, der Vergleich „nicht schlechter als vorher“ oben gilt unverändert
       (dunkel: okLight dunkler gesetzt, damit der Haken 9,34 statt 8,82:1 erreicht). Version 3: hell 5,345/5,499/1,225/1,191,
       dunkel 8,829/9,263/1,119/1,067. */
    /* R1 (CRYSTAL-R8 R2b, 20.12.2026): ok hell #397659 -> #2a644a (Kontrast steigt 4,663 -> 6,036). */
    expect(werte).toEqual({ hell: { vorher: 5.536, jetzt: 6.036, punktVorher: 1.218, punktJetzt: 1.117 },
      dunkel: { vorher: 12.139, jetzt: 12.849, punktVorher: 1.112, punktJetzt: 1.051 } });   // Crystal 1.5, Stufe b (Betreiberwerte hell): jetzt >= vorher, beide Themes
  });

  it("CR-12: C.danger auf C.dangerLight hält WCAG AA (≥ 4,5:1) hell und dunkel", () => {
    const H = v4AlsAltePalette("hell"), D = v4AlsAltePalette("dunkel");
    for (const x of ERSETZTE_ROT_TOENUNGEN) {
      expect(kontrastVon(H.danger, H.dangerLight), `hell ${x.wo}`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(D.danger, D.dangerLight), `dunkel ${x.wo}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("V4-3b Import: Darstellung", () => {
  const sitzung = () => {
    const db = demobestand();
    const m = db.mandanten[0];
    const leitung = (m.personen || []).find((p) => p.rolle === "leitung") || { rolle: "leitung" };
    return { mandant: m, rolle: "kunde", person: leitung };
  };

  it("Textimport: Blatt „Personal importieren“ mit Texten und Knöpfen unverändert, kein fester Radius aus der Datei", () => {
    const x = renderToStaticMarkup(h(Import, { sitz: sitzung(), akt: {}, onClose: () => {} }));
    expect(x).toContain("Personal importieren");
    expect(x).toContain("Beispiel einfügen");
    expect(x).toContain(">Prüfen<");
    expect(x).toContain("Abbrechen");
    expect(x).not.toMatch(/border-radius:10px/);
    expect(x).not.toContain("rgba(46,107,79");
  });

  it("Prüfpunkt der Vorschau im Quelltext: Kreis 20×20 mit Stufe pille, Haken/Kreuz und Lesetext unverändert", () => {
    const q = ohneKommentare(lies("src/ansichten/import.jsx"));
    expect(q).toContain('{{ width: 20, height: 20, borderRadius: "var(--v4-r-pille)", display: "flex"');
    expect(q).toContain('<span className="nurLeser">ja</span>');
    expect(q).toContain('<span className="nurLeser">nein</span>');
    expect(q).toContain("color: z.ok ? C.ok : C.danger");
  });

  it("Dateiimport: Fehlermeldung role=alert mit Stufe klein, Text und Farbe unverändert", async () => {
    const s = erzeugeAttrappe();
    s.upload = async () => ({ ok: false, status: 413, code: "DATEI_ZU_GROSS", fehler: "zu groß" });
    const a = erzeugeAblauf(s);
    await a.hochladen({ name: "personal.csv" });
    const z = a.zustand();
    expect(z.fehler).toMatch(/10 MB/);
    const x = renderToStaticMarkup(h(ImportDateiAnsicht, { z, a, onClose() {} }));
    expect(x).toMatch(/<div role="alert" style="padding:10px 14px;border-radius:var\(--v4-r-klein\);margin-bottom:14px;font-size:13.5px;background:#ffeaec;color:#a6204b"/);
    expect(x).not.toContain("rgba(179,38,30");
    expect(x).not.toMatch(/border-radius:8px/);
    expect(x).toContain('aria-label="Datei für den Personalimport"');
  });
});
