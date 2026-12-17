/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Vorwarnung vor „Ich übernehme“ in der Tauschbörse (17.12.2026).
   src/ansichten/mobil.jsx, Anliegen, Karte eines offenen Gesuchs: Vor der Meldung zeigt der Baustein TauschVorwarnung
   (src/ansichten/tauschboerse.jsx, Rechnung src/lib/tausch-konflikte.js) die Regelbefunde beider Seiten (Ruhezeit, Arbeitszeit,
   Qualifikation, Besetzung) — nur als Hinweis, gesperrt wird nichts. Zwei Stellen in mobil.jsx (Import und Einbindung); kein
   Radius, keine Farbe, kein Übergang. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler)
   und prüft danach weiter byte-gleich zur Basis. Prüfung der Wirkung: pruefungen/tausch-vorwarnung-telefon.test.js.
   ========================================================================== */
export const TAUSCH_UEBERNAHME_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_TAUSCH_UEBERNAHME = Object.freeze([
  ["import { TauschVorwarnung } from \"./tauschboerse.jsx\";\n", ""],
  ["              {!gemeldet && !gleich && a.personId !== ich.id && <TauschVorwarnung m={m} ich={ich} oben={9}\n                a={{ typ: \"tausch\", personId: a.personId, partnerId: ich.id, von: a.von }} />}\n", ""],
]);

export function ohneTauschUebernahme(datei, text) {
  if (datei !== TAUSCH_UEBERNAHME_DATEI) return text;
  return NACHTRAG_TAUSCH_UEBERNAHME.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Tausch-Übernahme-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
