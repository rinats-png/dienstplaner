/* ==========================================================================
   STAMMDATEN EINER PERSON — Vorname, Nachname, Funktion, Personalnummer (Personalakte)

   Vorher ließen sich diese Angaben nach dem Anlegen nicht mehr ändern; die Personalnummer, die die Lohnausgabe braucht,
   kam nur über den Import in den Bestand. Die Prüfung vor dem Speichern steht in src/lib/stammdaten-person.js; der Server
   urteilt unabhängig davon (staff.edit, Rang einer Leitung, Eindeutigkeit der Nummer mit Verlauf früherer Nummern).
   Gespeichert wird mit einem Knopf, nicht je Tastendruck: Eine halb getippte Nummer dürfte nie in den Bestand.
   Schmale Breite (390 px): die Felder stapeln sich (auto-fit), kein Querscrollen.
   `onOffen(bool)`: meldet der Personalakte, dass etwas Ungespeichertes im Feld steht (Schutz beim Schließen).
   ========================================================================== */
import { useEffect, useState } from "react";
import { Btn, Field, Inp, Lab } from "../ui/bausteine.jsx";
import { Fehlerband } from "../gestalt/ansichten.jsx";
import { C } from "../farben.js";
import { stammdatenAenderbar, stammdatenFormular, stammdatenPruefen, FUNKTION_MAX, NAME_MAX, PERSONALNUMMER_MAX } from "../lib/stammdaten-person.js";

export function PersonStammdaten({ sitz, m, p, akt, onOffen = () => {} }) {
  const [f, setF] = useState(() => stammdatenFormular(p));
  const [fehler, setFehler] = useState(null);   // { feld, text }
  const vorher = stammdatenFormular(p);
  const offen = ["vorname", "nachname", "funktion", "personalnummer"].some((k) => f[k] !== vorher[k]);
  useEffect(() => { onOffen(offen); }, [offen]);   // eslint-disable-line react-hooks/exhaustive-deps
  /* Ändert sich der gespeicherte Stand (Speichern, Nachladen), zeigt das Formular ihn wieder an. */
  const stand = JSON.stringify(vorher);
  useEffect(() => { setF(stammdatenFormular(p)); setFehler(null); }, [stand]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!stammdatenAenderbar(sitz, p)) return null;

  const setze = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setFehler(null); };
  const ungueltig = (k) => (fehler && fehler.feld === k ? "true" : undefined);
  const speichern = () => {
    const r = stammdatenPruefen(m, p, f);
    if (!r.ok) {
      setFehler({ feld: r.feld, text: r.fehler });
      const feld = typeof document !== "undefined" ? document.getElementById(`stamm-${p.id}-${r.feld}`) : null;
      if (feld) feld.focus();
      return;
    }
    const antwort = akt.setzeStammdaten(p.id, f);
    if (antwort && antwort.fehler) setFehler({ feld: null, text: antwort.fehler });
    else setFehler(null);
  };

  return (
    <section data-stammdaten="" aria-label="Stammdaten" style={{ marginBottom: 22 }}>
      <Lab style={{ marginBottom: 11 }}>Stammdaten</Lab>
      <div className="karte" style={{ padding: 16 }}>
        <div data-entwurf="" style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))" }}>
          <Field label="Vorname"><Inp id={`stamm-${p.id}-vorname`} value={f.vorname} maxLength={NAME_MAX} autoComplete="off"
            aria-invalid={ungueltig("vorname")} onChange={setze("vorname")} /></Field>
          <Field label="Nachname"><Inp id={`stamm-${p.id}-nachname`} value={f.nachname} maxLength={NAME_MAX} autoComplete="off"
            aria-invalid={ungueltig("nachname")} onChange={setze("nachname")} /></Field>
          <Field label="Funktion" hint="Etwa Fachkraft oder Schichtleitung; darf leer bleiben.">
            <Inp id={`stamm-${p.id}-funktion`} value={f.funktion} maxLength={FUNKTION_MAX} autoComplete="off"
              aria-invalid={ungueltig("funktion")} onChange={setze("funktion")} /></Field>
          <Field label="Personalnummer"
            hint={vorher.personalnummer ? "Die Nummer der Lohnausgabe; je Betrieb einmalig. Frühere Nummern bleiben beim Server vermerkt."
              : "Fehlt noch: Die Lohnausgabe führt die Person sonst nur mit ihrer Kennung. Je Betrieb einmalig."}>
            <Inp id={`stamm-${p.id}-personalnummer`} value={f.personalnummer} maxLength={PERSONALNUMMER_MAX} autoComplete="off"
              aria-invalid={ungueltig("personalnummer")} onChange={setze("personalnummer")} /></Field>
        </div>
        {fehler && <Fehlerband style={{ marginTop: 12 }}>{fehler.text}</Fehlerband>}
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 14 }}>
          <Btn kind="primary" size="sm" disabled={!offen} onClick={speichern}>Stammdaten speichern</Btn>
          {offen && <Btn kind="quiet" size="sm" onClick={() => { setF(stammdatenFormular(p)); setFehler(null); }}>Verwerfen</Btn>}
          <span style={{ fontSize: 12.5, color: C.dim, flex: 1, minWidth: 180 }}>
            Die E-Mail-Adresse ändert die Person selbst unter Einstellungen.</span>
        </div>
      </div>
    </section>);
}
