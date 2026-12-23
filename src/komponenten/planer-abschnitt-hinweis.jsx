/* ==========================================================================
   ABSCHNITTSWEISE PLANUNG (PR #809) — Hinweis und Fortsetzungsknopf für Teilvorschläge

   Eine Übernahme nimmt höchstens 2.000 Einteilungen an. Braucht der Monat mehr, liefert der Server einen
   Teilvorschlag (`teilvorschlag: true`, `abschnitt`): er steht unübersehbar als „Teilvorschlag – nicht vollständig“
   mit Einteilungen und noch nicht geplanten Einheiten über der Liste. Erst nach der ausdrücklich bestätigten
   Übernahme erscheint „Nächsten Abschnitt planen“ (ein neuer Vorschlag auf dem übernommenen Stand, wieder einzeln
   prüfen und bestätigen; nie automatisch). Jeder Abschnitt ist eine eigene Übernahme mit eigenem Rücknahme-Datensatz.
   Ausgelagert aus src/ansichten/planer-vorschlag.jsx (Zeilen-Pin 419 unverändert).
   ========================================================================== */
import { Btn } from "../ui/bausteine.jsx";
import { abschnittAnzeige, ABSCHNITT_TEXTE } from "../lib/planer-oberflaeche.js";

/** Aus den Antwortdaten (`daten`): null bei vollständigem Vorschlag (fehlendes `teilvorschlag` heißt `false`). */
export const abschnittAusAntwort = (d) => abschnittAnzeige(d);

/** Ansagetext für einen angezeigten Teilvorschlag (sonst leer). */
export const abschnittVorschlagText = (a) => (a ? `${ABSCHNITT_TEXTE.titel}. ${a.text} ` : "");

/** Ansagetext nach der bestätigten Übernahme eines Teilvorschlags (sonst leer). */
export const abschnittFortsetzungText = (ergebnis) => (ergebnis && ergebnis.fortsetzung ? ` ${ABSCHNITT_TEXTE.naechsterHinweis}` : "");

/** Warnhinweis über der Vorschlagsliste bei einem Teilvorschlag. */
export function PlanerAbschnittHinweis({ abschnitt }) {
  if (!abschnitt) return null;
  return (
    <div className="hinweisfeld warn" role="note" data-testid="planer-teilvorschlag">
      <div>
        <p><strong>{ABSCHNITT_TEXTE.titel}</strong></p>
        <p>{abschnitt.text}</p>
        <p>{ABSCHNITT_TEXTE.rueckgaengig}</p>
      </div>
    </div>
  );
}

/** Angebot „Nächsten Abschnitt planen“ nach der bestätigten Übernahme eines Teilvorschlags (nie automatisch). */
export function PlanerAbschnittFortsetzung({ ergebnis, disabled, onNaechster }) {
  if (!ergebnis || !ergebnis.fortsetzung) return null;
  return (
    <div data-testid="planer-naechster-abschnitt">
      <p className="hinweisfeld warn" role="note">{ABSCHNITT_TEXTE.naechsterHinweis}</p>
      <Btn kind="primary" disabled={disabled} onClick={onNaechster}>{ABSCHNITT_TEXTE.naechster}</Btn>
    </div>
  );
}
