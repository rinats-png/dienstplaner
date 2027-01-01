/* ==========================================================================
   BETREIBER: KI-PILOTBUDGET-STEUERUNG (BE-24, § 3, Crystal 1.5)

   Reine Ansicht (`BetreiberPilotBudgetAnsicht`, SSR-fähig) + verbundener
   Container (`BetreiberPilotBudget`). Nutzt ausschließlich vorhandene
   Klassen aus `src/crystal15/betreiber-ki-kosten.css`.
   0 Inline-Stile, 0 Farb-Literale, 0 literale Haken-/Kreuzzeichen.
   Alle mutierenden Aktionen verlangen Pflicht-Begründung & frischen 2FA-Code.
   ========================================================================== */

import { useState, useEffect, useCallback, useMemo } from "react";
import { MIKRO_JE_EURO, PILOT_BUDGET_STANDARD_BE24 } from "../../server/lib/intelligence/credits-vorgaben.mjs";
import { Btn, Field, Inp, Sel } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { CODEFELD } from "../lib/eingabefelder.js";
import {
  kiPilotUebersicht,
  kiPilotDetail,
  kiPilotExport,
  kiPilotKonfigSpeichern,
  kiPilotAktion,
  kiPilotAnfrageEntscheiden,
} from "../speicher.js";
import "../crystal15/betreiber-ki-kosten.css";

export const PILOT_AKTIONEN = Object.freeze([
  { id: "credits_setzen", label: "Credits festlegen", brauchtCredits: true, brauchtKosten: false },
  { id: "credits_erhoehen", label: "Credits erhöhen", brauchtCredits: true, brauchtKosten: false },
  { id: "credits_reduzieren", label: "Credits reduzieren", brauchtCredits: true, brauchtKosten: false },
  { id: "kostenlimit_setzen", label: "API-Kostenlimit festlegen (EUR)", brauchtCredits: false, brauchtKosten: true },
  { id: "kostenlimit_erhoehen", label: "API-Kostenlimit erhöhen (EUR)", brauchtCredits: false, brauchtKosten: true },
  { id: "kostenlimit_reduzieren", label: "API-Kostenlimit reduzieren (EUR)", brauchtCredits: false, brauchtKosten: true },
  { id: "gratis_vergeben", label: "Zusatzkontingent kostenfrei vergeben", brauchtCredits: true, brauchtKosten: true },
  { id: "pausieren", label: "Einzelbetrieb pausieren", brauchtCredits: false, brauchtKosten: false },
  { id: "freigeben", label: "Einzelbetrieb freigeben", brauchtCredits: false, brauchtKosten: false },
]);

export const PILOT_ENTSCHEIDUNGEN = Object.freeze([
  { id: "genehmigt", label: "Vollständig genehmigen" },
  { id: "teilgenehmigt", label: "Teilweise genehmigen" },
  { id: "abgelehnt", label: "Ablehnen" },
]);

export const STANDARD_PILOT_KONFIG_FORM = Object.freeze({
  standardCredits: "",
  standardKostenLimitEuro: "",
  globalesMonatsLimitEuro: "",
  gesamtBetriebsLimitEuro: "",
  zugewiesenePilotFinanzierungEuro: "",
  globalPausiert: false,
  begruendung: "",
  zweifaktor: "",
});

export const STANDARD_PILOT_AKTION_FORM = Object.freeze({
  zielSchluessel: "",
  aktion: "credits_erhoehen",
  credits: "",
  kostenLimitEuro: "",
  grund: "",
  zweifaktor: "",
});

export const STANDARD_PILOT_ENTSCHEID_FORM = Object.freeze({
  anfrageId: "",
  entscheidung: "genehmigt",
  bewilligteCredits: "",
  bewilligteKostenLimitErhoehungEuro: "",
  kommentarKunde: "",
  internVermerk: "",
  begruendung: "",
  zweifaktor: "",
});

function istZahl(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function mikroZuEuro(mikro) {
  if (!Number.isSafeInteger(mikro)) return null;
  return mikro / MIKRO_JE_EURO;
}

function formatEuroMikro(mikro) {
  const euro = mikroZuEuro(mikro);
  if (euro === null) return "—";
  const norm = Math.round(Math.abs(euro) * 100) === 0 ? 0 : euro;
  return `${norm.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function formatEuroWert(v) {
  if (!istZahl(v)) return "—";
  const norm = Math.round(Math.abs(v) * 100) === 0 ? 0 : v;
  return `${norm.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function formatZahl(v) {
  if (!istZahl(v)) return "—";
  return v.toLocaleString("de-DE", { maximumFractionDigits: 0 });
}

function formatProzent(v) {
  if (!istZahl(v)) return "—";
  const norm = Math.abs(v) < 0.05 ? 0 : v;
  return `${norm.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

function formatDatum(v) {
  if (!v) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  return String(v);
}

function formatDatumZeit(v, leer = "—") {
  if (v === null || v === undefined || v === "") return leer;
  const d = typeof v === "number" ? new Date(v) : new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  try {
    return `${d.toLocaleString("de-DE", {
      timeZone: "Europe/Berlin",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })} Uhr`;
  } catch {
    return d.toISOString().slice(0, 16).replace("T", " ");
  }
}

/** Exakte dezimale Umrechnung von Euro-Text in ganzzahlige Mikroeuro (ohne Gleitkomma-Rundungsfehler). */
export function euroTextZuMikro(raw) {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const s = String(raw).trim().replace(",", ".");
  if (!s) return null;
  if (!/^\d+(?:\.\d{1,6})?$/.test(s)) return null;
  const [ganz, bruch = ""] = s.split(".");
  const bruchAuf6 = bruch.padEnd(6, "0");
  const big = BigInt(ganz) * BigInt(MIKRO_JE_EURO) + BigInt(bruchAuf6);
  if (big > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(big);
}

function optionalGanzzahl(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (!/^\d+$/.test(s)) return NaN;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : NaN;
}

function stufeZuTon(stufe, pausiert = false, abgelaufen = false) {
  if (abgelaufen) return { cls: "neutral", icon: "kreis-leer", label: "Abgelaufen" };
  if (pausiert) return { cls: "danger", icon: "warnung", label: "Pausiert" };
  if (istZahl(stufe) && stufe >= 100) return { cls: "danger", icon: "warnung", label: "100 % ausgeschöpft" };
  if (istZahl(stufe) && stufe >= 90) return { cls: "danger", icon: "warnung", label: `Warnstufe ${stufe} %` };
  if (istZahl(stufe) && stufe >= 75) return { cls: "warn", icon: "warnung", label: `Warnstufe ${stufe} %` };
  return { cls: "ok", icon: "kreis-haken", label: "Aktiv" };
}

function progressKlasse(stufe, pausiert = false, abgelaufen = false) {
  if (abgelaufen) return "c15-kik-pt-progress c15-kik-pt-progress--neutral";
  if (pausiert || (istZahl(stufe) && stufe >= 90)) return "c15-kik-pt-progress c15-kik-pt-progress--danger";
  if (istZahl(stufe) && stufe >= 75) return "c15-kik-pt-progress c15-kik-pt-progress--warn";
  return "c15-kik-pt-progress";
}

function PilotPill({ tone, label, icon }) {
  const cls = tone === "danger" || tone === "warn" || tone === "ok" || tone === "info" ? tone : "neutral";
  const sym = icon || (cls === "ok" ? "kreis-haken" : cls === "info" ? "info" : cls === "neutral" ? "kreis-leer" : "warnung");
  return (
    <span className={`c15-kik-pill c15-kik-pill--${cls}`}>
      <Icon n={sym} size={13} />
      <span>{label || "—"}</span>
    </span>
  );
}

function kurzeHistorieWerte(obj) {
  if (!obj || typeof obj !== "object") return "—";
  const teile = [];
  if (istZahl(obj.zugewiesenCredits)) teile.push(`${formatZahl(obj.zugewiesenCredits)} Credits`);
  if (Number.isSafeInteger(obj.kostenLimitMikroEuro)) teile.push(`Limit ${formatEuroMikro(obj.kostenLimitMikroEuro)}`);
  if (typeof obj.pausiert === "boolean") teile.push(obj.pausiert ? "pausiert" : "aktiv");
  if (Number.isSafeInteger(obj.globalesMonatsLimitMikroEuro)) teile.push(`Monat ${formatEuroMikro(obj.globalesMonatsLimitMikroEuro)}`);
  if (Number.isSafeInteger(obj.zugewiesenePilotFinanzierungMikroEuro)) teile.push(`Finanz. ${formatEuroMikro(obj.zugewiesenePilotFinanzierungMikroEuro)}`);
  return teile.length > 0 ? teile.join(" · ") : "—";
}

function guthabenAnzeigeAus(g) {
  if (!g || typeof g !== "object") {
    return {
      wert: "Noch nicht synchronisiert",
      zeit: "—",
      quelle: "—",
      sub: "Kein verifizierter Anbieter-Guthabenstand hinterlegt",
    };
  }
  const betrag = istZahl(g.verfuegbarEuro)
    ? g.verfuegbarEuro
    : (Number.isSafeInteger(g.verfuegbarMikroEuro) ? mikroZuEuro(g.verfuegbarMikroEuro) : null);
  const zeit = g.standIso || g.aktualisiertAm || g.erfasstAm || null;
  const quelle = typeof g.quelle === "string" && g.quelle.trim() ? g.quelle.trim() : "—";
  return {
    wert: betrag !== null ? formatEuroWert(betrag) : "Noch nicht synchronisiert",
    zeit: zeit ? formatDatumZeit(zeit) : "—",
    quelle,
    sub: `Stand: ${zeit ? formatDatumZeit(zeit) : "—"} · Quelle: ${quelle}`,
  };
}

function pilotSchluessel(p) {
  return p && p.raum && p.mandantId ? `${p.raum}::${p.mandantId}` : "";
}

function pilotSchluesselTrennen(s) {
  if (typeof s !== "string") return null;
  const idx = s.indexOf("::");
  if (idx <= 0 || idx >= s.length - 2) return null;
  return { raum: s.slice(0, idx), mandantId: s.slice(idx + 2) };
}

/* =========================== REINE ANSICHT (SSR) =========================== */

export function BetreiberPilotBudgetAnsicht({
  uebersicht = null,
  laedt = false,
  fehler = null,
  meldung = null,
  onNeuLaden = () => {},
  onExport = () => {},
  auswahlSchluessel = "",
  onPilotOeffnen = () => {},
  onDetailSchliessen = () => {},
  detail = null,
  detailLaedt = false,
  detailFehler = null,
  konfigForm = STANDARD_PILOT_KONFIG_FORM,
  onKonfigFeldWechsel = () => {},
  onKonfigSpeichern = () => {},
  konfigLaeuft = false,
  konfigFehler = null,
  aktionForm = STANDARD_PILOT_AKTION_FORM,
  onAktionFeldWechsel = () => {},
  onAktionAusfuehren = () => {},
  aktionLaeuft = false,
  aktionFehler = null,
  entscheidForm = STANDARD_PILOT_ENTSCHEID_FORM,
  onEntscheidFeldWechsel = () => {},
  onEntscheidAusfuehren = () => {},
  entscheidLaeuft = false,
  entscheidFehler = null,
}) {
  const u = uebersicht && typeof uebersicht === "object" ? uebersicht : null;
  const piloten = Array.isArray(u?.piloten) ? u.piloten : [];
  const warnungen = Array.isArray(u?.warnungenUndSperrgruende) ? u.warnungenUndSperrgruende : [];
  const anfragenListe = useMemo(() => {
    if (Array.isArray(u?.anfragen) && u.anfragen.length > 0) return u.anfragen;
    if (Array.isArray(detail?.nachbewilligungen)) return detail.nachbewilligungen;
    return [];
  }, [u?.anfragen, detail?.nachbewilligungen]);
  const offeneAnfragenListe = anfragenListe.filter((a) => a && a.status === "offen");
  const guthaben = guthabenAnzeigeAus(u?.guthabenStand);
  const globalPausiert = u?.globalPausiert === true;
  const finanzierungFehlt = u ? u.finanzierungFehlt === true : true;
  const ueberbelegung = u ? u.rechnerischeUeberbelegungMikroEuro : null;
  const ueberbelegungFin = u ? u.rechnerischeUeberbelegungFinanzierungMikroEuro : null;
  const gewaehlteAktion = PILOT_AKTIONEN.find((a) => a.id === aktionForm.aktion) || PILOT_AKTIONEN[0];

  const detailFunktionen = detail && detail.jeFunktion && typeof detail.jeFunktion === "object"
    ? Object.entries(detail.jeFunktion)
    : [];
  const detailHistorie = Array.isArray(detail?.aenderungsHistorie) ? detail.aenderungsHistorie : [];
  const detailAnfragen = Array.isArray(detail?.nachbewilligungen) ? detail.nachbewilligungen : [];
  const detailAufrufeGesamt = detail
    ? (istZahl(detail.erfolgAufrufe) ? detail.erfolgAufrufe : 0) + (istZahl(detail.fehlerAufrufe) ? detail.fehlerAufrufe : 0)
    : null;
  const detailTon = detail
    ? stufeZuTon(detail.ausschoepfung?.warnstufe, detail.pausiert === true, detail.abgelaufen === true)
    : null;

  return (
    <section
      className="c15-kik-karte"
      aria-labelledby="kik-pilot-titel"
      data-testid="ki-pilot-budget-karte"
    >
      <div className="c15-kik-karte-kopf">
        <div>
          <h2 id="kik-pilot-titel" className="c15-kik-karte-titel">
            <Icon n="schild" size={18} />
            KI-Pilotbudget (§ 3) — Kontingente, Finanzierung &amp; Nachbewilligungen
          </h2>
          <p className="c15-kik-karte-untertitel">
            Standard je Pilotbetrieb: {formatZahl(PILOT_BUDGET_STANDARD_BE24.credits)} Credits /{" "}
            {formatEuroMikro(PILOT_BUDGET_STANDARD_BE24.kostenLimitMikroEuro)} / {PILOT_BUDGET_STANDARD_BE24.laufzeitTage} Tage
            {" "}· Globales Monatslimit {formatEuroMikro(PILOT_BUDGET_STANDARD_BE24.globalesMonatsLimitMikroEuro)}
            {" "}· Gesamtlimit {formatEuroMikro(PILOT_BUDGET_STANDARD_BE24.gesamtBetriebsLimitMikroEuro)}.
          </p>
        </div>
        <div className="c15-kik-kopf-aktionen">
          <span className="c15-kik-pt-status-wrap" data-testid="ki-pilot-global-status">
            <PilotPill
              tone={globalPausiert ? "danger" : "ok"}
              label={globalPausiert ? "Alle Piloten global pausiert" : "Global aktiv"}
            />
            {finanzierungFehlt && (
              <PilotPill tone="danger" label="Finanzierung fehlt (0,00 €)" />
            )}
          </span>
          <Btn size="sm" kind="quiet" disabled={laedt} onClick={onNeuLaden}>
            <Icon n="laden" size={14} /> Neu laden
          </Btn>
          <Btn size="sm" kind="quiet" onClick={() => onExport("csv")}>
            <Icon n="export" size={14} /> CSV
          </Btn>
          <Btn size="sm" kind="quiet" onClick={() => onExport("json")}>
            <Icon n="export" size={14} /> JSON
          </Btn>
        </div>
      </div>

      <div className="c15-kik-karte-inhalt c15-kik-form-stapel">
        {fehler && (
          <div className="c15-kik-banner c15-kik-banner--danger" role="alert">
            <Icon n="warnung" size={16} />
            <span>{fehler}</span>
          </div>
        )}
        {meldung && (
          <div className="c15-kik-banner c15-kik-banner--ok" role="status">
            <Icon n="kreis-haken" size={16} />
            <span>{meldung}</span>
          </div>
        )}

        {finanzierungFehlt && (
          <div className="c15-kik-banner c15-kik-banner--danger" role="alert" data-testid="ki-pilot-finanzierung-fehlt">
            <Icon n="warnung" size={18} />
            <div className="c15-kik-banner-inhalt">
              <span className="c15-kik-banner-titel">Keine Pilotfinanzierung zugewiesen — Live-KI fail-closed gesperrt</span>
              <span>
                Die zugewiesene Pilotfinanzierung beträgt 0,00 €. Der bestehende Pool (54,75 €: 40,00 € Praxistest,
                3,00 € Techniktests, 11,75 € Reserve) bleibt strikt unangetastet. Erst eine bewusste Zuweisung mit
                frischem 2FA-Code schaltet kostenpflichtige Pilot-KI-Aufrufe frei.
              </span>
            </div>
          </div>
        )}

        {globalPausiert && (
          <div className="c15-kik-banner c15-kik-banner--danger" role="alert" data-testid="ki-pilot-global-pausiert-banner">
            <Icon n="warnung" size={18} />
            <div className="c15-kik-banner-inhalt">
              <span className="c15-kik-banner-titel">Alle Pilot-KI-Aufrufe sind global pausiert</span>
              <span>Regelbasierte Funktionen und lokale 0-Credit-Aktionen bleiben für Pilotbetriebe weiterhin nutzbar.</span>
            </div>
          </div>
        )}

        {/* ================= GESAMTÜBERSICHT (alle 18 §-3-Kennzahlen) ================= */}
        <div className="c15-kik-pt-block" aria-labelledby="kik-pilot-uebersicht-titel">
          <h3 id="kik-pilot-uebersicht-titel" className="c15-kik-detail-block-titel">
            Gesamtübersicht{u?.monat ? ` (${u.monat})` : ""}
          </h3>
          <div className="c15-kik-kpi-raster" data-testid="ki-pilot-kpis">
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-aktive">
              <span className="c15-kik-kpi-label">Aktive Pilotbetriebe</span>
              <strong className="c15-kik-kpi-wert">{u ? formatZahl(u.aktivePiloten) : "—"}</strong>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-abgelaufene">
              <span className="c15-kik-kpi-label">Abgelaufene Pilotbetriebe</span>
              <strong className="c15-kik-kpi-wert">{u ? formatZahl(u.abgelaufenePiloten) : "—"}</strong>
            </article>
            <article className={`c15-kik-kpi${u && u.gesperrteKontingente > 0 ? " c15-kik-kpi--warn" : ""}`} data-testid="ki-pilot-kpi-gesperrt">
              <span className="c15-kik-kpi-label">Gesperrte Kontingente</span>
              <strong className="c15-kik-kpi-wert">{u ? formatZahl(u.gesperrteKontingente) : "—"}</strong>
            </article>
            <article className={`c15-kik-kpi${u && u.offeneAnfragen > 0 ? " c15-kik-kpi--warn" : ""}`} data-testid="ki-pilot-kpi-offene-anfragen">
              <span className="c15-kik-kpi-label">Offene Nachbewilligungsanfragen</span>
              <strong className="c15-kik-kpi-wert">{u ? formatZahl(u.offeneAnfragen) : "—"}</strong>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-credits-zugewiesen">
              <span className="c15-kik-kpi-label">Zugeteilte Credits gesamt</span>
              <strong className="c15-kik-kpi-wert">{u ? formatZahl(u.creditsZugewiesenGesamt) : "—"}</strong>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-credits-verbraucht">
              <span className="c15-kik-kpi-label">Verbrauchte Credits gesamt</span>
              <strong className="c15-kik-kpi-wert">{u ? formatZahl(u.creditsVerbrauchtGesamt) : "—"}</strong>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-credits-rest">
              <span className="c15-kik-kpi-label">Verbleibende Credits gesamt</span>
              <strong className="c15-kik-kpi-wert">{u ? formatZahl(u.creditsRestGesamt) : "—"}</strong>
            </article>
            <article className="c15-kik-kpi c15-kik-kpi--akzent" data-testid="ki-pilot-kpi-kosten-monat">
              <span className="c15-kik-kpi-label">API-Kosten laufender Monat</span>
              <strong className="c15-kik-kpi-wert">{u ? formatEuroMikro(u.kostenMonatMikroEuro) : "—"}</strong>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-kosten-gesamt">
              <span className="c15-kik-kpi-label">API-Kosten seit Pilotbeginn</span>
              <strong className="c15-kik-kpi-wert">{u ? formatEuroMikro(u.kostenSeitBeginnMikroEuro) : "—"}</strong>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-monatslimit">
              <span className="c15-kik-kpi-label">Globales Monatslimit</span>
              <strong className="c15-kik-kpi-wert">{u ? formatEuroMikro(u.globalesMonatsLimitMikroEuro) : "—"}</strong>
              <span className="c15-kik-kpi-sub">
                Rest: {u ? formatEuroMikro(u.globalesMonatsRestMikroEuro) : "—"}
              </span>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-gesamtlimit">
              <span className="c15-kik-kpi-label">Gesamt-Betriebslimit</span>
              <strong className="c15-kik-kpi-wert">{u ? formatEuroMikro(u.gesamtBetriebsLimitMikroEuro) : "—"}</strong>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-reserviert">
              <span className="c15-kik-kpi-label">Reservierte Kosten</span>
              <strong className="c15-kik-kpi-wert">{u ? formatEuroMikro(u.reserviertGesamtMikroEuro) : "—"}</strong>
              <span className="c15-kik-kpi-sub">
                Davon Monat: {u ? formatEuroMikro(u.reserviertMonatMikroEuro) : "—"}
              </span>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-zugesagt">
              <span className="c15-kik-kpi-label">Summe zugesagter Budgets</span>
              <strong className="c15-kik-kpi-wert">{u ? formatEuroMikro(u.zugesagteBudgetsGesamtMikroEuro) : "—"}</strong>
            </article>
            <article className={`c15-kik-kpi${ueberbelegung > 0 ? " c15-kik-kpi--warn" : ""}`} data-testid="ki-pilot-kpi-ueberbelegung">
              <span className="c15-kik-kpi-label">Rechnerische Überbelegung</span>
              <strong className="c15-kik-kpi-wert">{u ? formatEuroMikro(ueberbelegung) : "—"}</strong>
              <span className="c15-kik-kpi-sub">
                vs. Finanzierung: {u ? formatEuroMikro(ueberbelegungFin) : "—"}
              </span>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-prognose">
              <span className="c15-kik-kpi-label">Monatsprognose (linear)</span>
              <strong className="c15-kik-kpi-wert">{u ? formatEuroMikro(u.prognoseMonatMikroEuro) : "—"}</strong>
            </article>
            <article className={`c15-kik-kpi${finanzierungFehlt ? " c15-kik-kpi--danger" : " c15-kik-kpi--ok"}`} data-testid="ki-pilot-kpi-finanzierung">
              <span className="c15-kik-kpi-label">Zugewiesene Pilotfinanzierung</span>
              <strong className="c15-kik-kpi-wert">{u ? formatEuroMikro(u.zugewiesenePilotFinanzierungMikroEuro) : "—"}</strong>
              <span className="c15-kik-kpi-sub">
                Rest: {u ? formatEuroMikro(u.finanzierungRestMikroEuro) : "—"}
              </span>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pilot-kpi-guthaben">
              <span className="c15-kik-kpi-label">Anbieter-Guthabenstand</span>
              <strong className="c15-kik-kpi-wert">{guthaben.wert}</strong>
              <span className="c15-kik-kpi-sub">{guthaben.sub}</span>
            </article>
            <article className={`c15-kik-kpi${warnungen.length > 0 ? " c15-kik-kpi--warn" : ""}`} data-testid="ki-pilot-kpi-warnungen-anzahl">
              <span className="c15-kik-kpi-label">Aktive Warnungen &amp; Sperrgründe</span>
              <strong className="c15-kik-kpi-wert">{u ? formatZahl(warnungen.length) : "—"}</strong>
            </article>
          </div>
        </div>

        {/* Warnungen & Sperrgründe */}
        {warnungen.length > 0 && (
          <div className="c15-kik-form-stapel" data-testid="ki-pilot-warnungen-liste">
            <h3 className="c15-kik-detail-block-titel">Aktive Warnungen &amp; Sperrgründe</h3>
            {warnungen.map((w, idx) => (
              <div
                key={`${w.code || "w"}-${w.raum || ""}-${w.mandantId || ""}-${idx}`}
                className={`c15-kik-banner c15-kik-banner--${w.code === "finanzierung_fehlt" || w.code === "global_pausiert" || w.code === "pilot_pausiert" || w.code === "globales_monatslimit_erreicht" || w.code === "gesamtlimit_erreicht" ? "danger" : "warn"}`}
                role="alert"
              >
                <Icon n="warnung" size={16} />
                <div className="c15-kik-banner-inhalt">
                  <span className="c15-kik-banner-titel">
                    {w.code || "WARNUNG"}{w.mandantId ? ` · ${w.raum ? `${w.raum}:` : ""}${w.mandantId}` : ""}
                  </span>
                  <span>{w.text || "—"}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ================= LISTE DER PILOTBETRIEBE ================= */}
        <div className="c15-kik-pt-block" aria-labelledby="kik-pilot-liste-titel">
          <h3 id="kik-pilot-liste-titel" className="c15-kik-detail-block-titel">
            Pilotbetriebe ({piloten.length})
          </h3>
          {piloten.length === 0 ? (
            <div className="c15-kik-leer" role="status">
              <Icon n="info" size={16} />
              <span>{laedt ? "Lade Pilotbudgets …" : "Derzeit sind keine Pilotbetriebe registriert."}</span>
            </div>
          ) : (
            <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Pilotbetriebe Übersicht">
              <table className="c15-kik-tabelle c15-kik-tabelle--stapel" data-testid="ki-pilot-tabelle">
                <thead>
                  <tr>
                    <th scope="col">Unternehmen / Kennung</th>
                    <th scope="col">Pilot-Nr.</th>
                    <th scope="col">Zeitraum</th>
                    <th scope="col" className="c15-kik-zahl">Resttage</th>
                    <th scope="col" className="c15-kik-zahl">Credits (verbr. / zugew. / Rest)</th>
                    <th scope="col" className="c15-kik-zahl">API-Kosten (Ist / Limit / Rest)</th>
                    <th scope="col">Letzte Nutzung</th>
                    <th scope="col">Status / Sperrgrund</th>
                  </tr>
                </thead>
                <tbody>
                  {piloten.map((p) => {
                    const key = pilotSchluessel(p);
                    const ton = stufeZuTon(p.erschoepft ? 100 : p.warnstufe, p.pausiert === true, p.abgelaufen === true);
                    const aktiv = auswahlSchluessel && key === auswahlSchluessel;
                    return (
                      <tr key={key} className={aktiv ? "c15-kik-zeile--aktiv" : ""}>
                        <td data-label="Unternehmen">
                          <button
                            type="button"
                            className="c15-kik-zeilen-btn"
                            onClick={() => onPilotOeffnen(p.raum, p.mandantId)}
                          >
                            {p.unternehmensName || p.mandantId}
                          </button>
                          <div className="c15-kik-kpi-sub">{p.raum} · {p.mandantId}</div>
                        </td>
                        <td data-label="Pilot-Nr.">{p.pilotNummer ?? "—"}</td>
                        <td data-label="Zeitraum">{formatDatum(p.pilotBeginn)} – {formatDatum(p.pilotEnde)}</td>
                        <td data-label="Resttage" className="c15-kik-zahl">{formatZahl(p.verbleibendeTage)}</td>
                        <td data-label="Credits" className="c15-kik-zahl">
                          {formatZahl(p.verbrauchtCredits)} / {formatZahl(p.zugewiesenCredits)} / {formatZahl(p.restCredits)}
                        </td>
                        <td data-label="API-Kosten" className="c15-kik-zahl">
                          {formatEuroMikro(p.verbrauchtMikroEuro)} / {formatEuroMikro(p.kostenLimitMikroEuro)} / {formatEuroMikro(p.restMikroEuro)}
                        </td>
                        <td data-label="Letzte Nutzung">{formatDatumZeit(p.letzteNutzungAm)}</td>
                        <td data-label="Status">
                          <PilotPill tone={ton.cls} label={ton.label} icon={ton.icon} />
                          {p.sperrgrund && <div className="c15-kik-kpi-sub">{p.sperrgrund}</div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ================= EINZELANSICHT PILOTBETRIEB (alle 20 §-3-Kennzahlen) ================= */}
        {(auswahlSchluessel || detail || detailLaedt || detailFehler) && (
          <div className="c15-kik-detail-block c15-kik-form-stapel" data-testid="ki-pilot-einzelansicht">
            <div className="c15-kik-budget-kopf">
              <div>
                <h3 className="c15-kik-detail-block-titel">
                  Einzelansicht Pilotbetrieb: {detail?.unternehmensName || detail?.mandantId || auswahlSchluessel}
                </h3>
                {detail && (
                  <p className="c15-kik-karte-untertitel">
                    Raum {detail.raum} · Kennung {detail.mandantId} · Pilot-Nr. {detail.pilotNummer ?? "—"}
                    {detail.preisversion ? ` · Preisversion ${detail.preisversion}` : ""}
                  </p>
                )}
              </div>
              <div className="c15-kik-kopf-aktionen">
                {detailTon && <PilotPill tone={detailTon.cls} label={detailTon.label} icon={detailTon.icon} />}
                <Btn size="sm" kind="quiet" onClick={onDetailSchliessen}>Schließen</Btn>
              </div>
            </div>

            {detailLaedt && (
              <div className="c15-kik-leer" role="status">
                <Icon n="info" size={16} />
                <span>Lade Einzelansicht …</span>
              </div>
            )}
            {detailFehler && (
              <div className="c15-kik-banner c15-kik-banner--danger" role="alert">
                <Icon n="warnung" size={16} />
                <span>{detailFehler}</span>
              </div>
            )}

            {detail && (
              <>
                <div className="c15-kik-budget-karte">
                  <div className="c15-kik-budget-kopf">
                    <span className="c15-kik-budget-name">Ausschöpfung (Maximum aus Credits &amp; internem Kostenlimit)</span>
                    <PilotPill
                      tone={detailTon ? detailTon.cls : "neutral"}
                      label={formatProzent(detail.ausschoepfung?.maxProzent)}
                    />
                  </div>
                  <div className="c15-kik-meter">
                    <progress
                      className={progressKlasse(detail.ausschoepfung?.warnstufe, detail.pausiert === true, detail.abgelaufen === true)}
                      value={Math.max(0, Math.min(100, Math.round(detail.ausschoepfung?.maxProzent || 0)))}
                      max={100}
                      aria-label="Ausschöpfung Pilotbetrieb"
                      aria-valuetext={`${formatProzent(detail.ausschoepfung?.maxProzent)} ausgeschöpft`}
                    />
                    <span className="c15-kik-meter-mark c15-kik-meter-mark--75" aria-hidden="true" />
                    <span className="c15-kik-meter-mark c15-kik-meter-mark--90" aria-hidden="true" />
                    <span className="c15-kik-meter-mark c15-kik-meter-mark--100" aria-hidden="true" />
                  </div>
                  <div className="c15-kik-budget-zahlen">
                    <span>Credits: {formatProzent(detail.ausschoepfung?.creditProzent)}</span>
                    <span>Kosten: {formatProzent(detail.ausschoepfung?.kostenProzent)}</span>
                    <span>Grund: {detail.ausschoepfung?.erschoepfungsGrund || "—"}</span>
                  </div>
                </div>

                <dl className="c15-kik-dl" data-testid="ki-pilot-detail-kennzahlen">
                  <div className="c15-kik-dl-item"><dt>Unternehmensname</dt><dd>{detail.unternehmensName || "—"}</dd></div>
                  <div className="c15-kik-dl-item"><dt>Kennung / Raum</dt><dd>{detail.mandantId} ({detail.raum})</dd></div>
                  <div className="c15-kik-dl-item"><dt>Pilotnummer</dt><dd>{detail.pilotNummer ?? "—"}</dd></div>
                  <div className="c15-kik-dl-item"><dt>Pilotbeginn / -ende</dt><dd>{formatDatum(detail.pilotBeginn)} – {formatDatum(detail.pilotEnde)}</dd></div>
                  <div className="c15-kik-dl-item"><dt>Resttage</dt><dd>{formatZahl(detail.verbleibendeTage)}</dd></div>
                  <div className="c15-kik-dl-item"><dt>Credits zugewiesen</dt><dd>{formatZahl(detail.zugewiesenCredits)}</dd></div>
                  <div className="c15-kik-dl-item"><dt>Credits verbraucht</dt><dd>{formatZahl(detail.verbrauchtCredits)}</dd></div>
                  <div className="c15-kik-dl-item"><dt>Credits Rest</dt><dd>{formatZahl(detail.restCredits)}</dd></div>
                  <div className="c15-kik-dl-item"><dt>API-Kostenlimit (EUR)</dt><dd>{formatEuroMikro(detail.kostenLimitMikroEuro)}</dd></div>
                  <div className="c15-kik-dl-item"><dt>Tatsächliche Kosten (EUR)</dt><dd>{formatEuroMikro(detail.verbrauchtMikroEuro)}</dd></div>
                  <div className="c15-kik-dl-item"><dt>Restbudget (EUR)</dt><dd>{formatEuroMikro(detail.restMikroEuro)}</dd></div>
                  <div className="c15-kik-dl-item"><dt>Reservierte Kosten (EUR)</dt><dd>{formatEuroMikro(detail.reserviertMikroEuro)}</dd></div>
                  <div className="c15-kik-dl-item">
                    <dt>Verbrauch heute</dt>
                    <dd>
                      {formatZahl(detail.verbrauchHeute?.credits)} Cr · {formatEuroMikro(detail.verbrauchHeute?.mikroEuro)}
                      {" "}({formatZahl(detail.verbrauchHeute?.aufrufe)} Aufrufe)
                    </dd>
                  </div>
                  <div className="c15-kik-dl-item">
                    <dt>Verbrauch laufender Monat</dt>
                    <dd>
                      {formatZahl(detail.verbrauchMonat?.credits)} Cr · {formatEuroMikro(detail.verbrauchMonat?.mikroEuro)}
                      {" "}({formatZahl(detail.verbrauchMonat?.aufrufe)} Aufrufe)
                    </dd>
                  </div>
                  <div className="c15-kik-dl-item">
                    <dt>Verbrauch gesamt</dt>
                    <dd>
                      {formatZahl(detail.verbrauchtCredits)} Cr · {formatEuroMikro(detail.verbrauchtMikroEuro)}
                      {" "}({formatZahl(detailAufrufeGesamt)} Aufrufe)
                    </dd>
                  </div>
                  <div className="c15-kik-dl-item">
                    <dt>Erfolgreiche / fehlgeschlagene Aufrufe</dt>
                    <dd>{formatZahl(detail.erfolgAufrufe)} / {formatZahl(detail.fehlerAufrufe)}</dd>
                  </div>
                  <div className="c15-kik-dl-item"><dt>Letzte Nutzung</dt><dd>{formatDatumZeit(detail.letzteNutzungAm)}</dd></div>
                  <div className="c15-kik-dl-item">
                    <dt>Warnstatus</dt>
                    <dd>
                      Stufe {formatZahl(detail.ausschoepfung?.warnstufe)} %
                      {Array.isArray(detail.warnungenGesendet) && detail.warnungenGesendet.length > 0
                        ? ` (gesendet: ${detail.warnungenGesendet.join(", ")} %)`
                        : ""}
                    </dd>
                  </div>
                  <div className="c15-kik-dl-item"><dt>Sperrgrund</dt><dd>{detail.sperrgrund || (detail.pausiert ? "Pausiert" : "—")}</dd></div>
                  <div className="c15-kik-dl-item"><dt>Offene Reservierungen</dt><dd>{formatZahl(detail.offeneReservierungenAnzahl)}</dd></div>
                </dl>

                {/* Verbrauch je KI-Funktion */}
                <div className="c15-kik-pt-block">
                  <h4 className="c15-kik-detail-block-titel">Verbrauch je KI-Funktion</h4>
                  {detailFunktionen.length === 0 ? (
                    <div className="c15-kik-leer" role="status">
                      <Icon n="info" size={16} />
                      <span>Noch kein funktionsbezogener Verbrauch erfasst.</span>
                    </div>
                  ) : (
                    <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Verbrauch je KI-Funktion">
                      <table className="c15-kik-tabelle c15-kik-tabelle--stapel">
                        <thead>
                          <tr>
                            <th scope="col">Funktion</th>
                            <th scope="col" className="c15-kik-zahl">Aufrufe</th>
                            <th scope="col" className="c15-kik-zahl">Fehler</th>
                            <th scope="col" className="c15-kik-zahl">Credits</th>
                            <th scope="col" className="c15-kik-zahl">Kosten (EUR)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailFunktionen.map(([fnKey, w]) => (
                            <tr key={fnKey}>
                              <td data-label="Funktion">{fnKey}</td>
                              <td data-label="Aufrufe" className="c15-kik-zahl">{formatZahl(w?.aufrufe)}</td>
                              <td data-label="Fehler" className="c15-kik-zahl">{formatZahl(w?.fehler ?? 0)}</td>
                              <td data-label="Credits" className="c15-kik-zahl">{formatZahl(w?.credits)}</td>
                              <td data-label="Kosten (EUR)" className="c15-kik-zahl">{formatEuroMikro(w?.mikroEuro)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Änderungshistorie */}
                <div className="c15-kik-pt-block">
                  <h4 className="c15-kik-detail-block-titel">Historie sämtlicher Budgetänderungen ({detailHistorie.length})</h4>
                  {detailHistorie.length === 0 ? (
                    <div className="c15-kik-leer" role="status">
                      <Icon n="info" size={16} />
                      <span>Keine Budgetänderungen protokolliert.</span>
                    </div>
                  ) : (
                    <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Historie sämtlicher Budgetänderungen">
                      <table className="c15-kik-tabelle c15-kik-tabelle--stapel" data-testid="ki-pilot-historie-tabelle">
                        <thead>
                          <tr>
                            <th scope="col">Zeitpunkt</th>
                            <th scope="col">Von</th>
                            <th scope="col">Aktion</th>
                            <th scope="col">Vorher</th>
                            <th scope="col">Neu</th>
                            <th scope="col">Begründung</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailHistorie.map((h, i) => (
                            <tr key={`${h.am || "h"}-${i}`}>
                              <td data-label="Zeitpunkt">{formatDatumZeit(h.am)}</td>
                              <td data-label="Von">{h.von || "—"}</td>
                              <td data-label="Aktion">{h.aktion || "—"}</td>
                              <td data-label="Vorher">{kurzeHistorieWerte(h.vorher)}</td>
                              <td data-label="Neu">{kurzeHistorieWerte(h.neu)}</td>
                              <td data-label="Begründung">{h.begruendung || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Betriebseigene Nachbewilligungen */}
                {detailAnfragen.length > 0 && (
                  <div className="c15-kik-pt-block">
                    <h4 className="c15-kik-detail-block-titel">Nachbewilligungsanfragen dieses Betriebs ({detailAnfragen.length})</h4>
                    <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Nachbewilligungsanfragen Pilotbetrieb">
                      <table className="c15-kik-tabelle c15-kik-tabelle--stapel">
                        <thead>
                          <tr>
                            <th scope="col">Anfrage-ID</th>
                            <th scope="col">Status</th>
                            <th scope="col">Angefragt</th>
                            <th scope="col" className="c15-kik-zahl">Wunsch / Bewilligt</th>
                            <th scope="col">Begründung / Vermerke</th>
                            <th scope="col">Aktion</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailAnfragen.map((a) => (
                            <tr key={a.anfrageId}>
                              <td data-label="Anfrage-ID">{a.anfrageId}</td>
                              <td data-label="Status">
                                <PilotPill
                                  tone={a.status === "genehmigt" ? "ok" : a.status === "abgelehnt" ? "danger" : a.status === "teilgenehmigt" ? "info" : "warn"}
                                  label={a.status}
                                />
                              </td>
                              <td data-label="Angefragt">{formatDatumZeit(a.angefragtAm)}</td>
                              <td data-label="Wunsch / Bewilligt" className="c15-kik-zahl">
                                {formatZahl(a.gewuenschteCredits)} / {formatZahl(a.bewilligteCredits)} Cr
                              </td>
                              <td data-label="Begründung">
                                {a.begruendung || "—"}
                                {a.kommentarKunde ? ` · Kunde: ${a.kommentarKunde}` : ""}
                                {a.internVermerk ? ` · Intern: ${a.internVermerk}` : ""}
                              </td>
                              <td data-label="Aktion">
                                {a.status === "offen" ? (
                                  <Btn
                                    size="sm"
                                    kind="plain"
                                    onClick={() => onEntscheidFeldWechsel("anfrageId", a.anfrageId)}
                                  >
                                    Auswählen
                                  </Btn>
                                ) : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ================= BETREIBERAKTIONEN (2FA + Pflicht-Begründung) ================= */}
        <div className="c15-kik-zwei-spalten c15-kik-noprint">
          {/* 1. Globale Konfiguration & Pilotfinanzierung */}
          <form
            className="c15-kik-detail-block c15-kik-form-stapel"
            data-testid="ki-pilot-konfig-form"
            onSubmit={(e) => {
              e.preventDefault();
              onKonfigSpeichern();
            }}
          >
            <h3 className="c15-kik-detail-block-titel">Globale Pilot-Konfiguration (2FA-geschützt)</h3>
            <p className="c15-kik-karte-untertitel">
              Standardkontingente, globales Monatslimit, Gesamt-Betriebslimit, zugewiesene Pilotfinanzierung und globale Pause.
              Leere Betragsfelder lassen den bisherigen Wert unverändert.
            </p>
            <div className="c15-kik-form-raster">
              <Field label="Standard-Credits je Pilot">
                <Inp
                  id="pilot-konfig-credits"
                  type="number"
                  min={0}
                  step={1}
                  placeholder={u?.konfig ? String(u.konfig.standardCredits) : String(PILOT_BUDGET_STANDARD_BE24.credits)}
                  value={konfigForm.standardCredits}
                  onChange={(e) => onKonfigFeldWechsel("standardCredits", e.target.value)}
                />
              </Field>
              <Field label="Standard-Kostenlimit (EUR)">
                <Inp
                  id="pilot-konfig-std-limit"
                  type="text"
                  inputMode="decimal"
                  placeholder={u?.konfig ? String(mikroZuEuro(u.konfig.standardKostenLimitMikroEuro) ?? "") : "20"}
                  value={konfigForm.standardKostenLimitEuro}
                  onChange={(e) => onKonfigFeldWechsel("standardKostenLimitEuro", e.target.value)}
                />
              </Field>
              <Field label="Globales Monatslimit (EUR)">
                <Inp
                  id="pilot-konfig-monatslimit"
                  type="text"
                  inputMode="decimal"
                  placeholder={u?.konfig ? String(mikroZuEuro(u.konfig.globalesMonatsLimitMikroEuro) ?? "") : "100"}
                  value={konfigForm.globalesMonatsLimitEuro}
                  onChange={(e) => onKonfigFeldWechsel("globalesMonatsLimitEuro", e.target.value)}
                />
              </Field>
              <Field label="Gesamt-Betriebslimit (EUR)">
                <Inp
                  id="pilot-konfig-gesamtlimit"
                  type="text"
                  inputMode="decimal"
                  placeholder={u?.konfig ? String(mikroZuEuro(u.konfig.gesamtBetriebsLimitMikroEuro) ?? "") : "400"}
                  value={konfigForm.gesamtBetriebsLimitEuro}
                  onChange={(e) => onKonfigFeldWechsel("gesamtBetriebsLimitEuro", e.target.value)}
                />
              </Field>
              <Field label="Zugewiesene Pilotfinanzierung (EUR)" hint="Startwert 0 € (fail-closed). Pool 54,75 € bleibt unangetastet.">
                <Inp
                  id="pilot-konfig-finanzierung"
                  type="text"
                  inputMode="decimal"
                  placeholder={u?.konfig ? String(mikroZuEuro(u.konfig.zugewiesenePilotFinanzierungMikroEuro) ?? "") : "0"}
                  value={konfigForm.zugewiesenePilotFinanzierungEuro}
                  onChange={(e) => onKonfigFeldWechsel("zugewiesenePilotFinanzierungEuro", e.target.value)}
                />
              </Field>
            </div>
            <label className="c15-kik-check" htmlFor="pilot-konfig-global-pause">
              <input
                id="pilot-konfig-global-pause"
                type="checkbox"
                checked={konfigForm.globalPausiert === true}
                onChange={(e) => onKonfigFeldWechsel("globalPausiert", e.target.checked === true)}
              />
              <span className="c15-kik-check-text">Alle Pilot-KI-Aufrufe global pausieren</span>
            </label>
            <Field label="Begründung (Pflichtfeld)">
              <Inp
                id="pilot-konfig-begruendung"
                maxLength={500}
                required
                value={konfigForm.begruendung}
                placeholder="Dokumentierte Begründung für das Audit-Protokoll"
                onChange={(e) => onKonfigFeldWechsel("begruendung", e.target.value)}
              />
            </Field>
            <Field label="Frischer 2FA-Code (Pflichtfeld)">
              <Inp
                {...CODEFELD}
                id="pilot-konfig-2fa"
                maxLength={16}
                placeholder="6-stelliger Code"
                value={konfigForm.zweifaktor}
                onChange={(e) => onKonfigFeldWechsel("zweifaktor", e.target.value)}
              />
            </Field>
            {konfigFehler && (
              <div className="c15-kik-banner c15-kik-banner--danger" role="alert">
                <Icon n="warnung" size={16} />
                <span>{konfigFehler}</span>
              </div>
            )}
            <div className="c15-kik-schritt-leiste">
              <Btn
                type="submit"
                kind="primary"
                disabled={konfigLaeuft || !konfigForm.begruendung.trim() || konfigForm.zweifaktor.trim().length < 6}
              >
                <Icon n="schild" size={14} /> {konfigLaeuft ? "Speichere …" : "Konfiguration speichern"}
              </Btn>
            </div>
          </form>

          {/* 2. Einzelbetrieb-Aktion */}
          <form
            className="c15-kik-detail-block c15-kik-form-stapel"
            data-testid="ki-pilot-aktion-form"
            onSubmit={(e) => {
              e.preventDefault();
              onAktionAusfuehren();
            }}
          >
            <h3 className="c15-kik-detail-block-titel">Einzelbetrieb steuern (2FA-geschützt)</h3>
            <p className="c15-kik-karte-untertitel">
              Credits oder internes Kostenlimit anpassen, kostenfrei aufstocken, Betrieb pausieren oder freigeben.
              Ein Senken unter den Verbrauch sperrt weitere kostenpflichtige KI-Aufrufe ohne Datenverlust.
            </p>
            <div className="c15-kik-form-raster">
              <Field label="Pilotbetrieb">
                <Sel
                  id="pilot-aktion-betrieb"
                  value={aktionForm.zielSchluessel}
                  onChange={(e) => onAktionFeldWechsel("zielSchluessel", e.target.value)}
                >
                  <option value="">— Betrieb wählen —</option>
                  {piloten.map((p) => {
                    const k = pilotSchluessel(p);
                    return (
                      <option key={k} value={k}>
                        {p.unternehmensName || p.mandantId} ({p.raum})
                      </option>
                    );
                  })}
                </Sel>
              </Field>
              <Field label="Aktion">
                <Sel
                  id="pilot-aktion-typ"
                  value={aktionForm.aktion}
                  onChange={(e) => onAktionFeldWechsel("aktion", e.target.value)}
                >
                  {PILOT_AKTIONEN.map((a) => (
                    <option key={a.id} value={a.id}>{a.label}</option>
                  ))}
                </Sel>
              </Field>
              {gewaehlteAktion.brauchtCredits && (
                <Field label="Credits">
                  <Inp
                    id="pilot-aktion-credits"
                    type="number"
                    min={0}
                    step={1}
                    value={aktionForm.credits}
                    onChange={(e) => onAktionFeldWechsel("credits", e.target.value)}
                  />
                </Field>
              )}
              {gewaehlteAktion.brauchtKosten && (
                <Field label="API-Kostenlimit (EUR)">
                  <Inp
                    id="pilot-aktion-kosten"
                    type="text"
                    inputMode="decimal"
                    value={aktionForm.kostenLimitEuro}
                    onChange={(e) => onAktionFeldWechsel("kostenLimitEuro", e.target.value)}
                  />
                </Field>
              )}
            </div>
            <Field label="Begründung / Sperrgrund (Pflichtfeld)">
              <Inp
                id="pilot-aktion-grund"
                maxLength={500}
                required
                value={aktionForm.grund}
                placeholder="Dokumentierte Begründung für das Audit-Protokoll"
                onChange={(e) => onAktionFeldWechsel("grund", e.target.value)}
              />
            </Field>
            <Field label="Frischer 2FA-Code (Pflichtfeld)">
              <Inp
                {...CODEFELD}
                id="pilot-aktion-2fa"
                maxLength={16}
                placeholder="6-stelliger Code"
                value={aktionForm.zweifaktor}
                onChange={(e) => onAktionFeldWechsel("zweifaktor", e.target.value)}
              />
            </Field>
            {aktionFehler && (
              <div className="c15-kik-banner c15-kik-banner--danger" role="alert">
                <Icon n="warnung" size={16} />
                <span>{aktionFehler}</span>
              </div>
            )}
            <div className="c15-kik-schritt-leiste">
              <Btn
                type="submit"
                kind="primary"
                disabled={aktionLaeuft || !aktionForm.zielSchluessel || !aktionForm.grund.trim() || aktionForm.zweifaktor.trim().length < 6}
              >
                <Icon n="schild" size={14} /> {aktionLaeuft ? "Führe aus …" : "Aktion ausführen"}
              </Btn>
            </div>
          </form>
        </div>

        {/* 3. Nachbewilligungsanfragen entscheiden */}
        <form
          className="c15-kik-detail-block c15-kik-form-stapel c15-kik-noprint"
          data-testid="ki-pilot-entscheid-form"
          onSubmit={(e) => {
            e.preventDefault();
            onEntscheidAusfuehren();
          }}
        >
          <h3 className="c15-kik-detail-block-titel">
            Nachbewilligungsanfrage entscheiden (2FA-geschützt)
          </h3>
          <p className="c15-kik-karte-untertitel">
            Keine automatische Genehmigung, keine automatische Verlängerung der 60-Tage-Laufzeit oder globaler Obergrenzen.
          </p>
          <div className="c15-kik-form-raster">
            <Field label="Anfrage-ID">
              {offeneAnfragenListe.length > 0 ? (
                <Sel
                  id="pilot-entscheid-anfrage"
                  value={entscheidForm.anfrageId}
                  onChange={(e) => onEntscheidFeldWechsel("anfrageId", e.target.value)}
                >
                  <option value="">— Offene Anfrage wählen —</option>
                  {offeneAnfragenListe.map((a) => (
                    <option key={a.anfrageId} value={a.anfrageId}>
                      {a.anfrageId} ({a.mandantId || "Betrieb"} · {formatZahl(a.gewuenschteCredits)} Cr)
                    </option>
                  ))}
                </Sel>
              ) : (
                <Inp
                  id="pilot-entscheid-anfrage"
                  value={entscheidForm.anfrageId}
                  placeholder="pna_…"
                  onChange={(e) => onEntscheidFeldWechsel("anfrageId", e.target.value)}
                />
              )}
            </Field>
            <Field label="Entscheidung">
              <Sel
                id="pilot-entscheid-status"
                value={entscheidForm.entscheidung}
                onChange={(e) => onEntscheidFeldWechsel("entscheidung", e.target.value)}
              >
                {PILOT_ENTSCHEIDUNGEN.map((d) => (
                  <option key={d.id} value={d.id}>{d.label}</option>
                ))}
              </Sel>
            </Field>
            {entscheidForm.entscheidung !== "abgelehnt" && (
              <>
                <Field label="Bewilligte Credits">
                  <Inp
                    id="pilot-entscheid-credits"
                    type="number"
                    min={0}
                    step={1}
                    value={entscheidForm.bewilligteCredits}
                    onChange={(e) => onEntscheidFeldWechsel("bewilligteCredits", e.target.value)}
                  />
                </Field>
                <Field label="Interne Kostenlimit-Erhöhung (EUR)">
                  <Inp
                    id="pilot-entscheid-kosten"
                    type="text"
                    inputMode="decimal"
                    value={entscheidForm.bewilligteKostenLimitErhoehungEuro}
                    onChange={(e) => onEntscheidFeldWechsel("bewilligteKostenLimitErhoehungEuro", e.target.value)}
                  />
                </Field>
              </>
            )}
            <Field label="Kundenkommentar (kundensicher, ohne EUR!)">
              <Inp
                id="pilot-entscheid-kommentar"
                maxLength={1000}
                value={entscheidForm.kommentarKunde}
                placeholder="Sichtbar für den Pilotbetrieb"
                onChange={(e) => onEntscheidFeldWechsel("kommentarKunde", e.target.value)}
              />
            </Field>
            <Field label="Interner Vermerk (nur Betreiber)">
              <Inp
                id="pilot-entscheid-intern"
                maxLength={1000}
                value={entscheidForm.internVermerk}
                placeholder="Niemals für Kunden sichtbar"
                onChange={(e) => onEntscheidFeldWechsel("internVermerk", e.target.value)}
              />
            </Field>
            <Field label="Begründung (Pflichtfeld)">
              <Inp
                id="pilot-entscheid-begruendung"
                maxLength={500}
                required
                value={entscheidForm.begruendung}
                placeholder="Audit-Begründung"
                onChange={(e) => onEntscheidFeldWechsel("begruendung", e.target.value)}
              />
            </Field>
            <Field label="Frischer 2FA-Code (Pflichtfeld)">
              <Inp
                {...CODEFELD}
                id="pilot-entscheid-2fa"
                maxLength={16}
                placeholder="6-stelliger Code"
                value={entscheidForm.zweifaktor}
                onChange={(e) => onEntscheidFeldWechsel("zweifaktor", e.target.value)}
              />
            </Field>
          </div>
          {entscheidFehler && (
            <div className="c15-kik-banner c15-kik-banner--danger" role="alert">
              <Icon n="warnung" size={16} />
              <span>{entscheidFehler}</span>
            </div>
          )}
          <div className="c15-kik-schritt-leiste">
            <Btn
              type="submit"
              kind="primary"
              disabled={entscheidLaeuft || !entscheidForm.anfrageId.trim() || !entscheidForm.begruendung.trim() || entscheidForm.zweifaktor.trim().length < 6}
            >
              <Icon n="schild" size={14} /> {entscheidLaeuft ? "Speichere …" : "Entscheidung speichern"}
            </Btn>
          </div>
        </form>
      </div>
    </section>
  );
}

/* ==================== VERBUNDENER CONTAINER (API-CLIENT) ==================== */

export function BetreiberPilotBudget() {
  const [uebersicht, setUebersicht] = useState(null);
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);

  const [auswahlSchluessel, setAuswahlSchluessel] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailLaedt, setDetailLaedt] = useState(false);
  const [detailFehler, setDetailFehler] = useState(null);

  const [konfigForm, setKonfigForm] = useState(() => ({ ...STANDARD_PILOT_KONFIG_FORM }));
  const [konfigLaeuft, setKonfigLaeuft] = useState(false);
  const [konfigFehler, setKonfigFehler] = useState(null);

  const [aktionForm, setAktionForm] = useState(() => ({ ...STANDARD_PILOT_AKTION_FORM }));
  const [aktionLaeuft, setAktionLaeuft] = useState(false);
  const [aktionFehler, setAktionFehler] = useState(null);

  const [entscheidForm, setEntscheidForm] = useState(() => ({ ...STANDARD_PILOT_ENTSCHEID_FORM }));
  const [entscheidLaeuft, setEntscheidLaeuft] = useState(false);
  const [entscheidFehler, setEntscheidFehler] = useState(null);

  const ladeUebersicht = useCallback(async () => {
    setLaedt(true);
    setFehler(null);
    try {
      const daten = await kiPilotUebersicht();
      setUebersicht(daten);
      if (daten && daten.konfig && typeof daten.konfig === "object") {
        setKonfigForm((prev) => ({
          ...prev,
          globalPausiert: daten.konfig.globalPausiert === true,
        }));
      }
    } catch (e) {
      setFehler(e?.message || "Pilotbudget-Übersicht konnte nicht geladen werden.");
    } finally {
      setLaedt(false);
    }
  }, []);

  useEffect(() => {
    ladeUebersicht();
  }, [ladeUebersicht]);

  const ladeDetail = useCallback(async (raum, mandantId) => {
    const key = pilotSchluessel({ raum, mandantId });
    setAuswahlSchluessel(key);
    setAktionForm((prev) => ({ ...prev, zielSchluessel: key }));
    setDetailLaedt(true);
    setDetailFehler(null);
    try {
      const d = await kiPilotDetail(mandantId, raum);
      setDetail(d);
    } catch (e) {
      setDetailFehler(e?.message || "Einzelansicht des Pilotbetriebs konnte nicht geladen werden.");
      setDetail(null);
    } finally {
      setDetailLaedt(false);
    }
  }, []);

  const handleExport = useCallback(async (format) => {
    setFehler(null);
    try {
      const { blob, dateiname } = await kiPilotExport(format);
      if (typeof document !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = dateiname;
        if (document.body && typeof document.body.appendChild === "function") document.body.appendChild(a);
        try { a.click(); } finally {
          if (a.parentNode) a.parentNode.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
      }
      setMeldung(`Pilotbudget-Export (${format.toUpperCase()}) erstellt.`);
    } catch (e) {
      setFehler(e?.message || "Pilotbudget-Export fehlgeschlagen.");
    }
  }, []);

  const handleKonfigSpeichern = useCallback(async () => {
    setKonfigLaeuft(true);
    setKonfigFehler(null);
    setMeldung(null);
    const begruendung = konfigForm.begruendung.trim();
    const zweifaktor = konfigForm.zweifaktor.trim();
    if (!begruendung || zweifaktor.length < 6) {
      setKonfigFehler("Bitte Begründung und frischen 2FA-Code angeben.");
      setKonfigLaeuft(false);
      return;
    }
    const payload = {
      globalPausiert: konfigForm.globalPausiert === true,
      begruendung,
      zweifaktor,
    };
    const stdCr = optionalGanzzahl(konfigForm.standardCredits);
    if (stdCr !== null) {
      if (Number.isNaN(stdCr)) {
        setKonfigFehler("Standard-Credits muss eine nicht-negative ganze Zahl sein.");
        setKonfigLaeuft(false);
        return;
      }
      payload.standardCredits = stdCr;
    }
    const euroFelder = [
      ["standardKostenLimitEuro", "standardKostenLimitMikroEuro", "Standard-Kostenlimit"],
      ["globalesMonatsLimitEuro", "globalesMonatsLimitMikroEuro", "Globales Monatslimit"],
      ["gesamtBetriebsLimitEuro", "gesamtBetriebsLimitMikroEuro", "Gesamt-Betriebslimit"],
      ["zugewiesenePilotFinanzierungEuro", "zugewiesenePilotFinanzierungMikroEuro", "Pilotfinanzierung"],
    ];
    for (const [src, dst, label] of euroFelder) {
      const roh = String(konfigForm[src] ?? "").trim();
      if (!roh) continue;
      const mikro = euroTextZuMikro(roh);
      if (mikro === null) {
        setKonfigFehler(`${label} ist kein gültiger nicht-negativer Euro-Betrag.`);
        setKonfigLaeuft(false);
        return;
      }
      payload[dst] = mikro;
    }
    try {
      await kiPilotKonfigSpeichern(payload);
      setKonfigForm((prev) => ({
        ...STANDARD_PILOT_KONFIG_FORM,
        globalPausiert: prev.globalPausiert,
      }));
      setMeldung("Pilot-Konfiguration gespeichert.");
      await ladeUebersicht();
    } catch (e) {
      setKonfigFehler(e?.message || "Konfiguration konnte nicht gespeichert werden.");
    } finally {
      setKonfigLaeuft(false);
    }
  }, [konfigForm, ladeUebersicht]);

  const handleAktionAusfuehren = useCallback(async () => {
    setAktionLaeuft(true);
    setAktionFehler(null);
    setMeldung(null);
    const ziel = pilotSchluesselTrennen(aktionForm.zielSchluessel);
    const grund = aktionForm.grund.trim();
    const zweifaktor = aktionForm.zweifaktor.trim();
    if (!ziel || !grund || zweifaktor.length < 6) {
      setAktionFehler("Bitte Pilotbetrieb, Begründung und frischen 2FA-Code angeben.");
      setAktionLaeuft(false);
      return;
    }
    const meta = PILOT_AKTIONEN.find((a) => a.id === aktionForm.aktion) || PILOT_AKTIONEN[0];
    const payload = {
      raum: ziel.raum,
      mandantId: ziel.mandantId,
      aktion: aktionForm.aktion,
      grund,
      zweifaktor,
    };
    if (meta.brauchtCredits && String(aktionForm.credits).trim() !== "") {
      const cr = optionalGanzzahl(aktionForm.credits);
      if (cr === null || Number.isNaN(cr)) {
        setAktionFehler("Credits muss eine nicht-negative ganze Zahl sein.");
        setAktionLaeuft(false);
        return;
      }
      payload.credits = cr;
    }
    if (meta.brauchtKosten && String(aktionForm.kostenLimitEuro).trim() !== "") {
      const mikro = euroTextZuMikro(aktionForm.kostenLimitEuro);
      if (mikro === null) {
        setAktionFehler("API-Kostenlimit muss ein gültiger nicht-negativer Euro-Betrag sein.");
        setAktionLaeuft(false);
        return;
      }
      payload.kostenLimitMikroEuro = mikro;
    }
    try {
      await kiPilotAktion(payload);
      setAktionForm((prev) => ({
        ...prev,
        credits: "",
        kostenLimitEuro: "",
        grund: "",
        zweifaktor: "",
      }));
      setMeldung(`Pilot-Aktion „${meta.label}“ ausgeführt.`);
      await ladeUebersicht();
      await ladeDetail(ziel.raum, ziel.mandantId);
    } catch (e) {
      setAktionFehler(e?.message || "Pilot-Aktion fehlgeschlagen.");
    } finally {
      setAktionLaeuft(false);
    }
  }, [aktionForm, ladeUebersicht, ladeDetail]);

  const handleEntscheidAusfuehren = useCallback(async () => {
    setEntscheidLaeuft(true);
    setEntscheidFehler(null);
    setMeldung(null);
    const anfrageId = entscheidForm.anfrageId.trim();
    const begruendung = entscheidForm.begruendung.trim();
    const zweifaktor = entscheidForm.zweifaktor.trim();
    if (!anfrageId || !begruendung || zweifaktor.length < 6) {
      setEntscheidFehler("Bitte Anfrage-ID, Begründung und frischen 2FA-Code angeben.");
      setEntscheidLaeuft(false);
      return;
    }
    const payload = {
      anfrageId,
      entscheidung: entscheidForm.entscheidung,
      begruendung,
      zweifaktor,
      ...(entscheidForm.kommentarKunde.trim() ? { kommentarKunde: entscheidForm.kommentarKunde.trim() } : {}),
      ...(entscheidForm.internVermerk.trim() ? { internVermerk: entscheidForm.internVermerk.trim() } : {}),
    };
    if (entscheidForm.entscheidung !== "abgelehnt") {
      if (String(entscheidForm.bewilligteCredits).trim() !== "") {
        const cr = optionalGanzzahl(entscheidForm.bewilligteCredits);
        if (cr === null || Number.isNaN(cr)) {
          setEntscheidFehler("Bewilligte Credits muss eine nicht-negative ganze Zahl sein.");
          setEntscheidLaeuft(false);
          return;
        }
        payload.bewilligteCredits = cr;
      }
      if (String(entscheidForm.bewilligteKostenLimitErhoehungEuro).trim() !== "") {
        const mikro = euroTextZuMikro(entscheidForm.bewilligteKostenLimitErhoehungEuro);
        if (mikro === null) {
          setEntscheidFehler("Interne Kostenlimit-Erhöhung muss ein gültiger nicht-negativer Euro-Betrag sein.");
          setEntscheidLaeuft(false);
          return;
        }
        payload.bewilligteKostenLimitErhoehungMikroEuro = mikro;
      }
    }
    try {
      await kiPilotAnfrageEntscheiden(payload);
      setEntscheidForm(() => ({ ...STANDARD_PILOT_ENTSCHEID_FORM }));
      setMeldung("Nachbewilligungsanfrage entschieden.");
      await ladeUebersicht();
      const ziel = pilotSchluesselTrennen(auswahlSchluessel);
      if (ziel) await ladeDetail(ziel.raum, ziel.mandantId);
    } catch (e) {
      setEntscheidFehler(e?.message || "Entscheidung konnte nicht gespeichert werden.");
    } finally {
      setEntscheidLaeuft(false);
    }
  }, [entscheidForm, ladeUebersicht, ladeDetail, auswahlSchluessel]);

  return (
    <BetreiberPilotBudgetAnsicht
      uebersicht={uebersicht}
      laedt={laedt}
      fehler={fehler}
      meldung={meldung}
      onNeuLaden={ladeUebersicht}
      onExport={handleExport}
      auswahlSchluessel={auswahlSchluessel}
      onPilotOeffnen={ladeDetail}
      onDetailSchliessen={() => {
        setAuswahlSchluessel("");
        setDetail(null);
        setDetailFehler(null);
      }}
      detail={detail}
      detailLaedt={detailLaedt}
      detailFehler={detailFehler}
      konfigForm={konfigForm}
      onKonfigFeldWechsel={(feld, wert) => {
        setKonfigFehler(null);
        setKonfigForm((prev) => ({ ...prev, [feld]: wert }));
      }}
      onKonfigSpeichern={handleKonfigSpeichern}
      konfigLaeuft={konfigLaeuft}
      konfigFehler={konfigFehler}
      aktionForm={aktionForm}
      onAktionFeldWechsel={(feld, wert) => {
        setAktionFehler(null);
        setAktionForm((prev) => ({ ...prev, [feld]: wert }));
      }}
      onAktionAusfuehren={handleAktionAusfuehren}
      aktionLaeuft={aktionLaeuft}
      aktionFehler={aktionFehler}
      entscheidForm={entscheidForm}
      onEntscheidFeldWechsel={(feld, wert) => {
        setEntscheidFehler(null);
        setEntscheidForm((prev) => ({ ...prev, [feld]: wert }));
      }}
      onEntscheidAusfuehren={handleEntscheidAusfuehren}
      entscheidLaeuft={entscheidLaeuft}
      entscheidFehler={entscheidFehler}
    />
  );
}
