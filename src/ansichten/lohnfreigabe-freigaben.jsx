import { Exportantrag } from "../komponenten/exportantrag.jsx";
import { Vertragsfassung, fassungLesbar } from "../komponenten/vertragsfassung.jsx";
/* ==========================================================================
   W72 — BETREIBERFREIGABE DES LOHNFREIGABERECHTS (Betreiberkonsole, in „Selbststarts“)

   Dunkel hinter CENTRIC_LOHN_FREIGABE_PERSON: ohne Schalter antwortet der Server 404, die Karte erscheint nicht.
   Nur vorhandene Muster (Card, CardHead, Pill, Btn, Field, Inp, Leer; Eingabefeld des Codes wie bei der Mandantenanlage).
     - Liste der wartenden Vergaben: Betrieb, gekürzte Kennung, seit, Stand — ohne Namen (GET /api/lohnfreigabe-wartend).
     - Öffnen nur bei „wartet“: mit frischem Code aus der App die Freigabeansicht (Name, eigene bestätigte Kontakte).
       Nichts davon wird gespeichert; Schließen oder Neuladen verwirft die Ansicht.
     - Freigeben: frischer Code, gewählter Kontakt, Nachweis Kontoadresse und Ausweis (Bezug ohne Adresse und Nummern;
       der Server prüft). Ohne bestätigten Eigenkontakt kein Freigeben.
     - Ablehnen: frischer Code; auch bei „verfallen“ (dort keine Ansicht, keine Daten).
   Jeder Code gilt nur einmal: nach jeder Anfrage wird das Feld geleert.

   W215 (N-07): Am Ende der Datei zwei weitere dunkle Karten derselben Betreiberkonsole (Selbststarts): Vertragsdaten je Kundenbetrieb
   (CENTRIC_VERTRAGSDATEN) und Aufbewahrungsregister (CENTRIC_REGELREGISTER_SCHREIBEN); ohne Schalter 404, dann keine Karte. Das
   Vertragsende löst keine Löschung aus (S-9 rechtlich offen); das Register wirkt nicht auf den Löschlauf und legt keine Frist fest.

   Variante A (Entscheidung 12.12.2026 19:00 Nr. 6, Nachtrag): Am Ende die Karte „Identitätsklärung der Leitungen“ (ohne Schalter).
   ========================================================================== */
import { useState, useEffect, useRef } from "react";
import { mitnahmeTermine } from "../../server/lib/vertragsfristen.mjs";
import { PilotBerechtigte, personenLaden, personenSpeichern, personenBereit } from "../komponenten/pilot-berechtigte.jsx";
import * as SP from "../speicher.js";
import { Card, CardHead, Btn, Pill, Field, Inp, Sel, Leer } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { CODEFELD } from "../lib/eingabefelder.js";
import { lade } from "../lib/download.js";
import { VertretungBetreiberKarte, DatenrettungNotwegKarte } from "../komponenten/betreiber-notwege.jsx";
import { ExportverlaengerungKarte } from "../komponenten/exportverlaengerung-karte.jsx";
import { betriebstag, isoKalendertag } from "../../server/lib/betriebszeit.mjs";
import { auswertungAn } from "../lib/auswertung-schalter.js";

const SPERRE = { leitung: "gesperrt: Adresse der Leitung", vertrag: "gesperrt: Vertragsadresse", jung: "gesperrt: jünger als 30 Tage" };
const kurz = (k) => `${String(k).slice(0, 9)}…`;

/** @param {{ vorgabe?: any, offenVorgabe?: any, fehlerVorgabe?: string }} p Vorgaben nur für die Prüfung (serverseitiges Rendern) */
export function LohnfreigabeFreigaben({ vorgabe, offenVorgabe, fehlerVorgabe } = {}) {
  const [daten, setDaten] = useState(vorgabe === undefined ? undefined : vorgabe);
  const [offen, setOffen] = useState(offenVorgabe || null);
  const [code, setCode] = useState("");
  const [kontakt, setKontakt] = useState("");
  const [bezug, setBezug] = useState("");
  const [ausweis, setAusweis] = useState("");
  const [fehler, setFehler] = useState(fehlerVorgabe || null);
  /* W72 Nacharbeit: Liste nicht ladbar (etwa 503, Widerrufbuch nicht prüfbar) — Fehlerhinweis statt einer leeren Liste. */
  const [listeFehlt, setListeFehlt] = useState(!!fehlerVorgabe);
  const [hinweis, setHinweis] = useState(null);
  const [laeuft, setLaeuft] = useState(false);

  const wartendFreigeschaltet = auswertungAn("lohnfreigabeWartend");
  const laden = async () => {
    try { setDaten(await SP.lohnfreigabeWartend()); setListeFehlt(false); }
    catch (e) { setFehler(e?.message || "Vergaben konnten nicht geladen werden."); setListeFehlt(true); setDaten({ vergaben: [] }); }
  };
  useEffect(() => { if (vorgabe === undefined && wartendFreigeschaltet) laden(); }, [wartendFreigeschaltet]); // eslint-disable-line react-hooks/exhaustive-deps

  const notwege = (<><VertretungBetreiberKarte api={SP} /><DatenrettungNotwegKarte api={SP} /></>);
  if (daten === null || daten === undefined) return notwege;
  const vergaben = Array.isArray(daten.vergaben) ? daten.vergaben.filter((v) => v && typeof v === "object") : [];

  const schliessen = () => { setOffen(null); setKontakt(""); setBezug(""); setAusweis(""); };
  const mitCode = async (fn) => {
    const c = code.trim();
    setFehler(null); setHinweis(null);
    if (!c) { setFehler("Bitte zuerst den aktuellen Code aus der Authenticator-App eingeben."); return; }
    setLaeuft(true);
    try { await fn(c); } catch (e) { setFehler(e.message); } finally { setCode(""); setLaeuft(false); }
  };
  const oeffnen = (v) => mitCode(async (c) => {
    const a = await SP.lohnfreigabeAnsicht(v.mandantId, v.kennung, c);
    schliessen();
    setOffen({ ...a, mandantId: v.mandantId });
  });
  const ablehnen = (v) => mitCode(async (c) => {
    await SP.lohnfreigabeEntscheiden({ mandantId: v.mandantId, kennung: v.kennung, entscheidung: "ablehnen", zweifaktor: c });
    if (offen && offen.kennung === v.kennung) schliessen();
    setHinweis(`Vergabe ${kurz(v.kennung)} abgelehnt.`);
    await laden();
  });
  const freigeben = () => mitCode(async (c) => {
    await SP.lohnfreigabeEntscheiden({ mandantId: offen.mandantId, kennung: offen.kennung, entscheidung: "freigeben", zweifaktor: c,
      nachweis: { art: "kontoadresse", bezug: bezug.trim(), kontakt, ausweis: { art: "ausweis", bezug: ausweis.trim() } } });
    const k = offen.kennung;
    schliessen();
    setHinweis(`Vergabe ${kurz(k)} freigegeben.`);
    await laden();
  });

  const kontakte = offen && Array.isArray(offen.kontakte) ? offen.kontakte : [];
  const waehlbar = kontakte.filter((x) => !x.sperre);

  return (<>
    <Card style={{ marginBottom: 20 }} data-lohnfreigabe-freigaben="">
      <CardHead right={<Pill size="sm" tone={vergaben.length ? "warn" : undefined}>{vergaben.length} offen</Pill>}>
        Recht zur Lohnfreigabe: Betreiberfreigabe</CardHead>
      <div style={{ padding: "0 var(--pad-x) 18px", display: "grid", gap: 14 }}>
        <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Die Liste nennt keine Namen. Name und eigene Kontakte der Person zeigt erst das Öffnen, mit einem frischen Code.
          Jeder Code gilt nur einmal.
        </div>
        <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Für Öffnen, Freigeben und Ablehnen je ein neuer Code.">
          <Inp {...CODEFELD} value={code} maxLength={16} onChange={(e) => setCode(e.target.value)} placeholder="6-stelliger Code"
            style={{ maxWidth: 220 }} /></Field>
        {fehler && <div role="alert" style={{ padding: "13px 16px", borderRadius: "var(--v4-r-mittel)", background: C.dangerLight,
          color: C.danger, fontSize: 13.5, lineHeight: 1.5 }}>{fehler}</div>}
        {hinweis && <div role="status" style={{ fontSize: 14 }}>{hinweis}</div>}

        {listeFehlt ? null : vergaben.length === 0 ? (
          <Leer titel="Keine wartende Vergabe" text="Vergibt eine Leitung das Recht zur Lohnfreigabe, erscheint die Vergabe hier." />
        ) : (
          <ul aria-label="Wartende Vergaben" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
            {vergaben.map((v) => (
              <li key={v.kennung} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
                padding: "10px 0", borderTop: `1px solid ${C.lineSoft}` }}>
                <span style={{ fontSize: 14, fontWeight: 550 }}>{v.betrieb || v.mandantId}</span>
                <span style={{ fontSize: 13, color: C.dim }}>{kurz(v.kennung)} · seit {isoKalendertag(v.seit) || String(v.seit || "").slice(0, 10)}</span>
                <Pill size="sm" tone={v.stand === "verfallen" ? "warn" : undefined}>{v.stand}</Pill>
                <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                  {v.stand === "wartet" && <Btn size="sm" disabled={laeuft} onClick={() => oeffnen(v)}
                    aria-label={`Vergabe ${kurz(v.kennung)} öffnen`}>Öffnen</Btn>}
                  <Btn size="sm" kind="quiet" disabled={laeuft} onClick={() => ablehnen(v)}
                    aria-label={`Vergabe ${kurz(v.kennung)} ablehnen`}>Ablehnen</Btn>
                </span>
              </li>))}
          </ul>)}

        {offen && (
          <section aria-label="Freigabeansicht" style={{ display: "grid", gap: 12, paddingTop: 12, borderTop: `1px solid ${C.lineSoft}` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>{offen.person && offen.person.name}</span>
              <span style={{ fontSize: 13, color: C.dim }}>{kurz(offen.kennung)}</span>
              <Btn size="sm" kind="quiet" style={{ marginLeft: "auto" }} onClick={schliessen}>Schließen</Btn>
            </div>
            {kontakte.length === 0 ? (
              <div style={{ fontSize: 13.5, color: C.warn }}>{offen.meldung || "Kein bestätigter Eigenkontakt."}</div>
            ) : (
              <fieldset style={{ border: 0, margin: 0, padding: 0, display: "grid", gap: 6 }}>
                <legend style={{ fontSize: 12.5, fontWeight: 600, color: C.dim, marginBottom: 6 }}>Eigener bestätigter Kontakt der Person</legend>
                {kontakte.map((x) => (
                  <label key={x.kontakt} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 14 }}>
                    <input type="radio" name="lohnfreigabe-kontakt" value={x.kontakt} disabled={!!x.sperre}
                      checked={kontakt === x.kontakt} onChange={() => setKontakt(x.kontakt)} style={{ accentColor: C.accent }} />
                    <span>{x.adresse}</span>
                    {x.sperre && <Pill size="sm" tone="warn">{SPERRE[x.sperre] || "gesperrt"}</Pill>}
                  </label>))}
              </fieldset>)}
            {waehlbar.length > 0 && <>
              <Field label="Nachweis über die Kontoadresse" hint="Wer, wann, wie — ohne Adresse, ohne Telefonnummer (5 bis 200 Zeichen).">
                <Inp value={bezug} maxLength={200} onChange={(e) => setBezug(e.target.value)} /></Field>
              <Field label="Nachweis über den Ausweis" hint="Wie und wann vorgezeigt — ohne Ausweisnummer, ohne Adresse.">
                <Inp value={ausweis} maxLength={200} onChange={(e) => setAusweis(e.target.value)} /></Field>
              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                <Btn kind="primary" disabled={laeuft || !kontakt || !bezug.trim() || !ausweis.trim()} onClick={freigeben}>Freigeben</Btn>
              </div>
            </>}
          </section>)}
      </div>
    </Card>{notwege}</>);
}

/* ---- W215: Vertragsdaten und Aufbewahrungsregister ---- */
const FOLGE = {
  entwurf: ["testbetrieb", "aktiv", "abwicklung"],
  testbetrieb: ["aktiv", "pausiert", "abwicklung"],
  aktiv: ["pausiert", "gekuendigt"],
  pausiert: ["aktiv", "gekuendigt", "abwicklung"],
  gekuendigt: ["vertragsende", "aktiv"],
  vertragsende: ["abwicklung"],
  abwicklung: ["pruefung"],
  pruefung: ["abgeschlossen"],
  abgeschlossen: [],
};
const STATUS_TEXT = { entwurf: "Entwurf", testbetrieb: "Testbetrieb", aktiv: "Aktiv", pausiert: "Pausiert", gekuendigt: "Gekündigt", vertragsende: "Vertragsende", abwicklung: "Abwicklung",
  pruefung: "Prüfung", abgeschlossen: "Abgeschlossen" };
const S9 = "Das Vertragsende löst keine Löschung aus. Welche Frist danach gilt (S-9), ist eine rechtliche Prüfung und wird hier nicht festgelegt.";
const heute = () => betriebstag();

const Fehler = ({ text, aussen }) => (text ? <div role="alert" style={{ padding: "13px 16px", borderRadius: "var(--v4-r-mittel)", background: C.dangerLight,
  color: C.danger, fontSize: 13.5, lineHeight: 1.5, ...(aussen ? { margin: "0 var(--pad-x) 18px" } : null) }}>{text}</div> : null);

/** Code, Fehler, Hinweis und laufende Anfrage für beide Karten. */
function useMitCode() {
  const [code, setCode] = useState("");
  const [fehler, setFehler] = useState(null);
  const [hinweis, setHinweis] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const mitCode = async (fn) => {
    const c = code.trim();
    setFehler(null); setHinweis(null);
    if (!c) { setFehler("Bitte zuerst den aktuellen Code aus der Authenticator-App eingeben."); return; }
    setLaeuft(true);
    try { await fn(c); } catch (e) { setFehler(e.message); } finally { setCode(""); setLaeuft(false); }
  };
  const codeFeld = (
    <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Für jede Änderung ein neuer Code.">
      <Inp {...CODEFELD} value={code} maxLength={16} onChange={(e) => setCode(e.target.value)} placeholder="6-stelliger Code" style={{ maxWidth: 220 }} /></Field>);
  return { fehler, setFehler, hinweis, setHinweis, laeuft, mitCode, codeFeld, codeLeeren: () => setCode("") };
}

/** Nr. 65/66: laufender Abschnitt und frühestes Ende bei Kündigung heute (nur Anzeige, ohne Beträge). */
function Laufzeit({ l }) {
  if (!l || !l.abschnitt) return null;
  return (
    <div data-laufzeit="" style={{ fontSize: 13.5, lineHeight: 1.55, display: "grid", gap: 4 }}>
      <div>Laufzeit: {l.abschnitt.art === "jahr" ? "Jahr im Voraus" : "monatlich"}, {l.abschnitt.von || "—"} bis {l.abschnitt.bis || "—"}
        {l.abschnitt.jahresbindungAbgelaufen ? " (Vorausjahr abgelaufen, keine neue Jahresbindung)" : ""}</div>
      {l.kuendigung && <div>{l.kuendigung.ok ? `Kündigung heute: frühestens zum ${l.kuendigung.wirksamZum}.` : l.kuendigung.grund}</div>}
      <div style={{ color: C.dim }}>{l.hinweis}</div>
    </div>);
}

/** BE18/19/21: Termine der Vorschau sind keine Versand- oder Löschbelege. */
function Fristen({ f, vertrag }) {
  if (!vertrag?.vertragsendeAm) return null;
  const plan = mitnahmeTermine(vertrag,vertrag?.exportVerlaengerung?.tage ?? 0);
  if (!plan) return <p role="alert">Die Vertragsfristen sind widersprüchlich. Bitte den Vertragsstand prüfen.</p>;
  return (
    <div data-fristen="" style={{ fontSize: 13.5, lineHeight: 1.55, display: "grid", gap: 4 }}>
      <div>Erinnerungen und Datenmitnahme · mit genehmigten Verlängerungen</div>
      <ul aria-label="Termine nach Vertragsende" style={{ margin: 0, paddingLeft: 20 }}>
        <li>Kündigungseingang {plan.eingang || "nicht dokumentiert"}</li>
        <li>Vertragsende {plan.ende}</li>
        <li>Erinnerungen 14 und 3 Tage vor Exportende am {plan.erinnerung14} und {plan.erinnerung3}</li>
        <li>Wirksames Exportende {plan.exportEnde}</li>
        <li>Vorwarnung sieben Tage vor der tatsächlich zulässigen Löschung. Zieltermin {plan.loeschziel} vorbehaltlich der Aufbewahrungsprüfung.</li>
        <li>Abschlussmeldung erst nach belegter Löschung im tatsächlich ausgeführten Umfang</li>
      </ul>
      <div style={{ color: C.dim }}>
        <div>Eine einmalige Freigabe um bis zu 14 Tage verschiebt Exportende und Exporterinnerungen.
          Aufbewahrung und Sperren bleiben wirksam. Die Vorschau löst weder Versand noch Löschung aus.</div>
        {f?.hinweis && <div>{f.hinweis}</div>}
      </div>
    </div>);
}

/** Nr. 69: Termine, falls heute eine Preiserhöhung angekündigt würde (nur Anzeige). */
function Preisankuendigung({ p }) {
  if (!p) return null;
  return (
    <div data-preisankuendigung="" style={{ fontSize: 13.5, lineHeight: 1.55, display: "grid", gap: 4 }}>
      <div>Preisankündigung (Vorbereitung): Bei Ankündigung heute gälte eine Erhöhung frühestens ab {p.fruehestensAb}
        {p.bezahltBis ? ` (Jahreslaufzeit bezahlt bis ${p.bezahltBis})` : ""}; Sonderkündigung bis {p.sonderkuendigungBis}.</div>
      <ul aria-label="Termine zur Preisankündigung" style={{ margin: 0, paddingLeft: 20 }}>
        {p.stufen.map((s) => <li key={s.tageVorher}>{s.tageVorher} Tage vorher: {s.datum}</li>)}
      </ul>
      <div style={{ color: C.dim }}>{p.hinweis}</div>
    </div>);
}

/** Nr. 73: angekündigte Unterauftragsverarbeiter (nur Anzeige; ohne Ankündigung nichts). */
function Unterauftraege({ u }) {
  if (!u || !u.ankuendigungen.length) return null;
  return (
    <div data-unterauftraege="" style={{ fontSize: 13.5, lineHeight: 1.55, display: "grid", gap: 4 }}>
      <div>Angekündigte Unterauftragsverarbeiter</div>
      <ul aria-label="Angekündigte Unterauftragsverarbeiter" style={{ margin: 0, paddingLeft: 20, overflowWrap: "anywhere" }}>
        {u.ankuendigungen.map((a) => (
          <li key={a.kennung}>{a.dienstleister}, geplant ab {a.geplantAm}. Zweck: {a.zweck}. Verarbeitung: {a.verarbeitung}. Speicherregion: {a.speicherregion}.
            Datenschutzgrundlage: {a.datenschutzgrundlage}. Einspruch: {a.einspruch}. Termine: {a.stufen.map((s) => s.datum).join(", ")}.
            {a.vollstaendig ? "" : " Unvollständig oder Vorlauf unter 28 Tagen."}</li>))}
      </ul>
      <div style={{ color: C.dim }}>{u.hinweis}</div>
    </div>);
}

/** Nr. 63: Stufen je Rechnung (nur Anzeige, ohne Beträge). */
function Zahlung({ z }) {
  if (!z) return null;
  return (
    <div data-zahlung="" style={{ fontSize: 13.5, lineHeight: 1.55, display: "grid", gap: 4 }}>
      <div>Zahlungstermine (Tag 0 = Fälligkeit)</div>
      {z.rechnungen.map((r) => (
        <ul key={r.nummer} aria-label={`Termine zur Rechnung ${r.nummer}`} style={{ margin: 0, paddingLeft: 20 }}>
          {r.termine.map((t) => <li key={t.tag}>{r.nummer}, Tag {t.tag}, {t.datum}: {t.text}{t.erreicht ? " (Termin erreicht)" : ""}</li>)}
        </ul>))}
      <div style={{ color: C.dim }}>{z.hinweis}</div>
    </div>);
}

/* ---- Nr. 75: Vertragsunterlagen (Leitung) ---- */
const erklaerungText = (e) => (e.art === "kuendigung"
  ? `${e.am.slice(0, 10)}: Kündigung erklärt${e.wirksamZum ? `, rechnerisch zum ${e.wirksamZum}` : ", Ende noch offen"}`
  : e.art === "kuendigungZuruecknehmen"
    ? `${e.am.slice(0, 10)}: Kündigung zurückgenommen`
    : `${e.am.slice(0, 10)}: Zustimmung zu AGB und AVV, Fassung ${e.fassung}`);

import { PAKET_ANZEIGENAMEN } from "../../server/lib/tarifempfehlung.mjs";
import { kanonischesPaket, paketBuchbar } from "../../server/lib/paketstand.mjs";

import { KI_DATENSCHUTZ_HINWEIS, KI_DATENSCHUTZ_HINWEIS_VERSION } from "../lib/ki-datenschutz-hinweis.js";

/* ---- Nr. 67 / WP-I35: Selbstbuchung (Leitung), dunkel ---- */
export const KI_DATENSCHUTZ_HINWEIS_VERSION_FALLBACK = KI_DATENSCHUTZ_HINWEIS_VERSION;
const normalisiereKiHinweis = (h) => {
  const q = h && typeof h === "object" ? h : KI_DATENSCHUTZ_HINWEIS;
  const verboten = Array.isArray(q.forbiddenData) && q.forbiddenData.length
    ? ` Ausschluss: ${q.forbiddenData.join(", ")}.`
    : "";
  return {
    version: q.version || KI_DATENSCHUTZ_HINWEIS_VERSION,
    titel: q.titel || "Vorvertraglicher KI-Datenschutzhinweis (CENTRIC Intelligence)",
    anbieter: q.anbieter || q.provider || "",
    speicherung: q.speicherung || [q.abuseMonitoringNote, q.optionalLogging ? `Optionales API-Logging: ${q.optionalLogging}.` : ""].filter(Boolean).join(" "),
    training: q.training || (q.zeroTraining === true ? "Kein Modelltraining mit Kundendaten (Paid Services)." : ""),
    zdr: q.zdr || (q.zdrClaim === false ? "Keine Zero-Data-Retention-Zusage (55 Tage Aufbewahrung ausschließlich zur Missbrauchskontrolle durch Google)" : ""),
    residenz: q.residenz || [q.processingLocation, q.transferBasis].filter(Boolean).join(" "),
    verarbeitung: q.verarbeitung || [q.pseudonymizationDefault === true ? "Pseudonymisierung als Standard (keine Klarnamen im Standardpfad)." : "", verboten.trim()].filter(Boolean).join(" "),
    aufsicht: q.aufsicht || q.humanOversight || "",
    avvStatus: q.avvStatus || "",
    devToolsSeparation: q.devToolsSeparation || "",
    zustimmungText: q.zustimmungText || "",
    links: q.links && typeof q.links === "object" ? q.links : null,
  };
};
export const KI_DATENSCHUTZ_HINWEIS_FALLBACK = Object.freeze(normalisiereKiHinweis(KI_DATENSCHUTZ_HINWEIS));
const PAKET_NAMEN = PAKET_ANZEIGENAMEN;
const BUCHUNGSART = { tarif: "Tarifwechsel", intelligence: "Intelligence", credits: "Zusatzcredits", paket: "Branchenpaket",
  "anfrage-tarif": "Anfrage Tarif", "anfrage-intelligence": "Anfrage Intelligence", "anfrage-credits": "Anfrage Zusatzcredits", "anfrage-paket": "Anfrage Branchenpaket" };
const euroNetto = (n) => `${Number(n).toFixed(2).replace(".", ",")} € netto`;
const CREDIT_PAKET_LABELS = Object.freeze({
  zusatz_500: "Zusatzpaket 500 Credits",
  nach_1000: "Nachbuchung 1.000 Credits",
  nach_2500: "Nachbuchung 2.500 Credits",
  nach_5000: "Nachbuchung 5.000 Credits",
  nach_10000: "Nachbuchung 10.000 Credits",
});
const creditPaketLabel = (e) => {
  const id = e && e.zu;
  if (typeof id === "string" && Object.hasOwn(CREDIT_PAKET_LABELS, id)) return CREDIT_PAKET_LABELS[id];
  if (typeof id === "string" && /^(?:nach|zusatz)_(\d+)$/.test(id)) {
    const zahl = Number(id.slice(id.indexOf("_") + 1));
    if (Number.isFinite(zahl) && zahl > 0) {
      const praefix = id.startsWith("zusatz_") ? "Zusatzpaket" : "Nachbuchung";
      return `${praefix} ${zahl.toLocaleString("de-DE")} Credits`;
    }
  }
  /* Serverhistorie (selbstbuchung.mjs) speichert bei zusatz_500 den laufenden Intelligence-Tarif (von === zu) bzw. null. */
  if (id === null || id === undefined || (e && typeof e.von === "string" && id === e.von)) {
    return CREDIT_PAKET_LABELS.zusatz_500;
  }
  return id;
};
export const buchungText = (e) => [e.am.slice(0, 10), BUCHUNGSART[e.art] || e.art,
  e.art.endsWith("intelligence") && e.zu === null ? "Kündigung" : e.art.endsWith("paket") && e.zu === null ? `Abbestellung${e.von ? ` ${e.von}` : ""}` : e.art.endsWith("credits") ? creditPaketLabel(e) : e.zu,
  e.ab ? `ab ${e.ab}` : null, e.preisNeu === null || e.preisNeu === undefined ? null : (e.art.endsWith("credits") ? `Monatsgesamtpreis: ${euroNetto(e.preisNeu)}` : `${euroNetto(e.preisNeu)} je Monat`),
  e.kiDatenschutzZustimmung && e.kiDatenschutzZustimmung.version ? `KI-Datenschutz ${e.kiDatenschutzZustimmung.version}` : null].filter(Boolean).join(", ");
/** Baut den Anfragekörper für POST /api/selbstbuchung; bei bereich: "paket" wird aktion ("buchen" | "abbestellen") explizit durchgereicht. */
export const selbstbuchungAnfrage = (o, extra = {}) => ({
  bereich: o.bereich,
  ...(o.zu === undefined ? {} : { zu: o.zu }),
  ...(o.bereich === "paket" && (o.aktion === "buchen" || o.aktion === "abbestellen") ? { aktion: o.aktion } : {}),
  ...((o.bereich === "tarif" || o.bereich === "intelligence") && o.aktion === "zuruecknehmen" ? { aktion: "zuruecknehmen" } : {}),
  ...extra,
});

function Buchungen({ liste, label }) {
  if (!Array.isArray(liste) || !liste.length) return null;
  return (
    <ul aria-label={label} style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.55 }}>
      {liste.map((e) => <li key={e.nr}>{buchungText(e)}</li>)}
    </ul>);
}

export const selbstbuchungMeldung = (o, ruecknahme = false) => {
  if (!o) return "";
  if (o.aktion === "zuruecknehmen")
    return `Vormerkung zurückgenommen (${euroNetto(o.preisNeu)} je Monat). Bitte lade die Seite neu, bevor du weiterarbeitest.`;
  if (o.bereich === "paket" && o.aktion === "abbestellen")
    return `Abbestellt zum ${o.ab} (${euroNetto(o.preisNeu)} je Monat). Bitte lade die Seite neu, bevor du weiterarbeitest.`;
  if (ruecknahme)
    return `Kündigung zurückgenommen (${euroNetto(o.preisNeu)} je Monat ab ${o.ab}). Bitte lade die Seite neu, bevor du weiterarbeitest.`;
  if (o.bereich === "credits") {
    const name = String(o.name || "").trim();
    const hatMonat = !!o.ab && name.includes(String(o.ab));
    const zusaetze = ["sofort aktiv", ...(/einmalig/i.test(name) ? [] : ["einmalig"]), "ohne Übertrag"];
    return `Gebucht: ${name}${hatMonat || !o.ab ? "" : ` für ${o.ab}`} (${zusaetze.join(", ")}; Monatsgesamtpreis: ${euroNetto(o.preisNeu)}). Bitte lade die Seite neu, bevor du weiterarbeitest.`;
  }
  if (o.sofort === true || o.istUpgrade === true) {
    const diffText = o.upgradeDifferenz && Number.isFinite(Number(o.upgradeDifferenz.differenzEuro))
      ? `; anteilige Differenz (Jahresvorauszahlung): ${euroNetto(o.upgradeDifferenz.differenzEuro)} für ${o.upgradeDifferenz.restTage}/${o.upgradeDifferenz.gesamtTagePeriode} Tage`
      : "";
    return `Gebucht (sofort aktiv ab ${o.aktivAb || o.ab}): ${o.name} (${euroNetto(o.preisNeu)} je Monat${diffText}). Bitte lade die Seite neu, bevor du weiterarbeitest.`;
  }
  return `Gebucht: ${o.name} ab ${o.ab} (${euroNetto(o.preisNeu)} je Monat). Bitte lade die Seite neu, bevor du weiterarbeitest.`;
};

/** Aus oder nicht für diese Sitzung: keine Karte. @param {{ vorgabe?: any, kiDatenschutzHinweis?: any, kiDatenschutzVersion?: string }} p Vorgabe nur für die Prüfung */
export function SelbstbuchungKarte({
  vorgabe,
  kiDatenschutzHinweis = KI_DATENSCHUTZ_HINWEIS_FALLBACK,
  kiDatenschutzVersion = KI_DATENSCHUTZ_HINWEIS_VERSION_FALLBACK,
} = {}) {
  const [daten, setDaten] = useState(vorgabe || null);
  const [ladeFehler, setLadeFehler] = useState(null);
  const [wahl, setWahl] = useState(null);
  const [idempotenzSchluessel, setIdempotenzSchluessel] = useState("");
  const [zugestimmt, setZugestimmt] = useState(false);
  const [kiDatenschutzZugestimmt, setKiDatenschutzZugestimmt] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const freigeschaltet = auswertungAn("selbstbuchung");
  useEffect(() => {
    if (!vorgabe && freigeschaltet) SP.selbstbuchungLesen().then(setDaten).catch((e) => {
      if (e && (e.status === 503 || e.status === 409)) setLadeFehler(e.message);
    });
  }, [freigeschaltet]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!daten) return ladeFehler ? <Card data-selbstbuchung=""><CardHead>Tarif und Intelligence buchen</CardHead><Fehler text={ladeFehler} aussen /></Card> : null;
  const { stand } = daten;
  const pakete = Array.isArray(stand.pakete) ? stand.pakete : [];
  const paketKuendigungen = stand.paketKuendigungen && typeof stand.paketKuendigungen === "object" && !Array.isArray(stand.paketKuendigungen)
    ? stand.paketKuendigungen : {};
  const istZ5Paket = (id) => typeof id === "string" && id !== "kern" && paketBuchbar(id);
  const kuendigungEintrag = (id) => (istZ5Paket(id) && Object.hasOwn(paketKuendigungen, id) && paketKuendigungen[id] && typeof paketKuendigungen[id] === "object"
    ? paketKuendigungen[id] : null);
  const gekuendigtePakete = Object.keys(paketKuendigungen).filter((id) => kuendigungEintrag(id));
  const kuendigungFuerAlias = (id) => {
    if (!istZ5Paket(id)) return null;
    const kId = kanonischesPaket(id);
    const key = gekuendigtePakete.find((k) => kanonischesPaket(k) === kId);
    return key ? kuendigungEintrag(key) : null;
  };
  const istRuecknahme = (o) => {
    if (!o || o.bereich !== "paket" || o.aktion !== "buchen") return false;
    const k = kuendigungFuerAlias(o.zu);
    return k !== null && typeof k.zum === "string" && typeof stand.monat === "string" && k.zum > stand.monat;
  };
  const brauchtKiDatenschutz = (o) => !!o && o.bereich === "intelligence" && o.zu !== null;
  const kiHinweis = normalisiereKiHinweis(kiDatenschutzHinweis);
  const kiVersion = typeof kiDatenschutzVersion === "string" && kiDatenschutzVersion.trim()
    ? kiDatenschutzVersion.trim()
    : (typeof kiHinweis.version === "string" && kiHinweis.version.trim() ? kiHinweis.version.trim() : KI_DATENSCHUTZ_HINWEIS_VERSION);
  const waehlen = (o) => {
    setWahl(o);
    setIdempotenzSchluessel(o ? (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `sb-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`) : "");
    setZugestimmt(false); setKiDatenschutzZugestimmt(false); setFehler(null); setMeldung(null);
  };
  const senden = async (o, extra, text) => {
    setFehler(null); setMeldung(null); setLaeuft(true);
    try {
      setDaten(await SP.selbstbuchungSenden(selbstbuchungAnfrage(o, extra)));
      waehlen(null); setMeldung(text);
    } catch (e) { setFehler(e.message); }
    finally { setLaeuft(false); }
  };
  const wahlKiPflicht = brauchtKiDatenschutz(wahl);
  const kannBuchen = !laeuft && zugestimmt && (!wahlKiPflicht || kiDatenschutzZugestimmt);
  const buchungsExtra = () => ({
    gesamtpreis: wahl.preisNeu,
    zugestimmt,
    ...(idempotenzSchluessel ? { idempotenzSchluessel } : {}),
    ...(wahlKiPflicht ? {
      kiDatenschutzZustimmung: {
        version: kiVersion,
        zugestimmt: kiDatenschutzZugestimmt,
        ...(typeof stand.heute === "string" && /^\d{4}-\d{2}-\d{2}$/.test(stand.heute) ? { datum: stand.heute } : {}),
      },
    } : {}),
  });
  return (
    <Card data-selbstbuchung="">
      <CardHead>Tarif und Intelligence buchen</CardHead>
      <div style={{ padding: "0 var(--pad-x) 18px", display: "grid", gap: 12, fontSize: 13.5, lineHeight: 1.55, minWidth: 0 }}>
        <div style={{ color: C.dim, overflowWrap: "anywhere" }}>{daten.hinweis}</div>
        <div style={{ overflowWrap: "anywhere" }}>Laufender Monat {stand.monat}: Tarif {stand.tarif || "unbekannt"}. {stand.intelligence
          ? `${stand.intelligence.name}, Kontingent ${stand.intelligence.credits} Credits (davon Zusatz ${stand.intelligence.zusatzCredits}${stand.intelligence.nachbuchungCredits > 0 ? `, Nachbuchung ${stand.intelligence.nachbuchungCredits}` : ""}).`
          : "Keine Intelligence gebucht."}{pakete.length ? ` Branchenpakete: ${pakete.join(", ")}.` : ""}{gekuendigtePakete.length ? ` Gekündigte Branchenpakete: ${gekuendigtePakete.map((id) => {
          const k = kuendigungEintrag(id);
          return k ? `${PAKET_NAMEN[id] || id} (gekündigt zum ${k.zum || "—"}, aktiv bis ${k.bis || "—"})` : null;
        }).filter(Boolean).join(", ")}.` : ""}</div>
        <ul aria-label="Buchungsmöglichkeiten" style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 8 }}>
          {daten.optionen.map((o) => <li key={`${o.bereich}:${o.zu}:${o.aktion || ""}`} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", minWidth: 0 }}>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{o.name}{o.grund ? <span style={{ display: "block", color: C.dim }}>{o.grund}</span> : null}</span>
            {o.grund
              ? (o.sonderfall ? <Btn kind="quiet" disabled={laeuft} onClick={() => senden(o, { anfrage: true }, "Die Anfrage ist vermerkt.")}>Beim Betreiber anfragen</Btn> : null)
              : <Btn disabled={laeuft} onClick={() => waehlen(o)}>{o.aktion === "zuruecknehmen" ? "Vormerkung zurücknehmen" : o.bereich === "paket" && o.aktion === "abbestellen" ? "Abbestellung prüfen" : istRuecknahme(o) ? "Kündigung zurücknehmen" : "Preis prüfen"}</Btn>}
          </li>)}
        </ul>
        {wahl && <div role="group" aria-label="Buchung bestätigen" style={{ display: "grid", gap: 10, padding: 14, borderRadius: "var(--v4-r-mittel)", background: "var(--v4-flaeche)", border: "1px solid var(--v4-line)", minWidth: 0 }}>
          <div style={{ overflowWrap: "anywhere" }}><strong>{wahl.name}</strong>: neuer Gesamtpreis {euroNetto(wahl.preisNeu)} {wahl.sofort || wahl.istUpgrade ? `sofort ab ${wahl.aktivAb || wahl.ab}` : wahl.bereich === "credits" ? `für den Monat ${wahl.ab}` : wahl.aktion === "zuruecknehmen" ? `nach Rücknahme` : `für jeden Monat ab ${wahl.ab}`} (ohne diese {wahl.aktion === "zuruecknehmen" ? "Rücknahme" : wahl.bereich === "paket" && wahl.aktion === "abbestellen" ? "Abbestellung" : istRuecknahme(wahl) ? "Rücknahme der Kündigung" : "Buchung"} {euroNetto(wahl.preisAlt)}){wahl.upgradeDifferenz && Number.isFinite(Number(wahl.upgradeDifferenz.differenzEuro)) ? ` · Anteilige Upgrade-Differenz (Jahresvorauszahlung): ${euroNetto(wahl.upgradeDifferenz.differenzEuro)} (${wahl.upgradeDifferenz.restTage}/${wahl.upgradeDifferenz.gesamtTagePeriode} Tage)` : ""}.</div>
          <div style={{ fontSize: 13, color: C.dim, overflowWrap: "anywhere" }}>
            Abrechnungsbeginn: {wahl.ab} · Technische Aktivierung: {wahl.aktivAb || (wahl.bereich === "credits" || wahl.sofort || wahl.istUpgrade ? stand.heute || stand.monat : `${wahl.ab}-01`)} · Zahlung per Rechnung/Überweisung bzw. nach gesonderter Freigabe per SEPA-Lastschrift (keine automatische Abbuchung).
          </div>
          {wahlKiPflicht && (
            <section aria-label={kiHinweis.titel || "KI-Datenschutzhinweis"} data-ki-datenschutz-hinweis="" style={{ display: "grid", gap: 6, padding: 12, borderRadius: "var(--v4-r-klein)", background: "var(--v4-flaeche-still)", border: "1px solid var(--v4-line-soft)", fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" }}>
              <strong>{kiHinweis.titel} (Version {kiVersion})</strong>
              <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
                {kiHinweis.anbieter ? <li><strong>Anbieter / Auftragsverarbeiter:</strong> {kiHinweis.anbieter}</li> : null}
                {kiHinweis.speicherung ? <li><strong>Speicherung & Missbrauchsprüfung:</strong> {kiHinweis.speicherung}</li> : null}
                {kiHinweis.training ? <li><strong>Modelltraining:</strong> {kiHinweis.training}</li> : null}
                {kiHinweis.zdr ? <li><strong>Zero Data Retention:</strong> {kiHinweis.zdr}</li> : null}
                {kiHinweis.residenz ? <li><strong>Datenresidenz & Drittlandtransfer:</strong> {kiHinweis.residenz}</li> : null}
                {kiHinweis.verarbeitung ? <li><strong>Datenumfang & Pseudonymisierung:</strong> {kiHinweis.verarbeitung}</li> : null}
                {kiHinweis.aufsicht ? <li><strong>Menschliche Aufsicht:</strong> {kiHinweis.aufsicht}</li> : null}
                {kiHinweis.devToolsSeparation ? <li><strong>Entwicklungswerkzeuge:</strong> {kiHinweis.devToolsSeparation}</li> : null}
                {kiHinweis.avvStatus ? <li><strong>AVV-Status:</strong> {kiHinweis.avvStatus}</li> : null}
              </ul>
              {kiHinweis.links && (kiHinweis.links.datenschutz || kiHinweis.links.sicherheitAv) ? (
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12.5, color: C.dim }}>
                  {kiHinweis.links.datenschutz ? <a href={kiHinweis.links.datenschutz} style={{ color: "inherit", textDecoration: "underline" }}>Datenschutzerklärung (KI)</a> : null}
                  {kiHinweis.links.sicherheitAv ? <a href={kiHinweis.links.sicherheitAv} style={{ color: "inherit", textDecoration: "underline" }}>Sicherheit & AV</a> : null}
                </div>
              ) : null}
            </section>
          )}
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
            <input type="checkbox" checked={zugestimmt} onChange={(e) => setZugestimmt(e.target.checked)} />
            <span>Ich stimme diesem Gesamtpreis und der verbindlichen Buchung ausdrücklich zu.</span></label>
          {wahlKiPflicht && (
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
              <input type="checkbox" data-ki-datenschutz-checkbox="" checked={kiDatenschutzZugestimmt} onChange={(e) => setKiDatenschutzZugestimmt(e.target.checked)} />
              <span>{kiHinweis.zustimmungText || `Ich habe den KI-Datenschutzhinweis (Version ${kiVersion}: Google Gemini Developer API Paid Services, 55-Tage-Missbrauchsprüfung, kein ZDR-/EU-Only-Versprechen, internationaler Drittlandtransfer) gelesen und bestätige ihn ausdrücklich.`}</span></label>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
            <Btn kind="quiet" onClick={() => waehlen(null)}>Abbrechen</Btn>
            <Btn kind="primary" disabled={!kannBuchen} onClick={() => senden(wahl, buchungsExtra(), selbstbuchungMeldung(wahl, istRuecknahme(wahl)))}>{wahl.aktion === "zuruecknehmen" ? "Rücknahme bestätigen" : wahl.bereich === "paket" && wahl.aktion === "abbestellen" ? "Abbestellen bestätigen" : istRuecknahme(wahl) ? "Kündigung zurücknehmen" : "Kostenpflichtig buchen"}</Btn>
          </div>
        </div>}
        {meldung && <div role="status">{meldung}</div>}
        <Fehler text={fehler} />
        <Buchungen liste={daten.historie} label="Buchungshistorie" />
      </div>
    </Card>);
}

function Erklaerungen({ liste }) {
  if (!Array.isArray(liste) || !liste.length) return null;
  return (
    <ul aria-label="Erklärungen der Leitung" style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.55 }}>
      {liste.map((e) => <li key={e.nr}>{erklaerungText(e)}</li>)}
    </ul>);
}

export const vertragsunterlagenMeldung = (aktion, daten) => {
  if (!daten) return "";
  if (aktion === "annehmen")
    return `Zustimmung zu AGB und AVV (Fassung ${daten.freigegeben && daten.freigegeben.fassung}) gespeichert.`;
  if (aktion === "kuendigungZuruecknehmen")
    return "Kündigungserklärung zurückgenommen. Der Betreiber bestätigt den Vertragsstatus.";
  const liste = Array.isArray(daten.historie) ? daten.historie : [];
  const letzter = liste.length ? liste[liste.length - 1] : null;
  const ende = letzter && letzter.art === "kuendigung" && letzter.wirksamZum
    ? `rechnerisch zum ${letzter.wirksamZum}` : "Ende noch offen";
  return `Kündigungserklärung vermerkt (${ende}). Der Betreiber bestätigt den Vertragsstatus.`;
};

/** Aus oder nicht für diese Sitzung: keine Karte. @param {{ vorgabe?: any }} p Vorgabe nur für die Prüfung */
export function VertragsunterlagenKarte({ vorgabe } = {}) {
  const [daten, setDaten] = useState(vorgabe || null);
  const [ladeFehler, setLadeFehler] = useState(null);
  const [erklaert, setErklaert] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const freigeschaltet = auswertungAn("vertragsunterlagen");
  useEffect(() => {
    if (!vorgabe && freigeschaltet) SP.vertragsunterlagenLesen().then(setDaten).catch((e) => {
      if (e && (e.status === 503 || e.status === 409)) setLadeFehler(e.message);
    });
  }, [freigeschaltet]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!daten) return ladeFehler ? <Card data-vertragsunterlagen=""><CardHead>Vertragsunterlagen</CardHead><Fehler text={ladeFehler} aussen /></Card> : null;
  if (!daten.freigegeben) return null;
  const frei = daten.freigegeben;
  const historie = Array.isArray(daten.historie) ? daten.historie : [];
  const vertragInfo = daten.vertrag && typeof daten.vertrag === "object" ? daten.vertrag : null;
  const schonAngenommen = historie.some((e) => e && e.art === "annahme" && e.fassung === frei.fassung
    && Array.isArray(e.dokumente) && e.dokumente.length === frei.dokumente.length
    && e.dokumente.every((d, i) => d && d.id === frei.dokumente[i].id && d.sha256 === frei.dokumente[i].sha256));
  const kuendigungGesperrt = !!(vertragInfo && vertragInfo.kuendigungMoeglich === false);
  const ruecknahmeMoeglich = !!(vertragInfo && vertragInfo.ruecknahmeMoeglich === true);
  const senden = async (rumpf) => {
    setFehler(null); setMeldung(null); setLaeuft(true);
    try {
      const neu = await SP.vertragsunterlagenSenden({ ...rumpf, vertretungsberechtigt: erklaert });
      setDaten(neu); setErklaert(false); setMeldung(rumpf.aktion === "exportantrag" ? "Antrag gespeichert." : vertragsunterlagenMeldung(rumpf.aktion, neu));
    }
    catch (e) { setFehler(e.message); }
    finally { setLaeuft(false); }
  };
  return (
    <Card data-vertragsunterlagen="">
      <CardHead>Vertragsunterlagen</CardHead>
      <div style={{ padding: "0 var(--pad-x) 18px", display: "grid", gap: 12, fontSize: 13.5, lineHeight: 1.55 }}>
        <div style={{ color: C.dim }}>{daten.hinweis}</div>
        {vertragInfo && (<div>
          Vertragsstatus: {STATUS_TEXT[vertragInfo.status] || vertragInfo.status}.
          {vertragInfo.offeneKuendigung
            ? ` Kündigungserklärung liegt vor${vertragInfo.offeneKuendigungZum ? ` (rechnerisch zum ${vertragInfo.offeneKuendigungZum})` : " (Ende noch offen)"}.`
            : vertragInfo.kuendigungZum
              ? ` Bei Kündigung heute rechnerisch zum ${vertragInfo.kuendigungZum}.`
              : vertragInfo.kuendigungGrund ? ` ${vertragInfo.kuendigungGrund}` : ""}
        </div>)}
        <Exportantrag key={daten.exportstand?.vorgangId} stand={daten.exportstand} senden={senden} laeuft={laeuft} />
        <div>Preisfassung {daten.preisversion}</div>
        <Vertragsfassung frei={frei} />
        <ul aria-label="Freigegebene Unterlagen" style={{ margin: 0, paddingLeft: 20, overflowWrap: "anywhere" }}>
          {frei.dokumente.map((d) => <li key={d.id}>{d.id.toUpperCase()}, Fassung {frei.fassung}, Prüfwert {d.sha256}</li>)}</ul>
        <Erklaerungen liste={historie} />
        {meldung && <div role="status">{meldung}</div>}
        <Fehler text={fehler} />
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
          <input type="checkbox" checked={erklaert} onChange={(e) => setErklaert(e.target.checked)} />
          <span>Ich erkläre, dass ich den Betrieb für diesen Vorgang vertreten darf.</span></label>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
          {historie.length > 0 && <Btn kind="quiet" onClick={() => lade("vertragsnachweis.json", JSON.stringify({ historie }, null, 2), "application/json")}>Nachweis herunterladen</Btn>}
          <Btn kind="primary" disabled={laeuft || !erklaert || schonAngenommen || !fassungLesbar(frei)} onClick={() => senden({ aktion: "annehmen", preisversion:daten.preisversion, fassung: frei.fassung, dokumente: frei.dokumente })}>AGB und AVV zustimmen</Btn>
          <Btn disabled={laeuft || !erklaert || kuendigungGesperrt} onClick={() => senden({ aktion: "kuendigen" })}>Vertrag kündigen</Btn>
          {ruecknahmeMoeglich && <Btn disabled={laeuft || !erklaert} onClick={() => senden({ aktion: "kuendigungZuruecknehmen" })}>Kündigung zurücknehmen</Btn>}
        </div>
      </div>
    </Card>);
}

const PILOT_KANAELE = ["email", "telefon", "sms", "signal", "push", "schriftlich", "persoenlich", "centric_in_app"];
const ZWEITER_WEG_KANAELE = ["email", "telefon", "sms", "signal", "push", "schriftlich", "persoenlich"];
const ARCHIV_FORMATE = ["aes-256", "7z-aes-256", "zip-aes-256", "age", "gpg"];
const FRIST_REGELN = ["plandaten", "stammdaten", "gruende"];

function leerePilotEingabe(vorhanden, heuteTag) {
  const pr = vorhanden && typeof vorhanden === "object" ? vorhanden : null;
  const hk = pr && pr.hauptkontakt ? pr.hauptkontakt : {};
  const vt = pr && pr.vertretung ? pr.vertretung : {};
  const ve = pr && pr.vertragsempfaenger ? pr.vertragsempfaenger : {};
  const ue = pr && pr.exportUebergabe ? pr.exportUebergabe : {};
  return {
    hkId: hk.id || "",
    hkKanal: hk.kanal || "email",
    hkRef: hk.adresseRef || "",
    vtId: vt.id || "",
    vtKanal: vt.kanal || "telefon",
    vtRef: vt.adresseRef || "",
    veId: ve.id || "",
    veKanal: ve.kanal || "email",
    veRef: ve.adresseRef || "",
    veBenanntDurch: ve.benanntDurch || "",
    veBenanntAm: ve.benanntAm || heuteTag,
    veGetrennt: ve.getrenntVonRechnungsempfaenger === true,
    exportListe: personenLaden(pr?.exportberechtigte, heuteTag),
    loeschListe: personenLaden(pr?.loeschberechtigte, heuteTag),
    zweiterKontaktwegKanal: (pr && pr.zweiterKontaktwegKanal) || "telefon",
    uebergabeModus: ue.modus || "centric_download",
    verschluesselung: ue.verschluesselung || "age",
    archivKanal: ue.archivUebermittlungsKanal || "email",
    passwortKanal: ue.passwortUebermittlungsKanal || "signal",
    passwortGetrennterWeg: ue.passwortGetrennterWeg === true,
    vermerk: "",
  };
}

/** @param {{ vorgabe?: any, detailVorgabe?: any, fehlerVorgabe?: string }} p Vorgaben nur für die Prüfung (serverseitiges Rendern) */
export function VertragsdatenKarte({ vorgabe, detailVorgabe, fehlerVorgabe } = {}) {
  const [daten, setDaten] = useState(vorgabe === undefined ? undefined : vorgabe);
  const [detail, setDetail] = useState(detailVorgabe || null);
  const [neu, setNeu] = useState({ raum: "", mandantId: "", ref: "" });
  const [wechsel, setWechsel] = useState({ nach: "", am: heute(), beginn: "", ende: "", vermerk: "" });
  const [pilot, setPilot] = useState(() => leerePilotEingabe(detailVorgabe && detailVorgabe.pilotRichtlinie, heute()));
  const leseNr = useRef(0);
  const [liest, setLiest] = useState(false);
  const m = useMitCode();
  const laden = async () => {
    try { setDaten(await SP.vertraegeLesen()); }
    catch (e) { m.setFehler(e?.message || "Vertragsdaten konnten nicht geladen werden."); setDaten({ vertraege: [], unlesbar: 0 }); }
  };
  useEffect(() => { if (vorgabe === undefined) laden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (daten === null || daten === undefined) return null;
  const vertraege = Array.isArray(daten.vertraege) ? daten.vertraege : [];
  const fehler = m.fehler || fehlerVorgabe || null;
  const detailZusammen = (d) => d && {
    ...d.vertrag,
    exportstand: d.exportstand,
    laufzeit: d.laufzeit,
    preisankuendigung: d.preisankuendigung,
    erklaerungen: d.erklaerungen,
    buchungen: d.buchungen,
    zahlung: d.zahlung,
    fristen: d.fristen,
    kuendigungsVorgangId: d.kuendigungsVorgangId,
    genehmigteExportVerlaengerungTage: d.genehmigteExportVerlaengerungTage,
    mitnahmeTermine: d.mitnahmeTermine,
    exportVerlaengerungZugriff: d.exportVerlaengerungZugriff,
  };
  const einzelvertrag = async (v) => {
    const d = await SP.vertragLesenEinzeln(v.raum, v.mandantId);
    if (!d?.vertrag || d.vertrag.raum !== v.raum || d.vertrag.mandantId !== v.mandantId) {
      throw new Error("Der gewählte Vertragsdatensatz ist nicht verfügbar. Bitte die Liste neu laden.");
    }
    return detailZusammen(d);
  };
  const detailNachladen = async (v, fristenFallback = undefined) => {
    let zusammen;
    try {
      zusammen = await einzelvertrag(v);
    } catch {
      // Nur den vom Schreibweg bestätigten Stand anzeigen, nie Daten aus der vorigen Auswahl.
      zusammen = fristenFallback !== undefined ? { ...v, fristen: fristenFallback } : v;
      m.setFehler("Gespeichert. Zusätzliche Vertragsdaten konnten nicht nachgeladen werden. Bitte den Vertrag erneut öffnen.");
    }
    setDetail(zusammen);
    setPilot(leerePilotEingabe(zusammen.pilotRichtlinie, heute()));
  };
  const oeffnen = async (v) => {
    if (m.laeuft) return;
    const nr = ++leseNr.current;
    setLiest(true);
    m.setFehler(null);
    m.setHinweis(null);
    m.codeLeeren();
    setDetail(null);
    setPilot(leerePilotEingabe(null, heute()));
    setWechsel({ nach: "", am: heute(), beginn: "", ende: "", vermerk: "" });
    try {
      const zusammen = await einzelvertrag(v);
      if (nr !== leseNr.current) return;
      setDetail(zusammen);
      setPilot(leerePilotEingabe(zusammen.pilotRichtlinie, heute()));
    } catch (e) {
      if (nr === leseNr.current) m.setFehler(e?.message || "Vertragsdaten konnten nicht geladen werden.");
    } finally {
      if (nr === leseNr.current) setLiest(false);
    }
  };
  const anlegen = () => m.mitCode(async (c) => {
    const r = await SP.vertragAendern({ aktion: "anlegen", raum: neu.raum.trim(), mandantId: neu.mandantId.trim(),
      ...(neu.ref.trim() ? { kaufmaennischeRef: neu.ref.trim() } : {}), zweifaktor: c });
    setWechsel({ nach: "", am: heute(), beginn: "", ende: "", vermerk: "" });
    setNeu({ raum: "", mandantId: "", ref: "" }); await detailNachladen(r.vertrag, r.fristen); m.setHinweis("Vertragsdatensatz angelegt."); await laden();
  });
  const setzen = () => m.mitCode(async (c) => {
    const r = await SP.vertragAendern({ aktion: "wechseln", raum: detail.raum, mandantId: detail.mandantId, nach: wechsel.nach, am: wechsel.am,
      vermerk: wechsel.vermerk.trim(), ...(wechsel.nach === "aktiv" && !detail.vertragsbeginn ? { vertragsbeginn: wechsel.beginn } : {}),
      ...(wechsel.nach === "gekuendigt" ? { vertragsendeAm: wechsel.ende } : {}), zweifaktor: c });
    await detailNachladen(r.vertrag, r.fristen); setWechsel({ nach: "", am: heute(), beginn: "", ende: "", vermerk: "" }); m.setHinweis(`Status: ${STATUS_TEXT[r.vertrag.status]}.`); await laden();
  });
  const richtlinieSpeichern = () => m.mitCode(async (c) => {
    const pilotRichtlinie = {
      mandantId: detail.mandantId,
      hauptkontakt: { id: pilot.hkId.trim(), kanal: pilot.hkKanal, ...(pilot.hkRef.trim() ? { adresseRef: pilot.hkRef.trim() } : {}) },
      vertretung: { id: pilot.vtId.trim(), kanal: pilot.vtKanal, ...(pilot.vtRef.trim() ? { adresseRef: pilot.vtRef.trim() } : {}) },
      vertragsempfaenger: {
        id: pilot.veId.trim(),
        kanal: pilot.veKanal,
        ...(pilot.veRef.trim() ? { adresseRef: pilot.veRef.trim() } : {}),
        ausdruecklichBenannt: true,
        getrenntVonRechnungsempfaenger: pilot.veGetrennt,
        benanntAm: pilot.veBenanntAm,
        benanntDurch: pilot.veBenanntDurch.trim(),
      },
      exportberechtigte: personenSpeichern(pilot.exportListe),
      loeschberechtigte: personenSpeichern(pilot.loeschListe),
      zweiterKontaktwegKanal: pilot.zweiterKontaktwegKanal,
      exportUebergabe: pilot.uebergabeModus === "verschluesseltes_archiv"
        ? {
          modus: "verschluesseltes_archiv",
          verschluesselung: pilot.verschluesselung,
          archivUebermittlungsKanal: pilot.archivKanal,
          passwortUebermittlungsKanal: pilot.passwortKanal,
          passwortGetrennterWeg: pilot.passwortGetrennterWeg,
        }
        : { modus: "centric_download" },
    };
    const r = await SP.vertragAendern({
      aktion: "richtlinie",
      raum: detail.raum,
      mandantId: detail.mandantId,
      pilotRichtlinie,
      vermerk: pilot.vermerk.trim(),
      zweifaktor: c,
    });
    await detailNachladen(r.vertrag, r.fristen);
    m.setHinweis("Pilot-Richtlinie gespeichert.");
    await laden();
  });
  const pilotBereit = pilot.hkId.trim() && pilot.vtId.trim() && pilot.veId.trim() && pilot.veGetrennt
    && pilot.veBenanntDurch.trim() && personenBereit(pilot.exportListe)
    && personenBereit(pilot.loeschListe) && pilot.vermerk.trim().length >= 5
    && (pilot.uebergabeModus !== "verschluesseltes_archiv" || (pilot.passwortGetrennterWeg && pilot.archivKanal !== pilot.passwortKanal));
  const moeglich = detail ? FOLGE[detail.status] || [] : [];
  return (
    <Card style={{ marginBottom: 20 }} data-vertragsdaten="">
      <CardHead right={<Pill size="sm">{vertraege.length} Verträge</Pill>}>Vertragsdaten je Kundenbetrieb</CardHead>
      <div style={{ padding: "0 var(--pad-x) 18px", display: "grid", gap: 14 }}>
        <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Kaufmännischer Stand je Betrieb, getrennt von Dienstplan- und Beschäftigtendaten. Jeder Übergang braucht einen Vermerk
          (5 bis 200 Zeichen, keine Personenangaben) und einen frischen Code. {S9}
        </div>
        {m.codeFeld}
        <Fehler text={fehler} />
        {m.hinweis && <div role="status" style={{ fontSize: 14 }}>{m.hinweis}</div>}
        {liest && <div role="status">Vertragsdaten werden geladen …</div>}
        <Unterauftraege u={daten.unterauftraege} />
        {daten.unlesbar ? <div style={{ fontSize: 13.5, color: C.warn }}>{daten.unlesbar} Datensatz/Datensätze nicht unversehrt; nichts wird überschrieben.</div> : null}
        {vertraege.length === 0 ? <Leer titel="Noch kein Vertragsdatensatz" text="Unten einen Betrieb anlegen." /> : (
          <ul aria-label="Verträge" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
            {vertraege.map((v) => (
              <li key={`${v.raum}/${v.mandantId}`} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 0", borderTop: `1px solid ${C.lineSoft}` }}>
                <span style={{ fontSize: 14, fontWeight: 550 }}>{v.raum} / {v.mandantId}</span>
                <Pill size="sm">{STATUS_TEXT[v.status] || v.status}</Pill>
                <Btn size="sm" kind="quiet" style={{ marginLeft: "auto" }} disabled={m.laeuft} onClick={() => oeffnen(v)} aria-label={`Vertrag ${v.raum} ${v.mandantId} öffnen`}>Öffnen</Btn>
              </li>))}
          </ul>)}
        {detail && (
          <section aria-label="Vertragsdatensatz" style={{ display: "grid", gap: 12, paddingTop: 12, borderTop: `1px solid ${C.lineSoft}` }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>{detail.raum} / {detail.mandantId}: {STATUS_TEXT[detail.status]}</div>
            <ol aria-label="Historie" style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 4, fontSize: 13.5 }}>
              {(Array.isArray(detail.historie) ? detail.historie : []).filter((e) => e && typeof e === "object").map((e) => (
                <li key={e.nr}>{e.am}: {e.von ? `${STATUS_TEXT[e.von]} → ` : ""}{STATUS_TEXT[e.nach]} ({e.durch}){e.vermerk ? ` — ${e.vermerk}` : ""}</li>))}
            </ol>
            <Laufzeit l={detail.laufzeit} />
            <Preisankuendigung p={detail.preisankuendigung} />
            <Zahlung z={detail.zahlung} />
            <Erklaerungen liste={detail.erklaerungen} />
            <Buchungen liste={detail.buchungen} label="Buchungen und Anfragen der Leitung" />
            <Fristen f={detail.fristen} vertrag={detail} />
            {detail.exportstand && <>
              <Exportantrag stand={detail.exportstand} />
              <ExportverlaengerungKarte key={JSON.stringify([detail.raum,detail.mandantId])}
                raumVorgabe={detail.raum} mandantIdVorgabe={detail.mandantId}
                akt={{gebunden:true, melde: text => m.setHinweis(text), gespeichert: async () => {
                  const nr = leseNr.current;
                  try {
                    const neu = await einzelvertrag(detail);
                    if (nr === leseNr.current) setDetail(alt => alt === detail ? neu : alt);
                  } catch {
                    if (nr === leseNr.current) m.setFehler("Entscheidung gespeichert. Bitte die Vertragsansicht erneut öffnen.");
                  }
                }}} />
            </>}
            {["vertragsende", "abwicklung", "pruefung"].includes(detail.status) && (
              <div role="note" data-s9-hinweis="">{S9} Vor dem Abschluss den Datenexport über die Betriebsleitung sichern (kein automatischer Löschlauf).</div>)}
            {moeglich.length === 0 ? <div style={{ fontSize: 13.5, color: C.dim }}>{detail.status === "abgeschlossen" ? "Abgeschlossen; kein weiterer Übergang." : "Kein weiterer Übergang verfügbar."}</div> : (
              <div style={{ display: "grid", gap: 10 }}>
                <Field label="Nächster Status"><Sel value={wechsel.nach} onChange={(e) => setWechsel({ ...wechsel, nach: e.target.value })}>
                  <option value="">bitte wählen</option>
                  {moeglich.map((k) => <option key={k} value={k}>{STATUS_TEXT[k]}</option>)}</Sel></Field>
                <Field label="Datum des Übergangs"><Inp type="date" value={wechsel.am} onChange={(e) => setWechsel({ ...wechsel, am: e.target.value })} style={{ maxWidth: 200 }} /></Field>
                {wechsel.nach === "aktiv" && !detail.vertragsbeginn && (
                  <Field label="Vertragsbeginn"><Inp type="date" value={wechsel.beginn} onChange={(e) => setWechsel({ ...wechsel, beginn: e.target.value })} style={{ maxWidth: 200 }} /></Field>)}
                {wechsel.nach === "gekuendigt" && (
                  <Field label="Vertragsende"><Inp type="date" value={wechsel.ende} onChange={(e) => setWechsel({ ...wechsel, ende: e.target.value })} style={{ maxWidth: 200 }} /></Field>)}
                <Field label="Vermerk (Pflicht)" hint="Sachlich, ohne Namen und Adressen (5 bis 200 Zeichen).">
                  <Inp value={wechsel.vermerk} maxLength={200} onChange={(e) => setWechsel({ ...wechsel, vermerk: e.target.value })} /></Field>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <Btn kind="primary" disabled={m.laeuft || !wechsel.nach || wechsel.vermerk.trim().length < 5} onClick={setzen}>Übergang setzen</Btn></div>
              </div>)}
            {detail.status !== "abgeschlossen" && (
              <details data-pilot-richtlinie="">
                <summary>Pilot-Richtlinie (#28–#32): Vertragsempfänger, Berechtigte & 2. Kontaktweg</summary>
                <div role="region" aria-label="Pilot-Richtlinie bearbeiten">
                  <p>Neutrale Kennungen und Verweise (keine Passwörter oder Klartext-Geheimnisse speichern). Download in CENTRIC bleibt bevorzugt.</p>
                  <Field label="Hauptkontakt (Kennung)"><Inp value={pilot.hkId} maxLength={120} onChange={(e) => setPilot({ ...pilot, hkId: e.target.value })} /></Field>
                  <Field label="Hauptkontakt (Kanal)"><Sel value={pilot.hkKanal} onChange={(e) => setPilot({ ...pilot, hkKanal: e.target.value })}>
                    {PILOT_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}</Sel></Field>
                  <Field label="Hauptkontakt (Referenz, optional)"><Inp value={pilot.hkRef} maxLength={160} onChange={(e) => setPilot({ ...pilot, hkRef: e.target.value })} /></Field>
                  <Field label="Vertretung (Kennung)"><Inp value={pilot.vtId} maxLength={120} onChange={(e) => setPilot({ ...pilot, vtId: e.target.value })} /></Field>
                  <Field label="Vertretung (Kanal)"><Sel value={pilot.vtKanal} onChange={(e) => setPilot({ ...pilot, vtKanal: e.target.value })}>
                    {PILOT_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}</Sel></Field>
                  <Field label="Vertretung (Referenz, optional)"><Inp value={pilot.vtRef} maxLength={160} onChange={(e) => setPilot({ ...pilot, vtRef: e.target.value })} /></Field>
                  <Field label="Separater Vertragsempfänger (Kennung)"><Inp value={pilot.veId} maxLength={120} onChange={(e) => setPilot({ ...pilot, veId: e.target.value })} /></Field>
                  <Field label="Vertragsempfänger (Kanal)"><Sel value={pilot.veKanal} onChange={(e) => setPilot({ ...pilot, veKanal: e.target.value })}>
                    {PILOT_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}</Sel></Field>
                  <Field label="Vertragsempfänger (Referenz, optional)"><Inp value={pilot.veRef} maxLength={160} onChange={(e) => setPilot({ ...pilot, veRef: e.target.value })} /></Field>
                  <Field label="Vertragsempfänger benannt durch"><Inp value={pilot.veBenanntDurch} maxLength={120} onChange={(e) => setPilot({ ...pilot, veBenanntDurch: e.target.value })} /></Field>
                  <Field label="Vertragsempfänger benannt am"><Inp type="date" value={pilot.veBenanntAm} onChange={(e) => setPilot({ ...pilot, veBenanntAm: e.target.value })} /></Field>
                  <label><input type="checkbox" checked={pilot.veGetrennt} onChange={(e) => setPilot({ ...pilot, veGetrennt: e.target.checked })} /> Vertragsempfänger ist ausdrücklich vom Rechnungsempfänger getrennt</label>
                  <PilotBerechtigte titel="Exportberechtigte Person" liste={pilot.exportListe} kanaele={PILOT_KANAELE}
                    heute={heute} setzen={(exportListe) => setPilot({ ...pilot, exportListe })} />
                  <PilotBerechtigte titel="Löschberechtigte Person" liste={pilot.loeschListe} kanaele={PILOT_KANAELE}
                    heute={heute} setzen={(loeschListe) => setPilot({ ...pilot, loeschListe })} />
                  <Field label="Standard für 2. Kontaktweg"><Sel value={pilot.zweiterKontaktwegKanal} onChange={(e) => setPilot({ ...pilot, zweiterKontaktwegKanal: e.target.value })}>
                    {ZWEITER_WEG_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}</Sel></Field>
                  <Field label="Export-Übergabeweg"><Sel value={pilot.uebergabeModus} onChange={(e) => setPilot({ ...pilot, uebergabeModus: e.target.value })}>
                    <option value="centric_download">Download in CENTRIC (bevorzugt)</option>
                    <option value="verschluesseltes_archiv">Verschlüsseltes Archiv (Passwort getrennt)</option></Sel></Field>
                  {pilot.uebergabeModus === "verschluesseltes_archiv" && (<>
                    <Field label="Archiv-Verschlüsselung"><Sel value={pilot.verschluesselung} onChange={(e) => setPilot({ ...pilot, verschluesselung: e.target.value })}>
                      {ARCHIV_FORMATE.map((f) => <option key={f} value={f}>{f}</option>)}</Sel></Field>
                    <Field label="Archiv-Übermittlungskanal"><Sel value={pilot.archivKanal} onChange={(e) => setPilot({ ...pilot, archivKanal: e.target.value })}>
                      {PILOT_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}</Sel></Field>
                    <Field label="Passwort-Übermittlungskanal (getrennt)"><Sel value={pilot.passwortKanal} onChange={(e) => setPilot({ ...pilot, passwortKanal: e.target.value })}>
                      {PILOT_KANAELE.map((k) => <option key={k} value={k}>{k}</option>)}</Sel></Field>
                    <label><input type="checkbox" checked={pilot.passwortGetrennterWeg} onChange={(e) => setPilot({ ...pilot, passwortGetrennterWeg: e.target.checked })} /> Passwort wird über einen getrennten Kanal übermittelt (niemals hier speichern)</label>
                  </>)}
                  <Field label="Vermerk zur Pilot-Richtlinie (Pflicht)" hint="Sachlich, ohne Adressen oder Personenangaben (5 bis 200 Zeichen).">
                    <Inp value={pilot.vermerk} maxLength={200} onChange={(e) => setPilot({ ...pilot, vermerk: e.target.value })} /></Field>
                  <Btn kind="primary" disabled={m.laeuft || !pilotBereit} onClick={richtlinieSpeichern}>Pilot-Richtlinie speichern</Btn>
                </div>
              </details>
            )}
          </section>)}
        <section aria-label="Vertragsdatensatz anlegen" style={{ display: "grid", gap: 10, paddingTop: 12, borderTop: `1px solid ${C.lineSoft}` }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>Betrieb anlegen (Testbetrieb)</div>
          <Field label="Raum (Kennung)"><Inp value={neu.raum} maxLength={120} onChange={(e) => setNeu({ ...neu, raum: e.target.value })} /></Field>
          <Field label="Betrieb (Kennung)"><Inp value={neu.mandantId} maxLength={120} onChange={(e) => setNeu({ ...neu, mandantId: e.target.value })} /></Field>
          <Field label="Kaufmännische Referenz (optional)" hint="Nur eine neutrale Kennung, keine Namen."><Inp value={neu.ref} maxLength={80} onChange={(e) => setNeu({ ...neu, ref: e.target.value })} /></Field>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Btn kind="primary" disabled={m.laeuft || liest || !neu.raum.trim() || !neu.mandantId.trim()} onClick={anlegen}>Anlegen</Btn></div>
        </section>
      </div>
    </Card>);
}

const LEER_ANTRAG = { name: "", status: "vorlaeufig", monate: "", gueltigAb: "", begruendung: "", quelle: "", fundstelle: "", fassung: "", geprueftAm: "" };

/** @param {{ vorgabe?: any, vorschauVorgabe?: any, antragVorgabe?: string, fehlerVorgabe?: string }} p Vorgaben nur für die Prüfung (serverseitiges Rendern) */
export function RegelregisterKarte({ vorgabe, vorschauVorgabe, antragVorgabe, fehlerVorgabe } = {}) {
  const [daten, setDaten] = useState(vorgabe === undefined ? undefined : vorgabe);
  const [a, setA] = useState(antragVorgabe ? { ...LEER_ANTRAG, name: antragVorgabe } : LEER_ANTRAG);
  const [vorschau, setVorschau] = useState(vorschauVorgabe || null);
  const m = useMitCode();
  const laden = async () => {
    try { setDaten(await SP.regelregisterLesen()); }
    catch (e) { m.setFehler(e?.message || "Aufbewahrungsregister konnte nicht geladen werden."); setDaten({ regeln: [], historie: [], loeschwirkung: { freigegeben: false } }); }
  };
  useEffect(() => { if (vorgabe === undefined) laden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (daten === null || daten === undefined) return null;
  const regeln = Array.isArray(daten.regeln) ? daten.regeln.filter((r) => r && typeof r === "object") : [];
  const historie = Array.isArray(daten.historie) ? daten.historie.filter((e) => e && typeof e === "object") : [];
  const fehler = m.fehler || fehlerVorgabe || null;
  const aendere = (teil) => { setA({ ...a, ...teil, ...(teil.name !== undefined && teil.name !== a.name ? { monate: "" } : {}) }); setVorschau(null); };
  const hatFristFeld = FRIST_REGELN.includes(a.name);
  const antrag = () => ({ name: a.name, status: a.status, gueltigAb: a.gueltigAb, begruendung: a.begruendung.trim(),
    ...(hatFristFeld && a.monate !== "" ? { monate: Number(a.monate) } : {}),
    ...(a.quelle || a.fundstelle || a.fassung || a.geprueftAm ? { rechtsgrundlage: { quelle: a.quelle.trim(), fundstelle: a.fundstelle.trim(), fassung: a.fassung.trim(), geprueftAm: a.geprueftAm } } : {}) });
  const zeigen = () => m.mitCode(async (c) => {
    const r = await SP.regelregisterAendern({ aktion: "vorschau", antrag: antrag(), zweifaktor: c });
    setVorschau(r.vorschau);
  });
  const eintragen = () => m.mitCode(async (c) => {
    try {
      const r = await SP.regelregisterAendern({ aktion: "aendern", antrag: antrag(), vorschauHash: vorschau.hash, zweifaktor: c });
      setVorschau(null); setA(LEER_ANTRAG); m.setHinweis(`Fassung ${r.version.nr} eingetragen, gültig ab ${r.version.gueltigAb}. Sie wirkt nicht auf den Löschlauf.`); await laden();
    } catch (e) {
      if (e && (e.code === "VORSCHAU_ABWEICHEND" || e.code === "VORSCHAU_FEHLT")) setVorschau(null);
      throw e;
    }
  });
  const bereit = a.name && a.gueltigAb && a.begruendung.trim().length >= 20;
  return (
    <Card style={{ marginBottom: 20 }} data-regelregister="">
      <CardHead right={<Pill size="sm" tone={daten.loeschwirkung && daten.loeschwirkung.freigegeben ? "warn" : undefined}>
        {daten.loeschwirkung && daten.loeschwirkung.freigegeben ? "Löschwirkung freigegeben" : "ohne Löschwirkung"}</Pill>}>Aufbewahrungsregister</CardHead>
      <div style={{ padding: "0 var(--pad-x) 18px", display: "grid", gap: 14 }}>
        <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Das Register wirkt nicht auf den Löschlauf: Eine Fassung löscht nichts. Hier wird keine Frist festgelegt; eine Änderung betrifft
          Status und Gültigkeit mit Begründung und Rechtsgrundlage und gilt frühestens nach {daten.karenzTage || 30} Tagen.
        </div>
        <Fehler text={fehler} />
        {m.hinweis && <div role="status" style={{ fontSize: 14 }}>{m.hinweis}</div>}
        {regeln.length === 0 ? <Leer titel="Keine Regeln" text="Das Register liefert keine Regeln." /> : (
          <ul aria-label="Regeln" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
            {regeln.map((r) => (
              <li key={r.name} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 0", borderTop: `1px solid ${C.lineSoft}` }}>
                <span style={{ fontSize: 14, fontWeight: 550 }}>{r.name}</span>
                <span style={{ fontSize: 13, color: C.dim }}>{r.regelId}</span>
                <Pill size="sm">Tafel: {r.tafelStatus}</Pill>
                <span style={{ fontSize: 13, color: C.dim }}>{r.versionen} Fassungen{r.wirksam ? `, wirksam: ${r.wirksam.status}` : ""}{r.geplant ? `, geplant ab ${r.geplant.gueltigAb}` : ""}</span>
                <Btn size="sm" kind="quiet" style={{ marginLeft: "auto" }} onClick={() => aendere({ name: r.name })} aria-label={`Änderung für ${r.name} vorschlagen`}>Änderung vorschlagen</Btn>
              </li>))}
          </ul>)}
        {a.name && (
          <section aria-label="Änderung vorschlagen" style={{ display: "grid", gap: 10, paddingTop: 12, borderTop: `1px solid ${C.lineSoft}` }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>Änderung: {a.name}</div>
            <Field label="Status" hint="Bestätigen verlangt eine dokumentierte Rechtsgrundlage."><Sel value={a.status} onChange={(e) => aendere({ status: e.target.value })}>
              <option value="vorlaeufig">vorläufig</option><option value="bestaetigt">bestätigt</option></Sel></Field>
            <Field label="Gültig ab"><Inp type="date" value={a.gueltigAb} onChange={(e) => aendere({ gueltigAb: e.target.value })} style={{ maxWidth: 200 }} /></Field>
            {hatFristFeld && (
              <Field label="Regelfrist in Monaten (optional)" hint="Nur als Untergrenze für Plandaten (mind. 24), Stammdaten und Gründe (1–600).">
                <Inp type="number" min={a.name === "plandaten" ? 24 : 1} max={600} step="1" value={a.monate}
                  onChange={(e) => aendere({ monate: e.target.value })} /></Field>)}
            <Field label="Begründung (Pflicht)" hint="20 bis 500 Zeichen."><Inp value={a.begruendung} maxLength={500} onChange={(e) => aendere({ begruendung: e.target.value })} /></Field>
            <Field label="Rechtsgrundlage: Quelle"><Inp value={a.quelle} maxLength={200} onChange={(e) => aendere({ quelle: e.target.value })} /></Field>
            <Field label="Rechtsgrundlage: Fundstelle"><Inp value={a.fundstelle} maxLength={200} onChange={(e) => aendere({ fundstelle: e.target.value })} /></Field>
            <Field label="Rechtsgrundlage: Fassung"><Inp value={a.fassung} maxLength={100} onChange={(e) => aendere({ fassung: e.target.value })} /></Field>
            <Field label="Rechtsgrundlage: geprüft am"><Inp type="date" value={a.geprueftAm} onChange={(e) => aendere({ geprueftAm: e.target.value })} style={{ maxWidth: 200 }} /></Field>
            {m.codeFeld}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <Btn kind="quiet" onClick={() => { setA(LEER_ANTRAG); setVorschau(null); }}>Verwerfen</Btn>
              <Btn disabled={m.laeuft || !bereit} onClick={zeigen}>Auswirkungen ansehen</Btn>
              <Btn kind="primary" disabled={m.laeuft || !bereit || !vorschau} onClick={eintragen}>Eintragen</Btn>
            </div>
            {vorschau && (
              <div role="status" aria-label="Auswirkungsvorschau" style={{ fontSize: 13.5, lineHeight: 1.55 }}>
                Am {vorschau.tag}: {vorschau.zusaetzlich} Einträge zusätzlich fällig, {vorschau.entfaellt} entfallen, in {vorschau.betriebe} Betrieben
                ({vorschau.raeume} Räume{vorschau.uebersprungen ? `, ${vorschau.uebersprungen} übersprungen` : ""}).{" "}
                {vorschau.sperrenErhoben === true
                  ? `Durch Sperren zurückgehalten: ${vorschau.durchSperreZurueck ?? 0}.`
                  : "Durch Sperren zurückgehalten: nicht erhoben."}{" "}
                Nur Zahlen; keine Wirkung auf den Löschlauf.
              </div>)}
          </section>)}
        <section aria-label="Historie" style={{ display: "grid", gap: 6, paddingTop: 12, borderTop: `1px solid ${C.lineSoft}` }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>Historie</div>
          {historie.length === 0 ? <div style={{ fontSize: 13.5, color: C.dim }}>Noch keine Änderung.</div> : (
            <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 4, fontSize: 13.5 }}>
              {historie.map((e) => <li key={e.nr}>{e.am}: {e.regel}, Fassung {e.version}, {e.status}, gültig ab {e.gueltigAb}</li>)}
            </ol>)}
        </section>
      </div>
    </Card>);
}

/* --------------------------------------------------------------------------
   IDENTITÄTSKLÄRUNG DER LEITUNGEN (Entscheidung 12.12.2026 19:00 Nr. 6, Nachtrag: Variante A) — ohne Schalter.
   Je Betrieb die aktiven Leitungspersonen mit Zugang: geklärt (Art, Datum) oder offen mit Grund (nie bestätigt, Name
   geändert, neuer Zugang, zurückgenommen). Bestätigen mit einer Art aus der festen Auswahl und frischem Code; kein Freitext,
   kein Dokument, keine Ausweisdaten. Zurücknehmen ebenso mit frischem Code. Der Server prüft alles (daten.mjs).
   Auch Betriebe in eigenen Räumen (Selbststart): Der Raum kommt aus der Liste des Servers und geht unverändert zurück;
   dort nur Betriebe mit offener oder erledigter Klärung und nur Leitungsnamen. Nicht prüfbare Räume stehen als Hinweis.
   Wie die Betreiberfreigabe (W72): Die Liste nennt keine Namen — nur Betrieb und Zahl offener Klärungen. Namen, Stände und
   Verknüpfungen zeigt erst das Öffnen EINES Betriebs mit frischem Code; Bestätigen, Zurücknehmen und Trennen liefern die
   Ansicht gleich mit (kein erneutes Öffnen, kein zweiter Code).
   -------------------------------------------------------------------------- */
/** @param {{ vorgabe?: any, api?: any }} p Vorgabe nur für die Prüfung (serverseitiges Rendern) */
export function Identitaetsklaerung({ vorgabe, api = SP } = {}) {
  const [daten, setDaten] = useState(vorgabe === undefined ? undefined : vorgabe);
  /* Der geöffnete Betrieb (Namen erst hier); nie aus der Liste. */
  const [auf, setAuf] = useState(vorgabe && vorgabe.geoeffnet ? vorgabe.geoeffnet : null);
  const [code, setCode] = useState("");
  const [art, setArt] = useState({});
  const [fehler, setFehler] = useState(null);
  const [hinweis, setHinweis] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  /* Die Knöpfe stehen oft weit unter der Meldung (Telefon): Meldung in den Blick holen. */
  const meldung = useRef(null);
  useEffect(() => { if (fehler || hinweis) meldung.current?.scrollIntoView({ block: "center" }); }, [fehler, hinweis]);

  const laden = async () => {
    try { setDaten(await api.identitaetsklaerungen()); }
    catch (e) { setFehler(e?.message || "Identitätsklärungen konnten nicht geladen werden."); setDaten({ betriebe: [], arten: {} }); }
  };
  useEffect(() => { if (vorgabe === undefined) laden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (daten === null || daten === undefined) return null;
  const betriebe = Array.isArray(daten.betriebe) ? daten.betriebe.filter((b) => b && typeof b === "object") : [];
  const arten = daten.arten && typeof daten.arten === "object" ? daten.arten : {};
  const offenGesamt = betriebe.reduce((n, b) => n + (Number(b?.offen) || 0), 0);
  const nichtPruefbar = Array.isArray(daten.nichtPruefbar) ? daten.nichtPruefbar : [];
  const wo = (b) => (b.fremd ? { raum: b.raum } : {});
  const bk = (b) => `${b.fremd ? b.raum : ""}:${b.mandantId}`;

  const oeffnen = async (b) => {
    const c = code.trim();
    setFehler(null); setHinweis(null);
    if (!c) { setFehler("Bitte zuerst den aktuellen Code aus der Authenticator-App eingeben."); return; }
    setLaeuft(true);
    try {
      const d = await api.identitaetOeffnen({ ...wo(b), mandantId: b.mandantId, zweifaktor: c });
      setAuf(d.betrieb || null);
    } catch (e) { setFehler(e.message); setAuf(null); } finally { setCode(""); setLaeuft(false); }
  };

  const senden = async (b, l, aktion) => {
    const c = code.trim();
    setFehler(null); setHinweis(null);
    if (!c) { setFehler("Bitte zuerst den aktuellen Code aus der Authenticator-App eingeben."); return; }
    const gewaehlt = art[`${bk(b)}:${l.person}`] || "";
    if (aktion === "bestaetigen" && !gewaehlt) { setFehler("Bitte die Art des Nachweises wählen."); return; }
    setLaeuft(true);
    try {
      const d = await api.identitaetKlaeren({ ...wo(b), mandantId: b.mandantId, person: l.person, aktion, zweifaktor: c,
        ...(aktion === "bestaetigen" ? { art: gewaehlt } : {}) });
      setAuf(d && d.betrieb ? d.betrieb : null);
      setHinweis(aktion === "bestaetigen" ? `Identität von ${l.name} bestätigt.` : `Bestätigung für ${l.name} zurückgenommen.`);
      await laden();
    } catch (e) { setFehler(e.message); } finally { setCode(""); setLaeuft(false); }
  };

  const trennen = async (b, v, aktion) => {
    const c = code.trim();
    setFehler(null); setHinweis(null);
    if (!c) { setFehler("Bitte zuerst den aktuellen Code aus der Authenticator-App eingeben."); return; }
    const gewaehlt = art[`${bk(b)}:${v.a}|${v.b}`] || "";
    if (aktion === "trennen" && !gewaehlt) { setFehler("Bitte die Art des Nachweises wählen."); return; }
    setLaeuft(true);
    try {
      const d = await api.personenTrennen({ ...wo(b), mandantId: b.mandantId, a: v.a, b: v.b, aktion, zweifaktor: c,
        ...(aktion === "trennen" ? { art: gewaehlt } : {}) });
      setAuf(d && d.betrieb ? d.betrieb : null);
      setHinweis(aktion === "trennen" ? `${v.aName} und ${v.bName} als verschiedene Personen festgestellt.`
        : `Trennung von ${v.aName} und ${v.bName} zurückgenommen.`);
      await laden();
    } catch (e) { setFehler(e.message); } finally { setCode(""); setLaeuft(false); }
  };

  return (
    <Card style={{ marginBottom: 20 }} data-identitaetsklaerung="">
      <CardHead right={<Pill size="sm" tone={offenGesamt ? "warn" : undefined}>{offenGesamt} offen</Pill>}>
        Identitätsklärung der Leitungen</CardHead>
      <div style={{ padding: "0 var(--pad-x) 18px", display: "grid", gap: 14 }}>
        <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          Eine Zustimmung einer weiteren Leitung zählt nur zwischen Leitungspersonen, deren Identität hier bestätigt ist.
          Offen wird eine Klärung bei einer neuen Leitung, einem neuen Zugang oder einem geänderten Namen — die
          Personalnummer spielt keine Rolle. Gespeichert werden nur die Art des Nachweises, das Datum und wer bestätigt hat;
          keine Kopie, keine Ausweisnummer. Die Liste nennt keine Namen; die Leitungen eines Betriebs zeigt erst das Öffnen,
          mit einem frischen Code.
        </div>
        <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Für Öffnen, Bestätigen und Zurücknehmen je ein neuer Code.">
          <Inp {...CODEFELD} value={code} maxLength={16} onChange={(e) => setCode(e.target.value)} placeholder="6-stelliger Code"
            style={{ maxWidth: 220 }} /></Field>
        {(fehler || hinweis) && <div ref={meldung}>
          {fehler && <div role="alert" style={{ padding: "13px 16px", borderRadius: "var(--v4-r-mittel)", background: C.dangerLight,
            color: C.danger, fontSize: 13.5, lineHeight: 1.5 }}>{fehler}</div>}
          {hinweis && <div role="status" style={{ fontSize: 14 }}>{hinweis}</div>}
        </div>}
        {nichtPruefbar.length > 0 && <ul aria-label="Nicht prüfbar" style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: C.danger, lineHeight: 1.5 }}>
          {nichtPruefbar.map((x, i) => <li key={i}>{x.eigen ? "Eigener Raum" : x.betrieb || x.raum || "Räume"}: {x.grund}</li>)}
        </ul>}
        {!betriebe.length ? (
          <Leer titel="Keine Leitung mit Zugang" text="Sobald eine Leitung einen Zugang hat, erscheint sie hier zur Klärung." />
        ) : betriebe.map((eintrag) => { const b = auf && bk(auf) === bk(eintrag) ? auf : null; return (
          <section key={bk(eintrag)} aria-label={`Betrieb ${eintrag.betrieb || eintrag.mandantId}`} style={{ display: "grid", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ fontSize: 14, fontWeight: 550 }}>{eintrag.betrieb || eintrag.mandantId}</span>
              <Pill size="sm" tone={(b || eintrag).offen ? "warn" : undefined}>{(b || eintrag).offen} offen</Pill>
              {eintrag.fremd && <Pill size="sm">eigener Raum des Betriebs</Pill>}
              {!b && <Btn size="sm" kind="quiet" disabled={laeuft} onClick={() => oeffnen(eintrag)}
                aria-label={`Betrieb ${eintrag.betrieb || eintrag.mandantId} öffnen`}>Öffnen</Btn>}
              {b && <Btn size="sm" kind="quiet" onClick={() => setAuf(null)}
                aria-label={`Betrieb ${eintrag.betrieb || eintrag.mandantId} schließen`}>Schließen</Btn>}
            </div>
            {b && <ul aria-label={`Leitungen ${b.betrieb || b.mandantId}`} style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
              {b.leitungen.map((l) => (
                <li key={l.person} data-stand={l.stand} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
                  padding: "10px 0", borderTop: `1px solid ${C.lineSoft}` }}>
                  <span style={{ fontSize: 14, fontWeight: 550 }}>{l.name}</span>
                  <Pill size="sm" tone={l.stand === "geklaert" ? undefined : "warn"}>{l.stand === "geklaert" ? "geklärt" : "offen"}</Pill>
                  <span style={{ fontSize: 13, color: C.dim }}>
                    {l.stand === "geklaert" ? `${arten[l.art] || l.art} · ${String(l.am || "").slice(0, 10)}` : l.grund}
                    {l.gleicherName ? " · Achtung: gleicher Name wie eine weitere Leitung dieses Betriebs" : ""}</span>
                  <span style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {l.stand !== "geklaert" && <Sel value={art[`${bk(b)}:${l.person}`] || ""} aria-label={`Nachweis für ${l.name}`}
                      onChange={(e) => setArt({ ...art, [`${bk(b)}:${l.person}`]: e.target.value })}>
                      <option value="">Art des Nachweises …</option>
                      {Object.entries(arten).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                    </Sel>}
                    {l.stand !== "geklaert" && <Btn size="sm" disabled={laeuft} onClick={() => senden(b, l, "bestaetigen")}
                      aria-label={`Identität von ${l.name} bestätigen`}>Bestätigen</Btn>}
                    {l.stand === "geklaert" && <Btn size="sm" kind="quiet" disabled={laeuft} onClick={() => senden(b, l, "zuruecknehmen")}
                      aria-label={`Bestätigung für ${l.name} zurücknehmen`}>Zurücknehmen</Btn>}
                  </span>
                </li>))}
            </ul>}
            {b && Array.isArray(b.verknuepfungen) && b.verknuepfungen.length > 0 && (
              <ul aria-label={`Verknüpfte Einträge ${b.betrieb || b.mandantId}`} style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
                {b.verknuepfungen.map((v) => {
                  const kz = `${bk(b)}:${v.a}|${v.b}`;
                  return (
                    <li key={kz} data-verknuepfung={v.stand} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
                      padding: "10px 0", borderTop: `1px solid ${C.lineSoft}` }}>
                      <span style={{ fontSize: 14 }}>{v.aName} ↔ {v.bName}</span>
                      <Pill size="sm" tone={v.stand === "getrennt" ? undefined : "warn"}>
                        {v.stand === "getrennt" ? "verschiedene Personen" : "als dieselbe Person verknüpft"}</Pill>
                      <span style={{ fontSize: 13, color: C.dim }}>
                        {v.stand === "getrennt" ? `${arten[v.art] || v.art} · ${String(v.am || "").slice(0, 10)}`
                          : "Gleiche Personalnummer (jetzt oder früher) — zählen füreinander nicht als weitere Leitung."}</span>
                      <span style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {v.stand !== "getrennt" && <Sel value={art[kz] || ""} aria-label={`Nachweis für ${v.aName} und ${v.bName}`}
                          onChange={(e) => setArt({ ...art, [kz]: e.target.value })}>
                          <option value="">Art des Nachweises …</option>
                          {Object.entries(arten).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                        </Sel>}
                        {v.stand !== "getrennt" && <Btn size="sm" disabled={laeuft} onClick={() => trennen(b, v, "trennen")}
                          aria-label={`${v.aName} und ${v.bName} als verschiedene Personen feststellen`}>Verschiedene Personen</Btn>}
                        {v.stand === "getrennt" && <Btn size="sm" kind="quiet" disabled={laeuft} onClick={() => trennen(b, v, "zuruecknehmen")}
                          aria-label={`Trennung von ${v.aName} und ${v.bName} zurücknehmen`}>Zurücknehmen</Btn>}
                      </span>
                    </li>);
                })}
              </ul>)}
          </section>); })}
      </div>
    </Card>);
}
