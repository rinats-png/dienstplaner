/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useRef } from "react";
import { heute } from "../lib/datum.js";
import { darf, krankRolle } from "../lib/berechtigung.js";
import { darfEinheit, personTag } from "../lib/fachlogik.js";
import { addDays } from "../regelwerk.js";
import { Sheet } from "../ui/leisten.jsx";
import { Field, Sel, Inp, Btn, Pill } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { Icon } from "../gestalt/icons.jsx";
import { Ersatzliste } from "../ansichten/ersatzliste.jsx";
import { anzahlWort } from "../lib/rollen.js";
import { beschaeftigungHinweis } from "../lib/veraltet.js";
import { imDienstZeitraum, einheitAm } from "../../server/lib/fachpruefung.mjs";
import { krankSchrittErlaubt, diagnoseHinweis, svZustaendig } from "../../server/lib/krankmeldung.mjs";
import { kalendertagEcht } from "../../server/lib/betriebszeit.mjs";

export function Krankmeldung({ sitz, akt, onClose, vorauswahl, von = heute(), bis = von }) {
  const m = sitz.mandant;
  const [schritt, setSchritt] = useState(vorauswahl ? 2 : 1);
  const [f, setF] = useState({ personId: String(vorauswahl ?? ""), von, bis, notiz: "" });
  const [luecken, setLuecken] = useState([]);
  const [idx, setIdx] = useState(0);
  const eigene = sitz.person && !darf(sitz, "staff.edit") && !darfEinheit(sitz, sitz.person.bereich);
  /* RB-2: Ohne Recht zur endgültigen Bestätigung (Beschäftigte, Schichtverantwortung) ist die Meldung nur
     eingegangen — keine Lücke, keine Ersatzsuche, bis Planung oder Leitung sie endgültig bestätigt. */
  const vorlaeufig = !krankSchrittErlaubt(krankRolle(sitz), "endgueltig");
  const [fehler, setFehler] = useState(null);
  const [sendet, setSendet] = useState(false);
  const sperre = useRef(false);

  // Bei Nachmeldungen zählt die Beschäftigung im gewählten Zeitraum.
  const zeitraum = kalendertagEcht(f.von) && kalendertagEcht(f.bis) && f.von <= f.bis;
  const ab = zeitraum ? f.von : heute();
  const ende = zeitraum ? f.bis : ab;
  const rolle = krankRolle(sitz);
  const kandidaten = krankSchrittErlaubt(rolle, "melden") ? m.personen.filter((p) => {
    if (p.anonym || !imDienstZeitraum(p, ab, ende)) return false;
    if (String(p.id) === String(sitz.person.id)) return true;
    return rolle !== "mitarbeiter" && (darf(sitz, "staff.edit") || darfEinheit(sitz, einheitAm(p, ab)));
  }) : [];
  const auswahl = kandidaten.find((p) => String(p.id) === f.personId);

  const melden = async () => {
    if (sperre.current) return;
    const p = auswahl;
    setFehler(null);
    if (!kalendertagEcht(f.von) || !kalendertagEcht(f.bis)) {
      setFehler("Bitte gib für Beginn und Ende jeweils ein gültiges Datum ein.");
      return;
    }
    if (f.bis < f.von) { setFehler("„Voraussichtlich bis“ liegt vor „Von“. Bitte den Zeitraum prüfen."); return; }
    if (!p) { setFehler("Bitte wähle eine Person für diesen Zeitraum aus."); return; }
    if (rolle === "subplaner" && String(p.id) !== String(sitz.person.id)
      && !svZustaendig(m, sitz.person, p.id, f.von, f.bis)) {
      setFehler("Diese Person gehört nicht im gesamten Zeitraum zu deinem Bereich.");
      return;
    }
    // Dieselbe Grenze wie krankUnmittelbar, bevor die Ersatzsuche die Tage durchläuft.
    if (!vorlaeufig && f.bis > addDays(f.von, 369)) {
      setFehler("Der Zeitraum der Krankmeldung darf höchstens 370 Tage umfassen.");
      return;
    }
    const offen = [];
    if (!vorlaeufig) for (let d = f.von; d <= f.bis; d = addDays(d, 1)) {
      const t = personTag(m, p, d);
      if (t.dienstId) offen.push({ datum: d, dienstId: t.dienstId });
    }
    sperre.current = true;
    setSendet(true);
    let ok;
    try {
      ok = await akt.krankmelden(p.id, f.von, f.bis, f.notiz);
    } catch (e) {
      setFehler((e && e.message) || "Die Krankmeldung konnte nicht gespeichert werden.");
      return;
    } finally {
      sperre.current = false;
      setSendet(false);
    }
    if (ok !== true) { setFehler("Die Krankmeldung ist nicht bestätigt. Die Meldung oben nennt den Grund."); return; }
    /* Wer nur die eigene Abwesenheit melden darf, teilt keinen Ersatz ein —
       das ist Sache der Planung, und der Server nähme es ohnehin nicht an. */
    setLuecken(offen); setIdx(0); setSchritt(offen.length && !eigene ? 3 : 4);
  };

  return (
    <Sheet open onClose={onClose} titel="Krankmeldung" width={720} erledigt={schritt > 2} schliessLabel={null}>
      {schritt <= 2 && (
        <div style={{ display: "grid", gap: 15 }}>
          <Field label="Person">
            <Sel value={auswahl ? f.personId : ""} onChange={(e) => { setFehler(null); setF({ ...f, personId: e.target.value }); }}>
              <option value="">— wählen —</option>
              {kandidaten.map((p) => <option key={p.id} value={p.id}>{p.nachname}, {p.vorname}</option>)}</Sel></Field>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", gap: 13 }}>
            <Field label="Von"><Inp type="date" value={f.von} aria-describedby={fehler ? "krank-fehler" : undefined} onChange={(e) => { setFehler(null); setF({ ...f, von: e.target.value }); }} /></Field>
            <Field label="Voraussichtlich bis"><Inp type="date" value={f.bis} aria-invalid={fehler ? "true" : undefined} aria-describedby={fehler ? "krank-fehler" : undefined} onChange={(e) => { setFehler(null); setF({ ...f, bis: e.target.value }); }} /></Field>
          </div>
          {(() => { const h = beschaeftigungHinweis(auswahl, f.von, f.bis);
            return h && <div role="status" style={{ fontSize: 13, color: C.warn, lineHeight: 1.5 }}>Hinweis: {h}</div>; })()}
          <Field label="Anmerkung" hint={diagnoseHinweis(f.notiz) || "Kein Grund, keine Diagnose — nur was für die Planung nötig ist."}>
            <Inp value={f.notiz} onChange={(e) => setF({ ...f, notiz: e.target.value })} /></Field>
          <div style={{ fontSize: 12.5, color: C.dimmer, lineHeight: 1.5 }}>
            {vorlaeufig
              ? "Die Meldung geht an Planung und Leitung. Wirksam wird sie mit deren endgültiger Bestätigung; bis dahin bleibt der Plan unverändert."
              : eigene
              ? "Die Meldung wirkt sofort (als endgültige Bestätigung). Betroffene Dienste erscheinen für die Planung in der Prüfung."
              : "Die Meldung wirkt sofort (Planung und Leitung bestätigen damit endgültig). Anschließend zeigt die App jede entstandene Lücke und schlägt Ersatz vor."}
          </div>
          {fehler && <div id="krank-fehler" role="alert" style={{ fontSize: 13, color: C.danger }}>{fehler}</div>}
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Btn kind="quiet" onClick={onClose}>Abbrechen</Btn>
            <Btn kind="primary" disabled={!f.personId || sendet} onClick={melden}>Krank melden</Btn>
          </div>
        </div>)}

      {schritt === 3 && luecken[idx] && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
            <Pill tone="danger">Lücke {idx + 1} von {luecken.length}</Pill>
            <div style={{ display: "flex", gap: 8 }}>
              <Btn size="sm" kind="quiet" disabled={idx === 0} onClick={() => setIdx(idx - 1)} aria-label="Zurück"><Icon n="chevron-links" size={16} /></Btn>
              <Btn size="sm" kind="quiet" onClick={() => (idx + 1 < luecken.length ? setIdx(idx + 1) : setSchritt(4))}>
                {idx + 1 < luecken.length ? <>Überspringen <Icon n="chevron-rechts" size={14} /></> : "Fertig"}</Btn>
            </div>
          </div>
          <Ersatzliste sitz={sitz} datum={luecken[idx].datum} dienstId={luecken[idx].dienstId} akt={akt}
            onFertig={() => (idx + 1 < luecken.length ? setIdx(idx + 1) : setSchritt(4))} />
        </div>)}

      {schritt === 4 && (
        <div style={{ textAlign: "center", padding: "26px 0" }}>
          <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>{vorlaeufig ? "Krankmeldung eingegangen" : "Krankmeldung erfasst"}</div>
          <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 20, lineHeight: 1.5 }}>
            {vorlaeufig
              ? "Status: eingegangen. Endgültig bestätigen Planung oder Leitung; erst dann steht die Abwesenheit im Plan."
              : luecken.length === 0
              ? "Es waren keine Dienste betroffen."
              : `${anzahlWort(luecken.length, "Dienst")} betroffen. Verbliebene Lücken erscheinen in der Prüfung.`}
          </div>
          <Btn kind="primary" onClick={onClose}>Schließen</Btn>
        </div>)}
    </Sheet>);
}
