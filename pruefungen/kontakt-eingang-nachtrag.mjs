/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): Eingang des Kontaktformulars in der
   Betreiberansicht „Rückmeldungen“ (18.12.2026, Paket B2). Die Karte liegt in src/komponenten/kontakt-eingang.jsx; in
   src/ansichten/rueckmeldungen.jsx stehen nur Import und Einbindung, ZEILENGLEICH (angehängt an vorhandene Zeilen, +0 Zeilen),
   kein Inline-Stil, keine Farbe, kein Radius in der Datei. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je
   genau einmal, sonst Fehler) und prüft danach weiter byte-gleich zur Basis. Verhalten: pruefungen/kontakt-eingang.test.js.
   ========================================================================== */
export const NACHTRAG_KONTAKT_EINGANG = Object.freeze({
  "src/ansichten/rueckmeldungen.jsx": Object.freeze([
    [' import { KontaktEingang } from "../komponenten/kontakt-eingang.jsx";', ""],
    [" {d && <KontaktEingang kontakt={d.kontakt} senden={senden} neu={neu} />}", ""],
  ]),
});

/** Nimmt die Einbindung des Eingangs zurück; andere Dateien bleiben unberührt. */
export function ohneKontaktEingang(datei, text) {
  const liste = NACHTRAG_KONTAKT_EINGANG[datei];
  if (!liste) return text;
  return liste.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Kontakt-Eingang-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 40)}`);
    return t.replace(neu, () => alt);
  }, text);
}
