/* ==========================================================================
   IDENTITÄTSKLÄRUNG DER LEITUNGSPERSONEN (Betreiberentscheidung 12.12.2026 19:00 Nr. 6,
   Nachtrag ca. 19:55: Variante A freigegeben)

   Zwei Personeneinträge gelten für die zweite Leitungsfreigabe (einladungen.mjs, zweiteLeitungPruefen) erst dann als
   verschiedene Personen, wenn der BETREIBER die Identität beider bestätigt hat. Eingetragene Personalnummern klären
   nichts — eine Person könnte sich zwei Einträge mit zwei Nummern anlegen. Die Zustimmungspflicht selbst bleibt
   unverändert; ungeklärt heißt nur: Diese Person kann die Pflicht weder als Auslösende noch als Zustimmende erfüllen.

   Gesetzt wird die Bestätigung nur hier, am Server, über den Betreiberweg (daten.mjs, POST /api/identitaetsklaerung:
   Betreiber, frisch angemeldet, frischer Code aus der App). Sie liegt NICHT im Bestand, sondern in einem eigenen
   Vermerk der Ablage, dessen Schlüssel Raum, Betrieb und Person bindet. Ein Rumpf an PUT /api/bestand, eine Kopie
   (neue Betriebskennung), eine Rücksicherung oder ein Import des Bestands setzt und überträgt sie daher nicht.

   Gespeichert wird nur: Art des Nachweises (feste Auswahl NACHWEIS_ARTEN), Datum, wer (Kürzel des Betreiberzugangs),
   dazu die Prüfwerte, an denen der Verfall hängt. Kein Dokument, kein Freitext, keine Ausweisdaten.

   VERFALL („relevante Änderung", begründet):
     - Name geändert (Vor- oder Nachname): Der Betreiber hat eine Person mit DIESEM Namen geprüft. Ein umbenannter
       Eintrag kann eine andere Person bezeichnen.
     - Neuer Zugang der Person (Zugangscode oder E-Mail-Konto, auch eine neue Einladung eines Kontos): Bestätigt
       wurde, dass die Zugänge zum Zeitpunkt der Klärung dieser Person gehören. Ein später hinzugekommener Zugang kann
       von jemand anderem eingelöst worden sein (etwa von der einladenden Leitung selbst) — er wäre sonst der Umweg,
       mit dem eine Leitung unter dem Namen einer geklärten Person selbst zustimmt. Ein Code, der nur technisch
       umgeschlüsselt wurde (`ersetztDurch`), ist derselbe Zugang. Gesperrte oder entfernte Zugänge lassen die
       Bestätigung stehen (sie fügen niemandem eine Möglichkeit hinzu).
     - Zurücknahme durch den Betreiber (begründeter Zweifel).
   KEIN Verfall: Personalnummer ändern oder entfernen, Rolle, Bereich, Zeiten — sie ändern nicht, wer die Person ist.
   Lesefehler werfen (fail-closed: ungeklärt).
   ========================================================================== */

import { createHash } from "node:crypto";
import { alleKontenStreng } from "./konten.mjs";
import { mitgliedschaftenDesRaums } from "./accounts.mjs";
import { codeBindung } from "./erstbefuellung.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";

/** Feste Auswahl der Nachweisarten (Schlüssel → Anzeige). Nichts sonst wird angenommen oder gespeichert. */
export const NACHWEIS_ARTEN = Object.freeze({
  "ausweis-vor-ort": "Amtlicher Ausweis persönlich vorgelegt (keine Kopie)",
  "ausweis-video": "Amtlicher Ausweis im Videogespräch gezeigt (keine Aufzeichnung)",
  "persoenlich-bekannt": "Person dem Betreiber persönlich bekannt",
  "vertretungsnachweis": "Als Vertretung des Betriebs im Vertrag oder Register benannt, Rückruf über bekannte Nummer",
});

export const GRUND = Object.freeze({
  nie: "Noch nicht vom Betreiber bestätigt.",
  zurueck: "Bestätigung vom Betreiber zurückgenommen.",
  name: "Name seit der Bestätigung geändert.",
  zugang: "Neuer Zugang seit der Bestätigung.",
});

const PRAEFIX = "identitaetsklaerung:";
const h = (...teile) => createHash("sha256").update(JSON.stringify(teile.map(String))).digest("hex");
const schluessel = (raum, mandantId, person) => PRAEFIX + h("klaerung", raum, mandantId, person);
const nameWert = (p) => h("name", String(p?.vorname ?? "").trim(), String(p?.nachname ?? "").trim());
const leer = (x) => x === null || x === undefined || x === "";

/** Kürzel des handelnden Betreiberzugangs (kein Code, keine Adresse). */
export const betreiberKuerzel = (s) => `betreiber-${h("wer", s?.konto ?? s?.herkunft?.accountId ?? "").slice(0, 10)}`;

/**
 * @param {any} store
 * @param {{raum: string, bestand: any, m: any, person: string, konten?: any, mitglieder?: any[]}} o
 * Alle Zugänge einer Person in genau diesem Betrieb als Prüfwerte (auch gesperrte, auch entzogene/eingeladene Konten).
 * Ein umgeschlüsselter Code zählt unter seinem ersten Schlüssel. Wirft bei Lesefehler.
 * @returns {Promise<Set<string>>}
 */
export async function zugaengeDerPerson(store, { raum, bestand, m, person, konten, mitglieder }) {
  const alle = konten || await alleKontenStreng(store);
  const vorgaenger = new Map();
  for (const [schl, k] of Object.entries(alle)) {
    if (k && typeof k.ersetztDurch === "string" && k.ersetztDurch) vorgaenger.set(k.ersetztDurch, schl);
  }
  const wurzel = (schl) => {
    let akt = schl;
    for (let i = 0; i < 8 && vorgaenger.has(akt); i += 1) akt = vorgaenger.get(akt);
    return akt;
  };
  const aus = new Set();
  for (const [schl, k] of Object.entries(alle)) {
    if (!k || typeof k !== "object" || k.bestand !== raum || k.rolle === "betreiber" || k.demo === true) continue;
    if (leer(k.person) || String(k.person) !== String(person)) continue;
    const b = codeBindung(bestand, k);
    if (!b.ok || b.mandantId !== m.id) continue;
    aus.add(`c:${h("code", wurzel(schl))}`);
  }
  for (const mi of mitglieder || await mitgliedschaftenDesRaums(store, raum, { streng: true })) {
    if (!mi || mi.mandantId !== m.id || leer(mi.person) || String(mi.person) !== String(person)) continue;
    aus.add(`k:${h("konto", mi.accountId)}`);
  }
  return aus;
}

/**
 * @param {any} store
 * @param {{raum: string, bestand: any, m: any, person: string, konten?: any, mitglieder?: any[]}} o
 * Stand der Klärung einer Person. Wirft bei Lesefehler.
 * @returns {Promise<{stand: "geklaert", art: string, am: string} | {stand: "offen", grund: string}>}
 */
export async function klaerungStand(store, { raum, bestand, m, person, konten, mitglieder }) {
  if (leer(person)) return { stand: "offen", grund: GRUND.nie };
  const p = (Array.isArray(m?.personen) ? m.personen : []).find((x) => x && String(x.id) === String(person));
  const v = await store.get(schluessel(raum, m.id, String(person)), { type: "json" });
  if (!v || typeof v !== "object" || v.raum !== raum || v.mandantId !== m.id || v.person !== String(person))
    return { stand: "offen", grund: GRUND.nie };
  if (v.stand !== "bestaetigt") return { stand: "offen", grund: GRUND.zurueck };
  if (!p || v.name !== nameWert(p)) return { stand: "offen", grund: GRUND.name };
  const gebunden = new Set(Array.isArray(v.zugaenge) ? v.zugaenge : []);
  const heute = await zugaengeDerPerson(store, { raum, bestand, m, person, konten, mitglieder });
  for (const z of heute) if (!gebunden.has(z)) return { stand: "offen", grund: GRUND.zugang };
  return { stand: "geklaert", art: String(v.art), am: String(v.am) };
}

/** Leitungspersonen laut Personalliste (aktiv), die mindestens einen Zugang in diesem Betrieb haben. */
async function leitungenMitZugang(store, { raum, bestand, m, jetzt, konten, mitglieder }) {
  const tag = heuteBerlin(new Date(jetzt()));
  const aus = [];
  for (const p of Array.isArray(m.personen) ? m.personen : []) {
    if (!p || p.rolle !== "leitung" || !aktivePerson(m, p.id, tag)) continue;
    const z = await zugaengeDerPerson(store, { raum, bestand, m, person: String(p.id), konten, mitglieder });
    if (z.size) aus.push(p);
  }
  return aus;
}

const anzeigeName = (p) => [p?.vorname, p?.nachname].filter(Boolean).join(" ").trim() || String(p?.id ?? "");

/**
 * Die Klärungen eines Betriebs: jede aktive Leitungsperson mit Zugang, Stand und Grund. `gleicherName`: ein weiterer
 * Leitungseintrag desselben Betriebs trägt denselben Namen (Hinweis für den Betreiber, keine Wirkung). Wirft bei Lesefehler.
 */
export async function klaerungenDesBetriebs(store, { raum, bestand, m, jetzt = Date.now }) {
  const konten = await alleKontenStreng(store);
  const mitglieder = await mitgliedschaftenDesRaums(store, raum, { streng: true });
  const personen = await leitungenMitZugang(store, { raum, bestand, m, jetzt, konten, mitglieder });
  const namen = personen.map((p) => anzeigeName(p).toLowerCase());
  const aus = [];
  for (const [i, p] of personen.entries()) {
    const st = await klaerungStand(store, { raum, bestand, m, person: String(p.id), konten, mitglieder });
    aus.push({ person: String(p.id), name: anzeigeName(p), ...st,
      ...(namen.filter((n) => n === namen[i]).length > 1 ? { gleicherName: true } : {}) });
  }
  return aus;
}

/**
 * Betreiber bestätigt die Identität einer aktiven Leitungsperson mit Zugang. Nur über den Betreiberweg aufrufen.
 * @returns {Promise<{ok: true, art: string, am: string} | {ok: false, status: number, fehler: string}>}
 */
export async function klaerungBestaetigen(store, { raum, bestand, m, person, art, von, jetzt = Date.now }) {
  if (typeof art !== "string" || !Object.prototype.hasOwnProperty.call(NACHWEIS_ARTEN, art))
    return { ok: false, status: 400, fehler: "Bitte eine Art des Nachweises aus der Auswahl wählen." };
  if (typeof person !== "string" || !person || person.length > 80)
    return { ok: false, status: 400, fehler: "Keine Person angegeben." };
  const p = (Array.isArray(m.personen) ? m.personen : []).find((x) => x && String(x.id) === person);
  if (!p || p.rolle !== "leitung" || !aktivePerson(m, p.id, heuteBerlin(new Date(jetzt()))))
    return { ok: false, status: 404, fehler: "Diese Person ist keine aktive Leitung dieses Betriebs." };
  const zugaenge = await zugaengeDerPerson(store, { raum, bestand, m, person });
  if (!zugaenge.size)
    return { ok: false, status: 409, fehler: "Die Person hat noch keinen Zugang. Bestätigt wird, wenn der Zugang besteht." };
  const am = new Date(jetzt()).toISOString();
  await store.setJSON(schluessel(raum, m.id, person), { v: 1, raum, mandantId: m.id, person, stand: "bestaetigt",
    art, am, von: String(von || ""), name: nameWert(p), zugaenge: [...zugaenge].sort() });
  return { ok: true, art, am };
}

/**
 * Betreiber nimmt eine Bestätigung zurück (begründeter Zweifel). Ohne bestehende Bestätigung 404.
 * @returns {Promise<{ok: true, am: string} | {ok: false, status: number, fehler: string}>}
 */
export async function klaerungZuruecknehmen(store, { raum, m, person, von, jetzt = Date.now }) {
  if (typeof person !== "string" || !person || person.length > 80)
    return { ok: false, status: 400, fehler: "Keine Person angegeben." };
  const s = schluessel(raum, m.id, person);
  const v = await store.get(s, { type: "json" });
  if (!v || v.stand !== "bestaetigt") return { ok: false, status: 404, fehler: "Für diese Person liegt keine Bestätigung vor." };
  const am = new Date(jetzt()).toISOString();
  await store.setJSON(s, { v: 1, raum, mandantId: m.id, person, stand: "zurueckgenommen", am, von: String(von || ""),
    vorher: { art: v.art, am: v.am } });
  return { ok: true, am };
}
