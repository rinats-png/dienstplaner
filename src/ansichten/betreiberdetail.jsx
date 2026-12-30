/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useRef } from "react";
import { betreiberSicht, BRANCHEN, preis, stat } from "../lib/fachlogik.js";
import { Btn, H1, Card, Kpi, CardHead, Lab, Pill, Field, Inp } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { fDatum, heute } from "../lib/datum.js";
import { between } from "../regelwerk.js";
import { eur0, zahl, eur } from "../lib/format.js";
import { LinienDiagramm } from "../ui/diagramme.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { paketAnzeige, leistungenAnzeige } from "../stufen.js";
import { aktivePreisversionId, preisversion, preisversionFuer } from "../../server/lib/preise.mjs";
import { nachlassProzentText } from "../preisgestaltung.js";
import { StandorteSpiegel } from "../ansichten/standortespiegel.jsx";
import { Balken } from "../ui/leisten.jsx";
import { Preisgestaltung } from "./preisgestaltung.jsx";
import { paketVon } from "../stufen.js";
import { paketKuendigung, paketGekuendigtZum, paketTag, pilotAktiv, pilotModusVon } from "../../server/lib/paketstand.mjs";
import { CODEFELD } from "../lib/eingabefelder.js";

const LOHN_MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;

function faktorFehlerText(e, fallback) {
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
      setBestaetigung(`Preisversion auf ${d.preisversion} umgestellt (wirkt ab dem Folgemonat, keine Rückwirkung).`);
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
        <section aria-label="Preisversion wechseln" style={{ display: "grid", gap: 10, paddingTop: 12, borderTop: `1px solid ${C.lineSoft}` }}>
          <Field label="Zustimmung durch (Pflicht)"
            hint={`Wechsel von ${vertragsVersion} auf ${aktiveVersion}. Das Datum setzt der Server; wirksam ab dem Folgemonat, keine Rückwirkung.`}>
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
      setFehler(`Bitte einen gültigen Wirkungsmonat (frühestens ${frueh || "—"}) wählen und bestätigen.`);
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
      setBestaetigung(`Lohn-Standard ab ${d.ereignis.ab} eingeführt. Vorankündigung in der App wurde erzeugt.`);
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
      setBestaetigung(`Einführung ab ${d.ereignis.ab} wurde zurückgenommen.`);
    } catch (e) {
      setFehler(faktorFehlerText(e, "Die Rücknahme ließ sich nicht speichern."));
    } finally {
      setCode("");
      sperreRef.current = false;
      setLaeuft(false);
    }
  };
  return (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${C.lineSoft}`, display: "grid", gap: 9 }}>
      <Lab>Lohn-Standard (zweite Freigabe)</Lab>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13.5, color: C.dim }}>
        <span style={NUM}>{aktiv ? `Ab ${std.ab}` : "Nicht eingeführt"}</span>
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
            hint={`Frühestens ${frueh || "—"} (mindestens ein voller Monat Vorankündigung, keine Rückwirkung).`}>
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

export function BetreiberDetail({ db, akt, mandantId, zurueck, ym = null, oeffneKiKosten = null }) {
  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten.filter((x) => x && typeof x === "object") : [];
  const rechnungen = Array.isArray(db?.rechnungen) ? db.rechnungen : [];
  const mRoh = mandanten.find((x) => x.id === mandantId);
  if (!mRoh) return null;
  const m = Array.isArray(mRoh.personen) && Array.isArray(mRoh.einheiten) && Array.isArray(mRoh.dienstarten)
    ? mRoh : { ...mRoh, personen: Array.isArray(mRoh.personen) ? mRoh.personen : [], einheiten: Array.isArray(mRoh.einheiten) ? mRoh.einheiten : [], dienstarten: Array.isArray(mRoh.dienstarten) ? mRoh.dienstarten : [] };
  const monat = ym || paketTag().slice(0, 7);
  const s = betreiberSicht(db, m);
  const p = ym ? preis(db, m, ym) : s.preis;
  const pPakete = Array.isArray(p?.pakete) ? p.pakete : [];
  const abgelaufenePakete = (Array.isArray(m.pakete) ? m.pakete : [])
    .filter((id) => id !== "kern" && !pPakete.some((pk) => pk.id === id) && paketGekuendigtZum(m, id, monat))
    .map((id) => ({ id, name: paketVon(id).name, aufpreis: 0, abgelaufen: true }));
  const rgs = rechnungen.filter((r) => r && r.mandantId === m.id);
  return (
    <div>
      <Btn size="sm" kind="quiet" onClick={zurueck} style={{ marginBottom: 16 }}><Icon n="chevron-links" size={14} /> Alle Mandanten</Btn>
      <H1 sub={`${(BRANCHEN.find((b) => b[0] === s.branche) || [])[1]} · Tarif ${p.t.name} · ${stat(s.status).label}`}
        right={<div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
          {typeof oeffneKiKosten === "function" && (
            <Btn kind="quiet" onClick={() => oeffneKiKosten(m.id)}>KI-Kosten &amp; Verbrauch öffnen</Btn>
          )}
          <Btn kind="primary" onClick={() => akt.rechnungStellen(m.id)}>Rechnung erzeugen</Btn>
          <Btn kind="danger" onClick={() => akt.loescheMandant(m.id)}>Löschen</Btn></div>}>{s.name}</H1>

      <Card style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))",
        overflow: "hidden", marginBottom: 18 }}>
        <Kpi label="Kunde seit" value={fDatum(typeof s.seit === "string" ? s.seit : "")} sub={(() => {
          if (typeof s.seit !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(s.seit)) return "—";
          const t = between(s.seit.slice(0, 10), heute());
          const mo = Math.floor(t / 30.44);
          return t < 0 ? "Vertragsbeginn liegt in der Zukunft"
            : mo < 1 ? `${t} ${t === 1 ? "Tag" : "Tage"}`
            : mo < 24 ? `${mo} ${mo === 1 ? "Monat" : "Monate"}`
            : `${Math.floor(mo / 12)} ${Math.floor(mo / 12) === 1 ? "Jahr" : "Jahre"} ${mo % 12} ${mo % 12 === 1 ? "Monat" : "Monate"}`;
        })()} />
        <Kpi label="Bisheriger Umsatz" value={eur0(rgs
          .reduce((a, r) => a + (Number.isFinite(Number(r?.brutto)) ? Number(r.brutto) : 0), 0))} sub={(() => { const n = rgs.length; return `${n} ${n === 1 ? "Rechnung" : "Rechnungen"}`; })()} />
        <Kpi label="Organisationseinheiten" value={s.einheiten} sub={`${s.dienstarten} ${s.dienstarten === 1 ? "Dienstart" : "Dienstarten"}`} />
        <Kpi label="Standorte" value={zahl(p.standorte)} sub={`${zahl(p.personen)} ${p.personen === 1 ? "Person" : "Personen"}`} />
        <Kpi label="Letzte Änderung" value={typeof s.letzteAenderung === "string" ? s.letzteAenderung.split(",")[0] : "—"}
          sub={s.letzteAenderung ? "im Betrieb" : "keine Aktivität erfasst"} />
      </Card>

      {(() => {
        const rg = [...rgs]
          .sort((a, b) => (String(a.monat || "") < String(b.monat || "") ? -1 : 1)).slice(-12);
        if (rg.length < 2) return null;
        return (
          <Card style={{ marginBottom: 18 }}>
            <CardHead right={<Lab>letzte {rg.length} Monate</Lab>}>Umsatzverlauf</CardHead>
            <div style={{ padding: "22px 24px 18px" }}>
              <LinienDiagramm daten={rg.map((r) => ({ label: typeof r.monat === "string" ? r.monat.slice(5) : "", wert: Number.isFinite(Number(r.brutto)) ? Number(r.brutto) : 0 }))}
                wert="wert" label="label" hoehe={150} farbe={C.accent}
                format={(x) => eur(x)} nulllinie={false} />
            </div>
          </Card>); })()}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,420px),1fr))", gap: 18 }}>
        <Card>
          <CardHead>Aktuelle Abrechnung</CardHead>
          <div style={{ padding: 22 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
              <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.accentLight,
                color: C.accent, display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 11, fontWeight: 700 }}><Icon n="kreis-haken" size={14} /></span>
              <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>Grundgebühr {p.stufe.name}</span>
              <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>{eur(p.grund)}</span>
            </div>
            {p.zusatzPlaner > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
                <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>+</span>
                <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>
                  {zahl(p.zusatzPlaner)} zusätzliche{p.zusatzPlaner === 1 ? "r" : ""} Planer</span>
                <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>{eur(p.summePlaner)}</span>
              </div>)}
            {(Array.isArray(p?.standortzuschlaege?.posten) ? p.standortzuschlaege.posten : []).map((posten, i) => {
              const istPauschale = typeof posten.menge === "number" && posten.personen === undefined;
              return (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
                <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>+</span>
                <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>
                  {istPauschale ? (posten.text || "Zusätzliche Standorte") : "Standort über dem Kontingent"}
                  <span style={{ color: C.dimmer, ...NUM }}> · {istPauschale ? `${zahl(posten.menge)}×` : `${zahl(posten.personen)} Personen`}</span></span>
                <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>{eur(posten.zuschlag)}</span>
              </div>);
            })}
            {[...pPakete, ...abgelaufenePakete].map((pk) => {
              const nichtBerechnet = (p.paketeNichtBerechnet || []).some((x) => x.id === pk.id);
              const frei = !nichtBerechnet && (p.paketeFrei || []).some((x) => x.id === pk.id);
              const enthalten = !nichtBerechnet && !frei && (p.paketeEnthalten || []).some((x) => x.id === pk.id);
              const kuendigung = paketKuendigung(m, pk.id);
              const kuendigungRuecknehmbar = !!kuendigung && !pk.abgelaufen && !paketGekuendigtZum(m, pk.id, monat);
              return (
              <div key={pk.id} style={{ display: "grid", gridTemplateColumns: "24px minmax(0, 1fr)", gap: "4px 10px", alignItems: "start", marginBottom: 11 }}>
                <span style={{ width: 24, height: 24, borderRadius: "var(--v4-r-klein)", background: C.bg,
                  color: C.dim, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700 }}>{pk.abgelaufen ? "−" : "+"}</span>
                <div style={{ minWidth: 0, display: "grid", gap: 6 }}>
                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
                    <span style={{ fontSize: 13.5, color: C.dim, flex: 1, minWidth: 0, lineHeight: 1.4, overflowWrap: "anywhere" }}>Paket {pk.name}
                      {nichtBerechnet && (() => {
                        const anzeige = paketAnzeige(pk.id, { pilot: p.pilot,
                          zustimmungFehlt: (p.paketeOhneGrund || []).some((x) => x.id === pk.id) });
                        return <span style={{ color: C.dimmer }}> · {anzeige}{/nicht berechnet/i.test(anzeige) ? "" : " Nicht berechnet."} Keine Zahlungsaufforderung.</span>;
                      })()}
                      {frei && <span style={{ color: C.dimmer }}> · in der Stufe enthalten</span>}
                      {enthalten && <span style={{ color: C.dimmer }}> · {pk.id === "pflege" && pPakete.some((x) => x.id === "klinik" && !(p.paketeNichtBerechnet || []).some((y) => y.id === "klinik"))
                        ? "in Klinik enthalten (kein 2. Inklusivplatz)"
                        : "in anderem Paket enthalten"}</span>}
                      {!nichtBerechnet && !frei && !enthalten && pk.angerechnet && (
                        <span style={{ color: C.dimmer }}> · {eur(pk.aufpreis)} − {eur(pk.anrechnung)} Inklusanrechnung</span>)}
                      {kuendigung && ` · gekündigt zum ${kuendigung.zum} (aktiv bis ${kuendigung.bis})`}</span>
                    <span style={{ fontSize: 13.5, minWidth: 76, flexShrink: 0, whiteSpace: "nowrap", textAlign: "right", ...NUM }}>
                      {nichtBerechnet || frei || enthalten ? eur(0) : eur(pk.angerechnet ? pk.restbetrag : pk.aufpreis)}</span>
                  </div>
                  {(kuendigungRuecknehmbar || (!kuendigung && !pk.abgelaufen && Array.isArray(m.pakete) && m.pakete.includes(pk.id))) && (
                    <div style={{ display: "flex", justifyContent: "flex-start" }}>
                      {kuendigungRuecknehmbar ? (
                        <Btn size="sm" kind="quiet" onClick={() => akt.paketKuendigungZuruecknehmen(m.id, pk.id)}>Kündigung zurücknehmen</Btn>
                      ) : (
                        <Btn size="sm" kind="quiet" onClick={() => akt.paketKuendigenZumMonatsende(m.id, pk.id)}>Zum Monatsende kündigen</Btn>
                      )}
                    </div>
                  )}
                </div>
              </div>);
            })}
            {(Array.isArray(p?.rechnung?.posten) ? p.rechnung.posten : [])
              .filter((y) => ["betriebsleiter", "addon", "support", "intelligence", "creditZusatzpaket", "creditNachbuchung"].includes(y.art))
              .map((zp, i) => (
                <div key={`${zp.art}-${zp.id || i}`} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 9 }}>
                  <span className="c15-bd-plus">+</span>
                  <span style={{ fontSize: 13.5, color: C.dim, flex: 1 }}>
                    {zp.text || zp.art}
                    {zp.menge ? <span style={{ color: C.dimmer, ...NUM }}> · {zahl(zp.menge)}×</span> : null}</span>
                  <span style={{ fontSize: 13.5, width: 88, textAlign: "right", ...NUM }}>{eur(zp.betrag)}</span>
                </div>
              ))}
            <div style={{ marginTop: 16, paddingTop: 15, borderTop: `1px solid ${C.lineSoft}` }}>
              {/* Weicht die Vereinbarung vom Tarif ab, steht beides da.
                  Nur den Endbetrag zu zeigen hieße, in einem Jahr nicht mehr
                  zu wissen, ob der Preis günstig war. */}
              {p.gestaltung.herkunft === "sonderpreis" && (
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5,
                  color: C.dimmer, marginBottom: 9 }}>
                  <span>Nach Tarif wären es</span>
                  <span style={{ ...NUM, textDecoration: "line-through" }}>{eur(p.tarifwert)}</span></div>)}
              {p.gestaltung.rabatt > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5,
                  color: C.ok, marginBottom: 9 }}>
                  <span>{{ jahresvorauszahlung: "Jahresvorauszahlung", pilot: "Pilotrabatt" }[p.gestaltung.rabattArt] || "Vereinbarter Nachlass"}</span>
                  <span style={NUM}>−{nachlassProzentText(p.gestaltung.rabatt)}</span></div>)}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <span style={{ fontSize: 15 }}>Netto monatlich</span>
                <span style={{ fontSize: 26, fontWeight: 650, ...NUM }}>{eur(p.gesamt)}</span></div>
              <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 6 }}>{p.gestaltung.text}</div>
              {!p.zahlt && <div style={{ marginTop: 11 }}><Pill tone="warn">Status „{stat(m.status).label}" — wird nicht berechnet</Pill></div>}
              {pilotAktiv(m) && (
                <div style={{ marginTop: 11 }}>
                  <Pill tone="accent">
                    {pilotModusVon(m) === "fuehrend"
                      ? "Pilotbetrieb · Führend"
                      : pilotModusVon(m) === "parallelbetrieb"
                        ? "Pilotbetrieb · Parallelbetrieb"
                        : "Pilotbetrieb · Modus offen"}
                  </Pill>
                </div>
              )}
              {(p.gestaltung.frei || p.gestaltung.ausgesetzt) && (
                <div style={{ marginTop: 11 }}><Pill tone="warn">
                  Für diesen Monat entsteht keine Rechnung</Pill></div>)}
            </div>
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.lineSoft}`, display: "grid", gap: 13 }}>
              <Field label="Rechnungsanschrift"><textarea className="inp" rows={3} value={m.anschrift || ""}
                onChange={(e) => akt.setzeMandantFeld(m.id, "anschrift", e.target.value)} /></Field>
            </div>
          </div>
        </Card>

        <StandorteSpiegel m={m} p={p} />

        <Preisgestaltung m={m} p={p} akt={akt} />

        <div style={{ display: "grid", gap: 18, alignContent: "start" }}>
          <Card>
            <CardHead>Kontingente</CardHead>
            <div style={{ padding: 22 }}>
              {[["Planer-Zugänge", p.planerGesamt, p.stufe.planerInklusive],
                ["Standorte", s.standorte, p.stufe.standorteInklusive]].map(([l, ist, inkl]) => {
                const zusatz = Math.max(0, ist - inkl);
                return (<div key={l} style={{ marginBottom: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, marginBottom: 8 }}>
                    <span style={{ color: C.dim }}>{l}</span>
                    <span style={{ color: zusatz > 0 ? C.warn : C.ok, fontWeight: 600, ...NUM }}>
                      {zahl(ist)} / {zahl(inkl)} inkl.{zusatz > 0 ? ` · ${zahl(zusatz)} zusätzlich` : ""}</span></div>
                  <Balken ist={Math.min(ist, inkl)} soll={inkl} tone={zusatz > 0 ? "warn" : "ok"} />
                  {l === "Planer-Zugänge" && p.planerZaehlung && p.planerZaehlung.kostenloseBetriebsleiter > 0 && (
                    <div style={{ fontSize: 12, color: C.dimmer, marginTop: 6 }}>
                      {zahl(p.planerZaehlung.betriebsleiter)} Betriebsleiter ({zahl(Math.min(p.planerZaehlung.betriebsleiter, p.planerZaehlung.kostenloseBetriebsleiter))} kostenlos{preisversion(p.preisversion).individuellAb.planer !== null ? ", nicht gegen die 15/16-Grenze" : ""}) · {zahl(p.planerZaehlung.planer)} Planer · {zahl(p.planerZaehlung.subplaner)} Sub-Planer mit Planungsrecht
                    </div>)}
                </div>);
              })}
              <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.lineSoft}` }}>
                {/* Preisquelle (P-1, P-7): Version des Vertrags; Wechsel nur über POST /api/preisversion (mit Zustimmung, ab Folgemonat). */}
                <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 14, ...NUM }}>Preisversion {p.preisversion}
                  {preisversionFuer(m) !== p.preisversion ? ` · vereinbart ${preisversionFuer(m)}, gilt ab dem Folgemonat` : ""}</div>
                <PreisversionSteuerung key={`pv-${m.id}`} m={m} akt={akt} />
                <Lab style={{ marginBottom: 10 }}>Im Tarif enthalten</Lab>
                {leistungenAnzeige(p.t.leistungen, undefined, undefined, p.t.paketeFrei).map((f) => <div key={f} style={{ fontSize: 13.5, color: C.dim, marginBottom: 7 }}>
                  <span style={{ color: C.ok, marginRight: 9, display: "inline-flex", verticalAlign: "-2px" }}><Icon n="haken" size={14} strokeWidth={2.2} /></span>{f}</div>)}
                <LohnfreigabeStandardSteuerung key={`ls-${m.id}`} m={m} akt={akt} />
              </div>
            </div>
          </Card>
          <Card>
            <CardHead right={<Pill size="sm">{rgs.length}</Pill>}>Rechnungen</CardHead>
            <div>
              {rgs.length === 0 && <div style={{ padding: 22, fontSize: 13.5, color: C.dimmer }}>Noch keine Rechnung erzeugt.</div>}
              {rgs.map((r, i) => (
                <div key={r.nummer || `${r.mandantId || m.id}-${r.monat || ""}-${i}`} className="row" style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 22px",
                  borderBottom: `1px solid ${C.lineSoft}` }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 500, ...NUM }}>{r.nummer}</div>
                    <div style={{ fontSize: 11.5, color: C.dimmer }}>{r.zeitraum} · {zahl(r.personen)} Zugänge</div>
                  </div>
                  <span style={{ fontSize: 14, fontWeight: 600, ...NUM }}>{eur(r.brutto)}</span>
                  <Btn size="sm" onClick={() => akt.rechnungPDF(r)}>PDF</Btn>
                  <Btn size="sm" kind="quiet" onClick={() => akt.rechnungWord(r)}>Word</Btn>
                </div>))}
            </div>
          </Card>
        </div>
      </div>
    </div>);
}
