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
import { sicherheit2faMail } from "./email-design/vorlagen-konto.mjs";

/** Versandweg; nur Prüfungen ersetzen ihn (kontofaktorMailWeg). @type {Function} */
let mailWeg = sendeMail;
/** Nur für Prüfungen: Versandweg ersetzen (`undefined` setzt zurück). @param {Function|undefined} f */
export function kontofaktorMailWeg(f) { mailWeg = typeof f === "function" ? f : sendeMail; }

/** @param {"code"|"eingerichtet"|"gewechselt"} ereignis */
export function kontofaktorNachricht(ereignis) {
  const m = sicherheit2faMail({ ereignis });
  return { titel: m.betreff, betreff: m.betreff, text: m.text, html: m.html, inlineBilder: m.inlineBilder };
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
    await mail(an, n.titel, n.text, { html: n.html, inlineBilder: n.inlineBilder });
  })());
}
