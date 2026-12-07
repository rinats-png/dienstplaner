/* ==========================================================================
   VERLUSTFALL — Benachrichtigung des Trägers (I.11, W6)

   Wer einen Verlustfall auf einen Zugang eröffnet, beendet alle Sitzungen des
   Trägers und kann — mit zwei Freigaben — dessen zweiten Faktor ersetzen.
   War es nicht der Träger selbst (sein Zugangscode ist bekannt geworden),
   soll er es erfahren, BEVOR jemand freigibt, und spätestens, wenn der
   Faktor ersetzt ist. Deshalb geht bei Eröffnung und Einlösung eine
   Nachricht über jeden Kanal hinaus, den das System für diese Person hat:

     mail  die Adresse jedes Kontos mit AKTIVER Mitgliedschaft für dieselbe
           Person im selben Raum, Mandanten und Betrieb — Konto aktiv,
           Adresse bestätigt, nicht im Konto-Widerrufbuch gesperrt.
           Nie person.email aus dem Bestand (Befund §4.1: Zugangs- und
           Wiederherstellungsinformationen nie an eine dort eingetragene,
           unbestätigte Adresse).
     push  die Push-Anmeldung der Person (versand.mjs, pushSchluessel) —
           nur gelesen, nichts übernommen oder umgeschrieben.

   Beide, wenn beide vorhanden sind: Das verlorene Gerät kann das Push-Gerät
   sein; eine zweite Stelle schadet nicht.

   Inhalt: was geschehen ist, die Fallkennung (damit die Person ihrer
   Leitung sagen kann, welcher Fall abzulehnen ist) und was zu tun ist.
   NIE ein Token, ein Code, ein Geheimnis, eine otpauth-Adresse oder ein
   Link — die Nachricht öffnet nichts. Die Fallkennung allein bewirkt
   nichts (Freigeben verlangt eigenen Zugangscode, frischen Code aus der App
   und die Personalnummer aus der Identitätsprüfung).

   Versand nach der Antwort (passwortzuruecksetzen.mjs, imHintergrund —
   server.mjs wartet beim Herunterfahren darauf). Welche Kanäle es gibt,
   wird VOR der Eröffnung bestimmt und im Fall vermerkt.

   Fail-closed-Entscheidung (Begründung im Bericht W6 / WR-3-NACHWEIS §10):
   Ohne zustellbaren Kanal wird der Fall TROTZDEM eröffnet — sonst hätten
   Personen ohne Konto und ohne Push (der Regelfall bei Zugangscodes) nie
   einen Rückweg außer dem Interimsweg. Stattdessen: vermerkt im Fall
   (`benachrichtigung.eroeffnet: []`), Warnung im Protokoll, und jede
   Freigebende erfährt es in der Antwort (`traegerBenachrichtigt: false`)
   mit der Aufforderung, die Identität über die hinterlegte Nummer zu
   prüfen. Ist die Push-Anmeldung nicht lesbar, wirft die Bestimmung (der
   Aufrufer antwortet 503, kein Fall). Die Liste der Mitgliedschaften liest
   accounts.mjs nachsichtig (ein Lesefehler ergibt eine kürzere Liste) —
   dann steht im Fall „kein Kanal", und die Freigebenden erfahren es.
   ========================================================================== */

import { mitgliedschaftenDesRaums, accountLesenPerId } from "./accounts.mjs";
import { kontoZugangImBuch } from "./kontowiderrufbuch.mjs";
import { pushSchluessel } from "./versand.mjs";
import { bestandLesenStreng } from "./bestand.mjs";
import { betriebMitKennung, bindungGilt } from "./betriebsfolge.mjs";
import { sendeMail } from "./post.mjs";
import { sendePush } from "./webpush.mjs";
import { imHintergrund } from "./passwortzuruecksetzen.mjs";

/**
 * Die Kanäle des Trägers. Wirft, wenn die Push-Anmeldung oder der Bestand nicht lesbar ist.
 * W246: Zugeordnet wird allein über Raum und Betriebskennung; `betrieb` (Stelle) zählt nicht.
 * Ein einzelnes Konto, dessen Widerrufbuch-Stand nicht prüfbar ist, zählt nicht als Kanal.
 * @param {any} store
 * @param {{raum: string, mandantId: string, betrieb: number, person: string}} t
 * @returns {Promise<{mail: string[], push: any|null}>}
 */
export async function kanaeleDesTraegers(store, t) {
  const mail = await bestaetigteAdressen(store, t);
  let push = await store.get(pushSchluessel(t.raum, t.mandantId, t.person), { type: "json" });
  /* W246: Eine Anmeldung aus der Zeit vor dem Entfernen des Betriebs erbt ein wieder eingefügter nicht. */
  if (push) {
    const meta = await store.getMetadata(pushSchluessel(t.raum, t.mandantId, t.person));
    if (!bindungGilt(await bestandVon(store, t.raum), t.mandantId, meta && meta.metadata && meta.metadata.zeit)) push = null;
  }
  return { mail, push: push && typeof push === "object" && push.endpoint ? push : null };
}

/** Der gespeicherte Bestand des Raums oder null. Ein Lesefehler wirft. */
async function bestandVon(store, raum) {
  const g = await bestandLesenStreng(store, raum);
  return (g && g.bestand) || null;
}

/**
 * Die bestätigten Adressen der Konten mit AKTIVER Mitgliedschaft im Betrieb (mit `person`: nur dieser Person) —
 * Konto aktiv, Adresse bestätigt, nicht im Konto-Widerrufbuch gesperrt (nicht prüfbar zählt als gesperrt).
 * @param {any} store @param {{raum: string, mandantId: string, betrieb: number, person?: string}} t
 * @returns {Promise<string[]>}
 */
async function bestaetigteAdressen(store, t) {
  return (await bestaetigteKonten(store, t)).map((x) => x.adresse);
}
/** Wie bestaetigteAdressen, je Adresse mit Anlage des Kontos und Zeit der Adressbestätigung (W65). Wirft wie dort. */
async function bestaetigteKonten(store, t) {
  /** @type {{ adresse: string, erstellt: string|null, bestaetigt: string|null }[]} */
  const mail = [];
  const mitPerson = t.person !== undefined;
  const bestand = await bestandVon(store, t.raum);
  if (!betriebMitKennung(bestand, t.mandantId)) return mail;
  for (const m of await mitgliedschaftenDesRaums(store, t.raum, { nurAktive: true })) {
    if ((mitPerson && String(m.person) !== String(t.person)) || m.mandantId !== t.mandantId
      || !bindungGilt(bestand, t.mandantId, m.eingeladenAm)) continue;
    const k = await accountLesenPerId(store, m.accountId);
    if (!k || k.status !== "aktiv" || !k.emailVerifiziertAm || !(k.email || k.emailNorm)) continue;
    /* Gesperrt (Grund) oder nicht prüfbar: kein Kanal. `null` heißt: das Buch sperrt nicht. */
    /** @type {unknown} */
    let gesperrt = true;
    try { gesperrt = await kontoZugangImBuch(store, k.id, { raum: t.raum, generation: m.generation }); } catch { gesperrt = true; }
    if (gesperrt) continue;
    const an = String(k.email || k.emailNorm);
    if (!mail.some((x) => x.adresse === an))
      mail.push({ adresse: an, erstellt: typeof k.erstellt === "string" ? k.erstellt : null, bestaetigt: typeof k.emailVerifiziertAm === "string" ? k.emailVerifiziertAm : null });
  }
  return mail;
}

/**
 * W62 (Lohnfreigabe, Betreiberfreigabe): die bestätigten Adressen der EIGENEN Konten einer Person im Betrieb — dieselbe
 * Prüfung wie oben (Konto aktiv, Adresse bestätigt, nicht gesperrt, aktive Mitgliedschaft dieser Person). Ohne Person
 * keine Adresse (nie die des ganzen Betriebs). Wirft, wenn die Mitgliedschaften nicht lesbar sind.
 * @param {any} store @param {{raum: string, mandantId: string, betrieb: number, person: string}} t
 * @returns {Promise<string[]>}
 */
export async function eigeneBestaetigteAdressen(store, t) {
  if (!t || t.person === undefined || t.person === null || String(t.person) === "") return [];
  return bestaetigteAdressen(store, { ...t, person: String(t.person) });
}

/**
 * W65 (Eigenkontakt, Mindestalter): wie eigeneBestaetigteAdressen, je Adresse mit Anlage des Kontos (`erstellt`) und Zeit
 * der Adressbestätigung (`bestaetigt`). Wirft, wenn die Mitgliedschaften nicht lesbar sind.
 * @param {any} store @param {{raum: string, mandantId: string, betrieb: number, person: string}} t
 * @returns {Promise<{ adresse: string, erstellt: string|null, bestaetigt: string|null }[]>}
 */
export async function eigeneBestaetigteKonten(store, t) {
  if (!t || t.person === undefined || t.person === null || String(t.person) === "") return [];
  return bestaetigteKonten(store, { ...t, person: String(t.person) });
}


/**
 * E7-W, Vertretungsfall (W53, Mail-Wächter): die Vertragsadresse des Betriebs (`kontakt` im Betreiberstamm, nur der
 * Betreiber pflegt sie — rechte.mjs BETREIBERSTAMM) als Kanal, aber NUR wenn sie die bestätigte Adresse eines
 * aktiven, nicht gesperrten Kontos mit aktiver Mitgliedschaft im selben Betrieb ist. Der Betreiberstamm allein ist
 * keine bestätigte Adresse (der Selbststart übernimmt sie ungeprüft aus dem Formular). Sonst kein Kanal.
 * @param {any} store @param {{raum: string, mandantId: string, betrieb: number}} t @param {string|null} adresse
 * Wirft nie.
 * @returns {Promise<{mail: string[], push: null}>}
 */
export async function vertragsKanal(store, t, adresse) {
  if (typeof adresse !== "string" || !adresse) return { mail: [], push: null };
  const soll = adresse.trim().toLowerCase();
  /* Der Fall ist schon eröffnet: ein Lesefehler heißt hier nur „kein Kanal“ (fail-closed für den Versand). */
  let adressen = [];
  try { adressen = await bestaetigteAdressen(store, t); } catch { adressen = []; }
  return { mail: adressen.filter((a) => a.trim().toLowerCase() === soll).slice(0, 1), push: null };
}

/** Die Kanalnamen für den Vermerk im Fall. */
export const kanalNamen = (k) => [...(k.mail.length ? ["mail"] : []), ...(k.push ? ["push"] : [])];

/**
 * Betreff/Titel und Text. Keine Wirkung, kein Link.
 * @param {"eroeffnet"|"eingeloest"|"vertretungsfall"} ereignis @param {string} fall
 */
export function verlustNachricht(ereignis, fall) {
  if (ereignis === "vertretungsfall") {
    return {
      titel: "CENTRIC: Vertretungsfall in Ihrem Betrieb eröffnet",
      text: [
        `In Ihrem Betrieb wurde für einen Zugang der Leitung der Verlust des zweiten Faktors gemeldet (Fall ${fall}).`,
        "Weil es weniger als zwei weitere Leitungen gibt, gibt eine hinterlegte Vertretung mit frei — frühestens",
        "24 Stunden nach der Eröffnung. Sie erhalten diese Nachricht als Vertragsadresse des Betriebs.",
        "",
        "Ist Ihnen dieser Fall nicht bekannt? Wenden Sie sich an Ihre Organisationsleitung oder an den Betreiber,",
        `damit der Fall ${fall} abgelehnt wird.`,
        "",
        "Diese Nachricht enthält bewusst keinen Link und keinen Code.",
      ].join("\n"),
      push: "In Ihrem Betrieb wurde ein Vertretungsfall eröffnet.",
    };
  }
  if (ereignis === "eingeloest") {
    return {
      titel: "CENTRIC: Zweiter Faktor deines Zugangs wurde ersetzt",
      text: [
        `Für deinen Zugangscode wurde der Verlustfall ${fall} abgeschlossen: Der bisherige zweite Faktor`,
        "(Authenticator-App) gilt nicht mehr, ein neuer wird gerade eingerichtet.",
        "",
        "Warst du das? Dann bestätige die Einrichtung mit dem ersten Code aus deiner neuen App.",
        "",
        "Warst du es nicht? Wende dich sofort an deine Organisationsleitung: Sie sperrt diesen",
        "Zugangscode und gibt dir einen neuen. Bis dahin gilt dein Zugang als gefährdet.",
        "",
        "Diese Nachricht enthält bewusst keinen Link und keinen Code.",
      ].join("\n"),
      push: "Der zweite Faktor deines Zugangs wurde ersetzt. Warst du es nicht: sofort die Organisationsleitung informieren.",
    };
  }
  return {
    titel: "CENTRIC: Verlust des zweiten Faktors gemeldet",
    text: [
      `Für deinen Zugangscode wurde eben der Verlust des zweiten Faktors gemeldet (Fall ${fall}).`,
      "Alle Sitzungen dieses Zugangs wurden beendet. Zwei Leitungen deines Betriebs müssen den Fall",
      "nach einer Identitätsprüfung freigeben, bevor ein neuer Faktor eingerichtet werden kann.",
      "",
      "Warst du das? Dann ist nichts weiter zu tun — melde dich zur Identitätsprüfung bei deiner Leitung.",
      "",
      "Warst du es nicht?",
      "1. Melde dich mit deinem Zugangscode und dem Code aus deiner App an — das zieht den Fall sofort zurück.",
      `2. Informiere deine Organisationsleitung, damit sie den Fall ${fall} ablehnt und deinen`,
      "   Zugangscode ersetzt — jemand kennt ihn.",
      "",
      "Diese Nachricht enthält bewusst keinen Link und keinen Code.",
    ].join("\n"),
    push: "Für deinen Zugang wurde der Verlust des zweiten Faktors gemeldet. Warst du es nicht: mit Code aus der App anmelden und die Organisationsleitung informieren.",
  };
}

/**
 * Nach der Antwort über alle Kanäle versenden. Wirft nie.
 * @param {{mail: string[], push: any|null}} kanaele
 * @param {"eroeffnet"|"eingeloest"|"vertretungsfall"} ereignis @param {string} fall
 * @param {{mail?: Function, push?: Function, zugestellt?: ((kanaele: string[]) => Promise<any>)|null}} [wege]
 *   `zugestellt` (G-3): nach jeder echten Zustellung mit dem Kanal gerufen (Fehler darin bleiben im Hintergrund).
 */
export function verlustBenachrichtigen(kanaele, ereignis, fall, { mail = sendeMail, push = sendePush, zugestellt = null } = {}) {
  const n = verlustNachricht(ereignis, fall);
  /* G-3: Zugestellt ist nur, was der Versand ohne Fehler und nicht als Trockenlauf meldet. */
  const echt = (r) => !!(r && r.ok === true && r.trocken !== true);
  /** @param {string} kanal @param {() => Promise<any>} senden */
  const versand = (kanal, senden) => imHintergrund(Promise.resolve().then(senden).then(async (r) => {
    if (echt(r) && typeof zugestellt === "function") await zugestellt([kanal]);
    return r;
  }));
  for (const an of kanaele.mail) versand("mail", () => mail(an, n.titel, n.text));
  if (kanaele.push) versand("push", () => push(kanaele.push, n.titel, n.push, null, { dringend: true }));
}
