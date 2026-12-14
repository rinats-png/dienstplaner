/* ==========================================================================
   PASSWORT ZURÜCKSETZEN — für Konten mit E-Mail und Passwort

   Zwei Schritte, beide ohne Sitzung:

     1. Anfrage      passwortVergessen()       eine Adresse → (vielleicht) eine Mail
     2. Einlösen     passwortZuruecksetzen()   Link-Token + neues Passwort

   Der Link: CENTRIC_BASIS/zuruecksetzen#token=… — das Token steht im
   Fragment (erreicht den Server nicht, landet in keinem Protokoll), wie beim
   Bestätigungslink (registrierung.mjs). Das Token (Zweck „zuruecksetzen",
   token.mjs): 256 bit, nur als SHA-256 abgelegt, 30 Minuten, einmalig, mit
   Laufnummer je Konto (eine neue Anfrage entwertet jeden älteren Link).

   Zusätzlich gebunden (strenger als token.mjs allein):
   - an die Kontoepoche: Jede Passwortänderung und jeder Sicherheitsreset
     erhöht sie (accounts.mjs) — ein Link aus der Zeit davor gilt nicht mehr;
   - an die Schlüsselepoche (zweifaktor.mjs, faktorEpoche; außerhalb der
     Ablage): Ein zurückgespielter Sicherungsstand belebt einen schon
     eingelösten Link nicht wieder. Gebunden, aber nicht feststellbar: kein
     Link und kein Einlösen (fail-closed).

   Keine Auskunft. Die Anfrage antwortet immer gleich — unbekannte Adresse,
   aktives, gesperrtes, eingeladenes Konto, unbrauchbare Eingabe. Eine Mail
   geht nur an ein AKTIVES Konto, das weder gesperrt ist noch im
   Konto-Widerrufbuch steht. Die Endpunktschicht antwortet, bevor diese
   Arbeit (Ablage, Versand) läuft (`imHintergrund`), damit auch die
   Antwortzeit nichts über den Bestand verrät.

   Wirkung des Einlösens (alles hier, nicht im Endpunkt):
   - Passwortregel wie beim ersten Passwort (passwoerter.mjs, pruefeRegel);
     ein Regelfehler verbrennt den Link nicht.
   - Neuer Prüfwert über passwortSetzen (accounts.mjs): Kontoepoche + 1
     (jede Sitzung ungültig), der abgelöste Prüfwert kommt ins
     Konto-Widerrufbuch (BE-1 Rest — ein Rücksprung belebt ihn nicht), die
     Sicherungsschlüssel des Kontos enden (SI-P1).
   - Alle Sitzungen des Kontos werden zusätzlich weggeräumt (ueberallAbmelden,
     samt der Arbeitssitzungen daran).
   - Der zweite Faktor am Konto bleibt, wie er ist: Das Zurücksetzen ersetzt
     nur das Passwort. Wer danach anmeldet, braucht weiter den Code aus der
     App; ein Faktor-Rücksprungsperre (BE-2 A1) bleibt bestehen.
   - Keine Sitzung, kein Cookie. Danach meldet sich der Mensch an.
   - Danach eine Benachrichtigung „Passwort wurde geändert" an die Adresse
     des Kontos (geaendertMail): ohne Link, ohne Token, mit Hinweis, was zu
     tun ist. Wie die Anfrage nach der Antwort (imHintergrund).

   Herunterfahren: server.mjs wartet bei SIGTERM mit hintergrundAbwarten
   höchstens HINTERGRUND_FRIST_MS auf diese Arbeiten, dann ist Schluss.

   Ein Konto im Zustand „eingeladen" bekommt keinen Link: Sein Weg zum
   Passwort ist die Einladung bzw. die Adressbestätigung. Ein aktives Konto
   ohne Prüfwert (nach einem Rücksprung vom Konto-Widerrufbuch auf
   `passwort: null` gesetzt) bekommt einen — das ist genau sein Rückweg.
   ========================================================================== */

import { mailNormieren, mailBrauchbar } from "./adressen.mjs";
import { pruefeRegel, passwortAblegen } from "./passwoerter.mjs";
import { tokenAusstellen, tokenEinloesen, tokenAnsehen, laufnummer, FRISTEN } from "./token.mjs";
import { sendeMail, anwendungsAdresse } from "./post.mjs";
import {
  accountLesenPerMail, accountLesenPerId, tokenNrErhoehen, passwortSetzen, emailBestaetigen,
} from "./accounts.mjs";
import { kontoZugangImBuch } from "./kontowiderrufbuch.mjs";
import { faktorEpoche } from "./zweifaktor.mjs";
import { ueberallAbmelden } from "./accountanmeldung.mjs";
import { vorgang } from "./schreibhalt.mjs";

/** Der Zweck des Tokens (token.mjs). */
export const ZWECK = "zuruecksetzen";
/** Frist in Minuten — abgeleitet, nicht zweitgeschrieben. */
export const FRIST_MINUTEN = FRISTEN[ZWECK];
/** Der Weg, den der Link nimmt. Das Token steht im Fragment. */
export const ZURUECKSETZPFAD = "/zuruecksetzen";

/** Die eine Antwort auf jede Anfrage. */
export const HINWEIS_ANFRAGE = "Wenn zu dieser Adresse ein Konto gehört, ist eine E-Mail mit einem Link zum "
  + "Zurücksetzen unterwegs. Bitte sieh auch im Spam-Ordner nach.";
/** Die eine Absage beim Einlösen — unbekannt, verbraucht, abgelaufen, entwertet, gesperrt. */
export const HINWEIS_LINK = "Dieser Link ist nicht mehr gültig. Fordere bitte einen neuen an.";

/** @param {string} token */
export const zuruecksetzLink = (token) => `${anwendungsAdresse()}${ZURUECKSETZPFAD}#token=${token}`;

/** Betreff und Text der Mail. Nüchtern; das Token steht nur im Link. */
export function zuruecksetzMail(token) {
  const betreff = "CENTRIC: Passwort zurücksetzen";
  const text = [
    "Für dein CENTRIC-Konto wurde ein neues Passwort angefordert. Über diesen",
    "Link legst du es fest:",
    "",
    zuruecksetzLink(token),
    "",
    `Der Link gilt ${FRIST_MINUTEN} Minuten und nur einmal. Danach melden sich alle`,
    "Geräte dieses Kontos ab. Ein eingerichteter zweiter Faktor bleibt bestehen.",
    "",
    "Wenn du das nicht angefordert hast, ignoriere diese E-Mail — dein Passwort",
    "bleibt unverändert.",
  ].join("\n");
  return { betreff, text };
}

/**
 * Benachrichtigung nach dem Zurücksetzen (Restrisiko 3): an die Adresse des Kontos, OHNE Link und OHNE Token — sie
 * öffnet nichts, sie sagt nur, was geschehen ist und was zu tun ist, wenn man es nicht selbst war.
 */
export function geaendertMail() {
  const betreff = "CENTRIC: Dein Passwort wurde geändert";
  const text = [
    "Das Passwort deines CENTRIC-Kontos wurde eben über den Link zum Zurücksetzen",
    "neu festgelegt. Alle Geräte dieses Kontos wurden dabei abgemeldet.",
    "",
    "Warst du das? Dann ist nichts weiter zu tun.",
    "",
    "Warst du es nicht?",
    "1. Lege sofort ein neues Passwort fest: auf der Anmeldeseite von CENTRIC",
    "   „Mit E-Mail und Passwort anmelden“ und dann „Passwort vergessen?“ wählen.",
    "2. Sichere dein E-Mail-Postfach (eigenes Passwort ändern) — wer dein Passwort",
    "   zurücksetzen konnte, hatte Zugriff auf diese Mails.",
    "3. Richte den zweiten Faktor für dein Konto ein, falls noch nicht geschehen,",
    "   und informiere deine Organisationsleitung.",
    "",
    "Diese E-Mail enthält bewusst keinen Link.",
  ].join("\n");
  return { betreff, text };
}

/* --------------------------------------------------------------------------
   HINTERGRUND — die Antwort wartet nicht auf Ablage und Versand
   -------------------------------------------------------------------------- */

/** @type {Set<Promise<any>>} */
const laufend = new Set();

/**
 * Eine Arbeit nach der Antwort laufen lassen. Wirft nie (ein Fehler ist ihr Ergebnis).
 * @param {Promise<any>} arbeit
 */
export function imHintergrund(arbeit) {
  const p = Promise.resolve(arbeit).catch(() => {});
  laufend.add(p);
  p.finally(() => laufend.delete(p));
  return p;
}

/** Obergrenze beim Herunterfahren (server.mjs, SIGTERM): unter dem erzwungenen Ende nach 8 s und den 10 s von Docker. */
export const HINTERGRUND_FRIST_MS = 5000;

/**
 * Für Prüfungen und geordnetes Herunterfahren: wartet, bis alle Hintergrundarbeiten fertig sind — höchstens `frist`
 * Millisekunden (ohne Frist: unbegrenzt). Auch was während des Wartens hinzukommt, wird abgewartet.
 * @param {{frist?: number}} [o]
 * @returns {Promise<{fertig: boolean, offen: number}>}
 */
export async function hintergrundAbwarten({ frist = Infinity } = {}) {
  const ende = Date.now() + frist;
  while (laufend.size) {
    const rest = ende - Date.now();
    if (rest <= 0) return { fertig: false, offen: laufend.size };
    let wecker;
    const zeit = Number.isFinite(rest) ? new Promise((r) => { wecker = setTimeout(r, rest); }) : null;
    await Promise.race([Promise.allSettled([...laufend]), ...(zeit ? [zeit] : [])]);
    if (wecker) clearTimeout(wecker);
  }
  return { fertig: true, offen: 0 };
}

/* --------------------------------------------------------------------------
   ANFRAGE
   -------------------------------------------------------------------------- */

/** Sperre im Konto-Widerrufbuch? true = gesperrt; wirft, wenn nicht prüfbar. */
const imBuch = (store, accountId) => kontoZugangImBuch(store, accountId, { ohneRaum: true });

/**
 * Eine Rücksetzmail anfordern. Gibt nur Protokolldaten zurück — nie etwas für die Antwort.
 * @param {object} store
 * @param {{email?: unknown, jetzt?: () => number, versand?: Function}} [o]
 * @returns {Promise<{fall: string, accountId?: string}>}
 */
export async function passwortVergessen(store, { email, jetzt = Date.now, versand = sendeMail } = {}) {
  const emailNorm = mailNormieren(email);
  if (!mailBrauchbar(emailNorm)) return { fall: "adresse" };
  const konto = await accountLesenPerMail(store, emailNorm);
  if (!konto) return { fall: "unbekannt" };
  if (konto.status !== "aktiv") return { fall: String(konto.status || "zustand"), accountId: konto.id };
  try { if (await imBuch(store, konto.id)) return { fall: "buch-gesperrt", accountId: konto.id }; }
  catch { return { fall: "buch-nicht-pruefbar", accountId: konto.id }; }
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { fall: "epoche", accountId: konto.id };

  const gezaehlt = await tokenNrErhoehen(store, konto.id, ZWECK);
  if (!gezaehlt.ok) return { fall: "zaehler", accountId: konto.id };
  const { token } = await tokenAusstellen(store, {
    zweck: ZWECK, nr: gezaehlt.nr, jetzt,
    inhalt: { accountId: konto.id, emailNorm: konto.emailNorm, kontoEpoche: Number(konto.epoche) || 1,
      ...(ep.gebunden ? { schluesselEpoche: ep.epoche } : {}) },
  });
  const { betreff, text } = zuruecksetzMail(token);
  const post = await versand(konto.email || konto.emailNorm, betreff, text);
  if (!post || !post.ok) return { fall: "versand", accountId: konto.id };
  return { fall: post.trocken ? "gesendet-trocken" : "gesendet", accountId: konto.id };
}

/* --------------------------------------------------------------------------
   EINLÖSEN
   -------------------------------------------------------------------------- */

const kontoReihe = new Map();
/* Schreib-Halt (schreibhalt.mjs): gehalten wird vor dem Eintritt in die Reihe. */
function jeKonto(schluessel, arbeit) {
  return vorgang(() => {
    const davor = kontoReihe.get(schluessel) || Promise.resolve();
    const lauf = davor.then(arbeit, arbeit);
    const warten = lauf.then(() => {}, () => {});
    kontoReihe.set(schluessel, warten);
    warten.then(() => { if (kontoReihe.get(schluessel) === warten) kontoReihe.delete(schluessel); });
    return lauf;
  });
}

/**
 * Passt der (angesehene oder eingelöste) Eintrag zu diesem Konto, jetzt? Name des Grundes oder null.
 * @param {any} e  Tokeneintrag @param {any} konto @param {{gebunden: boolean, epoche?: string|null}} ep
 */
async function unpassend(store, e, konto, ep) {
  if (!konto) return "konto-fehlt";
  if (konto.id !== e.accountId) return "konto-fremd";
  if (e.emailNorm && konto.emailNorm !== e.emailNorm) return "adresse-fremd";
  if (laufnummer(konto.tokenNr, ZWECK) !== (Number(e.nr) || 0)) return "entwertet";
  if ((Number(konto.epoche) || 1) !== Number(e.kontoEpoche)) return "kontoepoche";
  if (ep.gebunden && (!ep.epoche || e.schluesselEpoche !== ep.epoche)) return "schluesselepoche";
  if (konto.status !== "aktiv") return "zustand";
  if (await imBuch(store, konto.id)) return "buch-gesperrt";
  return null;
}

/**
 * Neues Passwort gegen das Link-Token setzen.
 *
 * Reihenfolge wie passwortMitNachweisSetzen (registrierung.mjs): ansehen (nichts verbraucht), Konto und Regel prüfen
 * (ein Tippfehler verbrennt den Link nicht), Prüfwert rechnen, dann in der Reihe des Kontos frisch prüfen, VERBINDLICH
 * einlösen und erst danach schreiben.
 *
 * @param {object} store
 * @param {{token?: unknown, passwort?: unknown, jetzt?: () => number, versand?: Function}} [o]
 * @returns {Promise<{ok: boolean, grund?: string, hinweis?: string, sitzungen?: {beendet: number, fehler: number}}>}
 */
export async function passwortZuruecksetzen(store, { token, passwort, jetzt = Date.now, versand = sendeMail } = {}) {
  const absage = (grund) => ({ ok: false, grund, hinweis: HINWEIS_LINK });
  const nichtPruefbar = () => ({ ok: false, grund: "nicht-pruefbar",
    hinweis: "Das hat nicht geklappt. Bitte versuch es später noch einmal." });
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return nichtPruefbar();

  const gesehen = await tokenAnsehen(store, token, { zweck: ZWECK, jetzt });
  if (gesehen.grund === "fehler") return nichtPruefbar();
  if (!gesehen.eintrag || !gesehen.eintrag.accountId) return absage(gesehen.grund || "unbekannt");
  const konto = await accountLesenPerId(store, gesehen.eintrag.accountId);
  let u;
  try { u = await unpassend(store, gesehen.eintrag, konto, ep); } catch { return nichtPruefbar(); }
  if (u) return absage(u);

  const lokal = String(konto.emailNorm || "").split("@")[0];
  const regel = pruefeRegel(/** @type {string} */ (passwort), [konto.emailNorm, lokal].filter(Boolean));
  if (!regel.ok) return { ok: false, grund: "regel", hinweis: "grund" in regel ? String(regel.grund) : "" };
  const ablage = await passwortAblegen(/** @type {string} */ (passwort));

  return jeKonto(`pw:${konto.id}`, async () => {
    const stand = await accountLesenPerId(store, konto.id);
    let u2;
    try { u2 = await unpassend(store, gesehen.eintrag, stand, ep); } catch { return nichtPruefbar(); }
    if (u2) return absage(u2);
    const eingeloest = await tokenEinloesen(store, token, { zweck: ZWECK, nummern: stand.tokenNr, jetzt });
    if (!eingeloest.eintrag) {
      if (eingeloest.grund === "fehler" || eingeloest.grund === "nicht-entwertet") return nichtPruefbar();
      return absage(eingeloest.grund || "unbekannt");
    }
    if (eingeloest.eintrag.accountId !== stand.id) return absage("konto-fremd");

    let gesetzt;
    try { gesetzt = await passwortSetzen(store, stand.id, ablage); }
    catch (e) { gesetzt = { ok: false, grund: String((e && e.message) || e).slice(0, 120) }; }
    if (!gesetzt || !gesetzt.ok) {
      /* Das Token ist verbraucht, das Passwort unverändert — kein Wiederbeleben; ein neuer Link führt zurück. */
      return { ok: false, grund: "speichern", hinweis: "Das hat nicht geklappt. Fordere bitte einen neuen Link an." };
    }
    /* Wer den Link aus der Mail hatte, hat die Adresse nachgewiesen. */
    if (!stand.emailVerifiziertAm) await emailBestaetigen(store, stand.id).catch(() => null);
    /* Die Epoche ist schon erhöht (jede Sitzung ungültig); zusätzlich wegräumen. */
    const weg = await ueberallAbmelden(stand.id).catch(() => ({ ok: true, beendet: 0, fehler: 1 }));
    /* Restrisiko 3: Benachrichtigung an die Adresse des Kontos (nie an eine Person eines Betriebs), nach der Antwort. */
    const { betreff, text } = geaendertMail();
    imHintergrund(Promise.resolve().then(() => versand(stand.email || stand.emailNorm, betreff, text)));
    return { ok: true, sitzungen: { beendet: weg.beendet, fehler: weg.fehler } };
  });
}
