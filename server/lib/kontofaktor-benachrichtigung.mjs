/* ==========================================================================
   BENACHRICHTIGUNG ZUM ZWEITEN FAKTOR AM KONTO (E-16, Review W10 M-7)

   An die BESTÄTIGTE Adresse eines aktiven Kontos, nach der Antwort, im
   Hintergrund (wirft nie, verzögert nichts):
     - code        ein Ersteinrichtungscode wurde für das Konto ausgestellt,
     - eingerichtet  der zweite Faktor wurde eingerichtet,
     - gewechselt  das Gerät wurde gewechselt.
   Ohne Link, ohne Code, ohne Geheimnis, ohne Namen von Betrieb oder Person.
   Wer es nicht war, erfährt es so und kann handeln (Passwort ändern, Leitung
   bzw. Betreiber informieren). Kein Versand: unbestätigte Adresse, Konto
   nicht aktiv oder nicht lesbar.
   ========================================================================== */

import { accountLesenPerId } from "./accounts.mjs";
import { sendeMail } from "./post.mjs";
import { imHintergrund } from "./passwortzuruecksetzen.mjs";

const SCHLUSS = ["", "Warst du es nicht? Ändere sofort dein Passwort und informiere deine Organisationsleitung",
  "(bzw. den Betreiber, wenn du selbst die Leitung bist).", "",
  "Diese Nachricht enthält bewusst keinen Link und keinen Code."];

/** Versandweg; nur Prüfungen ersetzen ihn (kontofaktorMailWeg). @type {Function} */
let mailWeg = sendeMail;
/** Nur für Prüfungen: Versandweg ersetzen (`undefined` setzt zurück). @param {Function|undefined} f */
export function kontofaktorMailWeg(f) { mailWeg = typeof f === "function" ? f : sendeMail; }

/** @param {"code"|"eingerichtet"|"gewechselt"} ereignis */
export function kontofaktorNachricht(ereignis) {
  if (ereignis === "code") return { titel: "CENTRIC: Code zur Einrichtung des zweiten Faktors ausgestellt",
    text: ["Für dein Konto wurde eben ein Code zur Einrichtung des zweiten Faktors (Authenticator-App) ausgestellt.",
      "Er gilt 72 Stunden und nur zusammen mit deiner Adresse und deinem Passwort.", ...SCHLUSS].join("\n") };
  if (ereignis === "gewechselt") return { titel: "CENTRIC: Gerät für den zweiten Faktor gewechselt",
    text: ["Für dein Konto wurde eben das Gerät des zweiten Faktors gewechselt. Das bisherige Gerät und die",
      "bisherigen Wiederherstellungscodes gelten nicht mehr; alle Sitzungen wurden beendet.", ...SCHLUSS].join("\n") };
  return { titel: "CENTRIC: Zweiter Faktor eingerichtet",
    text: ["Für dein Konto wurde eben der zweite Faktor (Authenticator-App) eingerichtet. Ab jetzt gehört zu jeder",
      "Anmeldung der Code aus der App; alle Sitzungen wurden beendet.", ...SCHLUSS].join("\n") };
}

/**
 * Die bestätigte Adresse des Kontos (oder null). Wirft nie.
 * @param {any} store @param {string} accountId
 */
export async function bestaetigteAdresse(store, accountId) {
  try {
    const k = await accountLesenPerId(store, accountId);
    if (!k || k.status !== "aktiv" || !k.emailVerifiziertAm || !(k.email || k.emailNorm)) return null;
    return String(k.email || k.emailNorm);
  } catch { return null; }
}

/**
 * Im Hintergrund benachrichtigen. Wirft nie; gibt das Hintergrund-Versprechen zurück (für Prüfungen).
 * @param {any} store @param {string} accountId @param {"code"|"eingerichtet"|"gewechselt"} ereignis
 * @param {{mail?: Function}} [wege]
 */
export function kontofaktorBenachrichtigen(store, accountId, ereignis, { mail = mailWeg } = {}) {
  return imHintergrund((async () => {
    const an = await bestaetigteAdresse(store, accountId);
    if (!an) return;
    const n = kontofaktorNachricht(ereignis);
    await mail(an, n.titel, n.text);
  })());
}
