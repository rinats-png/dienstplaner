/* ==========================================================================
   CRYSTAL E-MAIL-DESIGN — VORLAGEN BETRIEB & ALARME

   Alle 6 betrieblichen Vorlagen (`typ: "intern"` bzw. `"betrieb"`):
   - Übertragen nur Art, Stufe, Komponenten-/Prüfungsnamen, Zeitpunkte und
     Kennzahlen (analog server/lib/alarm-kanaele.mjs).
   - Keine Passwörter, API-Schlüssel, Tokens, Stack-Traces, Umgebungsdumps,
     Pfade oder Kundendaten.
   - Verweis in die geschützte Betreiberkonsole.
   ========================================================================== */

import { baueEmailLayout, anredeZeile, sichereUrl } from "./layout.mjs";
import { emailKonfig } from "./konfig.mjs";

const STANDARD_APP_URL = "https://app.centric-dienstplanung.de";
// eslint-disable-next-line no-control-regex -- Steuerzeichen müssen gezielt entfernt werden
const STEUERZEICHEN_RE = /[\u0000-\u001f\u007f-\u009f\u{2028}-\u{202e}\u{2066}-\u{2069}]+/gu;
const SECRET_MUSTER_RE = /\b(?:Bearer\s+\S+|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9_-]{8,}|re_[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*|(?:passwort|password|token|secret|pepper|pfeffer|api[_-]?key)\s*[:=]\s*\S+)|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|-----BEGIN [A-Z ]*PRIVATE KEY-----/gi;
const EMAIL_TEXT_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

const KI_SCHWEREGRADE = new Set(["kritisch", "warnung", "hinweis"]);
const KI_GUTHABEN_STATI = new Set(["ungeprueft", "bestaetigt", "nicht_anrechenbar"]);
const KI_UI_CODES = new Set([
  "KOSTEN_SPIKE",
  "FEHLERQUOTE_HOCH",
  "CREDIT_ERREICHBARKEIT_P1",
  "BUDGET_90",
  "ABWEICHUNG_GOOGLE",
  "BUDGET_100",
  "SYNC_VERALTET",
  "GUTHABEN_NIEDRIG",
]);
const KI_KOSTEN_ERLAUBTE_KEYS = new Set([
  "vorlage", "schemaVersion", "standIso", "zeitzone", "schweregrad", "stufe",
  "warnCode", "uiCode", "titel", "kurztext", "empfehlung",
  "betroffeneMandantenAnzahl", "budgets", "googleAbgleich", "schwellen",
  "dashboardUrl", "schwelleProzent", "schwelle", "status", "zeitraum",
  "zeitpunkt", "zeit", "empfaengerName", "name", "anrede", "empfaenger", "an",
]);

const STUFEN_LABELS = Object.freeze({
  info: "Info",
  hinweis: "Hinweis",
  warnung: "Warnung",
  hoch: "Hoch",
  kritisch: "Kritisch",
});

const SICHERUNG_ERGEBNISSE = Object.freeze({
  ok: "Erfolgreich",
  erfolg: "Erfolgreich",
  warnung: "Mit Warnung",
  fehler: "Fehlgeschlagen",
  "nicht-beglaubigt": "Nicht beglaubigt",
  siegel: "Nicht beglaubigt (Siegelprüfung)",
  unbekannt: "Unbekannt",
});

const FEHLERKLASSEN = Object.freeze({
  temporaer: "Vorübergehend",
  konfiguration: "Konfiguration",
  dauerhaft: "Dauerhaft",
  timeout: "Zeitüberschreitung",
  verfuegbarkeit: "Verfügbarkeit",
  sicherheit: "Sicherheit",
});

/** Verbindliche Allowlist-Zuordnung aus server/lib/intelligence/monitoring/ki-kosten-dienst.mjs. */
export const WARN_CODE_UI_MAP = Object.freeze({
  KOSTENANSTIEG_UNGEWOEHNLICH: "KOSTEN_SPIKE",
  AUFRUFE_SPRUNG: "KOSTEN_SPIKE",
  WIEDERHOLUNGSSCHLEIFE: "FEHLERQUOTE_HOCH",
  FEHLERQUOTE_HOCH: "FEHLERQUOTE_HOCH",
  MODELLWAHL_UNWIRTSCHAFTLICH: "CREDIT_ERREICHBARKEIT_P1",
  DECKUNGSBEITRAG_NEGATIV: "CREDIT_ERREICHBARKEIT_P1",
  CREDIT_ERREICHBARKEIT_P1: "CREDIT_ERREICHBARKEIT_P1",
  ERSCHOEPFUNG_VOR_MONATSENDE: "BUDGET_90",
  GOOGLE_ABWEICHUNG_ERHEBLICH: "ABWEICHUNG_GOOGLE",
  PROJEKTBUDGET_UNZUREICHEND: "BUDGET_100",
  ABRECHNUNGSDATEN_FEHLEN_ODER_ALT: "SYNC_VERALTET",
  GUTHABENDECKUNG_UNZUREICHEND: "GUTHABEN_NIEDRIG",
});

const KI_BUDGET_EBENEN = Object.freeze([
  ["monat", "L1", "Monat (L1)"],
  ["tag", "L2", "Tag (L2)"],
  ["fenster10Min", "L3", "10-Min-Fenster (L3)"],
  ["projektObergrenze", "L4", "Google-Projekt (L4)"],
  ["entwicklungsReserve", "L6", "Entwicklungsreserve (L6)"],
]);

const EUR_2 = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const EUR_4 = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", minimumFractionDigits: 4, maximumFractionDigits: 4 });
const PROZENT_DE = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

function schwaerzeGeheimnisse(text) {
  return text.replace(SECRET_MUSTER_RE, "[geschwärzt]").replace(EMAIL_TEXT_RE, "[geschwärzt]");
}

function bereinigeAdresse(wert) {
  if (typeof wert !== "string") return "";
  const s = wert.trim().toLowerCase();
  if (!s || s.length > 254 || /[\r\n\0\s,;<>]/.test(s)) return "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : "";
}

function teileAdressen(wert) {
  if (Array.isArray(wert)) return wert.map(bereinigeAdresse).filter(Boolean);
  if (typeof wert !== "string") return [];
  return wert.split(",").map(bereinigeAdresse).filter(Boolean);
}

/**
 * Betreiber-only Empfänger-Firewall (fail-closed):
 * Prüft eine Zieladresse ausschließlich gegen die konfigurierte Betreiber-
 * Allowlist (`env.CENTRIC_ALARM_EMPFAENGER`, `env.CENTRIC_BETREIBER_MAIL`,
 * `env.CENTRIC_ALARM_MAIL` bzw. optionale `konfig`-Felder `betreiberMail`,
 * `alarmMail`, `betreiberEmpfaenger`). Ohne konfigurierte Allowlist oder bei
 * Abweichung wird strikt abgewiesen (niemals gegen die öffentliche Kontaktadresse!).
 * Hinweis: `emailKonfig()` liefert bewusst keine Betreiber-Empfänger.
 */
export function betreiberEmpfaengerErlaubt(empfaenger, konfig = emailKonfig(), env = process.env) {
  const ziel = bereinigeAdresse(empfaenger);
  if (!ziel) return false;
  const k = konfig && typeof konfig === "object" ? konfig : {};
  const e = env && typeof env === "object" ? env : {};
  const allowlist = new Set([
    ...teileAdressen(k.betreiberMail),
    ...teileAdressen(k.alarmMail),
    ...teileAdressen(k.betreiberEmpfaenger),
    ...teileAdressen(e.CENTRIC_ALARM_EMPFAENGER),
    ...teileAdressen(e.CENTRIC_BETREIBER_MAIL),
    ...teileAdressen(e.CENTRIC_ALARM_MAIL),
  ]);
  return allowlist.size > 0 && allowlist.has(ziel);
}

/** Formatiert EUR-Werte in de-DE; null/negativ/ungültig bleibt ehrlich „nicht verfügbar / nicht erfasst“. */
function euroOderNichtVerfuegbar(wert, erlaubeNegativ = false) {
  if (typeof wert !== "number" || !Number.isFinite(wert) || (!erlaubeNegativ && wert < 0)) {
    return "nicht verfügbar / nicht erfasst";
  }
  const abs = Math.abs(wert);
  return abs > 0 && abs < 0.1 ? EUR_4.format(wert) : EUR_2.format(wert);
}

function prozentOderNichtVerfuegbar(wert) {
  if (typeof wert !== "number" || !Number.isFinite(wert) || wert < 0) return "nicht verfügbar / nicht erfasst";
  return `${PROZENT_DE.format(wert)} %`;
}

/** Erlaubt ausschließlich https:// auf dem erlaubten App-Origin ohne Userinfo. */
function kiDashboardLink(daten, konfig) {
  const basis = (konfig && (konfig.appUrl || konfig.anwendungsAdresse || konfig.basisUrl)) || STANDARD_APP_URL;
  let erlaubterOrigin;
  try {
    const b = new URL(String(basis));
    if (b.protocol !== "https:" || b.username || b.password) return undefined;
    erlaubterOrigin = b.origin;
  } catch {
    return undefined;
  }
  const kandidat = (daten && typeof daten.dashboardUrl === "string" && daten.dashboardUrl.trim()) || basis;
  const geprueft = sichereUrl(String(kandidat).trim());
  if (!geprueft) return undefined;
  try {
    const u = new URL(geprueft);
    if (u.protocol !== "https:" || u.origin !== erlaubterOrigin || u.username || u.password) return undefined;
    u.search = "";
    u.hash = "";
    return sichereUrl(u.pathname === "/" ? u.origin : `${u.origin}${u.pathname}`) || undefined;
  } catch {
    return undefined;
  }
}

function formatiereBudgetEbene(ebene, erwarteteId) {
  if (!ebene || typeof ebene !== "object") return null;
  const id = typeof ebene.id === "string" && /^L[1-8]$/.test(ebene.id) ? ebene.id : erwarteteId;
  const verbraucht = euroOderNichtVerfuegbar(ebene.verbrauchtEuro);
  const limit = euroOderNichtVerfuegbar(ebene.limitEuro);
  const rest = euroOderNichtVerfuegbar(ebene.restEuro);
  const auslastung = prozentOderNichtVerfuegbar(ebene.auslastungProzent);
  const warnstufe = Number.isInteger(ebene.warnstufe) && ebene.warnstufe >= 0 && ebene.warnstufe <= 100
    ? ` · Warnstufe ${ebene.warnstufe} %`
    : "";
  return `${id}: ${verbraucht} / ${limit} (Rest: ${rest}, Auslastung: ${auslastung}${warnstufe})`;
}

function formatiereSchwellenHinweis(schwellen) {
  if (!schwellen || typeof schwellen !== "object") return "";
  const teile = [];
  if (Array.isArray(schwellen.budgetWarnstufenProzent)) {
    const stufen = schwellen.budgetWarnstufenProzent
      .filter((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1000)
      .slice(0, 6)
      .map((n) => `${PROZENT_DE.format(n)} %`);
    if (stufen.length) teile.push(`Budget: ${stufen.join(" / ")}`);
  }
  const gw = typeof schwellen.googleAbweichungWarnungProzent === "number" && Number.isFinite(schwellen.googleAbweichungWarnungProzent) && schwellen.googleAbweichungWarnungProzent >= 0
    ? PROZENT_DE.format(schwellen.googleAbweichungWarnungProzent)
    : null;
  const gk = typeof schwellen.googleAbweichungKritischProzent === "number" && Number.isFinite(schwellen.googleAbweichungKritischProzent) && schwellen.googleAbweichungKritischProzent >= 0
    ? PROZENT_DE.format(schwellen.googleAbweichungKritischProzent)
    : null;
  if (gw || gk) teile.push(`Google-Abw.: ${gw ?? "—"} / ${gk ?? "—"} %`);
  if (Number.isInteger(schwellen.erschoepfungKritischRestTage) && schwellen.erschoepfungKritischRestTage >= 0) {
    teile.push(`Resttage kritisch: ${schwellen.erschoepfungKritischRestTage}`);
  }
  return teile.join(" · ");
}

function einzeiligSicher(wert, max = 120) {
  if (typeof wert !== "string") return "";
  return schwaerzeGeheimnisse(wert.replace(STEUERZEICHEN_RE, " ").replace(/\s+/g, " ").trim()).slice(0, max);
}

function stufenLabel(wert) {
  if (typeof wert !== "string") return "Hinweis";
  const k = wert.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(STUFEN_LABELS, k) ? STUFEN_LABELS[k] : einzeiligSicher(wert, 40) || "Hinweis";
}

function zeitText(wert) {
  if (typeof wert !== "string" && !(wert instanceof Date)) return "";
  const s = wert instanceof Date ? wert.toISOString() : wert.trim();
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

function ganzzahlText(wert, min = 0, max = 1_000_000_000) {
  return Number.isInteger(wert) && wert >= min && wert <= max ? String(wert) : "";
}

function listeText(wert, maxItems = 10, maxLen = 60) {
  if (!Array.isArray(wert)) return "";
  const eintraege = wert
    .map((x) => einzeiligSicher(String(x ?? ""), maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
  return eintraege.join(", ");
}

function zahlenFelder(zahlen) {
  if (!zahlen || typeof zahlen !== "object") return [];
  const felder = [];
  const offen = ganzzahlText(zahlen.offen);
  const unbestaetigt = ganzzahlText(zahlen.unbestaetigt);
  const neu = ganzzahlText(zahlen.neu);
  const dsv = ganzzahlText(zahlen.datenschutzvorfaelle);
  if (offen) felder.push({ label: "Offen", wert: offen });
  if (unbestaetigt) felder.push({ label: "Unbestätigt", wert: unbestaetigt });
  if (neu) felder.push({ label: "Neu (24 h)", wert: neu });
  if (dsv) felder.push({ label: "Datenschutzvorfälle offen", wert: dsv });
  return felder;
}

function konsoleLink(daten, konfig) {
  const basis = (konfig && (konfig.appUrl || konfig.anwendungsAdresse || konfig.basisUrl)) || STANDARD_APP_URL;
  const roh = (daten && typeof daten.konsoleUrl === "string" && daten.konsoleUrl.trim())
    || (konfig && konfig.konsoleUrl)
    || `${String(basis).replace(/\/+$/, "")}/betrieb`;
  return sichereUrl(String(roh).trim()) || undefined;
}

function ergebnisLabel(wert) {
  if (typeof wert !== "string") return SICHERUNG_ERGEBNISSE.unbekannt;
  const k = wert.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SICHERUNG_ERGEBNISSE, k)
    ? SICHERUNG_ERGEBNISSE[k]
    : einzeiligSicher(wert, 40) || SICHERUNG_ERGEBNISSE.unbekannt;
}

/**
 * @param {{
 *   vorlageId: string,
 *   typ?: "extern" | "intern" | "mitarbeiter" | "betrieb",
 *   betreff: string,
 *   preheader?: string,
 *   anlass?: string,
 *   ueberschrift: string,
 *   absaetze: string[],
 *   infoFelder?: Array<{ label: string, wert: string }>,
 *   aktionLabel?: string,
 *   aktionUrl?: string | null,
 *   hinweis?: string,
 *   daten?: Record<string, unknown>,
 *   konfig?: ReturnType<typeof emailKonfig>,
 * }} eingabe
 */
function erstelleBetriebsMail({
  vorlageId,
  typ = "betrieb",
  betreff,
  preheader,
  anlass,
  ueberschrift,
  absaetze,
  infoFelder = [],
  aktionLabel = "Betreiberkonsole öffnen",
  aktionUrl = undefined,
  hinweis,
  daten,
  konfig,
}) {
  const d = daten && typeof daten === "object" ? daten : {};
  const k = konfig && typeof konfig === "object" ? konfig : emailKonfig();
  const name = einzeiligSicher(d.empfaengerName ?? d.name, 100);
  const anredeWert = einzeiligSicher(d.anrede, 40);
  const url = aktionUrl === null ? undefined : (aktionUrl !== undefined ? aktionUrl : konsoleLink(d, k));
  const felder = infoFelder.filter((f) => f && f.label && f.wert);

  const ergebnis = baueEmailLayout({
    vorlageId,
    typ,
    preheader,
    anlass,
    anrede: anredeZeile({
      stil: "sie",
      ...(name ? { name } : {}),
      ...(anredeWert ? { anrede: anredeWert } : {}),
    }),
    ueberschrift,
    absaetze: absaetze.filter(Boolean),
    ...(felder.length ? { infoFelder: felder } : {}),
    ...(url ? { aktion: { label: aktionLabel, url } } : {}),
    ...(hinweis ? { hinweis } : {}),
    interneLoeschNotiz: "Interne Betriebsmeldung — nur für berechtigte Betreiberpersonen. Bitte keine Zugangsdaten oder Protokollauszüge per E-Mail weiterleiten.",
    gruss: "CENTRIC Betriebsmeldung",
    konfig: k,
  });

  return {
    vorlageId,
    betreff: einzeiligSicher(betreff, 180),
    html: ergebnis.html,
    text: ergebnis.text,
    inlineBilder: Array.isArray(ergebnis.inlineBilder) ? ergebnis.inlineBilder : [],
  };
}

/** Stabile Kennungen aller 6 Betriebs- und Alarm-Vorlagen. */
export const BETRIEB_VORLAGEN_IDS = Object.freeze([
  "betrieb_hinweis",
  "sicherheit_alarm",
  "sicherung_status",
  "restore_status",
  "ki_kostenwarnung",
  "technik_alarm",
]);

/** Alle 6 Betriebs- und Alarm-Vorlagen (`typ: "intern"` bzw. `"betrieb"`). */
export const BETRIEB_VORLAGEN = Object.freeze({
  betrieb_hinweis: (daten = {}, konfig = emailKonfig()) => {
    const bereich = einzeiligSicher(daten.bereich, 80) || "Betrieb";
    const stufe = stufenLabel(daten.stufe);
    const zeit = zeitText(daten.zeitpunkt ?? daten.zeit);
    const kennzahl = einzeiligSicher(daten.kennzahl, 80);
    const zusammenfassung = einzeiligSicher(daten.zusammenfassung, 260);

    const infoFelder = [
      { label: "Bereich", wert: bereich },
      { label: "Stufe", wert: stufe },
    ];
    if (zeit) infoFelder.push({ label: "Zeitpunkt", wert: zeit });
    if (kennzahl) infoFelder.push({ label: "Kennzahl", wert: kennzahl });

    return erstelleBetriebsMail({
      vorlageId: "betrieb_hinweis",
      typ: "intern",
      betreff: `CENTRIC Betriebshinweis (${stufe}): ${bereich}`,
      preheader: `Neuer Betriebshinweis im Bereich ${bereich}.`,
      anlass: "Betriebshinweis",
      ueberschrift: `Betriebshinweis: ${bereich}`,
      absaetze: [
        zusammenfassung || "Für den laufenden Betrieb liegt ein neuer Hinweis zur Durchsicht vor.",
        "Einzelheiten und die Nachverfolgung stehen in der geschützten Betreiberkonsole bereit.",
      ],
      infoFelder,
      hinweis: "Diese Nachricht enthält bewusst keine Kunden- oder Zugangsdaten.",
      daten,
      konfig,
    });
  },

  sicherheit_alarm: (daten = {}, konfig = emailKonfig()) => {
    const art = einzeiligSicher(daten.art, 80) || "Sicherheitsmeldung";
    const stufe = stufenLabel(daten.stufe);
    const betroffen = listeText(daten.betroffen);
    const zeit = zeitText(daten.zeitpunkt ?? daten.zeit);

    const infoFelder = [
      { label: "Art", wert: art },
      { label: "Stufe", wert: stufe },
    ];
    if (betroffen) infoFelder.push({ label: "Betroffen", wert: betroffen });
    if (zeit) infoFelder.push({ label: "Zeitpunkt", wert: zeit });
    infoFelder.push(...zahlenFelder(daten.zahlen));

    return erstelleBetriebsMail({
      vorlageId: "sicherheit_alarm",
      typ: "betrieb",
      betreff: `CENTRIC Sicherheitsalarm (${stufe}): ${art}`,
      preheader: `Sicherheitsmeldung der Stufe ${stufe} in der Betreiberkonsole prüfen.`,
      anlass: "Sicherheitsalarm",
      ueberschrift: `Sicherheitsalarm: ${art}`,
      absaetze: [
        "Eine sicherheitsrelevante Prüfung hat eine Meldung ausgelöst. Bitte prüfen Sie den Vorgang zeitnah in der Betreiberkonsole unter „Meldungen“.",
        "Diese E-Mail überträgt ausschließlich Art, Stufe, Prüfungsnamen, Zeitpunkt und Zähler — keine Nutzdaten oder Geheimnisse.",
      ],
      infoFelder,
      aktionLabel: "Meldungen öffnen",
      hinweis: "Bestätigen und dokumentieren Sie die Prüfung direkt in der Betreiberkonsole.",
      daten,
      konfig,
    });
  },

  sicherung_status: (daten = {}, konfig = emailKonfig()) => {
    const ergebnis = ergebnisLabel(daten.ergebnis);
    const zeit = zeitText(daten.zeitpunkt ?? daten.zeit);
    const letzteErfolgreiche = zeitText(daten.letzteErfolgreiche);
    const anzahl = ganzzahlText(daten.anzahl);
    const fehlend = ganzzahlText(daten.fehlend);
    const hinweisText = einzeiligSicher(daten.hinweisText, 240);

    const infoFelder = [{ label: "Ergebnis", wert: ergebnis }];
    if (zeit) infoFelder.push({ label: "Prüfzeitpunkt", wert: zeit });
    if (letzteErfolgreiche) infoFelder.push({ label: "Letzte erfolgreiche Sicherung", wert: letzteErfolgreiche });
    if (anzahl) infoFelder.push({ label: "Gesicherte Einheiten", wert: anzahl });
    if (fehlend) infoFelder.push({ label: "Fehlend", wert: fehlend });

    return erstelleBetriebsMail({
      vorlageId: "sicherung_status",
      typ: "betrieb",
      betreff: `CENTRIC Sicherungsstatus: ${ergebnis}`,
      preheader: `Aktueller Sicherungsstatus: ${ergebnis}.`,
      anlass: "Sicherung",
      ueberschrift: `Sicherungsstatus: ${ergebnis}`,
      absaetze: [
        hinweisText || "Es liegt eine neue Statusmeldung der automatisierten Sicherung vor.",
        "Bitte prüfen Sie bei Abweichungen die beglaubigte Statusansicht in der Betreiberkonsole.",
      ],
      infoFelder,
      aktionLabel: "Sicherungsstatus prüfen",
      hinweis: "Dateipfade, Repository-Schlüssel und Prüfsummen werden nicht per E-Mail versandt.",
      daten,
      konfig,
    });
  },

  restore_status: (daten = {}, konfig = emailKonfig()) => {
    const ergebnis = ergebnisLabel(daten.ergebnis);
    const zeit = zeitText(daten.zeitpunkt ?? daten.zeit);
    const dauer = ganzzahlText(daten.dauerSekunden, 0, 86_400);
    const pruefpunkte = ganzzahlText(daten.pruefpunkte, 0, 100_000) || listeText(daten.pruefpunkte, 8, 50);
    const hinweisText = einzeiligSicher(daten.hinweisText, 240);

    const infoFelder = [{ label: "Ergebnis", wert: ergebnis }];
    if (zeit) infoFelder.push({ label: "Zeitpunkt", wert: zeit });
    if (dauer) infoFelder.push({ label: "Dauer (Sekunden)", wert: dauer });
    if (pruefpunkte) infoFelder.push({ label: "Prüfpunkte", wert: pruefpunkte });

    return erstelleBetriebsMail({
      vorlageId: "restore_status",
      typ: "betrieb",
      betreff: `CENTRIC Restore-Status: ${ergebnis}`,
      preheader: `Ergebnis der Wiederherstellungsprüfung: ${ergebnis}.`,
      anlass: "Wiederherstellung",
      ueberschrift: `Restore-Status: ${ergebnis}`,
      absaetze: [
        hinweisText || "Die Wiederherstellungsprüfung (Restore) hat einen neuen Status gemeldet.",
        "Vollständige Nachweise sind in der geschützten Betreiberkonsole hinterlegt.",
      ],
      infoFelder,
      aktionLabel: "Restore-Nachweis öffnen",
      hinweis: "Ohne erfolgreiche Wiederherstellungsprüfung gilt eine Sicherung nicht als nachgewiesen.",
      daten,
      konfig,
    });
  },

  /* Verbindlicher Kostenwarnungs-Vertrag: Betreiber-only Firewall, strikte
     Allowlist (unbekannte Keys entfernt), Enums & Zahlen >= 0/null, Secret-/
     E-Mail-Schwärzung, https://-Origin ohne Userinfo, keine Roh-Mikroeuro,
     keine Kundennamen oder mandantId-Listen. */
  ki_kostenwarnung: (daten = {}, konfig = emailKonfig(), env = process.env) => {
    const roh = daten && typeof daten === "object" ? daten : {};
    const d = Object.create(null);
    for (const kName of Object.keys(roh)) {
      if (KI_KOSTEN_ERLAUBTE_KEYS.has(kName)) d[kName] = roh[kName];
    }
    const k = konfig && typeof konfig === "object" ? konfig : emailKonfig(env);
    const empfaengerPruefwert = d.empfaenger ?? d.an;
    if (empfaengerPruefwert !== undefined && empfaengerPruefwert !== null && String(empfaengerPruefwert).trim() !== "") {
      if (!betreiberEmpfaengerErlaubt(empfaengerPruefwert, k, env)) {
        throw new RangeError("Empfänger ist nicht für interne KI-Kostenwarnungen freigegeben.");
      }
    }
    const schwereRoh = typeof (d.schweregrad ?? d.stufe) === "string"
      ? String(d.schweregrad ?? d.stufe).trim().toLowerCase()
      : "warnung";
    const schwereKey = KI_SCHWEREGRADE.has(schwereRoh) ? schwereRoh : "warnung";
    const schwere = stufenLabel(schwereKey);
    const warnCodeRoh = typeof d.warnCode === "string" ? d.warnCode.trim() : "";
    const warnCode = Object.prototype.hasOwnProperty.call(WARN_CODE_UI_MAP, warnCodeRoh) ? warnCodeRoh : "";
    const uiCodeRoh = typeof d.uiCode === "string" ? d.uiCode.trim() : "";
    const uiCode = warnCode ? WARN_CODE_UI_MAP[warnCode] : (KI_UI_CODES.has(uiCodeRoh) ? uiCodeRoh : "");
    const stand = zeitText(d.standIso ?? d.zeitpunkt ?? d.zeit);
    const zeitzone = einzeiligSicher(d.zeitzone, 40);
    const titel = einzeiligSicher(d.titel, 140) || "KI-Kostenwarnung ausgelöst";
    const kurztext = einzeiligSicher(d.kurztext, 300);
    const empfehlung = einzeiligSicher(d.empfehlung, 260);
    const betroffeneMandanten = ganzzahlText(d.betroffeneMandantenAnzahl, 0, 1_000_000);
    const schwelleZahl = typeof d.schwelleProzent === "number" && Number.isFinite(d.schwelleProzent) && d.schwelleProzent >= 0
      ? Math.min(1000, Math.round(d.schwelleProzent))
      : null;
    const schwelle = schwelleZahl !== null ? `${PROZENT_DE.format(schwelleZahl)} %` : einzeiligSicher(d.schwelle, 40);
    const status = einzeiligSicher(d.status, 60);
    const zeitraum = einzeiligSicher(d.zeitraum, 40);

    const infoFelder = [{ label: "Schweregrad", wert: schwere }];
    if (warnCode) infoFelder.push({ label: "Warn-Code", wert: uiCode ? `${warnCode} (${uiCode})` : warnCode });
    else if (uiCode) infoFelder.push({ label: "UI-Code", wert: uiCode });
    if (status) infoFelder.push({ label: "Status", wert: status });
    if (zeitraum) infoFelder.push({ label: "Zeitraum", wert: zeitraum });
    if (schwelle) infoFelder.push({ label: "Schwelle", wert: schwelle });
    if (stand) infoFelder.push({ label: "Stand", wert: zeitzone ? `${stand} (${zeitzone})` : stand });
    if (betroffeneMandanten) infoFelder.push({ label: "Betroffene Mandanten (Anzahl)", wert: betroffeneMandanten });

    if (d.budgets && typeof d.budgets === "object") {
      for (const [schluessel, id, label] of KI_BUDGET_EBENEN) {
        const zeile = formatiereBudgetEbene(d.budgets[schluessel], id);
        if (zeile) infoFelder.push({ label: `Budget ${label}`, wert: zeile });
      }
    }

    const absaetze = [
      kurztext || "Der überwachte Verbrauch der KI-Funktionen hat eine festgelegte Schwelle erreicht.",
    ];
    if (empfehlung) absaetze.push(`Empfehlung: ${empfehlung}`);
    else absaetze.push("Bitte prüfen Sie Verbrauch, Begrenzungen und den aktuellen Schaltzustand in der Betreiberkonsole.");

    const ga = d.googleAbgleich && typeof d.googleAbgleich === "object" ? d.googleAbgleich : null;
    let guthabenHinweis = "";
    if (ga) {
      if (ga.synchronisiert === false) {
        infoFelder.push({ label: "Google-Abgleich", wert: "nicht verfügbar / nicht erfasst" });
      } else {
        const centricStr = euroOderNichtVerfuegbar(ga.centricEuro);
        const googleStr = euroOderNichtVerfuegbar(ga.googleBestaetigtEuro);
        const diffEuro = euroOderNichtVerfuegbar(ga.differenzEuro, true);
        const diffPct = prozentOderNichtVerfuegbar(ga.differenzProzent);
        infoFelder.push({
          label: "Google-Abgleich",
          wert: `CENTRIC: ${centricStr} · Google: ${googleStr} · Differenz: ${diffEuro} (${diffPct})`,
        });
      }
      const gaZeit = zeitText(ga.letzteAktualisierungIso);
      if (gaZeit) infoFelder.push({ label: "Letzter Google-Abgleich", wert: gaZeit });
      const guthabenStatus = typeof ga.gcpGuthabenAnrechenbarkeit === "string"
        ? ga.gcpGuthabenAnrechenbarkeit.trim().toLowerCase()
        : "";
      if (guthabenStatus === "ungeprueft") {
        guthabenHinweis = "GCP-Guthaben nicht als gesichert eingerechnet.";
        infoFelder.push({ label: "GCP-Guthaben", wert: "ungeprüft" });
      } else if (KI_GUTHABEN_STATI.has(guthabenStatus)) {
        infoFelder.push({
          label: "GCP-Guthaben",
          wert: guthabenStatus === "bestaetigt" ? "bestätigt" : "nicht anrechenbar",
        });
      }
    }

    const schwellenText = formatiereSchwellenHinweis(d.schwellen);
    if (schwellenText) infoFelder.push({ label: "Aktive Schwellen", wert: schwellenText });

    const hinweisTeile = [
      guthabenHinweis,
      "Interne Betreiber-Warnung — keine Prompts, Antworten, API-Schlüssel, Roh-Mikroeuro, Kundennamen oder mandantId-Listen.",
    ].filter(Boolean);

    const dashboardUrl = kiDashboardLink(d, k);

    return erstelleBetriebsMail({
      vorlageId: "ki_kostenwarnung",
      typ: "betrieb",
      betreff: warnCode
        ? `CENTRIC KI-Kostenwarnung (${schwere}): ${warnCode}`
        : (schwelle ? `CENTRIC KI-Kostenwarnung (${schwelle})` : `CENTRIC KI-Kostenwarnung (${schwere})`),
      preheader: kurztext || "Eine konfigurierte KI-Kostenschwelle wurde erreicht.",
      anlass: "KI-Kostenüberwachung",
      ueberschrift: titel,
      absaetze,
      infoFelder,
      aktionLabel: "KI-Steuerung öffnen",
      aktionUrl: dashboardUrl ?? null,
      hinweis: hinweisTeile.join(" "),
      daten: d,
      konfig: k,
    });
  },

  technik_alarm: (daten = {}, konfig = emailKonfig()) => {
    const art = einzeiligSicher(daten.art, 80) || "Technikmeldung";
    const stufe = stufenLabel(daten.stufe);
    const betroffen = listeText(daten.betroffen ?? daten.komponenten);
    const zeit = zeitText(daten.zeitpunkt ?? daten.zeit);
    const klasseRoh = typeof daten.fehlerKlasse === "string" ? daten.fehlerKlasse.trim().toLowerCase() : "";
    const fehlerKlasse = Object.prototype.hasOwnProperty.call(FEHLERKLASSEN, klasseRoh)
      ? FEHLERKLASSEN[klasseRoh]
      : einzeiligSicher(daten.fehlerKlasse, 40);

    const infoFelder = [
      { label: "Art", wert: art },
      { label: "Stufe", wert: stufe },
    ];
    if (fehlerKlasse) infoFelder.push({ label: "Fehlerklasse", wert: fehlerKlasse });
    if (betroffen) infoFelder.push({ label: "Betroffen", wert: betroffen });
    if (zeit) infoFelder.push({ label: "Zeitpunkt", wert: zeit });
    infoFelder.push(...zahlenFelder(daten.zahlen));

    return erstelleBetriebsMail({
      vorlageId: "technik_alarm",
      typ: "betrieb",
      betreff: `CENTRIC Technik-Alarm (${stufe}): ${art}`,
      preheader: `Technik-Alarm der Stufe ${stufe} prüfen.`,
      anlass: "Technik-Alarm",
      ueberschrift: `Technik-Alarm: ${art}`,
      absaetze: [
        "Eine technische Überwachung hat eine Abweichung gemeldet. Bitte prüfen Sie den Zustand in der Betreiberkonsole.",
        "Stack-Traces, Konfigurationswerte und Zugangsdaten werden bewusst nicht per E-Mail übertragen.",
      ],
      infoFelder,
      aktionLabel: "Meldungen öffnen",
      hinweis: "Einzelheiten und Bestätigung finden Sie in der Betreiberkonsole unter „Meldungen“.",
      daten,
      konfig,
    });
  },
});

/**
 * Rendert eine einzelne Betriebs- oder Alarm-Vorlage per Kennung.
 * @param {string} vorlageId
 * @param {Record<string, unknown>} [daten]
 * @param {Record<string, unknown>} [konfig]
 */
export function rendereBetriebVorlage(vorlageId, daten = {}, konfig = emailKonfig(), env = process.env) {
  if (!Object.prototype.hasOwnProperty.call(BETRIEB_VORLAGEN, vorlageId)) {
    throw new RangeError("Unbekannte Betriebs-Vorlage.");
  }
  return BETRIEB_VORLAGEN[vorlageId](daten, konfig, env);
}
