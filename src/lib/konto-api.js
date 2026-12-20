/* ==========================================================================
   KONTO — Aufrufe der Kontowege für die Anmeldeseite

   Die Serverwege stehen schon (server/funktionen/registrierung.mjs,
   server/funktionen/anmeldung.mjs); hier nur die Aufrufe und verständliche
   Meldungen dazu. Entschieden wird nichts im Browser:
     POST /api/registrierung               Adresse und Profil angeben
     POST /api/registrierung/verifizieren  Link aus der Mail einlösen
     POST /api/registrierung/passwort      erstes Passwort setzen
     POST /api/account/anmelden            E-Mail und Passwort → Cookie (HttpOnly)
     GET  /api/account/sitzung             gilt die Kontositzung noch?
     GET  /api/account/mitgliedschaften    welche Arbeitsbereiche?
     POST /api/account/betrieb             einen davon öffnen → Arbeitsmerkmal
     POST /api/account/abmelden            Kontositzung beenden
     POST /api/account/passwort-vergessen     Link zum Zurücksetzen anfordern (immer gleiche Antwort)
     POST /api/account/passwort-zuruecksetzen Link-Token + neues Passwort (keine Sitzung)
   ========================================================================== */

/** Pfad des Bestätigungslinks aus der Mail — derselbe Wert wie VERIFIZIERUNGSPFAD in server/lib/registrierung.mjs. */
export const VERIFIZIERUNGSPFAD = "/verifizieren";
/** Merker im Speicher des Reiters, über welchen Weg die Sitzung entstand (nur „konto“, kein Inhalt). */
export const ANMELDEWEG_SCHLUESSEL = "centric:anmeldeweg";
/** Pfad des Rücksetzlinks aus der Mail — derselbe Wert wie ZURUECKSETZPFAD in server/lib/passwortzuruecksetzen.mjs. */
export const ZURUECKSETZPFAD = "/zuruecksetzen";
/** Ablageschlüssel des Arbeitsmerkmals — derselbe Wert wie SCHLUESSEL in src/speicher.js. */
export const TOKEN_SCHLUESSEL = "centric:token";
/** Mindestlänge des Passworts — derselbe Wert wie MINDESTLAENGE in server/lib/passwoerter.mjs (Anzeige; prüfen tut der Server). */
export const PASSWORT_MIN = 12;

const NETZ = "Keine Verbindung zum Server. Bitte prüfe die Verbindung und versuche es erneut.";
const ALLGEMEIN = "Das hat nicht geklappt. Bitte versuch es später noch einmal.";

/**
 * Die Meldung für einen Menschen — aus Status und Antwort des Servers.
 * @param {number} status
 * @param {any} d
 * @param {string} [vorgabe]
 */
export function meldung(status, d, vorgabe = ALLGEMEIN) {
  const x = d && typeof d === "object" ? d : {};
  if (status === 429) return x.text || "Zu viele Versuche. Bitte warte einen Moment und versuche es dann erneut.";
  if (x.fehler === "fremde-herkunft") return "Diese Anfrage kam nicht von der Anwendung. Bitte lade die Seite neu.";
  if (typeof x.hinweis === "string" && x.hinweis) return x.hinweis;
  if (status === 404 && x.fehler === "nicht-verfuegbar") return "Die Registrierung ist derzeit nicht verfügbar.";
  return vorgabe;
}

/**
 * @param {string} pfad
 * @param {{methode?: string, rumpf?: any, f?: typeof fetch}} [o]
 * @returns {Promise<{status: number, d: any}>}
 */
async function rufe(pfad, { methode = "POST", rumpf, f = fetch } = {}) {
  let a;
  try {
    a = await f(pfad, { method: methode, credentials: "same-origin",
      headers: methode === "GET" ? {} : { "content-type": "application/json" },
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) });
  } catch {
    const e = new Error(NETZ);
    /** @type {any} */ (e).status = 0;
    throw e;
  }
  let d = null;
  try { d = await a.json(); } catch { /* leere Antwort */ }
  return { status: a.status, d };
}

/** Wirft mit verständlicher Meldung, wenn die Antwort kein Erfolg ist. */
function erfolg({ status, d }, vorgabe) {
  if (status >= 200 && status < 300 && d && d.ok === true) return d;
  const e = new Error(meldung(status, d, vorgabe));
  /** @type {any} */ (e).status = status;
  /** @type {any} */ (e).fehler = d && d.fehler;
  /** @type {any} */ (e).zweifaktor = d && d.zweifaktor;
  /** @type {any} */ (e).gewechselt = !!(d && d.gewechselt === true);
  throw e;
}

export async function registrieren({ email, vorname, nachname, betriebsname, einwilligung, marke, website }, f) {
  return erfolg(await rufe("/api/registrierung", { rumpf: { email, vorname, nachname, betriebsname,
    ...(einwilligung ? { einwilligung } : {}),
    /* Demo-Registrierung (B1): Zeitmarke aus dem Angebot und das versteckte Feld (Honigtopf, bleibt leer). */
    ...(typeof marke === "string" ? { marke } : {}), ...(typeof website === "string" ? { website } : {}) }, f }));
}

/** Status-Überschreibung für Prüfungen: null = Meta-Kennzeichen in index.html prüfen, true = offen, false = aus. */
let registrierungStatus = null;
/** Nur für Prüfungen. @param {boolean|null} wert */
export function registrierungAngebotenSetzen(wert) {
  registrierungStatus = wert === null ? null : wert === true;
}
const registrierungOffenImDokument = () => {
  if (registrierungStatus !== null) return registrierungStatus;
  return typeof document !== "undefined"
    && typeof document.querySelector === "function"
    && !!document.querySelector('meta[name="centric-registrierung"][content="1"]');
};

/**
 * SELBSTSTART-1: Bietet der Server die Registrierung an? Nur dann zeigt die Anmeldeseite den Weg. Jede andere Antwort
 * (404 bei ausgeschalteter Registrierung oder ohne freigegebenen Rechtstextstand, Fehler, kein Netz) heißt: nein.
 * Im Demo-Betrieb (B1) trägt die Antwort zusätzlich `demo: true`, `mailweg` (ist ein E-Mail-Versand eingerichtet?) und
 * `marke` (Zeitmarke für das Formular).
 * @returns {Promise<{rechtstextStand: string, rechtstexte: string[], demo?: boolean, mailweg?: boolean, marke?: string}|null>}
 */
export async function registrierungAngebot(f) {
  if (!f && !registrierungOffenImDokument()) return null;
  try {
    const r = await rufe("/api/registrierung/angebot", { methode: "GET", f });
    if (r.status === 200 && r.d && r.d.ok === true && typeof r.d.rechtstextStand === "string")
      return { rechtstextStand: r.d.rechtstextStand,
        rechtstexte: Array.isArray(r.d.rechtstexte) ? r.d.rechtstexte.filter((t) => typeof t === "string") : [],
        ...(r.d.demo === true ? { demo: true, mailweg: r.d.mailweg === true,
          ...(typeof r.d.marke === "string" ? { marke: r.d.marke } : {}) } : {}) };
  } catch { /* kein Netz: kein Angebot */ }
  return null;
}

export async function verifizieren(token, f) {
  return erfolg(await rufe("/api/registrierung/verifizieren", { rumpf: { token }, f }),
    "Dieser Bestätigungslink ist nicht mehr gültig. Fordere bitte einen neuen an.");
}

export async function erstesPasswort(fortsetzung, passwort, f) {
  return erfolg(await rufe("/api/registrierung/passwort", { rumpf: { fortsetzung, passwort }, f }));
}

export async function anmelden(email, passwort, zweifaktor, f) {
  return erfolg(await rufe("/api/account/anmelden",
    { rumpf: zweifaktor ? { email, passwort, zweifaktor } : { email, passwort }, f }));
}

/** Link zum Zurücksetzen anfordern. Die Antwort sagt nie, ob es das Konto gibt. */
export async function passwortVergessen(email, f) {
  return erfolg(await rufe("/api/account/passwort-vergessen", { rumpf: { email }, f }));
}

/** Neues Passwort mit dem Token aus dem Rücksetzlink setzen. Keine Sitzung: danach anmelden. */
export async function passwortZuruecksetzen(token, passwort, f) {
  return erfolg(await rufe("/api/account/passwort-zuruecksetzen", { rumpf: { token, passwort }, f }),
    "Dieser Link ist nicht mehr gültig. Fordere bitte einen neuen an.");
}

/** @returns {Promise<{angemeldet: boolean, email?: string, zweifaktor?: true}>} — nie ein Fehler für „nicht angemeldet“. */
export async function sitzung(f) {
  const r = await rufe("/api/account/sitzung", { methode: "GET", f });
  if (r.status === 200 && r.d && r.d.angemeldet === true)
    return { angemeldet: true, email: r.d.email, ...(r.d.zweifaktor === true ? { zweifaktor: true } : {}) };
  if (r.status === 401) return { angemeldet: false };
  return erfolg(r);
}

/** @returns {Promise<Array<{raum: string, name: string}>>} */
export async function mitgliedschaften(f) {
  const r = await rufe("/api/account/mitgliedschaften", { methode: "GET", f });
  /* „Abgelaufen" nur bei 401 — ein 500 ist kein Sitzungsende. */
  const d = erfolg(r, r.status === 401 ? "Die Sitzung ist abgelaufen. Bitte melde dich neu an." : ALLGEMEIN);
  return Array.isArray(d.mitgliedschaften) ? d.mitgliedschaften : [];
}

export async function betriebOeffnen(raum, f) {
  return erfolg(await rufe("/api/account/betrieb", { rumpf: { raum }, f }));
}

export async function abmelden(f) {
  return erfolg(await rufe("/api/account/abmelden", { f }),
    "Die Sitzung konnte nicht vollständig beendet werden. Bitte versuche es noch einmal.");
}

/** Kein Netz, Bremse oder Serverfehler: Der Versuch lässt sich wiederholen — Eingaben und Schritt bleiben. */
export const voruebergehend = (x) => !!x && (x.status === 0 || x.status === 429 || x.status >= 500);

/** Das Token aus dem Fragment des Bestätigungslinks (`#token=…`), sonst null. */
export function tokenAusFragment(hash) {
  const m = /^#?(?:.*&)?token=([A-Za-z0-9_-]{10,400})(?:&|$)/.exec(String(hash || ""));
  return m ? m[1] : null;
}

/** Ist dies die Adresse des Bestätigungslinks? */
export const istVerifizierungsAdresse = (pfad) => String(pfad || "").replace(/\/+$/, "") === VERIFIZIERUNGSPFAD;

/** Ist dies die Adresse des Rücksetzlinks? */
export const istZuruecksetzAdresse = (pfad) => String(pfad || "").replace(/\/+$/, "") === ZURUECKSETZPFAD;

/**
 * Das Arbeitsmerkmal aus /api/account/betrieb für diesen Reiter ablegen — dort liest src/speicher.js es beim
 * nächsten Laden (nur sessionStorage: nach dem Schließen des Reiters ist es weg, „merken“ gibt es auf diesem Weg nicht).
 */
export function arbeitssitzungAblegen(token, ablage = sessionStorage) {
  ablage.setItem(TOKEN_SCHLUESSEL, token);
  /* Nach dem Sitzungsende zeigt die Anmeldung diesem Reiter den Kontoweg statt des Codefelds (app/sitzungsende.js). */
  ablage.setItem(ANMELDEWEG_SCHLUESSEL, "konto");
}

/* --------------------------------------------------------------------------
   TESTBETRIEB ANLEGEN (W5) — POST /api/account/testbetrieb
   Ein selbst registriertes Konto ohne Betrieb legt seinen einen kostenlosen
   Testbetrieb an (dreißig Tage, Rolle Leitung, keine Buchung). Ob es darf,
   entscheidet der Server; geöffnet wird der Betrieb danach wie jeder andere
   über betriebOeffnen.
   -------------------------------------------------------------------------- */

/** Die Branche, die die Auswahl des Demo-Betriebs gemerkt hat (nur für die Dauer der Seite; nie gespeichert). */
let gewaehlteBranche = null;
/** @param {string|null} id  Kennung einer Branche (die Auswahl in src/komponenten/demo-registrierung.jsx); null: keine Wahl */
export function brancheMerken(id) { gewaehlteBranche = typeof id === "string" && id ? id : null; }

/** Unter Rollenpflicht trägt die Antwort einmal `ersteinrichtung: {code, bis}` für den zweiten Faktor am Konto.
 * @returns {Promise<{ok: true, raum: string, name: string, laeuftAb: string, ersteinrichtung?: {code: string, bis: string}}>} */
export async function testbetriebAnlegen(f) {
  /* B1: Hat die Auswahl im Demo-Betrieb eine Branche gemerkt (brancheMerken), geht sie im Rumpf mit; sonst bleibt der Rumpf leer wie bisher. */
  return erfolg(await rufe("/api/account/testbetrieb", { f, ...(gewaehlteBranche ? { rumpf: { branche: gewaehlteBranche } } : {}) }),
    "Der Testbetrieb konnte nicht angelegt werden. Bitte versuch es später noch einmal.");
}

/* --------------------------------------------------------------------------
   ZWEITER FAKTOR AM KONTO (W5) — POST /api/account/anmelden mit zweifaktorAktion
   Ausweis: Adresse, Passwort und Ersteinrichtungscode des Kontos (nicht das
   Cookie; server/lib/accountanmeldung.mjs, kontoFaktorAktion). Es entsteht
   keine Sitzung; nach „bestaetigen“ sind alle Sitzungen des Kontos beendet.
   Die Anmeldung mit Code aus der App (oder Wiederherstellungscode) ist
   anmelden(email, passwort, zweifaktor) oben.
   -------------------------------------------------------------------------- */

/** OPT-4/Z22: Status des zweiten Faktors am Konto abfragen — Adresse und Passwort nur im Rumpf, nie Geheimnisse in der Antwort.
 * @returns {Promise<{ok: true, aktiv: boolean, ausstehend: boolean, wiederherstellungUebrig: number,
 *   wiederherstellungNeuNoetig: boolean, pflicht: boolean, wechselPflicht?: boolean}>} */
export async function faktorStand(email, passwort, f) {
  return erfolg(await rufe("/api/account/anmelden",
    { rumpf: { email, passwort, zweifaktorAktion: "stand" }, f }));
}

/** @returns {Promise<{ok: true, geheimnis: string, otpauth: string}>} */
export async function faktorBeginnen(email, passwort, ersteinrichtungscode, f) {
  return erfolg(await rufe("/api/account/anmelden",
    { rumpf: { email, passwort, zweifaktorAktion: "beginnen", ersteinrichtungscode }, f }));
}

/** @returns {Promise<{ok: true, wiederherstellung: string[]}>} */
export async function faktorBestaetigen(email, passwort, ersteinrichtungscode, zweifaktor, f) {
  return erfolg(await rufe("/api/account/anmelden",
    { rumpf: { email, passwort, zweifaktorAktion: "bestaetigen", ersteinrichtungscode, zweifaktor }, f }));
}

/** E-16 Gerätewechsel, Schritt 1: Adresse, Passwort und aktueller Code aus der App (kein Wiederherstellungscode).
 *  Liefert das Geheimnis des neuen Geräts einmal; das alte gilt noch, bis Schritt 2 bestätigt (15 Minuten).
 * @returns {Promise<{ok: true, geheimnis: string, otpauth: string}>} */
export async function faktorWechselBeginnen(email, passwort, zweifaktor, f) {
  return erfolg(await rufe("/api/account/anmelden",
    { rumpf: { email, passwort, zweifaktorAktion: "wechsel-beginnen", zweifaktor }, f }));
}

/** E-16 Gerätewechsel, Schritt 2: erster Code aus der NEUEN App. Danach gelten nur noch das neue Gerät und die neuen
 *  Wiederherstellungscodes (einmal in der Antwort); alle Sitzungen des Kontos sind beendet.
 * @returns {Promise<{ok: true, wiederherstellung: string[]}>} */
export async function faktorWechselBestaetigen(email, passwort, zweifaktor, f) {
  return erfolg(await rufe("/api/account/anmelden",
    { rumpf: { email, passwort, zweifaktorAktion: "wechsel-bestaetigen", zweifaktor }, f }));
}

/** WR-2: neue Wiederherstellungscodes — Adresse, Passwort und ein frischer Code aus der App (kein
 *  Wiederherstellungscode). Die bisherigen gelten danach nicht mehr; die Sitzung bleibt.
 * @returns {Promise<{ok: true, wiederherstellung: string[]}>} */
export async function wiederherstellungNeu(email, passwort, zweifaktor, f) {
  return erfolg(await rufe("/api/account/anmelden",
    { rumpf: { email, passwort, zweifaktorAktion: "wiederherstellung-neu", zweifaktor }, f }));
}
