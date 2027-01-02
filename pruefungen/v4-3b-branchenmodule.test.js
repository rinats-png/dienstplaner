/* ==========================================================================
   V4-3b (elfter Schnitt) — Hauptansicht Branchenmodule: Form-Literale auf Radiusstufen

   Akzeptanz (docs/acc45/work-packages.json, V4-3b): Inline-borderRadius/boxShadow-Literale der Hauptansicht durch
   Tokens ersetzt; keine Änderung an Fachlogik, Rollen, Accessible Names oder Klassennamen.
   Nur das bestehende V4-System: Radiusstufen V4_RADIEN (src/v4/tokens.js) als var(--v4-r-…). Keine Neugestaltung.
   Zuordnung wie Plan bis Speicherlage (pruefungen/v4-radiusstufen.mjs): gleicher Wert → gleiche Stufe, sonst die
   nächste (Gleichstand: die größere), pille nur bei Radius >= halbe kleinere Kante.

   Die Hauptansicht umfasst laut Inventar (Gruppe Branchenmodul) 13 Dateien unter src/module/. Form-Literale hatten
   acht davon, je genau eines: der Rahmen RAHMEN in kern.jsx (Modulzeile, Karte Ausnahmeweg, Rahmen der
   Moduloberflächen) und die Karte (article) je Eintrag in sieben Moduloberflächen. Alle acht sind 8 px → klein (8 px),
   also ohne sichtbare Änderung. Die übrigen fünf Dateien (bereichsplan, geteilterdienst, kontimodelle, maschinenqual,
   pflegequal) haben keine eigene Form (Listen, Tabellen, Definitionslisten im Rahmen von kern.jsx); sie bleiben
   unverändert. Die Zeile hat 0 Farbliterale; Farben (currentColor) bleiben.

   Beleg „nichts außer Radius“: Rückrechnung je Datei (alle 13) — der heutige Quelltext, mit den alten Werten aus der
   festen Tabelle zurückgesetzt, ergibt byte-gleich den Basis-Quelltext (SHA-256 aus der Fixture, ohne Git). Dazu ein
   Attributwächter (Feld- und ARIA-Attribute in Reihenfolge, Prüfsumme auf der Basis gemessen).

   Keine Uhr im Prüfwert, kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inventar, jeHauptansicht, hauptansicht, ohneKommentare } from "../werkzeug/v4-inventar.mjs";
import { BranchenModule } from "../src/module/kern.jsx";
import { MODUL_OBERFLAECHEN } from "../src/module/index.js";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { V4_RADIEN } from "../src/v4/tokens.js";
import { ohneW2E3Nachtrag, W2_E3_KERN_STUECKE, W2_E3_KERN_ZEILEN } from "./w2-e3-nachtrag.mjs";
import { ohneW20aNachtrag, W20A_KERN_ZEILEN, W20A_KERN_INLINE } from "./w20a-kern-nachtrag.mjs";
import { ohneW7bW17aNachtrag, W7B_W17A_KERN_ZEILEN, W7B_W17A_KERN_INLINE } from "./w7b-w17a-nachtrag.mjs";
import { ohneFb312Nachtrag, FB312_KERN_ZEILEN, FB312_KERN_INLINE } from "./fb312-kern-nachtrag.mjs";
import { ohneW205 } from "./w205-nachtrag.mjs";
import { ohneModul1213 } from "./modul1213-nachtrag.mjs";
import { ohneVisFix2 } from "./w-vis-fix-2-nachtrag.mjs";
import { ohneW12VisB7B9 } from "./w12-vis-b7-b9-nachtrag.mjs";
import { ohneW19PinFixes } from "./w19-pin-fixes-nachtrag.mjs";
import { ohneW20Kontimodelle, W20_KONTI_ZEILEN } from "./w20-kontimodelle-nachtrag.mjs";
import { ohneW4W5Kern, W4W5_KERN_ZEILEN } from "./w4w5-kern-nachtrag.mjs";
import { ohneB01Pb3606Kern, B01_KERN_ZEILEN, B01_KERN_INLINE } from "./b01-pb36-06-kern-nachtrag.mjs";
import { ROLLEN, PRUEF_LISTE, betriebMitDaten, sitzungFuerOberflaeche, darfRolle } from "./hilfen/modulabnahme.mjs";
import { regelStufe, stufenIn, ladeBasisFixture, abgleichMitFixture, gitGegenprobe, fixtureBefunde, sha256, SCHNITTE }
  from "./v4-radiusstufen.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/* E-3 (Betreiberentscheidung 2026-12-03, w2-e3-nachtrag.mjs): Die Einstellungsmaske der betrieblichen Grenzen in kern.jsx
   wird vor jedem Vergleich mit der Basis exakt zurückgerechnet — nur sie; fehlt sie oder steht sie anders da, wirft der Nachtrag. */
/* W205 (P2-34 HI-1, w205-nachtrag.mjs): eindeutiger Key in pflegequal.jsx, vor dem Vergleich zurückgerechnet. */
/* W7-B (6d9c7a2aa) und W17-A (w7b-w17a-nachtrag.mjs): Art.-16-Nachtrag-Hinweis und dienstId/einheitId-Rückfall in kern.jsx. */
/* FB3-12 (fb312-kern-nachtrag.mjs): stale Formularstand und Entfernen der letzten Grenze in kern.jsx, vor dem Vergleich zurückgerechnet. */
const lies = (d) => ohneW2E3Nachtrag(d, ohneW20aNachtrag(d, ohneW205(d, ohneModul1213(d, ohneVisFix2(d, ohneW12VisB7B9(d, ohneW7bW17aNachtrag(d, ohneFb312Nachtrag(d, ohneW19PinFixes(d, ohneW20Kontimodelle(d, ohneW4W5Kern(d, ohneB01Pb3606Kern(d, readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n")))))))))))));
/** Inline-Stile der E-3-Maske (für den Zähler des Inventars, das die Dateien selbst liest). */
const E3_INLINE = W2_E3_KERN_STUECKE.reduce((n, [neu, alt]) => n + (neu.match(/style=\{\{/g) || []).length - (alt.match(/style=\{\{/g) || []).length, 0);

/** Basis des Schnitts (origin/integration/release-v4 mit V4-3b Plan bis Speicherlage, #463). */
const BASIS = "bb782c44";
const SCHNITT = "Branchenmodule";
const M = (n) => `src/module/${n}.jsx`;
/** BE-12 (24.12.2026): 4 neue Z3-Branchenmodul-Oberflächen (0 Form-/Farbliterale), nicht in der historischen Basis-Fixture. */
const BE12_Z3_DATEIEN = ["LagerwellenAnsicht", "RevierkontrolleAnsicht", "TourenplanAnsicht", "WechselschichtAnsicht"].map(M);
const BE12_Z3_MODULE = Object.freeze(["tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"]);
const escHtml = (t) => t.replaceAll("&", "&amp;");
/** Alle Dateien der Zeile (Inventar, Gruppe Branchenmodul), sortiert. */
const DATEIEN = ["anlagen", "bereichsplan", "bereitschaftsdienst", "funktionsdienst", "geteilterdienst", "kern",
  "kontimodelle", "maschinenqual", "objektbericht", "pflegequal", "posten", "rotation", "wachbuch"].map(M);
/** Dateien ohne eigene Form (kein Radius auf der Basis); unverändert. */
const OHNE_FORM = ["bereichsplan", "geteilterdienst", "kontimodelle", "maschinenqual", "pflegequal"].map(M);

/** Feste Zuordnung je Stelle (Quelltextreihenfolge). alt = Radius vorher (px); keine feste Kante (Karten mit Text). */
const BRANCHENMODULE_ZUORDNUNG = {
  [M("anlagen")]: [{ wo: "AnlagenUebersicht: Karte je Anlage (article)", alt: 8, stufe: "klein" }],
  [M("bereitschaftsdienst")]: [{ wo: "BereitschaftsUebersicht: Karte je Person (article)", alt: 8, stufe: "klein" }],
  [M("funktionsdienst")]: [{ wo: "FunktionsUebersicht: Karte je Funktionsbereich (article)", alt: 8, stufe: "klein" }],
  [M("kern")]: [{ wo: "RAHMEN: Modulzeile (article), Karte Ausnahmeweg, Rahmen der Moduloberflächen (section)", alt: 8, stufe: "klein" }],
  [M("objektbericht")]: [{ wo: "ObjektberichtVorschau: Karte je Objekt (article)", alt: 8, stufe: "klein" }],
  [M("posten")]: [{ wo: "PostenUebersicht: Karte je Objekt (article)", alt: 8, stufe: "klein" }],
  [M("rotation")]: [{ wo: "RotationUebersicht: Karte je Person (article)", alt: 8, stufe: "klein" }],
  [M("wachbuch")]: [{ wo: "WachbuchTages: Karte je Objekt (article)", alt: 8, stufe: "klein" }],
};

/** Feld- und ARIA-Attribute in Quelltextreihenfolge (Name=Wert); wie v4-3b-speicherlage.test.js. */
const RE_ATTRIBUT = /\b(id|htmlFor|type|name|autoComplete|autoFocus|autoCapitalize|inputMode|role|aria-[a-z]+|placeholder|disabled|required|pattern|maxLength|minLength|tabIndex|onSubmit|onKeyDown)=(\{[^}]*\}|"[^"]*")/g;
const attributeIn = (text) => [...text.matchAll(RE_ATTRIBUT)].map((m) => `${m[1]}=${m[2]}`);
/** Basis bb782c44 (LF): Anzahl und SHA-256 der Attributliste je geänderter Datei. */
const ATTRIBUTE_BASIS = {
  [M("anlagen")]: [1, "bc4085959713e77caff688fb0a6a7cd26969d7dc2ed84c44a23e0ca9477068da"],
  [M("bereitschaftsdienst")]: [1, "e3dae297ca6479739974f4604dbb55aab6779f6708c97b293ee42b1f11013e65"],
  [M("funktionsdienst")]: [1, "392d9c6526122043f350e6aec2e666be3d2c10242c9505260ed5102f97bfe0d3"],
  [M("kern")]: [32, "2fdaeb92b714dfbc0fcc391438926095f2414a79f279c0764260ba4fdbf2b762"],
  [M("objektbericht")]: [1, "87a19d0633e5fbb0c0b91391a420cf2e9e965920062d3497ec44409f6f418f46"],
  [M("posten")]: [1, "b3c79f005f38f324dfdaac142ea641b8c17c469e628453e0ecd8caf6f616b91b"],
  [M("rotation")]: [2, "9bce7c51f64ad561af480b02e93a6c347fbe4960b3e59d283dbede96b0282340"],
  [M("wachbuch")]: [1, "e507dc5a72656be411d2b69f0ce59ebeb5943cbc788834ac09730e380c8e715d"],
};

/** WP-19.1: die drei einzigen Änderungen an den 13 Basisdateien außer dem Radius — kern.jsx reicht das Aktionsobjekt `akt`
 *  an die Moduloberflächen (Schreibweg der Posten-Pflege, posten-pflege.js; Rechte prüft der Server). Die Rückrechnung
 *  setzt genau diese Stellen auf den Basistext zurück (je genau einmal): Der Beleg „sonst byte-gleich zur Basis“ bleibt voll. */
const WP191_RUECK = {
  [M("kern")]: [
    ["function Oberflaechen({ m, sitz, darf, kontext, liste, akt }) {", "function Oberflaechen({ m, sitz, darf, kontext, liste }) {"],
    ["const basis = { m, heute: heuteTag(), darf, akt,\n", "const basis = { m, heute: heuteTag(), darf,\n"],
    ["<Oberflaechen m={m} sitz={sitz} darf={darf} kontext={kontext} liste={liste} akt={akt} />", "<Oberflaechen m={m} sitz={sitz} darf={darf} kontext={kontext} liste={liste} />"],
    /* Bewusste Abweichung M-UI-1 (Pin kern.jsx, Betreiberentscheidung 2026-11-30, ausdrücklich genehmigt): Der Modulschalter nutzt die
       Aktion branchenmoduleSetzen (src/app/aktionen/betrieb.js: speichern, dann Serverstand übernehmen), sonst wie bisher
       setzeEinstellung. Eine Zeile, Zeilenzahl unverändert; Basis-Fixture unverändert. */
    ["  const setze = (id, wert) => (akt.branchenmoduleSetzen || ((v) => akt.setzeEinstellung(\"branchenmodule\", v)))({ ...(e.branchenmodule || {}), [id]: wert });",
      "  const setze = (id, wert) => akt.setzeEinstellung(\"branchenmodule\", { ...(e.branchenmodule || {}), [id]: wert });"],
    /* Bewusste Abweichung W7-1 (2026-12-03, Modulprüfung, pruefungen/ausnahmeweg-beschriftung.test.js): Der Ausnahmeweg Art. 17 zeigte
       bei Objektwerten (Wachbuch, Bereitschaft, Rotation) nur die interne Kennung; die Leitung konnte den Datensatz der antragstellenden
       Person nicht erkennen. Die Beschriftung kommt jetzt aus ausnahmeweg.js (datensatzObjektText). Zwei Zeilen (Import und Aufruf),
       Zeilenzahl unverändert; Fachlogik, Rollen, Namen und Attribute unverändert; Basis-Fixture unverändert. */
    ["import { AUSNAHME_GRUENDE, AUSNAHME_GRUND_ARTEN, ausnahmeAngabe, eintraegeListe, leeresFormular, datensatzObjektText } from \"./ausnahmeweg.js\";",
      "import { AUSNAHME_GRUENDE, AUSNAHME_GRUND_ARTEN, ausnahmeAngabe, eintraegeListe, leeresFormular } from \"./ausnahmeweg.js\";"],
    ["  if (x.wert && typeof x.wert === \"object\") return datensatzObjektText(m, x, nameVon, datum);",
      "  if (x.wert && typeof x.wert === \"object\") return String(x.wert.name || x.wert.titel || x.schluessel);"],
    /* Bewusste Abweichung W7-4 (2026-12-03, Textprüfung, pruefungen/modul-doku-drift.test.js): Zwei Erklärtexte stimmten nicht mit
       dem Verhalten überein. (1) Nach dem Ausschalten hieß es, der Löschlauf entferne Einträge hinter der Plandatenfrist; tatsächlich
       löscht er Moduldaten nur nach einer geprüften Aufbewahrungsregel und Wachbuch/Objektbericht vorerst gar nicht (aufbewahrung.mjs,
       T-08); Art. 18 fehlte. (2) Der Aktenzeichen-Hinweis verlangte Großbuchstaben, das Muster lässt sie weg (AKTENZEICHEN_MUSTER).
       Nur Text, Zeilenzahl unverändert; Fachlogik, Rollen, Namen und Attribute unverändert; Basis-Fixture unverändert. */
    ["          auf Planung und Prüfungen. Einträge mit Personenbezug löscht der Löschlauf erst nach einer geprüften Aufbewahrungsregel (Wachbuch\n          und Objektbericht vorerst gar nicht); Anträge nach Art. 16, 17 oder 18 DSGVO bearbeitet die Leitung über den Ausnahmeweg.</p>)}",
      "          auf Planung und Prüfungen. Der Löschlauf entfernt Zuordnungen ausgeschiedener Personen und Einträge hinter der\n          Plandatenfrist; Berichtigung und Löschung nach Art. 16/17 DSGVO veranlasst die Leitung über den Ausnahmeweg.</p>)}"],
    ["Aktenzeichen (optional — keine Namen; Ziffern, wahlweise mit 2 bis 5 Großbuchstaben davor, z. B. DS-2026-014)",
      "Aktenzeichen (optional — keine Namen; 2 bis 5 Großbuchstaben, dann Ziffern, z. B. DS-2026-014)"],
    /* Bewusste Abweichung WP-19.13 (e2e/modul-bedienung.spec.mjs): Ein geleertes Datumsfeld „Tag“ reichte ein leeres Datum an alle
       Tagesoberflächen (Bereitschaft eintragbar „am “ ohne Datum, Anlagen „steht“). Jetzt bleibt der letzte Tag, mit Hinweis.
       Drei Zeilen, Zeilenzahl unverändert; Rollen, Attribute und Inline-Stile unverändert; Basis-Fixture unverändert. */
    ["  const [{ feld, tag }, setTagWahl] = useState(() => ({ feld: heuteTag(), tag: heuteTag() }));   // geleertes Datumsfeld: letzter Tag bleibt (keine Masken ohne Datum)\n",
      "  const [tag, setTag] = useState(heuteTag());\n"],
    ["<input type=\"date\" value={feld} onChange={(e) => { const v = e.target.value; setTagWahl((w) => ({ feld: v, tag: v || w.tag })); }} />",
      "<input type=\"date\" value={tag} onChange={(e) => setTag(e.target.value)} />"],
    ["          </div>{!feld && <p>Kein Tag gewählt — angezeigt wird weiter der {datum(tag)}.</p>}\n", "          </div>\n"],
    /* Bewusste Abweichung 2026-12-12 (Störungsprüfung, pruefungen/stoerung-module.test.js): Der Ausnahmeweg meldete „ausgeführt“,
       bevor der Server gespeichert hatte (auch bei 403/409/500). Die Meldung kommt jetzt aus ausnahmeAusfuehren (modul-pflege.js).
       Drei Zeilen, Zeilenzahl unverändert; Rollen, Attribute und Inline-Stile unverändert; Basis-Fixture unverändert. */
    ["import { useState } from \"react\"; import { ausnahmeAusfuehren } from \"./modul-pflege.js\";\n",
      "import { useState } from \"react\";\n"],
    ["if (erledigt) return <p role=\"status\" style={{ margin: \"8px 0 0\" }}>{erledigt}</p>;",
      "if (erledigt) return <p role=\"status\" style={{ margin: \"8px 0 0\" }}>Ausnahmeweg ausgeführt — wird gespeichert. Der Server prüft und protokolliert ihn.</p>;"],
    ["<button type=\"button\" onClick={() => ausnahmeAusfuehren(m, angabe, onAusfuehren, setErledigt)}>",
      "<button type=\"button\" onClick={() => { onAusfuehren(angabe.ausnahme, angabe.aendern, angabe.erkennt); setErledigt(true); }}>"],
  ],
  /* Bewusste Abweichung E6-6 (2026-12-03, W15, docs/acc45/E6-MODULSTAND.md, pruefungen/modul-e6-anlagen-text.test.js): Der leere
     Zustand verwies auf „Betriebsmittel der Art Anlage anlegen“; die Betriebsmittelansicht bietet die Art nicht an (MITTEL_ARTEN).
     Angelegt wird in der Maske „Anlagen pflegen“ (anlagen-pflege.js). Ein Satz und eine Kommentarzeile, Zeilenzahl unverändert;
     Fachlogik, Rollen, Namen und Attribute unverändert; Basis-Fixture unverändert. */
  [M("anlagen")]: [
    ["Noch keine Anlagen erfasst. Angelegt werden sie unter „Anlagen pflegen“ (Leitung und Planung).",
      "Noch keine Anlagen erfasst. Lege sie als Betriebsmittel der Art „Anlage“ an."],
    ["   Maske „Anlagen pflegen“; eingehängt wird diese Übersicht, wenn das Modul",
      "   Betriebsmittelansicht; eingehängt wird diese Übersicht, wenn das Modul"],
  ],
  /* Bewusste Abweichung W5 675fef98 (2026-12-03): Kopfkommentar von wachbuch.jsx nach dem Freischalten des Schreibwegs WB-1
     berichtigt. Nur Kommentar, Zeilenzahl unverändert; Fachlogik, Rollen, Namen und Attribute unverändert; Basis-Fixture unverändert. */
  [M("wachbuch")]: [
    ["   die Ausgabe (wachbuchAusgabe). Eintragen läuft über den eigenen Schreibweg\n   (WB-1, POST /api/wachbuch, Rechte in RECHTEMATRIX.md); das Formular steht in\n   wachbuch-eintrag.js, nicht hier. Keine feste Breite (360 px).",
      "   die Ausgabe (wachbuchAusgabe). Eintragen ist noch nicht freigeschaltet:\n   der Schreibweg und die Zeile in RECHTEMATRIX.md sind offen, deshalb steht\n   hier kein Formular. Keine feste Breite (360 px)."],
  ],
  /* Bewusste Abweichung W41 SI-13 (2027-01-01): Kopfkommentare von bereitschaftsdienst.jsx und rotation.jsx nach Freischalten der
     Pflegewege (bereitschaft-pflege.js, rotation-pflege.js) berichtigt. Nur Kommentar, Zeilenzahl unverändert; Basis-Fixture unverändert. */
  [M("bereitschaftsdienst")]: [
    ["   Eingetragen wird über src/module/bereitschaft-pflege.js (BereitschaftErgaenzung); diese Ansicht rechnet nur.",
      "   Eingetragen wird über den Schreibweg (in Vorbereitung); diese Ansicht rechnet nur."],
  ],
  [M("rotation")]: [
    ["   ersetzt keine Weiterbildungsbescheinigung. Eingetragen wird über\n   src/module/rotation-pflege.js (RotationErgaenzung); diese Ansicht rechnet nur. Keine feste Breite (360 px).",
      "   ersetzt keine Weiterbildungsbescheinigung. Eingetragen wird über den\n   Schreibweg (in Vorbereitung). Keine feste Breite (360 px)."],
  ],
  /* Bewusste Abweichung W-VIS-FIX-2 (2026-12-20): B4 Grammatik (Singular/Plural „es fehlt 1 Person“ / „es fehlen n Personen“)
     sowie kompaktere Geteilter-Dienst-Kennzahlen (maxWidth 420, tabular-nums, rechtsbündig). Keine Farb-/Formliterale, Basis-Fixture unverändert. */
  [M("bereichsplan")]: [
    ["? <>{x.ist.length} von {x.soll} besetzt{x.fehlt > 0 ? ` — ${x.fehlt === 1 ? \"es fehlt 1 Person\" : `es fehlen ${x.fehlt} Personen`}` : \"\"}",
      "? <>{x.ist.length} von {x.soll} besetzt{x.fehlt > 0 ? ` — es fehlt ${x.fehlt === 1 ? \"eine Person\" : `${x.fehlt} Personen`}` : \"\"}"],
  ],
  [M("funktionsdienst")]: [
    [": `${x.ist.length} von ${x.soll} besetzt${x.fehlt > 0 ? ` — ${x.fehlt === 1 ? \"es fehlt 1 Person\" : `es fehlen ${x.fehlt} Personen`}` : \"\"}`}",
      ": `${x.ist.length} von ${x.soll} besetzt${x.fehlt > 0 ? ` — es fehlt ${x.fehlt === 1 ? \"eine Person\" : `${x.fehlt} Personen`}` : \"\"}`}"],
  ],
  [M("posten")]: [
    ["? <>{x.ist.length} von {x.soll} besetzt{x.fehlt > 0 ? ` — ${x.fehlt === 1 ? \"es fehlt 1 Person\" : `es fehlen ${x.fehlt} Personen`}` : \"\"}",
      "? <>{x.ist.length} von {x.soll} besetzt{x.fehlt > 0 ? ` — es fehlt ${x.fehlt === 1 ? \"eine Person\" : `${x.fehlt} Personen`}` : \"\"}"],
  ],
  [M("objektbericht")]: [
    ["`${z.ist} von ${z.soll} besetzt${z.fehlt > 0 ? `, ${z.fehlt === 1 ? \"es fehlt 1 Person\" : `es fehlen ${z.fehlt} Personen`}` : \"\"}`",
      "`${z.ist} von ${z.soll} besetzt${z.fehlt > 0 ? `, es fehlt ${z.fehlt}` : \"\"}`"],
  ],
  [M("geteilterdienst")]: [
    ["<dl aria-label={`Abschnitte von ${da.name}`} style={{ display: \"grid\", gridTemplateColumns: \"minmax(0,1fr) auto\", gap: \"5px 16px\", margin: 0, width: \"100%\", maxWidth: 420, fontVariantNumeric: \"tabular-nums\" }}>\n"
      + "      <dt>Erster Abschnitt</dt><dd style={{ margin: 0, textAlign: \"right\" }}>{da.start}–{da.ende}</dd>\n"
      + "      <dt>Zweiter Abschnitt</dt><dd style={{ margin: 0, textAlign: \"right\" }}>{da.zweiterAbschnitt.start}–{da.zweiterAbschnitt.ende}</dd>\n"
      + "      <dt>Arbeitszeit</dt><dd style={{ margin: 0, textAlign: \"right\" }}>{zahl(z.arbeitH)} Std.</dd>\n"
      + "      <dt>Lücke (keine Arbeitszeit)</dt><dd style={{ margin: 0, textAlign: \"right\" }}>{zahl(z.lueckeH)} Std.</dd>\n"
      + "      <dt>Spanne</dt><dd style={{ margin: 0, textAlign: \"right\" }}>{zahl(z.spanneH)} Std.</dd>",
      "<dl aria-label={`Abschnitte von ${da.name}`} style={{ display: \"grid\", gridTemplateColumns: \"minmax(0,1fr) auto\", gap: \"4px 12px\", margin: 0 }}>\n"
      + "      <dt>Erster Abschnitt</dt><dd style={{ margin: 0 }}>{da.start}–{da.ende}</dd>\n"
      + "      <dt>Zweiter Abschnitt</dt><dd style={{ margin: 0 }}>{da.zweiterAbschnitt.start}–{da.zweiterAbschnitt.ende}</dd>\n"
      + "      <dt>Arbeitszeit</dt><dd style={{ margin: 0 }}>{zahl(z.arbeitH)} Std.</dd>\n"
      + "      <dt>Lücke (keine Arbeitszeit)</dt><dd style={{ margin: 0 }}>{zahl(z.lueckeH)} Std.</dd>\n"
      + "      <dt>Spanne</dt><dd style={{ margin: 0 }}>{zahl(z.spanneH)} Std.</dd>"],
  ],
};
/** Setzt die WP-19.1-Stellen zurück; jede muss genau einmal vorkommen (sonst bleibt der Text, die Prüfsumme fällt auf). */
function ohneWp191(datei, text) {
  let t = text;
  for (const [neu, alt] of WP191_RUECK[datei] || []) if (t.split(neu).length === 2) t = t.replace(neu, () => alt);
  return t;
}

/** Heutiger Quelltext einer Datei mit den alten Werten der Tabelle zurückgesetzt. */
function rueckgerechnet(datei, tabelle = BRANCHENMODULE_ZUORDNUNG, text = lies(datei)) {
  const stellen = tabelle[datei] || [];
  let i = 0;
  const aus = text.replace(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g, (m, stufe) => {
    const st = stellen[i++];
    return st && st.stufe === stufe ? `borderRadius: ${st.alt}` : m;   // Fehler fällt über die Prüfsumme auf
  });
  return { text: ohneWp191(datei, aus), ersetzt: i };
}

/* Render der echten Komponente (wie pruefungen/modul-abnahme-oberflaeche.test.js): Prüfliste mit Modulen
   „vorlaeufig“ nur im Test; die Registry bleibt „geplant“. Leitung (org.edit) sieht alle zwölf Oberflächen. */
const akt = { setzeEinstellung: () => {}, moduldatenAusnahme: () => {} };
const LEITUNG = ROLLEN.find((r) => r.rolle === "leitung" && r.betrieb === 0);
function rendere(liste = PRUEF_LISTE) {
  const g = betriebMitDaten();
  const sitz = sitzungFuerOberflaeche(g, LEITUNG);
  return renderToStaticMarkup(h(BranchenModule, { sitz, akt, darf: darfRolle(LEITUNG.rolle), liste,
    kontext: { personenImDienst: () => (sitz.mandant ? sitz.mandant.personen.filter((p) => p.rolle === "mitarbeiter") : []) } }));
}
/** Radien (border-radius) im Markup, je Wert gezählt. */
const radien = (s) => [...s.matchAll(/border-radius:([^;"]*)/g)].map((m) => m[1]);
const alsRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Rahmen einer Moduloberfläche (section mit Stil vor dem Namen, wie `rahmen` in kern.jsx) bis zum nächsten Rahmen.
    Die Regionen in den Oberflächen setzen den Namen vor den Stil und zählen hier nicht als Grenze. */
const region = (s, name) => {
  const m = new RegExp(`<section style="[^"]*" aria-label="${alsRe(name)}">`).exec(s);
  if (!m) return "";
  const z = s.indexOf('<section style="', m.index + 1);
  return s.slice(m.index, z < 0 ? undefined : z);
};

describe("V4-3b Branchenmodule: Messung", () => {
  it("Form-Literale 8 → 0, Farbliterale 0; Form 0/13 → 12/17, „voll V4“ 0/13 → 12/17; Inline-Stile und Dialog unverändert", async () => {
    const inv = await inventar();
    const e = jeHauptansicht(inv)[SCHNITT];
    expect(e.dateien).toBe(13 + BE12_Z3_DATEIEN.length);
    expect(e.sichtbar).toBe(13 + BE12_Z3_DATEIEN.length);
    expect(e.zeilen).toBe(876 + W2_E3_KERN_ZEILEN + W7B_W17A_KERN_ZEILEN + W20A_KERN_ZEILEN + FB312_KERN_ZEILEN + W20_KONTI_ZEILEN + W4W5_KERN_ZEILEN + B01_KERN_ZEILEN + 2030);   // BE-12 Bundle-S: +1797 (4 neue *Ansicht.jsx) + Bundle-V: +17 + Bundle-W: +213 + W08: +3 (WechselschichtAnsicht darfGruppen RBAC-Split) + B01 PB-36-06: B01_KERN_ZEILEN
    expect(e.formLiterale).toBe(0);
    expect(e.farbLiterale).toBe(0);
    expect(e.farbrein).toBe(13 + BE12_Z3_DATEIEN.length);
    expect(e.formErreicht).toBe(8 + BE12_Z3_DATEIEN.length);
    expect(e.overlayDirekt).toBe(2);   /* W19-PIN-FIXES: kern.jsx btn btn-danger + BE-12: WechselschichtAnsicht.jsx .karte */
    expect(e.tokenDirekt).toBe(10);    /* 7 Basis + 3 BE-12 (*Ansicht.jsx) */
    /* Ohne eigene Form bleiben die fünf Dateien ohne Radius (keine Neugestaltung). */
    expect(e.ohneForm).toEqual(OHNE_FORM);
    /* „voll V4“ = Form und Farbe ohne Literale; Inline-Stile zählen nicht. */
    expect(e.voll).toBe(8 + BE12_Z3_DATEIEN.length);
    expect(e.inlineStil).toBe(115 + E3_INLINE + W7B_W17A_KERN_INLINE + W20A_KERN_INLINE + FB312_KERN_INLINE + B01_KERN_INLINE + 185);   // BE-12 Bundle-S: +185 (43+58+32+52)
    expect(e.dialog).toBe(1);
    expect(inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT).map((x) => x.datei).sort()).toEqual([...DATEIEN, ...BE12_Z3_DATEIEN].sort());
  }, 60000);

  it("feste Tabelle: jede Stelle trägt genau die Stufe der Zuordnungsregel; Dateien der Tabelle in der Zeile", async () => {
    const inv = await inventar();
    const dateien = inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT).map((x) => x.datei);
    for (const [datei, stellen] of Object.entries(BRANCHENMODULE_ZUORDNUNG)) {
      expect(dateien, datei).toContain(datei);
      for (const s of stellen) expect(regelStufe(s.alt, s.kante), `${datei}: ${s.wo} (${s.alt})`).toBe(s.stufe);
      expect(stufenIn(lies(datei)), datei).toEqual(stellen.map((s) => s.stufe));
    }
    for (const d of OHNE_FORM) expect(stufenIn(lies(d)), d).toEqual([]);
    expect(Object.values(BRANCHENMODULE_ZUORDNUNG).flat()).toHaveLength(8);
  }, 60000);

  it("Tabellenwerte alt stimmen mit der Basis überein, ohne Git aus der Fixture; Schnitt in SCHNITTE", () => {
    expect(SCHNITTE[SCHNITT]).toBe("bb782c4492b9de162dd19db17ff7d4c16c3a9e19");
    const fx = ladeBasisFixture(WURZEL);
    expect(fx.schnitte[SCHNITT].basis.startsWith(BASIS)).toBe(true);
    expect(fixtureBefunde(fx, SCHNITT, DATEIEN)).toEqual([]);
    expect(Object.keys(fx.schnitte[SCHNITT].dateien).sort()).toEqual(DATEIEN);
    expect(abgleichMitFixture(fx, SCHNITT, BRANCHENMODULE_ZUORDNUNG, lies)).toEqual([]);
    /* Die Dateien ohne eigene Form hatten auf der Basis kein Radius-Literal. */
    for (const d of OHNE_FORM) expect(fx.schnitte[SCHNITT].dateien[d].literale, d).toEqual([]);
  });

  it("Gegenprobe: Fixture gleich dem Basis-Quelltext (git show); ohne Git-Verlauf übersprungen", (ctx) => {
    const fx = ladeBasisFixture(WURZEL);
    const g = gitGegenprobe(WURZEL, fx, SCHNITT);
    if (g === null) return ctx.skip("kein Git-Verlauf: der Fixture-Abgleich oben hat geprüft");
    expect(g).toEqual([]);
  });

  it("Rückrechnung: nur Radiuswerte geändert, sonst byte-gleich zur Basis (alle 13 Dateien, ohne Git)", () => {
    const fx = ladeBasisFixture(WURZEL).schnitte[SCHNITT];
    for (const d of DATEIEN) {
      const r = rueckgerechnet(d);
      expect(r.ersetzt, `Anzahl Stufen in ${d}`).toBe((BRANCHENMODULE_ZUORDNUNG[d] || []).length);
      expect(sha256(r.text), `${d} zurückgerechnet = Basis`).toBe(fx.dateien[d].sha256);
    }
  });

  it("Feld- und ARIA-Attribute (role, aria-*, Felder des Ausnahmewegs) in Reihenfolge wie auf der Basis", () => {
    for (const [d, [n, summe]] of Object.entries(ATTRIBUTE_BASIS)) {
      const a = attributeIn(lies(d));
      expect(a, d).toHaveLength(n);
      expect(sha256(JSON.stringify(a)), `${d}: Attribute gleich der Basis`).toBe(summe);
    }
  });

  it("Mutation (alt, Stufe, Token, Text, Anzahl) fällt ohne Git auf", () => {
    const fx = ladeBasisFixture(WURZEL);
    const basisSumme = (d) => fx.schnitte[SCHNITT].dateien[d].sha256;
    const mit = (datei, x) => ({ ...BRANCHENMODULE_ZUORDNUNG, [datei]: [{ ...BRANCHENMODULE_ZUORDNUNG[datei][0], ...x }] });
    expect(abgleichMitFixture(fx, SCHNITT, mit(M("posten"), { alt: 12 }), lies))
      .toEqual([`${M("posten")}: PostenUebersicht: Karte je Objekt (article): Basis 8, Tabelle alt 12`]);
    expect(abgleichMitFixture(fx, SCHNITT, { ...BRANCHENMODULE_ZUORDNUNG, [M("kern")]: [] }, lies)[0])
      .toBe(`${M("kern")}: Anzahl: Basis 1, Tabelle 0`);
    /* Eine falsche Stufe in der Tabelle ergibt nicht die Basis. */
    expect(sha256(rueckgerechnet(M("wachbuch"), mit(M("wachbuch"), { stufe: "mittel" })).text)).not.toBe(basisSumme(M("wachbuch")));
    /* Ein anderer Token (Stufe im Quelltext) oder ein geänderter Text ergibt nicht die Basis. */
    const q = lies(M("rotation"));
    expect(sha256(rueckgerechnet(M("rotation"), undefined, q.replace("var(--v4-r-klein)", "var(--v4-r-mittel)")).text))
      .not.toBe(basisSumme(M("rotation")));
    expect(sha256(rueckgerechnet(M("rotation"), undefined, q.replace("Noch keine Rotation geplant.", "Keine Rotation geplant.")).text))
      .not.toBe(basisSumme(M("rotation")));
    /* Regel: 8 → klein (gleicher Wert); 8 ist keine Kapsel (Karten mit Überschrift und Text). */
    expect(regelStufe(8)).toBe("klein");
    expect(parseFloat(V4_RADIEN.klein)).toBe(8);
  });

  it("kein neuer Übergang (V4-2d), kein Farbliteral, kein Schatten: alle 13 Dateien", () => {
    for (const d of DATEIEN) {
      const q = ohneKommentare(lies(d));
      expect((q.match(/transition/g) || []).length, d).toBe(0);
      expect(q.match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}\b/g) || [], d).toEqual([]);
      expect(q.match(/boxShadow/g) || [], d).toEqual([]);
    }
  });
});

describe("V4-3b Branchenmodule: Darstellung (echte Komponente BranchenModule)", () => {
  it("Leitung mit Prüfliste: alle Radien im Markup sind var(--v4-r-klein), keiner ist 8px; Farbe currentColor bleibt", () => {
    const s = rendere();
    const r = radien(s);
    /* 12 Modulzeilen + 12 Rahmen der Oberflächen + 8 Karten in den Oberflächen des Prüfbetriebs.
       Nachtrag E6-3 (2026-12-03, W15): + 1 Rahmen der Moduleinstellungen in der Oberfläche der Kontimodelle
       (src/module/parameter-pflege.js, RAHMEN aus modul-pflege.js, ebenfalls var(--v4-r-klein); keine der 13 Basisdateien geändert).
       Nachtrag E-3 (W2, übernommen in W56 2026-12-04): + 2 Masken der betrieblichen Grenzen (Bereitschaftsdienst und geteilte
       Dienste sind im Prüfbetrieb an; RAHMEN, var(--v4-r-klein)).
       Nachtrag W56 W5-b (2026-12-04, Review Nr. 4): + 1 Rahmen der Moduleinstellungen in der Oberfläche des Wachbuchs
       (dieselbe Maske parameter-pflege.js, RAHMEN, var(--v4-r-klein); keine der 13 Basisdateien geändert).
       Nachtrag W21-P (2026-12-19, Q3 b): + 1 Rahmen der Moduleinstellungen in der Oberfläche der Pflegequalifikation
       (dieselbe Maske parameter-pflege.js, RAHMEN, var(--v4-r-klein); keine der 13 Basisdateien geändert).
       Nachtrag W23-UI (2026-12-19): + 1 Rahmen der Auswahlmaske für kontoModus (AuswahlGrenzeEinstellung, RAHMEN,
       var(--v4-r-klein), 0 neue Inline-Stile/Farbliterale; über w20a-kern-nachtrag.mjs exakt zurückgerechnet).
       Nachtrag W25-KLINIK/W26-KERN (2026-12-19): + 1 Rahmen der E-3-Maske für ausgleichsWochen (bereitschaftsdienst,
       GrenzeEinstellung mit RAHMEN, var(--v4-r-klein), 0 neue Inline-Stile/Farbliterale).
       Nachtrag W32-SK-Z5 (2026-12-19): + 1 Rahmen der Moduleinstellungen in der Oberfläche des Bereitschaftsdiensts
       (ruhezeitNachEinsatzStunden über parameter-pflege.js, RAHMEN, var(--v4-r-klein); 0 neue Inline-Stile/Farbliterale)
       + 1 Rahmen der E-3-Maske für ausgleichsKalendermonate (bereitschaftsdienst, GrenzeEinstellung mit RAHMEN,
       var(--v4-r-klein); 0 neue Inline-Stile/Farbliterale; src/module/kern.jsx unverändert).
       Nachtrag Bundle-W (2026-12-24): + 3 V4-Token-Radien (RevierkontrolleAnsicht/WechselschichtAnsicht Zuordnungsformulare;
       0 Pixel-Literale, 0 neue Farb-/Formliterale, 0 neue Inline-Stile).
       Nachtrag Bundle-Z (2026-12-24): + 1 Rahmen der E-3-Maske für optOutHoechstArbeitszeitStunden (bereitschaftsdienst,
       GrenzeEinstellung mit RAHMEN, var(--v4-r-klein); 0 Pixel-Literale, 0 neue Farb-/Formliterale, 0 neue Inline-Stile). */
    /* betriebMitDaten() bucht alle 8 aktiven Pakete (16 Oberflächen); alle Radien sind ausschließlich V4-Tokens (kein Pixel-Literal). */
    expect(r.length).toBe(102);
    expect([...new Set(r)].sort()).toEqual(["var(--v4-r-klein)", "var(--v4-r-mittel)", "var(--v4-r-pille)"]);
    expect(s).not.toMatch(/border-radius:\d/);
    expect(s).toContain("border:1px solid currentColor;border-radius:var(--v4-r-klein);padding:12px");
  });

  it("Modulzeilen (echte Registry, alle Module vorläufig aktiviert, Stand 2026-12-02): je Modul ein article mit Stufe klein; keine Zeile „in Vorbereitung“", () => {
    const s = rendere(BRANCHENMODULE);
    for (const mod of BRANCHENMODULE) {
      const a = new RegExp(`<article style="([^"]*)" aria-label="${alsRe(escHtml(mod.name))}">`).exec(s);
      expect(a, mod.name).not.toBeNull();
      expect(a[1], mod.name).toContain("border-radius:var(--v4-r-klein)");
    }
    expect(s).not.toContain("in Vorbereitung — noch nicht einschaltbar");
  });

  it("Modulzeilen (Fixture: alle Module „geplant“, Registry-Stand vor 2026-12-02): je Modul ein article mit Stufe klein, Texte unverändert", () => {
    const geplant = BRANCHENMODULE.map((m) => { const { abnahme, ...rest } = m; return { ...rest, status: "geplant" }; });
    const s = rendere(geplant);
    expect(s).toContain("Keine Moduloberfläche: Kein Branchenmodul wirkt in diesem Betrieb.");
    for (const mod of geplant) {
      const a = new RegExp(`<article style="([^"]*)" aria-label="${alsRe(escHtml(mod.name))}">`).exec(s);
      expect(a, mod.name).not.toBeNull();
      expect(a[1], mod.name).toContain("border-radius:var(--v4-r-klein)");
    }
    expect(s).toContain("in Vorbereitung");
  });

  it("Moduloberflächen: jeder Rahmen (section) und jede Karte (article) darin mit Stufe klein", () => {
    const s = rendere();
    let karten = 0;
    for (const o of MODUL_OBERFLAECHEN) {
      const x = region(s, escHtml(o.titel));
      expect(x, o.titel).not.toBe("");
      expect(x.slice(0, x.indexOf(">")), `${o.titel}: Rahmen`).toContain("border-radius:var(--v4-r-klein)");
      if (BE12_Z3_MODULE.includes(o.modul)) {
        for (const m of x.matchAll(/border-radius:([^;"]*)/g)) {
          expect(["var(--v4-r-klein)", "var(--v4-r-mittel)", "var(--v4-r-pille)"], o.titel).toContain(m[1]);
        }
        continue;
      }
      for (const m of x.matchAll(/<article style="([^"]*)"/g)) { karten++; expect(m[1], o.titel).toContain("border-radius:var(--v4-r-klein)"); }
    }
    /* Karten (article) der sieben Oberflächen mit eigener Karte im Prüfbetrieb (betriebMitDaten). */
    expect(karten).toBe(8);
  });

  it("Quelltext: die Stufe steht im selben Stilobjekt wie vorher", () => {
    const karte = 'style={{ border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere" }}';
    for (const n of ["anlagen", "bereitschaftsdienst", "funktionsdienst", "objektbericht", "posten", "rotation", "wachbuch"])
      expect(ohneKommentare(lies(M(n))), n).toContain(karte);
    expect(ohneKommentare(lies(M("kern"))))
      .toContain('const RAHMEN = { border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere", maxWidth: "100%" };');
  });
});
