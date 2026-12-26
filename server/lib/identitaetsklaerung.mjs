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
    if (!mi || mi.demo === true || mi.mandantId !== m.id || leer(mi.person) || String(mi.person) !== String(person)) continue;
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
  if (leer(raum) || !m || leer(m.id) || m.demo === true || leer(person)) return { stand: "offen", grund: GRUND.nie };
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
 * @param {any} store
 * @param {{raum: string, bestand: any, m: any, jetzt?: () => number, konten?: any, mitglieder?: any[]}} o
 */
export async function klaerungenDesBetriebs(store, { raum, bestand, m, jetzt = Date.now, konten: kontenVorab, mitglieder: mitgliederVorab }) {
  /* Vorab gelesen (Liste über viele Räume): einmal je Abruf bzw. Raum statt je Betrieb. */
  const konten = kontenVorab || await alleKontenStreng(store);
  const mitglieder = mitgliederVorab || await mitgliedschaftenDesRaums(store, raum, { streng: true });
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
  if (m.demo === true || !p || p.demo === true || p.rolle !== "leitung" || !aktivePerson(m, p.id, heuteBerlin(new Date(jetzt()))))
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

/* ==========================================================================
   TRENNUNG VERKNÜPFTER EINTRÄGE (Variante A: Die Klärung erfolgt durch den Betreiber — er darf ausdrücklich feststellen,
   dass zwei über die Personalnummer verknüpfte Einträge verschiedene Personen sind)

   Ohne diesen Weg bliebe eine einmal festgehaltene Verknüpfung (personenverknuepfung.mjs) für immer bestehen; trugen zwei
   Leitungen einmal dieselbe (etwa doppelt vergebene) Nummer, wäre die zweite Leitungsfreigabe dauerhaft unerfüllbar.
   - Setzen nur über den Betreiberweg (daten.mjs, POST /api/personentrennung: Betreiber, zweiter Faktor, frisch angemeldet,
     frischer Code), Nachweisart aus NACHWEIS_ARTEN. Niemand im Betrieb kann sie setzen (nicht im Bestand).
   - Wirkt nur für genau das bestätigte Paar (nicht für weitere Einträge derselben Nummer) und gilt auch, solange beide
     weiter dieselbe Nummer tragen oder sie erneut gespeichert wird.
   - Verfall wie eine Klärung: Name eines der beiden geändert, neuer Zugang eines der beiden, Eintrag fehlt, Zurücknahme.
   ========================================================================== */
const TPRAEFIX = "personentrennung:";
const paar = (a, b) => (String(a) < String(b) ? [String(a), String(b)] : [String(b), String(a)]);
const tSchluessel = (raum, mandantId, a, b) => TPRAEFIX + h("trennung", raum, mandantId, ...paar(a, b));
const personIn = (m, id) => (Array.isArray(m?.personen) ? m.personen : []).find((x) => x && String(x.id) === String(id));

/**
 * Stand der Trennung eines Paares. Wirft bei Lesefehler.
 * @param {any} store
 * @param {{raum: string, bestand: any, m: any, a: string, b: string, konten?: any, mitglieder?: any[]}} o
 * @returns {Promise<{stand: "getrennt", art: string, am: string} | {stand: "verknuepft", grund: string}>}
 */
export async function trennungStand(store, { raum, bestand, m, a, b, konten, mitglieder }) {
  if (leer(raum) || !m || leer(m.id) || m.demo === true || leer(a) || leer(b) || String(a) === String(b)) return { stand: "verknuepft", grund: GRUND.nie };
  const [x, y] = paar(a, b);
  const v = await store.get(tSchluessel(raum, m.id, x, y), { type: "json" });
  if (!v || typeof v !== "object" || v.raum !== raum || v.mandantId !== m.id || v.a !== x || v.b !== y)
    return { stand: "verknuepft", grund: GRUND.nie };
  if (v.stand !== "getrennt") return { stand: "verknuepft", grund: GRUND.zurueck };
  const kontenAlle = konten || await alleKontenStreng(store);
  const mitgl = mitglieder || await mitgliedschaftenDesRaums(store, raum, { streng: true });
  for (const [id, n, z] of [[x, v.nameA, v.zugaengeA], [y, v.nameB, v.zugaengeB]]) {
    const p = personIn(m, id);
    if (!p || n !== nameWert(p)) return { stand: "verknuepft", grund: GRUND.name };
    const gebunden = new Set(Array.isArray(z) ? z : []);
    for (const w of await zugaengeDerPerson(store, { raum, bestand, m, person: id, konten: kontenAlle, mitglieder: mitgl }))
      if (!gebunden.has(w)) return { stand: "verknuepft", grund: GRUND.zugang };
  }
  return { stand: "getrennt", art: String(v.art), am: String(v.am) };
}

/**
 * Die Kennungen aus `kandidaten`, die mit `person` wirksam getrennt sind. Wirft bei Lesefehler.
 * @param {any} store
 * @param {{raum: string, bestand: any, m: any, person: string, kandidaten: Iterable<string>, konten?: any, mitglieder?: any[]}} o
 * @returns {Promise<Set<string>>}
 */
export async function getrenntVon(store, { raum, bestand, m, person, kandidaten, konten, mitglieder }) {
  const aus = new Set();
  for (const x of kandidaten) {
    if (String(x) === String(person)) continue;
    if ((await trennungStand(store, { raum, bestand, m, a: person, b: x, konten, mitglieder })).stand === "getrennt") aus.add(String(x));
  }
  return aus;
}

/**
 * Betreiber stellt fest: zwei verknüpfte Einträge sind verschiedene Personen. `verknuepft`: die Menge der mit `a`
 * verknüpften Kennungen (festgehalten oder gleiche Nummer) — nur dafür gibt es eine Trennung.
 * @returns {Promise<{ok: true, art: string, am: string} | {ok: false, status: number, fehler: string}>}
 */
export async function trennungBestaetigen(store, { raum, bestand, m, a, b, art, von, verknuepft, jetzt = Date.now }) {
  if (typeof art !== "string" || !Object.prototype.hasOwnProperty.call(NACHWEIS_ARTEN, art))
    return { ok: false, status: 400, fehler: "Bitte eine Art des Nachweises aus der Auswahl wählen." };
  if (typeof a !== "string" || typeof b !== "string" || !a || !b || a.length > 80 || b.length > 80 || a === b)
    return { ok: false, status: 400, fehler: "Bitte zwei verschiedene Einträge angeben." };
  const pa = personIn(m, a);
  const pb = personIn(m, b);
  if (m.demo === true || !pa || !pb || pa.demo === true || pb.demo === true) return { ok: false, status: 404, fehler: "Einer der Einträge fehlt in diesem Betrieb." };
  if (!verknuepft || !verknuepft.has(b))
    return { ok: false, status: 409, fehler: "Die beiden Einträge sind nicht miteinander verknüpft." };
  const [x, y] = paar(a, b);
  const konten = await alleKontenStreng(store);
  const mitglieder = await mitgliedschaftenDesRaums(store, raum, { streng: true });
  const zug = async (id) => [...await zugaengeDerPerson(store, { raum, bestand, m, person: id, konten, mitglieder })].sort();
  const am = new Date(jetzt()).toISOString();
  await store.setJSON(tSchluessel(raum, m.id, x, y), { v: 1, raum, mandantId: m.id, a: x, b: y, stand: "getrennt", art, am,
    von: String(von || ""), nameA: nameWert(personIn(m, x)), nameB: nameWert(personIn(m, y)), zugaengeA: await zug(x),
    zugaengeB: await zug(y) });
  return { ok: true, art, am };
}

/** Betreiber nimmt eine Trennung zurück. Ohne bestehende Trennung 404. */
export async function trennungZuruecknehmen(store, { raum, m, a, b, von, jetzt = Date.now }) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b || a.length > 80 || b.length > 80 || a === b)
    return { ok: false, status: 400, fehler: "Bitte zwei verschiedene Einträge angeben." };
  const [x, y] = paar(a, b);
  const s = tSchluessel(raum, m.id, x, y);
  const v = await store.get(s, { type: "json" });
  if (!v || v.stand !== "getrennt") return { ok: false, status: 404, fehler: "Für diese Einträge liegt keine Trennung vor." };
  const am = new Date(jetzt()).toISOString();
  await store.setJSON(s, { v: 1, raum, mandantId: m.id, a: x, b: y, stand: "zurueckgenommen", am, von: String(von || ""),
    vorher: { art: v.art, am: v.am } });
  return { ok: true, am };
}
