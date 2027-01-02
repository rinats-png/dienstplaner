/* ==========================================================================
   BETREIBER-HANDLER: INTELLIGENCE – KOSTEN & VERBRAUCH (auto-geladen über server.mjs)

   Alle 8 ausschließlich für reguläre Betreiber-Sitzungen mit 2FA bestimmten
   Endpunkte unter eigenem Betreiber-Präfix `/api/betreiber/ki-kosten/*`:
     GET  /api/betreiber/ki-kosten/uebersicht?zeitraum=&von=&bis=&kategorie=
     GET  /api/betreiber/ki-kosten/kunden?zeitraum=&suche=&tarif=&warnstatus=&sort=&richtung=
     GET  /api/betreiber/ki-kosten/kunden/:mandantId?zeitraum=&von=&bis=
     POST /api/betreiber/ki-kosten/simulation
     POST /api/betreiber/ki-kosten/google-import
     POST /api/betreiber/ki-kosten/guthaben-stand
     POST /api/betreiber/ki-kosten/praxistest-budget
     GET  /api/betreiber/ki-kosten/export?format=json|csv&zeitraum=

   Schranken (fail closed, § 11):
   - Auto-loaded über `server.mjs` (`export default` + `config.path`).
   - Strikt keine Importe aus dem externen Sprachmodell-Verbindungsmodul.
   - Ausschließlich `arbeitssitzungLesen`; kein Lesen fremder Kundenräume.
   - 401 ohne Sitzung oder bei `s.zweifaktor !== true` (Sitzung wird beendet).
   - 403 bei Nicht-Betreiberrolle oder Sonderzugängen (`demo`, `nurSicherung`,
     `intelligence`, `platzhalter`, `support`).
   - POST erfordert `herkunftErlaubt(req)` (403), Byte-Limit (413), `zuTief` (400),
     frische Sitzung (< 20 Min., 401) sowie `betreiberFaktorFrisch` für
     mutierende Aktionen (`/google-import` bei `modus === "uebernehmen"`,
     `/guthaben-stand`, `/praxistest-budget`).
   - Rate-Limit via `bremse("auskunft", kennungPerson(s))`.
   - Kopfzeilen: `cache-control: no-store`, `x-content-type-options: nosniff`.
   - Strikte Regex-Weißliste für `mandantId`, Pfad-Traversal-/Injektionsschutz.
   - CSV-Export neutralisiert Formel-Injektionen (`=`, `+`, `-`, `@`, `\t`, `\r`).
   - Rekursive Ausgabebereinigung: keine Prompts, Antworttexte, Klarnamen,
     Schicht-/Gesundheitsdaten, API-Schlüssel, Projekt-IDs oder Tokens.
   - Audit-Protokollierung (`protokoll("ki-kosten", ...)`) für Importe,
     Guthaben-Updates, Exporte, Simulationen und abgewiesene Zugriffe.

   Erwartete Monitoring-Module unter `server/lib/intelligence/monitoring/*.mjs`
   (lazy geladen oder via `deps` injiziert; fehlende Module liefern 503):
   - `verbrauch-speicher.mjs` (`verbrauchSpeicher`):
       `verbrauchsUebersichtLesen({ store, zeitraum, von, bis, kategorie, jetzt })`
       `verbrauchsEintraegeFuerMandant({ store, mandantId, zeitraum, von, bis, jetzt })`
       `verbrauchsExportLesen({ store, zeitraum, von, bis, jetzt })`
   - `kunden-zuordnung.mjs` (`kundenZuordnung`):
       `kundenKostenListe({ store, verbrauch, zeitraum, suche, tarif, warnstatus, sort, richtung, jetzt })`
       `kundenKostenDetail({ store, mandantId, verbrauch, zeitraum, von, bis, jetzt })`
   - `wirtschaftlichkeit.mjs` (`wirtschaftlichkeit`):
       `wirtschaftlichkeitBerechnen({ uebersicht, kunden, budgetStatus, jetzt })`
       `simulationBerechnen({ eingabe, basisDaten, jetzt })`
   - `google-abgleich.mjs` (`googleAbgleich`):
       `googleBillingImportVorschau({ store, csv, format, zeitraum, unterSperre, jetzt })`
       `googleBillingImportUebernehmen({ store, importId, vorschauBestaetigt, csv, format, zeitraum, unterSperre, jetzt })`
       `googleAbgleichStatusLesen({ store, zeitraum, von, bis, jetzt })`
   - `guthaben-status.mjs` (`guthabenStatus`):
       `guthabenStatusLesen({ store, env, jetzt })`
       `guthabenStandAktualisieren({ store, eingabe, env, unterSperre, jetzt })`
   - `budget-ueberwachung.mjs` (`budgetUeberwachung`):
       `budgetUeberwachungAuswerten({ store, verbrauch, kunden, guthaben, env, jetzt })`
   - `praxistest-budget.mjs` (`praxistestBudget`):
       `praxistestStatusLesen({ store, guthaben, budgetStatus, env, jetzt })`
       `praxistestAktionAusfuehren({ store, aktion, eingabe, env, unterSperre, jetzt })`
   ========================================================================== */

import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { herkunftErlaubt, bremse, kennungPerson, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import { qaBetreiberRaum, qaRaumMandanten } from "../lib/qa-raum.mjs";
import { betriebstag, kalendertagEcht } from "../lib/betriebszeit.mjs";
import { geminiLaufzeitStatus } from "../lib/intelligence/transport/gemini-status.mjs";
import { MIKRO_JE_EURO } from "../lib/intelligence/credits-vorgaben.mjs";
import { istProduktion } from "../lib/umgebung.mjs";
import { qaModusAktiv } from "../lib/qa-raum.mjs";
import { createHash, randomBytes } from "node:crypto";
import { sendePush } from "../lib/webpush.mjs";
import { historieAendern } from "../lib/alarm-historie.mjs";
import { einmalZustellen } from "../lib/op09-zustellreferenz.mjs";
import {
  PILOT_ANFRAGE_ENTSCHEIDUNGEN,
  PILOT_ANFRAGEN_LOCK,
  PILOT_BETREIBER_AKTIONEN,
  PILOT_KONFIG_LOCK,
  kanalZustandAusErgebnis,
  pilotBetriebLock,
  pilotBudgetAbgleichen,
  pilotBudgetAlleAbgleichen,
  pilotBudgetBetreiberAktion,
  pilotBudgetDetailErgebnis,
  pilotBudgetExportDaten,
  pilotBudgetKonfigAktualisieren,
  pilotBudgetUebersicht,
  pilotBudgetVerwaisteReservierungenBereinigen,
  pilotNachbewilligungEntscheiden,
  pilotWarnungenBearbeiten,
} from "../lib/intelligence/monitoring/pilot-budget.mjs";
import { kanaeleSender, kundenAdressenAusStore } from "../lib/alarm-kanaele.mjs";

export const KI_KOSTEN_BASIS = "/api/betreiber/ki-kosten";
export const KI_KOSTEN_SPERR_RAUM = "@ki-kosten-monitoring";

const SICHERE_KOPFZEILEN = Object.freeze({
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});

const FRISCH_MS = 20 * 60 * 1000;
const ZEITRAUM_MAX_TAGE = 3660;
const MAX_BODY_SIMULATION_BYTES = 16 * 1024;
const MAX_BODY_GUTHABEN_BYTES = 8 * 1024;
const MAX_BODY_IMPORT_BYTES = 1024 * 1024;
const MAX_CSV_ZEICHEN = 900 * 1024;
const MAX_EURO_BETRAG = 1_000_000;
const MAX_SANIER_TIEFE = 24;

const MANDANT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const KATEGORIE_RE = /^[A-Za-z0-9_-]{1,32}$/;
const TARIF_RE = /^[a-z0-9_-]{1,32}$/;
const IMPORT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;
const DEZIMAL_RE = /^\d+(?:\.\d{1,6})?$/;

const ERLAUBTE_ZEITRAEUME = new Set([
  "heute", "gestern", "7d", "7tage", "30d", "30tage", "monat", "vormonat", "quartal", "jahr", "individuell", "benutzerdefiniert", "alle",
]);
const ERLAUBTE_WARNSTATUS = new Set([
  "", "alle", "ok", "gruen", "hinweis", "gelb", "warnung", "rot", "kritisch", "gesperrt", "ueberschritten",
  "75", "90", "100", "negativ_db", "nicht_gebucht",
]);
const ERLAUBTE_SORT = new Set([
  "kosten", "umsatz", "deckungsbeitrag", "marge", "credits", "aufrufe",
  "auslastung", "mandantId", "tarif", "warnstatus", "name",
  "kundennummer", "betrieb", "vertrag", "preisNettoEuro", "addOns",
  "creditsGebucht", "creditsVerbraucht", "creditsRest", "creditsProzent",
  "apiBudgetEuro", "kalkulierteKostenEuro", "reserviertEuro", "budgetRestEuro",
  "budgetProzent", "trend", "deckungsbeitragEuro", "letzteNutzung", "prognoseEuro",
]);
const ERLAUBTE_IMPORT_FORMATE = new Set(["csv", "bigquery", "json"]);
const VERBOTENE_JSON_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const VERBOTENE_RUMPF_SCHLUESSEL = new Set([
  "rolle", "zweifaktorStatus", "admin", "sitzung", "bestand", "raum", "demo", "support",
  "nurSicherung", "intelligence", "platzhalter",
]);
const SENSIBLE_AUSGABE_SCHLUESSEL = new Set([
  "prompt", "prompts", "systemprompt", "antwort", "antworttext", "rohtext",
  "completion", "content", "inhalt", "freitext", "nachricht", "nachrichten",
  "klarname", "klarnamen", "vorname", "nachname", "mitarbeitername", "personalname",
  "email", "mail", "telefon", "mobil", "adresse", "dienstplan", "schicht", "schichten",
  "abwesenheit", "abwesenheitsgrund", "krank", "krankheit", "gesundheit", "diagnose",
  "apikey", "api_key", "schluessel", "apikeywert", "token", "secret", "passwort",
  "password", "privatekey", "private_key", "clientemail", "client_email",
  "serviceaccount", "projektid", "projekt_id", "zweifaktor", "totp",
  "centric_ki_anbieter_schluessel", "centric_gemini_projekt", "csvroh", "rohdaten",
]);
const GEHEIM_TEXT_RE = /(?:AIza[0-9A-Za-z_-]{20,}|(?<![A-Za-z0-9])sk-[0-9A-Za-z_-]{16,}|gh[pousr]_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|[Bb][Ee][Aa][Rr][Ee][Rr]\s+[A-Za-z0-9._~+/=-]{12,})/;

const MONITORING_MODULE = Object.freeze({
  verbrauchSpeicher: "verbrauch-speicher.mjs",
  kundenZuordnung: "kunden-zuordnung.mjs",
  wirtschaftlichkeit: "wirtschaftlichkeit.mjs",
  googleAbgleich: "google-abgleich.mjs",
  guthabenStatus: "guthaben-status.mjs",
  budgetUeberwachung: "budget-ueberwachung.mjs",
  praxistestBudget: "praxistest-budget.mjs",
});

const ERLAUBTE_PRAXISTEST_AKTIONEN = new Set([
  "vorbereiten", "aktivieren", "phase", "beenden", "zuruecksetzen",
]);
const PRAXISTEST_PHASEN = ["erstlauf", "wiederholung", "belastungstest"];
const PRAXISTEST_PHASEN_ERLAUBT = new Set(PRAXISTEST_PHASEN);
const PRAXISTEST_LAUF_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PRAXISTEST_MANDANT_PRAEFIX_RE = /^pt-[a-z0-9][a-z0-9_-]{1,50}$/;
const PRAXISTEST_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const PRAXISTEST_MAX_DAUER_STUNDEN = 72;
const PRAXISTEST_MAX_MIKRO = 70_000_000;
const PRAXISTEST_MAX_ERLAUBTE_MANDANTEN = 500;
const PRAXISTEST_GRUND_MAX = 300;
const PILOT_ANFRAGE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;
const PILOT_TEXT_MAX_GRUND = 500;
const PILOT_TEXT_MAX_KOMMENTAR = 1000;
const PILOT_MAX_CREDITS = 100_000_000;
const PILOT_MAX_MIKRO_EURO = 1_000_000_000_000;
const PILOT_BETREIBER_AKTIONEN_SET = new Set(PILOT_BETREIBER_AKTIONEN);
const PILOT_ANFRAGE_ENTSCHEIDUNGEN_SET = new Set(PILOT_ANFRAGE_ENTSCHEIDUNGEN);
const PILOT_KONFIG_ERLAUBTE_KEYS = new Set([
  "standardCredits",
  "standardKostenLimitMikroEuro",
  "globalesMonatsLimitMikroEuro",
  "gesamtBetriebsLimitMikroEuro",
  "zugewiesenePilotFinanzierungMikroEuro",
  "globalPausiert",
  "begruendung",
  "zweifaktor",
]);
const PILOT_AKTION_ERLAUBTE_KEYS = new Set([
  "raum",
  "mandantId",
  "aktion",
  "credits",
  "kostenLimitMikroEuro",
  "grund",
  "zweifaktor",
]);
const PILOT_ENTSCHEIDUNG_ERLAUBTE_KEYS = new Set([
  "anfrageId",
  "entscheidung",
  "bewilligteCredits",
  "bewilligteKostenLimitErhoehungMikroEuro",
  "kommentarKunde",
  "internVermerk",
  "begruendung",
  "zweifaktor",
]);
const PILOT_ABGLEICHEN_ERLAUBTE_KEYS = new Set([
  "raum",
  "mandantId",
  "monat",
  "zweifaktor",
]);
const PILOT_CSV_SPALTEN = Object.freeze([
  "raum",
  "mandantId",
  "unternehmensName",
  "pilotNummer",
  "pilotBeginn",
  "pilotEnde",
  "verbleibendeTage",
  "abgelaufen",
  "pausiert",
  "sperrgrund",
  "zugewiesenCredits",
  "verbrauchtCredits",
  "reserviertCredits",
  "restCredits",
  "kostenLimitMikroEuro",
  "verbrauchtMikroEuro",
  "reserviertMikroEuro",
  "restMikroEuro",
  "kostenLimitEuro",
  "verbrauchtEuro",
  "warnstufe",
  "erschoepft",
  "erschoepfungsGrund",
  "erfolgAufrufe",
  "fehlerAufrufe",
  "letzteNutzungAm",
]);

class ModulFehler extends Error {
  constructor(status, code, nachricht) {
    super(nachricht);
    this.status = status;
    this.code = code;
  }
}

const jsonAntwort = (daten, status = 200, extraKopf = {}) => new Response(JSON.stringify(daten), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    ...SICHERE_KOPFZEILEN,
    ...extraKopf,
  },
});

const standardSitzungStore = () => getStore({ name: "centric", consistency: "strong" });
const standardKiStore = () => getStore({ name: "centric-ki-lauf", consistency: "strong" });

function jetztMsAus(deps) {
  if (deps && typeof deps.jetzt === "function") {
    const wert = deps.jetzt();
    if (Number.isFinite(wert)) return wert;
  }
  return Date.now();
}

const sitzungFrisch = (s, jetztMs) => !!(
  s && Number.isFinite(s.seit) && s.seit <= jetztMs + 5000 && jetztMs - s.seit < FRISCH_MS
);

const neuAnmeldenAntwort = () => jsonAntwort(
  { fehler: "Bitte neu anmelden.", code: "SITZUNG_NICHT_FRISCH", neuAnmelden: true },
  401,
);

function auditSchreiben(deps, kennung, ausgang, zusatz, wer) {
  const fn = (deps && typeof deps.protokollFn === "function") ? deps.protokollFn : protokoll;
  return Promise.resolve(fn("ki-kosten", kennung, ausgang, zusatz, wer)).catch(() => {
    console.error("[ki-kosten] audit-protokoll konnte nicht geschrieben werden");
  });
}

function urlAusReq(req) {
  try {
    return new URL(req.url);
  } catch {
    return null;
  }
}

function envAus(deps) {
  return (deps && deps.env && typeof deps.env === "object") ? deps.env : process.env;
}

async function qaLeseKontext(auth, deps) {
  const qaRaum = qaBetreiberRaum(auth.sitzung, envAus(deps));
  if (!qaRaum) return null;
  const allowedMandantIds = await qaRaumMandanten(auth.sitzungStore, qaRaum);
  return { raum: qaRaum, allowedMandantIds };
}

async function qaSchreibsperrePruefen(auth, deps, aktion) {
  if (!qaBetreiberRaum(auth.sitzung, envAus(deps))) return null;
  await auditSchreiben(deps, auth.kennung, "abgewiesen", `${aktion}: QA-Raum schreibgesperrt`, { rolle: auth.sitzung.rolle });
  return jsonAntwort(
    { fehler: "Schreibzugriff im gebundenen QA-Datenraum gesperrt.", code: "QA_RAUM_SCHREIBGESPERRT" },
    403,
  );
}

function ausgabeBereinigen(wert, tiefe = 0) {
  if (tiefe > MAX_SANIER_TIEFE) return null;
  if (wert === null || wert === undefined) return wert;
  if (typeof wert === "boolean" || typeof wert === "number") {
    return typeof wert === "number" && !Number.isFinite(wert) ? null : wert;
  }
  if (typeof wert === "string") {
    return GEHEIM_TEXT_RE.test(wert) ? "[ENTFERNT]" : wert;
  }
  if (Array.isArray(wert)) {
    return wert.map((eintrag) => ausgabeBereinigen(eintrag, tiefe + 1));
  }
  if (typeof wert === "object") {
    const aus = {};
    for (const [k, v] of Object.entries(wert)) {
      const kNorm = k.toLowerCase();
      if (VERBOTENE_JSON_SCHLUESSEL.has(kNorm) || SENSIBLE_AUSGABE_SCHLUESSEL.has(kNorm)) continue;
      aus[k] = ausgabeBereinigen(v, tiefe + 1);
    }
    return aus;
  }
  return null;
}

/** CSV-Zelle mit Formelinjektionsschutz (OWASP: `=`, `+`, `-`, `@`, `\t`, `\r`). */
export function csvZelleSicher(wert) {
  if (typeof wert === "number") return Number.isFinite(wert) ? String(wert) : "";
  const roh = wert === null || wert === undefined ? "" : String(wert);
  const bereinigt = GEHEIM_TEXT_RE.test(roh) ? "[ENTFERNT]" : roh;
  const sicher = /^(?:[\s\p{Cc}\p{Cf}"]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|[\s\p{Cc}\p{Cf}"]*[\t\r])/u.test(bereinigt)
    ? `'${bereinigt}`
    : bereinigt;
  if (/[",;\t\r\n]/.test(sicher)) return `"${sicher.replace(/"/g, '""')}"`;
  return sicher;
}

function sichererExportDateiname(roh, ersatz) {
  const s = String(roh || "")
    .replace(/[\r\n\0"/\\]+/g, "-")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
  return s || ersatz;
}

function verboteneSchluesselVorhanden(wert, tiefe = 0) {
  if (tiefe > MAX_SANIER_TIEFE || !wert || typeof wert !== "object") return false;
  if (Array.isArray(wert)) {
    return wert.some((e) => verboteneSchluesselVorhanden(e, tiefe + 1));
  }
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_JSON_SCHLUESSEL.has(k)) return true;
    if (verboteneSchluesselVorhanden(wert[k], tiefe + 1)) return true;
  }
  return false;
}

function pfadVerdaechtig(rohPfad) {
  return /[%\\\0\r\n]|\/\/|\.\./.test(rohPfad);
}

function rohPfadAusUrl(rohUrl) {
  if (typeof rohUrl !== "string") return "";
  const ohneSchema = rohUrl.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]*/, "");
  return ohneSchema.split(/[?#]/, 1)[0];
}

function datumTageDifferenz(von, bis) {
  const a = Date.parse(`${von}T00:00:00.000Z`);
  const b = Date.parse(`${bis}T00:00:00.000Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.POSITIVE_INFINITY;
  return Math.round((b - a) / 86_400_000);
}

function zeitraumParameterPruefen(searchParams, { mitKategorie = false } = {}) {
  const zeitraumRoh = searchParams.get("zeitraum");
  const zeitraum = zeitraumRoh === null || zeitraumRoh === "" ? "monat" : zeitraumRoh.trim();
  if (!ERLAUBTE_ZEITRAEUME.has(zeitraum) && !MONAT_RE.test(zeitraum)) {
    return { fehler: "Ungültiger Zeitraum." };
  }
  const vonRoh = searchParams.get("von");
  const bisRoh = searchParams.get("bis");
  const von = vonRoh === null || vonRoh === "" ? null : vonRoh.trim();
  const bis = bisRoh === null || bisRoh === "" ? null : bisRoh.trim();
  if (von !== null && !kalendertagEcht(von)) return { fehler: "Ungültiges Startdatum (JJJJ-MM-TT)." };
  if (bis !== null && !kalendertagEcht(bis)) return { fehler: "Ungültiges Enddatum (JJJJ-MM-TT)." };
  if (von !== null && bis !== null) {
    if (von > bis) return { fehler: "Startdatum darf nicht nach dem Enddatum liegen." };
    if (datumTageDifferenz(von, bis) > ZEITRAUM_MAX_TAGE) return { fehler: "Zeitraum überschreitet 10 Jahre." };
  }
  let kategorie = null;
  if (mitKategorie) {
    const katRoh = searchParams.get("kategorie");
    if (katRoh !== null && katRoh !== "") {
      const k = katRoh.trim();
      if (!KATEGORIE_RE.test(k)) return { fehler: "Ungültige Kategorie." };
      kategorie = k;
    }
  }
  return { zeitraum, von, bis, kategorie };
}

function kundenFilterPruefen(searchParams) {
  const zr = zeitraumParameterPruefen(searchParams, { mitKategorie: true });
  if (zr.fehler) return zr;
  const sucheRoh = searchParams.get("suche");
  let suche = "";
  if (sucheRoh !== null && sucheRoh !== "") {
    if (sucheRoh.length > 80) return { fehler: "Suchbegriff ist zu lang." };
    suche = sucheRoh.replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  }
  const tarifRoh = searchParams.get("tarif");
  let tarif = "";
  if (tarifRoh !== null && tarifRoh !== "") {
    const t = tarifRoh.trim().toLowerCase();
    if (!TARIF_RE.test(t)) return { fehler: "Ungültiger Tariffilter." };
    tarif = t;
  }
  const warnRoh = searchParams.get("warnstatus");
  const warnstatus = warnRoh === null ? "" : warnRoh.trim().toLowerCase();
  if (!ERLAUBTE_WARNSTATUS.has(warnstatus)) return { fehler: "Ungültiger Warnstatus." };
  const sortRoh = searchParams.get("sort");
  const sort = sortRoh === null || sortRoh === "" ? "kosten" : sortRoh.trim();
  if (!ERLAUBTE_SORT.has(sort)) return { fehler: "Ungültiges Sortierfeld." };
  const richtungRoh = searchParams.get("richtung");
  const richtung = richtungRoh === null || richtungRoh === "" ? "desc" : richtungRoh.trim().toLowerCase();
  if (richtung !== "asc" && richtung !== "desc") return { fehler: "Ungültige Sortierrichtung." };
  return { ...zr, suche, tarif, warnstatus, sort, richtung };
}

function dezimalZahlPruefen(wert, { min = 0, max = MAX_EURO_BETRAG, erforderlich = false } = {}) {
  if (wert === undefined || wert === null || wert === "") {
    return erforderlich ? { ok: false } : { ok: true, wert: undefined };
  }
  if (typeof wert === "number") {
    if (!Number.isFinite(wert) || wert < min || wert > max) return { ok: false };
    return { ok: true, wert };
  }
  if (typeof wert === "string") {
    const s = wert.trim();
    if (!DEZIMAL_RE.test(s)) return { ok: false };
    const n = Number(s);
    if (!Number.isFinite(n) || n < min || n > max) return { ok: false };
    return { ok: true, wert: n };
  }
  return { ok: false };
}

function sichererBudgetStatus(deps, jetztMs) {
  const env = (deps && deps.env && typeof deps.env === "object") ? deps.env : process.env;
  return geminiLaufzeitStatus(env, () => jetztMs);
}

const ANRECHENBARKEIT_ERLAUBT = new Set([
  "ungeprueft", "anrechenbar", "nicht_anrechenbar", "eingeschraenkt", "teilweise",
]);
const QUELLE_RE = /^[A-Za-zÄÖÜäöüß0-9_.:/\s,()\-+]{1,120}$/;

async function monitoringModulLaden(name, deps) {
  if (deps && Object.hasOwn(deps, name)) {
    const inj = deps[name];
    if (!inj) throw new ModulFehler(503, "MODUL_NICHT_VERFUEGBAR", "Monitoring-Modul ist nicht verfügbar.");
    return inj;
  }
  const datei = MONITORING_MODULE[name];
  if (!datei) throw new ModulFehler(503, "MODUL_NICHT_VERFUEGBAR", "Monitoring-Modul ist unbekannt.");
  const dienstPfad = ["..", "lib", "intelligence", "monitoring", "ki-kosten-dienst.mjs"].join("/");
  try {
    const dienst = await import(/* @vite-ignore */ dienstPfad);
    if (dienst && Object.hasOwn(dienst, name) && dienst[name]) return dienst[name];
  } catch (e) {
    if (!(e && (e.code === "ERR_MODULE_NOT_FOUND" || e.code === "MODULE_NOT_FOUND"))) throw e;
  }
  const pfad = ["..", "lib", "intelligence", "monitoring", datei].join("/");
  try {
    return await import(/* @vite-ignore */ pfad);
  } catch (e) {
    if (e && (e.code === "ERR_MODULE_NOT_FOUND" || e.code === "MODULE_NOT_FOUND")) {
      throw new ModulFehler(503, "MODUL_NICHT_VERFUEGBAR", "Monitoring-Modul ist noch nicht verfügbar.");
    }
    throw e;
  }
}

function modulFehlerAntwort(e) {
  if (e instanceof ModulFehler) {
    return jsonAntwort({ fehler: e.message, code: e.code }, e.status);
  }
  if (e && typeof e === "object") {
    const status = Number(e.status);
    if (status === 400 || status === 404 || status === 409 || status === 422 || status === 503) {
      const code = typeof e.code === "string" && /^[A-Z0-9_]{2,64}$/.test(e.code) ? e.code : "KI_KOSTEN_FEHLER";
      const nachricht = status === 503
        ? "Kosten-Monitoring ist vorübergehend nicht verfügbar."
        : (typeof e.message === "string" && e.message.length <= 200 ? e.message : "Anfrage konnte nicht verarbeitet werden.");
      return jsonAntwort({ fehler: nachricht, code }, status);
    }
  }
  return jsonAntwort({ fehler: "Serverfehler." }, 500);
}

async function betreiberPruefen(req, deps, aktion) {
  const sitzungStore = (deps && deps.sitzungStore) || standardSitzungStore();
  const lesen = (deps && deps.sitzungPruefen) || ((r) => arbeitssitzungLesen(r, { store: sitzungStore }));
  const beenden = (deps && deps.sitzungBeendenFn) || sitzungBeenden;
  const ergebnis = await lesen(req);
  const s = ergebnis && ergebnis.sitzung;
  if (!s) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", `${aktion}: nicht angemeldet`);
    return { antwort: jsonAntwort({ fehler: "Nicht angemeldet." }, 401) };
  }
  const k = kennungPerson(s);
  if (s.rolle !== "betreiber") {
    await auditSchreiben(deps, k, "abgewiesen", `${aktion}: Rolle nicht zulässig`, { rolle: s.rolle });
    return { antwort: jsonAntwort({ fehler: "Nur für den Betreiber." }, 403) };
  }
  if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
    await auditSchreiben(deps, k, "abgewiesen", `${aktion}: Sonderzugang gesperrt`, { rolle: s.rolle });
    return { antwort: jsonAntwort({ fehler: "Keine Berechtigung." }, 403) };
  }
  if (s.zweifaktor !== true) {
    try {
      await beenden(merkmalAus(req));
    } catch {
      await auditSchreiben(deps, k, "fehler", `${aktion}: Sitzungsende fehlgeschlagen`, { rolle: s.rolle });
      return {
        antwort: jsonAntwort(
          { fehler: "Sitzung konnte nicht beendet werden. Bitte erneut anmelden." },
          503,
        ),
      };
    }
    await auditSchreiben(deps, k, "abgewiesen", `${aktion}: fehlender zweiter Faktor`, { rolle: s.rolle });
    return {
      antwort: jsonAntwort(
        { fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" },
        401,
      ),
    };
  }
  if (deps && deps.bremsePruefen === false) return { sitzung: s, sitzungStore, kennung: k };
  const bz = await ((deps && deps.bremseFn) || bremse)("auskunft", k);
  if (!bz.frei) {
    await auditSchreiben(deps, k, "abgewiesen", `${aktion}: Rate-Limit`, { rolle: s.rolle });
    return { antwort: zuVielAntwort(bz.wartet) };
  }
  return { sitzung: s, sitzungStore, kennung: k };
}

async function betreiberSchreibFaktorPruefen(auth, deps, code, aktion) {
  const s = auth.sitzung;
  const k = auth.kennung;
  if (s.zweifaktor !== true) {
    await auditSchreiben(deps, k, "abgewiesen", `${aktion}: Sitzung ohne zweiten Faktor`, { rolle: s.rolle });
    return jsonAntwort({
      fehler: "Diese Aktion erfordert eine Anmeldung mit zweitem Faktor und einen frischen Code aus der App.",
      zweifaktor: "einrichten",
    }, 403);
  }
  if (!sitzungFrisch(s, jetztMsAus(deps))) {
    await auditSchreiben(deps, k, "abgewiesen", `${aktion}: Sitzung nicht frisch`, { rolle: s.rolle });
    return neuAnmeldenAntwort();
  }
  const pruefer = (deps && typeof deps.betreiberFaktorFrischFn === "function")
    ? deps.betreiberFaktorFrischFn
    : betreiberFaktorFrisch;
  const faktor = await pruefer({ store: auth.sitzungStore, k, sitzung: s, code });
  if (faktor && faktor.antwort) {
    await auditSchreiben(deps, k, "abgewiesen", `${aktion}: zweiter Faktor abgewiesen`, { rolle: s.rolle });
    return faktor.antwort;
  }
  if (!faktor || faktor.aktiv !== true) {
    await auditSchreiben(deps, k, "abgewiesen", `${aktion}: kein zweiter Faktor aktiv`, { rolle: s.rolle });
    return jsonAntwort({
      fehler: "Diese Aktion erfordert einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
      zweifaktor: "einrichten",
    }, 403);
  }
  return null;
}

async function jsonRumpfPruefen(req, maxBytes, { erlaubeRaum = false } = {}) {
  const ct = String(req.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
  if (ct !== "application/json") {
    return { antwort: jsonAntwort({ fehler: "Content-Type application/json erforderlich." }, 415) };
  }
  const laengeRoh = req.headers.get("content-length");
  if (laengeRoh !== null && laengeRoh !== "") {
    const laengeTrim = laengeRoh.trim();
    if (!/^\d+$/.test(laengeTrim)) {
      return { antwort: jsonAntwort({ fehler: "Ungültiger Content-Length-Header." }, 400) };
    }
    const laenge = Number(laengeTrim);
    if (!Number.isSafeInteger(laenge) || laenge > maxBytes) {
      return { antwort: jsonAntwort({ fehler: "Anfrage ist zu groß." }, 413) };
    }
  }
  let roh;
  try {
    roh = await req.text();
  } catch {
    return { antwort: jsonAntwort({ fehler: "Anfragerumpf konnte nicht gelesen werden." }, 400) };
  }
  if (Buffer.byteLength(roh, "utf8") > maxBytes) {
    return { antwort: jsonAntwort({ fehler: "Anfrage ist zu groß." }, 413) };
  }
  let rumpf = null;
  try {
    rumpf = JSON.parse(roh);
  } catch {
    return { antwort: jsonAntwort({ fehler: "Ungültiger JSON-Rumpf." }, 400) };
  }
  if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
    return { antwort: jsonAntwort({ fehler: "JSON-Objekt erwartet." }, 400) };
  }
  if (zuTief(rumpf)) return { antwort: jsonAntwort(zuTiefRumpf(), 400) };
  if (verboteneSchluesselVorhanden(rumpf)) {
    return { antwort: jsonAntwort({ fehler: "Unzulässiger Schlüssel im Anfragerumpf." }, 400) };
  }
  for (const k of Object.keys(rumpf)) {
    if (erlaubeRaum && k === "raum") continue;
    if (VERBOTENE_RUMPF_SCHLUESSEL.has(k)) {
      return { antwort: jsonAntwort({ fehler: "Unzulässiges Steuerfeld im Anfragerumpf." }, 400) };
    }
  }
  return { rumpf };
}

async function kiStoreAus(deps) {
  return (deps && deps.kiStore) || (deps && deps.store) || standardKiStore();
}

function sperreAus(deps) {
  return (deps && typeof deps.unterSperre === "function") ? deps.unterSperre : unterRaumsperre;
}

/** Handler 1: GET /api/betreiber/ki-kosten/uebersicht */
export async function kiKostenUebersichtHandler(req, deps = {}) {
  if (req.method !== "GET") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
  const auth = await betreiberPruefen(req, deps, "uebersicht");
  if (auth.antwort) return auth.antwort;
  const url = urlAusReq(req);
  if (!url) return jsonAntwort({ fehler: "Ungültige URL.", code: "KI_KOSTEN_PFAD_UNGUELTIG" }, 400);
  const param = zeitraumParameterPruefen(url.searchParams, { mitKategorie: true });
  if (param.fehler) return jsonAntwort({ fehler: param.fehler, code: "KI_KOSTEN_EINGABE" }, 400);
  try {
    const jetztMs = jetztMsAus(deps);
    const kiStore = await kiStoreAus(deps);
    const env = envAus(deps);
    const qa = await qaLeseKontext(auth, deps);
    const verbrauchMod = await monitoringModulLaden("verbrauchSpeicher", deps);
    const wirtschaftMod = await monitoringModulLaden("wirtschaftlichkeit", deps);
    const guthabenMod = await monitoringModulLaden("guthabenStatus", deps);
    const budgetMod = await monitoringModulLaden("budgetUeberwachung", deps);
    const kundenMod = await monitoringModulLaden("kundenZuordnung", deps);
    const abgleichMod = await monitoringModulLaden("googleAbgleich", deps);
    const budgetStatus = sichererBudgetStatus(deps, jetztMs);
    const verbrauch = await verbrauchMod.verbrauchsUebersichtLesen({
      store: kiStore,
      zeitraum: param.zeitraum,
      von: param.von,
      bis: param.bis,
      kategorie: param.kategorie,
      jetzt: () => jetztMs,
      ...(qa ? { qaRaum: qa.raum, hauptStore: auth.sitzungStore } : {}),
    });
    const guthaben = qa
      ? null
      : await guthabenMod.guthabenStatusLesen({ store: kiStore, env, jetzt: () => jetztMs });
    const kunden = await kundenMod.kundenKostenListe({
      store: kiStore,
      verbrauch,
      zeitraum: param.zeitraum,
      von: param.von,
      bis: param.bis,
      kategorie: param.kategorie,
      suche: "",
      tarif: "",
      warnstatus: "",
      sort: "kosten",
      richtung: "desc",
      jetzt: () => jetztMs,
      ...(qa ? { qaRaum: qa.raum, hauptStore: auth.sitzungStore } : {}),
    });
    if (qa && kunden && Array.isArray(kunden.kunden)) {
      kunden.kunden = kunden.kunden.filter((k) => k && qa.allowedMandantIds.has(k.mandantId));
    }
    const googleAbgleich = qa
      ? null
      : await abgleichMod.googleAbgleichStatusLesen({
        store: kiStore,
        zeitraum: param.zeitraum,
        von: param.von,
        bis: param.bis,
        verbrauch,
        jetzt: () => jetztMs,
      });
    const wirtschaftlichkeit = await wirtschaftMod.wirtschaftlichkeitBerechnen({
      uebersicht: verbrauch,
      kunden,
      budgetStatus,
      guthaben,
      googleAbgleich,
      jetzt: () => jetztMs,
    });
    const pilotUebersichtErg = qa
      ? null
      : await pilotBudgetUebersicht(pilotStoreAus(auth, deps), {
        guthabenStatus: guthaben,
        jetzt: () => jetztMs,
      }).catch(() => null);
    const pilotUebersicht = pilotUebersichtErg && pilotUebersichtErg.ok === true ? pilotUebersichtErg : null;
    const budgetErgebnis = await budgetMod.budgetUeberwachungAuswerten({
      store: kiStore,
      verbrauch,
      kunden,
      guthaben,
      budgetStatus,
      googleAbgleich,
      ...(pilotUebersicht ? { pilotBudget: pilotUebersicht } : {}),
      env,
      jetzt: () => jetztMs,
      ...(qa ? { qaRaum: qa.raum, hauptStore: auth.sitzungStore } : {}),
    });
    const kpisBase = (wirtschaftlichkeit && typeof wirtschaftlichkeit.kpis === "object" && wirtschaftlichkeit.kpis)
      ? {
        ...wirtschaftlichkeit.kpis,
        buchungskapazitaetRest: budgetErgebnis?.kapazitaet?.restKunden ?? wirtschaftlichkeit.kpis.buchungskapazitaetRest ?? null,
      }
      : null;
    const warnListe = Array.isArray(budgetErgebnis)
      ? budgetErgebnis
      : (Array.isArray(budgetErgebnis?.warnungen) ? budgetErgebnis.warnungen : []);
    let praxistest = null;
    if (!qa) {
      if (budgetErgebnis && typeof budgetErgebnis === "object" && Object.hasOwn(budgetErgebnis, "praxistest") && budgetErgebnis.praxistest !== undefined) {
        praxistest = budgetErgebnis.praxistest;
      } else {
        try {
          const ptMod = await monitoringModulLaden("praxistestBudget", deps);
          if (ptMod && typeof ptMod.praxistestStatusLesen === "function") {
            praxistest = (await ptMod.praxistestStatusLesen({
              store: kiStore,
              guthaben,
              budgetStatus,
              env,
              jetzt: () => jetztMs,
            })) ?? null;
          } else if (ptMod && typeof ptMod.ladePraxistestStatus === "function") {
            praxistest = (await ptMod.ladePraxistestStatus(kiStore, {
              guthaben,
              jetzt: () => jetztMs,
            })) ?? null;
          }
        } catch (e) {
          if (!(e instanceof ModulFehler && e.code === "MODUL_NICHT_VERFUEGBAR")) throw e;
          praxistest = null;
        }
      }
    }
    return jsonAntwort(ausgabeBereinigen({
      ok: true,
      zeitraum: param.zeitraum,
      von: param.von,
      bis: param.bis,
      kategorie: param.kategorie,
      standTag: betriebstag(new Date(jetztMs)),
      budgetStatus,
      verbrauch,
      wirtschaftlichkeit,
      guthaben,
      warnungen: warnListe,
      googleAbgleich,
      praxistest: qa ? null : (praxistest ?? null),
      ...(kpisBase ? { kpis: kpisBase } : {}),
      ...(wirtschaftlichkeit?.diagramme ? { diagramme: wirtschaftlichkeit.diagramme } : {}),
      ...(wirtschaftlichkeit?.p1Warnung !== undefined ? { p1Warnung: wirtschaftlichkeit.p1Warnung } : {}),
      ...(Array.isArray(googleAbgleich?.datenWahrheit) ? { datenWahrheit: googleAbgleich.datenWahrheit } : {}),
      ...(Array.isArray(googleAbgleich?.importHistorie) ? { importHistorie: googleAbgleich.importHistorie } : {}),
      googleSynchronisiert: Boolean(googleAbgleich && googleAbgleich.googleSynchronisiert === true),
      ...(Array.isArray(budgetErgebnis?.budgetEbenen) ? { budgetEbenen: budgetErgebnis.budgetEbenen } : {}),
      ...(budgetErgebnis?.kapazitaet ? { kapazitaet: budgetErgebnis.kapazitaet } : {}),
      ...(pilotUebersicht ? { pilotBudget: pilotUebersicht } : {}),
      kostenTrennung: baueKostenTrennung({ pilotUebersicht, verbrauch, kunden, qa: Boolean(qa) }),
    }), 200);
  } catch (e) {
    return modulFehlerAntwort(e);
  }
}

/** Handler 2: GET /api/betreiber/ki-kosten/kunden */
export async function kiKostenKundenHandler(req, deps = {}) {
  if (req.method !== "GET") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
  const auth = await betreiberPruefen(req, deps, "kunden");
  if (auth.antwort) return auth.antwort;
  const url = urlAusReq(req);
  if (!url) return jsonAntwort({ fehler: "Ungültige URL.", code: "KI_KOSTEN_PFAD_UNGUELTIG" }, 400);
  const filter = kundenFilterPruefen(url.searchParams);
  if (filter.fehler) return jsonAntwort({ fehler: filter.fehler, code: "KI_KOSTEN_EINGABE" }, 400);
  try {
    const jetztMs = jetztMsAus(deps);
    const kiStore = await kiStoreAus(deps);
    const qa = await qaLeseKontext(auth, deps);
    const verbrauchMod = await monitoringModulLaden("verbrauchSpeicher", deps);
    const kundenMod = await monitoringModulLaden("kundenZuordnung", deps);
    const verbrauch = await verbrauchMod.verbrauchsUebersichtLesen({
      store: kiStore,
      zeitraum: filter.zeitraum,
      von: filter.von,
      bis: filter.bis,
      kategorie: filter.kategorie,
      jetzt: () => jetztMs,
      ...(qa ? { qaRaum: qa.raum, hauptStore: auth.sitzungStore } : {}),
    });
    const ergebnis = await kundenMod.kundenKostenListe({
      store: kiStore,
      verbrauch,
      zeitraum: filter.zeitraum,
      von: filter.von,
      bis: filter.bis,
      kategorie: filter.kategorie,
      suche: filter.suche,
      tarif: filter.tarif,
      warnstatus: filter.warnstatus,
      sort: filter.sort,
      richtung: filter.richtung,
      jetzt: () => jetztMs,
      ...(qa ? { qaRaum: qa.raum, hauptStore: auth.sitzungStore } : {}),
    });
    const kundenAusgabe = (ergebnis && typeof ergebnis === "object" && !Array.isArray(ergebnis))
      ? {
        ...ergebnis,
        ...(qa && Array.isArray(ergebnis.kunden)
          ? { kunden: ergebnis.kunden.filter((k) => k && qa.allowedMandantIds.has(k.mandantId)) }
          : {}),
      }
      : {
        kunden: qa && Array.isArray(ergebnis)
          ? ergebnis.filter((k) => k && qa.allowedMandantIds.has(k.mandantId))
          : ergebnis,
      };
    return jsonAntwort(ausgabeBereinigen({
      ok: true,
      zeitraum: filter.zeitraum,
      von: filter.von,
      bis: filter.bis,
      standTag: betriebstag(new Date(jetztMs)),
      ...kundenAusgabe,
    }), 200);
  } catch (e) {
    return modulFehlerAntwort(e);
  }
}

/** Handler 3: GET /api/betreiber/ki-kosten/kunden/:mandantId */
export async function kiKostenKundeDetailHandler(req, mandantId, deps = {}) {
  if (req.method !== "GET") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
  const auth = await betreiberPruefen(req, deps, "kunde-detail");
  if (auth.antwort) return auth.antwort;
  if (typeof mandantId !== "string" || !MANDANT_ID_RE.test(mandantId)) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "kunde-detail: ungültige Mandantenkennung", { rolle: auth.sitzung.rolle });
    return jsonAntwort({ fehler: "Ungültige Mandantenkennung.", code: "KI_KOSTEN_MANDANT_UNGUELTIG" }, 400);
  }
  const url = urlAusReq(req);
  if (!url) return jsonAntwort({ fehler: "Ungültige URL.", code: "KI_KOSTEN_PFAD_UNGUELTIG" }, 400);
  const queryMandant = url.searchParams.get("mandantId");
  if (queryMandant !== null && queryMandant !== mandantId) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "kunde-detail: widersprüchlicher Mandantenparameter", { rolle: auth.sitzung.rolle });
    return jsonAntwort({ fehler: "Widersprüchliche Mandantenkennung.", code: "KI_KOSTEN_MANDANT_KONFLIKT" }, 400);
  }
  const param = zeitraumParameterPruefen(url.searchParams);
  if (param.fehler) return jsonAntwort({ fehler: param.fehler, code: "KI_KOSTEN_EINGABE" }, 400);
  try {
    const jetztMs = jetztMsAus(deps);
    const kiStore = await kiStoreAus(deps);
    const qa = await qaLeseKontext(auth, deps);
    if (qa && !qa.allowedMandantIds.has(mandantId)) {
      await auditSchreiben(deps, auth.kennung, "abgewiesen", "kunde-detail: Mandant außerhalb QA-Datenraum", { rolle: auth.sitzung.rolle });
      return jsonAntwort({ fehler: "Mandant gehört nicht zum gebundenen QA-Datenraum.", code: "QA_RAUM_ZUGRIFF_VERWEIGERT" }, 403);
    }
    const verbrauchMod = await monitoringModulLaden("verbrauchSpeicher", deps);
    const kundenMod = await monitoringModulLaden("kundenZuordnung", deps);
    const verbrauch = await verbrauchMod.verbrauchsEintraegeFuerMandant({
      store: kiStore,
      mandantId,
      zeitraum: param.zeitraum,
      von: param.von,
      bis: param.bis,
      jetzt: () => jetztMs,
      ...(qa ? { qaRaum: qa.raum, hauptStore: auth.sitzungStore } : {}),
    });
    const detail = await kundenMod.kundenKostenDetail({
      store: kiStore,
      mandantId,
      verbrauch,
      zeitraum: param.zeitraum,
      von: param.von,
      bis: param.bis,
      jetzt: () => jetztMs,
      ...(qa ? { qaRaum: qa.raum, hauptStore: auth.sitzungStore } : {}),
    });
    if (!detail) return jsonAntwort({ fehler: "Mandant nicht gefunden.", code: "KI_KOSTEN_NICHT_GEFUNDEN" }, 404);
    return jsonAntwort(ausgabeBereinigen({
      ok: true,
      mandantId,
      zeitraum: param.zeitraum,
      von: param.von,
      bis: param.bis,
      standTag: betriebstag(new Date(jetztMs)),
      ...(detail && typeof detail === "object" && !Array.isArray(detail) ? detail : {}),
      detail,
    }), 200);
  } catch (e) {
    return modulFehlerAntwort(e);
  }
}

/** Handler 4: POST /api/betreiber/ki-kosten/simulation */
export async function kiKostenSimulationHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "simulation: Herkunft abgewiesen");
    return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }
  const auth = await betreiberPruefen(req, deps, "simulation");
  if (auth.antwort) return auth.antwort;
  const qaSperre = await qaSchreibsperrePruefen(auth, deps, "simulation");
  if (qaSperre) return qaSperre;
  const jetztMs = jetztMsAus(deps);
  if (!sitzungFrisch(auth.sitzung, jetztMs)) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "simulation: Sitzung nicht frisch", { rolle: auth.sitzung.rolle });
    return neuAnmeldenAntwort();
  }
  const body = await jsonRumpfPruefen(req, MAX_BODY_SIMULATION_BYTES);
  if (body.antwort) return body.antwort;
  const eingabe = { ...body.rumpf };
  delete eingabe.zweifaktor;
  if (Object.hasOwn(eingabe, "mandantId") && eingabe.mandantId !== null && eingabe.mandantId !== "") {
    if (typeof eingabe.mandantId !== "string" || !MANDANT_ID_RE.test(eingabe.mandantId)) {
      return jsonAntwort({ fehler: "Ungültige Mandantenkennung.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
  }
  if (!Object.hasOwn(eingabe, "zusatzKunden") || typeof eingabe.zusatzKunden !== "number"
    || !Number.isInteger(eingabe.zusatzKunden) || eingabe.zusatzKunden < 0 || eingabe.zusatzKunden > 10_000) {
    return jsonAntwort({ fehler: "zusatzKunden muss eine ganze Zahl zwischen 0 und 10000 sein.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  try {
    const kiStore = await kiStoreAus(deps);
    const wirtschaftMod = await monitoringModulLaden("wirtschaftlichkeit", deps);
    const verbrauchMod = await monitoringModulLaden("verbrauchSpeicher", deps);
    const guthabenMod = await monitoringModulLaden("guthabenStatus", deps);
    const kundenMod = await monitoringModulLaden("kundenZuordnung", deps);
    const basisDaten = await verbrauchMod.verbrauchsUebersichtLesen({
      store: kiStore,
      zeitraum: "monat",
      von: null,
      bis: null,
      kategorie: null,
      jetzt: () => jetztMs,
    });
    const budgetStatus = sichererBudgetStatus(deps, jetztMs);
    const guthaben = await guthabenMod.guthabenStatusLesen({
      store: kiStore,
      env: envAus(deps),
      jetzt: () => jetztMs,
    });
    const kl = await kundenMod.kundenKostenListe({
      store: kiStore,
      verbrauch: basisDaten,
      zeitraum: "monat",
      jetzt: () => jetztMs,
    });
    const kundenListe = Array.isArray(kl?.kunden)
      ? kl.kunden
        .filter((k) => k.kategorie === "kunde" && k.tarif && k.tarif !== "—")
        .map((k) => ({
          mandantId: k.mandantId,
          tarifId: k.tarif,
          budgetMikroEuro: typeof k.apiBudgetEuro === "number" ? Math.round(k.apiBudgetEuro * 1_000_000) : undefined,
          verbrauchtMikroEuro: typeof k.kalkulierteKostenEuro === "number" ? Math.round(k.kalkulierteKostenEuro * 1_000_000) : 0,
        }))
      : [];
    const ergebnis = await wirtschaftMod.simulationBerechnen({
      eingabe,
      basisDaten: {
        ...budgetStatus,
        ...(basisDaten && typeof basisDaten === "object" ? basisDaten : {}),
        guthaben,
        kundenListe,
      },
      jetzt: () => jetztMs,
    });
    await auditSchreiben(deps, auth.kennung, "ok", "simulation: berechnet", { rolle: auth.sitzung.rolle });
    return jsonAntwort(ausgabeBereinigen({
      ok: true,
      standTag: betriebstag(new Date(jetztMs)),
      ...(ergebnis && typeof ergebnis === "object" && !Array.isArray(ergebnis) ? ergebnis : {}),
      simulation: ergebnis,
    }), 200);
  } catch (e) {
    return modulFehlerAntwort(e);
  }
}

/** Handler 5: POST /api/betreiber/ki-kosten/google-import */
export async function kiKostenGoogleImportHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "google-import: Herkunft abgewiesen");
    return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }
  const auth = await betreiberPruefen(req, deps, "google-import");
  if (auth.antwort) return auth.antwort;
  const qaSperre = await qaSchreibsperrePruefen(auth, deps, "google-import");
  if (qaSperre) return qaSperre;
  const jetztMs = jetztMsAus(deps);
  if (!sitzungFrisch(auth.sitzung, jetztMs)) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "google-import: Sitzung nicht frisch", { rolle: auth.sitzung.rolle });
    return neuAnmeldenAntwort();
  }
  const body = await jsonRumpfPruefen(req, MAX_BODY_IMPORT_BYTES);
  if (body.antwort) return body.antwort;
  const rumpf = body.rumpf;
  const modusRoh = rumpf.modus === undefined || rumpf.modus === null || rumpf.modus === "" ? "vorschau" : String(rumpf.modus).trim();
  if (modusRoh !== "vorschau" && modusRoh !== "uebernehmen") {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "google-import: ungültiger Modus", { rolle: auth.sitzung.rolle });
    return jsonAntwort({ fehler: "Modus muss „vorschau“ oder „uebernehmen“ sein.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  const formatRoh = rumpf.format === undefined || rumpf.format === null || rumpf.format === "" ? "csv" : String(rumpf.format).trim().toLowerCase();
  if (!ERLAUBTE_IMPORT_FORMATE.has(formatRoh)) {
    return jsonAntwort({ fehler: "Unbekanntes Importformat.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  if (rumpf.zeitraum !== undefined && rumpf.zeitraum !== null && rumpf.zeitraum !== "") {
    if (typeof rumpf.zeitraum !== "string" || (!ERLAUBTE_ZEITRAEUME.has(rumpf.zeitraum) && !MONAT_RE.test(rumpf.zeitraum))) {
      return jsonAntwort({ fehler: "Ungültiger Zeitraum.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
  }
  const csvText = typeof rumpf.csv === "string" ? rumpf.csv : (typeof rumpf.inhalt === "string" ? rumpf.inhalt : undefined);
  if (csvText !== undefined && csvText.length > MAX_CSV_ZEICHEN) {
    return jsonAntwort({ fehler: "CSV-Inhalt ungültig oder zu groß.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  if ((rumpf.csv !== undefined && rumpf.csv !== null && typeof rumpf.csv !== "string")
    || (rumpf.inhalt !== undefined && rumpf.inhalt !== null && typeof rumpf.inhalt !== "string")) {
    return jsonAntwort({ fehler: "CSV-Inhalt ungültig oder zu groß.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  const dateiname = typeof rumpf.dateiname === "string" && rumpf.dateiname.trim()
    ? sichererExportDateiname(rumpf.dateiname.trim(), `google-billing.${formatRoh}`)
    : null;
  const importId = typeof rumpf.importId === "string" ? rumpf.importId.trim() : "";
  if (importId && !IMPORT_ID_RE.test(importId)) {
    return jsonAntwort({ fehler: "Ungültige Import-ID.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  if (rumpf.importId !== undefined && rumpf.importId !== null && typeof rumpf.importId !== "string") {
    return jsonAntwort({ fehler: "Ungültige Import-ID.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  if (modusRoh === "uebernehmen") {
    const faktorFehler = await betreiberSchreibFaktorPruefen(auth, deps, rumpf.zweifaktor, "KI-Kosten Google-Import");
    if (faktorFehler) return faktorFehler;
    if (rumpf.vorschauBestaetigt !== true) {
      return jsonAntwort({ fehler: "Übernahme erfordert eine bestätigte Vorschau.", code: "KI_KOSTEN_BESTAETIGUNG_FEHLT" }, 400);
    }
    if (!importId) {
      return jsonAntwort({ fehler: "Übernahme erfordert eine Import-ID aus einer serverseitig gespeicherten Vorschau.", code: "KI_KOSTEN_IMPORT_ID_FEHLT" }, 400);
    }
    if (typeof csvText !== "string" || csvText.trim() === "") {
      return jsonAntwort({ fehler: "CSV-/JSON-Inhalt erforderlich.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
  } else if (typeof csvText !== "string" || csvText.trim() === "") {
    return jsonAntwort({ fehler: "CSV-Inhalt erforderlich.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  try {
    const kiStore = await kiStoreAus(deps);
    const abgleichMod = await monitoringModulLaden("googleAbgleich", deps);
    const unterSperre = sperreAus(deps);
    const ergebnis = modusRoh === "vorschau"
      ? await abgleichMod.googleBillingImportVorschau({
        store: kiStore,
        csv: csvText,
        format: formatRoh,
        dateiname,
        zeitraum: rumpf.zeitraum || null,
        unterSperre,
        jetzt: () => jetztMs,
      })
      : await abgleichMod.googleBillingImportUebernehmen({
        store: kiStore,
        importId,
        vorschauBestaetigt: true,
        csv: typeof csvText === "string" ? csvText : null,
        format: formatRoh,
        dateiname,
        zeitraum: rumpf.zeitraum || null,
        unterSperre,
        jetzt: () => jetztMs,
      });
    await auditSchreiben(deps, auth.kennung, "ok", `google-import: ${modusRoh} (${formatRoh})`, { rolle: auth.sitzung.rolle });
    return jsonAntwort(ausgabeBereinigen({
      ok: true,
      modus: modusRoh,
      ...(ergebnis && typeof ergebnis === "object" && !Array.isArray(ergebnis) ? ergebnis : {}),
      ergebnis,
    }), 200);
  } catch (e) {
    await auditSchreiben(deps, auth.kennung, "fehler", `google-import: ${modusRoh} fehlgeschlagen`, { rolle: auth.sitzung.rolle });
    return modulFehlerAntwort(e);
  }
}

/** Handler 6: POST /api/betreiber/ki-kosten/guthaben-stand */
export async function kiKostenGuthabenStandHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "guthaben-stand: Herkunft abgewiesen");
    return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }
  const auth = await betreiberPruefen(req, deps, "guthaben-stand");
  if (auth.antwort) return auth.antwort;
  const qaSperre = await qaSchreibsperrePruefen(auth, deps, "guthaben-stand");
  if (qaSperre) return qaSperre;
  const jetztMs = jetztMsAus(deps);
  if (!sitzungFrisch(auth.sitzung, jetztMs)) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "guthaben-stand: Sitzung nicht frisch", { rolle: auth.sitzung.rolle });
    return neuAnmeldenAntwort();
  }
  const body = await jsonRumpfPruefen(req, MAX_BODY_GUTHABEN_BYTES);
  if (body.antwort) return body.antwort;
  const rumpf = body.rumpf;
  const faktorFehler = await betreiberSchreibFaktorPruefen(auth, deps, rumpf.zweifaktor, "KI-Kosten Guthaben-Stand");
  if (faktorFehler) return faktorFehler;

  const eingabe = {};
  for (const feld of [
    "restguthabenEuro",
    "gesamtGuthabenEuro",
    "verbrauchBisherEuro",
    "entwicklungsReserveEuro",
    "prepaidEuro",
    "gcpGuthabenEuro",
    "gcpGuthabenAnrechenbarEuro",
    "reserviertAnderweitigEuro",
    "projektObergrenzeEuro",
  ]) {
    if (!Object.hasOwn(rumpf, feld)) continue;
    const p = dezimalZahlPruefen(rumpf[feld]);
    if (!p.ok) return jsonAntwort({ fehler: `Ungültiger Betrag für ${feld}.`, code: "KI_KOSTEN_EINGABE" }, 400);
    if (p.wert !== undefined) eingabe[feld] = p.wert;
  }
  if (Object.hasOwn(rumpf, "anrechenbarkeitStatus") && rumpf.anrechenbarkeitStatus !== null && rumpf.anrechenbarkeitStatus !== "") {
    const anr = String(rumpf.anrechenbarkeitStatus).trim();
    if (!ANRECHENBARKEIT_ERLAUBT.has(anr)) {
      return jsonAntwort({ fehler: "Ungültiger Anrechenbarkeitsstatus.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.anrechenbarkeitStatus = anr === "eingeschraenkt" ? "teilweise" : anr;
  }
  if (Object.hasOwn(rumpf, "stichtag") && rumpf.stichtag !== null && rumpf.stichtag !== "") {
    if (typeof rumpf.stichtag !== "string" || !kalendertagEcht(rumpf.stichtag)) {
      return jsonAntwort({ fehler: "Ungültiger Stichtag (JJJJ-MM-TT).", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.stichtag = rumpf.stichtag;
  }
  if (Object.hasOwn(rumpf, "stichtagIso") && rumpf.stichtagIso !== null && rumpf.stichtagIso !== "") {
    if (typeof rumpf.stichtagIso !== "string" || Number.isNaN(Date.parse(rumpf.stichtagIso))) {
      return jsonAntwort({ fehler: "Ungültiger Stichtag (ISO-8601).", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.stichtagIso = rumpf.stichtagIso;
  }
  if (Object.hasOwn(rumpf, "ablaufDatum") && rumpf.ablaufDatum !== null && rumpf.ablaufDatum !== "") {
    if (typeof rumpf.ablaufDatum !== "string" || !kalendertagEcht(rumpf.ablaufDatum)) {
      return jsonAntwort({ fehler: "Ungültiges Ablaufdatum (JJJJ-MM-TT).", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.ablaufDatum = rumpf.ablaufDatum;
  }
  if (Object.hasOwn(rumpf, "quelle") && rumpf.quelle !== null && rumpf.quelle !== "") {
    if (typeof rumpf.quelle !== "string" || !QUELLE_RE.test(rumpf.quelle.trim()) || GEHEIM_TEXT_RE.test(rumpf.quelle)) {
      return jsonAntwort({ fehler: "Ungültige Quellenangabe.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.quelle = rumpf.quelle.trim();
  }
  if (Object.hasOwn(rumpf, "automatischeAufladungAktiv") && rumpf.automatischeAufladungAktiv !== undefined) {
    if (typeof rumpf.automatischeAufladungAktiv !== "boolean") {
      return jsonAntwort({ fehler: "automatischeAufladungAktiv muss boolean sein.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.automatischeAufladungAktiv = rumpf.automatischeAufladungAktiv;
  }
  const hatSubstanz = [
    "restguthabenEuro",
    "gesamtGuthabenEuro",
    "verbrauchBisherEuro",
    "prepaidEuro",
    "gcpGuthabenEuro",
    "gcpGuthabenAnrechenbarEuro",
    "entwicklungsReserveEuro",
    "reserviertAnderweitigEuro",
    "projektObergrenzeEuro",
  ].some((feld) => Object.hasOwn(eingabe, feld));
  if (!hatSubstanz) {
    return jsonAntwort({ fehler: "Mindestens ein Guthaben-Wert ist erforderlich.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  if (!eingabe.quelle) {
    return jsonAntwort({ fehler: "Quelle / Nachweisreferenz ist ein Pflichtfeld.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  try {
    const kiStore = await kiStoreAus(deps);
    const env = (deps && deps.env && typeof deps.env === "object") ? deps.env : process.env;
    const guthabenMod = await monitoringModulLaden("guthabenStatus", deps);
    const stand = await guthabenMod.guthabenStandAktualisieren({
      store: kiStore,
      eingabe,
      env,
      unterSperre: sperreAus(deps),
      jetzt: () => jetztMs,
    });
    await auditSchreiben(deps, auth.kennung, "ok", "guthaben-stand: aktualisiert", { rolle: auth.sitzung.rolle });
    return jsonAntwort(ausgabeBereinigen({ ok: true, guthaben: stand }), 200);
  } catch (e) {
    await auditSchreiben(deps, auth.kennung, "fehler", "guthaben-stand: fehlgeschlagen", { rolle: auth.sitzung.rolle });
    return modulFehlerAntwort(e);
  }
}

function exportAlsCsvErzeugen(rohDaten) {
  const zeilen = Array.isArray(rohDaten && rohDaten.zeilen)
    ? rohDaten.zeilen
    : (Array.isArray(rohDaten) ? rohDaten : []);
  const bereinigt = zeilen
    .filter((z) => z && typeof z === "object" && !Array.isArray(z))
    .map((z) => ausgabeBereinigen(z));
  const spaltenSet = new Set();
  for (const z of bereinigt) {
    for (const k of Object.keys(z)) spaltenSet.add(k);
  }
  const spalten = Array.isArray(rohDaten && rohDaten.spalten)
    ? rohDaten.spalten.filter((s) => typeof s === "string" && !SENSIBLE_AUSGABE_SCHLUESSEL.has(s.toLowerCase()) && !VERBOTENE_JSON_SCHLUESSEL.has(s.toLowerCase()))
    : [...spaltenSet];
  const kopf = spalten.map((s) => csvZelleSicher(s)).join(",");
  const datenZeilen = bereinigt.map((z) => spalten.map((s) => csvZelleSicher(Object.hasOwn(z, s) ? z[s] : "")).join(","));
  return [kopf, ...datenZeilen].join("\n");
}

/** Handler 7: GET /api/betreiber/ki-kosten/export?format=json|csv&zeitraum= */
export async function kiKostenExportHandler(req, deps = {}) {
  if (req.method !== "GET") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
  const auth = await betreiberPruefen(req, deps, "export");
  if (auth.antwort) return auth.antwort;
  const url = urlAusReq(req);
  if (!url) return jsonAntwort({ fehler: "Ungültige URL.", code: "KI_KOSTEN_PFAD_UNGUELTIG" }, 400);
  const formatRoh = url.searchParams.get("format");
  const format = formatRoh === null || formatRoh === "" ? "json" : formatRoh.trim().toLowerCase();
  if (format !== "json" && format !== "csv") {
    return jsonAntwort({ fehler: "Exportformat muss „json“ oder „csv“ sein.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  const param = zeitraumParameterPruefen(url.searchParams, { mitKategorie: true });
  if (param.fehler) return jsonAntwort({ fehler: param.fehler, code: "KI_KOSTEN_EINGABE" }, 400);
  try {
    const jetztMs = jetztMsAus(deps);
    const kiStore = await kiStoreAus(deps);
    const qa = await qaLeseKontext(auth, deps);
    const verbrauchMod = await monitoringModulLaden("verbrauchSpeicher", deps);
    const exportDaten = await verbrauchMod.verbrauchsExportLesen({
      store: kiStore,
      zeitraum: param.zeitraum,
      von: param.von,
      bis: param.bis,
      kategorie: param.kategorie,
      jetzt: () => jetztMs,
      ...(qa ? { qaRaum: qa.raum, hauptStore: auth.sitzungStore } : {}),
    });
    const bereinigt = ausgabeBereinigen(exportDaten);
    const datumMarke = betriebstag(new Date(jetztMs));
    await auditSchreiben(deps, auth.kennung, "ok", `export: ${format} (${param.zeitraum})`, { rolle: auth.sitzung.rolle });
    if (format === "csv") {
      const csvInhalt = exportAlsCsvErzeugen(bereinigt);
      const dateiname = sichererExportDateiname(
        bereinigt && bereinigt.dateiname ? bereinigt.dateiname : `ki-kosten-${datumMarke}.csv`,
        `ki-kosten-${datumMarke}.csv`,
      );
      return new Response(csvInhalt, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${dateiname}"`,
          ...SICHERE_KOPFZEILEN,
        },
      });
    }
    const dateiname = sichererExportDateiname(
      bereinigt && bereinigt.dateiname ? bereinigt.dateiname : `ki-kosten-${datumMarke}.json`,
      `ki-kosten-${datumMarke}.json`,
    );
    return new Response(JSON.stringify({
      ok: true,
      zeitraum: param.zeitraum,
      von: param.von,
      bis: param.bis,
      standTag: datumMarke,
      daten: bereinigt,
    }), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${dateiname}"`,
        ...SICHERE_KOPFZEILEN,
      },
    });
  } catch (e) {
    return modulFehlerAntwort(e);
  }
}

/** Handler 8: POST /api/betreiber/ki-kosten/praxistest-budget */
export async function kiKostenPraxistestBudgetHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "praxistest-budget: Herkunft abgewiesen");
    return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }
  const auth = await betreiberPruefen(req, deps, "praxistest-budget");
  if (auth.antwort) return auth.antwort;
  const qaSperre = await qaSchreibsperrePruefen(auth, deps, "praxistest-budget");
  if (qaSperre) return qaSperre;
  const jetztMs = jetztMsAus(deps);
  if (!sitzungFrisch(auth.sitzung, jetztMs)) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "praxistest-budget: Sitzung nicht frisch", { rolle: auth.sitzung.rolle });
    return neuAnmeldenAntwort();
  }
  const body = await jsonRumpfPruefen(req, MAX_BODY_GUTHABEN_BYTES);
  if (body.antwort) return body.antwort;
  const rumpf = body.rumpf;
  const faktorFehler = await betreiberSchreibFaktorPruefen(auth, deps, rumpf.zweifaktor, "KI-Kosten Praxistest-Budget");
  if (faktorFehler) return faktorFehler;

  const aktion = typeof rumpf.aktion === "string" ? rumpf.aktion.trim() : "";
  if (!ERLAUBTE_PRAXISTEST_AKTIONEN.has(aktion)) {
    return jsonAntwort({ fehler: "Ungültige Praxistest-Aktion.", code: "KI_KOSTEN_EINGABE" }, 400);
  }

  const eingabe = {};
  if (Object.hasOwn(rumpf, "laufId") && rumpf.laufId !== null && rumpf.laufId !== "") {
    if (typeof rumpf.laufId !== "string" || !PRAXISTEST_LAUF_ID_RE.test(rumpf.laufId.trim())
      || VERBOTENE_JSON_SCHLUESSEL.has(rumpf.laufId.trim())) {
      return jsonAntwort({ fehler: "Ungültige Lauf-ID.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.laufId = rumpf.laufId.trim();
  }
  if (aktion === "aktivieren" && !eingabe.laufId) {
    return jsonAntwort({ fehler: "laufId ist für aktivieren erforderlich.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  if (Object.hasOwn(rumpf, "phase") && rumpf.phase !== null && rumpf.phase !== "") {
    if (typeof rumpf.phase !== "string" || !PRAXISTEST_PHASEN_ERLAUBT.has(rumpf.phase.trim())) {
      return jsonAntwort({ fehler: "Ungültige Praxistest-Phase.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.phase = rumpf.phase.trim();
  }
  if (aktion === "phase" && !eingabe.phase) {
    return jsonAntwort({ fehler: "Phase ist erforderlich.", code: "KI_KOSTEN_EINGABE" }, 400);
  }
  if (Object.hasOwn(rumpf, "erlaubteTestMandanten") && rumpf.erlaubteTestMandanten !== undefined) {
    if (!Array.isArray(rumpf.erlaubteTestMandanten) || rumpf.erlaubteTestMandanten.length > PRAXISTEST_MAX_ERLAUBTE_MANDANTEN) {
      return jsonAntwort({ fehler: "Ungültige Liste erlaubteTestMandanten.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    const bereinigtMandanten = [];
    const gesehen = new Set();
    for (const m of rumpf.erlaubteTestMandanten) {
      if (typeof m !== "string" || !PRAXISTEST_MANDANT_PRAEFIX_RE.test(m)) {
        return jsonAntwort({ fehler: "Ungültige Test-Mandanten-ID.", code: "KI_KOSTEN_EINGABE" }, 400);
      }
      if (!gesehen.has(m)) {
        gesehen.add(m);
        bereinigtMandanten.push(m);
      }
    }
    eingabe.erlaubteTestMandanten = bereinigtMandanten;
  }
  if (Object.hasOwn(rumpf, "automatischeAufladungAktiv") && rumpf.automatischeAufladungAktiv !== undefined) {
    if (rumpf.automatischeAufladungAktiv !== false) {
      return jsonAntwort({ fehler: "automatischeAufladungAktiv muss strikt false sein.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.automatischeAufladungAktiv = false;
  }
  if (Object.hasOwn(rumpf, "technischeKiPruefungStatus") && rumpf.technischeKiPruefungStatus !== undefined) {
    if (rumpf.technischeKiPruefungStatus !== "gesperrt_teststopp") {
      return jsonAntwort({ fehler: "technischeKiPruefungStatus muss strikt 'gesperrt_teststopp' sein.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.technischeKiPruefungStatus = "gesperrt_teststopp";
  }
  if (Object.hasOwn(rumpf, "technischeKiPruefungFreigegeben") && rumpf.technischeKiPruefungFreigegeben !== undefined) {
    if (rumpf.technischeKiPruefungFreigegeben !== false) {
      return jsonAntwort({ fehler: "technischeKiPruefungFreigegeben muss strikt false sein.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.technischeKiPruefungFreigegeben = false;
  }
  if (Object.hasOwn(rumpf, "technischeKiPruefungZulaessigerVerbrauchMikro") && rumpf.technischeKiPruefungZulaessigerVerbrauchMikro !== undefined) {
    if (rumpf.technischeKiPruefungZulaessigerVerbrauchMikro !== 0) {
      return jsonAntwort({ fehler: "technischeKiPruefungZulaessigerVerbrauchMikro muss strikt 0 sein.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.technischeKiPruefungZulaessigerVerbrauchMikro = 0;
  }
  for (const feld of [
    "prepaidBasisMikro",
    "gcpGuthabenMikro",
    "technischeKiPruefungBudgetMikro",
    "geschuetzteRestreserveMikro",
    "gesamtBudgetMikro",
    "tagesGrenzeMikro",
    "fenster10MinGrenzeMikro",
    "projektObergrenzeMikro",
  ]) {
    if (!Object.hasOwn(rumpf, feld) || rumpf[feld] === undefined) continue;
    const min = (feld === "gesamtBudgetMikro" || feld === "tagesGrenzeMikro"
      || feld === "fenster10MinGrenzeMikro" || feld === "projektObergrenzeMikro") ? 1 : 0;
    if (!Number.isSafeInteger(rumpf[feld]) || rumpf[feld] < min || rumpf[feld] > PRAXISTEST_MAX_MIKRO) {
      return jsonAntwort({ fehler: `Ungültiger Mikroeuro-Betrag für ${feld}.`, code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe[feld] = rumpf[feld];
  }
  if (Object.hasOwn(rumpf, "phasenMikro") && rumpf.phasenMikro !== undefined) {
    const pm = rumpf.phasenMikro;
    if (!pm || typeof pm !== "object" || Array.isArray(pm)) {
      return jsonAntwort({ fehler: "phasenMikro muss ein Objekt sein.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    const keys = Object.keys(pm);
    if (keys.length !== PRAXISTEST_PHASEN.length || !keys.every((k) => PRAXISTEST_PHASEN_ERLAUBT.has(k))) {
      return jsonAntwort({ fehler: "phasenMikro muss exakt erstlauf, wiederholung, belastungstest enthalten.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    const bereinigtPhasen = {};
    for (const p of PRAXISTEST_PHASEN) {
      if (!Number.isSafeInteger(pm[p]) || pm[p] < 0 || pm[p] > PRAXISTEST_MAX_MIKRO) {
        return jsonAntwort({ fehler: `Ungültiger Mikroeuro-Betrag für phasenMikro.${p}.`, code: "KI_KOSTEN_EINGABE" }, 400);
      }
      bereinigtPhasen[p] = pm[p];
    }
    eingabe.phasenMikro = bereinigtPhasen;
  }
  if (Object.hasOwn(rumpf, "maxDauerStunden") && rumpf.maxDauerStunden !== undefined) {
    const p = dezimalZahlPruefen(rumpf.maxDauerStunden, { min: 0, max: PRAXISTEST_MAX_DAUER_STUNDEN });
    if (!p.ok || p.wert === undefined || p.wert <= 0) {
      return jsonAntwort({ fehler: `maxDauerStunden muss > 0 und <= ${PRAXISTEST_MAX_DAUER_STUNDEN} sein.`, code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.maxDauerStunden = p.wert;
  }
  if (Object.hasOwn(rumpf, "gueltigBisIso") && rumpf.gueltigBisIso !== null && rumpf.gueltigBisIso !== "") {
    if (typeof rumpf.gueltigBisIso !== "string"
      || !PRAXISTEST_ISO_RE.test(rumpf.gueltigBisIso)
      || !kalendertagEcht(rumpf.gueltigBisIso.slice(0, 10))
      || !Number.isFinite(Date.parse(rumpf.gueltigBisIso))) {
      return jsonAntwort({ fehler: "Ungültiges Ablaufdatum (ISO-8601).", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.gueltigBisIso = rumpf.gueltigBisIso;
  }
  if (Object.hasOwn(rumpf, "abschlussGrund") && rumpf.abschlussGrund !== null && rumpf.abschlussGrund !== "") {
    if (typeof rumpf.abschlussGrund !== "string") {
      return jsonAntwort({ fehler: "Ungültige Angabe für abschlussGrund.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    const bereinigtText = rumpf.abschlussGrund.trim();
    // eslint-disable-next-line no-control-regex
    if (bereinigtText.length > PRAXISTEST_GRUND_MAX || /[\u0000-\u001F\u007F]/.test(bereinigtText) || GEHEIM_TEXT_RE.test(bereinigtText)) {
      return jsonAntwort({ fehler: "Ungültige Angabe für abschlussGrund.", code: "KI_KOSTEN_EINGABE" }, 400);
    }
    eingabe.abschlussGrund = bereinigtText;
  }

  try {
    const kiStore = await kiStoreAus(deps);
    const ptMod = await monitoringModulLaden("praxistestBudget", deps);
    if (!ptMod || typeof ptMod.praxistestAktionAusfuehren !== "function") {
      throw new ModulFehler(503, "MODUL_NICHT_VERFUEGBAR", "Praxistest-Budget-Adapter ist nicht verfügbar.");
    }
    const ergebnis = await ptMod.praxistestAktionAusfuehren({
      store: kiStore,
      aktion,
      eingabe,
      env: envAus(deps),
      unterSperre: sperreAus(deps),
      jetzt: () => jetztMs,
    });
    await auditSchreiben(deps, auth.kennung, "ok", `praxistest-budget: ${aktion}`, { rolle: auth.sitzung.rolle });
    return jsonAntwort(ausgabeBereinigen({ ok: true, aktion, praxistest: ergebnis }), 200);
  } catch (e) {
    await auditSchreiben(deps, auth.kennung, "fehler", `praxistest-budget: ${aktion} fehlgeschlagen`, { rolle: auth.sitzung.rolle });
    return modulFehlerAntwort(e);
  }
}

/**
 * Strikt getrennte Kostenzuordnung für die Betreiberkonsole (§ 10).
 * Verhindert jede Vermischung von Pilotbudget, KI-Verbrauch, Tarifkosten,
 * Kundenbudgets und allgemeinen (nicht über KI-Metering erfassten) Betriebskosten.
 * Insbesondere darf die 400-€-Gesamtgrenze nie als vollständig überwacht gelten,
 * solange Nicht-KI-Betriebskosten nicht gemessen werden.
 */
export function baueKostenTrennung({ pilotUebersicht = null, verbrauch = null, kunden = null, qa = false } = {}) {
  const gesamtLimit = qa
    ? null
    : (pilotUebersicht && Number.isSafeInteger(pilotUebersicht.gesamtBetriebsLimitMikroEuro)
      ? pilotUebersicht.gesamtBetriebsLimitMikroEuro
      : null);
  const monatsLimit = qa
    ? null
    : (pilotUebersicht && Number.isSafeInteger(pilotUebersicht.globalesMonatsLimitMikroEuro)
      ? pilotUebersicht.globalesMonatsLimitMikroEuro
      : null);
  return Object.freeze({
    pilotbudget: Object.freeze({
      erfasst: !qa && Boolean(pilotUebersicht),
      gesamtBetriebsLimitMikroEuro: gesamtLimit,
      globalesMonatsLimitMikroEuro: monatsLimit,
      hinweis: "BE-24-Pilotbudget (2.500 Credits / 20 € / 60 Tage je Pilotbetrieb, 100 € globaler Monat Europe/Berlin). Getrennt von Kundenbudgets, Tarifkosten und allgemeinen Betriebskosten.",
    }),
    kiVerbrauch: Object.freeze({
      erfasst: Boolean(verbrauch),
      hinweis: "Gemessene bzw. geschätzte KI-API-Nutzung; getrennt von Tarifpreisen, Kundenbudgets und allgemeinen Betriebskosten.",
    }),
    tarifkosten: Object.freeze({
      erfasst: false,
      status: "getrennt_von_api_kosten",
      hinweis: "Vertragliche Tarifpreise bzw. Erlöse werden strikt getrennt von tatsächlichen KI-API-Kosten geführt.",
    }),
    kundenbudgets: Object.freeze({
      erfasst: Boolean(kunden),
      hinweis: "Reguläre Kunden-KI-Budgets sind strikt vom BE-24-Pilotbudget getrennt.",
    }),
    allgemeineBetriebskosten: Object.freeze({
      erfasst: false,
      status: "nicht_gemessen",
      betragMikroEuro: null,
      hinweis: "Nicht-KI-Betriebskosten (z. B. Hosting, E-Mail, Sicherungen, Domains) werden nicht durch das KI-Kosten-Monitoring gemessen.",
    }),
    gesamtdeckelVollstaendigUeberwacht: false,
    gesamtdeckelHinweis: "Die 400-€-Gesamtgrenze (gesamtBetriebsLimitMikroEuro) deckt ausschließlich erfasste Pilot-/KI-API-Kosten ab. Allgemeine CENTRIC-Betriebskosten außerhalb der KI-Messung sind ungemessen; die Gesamtgrenze gilt daher nicht als vollständig überwacht.",
  });
}

async function pilotMeldung(senden, stufe, bereich, betroffen, zeitIso, referenzId = null) {
  const schweregrad = stufe >= 100 ? "kritisch" : "warnung";
  const uiCode = stufe >= 100 ? "BUDGET_100" : (stufe === 90 ? "BUDGET_90" : undefined);
  const status = stufe >= 100
    ? "Akute Blockade (100 %)"
    : (stufe >= 90 ? "Schwellenwarnung (90 %)" : "Hinweis (75 %)");
  const kurztext = bereich === "global_monat"
    ? `Das globale monatliche KI-Pilotbudget (Europe/Berlin, nur KI-API-Kosten — ohne allgemeine Betriebskosten) hat die Schwelle von ${stufe} % erreicht.`
    : (bereich === "global_gesamt"
      ? `Das globale Gesamt-Pilotbudget (400 €, nur KI-API-Kosten — ohne allgemeine Betriebskosten) hat die Schwelle von ${stufe} % erreicht.`
      : (bereich === "finanzierung"
        ? `Die zugewiesene KI-Pilotfinanzierung hat die Schwelle von ${stufe} % erreicht.`
        : `Ein KI-Pilotbetrieb hat die Budgetschwelle von ${stufe} % erreicht (maßgeblich ist der höhere Anteil von Credits oder API-Kosten).`));
  return senden({
    dienst: "CENTRIC",
    art: `ki-pilot-budget-${stufe}`,
    stufe: schweregrad,
    betroffen,
    zeit: zeitIso,
    kiPayload: {
      schweregrad,
      ...(uiCode ? { uiCode } : {}),
      ...(referenzId ? { referenzId } : {}),
      status,
      titel: `KI-Pilotbudget-Schwelle ${stufe} % erreicht`,
      kurztext,
      empfehlung: "Bitte Einzelheiten in der Betreiberkonsole unter KI-Kosten / Pilotbudgets prüfen und die Meldung persönlich bestätigen.",
      standIso: zeitIso,
      schwelleProzent: stufe,
    },
  });
}

function pilotWarnungZustellzustand(merged) {
  if (merged.mail === "unklar" || merged.push === "unklar") return "klaerung_offen";
  const werte = [merged.mail, merged.push];
  const mindestAngenommen = werte.includes("angenommen");
  const restOk = werte.every((v) => v === "angenommen" || v === "nicht_eingerichtet");
  if (mindestAngenommen && restOk) return "angenommen";
  if (werte.every((v) => v === "nicht_eingerichtet" || v === "fehler_dauerhaft")) return "nicht_zustellbar";
  return "ausstehend";
}

function pilotWarnungInHistorieMerken(h, { kennung, stufe, zeitIso, kanalUpdate, jetztIso, referenzId = null }) {
  const offen = h.ereignisse.find((e) => e.kennung === kennung && !e.ende);
  if (offen) {
    offen.zuletzt = jetztIso;
    const prev = offen.kanalAnnahme && typeof offen.kanalAnnahme === "object" ? offen.kanalAnnahme : {};
    const merged = { ...prev, ...kanalUpdate };
    offen.kanalAnnahme = merged;
    offen.persoenlicherEmpfang = Boolean(offen.quittiert);
    offen.zustellzustand = pilotWarnungZustellzustand(merged);
    if (referenzId && !offen.referenzId) offen.referenzId = referenzId;
    return;
  }
  const stufeText = stufe >= 100 ? "kritisch" : "warnung";
  const merged = { mail: "nicht_eingerichtet", push: "nicht_eingerichtet", ...kanalUpdate };
  h.ereignisse.unshift({
    id: randomBytes(8).toString("hex"),
    kennung,
    ...(referenzId ? { referenzId } : {}),
    stufe: stufeText,
    beginn: zeitIso,
    stufeSeit: zeitIso,
    zuletzt: jetztIso,
    ende: null,
    anzahl: 1,
    quittiert: null,
    eskaliert: 0,
    eskaliertUm: null,
    kanalAnnahme: merged,
    persoenlicherEmpfang: false,
    zustellzustand: pilotWarnungZustellzustand(merged),
  });
}

// Ausschließlich serverinterner Aufruf aus dem einzigen Überwachungstakt (`gesund.mjs`).
// Keine HTTP-Daten und kein Webhook. Nur der tatsächliche Kanaladapter darf einen Ausgang quittieren.
// Alle berechtigten Android-Push-Geräte laufen gebündelt in genau einer `kanal("push", ...)`-Klammer.
export async function pilotWarnTakt(store, stop) {
  if (!istProduktion() || qaModusAktiv() || process.env.CENTRIC_PROBECONTAINER === "ja" || stop()) return;
  await pilotWarnungenBearbeiten(store, async (w, kanal) => {
    const bereich = w.bereich === "betrieb"
      ? "betrieb"
      : (w.bereich === "global_monat" ? "global-monat" : (w.bereich === "global_gesamt" ? "global-gesamt" : "finanzierung"));
    // BUG-24: Tenant-/Stand-Hash-Scoping der alarm:historie-Kennung (ohne Raum-/Mandanten-Klartext).
    const standHash = createHash("sha256").update(String(w.stand || "")).digest("hex").slice(0, 8);
    const kennung = w.bereich === "betrieb"
      ? `ki-pilotbudget:betrieb:${createHash("sha256").update(`${w.raum || ""}:${w.mandantId || ""}`).digest("hex").slice(0, 12)}:${standHash}:${w.stufe}`
      : (w.bereich === "global_monat"
        ? `ki-pilotbudget:global-monat:${w.monat || "unbekannt"}:${w.stufe}`
        : `ki-pilotbudget:${bereich}:${standHash}:${w.stufe}`);
    const op09Teile = ["ki-pilotbudget", kennung, String(w.stand || ""), String(w.stufe)];
    const referenzId = createHash("sha256").update(JSON.stringify(op09Teile)).digest("hex");
    const kanalUpdate = {};
    let mailAufgerufen = false;
    let pushAufgerufen = false;

    const senden = kanaeleSender({
      store,
      webhook: null,
      kundenAdressenLaden: () => kundenAdressenAusStore(store),
      nurAndroidPush: true,
      mailAusfuehren: async (ausfuehren) => {
        const ergebnis = await kanal("mail", async () => {
          mailAufgerufen = true;
          return ausfuehren();
        });
        if (mailAufgerufen) {
          kanalUpdate.mail = kanalZustandAusErgebnis(ergebnis);
        }
        return ergebnis;
      },
      pushBatch: async (geraete, titel, text, pfad, opt) => {
        let erloschenListe = [];
        const ergebnis = await kanal("push", async () => {
          pushAufgerufen = true;
          let angenommen = 0;
          let trocken = 0;
          let gesperrt = 0;
          let konfiguration = 0;
          let unklar = 0;
          for (const g of geraete) {
            if (stop()) {
              unklar += 1;
              continue;
            }
            let r;
            try {
              r = await sendePush(g, titel, text, pfad, opt);
            } catch {
              unklar += 1;
              continue;
            }
            if (r && r.trocken === true) trocken += 1;
            else if (r && r.ok === true) angenommen += 1;
            else if (r && r.erloschen === true) erloschenListe.push(g.endpoint);
            else if (r && r.klasse === "gesperrt") gesperrt += 1;
            else if (r && r.klasse === "konfiguration") konfiguration += 1;
            else unklar += 1;
          }
          if (erloschenListe.length) {
            await historieAendern(store, (h) => {
              h.push = h.push.filter((g) => !erloschenListe.includes(g.endpoint));
            }).catch(() => {});
          }
          if (angenommen === geraete.length) return { ok: true };
          if (angenommen === 0 && unklar === 0) {
            if (trocken > 0) return { ok: true, trocken: true };
            if (erloschenListe.length === geraete.length) return { ok: false, klasse: "erloschen" };
            if (gesperrt > 0) return { ok: false, klasse: "gesperrt" };
            return { ok: false, klasse: "konfiguration" };
          }
          return { ok: false, klasse: "unklar" };
        });
        if (pushAufgerufen) {
          kanalUpdate.push = kanalZustandAusErgebnis(ergebnis);
        }
        return { ...ergebnis, erloschenAnzahl: erloschenListe.length };
      },
    });

    // BUG-27: Wenn OP-09 konfiguriert ist, Versand mit einmalZustellen gegen Doppelversand absichern.
    let versand = null;
    if (process.env.CENTRIC_OP09_RELEASE && process.env.CENTRIC_ZUSTAND) {
      await einmalZustellen(op09Teile, async () => {
        versand = await pilotMeldung(senden, w.stufe, w.bereich, [kennung], w.am, referenzId);
        return versand;
      });
    } else {
      versand = await pilotMeldung(senden, w.stufe, w.bereich, [kennung], w.am, referenzId);
    }
    if (!mailAufgerufen && versand?.kanalAnnahme?.mail && ["nicht_eingerichtet", "abgelehnt", "fehler_dauerhaft"].includes(versand.kanalAnnahme.mail)) {
      kanalUpdate.mail = versand.kanalAnnahme.mail;
    }
    if (!pushAufgerufen && versand?.kanalAnnahme?.push && ["nicht_eingerichtet", "abgelehnt", "fehler_dauerhaft"].includes(versand.kanalAnnahme.push)) {
      kanalUpdate.push = versand.kanalAnnahme.push;
    }

    const zeitIso = typeof w.am === "string" && !Number.isNaN(Date.parse(w.am)) ? w.am : new Date().toISOString();
    const jetztIso = new Date().toISOString();
    await historieAendern(store, (h) => {
      pilotWarnungInHistorieMerken(h, { kennung, stufe: w.stufe, zeitIso, kanalUpdate, jetztIso, referenzId });
    }).catch(() => {
      console.error("[BE24] Ereignisprotokoll für Budgetwarnung konnte nicht fortgeschrieben werden.");
    });

    await protokoll(
      "ki-kosten",
      kennung,
      (kanalUpdate.mail === "unklar" || kanalUpdate.push === "unklar") ? "unklar" : "ok",
      `pilot-warnung: stufe=${w.stufe} bereich=${bereich} ref=${referenzId.slice(0, 12)} mail=${kanalUpdate.mail || "unveraendert"} push=${kanalUpdate.push || "unveraendert"} persoenlicherEmpfang=false`,
      { rolle: "system" },
    ).catch(() => {});
    return versand;
  }, stop);
}

/**
 * Kompatibilitätshülle ohne Direktversand (§ 10):
 * BE-24-Schwellenwarnungen (75/90/100 %) werden ausschließlich über `pilotWarnTakt`
 * im einzigen vorhandenen Überwachungstakt (`server/lib/gesund.mjs`) aus dem
 * persistierten `warnAusgang`-Zustand versendet. Kein zweiter Versandweg und
 * keine vorzeitigen Deduplizierungsmarker.
 */
export async function pilotSchwellenAlarmSenden(_centricStore, warnungenNeu, deps = {}) {
  const anzahl = Array.isArray(warnungenNeu) ? warnungenNeu.length : 0;
  if (anzahl > 0) {
    await auditSchreiben(deps, "system", "delegiert", `pilot-schwellenalarm: ${anzahl} an einzelnen Überwachungstakt delegiert`);
  }
  return { gesendet: 0, delegiertAnTakt: true, grund: "einzel_ueberwachungstakt" };
}

function pilotStoreAus(auth, deps) {
  return (deps && deps.centricStore) || auth.sitzungStore;
}

function pilotTextPruefen(wert, { maxLen = PILOT_TEXT_MAX_GRUND, pflicht = false } = {}) {
  if (wert === undefined || wert === null || wert === "") {
    return pflicht ? { ok: false } : { ok: true, wert: null };
  }
  if (typeof wert !== "string") return { ok: false };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(wert) || GEHEIM_TEXT_RE.test(wert)) return { ok: false };
  const sauber = wert.trim();
  if (sauber.length > maxLen) return { ok: false };
  if (pflicht && sauber.length < 1) return { ok: false };
  return { ok: true, wert: sauber || null };
}

function pilotIntPruefen(wert, { max = PILOT_MAX_MIKRO_EURO, pflicht = false } = {}) {
  if (wert === undefined || wert === null) {
    return pflicht ? { ok: false } : { ok: true, wert: undefined };
  }
  if (!Number.isSafeInteger(wert) || wert < 0 || wert > max) return { ok: false };
  return { ok: true, wert };
}

function pilotUnbekannteKeysVorhanden(rumpf, erlaubteKeys) {
  return Object.keys(rumpf).some((k) => !erlaubteKeys.has(k));
}

function pilotFehlerAntwort(ergebnis) {
  const grund = ergebnis && typeof ergebnis.grund === "string" ? ergebnis.grund : "fehler";
  if (grund === "kein_pilot" || grund === "anfrage_nicht_gefunden") {
    return jsonAntwort({ fehler: "Pilotbudget oder Anfrage nicht gefunden.", code: "KI_PILOT_NICHT_GEFUNDEN" }, 404);
  }
  if (grund === "bereits_entschieden") {
    return jsonAntwort({ fehler: "Diese Anfrage wurde bereits entschieden.", code: "KI_PILOT_KONFLIKT" }, 409);
  }
  if (grund === "store_nicht_verfuegbar" || grund.endsWith("_lesefehler") || grund === "lesefehler" || grund.endsWith("_ungueltig") && (grund.startsWith("konfig_") || grund.startsWith("index_") || grund.startsWith("global_") || grund.startsWith("gesamt_") || grund.startsWith("betrieb_") || grund.startsWith("anfragen_"))) {
    return jsonAntwort({ fehler: "Pilotbudget-Speicher ist vorübergehend nicht verfügbar.", code: "KI_PILOT_SPEICHER_FEHLER" }, 503);
  }
  return jsonAntwort({ fehler: "Ungültige Pilotbudget-Eingabe.", code: "KI_PILOT_EINGABE", grund }, 400);
}

function pilotDetailZuCsvZeile(d) {
  const a = d && d.ausschoepfung && typeof d.ausschoepfung === "object" ? d.ausschoepfung : {};
  const limitMikro = Number.isSafeInteger(d.kostenLimitMikroEuro) ? d.kostenLimitMikroEuro : 0;
  const verbrMikro = Number.isSafeInteger(d.verbrauchtMikroEuro) ? d.verbrauchtMikroEuro : 0;
  return [
    d.raum,
    d.mandantId,
    d.unternehmensName,
    d.pilotNummer ?? "",
    d.pilotBeginn,
    d.pilotEnde,
    d.verbleibendeTage,
    d.abgelaufen,
    d.pausiert,
    d.sperrgrund ?? "",
    d.zugewiesenCredits,
    d.verbrauchtCredits,
    d.reserviertCredits,
    d.restCredits,
    limitMikro,
    verbrMikro,
    d.reserviertMikroEuro,
    d.restMikroEuro,
    (limitMikro / MIKRO_JE_EURO).toFixed(6),
    (verbrMikro / MIKRO_JE_EURO).toFixed(6),
    a.warnstufe ?? 0,
    a.erschoepft ?? false,
    a.erschoepfungsGrund ?? "",
    d.erfolgAufrufe ?? 0,
    d.fehlerAufrufe ?? 0,
    d.letzteNutzungAm ?? "",
  ].map((z) => csvZelleSicher(z)).join(",");
}

/** Handler 9: GET /api/betreiber/ki-kosten/pilot/uebersicht */
export async function kiKostenPilotUebersichtHandler(req, deps = {}) {
  if (req.method !== "GET") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
  const auth = await betreiberPruefen(req, deps, "pilot-uebersicht");
  if (auth.antwort) return auth.antwort;
  try {
    const jetztMs = jetztMsAus(deps);
    const pilotStore = pilotStoreAus(auth, deps);
    const qa = await qaLeseKontext(auth, deps);
    let guthabenStatus = null;
    if (!qa) {
      try {
        const kiStore = await kiStoreAus(deps);
        const guthabenMod = await monitoringModulLaden("guthabenStatus", deps);
        if (guthabenMod && typeof guthabenMod.guthabenStatusLesen === "function") {
          guthabenStatus = (await guthabenMod.guthabenStatusLesen({
            store: kiStore,
            env: envAus(deps),
            jetzt: () => jetztMs,
          })) ?? null;
        }
      } catch {
        guthabenStatus = null;
      }
    }
    const uebersicht = await pilotBudgetUebersicht(pilotStore, {
      guthabenStatus,
      ...(qa ? { raumFilter: qa.raum, mandantFilter: qa.allowedMandantIds } : {}),
      jetzt: () => jetztMs,
    });
    if (!uebersicht || uebersicht.ok !== true) return pilotFehlerAntwort(uebersicht);
    if (qa) {
      const piloten = Array.isArray(uebersicht.piloten)
        ? uebersicht.piloten.filter((p) => p && p.raum === qa.raum && qa.allowedMandantIds.has(p.mandantId))
        : [];
      const warnungenUndSperrgruende = Array.isArray(uebersicht.warnungenUndSperrgruende)
        ? uebersicht.warnungenUndSperrgruende.filter((w) => w && w.ebene === "betrieb" && "raum" in w && w.raum === qa.raum && "mandantId" in w && typeof w.mandantId === "string" && qa.allowedMandantIds.has(w.mandantId))
        : [];
      const aktivePiloten = piloten.filter((p) => !p.abgelaufen && !p.pausiert).length;
      const abgelaufenePiloten = piloten.filter((p) => p.abgelaufen).length;
      const gesperrteKontingente = piloten.filter((p) => p.pausiert || p.erschoepft).length;
      const creditsZugewiesenGesamt = piloten.reduce((s, p) => s + (Number.isSafeInteger(p.zugewiesenCredits) ? p.zugewiesenCredits : 0), 0);
      const creditsVerbrauchtGesamt = piloten.reduce((s, p) => s + (Number.isSafeInteger(p.verbrauchtCredits) ? p.verbrauchtCredits : 0), 0);
      const creditsRestGesamt = piloten.reduce((s, p) => s + (Number.isSafeInteger(p.restCredits) ? p.restCredits : 0), 0);
      const kostenSeitBeginnMikroEuro = piloten.reduce((s, p) => s + (Number.isSafeInteger(p.verbrauchtMikroEuro) ? p.verbrauchtMikroEuro : 0), 0);
      const reserviertGesamtMikroEuro = piloten.reduce((s, p) => s + (Number.isSafeInteger(p.reserviertMikroEuro) ? p.reserviertMikroEuro : 0), 0);
      const zugesagteBudgetsGesamtMikroEuro = piloten.filter((p) => !p.abgelaufen).reduce((s, p) => s + (Number.isSafeInteger(p.kostenLimitMikroEuro) ? p.kostenLimitMikroEuro : 0), 0);
      return jsonAntwort(ausgabeBereinigen({
        ok: true,
        standTag: betriebstag(new Date(jetztMs)),
        standIso: uebersicht.standIso,
        monat: uebersicht.monat,
        aktivePiloten,
        abgelaufenePiloten,
        gesperrteKontingente,
        offeneAnfragen: null,
        creditsZugewiesenGesamt,
        creditsVerbrauchtGesamt,
        creditsRestGesamt,
        kostenMonatMikroEuro: null,
        kostenSeitBeginnMikroEuro,
        globalesMonatsLimitMikroEuro: null,
        globalesMonatsRestMikroEuro: null,
        gesamtBetriebsLimitMikroEuro: null,
        reserviertGesamtMikroEuro,
        reserviertMonatMikroEuro: null,
        zugesagteBudgetsGesamtMikroEuro,
        rechnerischeUeberbelegungMikroEuro: null,
        rechnerischeUeberbelegungFinanzierungMikroEuro: null,
        prognoseMonatMikroEuro: null,
        zugewiesenePilotFinanzierungMikroEuro: null,
        finanzierungRestMikroEuro: null,
        finanzierungFehlt: null,
        guthabenStand: null,
        warnungenUndSperrgruende,
        globalPausiert: null,
        piloten,
        kostenTrennung: baueKostenTrennung({ qa: true }),
      }), 200);
    }
    return jsonAntwort(ausgabeBereinigen({
      ...uebersicht,
      ok: true,
      standTag: betriebstag(new Date(jetztMs)),
      kostenTrennung: baueKostenTrennung({ pilotUebersicht: uebersicht, qa: false }),
    }), 200);
  } catch (e) {
    return modulFehlerAntwort(e);
  }
}

/** Handler 10: GET /api/betreiber/ki-kosten/pilot/export?format=json|csv */
export async function kiKostenPilotExportHandler(req, deps = {}) {
  if (req.method !== "GET") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
  const auth = await betreiberPruefen(req, deps, "pilot-export");
  if (auth.antwort) return auth.antwort;
  const url = urlAusReq(req);
  if (!url) return jsonAntwort({ fehler: "Ungültige URL.", code: "KI_KOSTEN_PFAD_UNGUELTIG" }, 400);
  const formatRoh = url.searchParams.get("format");
  const format = formatRoh === null || formatRoh === "" ? "json" : formatRoh.trim().toLowerCase();
  if (format !== "json" && format !== "csv") {
    return jsonAntwort({ fehler: "Exportformat muss „json“ oder „csv“ sein.", code: "KI_PILOT_EINGABE" }, 400);
  }
  try {
    const jetztMs = jetztMsAus(deps);
    const pilotStore = pilotStoreAus(auth, deps);
    const qa = await qaLeseKontext(auth, deps);
    const exportErg = await pilotBudgetExportDaten(pilotStore, {
      format: "json",
      jetzt: () => jetztMs,
    });
    if (!exportErg || exportErg.ok !== true) return pilotFehlerAntwort(exportErg);
    const datumMarke = betriebstag(new Date(jetztMs));
    const rohDaten = /** @type {Record<string, any>} */ (
      "daten" in exportErg && exportErg.daten && typeof exportErg.daten === "object" ? exportErg.daten : {}
    );
    const piloten = Array.isArray(rohDaten.piloten)
      ? (qa
        ? rohDaten.piloten.filter((p) => p && p.raum === qa.raum && qa.allowedMandantIds.has(p.mandantId))
        : rohDaten.piloten)
      : [];
    const anfragen = Array.isArray(rohDaten.anfragen)
      ? (qa
        ? rohDaten.anfragen.filter((a) => a && a.raum === qa.raum && qa.allowedMandantIds.has(a.mandantId))
        : rohDaten.anfragen)
      : [];
    const bereinigtePiloten = ausgabeBereinigen(piloten);
    await auditSchreiben(deps, auth.kennung, "ok", `pilot-export: ${format}`, { rolle: auth.sitzung.rolle });
    if (format === "csv") {
      const kopf = PILOT_CSV_SPALTEN.map((s) => csvZelleSicher(s)).join(",");
      const zeilen = bereinigtePiloten.map((d) => pilotDetailZuCsvZeile(d));
      const csvInhalt = [kopf, ...zeilen].join("\n");
      const dateiname = sichererExportDateiname(`ki-pilotbudget-${datumMarke}.csv`, `ki-pilotbudget-${datumMarke}.csv`);
      return new Response(csvInhalt, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${dateiname}"`,
          ...SICHERE_KOPFZEILEN,
        },
      });
    }
    const dateiname = sichererExportDateiname(
      ("dateiname" in exportErg && typeof exportErg.dateiname === "string" && exportErg.dateiname) || `ki-pilotbudget-${datumMarke}.json`,
      `ki-pilotbudget-${datumMarke}.json`,
    );
    const nutzlast = qa
      ? {
        standIso: rohDaten.standIso ?? new Date(jetztMs).toISOString(),
        piloten: bereinigtePiloten,
        anfragen: ausgabeBereinigen(anfragen),
        kostenTrennung: baueKostenTrennung({ qa: true }),
      }
      : ausgabeBereinigen({
        ...rohDaten,
        piloten: bereinigtePiloten,
        anfragen,
        kostenTrennung: baueKostenTrennung({ pilotUebersicht: rohDaten, qa: false }),
      });
    return new Response(JSON.stringify({ ok: true, standTag: datumMarke, daten: nutzlast }), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${dateiname}"`,
        ...SICHERE_KOPFZEILEN,
      },
    });
  } catch (e) {
    return modulFehlerAntwort(e);
  }
}

/** Handler 11: GET /api/betreiber/ki-kosten/pilot/:mandantId?raum= */
export async function kiKostenPilotDetailHandler(req, mandantId, deps = {}) {
  if (req.method !== "GET") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
  const auth = await betreiberPruefen(req, deps, "pilot-detail");
  if (auth.antwort) return auth.antwort;
  if (typeof mandantId !== "string" || !MANDANT_ID_RE.test(mandantId)) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "pilot-detail: ungültige Mandantenkennung", { rolle: auth.sitzung.rolle });
    return jsonAntwort({ fehler: "Ungültige Mandantenkennung.", code: "KI_KOSTEN_MANDANT_UNGUELTIG" }, 400);
  }
  const url = urlAusReq(req);
  if (!url) return jsonAntwort({ fehler: "Ungültige URL.", code: "KI_KOSTEN_PFAD_UNGUELTIG" }, 400);
  const raumRoh = url.searchParams.get("raum");
  let raum = null;
  if (raumRoh !== null && raumRoh !== "") {
    const r = raumRoh.trim();
    if (!MANDANT_ID_RE.test(r)) {
      await auditSchreiben(deps, auth.kennung, "abgewiesen", "pilot-detail: ungültige Raumkennung", { rolle: auth.sitzung.rolle });
      return jsonAntwort({ fehler: "Ungültige Raumkennung.", code: "KI_PILOT_EINGABE" }, 400);
    }
    raum = r;
  }
  try {
    const jetztMs = jetztMsAus(deps);
    const pilotStore = pilotStoreAus(auth, deps);
    const qa = await qaLeseKontext(auth, deps);
    if (qa) {
      if ((raum !== null && raum !== qa.raum) || !qa.allowedMandantIds.has(mandantId)) {
        await auditSchreiben(deps, auth.kennung, "abgewiesen", "pilot-detail: Mandant außerhalb QA-Datenraum", { rolle: auth.sitzung.rolle });
        return jsonAntwort({ fehler: "Mandant gehört nicht zum gebundenen QA-Datenraum.", code: "QA_RAUM_ZUGRIFF_VERWEIGERT" }, 403);
      }
      raum = qa.raum;
    }
    if (raum === null) {
      const uebersicht = await pilotBudgetUebersicht(pilotStore, { jetzt: () => jetztMs });
      if (!uebersicht || uebersicht.ok !== true) return pilotFehlerAntwort(uebersicht);
      const treffer = (Array.isArray(uebersicht.piloten) ? uebersicht.piloten : [])
        .filter((p) => p && p.mandantId === mandantId);
      if (treffer.length === 0) {
        return jsonAntwort({ fehler: "Pilotbudget nicht gefunden.", code: "KI_PILOT_NICHT_GEFUNDEN" }, 404);
      }
      if (treffer.length > 1) {
        return jsonAntwort({ fehler: "Mehrdeutige Mandantenkennung. Bitte Parameter raum angeben.", code: "KI_PILOT_RAUM_MEHRDEUTIG" }, 409);
      }
      raum = treffer[0].raum;
    }
    const detailRes = await pilotBudgetDetailErgebnis(pilotStore, { raum, mandantId, jetzt: () => jetztMs });
    if (!detailRes || !detailRes.ok) {
      if (detailRes && detailRes.status === "fehlt") {
        return jsonAntwort({ fehler: "Pilotbudget nicht gefunden.", code: "KI_PILOT_NICHT_GEFUNDEN" }, 404);
      }
      return jsonAntwort({ fehler: "Pilotbudget-Speicher ist vorübergehend nicht verfügbar.", code: "KI_PILOT_SPEICHER_FEHLER" }, 503);
    }
    return jsonAntwort(ausgabeBereinigen({
      ok: true,
      standTag: betriebstag(new Date(jetztMs)),
      ...detailRes.detail,
    }), 200);
  } catch (e) {
    return modulFehlerAntwort(e);
  }
}

/** Handler 12: POST /api/betreiber/ki-kosten/pilot/konfig */
export async function kiKostenPilotKonfigHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "pilot-konfig: Herkunft abgewiesen");
    return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }
  const auth = await betreiberPruefen(req, deps, "pilot-konfig");
  if (auth.antwort) return auth.antwort;
  const qaSperre = await qaSchreibsperrePruefen(auth, deps, "pilot-konfig");
  if (qaSperre) return qaSperre;
  const jetztMs = jetztMsAus(deps);
  if (!sitzungFrisch(auth.sitzung, jetztMs)) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "pilot-konfig: Sitzung nicht frisch", { rolle: auth.sitzung.rolle });
    return neuAnmeldenAntwort();
  }
  const body = await jsonRumpfPruefen(req, MAX_BODY_GUTHABEN_BYTES);
  if (body.antwort) return body.antwort;
  const rumpf = body.rumpf;
  const faktorFehler = await betreiberSchreibFaktorPruefen(auth, deps, rumpf.zweifaktor, "KI-Pilotbudget Konfiguration");
  if (faktorFehler) return faktorFehler;
  if (pilotUnbekannteKeysVorhanden(rumpf, PILOT_KONFIG_ERLAUBTE_KEYS)) {
    return jsonAntwort({ fehler: "Unzulässiges Feld im Anfragerumpf.", code: "KI_PILOT_EINGABE" }, 400);
  }
  const begr = pilotTextPruefen(rumpf.begruendung, { maxLen: PILOT_TEXT_MAX_GRUND, pflicht: true });
  if (!begr.ok) {
    return jsonAntwort({ fehler: "Pflichtbegründung (1–500 Zeichen, ohne Steuerzeichen oder Geheimnisse) erforderlich.", code: "KI_PILOT_EINGABE" }, 400);
  }
  const eingabe = { von: auth.kennung, begruendung: begr.wert, jetzt: () => jetztMs };
  const geaenderteFelder = [];
  for (const [feld, max] of /** @type {Array<[string, number]>} */ ([
    ["standardCredits", PILOT_MAX_CREDITS],
    ["standardKostenLimitMikroEuro", PILOT_MAX_MIKRO_EURO],
    ["globalesMonatsLimitMikroEuro", PILOT_MAX_MIKRO_EURO],
    ["gesamtBetriebsLimitMikroEuro", PILOT_MAX_MIKRO_EURO],
    ["zugewiesenePilotFinanzierungMikroEuro", PILOT_MAX_MIKRO_EURO],
  ])) {
    if (!Object.hasOwn(rumpf, feld) || rumpf[feld] === undefined) continue;
    const p = pilotIntPruefen(rumpf[feld], { max, pflicht: true });
    if (!p.ok) return jsonAntwort({ fehler: `Ungültiger Ganzzahlwert für ${feld}.`, code: "KI_PILOT_EINGABE" }, 400);
    eingabe[feld] = p.wert;
    geaenderteFelder.push(feld);
  }
  if (Object.hasOwn(rumpf, "globalPausiert") && rumpf.globalPausiert !== undefined) {
    if (typeof rumpf.globalPausiert !== "boolean") {
      return jsonAntwort({ fehler: "globalPausiert muss boolean sein.", code: "KI_PILOT_EINGABE" }, 400);
    }
    eingabe.globalPausiert = rumpf.globalPausiert;
    geaenderteFelder.push("globalPausiert");
  }
  if (geaenderteFelder.length === 0) {
    return jsonAntwort({ fehler: "Mindestens ein Konfigurationsfeld ist erforderlich.", code: "KI_PILOT_EINGABE" }, 400);
  }
  try {
    const pilotStore = pilotStoreAus(auth, deps);
    const unterSperre = sperreAus(deps);
    const ergebnis = await unterSperre(PILOT_KONFIG_LOCK, () => pilotBudgetKonfigAktualisieren(pilotStore, eingabe));
    if (!ergebnis || ergebnis.ok !== true) {
      await auditSchreiben(deps, auth.kennung, "abgewiesen", "pilot-konfig: abgelehnt", { rolle: auth.sitzung.rolle });
      return pilotFehlerAntwort(ergebnis);
    }
    await auditSchreiben(deps, auth.kennung, "ok", `pilot-konfig: aktualisiert (${geaenderteFelder.join(",")})`, { rolle: auth.sitzung.rolle });
    return jsonAntwort(ausgabeBereinigen({ ok: true, konfig: ergebnis.konfig }), 200);
  } catch (e) {
    await auditSchreiben(deps, auth.kennung, "fehler", "pilot-konfig: fehlgeschlagen", { rolle: auth.sitzung.rolle });
    return modulFehlerAntwort(e);
  }
}

/** Handler 13: POST /api/betreiber/ki-kosten/pilot/aktion */
export async function kiKostenPilotAktionHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "pilot-aktion: Herkunft abgewiesen");
    return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }
  const auth = await betreiberPruefen(req, deps, "pilot-aktion");
  if (auth.antwort) return auth.antwort;
  const qaSperre = await qaSchreibsperrePruefen(auth, deps, "pilot-aktion");
  if (qaSperre) return qaSperre;
  const jetztMs = jetztMsAus(deps);
  if (!sitzungFrisch(auth.sitzung, jetztMs)) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "pilot-aktion: Sitzung nicht frisch", { rolle: auth.sitzung.rolle });
    return neuAnmeldenAntwort();
  }
  const body = await jsonRumpfPruefen(req, MAX_BODY_GUTHABEN_BYTES, { erlaubeRaum: true });
  if (body.antwort) return body.antwort;
  const rumpf = body.rumpf;
  const faktorFehler = await betreiberSchreibFaktorPruefen(auth, deps, rumpf.zweifaktor, "KI-Pilotbudget Aktion");
  if (faktorFehler) return faktorFehler;
  if (pilotUnbekannteKeysVorhanden(rumpf, PILOT_AKTION_ERLAUBTE_KEYS)) {
    return jsonAntwort({ fehler: "Unzulässiges Feld im Anfragerumpf.", code: "KI_PILOT_EINGABE" }, 400);
  }
  const raum = typeof rumpf.raum === "string" ? rumpf.raum.trim() : "";
  const mandantId = typeof rumpf.mandantId === "string" ? rumpf.mandantId.trim() : "";
  if (!MANDANT_ID_RE.test(raum) || !MANDANT_ID_RE.test(mandantId)) {
    return jsonAntwort({ fehler: "Ungültige Raum- oder Mandantenkennung.", code: "KI_PILOT_EINGABE" }, 400);
  }
  const aktion = typeof rumpf.aktion === "string" ? rumpf.aktion.trim() : "";
  if (!PILOT_BETREIBER_AKTIONEN_SET.has(aktion)) {
    return jsonAntwort({ fehler: "Ungültige Pilotbudget-Aktion.", code: "KI_PILOT_EINGABE" }, 400);
  }
  const grund = pilotTextPruefen(rumpf.grund, { maxLen: PILOT_TEXT_MAX_GRUND, pflicht: true });
  if (!grund.ok) {
    return jsonAntwort({ fehler: "Pflichtgrund (1–500 Zeichen, ohne Steuerzeichen oder Geheimnisse) erforderlich.", code: "KI_PILOT_EINGABE" }, 400);
  }
  const cr = pilotIntPruefen(rumpf.credits, { max: PILOT_MAX_CREDITS });
  const me = pilotIntPruefen(rumpf.kostenLimitMikroEuro, { max: PILOT_MAX_MIKRO_EURO });
  if (!cr.ok || !me.ok) {
    return jsonAntwort({ fehler: "Ungültiger Betrag für credits oder kostenLimitMikroEuro.", code: "KI_PILOT_EINGABE" }, 400);
  }
  try {
    const pilotStore = pilotStoreAus(auth, deps);
    const unterSperre = sperreAus(deps);
    const ergebnis = await unterSperre(pilotBetriebLock(raum, mandantId), () => pilotBudgetBetreiberAktion(pilotStore, {
      raum,
      mandantId,
      aktion,
      credits: cr.wert,
      kostenLimitMikroEuro: me.wert,
      grund: grund.wert,
      von: auth.kennung,
      jetzt: () => jetztMs,
    }));
    if (!ergebnis || ergebnis.ok !== true) {
      await auditSchreiben(deps, auth.kennung, "abgewiesen", `pilot-aktion: ${aktion} abgelehnt`, { rolle: auth.sitzung.rolle });
      return pilotFehlerAntwort(ergebnis);
    }
    await auditSchreiben(deps, auth.kennung, "ok", `pilot-aktion: ${aktion} (${raum}/${mandantId})`, { rolle: auth.sitzung.rolle });
    return jsonAntwort(ausgabeBereinigen({
      ok: true,
      aktion,
      betrieb: ergebnis.betrieb,
      ausschoepfung: ergebnis.ausschoepfung,
    }), 200);
  } catch (e) {
    await auditSchreiben(deps, auth.kennung, "fehler", `pilot-aktion: ${aktion} fehlgeschlagen`, { rolle: auth.sitzung.rolle });
    return modulFehlerAntwort(e);
  }
}

/** Handler 14: POST /api/betreiber/ki-kosten/pilot/anfrage-entscheiden */
export async function kiKostenPilotAnfrageEntscheidenHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "pilot-anfrage-entscheiden: Herkunft abgewiesen");
    return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }
  const auth = await betreiberPruefen(req, deps, "pilot-anfrage-entscheiden");
  if (auth.antwort) return auth.antwort;
  const qaSperre = await qaSchreibsperrePruefen(auth, deps, "pilot-anfrage-entscheiden");
  if (qaSperre) return qaSperre;
  const jetztMs = jetztMsAus(deps);
  if (!sitzungFrisch(auth.sitzung, jetztMs)) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "pilot-anfrage-entscheiden: Sitzung nicht frisch", { rolle: auth.sitzung.rolle });
    return neuAnmeldenAntwort();
  }
  const body = await jsonRumpfPruefen(req, MAX_BODY_GUTHABEN_BYTES);
  if (body.antwort) return body.antwort;
  const rumpf = body.rumpf;
  const faktorFehler = await betreiberSchreibFaktorPruefen(auth, deps, rumpf.zweifaktor, "KI-Pilotbudget Nachbewilligung");
  if (faktorFehler) return faktorFehler;
  if (pilotUnbekannteKeysVorhanden(rumpf, PILOT_ENTSCHEIDUNG_ERLAUBTE_KEYS)) {
    return jsonAntwort({ fehler: "Unzulässiges Feld im Anfragerumpf.", code: "KI_PILOT_EINGABE" }, 400);
  }
  const anfrageId = typeof rumpf.anfrageId === "string" ? rumpf.anfrageId.trim() : "";
  if (!PILOT_ANFRAGE_ID_RE.test(anfrageId)) {
    return jsonAntwort({ fehler: "Ungültige Anfrage-ID.", code: "KI_PILOT_EINGABE" }, 400);
  }
  const entscheidung = typeof rumpf.entscheidung === "string" ? rumpf.entscheidung.trim() : "";
  if (!PILOT_ANFRAGE_ENTSCHEIDUNGEN_SET.has(entscheidung)) {
    return jsonAntwort({ fehler: "Ungültige Entscheidung.", code: "KI_PILOT_EINGABE" }, 400);
  }
  const begr = pilotTextPruefen(rumpf.begruendung, { maxLen: PILOT_TEXT_MAX_GRUND, pflicht: true });
  const komm = pilotTextPruefen(rumpf.kommentarKunde, { maxLen: PILOT_TEXT_MAX_KOMMENTAR, pflicht: false });
  const verm = pilotTextPruefen(rumpf.internVermerk, { maxLen: PILOT_TEXT_MAX_KOMMENTAR, pflicht: false });
  if (!begr.ok || !komm.ok || !verm.ok) {
    return jsonAntwort({ fehler: "Ungültige Textangabe (Begründung Pflicht, ohne Steuerzeichen oder Geheimnisse).", code: "KI_PILOT_EINGABE" }, 400);
  }
  const bewCr = pilotIntPruefen(rumpf.bewilligteCredits, { max: PILOT_MAX_CREDITS });
  const bewMe = pilotIntPruefen(rumpf.bewilligteKostenLimitErhoehungMikroEuro, { max: PILOT_MAX_MIKRO_EURO });
  if (!bewCr.ok || !bewMe.ok) {
    return jsonAntwort({ fehler: "Ungültiger Bewilligungsbetrag.", code: "KI_PILOT_EINGABE" }, 400);
  }
  try {
    const pilotStore = pilotStoreAus(auth, deps);
    const unterSperre = sperreAus(deps);
    const ergebnis = await unterSperre(PILOT_ANFRAGEN_LOCK, () => pilotNachbewilligungEntscheiden(pilotStore, {
      anfrageId,
      entscheidung,
      bewilligteCredits: bewCr.wert,
      bewilligteKostenLimitErhoehungMikroEuro: bewMe.wert,
      kommentarKunde: komm.wert,
      internVermerk: verm.wert,
      von: auth.kennung,
      begruendung: begr.wert,
      jetzt: () => jetztMs,
    }));
    if (!ergebnis || ergebnis.ok !== true) {
      await auditSchreiben(deps, auth.kennung, "abgewiesen", `pilot-anfrage: ${entscheidung} abgelehnt`, { rolle: auth.sitzung.rolle });
      return pilotFehlerAntwort(ergebnis);
    }
    await auditSchreiben(deps, auth.kennung, "ok", `pilot-anfrage: ${entscheidung} (${anfrageId})`, { rolle: auth.sitzung.rolle });
    return jsonAntwort(ausgabeBereinigen({
      ok: true,
      anfrage: ergebnis.anfrage,
      betrieb: ergebnis.betrieb,
    }), 200);
  } catch (e) {
    await auditSchreiben(deps, auth.kennung, "fehler", `pilot-anfrage: ${entscheidung} fehlgeschlagen`, { rolle: auth.sitzung.rolle });
    return modulFehlerAntwort(e);
  }
}

/** Handler 15: POST /api/betreiber/ki-kosten/pilot/abgleichen */
export async function kiKostenPilotAbgleichenHandler(req, deps = {}) {
  if (req.method !== "POST") return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "pilot-abgleichen: Herkunft abgewiesen");
    return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }
  const auth = await betreiberPruefen(req, deps, "pilot-abgleichen");
  if (auth.antwort) return auth.antwort;
  const qaSperre = await qaSchreibsperrePruefen(auth, deps, "pilot-abgleichen");
  if (qaSperre) return qaSperre;
  const jetztMs = jetztMsAus(deps);
  if (!sitzungFrisch(auth.sitzung, jetztMs)) {
    await auditSchreiben(deps, auth.kennung, "abgewiesen", "pilot-abgleichen: Sitzung nicht frisch", { rolle: auth.sitzung.rolle });
    return neuAnmeldenAntwort();
  }
  const body = await jsonRumpfPruefen(req, MAX_BODY_GUTHABEN_BYTES, { erlaubeRaum: true });
  if (body.antwort) return body.antwort;
  const rumpf = body.rumpf;
  const faktorFehler = await betreiberSchreibFaktorPruefen(auth, deps, rumpf.zweifaktor, "KI-Pilotbudget Abgleich");
  if (faktorFehler) return faktorFehler;
  if (pilotUnbekannteKeysVorhanden(rumpf, PILOT_ABGLEICHEN_ERLAUBTE_KEYS)) {
    return jsonAntwort({ fehler: "Unzulässiges Feld im Anfragerumpf.", code: "KI_PILOT_EINGABE" }, 400);
  }
  const hatRaum = Object.hasOwn(rumpf, "raum") && rumpf.raum !== null && rumpf.raum !== "";
  const hatMandant = Object.hasOwn(rumpf, "mandantId") && rumpf.mandantId !== null && rumpf.mandantId !== "";
  if (hatRaum !== hatMandant) {
    return jsonAntwort({ fehler: "raum und mandantId müssen gemeinsam angegeben werden.", code: "KI_PILOT_EINGABE" }, 400);
  }
  let raum = null;
  let mandantId = null;
  if (hatRaum && hatMandant) {
    raum = typeof rumpf.raum === "string" ? rumpf.raum.trim() : "";
    mandantId = typeof rumpf.mandantId === "string" ? rumpf.mandantId.trim() : "";
    if (!MANDANT_ID_RE.test(raum) || !MANDANT_ID_RE.test(mandantId)) {
      return jsonAntwort({ fehler: "Ungültige Raum- oder Mandantenkennung.", code: "KI_PILOT_EINGABE" }, 400);
    }
  }
  let monat = null;
  if (Object.hasOwn(rumpf, "monat") && rumpf.monat !== null && rumpf.monat !== "") {
    if (typeof rumpf.monat !== "string" || !MONAT_RE.test(rumpf.monat.trim())) {
      return jsonAntwort({ fehler: "Ungültiger Monat (JJJJ-MM).", code: "KI_PILOT_EINGABE" }, 400);
    }
    monat = rumpf.monat.trim();
  }
  try {
    const pilotStore = pilotStoreAus(auth, deps);
    const ergebnis = (raum && mandantId)
      ? await pilotBudgetAbgleichen(pilotStore, { raum, mandantId, ...(monat ? { monat } : {}), jetzt: () => jetztMs })
      : await pilotBudgetAlleAbgleichen(pilotStore, { ...(monat ? { monat } : {}), jetzt: () => jetztMs });
    if (!ergebnis || ergebnis.ok !== true) {
      await auditSchreiben(deps, auth.kennung, "abgewiesen", "pilot-abgleichen: abgelehnt", { rolle: auth.sitzung.rolle });
      return pilotFehlerAntwort(ergebnis);
    }
    await auditSchreiben(
      deps,
      auth.kennung,
      "ok",
      raum && mandantId ? `pilot-abgleichen: ${raum}/${mandantId}` : "pilot-abgleichen: alle",
      { rolle: auth.sitzung.rolle },
    );
    return jsonAntwort(ausgabeBereinigen({
      ok: true,
      standTag: betriebstag(new Date(jetztMs)),
      ...ergebnis,
    }), 200);
  } catch (e) {
    await auditSchreiben(deps, auth.kennung, "fehler", "pilot-abgleichen: fehlgeschlagen", { rolle: auth.sitzung.rolle });
    return modulFehlerAntwort(e);
  }
}

/** Zentraler Verteiler für alle 15 Routen des KI-Kosten-Monitorings inkl. Pilotbudget (BE-24). */
export async function kiKostenBehandeln(req, deps = {}) {
  const rohPfad = rohPfadAusUrl(req.url);
  if (pfadVerdaechtig(rohPfad)) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "pfad: verdächtige Pfadsequenz");
    return jsonAntwort({ fehler: "Ungültiger Pfad.", code: "KI_KOSTEN_PFAD_UNGUELTIG" }, 400);
  }
  const url = urlAusReq(req);
  if (!url) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "pfad: ungültige URL");
    return jsonAntwort({ fehler: "Ungültiger Pfad.", code: "KI_KOSTEN_PFAD_UNGUELTIG" }, 400);
  }
  const pfad = url.pathname;
  if (pfadVerdaechtig(pfad)) {
    await auditSchreiben(deps, "unbekannt", "abgewiesen", "pfad: verdächtige Pfadsequenz");
    return jsonAntwort({ fehler: "Ungültiger Pfad.", code: "KI_KOSTEN_PFAD_UNGUELTIG" }, 400);
  }
  if (pfad === `${KI_KOSTEN_BASIS}/uebersicht`) return kiKostenUebersichtHandler(req, deps);
  if (pfad === `${KI_KOSTEN_BASIS}/kunden`) return kiKostenKundenHandler(req, deps);
  if (pfad.startsWith(`${KI_KOSTEN_BASIS}/kunden/`)) {
    const rest = pfad.slice(`${KI_KOSTEN_BASIS}/kunden/`.length);
    if (rest.includes("/")) {
      await auditSchreiben(deps, "unbekannt", "abgewiesen", "pfad: verschachtelter Mandantenpfad");
      return jsonAntwort({ fehler: "Ungültige Mandantenkennung.", code: "KI_KOSTEN_MANDANT_UNGUELTIG" }, 400);
    }
    return kiKostenKundeDetailHandler(req, rest, deps);
  }
  if (pfad === `${KI_KOSTEN_BASIS}/pilot/uebersicht`) return kiKostenPilotUebersichtHandler(req, deps);
  if (pfad === `${KI_KOSTEN_BASIS}/pilot/export`) return kiKostenPilotExportHandler(req, deps);
  if (pfad === `${KI_KOSTEN_BASIS}/pilot/konfig`) return kiKostenPilotKonfigHandler(req, deps);
  if (pfad === `${KI_KOSTEN_BASIS}/pilot/aktion`) return kiKostenPilotAktionHandler(req, deps);
  if (pfad === `${KI_KOSTEN_BASIS}/pilot/anfrage-entscheiden`) return kiKostenPilotAnfrageEntscheidenHandler(req, deps);
  if (pfad === `${KI_KOSTEN_BASIS}/pilot/abgleichen`) return kiKostenPilotAbgleichenHandler(req, deps);
  if (pfad.startsWith(`${KI_KOSTEN_BASIS}/pilot/`)) {
    const rest = pfad.slice(`${KI_KOSTEN_BASIS}/pilot/`.length);
    if (rest.includes("/")) {
      await auditSchreiben(deps, "unbekannt", "abgewiesen", "pfad: verschachtelter Pilot-Mandantenpfad");
      return jsonAntwort({ fehler: "Ungültige Mandantenkennung.", code: "KI_KOSTEN_MANDANT_UNGUELTIG" }, 400);
    }
    return kiKostenPilotDetailHandler(req, rest, deps);
  }
  if (pfad === `${KI_KOSTEN_BASIS}/simulation`) return kiKostenSimulationHandler(req, deps);
  if (pfad === `${KI_KOSTEN_BASIS}/google-import`) return kiKostenGoogleImportHandler(req, deps);
  if (pfad === `${KI_KOSTEN_BASIS}/guthaben-stand`) return kiKostenGuthabenStandHandler(req, deps);
  if (pfad === `${KI_KOSTEN_BASIS}/praxistest-budget`) return kiKostenPraxistestBudgetHandler(req, deps);
  if (pfad === `${KI_KOSTEN_BASIS}/export`) return kiKostenExportHandler(req, deps);
  return jsonAntwort({ fehler: "Unbekannter Pfad." }, 404);
}

export const pilotBudgetStartbereinigungHaken = (store, opt = {}) =>
  pilotBudgetVerwaisteReservierungenBereinigen(store, opt);

export const pilotBudgetAbgleichHaken = async (store, gestopptFn = () => false) => {
  if (!gestopptFn()) await pilotBudgetVerwaisteReservierungenBereinigen(store).catch(() => {});
  if (!gestopptFn()) await pilotBudgetAlleAbgleichen(store).catch(() => {});
};

export default (req) => kiKostenBehandeln(req);

export const config = {
  path: [
    KI_KOSTEN_BASIS,
    `${KI_KOSTEN_BASIS}/*`,
  ],
  rumpfMax: MAX_BODY_IMPORT_BYTES,
  lesegrenze: true,
};
