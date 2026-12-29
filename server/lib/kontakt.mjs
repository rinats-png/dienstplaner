/* ==========================================================================
   KONTAKT — Anfragen aus dem Formular der Website (E-10)

   Betreiberentscheidung E-10 (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md): Kontaktanfrage und Anfrage einer
   Produktvorführung, Prüfung am Server, Missbrauchsschutz ohne Drittdienst, datensparsam, Zustellung über den
   vorhandenen Mailweg an das Postfach des Betreibers. Diese Datei entscheidet über die Eingabe und baut die
   Nachricht; den HTTP-Weg, die Herkunft und die Bremse regelt server/funktionen/kontakt.mjs.

   Datensparsamkeit: Hier wird nichts gespeichert. Der Inhalt geht genau einmal als Mail an das Postfach und
   bleibt sonst nur im Arbeitsspeicher dieser Anfrage. Das Protokoll (schutz.mjs, 30 Tage) bekommt nur Art,
   Herkunftskürzel und Ausgang, nie Name, Adresse oder Text.

   Zeitmarke statt Captcha: GET /api/kontakt/marke gibt eine Marke aus (Zeitpunkt, Zufall und HMAC darüber; sie
   trägt höchstens eine Mail, siehe Einmalvermerk). Wer sendet,
   muss sie mitbringen; gilt sie noch nicht (unter MARKE_MINDEST_MS) oder nicht mehr (über MARKE_HOECHST_MS), wird
   die Anfrage still verworfen. Der Schlüssel ist aus CENTRIC_PFEFFER abgeleitet (eigener Zweck „kontakt-marke“),
   der Pfeffer selbst wird nicht verwendet und nicht geändert.
   ========================================================================== */

import { createHmac, timingSafeEqual, createHash, randomBytes } from "node:crypto";
import { mailBrauchbar } from "./adressen.mjs";
import { kontaktInternMail } from "./email-design/vorlagen-website.mjs";

export const ANLIEGEN = Object.freeze({
  kontakt: "Kontaktanfrage",
  vorfuehrung: "Produktvorführung",
  testzugang: "Testzugang anfordern",
  angebot: "Angebot anfordern",
  av: "AV-Unterlagen anfordern",
  support: "Support",
});
export const BRANCHEN = Object.freeze(["Sicherheitsdienst", "Pflege", "Klinik", "Industrie und Anlagen", "Andere"]);
export const GRENZEN = Object.freeze({ name: 100, betrieb: 120, mail: 200, tel: 40, termin: 200, nachricht: 4000 });
export const NACHRICHT_MIN = 10;
export const MARKE_MINDEST_MS = 3_000;
export const MARKE_HOECHST_MS = 2 * 60 * 60 * 1000;

export const HINWEIS_ERFOLG = "Vielen Dank. Ihre Anfrage ist bei uns angekommen; wir melden uns in der Regel innerhalb von zwei Werktagen.";
/** Ohne Mailzustellung (kein Postfach, kein Mailweg): ehrlich, was geschah. Kein Versprechen einer Antwortfrist. */
export const HINWEIS_GESPEICHERT = "Vielen Dank. Ihre Anfrage ist bei uns eingegangen und gespeichert. Eine E-Mail-Zustellung ist derzeit "
  + "nicht eingerichtet; deshalb bekommen Sie keine Bestätigung per E-Mail. Sie können auch direkt an info@centric-dienstplanung.de schreiben.";
export const HINWEIS_VERSAND = "Ihre Anfrage konnte gerade nicht zugestellt werden. Bitte versuchen Sie es in einigen Minuten erneut "
  + "oder schreiben Sie direkt an info@centric-dienstplanung.de.";
export const HINWEIS_AUSGELASTET = "Das Kontaktformular nimmt gerade keine weiteren Anfragen an. Bitte versuchen Sie es später "
  + "erneut oder schreiben Sie direkt an info@centric-dienstplanung.de.";
export const HINWEIS_AUS ="Das Kontaktformular ist derzeit nicht verfügbar. Bitte schreiben Sie an info@centric-dienstplanung.de.";

const STEUER = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/; // eslint-disable-line no-control-regex
const STEUER_AUSSER_ZEILE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/; // eslint-disable-line no-control-regex

/** Einzeilige Angabe: Zeichenkette, ohne Steuerzeichen (vor dem Trimmen geprüft), getrimmt, höchstens `max` Zeichen. */
function zeile(wert, max, { pflicht = false, min = 0 } = {}) {
  if (wert === undefined || wert === null || wert === "") return pflicht ? { fehler: true } : { wert: "" };
  if (typeof wert !== "string") return { fehler: true };
  if (STEUER.test(wert)) return { fehler: true };
  const w = wert.trim();
  if (w.length > max || (pflicht && w.length < Math.max(1, min))) return { fehler: true };
  return { wert: w };
}

/**
 * Prüft die Angaben. Gibt entweder `{ ok: true, daten }` mit bereinigten Werten zurück oder `{ ok: false, felder }`
 * mit je Feld einem Satz, den ein Mensch versteht (dieselben Texte zeigt die Website).
 * @param {Record<string, unknown>} roh
 */
export function pruefen(roh) {
  const r = roh && typeof roh === "object" ? roh : {};
  const felder = {};
  const daten = {};
  const anliegen = typeof r.anliegen === "string" && Object.hasOwn(ANLIEGEN, r.anliegen) ? r.anliegen : null;
  if (!anliegen) felder.anliegen = "Bitte wählen Sie, worum es geht.";
  daten.anliegen = anliegen || "kontakt";
  const vorf = daten.anliegen === "vorfuehrung";

  const name = zeile(r.name, GRENZEN.name, { pflicht: true, min: 2 });
  if (name.fehler) felder.name = "Bitte geben Sie Ihren Namen an (2 bis 100 Zeichen).";
  else daten.name = name.wert;

  /* Betreiberentscheidung 03.12. §9: Pflicht sind Name, E-Mail und Anliegen (Art und Beschreibung); alles Weitere ist
     freiwillig, auch der Betrieb bei einer Vorführung. */
  const betrieb = zeile(r.betrieb, GRENZEN.betrieb);
  if (betrieb.fehler) felder.betrieb = "Der Betriebsname ist zu lang (höchstens 120 Zeichen).";
  else daten.betrieb = betrieb.wert;

  const mail = zeile(r.mail, GRENZEN.mail, { pflicht: true });
  if (mail.fehler || !mailBrauchbar(mail.wert)) felder.mail = "Bitte geben Sie eine gültige E-Mail-Adresse an.";
  else daten.mail = mail.wert;

  const tel = zeile(r.tel, GRENZEN.tel);
  if (tel.fehler || (tel.wert && !/^[+0-9 ()/.-]{5,40}$/.test(tel.wert))) felder.tel = "Bitte nur Ziffern, Leerzeichen und + ( ) / - . verwenden.";
  else daten.tel = tel.wert;

  if (r.branche === undefined || r.branche === null || r.branche === "") daten.branche = "";
  else if (typeof r.branche === "string" && BRANCHEN.includes(r.branche)) daten.branche = r.branche;
  else felder.branche = "Bitte wählen Sie eine Branche aus der Liste.";

  if (r.standorte === undefined || r.standorte === null || r.standorte === "") daten.standorte = null;
  else {
    const rohStandort = typeof r.standorte === "string" && !STEUER.test(r.standorte) ? r.standorte.trim() : null;
    const n = typeof r.standorte === "number" ? r.standorte : (rohStandort !== null && /^\d{1,4}$/.test(rohStandort) ? Number(rohStandort) : NaN);
    if (!Number.isInteger(n) || n < 1 || n > 9999) felder.standorte = "Bitte eine Zahl von 1 bis 9999 angeben.";
    else daten.standorte = n;
  }

  const termin = zeile(r.termin, GRENZEN.termin);
  if (termin.fehler) felder.termin = "Der Terminwunsch ist zu lang (höchstens 200 Zeichen).";
  else daten.termin = vorf ? termin.wert : "";

  /* Die Nachricht ist mehrzeilig; erlaubt sind Zeilenumbrüche und Tabulatoren, keine anderen Steuerzeichen. */
  const n = r.nachricht;
  if (n !== undefined && n !== null && typeof n !== "string") felder.nachricht = "Bitte schreiben Sie Ihr Anliegen in das Textfeld.";
  else if (typeof n === "string" && STEUER_AUSSER_ZEILE.test(n)) felder.nachricht = "Die Nachricht enthält unzulässige Steuerzeichen.";
  else {
    const t = String(n || "").replace(/\r\n?/g, "\n").trim();
    if (t.length > GRENZEN.nachricht) felder.nachricht = `Die Nachricht ist zu lang (höchstens ${GRENZEN.nachricht} Zeichen).`;
    else if (t.length < NACHRICHT_MIN) felder.nachricht = "Bitte beschreiben Sie Ihr Anliegen in mindestens einem kurzen Satz.";
    else daten.nachricht = t;
  }

  if (r.einwilligung !== true) felder.einwilligung = "Bitte bestätigen Sie, dass Sie die Datenschutzhinweise gelesen haben.";

  return Object.keys(felder).length ? { ok: false, felder } : { ok: true, daten };
}

/** Betreff, Text, HTML, Inline-Bilder und Reply-To (niemals From:) für das Postfach. */
export function nachrichtBauen(d) {
  return kontaktInternMail(d);
}

/* --------------------------------------------------------------------------
   DEDUPLIZIERUNG & IDEMPOTENZ FÜR EXTERNE EINGANGSBESTÄTIGUNG (nur bei Schalter an)
   -------------------------------------------------------------------------- */

export const BESTAETIGUNG_DEDUP_MS = 15 * 60 * 1000;
export const BESTAETIGUNG_DEDUP_MAX = 1000;
const bestaetigungGesendet = new Map();

/**
 * Vermerkt (HMAC über CENTRIC_PFEFFER, 0 Klartext-Mail im Speicher), ob für diese Adresse+Anliegen
 * bereits eine Eingangsbestätigung im Sperrfenster ausgelöst wurde. Ohne Pfeffer: false (fail-closed).
 */
export function bestaetigungMerken(mail, anliegen, jetztMs = Date.now()) {
  const schluessel = markenSchluessel("kontakt-bestaetigung");
  if (!schluessel || typeof mail !== "string" || typeof anliegen !== "string") return false;
  const norm = mail.trim().toLowerCase();
  if (!norm || !mailBrauchbar(norm) || !Object.hasOwn(ANLIEGEN, anliegen)) return false;
  for (const [k, bis] of bestaetigungGesendet) if (bis <= jetztMs) bestaetigungGesendet.delete(k);
  const id = createHmac("sha256", schluessel).update(`${anliegen}|${norm}`).digest("hex");
  if (bestaetigungGesendet.has(id)) return false;
  while (bestaetigungGesendet.size >= BESTAETIGUNG_DEDUP_MAX) {
    const aeltester = bestaetigungGesendet.keys().next().value;
    if (aeltester === undefined) break;
    bestaetigungGesendet.delete(aeltester);
  }
  bestaetigungGesendet.set(id, Math.floor(jetztMs) + BESTAETIGUNG_DEDUP_MS);
  return true;
}

/** Deterministischer Idempotenz-Schlüssel aus der eingelösten Zeitmarke (0 PII). */
export const bestaetigungIdempotenz = (marke) =>
  `kontakt-ack-${createHash("sha256").update(String(marke ?? "")).digest("hex").slice(0, 24)}`;

/** Setzt Dedup-Vermerke zurück (nur für Test-Isolation). */
export const bestaetigungDedupLeeren = () => { bestaetigungGesendet.clear(); };

/* --------------------------------------------------------------------------
   ZEITMARKE
   -------------------------------------------------------------------------- */

/** `zweck` trennt die Schlüssel: Eine Marke des Kontaktformulars gilt nicht bei der Demo-Registrierung und umgekehrt
    (B1, 18.12.2026). Ohne Angabe der bisherige Zweck „kontakt-marke“ — unverändert. */
function markenSchluessel(zweck = "kontakt-marke") {
  const pfeffer = process.env.CENTRIC_PFEFFER;
  if (!pfeffer) return null;
  return createHash("sha256").update(`${zweck}|${pfeffer}`).digest();
}

const signatur = (schluessel, zeit, zufall) => createHmac("sha256", schluessel).update(`kontakt|${zeit}|${zufall}`).digest("hex");
const MARKE_MUSTER = /^(\d{10,16})\.([0-9a-f]{16})\.([0-9a-f]{64})$/;

/** Eine Marke für den Zeitpunkt `zeitMs` (Vorgabe: jetzt): Zeit, Zufall (64 bit, damit zwei Marken derselben
    Millisekunde verschieden sind) und HMAC über beides. Ohne Pfeffer: null (der Weg antwortet dann 503). */
export function markeAusstellen(zeitMs = Date.now(), zweck = "kontakt-marke") {
  const k = markenSchluessel(zweck);
  if (!k) return null;
  const t = Math.floor(zeitMs);
  const z = randomBytes(8).toString("hex");
  return `${t}.${z}.${signatur(k, t, z)}`;
}

/**
 * @returns {"gut"|"fehlt"|"falsch"|"zu-schnell"|"abgelaufen"|"verbraucht"}
 */
export function markePruefen(marke, jetztMs = Date.now(), zweck = "kontakt-marke") {
  if (typeof marke !== "string" || !marke) return "fehlt";
  const m = MARKE_MUSTER.exec(marke);
  const k = markenSchluessel(zweck);
  if (!m || !k) return "falsch";
  const soll = Buffer.from(signatur(k, Number(m[1]), m[2]), "hex");
  const ist = Buffer.from(m[3], "hex");
  if (soll.length !== ist.length || !timingSafeEqual(soll, ist)) return "falsch";
  const alter = jetztMs - Number(m[1]);
  if (alter < MARKE_MINDEST_MS) return "zu-schnell";
  if (alter > MARKE_HOECHST_MS) return "abgelaufen";
  if (eingeloest.has(marke)) return "verbraucht";
  return "gut";
}

/* Einmalvermerk (Review W13, L-1): Eine Marke trägt höchstens eine Mail. Vermerkt wird im Prozessspeicher, bis die
   Marke ohnehin abläuft (MARKE_HOECHST_MS); abgelaufene Vermerke räumt jedes Einlösen. Die Menge bleibt klein, weil
   nur Anfragen einlösen, die wirklich versenden (Gesamtgrenze 60 je Stunde). Ein Neustart vergisst die Vermerke;
   dann bliebe eine Marke höchstens bis zu ihrem Ablauf ein zweites Mal nutzbar, weiter begrenzt durch die Bremse. */
const eingeloest = new Map();

/** Löst eine Marke ein: true, wenn sie noch frei war (und jetzt vermerkt ist), sonst false. Synchron, also ohne
    Lücke zwischen Prüfen und Vermerken. */
export function markeEinloesen(marke, jetztMs = Date.now()) {
  for (const [m, bis] of eingeloest) if (bis <= jetztMs) eingeloest.delete(m);
  if (typeof marke !== "string" || eingeloest.has(marke)) return false;
  const t = Number(String(marke).split(".")[0]);
  const basis = Number.isFinite(t) ? Math.min(t, jetztMs) : jetztMs;
  eingeloest.set(marke, basis + MARKE_HOECHST_MS);
  return true;
}

/** Gibt eine eingelöste Marke wieder frei (Versand gescheitert: die Person darf erneut senden). */
export function markeFreigeben(marke) { eingeloest.delete(marke); }

/** Zahl der Einmalvermerke (für die Prüfungen). */
export const markenVermerke = () => eingeloest.size;

/* --------------------------------------------------------------------------
   EINMAL-QUITTUNG (M02: kurzlebiger serverseitiger Einmalnachweis ohne PII)
   -------------------------------------------------------------------------- */

export const QUITTUNG_TTL_MS = 5 * 60 * 1000;
export const QUITTUNG_MAX_EINTRAEGE = 500;
const QUITTUNG_MUSTER = /^[0-9a-f]{32}$/;
const QUITTUNG_ZUSTELLUNGEN = new Set(["zugestellt", "gespeichert"]);

/* Schlüssel ist der SHA-256-Prüfwert des Tokens; Wert enthält ausschließlich { anliegen, zustellung, bis } (0 PII).
   In-Memory-Speicher: ein Server-Neustart verwirft offene 5-Min.-Quittungen fail-closed (keine Doppel-Einlösung). */
const quittungen = new Map();

function quittungenAufraeumen(jetztMs) {
  for (const [k, v] of quittungen) if (v.bis <= jetztMs) quittungen.delete(k);
}

const quittungHash = (token) => createHash("sha256").update(token).digest("hex");

/** Erzeugt eine zufällige Einmal-Quittung (32 Hex-Zeichen) ohne Personenbezug und mit 5-Min.-TTL.
 *  Bei voller Map wird der älteste Eintrag verdrängt (FIFO, harte Speicherbegrenzung gegen DoS).
 *  @param {string} anliegen @param {"zugestellt"|"gespeichert"} zustellung @param {number} [jetztMs] */
export function quittungAusstellen(anliegen, zustellung, jetztMs = Date.now()) {
  if (typeof anliegen !== "string" || !Object.hasOwn(ANLIEGEN, anliegen)) return null;
  if (typeof zustellung !== "string" || !QUITTUNG_ZUSTELLUNGEN.has(zustellung)) return null;
  quittungenAufraeumen(jetztMs);
  while (quittungen.size >= QUITTUNG_MAX_EINTRAEGE) {
    const aeltester = quittungen.keys().next().value;
    if (aeltester === undefined) break;
    quittungen.delete(aeltester);
  }
  const token = randomBytes(16).toString("hex");
  const schluessel = quittungHash(token);
  quittungen.set(schluessel, { anliegen, zustellung, bis: Math.floor(jetztMs) + QUITTUNG_TTL_MS });
  return token;
}

/** Löst eine Einmal-Quittung synchron ein und löscht sie sofort (1. Aufruf gültig, jeder weitere null).
 *  @param {unknown} token @param {number} [jetztMs] */
export function quittungEinloesen(token, jetztMs = Date.now()) {
  if (typeof token !== "string" || !QUITTUNG_MUSTER.test(token)) return null;
  quittungenAufraeumen(jetztMs);
  const schluessel = quittungHash(token);
  const eintrag = quittungen.get(schluessel);
  if (!eintrag || eintrag.bis <= jetztMs) return null;
  quittungen.delete(schluessel);
  return { anliegen: eintrag.anliegen, zustellung: eintrag.zustellung };
}

/** Zahl der offenen Einmal-Quittungen (für Prüfungen). */
export const quittungenAnzahl = () => quittungen.size;

/** Leert alle Einmal-Quittungen (nur für Test-Isolation). */
export const quittungenLeeren = () => { quittungen.clear(); };

/** Prüfschlüssel für Tests, ob kein Klartext-Token und keine PII gespeichert sind. */
export const quittungSchluesselListe = () => [...quittungen.keys()];

/** Gespeicherte Metadaten-Werte für 0-PII-Prüfungen in Tests. */
export const quittungEintragWerte = () => [...quittungen.values()];
