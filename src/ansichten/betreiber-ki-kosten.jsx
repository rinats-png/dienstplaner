/* ==========================================================================
   BETREIBER: INTELLIGENCE – KOSTEN UND VERBRAUCH (W-KIM-04, Crystal 1.5)

   Vollständiges Betreiber-Dashboard ohne externe Diagramm-Bibliotheken,
   ohne Mock-/Beispieldaten im Produktivbetrieb, ohne Farb-Literale und
   ohne literale Haken-/Kreuzzeichen. Strenge Fail-Closed-Darstellung:
   fehlende Google-Daten werden als „Noch nicht synchronisiert“ ausgewiesen,
   fehlende Zahlenwerte als „—“ (niemals vorgetäuschte 0,00 €).
   ========================================================================== */

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { aktivePreisversionId, preisversion } from "../../server/lib/preise.mjs";
import { H1, Btn, Field, Inp, Sel } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { CentricIcon } from "../icons/CentricIcon.jsx";
import { CODEFELD } from "../lib/eingabefelder.js";
import { sitzungsKopf } from "../speicher.js";
import { BetreiberPilotBudget } from "../komponenten/betreiber-pilot-budget.jsx";
import "../crystal15/betreiber-ki-kosten.css";

function aktiveIntelligenceStufen() {
  try {
    const pv = preisversion(aktivePreisversionId());
    return Array.isArray(pv?.intelligence) ? pv.intelligence : [];
  } catch {
    return [];
  }
}

function tarifBezeichnung(id) {
  const stufen = aktiveIntelligenceStufen();
  const treffer = stufen.find((t) => t && t.id === id);
  if (treffer && typeof treffer.name === "string" && treffer.name.trim()) return treffer.name.trim();
  if (id === "intelligence") return "Basis";
  return String(id || "—");
}

/* ========================= KONSTANTEN & METADATEN ========================= */

export const KI_KOSTEN_TITEL = "Intelligence – Kosten und Verbrauch";
export const KI_KOSTEN_UNSYNC_TEXT = "Noch nicht synchronisiert";
export const KI_KOSTEN_TZ_STANDARD = "Europe/Berlin (CET/CEST)";
export const KI_KOSTEN_TZ_GOOGLE = "PST/PDT -> CET/CEST";
export const KI_KOSTEN_TZ_GOOGLE_HINWEIS =
  "Google Cloud rechnet Tages- und Monatsgrenzen in America/Los_Angeles (PST/PDT) ab; Anzeige umgerechnet auf Europe/Berlin (CET/CEST).";

export const KI_KOSTEN_TABS = Object.freeze([
  { id: "uebersicht", label: "Übersicht", icon: "raster" },
  { id: "kunden", label: "Kunden", icon: "personen" },
  { id: "diagramme", label: "Diagramme & Auswertungen", icon: "saeulen" },
  { id: "budget", label: "Budget, Warnungen & Kapazität", icon: "schild" },
  { id: "google", label: "Google-Abgleich & Guthaben", icon: "pruefliste" },
]);

export const KI_KOSTEN_ZEITRAEUME = Object.freeze([
  { id: "heute", label: "Heute" },
  { id: "gestern", label: "Gestern" },
  { id: "7tage", label: "7 Tage" },
  { id: "30tage", label: "30 Tage" },
  { id: "monat", label: "Aktueller Monat" },
  { id: "vormonat", label: "Vormonat" },
  { id: "quartal", label: "Quartal" },
  { id: "jahr", label: "Jahr" },
  { id: "individuell", label: "Individuell" },
]);

export const KI_KOSTEN_KATEGORIEN = Object.freeze([
  { id: "alle", label: "Alle Kategorien" },
  { id: "kunde", label: "Kunde" },
  { id: "pilot", label: "Pilot" },
  { id: "demo", label: "Demo" },
  { id: "test", label: "Test" },
  { id: "entwicklung", label: "Entwicklung" },
]);

export const KI_KOSTEN_TARIF_FILTER = Object.freeze([
  { id: "alle", label: "Alle Tarife" },
  { id: "intelligence", label: `${tarifBezeichnung("intelligence")} (Basis)` },
  { id: "plus", label: tarifBezeichnung("plus") },
  { id: "max", label: tarifBezeichnung("max") },
]);

export const KI_KOSTEN_WARN_FILTER = Object.freeze([
  { id: "alle", label: "Alle Status" },
  { id: "ok", label: "Unauffällig" },
  { id: "hinweis", label: "Hinweis" },
  { id: "warnung", label: "Warnung" },
  { id: "kritisch", label: "Kritisch" },
  { id: "gesperrt", label: "Gesperrt" },
]);

export const KI_KOSTEN_SIM_SCHRITTE = Object.freeze([1, 5, 10, 25, 50, 100, 250]);

export const KI_KOSTEN_ANRECHENBARKEIT = Object.freeze([
  { id: "ungeprueft", label: "Ungeprüft" },
  { id: "anrechenbar", label: "Voll anrechenbar" },
  { id: "eingeschraenkt", label: "Eingeschränkt anrechenbar" },
  { id: "nicht_anrechenbar", label: "Nicht anrechenbar" },
]);

export const KI_KOSTEN_BUCKETS = Object.freeze([
  { code: "A", name: "Tatsächlich gemessener Tokenverbrauch", defaultQuelle: "CENTRIC Server-Ledger", googleTz: false },
  { code: "B", name: "Intern kalkulierte API-Kosten", defaultQuelle: "CENTRIC Verbrauchsrechnung", googleTz: false },
  { code: "C", name: "Reservierte, noch nicht abgerechnete Kosten", defaultQuelle: "CENTRIC Gateway-Reservierung", googleTz: false },
  { code: "D", name: "Von Google ausgewiesene Kosten", defaultQuelle: "Google Cloud Billing (CSV/JSON)", googleTz: true },
  { code: "E", name: "Verrechnete Google-Gutschriften und Guthaben", defaultQuelle: "Google Cloud Billing (CSV/JSON)", googleTz: true },
  { code: "F", name: "Zahlungswirksame Netto-Kosten (D + E)", defaultQuelle: "Abgeleitete Abgleichsrechnung", googleTz: true },
  { code: "G", name: "Ungeklärte Abweichungen (D - B)", defaultQuelle: "Reconciliation-Engine", googleTz: true },
]);

export const KI_KOSTEN_BUDGET_EBENEN = Object.freeze([
  { id: "L1", name: "Globales Monatsbudget" },
  { id: "L2", name: "Globales Tagesbudget" },
  { id: "L3", name: "10-Minuten-Schutzfenster" },
  { id: "L4", name: "Projekt-Obergrenze (Google)" },
  { id: "L5", name: "Kunden-API-Budget (Monat)" },
  { id: "L6", name: "Entwicklungs- & Test-Reserve" },
  { id: "L7", name: "Kundencredits (gesamt)" },
  { id: "L8", name: "Prepaid- / Guthaben-Untergrenze" },
]);

export const KI_KOSTEN_WARN_CODES = Object.freeze([
  { code: "BUDGET_75", label: "Budget-Schwelle 75 %", schwere: "warn" },
  { code: "BUDGET_90", label: "Budget-Schwelle 90 %", schwere: "warn" },
  { code: "BUDGET_100", label: "Budget-Limit 100 % / Drosselung", schwere: "danger" },
  { code: "GUTHABEN_NIEDRIG", label: "Verfügbares Guthaben niedrig", schwere: "danger" },
  { code: "GUTHABEN_ABLAUF", label: "Guthaben-Ablaufdatum bevorstehend", schwere: "warn" },
  { code: "FEHLERQUOTE_HOCH", label: "Erhöhte KI-Fehlerquote", schwere: "warn" },
  { code: "LATENZ_HOCH", label: "Erhöhte Antwortzeit / Latenz", schwere: "warn" },
  { code: "KOSTEN_SPIKE", label: "Ungewöhnlicher Kostenanstieg", schwere: "danger" },
  { code: "SYNC_VERALTET", label: "Google-Billing-Abgleich fehlt / veraltet", schwere: "info" },
  { code: "ABWEICHUNG_GOOGLE", label: "Differenz CENTRIC vs. Google-Abrechnung", schwere: "warn" },
  { code: "CREDIT_ERREICHBARKEIT_P1", label: "P1 Credit-Erreichbarkeit / Tarifdeckung", schwere: "danger" },
]);

export const KI_KOSTEN_DIAGRAMME = Object.freeze([
  { id: "umsatz-vs-api", titel: "1. Umsatz vs. API-Kosten", sub: "Erwarteter Netto-Umsatz gegen kalkulierte API-Kosten" },
  { id: "taegliche-kosten", titel: "2. Tägliche Kosten", sub: "Verlauf pro Tag (Europe/Berlin)" },
  { id: "monatliche-kosten", titel: "3. Monatliche Kosten", sub: "Verlauf pro Kalendermonat" },
  { id: "credits-vs-kontingent", titel: "4. Credit-Verbrauch vs. Kontingent", sub: "Verbrauchte gegen gebuchte Credits" },
  { id: "kosten-nach-tarif", titel: "5. Kosten nach Tarif", sub: "Intelligence Basis, Plus und Max" },
  { id: "kosten-nach-funktion", titel: "6. Kosten nach KI-Funktion", sub: "Verteilung auf CENTRIC-Intelligence-Funktionen" },
  { id: "kosten-nach-modell", titel: "7. Kosten nach Gemini-Modell", sub: "Verteilung nach Modellstufe / Modellname" },
  { id: "kunden-nach-tarif", titel: "8. Kundenverteilung nach Tarif", sub: "Aktive Mandanten je Intelligence-Stufe" },
  { id: "top-kosten-kunden", titel: "9. Top-Kosten-Kunden", sub: "Höchste kalkulierte API-Kosten im Zeitraum" },
  { id: "niedrigste-marge", titel: "10. Kunden mit niedrigster Marge", sub: "Geringster Deckungsbeitrag" },
  { id: "guthaben-verlauf", titel: "11. Guthabenverlauf", sub: "Verifizierte Prepaid- & GCP-Snapshots" },
  { id: "prognose-monatsende", titel: "12. Prognose zum Monatsende", sub: "Bisherige Kosten vs. erwartetes Monatsende" },
  { id: "entwicklung-vs-kunden", titel: "13. Entwicklungs- vs. Kundenkosten", sub: "Interne Tests/Entwicklung getrennt vom Kundenbetrieb" },
  { id: "centric-vs-google", titel: "14. CENTRIC-Kalkulation vs. Google-Abrechnung", sub: "Abgleich kalkulierter gegen bestätigte Google-Kosten" },
]);

export const KI_KOSTEN_KUNDEN_SPALTEN = Object.freeze([
  { id: "name", label: "Kundenname", numeric: false },
  { id: "kundennummer", label: "Kundennummer", numeric: false },
  { id: "betrieb", label: "Betrieb", numeric: false },
  { id: "vertrag", label: "Vertrag", numeric: false },
  { id: "tarif", label: "Tarif", numeric: false },
  { id: "preisNettoEuro", label: "Nettopreis", numeric: true },
  { id: "addOns", label: "Add-ons", numeric: false },
  { id: "creditsGebucht", label: "Credits gebucht", numeric: true },
  { id: "creditsVerbraucht", label: "Credits verbr.", numeric: true },
  { id: "creditsRest", label: "Credits rest", numeric: true },
  { id: "creditsProzent", label: "Credits %", numeric: true },
  { id: "apiBudgetEuro", label: "API-Budget", numeric: true },
  { id: "kalkulierteKostenEuro", label: "Kalk. Kosten", numeric: true },
  { id: "reserviertEuro", label: "Reserviert", numeric: true },
  { id: "budgetRestEuro", label: "Budget rest", numeric: true },
  { id: "budgetProzent", label: "Budget %", numeric: true },
  { id: "trend", label: "Trend", numeric: false },
  { id: "deckungsbeitragEuro", label: "Marge", numeric: true },
  { id: "aufrufe", label: "Aufrufe", numeric: true },
  { id: "letzteNutzung", label: "Letzte Nutzung", numeric: false },
  { id: "prognoseEuro", label: "Prognose", numeric: true },
  { id: "warnstatus", label: "Warnstatus", numeric: false },
]);

/* ========================= FORMATIERER (EHRLICH!) ========================= */

function istZahl(v) {
  return typeof v === "number" && Number.isFinite(v);
}

export function formatEuro(v) {
  if (!istZahl(v)) return "—";
  const normalisiert = Math.round(Math.abs(v) * 100) === 0 ? 0 : v;
  return `${normalisiert.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

export function formatEuroPraezise(v) {
  if (!istZahl(v)) return "—";
  const stellen = v !== 0 && Math.abs(v) < 0.1 ? 4 : 2;
  return `${v.toLocaleString("de-DE", { minimumFractionDigits: stellen, maximumFractionDigits: stellen })} €`;
}

export function formatWarnungsText(text) {
  if (typeof text !== "string" || !text) return "";
  return text.replace(/(-?\d+)\s*Mikroeuro\b/gi, (_treffer, raw) => {
    const euro = Number(raw) / 1_000_000;
    return istZahl(euro) ? formatEuroPraezise(euro) : _treffer;
  });
}

export function formatZahl(v) {
  if (!istZahl(v)) return "—";
  return v.toLocaleString("de-DE", { maximumFractionDigits: 0 });
}

export function formatProzent(v) {
  if (!istZahl(v)) return "—";
  const normalisiert = Math.abs(v) < 0.05 ? 0 : v;
  return `${normalisiert.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

export function formatLatenz(v) {
  if (!istZahl(v)) return "—";
  return `${Math.round(v).toLocaleString("de-DE")} ms`;
}

export function formatDatumZeit(v, leerText = "—") {
  if (v === null || v === undefined || v === "") return leerText;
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

export function formatDatum(v) {
  if (!v) return "—";
  const d = typeof v === "number" ? new Date(v) : new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  try {
    return d.toLocaleDateString("de-DE", {
      timeZone: "Europe/Berlin",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function sichererArray(v) {
  return Array.isArray(v) ? v : [];
}

function ersterZahlWert(...werte) {
  for (const w of werte) {
    if (istZahl(w)) return w;
  }
  return null;
}

function begrenzeProzent(v) {
  if (!istZahl(v)) return 0;
  return Math.max(0, Math.min(100, v));
}

function tonZuPill(status) {
  const s = String(status || "").toLowerCase();
  if (s === "kritisch" || s === "danger" || s === "rot" || s === "gesperrt" || s === "fehler" || s === "p1") {
    return { cls: "danger", icon: "warnung" };
  }
  if (s === "warnung" || s === "warn" || s === "gelb" || s === "veraltet" || s === "teilweise" || s === "eingeschraenkt") {
    return { cls: "warn", icon: "warnung" };
  }
  if (s === "ok" || s === "gruen" || s === "synchronisiert" || s === "verifiziert" || s === "aktiv") {
    return { cls: "ok", icon: "kreis-haken" };
  }
  if (s === "hinweis" || s === "info" || s === "abgeleitet") {
    return { cls: "info", icon: "info" };
  }
  return { cls: "neutral", icon: "kreis-leer" };
}

function StatusPill({ tone, label, icon }) {
  const t = tonZuPill(tone || label);
  const symbol = icon || t.icon;
  return (
    <span className={`c15-kik-pill c15-kik-pill--${t.cls}`}>
      <Icon n={symbol} size={13} />
      <span>{label || "—"}</span>
    </span>
  );
}

const STATUS_CODE_META = Object.freeze({
  ok: { label: "Erfolgreich", tone: "ok" },
  fehler: { label: "Fehler", tone: "danger" },
  zeit: { label: "Zeitüberschreitung", tone: "warn" },
  begrenzt: { label: "Begrenzt (Rate-/Budgetlimit)", tone: "warn" },
  nicht_verfuegbar: { label: "Nicht verfügbar", tone: "danger" },
  ungueltig: { label: "Ungültig", tone: "danger" },
  schema: { label: "Schemafehler", tone: "danger" },
  zu_gross: { label: "Zu groß", tone: "danger" },
  nicht_freigegeben: { label: "Nicht freigegeben", tone: "danger" },
  safety_block: { label: "Sicherheitsblock", tone: "warn" },
  prompt_block: { label: "Prompt blockiert", tone: "warn" },
  vor_transport: { label: "Vor Transport gestoppt", tone: "neutral" },
  abgebrochen_vor_anbieter: { label: "Vor Anbieter abgebrochen", tone: "neutral" },
  unbekannt: { label: "Unbekannt", tone: "neutral" },
});

const STATUS_CODE_RE = /^[a-z0-9_-]{1,48}$/;

function normalisiereTokenAufschluesselung(uebersicht) {
  const tok = (uebersicht && uebersicht.verbrauch && typeof uebersicht.verbrauch === "object"
    && uebersicht.verbrauch.tokens && typeof uebersicht.verbrauch.tokens === "object"
    && !Array.isArray(uebersicht.verbrauch.tokens))
    ? uebersicht.verbrauch.tokens
    : null;
  if (!tok) return null;
  const eingabe = ersterZahlWert(tok.eingabeToken, tok.eingabeGesamt, tok.eingabe);
  const ausgabe = ersterZahlWert(tok.ausgabeToken, tok.ausgabeGesamt, tok.ausgabe);
  const cache = ersterZahlWert(tok.cacheToken, tok.cache, tok.gecacht);
  const thinking = ersterZahlWert(tok.thinkingToken, tok.thinking);
  const toolUse = ersterZahlWert(tok.toolUseToken, tok.toolUse);
  const gesamt = ersterZahlWert(
    tok.gesamt,
    (eingabe !== null && ausgabe !== null) ? eingabe + ausgabe : null,
  );
  if (eingabe === null && ausgabe === null && cache === null && thinking === null && toolUse === null && gesamt === null) {
    return null;
  }
  return [
    { id: "eingabe", label: "Eingabe", wert: formatZahl(eingabe) },
    { id: "ausgabe", label: "Ausgabe", wert: formatZahl(ausgabe) },
    { id: "cache", label: "Cache", wert: formatZahl(cache) },
    { id: "thinking", label: "Thinking", wert: formatZahl(thinking) },
    { id: "toolUse", label: "Tool-Use", wert: formatZahl(toolUse) },
    { id: "gesamt", label: "Gesamt (Ein + Aus)", wert: formatZahl(gesamt), akzent: true },
  ];
}

function normalisiereNachStatus(uebersicht) {
  const roh = (uebersicht && uebersicht.verbrauch && typeof uebersicht.verbrauch === "object"
    && uebersicht.verbrauch.nachStatus && typeof uebersicht.verbrauch.nachStatus === "object"
    && !Array.isArray(uebersicht.verbrauch.nachStatus))
    ? uebersicht.verbrauch.nachStatus
    : null;
  if (!roh) return null;
  const zeilen = [];
  for (const [rohKey, e] of Object.entries(roh)) {
    const code = String(rohKey || "").trim().toLowerCase();
    if (!code || code === "__proto__" || code === "constructor" || code === "prototype" || !STATUS_CODE_RE.test(code)) {
      continue;
    }
    if (!e || typeof e !== "object" || Array.isArray(e)) continue;
    const meta = Object.prototype.hasOwnProperty.call(STATUS_CODE_META, code)
      ? STATUS_CODE_META[code]
      : { label: code, tone: "neutral" };
    const aufrufe = ersterZahlWert(e.aufrufe);
    const credits = ersterZahlWert(e.creditsVerbraucht);
    const kostenMikro = ersterZahlWert(e.kostenIstMikro);
    const unbekanntAnzahl = ersterZahlWert(e.kostenUnbekanntAnzahl) ?? 0;
    const kostenEuro = (kostenMikro === null || (unbekanntAnzahl > 0 && kostenMikro === 0))
      ? null
      : mikroZuEuro(kostenMikro);
    zeilen.push({
      code,
      label: meta.label,
      tone: meta.tone,
      aufrufe,
      credits,
      kostenEuro,
      unbekanntAnzahl,
    });
  }
  zeilen.sort((a, b) => ((b.aufrufe ?? -1) - (a.aufrufe ?? -1)) || a.code.localeCompare(b.code));
  return zeilen;
}

/* =========================== TABELLEN-HILFSWERK =========================== */

function ermittleP1Warnung(uebersicht) {
  if (!uebersicht || typeof uebersicht !== "object") return null;
  if (uebersicht.p1Warnung) return uebersicht.p1Warnung;
  if (uebersicht.kreditErreichbarkeitWarnung) return uebersicht.kreditErreichbarkeitWarnung;
  if (uebersicht.tarifWarnung && String(uebersicht.tarifWarnung.schweregrad || uebersicht.tarifWarnung.prioritaet || "").toUpperCase() === "P1") {
    return uebersicht.tarifWarnung;
  }
  const liste = sichererArray(uebersicht.warnungen);
  return liste.find((w) => {
    const code = String(w?.code || w?.id || "").toUpperCase();
    const prio = String(w?.prioritaet || w?.schweregrad || "").toUpperCase();
    return prio === "P1" || code === "CREDIT_ERREICHBARKEIT_P1" || code === "TARIF_KREDIT_NICHT_ERREICHBAR";
  }) || null;
}

function normalisiereKpis(uebersicht) {
  const k = (uebersicht && uebersicht.kpis && typeof uebersicht.kpis === "object") ? uebersicht.kpis : (uebersicht || {});
  const tv = (k.tarifVerteilung && typeof k.tarifVerteilung === "object") ? k.tarifVerteilung : {};
  const googleSyncVorhanden = k.googleSynchronisiert === true || istZahl(k.bestaetigteGoogleKostenEuro);
  const googleKosten = istZahl(k.bestaetigteGoogleKostenEuro) ? k.bestaetigteGoogleKostenEuro : null;
  const googleAbgleich = (uebersicht && uebersicht.googleAbgleich && typeof uebersicht.googleAbgleich === "object")
    ? uebersicht.googleAbgleich
    : null;
  const googleAbweichungMikro = ersterZahlWert(googleAbgleich?.abweichungMikro, googleAbgleich?.buckets?.G?.wertMikro);
  const googleGutschriftMikro = ersterZahlWert(googleAbgleich?.googleGutschriftenMikro, googleAbgleich?.buckets?.E?.wertMikro);
  const googleNettoMikro = ersterZahlWert(googleAbgleich?.zahlungswirksamMikro, googleAbgleich?.buckets?.F?.wertMikro);
  const googleSubTeile = [];
  if (googleSyncVorhanden) {
    googleSubTeile.push("Aus Google-Billing-Import");
    if (googleAbweichungMikro !== null) {
      const abwEuro = googleAbweichungMikro / 1_000_000;
      const vorz = abwEuro > 0 ? "+" : (abwEuro < 0 ? "-" : "");
      googleSubTeile.push(`Differenz (D - B): ${vorz}${formatEuroPraezise(Math.abs(abwEuro))}`);
    }
    if (googleGutschriftMikro !== null) {
      googleSubTeile.push(`Gutschriften (E): ${formatEuro(googleGutschriftMikro / 1_000_000)}`);
    }
    if (googleNettoMikro !== null) {
      googleSubTeile.push(`Netto (F): ${formatEuro(googleNettoMikro / 1_000_000)}`);
    }
  }
  const googleSub = googleSyncVorhanden ? googleSubTeile.join(" · ") : "Google-Billing-Export noch nicht importiert";
  const guthabenQuelle = k.guthabenQuelle || uebersicht?.guthaben?.quelle || null;
  const guthabenBetrag = ersterZahlWert(k.verfuegbaresGuthabenEuro, uebersicht?.guthaben?.verfuegbarEuro);
  const guthabenReserveEuro = ersterZahlWert(k.entwicklungsReserveEuro, uebersicht?.guthaben?.entwicklungsReserveEuro);
  const guthabenUnterReserve = uebersicht?.guthaben?.deckungUnterReserve === true;
  const guthabenAutoAktiv = uebersicht?.guthaben?.automatischeAufladungAktiv === true;
  const guthabenAutoHinweis = guthabenAutoAktiv
    ? "Automatische Aufladung aktiv — Kostenrisiko beachten"
    : "keine automatische Aufladung";
  const guthabenSub = guthabenUnterReserve
    ? `Unter Entwicklungsreserve — für Kunden 0,00 € verfügbar${guthabenAutoAktiv ? ` · ${guthabenAutoHinweis}` : ""}${guthabenQuelle ? ` · Quelle: ${guthabenQuelle}` : ""}`
    : (guthabenBetrag === 0
      ? `${guthabenReserveEuro !== null && guthabenReserveEuro > 0
        ? "Für Kunden 0,00 € verfügbar (Entwicklungsreserve unangetastet)"
        : "Aufgebraucht (0,00 €)"} — ${guthabenAutoHinweis}${guthabenQuelle ? ` · Quelle: ${guthabenQuelle}` : ""}`
      : (guthabenAutoAktiv
        ? `${guthabenAutoHinweis}${guthabenQuelle ? ` · Quelle: ${guthabenQuelle}` : ""}`
        : (guthabenQuelle ? `Quelle: ${guthabenQuelle}` : "Kein verifizierter Snapshot vorhanden")));

  return [
    { id: "aktiveKiKunden", label: "Aktive KI-Kunden", wert: formatZahl(ersterZahlWert(k.aktiveKiKunden)) },
    { id: "aktiveBetriebe", label: "Aktive Betriebe", wert: formatZahl(ersterZahlWert(k.aktiveBetriebe)) },
    { id: "basisKunden", label: `Tarif Basis (${tarifBezeichnung("intelligence")})`, wert: formatZahl(ersterZahlWert(k.basisKunden, tv.intelligence, tv.basis)) },
    { id: "plusKunden", label: `Tarif ${tarifBezeichnung("plus")}`, wert: formatZahl(ersterZahlWert(k.plusKunden, tv.plus)) },
    { id: "maxKunden", label: `Tarif ${tarifBezeichnung("max")}`, wert: formatZahl(ersterZahlWert(k.maxKunden, tv.max)) },
    { id: "zusatzpaketeAnzahl", label: "Zusatzpakete (Add-ons)", wert: formatZahl(ersterZahlWert(k.zusatzpaketeAnzahl, k.addOnsAnzahl)) },
    { id: "erwarteterMonatsumsatzNettoEuro", label: "Erwarteter Monatsumsatz netto", wert: formatEuro(ersterZahlWert(k.erwarteterMonatsumsatzNettoEuro)), akzent: true },
    { id: "fakturierterUmsatzNettoEuro", label: "Fakturierter Umsatz", wert: formatEuro(ersterZahlWert(k.fakturierterUmsatzNettoEuro)) },
    {
      id: "kalkulierteApiKostenEuro",
      label: "Kalkulierte API-Kosten",
      wert: formatEuro(ersterZahlWert(k.kalkulierteApiKostenEuro)),
      ...(k.kostenUnbekanntAnzahl > 0 || k.kostenUnvollstaendig
        ? {
          ton: "warn",
          sub: k.kostenUnbekanntAnzahl > 0
            ? `${formatZahl(k.kostenUnbekanntAnzahl)} Aufruf(e) mit unbekannten Kosten`
              + (istZahl(k.kostenReserviertBeiUnbekanntEuro) ? ` (${formatEuro(k.kostenReserviertBeiUnbekanntEuro)} reserviert)` : "")
            : "Unvollständig: unbekannte Kosten vorhanden",
        }
        : {}),
    },
    {
      id: "bestaetigteGoogleKostenEuro",
      label: "Bestätigte Google-Kosten",
      wert: googleSyncVorhanden && googleKosten !== null ? formatEuro(googleKosten) : KI_KOSTEN_UNSYNC_TEXT,
      unsync: !googleSyncVorhanden || googleKosten === null,
      sub: googleSub,
    },
    { id: "creditsVerbraucht", label: "Credits verbraucht", wert: formatZahl(ersterZahlWert(k.creditsVerbraucht)) },
    { id: "creditsVerbleibend", label: "Credits verbleibend", wert: formatZahl(ersterZahlWert(k.creditsVerbleibend)) },
    { id: "kiAufrufe", label: "KI-Aufrufe gesamt", wert: formatZahl(ersterZahlWert(k.kiAufrufe)) },
    { id: "erfolgreicheAufrufe", label: "Erfolgreiche Aufrufe", wert: formatZahl(ersterZahlWert(k.erfolgreicheAufrufe)) },
    { id: "fehlerquoteProzent", label: "Fehlerquote", wert: formatProzent(ersterZahlWert(k.fehlerquoteProzent)), ton: istZahl(k.fehlerquoteProzent) && k.fehlerquoteProzent >= 5 ? "danger" : null },
    { id: "durchschnittLatenzMs", label: "Ø Latenz", wert: formatLatenz(ersterZahlWert(k.durchschnittLatenzMs)) },
    { id: "kostenProAufrufEuro", label: "Ø Kosten / Aufruf", wert: formatEuroPraezise(ersterZahlWert(k.kostenProAufrufEuro)) },
    { id: "kostenProKundeEuro", label: "Ø Kosten / Kunde", wert: formatEuro(ersterZahlWert(k.kostenProKundeEuro)) },
    { id: "globalBudgetRestEuro", label: "Verbleibendes Globalbudget", wert: formatEuro(ersterZahlWert(k.globalBudgetRestEuro)) },
    { id: "monatsendPrognoseEuro", label: "Monatsendprognose", wert: formatEuro(ersterZahlWert(k.monatsendPrognoseEuro)) },
    {
      id: "deckungsbeitragEuro",
      label: "Deckungsbeitrag",
      wert: formatEuro(ersterZahlWert(k.deckungsbeitragEuro)),
      ton: istZahl(k.deckungsbeitragEuro) ? (k.deckungsbeitragEuro < 0 ? "danger" : "ok") : (k.kostenUnvollstaendig ? "warn" : null),
      ...(k.kostenUnvollstaendig && !istZahl(k.deckungsbeitragEuro) ? { sub: "Unvollständig: unbekannte Kosten vorhanden" } : {}),
    },
    { id: "apiKostenQuoteProzent", label: "API-Kostenquote", wert: formatProzent(ersterZahlWert(k.apiKostenQuoteProzent)) },
    {
      id: "verfuegbaresGuthabenEuro",
      label: "Verfügbares Guthaben",
      wert: guthabenBetrag !== null ? formatEuro(guthabenBetrag) : KI_KOSTEN_UNSYNC_TEXT,
      unsync: guthabenBetrag === null,
      ton: guthabenUnterReserve || guthabenBetrag === 0 ? "danger" : (guthabenAutoAktiv ? "warn" : null),
      sub: guthabenSub,
    },
    { id: "entwicklungsReserveEuro", label: "Entwicklungsreserve", wert: formatEuro(ersterZahlWert(k.entwicklungsReserveEuro, uebersicht?.guthaben?.entwicklungsReserveEuro)) },
    { id: "buchungskapazitaetRest", label: "Verbleibende Buchungskapazität", wert: formatZahl(ersterZahlWert(k.buchungskapazitaetRest, uebersicht?.kapazitaet?.restKunden)) },
  ];
}

function normalisiereBuckets(uebersicht) {
  const roh = uebersicht?.datenWahrheit || uebersicht?.dataTruth || uebersicht?.buckets || null;
  const karte = new Map();
  if (Array.isArray(roh)) {
    for (const eintrag of roh) {
      const code = String(eintrag?.code || eintrag?.eimer || eintrag?.bucket || "").toUpperCase();
      if (code) karte.set(code, eintrag);
    }
  } else if (roh && typeof roh === "object") {
    for (const [key, val] of Object.entries(roh)) {
      if (val && typeof val === "object") karte.set(key.toUpperCase(), val);
    }
  }

  const abgleichBuckets = (uebersicht && uebersicht.googleAbgleich && uebersicht.googleAbgleich.buckets && typeof uebersicht.googleAbgleich.buckets === "object")
    ? uebersicht.googleAbgleich.buckets
    : null;

  return KI_KOSTEN_BUCKETS.map((b) => {
    const d = karte.get(b.code) || {};
    const rohBucket = abgleichBuckets ? (abgleichBuckets[b.code] || abgleichBuckets[b.code.toLowerCase()] || null) : null;
    let wertAnzeige = "—";
    if (b.code === "A") {
      const tokens = ersterZahlWert(d.wert, rohBucket?.wert);
      if (tokens !== null) wertAnzeige = `${formatZahl(tokens)} Tokens`;
    } else {
      const mikro = ersterZahlWert(d.wertMikro, rohBucket?.wertMikro);
      const euro = mikro !== null ? (mikro / 1_000_000) : ersterZahlWert(d.wertEuro, rohBucket?.wertEuro);
      if (euro !== null) {
        if (b.code === "G") {
          const vorz = euro > 0 ? "+" : (euro < 0 ? "-" : "");
          wertAnzeige = `${vorz}${formatEuroPraezise(Math.abs(euro))}`;
        } else {
          wertAnzeige = formatEuroPraezise(euro);
        }
      }
    }
    const letzteSync = d.letzteSync || d.lastSync || d.aktualisiertAm || null;
    const hatSync = Boolean(letzteSync) && d.status !== "unsynchronisiert" && d.status !== "nicht_synchronisiert";
    const statusLabel = d.statusLabel || d.syncStatus || d.status || (b.googleTz ? KI_KOSTEN_UNSYNC_TEXT : (hatSync ? "synchronisiert" : "keine Daten"));
    const qualitaet = d.qualitaet || d.quality || (hatSync ? "verifiziert" : "offen");
    const kurzStandard = b.googleTz ? KI_KOSTEN_TZ_GOOGLE : KI_KOSTEN_TZ_STANDARD;
    const roheKurz = typeof d.zeitzone === "string" ? d.zeitzone.trim() : "";
    const roherHinweis = typeof d.zeitzoneHinweis === "string" ? d.zeitzoneHinweis.trim() : "";
    const zeitzoneKurz = (roheKurz && roheKurz.length <= 40) ? roheKurz : kurzStandard;
    const zeitzoneHinweis = roherHinweis || (b.googleTz ? KI_KOSTEN_TZ_GOOGLE_HINWEIS : KI_KOSTEN_TZ_STANDARD);
    return {
      code: b.code,
      name: d.bezeichnung || d.name || b.name,
      wert: wertAnzeige,
      quelle: d.quelle || d.source || b.defaultQuelle,
      letzteSync: hatSync ? formatDatumZeit(letzteSync) : (b.googleTz ? KI_KOSTEN_UNSYNC_TEXT : "—"),
      zeitraum: d.zeitraum || d.period || "—",
      statusLabel,
      statusTone: d.statusTone || (hatSync ? "ok" : (b.googleTz ? "warn" : "neutral")),
      qualitaet,
      fehlend: d.fehlend || d.missingData || (hatSync ? "—" : (b.googleTz ? "Export / Snapshot ausstehend" : "Noch keine Einträge im Zeitraum")),
      zeitzone: zeitzoneKurz,
      zeitzoneHinweis,
    };
  });
}

function normalisiereBudgetEbenen(uebersicht) {
  const roh = uebersicht?.budgetEbenen || uebersicht?.budgets || uebersicht?.budgetSchutz?.ebenen || null;
  const karte = new Map();
  if (Array.isArray(roh)) {
    for (const e of roh) {
      const id = String(e?.id || e?.ebene || e?.code || "").toUpperCase();
      if (id) karte.set(id, e);
    }
  } else if (roh && typeof roh === "object") {
    for (const [k, v] of Object.entries(roh)) {
      if (v && typeof v === "object") karte.set(k.toUpperCase(), v);
    }
  }

  return KI_KOSTEN_BUDGET_EBENEN.map((def) => {
    const e = karte.get(def.id) || {};
    const einheit = e.einheit || (def.id === "L7" ? "credits" : "EUR");
    const istCredits = einheit === "credits";
    const verbraucht = istCredits
      ? ersterZahlWert(e.verbrauchtCredits, e.verbraucht)
      : ersterZahlWert(e.verbrauchtEuro, e.verbraucht, e.istEuro);
    const limit = istCredits
      ? ersterZahlWert(e.limitCredits, e.limit)
      : ersterZahlWert(e.limitEuro, e.limit, e.obergrenzeEuro);
    const rest = istCredits
      ? ersterZahlWert(e.restCredits, e.rest, (verbraucht !== null && limit !== null) ? limit - verbraucht : null)
      : ersterZahlWert(e.restEuro, e.rest, (verbraucht !== null && limit !== null) ? limit - verbraucht : null);
    const prozent = ersterZahlWert(
      e.prozent,
      e.auslastungProzent,
      (verbraucht !== null && limit !== null && limit > 0) ? (verbraucht / limit) * 100 : null,
    );
    const stufe = prozent === null ? "neutral" : (prozent >= 100 ? "danger" : (prozent >= 75 ? "warn" : "ok"));
    return {
      id: def.id,
      name: e.name || def.name,
      einheit,
      verbraucht,
      limit,
      rest,
      prozent,
      stufe,
      hinweis: e.hinweis || null,
    };
  });
}

/* =========================== DIAGRAMM-PRIMITIVE =========================== */

function DiagrammFallbackTabelle({ spalten, zeilen }) {
  if (!zeilen || zeilen.length === 0) return null;
  return (
    <details className="c15-kik-details">
      <summary>Datentabelle anzeigen ({zeilen.length})</summary>
      <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Datentabelle zum Diagramm">
        <table className="c15-kik-tabelle">
          <thead>
            <tr>
              {spalten.map((sp, i) => (
                <th key={sp} scope="col" className={i > 0 ? "c15-kik-zahl" : ""}>{sp}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {zeilen.map((z, ri) => (
              <tr key={ri}>
                {z.map((zelle, ci) => (
                  <td key={ci} className={ci > 0 ? "c15-kik-zahl" : ""}>{zelle}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function DiagrammRahmen({ id, titel, sub, leerText, hatDaten, ariaLabel, children, fallbackSpalten, fallbackZeilen }) {
  return (
    <figure className="c15-kik-chart-karte" data-testid={`ki-diagramm-${id}`} aria-label={ariaLabel || titel}>
      <figcaption className="c15-kik-chart-kopf">
        <span className="c15-kik-chart-titel">{titel}</span>
        {sub && <span className="c15-kik-chart-sub">{sub}</span>}
      </figcaption>
      {hatDaten ? children : (
        <div className="c15-kik-leer" role="status">
          <Icon n="info" size={16} />
          <span>{leerText || "Keine Messdaten im gewählten Zeitraum."}</span>
        </div>
      )}
      {hatDaten && fallbackSpalten && fallbackZeilen && (
        <DiagrammFallbackTabelle spalten={fallbackSpalten} zeilen={fallbackZeilen} />
      )}
    </figure>
  );
}

function VergleichBalkenSvg({ punkte, labelA, labelB, format = formatEuro }) {
  const max = Math.max(
    1,
    ...punkte.flatMap((p) => [istZahl(p.a) ? Math.abs(p.a) : 0, istZahl(p.b) ? Math.abs(p.b) : 0]),
  );
  const breite = 420;
  const hoehe = 156;
  const randLinks = 8;
  const randUnten = 28;
  const nutzHoehe = hoehe - randUnten - 12;
  const slot = (breite - randLinks * 2) / Math.max(1, punkte.length);
  const balkenBreite = Math.max(6, Math.min(26, slot * 0.34));

  return (
    <div>
      <div className="c15-kik-legende">
        <span><span className="c15-kik-legende-punkt c15-kik-dot--a" aria-hidden="true" />{labelA}</span>
        <span><span className="c15-kik-legende-punkt c15-kik-dot--b" aria-hidden="true" />{labelB}</span>
      </div>
      <svg className="c15-kik-svg" viewBox={`0 0 ${breite} ${hoehe}`} role="img" aria-label={`${labelA} im Vergleich zu ${labelB}`}>
        <line className="c15-kik-svg-grid" x1={randLinks} y1={12} x2={breite - randLinks} y2={12} />
        <line className="c15-kik-svg-grid" x1={randLinks} y1={12 + nutzHoehe / 2} x2={breite - randLinks} y2={12 + nutzHoehe / 2} />
        <line className="c15-kik-svg-axis" x1={randLinks} y1={12 + nutzHoehe} x2={breite - randLinks} y2={12 + nutzHoehe} />
        {punkte.map((p, idx) => {
          const cx = randLinks + slot * idx + slot / 2;
          const ha = istZahl(p.a) ? (Math.max(0, p.a) / max) * nutzHoehe : 0;
          const hb = istZahl(p.b) ? (Math.max(0, p.b) / max) * nutzHoehe : 0;
          return (
            <g key={p.label || idx}>
              <rect
                className="c15-kik-svg-serie-a"
                x={cx - balkenBreite - 2}
                y={12 + nutzHoehe - ha}
                width={balkenBreite}
                height={ha}
                rx={3}
              >
                <title>{`${p.label} – ${labelA}: ${format(p.a)}`}</title>
              </rect>
              <rect
                className="c15-kik-svg-serie-b"
                x={cx + 2}
                y={12 + nutzHoehe - hb}
                width={balkenBreite}
                height={hb}
                rx={3}
              >
                <title>{`${p.label} – ${labelB}: ${format(p.b)}`}</title>
              </rect>
              <text className="c15-kik-svg-label" x={cx} y={hoehe - 8} textAnchor="middle">
                {String(p.label || "").slice(0, 12)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function LinienChartSvg({ punkte, serieClass = "c15-kik-svg-serie-a", format = formatEuro, ariaLabel }) {
  const gueltig = punkte.filter((p) => istZahl(p.wert));
  const max = Math.max(1, ...gueltig.map((p) => p.wert));
  const min = Math.min(0, ...gueltig.map((p) => p.wert));
  const spanne = Math.max(1e-6, max - min);
  const breite = 420;
  const hoehe = 152;
  const rand = 14;
  const randUnten = 28;
  const nutzBreite = breite - rand * 2;
  const nutzHoehe = hoehe - rand - randUnten;

  const koord = gueltig.map((p, idx) => {
    const x = gueltig.length === 1 ? breite / 2 : rand + (idx / (gueltig.length - 1)) * nutzBreite;
    const y = rand + ((max - p.wert) / spanne) * nutzHoehe;
    return { x, y, ...p };
  });
  const poly = koord.map((k) => `${k.x.toFixed(1)},${k.y.toFixed(1)}`).join(" ");

  return (
    <svg className="c15-kik-svg" viewBox={`0 0 ${breite} ${hoehe}`} role="img" aria-label={ariaLabel}>
      <line className="c15-kik-svg-grid" x1={rand} y1={rand} x2={breite - rand} y2={rand} />
      <line className="c15-kik-svg-grid" x1={rand} y1={rand + nutzHoehe / 2} x2={breite - rand} y2={rand + nutzHoehe / 2} />
      <line className="c15-kik-svg-axis" x1={rand} y1={rand + nutzHoehe} x2={breite - rand} y2={rand + nutzHoehe} />
      {koord.length > 1 && <polyline className={`c15-kik-svg-linie ${serieClass}`} points={poly} />}
      {koord.map((k, idx) => (
        <circle key={k.label || idx} className={serieClass} cx={k.x} cy={k.y} r={3.5}>
          <title>{`${k.label}: ${format(k.wert)}`}</title>
        </circle>
      ))}
      {koord.length > 0 && (
        <>
          <text className="c15-kik-svg-label" x={rand} y={hoehe - 8} textAnchor="start">
            {String(koord[0].label || "").slice(0, 12)}
          </text>
          {koord.length > 1 && (
            <text className="c15-kik-svg-label" x={breite - rand} y={hoehe - 8} textAnchor="end">
              {String(koord[koord.length - 1].label || "").slice(0, 12)}
            </text>
          )}
        </>
      )}
    </svg>
  );
}

function HorizontaleBalken({ eintraege, format = formatEuro, farbeListe = ["ok", "info", "frueh", "spaet", "nacht", "warn"] }) {
  const max = Math.max(0.0001, ...eintraege.map((e) => (istZahl(e.wert) ? Math.abs(e.wert) : 0)));
  return (
    <div className="c15-kik-hbalken-liste">
      {eintraege.map((e, idx) => {
        const pct = istZahl(e.wert) ? Math.min(100, (Math.abs(e.wert) / max) * 100) : 0;
        const farbTon = e.ton || farbeListe[idx % farbeListe.length];
        return (
          <div key={e.label || idx} className="c15-kik-hbalken-zeile">
            <span className="c15-kik-hbalken-label">{e.label}</span>
            <div className="c15-kik-hbalken-spur" aria-hidden="true">
              <div className={`c15-kik-hbalken-wert c15-kik-hbalken-wert--${farbTon}`} style={{ width: `${pct.toFixed(1)}%` }} />
            </div>
            <span className="c15-kik-hbalken-zahl">{format(e.wert)}</span>
          </div>
        );
      })}
    </div>
  );
}

function VerteilungsStapel({ eintraege, format = formatZahl }) {
  const klassen = ["a", "frueh", "spaet", "nacht", "ok", "b"];
  const summe = eintraege.reduce((s, e) => s + (istZahl(e.wert) && e.wert > 0 ? e.wert : 0), 0);
  if (summe <= 0) return null;
  return (
    <div className="c15-kik-form-stapel">
      <div
        className="c15-kik-stapel"
        role="img"
        aria-label={eintraege.map((e) => {
          const w = istZahl(e.wert) && e.wert > 0 ? (e.wert / summe) * 100 : 0;
          return `${e.label}: ${format(e.wert)} (${formatProzent(w)})`;
        }).join(", ")}
      >
        {eintraege.map((e, idx) => {
          const w = istZahl(e.wert) && e.wert > 0 ? (e.wert / summe) * 100 : 0;
          return (
            <div
              key={e.label || idx}
              className={`c15-kik-stapel-seg c15-kik-stapel-seg--${klassen[idx % klassen.length]}`}
              style={{ width: `${w.toFixed(2)}%` }}
              title={`${e.label}: ${format(e.wert)} (${formatProzent(w)})`}
            />
          );
        })}
      </div>
      <div className="c15-kik-legende">
        {eintraege.map((e, idx) => {
          const w = istZahl(e.wert) && e.wert > 0 ? (e.wert / summe) * 100 : 0;
          const dotCls = klassen[idx % klassen.length];
          return (
            <span key={e.label || idx}>
              <span className={`c15-kik-legende-punkt c15-kik-dot--${dotCls}`} aria-hidden="true" />
              {e.label}: {format(e.wert)} ({formatProzent(w)})
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* ============================ EINZELKUNDEN-VIEW ============================ */

function EinzelkundenAnalyse({ detail, laedt, fehler, onSchliessen }) {
  if (laedt) {
    return (
      <section className="c15-kik-karte" aria-label="Einzelkundenanalyse wird geladen" data-testid="ki-einzelkunde-laden">
        <div className="c15-kik-karte-inhalt">
          <div className="c15-kik-leer" role="status">
            <Icon n="uhr" size={16} />
            <span>Einzelkundenanalyse wird geladen …</span>
          </div>
        </div>
      </section>
    );
  }
  if (fehler) {
    return (
      <section className="c15-kik-karte" aria-label="Fehler bei Einzelkundenanalyse">
        <div className="c15-kik-karte-inhalt">
          <div className="c15-kik-banner c15-kik-banner--danger" role="alert">
            <Icon n="warnung" size={18} />
            <div className="c15-kik-banner-inhalt">
              <span className="c15-kik-banner-titel">Einzelkundenanalyse konnte nicht geladen werden</span>
              <span>{fehler}</span>
            </div>
            <Btn size="sm" onClick={onSchliessen}>Schließen</Btn>
          </div>
        </div>
      </section>
    );
  }
  if (!detail) return null;

  const k = detail.kunde || detail;
  const historie = sichererArray(detail.vertragHistorie || detail.tarifHistorie);
  const taeglich = sichererArray(detail.kostenVerlaufTaeglich || detail.taeglich);
  const monatlich = sichererArray(detail.kostenVerlaufMonatlich || detail.monatlich);
  const funktionen = sichererArray(detail.nachFunktion || detail.funktionen);
  const modelle = sichererArray(detail.nachModell || detail.modelle);
  const addOns = sichererArray(detail.addOnsListe || detail.addOns);
  const prognose = detail.prognose || {};
  const fehlgeschlagen = ersterZahlWert(detail.fehlgeschlageneAufrufe, detail.fehler?.fehlgeschlagen);
  const ungeklaert = ersterZahlWert(detail.ungeklaerteAufrufe, detail.fehler?.ungeklaert);

  return (
    <section className="c15-kik-karte" data-testid="ki-einzelkundenanalyse" aria-label={`Einzelkundenanalyse ${k.name || k.mandantId || ""}`}>
      <div className="c15-kik-karte-kopf">
        <div>
          <h3 className="c15-kik-karte-titel">
            <Icon n="person" size={18} />
            Einzelkundenanalyse: {k.name || k.mandantId || "Unbekannt"}
          </h3>
          <p className="c15-kik-karte-untertitel">
            Kundennr.: {k.kundennummer || "—"} · Betrieb: {k.betrieb || "—"} · Tarif: {k.tarif || "—"} · Vertrag: {k.vertrag || "—"}
          </p>
        </div>
        <div className="c15-kik-kopf-aktionen">
          <StatusPill tone={k.warnstatus} label={k.warnstatus || "—"} />
          <Btn size="sm" kind="quiet" onClick={onSchliessen}>
            <Icon n="x" size={14} /> Schließen
          </Btn>
        </div>
      </div>

      <div className="c15-kik-karte-inhalt c15-kik-form-stapel">
        <div className="c15-kik-detail-raster">
          <div className="c15-kik-detail-block">
            <h4 className="c15-kik-detail-block-titel">Wirtschaftlichkeit, Prognose &amp; Restlaufzeit</h4>
            <dl className="c15-kik-dl">
              <div className="c15-kik-dl-item"><dt>Monatsendprognose</dt><dd>{formatEuro(ersterZahlWert(prognose.monatsendEuro, detail.prognoseEuro))}</dd></div>
              <div className="c15-kik-dl-item"><dt>Deckungsbeitrag</dt><dd>{formatEuro(ersterZahlWert(detail.deckungsbeitragEuro, prognose.deckungsbeitragEuro))}</dd></div>
              <div className="c15-kik-dl-item"><dt>Marge</dt><dd>{formatProzent(ersterZahlWert(detail.margeProzent, prognose.margeProzent))}</dd></div>
              <div className="c15-kik-dl-item"><dt>Restnutzbarkeit</dt><dd>{detail.restNutzbarkeit || (istZahl(detail.creditsRest) ? `${formatZahl(detail.creditsRest)} Credits` : "—")}</dd></div>
              <div className="c15-kik-dl-item"><dt>Erschöpfungs-ETA</dt><dd>{detail.erschoepfungEta ? formatDatum(detail.erschoepfungEta) : "—"}</dd></div>
              <div className="c15-kik-dl-item"><dt>Fehlgeschlagen / Ungeklärt</dt><dd>{`${formatZahl(fehlgeschlagen)} / ${formatZahl(ungeklaert)}`}</dd></div>
            </dl>
          </div>

          <div className="c15-kik-detail-block">
            <h4 className="c15-kik-detail-block-titel">Vertrags- &amp; Tarifhistorie</h4>
            {historie.length === 0 ? (
              <div className="c15-kik-leer"><span>Keine Historie hinterlegt.</span></div>
            ) : (
              <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Vertrags- und Tarifhistorie">
                <table className="c15-kik-tabelle">
                  <thead><tr><th scope="col">Gültig ab</th><th scope="col">Tarif</th><th scope="col">Vertrag</th><th scope="col" className="c15-kik-zahl">Netto</th></tr></thead>
                  <tbody>
                    {historie.map((h, i) => (
                      <tr key={h.id || i}>
                        <td>{h.ab ? formatDatum(h.ab) : (h.zeitraum || "—")}</td>
                        <td>{h.tarif || "—"}</td>
                        <td>{h.vertrag || h.status || "—"}</td>
                        <td className="c15-kik-zahl">{formatEuro(h.preisNettoEuro)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="c15-kik-detail-block">
            <h4 className="c15-kik-detail-block-titel">Gebuchte Add-ons</h4>
            {addOns.length === 0 ? (
              <div className="c15-kik-leer"><span>Keine Zusatzpakete gebucht.</span></div>
            ) : (
              <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Gebuchte Add-ons">
                <table className="c15-kik-tabelle">
                  <thead><tr><th scope="col">Paket</th><th scope="col" className="c15-kik-zahl">Credits</th><th scope="col" className="c15-kik-zahl">Netto</th></tr></thead>
                  <tbody>
                    {addOns.map((a, i) => (
                      <tr key={a.id || i}>
                        <td>{a.name || a.label || String(a)}</td>
                        <td className="c15-kik-zahl">{formatZahl(a.credits)}</td>
                        <td className="c15-kik-zahl">{formatEuro(a.preisNettoEuro)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="c15-kik-detail-raster">
          <div className="c15-kik-detail-block">
            <h4 className="c15-kik-detail-block-titel">Tagesverlauf Kosten</h4>
            {taeglich.length === 0 ? (
              <div className="c15-kik-leer"><span>Keine Tagesdaten im Zeitraum.</span></div>
            ) : (
              <LinienChartSvg
                punkte={taeglich.map((p) => ({ label: p.datum || p.label || "", wert: ersterZahlWert(p.kostenEuro, p.wert) }))}
                ariaLabel="Täglicher Kostenverlauf des Kunden"
              />
            )}
          </div>

          <div className="c15-kik-detail-block">
            <h4 className="c15-kik-detail-block-titel">Monatsverlauf Kosten</h4>
            {monatlich.length === 0 ? (
              <div className="c15-kik-leer"><span>Keine Monatsdaten vorhanden.</span></div>
            ) : (
              <HorizontaleBalken
                eintraege={monatlich.map((m) => ({ label: m.monat || m.label || "—", wert: ersterZahlWert(m.kostenEuro, m.wert) }))}
              />
            )}
          </div>
        </div>

        <div className="c15-kik-detail-raster">
          <div className="c15-kik-detail-block">
            <h4 className="c15-kik-detail-block-titel">Kosten &amp; Credits je KI-Funktion</h4>
            {funktionen.length === 0 ? (
              <div className="c15-kik-leer"><span>Keine Funktionsaufschlüsselung im Zeitraum.</span></div>
            ) : (
              <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Kosten und Credits je KI-Funktion">
                <table className="c15-kik-tabelle">
                  <thead><tr><th scope="col">KI-Funktion</th><th scope="col" className="c15-kik-zahl">Aufrufe</th><th scope="col" className="c15-kik-zahl">Credits</th><th scope="col" className="c15-kik-zahl">Kosten</th></tr></thead>
                  <tbody>
                    {funktionen.map((f, i) => (
                      <tr key={f.id || f.funktion || i}>
                        <td>{f.titel || f.funktion || f.id || "—"}</td>
                        <td className="c15-kik-zahl">{formatZahl(f.aufrufe)}</td>
                        <td className="c15-kik-zahl">{formatZahl(f.credits)}</td>
                        <td className="c15-kik-zahl">{formatEuroPraezise(f.kostenEuro)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="c15-kik-detail-block">
            <h4 className="c15-kik-detail-block-titel">Kosten &amp; Tokens je Gemini-Modell</h4>
            {modelle.length === 0 ? (
              <div className="c15-kik-leer"><span>Keine Modellaufschlüsselung im Zeitraum.</span></div>
            ) : (
              <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Kosten und Tokens je Gemini-Modell">
                <table className="c15-kik-tabelle">
                  <thead><tr><th scope="col">Modell</th><th scope="col" className="c15-kik-zahl">Input-Tokens</th><th scope="col" className="c15-kik-zahl">Output-Tokens</th><th scope="col" className="c15-kik-zahl">Kosten</th></tr></thead>
                  <tbody>
                    {modelle.map((m, i) => (
                      <tr key={m.modell || i}>
                        <td>{m.modell || "—"}</td>
                        <td className="c15-kik-zahl">{formatZahl(m.inputTokens)}</td>
                        <td className="c15-kik-zahl">{formatZahl(m.outputTokens)}</td>
                        <td className="c15-kik-zahl">{formatEuroPraezise(m.kostenEuro)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export const PRAXISTEST_PHASEN = Object.freeze([
  { id: "erstlauf", label: "Erstlauf" },
  { id: "wiederholung", label: "Wiederholungsprüfungen" },
  { id: "belastungstest", label: "KI-Belastungstests" },
]);

export const PRAXISTEST_AKTIONEN = Object.freeze([
  { id: "vorbereiten", label: "Profil vorbereiten (status: bereit)" },
  { id: "aktivieren", label: "Testlauf aktivieren (befristet)" },
  { id: "phase", label: "Aktive Phase wechseln" },
  { id: "beenden", label: "Testlauf beenden (Regelgrenzen aktiv)" },
  { id: "zuruecksetzen", label: "Auf bereit zurücksetzen" },
]);

const PRAXISTEST_AKTION_IDS = new Set(PRAXISTEST_AKTIONEN.map((a) => a.id));
const PRAXISTEST_PHASE_IDS = new Set(PRAXISTEST_PHASEN.map((p) => p.id));
const PRAXISTEST_LAUF_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PRAXISTEST_MANDANT_RE = /^pt-[a-z0-9][a-z0-9_-]{1,50}$/;
const PRAXISTEST_VERBOTENE_IDS = new Set(["__proto__", "constructor", "prototype"]);
const PRAXISTEST_MAX_DAUER_STUNDEN = 72;
const PRAXISTEST_MAX_MANDANTEN = 500;
const PRAXISTEST_GRUND_MAX = 300;

export function bauePraxistestBudgetPayload(praxistestForm) {
  const f = praxistestForm && typeof praxistestForm === "object" ? praxistestForm : {};
  const aktion = typeof f.aktion === "string" ? f.aktion.trim() : "";
  const zweifaktor = typeof f.zweifaktor === "string" ? f.zweifaktor.trim() : "";
  const payload = { aktion, zweifaktor };

  const laufId = typeof f.laufId === "string" ? f.laufId.trim() : "";
  if (laufId && (aktion === "aktivieren" || aktion === "vorbereiten")) {
    payload.laufId = laufId;
  }

  const phase = typeof f.phase === "string" ? f.phase.trim() : "";
  if (phase && (aktion === "phase" || aktion === "aktivieren")) {
    payload.phase = phase;
  }

  const mandantenRoh = typeof f.erlaubteTestMandanten === "string"
    ? f.erlaubteTestMandanten.split(/[\s,;]+/).map((m) => m.trim()).filter(Boolean)
    : (Array.isArray(f.erlaubteTestMandanten)
      ? f.erlaubteTestMandanten.map((m) => (typeof m === "string" ? m.trim() : "")).filter(Boolean)
      : []);
  if (mandantenRoh.length > 0 && (aktion === "aktivieren" || aktion === "vorbereiten")) {
    payload.erlaubteTestMandanten = [...new Set(mandantenRoh)];
  }

  const dauer = optionalZahl(f.maxDauerStunden);
  if (dauer !== null && (aktion === "aktivieren" || aktion === "vorbereiten")) {
    payload.maxDauerStunden = dauer;
  }

  const grund = typeof f.abschlussGrund === "string" ? f.abschlussGrund.trim() : "";
  if (grund && (aktion === "beenden" || aktion === "zuruecksetzen")) {
    payload.abschlussGrund = grund;
  }

  return payload;
}

function validierePraxistestForm(form) {
  const payload = bauePraxistestBudgetPayload(form);
  if (!PRAXISTEST_AKTION_IDS.has(payload.aktion)) {
    return { ok: false, fehler: "Bitte eine gültige Praxistest-Aktion wählen." };
  }
  if (payload.zweifaktor.length < 6) {
    return { ok: false, fehler: "Bitte einen frischen Betreiber-2FA-Code (mind. 6 Zeichen) eingeben." };
  }
  if (payload.aktion === "aktivieren" && !payload.laufId) {
    return { ok: false, fehler: "Für das Aktivieren eines Testlaufs ist eine Lauf-ID erforderlich." };
  }
  if (payload.laufId && (!PRAXISTEST_LAUF_ID_RE.test(payload.laufId) || PRAXISTEST_VERBOTENE_IDS.has(payload.laufId))) {
    return { ok: false, fehler: "Ungültige Lauf-ID (erlaubt: A–Z, a–z, 0–9, _ und -, max. 64 Zeichen)." };
  }
  if (payload.aktion === "phase" && (!payload.phase || !PRAXISTEST_PHASE_IDS.has(payload.phase))) {
    return { ok: false, fehler: "Bitte eine gültige Praxistest-Phase wählen." };
  }
  if (payload.phase && !PRAXISTEST_PHASE_IDS.has(payload.phase)) {
    return { ok: false, fehler: "Ungültige Praxistest-Phase." };
  }
  if (payload.erlaubteTestMandanten) {
    if (payload.erlaubteTestMandanten.length > PRAXISTEST_MAX_MANDANTEN) {
      return { ok: false, fehler: `Maximal ${PRAXISTEST_MAX_MANDANTEN} Testmandanten erlaubt.` };
    }
    const ungueltig = payload.erlaubteTestMandanten.find((m) => !PRAXISTEST_MANDANT_RE.test(m));
    if (ungueltig) {
      return { ok: false, fehler: "Testmandanten-IDs müssen mit „pt-“ beginnen (z. B. pt-01)." };
    }
  }
  if (Object.hasOwn(payload, "maxDauerStunden")) {
    if (!(payload.maxDauerStunden > 0 && payload.maxDauerStunden <= PRAXISTEST_MAX_DAUER_STUNDEN)) {
      return { ok: false, fehler: `Maximale Laufzeit muss größer als 0 und höchstens ${PRAXISTEST_MAX_DAUER_STUNDEN} Stunden sein.` };
    }
  }
  if (payload.abschlussGrund && payload.abschlussGrund.length > PRAXISTEST_GRUND_MAX) {
    return { ok: false, fehler: `Begründung darf höchstens ${PRAXISTEST_GRUND_MAX} Zeichen lang sein.` };
  }
  return { ok: true, payload };
}

const STANDARD_PRAXISTEST_FORM = Object.freeze({
  aktion: "",
  laufId: "",
  phase: "erstlauf",
  erlaubteTestMandanten: "",
  maxDauerStunden: "",
  abschlussGrund: "",
  zweifaktor: "",
});

function mikroZuEuro(mikro) {
  if (!istZahl(mikro)) return null;
  const e = mikro / 1_000_000;
  return e === 0 ? 0 : e;
}

function normalisiereNull(v) {
  return istZahl(v) && v === 0 ? 0 : v;
}

const PRAXISTEST_MARKEN_KLASSEN = Object.freeze({
  50: "c15-kik-meter-mark--50",
  75: "c15-kik-meter-mark--75",
  90: "c15-kik-meter-mark--90",
});

function PraxistestMeterMarken({ warnstufenProzent }) {
  return (
    <>
      {warnstufenProzent
        .filter((pct) => Object.prototype.hasOwnProperty.call(PRAXISTEST_MARKEN_KLASSEN, pct))
        .map((pct, idx) => (
          <span
            key={`${pct}-${idx}`}
            className={`c15-kik-meter-mark ${PRAXISTEST_MARKEN_KLASSEN[pct]}`}
            title={`Warnschwelle ${formatGanzProzent(pct)}`}
            aria-hidden="true"
          />
        ))}
      <span className="c15-kik-meter-mark c15-kik-meter-mark--100" title="Hard-Stop 100 %" aria-hidden="true" />
    </>
  );
}

function formatGanzProzent(v) {
  if (!istZahl(v)) return "—";
  if (Number.isInteger(v)) return `${v.toLocaleString("de-DE", { maximumFractionDigits: 0 })} %`;
  return formatProzent(v);
}

function praxistestStatusMeta(statusKey, gesamtBudgetEuro) {
  switch (statusKey) {
    case "bereit":
      return { tone: "info", label: "Bereit · nicht gestartet", icon: "uhr" };
    case "aktiv":
      return { tone: "ok", label: "Aktiv · nur Testmandanten", icon: "kreis-haken" };
    case "abgeschlossen":
      return { tone: "neutral", label: "Abgeschlossen · Regelgrenzen aktiv", icon: "kreis-haken" };
    case "abgebrochen":
      return { tone: "warn", label: "Abgebrochen · Regelgrenzen aktiv", icon: "warnung" };
    case "abgelaufen":
      return { tone: "warn", label: "Abgelaufen · Regelgrenzen aktiv", icon: "warnung" };
    case "hard_stop":
      return {
        tone: "danger",
        label: gesamtBudgetEuro !== null ? `Hard-Stop · ${formatEuro(gesamtBudgetEuro)}` : "Hard-Stop",
        icon: "warnung",
      };
    default:
      return { tone: "neutral", label: KI_KOSTEN_UNSYNC_TEXT, icon: "kreis-leer" };
  }
}

export function normalisierePraxistest(roh) {
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) return null;
  const statusKey = String(roh.effektiverStatus || roh.status || "").trim().toLowerCase();
  const konfigRoh = (roh.konfig && typeof roh.konfig === "object" && !Array.isArray(roh.konfig)) ? roh.konfig : {};
  const prepaidBasisMikro = istZahl(roh.prepaidBasisMikro)
    ? roh.prepaidBasisMikro
    : (istZahl(roh.prepaidBasisEffektivMikro) ? roh.prepaidBasisEffektivMikro : konfigRoh.prepaidBasisMikro);
  const prepaidBasisEuro = mikroZuEuro(prepaidBasisMikro);
  const gcpGuthabenMikro = istZahl(roh.gcpGuthabenMikro)
    ? roh.gcpGuthabenMikro
    : konfigRoh.gcpGuthabenMikro;
  const gcpGuthabenEuro = mikroZuEuro(gcpGuthabenMikro);
  const automatischeAufladungAktiv = typeof roh.automatischeAufladungAktiv === "boolean"
    ? roh.automatischeAufladungAktiv
    : (typeof konfigRoh.automatischeAufladungAktiv === "boolean" ? konfigRoh.automatischeAufladungAktiv : null);
  const geschuetzteRestreserveMikro = istZahl(roh.geschuetzteRestreserveMikro)
    ? roh.geschuetzteRestreserveMikro
    : konfigRoh.geschuetzteRestreserveMikro;
  const geschuetzteRestreserveEuro = mikroZuEuro(geschuetzteRestreserveMikro);
  const technischeKiPruefungBudgetMikro = istZahl(roh.technischeKiPruefungBudgetMikro)
    ? roh.technischeKiPruefungBudgetMikro
    : (istZahl(konfigRoh.technischeKiPruefungBudgetMikro) ? konfigRoh.technischeKiPruefungBudgetMikro : null);
  const technischeKiPruefungBudgetEuro = mikroZuEuro(technischeKiPruefungBudgetMikro);
  const techZulMikro = istZahl(roh.technischeKiPruefungZulaessigerVerbrauchMikro)
    ? roh.technischeKiPruefungZulaessigerVerbrauchMikro
    : (istZahl(konfigRoh.technischeKiPruefungZulaessigerVerbrauchMikro)
      ? konfigRoh.technischeKiPruefungZulaessigerVerbrauchMikro
      : null);
  const technischeKiPruefungZulaessigerVerbrauchEuro = techZulMikro !== null ? mikroZuEuro(techZulMikro) : 0;
  const technischeKiPruefungStatus = typeof roh.technischeKiPruefungStatus === "string" && roh.technischeKiPruefungStatus
    ? roh.technischeKiPruefungStatus
    : (typeof konfigRoh.technischeKiPruefungStatus === "string" && konfigRoh.technischeKiPruefungStatus
      ? konfigRoh.technischeKiPruefungStatus
      : "gesperrt_teststopp");
  const technischeKiPruefungFreigegeben = roh.technischeKiPruefungFreigegeben === true
    || konfigRoh.technischeKiPruefungFreigegeben === true;
  const geschuetzterGesamtSockelEuro = istZahl(roh.geschuetzterGesamtSockelMikro)
    ? mikroZuEuro(roh.geschuetzterGesamtSockelMikro)
    : ((istZahl(geschuetzteRestreserveMikro) && istZahl(technischeKiPruefungBudgetMikro))
      ? mikroZuEuro(geschuetzteRestreserveMikro + technischeKiPruefungBudgetMikro)
      : geschuetzteRestreserveEuro);
  const gesamtBudgetEuro = mikroZuEuro(roh.gesamtBudgetMikro);
  const gesamtVerbrauchtEuro = mikroZuEuro(roh.gesamtVerbrauchtMikro);
  const gesamtRestEuro = (istZahl(roh.gesamtBudgetMikro) && istZahl(roh.gesamtVerbrauchtMikro))
    ? mikroZuEuro(roh.gesamtBudgetMikro - roh.gesamtVerbrauchtMikro)
    : null;
  const gesamtProzent = (istZahl(roh.gesamtBudgetMikro) && roh.gesamtBudgetMikro > 0 && istZahl(roh.gesamtVerbrauchtMikro))
    ? normalisiereNull((roh.gesamtVerbrauchtMikro / roh.gesamtBudgetMikro) * 100)
    : null;
  const gesamtNegativ = (istZahl(roh.gesamtVerbrauchtMikro) && roh.gesamtVerbrauchtMikro < 0)
    || (gesamtProzent !== null && gesamtProzent < 0);

  const phasenRoh = (roh.proPhase && typeof roh.proPhase === "object") ? roh.proPhase : {};
  const phasen = PRAXISTEST_PHASEN.map((def) => {
    const p = (phasenRoh[def.id] && typeof phasenRoh[def.id] === "object") ? phasenRoh[def.id] : {};
    const limitEuro = mikroZuEuro(p.limitMikro);
    const verbrauchtEuro = mikroZuEuro(p.verbrauchtMikro);
    const restEuro = istZahl(p.restMikro)
      ? mikroZuEuro(p.restMikro)
      : ((istZahl(p.limitMikro) && istZahl(p.verbrauchtMikro)) ? mikroZuEuro(p.limitMikro - p.verbrauchtMikro) : null);
    const prozent = istZahl(p.auslastungProzent)
      ? normalisiereNull(p.auslastungProzent)
      : ((istZahl(p.limitMikro) && p.limitMikro > 0 && istZahl(p.verbrauchtMikro))
        ? normalisiereNull((p.verbrauchtMikro / p.limitMikro) * 100)
        : null);
    const hardStopErreicht = p.hardStopErreicht === true;
    const phaseNegativ = (istZahl(p.verbrauchtMikro) && p.verbrauchtMikro < 0)
      || (prozent !== null && prozent < 0);
    const stufe = hardStopErreicht || (prozent !== null && prozent >= 100)
      ? "danger"
      : (phaseNegativ || (prozent !== null && prozent >= 75) ? "warn" : (prozent !== null ? "ok" : "neutral"));
    return {
      id: def.id,
      label: def.label,
      limitEuro,
      verbrauchtEuro,
      restEuro,
      prozent,
      hardStopErreicht,
      stufe,
    };
  });

  const warnstufenProzent = sichererArray(roh.warnstufenProzent).filter(istZahl);
  const erreichteWarnstufen = sichererArray(roh.erreichteWarnstufen).filter(istZahl);
  const regRoh = (roh.regulaereGrenzen && typeof roh.regulaereGrenzen === "object") ? roh.regulaereGrenzen : {};
  const zielRoh = (roh.zielUmfang && typeof roh.zielUmfang === "object") ? roh.zielUmfang : {};

  return {
    statusKey,
    statusMeta: praxistestStatusMeta(statusKey, gesamtBudgetEuro),
    erhoehteGrenzenWirksam: roh.erhoehteGrenzenWirksam === true,
    regulaereGrenzenAktiv: roh.regulaereGrenzenAktiv === true,
    prepaidBasisEuro,
    gcpGuthabenEuro,
    automatischeAufladungAktiv,
    geschuetzteRestreserveEuro,
    technischeKiPruefungBudgetEuro,
    technischeKiPruefungStatus,
    technischeKiPruefungFreigegeben,
    technischeKiPruefungZulaessigerVerbrauchEuro,
    geschuetzterGesamtSockelEuro,
    gesamtBudgetEuro,
    gesamtVerbrauchtEuro,
    gesamtRestEuro,
    gesamtProzent,
    gesamtStufe: statusKey === "hard_stop" || (gesamtProzent !== null && gesamtProzent >= 100)
      ? "danger"
      : (gesamtNegativ || (gesamtProzent !== null && gesamtProzent >= 75) ? "warn" : (gesamtProzent !== null ? "ok" : "neutral")),
    phasen,
    tagesGrenzeEuro: mikroZuEuro(roh.tagesGrenzeMikro),
    heuteVerbrauchtEuro: mikroZuEuro(roh.heuteVerbrauchtMikro),
    fenster10MinGrenzeEuro: mikroZuEuro(roh.fenster10MinGrenzeMikro),
    fenster10MinVerbrauchtEuro: mikroZuEuro(roh.fenster10MinVerbrauchtMikro),
    projektObergrenzeEuro: mikroZuEuro(roh.projektObergrenzeMikro),
    warnstufenProzent,
    erreichteWarnstufen,
    historischerVerbrauchEuro: mikroZuEuro(roh.historischerVerbrauchMikro),
    zielUmfang: {
      unternehmen: ersterZahlWert(zielRoh.unternehmen),
      beschaeftigte: ersterZahlWert(zielRoh.beschaeftigte),
      nutzerprofile: ersterZahlWert(zielRoh.nutzerprofile),
    },
    regulaereGrenzen: {
      monatsBudgetEuro: mikroZuEuro(regRoh.monatsBudgetMikro),
      tagesBudgetEuro: mikroZuEuro(regRoh.tagesBudgetMikro),
      fenster10MinEuro: mikroZuEuro(regRoh.fenster10MinMikro),
      projektObergrenzeEuro: mikroZuEuro(regRoh.projektObergrenzeMikro),
    },
  };
}

function PraxistestBudgetKarte({
  praxistest,
  praxistestForm = STANDARD_PRAXISTEST_FORM,
  onPraxistestFeldWechsel = () => {},
  onPraxistestAktion = () => {},
  praxistestLaeuft = false,
  praxistestFehler = null,
  pilotBudgetSlot = null,
}) {
  const pt = normalisierePraxistest(praxistest);
  const ptForm = praxistestForm && typeof praxistestForm === "object"
    ? { ...STANDARD_PRAXISTEST_FORM, ...praxistestForm }
    : STANDARD_PRAXISTEST_FORM;
  const ptCodeKurz = String(ptForm.zweifaktor || "").trim().length < 6;
  const ptAktionGueltig = PRAXISTEST_AKTION_IDS.has(String(ptForm.aktion || "").trim());
  const ptLaufIdFehlt = ptForm.aktion === "aktivieren" && !String(ptForm.laufId || "").trim();
  if (!pt) {
    return (
      <section
        className="c15-kik-karte"
        aria-labelledby="kik-praxistest-titel"
        data-testid="ki-praxistest-karte"
      >
        <div className="c15-kik-karte-kopf">
          <div>
            <h2 id="kik-praxistest-titel" className="c15-kik-karte-titel">
              <Icon n="schild" size={18} />
              Praxistest-Budget &amp; Geschützte Reserve
            </h2>
            <p className="c15-kik-karte-untertitel">
              Isolierter Praxistest-Status wird ausschließlich aus verifizierten Serverdaten bezogen.
            </p>
          </div>
          <span className="c15-kik-pt-status-wrap">
            <StatusPill tone="neutral" label={KI_KOSTEN_UNSYNC_TEXT} icon="kreis-leer" />
          </span>
        </div>
        <div className="c15-kik-karte-inhalt">
          <div className="c15-kik-leer" role="status" data-testid="ki-praxistest-unsync">
            <Icon n="info" size={16} />
            <span>{KI_KOSTEN_UNSYNC_TEXT} — es liegen noch keine verifizierten Praxistest-Budgetdaten vom Server vor.</span>
          </div>
        </div>
      </section>
    );
  }

  const gesamtBreite = begrenzeProzent(pt.gesamtProzent);
  const autoPill = pt.automatischeAufladungAktiv === true
    ? { tone: "danger", label: "AN — Warnung", icon: "warnung" }
    : (pt.automatischeAufladungAktiv === false
      ? { tone: "ok", label: "AUS", icon: "kreis-haken" }
      : { tone: "neutral", label: "—", icon: "kreis-leer" });

  const warnschwellenText = pt.warnstufenProzent.length > 0
    ? pt.warnstufenProzent
      .map((pct) => `${formatGanzProzent(pct)}${pt.gesamtBudgetEuro !== null ? ` (${formatEuro(pt.gesamtBudgetEuro * (pct / 100))})` : ""}`)
      .join(" / ")
    : "—";

  const hardStopText = pt.gesamtBudgetEuro !== null
    ? `100 % (${formatEuro(pt.gesamtBudgetEuro)})`
    : "100 %";

  const umfangZusatz = pt.statusKey === "bereit"
    ? "Praxistest wird erst nach expliziter Freigabe gestartet"
    : (pt.statusKey === "aktiv"
      ? "Praxistest aktiv — ausschließlich für Testmandanten (pt-*)"
      : (pt.statusKey === "hard_stop"
        ? "Hard-Stop erreicht — reguläre Betriebsgrenzen aktiv"
        : (pt.regulaereGrenzenAktiv
          ? "Reguläre Betriebsgrenzen aktiv"
          : "Praxistest wird erst nach expliziter Freigabe gestartet")));

  return (
    <section
      className="c15-kik-karte"
      aria-labelledby="kik-praxistest-titel"
      data-testid="ki-praxistest-karte"
    >
      <div className="c15-kik-karte-kopf">
        <div>
          <h2 id="kik-praxistest-titel" className="c15-kik-karte-titel">
            <Icon n="schild" size={18} />
            Praxistest-Budget &amp; Geschützte Reserve
          </h2>
          <p className="c15-kik-karte-untertitel">
            Zweckgebundenes Teilbudget ohne Doppelverrechnung — ausschließlich für markierte Testmandanten (pt-*).
          </p>
        </div>
        <span className="c15-kik-pt-status-wrap" data-testid="ki-praxistest-status">
          <StatusPill tone={pt.statusMeta.tone} label={pt.statusMeta.label} icon={pt.statusMeta.icon} />
        </span>
      </div>

      <div className="c15-kik-karte-inhalt c15-kik-form-stapel">
        {pt.automatischeAufladungAktiv === true && (
          <div className="c15-kik-banner c15-kik-banner--danger" role="alert" data-testid="ki-praxistest-autoreload-warnung">
            <Icon n="warnung" size={18} />
            <div className="c15-kik-banner-inhalt">
              <span className="c15-kik-banner-titel">Auto-Reload ist aktiv — erhöhtes Kostenrisiko</span>
              <span>Bei aktiver automatischer Aufladung können Nachbelastungen über das freigegebene Praxistestbudget hinaus entstehen.</span>
            </div>
          </div>
        )}

        {pt.statusKey === "hard_stop" && (
          <div className="c15-kik-banner c15-kik-banner--danger" role="alert" data-testid="ki-praxistest-hardstop-banner">
            <Icon n="warnung" size={18} />
            <div className="c15-kik-banner-inhalt">
              <span className="c15-kik-banner-titel">Hard-Stop erreicht</span>
              <span>Das zweckgebundene Gesamttestbudget ist ausgeschöpft; weitere Praxistest-Aufrufe sind blockiert.</span>
            </div>
          </div>
        )}

        {/* Guthaben-Aufteilung ohne Doppelverrechnung */}
        <div className="c15-kik-pt-block" aria-labelledby="kik-pt-guthaben-titel">
          <h3 id="kik-pt-guthaben-titel" className="c15-kik-detail-block-titel">
            Guthaben-Aufteilung ohne Doppelverrechnung
          </h3>
          <div className="c15-kik-pt-kpi-raster">
            <article className="c15-kik-kpi" data-testid="ki-pt-prepaid">
              <span className="c15-kik-kpi-label">Summe Business Prepaid</span>
              <strong className="c15-kik-kpi-wert">{formatEuro(pt.prepaidBasisEuro)}</strong>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pt-gcp">
              <span className="c15-kik-kpi-label">GCP-Credits</span>
              <strong className="c15-kik-kpi-wert">{formatEuro(pt.gcpGuthabenEuro)}</strong>
            </article>
            <article
              className={`c15-kik-kpi${pt.automatischeAufladungAktiv === true ? " c15-kik-kpi--danger" : ""}`}
              data-testid="ki-pt-autoreload"
            >
              <span className="c15-kik-kpi-label">Auto-Reload</span>
              <div className="c15-kik-pt-pill-wert">
                <StatusPill tone={autoPill.tone} label={autoPill.label} icon={autoPill.icon} />
              </div>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pt-budget">
              <span className="c15-kik-kpi-label">Praxistest-Budget</span>
              <strong className="c15-kik-kpi-wert">{formatEuro(pt.gesamtBudgetEuro)}</strong>
            </article>
            <article className="c15-kik-kpi" data-testid="ki-pt-techpruefung">
              <span className="c15-kik-kpi-label">Technische KI-Prüfung</span>
              <strong className="c15-kik-kpi-wert">{formatEuro(pt.technischeKiPruefungBudgetEuro)}</strong>
              <span className="c15-kik-kpi-sub">
                {pt.technischeKiPruefungBudgetEuro === null
                  ? "nicht separat ausgewiesen"
                  : (!pt.technischeKiPruefungFreigegeben || pt.technischeKiPruefungStatus === "gesperrt_teststopp"
                    ? `gesperrt bis Testfreigabe · zulässiger Verbrauch ${formatEuro(pt.technischeKiPruefungZulaessigerVerbrauchEuro)}`
                    : `zulässiger Verbrauch ${formatEuro(pt.technischeKiPruefungZulaessigerVerbrauchEuro)}`)}
              </span>
            </article>
            <article className="c15-kik-kpi c15-kik-kpi--ok" data-testid="ki-pt-reserve">
              <span className="c15-kik-kpi-label">Geschützte Restreserve</span>
              <strong className="c15-kik-kpi-wert">{formatEuro(pt.geschuetzteRestreserveEuro)}</strong>
            </article>
          </div>

          <div className="c15-kik-budget-karte" data-testid="ki-pt-gesamt">
            <div className="c15-kik-budget-kopf">
              <span className="c15-kik-budget-name">Zweckgebundenes Gesamttestbudget (Hard-Stop)</span>
              <StatusPill
                tone={pt.gesamtStufe}
                label={pt.gesamtProzent !== null ? formatProzent(pt.gesamtProzent) : "—"}
              />
            </div>
            <div className="c15-kik-meter">
              <progress
                className={`c15-kik-pt-progress c15-kik-pt-progress--${pt.gesamtStufe}`}
                value={pt.gesamtProzent !== null ? Math.round(gesamtBreite) : undefined}
                max={100}
                aria-label="Zweckgebundenes Gesamttestbudget"
                aria-valuetext={`${formatEuro(pt.gesamtVerbrauchtEuro)} von ${formatEuro(pt.gesamtBudgetEuro)}`}
              />
              <PraxistestMeterMarken warnstufenProzent={pt.warnstufenProzent} />
            </div>
            <div className="c15-kik-budget-zahlen">
              <span>Verbraucht / Limit: {formatEuro(pt.gesamtVerbrauchtEuro)} / {formatEuro(pt.gesamtBudgetEuro)}</span>
              <span>Rest: {formatEuro(pt.gesamtRestEuro)}</span>
            </div>
          </div>
        </div>

        {/* Teilbudgets pro Phase */}
        <div className="c15-kik-pt-block" aria-labelledby="kik-pt-phasen-titel">
          <h3 id="kik-pt-phasen-titel" className="c15-kik-detail-block-titel">
            Teilbudgets nach Testphase
          </h3>
          <div className="c15-kik-pt-phasen-liste">
            {pt.phasen.map((phase) => {
              const breite = begrenzeProzent(phase.prozent);
              return (
                <article key={phase.id} className="c15-kik-budget-karte" data-testid={`ki-pt-phase-${phase.id}`}>
                  <div className="c15-kik-budget-kopf">
                    <span className="c15-kik-budget-name">{phase.label}</span>
                    <StatusPill
                      tone={phase.stufe}
                      label={phase.hardStopErreicht
                        ? "Hard-Stop erreicht"
                        : (phase.prozent !== null ? formatProzent(phase.prozent) : "—")}
                    />
                  </div>
                  <div className="c15-kik-meter">
                    <progress
                      className={`c15-kik-pt-progress c15-kik-pt-progress--${phase.stufe}`}
                      value={phase.prozent !== null ? Math.round(breite) : undefined}
                      max={100}
                      aria-label={`Teilbudget ${phase.label}`}
                      aria-valuetext={`${formatEuro(phase.verbrauchtEuro)} von ${formatEuro(phase.limitEuro)}`}
                    />
                    <PraxistestMeterMarken warnstufenProzent={pt.warnstufenProzent} />
                  </div>
                  <div className="c15-kik-budget-zahlen">
                    <span>Verbraucht: {formatEuro(phase.verbrauchtEuro)}</span>
                    <span>Limit: {formatEuro(phase.limitEuro)}</span>
                    <span>Rest: {formatEuro(phase.restEuro)}</span>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* Zeitfenster & Schwellen */}
        <div className="c15-kik-detail-block" aria-labelledby="kik-pt-zeitfenster-titel" data-testid="ki-pt-zeitfenster">
          <h3 id="kik-pt-zeitfenster-titel" className="c15-kik-detail-block-titel">Zeitfenster &amp; Schwellen</h3>
          <dl className="c15-kik-dl">
            <div className="c15-kik-dl-item">
              <dt>Tagesgrenze</dt>
              <dd>{formatEuro(pt.tagesGrenzeEuro)}</dd>
              <dd className="c15-kik-pt-dd-sub">Heute verbraucht: {formatEuro(pt.heuteVerbrauchtEuro)}</dd>
            </div>
            <div className="c15-kik-dl-item">
              <dt>10-Minuten-Grenze</dt>
              <dd>{formatEuro(pt.fenster10MinGrenzeEuro)}</dd>
              <dd className="c15-kik-pt-dd-sub">Aktuelles Fenster: {formatEuro(pt.fenster10MinVerbrauchtEuro)}</dd>
            </div>
            <div className="c15-kik-dl-item">
              <dt>Projekt-Obergrenze</dt>
              <dd>{formatEuro(pt.projektObergrenzeEuro)}</dd>
            </div>
            <div className="c15-kik-dl-item">
              <dt>Hard-Stop</dt>
              <dd>{hardStopText}</dd>
            </div>
            <div className="c15-kik-dl-item c15-kik-pt-dl-breit">
              <dt>Warnschwellen</dt>
              <dd>{warnschwellenText}</dd>
              {pt.erreichteWarnstufen.length > 0 && (
                <dd className="c15-kik-pt-warn-pills" data-testid="ki-pt-erreichte-warnungen">
                  {pt.erreichteWarnstufen.map((pct) => (
                    <StatusPill
                      key={pct}
                      tone={pct >= 90 ? "danger" : "warn"}
                      label={`Erreicht: ${formatGanzProzent(pct)}`}
                    />
                  ))}
                </dd>
              )}
            </div>
          </dl>
        </div>

        {/* Geltungsbereich, Rücksetzung & Umfangshinweis */}
        <div className="c15-kik-pt-hinweise" data-testid="ki-pt-hinweise">
          <p className="c15-kik-pt-hinweis-zeile">
            <strong>Geltungsbereich &amp; Rücksetzung:</strong>{" "}
            Ausschließlich markierte Testmandanten (pt-*) · Automatische Rücksetzung auf Regelgrenzen (
            {formatEuro(pt.regulaereGrenzen.monatsBudgetEuro)} / Monat,{" "}
            {formatEuro(pt.regulaereGrenzen.tagesBudgetEuro)} / Tag,{" "}
            {formatEuro(pt.regulaereGrenzen.fenster10MinEuro)} / 10 Min,{" "}
            {formatEuro(pt.regulaereGrenzen.projektObergrenzeEuro)} Projekt) nach Abschluss · Historischer Verbrauch getrennt erhalten ({formatEuro(pt.historischerVerbrauchEuro)}).
          </p>
          <p className="c15-kik-pt-hinweis-zeile" data-testid="ki-pt-umfang">
            <strong>Umfangshinweis:</strong>{" "}
            Vorbereitet für {formatZahl(pt.zielUmfang.unternehmen)} Unternehmen,{" "}
            {formatZahl(pt.zielUmfang.beschaeftigte)} Beschäftigte,{" "}
            {formatZahl(pt.zielUmfang.nutzerprofile)} Nutzerprofile — {umfangZusatz}.
          </p>
        </div>

        {/* 2FA-geschützte Steueraktion (niemals automatisch, POST /api/betreiber/ki-kosten/praxistest-budget) */}
        <form
          className="c15-kik-detail-block c15-kik-form-stapel c15-kik-noprint"
          aria-labelledby="kik-pt-steuerung-titel"
          data-testid="ki-praxistest-steuerung"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ptAktionGueltig || ptCodeKurz || ptLaufIdFehlt || praxistestLaeuft) return;
            onPraxistestAktion();
          }}
        >
          <h3 id="kik-pt-steuerung-titel" className="c15-kik-detail-block-titel">
            Praxistest-Steuerung (2FA-geschützt)
          </h3>
          <div className="c15-kik-banner c15-kik-banner--info" role="note">
            <Icon n="schild" size={16} />
            <span>
              Änderungen erfolgen ausschließlich nach bewusstem Klick und frischem Betreiber-2FA-Code.
              Es wird nichts automatisch ausgelöst; konfigurierte Budgetgrenzen und geschützte Reserven bleiben unverändert.
            </span>
          </div>

          <div className="c15-kik-form-raster">
            <Field label="Steueraktion">
              <Sel
                id="kik-pt-aktion"
                value={ptForm.aktion}
                disabled={praxistestLaeuft}
                onChange={(e) => onPraxistestFeldWechsel("aktion", e.target.value)}
              >
                <option value="">Bitte Aktion wählen …</option>
                {PRAXISTEST_AKTIONEN.map((a) => (
                  <option key={a.id} value={a.id}>{a.label}</option>
                ))}
              </Sel>
            </Field>

            {(ptForm.aktion === "aktivieren" || ptForm.aktion === "vorbereiten") && (
              <Field
                label={ptForm.aktion === "aktivieren" ? "Lauf-ID (Pflichtfeld)" : "Lauf-ID (optional)"}
                hint="A–Z, a–z, 0–9, Unterstrich oder Bindestrich (max. 64 Zeichen)."
              >
                <Inp
                  id="kik-pt-lauf-id"
                  value={ptForm.laufId}
                  maxLength={64}
                  disabled={praxistestLaeuft}
                  placeholder="z. B. pt-lauf-01"
                  onChange={(e) => onPraxistestFeldWechsel("laufId", e.target.value)}
                />
              </Field>
            )}

            {(ptForm.aktion === "phase" || ptForm.aktion === "aktivieren") && (
              <Field label="Testphase">
                <Sel
                  id="kik-pt-phase"
                  value={ptForm.phase}
                  disabled={praxistestLaeuft}
                  onChange={(e) => onPraxistestFeldWechsel("phase", e.target.value)}
                >
                  {PRAXISTEST_PHASEN.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </Sel>
              </Field>
            )}

            {(ptForm.aktion === "aktivieren" || ptForm.aktion === "vorbereiten") && (
              <>
                <Field
                  label="Erlaubte Testmandanten (optional)"
                  hint="Kommagetrennte Kennungen mit Präfix „pt-“."
                >
                  <Inp
                    id="kik-pt-mandanten"
                    value={ptForm.erlaubteTestMandanten}
                    disabled={praxistestLaeuft}
                    placeholder="z. B. pt-01, pt-02"
                    onChange={(e) => onPraxistestFeldWechsel("erlaubteTestMandanten", e.target.value)}
                  />
                </Field>
                <Field
                  label="Maximale Dauer in Stunden (optional)"
                  hint="Höchstens 72 Stunden."
                >
                  <Inp
                    id="kik-pt-dauer"
                    type="number"
                    min="0.25"
                    max={String(PRAXISTEST_MAX_DAUER_STUNDEN)}
                    step="0.25"
                    value={ptForm.maxDauerStunden}
                    disabled={praxistestLaeuft}
                    placeholder="z. B. 24"
                    onChange={(e) => onPraxistestFeldWechsel("maxDauerStunden", e.target.value)}
                  />
                </Field>
              </>
            )}

            {(ptForm.aktion === "beenden" || ptForm.aktion === "zuruecksetzen") && (
              <Field
                label="Begründung / Notiz (optional)"
                hint="Ohne Geheimnisse oder Zugangsdaten (max. 300 Zeichen)."
              >
                <Inp
                  id="kik-pt-grund"
                  value={ptForm.abschlussGrund}
                  maxLength={PRAXISTEST_GRUND_MAX}
                  disabled={praxistestLaeuft}
                  placeholder="z. B. Manuell beendet"
                  onChange={(e) => onPraxistestFeldWechsel("abschlussGrund", e.target.value)}
                />
              </Field>
            )}
          </div>

          <Field
            label="2FA-Code für Praxistest-Steuerung"
            hint="Frischer Einmalcode aus der Authenticator-App (Pflichtfeld)."
          >
            <Inp
              {...CODEFELD}
              id="kik-pt-zweifaktor"
              value={ptForm.zweifaktor}
              maxLength={16}
              disabled={praxistestLaeuft}
              placeholder="6-stelliger Code"
              onChange={(e) => onPraxistestFeldWechsel("zweifaktor", e.target.value)}
            />
          </Field>

          {praxistestFehler && (
            <div className="c15-kik-banner c15-kik-banner--danger" role="alert" data-testid="ki-praxistest-fehler">
              <Icon n="warnung" size={16} />
              <span>{praxistestFehler}</span>
            </div>
          )}

          <div className="c15-kik-schritt-leiste">
            <Btn
              type="submit"
              kind="primary"
              data-testid="ki-praxistest-submit"
              disabled={praxistestLaeuft || !ptAktionGueltig || ptCodeKurz || ptLaufIdFehlt}
            >
              <Icon n="schild" size={14} />{" "}
              {praxistestLaeuft ? "Führe Aktion aus …" : "Praxistest-Aktion ausführen"}
            </Btn>
          </div>
        </form>
      </div>
    </section>
  );
}

/* =========================== REINE ANSICHT (SSR) =========================== */

export function BetreiberKiKostenAnsicht({
  aktiverTab = "uebersicht",
  onTabWechsel = () => {},
  zeitraum = "monat",
  von = "",
  bis = "",
  kategorie = "alle",
  onZeitraumWechsel = () => {},
  onVonWechsel = () => {},
  onBisWechsel = () => {},
  onKategorieWechsel = () => {},
  onNeuLaden = () => {},
  onExport = () => {},
  uebersicht = null,
  kunden = [],
  kundenFilter = { suche: "", tarif: "alle", warnstatus: "alle", sort: "kalkulierteKostenEuro", richtung: "desc" },
  onKundenFilterWechsel = () => {},
  onKundeOeffnen = () => {},
  ausgewaehlterMandantId = null,
  kundenDetail = null,
  kundenDetailLaedt = false,
  kundenDetailFehler = null,
  onKundenDetailSchliessen = () => {},
  laedt = false,
  fehler = null,
  meldung = null,
  /* Simulator */
  simZusatzKunden = 10,
  simMix = { intelligence: 50, plus: 35, max: 15 },
  onSimZusatzWechsel = () => {},
  onSimMixWechsel = () => {},
  onSimulationStarten = () => {},
  simErgebnis = null,
  simLaeuft = false,
  simFehler = null,
  /* Google-Import & Guthaben */
  importFormat = "csv",
  importDateiname = "",
  importInhalt = "",
  importZweifaktor = "",
  onImportFormatWechsel = () => {},
  onImportDateinameWechsel = () => {},
  onImportInhaltWechsel = () => {},
  onImportZweifaktorWechsel = () => {},
  onImportVorschau = () => {},
  onImportUebernehmen = () => {},
  onImportDateiWahl = () => {},
  importVorschau = null,
  importLaeuft = false,
  importFehler = null,
  guthabenForm = {
    prepaidEuro: "",
    gcpGuthabenEuro: "",
    gcpGuthabenAnrechenbarEuro: "",
    anrechenbarkeitStatus: "ungeprueft",
    ablaufDatum: "",
    entwicklungsReserveEuro: "",
    reserviertAnderweitigEuro: "",
    quelle: "",
    projektObergrenzeEuro: "",
    automatischeAufladungAktiv: false,
    zweifaktor: "",
  },
  onGuthabenFeldWechsel = () => {},
  onGuthabenSpeichern = () => {},
  guthabenLaeuft = false,
  guthabenFehler = null,
  praxistestForm = STANDARD_PRAXISTEST_FORM,
  onPraxistestFeldWechsel = () => {},
  onPraxistestAktion = () => {},
  praxistestLaeuft = false,
  praxistestFehler = null,
  pilotBudgetSlot = null,
}) {
  const tabRefListe = useRef([]);
  const p1Warnung = useMemo(() => ermittleP1Warnung(uebersicht), [uebersicht]);
  const kpis = useMemo(() => normalisiereKpis(uebersicht), [uebersicht]);
  const buckets = useMemo(() => normalisiereBuckets(uebersicht), [uebersicht]);
  const tokenZeilen = useMemo(() => normalisiereTokenAufschluesselung(uebersicht), [uebersicht]);
  const statusZeilen = useMemo(() => normalisiereNachStatus(uebersicht), [uebersicht]);
  const budgetEbenen = useMemo(() => normalisiereBudgetEbenen(uebersicht), [uebersicht]);
  const aktiveWarnungen = useMemo(() => sichererArray(uebersicht?.warnungen), [uebersicht]);
  const importHistorie = useMemo(
    () => sichererArray(uebersicht?.importHistorie || uebersicht?.googleAbgleich?.historie),
    [uebersicht],
  );
  const diagramme = (uebersicht && uebersicht.diagramme && typeof uebersicht.diagramme === "object") ? uebersicht.diagramme : {};
  const googleSynchronisiert = Boolean(uebersicht?.googleSynchronisiert || uebersicht?.kpis?.googleSynchronisiert || istZahl(uebersicht?.kpis?.bestaetigteGoogleKostenEuro));
  const guthabenServer = (uebersicht && uebersicht.guthaben && typeof uebersicht.guthaben === "object") ? uebersicht.guthaben : null;
  const serverAutoAufladungAktiv = guthabenServer?.automatischeAufladungAktiv === true;
  const serverAutoWarnung = serverAutoAufladungAktiv
    ? (sichererArray(guthabenServer?.warnungen).find((w) => typeof w === "string" && /automatische aufladung/i.test(w))
      || "Automatische Aufladung ist aktiv — Kostenrisiko beachten.")
    : null;
  const serverAutoPill = serverAutoAufladungAktiv
    ? { tone: "warn", label: "Aktiv" }
    : (!guthabenServer || guthabenServer.konfiguriert === false
      ? { tone: "neutral", label: "Nicht erfasst" }
      : { tone: "ok", label: "Deaktiviert" });
  const simMixSumme = (Number(simMix?.intelligence) || 0) + (Number(simMix?.plus) || 0) + (Number(simMix?.max) || 0);

  const handleTabKeyDown = (e, idx) => {
    let ziel = null;
    if (e.key === "ArrowRight") ziel = (idx + 1) % KI_KOSTEN_TABS.length;
    else if (e.key === "ArrowLeft") ziel = (idx - 1 + KI_KOSTEN_TABS.length) % KI_KOSTEN_TABS.length;
    else if (e.key === "Home") ziel = 0;
    else if (e.key === "End") ziel = KI_KOSTEN_TABS.length - 1;
    if (ziel === null) return;
    e.preventDefault();
    onTabWechsel(KI_KOSTEN_TABS[ziel].id);
    const el = tabRefListe.current[ziel];
    if (el && typeof el.focus === "function") el.focus();
  };

  const handleSort = (spalteId) => {
    const richtung = kundenFilter.sort === spalteId && kundenFilter.richtung === "desc" ? "asc" : "desc";
    onKundenFilterWechsel({ ...kundenFilter, sort: spalteId, richtung });
  };

  const holeDiagrammSerie = (schluessel) => sichererArray(diagramme[schluessel]);
  const umsatzVsApi = holeDiagrammSerie("umsatzVsApi");
  const taeglicheKosten = holeDiagrammSerie("taeglicheKosten");
  const monatlicheKosten = holeDiagrammSerie("monatlicheKosten");
  const creditsVsKontingent = holeDiagrammSerie("creditsVsKontingent");
  const kostenNachTarif = holeDiagrammSerie("kostenNachTarif");
  const kostenNachFunktion = holeDiagrammSerie("kostenNachFunktion");
  const kostenNachModell = holeDiagrammSerie("kostenNachModell");
  const kundenNachTarif = holeDiagrammSerie("kundenNachTarif");
  const topKostenKunden = holeDiagrammSerie("topKostenKunden");
  const niedrigsteMarge = holeDiagrammSerie("niedrigsteMarge");
  const guthabenVerlauf = holeDiagrammSerie("guthabenVerlauf");
  const prognoseMonatsende = holeDiagrammSerie("prognoseMonatsende");
  const entwicklungVsKunden = holeDiagrammSerie("entwicklungVsKunden");
  const centricVsGoogle = holeDiagrammSerie("centricVsGoogle");

  return (
    <div className="c15-kik-seite" data-testid="betreiber-ki-kosten">
      <H1
        rubrik="Betreiber"
        sub="Vollständige Kosten-, Credit-, Margen-, Budget- und Google-Billing-Kontrolle ohne Beispieldaten."
        right={
          <div className="c15-kik-kopf-aktionen">
            <span className="c15-kik-tz-badge" aria-label={`Zeitzone ${KI_KOSTEN_TZ_STANDARD}`}>
              <Icon n="uhr" size={13} /> {KI_KOSTEN_TZ_STANDARD}
            </span>
            <Btn size="sm" onClick={onNeuLaden} disabled={laedt}>
              <Icon n="laden" size={14} /> Aktualisieren
            </Btn>
            <Btn size="sm" kind="quiet" onClick={() => onExport("csv")}>
              <Icon n="export" size={14} /> Export CSV
            </Btn>
            <Btn size="sm" kind="quiet" onClick={() => onExport("json")}>
              <Icon n="export" size={14} /> Export JSON
            </Btn>
          </div>
        }
      >
        {KI_KOSTEN_TITEL}
      </H1>

      {/* Fehler- und Erfolgsmeldungen */}
      {fehler && (
        <div className="c15-kik-banner c15-kik-banner--danger" role="alert">
          <Icon n="warnung" size={18} />
          <div className="c15-kik-banner-inhalt">
            <span className="c15-kik-banner-titel">Daten konnten nicht geladen werden (fail-closed)</span>
            <span>{fehler}</span>
          </div>
          <Btn size="sm" onClick={onNeuLaden}>Erneut versuchen</Btn>
        </div>
      )}

      {meldung && (
        <div className="c15-kik-banner c15-kik-banner--ok" role="status" aria-live="polite">
          <Icon n="kreis-haken" size={18} />
          <div className="c15-kik-banner-inhalt">
            <span>{meldung}</span>
          </div>
        </div>
      )}

      {/* § 10 Kommerzielles P1-Banner Credit-Erreichbarkeit */}
      {p1Warnung && (
        <div className="c15-kik-banner c15-kik-banner--danger" role="alert" data-testid="ki-p1-banner">
          <Icon n="warnung" size={20} />
          <div className="c15-kik-banner-inhalt">
            <span className="c15-kik-banner-titel">
              P1-Warnung (§ 10): {p1Warnung.titel || "Credit-Erreichbarkeit prüfen"}
            </span>
            <span>
              {p1Warnung.text || p1Warnung.meldung || "Mindestens ein Tarif oder Kontingent weist eine kritische Abweichung zwischen beworbenen Credits und internem API-Budget auf."}
            </span>
          </div>
        </div>
      )}

      {/* Zeitraum- und Kategorie-Filter (9 Europe/Berlin-Optionen) */}
      <section className="c15-kik-karte" aria-label="Zeitraum- und Kategoriefilter">
        <div className="c15-kik-filterleiste">
          <div className="c15-kik-filter-zeile">
            <div className="c15-kik-zeitraum-gruppe" role="group" aria-label="Zeitraum (Europe/Berlin)">
              {KI_KOSTEN_ZEITRAEUME.map((z) => {
                const aktiv = zeitraum === z.id;
                return (
                  <button
                    key={z.id}
                    type="button"
                    className={`c15-kik-chip${aktiv ? " c15-kik-chip--aktiv" : ""}`}
                    aria-pressed={aktiv}
                    onClick={() => onZeitraumWechsel(z.id)}
                  >
                    {z.label}
                  </button>
                );
              })}
            </div>
            <div className="c15-kik-datum-feld">
              <label className="c15-kik-feld-label" htmlFor="kik-kategorie">Kategorie</label>
              <Sel id="kik-kategorie" value={kategorie} onChange={(e) => onKategorieWechsel(e.target.value)}>
                {KI_KOSTEN_KATEGORIEN.map((k) => (
                  <option key={k.id} value={k.id}>{k.label}</option>
                ))}
              </Sel>
            </div>
          </div>

          {zeitraum === "individuell" && (
            <div className="c15-kik-filter-zeile" data-testid="ki-zeitraum-individuell">
              <div className="c15-kik-datum-feld">
                <label className="c15-kik-feld-label" htmlFor="kik-von">Von (Europe/Berlin)</label>
                <Inp id="kik-von" type="date" value={von} onChange={(e) => onVonWechsel(e.target.value)} />
              </div>
              <div className="c15-kik-datum-feld">
                <label className="c15-kik-feld-label" htmlFor="kik-bis">Bis (Europe/Berlin)</label>
                <Inp id="kik-bis" type="date" value={bis} onChange={(e) => onBisWechsel(e.target.value)} />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 5-Tab-Navigation */}
      <div className="c15-kik-tabs" role="tablist" aria-label="Bereiche Intelligence-Kosten">
        {KI_KOSTEN_TABS.map((t, idx) => {
          const aktiv = aktiverTab === t.id;
          return (
            <button
              key={t.id}
              ref={(el) => { tabRefListe.current[idx] = el; }}
              id={`kik-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={aktiv}
              aria-controls={`kik-panel-${t.id}`}
              tabIndex={aktiv ? 0 : -1}
              className="c15-kik-tab"
              onClick={() => onTabWechsel(t.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              <Icon n={t.icon} size={15} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ======================== TAB 1: ÜBERSICHT (§ 7.1 + § 6) ======================== */}
      {aktiverTab === "uebersicht" && (
        <section
          id="kik-panel-uebersicht"
          role="tabpanel"
          aria-labelledby="kik-tab-uebersicht"
          className="c15-kik-panel"
          data-testid="ki-panel-uebersicht"
        >
          <div className="c15-kik-karte">
            <div className="c15-kik-karte-kopf">
              <div>
                <h2 className="c15-kik-karte-titel">Kennzahlen (§ 7.1)</h2>
                <p className="c15-kik-karte-untertitel">
                  {laedt ? "Aktualisiere Kennzahlen …" : "Fehlende Werte werden ehrlich als „—“ bzw. „Noch nicht synchronisiert“ ausgewiesen."}
                </p>
              </div>
              <StatusPill
                tone={googleSynchronisiert ? "ok" : "warn"}
                label={googleSynchronisiert ? "Google synchronisiert" : KI_KOSTEN_UNSYNC_TEXT}
              />
            </div>
            <div className="c15-kik-karte-inhalt">
              <div className="c15-kik-kpi-raster">
                {kpis.map((item) => (
                  <article
                    key={item.id}
                    className={`c15-kik-kpi${item.akzent ? " c15-kik-kpi--akzent" : ""}${item.ton ? ` c15-kik-kpi--${item.ton}` : ""}`}
                    data-testid={`ki-kpi-${item.id}`}
                  >
                    <span className="c15-kik-kpi-label">{item.label}</span>
                    <strong className={`c15-kik-kpi-wert${item.unsync ? " c15-kik-kpi-wert--unsync" : ""}`}>
                      {item.wert}
                    </strong>
                    {item.sub && <span className="c15-kik-kpi-sub">{item.sub}</span>}
                  </article>
                ))}
              </div>
            </div>
          </div>

          <div className="c15-kik-karte">
            <div className="c15-kik-karte-kopf">
              <div>
                <h2 className="c15-kik-karte-titel">Datenwahrheit &amp; Synchronisationsstatus (Eimer A–G, § 6)</h2>
                <p className="c15-kik-karte-untertitel">
                  Trennung von interner Erfassung, abgeleiteten Prognosen und bestätigten Google-Cloud-Rechnungsdaten.
                </p>
              </div>
              <span className="c15-kik-tz-badge" title={KI_KOSTEN_TZ_GOOGLE_HINWEIS}>
                <Icon n="uhr" size={13} /> {KI_KOSTEN_TZ_GOOGLE}
              </span>
            </div>
            <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Datenwahrheit nach Eimer">
              <table className="c15-kik-tabelle c15-kik-tabelle--datenwahrheit c15-kik-tabelle--stapel" data-testid="ki-datenwahrheit-tabelle">
                <thead>
                  <tr>
                    <th scope="col">Eimer</th>
                    <th scope="col">Bereich</th>
                    <th scope="col" className="c15-kik-zahl">Wert</th>
                    <th scope="col">Quelle</th>
                    <th scope="col">Letzte Sync</th>
                    <th scope="col">Zeitraum</th>
                    <th scope="col">Sync-Status</th>
                    <th scope="col">Qualität</th>
                    <th scope="col">Fehlende Daten</th>
                    <th scope="col">Zeitzone</th>
                  </tr>
                </thead>
                <tbody>
                  {buckets.map((b) => (
                    <tr key={b.code} data-testid={`ki-bucket-${b.code}`}>
                      <td data-label="Eimer"><span className="c15-kik-eimer-code">{b.code}</span></td>
                      <td data-label="Bereich">{b.name}</td>
                      <td data-label="Wert" className="c15-kik-zahl">{b.wert}</td>
                      <td data-label="Quelle">{b.quelle}</td>
                      <td data-label="Letzte Sync">{b.letzteSync}</td>
                      <td data-label="Zeitraum">{b.zeitraum}</td>
                      <td data-label="Sync-Status"><StatusPill tone={b.statusTone} label={b.statusLabel} /></td>
                      <td data-label="Qualität">{b.qualitaet === "vorlaeufig" ? "vorläufig" : b.qualitaet}</td>
                      <td data-label="Fehlende Daten">{b.fehlend}</td>
                      <td data-label="Zeitzone">
                        <span className="c15-kik-tz-badge" title={b.zeitzoneHinweis}>{b.zeitzone}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="c15-kik-tabellen-fussnote" data-testid="ki-datenwahrheit-tz-hinweis">
              Zeitzonenhinweis (Eimer D–G): {buckets.find((b) => b.code === "D")?.zeitzoneHinweis || KI_KOSTEN_TZ_GOOGLE_HINWEIS}
            </p>
          </div>

          <div className="c15-kik-karte" data-testid="ki-tokens-status-karte">
            <div className="c15-kik-karte-kopf">
              <div>
                <h2 className="c15-kik-karte-titel">Token-Aufschlüsselung &amp; Status-Codes</h2>
                <p className="c15-kik-karte-untertitel">
                  Schreibgeschützte Aggregatsicht aus dem Server-Verbrauchsbuch — fehlende Felder werden ehrlich als „—“ angezeigt.
                </p>
              </div>
            </div>
            <div className="c15-kik-karte-inhalt c15-kik-form-stapel">
              <div className="c15-kik-pt-block" aria-labelledby="kik-tokens-titel">
                <h3 id="kik-tokens-titel" className="c15-kik-detail-block-titel">Tokens (Zeitraum)</h3>
                {tokenZeilen ? (
                  <div className="c15-kik-kpi-raster" data-testid="ki-token-raster">
                    {tokenZeilen.map((t) => (
                      <article
                        key={t.id}
                        className={`c15-kik-kpi${t.akzent ? " c15-kik-kpi--akzent" : ""}`}
                        data-testid={`ki-token-${t.id}`}
                      >
                        <span className="c15-kik-kpi-label">{t.label}</span>
                        <strong className="c15-kik-kpi-wert">{t.wert}</strong>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="c15-kik-leer" role="status" data-testid="ki-token-leer">
                    <Icon n="info" size={16} />
                    <span>Token-Aufschlüsselung nicht verfügbar (—).</span>
                  </div>
                )}
              </div>

              <div className="c15-kik-pt-block" aria-labelledby="kik-status-titel">
                <h3 id="kik-status-titel" className="c15-kik-detail-block-titel">Status- &amp; Fehlercode-Zusammenfassung (nachStatus)</h3>
                {statusZeilen === null ? (
                  <div className="c15-kik-leer" role="status" data-testid="ki-status-leer">
                    <Icon n="info" size={16} />
                    <span>Status-Aufschlüsselung vom Server nicht geliefert (—).</span>
                  </div>
                ) : statusZeilen.length === 0 ? (
                  <div className="c15-kik-leer" role="status" data-testid="ki-status-keine">
                    <Icon n="info" size={16} />
                    <span>Keine Aufrufe im gewählten Zeitraum.</span>
                  </div>
                ) : (
                  <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Status- und Fehlercodes">
                    <table className="c15-kik-tabelle c15-kik-tabelle--stapel" data-testid="ki-nach-status-tabelle">
                      <thead>
                        <tr>
                          <th scope="col">Status</th>
                          <th scope="col">Code</th>
                          <th scope="col" className="c15-kik-zahl">Aufrufe</th>
                          <th scope="col" className="c15-kik-zahl">Credits</th>
                          <th scope="col" className="c15-kik-zahl">Kalk. Kosten</th>
                        </tr>
                      </thead>
                      <tbody>
                        {statusZeilen.map((z) => (
                          <tr key={z.code} data-testid={`ki-status-zeile-${z.code}`}>
                            <td data-label="Status"><StatusPill tone={z.tone} label={z.label} /></td>
                            <td data-label="Code"><code>{z.code}</code></td>
                            <td data-label="Aufrufe" className="c15-kik-zahl">{formatZahl(z.aufrufe)}</td>
                            <td data-label="Credits" className="c15-kik-zahl">{formatZahl(z.credits)}</td>
                            <td data-label="Kalk. Kosten" className="c15-kik-zahl">{formatEuroPraezise(z.kostenEuro)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ======================== TAB 2: KUNDEN (§ 7.2 + § 7.3) ======================== */}
      {aktiverTab === "kunden" && (
        <section
          id="kik-panel-kunden"
          role="tabpanel"
          aria-labelledby="kik-tab-kunden"
          className="c15-kik-panel"
          data-testid="ki-panel-kunden"
        >
          {(ausgewaehlterMandantId || kundenDetail || kundenDetailLaedt || kundenDetailFehler) && (
            <EinzelkundenAnalyse
              detail={kundenDetail}
              laedt={kundenDetailLaedt}
              fehler={kundenDetailFehler}
              onSchliessen={onKundenDetailSchliessen}
            />
          )}

          <div className="c15-kik-karte">
            <div className="c15-kik-karte-kopf">
              <div>
                <h2 className="c15-kik-karte-titel">Kundenübersicht (§ 7.2)</h2>
                <p className="c15-kik-karte-untertitel">
                  Klick auf einen Kundennamen öffnet die Einzelkundenanalyse (§ 7.3).
                </p>
              </div>
              <StatusPill tone="neutral" label={`${kunden.length} Einträge`} />
            </div>

            <div className="c15-kik-kunden-filter">
              <Field label="Suche">
                <Inp
                  type="search"
                  placeholder="Name, Kundennr., Betrieb …"
                  value={kundenFilter.suche}
                  onChange={(e) => onKundenFilterWechsel({ ...kundenFilter, suche: e.target.value })}
                />
              </Field>
              <Field label="Tarif">
                <Sel
                  value={kundenFilter.tarif}
                  onChange={(e) => onKundenFilterWechsel({ ...kundenFilter, tarif: e.target.value })}
                >
                  {KI_KOSTEN_TARIF_FILTER.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </Sel>
              </Field>
              <Field label="Warnstatus">
                <Sel
                  value={kundenFilter.warnstatus}
                  onChange={(e) => onKundenFilterWechsel({ ...kundenFilter, warnstatus: e.target.value })}
                >
                  {KI_KOSTEN_WARN_FILTER.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                </Sel>
              </Field>
              <Field label="Sortierung">
                <Sel
                  value={kundenFilter.sort}
                  onChange={(e) => onKundenFilterWechsel({ ...kundenFilter, sort: e.target.value })}
                >
                  {KI_KOSTEN_KUNDEN_SPALTEN.map((sp) => <option key={sp.id} value={sp.id}>{sp.label}</option>)}
                </Sel>
              </Field>
              <Field label="Richtung">
                <Sel
                  value={kundenFilter.richtung}
                  onChange={(e) => onKundenFilterWechsel({ ...kundenFilter, richtung: e.target.value })}
                >
                  <option value="desc">Absteigend</option>
                  <option value="asc">Aufsteigend</option>
                </Sel>
              </Field>
            </div>

            {kunden.length === 0 ? (
              <div className="c15-kik-karte-inhalt">
                <div className="c15-kik-leer" role="status">
                  <Icon n="personen" size={16} />
                  <span>Keine Kunden mit KI-Verbrauch im gewählten Zeitraum/Filter gefunden.</span>
                </div>
              </div>
            ) : (
              <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Kundenübersicht Intelligence-Kosten">
                <table className="c15-kik-tabelle c15-kik-tabelle--breit c15-kik-tabelle--stapel" data-testid="ki-kunden-tabelle">
                  <thead>
                    <tr>
                      {KI_KOSTEN_KUNDEN_SPALTEN.map((sp) => {
                        const aktiv = kundenFilter.sort === sp.id;
                        const ariaSort = aktiv ? (kundenFilter.richtung === "asc" ? "ascending" : "descending") : "none";
                        return (
                          <th key={sp.id} scope="col" className={sp.numeric ? "c15-kik-zahl" : ""} aria-sort={ariaSort}>
                            <button type="button" className="c15-kik-sort-btn" onClick={() => handleSort(sp.id)}>
                              <span>{sp.label}</span>
                              {aktiv && <Icon n={kundenFilter.richtung === "asc" ? "chevron-oben" : "chevron-unten"} size={12} />}
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {kunden.map((row) => {
                      const mid = row.mandantId || row.id;
                      const istAktiv = ausgewaehlterMandantId && mid === ausgewaehlterMandantId;
                      return (
                        <tr key={mid || row.kundennummer || row.name} className={istAktiv ? "c15-kik-zeile--aktiv" : ""}>
                          <td data-label="Kundenname">
                            <button type="button" className="c15-kik-zeilen-btn" onClick={() => onKundeOeffnen(mid)}>
                              {row.name || mid || "—"}
                            </button>
                          </td>
                          <td data-label="Kundennummer">{row.kundennummer || "—"}</td>
                          <td data-label="Betrieb">{row.betrieb || "—"}</td>
                          <td data-label="Vertrag">{row.vertrag || "—"}</td>
                          <td data-label="Tarif">{row.tarif || "—"}</td>
                          <td data-label="Nettopreis" className="c15-kik-zahl">{formatEuro(row.preisNettoEuro)}</td>
                          <td data-label="Add-ons">{Array.isArray(row.addOns) ? (row.addOns.join(", ") || "—") : (row.addOns || "—")}</td>
                          <td data-label="Credits gebucht" className="c15-kik-zahl">{formatZahl(row.creditsGebucht)}</td>
                          <td data-label="Credits verbr." className="c15-kik-zahl">{formatZahl(row.creditsVerbraucht)}</td>
                          <td data-label="Credits rest" className="c15-kik-zahl">{formatZahl(row.creditsRest)}</td>
                          <td data-label="Credits %" className="c15-kik-zahl">{formatProzent(row.creditsProzent)}</td>
                          <td data-label="API-Budget" className="c15-kik-zahl">{formatEuro(row.apiBudgetEuro)}</td>
                          <td data-label="Kalk. Kosten" className="c15-kik-zahl">{formatEuro(row.kalkulierteKostenEuro)}</td>
                          <td data-label="Reserviert" className="c15-kik-zahl">{formatEuro(row.reserviertEuro)}</td>
                          <td data-label="Budget rest" className="c15-kik-zahl">{formatEuro(row.budgetRestEuro)}</td>
                          <td data-label="Budget %" className="c15-kik-zahl">{formatProzent(row.budgetProzent)}</td>
                          <td data-label="Trend">{row.trend || "—"}</td>
                          <td data-label="Marge" className="c15-kik-zahl">{formatEuro(row.deckungsbeitragEuro)}</td>
                          <td data-label="Aufrufe" className="c15-kik-zahl">{formatZahl(row.aufrufe)}</td>
                          <td data-label="Letzte Nutzung">{formatDatumZeit(row.letzteNutzung)}</td>
                          <td data-label="Prognose" className="c15-kik-zahl">{formatEuro(row.prognoseEuro)}</td>
                          <td data-label="Warnstatus"><StatusPill tone={row.warnstatus} label={row.warnstatus || "—"} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ======================== TAB 3: DIAGRAMME (14 Stück, § 7.4) ======================== */}
      {aktiverTab === "diagramme" && (
        <section
          id="kik-panel-diagramme"
          role="tabpanel"
          aria-labelledby="kik-tab-diagramme"
          className="c15-kik-panel"
          data-testid="ki-panel-diagramme"
        >
          <div className="c15-kik-chart-raster">
            <DiagrammRahmen
              id="umsatz-vs-api"
              titel={KI_KOSTEN_DIAGRAMME[0].titel}
              sub={KI_KOSTEN_DIAGRAMME[0].sub}
              hatDaten={umsatzVsApi.length > 0}
              fallbackSpalten={["Zeitraum", "Umsatz netto", "API-Kosten"]}
              fallbackZeilen={umsatzVsApi.map((p) => [p.label || "—", formatEuro(p.umsatzEuro), formatEuro(p.apiKostenEuro)])}
            >
              <VergleichBalkenSvg
                punkte={umsatzVsApi.map((p) => ({ label: p.label, a: p.umsatzEuro, b: p.apiKostenEuro }))}
                labelA="Umsatz netto"
                labelB="API-Kosten"
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="taegliche-kosten"
              titel={KI_KOSTEN_DIAGRAMME[1].titel}
              sub={KI_KOSTEN_DIAGRAMME[1].sub}
              hatDaten={taeglicheKosten.length > 0}
              fallbackSpalten={["Tag", "Kosten"]}
              fallbackZeilen={taeglicheKosten.map((p) => [p.label || p.datum || "—", formatEuro(ersterZahlWert(p.kostenEuro, p.wert))])}
            >
              <LinienChartSvg
                punkte={taeglicheKosten.map((p) => ({ label: p.label || p.datum, wert: ersterZahlWert(p.kostenEuro, p.wert) }))}
                ariaLabel="Tägliche Kostenentwicklung"
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="monatliche-kosten"
              titel={KI_KOSTEN_DIAGRAMME[2].titel}
              sub={KI_KOSTEN_DIAGRAMME[2].sub}
              hatDaten={monatlicheKosten.length > 0}
              fallbackSpalten={["Monat", "Kosten"]}
              fallbackZeilen={monatlicheKosten.map((p) => [p.label || p.monat || "—", formatEuro(ersterZahlWert(p.kostenEuro, p.wert))])}
            >
              <HorizontaleBalken
                eintraege={monatlicheKosten.map((p) => ({ label: p.label || p.monat || "—", wert: ersterZahlWert(p.kostenEuro, p.wert) }))}
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="credits-vs-kontingent"
              titel={KI_KOSTEN_DIAGRAMME[3].titel}
              sub={KI_KOSTEN_DIAGRAMME[3].sub}
              hatDaten={creditsVsKontingent.length > 0}
              fallbackSpalten={["Bereich", "Verbraucht", "Kontingent"]}
              fallbackZeilen={creditsVsKontingent.map((p) => [p.label || "—", formatZahl(p.verbraucht), formatZahl(p.kontingent)])}
            >
              <VergleichBalkenSvg
                punkte={creditsVsKontingent.map((p) => ({ label: p.label, a: p.verbraucht, b: p.kontingent }))}
                labelA="Verbraucht"
                labelB="Kontingent"
                format={formatZahl}
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="kosten-nach-tarif"
              titel={KI_KOSTEN_DIAGRAMME[4].titel}
              sub={KI_KOSTEN_DIAGRAMME[4].sub}
              hatDaten={kostenNachTarif.length > 0}
              fallbackSpalten={["Tarif", "API-Kosten"]}
              fallbackZeilen={kostenNachTarif.map((p) => [p.label || p.tarif || "—", formatEuro(ersterZahlWert(p.kostenEuro, p.wert))])}
            >
              <HorizontaleBalken
                eintraege={kostenNachTarif.map((p) => ({ label: p.label || p.tarif || "—", wert: ersterZahlWert(p.kostenEuro, p.wert) }))}
                farbeListe={["frueh", "spaet", "nacht", "info"]}
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="kosten-nach-funktion"
              titel={KI_KOSTEN_DIAGRAMME[5].titel}
              sub={KI_KOSTEN_DIAGRAMME[5].sub}
              hatDaten={kostenNachFunktion.length > 0}
              fallbackSpalten={["Funktion", "Kosten"]}
              fallbackZeilen={kostenNachFunktion.map((p) => [p.label || p.funktion || "—", formatEuroPraezise(ersterZahlWert(p.kostenEuro, p.wert))])}
            >
              <HorizontaleBalken
                eintraege={kostenNachFunktion.map((p) => ({ label: p.label || p.funktion || "—", wert: ersterZahlWert(p.kostenEuro, p.wert) }))}
                format={formatEuroPraezise}
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="kosten-nach-modell"
              titel={KI_KOSTEN_DIAGRAMME[6].titel}
              sub={KI_KOSTEN_DIAGRAMME[6].sub}
              hatDaten={kostenNachModell.length > 0}
              fallbackSpalten={["Modell", "Kosten"]}
              fallbackZeilen={kostenNachModell.map((p) => [p.label || p.modell || "—", formatEuroPraezise(ersterZahlWert(p.kostenEuro, p.wert))])}
            >
              <HorizontaleBalken
                eintraege={kostenNachModell.map((p) => ({ label: p.label || p.modell || "—", wert: ersterZahlWert(p.kostenEuro, p.wert) }))}
                format={formatEuroPraezise}
                farbeListe={["info", "frueh", "nacht"]}
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="kunden-nach-tarif"
              titel={KI_KOSTEN_DIAGRAMME[7].titel}
              sub={KI_KOSTEN_DIAGRAMME[7].sub}
              hatDaten={kundenNachTarif.length > 0}
              fallbackSpalten={["Tarif", "Kunden"]}
              fallbackZeilen={kundenNachTarif.map((p) => [p.label || p.tarif || "—", formatZahl(ersterZahlWert(p.anzahl, p.wert))])}
            >
              <VerteilungsStapel
                eintraege={kundenNachTarif.map((p) => ({ label: p.label || p.tarif || "—", wert: ersterZahlWert(p.anzahl, p.wert) }))}
                format={formatZahl}
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="top-kosten-kunden"
              titel={KI_KOSTEN_DIAGRAMME[8].titel}
              sub={KI_KOSTEN_DIAGRAMME[8].sub}
              hatDaten={topKostenKunden.length > 0}
              fallbackSpalten={["Kunde", "API-Kosten"]}
              fallbackZeilen={topKostenKunden.map((p) => [p.label || p.name || "—", formatEuro(ersterZahlWert(p.kostenEuro, p.wert))])}
            >
              <HorizontaleBalken
                eintraege={topKostenKunden.map((p) => ({ label: p.label || p.name || "—", wert: ersterZahlWert(p.kostenEuro, p.wert), ton: "warn" }))}
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="niedrigste-marge"
              titel={KI_KOSTEN_DIAGRAMME[9].titel}
              sub={KI_KOSTEN_DIAGRAMME[9].sub}
              hatDaten={niedrigsteMarge.length > 0}
              fallbackSpalten={["Kunde", "Deckungsbeitrag"]}
              fallbackZeilen={niedrigsteMarge.map((p) => [p.label || p.name || "—", formatEuro(ersterZahlWert(p.margeEuro, p.deckungsbeitragEuro, p.wert))])}
            >
              <HorizontaleBalken
                eintraege={niedrigsteMarge.map((p) => {
                  const w = ersterZahlWert(p.margeEuro, p.deckungsbeitragEuro, p.wert);
                  return { label: p.label || p.name || "—", wert: w, ton: istZahl(w) && w < 0 ? "danger" : "warn" };
                })}
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="guthaben-verlauf"
              titel={KI_KOSTEN_DIAGRAMME[10].titel}
              sub={KI_KOSTEN_DIAGRAMME[10].sub}
              hatDaten={guthabenVerlauf.length > 0}
              leerText={`${KI_KOSTEN_UNSYNC_TEXT} – noch keine verifizierten Guthaben-Snapshots erfasst.`}
              fallbackSpalten={["Stichtag", "Guthaben"]}
              fallbackZeilen={guthabenVerlauf.map((p) => [p.label || p.datum || "—", formatEuro(ersterZahlWert(p.guthabenEuro, p.wert))])}
            >
              <LinienChartSvg
                punkte={guthabenVerlauf.map((p) => ({ label: p.label || p.datum, wert: ersterZahlWert(p.guthabenEuro, p.wert) }))}
                serieClass="c15-kik-svg-serie-ok"
                ariaLabel="Verlauf des verfügbaren Guthabens"
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="prognose-monatsende"
              titel={KI_KOSTEN_DIAGRAMME[11].titel}
              sub={KI_KOSTEN_DIAGRAMME[11].sub}
              hatDaten={prognoseMonatsende.length > 0}
              fallbackSpalten={["Zeitpunkt", "Ist", "Prognose"]}
              fallbackZeilen={prognoseMonatsende.map((p) => [p.label || "—", formatEuro(p.istEuro), formatEuro(p.prognoseEuro)])}
            >
              <VergleichBalkenSvg
                punkte={prognoseMonatsende.map((p) => ({ label: p.label, a: p.istEuro, b: p.prognoseEuro }))}
                labelA="Bisherige Kosten"
                labelB="Prognose Monatsende"
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="entwicklung-vs-kunden"
              titel={KI_KOSTEN_DIAGRAMME[12].titel}
              sub={KI_KOSTEN_DIAGRAMME[12].sub}
              hatDaten={entwicklungVsKunden.length > 0}
              fallbackSpalten={["Kategorie", "Kosten"]}
              fallbackZeilen={entwicklungVsKunden.map((p) => [p.label || p.kategorie || "—", formatEuro(ersterZahlWert(p.kostenEuro, p.wert))])}
            >
              <VerteilungsStapel
                eintraege={entwicklungVsKunden.map((p) => ({ label: p.label || p.kategorie || "—", wert: ersterZahlWert(p.kostenEuro, p.wert) }))}
                format={formatEuro}
              />
            </DiagrammRahmen>

            <DiagrammRahmen
              id="centric-vs-google"
              titel={KI_KOSTEN_DIAGRAMME[13].titel}
              sub={KI_KOSTEN_DIAGRAMME[13].sub}
              hatDaten={googleSynchronisiert && centricVsGoogle.length > 0}
              leerText={`${KI_KOSTEN_UNSYNC_TEXT} – Google-Billing-Export (CSV/JSON) im Reiter „Google-Abgleich & Guthaben“ importieren.`}
              fallbackSpalten={["Zeitraum", "CENTRIC", "Google"]}
              fallbackZeilen={centricVsGoogle.map((p) => [p.label || "—", formatEuro(p.centricEuro), formatEuro(p.googleEuro)])}
            >
              <VergleichBalkenSvg
                punkte={centricVsGoogle.map((p) => ({ label: p.label, a: p.centricEuro, b: p.googleEuro }))}
                labelA="CENTRIC kalkuliert"
                labelB="Google abgerechnet"
              />
            </DiagrammRahmen>
          </div>
        </section>
      )}

      {/* ======================== TAB 4: BUDGET, WARNUNGEN & KAPAZITÄT (§ 8) ======================== */}
      {aktiverTab === "budget" && (
        <section
          id="kik-panel-budget"
          role="tabpanel"
          aria-labelledby="kik-tab-budget"
          className="c15-kik-panel"
          data-testid="ki-panel-budget"
        >
          {/* Praxistest-Budget & Geschützte Reserve */}
          <PraxistestBudgetKarte
            praxistest={uebersicht?.praxistest}
            praxistestForm={praxistestForm}
            onPraxistestFeldWechsel={onPraxistestFeldWechsel}
            onPraxistestAktion={onPraxistestAktion}
            praxistestLaeuft={praxistestLaeuft}
            praxistestFehler={praxistestFehler}
          />

          {pilotBudgetSlot}

          {/* 8 Budget-Ebenen L1-L8 */}
          <div className="c15-kik-karte">
            <div className="c15-kik-karte-kopf">
              <div>
                <h2 className="c15-kik-karte-titel">Budget-Ebenen L1–L8 (§ 8)</h2>
                <p className="c15-kik-karte-untertitel">
                  Getrennte Schutzgrenzen mit Markierungen bei 75 %, 90 % und 100 %. Fehlende Werte erscheinen als „—“.
                </p>
              </div>
            </div>
            <div className="c15-kik-karte-inhalt">
              <div className="c15-kik-budget-raster">
                {budgetEbenen.map((eb) => {
                  const breite = begrenzeProzent(eb.prozent);
                  return (
                    <article key={eb.id} className="c15-kik-budget-karte" data-testid={`ki-budget-${eb.id}`}>
                      <div className="c15-kik-budget-kopf">
                        <span className="c15-kik-budget-name">{eb.id} · {eb.name}</span>
                        <StatusPill
                          tone={eb.stufe}
                          label={eb.prozent !== null ? formatProzent(eb.prozent) : "—"}
                        />
                      </div>
                      <div
                        className="c15-kik-meter"
                        role="progressbar"
                        aria-label={`${eb.id} ${eb.name}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={eb.prozent !== null ? Math.round(breite) : undefined}
                      >
                        <div className={`c15-kik-meter-fill c15-kik-meter-fill--${eb.stufe}`} style={{ width: `${breite}%` }} />
                        <span className="c15-kik-meter-mark c15-kik-meter-mark--75" title="Warnschwelle 75 %" aria-hidden="true" />
                        <span className="c15-kik-meter-mark c15-kik-meter-mark--90" title="Kritische Schwelle 90 %" aria-hidden="true" />
                        <span className="c15-kik-meter-mark c15-kik-meter-mark--100" title="Limit 100 %" aria-hidden="true" />
                      </div>
                      <div className="c15-kik-budget-zahlen">
                        <span>Verbraucht: {eb.einheit === "credits" ? (istZahl(eb.verbraucht) ? `${formatZahl(eb.verbraucht)} Credits` : "—") : formatEuro(eb.verbraucht)}</span>
                        <span>Limit: {eb.einheit === "credits" ? (istZahl(eb.limit) ? `${formatZahl(eb.limit)} Credits` : "—") : formatEuro(eb.limit)}</span>
                        <span>Rest: {eb.einheit === "credits" ? (istZahl(eb.rest) ? `${formatZahl(eb.rest)} Credits` : "—") : formatEuro(eb.rest)}</span>
                      </div>
                      {eb.hinweis && <span className="c15-kik-kpi-sub">{eb.hinweis}</span>}
                    </article>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 11 Warn- & Anomalie-Codes */}
          <div className="c15-kik-karte">
            <div className="c15-kik-karte-kopf">
              <div>
                <h2 className="c15-kik-karte-titel">Aktive Warnungen &amp; Risikoindikatoren (11 Prüfregeln)</h2>
                <p className="c15-kik-karte-untertitel">
                  Übersicht aller aktiven Auslösungen und Überwachungsstatus je Regelcode.
                </p>
              </div>
              <StatusPill tone={aktiveWarnungen.length > 0 ? "warn" : "ok"} label={`${aktiveWarnungen.length} aktiv`} />
            </div>
            <div className="c15-kik-karte-inhalt c15-kik-form-stapel">
              {aktiveWarnungen.length > 0 && (
                <div className="c15-kik-form-stapel" data-testid="ki-aktive-warnungen">
                  {aktiveWarnungen.map((w, idx) => (
                    <div
                      key={w.id || `${w.code}-${idx}`}
                      className={`c15-kik-banner c15-kik-banner--${String(w.schweregrad || w.prioritaet || "").toLowerCase() === "p1" || w.tone === "danger" ? "danger" : "warn"}`}
                      role="alert"
                    >
                      <Icon n="warnung" size={16} />
                      <div className="c15-kik-banner-inhalt">
                        <span className="c15-kik-banner-titel">{w.code || "WARNUNG"}: {w.titel || w.meldung || "Abweichung erkannt"}</span>
                        <span>{formatWarnungsText(w.text || w.empfehlung || "Details prüfen.")}</span>
                      </div>
                      {w.zeitpunkt && <span className="c15-kik-kpi-sub">{formatDatumZeit(w.zeitpunkt)}</span>}
                    </div>
                  ))}
                </div>
              )}

              <div className="c15-kik-warn-raster" data-testid="ki-warnregeln-raster">
                {KI_KOSTEN_WARN_CODES.map((rule) => {
                  const treffer = aktiveWarnungen.some((w) => String(w?.code || w?.id || "").toUpperCase() === rule.code);
                  return (
                    <div key={rule.code} className="c15-kik-warn-eintrag" data-testid={`ki-warnrule-${rule.code}`}>
                      <div>
                        <strong>{rule.code}</strong>
                        <div className="c15-kik-kpi-sub">{rule.label}</div>
                      </div>
                      <StatusPill
                        tone={treffer ? rule.schwere : "neutral"}
                        label={treffer ? "Aktiv" : "Unauffällig"}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Kapazitäts-Simulator */}
          <div className="c15-kik-karte" data-testid="ki-kapazitaets-simulator">
            <div className="c15-kik-karte-kopf">
              <div>
                <h2 className="c15-kik-karte-titel">Kapazitäts-Simulator</h2>
                <p className="c15-kik-karte-untertitel">
                  Simuliert zusätzlichen Budgetbedarf, Umsatz und Deckungsbeitrag weiterer Kundenbuchungen anhand des gewählten Tarif-Mixes.
                </p>
              </div>
            </div>
            <div className="c15-kik-karte-inhalt c15-kik-form-stapel">
              <div className="c15-kik-sim-schritte" role="group" aria-label="Zusätzliche Kunden Schnellauswahl">
                {KI_KOSTEN_SIM_SCHRITTE.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`c15-kik-chip${Number(simZusatzKunden) === n ? " c15-kik-chip--aktiv" : ""}`}
                    aria-pressed={Number(simZusatzKunden) === n}
                    onClick={() => onSimZusatzWechsel(n)}
                  >
                    +{n}
                  </button>
                ))}
              </div>

              <div className="c15-kik-form-raster">
                <Field label="Zusätzliche Kunden">
                  <Inp
                    type="number"
                    min={0}
                    max={10000}
                    step={1}
                    value={simZusatzKunden}
                    onChange={(e) => onSimZusatzWechsel(Math.max(0, Math.min(10000, Math.trunc(Number(e.target.value) || 0))))}
                  />
                </Field>
                <Field label={`Mix: ${tarifBezeichnung("intelligence")} Basis (%)`}>
                  <Inp
                    type="number"
                    min={0}
                    max={100}
                    value={simMix.intelligence}
                    onChange={(e) => onSimMixWechsel({ ...simMix, intelligence: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </Field>
                <Field label={`Mix: ${tarifBezeichnung("plus")} (%)`}>
                  <Inp
                    type="number"
                    min={0}
                    max={100}
                    value={simMix.plus}
                    onChange={(e) => onSimMixWechsel({ ...simMix, plus: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </Field>
                <Field label={`Mix: ${tarifBezeichnung("max")} (%)`}>
                  <Inp
                    type="number"
                    min={0}
                    max={100}
                    value={simMix.max}
                    onChange={(e) => onSimMixWechsel({ ...simMix, max: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </Field>
              </div>

              <div className="c15-kik-schritt-leiste">
                <Btn kind="primary" disabled={simLaeuft || simMixSumme <= 0} onClick={onSimulationStarten}>
                  <Icon n="rechner" size={14} /> {simLaeuft ? "Berechne …" : "Simulation berechnen"}
                </Btn>
                <StatusPill
                  tone={simMixSumme === 100 ? "ok" : "warn"}
                  label={`Mix-Summe: ${simMixSumme} %`}
                />
              </div>

              {/* Transparente Deckungswarnung */}
              <div className="c15-kik-banner c15-kik-banner--warn" role="note">
                <Icon n="info" size={16} />
                <div className="c15-kik-banner-inhalt">
                  <span className="c15-kik-banner-titel">Transparenter Deckungshinweis</span>
                  <span>
                    {simErgebnis?.deckungWarnung
                      || "Eine Buchungsfreigabe anhand der Simulation ist erst belastbar, wenn ein aktueller verifizierter Guthabenstand (Eimer D) vorliegt. Pauschale Schätzwerte ersetzen keine Kostenbuchung."}
                  </span>
                </div>
              </div>

              {simFehler && (
                <div className="c15-kik-banner c15-kik-banner--danger" role="alert">
                  <Icon n="warnung" size={16} />
                  <span>{simFehler}</span>
                </div>
              )}

              {simErgebnis && (
                <div className="c15-kik-kpi-raster" data-testid="ki-sim-ergebnis">
                  <article className="c15-kik-kpi">
                    <span className="c15-kik-kpi-label">Zusätzliches API-Budget / Monat</span>
                    <strong className="c15-kik-kpi-wert">{formatEuro(ersterZahlWert(simErgebnis.zusatzApiBudgetEuro, simErgebnis.apiBudgetBedarfEuro))}</strong>
                  </article>
                  <article className="c15-kik-kpi">
                    <span className="c15-kik-kpi-label">Erwarteter Zusatzumsatz netto</span>
                    <strong className="c15-kik-kpi-wert">{formatEuro(ersterZahlWert(simErgebnis.zusatzUmsatzNettoEuro, simErgebnis.umsatzNettoEuro))}</strong>
                  </article>
                  <article className="c15-kik-kpi">
                    <span className="c15-kik-kpi-label">Erwarteter Zusatz-Deckungsbeitrag</span>
                    <strong className="c15-kik-kpi-wert">{formatEuro(ersterZahlWert(simErgebnis.zusatzDeckungsbeitragEuro, simErgebnis.deckungsbeitragEuro))}</strong>
                  </article>
                  <article className="c15-kik-kpi">
                    <span className="c15-kik-kpi-label">Gedeckte Kapazität</span>
                    <strong className="c15-kik-kpi-wert">{simErgebnis.deckungStatus || (simErgebnis.gedeckt === true ? "Gedeckt" : (simErgebnis.gedeckt === false ? "Nicht gedeckt" : "—"))}</strong>
                  </article>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ======================== TAB 5: GOOGLE-ABGLEICH & GUTHABEN (§ 6) ======================== */}
      {aktiverTab === "google" && (
        <section
          id="kik-panel-google"
          role="tabpanel"
          aria-labelledby="kik-tab-google"
          className="c15-kik-panel"
          data-testid="ki-panel-google"
        >
          <div className="c15-kik-zwei-spalten">
            {/* 2-Schritt CSV/JSON Import */}
            <div className="c15-kik-karte">
              <div className="c15-kik-karte-kopf">
                <div>
                  <h2 className="c15-kik-karte-titel">Google-Billing-Import (2 Schritte)</h2>
                  <p className="c15-kik-karte-untertitel">
                    CSV/JSON einfügen oder Datei wählen, Vorschau prüfen und mit 2FA-Code übernehmen.
                  </p>
                </div>
                <span className="c15-kik-tz-badge" title={KI_KOSTEN_TZ_GOOGLE_HINWEIS}>{KI_KOSTEN_TZ_GOOGLE}</span>
              </div>
              <div className="c15-kik-karte-inhalt c15-kik-form-stapel">
                <div className="c15-kik-form-raster">
                  <Field label="Format">
                    <Sel value={importFormat} onChange={(e) => onImportFormatWechsel(e.target.value)}>
                      <option value="csv">CSV</option>
                      <option value="json">JSON</option>
                    </Sel>
                  </Field>
                  <Field label="Dateiname">
                    <Inp
                      value={importDateiname}
                      placeholder="google-billing-2026-12.csv"
                      onChange={(e) => onImportDateinameWechsel(e.target.value)}
                    />
                  </Field>
                </div>

                <div className="c15-kik-datei-feld">
                  <span id="kik-import-datei-label" className="c15-kik-feld-label">Exportdatei auswählen (lokal lesen)</span>
                  <div className="c15-kik-datei-wahl">
                    <input
                      id="kik-import-datei"
                      type="file"
                      accept=".csv,.json,text/csv,application/json"
                      className="c15-kik-datei-input"
                      aria-labelledby="kik-import-datei-label kik-import-datei-knopf-text"
                      aria-describedby="kik-import-datei-status"
                      onChange={onImportDateiWahl}
                    />
                    <label htmlFor="kik-import-datei" className="c15-kik-datei-knopf">
                      <CentricIcon name="upload" size={14} />
                      <span id="kik-import-datei-knopf-text">Datei auswählen (CSV/JSON)</span>
                    </label>
                    <span id="kik-import-datei-status" className="c15-kik-datei-status" aria-live="polite">
                      {importDateiname || "Keine Datei ausgewählt"}
                    </span>
                  </div>
                </div>

                <Field
                  label="Import-Inhalt (CSV oder JSON)"
                  hint="Keine API-Keys oder Zugangsdaten einfügen. Einfügen (Paste) ist erlaubt."
                >
                  <textarea
                    className="c15-kik-textarea"
                    value={importInhalt}
                    placeholder={importFormat === "csv"
                      ? "date,service,sku,cost,currency\n..."
                      : "[\n  { \"usage_start_time\": \"...\", \"cost\": 0 }\n]"}
                    onChange={(e) => onImportInhaltWechsel(e.target.value)}
                  />
                </Field>

                {importFehler && (
                  <div className="c15-kik-banner c15-kik-banner--danger" role="alert">
                    <Icon n="warnung" size={16} />
                    <span>{importFehler}</span>
                  </div>
                )}

                <div className="c15-kik-schritt-leiste">
                  <Btn kind="plain" disabled={importLaeuft || !importInhalt.trim()} onClick={onImportVorschau}>
                    <Icon n="pruefliste" size={14} /> 1. Vorschau prüfen
                  </Btn>
                </div>

                {importVorschau && (
                  <div className="c15-kik-detail-block" data-testid="ki-import-vorschau">
                    <h3 className="c15-kik-detail-block-titel">Vorschau-Ergebnis</h3>
                    <dl className="c15-kik-dl">
                      <div className="c15-kik-dl-item"><dt>Erkannte Zeilen</dt><dd>{formatZahl(ersterZahlWert(importVorschau.zeilenAnzahl, importVorschau.anzahl))}</dd></div>
                      <div className="c15-kik-dl-item"><dt>Zeitraum</dt><dd>{importVorschau.zeitraum || "—"}</dd></div>
                      <div className="c15-kik-dl-item"><dt>Summe (EUR)</dt><dd>{formatEuro(ersterZahlWert(importVorschau.summeEuro, importVorschau.gesamtEuro))}</dd></div>
                      <div className="c15-kik-dl-item"><dt>Differenz vs. CENTRIC</dt><dd>{formatEuro(importVorschau.differenzEuro)}</dd></div>
                    </dl>
                    {sichererArray(importVorschau.hinweise).length > 0 && (
                      <div className="c15-kik-kpi-sub">{importVorschau.hinweise.join(" · ")}</div>
                    )}
                    <Field label="2FA-Code für Übernahme" hint="Einmalcode aus der Authenticator-App (Pflichtfeld).">
                      <Inp
                        {...CODEFELD}
                        value={importZweifaktor}
                        maxLength={16}
                        placeholder="6-stelliger Code"
                        onChange={(e) => onImportZweifaktorWechsel(e.target.value)}
                      />
                    </Field>
                    <Btn
                      kind="primary"
                      disabled={importLaeuft || importZweifaktor.trim().length < 6}
                      onClick={onImportUebernehmen}
                    >
                      <Icon n="haken" size={14} /> 2. Import verbindlich übernehmen
                    </Btn>
                  </div>
                )}
              </div>
            </div>

            {/* Manueller verifizierter Guthaben-Snapshot */}
            <div className="c15-kik-karte">
              <div className="c15-kik-karte-kopf">
                <div>
                  <h2 className="c15-kik-karte-titel">Verifizierter Guthaben-Snapshot</h2>
                  <p className="c15-kik-karte-untertitel">
                    Erfasst den aktuell bestätigten Guthabenstand für Eimer D. Zum Speichern ist ein gültiger Einmalcode (2FA) erforderlich.
                  </p>
                </div>
              </div>
              <form
                className="c15-kik-karte-inhalt c15-kik-form-stapel"
                onSubmit={(e) => {
                  e.preventDefault();
                  onGuthabenSpeichern();
                }}
              >
                <div className="c15-kik-guthaben-status" data-testid="ki-guthaben-server-status">
                  <div className="c15-kik-server-zeile">
                    <span className="c15-kik-feld-label">Aktueller Serverstand: Automatische Aufladung</span>
                    <StatusPill tone={serverAutoPill.tone} label={serverAutoPill.label} />
                  </div>
                  {serverAutoWarnung && (
                    <div className="c15-kik-banner c15-kik-banner--warn" role="alert" data-testid="ki-guthaben-auto-warnung">
                      <Icon n="warnung" size={16} />
                      <span>{serverAutoWarnung}</span>
                    </div>
                  )}
                </div>

                <div className="c15-kik-form-raster">
                  <Field label="Prepaid-Guthaben (EUR)">
                    <Inp
                      type="number"
                      step="0.01"
                      min="0"
                      value={guthabenForm.prepaidEuro}
                      onChange={(e) => onGuthabenFeldWechsel("prepaidEuro", e.target.value)}
                    />
                  </Field>
                  <Field label="GCP-Guthaben (EUR)">
                    <Inp
                      type="number"
                      step="0.01"
                      min="0"
                      value={guthabenForm.gcpGuthabenEuro}
                      onChange={(e) => onGuthabenFeldWechsel("gcpGuthabenEuro", e.target.value)}
                    />
                  </Field>
                  <Field label="Anrechenbarkeitsstatus">
                    <Sel
                      value={guthabenForm.anrechenbarkeitStatus}
                      onChange={(e) => onGuthabenFeldWechsel("anrechenbarkeitStatus", e.target.value)}
                    >
                      {KI_KOSTEN_ANRECHENBARKEIT.map((a) => (
                        <option key={a.id} value={a.id}>{a.label}</option>
                      ))}
                    </Sel>
                  </Field>
                  {guthabenForm.anrechenbarkeitStatus === "eingeschraenkt" && (
                    <Field
                      label="Anrechenbares GCP-Guthaben (EUR)"
                      hint="Pflichtfeld bei eingeschränkt anrechenbarem GCP-Guthaben."
                    >
                      <Inp
                        id="kik-gcp-guthaben-anrechenbar"
                        type="number"
                        step="0.01"
                        min="0"
                        value={guthabenForm.gcpGuthabenAnrechenbarEuro ?? ""}
                        onChange={(e) => onGuthabenFeldWechsel("gcpGuthabenAnrechenbarEuro", e.target.value)}
                      />
                    </Field>
                  )}
                  <Field label="Ablaufdatum Guthaben">
                    <Inp
                      type="date"
                      value={guthabenForm.ablaufDatum}
                      onChange={(e) => onGuthabenFeldWechsel("ablaufDatum", e.target.value)}
                    />
                  </Field>
                  <Field label="Entwicklungsreserve (EUR)">
                    <Inp
                      type="number"
                      step="0.01"
                      min="0"
                      value={guthabenForm.entwicklungsReserveEuro}
                      onChange={(e) => onGuthabenFeldWechsel("entwicklungsReserveEuro", e.target.value)}
                    />
                  </Field>
                  <Field label="Anderweitig reserviert (EUR)">
                    <Inp
                      type="number"
                      step="0.01"
                      min="0"
                      value={guthabenForm.reserviertAnderweitigEuro}
                      onChange={(e) => onGuthabenFeldWechsel("reserviertAnderweitigEuro", e.target.value)}
                    />
                  </Field>
                  <Field label="Quelle / Nachweisreferenz">
                    <Inp
                      value={guthabenForm.quelle}
                      placeholder="z. B. Google Cloud Console Billing-PDF"
                      onChange={(e) => onGuthabenFeldWechsel("quelle", e.target.value)}
                    />
                  </Field>
                  <Field label="Projekt-Obergrenze (EUR)">
                    <Inp
                      type="number"
                      step="0.01"
                      min="0"
                      value={guthabenForm.projektObergrenzeEuro}
                      onChange={(e) => onGuthabenFeldWechsel("projektObergrenzeEuro", e.target.value)}
                    />
                  </Field>
                </div>

                <div className="c15-kik-check-block">
                  <label className="c15-kik-check" htmlFor="kik-auto-aufladung">
                    <input
                      id="kik-auto-aufladung"
                      type="checkbox"
                      checked={guthabenForm.automatischeAufladungAktiv === true}
                      disabled={guthabenLaeuft}
                      aria-describedby={guthabenForm.automatischeAufladungAktiv === true ? "kik-auto-aufladung-hinweis" : undefined}
                      onChange={(e) => onGuthabenFeldWechsel("automatischeAufladungAktiv", e.target.checked === true)}
                    />
                    <span className="c15-kik-check-text">
                      Automatische Aufladung aktiv (Google AI Studio / Billing)
                    </span>
                  </label>
                  {guthabenForm.automatischeAufladungAktiv === true && (
                    <div
                      id="kik-auto-aufladung-hinweis"
                      className="c15-kik-banner c15-kik-banner--warn"
                      role="note"
                      data-testid="ki-auto-aufladung-risiko"
                    >
                      <Icon n="warnung" size={16} />
                      <span>
                        Kostenrisiko: Bei aktiver automatischer Aufladung können unerwartete Nachbelastungen über das geplante Guthaben hinaus entstehen.
                      </span>
                    </div>
                  )}
                </div>

                <Field label="2FA-Code für Snapshot-Speicherung" hint="Einmalcode aus der Authenticator-App (Pflichtfeld).">
                  <Inp
                    {...CODEFELD}
                    value={guthabenForm.zweifaktor}
                    maxLength={16}
                    placeholder="6-stelliger Code"
                    onChange={(e) => onGuthabenFeldWechsel("zweifaktor", e.target.value)}
                  />
                </Field>

                {guthabenFehler && (
                  <div className="c15-kik-banner c15-kik-banner--danger" role="alert">
                    <Icon n="warnung" size={16} />
                    <span>{guthabenFehler}</span>
                  </div>
                )}

                <div className="c15-kik-schritt-leiste">
                  <Btn
                    type="submit"
                    kind="primary"
                    disabled={guthabenLaeuft || guthabenForm.zweifaktor.trim().length < 6}
                  >
                    <Icon n="schild" size={14} /> {guthabenLaeuft ? "Speichere …" : "Guthaben-Snapshot speichern"}
                  </Btn>
                </div>
              </form>
            </div>
          </div>

          {/* Import-Prüfhistorie */}
          <div className="c15-kik-karte">
            <div className="c15-kik-karte-kopf">
              <div>
                <h2 className="c15-kik-karte-titel">Import- &amp; Abgleich-Prüfhistorie</h2>
                <p className="c15-kik-karte-untertitel">
                  Revisionssicheres Protokoll übernommener Google-Billing-Exporte (ohne Rohgeheimnisse).
                </p>
              </div>
              <div className="c15-kik-kopf-aktionen">
                <Btn size="sm" kind="quiet" onClick={() => onExport("csv")}>
                  <Icon n="export" size={14} /> Export CSV
                </Btn>
                <Btn size="sm" kind="quiet" onClick={() => onExport("json")}>
                  <Icon n="export" size={14} /> Export JSON
                </Btn>
              </div>
            </div>
            {importHistorie.length === 0 ? (
              <div className="c15-kik-karte-inhalt">
                <div className="c15-kik-leer" role="status">
                  <Icon n="info" size={16} />
                  <span>Noch kein Google-Billing-Import durchgeführt ({KI_KOSTEN_UNSYNC_TEXT}).</span>
                </div>
              </div>
            ) : (
              <div className="c15-kik-tabellen-wrap" role="region" tabIndex={0} aria-label="Import-Historie">
                <table className="c15-kik-tabelle c15-kik-tabelle--stapel" data-testid="ki-import-historie">
                  <thead>
                    <tr>
                      <th scope="col">Zeitpunkt</th>
                      <th scope="col">Dateiname</th>
                      <th scope="col">Format</th>
                      <th scope="col">Zeitraum</th>
                      <th scope="col" className="c15-kik-zahl">Zeilen</th>
                      <th scope="col" className="c15-kik-zahl">Summe (EUR)</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importHistorie.map((h, i) => (
                      <tr key={h.id || i}>
                        <td data-label="Zeitpunkt">{formatDatumZeit(h.zeitpunkt || h.erstelltAm)}</td>
                        <td data-label="Dateiname">{h.dateiname || "—"}</td>
                        <td data-label="Format">{String(h.format || "—").toUpperCase()}</td>
                        <td data-label="Zeitraum">{h.zeitraum || "—"}</td>
                        <td data-label="Zeilen" className="c15-kik-zahl">{formatZahl(h.zeilenAnzahl)}</td>
                        <td data-label="Summe (EUR)" className="c15-kik-zahl">{formatEuro(h.summeEuro)}</td>
                        <td data-label="Status"><StatusPill tone={h.status || "ok"} label={h.status || "übernommen"} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

/* ==================== VERBUNDENER CONTAINER (API-CLIENT) ==================== */

function authKopf() {
  const k = sitzungsKopf();
  return k.authorization ? { authorization: k.authorization } : {};
}

export async function jsonAnfrage(url, optionen = {}) {
  const { headers: optHeaders, ...restOptionen } = optionen || {};
  const headers = new Headers();
  headers.set("Accept", "application/json");
  if (restOptionen.body) headers.set("Content-Type", "application/json");
  const auth = authKopf();
  if (auth.authorization) headers.set("authorization", auth.authorization);
  if (optHeaders) {
    new Headers(optHeaders).forEach((wert, schluessel) => {
      headers.set(schluessel, wert);
    });
  }
  const res = await fetch(url, {
    credentials: "same-origin",
    ...restOptionen,
    headers,
  });
  let daten = null;
  const typ = res.headers.get("content-type") || "";
  if (typ.includes("application/json")) {
    try { daten = await res.json(); } catch { daten = null; }
  }
  if (!res.ok) {
    const meldung = daten?.fehler || daten?.message || `Anfrage fehlgeschlagen (HTTP ${res.status})`;
    const err = new Error(meldung);
    err.status = res.status;
    throw err;
  }
  return daten;
}

function baueQuery(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && String(v).trim() !== "") sp.set(k, String(v));
  }
  const q = sp.toString();
  return q ? `?${q}` : "";
}

function optionalZahl(wert) {
  if (wert === "" || wert === null || wert === undefined) return null;
  const n = Number(String(wert).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function baueGuthabenSnapshotPayload(guthabenForm) {
  const f = guthabenForm && typeof guthabenForm === "object" ? guthabenForm : {};
  const prepaid = optionalZahl(f.prepaidEuro);
  const gcpGuthaben = optionalZahl(f.gcpGuthabenEuro);
  const gcpAnrechenbar = optionalZahl(f.gcpGuthabenAnrechenbarEuro);
  const anrechenbarkeitStatus = f.anrechenbarkeitStatus || "ungeprueft";
  const quelleText = typeof f.quelle === "string" ? f.quelle.trim() : "";
  return {
    prepaidEuro: prepaid,
    gcpGuthabenEuro: gcpGuthaben,
    ...(anrechenbarkeitStatus === "eingeschraenkt" ? { gcpGuthabenAnrechenbarEuro: gcpAnrechenbar } : {}),
    anrechenbarkeitStatus,
    ablaufDatum: f.ablaufDatum || null,
    entwicklungsReserveEuro: optionalZahl(f.entwicklungsReserveEuro),
    reserviertAnderweitigEuro: optionalZahl(f.reserviertAnderweitigEuro),
    quelle: quelleText,
    projektObergrenzeEuro: optionalZahl(f.projektObergrenzeEuro),
    automatischeAufladungAktiv: Boolean(f.automatischeAufladungAktiv === true),
    zweifaktor: typeof f.zweifaktor === "string" ? f.zweifaktor.trim() : "",
  };
}

export async function kiKostenExportLaden({
  format,
  zeitraum,
  von = "",
  bis = "",
  kategorie = "alle",
}) {
  const q = baueQuery({
    format,
    zeitraum,
    von: zeitraum === "individuell" ? von : "",
    bis: zeitraum === "individuell" ? bis : "",
    kategorie,
  });
  const res = await fetch(`/api/betreiber/ki-kosten/export${q}`, {
    credentials: "same-origin",
    headers: authKopf(),
  });
  if (!res.ok) {
    let detail = "";
    const typ = res.headers?.get?.("content-type") || "";
    if (typ.includes("application/json")) {
      try {
        const daten = await res.json();
        const roh = typeof daten?.fehler === "string" ? daten.fehler : (typeof daten?.message === "string" ? daten.message : "");
        detail = roh.trim();
      } catch {
        detail = "";
      }
    }
    throw new Error(`Export fehlgeschlagen (HTTP ${res.status})${detail ? `: ${detail}` : ""}`);
  }
  return res.blob();
}

export function BetreiberKiKosten({
  initialMandantId = null,
  onClearInitialMandant = null,
}) {
  const [aktiverTab, setAktiverTab] = useState(initialMandantId ? "kunden" : "uebersicht");
  const [zeitraum, setZeitraum] = useState("monat");
  const [von, setVon] = useState("");
  const [bis, setBis] = useState("");
  const [kategorie, setKategorie] = useState("alle");

  const [uebersicht, setUebersicht] = useState(null);
  const [kunden, setKunden] = useState([]);
  const [kundenFilter, setKundenFilter] = useState({
    suche: "",
    tarif: "alle",
    warnstatus: "alle",
    sort: "kalkulierteKostenEuro",
    richtung: "desc",
  });

  const [ausgewaehlterMandantId, setAusgewaehlterMandantId] = useState(initialMandantId || null);
  const [kundenDetail, setKundenDetail] = useState(null);
  const [kundenDetailLaedt, setKundenDetailLaedt] = useState(false);
  const [kundenDetailFehler, setKundenDetailFehler] = useState(null);

  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);

  const [simZusatzKunden, setSimZusatzKunden] = useState(10);
  const [simMix, setSimMix] = useState({ intelligence: 50, plus: 35, max: 15 });
  const [simErgebnis, setSimErgebnis] = useState(null);
  const [simLaeuft, setSimLaeuft] = useState(false);
  const [simFehler, setSimFehler] = useState(null);

  const [importFormat, setImportFormat] = useState("csv");
  const [importDateiname, setImportDateiname] = useState("");
  const [importInhalt, setImportInhalt] = useState("");
  const [importZweifaktor, setImportZweifaktor] = useState("");
  const [importVorschau, setImportVorschau] = useState(null);
  const [importLaeuft, setImportLaeuft] = useState(false);
  const [importFehler, setImportFehler] = useState(null);

  const [guthabenForm, setGuthabenForm] = useState({
    prepaidEuro: "",
    gcpGuthabenEuro: "",
    gcpGuthabenAnrechenbarEuro: "",
    anrechenbarkeitStatus: "ungeprueft",
    ablaufDatum: "",
    entwicklungsReserveEuro: "",
    reserviertAnderweitigEuro: "",
    quelle: "",
    projektObergrenzeEuro: "",
    automatischeAufladungAktiv: false,
    zweifaktor: "",
  });
  const guthabenAutoDirtyRef = useRef(false);
  const [guthabenLaeuft, setGuthabenLaeuft] = useState(false);
  const [guthabenFehler, setGuthabenFehler] = useState(null);

  const [praxistestForm, setPraxistestForm] = useState(() => ({ ...STANDARD_PRAXISTEST_FORM }));
  const [praxistestLaeuft, setPraxistestLaeuft] = useState(false);
  const [praxistestFehler, setPraxistestFehler] = useState(null);

  const ladeDaten = useCallback(async (signal) => {
    setLaedt(true);
    setFehler(null);
    const qUebersicht = baueQuery({ zeitraum, von: zeitraum === "individuell" ? von : "", bis: zeitraum === "individuell" ? bis : "", kategorie });
    const qKunden = baueQuery({
      zeitraum,
      von: zeitraum === "individuell" ? von : "",
      bis: zeitraum === "individuell" ? bis : "",
      kategorie,
      suche: kundenFilter.suche,
      tarif: kundenFilter.tarif,
      warnstatus: kundenFilter.warnstatus,
      sort: kundenFilter.sort,
      richtung: kundenFilter.richtung,
    });
    try {
      const [uRes, kRes] = await Promise.all([
        jsonAnfrage(`/api/betreiber/ki-kosten/uebersicht${qUebersicht}`, { signal }),
        jsonAnfrage(`/api/betreiber/ki-kosten/kunden${qKunden}`, { signal }),
      ]);
      if (signal?.aborted) return;
      setUebersicht(uRes);
      if (!guthabenAutoDirtyRef.current) {
        const serverAutoAktiv = uRes?.guthaben?.automatischeAufladungAktiv === true;
        setGuthabenForm((prev) => (
          prev.automatischeAufladungAktiv === serverAutoAktiv
            ? prev
            : { ...prev, automatischeAufladungAktiv: serverAutoAktiv }
        ));
      }
      setKunden(sichererArray(kRes?.kunden || kRes?.items || kRes));
    } catch (e) {
      if (signal?.aborted || (e && e.name === "AbortError")) return;
      setFehler(e?.message || "Unbekannter Fehler beim Laden der KI-Kostendaten.");
    } finally {
      if (!signal?.aborted) setLaedt(false);
    }
  }, [zeitraum, von, bis, kategorie, kundenFilter]);

  useEffect(() => {
    const controller = new AbortController();
    ladeDaten(controller.signal);
    return () => controller.abort();
  }, [ladeDaten]);

  const ladeKundenDetail = useCallback(async (mandantId, signal) => {
    if (!mandantId) return;
    setKundenDetailLaedt(true);
    setKundenDetailFehler(null);
    const q = baueQuery({ zeitraum, von: zeitraum === "individuell" ? von : "", bis: zeitraum === "individuell" ? bis : "" });
    try {
      const res = await jsonAnfrage(`/api/betreiber/ki-kosten/kunden/${encodeURIComponent(mandantId)}${q}`, { signal });
      if (signal?.aborted) return;
      setKundenDetail(res);
    } catch (e) {
      if (signal?.aborted || (e && e.name === "AbortError")) return;
      setKundenDetailFehler(e?.message || "Einzelkundenanalyse konnte nicht geladen werden.");
      setKundenDetail(null);
    } finally {
      if (!signal?.aborted) setKundenDetailLaedt(false);
    }
  }, [zeitraum, von, bis]);

  useEffect(() => {
    if (initialMandantId) {
      setAusgewaehlterMandantId(initialMandantId);
      setAktiverTab("kunden");
      if (typeof onClearInitialMandant === "function") onClearInitialMandant();
    }
  }, [initialMandantId, onClearInitialMandant]);

  useEffect(() => {
    if (!ausgewaehlterMandantId) {
      setKundenDetail(null);
      setKundenDetailFehler(null);
      return undefined;
    }
    const controller = new AbortController();
    ladeKundenDetail(ausgewaehlterMandantId, controller.signal);
    return () => controller.abort();
  }, [ausgewaehlterMandantId, ladeKundenDetail]);

  const handleExport = useCallback(async (format) => {
    setFehler(null);
    try {
      const blob = await kiKostenExportLaden({ format, zeitraum, von, bis, kategorie });
      if (typeof document !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `centric-ki-kosten-${zeitraum}.${format}`;
        if (document.body && typeof document.body.appendChild === "function") document.body.appendChild(a);
        try { a.click(); } finally {
          if (a.parentNode) a.parentNode.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
      }
      setMeldung(`Export (${format.toUpperCase()}) erstellt.`);
    } catch (e) {
      setFehler(e?.message || "Export konnte nicht erstellt werden.");
    }
  }, [zeitraum, von, bis, kategorie]);

  const handleSimulation = useCallback(async () => {
    setSimLaeuft(true);
    setSimFehler(null);
    try {
      const res = await jsonAnfrage("/api/betreiber/ki-kosten/simulation", {
        method: "POST",
        body: JSON.stringify({
          zusatzKunden: Number(simZusatzKunden) || 0,
          mix: {
            intelligence: Number(simMix.intelligence) || 0,
            plus: Number(simMix.plus) || 0,
            max: Number(simMix.max) || 0,
          },
        }),
      });
      setSimErgebnis(res);
    } catch (e) {
      setSimFehler(e?.message || "Simulation fehlgeschlagen.");
    } finally {
      setSimLaeuft(false);
    }
  }, [simZusatzKunden, simMix]);

  const handleImportDateiWahl = useCallback(async (e) => {
    const file = e?.target?.files?.[0];
    if (!file) return;
    setImportDateiname(file.name || "");
    if (String(file.name || "").toLowerCase().endsWith(".json")) setImportFormat("json");
    else if (String(file.name || "").toLowerCase().endsWith(".csv")) setImportFormat("csv");
    try {
      const text = await file.text();
      setImportInhalt(text);
      setImportVorschau(null);
      setImportFehler(null);
    } catch {
      setImportFehler("Datei konnte nicht gelesen werden.");
    }
  }, []);

  const handleImportVorschau = useCallback(async () => {
    setImportLaeuft(true);
    setImportFehler(null);
    setMeldung(null);
    try {
      const res = await jsonAnfrage("/api/betreiber/ki-kosten/google-import", {
        method: "POST",
        body: JSON.stringify({
          modus: "vorschau",
          format: importFormat,
          inhalt: importInhalt,
          dateiname: importDateiname || `google-billing.${importFormat}`,
        }),
      });
      setImportVorschau(res);
    } catch (e) {
      setImportFehler(e?.message || "Import-Vorschau fehlgeschlagen.");
      setImportVorschau(null);
    } finally {
      setImportLaeuft(false);
    }
  }, [importFormat, importInhalt, importDateiname]);

  const handleImportUebernehmen = useCallback(async () => {
    setImportLaeuft(true);
    setImportFehler(null);
    setMeldung(null);
    try {
      await jsonAnfrage("/api/betreiber/ki-kosten/google-import", {
        method: "POST",
        body: JSON.stringify({
          modus: "uebernehmen",
          format: importFormat,
          inhalt: importInhalt,
          importId: importVorschau?.importId || null,
          vorschauBestaetigt: Boolean(importVorschau),
          dateiname: importDateiname || `google-billing.${importFormat}`,
          zweifaktor: importZweifaktor.trim(),
        }),
      });
      setImportVorschau(null);
      setImportZweifaktor("");
      setImportInhalt("");
      setMeldung("Google-Billing-Export wurde verbindlich übernommen.");
      ladeDaten();
    } catch (e) {
      setImportFehler(e?.message || "Import-Übernahme fehlgeschlagen.");
    } finally {
      setImportLaeuft(false);
    }
  }, [importFormat, importInhalt, importDateiname, importVorschau, importZweifaktor, ladeDaten]);

  const handleGuthabenSpeichern = useCallback(async () => {
    setGuthabenLaeuft(true);
    setGuthabenFehler(null);
    setMeldung(null);
    const prepaid = optionalZahl(guthabenForm.prepaidEuro);
    const gcpGuthaben = optionalZahl(guthabenForm.gcpGuthabenEuro);
    const gcpAnrechenbar = optionalZahl(guthabenForm.gcpGuthabenAnrechenbarEuro);
    const quelleText = guthabenForm.quelle.trim();
    if (prepaid === null || !quelleText) {
      setGuthabenFehler("Bitte Prepaid-Guthaben (EUR) und Quelle / Nachweisreferenz angeben.");
      setGuthabenLaeuft(false);
      return;
    }
    if (guthabenForm.anrechenbarkeitStatus === "eingeschraenkt") {
      if (gcpGuthaben === null || gcpAnrechenbar === null) {
        setGuthabenFehler("Bei eingeschränkt anrechenbarem Guthaben müssen GCP-Guthaben (EUR) und anrechenbares GCP-Guthaben (EUR) angegeben werden.");
        setGuthabenLaeuft(false);
        return;
      }
      if (gcpAnrechenbar < 0 || gcpAnrechenbar > gcpGuthaben) {
        setGuthabenFehler("Anrechenbares GCP-Guthaben darf nicht negativ sein und das GCP-Guthaben nicht überschreiten.");
        setGuthabenLaeuft(false);
        return;
      }
    }
    try {
      const res = await jsonAnfrage("/api/betreiber/ki-kosten/guthaben-stand", {
        method: "POST",
        body: JSON.stringify(baueGuthabenSnapshotPayload(guthabenForm)),
      });
      guthabenAutoDirtyRef.current = false;
      setGuthabenForm((prev) => ({
        ...prev,
        ...(res?.guthaben && typeof res.guthaben === "object"
          ? { automatischeAufladungAktiv: res.guthaben.automatischeAufladungAktiv === true }
          : {}),
        zweifaktor: "",
      }));
      setMeldung("Verifizierter Guthaben-Snapshot gespeichert.");
      ladeDaten();
    } catch (e) {
      setGuthabenFehler(e?.message || "Guthaben-Snapshot konnte nicht gespeichert werden.");
    } finally {
      setGuthabenLaeuft(false);
    }
  }, [guthabenForm, ladeDaten]);

  const handlePraxistestAktion = useCallback(async () => {
    setPraxistestLaeuft(true);
    setPraxistestFehler(null);
    setMeldung(null);
    const pruefung = validierePraxistestForm(praxistestForm);
    if (!pruefung.ok) {
      setPraxistestFehler(pruefung.fehler);
      setPraxistestLaeuft(false);
      return;
    }
    try {
      const res = await jsonAnfrage("/api/betreiber/ki-kosten/praxistest-budget", {
        method: "POST",
        body: JSON.stringify(pruefung.payload),
      });
      const ausgefuehrteAktion = typeof res?.aktion === "string" && res.aktion ? res.aktion : pruefung.payload.aktion;
      const uebersprungen = res?.praxistest?.uebersprungen === true;
      setPraxistestForm((prev) => ({
        ...prev,
        ...((ausgefuehrteAktion === "beenden" || ausgefuehrteAktion === "zuruecksetzen") ? { abschlussGrund: "" } : {}),
        zweifaktor: "",
      }));
      setMeldung(
        uebersprungen
          ? `Praxistest-Aktion „${ausgefuehrteAktion}“ ohne Änderung abgeschlossen.`
          : `Praxistest-Aktion „${ausgefuehrteAktion}“ ausgeführt.`,
      );
      ladeDaten();
    } catch (e) {
      setPraxistestFehler(e?.message || "Praxistest-Aktion fehlgeschlagen.");
    } finally {
      setPraxistestLaeuft(false);
    }
  }, [praxistestForm, ladeDaten]);

  return (
    <BetreiberKiKostenAnsicht
      aktiverTab={aktiverTab}
      onTabWechsel={setAktiverTab}
      zeitraum={zeitraum}
      von={von}
      bis={bis}
      kategorie={kategorie}
      onZeitraumWechsel={setZeitraum}
      onVonWechsel={setVon}
      onBisWechsel={setBis}
      onKategorieWechsel={setKategorie}
      onNeuLaden={() => ladeDaten()}
      onExport={handleExport}
      uebersicht={uebersicht}
      kunden={kunden}
      kundenFilter={kundenFilter}
      onKundenFilterWechsel={setKundenFilter}
      onKundeOeffnen={(mid) => setAusgewaehlterMandantId(mid)}
      ausgewaehlterMandantId={ausgewaehlterMandantId}
      kundenDetail={kundenDetail}
      kundenDetailLaedt={kundenDetailLaedt}
      kundenDetailFehler={kundenDetailFehler}
      onKundenDetailSchliessen={() => setAusgewaehlterMandantId(null)}
      laedt={laedt}
      fehler={fehler}
      meldung={meldung}
      simZusatzKunden={simZusatzKunden}
      simMix={simMix}
      onSimZusatzWechsel={setSimZusatzKunden}
      onSimMixWechsel={setSimMix}
      onSimulationStarten={handleSimulation}
      simErgebnis={simErgebnis}
      simLaeuft={simLaeuft}
      simFehler={simFehler}
      importFormat={importFormat}
      importDateiname={importDateiname}
      importInhalt={importInhalt}
      importZweifaktor={importZweifaktor}
      onImportFormatWechsel={(val) => { setImportFormat(val); setImportVorschau(null); }}
      onImportDateinameWechsel={setImportDateiname}
      onImportInhaltWechsel={(val) => { setImportInhalt(val); setImportVorschau(null); }}
      onImportZweifaktorWechsel={setImportZweifaktor}
      onImportVorschau={handleImportVorschau}
      onImportUebernehmen={handleImportUebernehmen}
      onImportDateiWahl={handleImportDateiWahl}
      importVorschau={importVorschau}
      importLaeuft={importLaeuft}
      importFehler={importFehler}
      guthabenForm={guthabenForm}
      onGuthabenFeldWechsel={(feld, wert) => {
        if (feld === "automatischeAufladungAktiv") guthabenAutoDirtyRef.current = true;
        setGuthabenForm((prev) => ({
          ...prev,
          [feld]: feld === "automatischeAufladungAktiv" ? wert === true : wert,
        }));
      }}
      onGuthabenSpeichern={handleGuthabenSpeichern}
      guthabenLaeuft={guthabenLaeuft}
      guthabenFehler={guthabenFehler}
      praxistestForm={praxistestForm}
      onPraxistestFeldWechsel={(feld, wert) => {
        setPraxistestFehler(null);
        setPraxistestForm((prev) => ({ ...prev, [feld]: wert }));
      }}
      onPraxistestAktion={handlePraxistestAktion}
      praxistestLaeuft={praxistestLaeuft}
      praxistestFehler={praxistestFehler}
      pilotBudgetSlot={<BetreiberPilotBudget />}
    />
  );
}
