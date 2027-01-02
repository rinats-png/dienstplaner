/* ==========================================================================
   Bewusste Abweichung von der Basis der Betreiberkonsole (V4-3b): FB6-10 (20.12.2026).
   Crystal-1.5-Steuerelemente in src/ansichten/betreiberdetail.jsx für
   POST /api/preisversion (PreisversionSteuerung) und
   POST /api/lohnfreigabe-standard (LohnfreigabeStandardSteuerung).
   Kein Radius-Literal, kein Farbliteral, kein Alt-Petrol, kein Übergang.
   Prüfung: pruefungen/fb610-preisversion-lohnstandard.test.js.
   ========================================================================== */
const BLOCK = `function faktorFehlerText(e, fallback) {
  const status = e && e.status;
  const msg = e && typeof e.message === "string" ? e.message.trim() : "";
  if (msg && msg !== "Das hat nicht geklappt.") return msg;
  if (status === 401) return "Einmalcode ungültig, abgelaufen oder Anmeldung nicht mehr frisch (401). Bitte aktuellen Code aus der App prüfen oder neu anmelden.";
  if (status === 403) return "Aktion nicht erlaubt (403). Bitte Betreiberrolle und eingerichteten zweiten Faktor prüfen.";
  return msg || fallback;
}

/* FB6-10: Crystal-1.5-Steuerung für POST /api/preisversion (nur mit Zustimmung, Servertag, ab Folgemonat). */
export function PreisversionSteuerung({ m, akt, offenVorgabe = false }) {
  const vertragsVersion = preisversionFuer(m);
  const aktiveVersion = aktivePreisversionId();
  const [offen, setOffen] = useState(offenVorgabe);
  const [von, setVon] = useState("");
  const [code, setCode] = useState("");
  const [bestaetigt, setBestaetigt] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [bestaetigung, setBestaetigung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const sperreRef = useRef(false);
  const aktionVorhanden = typeof akt?.preisversionWechseln === "function";
  if (vertragsVersion === aktiveVersion) return null;
  const abbrechen = () => {
    setOffen(false);
    setVon("");
    setCode("");
    setBestaetigt(false);
    setFehler(null);
  };
  const senden = async () => {
    if (sperreRef.current) return;
    const zustimmung = von.trim();
    const faktor = code.trim();
    if (!aktionVorhanden) {
      setFehler("Der Wechsel der Preisversion ist gerade nicht verfügbar.");
      return;
    }
    if (!zustimmung || !bestaetigt) {
      setFehler("Bitte angeben, wer zugestimmt hat, und die Bestätigung ankreuzen.");
      return;
    }
    if (!faktor) {
      setFehler("Bitte den aktuellen Code aus der Authenticator-App eingeben.");
      return;
    }
    sperreRef.current = true;
    setFehler(null);
    setBestaetigung(null);
    setLaeuft(true);
    try {
      const d = await akt.preisversionWechseln(m.id, zustimmung, faktor);
      setOffen(false);
      setVon("");
      setBestaetigt(false);
      setBestaetigung(\`Preisversion auf \${d.preisversion} umgestellt (wirkt ab dem Folgemonat, keine Rückwirkung).\`);
    } catch (e) {
      setFehler(faktorFehlerText(e, "Die Preisversion ließ sich nicht wechseln."));
    } finally {
      setCode("");
      sperreRef.current = false;
      setLaeuft(false);
    }
  };
  return (
    <div style={{ marginBottom: 14 }}>
      {bestaetigung && <div role="status" style={{ fontSize: 12.5, color: C.ok, lineHeight: 1.5, marginBottom: 8 }}>{bestaetigung}</div>}
      {!offen ? (
        <div style={{ display: "grid", gap: 6, justifyItems: "start" }}>
          <Btn size="sm" disabled={!aktionVorhanden} onClick={() => { setFehler(null); setBestaetigung(null); setCode(""); setOffen(true); }}>
            Preisversion wechseln</Btn>
          {fehler && <div role="alert" style={{ fontSize: 12.5, color: C.danger, lineHeight: 1.5 }}>{fehler}</div>}
        </div>
      ) : (
        <section aria-label="Preisversion wechseln" style={{ display: "grid", gap: 10, paddingTop: 12, borderTop: \`1px solid \${C.lineSoft}\` }}>
          <Field label="Zustimmung durch (Pflicht)"
            hint={\`Wechsel von \${vertragsVersion} auf \${aktiveVersion}. Das Datum setzt der Server; wirksam ab dem Folgemonat, keine Rückwirkung.\`}>
            <Inp value={von} maxLength={200} onChange={(e) => setVon(e.target.value)} placeholder="z. B. Leitung / Aktenzeichen" /></Field>
          <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Jeder Code gilt nur einmal.">
            <Inp {...CODEFELD} value={code} maxLength={16} onChange={(e) => setCode(e.target.value)} placeholder="6-stelliger Code" /></Field>
          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, color: C.dim, lineHeight: 1.45 }}>
            <input type="checkbox" checked={bestaetigt} onChange={(e) => setBestaetigt(e.target.checked)} />
            <span>Ausdrückliche Zustimmung des Kunden liegt vor. Bestehende Rechnungen bleiben unverändert.</span>
          </label>
          {fehler && <div role="alert" style={{ fontSize: 12.5, color: C.danger, lineHeight: 1.5 }}>{fehler}</div>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Btn size="sm" kind="quiet" disabled={laeuft} onClick={abbrechen}>Abbrechen</Btn>
            <Btn size="sm" kind="primary" disabled={laeuft || !aktionVorhanden || !von.trim() || !bestaetigt || !code.trim()} onClick={senden}>
              Wechsel bestätigen</Btn>
          </div>
        </section>
      )}
    </div>);
}

/* Variante C (01.01.2027): Rein lesende Statusanzeige für das Vier-Augen-Prinzip bei der Lohnabrechnung + Wiederherstellung
   aus einer signierten Quittung nach Hostverlust (POST /api/lohnfreigabe-standard { wiederherstellen }).
   Einführung und Rücknahme gibt es für den Betreiber nicht mehr — der Betrieb verwaltet es selbst. */
export function LohnfreigabeStandardSteuerung({ m, akt, offenVorgabe = null }) {
  const std = m && typeof m.lohnFreigabeStandard === "object" && m.lohnFreigabeStandard && !Array.isArray(m.lohnFreigabeStandard)
    ? m.lohnFreigabeStandard : null;
  const aktiv = !!(std && std.aktiv === true);
  const version = std && Number.isInteger(std.version) ? std.version : 0;
  const seit = std && typeof std.seit === "string" && std.seit ? std.seit.slice(0, 10) : null;
  const vorgemerkt = std && std.vorgemerkt && typeof std.vorgemerkt === "object" && typeof std.vorgemerkt.aktiv === "boolean"
    && typeof std.vorgemerkt.wirksamAb === "string" ? std.vorgemerkt : null;
  const wiederherstellbar = !aktiv && !(vorgemerkt && vorgemerkt.aktiv === true);
  const [offen, setOffen] = useState(offenVorgabe === "wiederherstellen" ? "wiederherstellen" : null);
  const [quittungEingabe, setQuittungEingabe] = useState("");
  const [code, setCode] = useState("");
  const [bestaetigt, setBestaetigt] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [bestaetigung, setBestaetigung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const sperreRef = useRef(false);
  const aktionVorhanden = typeof akt?.lohnfreigabeStandardSetzen === "function";
  if (!std) return null;
  const abbrechen = () => {
    setOffen(null);
    setQuittungEingabe("");
    setCode("");
    setBestaetigt(false);
    setFehler(null);
  };
  const wiederherstellen = async () => {
    if (sperreRef.current) return;
    const faktor = code.trim();
    if (!aktionVorhanden || !wiederherstellbar) {
      setFehler("Eine Wiederherstellung ist nur möglich, wenn das Vier-Augen-Prinzip nicht aktiv oder vorgemerkt ist.");
      return;
    }
    let q = null;
    try { q = JSON.parse(quittungEingabe.trim()); } catch { q = null; }
    if (!q || typeof q !== "object" || Array.isArray(q)) {
      setFehler("Bitte die vollständige signierte Quittung im JSON-Format einfügen.");
      return;
    }
    if (!faktor) {
      setFehler("Bitte den aktuellen Code aus der Authenticator-App eingeben.");
      return;
    }
    sperreRef.current = true;
    setFehler(null);
    setBestaetigung(null);
    setLaeuft(true);
    try {
      const rumpf = { wiederherstellen: q, ...(bestaetigt ? { bestaetigt: true } : {}), zweifaktor: faktor };
      const d = await akt.lohnfreigabeStandardSetzen(m.id, rumpf);
      setOffen(null);
      setQuittungEingabe("");
      setBestaetigt(false);
      setBestaetigung(\`Vier-Augen-Prinzip aus Quittung wiederhergestellt (ab \${d.ereignis.ab}, Regelversion \${d.ereignis.version ?? version}).\`);
    } catch (e) {
      setFehler(faktorFehlerText(e, "Die Wiederherstellung aus der Quittung ließ sich nicht speichern."));
    } finally {
      setCode("");
      sperreRef.current = false;
      setLaeuft(false);
    }
  };
  return (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: \`1px solid \${C.lineSoft}\`, display: "grid", gap: 9 }}>
      <Lab>Vier-Augen-Prinzip Lohnabrechnung (lesend)</Lab>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13.5, color: C.dim }}>
        <span style={NUM}>{aktiv ? (seit ? \`Aktiv seit \${seit}\` : "Aktiv") : "Deaktiviert"} · Version {version}</span>
        <Pill size="sm" ton={aktiv ? "ok" : "neutral"}>{aktiv ? "aktiv" : "aus"}</Pill>
        {vorgemerkt && (
          <Pill size="sm" ton="warn">
            {vorgemerkt.aktiv ? "Aktivierung vorgemerkt" : "Deaktivierung vorgemerkt"} ab {vorgemerkt.wirksamAb.slice(0, 10)}
          </Pill>)}
      </div>
      <div style={{ fontSize: 12.5, color: C.dimmer, lineHeight: 1.45 }}>
        Selbstverwaltung durch den Kundenbetrieb (Lohnabrechnung). Der Betreiber führt es nicht ein und nimmt es nicht zurück.
      </div>
      {wiederherstellbar && !offen && (
        <div style={{ display: "flex", justifyContent: "flex-start" }}>
          <Btn size="sm" kind="quiet" disabled={!aktionVorhanden}
            onClick={() => { setFehler(null); setBestaetigung(null); setCode(""); setBestaetigt(false); setOffen("wiederherstellen"); }}>
            Nach Datenverlust wiederherstellen</Btn>
        </div>)}
      {bestaetigung && <div role="status" style={{ fontSize: 12.5, color: C.ok, lineHeight: 1.5 }}>{bestaetigung}</div>}
      {fehler && !offen && <div role="alert" style={{ fontSize: 12.5, color: C.danger, lineHeight: 1.5 }}>{fehler}</div>}
      {offen === "wiederherstellen" && wiederherstellbar && (
        <section aria-label="Vier-Augen-Prinzip wiederherstellen" style={{ display: "grid", gap: 10 }}>
          <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
            Ausschließlich nach einem Hostverlust: Fügen Sie die signierte Quittung einer früheren Aktivierung ein.
            Es wird ausschließlich Schutz wiederhergestellt; später widerrufene Aktivierungen bleiben gesperrt.</div>
          <Field label="Signierte Quittung (JSON)">
            <textarea className="inp" rows={3} value={quittungEingabe} onChange={(e) => setQuittungEingabe(e.target.value)}
              placeholder='{"mandantId":"...","raum":"...","ab":"2027-01","eingefuehrtAm":"...","signatur":"..."}' />
          </Field>
          <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Jeder Code gilt nur einmal.">
            <Inp {...CODEFELD} value={code} maxLength={16} onChange={(e) => setCode(e.target.value)} placeholder="6-stelliger Code" /></Field>
          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, color: C.dim, lineHeight: 1.45 }}>
            <input type="checkbox" checked={bestaetigt} onChange={(e) => setBestaetigt(e.target.checked)} />
            <span>Falls das Widerrufbuch jünger als die Quittung ist: Abgleich mit dem Betriebsprotokoll bestätigt.</span>
          </label>
          {fehler && <div role="alert" style={{ fontSize: 12.5, color: C.danger, lineHeight: 1.5 }}>{fehler}</div>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Btn size="sm" kind="quiet" disabled={laeuft} onClick={abbrechen}>Abbrechen</Btn>
            <Btn size="sm" kind="primary" disabled={laeuft || !aktionVorhanden || !quittungEingabe.trim() || !code.trim()} onClick={wiederherstellen}>
              Wiederherstellung bestätigen</Btn>
          </div>
        </section>)}
    </div>);
}

`;

const STELLEN = Object.freeze([
  ["import { useState, useRef } from \"react\";\n", ""],
  ["import { Btn, H1, Card, Kpi, CardHead, Lab, Pill, Field, Inp } from \"../ui/bausteine.jsx\";\n",
    "import { Btn, H1, Card, Kpi, CardHead, Lab, Pill, Field } from \"../ui/bausteine.jsx\";\n"],
  ["import { aktivePreisversionId, preisversion, preisversionFuer } from \"../../server/lib/preise.mjs\";\n",
    "import { preisversionFuer } from \"../../server/lib/preise.mjs\";\n"],
  ["import { CODEFELD } from \"../lib/eingabefelder.js\";\n\n", "\n"],
  [BLOCK, ""],
  ["                {/* Preisquelle (P-1, P-7): Version des Vertrags; Wechsel nur über POST /api/preisversion (mit Zustimmung, ab Folgemonat). */}\n",
    "                {/* Preisquelle (P-1, P-7): Version des Vertrags, nur lesbar — gewechselt wird nur über POST /api/preisversion. */}\n"],
  ["                <PreisversionSteuerung key={`pv-${m.id}`} m={m} akt={akt} />\n", ""],
  ["                <LohnfreigabeStandardSteuerung key={`ls-${m.id}`} m={m} akt={akt} />\n", ""],
]);

export function ohneFb610Betreiberdetail(datei, text) {
  if (datei !== "src/ansichten/betreiberdetail.jsx") return text;
  return STELLEN.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) {
      throw new Error(`FB610-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    }
    return t.replace(neu, () => alt);
  }, text);
}
