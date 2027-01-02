/* ==========================================================================
   INTELLIGENCE-GATEWAY — KERN (WP-I13 / WP-I15, nur Attrappe)

   Der einzige Weg von einer Anfrage zu einem Anbieter-Adapter. Dieses Modul
   ist NICHT verdrahtet: keine Route, kein Eintrag in server.mjs, kein
   process.env. Wer es aufruft, muss alles ausdrücklich übergeben; die Vorgabe
   jedes Teils ist „aus“ bzw. „verweigern“.

   Ablauf von `ausfuehren(sitzung, anfrage)` — die Reihenfolge IST die Sicherheit:
     1  Notschalter (Prozess UND Laufzeit müssen "an" sein)        → KI_AUS
     2  Sitzung und Anfrage streng geprüft (Schema)               → KI_EINGABE
     3  Funktion bekannt, Rolle berechtigt (Betriebsrat/Betreiber nie) → KI_FUNKTION/KI_ROLLE
     4  Funktion für den Betrieb freigegeben, Startstufe bekannt  → KI_FUNKTION
     5  Betrieb nicht pausiert (Mitbestimmung, WP-I16-Haken)      → KI_PAUSIERT
     5b Credits der Startstufe; ab 8 Credits ausdrückliche Freigabe  → KI_BESTAETIGUNG
     6  Limits: Rate, Parallelität, gleiche Anfrage, Credits, Budget → KI_LIMIT/KI_KONTINGENT
     7  Faktenpaket aus der ROLLENSICHT ∩ Positivliste (nie Rohbestand), Alias, Leck-Prüfung
     8  Größe des Pakets → Kontingent angehoben/abgelehnt          → KI_GROESSE
     9  Protokoll-Pflichtereignis „start“ (sonst KEIN Aufruf)      → KI_AUDIT
    10  Stufenkette (nur aufwärts): Adapter-Aufruf mit Frist, technische Wiederholungen
    11  Prüfer (pruefer.mjs) — Schema, Zahlen, Alias, Einschleusung, Leck
    12  Rückübersetzung Alias → Kennung NUR nach bestandener Prüfung, dann Antwort-Schema
   Fehler vor Schritt 10 werfen (der Aufrufer macht daraus 4xx/503); Ausfälle ab
   Schritt 10 ergeben eine Antwort mit status "rueckfall" (degradierter Modus: die
   Kernanwendung bleibt nutzbar, der Aufrufer bekommt nie eine Ausnahme des Anbieters).

   INVARIANTEN
   G1  Inert: ohne beide Schalter auf "an" erreicht keine Anfrage den Adapter.
   G2  Rollen- und Funktionsprüfung VOR allem, was Kosten oder Daten betrifft.
   G3  Der Adapter bekommt nur: Funktion, Stufe, Schemaversion, Faktenpaket, gekapselten
       Fremdtext (siehe anbieter.mjs A1–A4). Nie Sitzung, Person, Betrieb, Raum, Alias-Karte.
   G4  Das Paket stammt aus faktenpaketBilden (Rollensicht ∩ Positivliste, Alias,
       Leck-Prüfung); das Gateway liest den Rohbestand nur für Sperrliste und
       Rückübersetzung, nie für den Adapter. Der Modellort kommt aus der Adapter-
       KONFIGURATION, nie aus der Anfrage.
   G5  Kein Anbieterergebnis erreicht den Aufrufer ungeprüft (Prüfer) oder unübersetzt
       im Rohzustand; Rückübersetzung erst nach der Prüfung.
   G6  Jede Antwort ist als Entwurf gekennzeichnet (kiGestuetzt, entwurf, nicht
       veröffentlicht); das Gateway hat keinen Schreibweg in den Bestand.
   G7  Jeder Vorgang gibt seinen Limit-Beleg genau einmal zurück (finally).
   G8  Protokoll ohne Personendaten (audit.mjs, Weißliste); Pflicht-Startereignis.
   G9  Jede Anbieter-Ausnahme wird zu einer Fehlerklasse; ihr Text verlässt das Gateway nie.
   G15 Notschalter und Pause werden während laufender Anbieteraufrufe alle schalterTaktMs (Vorgabe 250 ms) geprüft;
       „aus“ bricht den Aufruf über AbortSignal ab, der Vorgang endet mit KI_AUS/KI_PAUSIERT.
   G16 Die zyklische Schalterprüfung überlappt sich nicht und hat eine eigene Frist (schalterFristMs); ein hängendes
       betriebAktiv zählt als „pausiert“.
   G10 Alle Zähler/Schalter/Prüfungen sind fail closed.
   G17 F7A ist gesperrt, solange FREISCHALTUNG_GESPERRT sie nennt — mit und ohne Fremdtext, auch wenn sie
       in funktionenFreigegeben steht (Bedingung 5 aus wp-i11-nachweis.md).
   G18 Freitext-Funktionen (Positivliste fremdtext: true) nur mit gültiger Namenspolitik (namenspolitik.mjs, N1/N2).
   G19 Modell und Modellort kommen aus der Serverkonfiguration: eine Model Registry (registry.mjs) muss zum
       Ort des Adapters passen, sonst startet das Gateway nicht; sie begrenzt die Stufenkette (R1).
   G20 (WP-I18) Die Registry ist PFLICHT. Je Stufe holt das Gateway die Modellkennung über
       registry.modellFuer(stufe) und übergibt sie mit der Ausgabegrenze (ausgabeTokenMax, Konfiguration)
       an den Adapter (modellKennung, maxAusgabeTokens). Keine Kennung für die Stufe → fester Rückfall,
       kein Aufruf. Fehlt die Registry oder ist sie ungültig → das Gateway startet nicht (KI_INTERN).
   G21 (WP-I18) Schlüssel nur aus einem Schlüsselbund (erzeugeSchluesselbund): eine lose Schlüsselfunktion
       (aliasSchluessel) wird abgelehnt; ein Ergebnis-Speicher muss mit demselben Schlüsselbund gebaut sein.
   G22 (WP-I18) Jede Fehlerklasse des Adapters (zeit, begrenzt, nicht_verfuegbar, ungueltig, schema, zu_gross,
       nicht_freigegeben) beendet die Stufenkette mit einem FESTEN Rückfall — nie eine teurere Stufe, nie
       Rohinhalte. Technische Wiederholungen nur innerhalb derselben Stufe. Eskaliert wird nur, wenn eine
       formal gelieferte Antwort den Prüfer nicht besteht (Router, nur aufwärts).
   G23 (Stufe 1 Credits, credits.mjs) Gebucht werden die Credits der Startstufe, bei Eskalation angehoben auf die der
       höchsten erreichten Stufe (limits.anheben, streng; einmal je Aktion). Eskaliert wird nur bis zur Freigabe der
       Nutzerin (`anfrage.creditsFreigabe`, ohne Freigabe: nur die Startstufe) — kein heimliches Hochstufen. Kostet die
       Startstufe 8 Credits oder mehr, ist die Freigabe Pflicht (KI_BESTAETIGUNG, ohne Buchung, ohne Aufruf).
       Kontingent oder Budget erreicht: KI_KONTINGENT, für jede Klasse (keine Überschreitung).
   G24 Die Zählerbuchung muss dauerhaft sein, bevor ein Aufruf möglich ist — für JEDE Klasse (Stufe 1, streng).
   ========================================================================== */

import { randomBytes, createHash } from "node:crypto";
import { KiFehler } from "../fehler.mjs";
import { funktionEintrag, rolleDarf, FREISCHALTUNG_GESPERRT } from "../positivliste.mjs";
import { pruefeAnfrage, pruefeAntwort, SCHEMA_VERSION } from "../schemas.mjs";
import { faktenpaketBilden } from "../faktenpaket.mjs";
import { sperrlisteBilden } from "../leckpruefung.mjs";
import { kapselnFuerPrompt } from "../kapsel.mjs";
import { rueckuebersetzen, betriebIndexAusSitzung } from "../alias.mjs";
import { anbieterPruefen, aufrufen, AnbieterFehler, alsAnbieterFehler } from "./anbieter.mjs";
import { gatewayAn, SCHALTER_AUS } from "./schalter.mjs";
import { Limits, eingabeTokenObergrenze, funktionsTokenLimit } from "./limits.mjs";
import { betriebKennung } from "./audit.mjs";
import { ausgabePruefen } from "./pruefer.mjs";
import { stufenKette } from "./router.mjs";
import { creditsFuerStufe, BESTAETIGUNG_AB_CREDITS } from "./credits.mjs";
import { PILOT_BUDGET_STANDARD_BE24 } from "../credits-vorgaben.mjs";
import { GatewayFehler, RUECKFALL_TEXTE } from "./codes.mjs";
import { kanonisch } from "./kanonisch.mjs";
import { fingerprintBilden, paketHash } from "./ergebnis.mjs";
import { alarmeBerechnen, ALARMSTUFE } from "./alarme.mjs";
import { namenspolitikPruefen, klarnamenPolitikPruefen, klarnamenUebermittlungPruefen, klarnamenZuordnungPruefen } from "./namenspolitik.mjs";
import { registryPruefen } from "./registry.mjs";
import { schluesselbundPruefen } from "./schluessel.mjs";

export { kanonisch };

const ROLLEN = new Set(["leitung", "planer", "mitarbeiter", "betriebsrat", "betreiber", "subplaner"]);
/** Höchstzahl Ausgabetoken je Anbieterantwort (Startwert, Konfiguration; gleicher Name und Wert wie WP-I15; Spez. 7.2 nennt nur Eingabegrenzen). */
const AUSGABE_TOKEN_VORGABE = 8000;
const ZEITEN_VORGABE = Object.freeze({ stufeMs: 45_000, deadlineMs: 120_000, maxWiederholungen: 2, minRestMs: 10_000, zaehlerMs: 2_000, schalterTaktMs: 250, schalterFristMs: 1_000 });
const schlafenVorgabe = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); });
const zufallIdVorgabe = () => randomBytes(12).toString("base64url");
const BERLIN_TAG_GW = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const berlinDatum = (ms) => {
  const teile = BERLIN_TAG_GW.formatToParts(new Date(ms));
  const j = teile.find((t) => t.type === "year")?.value;
  const m = teile.find((t) => t.type === "month")?.value;
  const d = teile.find((t) => t.type === "day")?.value;
  return `${j}-${m}-${d}`;
};
const NULL_TOKENS = Object.freeze({
  eingabeUncached: 0,
  cache: 0,
  toolUse: 0,
  eingabeGesamt: 0,
  ausgabeKandidaten: 0,
  thinking: 0,
  ausgabeGesamt: 0,
  gesamt: 0,
});
const PROTOK_KATEGORIEN = new Set(["kunde", "pilot", "demo", "test", "entwicklung"]);
const PROTOK_VERARBEITUNG = new Set(["synchron", "batch", "nachtlauf", "sonst"]);
const PRAXISTEST_PHASEN_GW = new Set(["erstlauf", "wiederholung", "belastungstest"]);
const PRAXISTEST_LAUF_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PRAXISTEST_PROTO_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const PROTOK_STATUS_ERLAUBT = new Set([
  "ok",
  "fehler",
  "zeit",
  "begrenzt",
  "nicht_verfuegbar",
  "ungueltig",
  "schema",
  "zu_gross",
  "nicht_freigegeben",
  "safety_block",
  "prompt_block",
  "vor_transport",
]);
const PILOT_HINWEIS_STANDARD = "Das KI-Pilotkontingent ist derzeit ausgeschöpft.";
const PILOT_FREITAGE_STD = 60;
const PILOT_TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PILOT_INTERN_LECK_RE = /(€|\bEUR\b|\beuro\b|mikroeuro|marge|ek-?preis|deckungsbeitrag|einkaufspreis|finanzierung|global(?:es|en|er|e)?\s*(?:monats|betriebs|kosten)?limit|gesamt(?:betriebs)?limit|anbieterkosten|api-?budget)/i;

function pilotTagGueltig(s) {
  if (typeof s !== "string" || !PILOT_TAG_RE.test(s)) return false;
  const [j, m, t] = s.split("-").map(Number);
  if (j < 2000 || j > 2999 || m < 1 || m > 12 || t < 1) return false;
  return t <= new Date(Date.UTC(j, m, 0)).getUTCDate();
}

function pilotEndeBerechnen(startTag, tage) {
  const d = new Date(`${startTag}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(0, tage - 1));
  return d.toISOString().slice(0, 10);
}

function hatAktivenBezahltTarifGateway(mandant, monat, kiBuchungAuswertenFn) {
  if (!mandant || typeof mandant !== "object" || Array.isArray(mandant)) return false;
  if (typeof kiBuchungAuswertenFn !== "function") return false;
  const aus = kiBuchungAuswertenFn(mandant, monat);
  return Boolean(aus && typeof aus === "object"
    && aus.quelle === "preisgestaltung"
    && Number.isSafeInteger(aus.creditsGesamt) && aus.creditsGesamt > 0
    && Number.isSafeInteger(aus.budgetMikroEuro) && aus.budgetMikroEuro > 0);
}

function mandantPilotStatusAuswerten(mandant, mandantId, monat = null, kiBuchungAuswertenFn = null) {
  const textOk = (w) => typeof w === "string" && w.trim() !== "" && w.length <= 500;
  const eintragOk = (p) => Boolean(p && typeof p === "object" && !Array.isArray(p)
    && pilotTagGueltig(p.seit) && textOk(p.von) && textOk(p.grund));
  if (!mandant || typeof mandant !== "object" || Array.isArray(mandant)) {
    return { status: "ungueltig", grund: "mandant_ungueltig", initDaten: null, bezahltTarifAktiv: false };
  }
  if (mandant.demo === true) return { status: "kein_pilot", grund: null, initDaten: null, bezahltTarifAktiv: false };
  const pg = mandant.preisgestaltung;
  if (pg === undefined || pg === null) return { status: "kein_pilot", grund: null, initDaten: null, bezahltTarifAktiv: false };
  if (typeof pg !== "object" || Array.isArray(pg)) {
    return { status: "ungueltig", grund: "preisgestaltung_ungueltig", initDaten: null, bezahltTarifAktiv: false };
  }
  const zielMonat = typeof monat === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(monat)
    ? monat
    : berlinDatum(Date.now()).slice(0, 7);
  const bezahltTarifAktiv = hatAktivenBezahltTarifGateway(mandant, zielMonat, kiBuchungAuswertenFn);
  const pilotNummer = pg.pilotrabatt && typeof pg.pilotrabatt === "object"
    && Number.isSafeInteger(pg.pilotrabatt.nummer) && pg.pilotrabatt.nummer > 0
    ? pg.pilotrabatt.nummer : null;
  if (Object.hasOwn(pg, "pilot") && pg.pilot !== undefined && pg.pilot !== null) {
    if (!eintragOk(pg.pilot)) {
      return { status: "ungueltig", grund: "pilot_eintrag_ungueltig", initDaten: null, bezahltTarifAktiv };
    }
    let pilotTage = PILOT_FREITAGE_STD;
    if (Object.hasOwn(pg.pilot, "pilotTage") && pg.pilot.pilotTage !== undefined && pg.pilot.pilotTage !== null) {
      if (!Number.isInteger(pg.pilot.pilotTage) || pg.pilot.pilotTage < 1 || pg.pilot.pilotTage > 365) {
        return { status: "ungueltig", grund: "pilot_tage_ungueltig", initDaten: null, bezahltTarifAktiv };
      }
      pilotTage = pg.pilot.pilotTage;
    }
    return {
      status: "pilot",
      grund: null,
      bezahltTarifAktiv,
      initDaten: {
        mandantId: String(mandantId || mandant.id || "").trim(),
        unternehmensName: typeof mandant.name === "string" ? mandant.name : "",
        pilotNummer,
        pilotBeginn: pg.pilot.seit,
        pilotEnde: pilotEndeBerechnen(pg.pilot.seit, pilotTage),
        kategorie: "pilot",
        demo: false,
        durch: pg.pilot.von.trim(),
      },
    };
  }
  if (Object.hasOwn(pg, "pilotHistorie") && pg.pilotHistorie !== undefined && pg.pilotHistorie !== null) {
    if (!Array.isArray(pg.pilotHistorie)) {
      return { status: "ungueltig", grund: "pilot_historie_ungueltig", initDaten: null, bezahltTarifAktiv };
    }
    if (pg.pilotHistorie.length > 0) {
      const alleOk = pg.pilotHistorie.every((h) => eintragOk(h) && pilotTagGueltig(h.bis) && h.seit <= h.bis);
      if (!alleOk) {
        return { status: "ungueltig", grund: "pilot_historie_ungueltig", initDaten: null, bezahltTarifAktiv };
      }
      // BUG-2: Nach Pilotende übernimmt ein aktiver bezahlter Tarif (historischer Datensatz bleibt read-only).
      if (bezahltTarifAktiv) {
        return { status: "kein_pilot", grund: null, initDaten: null, bezahltTarifAktiv: true };
      }
      const letzter = [...pg.pilotHistorie].sort((a, b) => a.seit.localeCompare(b.seit)).at(-1);
      return {
        status: "pilot",
        grund: null,
        bezahltTarifAktiv: false,
        initDaten: {
          mandantId: String(mandantId || mandant.id || "").trim(),
          unternehmensName: typeof mandant.name === "string" ? mandant.name : "",
          pilotNummer,
          pilotBeginn: letzter.seit,
          pilotEnde: letzter.bis,
          kategorie: "pilot",
          demo: false,
          durch: letzter.von.trim(),
        },
      };
    }
  }
  return { status: "kein_pilot", grund: null, initDaten: null, bezahltTarifAktiv };
}

function kundenHinweisSicher(wert) {
  if (typeof wert !== "string") return PILOT_HINWEIS_STANDARD;
  const sauber = [...wert].map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c)).join("").trim().slice(0, 300);
  if (!sauber || PILOT_INTERN_LECK_RE.test(sauber)) return PILOT_HINWEIS_STANDARD;
  return sauber;
}

function pilotBudgetSteuerungPruefen(pb) {
  if (pb === undefined || pb === null) return null;
  if (typeof pb !== "object" || Array.isArray(pb)
    || typeof pb.reservieren !== "function"
    || typeof pb.abrechnen !== "function"
    || (pb.istPilot !== undefined && typeof pb.istPilot !== "function")
    || (pb.statusPruefen !== undefined && typeof pb.statusPruefen !== "function")
    || (pb.initialisieren !== undefined && typeof pb.initialisieren !== "function")
    || (pb.anheben !== undefined && typeof pb.anheben !== "function")
    || (pb.warnungHaken !== undefined && typeof pb.warnungHaken !== "function")) {
    throw new GatewayFehler("KI_KONTINGENT", "Ungültige Pilotbudget-Steuerung.");
  }
  return pb;
}

/** Kanonische Anfrage-Prüfsumme (nur für die Wiederholungssperre; nie protokolliert). */
/** L-26: die Anhebung auf eine höhere Stufe wurde im vorVersuch abgelehnt — kein Aufruf dieser Stufe, fester Rückfall. */
class AnhebungAbgelehnt extends Error {
  /** @param {string} code */
  constructor(code) { super("Anhebung abgelehnt."); this.code = code; }
}
const fingerprint = (a) => createHash("sha256").update(kanonisch([a.funktion, a.eingabe, a.bezug ?? null])).digest("hex");

/**
 * @param {{
 *   anbieter: any,
 *   ladeBestand: (raum: string) => any | Promise<any>,
 *   schluesselbund: ReturnType<typeof import("./schluessel.mjs").erzeugeSchluesselbund>,   // G21: Pflicht
 *   registry: ReturnType<typeof import("./registry.mjs").erzeugeRegistry>,                 // G19/G20: Pflicht
 *   ausgabeTokenMax?: number,                // G20/I15: Ausgabegrenze je Antwort (Token), an den Adapter als maxAusgabeTokens; darüber Rückfall KI_GROESSE, keine Teilausgabe
 *   versionen: { engine: string, regelstand: string, tarifstand: string },
 *   limits: Limits,
 *   pilotBudgetSteuerung?: { istPilot?: Function, reservieren: Function, abrechnen: Function, warnungHaken?: Function } | null,
 *   kiBuchungAuswerten?: (mandant: any, monat: string | null) => { quelle: string | null, creditsGesamt: number, budgetMikroEuro: number },
 *   requirePilotBudget?: boolean,
 *   audit: ReturnType<typeof import("./audit.mjs").erzeugeAudit>,
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   betriebAktiv?: (sitzung: any) => boolean | Promise<boolean>,
 *   funktionenFreigegeben?: Iterable<string>,
 *   bausteinKatalog?: Record<string, Record<string, { parameter?: readonly string[] }>>,
 *   faktenquelle?: Function,
 *   gegenrechnung?: (a: { ausgabe: any, paket: any }) => { ok: boolean },   // WP-I12: Rechenkern prüft die Zahlen nach (P-10)
 *   hoechsteStufe?: 1|2|3,
 *   rueckbuchungBeiTechnischemFehler?: boolean,
 *   namenspolitik?: unknown,                 // G18: ohne gültige Politik keine Freitext-Funktion
 *   klarnamenPolitik?: unknown,              // opt-in Duale Klarnamen-ID-Politik (`np-kn-1`); Standard bleibt `pseudonym`
 *   klarnamenUebermittlung?: Record<string, unknown>, // KN-1: Vertrags-/Übermittlungsnachweis (`klarnamenUebermittlungPruefen`); erst damit wird modus="klarnamen" aktiv
 *   klarnamenGate?: (info: { funktion: string, betriebHash: string, raumRef: string, enthaeltKlarnamen: true }) => boolean | { erlaubt: boolean } | Promise<boolean | { erlaubt: boolean }>, // opt-in Pause-Gate (z. B. 7-Tage-Regelfrist / 55-Tage-Ausnahme der KI-Löschkontrolle)
 *   zeiten?: Partial<typeof ZEITEN_VORGABE>,
 *   jetzt?: () => number,
 *   schlafen?: (ms: number) => Promise<void>,
 *   zufallId?: () => string,
 *   ergebnisSpeicher?: ReturnType<typeof import("./ergebnis.mjs").erzeugeErgebnisSpeicher>,
 *   kiVersionen?: { prompt: string, pruefer: string, bausteinKatalog: string, routerRegistry: string },
 *   alarmHaken?: (alarme: { ebene: string, code: string, stufe: string }[]) => void,
 *   requireHartTagesKosten?: boolean,
 *   kostenMaxJeStufe: (stufe: number) => number,    // Pflicht (I-a), B9: konservativer Höchstwert in Mikroeuro je Aufruf
 *   kostenIst: (stufe: number, nutzung: { eingabeToken: number|null, ausgabeToken: number|null }) => number|null,   // Pflicht (I-a): Istkosten in Mikroeuro
 *   aufrufProtokollSenke?: (ereignis: object) => void | Promise<void>,
 *   aufrufMetaKontext?: (sitzung: any, funktion: string) => Record<string, any> | null,
 *   mitKostenfensterKontext?: (kontext: { mandantId: string|null, betriebKey: string }, fn: () => Promise<any>) => Promise<any>,
 *   aufrufKostenInfo?: { anbieter?: string, protokoll?: string, preisKatalogStand?: string|null, wechselkursEuroJeUsd?: number|null, regionalFaktor?: number|null, kategorie?: string, verarbeitungsArt?: string },
 *   funktionInfoFuer?: (code: string) => { id?: string, code?: string, titel?: string } | null,
 * }} o
 */
export function erzeugeGateway(o) {
  const anbieter = anbieterPruefen(o && o.anbieter);
  if (!(o.limits instanceof Limits)) throw new GatewayFehler("KI_LIMIT", "Gateway ohne Limits.");
  /* I-b (Review W10): ohne Zählersenke und geladenen Zählerstand (Rollup lesbar) startet kein Gateway. */
  if (!o.limits.bereit()) throw new KiFehler("KI_INTERN", "Gateway ohne dauerhaften Zählerstand.");
  /* M1 (fail closed): Ein offener Live-Adapter oder `requireHartTagesKosten: true` erfordert ein internes Tages-Kostendach. */
  const liveStatischZu = anbieter.id === "live" && typeof anbieter.toJSON === "function" && anbieter.toJSON()?.freigegeben === false;
  const liveAdapterOffen = anbieter.id === "live" && !liveStatischZu;
  const tagesKostenDach = o.limits.konfig().hartTagesKostenMikroEuro;
  if ((o.requireHartTagesKosten === true || liveAdapterOffen)
    && (!Number.isSafeInteger(tagesKostenDach) || tagesKostenDach <= 0)) {
    throw new GatewayFehler("KI_KONTINGENT", "Gateway ohne internes Tages-Kostendach (gesamtHartTagesKostenMikroEuro).");
  }
  /* I-a (Review W10): Kostenhöchstwert je Stufe und Istkostenrechner sind Pflicht (Kostenrechner aus dem Anbieterkatalog, außerhalb des Gateways). */
  if (typeof o.kostenMaxJeStufe !== "function" || typeof o.kostenIst !== "function") throw new KiFehler("KI_INTERN", "Gateway ohne Kostenrechner.");
  if (!o.audit || typeof o.audit.pflicht !== "function" || typeof o.audit.melden !== "function")
    throw new GatewayFehler("KI_AUDIT", "Gateway ohne Protokoll.");
  if (typeof o.ladeBestand !== "function") throw new KiFehler("KI_INTERN", "Gateway ohne Bestandszugriff.");
  /* G21: Schlüssel nur aus dem Schlüsselbund; eine lose Schlüsselfunktion ist ein Konfigurationsfehler. */
  if (Object.prototype.hasOwnProperty.call(o, "aliasSchluessel")) throw new KiFehler("KI_INTERN", "Schlüssel nur über den Schlüsselbund.");
  const bund = schluesselbundPruefen(o.schluesselbund);
  const limits = o.limits;
  const pilotBudgetSteuerung = o.pilotBudgetSteuerung !== undefined
    ? pilotBudgetSteuerungPruefen(o.pilotBudgetSteuerung)
    : (typeof limits.pilotBudget === "function" ? pilotBudgetSteuerungPruefen(limits.pilotBudget()) : null);
  const kiBuchungAuswertenFn = typeof o.kiBuchungAuswerten === "function"
    ? o.kiBuchungAuswerten
    : () => ({ quelle: null, creditsGesamt: 0, budgetMikroEuro: 0 });
  // BUG-6: Wenn ausdrücklich gefordert (`requirePilotBudget: true`), darf kein Gateway ohne BE-24-Pilotbudget-Steuerung starten.
  if (o.requirePilotBudget === true && !pilotBudgetSteuerung) {
    throw new GatewayFehler("KI_KONTINGENT", "Live-Gateway ohne Pilotbudget-Steuerung.");
  }
  const audit = o.audit;
  const schalter = o.schalter || SCHALTER_AUS;
  const betriebAktiv = typeof o.betriebAktiv === "function" ? o.betriebAktiv : () => false;
  const mitKostenfensterKontext = typeof o.mitKostenfensterKontext === "function"
    ? o.mitKostenfensterKontext
    : (_k, fn) => fn();
  const freigegeben = new Set(o.funktionenFreigegeben || []);
  const katalog = o.bausteinKatalog || {};
  /* G18: eine übergebene, aber ungültige Namenspolitik ist ein Konfigurationsfehler (N2). */
  const namenspolitik = o.namenspolitik === undefined ? null : namenspolitikPruefen(o.namenspolitik);
  /* Opt-in Klarnamen-ID-Politik (`np-kn-1`): Klarnamen-Modus (`modus: "klarnamen"`)
     startet strikt NUR bei gültiger `klarnamenPolitik` UND bestandenem `klarnamenUebermittlungPruefen`. */
  const klarnamenPolitik = o.klarnamenPolitik === undefined ? null : klarnamenPolitikPruefen(o.klarnamenPolitik);
  let klarnamenUebermittlung = null;
  if (o.klarnamenUebermittlung !== undefined) {
    if (!o.klarnamenUebermittlung || typeof o.klarnamenUebermittlung !== "object"
      || Array.isArray(o.klarnamenUebermittlung)
      || Object.getPrototypeOf(o.klarnamenUebermittlung) !== Object.prototype
      || !klarnamenPolitik) {
      throw new KiFehler("KI_INTERN", "Klarnamen-Übermittlung ohne gültige Klarnamen-ID-Politik.");
    }
    const kopie = Object.freeze({ ...o.klarnamenUebermittlung });
    const ueberPruef = klarnamenUebermittlungPruefen({ politik: klarnamenPolitik, ...kopie });
    if (!ueberPruef.ok) {
      throw new KiFehler("KI_INTERN", "Klarnamen-Übermittlung nicht zulässig.");
    }
    klarnamenUebermittlung = kopie;
  }
  const nutztKlarnamen = !!(klarnamenPolitik && klarnamenUebermittlung);
  if (o.klarnamenGate !== undefined && (typeof o.klarnamenGate !== "function" || !klarnamenPolitik)) {
    throw new KiFehler("KI_INTERN", "Klarnamen-Gate ohne gültige Klarnamen-ID-Politik.");
  }
  const klarnamenGate = typeof o.klarnamenGate === "function" ? o.klarnamenGate : null;
  /* G19/G20: Registry ist Pflicht, nur aus erzeugeRegistry und nur mit dem Ort des Adapters. */
  const registry = registryPruefen(o.registry);
  if (registry.modellOrt !== anbieter.modellOrt) throw new KiFehler("KI_INTERN", "Model Registry passt nicht zum Adapter.");
  /* § 4 B7-Fix: Default ist strikt true (0 Kundencredits bei jedem fehlgeschlagenen / abgebrochenen / nicht verwertbaren Vorgang). */
  const rueckbuchungBeiFehler = o.rueckbuchungBeiTechnischemFehler !== false;
  const laufendeIdempotenz = new Map();
  const hoechsteGewuenscht = o.hoechsteStufe ?? 3;
  const hoechste = Number.isInteger(hoechsteGewuenscht) ? Math.min(hoechsteGewuenscht, registry.hoechsteStufe) : hoechsteGewuenscht;
  const zeiten = { ...ZEITEN_VORGABE, ...(o.zeiten || {}) };

  /* I15: Zeitkonfiguration fail closed — NaN, 0, negativ oder Text machten die Deadline wirkungslos. */
  const posZahl = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  const nichtNeg = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  if (!posZahl(zeiten.deadlineMs) || !posZahl(zeiten.stufeMs) || zeiten.stufeMs > zeiten.deadlineMs || !Number.isInteger(zeiten.maxWiederholungen)
    || zeiten.maxWiederholungen < 0 || !nichtNeg(zeiten.minRestMs) || !posZahl(zeiten.zaehlerMs) || !posZahl(zeiten.schalterTaktMs) || !posZahl(zeiten.schalterFristMs))
    throw new GatewayFehler("KI_ZEIT", "Ungültige Zeitkonfiguration.");
  /* G20/I15: Ausgabegrenze aus der Konfiguration (ganze Zahl 1..1 000 000, strengere Regel aus G20), sonst startet das
     Gateway nicht. Sie geht als maxAusgabeTokens an den Adapter UND wird an der Antwort nachgeprüft. */
  const ausgabeTokenMax = o.ausgabeTokenMax === undefined ? AUSGABE_TOKEN_VORGABE : o.ausgabeTokenMax;
  if (!posZahl(ausgabeTokenMax) || !Number.isInteger(ausgabeTokenMax) || ausgabeTokenMax > 1_000_000) throw new GatewayFehler("KI_GROESSE", "Ungültige Ausgabegrenze.");
  const jetzt = o.jetzt || (() => Date.now());
  const aufrufProtokollSenke = typeof o.aufrufProtokollSenke === "function" ? o.aufrufProtokollSenke : null;
  const aufrufMetaKontext = typeof o.aufrufMetaKontext === "function" ? o.aufrufMetaKontext : null;
  const aufrufKostenInfo = o.aufrufKostenInfo && typeof o.aufrufKostenInfo === "object" ? o.aufrufKostenInfo : {};
  const funktionInfoFuer = typeof o.funktionInfoFuer === "function" ? o.funktionInfoFuer : null;
  const schlafen = o.schlafen || schlafenVorgabe;
  const zufallId = o.zufallId || zufallIdVorgabe;
  const speicher = o.ergebnisSpeicher || null;
  if (speicher) {
    /* E7: Ohne durchgesetzte Aufbewahrung (Modus „an“) startet das Gateway nicht. */
    if (speicher.modus !== "an") throw new KiFehler("KI_INTERN", "Ergebnis-Speicher ohne durchgesetzte Aufbewahrung.");
    const v = o.kiVersionen;
    if (!v || !["prompt", "pruefer", "bausteinKatalog", "routerRegistry"].every((k) => typeof v[k] === "string" && v[k])) throw new KiFehler("KI_INTERN", "Ergebnis-Speicher ohne Versionen.");
    /* G21: Speicher und Gateway aus demselben Schlüsselbund (gleicher aktiver MAC-Schlüssel). */
    if (speicher.macKennung !== bund.stand().mac.kennung) throw new KiFehler("KI_INTERN", "Ergebnis-Speicher mit anderem Schlüsselbund.");
  }
  const FUNKTIONS_AUSGABE_DECKEL = Object.freeze({ F13: 4000 });
  /* F13 nutzt Stufe 2 bei LIMIT_GROSS (150k/8k würde pauschal 0,57/0,627 EUR reservieren);
     konservative Payload-Obergrenze + Nachreservierung nach Faktenpaket-Bau halten reale Aufrufe <= 0,50 EUR. */
  const PAYLOAD_RESERVIERUNG_FUNKTIONEN = new Set(["F13"]);
  const effektiveAusgabeMaxFuer = (funktion, fLimit) => {
    const fDeckel = typeof funktion === "string" && Object.hasOwn(FUNKTIONS_AUSGABE_DECKEL, funktion)
      ? Math.min(fLimit.maxAusgabeTokens, FUNKTIONS_AUSGABE_DECKEL[funktion])
      : fLimit.maxAusgabeTokens;
    return Number.isSafeInteger(ausgabeTokenMax) && ausgabeTokenMax > 0
      ? Math.min(ausgabeTokenMax, fDeckel)
      : fDeckel;
  };
  /* B9: Kostenhöchstwert je Stufe (ganze Mikroeuro ≥ 0, Pflicht) — der Kostenrechner (aus dem Anbieterkatalog, außerhalb des Gateways) liefert
     ihn mit konservativen Preisen; ein unlesbarer Wert sperrt die Stufe (fail closed). */
  const kostenMax = (stufe, fLimit = null) => {
    const grenzen = fLimit
      ? {
        maxEingabeTokens: fLimit.maxEingabeTokens,
        maxAusgabeTokens: Number.isSafeInteger(ausgabeTokenMax) && ausgabeTokenMax > 0
          ? Math.min(ausgabeTokenMax, fLimit.maxAusgabeTokens)
          : fLimit.maxAusgabeTokens,
      }
      : undefined;
    let v;
    try { v = grenzen ? o.kostenMaxJeStufe(stufe, grenzen) : o.kostenMaxJeStufe(stufe); } catch { v = NaN; }
    return Number.isInteger(v) && v >= 0 ? v : null;
  };
  const alarmieren = (sitzungBetriebKey) => {
    if (typeof o.alarmHaken !== "function") return;
    try {
      const k = limits.konfig();
      const st = limits.stand(sitzungBetriebKey);
      /* B12: Betriebswarnungen 70/90/100 je Monat genau einmal; Plattform wie bisher. */
      const neu = limits.warnungen(sitzungBetriebKey).map((w) => ({ ebene: "betrieb",
        code: `${st.credits.anteil * 100 >= w - 1e-9 ? "CREDITS" : "BUDGET"}_${w}`,
        stufe: ALARMSTUFE[w] || (w >= 100 ? "erreicht" : w >= 90 ? "dringlich" : "hinweis") }));
      const ges = limits.gesamtStand();
      const plattform = alarmeBerechnen({ gesamt: {
        creditsTag: ges.creditsTag,
        tagesCredits: k.tagesCredits,
        hartTagesCredits: k.hartTagesCredits,
        kostenTagMikroEuro: ges.kostenTagMikroEuro,
        ...(k.hartTagesKostenMikroEuro !== null ? { hartTagesKostenMikroEuro: k.hartTagesKostenMikroEuro } : {}),
      } });
      const alarme = [...neu, ...plattform];
      if (alarme.length) o.alarmHaken(alarme);
    } catch { /* ein Alarmhaken stört nie */ }
  };

  const abgelehnt = (sitzung, funktion, code, grund) => {
    audit.melden({ art: "ki.abgelehnt", funktion, rolle: sitzung && ROLLEN.has(sitzung.rolle) ? sitzung.rolle : undefined, ergebnis: code,
      grund, betrieb: sitzung && typeof sitzung.bestand === "string" ? betriebKennung(sitzung.bestand, String(sitzung.betrieb ?? "")) : undefined });
  };

  /** Schritte 1–4 (Schalter, Form, Funktion, Rolle, Freigabe): gemeinsam für Ausführung und Vorabanzeige. */
  function vorpruefen(sitzung, anfrage, { ohneEingabe = false } = {}) {
    /* 1 — Notschalter: VOR allem anderen, auch vor dem Lesen der Anfrage. */
    if (!gatewayAn(schalter)) { abgelehnt(sitzung, undefined, "KI_AUS", "schalter"); throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet."); }

    /* 2 — Form von Sitzung und Anfrage. */
    if (!sitzung || typeof sitzung !== "object" || typeof sitzung.rolle !== "string" || typeof sitzung.person !== "string"
      || typeof sitzung.bestand !== "string") {
      abgelehnt(sitzung, undefined, "KI_NICHT_ANGEMELDET", "sitzung");
      throw new KiFehler("KI_NICHT_ANGEMELDET", "Nicht angemeldet.");
    }
    /* Die Vorabanzeige kennt nur die Funktion: dann genügt eine bekannte Funktionskennung (Schritt 3 prüft sie). */
    const form = ohneEingabe ? { ok: !!anfrage && typeof anfrage.funktion === "string" } : pruefeAnfrage(anfrage);
    if (!form.ok) { abgelehnt(sitzung, undefined, "KI_EINGABE", "anfrage"); throw new KiFehler("KI_EINGABE", "Anfrage ungültig."); }

    /* 3 — Funktion und Rolle (vor Limits, Bestand und Kosten: G2). */
    const eintrag = funktionEintrag(anfrage.funktion);
    if (!eintrag) { abgelehnt(sitzung, undefined, "KI_FUNKTION", "unbekannt"); throw new KiFehler("KI_FUNKTION", "Diese Funktion gibt es nicht."); }
    if (!rolleDarf(eintrag, sitzung.rolle)) {
      abgelehnt(sitzung, anfrage.funktion, "KI_ROLLE", "rolle");
      throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
    }

    /* 4 — Freigabe der Funktion und Startstufe. */
    const kette = stufenKette(anfrage.funktion, hoechste);
    /* G17: gesperrte Funktionen (F7A) gar nicht — nicht nur ihr Fremdtext. */
    if (!freigegeben.has(anfrage.funktion) || !kette.length || Object.prototype.hasOwnProperty.call(FREISCHALTUNG_GESPERRT, anfrage.funktion)) {
      abgelehnt(sitzung, anfrage.funktion, "KI_FUNKTION", "nicht_freigegeben");
      throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
    }
    /* G18: Freitext-Funktionen erst nach festgelegter Namenspolitik. */
    if (eintrag.fremdtext && !namenspolitik) {
      abgelehnt(sitzung, anfrage.funktion, "KI_FUNKTION", "namenspolitik");
      throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
    }
    const fLimit = funktionsTokenLimit(anfrage.funktion);
    if (!fLimit) {
      abgelehnt(sitzung, anfrage.funktion, "KI_FUNKTION", "token_limit");
      throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
    }
    return { eintrag, kette, fLimit };
  }

  /** Credits der Startstufe und Freigabe (G23). Wirft KI_BESTAETIGUNG, wenn die Freigabe fehlt oder zu klein ist. */
  function creditsPlanen(sitzung, anfrage, kette) {
    const start = creditsFuerStufe(kette[0]);
    const freigabe = anfrage.creditsFreigabe;
    if (start === null || (start >= BESTAETIGUNG_AB_CREDITS && !(Number.isInteger(freigabe) && freigabe >= start))) {
      abgelehnt(sitzung, anfrage.funktion, "KI_BESTAETIGUNG", "freigabe");
      throw new GatewayFehler("KI_BESTAETIGUNG", "Diese Analyse braucht eine ausdrückliche Freigabe der Credits.");
    }
    const grenze = Number.isInteger(freigabe) && freigabe >= start ? freigabe : start;
    /* Eskalation nur bis zur Freigabe: die Kette endet vor der ersten Stufe, die mehr kostet. */
    const erlaubt = [];
    for (const s of kette) { if (creditsFuerStufe(s) > grenze) break; erlaubt.push(s); }
    return { start, kette: erlaubt };
  }

  async function ausfuehren(sitzung, anfrage) {
    const t0 = jetzt();
    const { eintrag, kette: volleKette, fLimit } = vorpruefen(sitzung, anfrage);
    const { start: startCredits, kette } = creditsPlanen(sitzung, anfrage, volleKette);

    const idemKey = typeof anfrage.idempotenz === "string"
      ? JSON.stringify([
        sitzung.bestand,
        String(sitzung.betrieb ?? ""),
        sitzung.person,
        anfrage.funktion,
        anfrage.idempotenz,
        fingerprint(anfrage),
        anfrage.creditsFreigabe ?? null,
        sitzung.rolle ?? null,
      ])
      : null;
    if (idemKey && laufendeIdempotenz.has(idemKey)) {
      return laufendeIdempotenz.get(idemKey);
    }

    const lauf = ausfuehrenIntern(sitzung, anfrage, t0, eintrag, startCredits, kette, fLimit);
    if (idemKey && laufendeIdempotenz.size < 5000) {
      laufendeIdempotenz.set(idemKey, lauf);
      const aufraeumen = () => { laufendeIdempotenz.delete(idemKey); };
      lauf.then(aufraeumen, aufraeumen);
    }
    return lauf;
  }

  async function ausfuehrenIntern(sitzung, anfrage, t0, eintrag, startCredits, kette, fLimit) {

    /* 5 — Pausierung (Betriebsrat-Frage, Mitbestimmung): Haken für WP-I16, Vorgabe: gesperrt. */
    const betriebPruefen = async () => {
      let aktiv = false;
      let frist;
      /* Auch die Betriebsprüfung hat eine Frist: antwortet sie nicht, gilt der Betrieb als pausiert (fail closed). */
      try {
        aktiv = await Promise.race([Promise.resolve(betriebAktiv(sitzung)).then((v) => v === true),
          new Promise((r) => { frist = setTimeout(() => r(false), Math.max(10, zeiten.schalterFristMs)); if (frist.unref) frist.unref(); })]);
      } catch { aktiv = false; } finally { clearTimeout(frist); }
      if (!aktiv) throw new GatewayFehler("KI_PAUSIERT", "Intelligence ist für diesen Betrieb nicht freigegeben.");
    };
    /* G12: Notschalter und Pausierung gelten auch WÄHREND eines Vorgangs — vor jeder Stufe, jedem
       Anbieterversuch und vor der Rückgabe wird neu geprüft; „aus“ bricht mit KI_AUS/KI_PAUSIERT ab. */
    const klarnamenFrei = async () => {
      if (nutztKlarnamen) {
        const knPruef = klarnamenUebermittlungPruefen({ politik: klarnamenPolitik, ...klarnamenUebermittlung });
        if (!knPruef.ok) return false;
      }
      if (!klarnamenGate) return true;
      let frei = false;
      let frist;
      const raumRef = betriebKennung(sitzung.bestand, "__raum__");
      const betriebRef = betriebKennung(sitzung.bestand, String(sitzung.betrieb ?? ""));
      try {
        frei = await Promise.race([
          Promise.resolve(klarnamenGate({ funktion: anfrage.funktion, betriebHash: betriebRef, raumRef, enthaeltKlarnamen: true }))
            .then((v) => v === true || (!!v && typeof v === "object" && v.erlaubt === true)),
          new Promise((r) => { frist = setTimeout(() => r(false), Math.max(10, zeiten.schalterFristMs)); if (frist.unref) frist.unref(); }),
        ]);
      } catch { frei = false; } finally { clearTimeout(frist); }
      return frei;
    };
    const klarnamenPruefen = async () => {
      if (!(await klarnamenFrei())) throw new GatewayFehler("KI_PAUSIERT", "Klarnamen-Übermittlung ist pausiert.");
    };
    const weiterDarf = async () => {
      if (!gatewayAn(schalter)) throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
      await betriebPruefen();
      await klarnamenPruefen();
      if (!gatewayAn(schalter)) throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
    };
    try { await betriebPruefen(); } catch (e) { abgelehnt(sitzung, anfrage.funktion, "KI_PAUSIERT", "betrieb"); throw e; }
    try { await klarnamenPruefen(); } catch (e) { abgelehnt(sitzung, anfrage.funktion, "KI_PAUSIERT", "klarnamen_pause"); throw e; }

    /* 6 — Limits (reservieren, bevor Daten gelesen werden). Alles, was werfen kann, vorher (G7). */
    if (anfrage.eingabe !== undefined && eingabeTokenObergrenze(anfrage.eingabe) > fLimit.maxEingabeTokens) {
      abgelehnt(sitzung, anfrage.funktion, "KI_GROESSE", "eingabe_zu_gross");
      throw new GatewayFehler("KI_GROESSE", "Limit erreicht.");
    }
    const effektiveAusgabeTokenMax = effektiveAusgabeMaxFuer(anfrage.funktion, fLimit);
    const nutztPayloadReservierung = PAYLOAD_RESERVIERUNG_FUNKTIONEN.has(anfrage.funktion);
    const eingabeGrenzeStart = nutztPayloadReservierung && anfrage.eingabe !== undefined
      ? Math.min(fLimit.maxEingabeTokens, eingabeTokenObergrenze(anfrage.eingabe))
      : fLimit.maxEingabeTokens;
    const kStart = kostenMax(kette[0], { maxEingabeTokens: eingabeGrenzeStart, maxAusgabeTokens: effektiveAusgabeTokenMax });
    if (kStart === null) { abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "kosten"); throw new GatewayFehler("KI_KONTINGENT", "Kosten nicht bestimmbar."); }
    let momentaufnahme;
    const lade = async (raum) => { if (momentaufnahme === undefined) momentaufnahme = await o.ladeBestand(raum); return momentaufnahme; };
    let bestand;
    try {
      bestand = await lade(sitzung.bestand);
    } catch (e) {
      abgelehnt(sitzung, anfrage.funktion, e && typeof e.code === "string" ? e.code : "KI_INTERN", "ausnahme");
      throw e;
    }
    const idx = betriebIndexAusSitzung(sitzung, bestand);
    if (idx === null) {
      abgelehnt(sitzung, anfrage.funktion, "KI_NICHT_GEFUNDEN", "betrieb");
      throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
    }
    const aktuellerMandant = bestand.mandanten[idx];
    const bestandMandantRoh = aktuellerMandant?.id;
    const bestandMandantId = bestandMandantRoh !== undefined && bestandMandantRoh !== null
      ? String(bestandMandantRoh).trim()
      : "";
    const sitzungMandantId = typeof sitzung.mandantId === "string" ? sitzung.mandantId.trim() : "";
    if (!bestandMandantId || (sitzungMandantId && bestandMandantId !== sitzungMandantId)) {
      abgelehnt(sitzung, anfrage.funktion, "KI_NICHT_GEFUNDEN", "betrieb");
      throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
    }
    const auftragId = zufallId();
    const betriebId = betriebKennung(sitzung.bestand, String(idx));
    const betriebKey = `${sitzung.bestand}|${idx}`;

    // BUG-1 & BUG-2: Pilotstatus VOR Schritt 6 (`limits.reservieren`) bewerten.
    // Aktive BE-24-Piloten erhalten `pilotModus: true` (kein `kein_tarif`-Abbruch).
    let istPilotAufruf = false;
    let pilotStatusGeprueft = false;
    let pilotStatusInitDaten = null;
    let pilotMandantIdVorab = "";
    let pilotStatusErgebnis = null;
    let mPilotVorab = null;
    if (pilotBudgetSteuerung && (startCredits > 0 || kStart > 0)) {
      pilotMandantIdVorab = bestandMandantId;
      const aktMonat = berlinDatum(jetzt()).slice(0, 7);
      mPilotVorab = mandantPilotStatusAuswerten(aktuellerMandant, pilotMandantIdVorab, aktMonat, kiBuchungAuswertenFn);
      if (mPilotVorab.status === "ungueltig") {
        abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
        throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
      }
      if (typeof pilotBudgetSteuerung.statusPruefen === "function") {
        let prStatus;
        try {
          prStatus = await pilotBudgetSteuerung.statusPruefen({
            raum: sitzung.bestand,
            mandantId: pilotMandantIdVorab,
            mandant: aktuellerMandant,
            jetzt: jetzt(),
          });
        } catch {
          abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
          throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
        }
        if (!prStatus || typeof prStatus !== "object" || prStatus.ok !== true) {
          abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
          throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
        }
        if (prStatus.status === "init_fehlt" && prStatus.istPilot === true) {
          istPilotAufruf = true;
          pilotStatusGeprueft = true;
          pilotStatusInitDaten = prStatus.initDaten || mPilotVorab.initDaten;
          pilotStatusErgebnis = prStatus;
        } else if (prStatus.istPilot === true) {
          // BUG-2: Wenn nach Pilotende ein bezahlter Tarif übernommen hat, gilt regulärer Tarifweg.
          if (mPilotVorab.status === "kein_pilot" && mPilotVorab.bezahltTarifAktiv === true) {
            istPilotAufruf = false;
            pilotStatusGeprueft = true;
          } else {
            istPilotAufruf = true;
            pilotStatusGeprueft = true;
            pilotStatusErgebnis = prStatus;
          }
        } else if (prStatus.istPilot === false && prStatus.status === "kein_pilot" && mPilotVorab.status === "kein_pilot") {
          istPilotAufruf = false;
          pilotStatusGeprueft = true;
        } else {
          abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
          throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
        }
      } else if (typeof pilotBudgetSteuerung.istPilot === "function") {
        let rawIst;
        try {
          rawIst = await pilotBudgetSteuerung.istPilot({
            raum: sitzung.bestand,
            mandantId: pilotMandantIdVorab,
            jetzt: jetzt(),
          });
        } catch {
          abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
          throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
        }
        if (rawIst !== true && rawIst !== false) {
          abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
          throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
        }
        if (rawIst === true && mPilotVorab.status === "kein_pilot" && mPilotVorab.bezahltTarifAktiv === true) {
          istPilotAufruf = false;
        } else if (!rawIst && mPilotVorab.status === "pilot") {
          istPilotAufruf = true;
          pilotStatusInitDaten = mPilotVorab.initDaten;
        } else {
          istPilotAufruf = rawIst;
        }
        pilotStatusGeprueft = true;
      } else {
        // Nur `reservieren`/`abrechnen` vorhanden: im Vorab als Pilot behandeln, sofern nicht nachgewiesener Nicht-Pilot.
        istPilotAufruf = mPilotVorab.status === "pilot" || !mPilotVorab.bezahltTarifAktiv;
        pilotStatusInitDaten = mPilotVorab.status === "pilot" ? mPilotVorab.initDaten : null;
      }
    }

    const res = limits.reservieren({ betrieb: betriebKey, person: sitzung.person, rolle: sitzung.rolle, klasse: eintrag.klasse, tokens: 0,
      fingerprint: fingerprint(anfrage), credits: startCredits, kostenMaxMikroEuro: kStart, pilotModus: istPilotAufruf });
    if (!res.ok) {
      abgelehnt(sitzung, anfrage.funktion, res.code, res.grund);
      throw new GatewayFehler(res.code, "Limit erreicht.");
    }
    const beleg = res.beleg;
    let verbraucht = false;
    let pilotReservierungId = null;
    let pilotReservierungMonat = null;
    let pilotMandantId = pilotMandantIdVorab;
    let pilotReserviertCredits = 0;
    let pilotReserviertMikroEuro = 0;
    /* I-a: Istkosten aller tatsächlich gerufenen Stufen; unbekannt (Fehler, Wiederholung, unbrauchbarer Wert) → der
       volle gedeckte Höchstwert bleibt gebucht (abschliessen ohne kostenMikroEuro). Bekannte Teilkosten werden summiert. */
    let kostenIstSumme = 0;
    let bekannteKostenSumme = 0;
    let kostenUnbekannt = false;
    let hatPostTransportVersuch = false;
    let hatUnbekannteVersuchKosten = false;
    /* L-29/L-30a: Zahl der tatsächlichen Anbieterversuche und was sie decken (Credits je Stufe, Höchstwert je Versuch). */
    let aufrufeGesamt = 0;
    let gedeckt = null;
    let ausgeliefert = false;
    let gemeldet = false;
    const versuchProtokolle = [];
    let versuchGesamtNr = 0;
    let reservierteCreditsBisher = 0;
    let letzteReservierteKostenMikro = kStart;
    const metaKontext = (() => {
      if (!aufrufMetaKontext) return {};
      try {
        const k = aufrufMetaKontext(sitzung, anfrage.funktion);
        return k && typeof k === "object" && !Array.isArray(k) ? k : {};
      } catch {
        return {};
      }
    })();
    const verarbeitungsArt = PROTOK_VERARBEITUNG.has(metaKontext.verarbeitungsArt)
      ? metaKontext.verarbeitungsArt
      : (PROTOK_VERARBEITUNG.has(aufrufKostenInfo.verarbeitungsArt) ? aufrufKostenInfo.verarbeitungsArt : "synchron");
    const kategorie = PROTOK_KATEGORIEN.has(metaKontext.kategorie)
      ? metaKontext.kategorie
      : (PROTOK_KATEGORIEN.has(aufrufKostenInfo.kategorie)
        ? aufrufKostenInfo.kategorie
        : (anbieter.id === "attrappe" ? "test" : "kunde"));
    const funktionInfo = (() => {
      const roh = funktionInfoFuer ? funktionInfoFuer(anfrage.funktion) : null;
      return {
        id: roh && typeof roh.id === "string" && roh.id ? roh.id : anfrage.funktion,
        code: roh && typeof roh.code === "string" && roh.code ? roh.code : anfrage.funktion,
        titel: roh && typeof roh.titel === "string" && roh.titel ? roh.titel : anfrage.funktion,
      };
    })();
    /** Adapteraufrufe, die nach Frist/Abbruch noch laufen können (G13). */
    const ausstehend = [];
    /** G15: Notschalter/Pause werden während der Aufrufe zyklisch geprüft und brechen sie ab. */
    const stopp = new AbortController();
    let takt = null;
    try {
      /* 7 — Faktenpaket (eine Bestandsmomentaufnahme für Paket, Sperrliste und Rückübersetzung bzw. Klarnamen-Index). */
      const { paket, aliasKarte, personenIndex } = await faktenpaketBilden({
        sitzung, ladeBestand: lade, funktion: anfrage.funktion, eingabe: anfrage.eingabe, bezug: anfrage.bezug, kontext: speicher ? `k${createHash("sha256").update(kanonisch([anfrage.funktion, anfrage.eingabe, anfrage.bezug ?? null])).digest("hex").slice(0, 40)}` : auftragId,
        aliasSchluessel: nutztKlarnamen ? undefined : bund.aliasSchluessel(), versionen: o.versionen, faktenquelle: o.faktenquelle, modellOrt: anbieter.modellOrt,
        modus: nutztKlarnamen ? "klarnamen" : "alias",
        audit: (e) => { if (e && e.art === "ki.faktenpaket.verworfen") { gemeldet = true; audit.melden({ art: "ki.abgelehnt",
          funktion: anfrage.funktion, rolle: sitzung.rolle, ergebnis: "KI_LECK", kategorien: e.kategorien, betrieb: betriebId }); } },
      });
      if (nutztKlarnamen) {
        const aktBetriebId = String(bestand.mandanten[idx].id);
        if (!paket || paket.namensModus !== "klarnamen" || !personenIndex
          || personenIndex.raum !== sitzung.bestand || personenIndex.betriebId !== aktBetriebId
          || !klarnamenZuordnungPruefen(personenIndex.personen, personenIndex.personen).ok) {
          gemeldet = true;
          abgelehnt(sitzung, anfrage.funktion, "KI_LECK", "klarnamen_index");
          throw new KiFehler("KI_LECK", "Das Faktenpaket wurde verworfen (Datenschutzprüfung).");
        }
      }

      /* 8 — Größe: Kontingent auf die wirkliche Klasse anheben. */
      /* L-30b: echte Obergrenze (UTF-8-Bytes des Pakets samt Fremdtext + fester Zuschlag für System/Schema), keine Schätzung. */
      const tokens = eingabeTokenObergrenze(paket);
      if (tokens > fLimit.maxEingabeTokens) {
        gemeldet = true;
        abgelehnt(sitzung, anfrage.funktion, "KI_GROESSE", "eingabe_zu_gross");
        throw new GatewayFehler("KI_GROESSE", "Limit erreicht.");
      }
      const erw = limits.erweitern(beleg, tokens);
      if (!erw.ok) {
        gemeldet = true;
        abgelehnt(sitzung, anfrage.funktion, erw.code, erw.grund);
        throw new GatewayFehler(erw.code, "Limit erreicht.");
      }
      /* Konservative Payload-Nachreservierung nach Faktenpaket-Bau (vor Dauerhaftigkeit und jedem Anbieteraufruf). */
      const paketLimit = nutztPayloadReservierung
        ? { maxEingabeTokens: tokens, maxAusgabeTokens: effektiveAusgabeTokenMax }
        : { maxEingabeTokens: fLimit.maxEingabeTokens, maxAusgabeTokens: effektiveAusgabeTokenMax };
      if (nutztPayloadReservierung) {
        const kPaket = kostenMax(kette[0], paketLimit);
        if (kPaket === null) {
          gemeldet = true;
          abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "kosten");
          throw new GatewayFehler("KI_KONTINGENT", "Kosten nicht bestimmbar.");
        }
        if (kPaket > beleg.kostenMax) {
          const anh = limits.anheben(beleg, { credits: beleg.credits, kostenMaxMikroEuro: kPaket });
          if (!anh.ok) {
            gemeldet = true;
            abgelehnt(sitzung, anfrage.funktion, anh.code, anh.grund);
            throw new GatewayFehler(anh.code, "Limit erreicht.");
          }
        }
      }

      /* 8b — BE-24 Pilotbudget: für alle kostenpflichtigen Aufrufe (credits > 0 oder kostenMax > 0);
         lokale 0-Credit/0-Kosten-Funktionen bleiben getrennt und frei. Statusprüfung erfolgte bereits
         vor Schritt 6 (`limits.reservieren`, BUG-1/BUG-2); hier erfolgen Auto-Init und atomare Reservierung. */
      if (pilotBudgetSteuerung && istPilotAufruf && (beleg.credits > 0 || beleg.kostenMax > 0)) {
        const aktuellerMandant = bestand.mandanten[idx];
        const mPilot = mPilotVorab || mandantPilotStatusAuswerten(aktuellerMandant, pilotMandantId, berlinDatum(jetzt()).slice(0, 7), kiBuchungAuswertenFn);
        const pilotAutoInit = async (initDaten) => {
          if (typeof pilotBudgetSteuerung.initialisieren !== "function" || !initDaten) return false;
          try {
            const initErg = await pilotBudgetSteuerung.initialisieren({
              raum: sitzung.bestand,
              ...initDaten,
            });
            return Boolean(initErg && typeof initErg === "object" && initErg.ok === true);
          } catch {
            return false;
          }
        };
        if (pilotStatusInitDaten || (pilotStatusErgebnis && pilotStatusErgebnis.status === "init_fehlt" && pilotStatusErgebnis.istPilot === true)) {
          if (!(await pilotAutoInit(pilotStatusInitDaten || (pilotStatusErgebnis && pilotStatusErgebnis.initDaten) || mPilot.initDaten))) {
            gemeldet = true;
            abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
            throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
          }
        }
        const reservierePilot = async () => pilotBudgetSteuerung.reservieren({
          raum: sitzung.bestand,
          mandantId: pilotMandantId,
          funktion: anfrage.funktion,
          credits: beleg.credits,
          kostenMaxMikroEuro: beleg.kostenMax,
          jetzt: jetzt(),
        });
        let pilotRes;
        try {
          pilotRes = await reservierePilot();
        } catch {
          gemeldet = true;
          abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
          throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
        }
        if (pilotRes && pilotRes.ok === false && pilotRes.code === "kein_pilot"
          && mPilot.status === "pilot" && await pilotAutoInit(mPilot.initDaten)) {
          try {
            pilotRes = await reservierePilot();
          } catch {
            gemeldet = true;
            abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
            throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
          }
        }
        if (!pilotRes || typeof pilotRes !== "object") {
          gemeldet = true;
          abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
          throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
        }
        if (pilotRes.ok === false) {
          const nachgewiesenerNichtPilot = !pilotStatusGeprueft
            && mPilot.status === "kein_pilot"
            && pilotRes.code === "kein_pilot"
            && pilotRes.status !== "lesefehler"
            && pilotRes.status !== "ungueltig";
          if (!nachgewiesenerNichtPilot) {
            gemeldet = true;
            abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
            throw new GatewayFehler("KI_KONTINGENT", kundenHinweisSicher(pilotRes.kundenHinweis));
          }
        } else if (pilotRes.ok === true && typeof pilotRes.reservierungId === "string" && pilotRes.reservierungId.trim()) {
          pilotReservierungId = pilotRes.reservierungId;
          pilotReservierungMonat = typeof pilotRes.monat === "string" ? pilotRes.monat : null;
          pilotReserviertCredits = beleg.credits;
          pilotReserviertMikroEuro = beleg.kostenMax;
        } else {
          gemeldet = true;
          abgelehnt(sitzung, anfrage.funktion, "KI_KONTINGENT", "pilot_budget");
          throw new GatewayFehler("KI_KONTINGENT", PILOT_HINWEIS_STANDARD);
        }
      }

      /* G24: die Buchung muss dauerhaft sein, bevor ein Aufruf möglich ist — für jede Klasse (streng). */
      if (!(await limits.dauerhaft(beleg, zeiten.zaehlerMs))) {
        gemeldet = true; abgelehnt(sitzung, anfrage.funktion, "KI_LIMIT", "zaehler_speicher"); throw new GatewayFehler("KI_LIMIT", "Zähler nicht verfügbar.");
      }

      /* 9 — Pflichtprotokoll: kein Aufruf ohne Spur. */
      audit.pflicht({ art: "ki.start", funktion: anfrage.funktion, rolle: sitzung.rolle, auftrag: auftragId, betrieb: betriebId,
        anbieter: anbieter.id, fakten: paket.fakten.length, tokensEin: tokens, credits: beleg.credits });

      /* Sperrliste und Bestand für Prüfer und Rückübersetzung (aus derselben Momentaufnahme). */
      const sperrliste = sperrlisteBilden(bestand.mandanten[idx], { raum: sitzung.bestand });
      const kapsel = paket.fremdtext ? kapselnFuerPrompt(paket.fremdtext) : null;

      /* I14: Decision Fingerprint und Ergebnis-Speicher (nur im Alias-Modus — keine Klarnamen im 30-Tage-Cache). */
      let fp = null;
      let treffer = false;
      if (speicher && !nutztKlarnamen) {
        try {
          fp = fingerprintBilden({ raum: sitzung.bestand, betriebId: String(bestand.mandanten[idx].id), funktion: anfrage.funktion, paketHash: paketHash(paket),
            regelwerk: `${o.versionen.regelstand}|${o.versionen.tarifstand}`, engine: o.versionen.engine, prompt: o.kiVersionen.prompt, schema: SCHEMA_VERSION,
            pruefer: o.kiVersionen.pruefer, bausteinKatalog: o.kiVersionen.bausteinKatalog, routerRegistry: o.kiVersionen.routerRegistry,
            zeitraum: paket.zeitraum ?? null, bezug: paket.bezug ?? null, rolle: sitzung.rolle, sprache: anfrage.sprache ?? "de" });
        } catch { fp = null; }
      }
      let ergebnis = null;
      let neutralisiert = false;
      if (fp) {
        const gespeichert = await speicher.lesen({ raum: sitzung.bestand, fingerprint: fp });
        if (gespeichert) {
          const p0 = ausgabePruefen({ ausgabe: gespeichert, paket, bausteinKatalog: katalog[anfrage.funktion] || null, sperrliste, gegenrechnung: o.gegenrechnung });
          if (p0.ok) { ergebnis = p0.ergebnis; neutralisiert = p0.neutralisiert; treffer = true; } else await speicher.verwerfen({ raum: sitzung.bestand, fingerprint: fp });
        }
      }

      /* 10/11 — Stufenkette (entfällt bei Treffer). */
      const deadline = t0 + zeiten.deadlineMs;
      let prueft = false;      // G16: Prüfungen überlappen sich nicht (ein langsames betriebAktiv staut keine Aufrufe)
      takt = setInterval(async () => {
        if (prueft || stopp.signal.aborted) return;
        prueft = true;
        let frist;
        try {
          if (!gatewayAn(schalter)) { stopp.abort(); return; }
          /* eigene Frist: antwortet betriebAktiv nicht rechtzeitig, gilt der Betrieb als pausiert (fail closed) */
          let ok = await Promise.race([Promise.resolve(betriebAktiv(sitzung)).then((v) => v === true),
            new Promise((r) => { frist = setTimeout(() => r(false), Math.max(10, zeiten.schalterFristMs)); if (frist.unref) frist.unref(); })]);
          if (ok && klarnamenGate) ok = await klarnamenFrei();
          if (!ok) stopp.abort();
        } catch { stopp.abort(); } finally { clearTimeout(frist); prueft = false; }
      }, Math.max(10, zeiten.schalterTaktMs));
      if (takt.unref) takt.unref();
      let letzterCode = "KI_ANBIETER";
      let stufeErreicht = 0;
      let versucheGesamt = 0;
      let tokensAus = null;
      for (const stufe of treffer ? [] : kette) {
        /* G23 / L-26 / L-30a: vor JEDEM tatsächlichen Anbieterversuch außer dem ersten (den deckt die Startreservierung)
           wird streng und dauerhaft nachgebucht: Credits auf die Stufe angehoben, Kostenhöchstwert der Stufe zusätzlich
           reserviert. Endet der Vorgang vorher (Pause, Frist, Notschalter, keine Kennung), wird nichts davon gebucht;
           scheitert die Dauerhaftigkeit, nimmt abschliessen den ungedeckten Teil zurück (L-29). */
        const nachbuchen = async () => {
          if (aufrufeGesamt > 0) {
            const kS = kostenMax(stufe, paketLimit);
            const zielCredits = Math.max(beleg.credits, creditsFuerStufe(stufe));
            const zielKostenMax = kS === null ? NaN : beleg.kostenMax + kS;
            const an = kS === null || !Number.isSafeInteger(zielKostenMax)
              ? { ok: false, code: "KI_KONTINGENT" }
              : limits.anheben(beleg, { credits: zielCredits, kostenMaxMikroEuro: zielKostenMax });
            if (!an.ok || !(await limits.dauerhaft(beleg, zeiten.zaehlerMs))) {
              throw new AnhebungAbgelehnt(an.ok ? "KI_LIMIT" : (an.code === "KI_KONTINGENT" ? "KI_KONTINGENT" : "KI_LIMIT"));
            }
            if (pilotReservierungId !== null && pilotBudgetSteuerung) {
              if (typeof pilotBudgetSteuerung.anheben !== "function") {
                throw new AnhebungAbgelehnt("KI_KONTINGENT");
              }
              let pilotAnh;
              try {
                pilotAnh = await pilotBudgetSteuerung.anheben({
                  raum: sitzung.bestand,
                  mandantId: pilotMandantId,
                  reservierungId: pilotReservierungId,
                  funktion: anfrage.funktion,
                  credits: zielCredits,
                  kostenMaxMikroEuro: zielKostenMax,
                  jetzt: jetzt(),
                });
              } catch {
                throw new AnhebungAbgelehnt("KI_KONTINGENT");
              }
              if (!pilotAnh || typeof pilotAnh !== "object" || pilotAnh.ok !== true
                || !Number.isSafeInteger(pilotAnh.credits) || pilotAnh.credits < zielCredits
                || !Number.isSafeInteger(pilotAnh.kostenMaxMikroEuro) || pilotAnh.kostenMaxMikroEuro < zielKostenMax) {
                throw new AnhebungAbgelehnt("KI_KONTINGENT");
              }
              pilotReserviertCredits = pilotAnh.credits;
              pilotReserviertMikroEuro = pilotAnh.kostenMaxMikroEuro;
            }
            letzteReservierteKostenMikro = kS;
          } else {
            letzteReservierteKostenMikro = beleg.kostenMax;
          }
          aufrufeGesamt++;
          gedeckt = { credits: beleg.credits, kostenMax: beleg.kostenMax };
        };
        await weiterDarf();
        const rest = deadline - jetzt();
        if (rest <= 0) { letzterCode = "KI_ZEIT"; break; }
        const sStart = jetzt();
        /* G20: Modellkennung je Stufe nur aus der Registry; ohne Kennung kein Aufruf, fester Rückfall. */
        const modellKennung = registry.modellFuer(stufe);
        if (typeof modellKennung !== "string" || !modellKennung) {
          letzterCode = "KI_NICHT_FREIGEGEBEN";
          audit.melden({ art: "ki.stufe", funktion: anfrage.funktion, auftrag: auftragId, stufe, ergebnis: letzterCode, dauerMs: 0 });
          break;
        }
        const eingabe = { funktion: anfrage.funktion, stufe, schemaVersion: SCHEMA_VERSION, paket,
          fremdtext: kapsel ? { trenner: kapsel.trenner, text: kapsel.text } : null, modellKennung, maxAusgabeTokens: effektiveAusgabeTokenMax };
        const bestandMandantId = typeof bestand.mandanten[idx]?.id === "string" && bestand.mandanten[idx].id
          ? bestand.mandanten[idx].id
          : "";
        const sitzungMandantId = typeof sitzung.mandantId === "string" && sitzung.mandantId
          ? sitzung.mandantId
          : "";
        const mandantWiderspruch = Boolean(bestandMandantId && sitzungMandantId && bestandMandantId !== sitzungMandantId);
        const fensterKontext = Object.freeze({
          mandantId: mandantWiderspruch ? null : (bestandMandantId || sitzungMandantId || null),
          betriebKey: mandantWiderspruch ? "" : betriebKey,
        });
        let antwort;
        let versucheStufe = 0;
        let versuchEndeStufe = 0;
        try {
          antwort = await mitKostenfensterKontext(fensterKontext, () => aufrufen({ anbieter, eingabe, zeitJeVersuchMs: zeiten.stufeMs,
            maxWiederholungen: zeiten.maxWiederholungen, deadline: Math.min(deadline, sStart + zeiten.stufeMs),
            minRestMs: zeiten.minRestMs, jetzt, schlafen, ausstehend, signal: stopp.signal,
            /* Vor JEDEM Versuch neu prüfen; ab dem ersten tatsächlichen Versuch gilt die Aktion als verbraucht (B2/B7). */
            vorVersuch: async () => { await weiterDarf(); await nachbuchen(); stufeErreicht = stufe; verbraucht = true; versucheStufe++; },
            aufVersuchEnde: (info) => {
              versuchEndeStufe += 1;
              const m = info.meta || {};
              const hatVorTransport = info.vorTransport === true || m.vorTransport === true;
              const tokens = hatVorTransport ? NULL_TOKENS : (m.tokens || (info.nutzung ? {
                eingabeUncached: info.nutzung.eingabeToken ?? 0,
                cache: 0,
                toolUse: 0,
                eingabeGesamt: info.nutzung.eingabeToken ?? 0,
                ausgabeKandidaten: info.nutzung.ausgabeToken ?? 0,
                thinking: 0,
                ausgabeGesamt: info.nutzung.ausgabeToken ?? 0,
                gesamt: (info.nutzung.eingabeToken ?? 0) + (info.nutzung.ausgabeToken ?? 0),
              } : NULL_TOKENS));
              let kostenQuelle = m.kostenQuelle || (info.ok ? "anbieter_usage" : "unbekannt");
              let kostenIstMikro = null;
              const kostenUnsicher5xx = Boolean(
                !hatVorTransport
                && (m.kostenUnsicherBei5xx === true || (Number.isInteger(m.httpStatus) && m.httpStatus >= 500 && m.httpStatus <= 599)),
              );
              if (hatVorTransport) {
                kostenQuelle = "nicht_abgerechnet_vor_transport";
                kostenIstMikro = 0;
              } else if (kostenUnsicher5xx) {
                // BUG-14: HTTP 5xx kann serverseitig bereits abgerechnet worden sein -> unbekannt statt 0.
                kostenQuelle = "unbekannt";
                kostenIstMikro = null;
              } else if (kostenQuelle === "nicht_abgerechnet_prompt_block" || kostenQuelle === "nicht_abgerechnet_fehler") {
                kostenIstMikro = 0;
              } else if (kostenQuelle === "anbieter_usage" || kostenQuelle === "batch_usage") {
                let ist;
                try {
                  const rechnerInput = info.meta
                    ? (verarbeitungsArt === "batch"
                      ? { ...tokens, eingabeToken: tokens.eingabeGesamt, ausgabeToken: tokens.ausgabeGesamt, batch: true }
                      : { ...tokens, eingabeToken: tokens.eingabeGesamt, ausgabeToken: tokens.ausgabeGesamt })
                    : (info.nutzung || { ...tokens, eingabeToken: tokens.eingabeGesamt, ausgabeToken: tokens.ausgabeGesamt });
                  ist = o.kostenIst(info.stufe, rechnerInput);
                } catch {
                  ist = null;
                }
                if (Number.isSafeInteger(ist) && ist >= 0) {
                  kostenIstMikro = ist;
                  kostenQuelle = verarbeitungsArt === "batch" ? "batch_usage" : "anbieter_usage";
                } else {
                  kostenIstMikro = null;
                  kostenQuelle = "unbekannt";
                }
              }
              if (!hatVorTransport) {
                hatPostTransportVersuch = true;
                if ((kostenQuelle === "anbieter_usage" || kostenQuelle === "batch_usage")
                  && Number.isSafeInteger(kostenIstMikro) && kostenIstMikro >= 0
                  && Number.isSafeInteger(bekannteKostenSumme + kostenIstMikro)) {
                  bekannteKostenSumme += kostenIstMikro;
                  kostenIstSumme = bekannteKostenSumme;
                } else {
                  hatUnbekannteVersuchKosten = true;
                  kostenUnbekannt = true;
                }
              }
              if (!aufrufProtokollSenke) return;
              versuchGesamtNr += 1;
              const ts = Number(jetzt());
              const tsOk = Number.isFinite(ts) ? ts : Date.now();
              const deltaCredits = hatVorTransport ? 0 : Math.max(0, beleg.credits - reservierteCreditsBisher);
              if (!hatVorTransport) reservierteCreditsBisher = beleg.credits;
              const statusRoh = hatVorTransport
                ? "vor_transport"
                : (m.status || (info.ok ? "ok" : (info.fehlerKlasse || "fehler")));
              const status = PROTOK_STATUS_ERLAUBT.has(statusRoh) ? statusRoh : "fehler";
              const mandantRoh = typeof metaKontext.mandantId === "string" && metaKontext.mandantId
                ? metaKontext.mandantId
                : (typeof sitzung.mandantId === "string" && sitzung.mandantId ? sitzung.mandantId : null);
              const praxistestLaufId = kategorie === "test"
                && typeof metaKontext.praxistestLaufId === "string"
                && PRAXISTEST_LAUF_ID_RE.test(metaKontext.praxistestLaufId)
                && !PRAXISTEST_PROTO_SCHLUESSEL.has(metaKontext.praxistestLaufId)
                ? metaKontext.praxistestLaufId
                : null;
              const praxistestPhase = kategorie === "test"
                && typeof metaKontext.praxistestPhase === "string"
                && PRAXISTEST_PHASEN_GW.has(metaKontext.praxistestPhase)
                ? metaKontext.praxistestPhase
                : null;
              versuchProtokolle.push({
                v: 1,
                vorgangId: auftragId,
                aufrufId: `${auftragId}-${versuchGesamtNr}`,
                mandantId: mandantRoh,
                betriebHash: betriebId,
                vertragId: typeof metaKontext.vertragId === "string" && metaKontext.vertragId ? metaKontext.vertragId : null,
                preisversion: typeof metaKontext.preisversion === "string" && metaKontext.preisversion ? metaKontext.preisversion : null,
                tarifId: typeof metaKontext.tarifId === "string" && metaKontext.tarifId ? metaKontext.tarifId : null,
                zusatzpaketeAnzahl: Number.isSafeInteger(metaKontext.zusatzpaketeAnzahl) && metaKontext.zusatzpaketeAnzahl >= 0
                  ? metaKontext.zusatzpaketeAnzahl
                  : null,
                kategorie,
                ...(praxistestLaufId !== null ? { praxistestLaufId } : {}),
                ...(praxistestPhase !== null ? { praxistestPhase } : {}),
                funktionId: funktionInfo.id,
                funktionCode: funktionInfo.code,
                funktionTitel: funktionInfo.titel,
                zeitpunktIso: new Date(tsOk).toISOString(),
                datumBerlin: berlinDatum(tsOk),
                abrechnungsMonat: berlinDatum(tsOk).slice(0, 7),
                anbieter: typeof aufrufKostenInfo.anbieter === "string" && aufrufKostenInfo.anbieter ? aufrufKostenInfo.anbieter : anbieter.id,
                protokoll: typeof aufrufKostenInfo.protokoll === "string" && aufrufKostenInfo.protokoll ? aufrufKostenInfo.protokoll : "anbieter_neutral",
                modell: modellKennung,
                modellVersion: m.modellVersion ?? null,
                stufe: info.stufe,
                verarbeitungsArt,
                tokens,
                creditsReserviert: deltaCredits,
                creditsVerbraucht: 0,
                kostenReserviertMikro: hatVorTransport ? 0 : Math.max(0, letzteReservierteKostenMikro),
                kostenIstMikro,
                kostenQuelle,
                preisKatalogStand: typeof aufrufKostenInfo.preisKatalogStand === "string" ? aufrufKostenInfo.preisKatalogStand : null,
                wechselkursEuroJeUsd: typeof aufrufKostenInfo.wechselkursEuroJeUsd === "number" && Number.isFinite(aufrufKostenInfo.wechselkursEuroJeUsd)
                  ? aufrufKostenInfo.wechselkursEuroJeUsd
                  : null,
                regionalFaktor: typeof aufrufKostenInfo.regionalFaktor === "number" && Number.isFinite(aufrufKostenInfo.regionalFaktor)
                  ? aufrufKostenInfo.regionalFaktor
                  : null,
                status,
                httpStatus: hatVorTransport ? null : (m.httpStatus ?? null),
                finishReason: m.finishReason ?? null,
                antwortzeitMs: m.antwortzeitMs ?? info.dauerMs,
                versuchNr: versuchGesamtNr,
                wiederholungen: Math.max(0, info.versuch - 1),
                abgleichStatus: "offen",
              });
            } }));
        } catch (e) {
          if (e instanceof AnhebungAbgelehnt) {
            letzterCode = e.code;
            audit.melden({ art: "ki.stufe", funktion: anfrage.funktion, auftrag: auftragId, stufe, ergebnis: letzterCode, dauerMs: 0 });
            break;
          }
          if (versucheStufe > 0) {
            kostenUnbekannt = true;
          }
          if (e instanceof GatewayFehler) throw e;
          const f = e instanceof AnbieterFehler ? e : alsAnbieterFehler(e);
          /* Explizites Marker-Flag vorTransport === true (nur vor echtem transport()-Aufruf): kein Anbieteraufruf, keine Kosten (fail closed). */
          if (f.vorTransport === true && !hatPostTransportVersuch
            && (f.klasse === "nicht_freigegeben" || f.klasse === "begrenzt" || f.klasse === "nicht_verfuegbar")) {
            verbraucht = false;
            kostenUnbekannt = false;
          }
          /* I15 (#158): Ausgabe über der Grenze (zu_gross, auch aus der Nachprüfung im Adapter-Rahmen) → KI_GROESSE. */
          letzterCode = f.klasse === "zeit" ? "KI_ZEIT" : f.klasse === "nicht_freigegeben" ? "KI_NICHT_FREIGEGEBEN"
            : f.klasse === "zu_gross" ? "KI_GROESSE" : "KI_ANBIETER";
          audit.melden({ art: "ki.stufe", funktion: anfrage.funktion, auftrag: auftragId, stufe, ergebnis: letzterCode,
            dauerMs: Math.max(0, jetzt() - sStart) });
          /* G22: jede Fehlerklasse des Adapters → fester Rückfall, keine teurere Stufe. */
          break;
        }
        versucheGesamt += antwort.versuche;
        tokensAus = antwort.nutzung.ausgabeToken;
        /* Alle Versuche derselben Reservierung zuordnen: bekannte Kosten vollständig summieren;
           bei fehlender Nutzung eines Versuchs bleibt der gesamte gedeckte Höchstbetrag gebucht. */
        if (versuchEndeStufe !== versucheStufe || hatUnbekannteVersuchKosten) {
          kostenUnbekannt = true;
        }
        kostenIstSumme = bekannteKostenSumme;
        /* I15: zu lange Ausgabe wird nie gekürzt oder teilweise ausgegeben — verworfen, Rückfall. Unbekannte Nutzung (null):
           der Adapter-Rahmen (anbieter.mjs) prüft dann die Antwortlänge nach; die harten Größengrenzen des Prüfers gelten trotzdem. */
        if (Number.isFinite(tokensAus) && tokensAus > effektiveAusgabeTokenMax) {
          audit.melden({ art: "ki.stufe", funktion: anfrage.funktion, auftrag: auftragId, stufe, ergebnis: "KI_GROESSE",
            dauerMs: Math.max(0, jetzt() - sStart), versuche: antwort.versuche });
          letzterCode = "KI_GROESSE";
          /* Review I15: endgültig — keine weitere (teurere) Stufe, keine Teilausgabe. Die Grenze geht zusätzlich als
             maxAusgabeTokens an den Adapter (G20) und wird hier nachgeprüft. */
          break;
        }
        /* G22: formal unbrauchbare Antwort (leer, kein Objekt, Liste) ist eine Schema-Verletzung des Adapters — fester
           Rückfall, keine teurere Stufe. Inhaltliche Prüferbefunde an einem Objekt eskalieren weiter (Router). */
        const a = antwort.ausgabe;
        if (!a || typeof a !== "object" || Array.isArray(a)) {
          letzterCode = "KI_PRUEFER";
          audit.melden({ art: "ki.stufe", funktion: anfrage.funktion, auftrag: auftragId, stufe, ergebnis: letzterCode,
            dauerMs: Math.max(0, jetzt() - sStart), versuche: antwort.versuche });
          break;
        }
        const p = ausgabePruefen({ ausgabe: antwort.ausgabe, paket, bausteinKatalog: katalog[anfrage.funktion] || null, sperrliste, gegenrechnung: o.gegenrechnung });
        audit.melden({ art: "ki.stufe", funktion: anfrage.funktion, auftrag: auftragId, stufe, ergebnis: p.ok ? "ok" : "KI_PRUEFER",
          codes: p.ok ? undefined : p.codes,
          ...(p.ok || !Array.isArray(p.ursachen) || !p.ursachen.length ? {} : { p02Gruende: p.ursachen }),
          dauerMs: Math.max(0, jetzt() - sStart), versuche: antwort.versuche });
        if (p.ok) { ergebnis = p.ergebnis; neutralisiert = p.neutralisiert; break; }
        letzterCode = "KI_PRUEFER";
      }

      /* Schalter/Pause können sich während des Aufrufs geändert haben: dann wird nichts mehr herausgegeben. */
      await weiterDarf();

      /* I14: geprüfte Antwort speichern (zweite Schranke: Leck-Prüfung beim Schreiben) und Decision Context anlegen. */
      let ctxId = null;
      if (ergebnis && speicher && fp && !nutztKlarnamen) {
        if (!treffer) await speicher.schreiben({ raum: sitzung.bestand, fingerprint: fp, funktion: anfrage.funktion, ergebnis, sperrliste });
        ctxId = await speicher.kontextSchreiben({ raum: sitzung.bestand, betriebId: String(bestand.mandanten[idx].id), rolle: sitzung.rolle, funktion: anfrage.funktion, fingerprint: fp,
          versionen: { ...o.versionen, ...o.kiVersionen, schema: SCHEMA_VERSION }, stufen: treffer || !stufeErreicht ? [] : [stufeErreicht], pruefCodes: [], treffer, paket });
        /* G12: auch das Ablegen dauert; „vor der Rückgabe“ heißt danach. */
        await weiterDarf();
      }

      /* Rückfall: kein Fehler nach außen, Kernanwendung bleibt nutzbar. */
      const kennzeichnung = (geprueft) => ({ kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft });
      const ende = (code) => {
        const offenAnzahl = ausstehend.filter((x) => !x.fertig).length;
        const gebuchteCredits = gedeckt ? gedeckt.credits : beleg.credits;
        const erstattet = verbraucht && !ausgeliefert && rueckbuchungBeiFehler ? gebuchteCredits : 0;
        const unbekanntFinal = verbraucht ? (kostenUnbekannt || offenAnzahl > 0) : false;
        audit.melden({ art: "ki.ende", funktion: anfrage.funktion, rolle: sitzung.rolle, auftrag: auftragId,
          betrieb: betriebId, ergebnis: code, stufe: stufeErreicht || undefined, versuche: versucheGesamt || undefined,
          dauerMs: Math.max(0, jetzt() - t0), tokensAus: tokensAus ?? undefined,
          credits: verbraucht ? Math.max(0, gebuchteCredits - erstattet) : 0,
          ...(erstattet > 0 ? { creditsErstattet: erstattet } : {}),
          ...(verbraucht && !unbekanntFinal ? { kostenIstMikroEuro: kostenIstSumme } : {}),
          kostenMaxMikroEuro: verbraucht ? (gedeckt ? gedeckt.kostenMax : beleg.kostenMax) : 0,
          kostenUnbekannt: unbekanntFinal,
          ausgeliefert,
          verworfenAusgabe: neutralisiert ? 1 : undefined, treffer: treffer ? true : undefined });
      };
      if (!ergebnis) {
        const code = RUECKFALL_TEXTE[letzterCode] ? letzterCode : "KI_ANBIETER";
        ende(code);
        return antwortPruefen({ status: "rueckfall", auftragId, kennzeichnung: kennzeichnung(false),
          rueckfall: { code, text: RUECKFALL_TEXTE[code] } });
      }

      /* 12 — Im Alias-Modus Rückübersetzung nach Prüfung; im Klarnamen-Modus direkte ID-/Mandantenprüfung ohne Rückübersetzungsarchitektur. */
      let uebersetzt;
      if (nutztKlarnamen) {
        const aktBetrieb = bestand.mandanten[idx];
        const mandantOk = !!personenIndex && !!aktBetrieb
          && personenIndex.raum === sitzung.bestand
          && personenIndex.betriebId === String(aktBetrieb.id)
          && klarnamenZuordnungPruefen(personenIndex.personen, []).ok === true;
        if (!rolleDarf(eintrag, sitzung.rolle) || !mandantOk) {
          ende("KI_PRUEFER");
          return antwortPruefen({ status: "rueckfall", auftragId, kennzeichnung: kennzeichnung(false),
            rueckfall: { code: "KI_PRUEFER", text: RUECKFALL_TEXTE.KI_PRUEFER } });
        }
        uebersetzt = ergebnis;
      } else {
        try {
          uebersetzt = rueckuebersetzen({ ergebnis, karte: aliasKarte, sitzung, funktion: anfrage.funktion, bestand });
        } catch {
          ende("KI_PRUEFER");
          return antwortPruefen({ status: "rueckfall", auftragId, kennzeichnung: kennzeichnung(false),
            rueckfall: { code: "KI_PRUEFER", text: RUECKFALL_TEXTE.KI_PRUEFER } });
        }
      }
      const fertig = { status: "fertig", auftragId, kennzeichnung: kennzeichnung(true), ergebnis: uebersetzt, ...(ctxId ? { ctxId } : {}) };
      const v = pruefeAntwort(fertig);
      if (!v.ok) {
        ende("KI_PRUEFER");
        return antwortPruefen({ status: "rueckfall", auftragId, kennzeichnung: kennzeichnung(false),
          rueckfall: { code: "KI_PRUEFER", text: RUECKFALL_TEXTE.KI_PRUEFER } });
      }
      ausgeliefert = true;
      ende("ok");
      return Object.freeze(fertig);
    } catch (e) {
      if (!gemeldet) abgelehnt(sitzung, anfrage.funktion, e && typeof e.code === "string" ? e.code : "KI_INTERN", "ausnahme");
      throw e;
    } finally {
      if (takt) clearInterval(takt);
      /* G13: ein Adapter, der Frist/Abbruch überlebt, hält seinen Platz, bis er wirklich endet. */
      const offen = ausstehend.filter((x) => !x.fertig).map((x) => x.p);
      const gebuchteCreditsFinal = gedeckt ? gedeckt.credits : beleg.credits;
      const erstattungsCreditsFinal = verbraucht && !ausgeliefert && rueckbuchungBeiFehler ? gebuchteCreditsFinal : 0;
      try {
        limits.abschliessen(beleg, {
          verbraucht,
          spaeter: offen.length ? Promise.allSettled(offen) : undefined,
          kostenMikroEuro: verbraucht && !kostenUnbekannt && !offen.length ? kostenIstSumme : undefined,
          gedeckt: verbraucht && gedeckt ? gedeckt : undefined,
          ...(erstattungsCreditsFinal > 0 ? { nurCreditsZurueck: erstattungsCreditsFinal } : {}),
        });
        await limits.dauerhaft(beleg, zeiten.zaehlerMs);
      } catch { /* primären Rückgabewert oder Fehler nie überdecken */ }
      if (pilotReservierungId !== null && pilotBudgetSteuerung) {
        const pilotResId = pilotReservierungId;
        pilotReservierungId = null;
        const pilotVorTransport = !verbraucht;
        const pilotStatus = pilotVorTransport ? "vor_transport" : (ausgeliefert ? "ok" : "fehler");
        const pilotCreditsFinal = pilotVorTransport ? 0 : Math.max(0, gebuchteCreditsFinal - erstattungsCreditsFinal);
        const pilotErstattetFinal = pilotVorTransport ? 0 : erstattungsCreditsFinal;
        const pilotUnbekannt = pilotVorTransport
          ? false
          : (kostenUnbekannt || offen.length > 0 || !Number.isSafeInteger(kostenIstSumme) || kostenIstSumme < 0);
        const pilotMikroFinal = pilotVorTransport
          ? 0
          : (!pilotUnbekannt ? kostenIstSumme : undefined);
        const pilotGedecktMikro = pilotVorTransport
          ? 0
          : (gedeckt ? gedeckt.kostenMax : Math.max(pilotReserviertMikroEuro, beleg.kostenMax));
        // BUG-15: `pilotAbr?.ok === true` prüfen, begrenzt wiederholen (inkl. erwarteterMonat)
        // und Fehlschlag strukturiert auditieren + markieren.
        let erwarteterMonat = pilotReservierungMonat;
        let pilotAbr = null;
        let abrErfolg = false;
        for (let versuch = 0; versuch < 3; versuch += 1) {
          try {
            pilotAbr = await pilotBudgetSteuerung.abrechnen({
              raum: sitzung.bestand,
              mandantId: pilotMandantId,
              reservierungId: pilotResId,
              funktion: anfrage.funktion,
              tatsaechlichCredits: pilotCreditsFinal,
              erstatteteCredits: pilotErstattetFinal,
              tatsaechlichMikroEuro: pilotMikroFinal,
              bekannteKostenMikroEuro: pilotVorTransport ? 0 : bekannteKostenSumme,
              gedecktMikroEuro: pilotGedecktMikro,
              versuchAnzahl: pilotVorTransport ? 0 : aufrufeGesamt,
              kostenUnbekannt: pilotUnbekannt,
              status: pilotStatus,
              ...(erwarteterMonat ? { erwarteterMonat } : {}),
              jetzt: jetzt(),
            });
            if (pilotAbr && pilotAbr.ok === true) {
              abrErfolg = true;
              break;
            }
            if (pilotAbr && typeof pilotAbr.erwarteterMonat === "string") {
              erwarteterMonat = pilotAbr.erwarteterMonat;
            }
          } catch {
            pilotAbr = null;
          }
          if (versuch < 2) {
            try { await schlafen(25 * (versuch + 1)); } catch { /* weiter */ }
          }
        }
        if (abrErfolg && pilotAbr && Array.isArray(pilotAbr.warnungenNeu) && pilotAbr.warnungenNeu.length > 0
          && typeof pilotBudgetSteuerung.warnungHaken === "function") {
          try {
            await pilotBudgetSteuerung.warnungHaken(pilotAbr.warnungenNeu);
          } catch { /* Warnungshaken stört nie Rückgabe oder Fehler */ }
        }
        if (!abrErfolg) {
          audit.melden({
            art: "ki.abgelehnt",
            funktion: anfrage.funktion,
            rolle: sitzung.rolle,
            ergebnis: "KI_KONTINGENT",
            grund: "pilot_abrechnung_offen",
            betrieb: betriebId,
          });
          if (typeof pilotBudgetSteuerung.ausstehendMerken === "function") {
            try {
              await pilotBudgetSteuerung.ausstehendMerken({
                raum: sitzung.bestand,
                mandantId: pilotMandantId,
                reservierungId: pilotResId,
                funktion: anfrage.funktion,
                status: pilotStatus,
                erwarteterMonat,
                grund: pilotAbr && typeof pilotAbr.grund === "string" ? pilotAbr.grund : "ausnahme",
                jetzt: jetzt(),
              });
            } catch { /* Marker darf primäre Antwort nie überdecken */ }
          }
        }
      }
      if (aufrufProtokollSenke && versuchProtokolle.length > 0) {
        const finaleCredits = verbraucht ? Math.max(0, gebuchteCreditsFinal - erstattungsCreditsFinal) : 0;
        if (finaleCredits > 0) {
          let zielIdx = -1;
          for (let i = versuchProtokolle.length - 1; i >= 0; i -= 1) {
            if (versuchProtokolle[i].status === "ok") { zielIdx = i; break; }
          }
          if (zielIdx < 0) zielIdx = versuchProtokolle.length - 1;
          versuchProtokolle[zielIdx].creditsVerbraucht = finaleCredits;
        }
        try {
          await Promise.allSettled(
            versuchProtokolle.map((ev) => Promise.resolve().then(() => aufrufProtokollSenke(Object.freeze(ev)))),
          );
        } catch { /* Verbrauchsprotokoll stört nie Rückgabe oder Fehler */ }
      }
      alarmieren(betriebKey);
    }
  }

  /** I15 degradierter Modus: Kosten-/Limit-Ablehnung wird zur Rückfall-Antwort (deterministische Kernfunktion bleibt),
      keine Ausnahme nach außen. Notschalter, Pausierung und Fehler der Anfrage behalten ihre eigenen Wege (Ausnahme). */
  const DEGRADIERT = new Set(["KI_LIMIT", "KI_KONTINGENT", "KI_GROESSE"]);
  async function ausfuehrenDegradiert(sitzung, anfrage) {
    try {
      return await ausfuehren(sitzung, anfrage);
    } catch (e) {
      if (!(e instanceof GatewayFehler) || !DEGRADIERT.has(e.code) || !RUECKFALL_TEXTE[e.code]) throw e;
      return antwortPruefen({ status: "rueckfall", auftragId: zufallId(), kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
        rueckfall: { code: e.code, text: RUECKFALL_TEXTE[e.code] } });
    }
  }

  /**
   * Vorabanzeige (I-3): was eine Funktion kostet (Startstufe, Höchstwert der Kette), was bleibt und ob eine Freigabe
   * nötig ist. Prüft Schalter, Rolle und Freigabe der Funktion wie die Ausführung; bucht nichts, ruft nichts auf.
   */
  async function vorab(sitzung, { funktion } = /** @type {any} */ ({})) {
    const { kette, fLimit } = vorpruefen(sitzung, { funktion, eingabe: {} }, { ohneEingabe: true });
    let bestand;
    try {
      bestand = await o.ladeBestand(sitzung.bestand);
    } catch (e) {
      abgelehnt(sitzung, funktion, e && typeof e.code === "string" ? e.code : "KI_INTERN", "ausnahme");
      throw e;
    }
    const idx = betriebIndexAusSitzung(sitzung, bestand);
    if (idx === null) {
      abgelehnt(sitzung, funktion, "KI_NICHT_GEFUNDEN", "betrieb");
      throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
    }
    const credits = creditsFuerStufe(kette[0]);
    const betriebKey = `${sitzung.bestand}|${idx}`;
    const kStart = kostenMax(kette[0], { maxEingabeTokens: fLimit.maxEingabeTokens, maxAusgabeTokens: effektiveAusgabeMaxFuer(funktion, fLimit) });
    // BUG-1: Pilot-Restcredits / -Warnstufe im Vorab zurückgeben (ohne interne EUR-Werte).
    if (pilotBudgetSteuerung && credits > 0) {
      const mandant = bestand.mandanten[idx];
      const mandantId = mandant && mandant.id !== undefined && mandant.id !== null ? String(mandant.id).trim() : "";
      const aktMonat = berlinDatum(jetzt()).slice(0, 7);
      const mPilot = mandantId ? mandantPilotStatusAuswerten(mandant, mandantId, aktMonat, kiBuchungAuswertenFn) : { status: "ungueltig", bezahltTarifAktiv: false };
      if (mPilot.status === "ungueltig") {
        return Object.freeze({
          credits,
          creditsHoechstens: creditsFuerStufe(kette[kette.length - 1]),
          rest: 0,
          restNach: 0,
          warnstufeNach: 100,
          bestaetigen: credits >= BESTAETIGUNG_AB_CREDITS,
          moeglich: false,
          grund: "pilot_budget",
          pilot: true,
        });
      }
      if (typeof pilotBudgetSteuerung.statusPruefen === "function" && mandantId) {
        let pr;
        try {
          pr = await pilotBudgetSteuerung.statusPruefen({ raum: sitzung.bestand, mandantId, mandant, jetzt: jetzt() });
        } catch {
          pr = null;
        }
        if (!pr || pr.ok !== true) {
          return Object.freeze({
            credits,
            creditsHoechstens: creditsFuerStufe(kette[kette.length - 1]),
            rest: 0,
            restNach: 0,
            warnstufeNach: 100,
            bestaetigen: credits >= BESTAETIGUNG_AB_CREDITS,
            moeglich: false,
            grund: "pilot_budget",
            pilot: true,
          });
        }
        const pilotWirkt = pr.istPilot === true && !(mPilot.status === "kein_pilot" && mPilot.bezahltTarifAktiv === true);
        if (pilotWirkt) {
          const ks = pr.kundenStand && typeof pr.kundenStand === "object" ? pr.kundenStand : null;
          const rest = ks && Number.isSafeInteger(ks.restCredits) && ks.restCredits >= 0 ? ks.restCredits : 0;
          const zugewiesen = ks && Number.isSafeInteger(ks.zugewiesenCredits) && ks.zugewiesenCredits >= 0 ? ks.zugewiesenCredits : 0;
          const verbraucht = ks && Number.isSafeInteger(ks.verbrauchtCredits) && ks.verbrauchtCredits >= 0 ? ks.verbrauchtCredits : 0;
          const restNach = Math.max(0, rest - credits);
          const moeglich = pr.aktiv === true && rest >= credits;
          let warnstufeNach = 0;
          if (zugewiesen > 0) {
            const neuVerbr = verbraucht + credits;
            for (const w of PILOT_BUDGET_STANDARD_BE24.warnstufen) {
              if (BigInt(neuVerbr) * 100n >= BigInt(zugewiesen) * BigInt(w)) warnstufeNach = w;
            }
          } else {
            warnstufeNach = 100;
          }
          if (!moeglich && warnstufeNach < 100) warnstufeNach = Math.max(warnstufeNach, ks?.warnstufe ?? 0);
          return Object.freeze({
            credits,
            creditsHoechstens: creditsFuerStufe(kette[kette.length - 1]),
            rest,
            restNach,
            warnstufeNach,
            bestaetigen: credits >= BESTAETIGUNG_AB_CREDITS,
            moeglich,
            ...(moeglich ? {} : { grund: pr.status || "pilot_budget" }),
            pilot: true,
          });
        }
      }
    }
    return Object.freeze({ ...limits.vorab(betriebKey, credits, kStart ?? 0), creditsHoechstens: creditsFuerStufe(kette[kette.length - 1]) });
  }

  return Object.freeze({ ausfuehren, ausfuehrenDegradiert, vorab });
}

/** Letzte Absicherung: auch die Rückfall-Antwort besteht das Schema oder es gibt einen internen Fehler. */
function antwortPruefen(a) {
  if (!pruefeAntwort(a).ok) throw new KiFehler("KI_INTERN", "Antwort ungültig.");
  return Object.freeze(a);
}
