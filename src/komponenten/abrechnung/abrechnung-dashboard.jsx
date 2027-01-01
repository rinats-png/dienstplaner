/* Crystal-1.5-Komponente: Betreiber-Dashboard für Abrechnung & Verträge (W-R17, § 10).
   Zeigt alle 14 Kennzahlen mit strikter visueller und semantischer Trennung zwischen:
     1. Prognose (Vertragsbasis): MRR, ARR, Umsatzprognose
     2. Fakturiert: tatsächlich fakturierter Umsatz, Umsatzentwicklung
     3. Zahlungseingang: tatsächlich eingegangene Zahlungen, offene Forderungen,
        überfällige Forderungen, fehlgeschlagene Abbuchungen
     4. Verträge & Handlungen: aktive Verträge, neue Kunden, Kündigungen,
        auslaufende Pilotphasen, erforderliche Betreiberhandlungen
   Null-sicher, SSR-sicher, 0 Demo-Fetches, 0 Inline-Stile, 0 Farb-Literale. */
import { useState, useEffect, useCallback, useRef, useId } from "react";
import { Card, CardHead, Btn, Pill, Leer } from "../../ui/bausteine.jsx";
import { euroFormat } from "../../lib/testrechnung-html.js";
import { zahl } from "../../lib/format.js";
import { sitzungsKopf, zugangsdaten } from "../../speicher.js";
import "../../crystal15/abrechnung-modul.css";

export const STANDARD_API_BASE = "/api/abrechnung";

export const SPERREN_STANDARD = Object.freeze({
  LIVE_ZAHLUNG_FREIGEGEBEN: false,
  SEPA_AUTO_EINZUG_ERLAUBT: false,
  BUCHUNG_AKTIV: false,
  SELBSTBUCHUNG_FREIGEGEBEN: false,
});

export function sichereApiBase(wert) {
  if (typeof wert !== "string" || !wert || wert.startsWith("//") || !/^\/[A-Za-z0-9/_-]*$/.test(wert)) {
    return STANDARD_API_BASE;
  }
  return wert.length > 1 && wert.endsWith("/") ? wert.slice(0, -1) : wert;
}

function sperrenNormalisieren(sperrenRoh) {
  const basis = { ...SPERREN_STANDARD };
  if (istObjekt(sperrenRoh)) {
    for (const k of Object.keys(SPERREN_STANDARD)) basis[k] = sperrenRoh[k] === true;
    for (const [k, v] of Object.entries(sperrenRoh)) {
      if (/^AUTO_[A-Z0-9_]+_LIVE_FREIGEGEBEN$/.test(k)) basis[k] = v === true;
    }
  }
  return basis;
}

function schalterEintragAktiv(wert) {
  if (wert === true) return true;
  if (istObjekt(wert)) {
    return wert.aktiv === true && wert.freigegeben !== false && wert.wert !== false;
  }
  return false;
}

function sperrenAusFreigaben(freigabenRoh) {
  if (!istObjekt(freigabenRoh)) return null;
  if (freigabenRoh.notAus === true || freigabenRoh.integritaetOk === false) {
    return { ...SPERREN_STANDARD };
  }
  if (istObjekt(freigabenRoh.schalter)) {
    const basis = { ...SPERREN_STANDARD };
    for (const k of Object.keys(SPERREN_STANDARD)) {
      basis[k] = schalterEintragAktiv(freigabenRoh.schalter[k]);
    }
    for (const [k, v] of Object.entries(freigabenRoh.schalter)) {
      if (/^AUTO_[A-Z0-9_]+_LIVE_FREIGEGEBEN$/.test(k)) {
        basis[k] = schalterEintragAktiv(v);
      }
    }
    return basis;
  }
  return sperrenNormalisieren(freigabenRoh);
}

function sperrenQuellenZusammenfuehren(sperrenRoh, freigabenRoh) {
  const a = istObjekt(sperrenRoh) ? sperrenNormalisieren(sperrenRoh) : null;
  const b = istObjekt(freigabenRoh) ? sperrenAusFreigaben(freigabenRoh) : null;
  if (a && b) {
    const ergebnis = { ...SPERREN_STANDARD };
    const schluessel = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of schluessel) {
      ergebnis[k] = a[k] === true && b[k] === true;
    }
    return ergebnis;
  }
  return a || b || null;
}

function istLiveGesperrt(sperren) {
  const s = istObjekt(sperren) ? sperren : SPERREN_STANDARD;
  for (const k of Object.keys(SPERREN_STANDARD)) {
    if (s[k] !== true) return true;
  }
  for (const [k, v] of Object.entries(s)) {
    if (/^AUTO_[A-Z0-9_]+_LIVE_FREIGEGEBEN$/.test(k) && v !== true) return true;
  }
  return false;
}

export const DASHBOARD_KENNZAHLEN_W_R17 = Object.freeze([
  "mrr",
  "arr",
  "umsatzPrognose",
  "fakturierterUmsatz",
  "umsatzEntwicklung",
  "eingegangeneZahlungen",
  "offeneForderungen",
  "ueberfaelligeForderungen",
  "fehlgeschlageneAbbuchungen",
  "aktiveVertraege",
  "neueKunden",
  "kuendigungen",
  "auslaufendePilotphasen",
  "erforderlicheBetreiberhandlungen",
]);

function euroText(wert) {
  if (wert === null || wert === undefined || wert === "") return "—";
  const n = Number(wert);
  return Number.isFinite(n) ? euroFormat(n) : "—";
}

function anzahlText(wert) {
  if (wert === null || wert === undefined || wert === "") return "—";
  const n = Number(wert);
  return Number.isFinite(n) ? zahl(n) : "—";
}

function entwicklungText(wert) {
  if (wert === null || wert === undefined) return "—";
  if (typeof wert === "object" && !Array.isArray(wert)) {
    const prozent = Number(wert.prozent);
    const euro = wert.euro !== undefined && wert.euro !== null ? Number(wert.euro) : null;
    if (Number.isFinite(prozent)) {
      const vorzeichen = prozent > 0 ? "+" : "";
      const basis = `${vorzeichen}${prozent.toFixed(1).replace(".", ",")} %`;
      return euro !== null && Number.isFinite(euro)
        ? `${basis} (${euro > 0 ? "+" : ""}${euroFormat(euro)})`
        : basis;
    }
    if (euro !== null && Number.isFinite(euro)) {
      return `${euro > 0 ? "+" : ""}${euroFormat(euro)}`;
    }
    return "—";
  }
  const n = Number(wert);
  if (!Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : ""}${n.toFixed(1).replace(".", ",")} %`;
}

function istObjekt(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

function centZuEuroOptional(wert) {
  if (wert === null || wert === undefined || wert === "") return null;
  const n = Number(wert);
  return Number.isFinite(n) ? n / 100 : null;
}

function entwicklungAusMonaten(monate) {
  if (!Array.isArray(monate) || monate.length === 0) return null;
  const sortiert = monate
    .filter((m) => istObjekt(m) && Number.isFinite(Number(m.fakturiertNettoCent)))
    .sort((a, b) => String(a.monat || "").localeCompare(String(b.monat || "")));
  if (sortiert.length === 0) return null;
  const aktuell = Number(sortiert[sortiert.length - 1].fakturiertNettoCent);
  if (sortiert.length < 2) return { euro: aktuell / 100 };
  const vorher = Number(sortiert[sortiert.length - 2].fakturiertNettoCent);
  const delta = aktuell - vorher;
  return vorher > 0
    ? { euro: delta / 100, prozent: (delta / vorher) * 100 }
    : { euro: delta / 100 };
}

function normalisiereDaten(eingang) {
  const roh = istObjekt(eingang) ? eingang : {};
  const d = istObjekt(roh.daten)
    ? {
      ...roh.daten,
      sperren: roh.sperren ?? roh.daten.sperren,
      freigaben: roh.freigaben ?? roh.daten.freigaben,
    }
    : roh;
  const prognose = istObjekt(d.prognose) ? d.prognose : {};
  const vertragsprognose = istObjekt(d.vertragsprognose) ? d.vertragsprognose : {};
  const fakturiert = istObjekt(d.fakturiert) ? d.fakturiert : {};
  const zahlung = istObjekt(d.zahlungseingang) ? d.zahlungseingang : {};
  const forderungen = istObjekt(d.forderungen) ? d.forderungen : {};
  const vertraege = istObjekt(d.vertraege) ? d.vertraege : {};
  const aufgeloesteSperren = sperrenQuellenZusammenfuehren(d.sperren, d.freigaben);
  const zeitraumAusGrenzen = (typeof d.zeitraumVon === "string" && typeof d.zeitraumBis === "string" && d.zeitraumVon && d.zeitraumBis)
    ? `${d.zeitraumVon} bis ${d.zeitraumBis}`
    : "";
  return {
    prognose: {
      mrr: prognose.mrr ?? d.mrr ?? centZuEuroOptional(vertragsprognose.mrrCent),
      arr: prognose.arr ?? d.arr ?? centZuEuroOptional(vertragsprognose.arrCent),
      umsatzPrognose: prognose.umsatzPrognose ?? d.umsatzPrognose ?? centZuEuroOptional(vertragsprognose.prognose12MonateCent),
    },
    fakturiert: {
      fakturierterUmsatz: fakturiert.fakturierterUmsatz ?? d.fakturierterUmsatz ?? centZuEuroOptional(fakturiert.fakturiertNettoCent),
      umsatzEntwicklung: fakturiert.umsatzEntwicklung ?? d.umsatzEntwicklung ?? entwicklungAusMonaten(d.umsatzEntwicklungMonate),
    },
    zahlungseingang: {
      eingegangeneZahlungen: zahlung.eingegangeneZahlungen ?? d.eingegangeneZahlungen ?? centZuEuroOptional(zahlung.eingegangenCent),
      offeneForderungen: zahlung.offeneForderungen ?? d.offeneForderungen ?? centZuEuroOptional(forderungen.offenCent),
      offeneForderungenAnzahl: zahlung.offeneForderungenAnzahl ?? d.offeneForderungenAnzahl ?? null,
      ueberfaelligeForderungen: zahlung.ueberfaelligeForderungen ?? d.ueberfaelligeForderungen ?? centZuEuroOptional(forderungen.ueberfaelligCent),
      ueberfaelligeForderungenAnzahl: zahlung.ueberfaelligeForderungenAnzahl ?? d.ueberfaelligeForderungenAnzahl ?? null,
      fehlgeschlageneAbbuchungen: zahlung.fehlgeschlageneAbbuchungen ?? d.fehlgeschlageneAbbuchungen ?? null,
      fehlgeschlageneAbbuchungenAnzahl: zahlung.fehlgeschlageneAbbuchungenAnzahl ?? d.fehlgeschlageneAbbuchungenAnzahl ?? null,
    },
    vertraege: {
      aktiveVertraege: vertraege.aktiveVertraege ?? d.aktiveVertraege ?? null,
      neueKunden: vertraege.neueKunden ?? d.neueKunden ?? d.neukunden ?? null,
      kuendigungen: vertraege.kuendigungen ?? d.kuendigungen ?? null,
      auslaufendePilotphasen: vertraege.auslaufendePilotphasen ?? d.auslaufendePilotphasen ?? d.auslaufendePiloten ?? null,
      erforderlicheBetreiberhandlungen: vertraege.erforderlicheBetreiberhandlungen ?? d.erforderlicheBetreiberhandlungen ?? d.offeneAktionen ?? null,
    },
    pilotListe: Array.isArray(d.pilotListe) ? d.pilotListe.filter(istObjekt) : [],
    handlungenListe: Array.isArray(d.handlungenListe) ? d.handlungenListe.filter(istObjekt) : [],
    zeitraum: typeof d.zeitraum === "string" && d.zeitraum.trim() ? d.zeitraum.trim() : zeitraumAusGrenzen,
    sperren: aufgeloesteSperren || { ...SPERREN_STANDARD },
    hatSperrenQuelle: aufgeloesteSperren !== null,
  };
}

function zaehlAusWert(wert) {
  if (wert === null || wert === undefined) return 0;
  const n = Number(wert);
  return Number.isFinite(n) ? n : 0;
}

function fordAnzahl(betrag, anzahl) {
  if ((betrag === null || betrag === undefined) && (anzahl === null || anzahl === undefined)) {
    return "Keine Daten geladen";
  }
  if (anzahl === null || anzahl === undefined) return "Euro-Betrag (Anzahl nicht übermittelt)";
  return `${anzahlText(anzahl)} Vorgänge`;
}

export function AbrechnungDashboard({
  daten = null,
  initialDaten = null,
  sperren: sperrenProp = null,
  freigaben = null,
  demo = false,
  headers = null,
  stichtag = "",
  apiBase = STANDARD_API_BASE,
}) {
  const basisId = useId();
  const istDemo = demo === true || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const quelle = daten ?? initialDaten;
  const hatQuelle = quelle !== null && quelle !== undefined;
  const effApiBase = sichereApiBase(apiBase);
  const [zustand, setZustand] = useState(() => (hatQuelle ? normalisiereDaten(quelle) : null));
  const [serverFreigaben, setServerFreigaben] = useState(null);
  const [ladeStatus, setLadeStatus] = useState(istDemo ? "demo" : (hatQuelle ? "geladen" : "bereit"));
  const [fehler, setFehler] = useState(null);

  const headersRef = useRef(headers);
  headersRef.current = headers;

  const anzeigeStichtag = typeof stichtag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(stichtag) ? stichtag : "";

  const laden = useCallback(async () => {
    if (istDemo || hatQuelle) return;
    setLadeStatus("laedt");
    setFehler(null);
    try {
      const qs = anzeigeStichtag ? `?stichtag=${encodeURIComponent(anzeigeStichtag)}` : "";
      const res = await fetch(`${effApiBase}/uebersicht${qs}`, {
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Abrechnungs-Dashboard konnte nicht geladen werden.");
      }
      const normalisiert = normalisiereDaten(json);
      setZustand(normalisiert);
      if (!normalisiert.hatSperrenQuelle && sperrenProp === null && freigaben === null) {
        try {
          const frRes = await fetch("/api/betreiber/freigaben", {
            headers: sitzungsKopf(headersRef.current),
            credentials: "same-origin",
          });
          const frJson = frRes && frRes.ok ? await frRes.json().catch(() => null) : null;
          setServerFreigaben(frJson && frJson.ok !== false ? frJson : null);
        } catch {
          setServerFreigaben(null);
        }
      } else {
        setServerFreigaben(null);
      }
      setLadeStatus("geladen");
    } catch (e) {
      setLadeStatus("fehler");
      setFehler((e && e.message) || "Abrechnungs-Dashboard konnte nicht geladen werden.");
    }
  }, [istDemo, hatQuelle, effApiBase, anzeigeStichtag, sperrenProp, freigaben]);

  useEffect(() => {
    if (!istDemo && !hatQuelle) laden();
  }, [istDemo, hatQuelle, laden]);

  const ansicht = hatQuelle ? normalisiereDaten(quelle) : (zustand || normalisiereDaten(null));
  const hatDaten = hatQuelle || zustand !== null;
  const propSperren = sperrenQuellenZusammenfuehren(sperrenProp, freigaben);
  const sperren = propSperren
    || (ansicht.hatSperrenQuelle ? ansicht.sperren : sperrenAusFreigaben(serverFreigaben))
    || { ...SPERREN_STANDARD };
  const liveGesperrt = istLiveGesperrt(sperren);

  return (
    <Card className="c15-abr-karte" aria-busy={ladeStatus === "laedt" ? "true" : undefined}>
      <CardHead>Betreiber-Dashboard: Abrechnung &amp; Verträge (W-R17)</CardHead>

      <div className="c15-abr-kopf">
        <div className="c15-abr-kopf-gruppe">
          <Pill size="sm" tone={liveGesperrt ? "warn" : "danger"}>
            {liveGesperrt ? "LIVE_GESPERRT" : "Live-Flag aktiv"}
          </Pill>
          {anzeigeStichtag && <Pill size="sm" tone="neutral">{`Stichtag: ${anzeigeStichtag}`}</Pill>}
          {ansicht.zeitraum && <Pill size="sm" tone="neutral">{`Zeitraum: ${ansicht.zeitraum}`}</Pill>}
        </div>
        <div className="c15-abr-kopf-gruppe">
          {!istDemo && !hatQuelle && (
            <Btn size="sm" kind="quiet" disabled={ladeStatus === "laedt"} onClick={laden}>
              Aktualisieren
            </Btn>
          )}
        </div>
      </div>

      {istDemo && (
        <p className="c15-abr-meldung-ok" role="status">
          Demo-Ansicht: Keine Netzabfragen und keine Live-Zahlungen. Prognose, Fakturierung und Zahlungseingang sind strikt getrennt dargestellt.
        </p>
      )}
      {ladeStatus === "laedt" && (
        <p className="c15-abr-meldung-warn" role="status" aria-live="polite">
          Dashboard-Kennzahlen werden geladen …
        </p>
      )}
      {fehler && (
        <p className="c15-abr-meldung-fehler" role="alert">
          {fehler}
        </p>
      )}

      {!hatDaten && ladeStatus !== "laedt" && !fehler && (
        <div className="c15-abr-bereich">
          <Leer
            titel="Keine Abrechnungskennzahlen geladen"
            text="Prognose (Vertragsbasis), fakturierte Beträge und tatsächliche Zahlungseingänge werden erst nach dem Laden getrennt ausgewiesen."
          />
        </div>
      )}

      {/* 1. Prognose (Vertragsbasis) — strikt getrennt von Faktura & Geldfluss */}
      <section className="c15-abr-gruppe c15-abr-gruppe-prognose" aria-labelledby={`${basisId}-prognose`}>
        <div className="c15-abr-gruppe-kopf">
          <h3 id={`${basisId}-prognose`} className="c15-abr-titel">
            1. Prognose (Vertragsbasis)
          </h3>
          <Pill size="sm" tone="neutral">◆ Vertragsprognose · nicht fakturiert</Pill>
        </div>
        <p className="c15-abr-untertitel">
          Abgeleitet aus laufenden Verträgen — keine Rechnung und kein tatsächlicher Zahlungseingang.
        </p>
        <div className="c15-abr-kpis">
          <div className="c15-abr-kachel c15-abr-kachel-prognose" data-kpi="mrr">
            <span className="c15-abr-kachel-label">MRR (Monatlich wiederkehrend)</span>
            <span className="c15-abr-kachel-wert">{euroText(ansicht.prognose.mrr)}</span>
            <span className="c15-abr-kachel-sub">Prognose · Vertragsbasis</span>
          </div>
          <div className="c15-abr-kachel c15-abr-kachel-prognose" data-kpi="arr">
            <span className="c15-abr-kachel-label">ARR (Jährlich hochgerechnet)</span>
            <span className="c15-abr-kachel-wert">{euroText(ansicht.prognose.arr)}</span>
            <span className="c15-abr-kachel-sub">12 × MRR (keine Einnahme)</span>
          </div>
          <div className="c15-abr-kachel c15-abr-kachel-prognose" data-kpi="umsatzPrognose">
            <span className="c15-abr-kachel-label">Umsatzprognose</span>
            <span className="c15-abr-kachel-wert">{euroText(ansicht.prognose.umsatzPrognose)}</span>
            <span className="c15-abr-kachel-sub">Erwartet aus aktiven Laufzeiten</span>
          </div>
        </div>
      </section>

      {/* 2. Fakturiert — tatsächlich gestellte Rechnungen */}
      <section className="c15-abr-gruppe c15-abr-gruppe-fakturiert" aria-labelledby={`${basisId}-fakturiert`}>
        <div className="c15-abr-gruppe-kopf">
          <h3 id={`${basisId}-fakturiert`} className="c15-abr-titel">
            2. Fakturiert (Rechnungsbasis)
          </h3>
          <Pill size="sm" tone="accent">▲ Rechnungsbasis · nicht eingegangen</Pill>
        </div>
        <p className="c15-abr-untertitel">
          Tatsächlich gestellte Rechnungen — unabhängig vom späteren Bank- oder Zahlungseingang.
        </p>
        <div className="c15-abr-kpis">
          <div className="c15-abr-kachel c15-abr-kachel-fakturiert" data-kpi="fakturierterUmsatz">
            <span className="c15-abr-kachel-label">Tatsächlich fakturierter Umsatz</span>
            <span className="c15-abr-kachel-wert">{euroText(ansicht.fakturiert.fakturierterUmsatz)}</span>
            <span className="c15-abr-kachel-sub">Belege aus Rechnungsstellung</span>
          </div>
          <div className="c15-abr-kachel c15-abr-kachel-fakturiert" data-kpi="umsatzEntwicklung">
            <span className="c15-abr-kachel-label">Umsatzentwicklung</span>
            <span className="c15-abr-kachel-wert">{entwicklungText(ansicht.fakturiert.umsatzEntwicklung)}</span>
            <span className="c15-abr-kachel-sub">Faktura-Veränderung zur Vorperiode</span>
          </div>
        </div>
      </section>

      {/* 3. Zahlungseingang — tatsächlicher Geldfluss & offene Posten */}
      <section className="c15-abr-gruppe c15-abr-gruppe-zahlung" aria-labelledby={`${basisId}-zahlung`}>
        <div className="c15-abr-gruppe-kopf">
          <h3 id={`${basisId}-zahlung`} className="c15-abr-titel">
            3. Zahlungseingang (Kontobasis)
          </h3>
          <Pill size="sm" tone="ok">Geldfluss · Konto &amp; offene Posten</Pill>
        </div>
        <p className="c15-abr-untertitel">
          Nur verbuchte Zahlungsbewegungen — strikt getrennt von Prognose und fakturierten Rechnungen.
        </p>
        <div className="c15-abr-kpis">
          <div className="c15-abr-kachel c15-abr-kachel-zahlung" data-kpi="eingegangeneZahlungen">
            <span className="c15-abr-kachel-label">Tatsächlich eingegangene Zahlungen</span>
            <span className="c15-abr-kachel-wert">{euroText(ansicht.zahlungseingang.eingegangeneZahlungen)}</span>
            <span className="c15-abr-kachel-sub">Verbucht auf Bankkonto</span>
          </div>
          <div className="c15-abr-kachel c15-abr-kachel-zahlung" data-kpi="offeneForderungen">
            <span className="c15-abr-kachel-label">Offene Forderungen</span>
            <span className="c15-abr-kachel-wert">{euroText(ansicht.zahlungseingang.offeneForderungen)}</span>
            <span className="c15-abr-kachel-sub">
              {fordAnzahl(ansicht.zahlungseingang.offeneForderungen, ansicht.zahlungseingang.offeneForderungenAnzahl)}
            </span>
          </div>
          <div
            className={`c15-abr-kachel ${zaehlAusWert(ansicht.zahlungseingang.ueberfaelligeForderungen) > 0 || zaehlAusWert(ansicht.zahlungseingang.ueberfaelligeForderungenAnzahl) > 0 ? "c15-abr-kachel-danger" : "c15-abr-kachel-zahlung"}`}
            data-kpi="ueberfaelligeForderungen"
          >
            <span className="c15-abr-kachel-label">Überfällige Forderungen</span>
            <span className="c15-abr-kachel-wert">{euroText(ansicht.zahlungseingang.ueberfaelligeForderungen)}</span>
            <span className="c15-abr-kachel-sub">
              {(ansicht.zahlungseingang.ueberfaelligeForderungen === null || ansicht.zahlungseingang.ueberfaelligeForderungen === undefined)
                && (ansicht.zahlungseingang.ueberfaelligeForderungenAnzahl === null || ansicht.zahlungseingang.ueberfaelligeForderungenAnzahl === undefined)
                ? "Keine Daten geladen"
                : (zaehlAusWert(ansicht.zahlungseingang.ueberfaelligeForderungen) > 0 || zaehlAusWert(ansicht.zahlungseingang.ueberfaelligeForderungenAnzahl) > 0
                  ? `! ${fordAnzahl(ansicht.zahlungseingang.ueberfaelligeForderungen, ansicht.zahlungseingang.ueberfaelligeForderungenAnzahl)}`
                  : "Keine überfälligen Posten")}
            </span>
          </div>
          <div
            className={`c15-abr-kachel ${zaehlAusWert(ansicht.zahlungseingang.fehlgeschlageneAbbuchungen) > 0 || zaehlAusWert(ansicht.zahlungseingang.fehlgeschlageneAbbuchungenAnzahl) > 0 ? "c15-abr-kachel-danger" : "c15-abr-kachel-zahlung"}`}
            data-kpi="fehlgeschlageneAbbuchungen"
          >
            <span className="c15-abr-kachel-label">Fehlgeschlagene Abbuchungen</span>
            <span className="c15-abr-kachel-wert">{anzahlText(ansicht.zahlungseingang.fehlgeschlageneAbbuchungen)}</span>
            <span className="c15-abr-kachel-sub">
              {(ansicht.zahlungseingang.fehlgeschlageneAbbuchungen === null || ansicht.zahlungseingang.fehlgeschlageneAbbuchungen === undefined)
                ? "Keine Daten geladen"
                : (ansicht.zahlungseingang.fehlgeschlageneAbbuchungenAnzahl !== null && ansicht.zahlungseingang.fehlgeschlageneAbbuchungenAnzahl !== undefined
                  ? `${anzahlText(ansicht.zahlungseingang.fehlgeschlageneAbbuchungenAnzahl)} Vorgänge`
                  : (zaehlAusWert(ansicht.zahlungseingang.fehlgeschlageneAbbuchungen) > 0
                    ? "! Rücklastschriften / Fehlbuchungen"
                    : "Keine fehlgeschlagenen Abbuchungen"))}
            </span>
          </div>
        </div>
      </section>

      {/* 4. Verträge & Handlungen */}
      <section className="c15-abr-gruppe c15-abr-gruppe-vertraege" aria-labelledby={`${basisId}-vertraege`}>
        <div className="c15-abr-gruppe-kopf">
          <h3 id={`${basisId}-vertraege`} className="c15-abr-titel">
            4. Verträge &amp; Handlungen
          </h3>
          <Pill size="sm" tone="warn">! Bestand &amp; offene Aufgaben</Pill>
        </div>
        <p className="c15-abr-untertitel">
          Vertragsbestand, Bewegungen, Pilotfristen und erforderliche Betreiberentscheidungen.
        </p>
        <div className="c15-abr-kpis">
          <div className="c15-abr-kachel c15-abr-kachel-vertraege" data-kpi="aktiveVertraege">
            <span className="c15-abr-kachel-label">Aktive Verträge</span>
            <span className="c15-abr-kachel-wert">{anzahlText(ansicht.vertraege.aktiveVertraege)}</span>
            <span className="c15-abr-kachel-sub">Laufender Bestand</span>
          </div>
          <div className="c15-abr-kachel c15-abr-kachel-vertraege" data-kpi="neueKunden">
            <span className="c15-abr-kachel-label">Neue Kunden</span>
            <span className="c15-abr-kachel-wert">{anzahlText(ansicht.vertraege.neueKunden)}</span>
            <span className="c15-abr-kachel-sub">Im Berichtszeitraum</span>
          </div>
          <div className="c15-abr-kachel c15-abr-kachel-vertraege" data-kpi="kuendigungen">
            <span className="c15-abr-kachel-label">Kündigungen</span>
            <span className="c15-abr-kachel-wert">{anzahlText(ansicht.vertraege.kuendigungen)}</span>
            <span className="c15-abr-kachel-sub">Eingegangen / wirksam</span>
          </div>
          <div
            className={`c15-abr-kachel ${zaehlAusWert(ansicht.vertraege.auslaufendePilotphasen) > 0 ? "c15-abr-kachel-warn" : "c15-abr-kachel-vertraege"}`}
            data-kpi="auslaufendePilotphasen"
          >
            <span className="c15-abr-kachel-label">Auslaufende Pilotphasen</span>
            <span className="c15-abr-kachel-wert">{anzahlText(ansicht.vertraege.auslaufendePilotphasen)}</span>
            <span className="c15-abr-kachel-sub">60-Tage-Pilotfrist beachten</span>
          </div>
          <div
            className={`c15-abr-kachel ${zaehlAusWert(ansicht.vertraege.erforderlicheBetreiberhandlungen) > 0 ? "c15-abr-kachel-warn" : "c15-abr-kachel-vertraege"}`}
            data-kpi="erforderlicheBetreiberhandlungen"
          >
            <span className="c15-abr-kachel-label">Erforderliche Betreiberhandlungen</span>
            <span className="c15-abr-kachel-wert">{anzahlText(ansicht.vertraege.erforderlicheBetreiberhandlungen)}</span>
            <span className="c15-abr-kachel-sub">Manuelle Prüfung / Freigabe</span>
          </div>
        </div>

        {ansicht.pilotListe.length > 0 && (
          <div className="c15-abr-aktionen-liste" aria-label="Auslaufende Pilotphasen">
            {ansicht.pilotListe.map((p, idx) => (
              <div key={typeof p.id === "string" && p.id ? p.id : `p-${idx}`} className="c15-abr-zeile">
                <div className="c15-abr-zeile-info">
                  <strong className="c15-kv-zeile-titel">{String(p.kundeName || p.titel || p.id || "Pilotphase")}</strong>
                  {p.pilotEnde && <span className="c15-kv-zeile-meta">{`Pilotende: ${String(p.pilotEnde)}`}</span>}
                </div>
                <Pill size="sm" tone="warn">◆ Pilot läuft aus</Pill>
              </div>
            ))}
          </div>
        )}

        {ansicht.handlungenListe.length > 0 && (
          <div className="c15-abr-aktionen-liste" aria-label="Erforderliche Betreiberhandlungen">
            {ansicht.handlungenListe.map((h, idx) => (
              <div key={typeof h.id === "string" && h.id ? h.id : `h-${idx}`} className="c15-abr-zeile">
                <div className="c15-abr-zeile-info">
                  <strong className="c15-kv-zeile-titel">{String(h.titel || "Prüfung erforderlich")}</strong>
                  {h.hinweis && <span className="c15-kv-zeile-meta">{String(h.hinweis)}</span>}
                </div>
                <Pill size="sm" tone={h.dringend ? "danger" : "warn"}>
                  {h.dringend ? "! Dringend" : "◆ Offen"}
                </Pill>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="c15-abr-bereich" aria-labelledby={`${basisId}-sperren`}>
        <h3 id={`${basisId}-sperren`} className="c15-abr-titel">
          Übermittelter Sperrstatus
        </h3>
        <div className="c15-abr-sperren">
          {Object.entries(sperren).map(([name, aktiv]) => (
            <Pill key={name} size="sm" tone={aktiv ? "danger" : "ok"}>
              {`${name}: ${aktiv ? "offen" : "geschlossen"}`}
            </Pill>
          ))}
        </div>
      </section>
    </Card>
  );
}
