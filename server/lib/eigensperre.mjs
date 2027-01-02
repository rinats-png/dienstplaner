/* ==========================================================================
   SPERRUNG DES EIGENEN LEITUNGSZUGANGS (Betreiberentscheidung 12.12.2026)

   Die Leitung darf den Zugangscode, mit dem sie angemeldet ist, bewusst
   sperren — aber nur, wenn im selben Betrieb ein anderer, nachweislich
   nutzbarer Leitungszugang bleibt. Geprüft wird hier, am Server, unter der
   Sperre `zugangssperreSchluessel(raum)` (daten.mjs, /api/zugang-sperren).

   „Nachweislich" heißt: Mit diesem Zugang hat sich schon einmal jemand
   angemeldet. Ein Code, dessen Ausgabe nie ankam (verlorene Antwort beim
   Einlösen einer Einladung), ein nie benutzter Code oder ein Konto ohne
   Anmeldung zählt nicht. Beim Code ist der Vermerk `angemeldetAm`
   (anmeldungNachweisen), beim E-Mail-Konto `letzteAnmeldung`.

   Nicht gezählt werden der Betreiber und die hinterlegte Vertretung: Beide
   öffnen dem Betrieb keine Leitungssitzung, die er selbst in der Hand hätte.

   Alles schließt bei Zweifel: Ein nicht lesbares Konto, Buch oder Faktorstand
   zählt nicht als Zugang (der Kontenlesefehler wird weitergereicht).
   ========================================================================== */

import { alleKontenStreng, kontoAendern } from "./konten.mjs";
import { accountLesenPerId, mitgliedschaftenDesRaums, generationStimmt, mitgliedlaufLesen } from "./accounts.mjs";
import { codeBindung } from "./erstbefuellung.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { darf, wirksameRolle } from "./rechte.mjs";
import { platzhalterZugang } from "./zugangsinventur.mjs";
import { ersteinrichtungsZugang } from "./zugangscode-ersteinrichtung.mjs";
import { istWiderrufen } from "./widerrufbuch.mjs";
import { kontoZugangImBuch, kontoFaktorPflichtImBuch } from "./kontowiderrufbuch.mjs";
import { kontoFaktorAktiv } from "./kontofaktor.mjs";
import { rollenPflicht } from "./betreiber-zweifaktor.mjs";

export const zugangssperreSchluessel = (raum) => `@zugangsperre:${raum}`;

const leer = (p) => p === null || p === undefined || p === "";

/** Aktive Person des Betriebs, die (auch) nach dem Bestand die Leitung stellt. */
function leitetBetrieb(bestand, ort, person, rolle, jetzt) {
  if (rolle !== "leitung" || leer(person)) return false;
  const m = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten[ort.index] : null;
  if (!m || m.id !== ort.betrieb.id || !aktivePerson(m, String(person), heuteBerlin(new Date(jetzt)))) return false;
  return darf(wirksameRolle({ rolle, person, betrieb: ort.index, mandantId: m.id }, bestand), "roles.assign");
}

/** Der Vermerk „mit diesem Code wurde sich angemeldet" — einmalig, nur an Leitungscodes. Aufruf nach gelungener Anmeldung. */
export async function anmeldungNachweisen(store, schluessel, eintrag) {
  if (!eintrag || eintrag.rolle !== "leitung" || eintrag.demo === true || eintrag.angemeldetAm) return;
  try {
    await kontoAendern(store, schluessel, (f) => (f && !f.angemeldetAm
      ? { ...f, angemeldetAm: new Date().toISOString() } : f));
  } catch { /* darf keine Anmeldung scheitern lassen; beim nächsten Mal erneut */ }
}

/* Entscheidung 12.12.2026 (Nachtrag): Dieselbe Person zählt nie als „anderer“ Zugang — auch nicht unter einer
   zweiten Kennung mit derselben Personalnummer (wie lib/einladungen.mjs bei der zweiten Leitung). */
function dieselbePerson(ort, person, eigenePerson) {
  if (leer(eigenePerson)) return false;
  if (String(person) === String(eigenePerson)) return true;
  const liste = Array.isArray(ort.betrieb?.personen) ? ort.betrieb.personen : [];
  const nummer = (id) => String(liste.find((x) => x && String(x.id) === String(id))?.personalnummer || "").trim();
  const eigene = nummer(eigenePerson);
  return !!eigene && nummer(person) === eigene;
}

async function codeNutzbar(store, schluessel, k, { raum, bestand, ort, jetzt, eigenePerson }) {
  if (dieselbePerson(ort, k.person, eigenePerson)) return false;
  if (k.bestand !== raum || k.gesperrt || k.demo === true || k.nurSicherung || k.ersetztDurch) return false;
  if (typeof k.angemeldetAm !== "string" || !k.angemeldetAm) return false;
  if (k.laeuftAb && !(new Date(k.laeuftAb).getTime() >= jetzt)) return false;
  if (ersteinrichtungsZugang(k) || platzhalterZugang(k)) return false;
  const b = codeBindung(bestand, k);
  if (!b.ok || b.mandantId !== ort.betrieb.id) return false;
  if (!leitetBetrieb(bestand, ort, k.person, k.rolle, jetzt)) return false;
  try { return !(await istWiderrufen(store, [schluessel], { raum })); } catch { return false; }
}

async function kontoNutzbar(store, mitglied, { raum, bestand, ort, jetzt, eigenePerson }) {
  if (dieselbePerson(ort, mitglied.person, eigenePerson)) return false;
  if (mitglied.mandantId !== ort.betrieb.id) return false;
  if (!leitetBetrieb(bestand, ort, mitglied.person, mitglied.rolle, jetzt)) return false;
  const id = mitglied.accountId;
  try {
    const a = await accountLesenPerId(store, id);
    if (!a || a.status !== "aktiv" || !a.passwort || !a.emailVerifiziertAm || !a.letzteAnmeldung) return false;
    const lauf = await mitgliedlaufLesen(store, id, raum);
    if (!lauf.ok || !generationStimmt(mitglied, "generation" in lauf ? lauf.generation : null)) return false;
    if (await kontoZugangImBuch(store, id, { raum, generation: mitglied.generation })) return false;
    /* Unter Faktorpflicht öffnet ein Konto ohne eingerichteten Faktor keinen Betrieb (betriebsauswahl.mjs). */
    const pflicht = rollenPflicht() || a.faktorPflicht === true || await kontoFaktorPflichtImBuch(store, id);
    return !pflicht || await kontoFaktorAktiv(store, id);
  } catch { return false; }
}

/**
 * Bleibt dem Betrieb ein nutzbarer Leitungszugang, wenn die Zugänge `ohne` gesperrt sind?
 *
 * @param {any} store Ablage „centric"
 * @param {{ raum: string, bestand: any, ort: { betrieb: any, index: number }, ohne: Set<string>, eigenePerson?: any, jetzt?: number }} o
 *   `ohne`: Ablageschlüssel aller Codes, die der Vorgang sperrt (mit Kette `ersetztDurch`)
 *   `eigenePerson`: wer sperrt — weitere Codes oder Konten derselben Person sind kein anderer Zugang
 * @returns {Promise<boolean>}
 * @throws wenn die Zugänge nicht lesbar sind
 */
export async function anderesLeitungszugangBleibt(store, { raum, bestand, ort, ohne, eigenePerson, jetzt = Date.now() }) {
  const lage = { raum, bestand, ort, jetzt, eigenePerson };
  for (const [h, k] of Object.entries(await alleKontenStreng(store)))
    if (!ohne.has(h) && k && await codeNutzbar(store, h, k, lage)) return true;
  for (const m of await mitgliedschaftenDesRaums(store, raum, { nurAktive: true }))
    if (await kontoNutzbar(store, m, lage)) return true;
  return false;
}
