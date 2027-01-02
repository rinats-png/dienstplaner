/* ==========================================================================
   URLAUBSANSPRUCH IN DER PERSONALAKTE (Betreiberentscheidung 2026-12-12, 19:00, Abschnitt 4)

   Nur für die Leitung. Zeigt die Rechnung nach §§ 3–6 BUrlG und § 208 SGB IX
   (server/lib/urlaubsanspruch.mjs) samt Herleitung als Vorschlag. Am Urlaubskonto
   ändert sich erst etwas durch „übernehmen“ — und nur für dieses Jahr.
   ========================================================================== */
import { zeitraumImJahr } from "../../server/lib/beschaeftigung.mjs";
import { useEffect, useState } from "react";
import { heute, fKurz } from "../lib/datum.js";
import { urlaubsBerechnung, anspruchImJahr, SBV_FELD, VORURLAUB_FELD, JAHRESANSPRUCH_FELD } from "../../server/lib/urlaubsanspruch.mjs";
import { anspruchVorschlag, urlaubsReferenz } from "../../server/lib/arbeitszeitverteilung.mjs";
import { Field, Inp, Btn } from "../ui/bausteine.jsx";
import { n1 } from "../lib/format.js";
import { C } from "../farben.js";
import { Hinweisband } from "../gestalt/ansichten.jsx";

const zahlOderNull = (s) => { const t = String(s).trim().replace(",", "."); const x = Number(t); return t && Number.isFinite(x) && x >= 0 && x <= 366 ? x : null; };
const tage = (x) => String(Math.round(x * 100) / 100).replace(".", ",");
const ohneSchluessel = (o, k) => { const r = { ...(o || {}) }; delete r[k]; return Object.keys(r).length ? r : null; };

export function UrlaubsanspruchKarte({ sitz, m, p, akt, jahr, onOffen = null }) {
  const vs = anspruchVorschlag(m, p, jahr);
  const sbv = p[SBV_FELD] || null;
  const vorher = p[VORURLAUB_FELD] ? p[VORURLAUB_FELD][String(jahr)] : undefined;
  const [arbeitstage, setArbeitstage] = useState("");
  const [mehr, setMehr] = useState("");
  const [vor, setVor] = useState(typeof vorher === "number" ? String(vorher) : "");
  const [ab, setAb] = useState((sbv && sbv.ab) || "");
  const [bis, setBis] = useState((sbv && sbv.bis) || "");
  const [fehler, setFehler] = useState(/** @type {string | null} */ (null));
  /* Getippt, aber nicht gespeichert: Die Rechnung kennt es noch nicht — nicht übernehmen, beim Schließen nachfragen. */
  const offen = vor.trim().replace(",", ".") !== String(vorher ?? "") || ab !== ((sbv && sbv.ab) || "") || bis !== ((sbv && sbv.bis) || "");
  useEffect(() => { if (onOffen) onOffen(offen); }, [offen]);   // eslint-disable-line react-hooks/exhaustive-deps
  /* Abgeglichen mit server/lib/sicht.mjs (siehtLeitungsfelder): Leitung und Altrolle „kunde“ (gesperrt über anonym-kundenrolle-pin).
     Die Kundenrolle des Zugangs steht im Frontend an sitz.zugangRolle (sitz.rolle unterscheidet nur „betreiber“ vs. „kunde“). */
  if (!sitz || sitz.rolle === "betreiber" || !sitz.person || !["leitung", "kunde"].includes(sitz.person.rolle)
    || (sitz.zugangRolle && !["leitung", "kunde"].includes(sitz.zugangRolle))) return null;

  const n = arbeitstage.trim() ? zahlOderNull(arbeitstage) : vs ? vs.tage : null;
  /* Wiedereintritt: gerechnet wird der Beschäftigungszeitraum des Jahres (neue Wartezeit), nie die Lücke. */
  const zr = zeitraumImJahr(p, jahr);
  const r = urlaubsBerechnung({ jahr, eintritt: zr.eintritt, austritt: zr.austritt, referenz: urlaubsReferenz(m), sbv,
    arbeitstage: n,
    vorurlaub: typeof vorher === "number" ? vorher : null, mehrurlaub: zahlOderNull(mehr), geburtstag: p.geburtstag });
  const uebernommen = p[JAHRESANSPRUCH_FELD] ? p[JAHRESANSPRUCH_FELD][String(jahr)] : undefined;
  const vergangen = jahr < Number(heute().slice(0, 4));
  const stand = anspruchImJahr(p, jahr);
  const imJahrEingetreten = typeof zr.eintritt === "string" && zr.eintritt.slice(0, 4) === String(jahr);
  const sbvSpeichern = () => {
    if (!ab) return setFehler("Bitte angeben, seit wann die Schwerbehinderung anerkannt ist.");
    if (bis && bis < ab) return setFehler("„Bis“ liegt vor „seit“.");
    setFehler(null); akt.setzePerson(p.id, SBV_FELD, bis ? { ab, bis } : { ab });
  };
  const vorSpeichern = () => {
    const x = zahlOderNull(vor);
    if (vor.trim() && x === null) return setFehler("Urlaub vom früheren Arbeitgeber: bitte eine Zahl von 0 bis 366 angeben.");
    setFehler(null); setVor(x === null ? "" : String(x));
    akt.setzePerson(p.id, VORURLAUB_FELD, x === null ? ohneSchluessel(p[VORURLAUB_FELD], String(jahr)) : { ...(p[VORURLAUB_FELD] || {}), [jahr]: x });
  };
  const text = { fontSize: 12.5, color: C.dim, lineHeight: 1.5 };

  return (
    <details data-urlaubsanspruch="">
      <summary style={{ cursor: "pointer", fontSize: 13.5, fontWeight: 600 }}>Urlaubsanspruch {jahr} berechnen (Vorschlag)</summary>
      <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
        <div style={text}>Nur für die Leitung. Gesetzlicher Mindesturlaub (BUrlG), Zusatzurlaub (§ 208 SGB IX) und Mehrurlaub getrennt.
          Nichts wird von selbst geändert.</div>
        {zr.weitere && <Hinweisband role="note">In {jahr} gibt es zwei Beschäftigungszeiträume. Gerechnet ist nur der neue; den Anspruch aus dem früheren bitte getrennt prüfen.</Hinweisband>}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", gap: 12 }}>
          <Field label="Arbeitstage je Woche" hint={vs ? `Leer: ${vs.tage} nach der Arbeitszeitverteilung.` : "Keine Verteilung hinterlegt."}>
            <Inp inputMode="decimal" value={arbeitstage} onChange={(e) => setArbeitstage(e.target.value)} /></Field>
          <Field label="Mehrurlaub in diesem Jahr (Tage)" hint="Nach Vertrag oder Tarif. Leer: nur im ungekürzten Jahr vorbelegt.">
            <Inp inputMode="decimal" value={mehr} onChange={(e) => setMehr(e.target.value)} /></Field>
        </div>
        {(imJahrEingetreten || typeof vorher === "number") && (
          <div data-entwurf="" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))", gap: 12, alignItems: "end" }}>
            <Field label={`Urlaub ${jahr} vom früheren Arbeitgeber (Tage)`} hint="Laut Urlaubsbescheinigung, in Tagen der hiesigen Arbeitswoche (§ 6 BUrlG).">
              <Inp inputMode="decimal" value={vor} onChange={(e) => setVor(e.target.value)} /></Field>
            <Btn size="sm" onClick={vorSpeichern}>Angabe speichern</Btn>
          </div>)}
        <div data-entwurf="" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, alignItems: "end" }}>
          <Field label="Schwerbehinderung anerkannt seit"><Inp type="date" value={ab} onChange={(e) => { setFehler(null); setAb(e.target.value); }} /></Field>
          <Field label="bis (falls befristet)"><Inp type="date" value={bis} onChange={(e) => { setFehler(null); setBis(e.target.value); }} /></Field>
          <Btn size="sm" onClick={sbvSpeichern}>Zeitraum speichern</Btn>
        </div>
        <div style={text}>Nur für den Zusatzurlaub; Grad, Merkzeichen und Bescheid werden nicht erfasst. Nicht bei Gleichstellung.
          Sichtbar nur für die Leitung.
          {sbv && <> <Btn size="sm" kind="quiet" onClick={() => { setAb(""); setBis(""); akt.setzePerson(p.id, SBV_FELD, null); }}>Zeitraum entfernen</Btn></>}</div>
        {fehler && <div role="alert" style={{ color: C.danger, fontSize: 13, fontWeight: 600 }}>{fehler}</div>}

        {r.fehlt ? <div role="status" style={{ ...text, color: C.warn }}>Keine Rechnung möglich: {r.fehlt.join(" ")}</div> : (<>
          <div style={{ fontSize: 13.5 }} role="status">
            <b>Gesetzlich {tage(r.gesetzlich)} Tage</b> (Mindesturlaub {tage(r.mindest)}{r.zusatz ? `, Zusatzurlaub ${tage(r.zusatz)}` : ""})
            {" · "}Mehrurlaub {r.mehr === null ? "offen" : `${tage(r.mehr)} Tage`}
            {r.gesamt !== null && <>{" · "}<b>zusammen {tage(r.gesamt)} Tage</b></>}
          </div>
          <ul style={{ ...text, margin: 0, paddingLeft: 18 }} aria-label="Herleitung">{r.schritte.map((s) => <li key={s}>{s}</li>)}</ul>
          {vs && vs.wechsel && !arbeitstage.trim() && <div style={{ ...text, color: C.warn }}>Die Arbeitstage ändern sich im Jahr: gerechnet ist mit dem ersten Stand. Eine anteilige Rechnung macht CENTRIC nicht — bitte prüfen.</div>}
          {stand !== null && typeof uebernommen !== "number" && n && Math.abs(stand - urlaubsReferenz(m) * n / 5) > 0.01
            && <div style={{ ...text, color: C.warn }}>Hinterlegt sind {n1(stand)} Tage; das weicht vom betrieblichen Referenzwert ab. Ist das individuell vereinbart, bitte den Mehrurlaub entsprechend angeben.</div>}
          <ul style={{ ...text, color: C.warn, margin: 0, paddingLeft: 18 }} aria-label="Hinweise">{r.hinweise.map((s) => <li key={s}>{s}</li>)}</ul>
        </>)}

        <div style={text}>
          Im Urlaubskonto {jahr}: {stand === null ? "nichts hinterlegt" : `${n1(stand)} Tage`}
          {typeof uebernommen === "number" ? " (für dieses Jahr übernommen)" : " (allgemein hinterlegter Anspruch)"}, ohne Übertrag.
          {!vergangen && offen && <b role="status"> Noch nicht gespeicherte Angabe: erst speichern, dann übernehmen.</b>}
          {vergangen && ` Vergangene Jahre bleiben unverändert (heute: ${fKurz(heute())}).`}
        </div>
        {!vergangen && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Btn size="sm" disabled={offen || !!r.fehlt || r.gesamt === null || r.gesamt === uebernommen}
              onClick={() => akt.setzePerson(p.id, JAHRESANSPRUCH_FELD, { ...(p[JAHRESANSPRUCH_FELD] || {}), [jahr]: r.gesamt })}>
              {!r.fehlt && r.gesamt !== null ? `${tage(r.gesamt)} Tage für ${jahr} übernehmen` : "Für das Jahr übernehmen"}</Btn>
            {typeof uebernommen === "number" && <Btn size="sm" kind="quiet"
              onClick={() => akt.setzePerson(p.id, JAHRESANSPRUCH_FELD, ohneSchluessel(p[JAHRESANSPRUCH_FELD], String(jahr)))}>Übernahme zurücknehmen</Btn>}
          </div>)}
      </div>
    </details>
  );
}
