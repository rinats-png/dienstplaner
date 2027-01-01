/* ==========================================================================
   BETREIBER-KOMPONENTE: S-9-ÜBERSICHT & §11-ERSTFREIGABE-VORLAGE

   Zeigt die konsolidierte, rein lesende §11-Erstfreigabe-Vorlage aus
   GET /api/betreiber/s9-erstfreigabe-vorlage:
   - Live-Schalterstände (`CENTRIC_DATENSCHUTZLAUF`,
     `CENTRIC_LOESCHWIRKUNG_FREIGABE`, `CENTRIC_REGELREGISTER_WIRKSAM`)
   - Backup-Staffel Variante 1 (Aufbewahrungsobergrenzen)
   - Acronis-OP-10-Faktenstand (14 Versionen vs. 14 Tage unveränderliche
     Governance-Aufbewahrung; Q4/Q5 ausdrücklich offen)
   - Summen der Regel- und Datenklassen (ohne Kundendokumente oder PII)

   Invarianten:
   - 0 Inline-Styles (keine style-Attribute)
   - 0 Hex-/RGB-Farbliterale, 0 Form-Literale
   - Nutzt ausschließlich bestehende Bausteine und `c15-bgov-*`-Klassen
   ========================================================================== */
import { useCallback, useEffect, useState } from "react";
import * as SP from "../speicher.js";
import { Btn, Card, CardHead, Leer, Pill } from "../ui/bausteine.jsx";
import { betreiberZugangPruefen } from "../lib/betreiber-zugang.js";
import "../crystal15/betreiber-governance.css";

const SCHALTER_META = Object.freeze([
  Object.freeze({ name: "CENTRIC_DATENSCHUTZLAUF", label: "Datenschutz-Aufräumlauf" }),
  Object.freeze({ name: "CENTRIC_LOESCHWIRKUNG_FREIGABE", label: "Produktive Löschwirkung" }),
  Object.freeze({ name: "CENTRIC_REGELREGISTER_WIRKSAM", label: "Regelregister-Überlagerung" }),
]);

const istObjekt = (v) => !!v && typeof v === "object" && !Array.isArray(v);

const sichereZahl = (wert) => {
  if (typeof wert === "number" && Number.isFinite(wert) && wert >= 0) return Math.floor(wert);
  return 0;
};

const formatiereSchalter = (name, wert) => {
  if (name === "CENTRIC_DATENSCHUTZLAUF") {
    if (wert === "an") return { label: "an (aktiv)", tone: "warn" };
    if (wert === "vorschau") return { label: "vorschau (ohne Löschung)", tone: "ok" };
    if (wert === "aus") return { label: "aus", tone: undefined };
    return { label: "unbekannt (fail-closed)", tone: "warn" };
  }
  if (wert === true) return { label: "freigegeben / wirksam", tone: "warn" };
  if (wert === false) return { label: "gesperrt (Vorgabe)", tone: "ok" };
  return { label: "nicht gemeldet", tone: "warn" };
};

function leseStaffelZeilen(staffel) {
  if (!istObjekt(staffel)) return [];
  const eintraege = [];
  for (const [schluessel, wert] of Object.entries(staffel)) {
    if (wert === null || wert === undefined) continue;
    if (typeof wert === "string" || typeof wert === "number" || typeof wert === "boolean") {
      eintraege.push({ schluessel, text: String(wert) });
    } else if (istObjekt(wert)) {
      const teile = Object.entries(wert)
        .filter(([, v]) => typeof v === "string" || typeof v === "number" || typeof v === "boolean")
        .map(([k, v]) => `${k}: ${v}`);
      if (teile.length > 0) eintraege.push({ schluessel, text: teile.join(" · ") });
    }
  }
  return eintraege;
}

function fehlerText(err, fallback) {
  if (err && (err.zweifaktor === "neu-anmelden" || err.zweifaktor === "einrichten")) {
    return (err && err.message) || "Für diesen Bereich ist ein zweiter Faktor (2FA) Pflicht. Bitte neu anmelden.";
  }
  return (err && err.message) || fallback;
}

/**
 * Betreiber-Übersicht für S-9 / §11-Erstfreigabe-Vorlage.
 * @param {{
 *   sitz: any,
 *   ladeDaten?: () => Promise<any>,
 *   vorgabeDaten?: any,
 * }} props
 */
export function S9BetreiberUebersicht({
  sitz,
  ladeDaten = SP.s9ErstfreigabeVorlageLaden,
  vorgabeDaten = undefined,
} = {}) {
  const zugang = betreiberZugangPruefen(sitz, { streng2fa: false });
  const [daten, setDaten] = useState(vorgabeDaten === undefined ? null : vorgabeDaten);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(vorgabeDaten === undefined);

  const laden = useCallback(async () => {
    if (!zugang.ok) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const erg = await ladeDaten();
      setDaten(istObjekt(erg) ? erg : null);
    } catch (e) {
      setDaten(null);
      setFehler(fehlerText(e, "Die S-9-Erstfreigabe-Vorlage konnte nicht geladen werden (fail-closed)."));
    } finally {
      setLaeuft(false);
    }
  }, [zugang.ok, ladeDaten]);

  useEffect(() => {
    if (!zugang.ok || vorgabeDaten !== undefined) return;
    laden();
  }, [zugang.ok, vorgabeDaten]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!zugang.ok || (sitz && sitz.support === true)) return null;

  const sicher = istObjekt(daten) ? daten : null;
  const schalterObj = sicher && istObjekt(sicher.schalter) ? sicher.schalter : {};
  const staffel = sicher && istObjekt(sicher.sicherungsStaffel) ? sicher.sicherungsStaffel : null;
  const staffelZeilen = leseStaffelZeilen(staffel);
  const acronis = sicher && istObjekt(sicher.acronisModell) ? sicher.acronisModell : null;
  const vorlage = sicher && istObjekt(sicher.vorlage) ? sicher.vorlage : null;
  const uebersicht = sicher && istObjekt(sicher.datenklassenUebersicht) ? sicher.datenklassenUebersicht : null;
  const offeneNachweise = sicher && Array.isArray(sicher.offeneNachweise)
    ? sicher.offeneNachweise.filter((x) => typeof x === "string" && x.trim())
    : ["Q4", "Q5"];

  const klassenGesamt = uebersicht
    ? sichereZahl(uebersicht.gesamt ?? (Array.isArray(uebersicht.klassen) ? uebersicht.klassen.length : 0))
    : 0;
  const klassenBestaetigt = uebersicht ? sichereZahl(uebersicht.bestaetigt) : 0;
  const klassenVorlaeufig = uebersicht ? sichereZahl(uebersicht.vorlaeufig) : 0;
  const klassenGeschuetzt = uebersicht ? sichereZahl(uebersicht.nichtLoeschbar ?? uebersicht.geschuetzt) : 0;

  return (
    <Card data-s9-betreiber-uebersicht="">
      <CardHead
        right={
          <div className="c15-bgov-aktionen">
            <Pill size="sm" tone={offeneNachweise.length > 0 ? "warn" : "ok"}>
              {offeneNachweise.length > 0 ? `Offene Nachweise: ${offeneNachweise.join(", ")}` : "Nachweise vollständig"}
            </Pill>
            <Pill size="sm">2FA + frische Sitzung</Pill>
            <Btn size="sm" disabled={laeuft} onClick={laden}>
              {laeuft ? "Lädt …" : "Neu laden"}
            </Btn>
          </div>
        }
      >
        S-9 Lösch- und Aufbewahrungskonzept (§11 Erstfreigabe-Vorlage)
      </CardHead>

      <div role="note" className="c15-bgov-hinweis">
        <strong>Keine Kundendokumente und keine personenbezogenen Daten.</strong>{" "}
        Diese Betreiber-Vorlage ist rein lesend und fasst Schalterstände, Sicherungsobergrenzen, den sachlichen
        Acronis-OP-10-Stand, Regelklassen-Summen und offene Nachweise zusammen.
      </div>

      {fehler && <div role="alert" className="c15-bgov-fehler">{fehler}</div>}

      {!sicher && !fehler && laeuft ? (
        <Leer titel="S-9-Erstfreigabe-Vorlage wird geladen." />
      ) : (
        <>
          {/* Live-Schalterstände */}
          <div className="c15-bgov-abschnitt-kopf">Aktuelle Schalterstände zur Laufzeit</div>
          <div className="c15-bgov-schalter-liste" data-s9-schalter="">
            {SCHALTER_META.map((s) => {
              const wert = Object.hasOwn(schalterObj, s.name) ? schalterObj[s.name] : undefined;
              const meta = formatiereSchalter(s.name, wert);
              return (
                <div key={s.name} className="c15-bgov-zeile">
                  <span className="c15-bgov-code">{s.name}</span>
                  <span>{s.label}</span>
                  <Pill size="sm" tone={meta.tone}>{meta.label}</Pill>
                </div>
              );
            })}
          </div>

          {/* Regelklassen-Summen */}
          <div className="c15-bgov-abschnitt-kopf">Regel- und Datenklassen (Summen)</div>
          {uebersicht ? (
            <div className="c15-bgov-zeile" data-s9-summen="">
              <Pill size="sm">{`Gesamt: ${klassenGesamt}`}</Pill>
              <Pill size="sm" tone="ok">{`Bestätigt: ${klassenBestaetigt}`}</Pill>
              <Pill size="sm" tone={klassenVorlaeufig > 0 ? "warn" : undefined}>{`Vorläufig: ${klassenVorlaeufig}`}</Pill>
              {klassenGeschuetzt > 0 && (
                <Pill size="sm">{`Nicht löschbar / geschützt: ${klassenGeschuetzt}`}</Pill>
              )}
            </div>
          ) : (
            <div className="c15-bgov-hinweis">Keine Regelklassen-Summen vom Server gemeldet.</div>
          )}

          {/* Sicherungs-Staffel Variante 1 */}
          <div className="c15-bgov-abschnitt-kopf">Sicherungs-Staffel (Variante 1 — Obergrenzen)</div>
          {staffelZeilen.length === 0 ? (
            <div className="c15-bgov-hinweis">Keine Staffel-Obergrenzen gemeldet.</div>
          ) : (
            <div className="c15-bgov-schalter-liste" data-s9-staffel="">
              {staffelZeilen.map((z) => (
                <div key={z.schluessel} className="c15-bgov-zeile">
                  <span className="c15-bgov-code">{z.schluessel}</span>
                  <span>{z.text}</span>
                </div>
              ))}
            </div>
          )}

          {/* Acronis OP-10 Faktenstand */}
          <div className="c15-bgov-abschnitt-kopf">Acronis OP-10 (Faktenstand)</div>
          <div className="c15-bgov-schalter" data-s9-acronis="">
            <div className="c15-bgov-meta">
              <Pill size="sm">14 Versionen (Aufbewahrung nach Anzahl)</Pill>
              <Pill size="sm" tone="warn">14 Tage unveränderliche Governance-Aufbewahrung</Pill>
              <Pill size="sm" tone={offeneNachweise.length > 0 ? "danger" : "ok"}>
                {offeneNachweise.length > 0 ? `Offen: ${offeneNachweise.join(" und ")}` : "Q4/Q5 bestätigt"}
              </Pill>
            </div>
            <div className="c15-bgov-hinweis">
              Unterschied beachten: Eine Begrenzung auf 14 Versionen ist nicht gleichbedeutend mit 14 Tagen
              unveränderlicher Aufbewahrung (Governance-Modus). Solange die Nachweise Q4 und Q5 nicht abgeschlossen
              vorliegen, bleiben die Schutzschalter auf ihrem sicheren Ausgangswert.
            </div>
            {acronis && typeof acronis.status === "string" && (
              <div className="c15-bgov-meta">
                <span>{`Gemeldeter Modellstatus: ${acronis.status}`}</span>
              </div>
            )}
          </div>

          {/* Konsolidierte §11-Vorlage */}
          <div className="c15-bgov-abschnitt-kopf">Status der konsolidierten §11-Erstfreigabe-Vorlage</div>
          {!vorlage ? (
            <div className="c15-bgov-hinweis">Keine Vorlagen-Metadaten geladen (fail-closed: keine Freigabe ableiten).</div>
          ) : (
            <div className="c15-bgov-schalter" data-s9-vorlage="">
              <div className="c15-bgov-meta">
                {typeof vorlage.version === "string" && <span>{`Fassung: ${vorlage.version}`}</span>}
                {typeof vorlage.stand === "string" && <span>{`Stand: ${vorlage.stand}`}</span>}
                {typeof vorlage.status === "string" && (
                  <Pill size="sm" tone={vorlage.status === "freigegeben" ? "ok" : "warn"}>
                    {`Status: ${vorlage.status}`}
                  </Pill>
                )}
                {vorlage.stichtag && <span>{`Stichtag: ${vorlage.stichtag}`}</span>}
              </div>
              {Array.isArray(vorlage.offeneBlocker) && vorlage.offeneBlocker.length > 0 && (
                <ul className="c15-bgov-liste">
                  {vorlage.offeneBlocker.map((b, i) => (
                    <li key={`${i}-${typeof b === "string" ? b : "blocker"}`}>
                      {typeof b === "string" ? b : (b && (b.label || b.beschreibung || b.id)) || "Offener Nachweis"}
                    </li>
                  ))}
                </ul>
              )}
              {Array.isArray(vorlage.offenePunkte) && vorlage.offenePunkte.length > 0 && (
                <ul className="c15-bgov-liste">
                  {vorlage.offenePunkte.map((p, i) => (
                    <li key={`${i}-${typeof p === "string" ? p : "punkt"}`}>
                      {typeof p === "string" ? p : (p && (p.label || p.beschreibung || p.id)) || "Offener Punkt"}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

export default S9BetreiberUebersicht;
