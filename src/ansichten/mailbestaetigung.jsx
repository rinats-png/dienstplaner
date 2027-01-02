/* ==========================================================================
   E-9: Bestätigung der eigenen E-Mail-Adresse

   Zeigt nur etwas, wenn der Server den Weg anbietet (CENTRIC_MAILBESTAETIGUNG
   „angebot“ oder „pflicht“). Der Code kommt per Mail an die gespeicherte
   Adresse und wird hier eingegeben — angemeldet, als dieselbe Person.
   ========================================================================== */
import { useState, useEffect, useRef } from "react";
import * as SP from "../speicher.js";
import { C } from "../farben.js";
import { Btn, Inp } from "../ui/bausteine.jsx";

export function MailBestaetigung({ email }) {
  const [stand, setStand] = useState(/** @type {any} */ (null));
  const [code, setCode] = useState("");
  const [meldung, setMeldung] = useState("");
  const [istFehler, setIstFehler] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const laeuftRef = useRef(false);
  const prevEmailRef = useRef(email);

  /* Neu lesen, wenn sich die Adresse ändert (eine neue Adresse ist unbestätigt).
     Nach einem Macrotask auf den Abschluss eines ausstehenden oder laufenden Autosaves
     warten, damit App-Effekte (SP.schreib mit WARTE = 1200 ms) zuerst laufen und der
     abgefragte Serverstand zur angezeigten Adresse passt. */
  useEffect(() => {
    let aktiv = true;
    const geaendert = prevEmailRef.current !== email;
    prevEmailRef.current = email;
    if (geaendert) {
      setStand((s) => (s ? { ...s, adresse: false, bestaetigt: false, ausstehend: false } : null));
      setCode("");
      setMeldung("");
      setIstFehler(false);
    }
    const t = setTimeout(() => {
      Promise.resolve(SP.speicherFertig())
        .then(() => {
          if (!aktiv) return undefined;
          if (geaendert && (SP.ausstehend() || SP.schreibenAusstehend())) return undefined;
          return SP.mailBestaetigungStand();
        })
        .then((s) => { if (aktiv && s !== undefined) setStand(s); })
        .catch(() => { /* Netzwerk-/Lesefehler ignorieren; keine unbehandelte Ablehnung. */ });
    }, 0);
    return () => { aktiv = false; clearTimeout(t); };
  }, [email]);

  if (!stand) return null;
  /* Review-Auflage M3: Leitung und Planung sehen die Quote des Betriebs (nur Zähler). */
  const quote = stand.quote && stand.quote.mitAdresse > 0 ? (
    <div style={{ fontSize: 13, color: C.dim, marginTop: 8 }} role="status">
      Im Betrieb: {stand.quote.unbestaetigt} von {stand.quote.mitAdresse} hinterlegten E-Mail-Adressen noch nicht bestätigt.
    </div>) : null;
  if (!stand.adresse) return quote;
  if (stand.bestaetigt)
    return <><div style={{ fontSize: 13.5, color: C.dim, marginTop: 10 }} role="status">Adresse bestätigt.</div>{quote}</>;

  const anfordern = async () => {
    if (laeuftRef.current) return;
    laeuftRef.current = true;
    setLaeuft(true);
    try {
      const r = await SP.mailBestaetigungAnfordern();
      setIstFehler(!r.ok);
      setMeldung(r.ok ? "Code verschickt. Er gilt 30 Minuten." : r.text || "Die Bestätigung konnte nicht angefordert werden.");
      if (r.ok) setStand((s) => (s ? { ...s, ausstehend: true } : s));
    } catch {
      setIstFehler(true);
      setMeldung("Die Verbindung ist unterbrochen. Bitte später erneut versuchen.");
    } finally {
      laeuftRef.current = false;
      setLaeuft(false);
    }
  };
  const einloesen = async () => {
    if (laeuftRef.current || !code.trim()) return;
    laeuftRef.current = true;
    setLaeuft(true);
    try {
      const r = await SP.mailBestaetigen(code);
      if (r.ok) { setCode(""); setIstFehler(false); setMeldung(""); setStand((s) => (s ? { ...s, bestaetigt: true, ausstehend: false, ...(s.quote && s.quote.unbestaetigt > 0 ? { quote: { ...s.quote, unbestaetigt: s.quote.unbestaetigt - 1 } } : {}) } : s)); }
      else { setIstFehler(true); setMeldung(r.text || "Der Code konnte nicht bestätigt werden."); }
    } catch {
      setIstFehler(true);
      setMeldung("Die Verbindung ist unterbrochen. Bitte später erneut versuchen.");
    } finally {
      laeuftRef.current = false;
      setLaeuft(false);
    }
  };

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5, marginBottom: 10 }}>
        {stand.modus === "pflicht"
          ? "Noch nicht bestätigt. Bis zur Bestätigung gehen keine Benachrichtigungen per E-Mail an diese Adresse."
          : "Noch nicht bestätigt. Mit einem Code an diese Adresse bestätigst du, dass sie dir gehört."}
      </div>
      <Btn size="sm" onClick={anfordern} disabled={laeuft}>Code per E-Mail senden</Btn>
      {stand.ausstehend && (
        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
          <Inp aria-label="Bestätigungscode" value={code} placeholder="ABCD-EFGH-JKLM" autoComplete="one-time-code"
            maxLength={20} onChange={(e) => setCode(e.target.value)} style={{ flex: "1 1 160px", minWidth: 0 }} />
          <Btn size="sm" kind="primary" onClick={einloesen} disabled={laeuft || !code.trim()}>Bestätigen</Btn>
        </div>)}
      {meldung && <div role={istFehler ? "alert" : "status"} style={{ fontSize: 13, color: istFehler ? C.danger : C.dim, marginTop: 8 }}>{meldung}</div>}
      {quote}
    </div>);
}
