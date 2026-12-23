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

/* FB6-10: Crystal-1.5-Steuerung für POST /api/lohnfreigabe-standard (dunkel hinter CENTRIC_LOHN_FREIGABE_STANDARD_AB). */
export function LohnfreigabeStandardSteuerung({ m, akt, offenVorgabe = null }) {
  const std = m && typeof m.lohnFreigabeStandard === "object" && m.lohnFreigabeStandard && !Array.isArray(m.lohnFreigabeStandard)
    ? m.lohnFreigabeStandard : null;
  const frueh = std && typeof std.fruehesterMonat === "string" && LOHN_MONAT.test(std.fruehesterMonat) ? std.fruehesterMonat : null;
  const aktiv = !!(std && std.aktiv === true && typeof std.ab === "string" && LOHN_MONAT.test(std.ab));
  const laufend = paketTag().slice(0, 7);
  const ruecknehmbar = aktiv && laufend < std.ab;
  const [offen, setOffen] = useState(offenVorgabe);
  const [ab, setAb] = useState(frueh || "");
  const [code, setCode] = useState("");
  const [bestaetigt, setBestaetigt] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [bestaetigung, setBestaetigung] = useState(null);
  const [quittung, setQuittung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const sperreRef = useRef(false);
  const aktionVorhanden = typeof akt?.lohnfreigabeStandardSetzen === "function";
  if (!std) return null;
  const abbrechen = () => {
    setOffen(null);
    setAb(frueh || "");
    setCode("");
    setBestaetigt(false);
    setFehler(null);
  };
  const einfuehren = async () => {
    if (sperreRef.current) return;
    const faktor = code.trim();
    if (!aktionVorhanden) {
      setFehler("Die Änderung des Lohn-Standards ist gerade nicht verfügbar.");
      return;
    }
    if (!LOHN_MONAT.test(ab) || (frueh && ab < frueh) || !bestaetigt) {
      setFehler(\`Bitte einen gültigen Wirkungsmonat (frühestens \${frueh || "—"}) wählen und bestätigen.\`);
      return;
    }
    if (!faktor) {
      setFehler("Bitte den aktuellen Code aus der Authenticator-App eingeben.");
      return;
    }
    sperreRef.current = true;
    setFehler(null);
    setBestaetigung(null);
    setQuittung(null);
    setLaeuft(true);
    try {
      const d = await akt.lohnfreigabeStandardSetzen(m.id, { ab, zweifaktor: faktor });
      setOffen(null);
      setBestaetigt(false);
      setBestaetigung(\`Lohn-Standard ab \${d.ereignis.ab} eingeführt. Vorankündigung in der App wurde erzeugt.\`);
      if (d.quittung) setQuittung(JSON.stringify(d.quittung));
    } catch (e) {
      setFehler(faktorFehlerText(e, "Der Lohn-Standard ließ sich nicht einführen."));
    } finally {
      setCode("");
      sperreRef.current = false;
      setLaeuft(false);
    }
  };
  const zuruecknehmen = async () => {
    if (sperreRef.current) return;
    const faktor = code.trim();
    if (!aktionVorhanden || !ruecknehmbar) {
      setFehler("Eine Rücknahme ist nur vor dem Wirkungsmonat möglich.");
      return;
    }
    if (!bestaetigt) {
      setFehler("Bitte die Rücknahme ausdrücklich bestätigen.");
      return;
    }
    if (!faktor) {
      setFehler("Bitte den aktuellen Code aus der Authenticator-App eingeben.");
      return;
    }
    sperreRef.current = true;
    setFehler(null);
    setBestaetigung(null);
    setQuittung(null);
    setLaeuft(true);
    try {
      const d = await akt.lohnfreigabeStandardSetzen(m.id, { zuruecknehmen: true, zweifaktor: faktor });
      setOffen(null);
      setBestaetigt(false);
      setBestaetigung(\`Einführung ab \${d.ereignis.ab} wurde zurückgenommen.\`);
    } catch (e) {
      setFehler(faktorFehlerText(e, "Die Rücknahme ließ sich nicht speichern."));
    } finally {
      setCode("");
      sperreRef.current = false;
      setLaeuft(false);
    }
  };
  return (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: \`1px solid \${C.lineSoft}\`, display: "grid", gap: 9 }}>
      <Lab>Lohn-Standard (zweite Freigabe)</Lab>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13.5, color: C.dim }}>
        <span style={NUM}>{aktiv ? \`Ab \${std.ab}\` : "Nicht eingeführt"}</span>
        <Pill size="sm" tone={aktiv ? (ruecknehmbar ? "warn" : "ok") : undefined}>
          {aktiv ? (ruecknehmbar ? "angekündigt" : "aktiv") : "aus"}</Pill>
        {!aktiv && !offen && (
          <Btn size="sm" disabled={!frueh || !aktionVorhanden}
            onClick={() => { setFehler(null); setBestaetigung(null); setCode(""); setBestaetigt(false); setAb(frueh || ""); setOffen("einfuehren"); }}>
            Lohn-Standard einführen</Btn>)}
        {ruecknehmbar && !offen && (
          <Btn size="sm" kind="quiet" disabled={!aktionVorhanden}
            onClick={() => { setFehler(null); setBestaetigung(null); setCode(""); setBestaetigt(false); setOffen("zuruecknehmen"); }}>
            Einführung zurücknehmen</Btn>)}
      </div>
      {aktiv && !ruecknehmbar && (
        <div style={{ fontSize: 12.5, color: C.dimmer, lineHeight: 1.45 }}>
          Wirkt bereits — eine rückwirkende Rücknahme ist ausgeschlossen.</div>)}
      {!aktiv && std.zurueckgenommenAm && (
        <div style={{ fontSize: 12.5, color: C.dimmer, lineHeight: 1.45 }}>
          Zuletzt zurückgenommen am {String(std.zurueckgenommenAm).slice(0, 10)}.</div>)}
      {bestaetigung && <div role="status" style={{ fontSize: 12.5, color: C.ok, lineHeight: 1.5 }}>{bestaetigung}</div>}
      {quittung && (
        <div role="status" style={{ fontSize: 12, color: C.dim, lineHeight: 1.45, overflowWrap: "anywhere" }}>
          Einführungsquittung (für eine spätere Wiederherstellung aufbewahren): <code style={NUM}>{quittung}</code>
        </div>)}
      {fehler && !offen && <div role="alert" style={{ fontSize: 12.5, color: C.danger, lineHeight: 1.5 }}>{fehler}</div>}
      {offen === "einfuehren" && !aktiv && (
        <section aria-label="Lohn-Standard einführen" style={{ display: "grid", gap: 10 }}>
          <Field label="Wirkungsmonat (JJJJ-MM)"
            hint={\`Frühestens \${frueh || "—"} (mindestens ein voller Monat Vorankündigung, keine Rückwirkung).\`}>
            <Inp type="month" value={ab} min={frueh || undefined} onChange={(e) => setAb(e.target.value)} /></Field>
          <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Jeder Code gilt nur einmal.">
            <Inp {...CODEFELD} value={code} maxLength={16} onChange={(e) => setCode(e.target.value)} placeholder="6-stelliger Code" /></Field>
          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, color: C.dim, lineHeight: 1.45 }}>
            <input type="checkbox" checked={bestaetigt} onChange={(e) => setBestaetigt(e.target.checked)} />
            <span>Einführung mit mindestens einem Monat Vorankündigung bestätigen. Frühere Monate bleiben unverändert; Leitungen erhalten einen Hinweis in der App.</span>
          </label>
          {fehler && <div role="alert" style={{ fontSize: 12.5, color: C.danger, lineHeight: 1.5 }}>{fehler}</div>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Btn size="sm" kind="quiet" disabled={laeuft} onClick={abbrechen}>Abbrechen</Btn>
            <Btn size="sm" kind="primary"
              disabled={laeuft || !aktionVorhanden || !LOHN_MONAT.test(ab) || (!!frueh && ab < frueh) || !bestaetigt || !code.trim()}
              onClick={einfuehren}>Einführung bestätigen</Btn>
          </div>
        </section>)}
      {offen === "zuruecknehmen" && ruecknehmbar && (
        <section aria-label="Lohn-Standard zurücknehmen" style={{ display: "grid", gap: 10 }}>
          <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5 }}>
            Die angekündigte Einführung ab {std.ab} wird zurückgenommen. Eine spätere Einführung erfordert erneut mindestens einen Monat Vorankündigung.</div>
          <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Jeder Code gilt nur einmal.">
            <Inp {...CODEFELD} value={code} maxLength={16} onChange={(e) => setCode(e.target.value)} placeholder="6-stelliger Code" /></Field>
          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12.5, color: C.dim, lineHeight: 1.45 }}>
            <input type="checkbox" checked={bestaetigt} onChange={(e) => setBestaetigt(e.target.checked)} />
            <span>Rücknahme der Einführung ab {std.ab} ausdrücklich bestätigen.</span>
          </label>
          {fehler && <div role="alert" style={{ fontSize: 12.5, color: C.danger, lineHeight: 1.5 }}>{fehler}</div>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Btn size="sm" kind="quiet" disabled={laeuft} onClick={abbrechen}>Abbrechen</Btn>
            <Btn size="sm" kind="danger" disabled={laeuft || !aktionVorhanden || !bestaetigt || !code.trim()} onClick={zuruecknehmen}>
              Rücknahme bestätigen</Btn>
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
  ["import { CODEFELD } from \"../lib/eingabefelder.js\";\n\nconst LOHN_MONAT = /^\\d{4}-(0[1-9]|1[0-2])$/;\n\n", "\n"],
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
