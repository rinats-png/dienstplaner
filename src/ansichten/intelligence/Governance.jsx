/* ==========================================================================
   ERKLÄR- UND ÄNDERUNGSBLATT (WP-I36) — Abschnitt in den Einstellungen für Leitung, Planung und Betriebsrat

   Zeigt, was der Server liefert (server/funktionen/governance.mjs): Angaben über die Systeme und ihre Einstellungen.
   Ohne Freigabe des Servers wird nichts gerendert. Nur Anzeige; kein Netz in dieser Datei.
   ========================================================================== */
import { useEffect, useState } from "react";
import { Card, CardHead } from "../../ui/bausteine.jsx";
import { KiCreditsKarte } from "../../komponenten/ki-credits-karte.jsx";
import { C } from "../../farben.js";
import { fDatum } from "../../lib/datum.js";
import { vertretungText } from "../../lib/rollen.js";
import { governanceLaden, zugangsdaten } from "../../speicher.js";

export const GOVERNANCE_ROLLEN = Object.freeze(["leitung", "planer", "betriebsrat"]);
export const GOVERNANCE_TEXTE = Object.freeze({
  titel: "Intelligence: Erklär- und Änderungsblatt",
  grundsaetze: "So arbeitet es", gewichtung: "Rangfolge des Rechenkerns", funktionen: "Funktionen im Einzelnen",
  gewichteAktiv: "Aktive Reihenfolge der weichen Stufen (Betriebseinstellung planerGewichte)", gewichteWerte: "Gespeicherte Werte",
  aenderungen: "Änderungen an den Einstellungen", keine: "Noch keine Änderung protokolliert.",
  an: "an", aus: "aus", gesperrt: "noch nicht freischaltbar", ausloesen: "Auslösen darf", daten: "Datenarten", keineDaten: "keine Betriebsdaten",
  alias: "Personenbezug: Klarnamen bei erfüllten Schutzbedingungen (kein Modelltraining, 7-Tage-Löschfrist, Interactions-API-Speicherung aus, Missbrauchskontrolle ≤ 55 Tage nur bei Google; Gesundheitsdaten ausnahmslos ausgeschlossen)", ohne: "ohne Personenbezug", eingabe: "mit eingegebenem Text",
});
const ROLLENNAME = Object.freeze({ leitung: "Leitung", planer: "Planung", mitarbeiter: "Beschäftigte", betriebsrat: "Betriebsrat", system: "System" });
const GEWICHT_NAME = Object.freeze({
  sollTreue: "Soll-Vorgaben",
  fairness: "Verteilung der Nachtdienste je Person",
  wunsch: "Wünsche",
  stabilitaet: "Stabilität des Plans",
  besetzung: "Besetzung (ohne Wirkung auf den Stufenvergleich)",
  mehrarbeitScheu: "Mehrarbeit-Scheu (ohne Wirkung auf den Stufenvergleich)",
});
const rolle = (r) => (Object.hasOwn(ROLLENNAME, r) ? ROLLENNAME[r] : "");
const liste = (w) => (Array.isArray(w) ? w : []);

export function GovernanceBlaetter({ blaetter, mandant = null }) {
  const T = GOVERNANCE_TEXTE;
  const e = blaetter && blaetter.erklaerblatt;
  if (!e) return null;
  const kopf = { fontSize: 14, margin: "14px 0 6px", color: C.text };
  return (
    <>
    <Card style={{ marginBottom: 20 }}>
      <CardHead>{T.titel}</CardHead>
      <div style={{ padding: 22, fontSize: 13.5, color: C.dim, lineHeight: 1.55, maxWidth: 760, overflowWrap: "anywhere" }}>
        <p style={{ margin: 0 }}>{blaetter.stand}</p>
        <h2 style={kopf}>{T.grundsaetze}</h2>
        <ul style={{ margin: 0, paddingLeft: 18 }}>{liste(e.grundsaetze).map((s) => <li key={s}>{s}</li>)}</ul>
        <h2 style={kopf}>{T.gewichtung}</h2>
        <ol style={{ margin: 0, paddingLeft: 22 }}>{liste(e.gewichtung && e.gewichtung.stufen).map((s) => <li key={s}>{s}</li>)}</ol>
        {liste(e.gewichtung && e.gewichtung.hinweise).map((s) => <p key={s} style={{ margin: "6px 0 0" }}>{s}</p>)}
        {e.gewichtung && e.gewichtung.optimierungsgewichte && e.gewichtung.optimierungsgewichte.aktiv === true && (
          <div style={{ marginTop: 10 }}>
            <strong style={{ color: C.text }}>{T.gewichteAktiv}</strong>
            <ol style={{ margin: "4px 0 0", paddingLeft: 22 }}>
              {liste(e.gewichtung.optimierungsgewichte.weicheReihenfolge).map((s) => <li key={s}>{s}</li>)}
            </ol>
            <p style={{ margin: "4px 0 0" }}>
              {T.gewichteWerte}: {Object.entries(GEWICHT_NAME)
                .filter(([k]) => e.gewichtung.optimierungsgewichte.werte && Number.isInteger(e.gewichtung.optimierungsgewichte.werte[k]))
                .map(([k, n]) => `${n}: ${e.gewichtung.optimierungsgewichte.werte[k]}`).join(" · ")}
            </p>
          </div>
        )}
        <details style={{ marginTop: 14 }}>
          <summary style={{ cursor: "pointer", minHeight: 24, color: C.text }}>{T.funktionen}</summary>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {liste(e.funktionen).filter((f) => f && typeof f === "object").map((f) => (
              <li key={f.id} style={{ marginBottom: 8 }}>
                <strong style={{ color: C.text }}>{f.id} {f.name}: {f.gesperrt ? T.gesperrt : f.an ? T.an : T.aus}</strong>
                <div>{f.zweck}</div>
                <div>{T.ausloesen}: {vertretungText(liste(f.ausloesen).map(rolle).join(", "), mandant)}</div>
                <div>{T.daten}: {liste(f.daten).join(", ") || T.keineDaten} ({f.personenbezug ? T.alias : T.ohne}{f.eingabetext ? `, ${T.eingabe}` : ""})</div>
              </li>))}
          </ul>
        </details>
        <h2 style={kopf}>{T.aenderungen}</h2>
        {liste(blaetter.aenderungsblatt).filter((a) => a && typeof a === "object").length === 0 ? <p style={{ margin: 0 }}>{T.keine}</p> : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {liste(blaetter.aenderungsblatt).filter((a) => a && typeof a === "object").map((a, i) => (
              <li key={i}>{vertretungText([typeof a.am === "string" && /^\d{4}-\d{2}-\d{2}/.test(a.am) ? fDatum(a.am.slice(0, 10)) : "", rolle(a.vonRolle),
                [a.text, a.funktion, a.wert].filter(Boolean).join(": ")].filter(Boolean).join(" · "), mandant)}</li>))}
          </ul>)}
      </div>
    </Card>
    {blaetter && blaetter.credits ? <KiCreditsKarte credits={blaetter.credits} /> : null}
    </>);
}

/** Andere Rollen und öffentliche Demositzungen fragen den Server gar nicht erst. */
export function Governance({ sitz, laden = governanceLaden, demo = false }) {
  const istDemo = demo === true || !!(sitz && sitz.demo === true)
    || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const r = sitz && sitz.person && sitz.person.rolle ? sitz.person.rolle : sitz && sitz.rolle;
  const mandantId = sitz && sitz.mandant ? sitz.mandant.id ?? null : null;
  const [ergebnis, setErgebnis] = useState({ mandantId: null, daten: null });
  const stand = sitz && sitz.mandant && sitz.mandant.einstellungen ? sitz.mandant.einstellungen.kiSteuerung : null;
  useEffect(() => {
    if (istDemo || !GOVERNANCE_ROLLEN.includes(r)) {
      setErgebnis({ mandantId: null, daten: null });
      return undefined;
    }
    let aktiv = true;
    try {
      Promise.resolve(laden())
        .then((b) => { if (aktiv) setErgebnis({ mandantId, daten: b }); })
        .catch(() => { if (aktiv) setErgebnis({ mandantId, daten: null }); });
    } catch {
      if (aktiv) setErgebnis({ mandantId, daten: null });
    }
    return () => { aktiv = false; };
  }, [laden, r, mandantId, stand, istDemo]);
  if (istDemo) return null;
  const blaetter = ergebnis.mandantId === mandantId ? ergebnis.daten : null;
  return GOVERNANCE_ROLLEN.includes(r) ? <GovernanceBlaetter blaetter={blaetter} mandant={sitz.mandant} /> : null;
}
