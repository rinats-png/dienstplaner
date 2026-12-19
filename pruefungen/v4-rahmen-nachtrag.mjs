/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): App-Rahmen nach der verbindlichen
   Designreferenz (design/referenz/, Betreiber 2026-12-03; Auftrag des Koordinators an Worker 3).

   Die Rückrechnung in v4-3b-querschnitt-1.test.js und v4-3b-querschnitt-2.test.js nimmt genau diese Stellen wörtlich
   zurück (jede genau einmal, sonst Fehler) und prüft danach weiter byte-gleich zur Basis. Keine der Stellen enthält einen
   Radius, eine Farbe oder einen Inline-Stil:
     - src/App.jsx: Import und Einhängen der Rahmenschicht (src/app/rahmen-stil.js) als letzter Teil von bauStyles();
     - src/gestalt/rahmen.jsx: Symbole der sechs Bereichspillen wie in der Referenz (Haus, Kalender, Haken, Personen,
       Schild, Regler) und die Glocke statt des Briefs am Knopf „Mitteilungen“; dazu (vierter Auftrag) die Gruppe
       „kopf-rechts“ um Suche, Werkzeuge, Mitteilungen und Konto statt des leeren Abstandhalters (+1 Zeile: das
       schließende div) — wie .rechtskopf der Referenz: Marke und Gruppe teilen sich den Platz zu gleichen Teilen
       (rahmen-stil.js), die Bereichspillen stehen genau mittig. Kein Stil im Markup;
     - src/gestalt/icons.jsx: die zwei dafür neuen Symbole „haus“ und „regler“ (gleiche Machart wie der Satz).
   Prüfung des Inhalts: pruefungen/rahmen-navigation.test.js.
   ========================================================================== */

import { readFileSync } from "node:fs";

/** Ganze Zeilen in src/App.jsx (wie APP_PIN_ZEILEN). */
export const RAHMEN_APP_ZEILEN = Object.freeze([
  /* Eigensperre 12.12.: Karte „Eigenen Zugang sperren“ — Import; die Einhängung steht in EIGENSPERRE_EINHAENGUNG. */
  'import { EigenenZugangSperren } from "./ansichten/eigenzugang.jsx";',
  'import { rahmenStil } from "./app/rahmen-stil.js";',
  "${rahmenStil()}",
  /* W7 (Koordinator 2026-12-03): Betriebsrat-Modulsicht einhängen — Import und eine Ansichtszeile, ohne Stil (+2 Zeilen). */
  'import { BetriebsratModule } from "./module/betriebsrat-sicht.js";',
  '            {aktiveView === "brmodule" && <BetriebsratModule sitz={sitz} />}',
  /* 17.12.2026: Branchenmodule in „Planen“ für Leitung und Planung (src/module/planung-ansicht.js) — Import und eine Ansichtszeile, ohne Stil (+2 Zeilen). */
  'import { ModulPlanung } from "./module/planung-ansicht.js";',
  '            {aktiveView === "modulplan" && <ModulPlanung sitz={sitz} akt={akt} />}',
]);

/** [neu, alt] je Datei. */
export const RAHMEN_NACHTRAG = Object.freeze({
  /* W3 IME-sicheres Enter (Koordinator 2026-12-03, Guide ime-safe-enter-submit): Enter, das eine IME-Komposition bestätigt,
     sichert keine Ansicht. Nur die Bedingung, kein Stil; Inhalt: pruefungen/w3-abgleich.test.js („IME-Komposition“). */
  "src/ansichten/ansichtleiste.jsx": Object.freeze([
    ['if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && name.trim()) {',
      'if (e.key === "Enter" && name.trim()) {'],
  ]),
  "src/ansichten/kommandoleiste.jsx": Object.freeze([
    ['else if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {', 'else if (e.key === "Enter") {'],
  ]),
  "src/gestalt/rahmen.jsx": Object.freeze([
    ['const BEREICH_ICON = { heute: "haus", planung: "kalender", anliegen: "haken", team: "personen",\n'
      + '  auswertung: "schild", verwaltung: "regler", betreiber: "zahnrad" };',
    'const BEREICH_ICON = { heute: "raster", planung: "kalender", anliegen: "pruefliste", team: "personen",\n'
      + '  auswertung: "saeulen", verwaltung: "zahnrad", betreiber: "zahnrad" };'],
    ['            <Icon n="glocke" size={18} />\n            {ungelesen > 0 && <span className="ikn-zahl"',
      '            <Icon n="brief" size={18} />\n            {ungelesen > 0 && <span className="ikn-zahl"'],
    ['        <div className="kopf-rechts">\n', '        <div style={{ flex: 1, minWidth: 0 }} />\n'],
    ['          </Menue>\n        </div>\n        </div>\n      </header>', '          </Menue>\n        </div>\n      </header>'],
  ]),
  /* P18-10c (Koordinator 2026-12-03, W23): „Stand vom … (Version N)“ in der Freigabe-Pille von „Kommende Dienste“ —
     Import angehängt an die letzte Importzeile und der Pillentext; Zeilenzahl gleich, kein Stil. Ohne ENTWURFSMODELL_AN
     (oder ohne Marke, ohne Version) liefert standHinweis null, der Text bleibt wie bisher. Inhalt:
     pruefungen/entwuerfe-p18-10c-beschaeftigte.test.js. */
  "src/ansichten/meineschichten.jsx": Object.freeze([
    ['import { festEingeplant, FEST_EINGEPLANT_TEXT } from "./anheftungen.jsx"; import { standHinweis } from "../lib/entwurfsansicht.js";\n',
      'import { festEingeplant, FEST_EINGEPLANT_TEXT } from "./anheftungen.jsx";\n'],
    ['{standHinweis(m, ym) || (frei ? "freigegeben" : "Entwurf")}</Pill>', '{frei ? "freigegeben" : "Entwurf"}</Pill>'],
  ]),
  "src/gestalt/icons.jsx": Object.freeze([
    ['  /* Designreferenz 2026-12-03 (Bereich „Heute“, Bereich „Verwaltung“, Telefon-Reiter „Heute“) */\n'
      + '  haus: <>{P("M3.8 10.6 12 3.8l8.2 6.8V19a1.5 1.5 0 0 1-1.5 1.5H5.3A1.5 1.5 0 0 1 3.8 19z")}{P("M9.6 20.5v-5.6h4.8v5.6")}</>,\n'
      + '  regler: <>{P("M4 7h9M17 7h3M4 17h3M11 17h9")}<circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,\n', ""],
  ]),
});

/** Rahmen-Auftrag (W8-Bewertung der Referenzansichten, W3): Rückgängig und Ansicht verlassen die Kopfleiste und stehen im
 *  Konto-Menü (Referenz: rechts nur Suche, Glocke, Konto); das Ansicht-Feld öffnet am Konto-Knopf. Netto −10 Zeilen und
 *  −3 Inline-Stile in gestalt/rahmen.jsx (die zwei Hüllen „kopf-werkzeuge“ mit display:contents und die Hülle des
 *  Ansicht-Knopfs). Die Stellen sind zu lang für eine Zeile hier; sie stehen wörtlich (neu → alt, ganze Zeilen mit
 *  Kontext) in fixtures/rahmen-konto-nachtrag.json und werden VOR den Stellen oben zurückgenommen. */
const KONTO_NACHTRAG = JSON.parse(readFileSync(new URL("./fixtures/rahmen-konto-nachtrag.json", import.meta.url), "utf8"));

/** Auftrag des Koordinators (2026-12-03, Referenz 37 Betrieb und 34 Planstand), W3: Betrieb beginnt mit der Betriebskarte
 *  und dem Tarifwerk (komponenten/betrieb-ueberblick.jsx) statt des Abschnitts „Vertrag und Standorte“; Planstand mit
 *  Titel ohne Monat und dem Monatsknopf rechts (komponenten/monatsknopf.jsx). In App.jsx nur zwei Importe, Untertitel und
 *  (Letzte Stelle, W3 nach W1-Livelauf: Rundgang im Telefonzweig, angehängt an die Zeile {konfliktBlock}, Zeilenzahl gleich.)
 *  (E-11, Betreiber 2026-12-03, W3: die ersten zwei Stellen — Import von uebergabenGeaendert und in upd das Ende des Verlaufs für
 *  „Rückgängig“ nach Abschluss oder Ergänzung einer Übergabe; je eine Zeile ersetzt, Zeilenzahl gleich, kein Stil.)
 *  Einhängestellen — Zeilenzahl gleich (+2 Importe, −1 Tarifwerk-Zeile, −1 Leerzeile), kein Inline-Stil, keine Farbe,
 *  kein Radius. Die Stellen (neu → alt, ganze Zeilen mit Kontext) stehen wörtlich in fixtures/betrieb-app-nachtrag.json.
 *  P18-10 (Koordinator 2026-12-03, W3): Import, entwurfKontext und das Einhängen der EntwurfAnsicht im Monatsplan — drei
 *  Paare am Ende; dunkel ohne ENTWURFSMODELL_AN (Darstellung byte-gleich, pruefungen/w3-abgleich.test.js P18-10).
 *  P18-10c (Koordinator 2026-12-03, W23): Betrieb und Monat an die Offlineleiste (Telefonschale und Rechner) — zwei Paare
 *  am Ende, je eine Zeile ersetzt, Zeilenzahl gleich, kein Stil; dunkel ohne ENTWURFSMODELL_AN (Darstellung gleich,
 *  pruefungen/entwuerfe-p18-10c-beschaeftigte.test.js). */
const BETRIEB_APP_NACHTRAG = JSON.parse(readFileSync(new URL("./fixtures/betrieb-app-nachtrag.json", import.meta.url), "utf8"));

/** Eigensperre 12.12.: zwei Zeilen nach den Einladungen (kein Stil, keine Form-/Farbliterale). */
const EIGENSPERRE_EINHAENGUNG = `              && <Einladungen sitz={sitz} />}
            {aktiveView === "personal" && sitz.person && sitz.person.rolle === "leitung" && !(SP.zugangsdaten() || {}).demo
              && <EigenenZugangSperren onAbmelden={akt.abmelden} />}
`;

/** Zugangsliste (Betreiberentscheidung 12.12.2026 19:00 Nr. 6): Import neben den Einladungen und drei Zeilen nach der
 *  Eigensperre (kein Stil, keine Form-/Farbliterale); Inhalt: pruefungen/einladungen-oberflaeche.test.js. */
const ZUGANGSLISTE_EINHAENGUNG = `              && <EigenenZugangSperren onAbmelden={akt.abmelden} />}
            {/* Entscheidung 12.12.2026 19:00 Nr. 6: Zugangsliste — dieselbe Sicht wie Einladungen; der Server prüft erneut. */}
            {aktiveView === "personal" && darf(sitz, "roles.assign") && !(SP.zugangsdaten() || {}).demo
              && <Zugangsliste />}
`;
const ZUGANGSLISTE_IMPORT = ['import { Einladungen, Zugangsliste } from "./ansichten/einladungen.jsx";',
  'import { Einladungen } from "./ansichten/einladungen.jsx";'];

/** Telefon „Mehr → Hilfe“ (18.12.2026, Commit 480539d7b): aufRechner übernimmt optional eine Zielansicht (wie „hilfe“).
 *  Zeilengleich, kein Stil, keine Form-/Farbliterale; Inhalt: pruefungen/hilfe-telefon.test.js. */
const HILFE_TELEFON_APP = [
  '          aufRechner={(ziel) => { setRechnerAnsicht(true); if (typeof ziel === "string") setView(ziel); }} />',
  '          aufRechner={() => setRechnerAnsicht(true)} />',
];

/** Nimmt die Rahmenstellen einer Datei zurück; jede Stelle muss genau einmal vorkommen. */
export function ohneRahmenNachtrag(datei, text) {
  let t = text;
  if (datei === "src/gestalt/rahmen.jsx") {
    for (const [neu, alt] of KONTO_NACHTRAG) {
      if (t.split(neu).length !== 2) throw new Error(`Konto-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
      t = t.replace(neu, () => alt);
    }
  }
  if (datei === "src/App.jsx") {
    if (t.split(ZUGANGSLISTE_EINHAENGUNG).length !== 2) throw new Error("Zugangsliste-Einhängung in App.jsx nicht genau einmal");
    t = t.replace(ZUGANGSLISTE_EINHAENGUNG, () => "              && <EigenenZugangSperren onAbmelden={akt.abmelden} />}\n");
    if (t.split(ZUGANGSLISTE_IMPORT[0]).length !== 2) throw new Error("Zugangsliste-Import in App.jsx nicht genau einmal");
    t = t.replace(ZUGANGSLISTE_IMPORT[0], () => ZUGANGSLISTE_IMPORT[1]);
    if (t.split(EIGENSPERRE_EINHAENGUNG).length !== 2) throw new Error("Eigensperre-Einhängung in App.jsx nicht genau einmal");
    t = t.replace(EIGENSPERRE_EINHAENGUNG, () => "              && <Einladungen sitz={sitz} />}\n");
    if (t.split(HILFE_TELEFON_APP[0]).length !== 2) throw new Error("Hilfe-Telefon-aufRechner in App.jsx nicht genau einmal");
    t = t.replace(HILFE_TELEFON_APP[0], () => HILFE_TELEFON_APP[1]);
    for (const [neu, alt] of BETRIEB_APP_NACHTRAG) {
      if (t.split(neu).length !== 2) throw new Error(`Betrieb-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
      t = t.replace(neu, () => alt);
    }
    for (const z of RAHMEN_APP_ZEILEN) {
      if (t.split(z + "\n").length !== 2) throw new Error("Rahmen-Zeile in App.jsx nicht genau einmal: " + z);
      t = t.replace(z + "\n", () => "");
    }
  }
  for (const [neu, alt] of RAHMEN_NACHTRAG[datei] || []) {
    if (t.split(neu).length !== 2) throw new Error(`Rahmen-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    t = t.replace(neu, () => alt);
  }
  return t;
}

/** W3 IME-sicheres Enter (Koordinator 2026-12-03, Guide ime-safe-enter-submit) im Einstieg: das Codefeld der Anmeldung
 *  (src/main.jsx) und das Feld des zweiten Faktors (src/betreiber-2fa.jsx) prüfen vor dem Senden, ob Enter eine
 *  IME-Komposition bestätigt. Nur diese Bedingung, kein Stil, kein neues Attribut. v4-3b-einstieg.test.js nimmt sie vor
 *  Rückrechnung und Attributprüfung zurück — je Datei genau so oft wie hier eingetragen, sonst Fehler; die Prüfsummen der
 *  Neubasis bleiben unverändert. Inhalt: pruefungen/w3-abgleich.test.js („übrige Stellen“). */
const IME_PRUEFUNG = " && !e.nativeEvent.isComposing && e.keyCode !== 229";
export const IME_NACHTRAG = Object.freeze({ "src/main.jsx": 1, "src/betreiber-2fa.jsx": 1 });
export function ohneImeNachtrag(datei, text) {
  const n = IME_NACHTRAG[datei];
  if (!n) return text;
  const teile = text.split(IME_PRUEFUNG);
  if (teile.length !== n + 1) throw new Error(`IME-Nachtrag in ${datei}: ${teile.length - 1} statt ${n}`);
  return teile.join("");
}
