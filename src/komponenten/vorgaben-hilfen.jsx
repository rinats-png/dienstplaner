/* ==========================================================================
   F16/F17 im Abschnitt „Interne Vorgaben“ — regelbasiert, mit expliziter
   Server-Prüfung über POST /api/regel-uebersetzen und POST /api/regel-konflikte
   (fail-closed bei geschlossenem Tor).

   Sichtbar nur, wenn die Funktion in der Intelligence-Steuerung des Betriebs
   eingeschaltet ist (Vorgabe AUS): F16 für die Leitung (entspricht der
   bearbeitbaren Vorgaben-Ansicht), F17 für Leitung und Planung. Ein Vorschlag
   ändert nichts, erst „In das Formular übernehmen“ und dann „Speichern“
   (Recht prüft der Server).
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import { C } from "../farben.js";
import { Btn, Field, Inp } from "../ui/bausteine.jsx";
import { kiBetriebsEntscheidung } from "../../server/lib/ki-steuerung.mjs";
import { satzUebersetzen, SATZ_MAX } from "../../server/lib/regel-satz.mjs";
import { vorgabenKonflikte } from "../../server/lib/vorgaben-konflikte.mjs";
import { regelUebersetzenLaden, regelKonflikteLaden, zugangsdaten } from "../speicher.js";
import { FEHLER_GRUENDE_TEXTE, istZeitfehler, strukturiertenFehlerText } from "../ansichten/intelligence/fehler-meldungen.js";

const an = (m, funktion) => kiBetriebsEntscheidung(m && m.einstellungen, funktion) === "OK";
const KASTEN = { borderRadius: "var(--r)", padding: 16, display: "grid", gap: 8 };
const istDemoVorgaben = () => {
  try { return typeof zugangsdaten === "function" && zugangsdaten()?.demo === true; } catch { return false; }
};

export const REGEL_SERVER_TEXTE = Object.freeze({
  pruefenF16: "Über Server prüfen",
  pruefenF17: "Konflikte vom Server prüfen",
  laeuft: "Server-Prüfung läuft …",
  demo: "Im Demo-Modus ist die Server-Prüfung nicht verfügbar.",
  aus: "Die Server-Prüfung ist derzeit nicht freigeschaltet.",
  verboten: "Diese Server-Prüfung ist für diese Rolle oder diesen Tarif nicht freigeschaltet.",
  kontingent: FEHLER_GRUENDE_TEXTE.kontingent,
  voruebergehend: "Die Server-Prüfung ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.",
  zuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.",
  fehler: "Die Server-Prüfung konnte nicht ausgeführt werden. Bitte später noch einmal versuchen.",
  okF17Leer: "Server-Prüfung bestätigt: Keine Widersprüche gefunden.",
  okF17Anzahl: (n) => `Server-Prüfung bestätigt: ${n} ${n === 1 ? "Widerspruch" : "Widersprüche"} gefunden.`,
  transparenz: "Entwurf · nicht veröffentlicht · rechtlich nicht geprüft.",
});

const hatGueltigenEntwurf = (d) => Boolean(
  d && d.zusammenfassung && d.zusammenfassung.verfuegbar === true
  && typeof d.zusammenfassung.text === "string" && d.zusammenfassung.text.trim()
  && d.zusammenfassung.kennzeichnung && d.zusammenfassung.kennzeichnung.kiGestuetzt === true
  && d.zusammenfassung.kennzeichnung.entwurf === true
  && d.zusammenfassung.kennzeichnung.veroeffentlicht === false,
);

/** Ruft POST /api/regel-uebersetzen fail-closed auf; liefert niemals erfundene Erfolge. */
export async function regelUebersetzenVomServer(satz, id, laden = regelUebersetzenLaden) {
  if (istDemoVorgaben()) return { ergebnis: null, meldung: REGEL_SERVER_TEXTE.demo };
  try {
    const anfrage = typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,29}$/.test(id) ? { satz, id } : { satz };
    const r = await laden(anfrage);
    if (r && r.status === 200 && r.daten && r.daten.ok === true && typeof r.daten.status === "string") {
      const d = r.daten;
      const gueltig = d.status === "abgelehnt"
        || (d.status === "rueckfrage" && Array.isArray(d.fragen))
        || (d.status === "vorschlag" && !!d.vorgabe && typeof d.vorgabe === "object" && !Array.isArray(d.vorgabe) && !!d.test && typeof d.test === "object" && !Array.isArray(d.test));
      return gueltig ? { ergebnis: d, meldung: "" } : { ergebnis: null, meldung: REGEL_SERVER_TEXTE.fehler };
    }
    const strukt = r ? strukturiertenFehlerText(r, r.status, {
      aus: REGEL_SERVER_TEXTE.aus,
      verboten: REGEL_SERVER_TEXTE.verboten,
      kontingent: REGEL_SERVER_TEXTE.kontingent,
      zuViele: REGEL_SERVER_TEXTE.zuViele,
    }) : null;
    if (strukt) return { ergebnis: null, meldung: strukt };
    if (r && (r.status === 503 || r.status === 504)) return { ergebnis: null, meldung: REGEL_SERVER_TEXTE.voruebergehend };
    return { ergebnis: null, meldung: REGEL_SERVER_TEXTE.fehler };
  } catch (err) {
    if (istZeitfehler(err)) return { ergebnis: null, meldung: REGEL_SERVER_TEXTE.voruebergehend };
    return { ergebnis: null, meldung: REGEL_SERVER_TEXTE.fehler };
  }
}

/** Ruft POST /api/regel-konflikte fail-closed auf; liefert niemals erfundene Erfolge. */
export async function regelKonflikteVomServer(laden = regelKonflikteLaden) {
  if (istDemoVorgaben()) return { ergebnis: null, meldung: REGEL_SERVER_TEXTE.demo };
  try {
    const r = await laden();
    if (r && r.status === 200 && r.daten && r.daten.ok === true && Array.isArray(r.daten.konflikte)) {
      const n = r.daten.konflikte.length;
      return {
        ergebnis: r.daten,
        meldung: n === 0 ? REGEL_SERVER_TEXTE.okF17Leer : REGEL_SERVER_TEXTE.okF17Anzahl(n),
      };
    }
    const strukt = r ? strukturiertenFehlerText(r, r.status, {
      aus: REGEL_SERVER_TEXTE.aus,
      verboten: REGEL_SERVER_TEXTE.verboten,
      kontingent: REGEL_SERVER_TEXTE.kontingent,
      zuViele: REGEL_SERVER_TEXTE.zuViele,
    }) : null;
    if (strukt) return { ergebnis: null, meldung: strukt };
    if (r && (r.status === 503 || r.status === 504)) return { ergebnis: null, meldung: REGEL_SERVER_TEXTE.voruebergehend };
    return { ergebnis: null, meldung: REGEL_SERVER_TEXTE.fehler };
  } catch (err) {
    if (istZeitfehler(err)) return { ergebnis: null, meldung: REGEL_SERVER_TEXTE.voruebergehend };
    return { ergebnis: null, meldung: REGEL_SERVER_TEXTE.fehler };
  }
}

function ServerEntwurf({ daten }) {
  if (!hatGueltigenEntwurf(daten)) return null;
  return (
    <div style={{ fontSize: 13, lineHeight: 1.5, borderTop: "1px solid var(--v4-line-soft)", paddingTop: 8 }}>
      <div>{daten.zusammenfassung.text}</div>
      <div style={{ fontSize: 12, color: C.dim }}>{REGEL_SERVER_TEXTE.transparenz}</div>
    </div>
  );
}

/** @param {{ sitz: any, neueId: () => string, onUebernehmen: (v: any) => void, start?: string, laden?: Function }} p start nur für Prüfungen */
export function RegelSatz({ sitz, neueId, onUebernehmen, start = "", laden = regelUebersetzenLaden }) {
  const m = sitz && sitz.mandant;
  const [satz, setSatz] = useState(start);
  const [r, setR] = useState(() => (start ? satzUebersetzen(start, m, neueId()) : null));
  const [srv, setSrv] = useState({ busy: false, ergebnis: null, meldung: "" });
  const aktivRef = useRef(true);
  const seqRef = useRef(0);
  useEffect(() => {
    aktivRef.current = true;
    return () => { aktivRef.current = false; seqRef.current += 1; };
  }, []);
  if (!sitz || !sitz.person || sitz.person.rolle !== "leitung" || !an(m, "F16")) return null;
  const pruefen = () => { seqRef.current += 1; setSrv({ busy: false, ergebnis: null, meldung: "" }); setR(satzUebersetzen(satz, m, neueId())); };
  const serverPruefen = async () => {
    if (sitz.demo === true) { setSrv({ busy: false, ergebnis: null, meldung: REGEL_SERVER_TEXTE.demo }); return; }
    if (sitz.support === true) { setSrv({ busy: false, ergebnis: null, meldung: REGEL_SERVER_TEXTE.verboten }); return; }
    const seq = ++seqRef.current;
    setSrv({ busy: true, ergebnis: null, meldung: "" });
    const erg = await regelUebersetzenVomServer(satz, neueId(), laden);
    if (!aktivRef.current || seq !== seqRef.current) return;
    setSrv({ busy: false, ...erg });
    if (erg.ergebnis) setR(erg.ergebnis);
  };
  return (
    <div className="karte-still" data-funktion="F16" style={KASTEN}>
      <Field label="Regel als Satz" hint="Ohne Namen und ohne Gründe. Regelbasiert erkannt, ohne KI; der Satz wird nur mit der Vorgabe gespeichert.">
        <Inp value={satz} maxLength={SATZ_MAX} placeholder="höchstens 3 Nachtdienste in Folge, danach 2 Tage frei"
          onChange={(e) => { seqRef.current += 1; setSatz(e.target.value); setR(null); setSrv({ busy: false, ergebnis: null, meldung: "" }); }} onKeyDown={(e) => { if (e.key === "Enter") pruefen(); }} /></Field>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Btn size="sm" disabled={!satz.trim()} onClick={pruefen}>Vorschlag erzeugen</Btn>
        <Btn size="sm" kind="quiet" disabled={!satz.trim() || srv.busy} data-testid="regel-f16-server" onClick={serverPruefen}>{REGEL_SERVER_TEXTE.pruefenF16}</Btn>
      </div>
      <div role="status" style={{ fontSize: 13.5, lineHeight: 1.5, display: "grid", gap: 8 }}>
        {srv.busy && <div>{REGEL_SERVER_TEXTE.laeuft}</div>}
        {!srv.busy && srv.meldung && <div>{srv.meldung}</div>}
        {r && r.status === "abgelehnt" && <div>{r.grund}</div>}
        {r && r.status === "rueckfrage" && Array.isArray(r.fragen) && r.fragen.map((f) => <div key={f}>{f}</div>)}
        {r && r.status === "vorschlag" && r.vorgabe && typeof r.vorgabe === "object" && !Array.isArray(r.vorgabe) && r.test && typeof r.test === "object" && !Array.isArray(r.test) && <>
          <div>Vorschlag: <strong>{r.vorgabe.name}</strong>. {r.test.ok ? "Test mit Beispielfällen bestanden." : "Test mit Beispielfällen nicht bestanden."} Es ist noch nichts gespeichert.</div>
          <div><Btn size="sm" kind="primary" onClick={() => { seqRef.current += 1; onUebernehmen(r.vorgabe); setSatz(""); setR(null); setSrv({ busy: false, ergebnis: null, meldung: "" }); }}>In das Formular übernehmen</Btn></div>
        </>}
        <ServerEntwurf daten={srv.ergebnis} />
      </div>
    </div>);
}

/** @param {{ sitz: any, laden?: Function }} p */
export function RegelKonflikte({ sitz, laden = regelKonflikteLaden }) {
  const m = sitz && sitz.mandant;
  const mId = m && m.id;
  const [srv, setSrv] = useState({ busy: false, ergebnis: null, meldung: "" });
  const aktivRef = useRef(true);
  const seqRef = useRef(0);
  const vorherMandantRef = useRef(mId);
  useEffect(() => {
    aktivRef.current = true;
    if (vorherMandantRef.current !== mId) {
      vorherMandantRef.current = mId;
      seqRef.current += 1;
      setSrv({ busy: false, ergebnis: null, meldung: "" });
    }
    return () => { aktivRef.current = false; seqRef.current += 1; };
  }, [mId]);
  if (!sitz || !sitz.person || !["leitung", "planer"].includes(sitz.person.rolle) || !an(m, "F17")) return null;
  const liste = vorgabenKonflikte(m);
  if (!liste.length) return null;
  const serverPruefen = async () => {
    if (sitz.demo === true) { setSrv({ busy: false, ergebnis: null, meldung: REGEL_SERVER_TEXTE.demo }); return; }
    if (sitz.support === true) { setSrv({ busy: false, ergebnis: null, meldung: REGEL_SERVER_TEXTE.verboten }); return; }
    const seq = ++seqRef.current;
    setSrv({ busy: true, ergebnis: null, meldung: "" });
    const erg = await regelKonflikteVomServer(laden);
    if (!aktivRef.current || seq !== seqRef.current) return;
    setSrv({ busy: false, ...erg });
  };
  return (
    <div className="karte-still" role="alert" data-funktion="F17" style={KASTEN}>
      <strong style={{ fontSize: 14 }}>Vorgaben, die nicht zugleich erfüllbar sind</strong>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.55, display: "grid", gap: 6 }}>
        {liste.map((k) => (
          <li key={k.ids.join("+")}>{k.namen.map((n) => `„${n}“`).join(" und ")}: {k.ursache} <span style={{ color: C.dim }}>{k.weg}</span></li>))}
      </ul>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <Btn size="sm" kind="quiet" disabled={srv.busy} data-testid="regel-f17-server" onClick={serverPruefen}>{REGEL_SERVER_TEXTE.pruefenF17}</Btn>
        <span role="status" style={{ fontSize: 12.5, color: C.dim }}>{srv.busy ? REGEL_SERVER_TEXTE.laeuft : srv.meldung}</span>
      </div>
      <ServerEntwurf daten={srv.ergebnis} />
      <div style={{ fontSize: 12.5, color: C.dim }}>Gerechnet ohne KI. Geprüft werden nur Zähl- und Folgenregeln; weitere Widersprüche sind möglich.</div>
    </div>);
}
