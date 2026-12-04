/* ==========================================================================
   LOHNFREIGABE — EIGENKONTAKT DER ZIELPERSON IM FREIGABEWEG (W62, Nacharbeit W59 Nr. 1)

   Befund (Opus-Review W59): Der Betreiber sah nur die Kennung `lf-…`; Person und Rückrufweg kamen von der vergebenden
   Leitung — der Nachweis war nicht unabhängig (eine Scheinperson nennt die Nummer der Leitung).

   Jetzt: Im Freigabeweg, und nur dort (POST /api/lohnfreigabe-freigabeansicht, Betreiber mit frischem zweitem Faktor),
   sieht der Betreiber den Namen der Zielperson und die Kontaktwege, die die Person SELBST bestätigt hat: die bestätigte
   Adresse eines eigenen Kontos mit aktiver Mitgliedschaft dieser Person im Betrieb (Muster W53, vertragsKanal /
   verlustbenachrichtigung.mjs). Die Leitung kann diesen Weg nicht eintragen: Bestätigt wird über das Konto der Person,
   nicht über den Bestand (person.email zählt nie).

   Die Freigabe nennt die Referenz des gezeigten Kontakts (`kw-…`, an Vergabe und Adresse gebunden); der Server rechnet
   die Referenzen am heutigen Stand neu und gibt nur frei, wenn sie dazu passt. Ohne bestätigten Eigenkontakt keine
   Freigabe (fail-closed). Am Recht steht nur die Referenz, nie die Adresse; Spur und Lage bleiben ohne Personenkennung.
   ========================================================================== */
import { createHash } from "node:crypto";
import { eigeneBestaetigteAdressen } from "./verlustbenachrichtigung.mjs";

export const EIGENKONTAKT_MELDUNG = "Person muss zuerst einen eigenen bestätigten Kontakt hinterlegen.";
export const KONTAKT_FORM = /^kw-[0-9a-f]{24}$/;

/** Referenz eines Kontaktwegs für eine Vergabe (Kennung `lf-…`). Rein. @param {string} kennung @param {string} adresse */
export const kontaktBezug = (kennung, adresse) =>
  `kw-${createHash("sha256").update(`lohnfreigabe-kontakt|${String(kennung)}|${String(adresse).trim().toLowerCase()}`).digest("hex").slice(0, 24)}`;

/**
 * Die heutigen Eigenkontakte der Zielperson. Ein Lesefehler heißt „kein Kontakt“ (fail-closed: keine Freigabe).
 * @param {any} store @param {{ raum: string, mandantId: string, betrieb: number, person: string, kennung: string }} t
 * @returns {Promise<{ art: "mail", adresse: string, kontakt: string }[]>}
 */
export async function eigenkontakte(store, t) {
  let adressen = [];
  try { adressen = await eigeneBestaetigteAdressen(store, t); } catch { adressen = []; }
  return adressen.map((adresse) => ({ art: /** @type {"mail"} */ ("mail"), adresse, kontakt: kontaktBezug(t.kennung, adresse) }));
}
