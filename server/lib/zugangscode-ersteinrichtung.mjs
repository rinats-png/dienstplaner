/* ==========================================================================
   ERSTEINRICHTUNGSCODE — sichere Ersteinrichtung für neu angelegte Betriebe
   (OPT-1, SI-P4 Option 1, Betreiberentscheidung 2026-11-09)

   Ein über ein Konto angelegter Betrieb hat eine Leitung, aber keinen
   Zugangscode. Unter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 öffnet die
   Betriebsauswahl ihn für die Leitung nicht (SI-P4, M1) — der Betrieb war für
   seine Leitung unerreichbar (SI-P4-NACHWEIS, Delta-Auflage 2).

   Der Ersteinrichtungscode ist ein Leitungszugangscode mit einem Vermerk
   `ersteinrichtung: { bis, pruefwert }`. Solange der Vermerk steht:

     - gilt der Code nur bis `bis` (ERSTEINRICHTUNG_STUNDEN); danach, bei
       kaputtem Vermerk oder fehlendem Pfeffer ist er für die Anmeldung
       dasselbe wie ein unbekannter Code — keine Begründung nach außen;
     - taugt er nur zum Einrichten des zweiten Faktors (stand, beginnen,
       bestaetigen). Der Faktor ist für ihn Pflicht, unabhängig vom
       Pflichtschalter: Mit dem Code allein entsteht keine Sitzung, und eine
       begonnene Einrichtung lässt sich mit ihm nicht überschreiben.

   Einmalig (Review H1): Mit der Bestätigung des Faktors ist der Code
   verbraucht (ersteinrichtungEinloesen: erst verbrauchen, dann aktivieren, je
   Zugang nacheinander). Der Vermerk geht weg, an seine Stelle tritt
   `ersteinrichtungVerbraucht: {am, grund, pruefwert, bis}` — der Prüfwert
   bleibt für den Nachweis. Danach ist der Code für die Anmeldung dasselbe wie
   ein unbekannter Code, auch mit Faktor: kein Dauerzugang per Code.
   Fehlversuche (Review M1): ERSTEINRICHTUNG_FEHLVERSUCHE falsche Werte aus der
   App beim Bestätigen verbrauchen den Code endgültig (grund „fehlversuche“),
   gespeichert in der Ablage. Ein falscher Zugangscode selbst trifft keinen
   Eintrag; ihn begrenzt die Anmeldebremse.

   OPT-1-F, Option A (Befund 1, Betreiberentscheidung): Der Code ist an ein
   KONTO gebunden (`accountId` am Zugang, geprüft gegen die aktive
   Leitungs-Mitgliedschaft derselben Person im selben Betrieb) und dient
   allein der Einrichtung des zweiten Faktors AM KONTO — zusammen mit Adresse
   und Passwort (accountanmeldung.mjs, kontoFaktorAktion). Über den
   Zugangscode-Weg (funktionen/daten.mjs) gilt ein Ersteinrichtungscode nie,
   weder offen noch verbraucht: dort ist er dasselbe wie ein unbekannter Code.
   Nach der Einrichtung ist der Weg hinein die gewöhnliche Kontoanmeldung mit
   Passwort und Code aus der App. Kein E-Mail-Weg, keine Freischaltung durch
   den Betreiber. Ein Code ohne Kontobindung gilt nirgends.
   Transaktion (Review #166, Blocker 4): Scheitert die Aktivierung nach dem
   Verbrauch und ist der Faktor nachweislich NICHT aktiv, wird der Verbrauch
   zurückgenommen (ursprünglicher Eintrag samt Fehlversuchszähler). Ist der
   Zustand unklar oder scheitert das Zurücknehmen, bleibt der Code verbraucht
   (fail-closed).

   Übergabe: Der Klartext entsteht hier und verlässt dieses Modul genau
   einmal, im Rückgabewert. Er wird nicht verschickt und nicht gespeichert —
   abgelegt sind nur der gepfefferte Ablageschlüssel (codes.mjs, neuHash) und
   ein an den Raum gebundener Prüfwert. Ohne Pfeffer kein Code: Der zweite
   Faktor ließe sich ohnehin nicht einrichten (SI-P4, N2).
   ========================================================================== */

import { createHmac, randomBytes } from "node:crypto";
import { neuHash, pfeffrig, gleich } from "./codes.mjs";
import { kontoLesenStreng, kontoSchreiben } from "./konten.mjs";
import { bestandLesenStreng } from "./bestand.mjs";
import { aktivePerson, geltendePerson } from "./personengueltig.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { mitgliedschaftLesen, accountAendern } from "./accounts.mjs";
import { istWiderrufen, widerrufen } from "./widerrufbuch.mjs";

/** E-16 (Betreiberentscheidung 2026-12-03): Rollen, für die ein kontogebundener Ersteinrichtungscode ausgestellt
    werden darf — genau die Rollen mit Faktorpflicht (betreiber-zweifaktor.mjs, ZWEIFAKTOR_ROLLEN; hier eigens
    aufgeführt, weil jenes Modul dieses lädt; die Gleichheit prüft pruefungen/e16-zweifaktor-pflicht.test.js).
    Bis E-16 nur „leitung": Ein Planungs- oder Kundenkonto konnte unter Pflicht den Faktor nie einrichten und blieb
    dauerhaft ausgesperrt. */
export const ERSTEINRICHTUNG_ROLLEN = Object.freeze(["leitung", "planer", "subplaner", "kunde"]);

/** Gültigkeit des Ersteinrichtungscodes in Stunden (nur die Einrichtung, nicht der Zugang). */
export const ERSTEINRICHTUNG_STUNDEN = 72;

/** Dasselbe verwechslungsarme Alphabet wie die Zugangscodes (einladungen.mjs). */
const ALPHABET = "ACDEFGHJKLMNPQRTUVWXY34679";
const GRENZE = 256 - (256 % ALPHABET.length);
const BLOECKE = 4;

function block() {
  let aus = "";
  while (aus.length < 4) {
    for (const b of randomBytes(8)) {
      if (b >= GRENZE) continue;             // verwerfend statt Modulo: keine Schieflage
      aus += ALPHABET[b % ALPHABET.length];
      if (aus.length === 4) break;
    }
  }
  return aus;
}

/** Vier Blöcke zu vier Zeichen, rund 75 Bit. */
export const codeErzeugen = () => Array.from({ length: BLOECKE }, block).join("-");

/** Prüfwert, gebunden an Raum und Code; nur mit Pfeffer. */
function pruefwert(code, raum) {
  const pfeffer = process.env.CENTRIC_PFEFFER;
  if (typeof pfeffer !== "string" || !pfeffer.trim()) return null;
  return "e1:" + createHmac("sha256", pfeffer)
    .update(`ersteinrichtung\u0000${String(raum)}\u0000${String(code)}`).digest("hex");
}

/** Trägt der Zugang einen (noch nicht verbrauchten) Ersteinrichtungsvermerk? */
export function ersteinrichtungOffen(eintrag) {
  return !!(eintrag && typeof eintrag === "object" && "ersteinrichtung" in eintrag
    && eintrag.ersteinrichtung !== null && eintrag.ersteinrichtung !== undefined && eintrag.ersteinrichtung !== false);
}

/** Ist der Ersteinrichtungscode verbraucht (eingerichtet oder nach Fehlversuchen gesperrt)? Endgültig. */
export function ersteinrichtungVerbraucht(eintrag) {
  return !!(eintrag && typeof eintrag === "object" && "ersteinrichtungVerbraucht" in eintrag
    && eintrag.ersteinrichtungVerbraucht !== null && eintrag.ersteinrichtungVerbraucht !== undefined
    && eintrag.ersteinrichtungVerbraucht !== false);
}

/** Stammt der Zugang aus einer Ersteinrichtung (offen oder verbraucht)? Dann gilt er nur über ersteinrichtungGueltig. */
export const ersteinrichtungsZugang = (eintrag) => ersteinrichtungOffen(eintrag) || ersteinrichtungVerbraucht(eintrag);

/** Fehlversuche (falscher Wert aus der App beim Bestätigen), nach denen der Code endgültig verbraucht ist (M1). */
export const ERSTEINRICHTUNG_FEHLVERSUCHE = 5;

/* Ein Einlösen und ein Fehlversuch je Zugang nacheinander, nie gleichzeitig. Der Server läuft als ein Prozess
   (Prozesssperre in server.mjs); die Reihe genügt, damit zwei gleichzeitige Einlösungen nicht beide verbrauchen. */
const reihen = new Map();
function inReihe(schluessel, arbeit) {
  const vorher = reihen.get(schluessel) || Promise.resolve();
  const lauf = vorher.catch(() => {}).then(arbeit);
  const ende = lauf.catch(() => {});
  reihen.set(schluessel, ende);
  ende.then(() => { if (reihen.get(schluessel) === ende) reihen.delete(schluessel); });
  return lauf;
}

/** Den Zugang als verbraucht schreiben: Vermerk weg, Prüfwert bleibt (Nachweis), nie wieder gültig. */
async function verbrauchtSchreiben(store, schluessel, eintraege, grund, zusatz = {}) {
  const am = new Date().toISOString();
  for (const [s, e] of eintraege) {
    const { ersteinrichtung, ...rest } = e;
    const z = ersteinrichtung && typeof ersteinrichtung === "object" ? ersteinrichtung : {};
    await kontoSchreiben(store, s, { ...rest, ...zusatz, ersteinrichtungVerbraucht: { am, grund,
      ...(typeof z.pruefwert === "string" ? { pruefwert: z.pruefwert } : {}),
      ...(typeof z.bis === "string" ? { bis: z.bis } : {}),
      ...(Number.isInteger(z.fehlversuche) ? { fehlversuche: z.fehlversuche } : {}) } });
  }
}

/** Alle vorhandenen, noch offenen Einträge unter den Schlüsseln (streng gelesen; ein Lesefehler wirft). */
async function offeneEintraege(store, schluessel) {
  const aus = [];
  for (const s of new Set(schluessel.filter(Boolean))) {
    const e = await kontoLesenStreng(store, s);
    if (e) aus.push([s, e]);
  }
  return aus;
}

const fristOffen = (e, jetzt) => {
  const z = e && e.ersteinrichtung;
  const bis = z && typeof z === "object" && typeof z.bis === "string" ? new Date(z.bis).getTime() : NaN;
  return Number.isFinite(bis) && jetzt < bis;
};

/**
 * Den Ersteinrichtungscode einlösen (H1): ERST verbrauchen, DANN einrichten — als Einheit, je Zugang nacheinander.
 *   - Ist der Zugang nicht mehr offen (verbraucht, Frist vorbei, Vermerk fehlt): nein, `einrichten` läuft nicht.
 *   - Scheitert das Schreiben des Verbrauchs: nein, `einrichten` läuft nicht (nichts eingerichtet).
 *   - Scheitert `einrichten` nach dem Verbrauch: nein, der Code bleibt verbraucht, das Konto ohne Faktor.
 * Nach dem Erfolg tragen die Einträge `zweiterFaktor` und `faktorPflicht`; der Code gilt nie wieder.
 * @param {any} store
 * @param {Array<string|undefined>} schluessel  alle Ablageschlüssel des Zugangs
 * @param {() => Promise<any>} einrichten  liefert `{ok: true, ...}` bei Erfolg
 * @param {{jetzt?: number, istAktiv?: () => Promise<boolean>}} [o]
 *   `istAktiv` (Review #166, Blocker 4): Ist der Faktor nach einem Fehlschlag von `einrichten` aktiv? Nur wenn diese
 *   Frage ausdrücklich mit Nein beantwortet wird, wird der Verbrauch zurückgenommen (`zurueckgenommen: true`) — der
 *   Code gilt dann weiter, samt bisher gezählter Fehlversuche. Ohne `istAktiv`, bei Ja, bei einem Lesefehler oder wenn
 *   das Zurücknehmen scheitert, bleibt der Code verbraucht (fail-closed).
 * @returns {Promise<{ok: boolean, grund?: string, ergebnis?: any, zurueckgenommen?: boolean}>}
 */
export function ersteinrichtungEinloesen(store, schluessel, einrichten, { jetzt = Date.now(), istAktiv } = {}) {
  const haupt = schluessel.filter(Boolean)[0];
  if (!haupt) return Promise.resolve({ ok: false, grund: "schluessel" });
  return inReihe(haupt, async () => {
    let eintraege;
    try { eintraege = await offeneEintraege(store, schluessel); } catch { return { ok: false, grund: "lesen" }; }
    if (!eintraege.length || eintraege.some(([, e]) => ersteinrichtungVerbraucht(e) || e.gesperrt)
      || !eintraege.some(([, e]) => ersteinrichtungOffen(e) && fristOffen(e, jetzt)))
      return { ok: false, grund: "verbraucht" };
    /* E-M6: Im Widerrufbuch (außerhalb der Ablage) = verbraucht, auch wenn eine zurückgespielte Ablage ihn offen zeigt. */
    try { if (await istWiderrufen(store, eintraege.map(([s]) => s), { raum: eintraege[0][1].bestand })) return { ok: false, grund: "verbraucht" }; }
    catch { return { ok: false, grund: "lesen" }; }
    /* Der Stand vor dem Verbrauch, für ein Zurücknehmen (Blocker 4). */
    const vorher = eintraege.map(([s, e]) => [s, structuredClone(e)]);
    const zurueck = async () => {
      try { for (const [s, e] of vorher) await kontoSchreiben(store, s, e); return true; } catch { return false; }
    };
    try { await verbrauchtSchreiben(store, schluessel, eintraege, "eingerichtet", { faktorPflicht: true }); }
    catch {
      /* Nichts eingerichtet. Ein halb geschriebener Verbrauch (mehrere Schlüssel) wird bestenfalls zurückgenommen;
         gelingt das nicht, bleibt der Code im Zweifel verbraucht. */
      await zurueck();
      return { ok: false, grund: "verbrauch" };
    }
    /* Den Vermerk `zweiterFaktor` setzt der Aufrufer erst nach gelungener Einrichtung (faktorVermerken). */
    let ergebnis = null;
    try { ergebnis = await einrichten(); } catch { ergebnis = null; }
    if (ergebnis && ergebnis.ok === true) {
      /* E-M6: Erst jetzt ins Widerrufbuch — vorher könnte der Verbrauch noch zurückgenommen werden (Blocker 4). Misslingt
         es, steht der Verbrauch in der Ablage; der nächste Widerruf oder Serverstart sammelt ihn ein (/gesund warnt). */
      try { await widerrufen(store, eintraege.map(([s]) => s), "ersteinrichtung-eingerichtet"); }
      catch { /* Nachtrag offen (widerrufbuchLage): Der nächste Widerruf oder Serverstart sammelt den Verbrauch ein. */ }
      return { ok: true, ergebnis };
    }
    /* Blocker 4: kein stilles Verbrennen. Zurückgenommen wird nur, wenn sicher ist, dass kein Faktor aktiv wurde. */
    let sicherNichtAktiv = false;
    if (typeof istAktiv === "function") {
      try { sicherNichtAktiv = (await istAktiv()) === false; } catch { sicherNichtAktiv = false; }
    }
    if (sicherNichtAktiv && await zurueck()) return { ok: false, grund: "einrichtung", ergebnis, zurueckgenommen: true };
    return { ok: false, grund: "einrichtung", ergebnis };
  });
}

/**
 * OPT-1-F, Option A: Der Ersteinrichtungscode für die Einrichtung des zweiten Faktors AM KONTO prüfen — ohne ihn zu
 * verbrauchen. Gültig nur, wenn ALLES stimmt (fail-closed, jeder Zweifel ist Nein):
 *   - Pfeffer vorhanden, Code als gepfefferter Schlüssel auffindbar (streng gelesen; ein Lesefehler wirft nicht nach
 *     außen, sondern ergibt `grund: "lesen"`),
 *   - ersteinrichtungGueltig (offen, Frist, Leitung, Prüfwert an Raum und Code gebunden, zeitkonstant verglichen),
 *   - der Code ist an GENAU dieses Konto gebunden (`accountId`),
 *   - das Konto ist dort jetzt aktive Leitung derselben Person im selben Betrieb (Mitgliedschaft frisch gelesen),
 *   - die Person gilt im gespeicherten Betrieb (nicht gesperrt, ausgeschieden oder entfernt).
 * Gründe nach außen unterscheidet der Aufrufer nur zwischen „nicht prüfbar" (pfeffer, lesen) und „ungültig".
 * @param {any} store
 * @param {{code?: unknown, accountId?: unknown, jetzt?: number}} o
 * @returns {Promise<{ok: true, schluessel: string, eintrag: any}|{ok: false, grund: "pfeffer"|"lesen"|"ungueltig"}>}
 */
export async function ersteinrichtungFuerKonto(store, { code, accountId, jetzt = Date.now() } = {}) {
  if (!pfeffrig()) return { ok: false, grund: "pfeffer" };
  const c = typeof code === "string" ? code.trim() : "";
  if (!c || c.length > 64) return { ok: false, grund: "ungueltig" };
  if (typeof accountId !== "string" || !accountId) return { ok: false, grund: "ungueltig" };
  const schluessel = neuHash(c);
  if (!schluessel) return { ok: false, grund: "pfeffer" };
  let eintrag;
  try { eintrag = await kontoLesenStreng(store, schluessel); } catch { return { ok: false, grund: "lesen" }; }
  if (!eintrag || eintrag.gesperrt || !ersteinrichtungGueltig(eintrag, c, jetzt)) return { ok: false, grund: "ungueltig" };
  /* E-M6: Steht er im Widerrufbuch, gilt er nie wieder; ist das Buch nicht prüfbar, gilt er auch nicht. */
  try { if (await istWiderrufen(store, [schluessel], { raum: eintrag.bestand })) return { ok: false, grund: "ungueltig" }; }
  catch { return { ok: false, grund: "lesen" }; }
  if (typeof eintrag.accountId !== "string" || eintrag.accountId !== accountId) return { ok: false, grund: "ungueltig" };
  let m;
  try { m = await mitgliedschaftLesen(store, accountId, eintrag.bestand); } catch { return { ok: false, grund: "lesen" }; }
  /* E-16: Die Mitgliedschaft muss jetzt genau die Rolle tragen, für die der Code ausgestellt wurde (Leitung, Planung
     oder Kunde) — eine Herabstufung danach macht ihn wertlos, eine Hochstufung ebenso (neuer Code nötig). */
  if (!m || m.status !== "aktiv" || m.rolle !== eintrag.rolle || String(m.person || "") !== String(eintrag.person)
    || m.mandantId !== eintrag.mandantId) return { ok: false, grund: "ungueltig" };
  /* S1: Eine gesperrte Person richtet nichts ein — die Mitgliedschaft allein bleibt während der Ruhe „aktiv“. */
  let gelesen;
  try { gelesen = await bestandLesenStreng(store, eintrag.bestand); } catch { return { ok: false, grund: "lesen" }; }
  const betrieb = gelesen?.bestand?.mandanten?.find((x) => x && x.id === eintrag.mandantId);
  const p = aktivePerson(betrieb, eintrag.person, betriebstag());
  if (!p || p.rolle !== eintrag.rolle) return { ok: false, grund: "ungueltig" };
  return { ok: true, schluessel, eintrag };
}

/**
 * Einen Fehlversuch zählen (M1, falscher Wert aus der App beim Bestätigen). Ab ERSTEINRICHTUNG_FEHLVERSUCHE ist der
 * Code endgültig verbraucht — gespeichert in der Ablage, nicht im Arbeitsspeicher. Wirft bei einem Ablagefehler
 * (der Aufrufer antwortet 503).
 * @returns {Promise<{gesperrt: boolean, fehlversuche: number, schonVerbraucht?: boolean}>}
 *   `schonVerbraucht`: Es gab keinen offenen Eintrag mehr (eingerichtet oder vorher gesperrt) — dieser Versuch hat
 *   nichts gesperrt, und der Aufrufer verwirft nichts.
 */
export function ersteinrichtungFehlversuch(store, schluessel) {
  const haupt = schluessel.filter(Boolean)[0];
  if (!haupt) return Promise.resolve({ gesperrt: true, fehlversuche: 0, schonVerbraucht: true });
  return inReihe(haupt, async () => {
    const eintraege = await offeneEintraege(store, schluessel);
    const offen = eintraege.filter(([, e]) => ersteinrichtungOffen(e));
    /* Schon verbraucht (eingerichtet oder gesperrt), etwa durch eine gleichzeitige Bestätigung: gesperrt, aber NICHT
       durch diesen Versuch — der Aufrufer darf daraus nichts verwerfen (Review PR #179: ein aktiver Faktor bleibt). */
    if (!offen.length) return { gesperrt: true, fehlversuche: 0, schonVerbraucht: true };
    const bisher = Math.max(0, ...offen.map(([, e]) => {
      const n = e.ersteinrichtung && e.ersteinrichtung.fehlversuche;
      return Number.isInteger(n) && n > 0 ? n : 0;
    }));
    const n = bisher + 1;
    const neu = offen.map(([s, e]) => [s, { ...e, ersteinrichtung: { ...e.ersteinrichtung, fehlversuche: n } }]);
    if (n >= ERSTEINRICHTUNG_FEHLVERSUCHE) {
      /* E-M6 (Review, Befund 3): erst in der Ablage verbrauchen — das wirkt sofort —, dann ins Widerrufbuch. Stand das
         Buch vorn und war nicht schreibbar, blieb der Code nach der Höchstzahl offen und jeder weitere Versuch erlaubt.
         Misslingt das Buch, holt der nächste Widerruf oder Serverstart den Verbrauch aus der Ablage nach (/gesund warnt). */
      await verbrauchtSchreiben(store, schluessel, neu, "fehlversuche");
      try { await widerrufen(store, neu.map(([s]) => s), "ersteinrichtung-fehlversuche"); } catch { /* Nachtrag offen, s. o. */ }
      return { gesperrt: true, fehlversuche: n };
    }
    for (const [s, e] of neu) await kontoSchreiben(store, s, e);
    return { gesperrt: false, fehlversuche: n };
  });
}

/**
 * Ist der Ersteinrichtungscode jetzt gültig? Fail-closed: jeder Zweifel ist Nein.
 * Vergleich des Prüfwerts zeitkonstant (codes.mjs, gleich).
 * @param {any} eintrag  der gefundene Zugang
 * @param {unknown} code der eingegebene Code
 * @param {number} [jetzt]
 */
export function ersteinrichtungGueltig(eintrag, code, jetzt = Date.now()) {
  if (!ersteinrichtungOffen(eintrag) || ersteinrichtungVerbraucht(eintrag) || !pfeffrig()) return false;
  const z = eintrag.ersteinrichtung;
  if (!z || typeof z !== "object" || typeof z.pruefwert !== "string" || typeof z.bis !== "string") return false;
  if (!ERSTEINRICHTUNG_ROLLEN.includes(eintrag.rolle) || !eintrag.bestand) return false;
  const bis = new Date(z.bis).getTime();
  if (!Number.isFinite(bis) || !(jetzt < bis)) return false;
  const soll = pruefwert(code, eintrag.bestand);
  if (!soll) return false;
  return gleich(soll, z.pruefwert);
}

/**
 * Legt einen Ersteinrichtungscode für die Leitungsperson eines Betriebs an.
 *
 * @param {any} store  Ablage „centric"
 * @param {{raum?: unknown, mandantId?: unknown, betrieb?: number, person?: unknown, name?: unknown,
 *          laeuftAb?: string|null, jetzt?: () => number, accountId?: unknown, rolle?: string}} o
 *   `rolle` (E-16): Leitung (Vorgabe), Planung, Unterplanung oder Kunde — ERSTEINRICHTUNG_ROLLEN; außer für die Leitung
 *   nur mit `accountId`.
 *   `accountId` (OPT-1-F): das Konto, an das der Code gebunden wird. Es muss im Raum aktive Leitung genau dieser
 *   Person in genau diesem Betrieb sein. Ohne `accountId` entsteht ein Code, der nirgends gilt
 *   (ersteinrichtungFuerKonto verlangt die Bindung, der Zugangscode-Weg nimmt ihn nie an).
 * @returns {Promise<{ok: boolean, grund?: string, code?: string, bis?: string, kennung?: string}>}
 *   `code` ist der einzige Klartext; er steht nirgends sonst.
 */
export async function ersteinrichtungscodeAnlegen(store, { raum, mandantId, betrieb = 0, person, name,
  laeuftAb = null, jetzt = Date.now, accountId = undefined, rolle = "leitung" } = {}) {
  if (!pfeffrig()) return { ok: false, grund: "pfeffer" };
  if (accountId !== undefined && (typeof accountId !== "string" || !accountId)) return { ok: false, grund: "konto" };
  /* E-16: Leitung, Planung, Kunde. Außer für die Leitung (Altweg der Provisionierung) nur MIT Kontobindung — ein
     ungebundener Code gilt ohnehin nirgends, er soll für diese Rollen gar nicht erst entstehen. */
  if (!ERSTEINRICHTUNG_ROLLEN.includes(/** @type {string} */ (rolle))) return { ok: false, grund: "rolle" };
  if (rolle !== "leitung" && typeof accountId !== "string") return { ok: false, grund: "konto" };
  if (!raum || typeof raum !== "string") return { ok: false, grund: "raum" };
  if (!mandantId || typeof mandantId !== "string") return { ok: false, grund: "betrieb" };
  if (!person || typeof person !== "string") return { ok: false, grund: "person" };
  if (!Number.isInteger(betrieb) || betrieb < 0) return { ok: false, grund: "betrieb" };

  /* N1 (Review): Die Rolle wird nicht blind gesetzt. Raum, Betrieb und Person müssen im Bestand stehen, und die
     Person muss dort aktive Leitung sein. Ein Lesefehler ist kein Ja. */
  let gelesen;
  try { gelesen = await bestandLesenStreng(store, raum); } catch { return { ok: false, grund: "bestand" }; }
  const mandanten = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten) ? gelesen.bestand.mandanten : null;
  if (!mandanten) return { ok: false, grund: "raum" };
  const m = mandanten[betrieb];
  if (!m || typeof m !== "object" || m.id !== mandantId) return { ok: false, grund: "betrieb" };
  const p = Array.isArray(m.personen) ? m.personen.find((x) => x && String(x.id) === person) : null;
  if (!p) return { ok: false, grund: "person" };
  if (p.rolle !== rolle || (p.status !== undefined && p.status !== "aktiv") || p.zugangRuht) return { ok: false, grund: "rolle" };
  /* Betreiberentscheidung 15.12.2026 Nr. 10: Für eine ausgetretene oder anonymisierte Person entsteht kein Code (auch wenn
     das Einlösen ohnehin an aktivePerson scheitert). */
  if (!geltendePerson(m, person, betriebstag())) return { ok: false, grund: "person" };

  /* OPT-1-F: Die Kontobindung wird ebenso wenig blind gesetzt. Das Konto muss im Raum aktive Leitung genau dieser
     Person in genau diesem Betrieb sein. */
  if (typeof accountId === "string") {
    let m;
    try { m = await mitgliedschaftLesen(store, accountId, raum); } catch { return { ok: false, grund: "konto" }; }
    if (!m || m.status !== "aktiv" || m.rolle !== rolle || String(m.person || "") !== person
      || m.mandantId !== mandantId) return { ok: false, grund: "konto" };
    /* OPT-4: Ab jetzt ist der zweite Faktor für dieses Konto Pflicht, wo es Rechte von Leitung, Planung oder Kunde
       trägt — auch ohne den Schalter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT, wie für einen Zugang aus der Ersteinrichtung
       (pflichtErzwungen). Sonst arbeitete die Leitung bis zur Einrichtung mit dem Passwort allein. Gesetzt VOR dem
       Code: Scheitert es, entsteht kein Code (fail-closed). */
    let pf;
    try { pf = await accountAendern(store, accountId, { faktorPflicht: true }); } catch { pf = null; }
    if (!pf || !pf.ok) return { ok: false, grund: "konto" };
  }

  /* Kollision praktisch ausgeschlossen, trotzdem streng geprüft: Ein Lesefehler ist kein „frei". */
  let code = null;
  let schluessel = null;
  for (let i = 0; i < 5 && !code; i += 1) {
    const c = codeErzeugen();
    const s = neuHash(c);
    if (!s) return { ok: false, grund: "pfeffer" };
    if (!(await kontoLesenStreng(store, s))) { code = c; schluessel = s; }
  }
  if (!code || !schluessel) return { ok: false, grund: "kein freier code" };
  const wert = pruefwert(code, raum);
  if (!wert) return { ok: false, grund: "pfeffer" };

  const start = new Date(jetzt());
  const bis = new Date(start.getTime() + ERSTEINRICHTUNG_STUNDEN * 3600000).toISOString();
  await kontoSchreiben(store, schluessel, {
    name: String(name || raum), bestand: raum, rolle, person, betrieb, mandantId,
    ...(typeof accountId === "string" ? { accountId } : {}),
    demo: false, gruppe: null, hinweis: null, angelegt: start.toISOString(),
    ...(laeuftAb ? { laeuftAb } : {}),
    ersteinrichtung: { bis, pruefwert: wert },
  });
  return { ok: true, code, bis, kennung: schluessel.slice(-8) };
}

/**
 * E-16: Alle noch OFFENEN Ersteinrichtungscodes eines Kontos in einem Raum widerrufen — bevor ein neuer ausgestellt
 * wird (Gerätewechsel vor der Einrichtung, verlorener Code). Es gilt immer höchstens einer. Verbraucht in der Ablage
 * (sofort wirksam), dann ins Widerrufbuch; ein Lesefehler wirft (der Aufrufer stellt dann nichts aus, fail-closed).
 * @param {any} store
 * @param {{accountId: string, raum: string}} o
 * @returns {Promise<{widerrufen: number}>}
 */
export async function ersteinrichtungscodesDesKontosWiderrufen(store, { accountId, raum }) {
  if (typeof accountId !== "string" || !accountId || typeof raum !== "string" || !raum) return { widerrufen: 0 };
  const { blobs } = await store.list({ prefix: "konto:" });
  const treffer = [];
  for (const b of blobs) {
    const s = String(b.key).slice("konto:".length);
    const e = await kontoLesenStreng(store, s);
    if (e && ersteinrichtungOffen(e) && e.accountId === accountId && e.bestand === raum) treffer.push([s, e]);
  }
  for (const [s] of treffer) {
    await inReihe(s, async () => {
      const frisch = await kontoLesenStreng(store, s);
      if (!frisch || !ersteinrichtungOffen(frisch)) return;
      await verbrauchtSchreiben(store, [s], [[s, frisch]], "ersetzt");
    });
  }
  if (treffer.length) {
    try { await widerrufen(store, treffer.map(([s]) => s), "ersteinrichtung-ersetzt"); }
    catch { /* Nachtrag offen: in der Ablage verbraucht, der nächste Widerruf oder Serverstart sammelt ihn ein. */ }
  }
  return { widerrufen: treffer.length };
}
