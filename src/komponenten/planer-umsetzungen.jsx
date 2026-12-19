/* ==========================================================================
   UMSETZUNGEN IM BESTEHENDEN PLAN — Abschnitt der Fläche „Plan verbessern“ (Betreiberentscheidung, Planer Nr. 2)

   Nur Vorschlag: Die Liste nennt je Umsetzung Wer, Wann, Von → Nach, die Begründung und die Wirkung auf die fehlende Besetzung. Die
   Planung übernimmt einzeln oder verwirft. Gerechnet wird erst nach „Umsetzungen suchen“, auf dem Stand der Planung (im
   Entwurfsmodell veröffentlicht ⊕ Entwurf), und neu mit jedem geänderten Stand. Rechnung: server/lib/engine/planer-umsetzen.mjs;
   Anzeigeform: src/lib/planer-umsetzen.js.
   - Übernehmen ist KEIN eigener Schreibweg: Es ruft die gewöhnliche Planänderung der Zelle (akt.setzeAbweichung, src/app/aktionen/plan.js)
     — Entwurf im Freigabemodell, Regelprüfung des Servers, Änderungsprotokoll und Mitteilung wie bei einer Änderung von Hand. Ob die
     Änderung gespeichert ist, meldet dieser Weg selbst; die Fläche sagt nur, dass sie übergeben wurde.
   - Verwerfen merkt nur diese Fläche (bis zum Monatswechsel oder zur nächsten Suche); am Plan ändert es nichts.
   - Je Einheit: Mit Bedarf je Einheit nennt jede Zeile die Einheit; die Liste „Wirkung je Einheit“ zeigt das Konto je Einheit (nur Zahlen).
   Der Abschnitt hängt in der Fläche „Plan verbessern“ (src/komponenten/planer-verbessern.jsx): dieselben Rollen (Leitung, Planung,
   nie Demo), derselbe Sperrgrund wie das Begutachten. Keine Inline-Stile, keine Farbwerte.
   ========================================================================== */
import { useState, useMemo, useEffect, useRef } from "react";
import { Btn, Feldfehler } from "../ui/bausteine.jsx";
import { UMSETZEN_TEXTE, umsetzungenSuchen, umsetzungAnzeige } from "../lib/planer-umsetzen.js";

/**
 * Reine Ansicht. `modell`: null (noch nicht gesucht) oder die Anzeigeform (umsetzungAnzeige); `gesperrtGrund`: Text, warum der Planer
 * in diesem Betrieb nicht nutzbar ist (dann keine Suche); `status`: null oder { ok, text }.
 */
export function PlanerUmsetzungenAnsicht({ modell = null, gesperrtGrund = null, beschaeftigt = false, status = null,
  onSuchen = () => {}, onUebernehmen = () => {}, onVerwerfen = () => {} }) {
  const U = UMSETZEN_TEXTE;
  return (
    <section aria-label={U.titel} data-testid="planer-umsetzungen">
      <h3>{U.titel}</h3>
      <p>{U.hinweis}</p>
      <Btn size="sm" kind="quiet" disabled={!!gesperrtGrund || beschaeftigt} onClick={onSuchen}>{modell ? U.neu : U.suchen}</Btn>
      {modell && <>
        {modell.summe && <p role="status"><strong>{modell.summe}</strong></p>}
        {modell.text && <p role={modell.summe ? undefined : "status"}>{modell.text}</p>}
        {modell.hinweise.map((h) => <p key={h}>{h}</p>)}
        {Array.isArray(modell.konten) && modell.konten.length > 0 && <ul aria-label={U.konten}>{modell.konten.map((k) => <li key={k.schluessel}>{k.text}</li>)}</ul>}
        {modell.zeilen.length > 0 && <>
          <p>{U.uebernahmeHinweis}</p>
          <ul aria-label={U.liste}>
            {modell.zeilen.map((z) => <li key={z.schluessel}>
              <strong>{z.titel}</strong>
              <p>{z.grund}</p>
              <p>{z.wirkung}</p>
              {z.hinweise.map((h) => <p key={h}>{h}</p>)}
              <Btn size="sm" kind="primary" disabled={beschaeftigt} aria-label={`${U.uebernehmen}: ${z.titel}`} onClick={() => onUebernehmen(z)}>{U.uebernehmen}</Btn>{" "}
              <Btn size="sm" kind="quiet" disabled={beschaeftigt} aria-label={`${U.verwerfen}: ${z.titel}`} onClick={() => onVerwerfen(z)}>{U.verwerfen}</Btn>
            </li>)}
          </ul></>}
      </>}
      {status && (status.ok ? <p role="status">{status.text}</p> : <Feldfehler text={status.text} />)}
    </section>
  );
}

/**
 * Der Abschnitt mit Zustand. `akt`: die Aktionen der Anwendung (gebraucht: setzeAbweichung).
 * @param {{ m: any, ym: string, akt: any, gesperrtGrund?: string | null }} p
 */
export function PlanerUmsetzungen({ m, ym, akt, gesperrtGrund = null }) {
  const [an, setAn] = useState(false);              // erst nach „suchen“ wird gerechnet
  const [verworfen, setVerworfen] = useState([]);   // Merkliste dieser Fläche (Schlüssel)
  const [status, setStatus] = useState(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const sperre = useRef(false);                     // Mehrfachklick: steht vor dem ersten await
  const ymRef = useRef(ym);
  ymRef.current = ym;
  useEffect(() => { setAn(false); setVerworfen([]); setStatus(null); }, [ym]);   // eine Liste gilt für genau einen Monat
  const modell = useMemo(() => (an && !gesperrtGrund ? umsetzungAnzeige(m, umsetzungenSuchen(m, ym), verworfen) : null), [an, gesperrtGrund, m, ym, verworfen]);
  const uebernehmen = async (zeile) => {
    if (sperre.current) return;
    if (!akt || typeof akt.setzeAbweichung !== "function") { setStatus({ ok: false, text: UMSETZEN_TEXTE.nichtMoeglich }); return; }
    sperre.current = true; setBeschaeftigt(true); setStatus(null);
    const monat = ym;
    try {
      await akt.setzeAbweichung(zeile.personId, zeile.datum, zeile.nachDienstId);
      if (ymRef.current === monat) setStatus({ ok: true, text: `${UMSETZEN_TEXTE.uebernommen}: ${zeile.titel}.` });
    } catch { if (ymRef.current === monat) setStatus({ ok: false, text: UMSETZEN_TEXTE.ungueltig }); }
    finally { sperre.current = false; setBeschaeftigt(false); }
  };
  return <PlanerUmsetzungenAnsicht modell={modell} gesperrtGrund={gesperrtGrund} beschaeftigt={beschaeftigt} status={status}
    onSuchen={() => { setAn(true); setVerworfen([]); setStatus(null); }} onUebernehmen={uebernehmen}
    onVerwerfen={(zeile) => setVerworfen((l) => (l.includes(zeile.schluessel) ? l : [...l, zeile.schluessel]))} />;
}
