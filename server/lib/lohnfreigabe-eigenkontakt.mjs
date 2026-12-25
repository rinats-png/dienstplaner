/* ==========================================================================
   LOHNFREIGABE — EIGENKONTAKT DER ZIELPERSON IM FREIGABEWEG (W62, Nacharbeit W59 Nr. 1; W65)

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

   W65 (Opus-Review W62, „dunkel integrieren, nicht aktivieren“; für den späteren Eigenkontakt schon jetzt gebaut):
   (a) UNABHÄNGIGKEIT. Ein Kontakt ist gesperrt (`sperre: "leitung"` bzw. `"vertrag"`), wenn seine Adresse oder ihre Domain
       zu einem Konto einer Leitung des Betriebs (jede Mitgliedschaft mit Rolle Leitung oder einer Person, die im Bestand
       Leitung ist — bestätigt oder nicht) oder zur Vertragsadresse des Betriebs (`kontakt`) passt. Domain heißt: gleich
       oder Subdomain in einer der beiden Richtungen (mail.firma.de ~ firma.de). Begründung: Wer eine Firmendomain
       betreibt — typisch die Leitung bzw. der Vertragspartner —, kann dort jederzeit ein Postfach für eine Scheinperson
       anlegen und deren „eigene“ Bestätigung selbst entgegennehmen; ein Kontakt auf dieser Domain beweist also nichts
       gegenüber der Leitung. AUSNAHME allgemeine Freemail-Domains (FREEMAIL_DOMAINS): dort kann jede Person ein Postfach
       anlegen, die Domain sagt nichts über Kontrolle aus — gesperrt ist nur die exakt gleiche Adresse. (Grenze: legt die
       Leitung selbst ein Freemail-Postfach für die Scheinperson an, hilft der Abgleich nicht; dafür (b) und (c).)
       Ein Lesefehler beim Abgleich heißt „keine Kontakte“ (fail-closed).
   (c) ALTER. Konto und Adressbestätigung der Zielperson müssen mindestens KONTAKT_MINDESTALTER_TAGE (30) bestehen, sonst
       `sperre: "jung"` — wie Personen- und Zugangsalter beim Einzelrecht: ein für die Freigabe eigens angelegtes Postfach
       wirkt einen vollen Monat nicht.
   Gesperrte Kontakte zeigt die Ansicht mit Grund (der Betreiber sieht, warum); die Freigabe auf sie: 409
   (EINZELRECHT_KONTAKT_LEITUNG / _VERTRAG / _JUNG, lohnfreigabe-vergabe.mjs).
   (2) Die Referenz ist ein HMAC mit dem Pfeffer (CENTRIC_PFEFFER), nicht mehr ungesalzenes SHA-256: Aus einer Referenz am
       Recht lässt sich die Adresse nicht durch Durchprobieren bekannter Adressen zurückgewinnen. Ohne Pfeffer keine
       Referenz, also keine Freigabe (fail-closed). `bezugFehler` begrenzt den Freitext des Nachweises.
   ========================================================================== */
import { createHmac } from "node:crypto";
import { eigeneBestaetigteKonten } from "./verlustbenachrichtigung.mjs";
import { accountLesenPerId, mitgliedschaftLesen, raummitgliedSchluessel } from "./accounts.mjs";

export const EIGENKONTAKT_MELDUNG = "Person muss zuerst einen eigenen bestätigten Kontakt hinterlegen.";
export const KONTAKT_FORM = /^kw-[0-9a-f]{24}$/;
export const KONTAKT_MINDESTALTER_TAGE = 30;
const TAG_MS = 86400000;

/** Allgemeine Freemail-Domains: jede Person kann dort ein Postfach anlegen (W65 (a): nur die exakte Adresse zählt). */
export const FREEMAIL_DOMAINS = Object.freeze([
  "gmail.com", "googlemail.com", "gmx.de", "gmx.net", "gmx.at", "gmx.ch", "gmx.com", "web.de", "t-online.de", "freenet.de",
  "arcor.de", "online.de", "email.de", "mail.de", "posteo.de", "posteo.net", "mailbox.org", "outlook.com", "outlook.de",
  "hotmail.com", "hotmail.de", "live.com", "live.de", "msn.com", "yahoo.com", "yahoo.de", "ymail.com", "icloud.com", "me.com",
  "mac.com", "aol.com", "aol.de", "protonmail.com", "proton.me", "pm.me", "tutanota.com", "tutanota.de", "tuta.io", "gmx.eu",
  "kabelmail.de", "vodafonemail.de", "magenta.de", "yandex.com", "zoho.com"]);

const norm = (a) => String(a ?? "").trim().toLowerCase();
const domainVon = (a) => { const i = a.lastIndexOf("@"); return i > 0 ? a.slice(i + 1) : ""; };
const verwandt = (d1, d2) => !!d1 && !!d2 && (d1 === d2 || d1.endsWith(`.${d2}`) || d2.endsWith(`.${d1}`));

/**
 * Passt `adresse` zu einer der Adressen (exakt; außerhalb von Freemail auch über die Domain)? Rein.
 * @param {string} adresse @param {(string|null|undefined)[]} andere
 */
export function adressePasst(adresse, andere) {
  const a = norm(adresse), da = domainVon(a);
  for (const x0 of andere) {
    const x = norm(x0);
    if (!x) continue;
    if (x === a) return true;
    const dx = domainVon(x);
    if (FREEMAIL_DOMAINS.includes(da) || FREEMAIL_DOMAINS.includes(dx)) continue;
    if (verwandt(da, dx)) return true;
  }
  return false;
}

/**
 * Sperre eines Kontakts wegen fehlender Unabhängigkeit (W65 (a)). Rein.
 * @param {string} adresse @param {{ leitung?: string[], vertrag?: string|null }} [gegen]
 * @returns {"leitung"|"vertrag"|null}
 */
export function kontaktSperre(adresse, { leitung = [], vertrag = null } = {}) {
  if (adressePasst(adresse, leitung)) return "leitung";
  if (vertrag && adressePasst(adresse, [vertrag])) return "vertrag";
  return null;
}

/**
 * Referenz eines Kontaktwegs für eine Vergabe (Kennung `lf-…`): HMAC mit dem Pfeffer. Ohne Pfeffer null (fail-closed).
 * @param {string} kennung @param {string} adresse @param {string} [pfeffer]
 * @returns {string|null}
 */
export function kontaktBezug(kennung, adresse, pfeffer = process.env.CENTRIC_PFEFFER) {
  if (!pfeffer) return null;
  return `kw-${createHmac("sha256", pfeffer).update(`lohnfreigabe-kontakt|${String(kennung)}|${norm(adresse)}`).digest("hex").slice(0, 24)}`;
}

/**
 * W65 (Unabhängigkeit des Eigenkontakts): die Adressen ALLER Konten mit einer Mitgliedschaft im Betrieb (jeder Status),
 * deren Mitgliedschaft die Rolle Leitung trägt oder deren Person im Bestand eine Leitung ist — bestätigt oder nicht
 * (strenger: auch eine noch unbestätigte Adresse der Leitung zählt). Wirft, wenn die Mitgliedschaften nicht lesbar sind.
 * @param {any} store @param {{raum: string, mandantId: string, betrieb: number}} t @param {Set<string>} leitungPersonen
 * @returns {Promise<string[]>}
 */
export async function leitungsAdressen(store, t, leitungPersonen) {
  /* Streng (fail-closed): anders als mitgliedschaftenDesRaums liest dies nicht nachsichtig — eine fehlende oder unlesbare
     Mitgliedschaft oder ein unlesbares Konto wirft, sonst fehlte eine Leitungsadresse im Abgleich still. */
  const praefix = raummitgliedSchluessel(t.raum, "");
  const { blobs } = await store.list({ prefix: praefix });
  const aus = [];
  for (const b of blobs) {
    const accountId = b.key.slice(praefix.length);
    const m = await mitgliedschaftLesen(store, accountId, t.raum);
    if (!m) throw new Error("Mitgliedschaft nicht lesbar");
    if (String(m.mandantId) !== String(t.mandantId) || Number(m.betrieb ?? 0) !== Number(t.betrieb ?? 0)) continue;
    if (m.rolle !== "leitung" && !leitungPersonen.has(String(m.person))) continue;
    const k = await accountLesenPerId(store, m.accountId);
    if (!k) throw new Error("Konto nicht lesbar");
    const an = k.email || k.emailNorm ? String(k.email || k.emailNorm) : "";
    if (an && !aus.includes(an)) aus.push(an);
  }
  return aus;
}

export const BEZUG_MIN = 5, BEZUG_MAX = 200;
/**
 * Freitext eines Nachweises (W65 2): 5 bis 200 Zeichen, eine Zeile; keine Adresse (E-Mail, Web, Anschrift), keine
 * Ziffernfolge ab 6 Ziffern (Telefonnummern, auch mit Leerzeichen oder Schrägstrich), keine Ausweisnummer
 * (Buchstaben-Ziffern-Folge mit mindestens zwei Ziffern, 8 bis 12 Zeichen). Datumsangaben wie 10.04.2027 bleiben möglich.
 * Rein. @param {unknown} text @returns {string|null} Grund oder null
 */
export function bezugFehler(text) {
  if (typeof text !== "string") return "fehlt";
  const t = text.trim();
  if (t.length < BEZUG_MIN || t.length > BEZUG_MAX) return `${BEZUG_MIN} bis ${BEZUG_MAX} Zeichen`;
  if ([...t].some((z) => z.charCodeAt(0) < 32 || z.charCodeAt(0) === 127)) return "eine Zeile ohne Steuerzeichen";
  if (/@|https?:|www\./i.test(t)) return "keine Adresse";
  if (/\d{6,}/.test(t.replace(/(\d)[ /]+(?=\d)/g, "$1"))) return "keine Ziffernfolge ab 6 Ziffern";
  if (/\b(?=(?:[A-Za-z]*\d){2})(?=[0-9]*[A-Za-z])[A-Za-z0-9]{8,12}\b/.test(t)) return "keine Ausweisnummer";
  if (/(stra(ß|ss)e|str\.|gasse|weg|allee|platz|ring|damm)\s*\d/i.test(t) || /\b\d{5}\s+\p{Lu}/u.test(t)) return "keine Anschrift";
  return null;
}

/**
 * Die heutigen Eigenkontakte der Zielperson, je mit Sperre (W65), falls gesperrt. Ein Lesefehler heißt „kein Kontakt“
 * (fail-closed: keine Freigabe). Ohne Betrieb `m` kein Abgleich möglich: keine Kontakte.
 * @param {any} store
 * @param {{ raum: string, mandantId: string, betrieb: number, person: string, kennung: string, m?: any, jetzt?: number }} t
 * @returns {Promise<{ art: "mail", adresse: string, kontakt: string, sperre?: "leitung"|"vertrag"|"jung" }[]>}
 */
export async function eigenkontakte(store, t) {
  if (!t || !t.m || typeof t.m !== "object" || t.m.demo === true) return [];
  const jetzt = typeof t.jetzt === "number" ? t.jetzt : Date.now();
  const grenze = jetzt - KONTAKT_MINDESTALTER_TAGE * TAG_MS;
  let konten = [], leitung = [];
  try {
    konten = await eigeneBestaetigteKonten(store, t);
    const leitungPersonen = new Set((Array.isArray(t.m.personen) ? t.m.personen : [])
      .filter((p) => p && typeof p === "object" && p.rolle === "leitung").map((p) => String(p.id)));
    leitung = await leitungsAdressen(store, t, leitungPersonen);
  } catch { return []; }
  const vertrag = typeof t.m.kontakt === "string" && t.m.kontakt.trim() ? t.m.kontakt : null;
  const aus = [];
  for (const k of konten) {
    const kontakt = kontaktBezug(t.kennung, k.adresse);
    if (!kontakt) return [];
    const alt = (w) => typeof w === "string" && Number.isFinite(Date.parse(w)) && Date.parse(w) <= grenze;
    /** @type {"leitung"|"vertrag"|"jung"|null} */
    const sperre = kontaktSperre(k.adresse, { leitung, vertrag }) || (alt(k.erstellt) && alt(k.bestaetigt) ? null : "jung");
    aus.push({ art: /** @type {"mail"} */ ("mail"), adresse: k.adresse, kontakt, ...(sperre ? { sperre } : {}) });
  }
  return aus;
}
