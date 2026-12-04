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
   ========================================================================== */
import { useState, useEffect } from "react";
import * as SP from "../speicher.js";
import { Card, CardHead, Btn, Pill, Field, Inp, Leer } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { CODEFELD } from "../lib/eingabefelder.js";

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

  const laden = async () => {
    try { setDaten(await SP.lohnfreigabeWartend()); setListeFehlt(false); }
    catch (e) { setFehler(e.message); setListeFehlt(true); setDaten({ vergaben: [] }); }
  };
  useEffect(() => { if (vorgabe === undefined) laden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (daten === null || daten === undefined) return null;
  const vergaben = Array.isArray(daten.vergaben) ? daten.vergaben : [];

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

  return (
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
                <span style={{ fontSize: 13, color: C.dim }}>{kurz(v.kennung)} · seit {String(v.seit || "").slice(0, 10)}</span>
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
    </Card>);
}
