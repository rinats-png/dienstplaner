/* ==========================================================================
   INTELLIGENCE-GATEWAY — LIMITS, CREDITS, HARTES API-BUDGET (WP-I15; Stufe 1 Credits)

   Alles im Prozessspeicher, einfädig (kein Await zwischen Prüfen und Buchen):
   Prüfen und Reservieren geschehen in einem Zug, sonst ließen sich Limits
   durch Gleichzeitigkeit umgehen. Dauerhaft werden die Zähler über die Senke
   (zaehlerspeicher.mjs: append-only Ereignisse plus Rollup); nach einem
   Neustart lädt `ladeStand` den Rollup.

   Währung: CREDITS (credits.mjs, Betreiberentscheidung 03.12.2026, I-2/I-3) — sie
   ersetzen die früheren Intelligence-Einheiten (IE), keine zweite Währung. Daneben
   das HARTE API-BUDGET je Betrieb und Monat in Mikroeuro (ganze Zahlen).

   Konfiguration (Aufrufer): `tarifFuer(betrieb) → "intelligence"|"plus"|"max"|null`
   (Pflicht), `gesamtTagesCredits`, `gesamtHartTagesCredits` (Plattform; hart ≥ Tag).
   Ohne diese Werte wirft der Konstruktor: ohne Kostendeckel gibt es kein Gateway.
   Die alten IE-Schlüssel (betriebKontingentIE, gesamtTagesIE, …) werden abgelehnt.

   INVARIANTEN
   B1  Kein Aufruf ohne erfolgreiche Reservierung; Reservierung vor dem Anbieteraufruf.
   B2  Eine Aktion zählt einmal: gebucht werden die Credits der höchsten erreichten Stufe
       (Anhebung mit `anheben`, nie Summe der Stufen).
   B3  Sicherheitslimits (Rate je Person, gleiche Anfrage, parallele Vorgänge je Betrieb,
       Größe) gelten für JEDE Klasse, auch A.
   B4  STRENG (Koordination 03.12., C1 in credits.mjs): Monatskontingent, Tagesanteil,
       Stundengrenze, hartes Budget und Plattform-Tagesbudget sperren JEDE Klasse —
       keine Überschreitung, keine Reserve, keine Ausnahme für Klasse A. Nur eine
       Reservierung mit 0 Credits und 0 Kosten (lokale Funktion) ist davon frei.
   B5  Zähler je Person liegen nur im Speicher, ohne Klarnamen (Schlüssel = Hash),
       und werden nicht ausgegeben (kein Personenreport).
   B6  Zeitfehler (NaN, rückwärtslaufende Uhr) sperren (fail closed).
   B7  Ab dem ersten tatsächlichen Anbieteraufruf gilt die Aktion als verbraucht (auch bei
       Zeitüberschreitung/Fehler). Zurück gehen Credits und reservierte Kosten nur, wenn nie
       ein Aufruf stattfand.
   B8  Ein Adapter, der Frist/Abbruch überlebt, hält seinen Platz (laufend), bis er wirklich
       endet, höchstens haltenMaxMs.
   B9  Budget: reserviert wird der HÖCHSTWERT (konservative Preise), abgerechnet der
       tatsächliche Wert; ist er unbekannt, bleibt der Höchstwert gebucht.
   B10 Optional `betriebJeStundeCredits`: Obergrenze je Betrieb und gleitender Stunde
       (nicht persistent; Zeit unlesbar → gesperrt).
   B11 Monat = Kalendermonat in Europe/Berlin; am Monatsanfang beginnt der Betrieb bei 0, ohne Übertrag.
   B12 Warnungen 70/90/100 % (der höhere Anteil aus Credits und Budget) je Betrieb und
       Monat genau einmal (`warnungen`).
   ========================================================================== */

import { createHash } from "node:crypto";
import { GatewayFehler } from "./codes.mjs";
import { TARIFE, tarifGueltig, warnstufe, vorabanzeige, WARNSTUFEN, BESTAETIGUNG_AB_CREDITS } from "./credits.mjs";

const BERLIN_TAG_FORMAT = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Kalendertag JJJJ-MM-TT in Europe/Berlin (autark ohne Import aus server/lib/*). */
function berlinTag(zeitMs) {
  const teile = BERLIN_TAG_FORMAT.formatToParts(new Date(zeitMs));
  const j = teile.find((t) => t.type === "year")?.value;
  const m = teile.find((t) => t.type === "month")?.value;
  const d = teile.find((t) => t.type === "day")?.value;
  return `${j}-${m}-${d}`;
}

/** Eingabegrenzen je Vorgang in Token (Spez. 7.2): Sicherheitsgrenze der Eingabe, kein Preis mehr. */
export const EINGABE_GRENZEN = Object.freeze({ klein: 20000, mittel: 60000, gross: 150000 });

const TAGESLIMIT_ANTEIL_DEFAULT = 0.25;
const LIMIT_LEICHT = Object.freeze({ maxEingabeTokens: EINGABE_GRENZEN.klein, maxAusgabeTokens: 2000 });
const LIMIT_MITTEL = Object.freeze({ maxEingabeTokens: EINGABE_GRENZEN.mittel, maxAusgabeTokens: 4000 });
const LIMIT_GROSS = Object.freeze({ maxEingabeTokens: EINGABE_GRENZEN.gross, maxAusgabeTokens: 8000 });

/**
 * Funktionsspezifische Eingabe- und Ausgabe-Tokenobergrenzen (B-10, fail closed).
 * `maxEingabeTokens` nutzt bewusst die konservative Byte+8000-Obergrenze aus `EINGABE_GRENZEN`
 * (`klein`/`mittel`/`gross`, Spez. 7.2) ohne blindes Anheben.
 * `F7B` ist hier dokumentiert für die separate Dokument-/Upload-Strecke (WP-I27) reserviert
 * und bleibt bewusst außerhalb von `FUNKTIONEN`, `FUNKTIONEN_IDS` und `STARTSTUFE`.
 */
export const FUNKTIONS_TOKEN_LIMITS = Object.freeze({
  F1: LIMIT_GROSS,
  F2: LIMIT_GROSS,
  F3: LIMIT_MITTEL,
  F4: LIMIT_LEICHT,
  F5: LIMIT_LEICHT,
  F6: LIMIT_LEICHT,
  F7A: LIMIT_MITTEL,
  F7B: LIMIT_MITTEL,
  F8: LIMIT_MITTEL,
  F9: LIMIT_LEICHT,
  F10: LIMIT_MITTEL,
  F11: LIMIT_LEICHT,
  F12: LIMIT_LEICHT,
  F13: LIMIT_GROSS,
  F14: LIMIT_MITTEL,
  F15: LIMIT_LEICHT,
  F16: LIMIT_LEICHT,
  F17: LIMIT_LEICHT,
  /* W11-05 Live-Messung auf gemini-4-neon (thinkingLevel: "low"): 1367 Thinking + 195 Output = 1562/2000 (78,1 %);
     Stufe 2 (wie F3 mittel / F13 groß mit Deckel 4000) braucht 4000 Output-Tokens (Worst-Case global 0,24 € / EU 0,264 € ≤ 0,50 € Fenster). */
  F18: LIMIT_MITTEL,
});

/**
 * Funktionsspezifisches Tokenlimit — oder null für unbekannte / Nicht-String- / Prototyp-Schlüssel (fail closed).
 * @param {unknown} funktion
 * @returns {Readonly<{ maxEingabeTokens: number, maxAusgabeTokens: number }> | null}
 */
export function funktionsTokenLimit(funktion) {
  if (typeof funktion !== "string" || !Object.hasOwn(FUNKTIONS_TOKEN_LIMITS, funktion)) return null;
  return FUNKTIONS_TOKEN_LIMITS[funktion];
}

/** Expliziter Assist-Tageslimit-Floor (150 Credits bei 500 Cr/Monat; ändert TARIFE_2027 und Default 0 nicht). */
export const ASSIST_TAGESLIMIT_MIN_CREDITS = 150;

const STUNDE = 3600_000;
const TAG = 24 * STUNDE;
const ZEHN_MIN = 10 * 60_000;
const MAX_SCHLUESSEL = 5000;
const MAX_PERSONEN = 30000;
const MAX_GLEICH = 30000;
/** Begrenzte Zählerkapazitäten im Prozessspeicher (Betriebe bleiben strikt bei 5.000; Personen & Gleichzeitigkeit auf 30.000 für Großbetriebe >= 7.390 MA / 131.083 Dienste). */
export const LIMITS_SPEICHER_GRENZEN = Object.freeze({
  betriebe: MAX_SCHLUESSEL,
  personen: MAX_PERSONEN,
  gleich: MAX_GLEICH,
});
/** Obergrenzen je Buchung (Plausibilität; größere Werte sind Programmfehler). */
/** Standard und zulässiger Optionsbereich (`1..6`) für parallele KI-Vorgänge je Betrieb in `gemini-server.mjs`. */
export const PARALLEL_JE_BETRIEB_STANDARD = 2;
export const PARALLEL_JE_BETRIEB_OPTION_BEREICH = Object.freeze({ min: 1, max: 6 });

/**
 * Validiert die optionale Parallelitätsgrenze je Betrieb für produktive Server-Factories (`1..6`, Default `2`).
 * @param {unknown} wert
 * @returns {number}
 */
export function parallelJeBetriebAufloesen(wert) {
  if (wert === undefined) return PARALLEL_JE_BETRIEB_STANDARD;
  if (typeof wert !== "number" || !Number.isSafeInteger(wert)
    || wert < PARALLEL_JE_BETRIEB_OPTION_BEREICH.min || wert > PARALLEL_JE_BETRIEB_OPTION_BEREICH.max) {
    throw new GatewayFehler("KI_KONTINGENT", "Ungültige Parallelitätsgrenze (erlaubt: 1..6).");
  }
  return wert;
}

const MAX_CREDITS = 1000;
const MAX_KOSTEN = 100 * 1_000_000;

const pos = (n) => typeof n === "number" && Number.isFinite(n) && n > 0;
const ganz = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
const h = (...teile) => createHash("sha256").update(teile.join("\u0001")).digest("hex").slice(0, 16);

/** Schlüssel eines Betriebs im Zähler (Hash, nie Klartext). */
export const betriebSchluessel = (betrieb) => h("b", betrieb);

/** Größenklasse aus geschätzten Eingabetoken; null = über der Grenze (nie kürzen, E-8). */
/** L-30b: fester Zuschlag in Token für das, was der Adapter außer dem Faktenpaket sendet (Systemtext, Antwortschema,
    Fremdtext-Kapsel, Rahmenfelder). Der Live-Adapter (Stufe 3) muss sich daran halten und zusätzlich hart per Tokenzählung begrenzen. */
export const EINGABE_ZUSCHLAG_TOKEN = 8000;
/** L-30b: echte Obergrenze der Eingabetoken: UTF-8-Bytes der serialisierten Eingabe + Zuschlag (ein Token umfasst
    mindestens ein Byte). Nicht serialisierbar → Infinity (fail closed). */
export function eingabeTokenObergrenze(wert) {
  let json;
  try { json = JSON.stringify(wert); } catch { return Infinity; }
  if (typeof json !== "string") return Infinity;
  return Buffer.byteLength(json, "utf8") + EINGABE_ZUSCHLAG_TOKEN;
}

export function groesseAusTokens(tokens) {
  if (!Number.isFinite(tokens) || tokens < 0) return null;
  if (tokens <= EINGABE_GRENZEN.klein) return "klein";
  if (tokens <= EINGABE_GRENZEN.mittel) return "mittel";
  if (tokens <= EINGABE_GRENZEN.gross) return "gross";
  return null;
}

/**
 * Tageslimit in Credits mit optionaler Mindestgrenze, gedeckelt auf das Monatskontingent (fail closed).
 * @param {number} creditsMonat
 * @param {number} [anteil]
 * @param {number} [mindestCredits]
 * @returns {number}
 */
export function tageslimitCredits(creditsMonat, anteil = TAGESLIMIT_ANTEIL_DEFAULT, mindestCredits = 0) {
  if (!Number.isSafeInteger(creditsMonat) || creditsMonat < 0)
    throw new GatewayFehler("KI_LIMIT", "Ungültiges Monatskontingent.");
  if (!pos(anteil) || anteil > 1)
    throw new GatewayFehler("KI_LIMIT", "Ungültiger Tageslimit-Anteil.");
  if (!Number.isSafeInteger(mindestCredits) || mindestCredits < 0)
    throw new GatewayFehler("KI_LIMIT", "Ungültiges Tageslimit-Minimum.");
  return Math.min(creditsMonat, Math.max(Math.floor(creditsMonat * anteil), mindestCredits)) || 0;
}

const PRAXISTEST_DEFAULT_TAG_MIKRO = 20_000_000;
const PRAXISTEST_DEFAULT_MONAT_MIKRO = 40_000_000;
const PRAXISTEST_MAX_DACH_MIKRO = 70_000_000;
const ALTE_SCHLUESSEL = ["betriebKontingentIE", "gesamtTagesIE", "gesamtHartTagesIE", "betriebJeStundeIE"];

export class Limits {
  /**
   * @param {{
   *   jetzt?: () => number,
   *   tarifFuer: (betrieb: string) => string|null,
   *   grenzenFuer?: (betrieb: string, monat: string) => { credits: number, budgetMikroEuro: number }|null,
   *   gesamtTagesCredits: number,
   *   gesamtHartTagesCredits: number,
   *   gesamtHartTagesKostenMikroEuro?: number,
   *   gesamtHartMonatsKostenMikroEuro?: number,
   *   personJeStunde?: Record<string, number>,
   *   personJeTag?: Record<string, number>,
   *   klasseAJeStunde?: number,
   *   tageslimitAnteil?: number,
   *   tageslimitMinCredits?: number,
   *   parallelJeBetrieb?: number,
   *   gleicheAnfrageJe10Min?: number,
   *   haltenMaxMs?: number,
   *   betriebJeStundeCredits?: number,
   *   warnstufen?: readonly number[],
   *   praxistestSteuerung?: {
   *     istTestMandant: (betrieb: string, jetztMs: number) => boolean,
   *     pruefeUndGrenzen: (betrieb: string, kostenMikro: number, jetztMs: number) => {
   *       ok: boolean,
   *       grund?: string,
   *       tagesKostenMikro?: number,
   *       monatsKostenMikro?: number,
   *       warnstufen?: number[],
   *     },
   *   } | null,
   *   pilotBudgetSteuerung?: {
   *     istPilot?: (info: { raum: string, mandantId: string, jetzt: number }) => boolean | Promise<boolean>,
   *     reservieren: (info: { raum: string, mandantId: string, funktion: string, credits: number, kostenMaxMikroEuro: number, jetzt: number }) => any,
   *     abrechnen: (info: { raum: string, mandantId: string, reservierungId: string, funktion: string, tatsaechlichCredits?: number, tatsaechlichMikroEuro?: number, status: "ok"|"fehler"|"vor_transport", jetzt: number }) => any,
   *     warnungHaken?: (warnungenNeu: any[]) => void | Promise<void>,
   *   } | null,
   *   senke?: (e: { t: number, b: string, tag: string, monat: string, cr: number, k: number, n?: number }) => Promise<void>|void,
   * }} k
   */
  constructor(k) {
    if (!k || ALTE_SCHLUESSEL.some((s) => Object.prototype.hasOwnProperty.call(k, s)))
      throw new GatewayFehler("KI_KONTINGENT", "Limits mit alter IE-Konfiguration (Credits gelten).");
    if (typeof k.tarifFuer !== "function" || !pos(k.gesamtTagesCredits) || !pos(k.gesamtHartTagesCredits)
      || k.gesamtHartTagesCredits < k.gesamtTagesCredits)
      throw new GatewayFehler("KI_KONTINGENT", "Limits ohne gültigen Kostendeckel.");
    if (k.betriebJeStundeCredits !== undefined && !pos(k.betriebJeStundeCredits))
      throw new GatewayFehler("KI_KONTINGENT", "Ungültige Stundenobergrenze je Betrieb.");
    if (k.gesamtHartTagesKostenMikroEuro !== undefined
      && (!Number.isSafeInteger(k.gesamtHartTagesKostenMikroEuro) || k.gesamtHartTagesKostenMikroEuro <= 0 || k.gesamtHartTagesKostenMikroEuro > 1e13))
      throw new GatewayFehler("KI_KONTINGENT", "Ungültiges internes Tages-Kostendach.");
    if (k.gesamtHartMonatsKostenMikroEuro !== undefined
      && (!Number.isSafeInteger(k.gesamtHartMonatsKostenMikroEuro) || k.gesamtHartMonatsKostenMikroEuro <= 0 || k.gesamtHartMonatsKostenMikroEuro > 1e14))
      throw new GatewayFehler("KI_KONTINGENT", "Ungültiges internes Monats-Kostendach.");
    /* Fail-open-Schutz: NaN, <= 0 oder > 1 würden Tages-, Parallelitäts- und Wiederholungsgrenzen still umgehen. */
    if (k.tageslimitAnteil !== undefined && (!pos(k.tageslimitAnteil) || k.tageslimitAnteil > 1))
      throw new GatewayFehler("KI_KONTINGENT", "Ungültiger Tageslimit-Anteil.");
    if (k.tageslimitMinCredits !== undefined && (!Number.isSafeInteger(k.tageslimitMinCredits) || k.tageslimitMinCredits < 0))
      throw new GatewayFehler("KI_LIMIT", "Ungültiges Tageslimit-Minimum.");
    if (k.parallelJeBetrieb !== undefined && (!Number.isSafeInteger(k.parallelJeBetrieb) || k.parallelJeBetrieb < 1 || k.parallelJeBetrieb > 1_000_000))
      throw new GatewayFehler("KI_KONTINGENT", "Ungültige Parallelitätsgrenze.");
    if (k.gleicheAnfrageJe10Min !== undefined && (!Number.isSafeInteger(k.gleicheAnfrageJe10Min) || k.gleicheAnfrageJe10Min < 1 || k.gleicheAnfrageJe10Min > 1_000_000))
      throw new GatewayFehler("KI_KONTINGENT", "Ungültige Wiederholungsgrenze.");
    if (k.haltenMaxMs !== undefined && (!Number.isSafeInteger(k.haltenMaxMs) || k.haltenMaxMs < 1 || k.haltenMaxMs > 3_600_000))
      throw new GatewayFehler("KI_KONTINGENT", "Ungültige Haltefrist.");
    if (k.klasseAJeStunde !== undefined && (!Number.isSafeInteger(k.klasseAJeStunde) || k.klasseAJeStunde < 1 || k.klasseAJeStunde > 1_000_000))
      throw new GatewayFehler("KI_KONTINGENT", "Ungültige Klasse-A-Stundengrenze.");
    if (k.praxistestSteuerung !== undefined && k.praxistestSteuerung !== null) {
      const pt = k.praxistestSteuerung;
      if (typeof pt !== "object" || Array.isArray(pt)
        || typeof pt.istTestMandant !== "function"
        || typeof pt.pruefeUndGrenzen !== "function") {
        throw new GatewayFehler("KI_KONTINGENT", "Ungültige Praxistest-Steuerung.");
      }
    }
    if (k.pilotBudgetSteuerung !== undefined && k.pilotBudgetSteuerung !== null) {
      const pb = k.pilotBudgetSteuerung;
      if (typeof pb !== "object" || Array.isArray(pb)
        || typeof pb.reservieren !== "function"
        || typeof pb.abrechnen !== "function"
        || (pb.istPilot !== undefined && typeof pb.istPilot !== "function")
        || (pb.warnungHaken !== undefined && typeof pb.warnungHaken !== "function")) {
        throw new GatewayFehler("KI_KONTINGENT", "Ungültige Pilotbudget-Steuerung.");
      }
    }
    const normWarnstufen = Array.isArray(k.warnstufen)
      ? [...new Set(k.warnstufen.filter((x) => typeof x === "number" && Number.isFinite(x) && x > 0))].sort((a, b) => a - b)
      : [];
    this.k = {
      jetzt: k.jetzt || (() => Date.now()),
      tarifFuer: k.tarifFuer,
      grenzenFuer: typeof k.grenzenFuer === "function" ? k.grenzenFuer : null,
      gesamtTagesCredits: k.gesamtTagesCredits,
      gesamtHartTagesCredits: k.gesamtHartTagesCredits,
      gesamtHartTagesKostenMikroEuro: k.gesamtHartTagesKostenMikroEuro === undefined ? null : k.gesamtHartTagesKostenMikroEuro,
      gesamtHartMonatsKostenMikroEuro: k.gesamtHartMonatsKostenMikroEuro === undefined ? null : k.gesamtHartMonatsKostenMikroEuro,
      /* Startwerte Spez. 7.3. Nur Rollen mit Eintrag dürfen überhaupt. */
      personJeStunde: { leitung: 30, planer: 30, ...(k.personJeStunde || {}) },
      personJeTag: { leitung: 200, planer: 200, ...(k.personJeTag || {}) },
      klasseAJeStunde: k.klasseAJeStunde ?? 60,
      tageslimitAnteil: k.tageslimitAnteil ?? TAGESLIMIT_ANTEIL_DEFAULT,
      tageslimitMinCredits: k.tageslimitMinCredits ?? 0,
      parallelJeBetrieb: k.parallelJeBetrieb ?? PARALLEL_JE_BETRIEB_STANDARD,
      gleicheAnfrageJe10Min: k.gleicheAnfrageJe10Min ?? 5,
      haltenMaxMs: k.haltenMaxMs ?? 300_000,
      betriebJeStundeCredits: k.betriebJeStundeCredits,
      warnstufen: normWarnstufen.length ? normWarnstufen : WARNSTUFEN,
      praxistestSteuerung: k.praxistestSteuerung ?? null,
      pilotBudgetSteuerung: k.pilotBudgetSteuerung ?? null,
      senke: typeof k.senke === "function" ? k.senke : null,
    };
    this.person = new Map();
    this.gleich = new Map();
    this.betrieb = new Map();
    this.gesamt = { tag: "", monat: "", credits: 0, kostenTag: 0, kostenMonat: 0 };
    this.letzteZeit = 0;
    /** I-b: erst ladeStand mit einem lesbaren Stand setzt das. */
    this.geladen = false;
  }

  _zeit() {
    const t = this.k.jetzt();
    if (!Number.isFinite(t) || t < this.letzteZeit) throw new GatewayFehler("KI_LIMIT", "Zeitgeber unbrauchbar.");
    this.letzteZeit = t;
    return t;
  }

  /**
   * Grenzen des Betriebs im Monat: Credits und hartes Budget (Mikroeuro). Mit `grenzenFuer` (Betrieb, Monat → { credits,
   * budgetMikroEuro } | null) gelten die vertraglich gebuchten Grenzen einschließlich ausdrücklich gebuchter Zusatzpakete
   * (server/lib/intelligence-buchung.mjs); unlesbar oder ungültig → null (kein Tarif, fail closed). Ohne `grenzenFuer`
   * die Grenzen des Tarifs `tarifFuer`; unbekannt → null.
   */
  _tarif(betrieb, monat) {
    if (typeof this.k.grenzenFuer === "function") {
      let effMonat = monat;
      if (!effMonat) {
        const t = this.k.jetzt();
        if (!Number.isFinite(t)) return null;
        effMonat = berlinTag(t).slice(0, 7);
      }
      let g = null;
      try { g = this.k.grenzenFuer(betrieb, effMonat); } catch { g = null; }
      return g && Number.isSafeInteger(g.credits) && g.credits > 0 && Number.isSafeInteger(g.budgetMikroEuro) && g.budgetMikroEuro > 0
        ? { credits: g.credits, budgetMikroEuro: g.budgetMikroEuro } : null;
    }
    let t = null;
    try { t = tarifGueltig(this.k.tarifFuer(betrieb)); } catch { t = null; }
    return t ? TARIFE[t] : null;
  }

  static _neu(monat, tag) {
    return { monat, tag, creditsMonat: 0, creditsTag: 0, kostenMonat: 0, laufend: 0, stunde: [], gewarnt: 0, gewarntMonat: monat };
  }

  _betriebsStand(key, t) {
    const tag = berlinTag(t);
    const monat = tag.slice(0, 7);
    let s = this.betrieb.get(key);
    /* B6 auch über den Neustart: liegt die Uhr vor dem geladenen Stand, wird gesperrt statt zurückgesetzt. */
    if ((s && (monat < s.monat || tag < s.tag)) || tag < this.gesamt.tag || monat < this.gesamt.monat) throw new GatewayFehler("KI_LIMIT", "Zeitgeber unbrauchbar.");
    if (!s) {
      if (this.betrieb.size >= MAX_SCHLUESSEL) throw new GatewayFehler("KI_LIMIT", "Zu viele Betriebe im Zähler.");
      s = Limits._neu(monat, tag);
      this.betrieb.set(key, s);
    }
    /* B11: neuer Monat → 0, kein Übertrag. */
    if (s.monat !== monat) { s.monat = monat; s.creditsMonat = 0; s.kostenMonat = 0; }
    if (s.tag !== tag) { s.tag = tag; s.creditsTag = 0; }
    if (this.gesamt.monat !== monat) { this.gesamt.monat = monat; this.gesamt.kostenMonat = 0; }
    if (this.gesamt.tag !== tag) { this.gesamt.tag = tag; this.gesamt.credits = 0; this.gesamt.kostenTag = 0; }
    return s;
  }

  static _zaehle(liste, ab) {
    while (liste.length && liste[0] <= ab) liste.shift();
    return liste.length;
  }

  /**
   * Prüft ALLE Limits und bucht erst, wenn alle bestehen. Gibt einen Beleg zurück,
   * der mit `abschliessen` genau einmal einzulösen ist.
   * @param {{ betrieb: string, person: string, rolle: string, klasse: string, tokens: number, fingerprint: string,
   *   credits: number, kostenMaxMikroEuro?: number, pilotModus?: boolean }} a
   * @returns {{ ok: true, beleg: any } | { ok: false, code: string, grund: string }}
   */
  reservieren(a) {
    const nein = (code, grund) => ({ ok: false, code, grund });
    if (!a || typeof a !== "object" || !ganz(a.credits, MAX_CREDITS)) return nein("KI_LIMIT", "credits_ungueltig");
    const kosten = a.kostenMaxMikroEuro === undefined ? 0 : a.kostenMaxMikroEuro;
    if (!ganz(kosten, MAX_KOSTEN)) return nein("KI_LIMIT", "kosten_ungueltig");
    const pilotModus = a.pilotModus === true;
    let t;
    try { t = this._zeit(); } catch { return nein("KI_LIMIT", "zeit"); }
    if (!groesseAusTokens(a.tokens ?? 0)) return nein("KI_GROESSE", "eingabe_zu_gross");
    const klasseA = a.klasse === "A";

    const proStunde = this.k.personJeStunde[a.rolle];
    const proTag = this.k.personJeTag[a.rolle];
    if (!pos(proStunde) || !pos(proTag)) return nein("KI_LIMIT", "rolle_ohne_limit");

    const bKey = betriebSchluessel(a.betrieb);
    let bs;
    try { bs = this._betriebsStand(bKey, t); } catch (e) { return nein(e.code || "KI_LIMIT", "zaehler"); }
    const pKey = h("p", a.betrieb, a.person);
    const pz = this.person.get(pKey) || { zeiten: [] };
    const gKey = h("g", a.betrieb, a.person, a.fingerprint);
    const gz = this.gleich.get(gKey) || [];

    /* Sicherheitslimits — für jede Klasse (B3), auch im BE-24-Pilotmodus. */
    if (bs.laufend >= this.k.parallelJeBetrieb) return nein("KI_LIMIT", "parallel");
    Limits._zaehle(pz.zeiten, t - TAG);
    const stunde = pz.zeiten.filter((z) => z > t - STUNDE).length;
    const grenzeStunde = klasseA ? Math.max(proStunde, this.k.klasseAJeStunde) : proStunde;
    if (stunde >= grenzeStunde) return nein("KI_LIMIT", "person_stunde");
    if (!klasseA && pz.zeiten.length >= proTag) return nein("KI_LIMIT", "person_tag");
    if (Limits._zaehle(gz, t - ZEHN_MIN) >= this.k.gleicheAnfrageJe10Min) return nein("KI_LIMIT", "gleiche_anfrage");

    /* Geschäftslimits — streng, für jede Klasse (B4); im BE-24-Pilotmodus delegiert an pilotBudgetSteuerung (BUG-1). */
    const tarif = pilotModus ? null : this._tarif(a.betrieb, bs.monat);
    const g = this._geschaeft(bs, tarif, a.credits, kosten, t, false, a.betrieb, pilotModus);
    if (!g.ok) return nein(g.code, g.grund);

    if (!this.person.has(pKey) && this.person.size >= MAX_PERSONEN) this._aufraeumen(t);
    if (!this.person.has(pKey) && this.person.size >= MAX_PERSONEN) return nein("KI_LIMIT", "zu_viele_personen");
    if (!this.gleich.has(gKey) && this.gleich.size >= MAX_GLEICH) this._aufraeumen(t);
    if (!this.gleich.has(gKey) && this.gleich.size >= MAX_GLEICH) return nein("KI_LIMIT", "zu_viele_anfragen");

    pz.zeiten.push(t); this.person.set(pKey, pz);
    gz.push(t); this.gleich.set(gKey, gz);
    bs.laufend++;
    this._addieren(bs, a.credits, kosten);
    const std = { t, credits: a.credits };
    if (this.k.betriebJeStundeCredits !== undefined && a.credits > 0) {
      bs.stunde.push(std);
    }
    const beleg = { std, bKey, betrieb: a.betrieb, credits: a.credits, kostenMax: kosten, offen: true, tag: bs.tag, monat: bs.monat, pilotModus, dauer: [] };
    this._ereignis(beleg, a.credits, kosten);
    return { ok: true, beleg };
  }

  _addieren(bs, credits, kosten) {
    bs.creditsMonat += credits; bs.creditsTag += credits; bs.kostenMonat += kosten; this.gesamt.credits += credits; this.gesamt.kostenTag += kosten; this.gesamt.kostenMonat += kosten;
  }

  /** Geschäftslimits für zusätzliche Credits und Kosten (B4, streng). 0/0 ist eine lokale Funktion und frei. */
  _geschaeft(bs, tarif, credits, kosten, t, istAnhebung = false, betrieb = null, pilotModus = false) {
    const nein = (code, grund) => ({ ok: false, code, grund });
    if (credits === 0 && kosten === 0) return { ok: true };
    // BUG-1: Im aktiven BE-24-Pilotmodus werden Credit- und EUR-Kappen ausschließlich
    // durch `pilotBudgetSteuerung` durchgesetzt (kein `kein_tarif`).
    if (pilotModus) return { ok: true };
    if (!tarif) return nein("KI_KONTINGENT", "kein_tarif");
    let effTagesKostenDach = this.k.gesamtHartTagesKostenMikroEuro;
    let effMonatsKostenDach = this.k.gesamtHartMonatsKostenMikroEuro;
    if (this.k.praxistestSteuerung !== null && betrieb !== null) {
      let istTest = false;
      try {
        istTest = this.k.praxistestSteuerung.istTestMandant(betrieb, t) === true;
      } catch {
        return nein("KI_KONTINGENT", "praxistest_fehler");
      }
      if (istTest) {
        let pr;
        try {
          pr = this.k.praxistestSteuerung.pruefeUndGrenzen(betrieb, kosten, t);
        } catch {
          return nein("KI_KONTINGENT", "praxistest_fehler");
        }
        if (!pr || typeof pr !== "object" || pr.ok !== true) {
          const grund = pr && typeof pr.grund === "string" && pr.grund ? pr.grund : "praxistest_hard_stop";
          return nein("KI_KONTINGENT", grund);
        }
        const tagDach = pr.tagesKostenMikro === undefined ? PRAXISTEST_DEFAULT_TAG_MIKRO : pr.tagesKostenMikro;
        const monatDach = pr.monatsKostenMikro === undefined ? PRAXISTEST_DEFAULT_MONAT_MIKRO : pr.monatsKostenMikro;
        if (!Number.isSafeInteger(tagDach) || tagDach <= 0 || tagDach > PRAXISTEST_MAX_DACH_MIKRO
          || !Number.isSafeInteger(monatDach) || monatDach <= 0 || monatDach > PRAXISTEST_MAX_DACH_MIKRO) {
          return nein("KI_KONTINGENT", "praxistest_grenze_ungueltig");
        }
        /* Hinweis: Testverbrauch bleibt bewusst in `this.gesamt.kostenTag`/`kostenMonat` enthalten
           (fail-closed & kostenkonservativ: nach Ende/Ablauf des Praxistests greifen die regulären
           Plattformgrenzen sofort gegen den real angefallenen Gesamtverbrauch ohne Schlupfloch). */
        effTagesKostenDach = tagDach;
        effMonatsKostenDach = monatDach;
      }
    }
    const gesamtNach = this.gesamt.credits + credits;
    if (gesamtNach > this.k.gesamtHartTagesCredits || (!istAnhebung && this.gesamt.credits >= this.k.gesamtHartTagesCredits))
      return nein("KI_KONTINGENT", "gesamt_hart");
    if (effTagesKostenDach !== null
      && (this.gesamt.kostenTag + kosten > effTagesKostenDach
        || (!istAnhebung && this.gesamt.kostenTag >= effTagesKostenDach))) {
      return nein("KI_KONTINGENT", "gesamt_hart_kosten");
    }
    if (effMonatsKostenDach !== null
      && (this.gesamt.kostenMonat + kosten > effMonatsKostenDach
        || (!istAnhebung && this.gesamt.kostenMonat >= effMonatsKostenDach))) {
      return nein("KI_KONTINGENT", "gesamt_hart_monat");
    }
    if (bs.creditsMonat + credits > tarif.credits || (!istAnhebung && bs.creditsMonat >= tarif.credits))
      return nein("KI_KONTINGENT", "credits");
    if (bs.kostenMonat + kosten > tarif.budgetMikroEuro || (!istAnhebung && bs.kostenMonat >= tarif.budgetMikroEuro))
      return nein("KI_KONTINGENT", "budget");
    let tagesGrenze;
    if (this.k.tageslimitMinCredits > 0) {
      try {
        tagesGrenze = tageslimitCredits(tarif.credits, this.k.tageslimitAnteil, this.k.tageslimitMinCredits);
      } catch {
        return nein("KI_LIMIT", "tageslimit");
      }
    } else {
      tagesGrenze = Math.floor(tarif.credits * this.k.tageslimitAnteil);
    }
    if (bs.creditsTag + credits > tagesGrenze || (!istAnhebung && bs.creditsTag >= tagesGrenze))
      return nein("KI_KONTINGENT", "betrieb_tag");
    if (this.k.betriebJeStundeCredits !== undefined) {
      if (!Number.isFinite(t)) return nein("KI_LIMIT", "zeit");
      bs.stunde = bs.stunde.filter((e) => e.t > t - STUNDE && e.credits > 0);
      const imFenster = bs.stunde.reduce((summe, e) => summe + e.credits, 0);
      if (imFenster + credits > this.k.betriebJeStundeCredits) return nein("KI_KONTINGENT", "betrieb_stunde");
    }
    if (gesamtNach > this.k.gesamtTagesCredits || (!istAnhebung && this.gesamt.credits >= this.k.gesamtTagesCredits))
      return nein("KI_KONTINGENT", "gesamt_tag");
    return { ok: true };
  }

  /** Die Eingabegröße steht erst nach dem Faktenpaket fest: nur noch die Sicherheitsgrenze (kein Preis mehr). */
  erweitern(beleg, tokens) {
    if (!beleg || beleg.offen !== true) return { ok: false, code: "KI_LIMIT", grund: "beleg" };
    if (!groesseAusTokens(tokens)) return { ok: false, code: "KI_GROESSE", grund: "eingabe_zu_gross" };
    return { ok: true };
  }

  /**
   * Eskalation (B2): den Beleg auf die Credits bzw. den Kostenhöchstwert einer höheren Stufe anheben — streng geprüft,
   * nie verringert.
   * @param {any} beleg @param {{ credits: number, kostenMaxMikroEuro?: number }} ziel
   * @returns {{ ok: true } | { ok: false, code: string, grund: string }}
   */
  anheben(beleg, ziel) {
    if (!beleg || beleg.offen !== true) return { ok: false, code: "KI_LIMIT", grund: "beleg" };
    const zc = ziel && ziel.credits;
    const zk = ziel && ziel.kostenMaxMikroEuro !== undefined ? ziel.kostenMaxMikroEuro : beleg.kostenMax;
    if (!ganz(zc, MAX_CREDITS) || !ganz(zk, MAX_KOSTEN)) return { ok: false, code: "KI_LIMIT", grund: "credits_ungueltig" };
    const dc = Math.max(0, zc - beleg.credits);
    const dk = Math.max(0, zk - beleg.kostenMax);
    if (!dc && !dk) return { ok: true };
    let t;
    try { t = this._zeit(); } catch { return { ok: false, code: "KI_LIMIT", grund: "zeit" }; }
    const bs = this.betrieb.get(beleg.bKey);
    if (!bs || bs.monat !== beleg.monat || bs.tag !== beleg.tag || this.gesamt.monat !== beleg.monat || this.gesamt.tag !== beleg.tag) {
      return { ok: false, code: "KI_LIMIT", grund: "zaehler" };
    }
    const g = this._geschaeft(
      bs,
      beleg.pilotModus === true ? null : this._tarif(beleg.betrieb, beleg.monat),
      dc,
      dk,
      t,
      true,
      beleg.betrieb,
      beleg.pilotModus === true,
    );
    if (!g.ok) return g;
    this._addieren(bs, dc, dk);
    beleg.credits += dc; beleg.kostenMax += dk;
    if (this.k.betriebJeStundeCredits !== undefined && dc > 0) {
      if (beleg.std && bs.stunde.includes(beleg.std)) {
        beleg.std.credits = beleg.credits;
      } else {
        beleg.std = { t, credits: dc };
        bs.stunde.push(beleg.std);
      }
    } else if (beleg.std) {
      beleg.std.credits = beleg.credits;
    }
    this._ereignis(beleg, dc, dk);
    return { ok: true };
  }

  _aufraeumen(t) {
    for (const [k, v] of this.person) if (!v.zeiten.some((z) => z > t - TAG)) this.person.delete(k);
    for (const [k, v] of this.gleich) if (!v.some((z) => z > t - ZEHN_MIN)) this.gleich.delete(k);
  }

  /**
   * Vorgang beendet. `verbraucht=false`: kein Anbieteraufruf → Credits und Kostenreservierung zurück (B7).
   * `kostenMikroEuro`: tatsächliche Kosten (B9); fehlt der Wert, bleibt der reservierte Höchstwert gebucht.
   * `gedeckt` (L-29): Credits und Höchstwert, die durch tatsächliche Aufrufe gedeckt sind; was darüber hinaus angehoben,
   * aber nie gerufen wurde, wird zurückgebucht (Gegenereignis). Fehlt die Angabe, bleibt alles gebucht (fail closed).
   */
  abschliessen(beleg, { verbraucht, spaeter, kostenMikroEuro, gedeckt, nurCreditsZurueck = 0 } = /** @type {any} */ ({})) {
    if (!beleg || beleg.offen !== true) return;
    beleg.offen = false;
    const s = this.betrieb.get(beleg.bKey);
    if (!s) return;
    const freigeben = () => { s.laufend = Math.max(0, s.laufend - 1); };
    if (spaeter && typeof spaeter.then === "function") {
      let frei = false;
      const einmalFrei = () => { if (!frei) { frei = true; freigeben(); } };
      spaeter.then(einmalFrei, einmalFrei);
      const t = setTimeout(einmalFrei, this.k.haltenMaxMs);
      if (t.unref) t.unref();
    } else freigeben();
    const gleicherMonat = s.monat === beleg.monat;
    if (!verbraucht) {
      if (beleg.std) beleg.std.credits = 0;
      if (gleicherMonat) {
        s.creditsMonat = Math.max(0, s.creditsMonat - beleg.credits);
        s.kostenMonat = Math.max(0, s.kostenMonat - beleg.kostenMax);
      }
      if (this.gesamt.monat === beleg.monat) {
        this.gesamt.kostenMonat = Math.max(0, this.gesamt.kostenMonat - beleg.kostenMax);
      }
      if (s.tag === beleg.tag) {
        s.creditsTag = Math.max(0, s.creditsTag - beleg.credits);
        if (this.gesamt.tag === beleg.tag) {
          this.gesamt.credits = Math.max(0, this.gesamt.credits - beleg.credits);
          this.gesamt.kostenTag = Math.max(0, this.gesamt.kostenTag - beleg.kostenMax);
        }
      }
      this._ereignis(beleg, -beleg.credits, -beleg.kostenMax);
      return;
    }
    /* Reihenfolge §-4-Fix: ZUERST gedeckt-Abgleich (nicht aufgerufene Stufenanhebung zurückbuchen),
       DANACH nurCreditsZurueck (nur Kundencredits erstatten; interne Kosten & Tages-Kostendach bleiben gebucht!). */
    if (gedeckt && ganz(gedeckt.credits, MAX_CREDITS) && ganz(gedeckt.kostenMax, MAX_KOSTEN)) {
      const dc = Math.max(0, beleg.credits - gedeckt.credits);
      const dk = Math.max(0, beleg.kostenMax - gedeckt.kostenMax);
      if (dc || dk) {
        if (gleicherMonat) { s.creditsMonat = Math.max(0, s.creditsMonat - dc); s.kostenMonat = Math.max(0, s.kostenMonat - dk); }
        if (this.gesamt.monat === beleg.monat) {
          this.gesamt.kostenMonat = Math.max(0, this.gesamt.kostenMonat - dk);
        }
        if (s.tag === beleg.tag) {
          s.creditsTag = Math.max(0, s.creditsTag - dc);
          if (this.gesamt.tag === beleg.tag) {
            this.gesamt.credits = Math.max(0, this.gesamt.credits - dc);
            this.gesamt.kostenTag = Math.max(0, this.gesamt.kostenTag - dk);
          }
        }
        beleg.credits -= dc; beleg.kostenMax -= dk;
        if (beleg.std) beleg.std.credits = beleg.credits;
        this._ereignis(beleg, -dc, -dk);
      }
    }
    if (Number.isInteger(nurCreditsZurueck) && nurCreditsZurueck > 0) {
      const crErstatt = Math.min(beleg.credits, nurCreditsZurueck);
      if (crErstatt > 0) {
        if (gleicherMonat) s.creditsMonat = Math.max(0, s.creditsMonat - crErstatt);
        if (s.tag === beleg.tag) {
          s.creditsTag = Math.max(0, s.creditsTag - crErstatt);
          if (this.gesamt.tag === beleg.tag) this.gesamt.credits = Math.max(0, this.gesamt.credits - crErstatt);
        }
        beleg.credits -= crErstatt;
        if (beleg.std) beleg.std.credits = beleg.credits;
        /* Kostenreservierung (API-Spend & internes Tages-Kostendach) bleibt strikt unverändert! */
        this._ereignis(beleg, -crErstatt, 0);
      }
    }
    if (kostenMikroEuro !== undefined && ganz(kostenMikroEuro, MAX_KOSTEN) && kostenMikroEuro !== beleg.kostenMax) {
      const delta = kostenMikroEuro - beleg.kostenMax;
      if (gleicherMonat) s.kostenMonat = Math.max(0, s.kostenMonat + delta);
      if (this.gesamt.monat === beleg.monat) {
        this.gesamt.kostenMonat = Math.max(0, this.gesamt.kostenMonat + delta);
      }
      if (s.tag === beleg.tag && this.gesamt.tag === beleg.tag) {
        this.gesamt.kostenTag = Math.max(0, this.gesamt.kostenTag + delta);
      }
      beleg.kostenMax = kostenMikroEuro;
      this._ereignis(beleg, 0, delta);
    }
  }

  /** Persistenz: jede Änderung als Ereignis an die Senke (append-only, zaehlerspeicher.mjs). */
  _ereignis(beleg, cr, k) {
    if (!this.k.senke || (cr === 0 && k === 0)) return;
    beleg.folge = (beleg.folge || 0) + 1;
    const e = { t: this.letzteZeit, b: beleg.bKey, tag: beleg.tag, monat: beleg.monat, cr, k, n: beleg.folge };
    /* Z9: Eine Minderung wird nur geschrieben, wenn ALLE früheren Ereignisse des Belegs dauerhaft sind — sonst stünde
       eine Rückbuchung ohne Buchung im Rollup (negativer Drift). Ist eine Buchung verloren, bleibt die Verbrauchsspur
       stehen (zu viel gezählt statt zu wenig; fail closed). */
    const vorher = [...beleg.dauer];
    const schreiben = () => Promise.resolve().then(() => this.k.senke(e)).then(() => true);
    const p = (cr < 0 || k < 0 ? Promise.all(vorher).then((a) => (a.every(Boolean) ? schreiben() : true)) : schreiben()).catch(() => false);
    beleg.dauer.push(p);
  }

  /** Alle Ereignisse dieses Belegs dauerhaft geschrieben? (false bei Speicherfehler oder nach der Frist.) */
  async dauerhaft(beleg, fristMs = 2000) {
    if (!beleg || !Array.isArray(beleg.dauer)) return true;
    let uhr;
    const frist = new Promise((r) => { uhr = setTimeout(() => r(false), Math.max(1, fristMs)); if (uhr.unref) uhr.unref(); });
    try { return await Promise.race([Promise.all(beleg.dauer).then((a) => a.every(Boolean)), frist]); } finally { clearTimeout(uhr); }
  }

  /** Stand aus dem Rollup laden (nach einem Neustart, vor dem ersten Gebrauch). */
  ladeStand(stand) {
    if (this.betrieb.size || this.gesamt.credits || this.gesamt.kostenTag || this.gesamt.kostenMonat) throw new GatewayFehler("KI_LIMIT", "Zähler schon in Gebrauch.");
    /* I-b: nur ein lesbarer Stand (aus zaehlerspeicher.laden) macht die Limits bereit; alles andere wirft. */
    const obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
    if (!obj(stand) || !obj(stand.betriebe) || !obj(stand.gesamt)) throw new GatewayFehler("KI_LIMIT", "Zählerstand unlesbar.");
    const ok = (v) => Number.isSafeInteger(v) && v >= 0 && v <= 1e12;
    const okK = (v) => Number.isSafeInteger(v) && v >= 0 && v <= 1e13;
    const musterMonat = /^\d{4}-\d{2}$/;
    const musterTag = /^\d{4}-\d{2}-\d{2}$/;
    for (const [key, b] of Object.entries((stand && stand.betriebe) || {})) {
      if (!/^[0-9a-f]{16}$/.test(key) || !b || !ok(b.creditsMonat) || !ok(b.creditsTag) || !okK(b.kostenMonat)
        || typeof b.monat !== "string" || typeof b.tag !== "string"
        || !musterMonat.test(b.monat) || !musterTag.test(b.tag) || !b.tag.startsWith(b.monat)) continue;
      /* Warnungen sind nicht persistent: nach einem Neustart kann eine schon erreichte Stufe einmal erneut gemeldet werden. */
      const s = { ...Limits._neu(b.monat, b.tag), creditsMonat: b.creditsMonat, creditsTag: b.creditsTag, kostenMonat: b.kostenMonat };
      this.betrieb.set(key, s);
    }
    const g = stand && stand.gesamt;
    const tagGesamt = g && typeof g.tag === "string" ? g.tag : "";
    let maxMonat = musterTag.test(tagGesamt) ? tagGesamt.slice(0, 7) : "";
    for (const s of this.betrieb.values()) {
      if (s.monat > maxMonat) maxMonat = s.monat;
    }
    let gesamtKostenMonat = 0;
    if (maxMonat) {
      for (const s of this.betrieb.values()) {
        if (s.monat === maxMonat) gesamtKostenMonat += s.kostenMonat;
      }
      gesamtKostenMonat = Math.min(1e14, Math.max(0, gesamtKostenMonat));
    }
    if (g && typeof g.tag === "string" && ok(g.credits)) {
      this.gesamt = {
        tag: g.tag,
        monat: maxMonat,
        credits: g.credits,
        kostenTag: okK(g.kostenTag) ? g.kostenTag : 0,
        kostenMonat: gesamtKostenMonat,
      };
    } else if (maxMonat) {
      this.gesamt = { tag: "", monat: maxMonat, credits: 0, kostenTag: 0, kostenMonat: gesamtKostenMonat };
    }
    this.geladen = true;
  }

  /** I-b: bereit für ein Gateway erst mit Zählersenke UND geladenem Stand (Rollup lesbar). */
  bereit() { return this.k.senke !== null && this.geladen === true; }

  /** Optionale BE-24-Pilotbudget-Steuerung (durch das Gateway asynchron vor/nach dem Anbieteraufruf genutzt). */
  pilotBudget() { return this.k.pilotBudgetSteuerung; }

  /** Für Alarme (alarme.mjs): Plattform-Tagesbudgets. */
  konfig() {
    return {
      tagesCredits: this.k.gesamtTagesCredits,
      hartTagesCredits: this.k.gesamtHartTagesCredits,
      hartTagesKostenMikroEuro: this.k.gesamtHartTagesKostenMikroEuro,
      hartMonatsKostenMikroEuro: this.k.gesamtHartMonatsKostenMikroEuro,
    };
  }

  /** Stand des Betriebs für den aktuellen Monat (ohne Zähler zu verändern). */
  _lesen(betrieb) {
    const t = this.k.jetzt();
    const tag = Number.isFinite(t) ? berlinTag(t) : "";
    const monat = tag.slice(0, 7);
    const s = this.betrieb.get(betriebSchluessel(betrieb));
    const aktuell = s && s.monat === monat;
    return { s, monat, creditsMonat: aktuell ? s.creditsMonat : 0, kostenMonat: aktuell ? s.kostenMonat : 0,
      creditsTag: s && s.tag === tag ? s.creditsTag : 0, laufend: s ? s.laufend : 0 };
  }

  /** Nur Summen je Betrieb, nie je Person (B5). */
  stand(betrieb) {
    const l = this._lesen(betrieb);
    const tarif = this._tarif(betrieb, l.monat);
    const gesamt = tarif ? tarif.credits : 0;
    const budget = tarif ? tarif.budgetMikroEuro : 0;
    const anteilCredits = gesamt ? l.creditsMonat / gesamt : (l.creditsMonat ? 1 : 0);
    const anteilBudget = budget ? l.kostenMonat / budget : (l.kostenMonat ? 1 : 0);
    let tagesGrenze = 0;
    if (this.k.tageslimitMinCredits > 0) {
      try {
        tagesGrenze = Number.isSafeInteger(gesamt) && gesamt >= 0
          ? tageslimitCredits(gesamt, this.k.tageslimitAnteil, this.k.tageslimitMinCredits)
          : 0;
      } catch {
        tagesGrenze = 0;
      }
    } else {
      tagesGrenze = Number.isFinite(gesamt) && gesamt >= 0 ? Math.floor(gesamt * this.k.tageslimitAnteil) : 0;
    }
    return {
      credits: { verbraucht: l.creditsMonat, gesamt, rest: Math.max(0, gesamt - l.creditsMonat), anteil: anteilCredits },
      budget: { verbrauchtMikroEuro: l.kostenMonat, gesamtMikroEuro: budget, restMikroEuro: Math.max(0, budget - l.kostenMonat), anteil: anteilBudget },
      warnstufe: warnstufe(Math.max(anteilCredits, anteilBudget), this.k.warnstufen),
      creditsTag: l.creditsTag,
      /** Rest des Tageslimits je Betrieb (B4: ggf. mit explizitem tageslimitMinCredits, gedeckelt auf Monatskontingent). */
      tagesRest: Math.max(0, tagesGrenze - l.creditsTag),
      laufend: l.laufend,
    };
  }

  /** Der Grund, aus dem `reservieren` wegen der Uhr sperren würde (ohne etwas zu verändern), sonst null. */
  _uhrSperre(betrieb) {
    const t = this.k.jetzt();                       // nicht `_zeit()`: Die Anzeige verändert nichts.
    if (!Number.isFinite(t) || t < this.letzteZeit) return "zeit";
    const tag = berlinTag(t);
    const monat = tag.slice(0, 7);
    const s = this.betrieb.get(betriebSchluessel(betrieb));
    return (s && (monat < s.monat || tag < s.tag)) || tag < this.gesamt.tag || monat < this.gesamt.monat ? "zaehler" : null;
  }

  /** Vorabanzeige (I-3) aus dem Stand des Betriebs; bucht nichts. */
  vorab(betrieb, credits, kostenMaxMikroEuro = 0) {
    /* Dieselbe Uhrsperre wie beim Reservieren (B6): liegt die Uhr vor dem Zählerstand, ist nichts möglich. */
    const sperre = this._uhrSperre(betrieb);
    if (sperre) return { credits, rest: 0, restNach: 0, warnstufeNach: 100, bestaetigen: credits >= BESTAETIGUNG_AB_CREDITS, moeglich: false, grund: sperre };
    const l = this._lesen(betrieb);
    /* Dieselben Grenzen wie beim Reservieren: gelten gebuchte Grenzen, gibt es keinen Rückgriff auf den Klartarif. */
    const grenzen = this._tarif(betrieb, l.monat);
    return vorabanzeige({ tarif: null, grenzen, verbrauchtCredits: l.creditsMonat, verbrauchtMikroEuro: l.kostenMonat, credits, kostenMaxMikroEuro, warnstufen: this.k.warnstufen });
  }

  /**
   * B12: neu erreichte Warnstufen dieses Monats (je Stufe einmal). Nach dem Melden gelten sie als gemeldet.
   * @returns {number[]}
   */
  warnungen(betrieb) {
    const l = this._lesen(betrieb);
    if (!l.s || !l.monat) return [];
    const st = this.stand(betrieb);
    if (l.s.gewarntMonat !== l.monat) { l.s.gewarntMonat = l.monat; l.s.gewarnt = 0; }
    const neu = this.k.warnstufen.filter((w) => w > l.s.gewarnt && w <= st.warnstufe);
    if (neu.length) l.s.gewarnt = neu[neu.length - 1];
    return neu;
  }

  gesamtStand() { return { creditsTag: this.gesamt.credits, kostenTagMikroEuro: this.gesamt.kostenTag }; }
  gesamtMonatsStand() { return { monat: this.gesamt.monat, kostenMonatMikroEuro: this.gesamt.kostenMonat }; }
}
