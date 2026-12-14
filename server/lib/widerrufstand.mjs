/* ==========================================================================
   WIDERRUFSTAND (Stabilisierung S1): Ruhe und Ende eines Zugangs je Person stehen zusätzlich AUSSERHALB der Ablage, im
   Konto-Widerrufbuch (kontowiderrufbuch.mjs). Damit entscheidet eine ältere Sicherung nicht über einen neueren Stand,
   auch nicht auf einem neuen Server.

   Zwei Abschnitte, beide nur fortgeschrieben (Vereinigen, Rücksprungprüfung und ältere Fassungen behandeln sie wie jeden
   Abschnitt des Buchs; keine neue Datei, kein neues Siegel):
     personsperre  { <Zufall>: { am, grund, wer, art: "ruht"|"austritt", ab } }   eine Einschränkung
     personfrei    { <dieselbe Kennung>: { am, grund } }                          hebt genau diese Einschränkung auf
   `wer` ist die Kennung der Person (HMAC über Raum, Betrieb, Person). Gesperrt ist, wer eine nicht aufgehobene Zeile hat.
   Zusammenführen zweier Stände kann eine Aufhebung nur ergänzen, die wirklich geschrieben wurde.

   Aus dem Buch wird die Ablage nur eingeschränkt, nie gelockert.
   ========================================================================== */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { kontobuchFortschreiben, kontobuchGeprueft, kontobuchLesen, personKennung } from "./kontowiderrufbuch.mjs";
import { einschraenkungen } from "./rueckkehr.mjs";
import { geltendePerson } from "./personengueltig.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { protokoll } from "./schutz.mjs";
import { widerrufstandZuFuer } from "./widerrufstand-tor.mjs";

export const PERSONSPERRE = "personsperre";
export const PERSONFREI = "personfrei";

const marke = (e) => `${e.art}|${e.ab}`;
const hatKennung = (p) => !!p && p.id !== undefined && p.id !== null && p.id !== "";

/** Die nicht aufgehobenen Einschränkungen je Person. @returns {Map<string, {key: string, art: string, ab: string}[]>} */
export function offeneEinschraenkungen(buch) {
  const frei = (buch && buch[PERSONFREI]) || {};
  const aus = new Map();
  for (const [key, v] of Object.entries((buch && buch[PERSONSPERRE]) || {})) {
    if (Object.hasOwn(frei, key) || !v || typeof v.wer !== "string") continue;
    const liste = aus.get(v.wer) || [];
    liste.push({ key, art: String(v.art), ab: String(v.ab || "") });
    aus.set(v.wer, liste);
  }
  return aus;
}

const nurRuhe = new AsyncLocalStorage();
/** Schreibvorgänge in `arbeit` heben im Buch höchstens die Ruhe auf, nie einen Austritt (Entsperren). */
export const nurRuheAufheben = (arbeit) => nurRuhe.run(true, arbeit);

/** Was wäre zu schreiben? `aufheben`: auch Zeilen aufheben, die der neue Stand nicht mehr trägt ("ruht": nur die Ruhe). */
function aenderungenAmBuch(buch, liste, aufheben) {
  const offen = offeneEinschraenkungen(buch);
  const neu = [], frei = [];
  for (const { wer, soll } of liste) {
    const da = offen.get(wer) || [];
    const gewollt = new Map(soll.map((e) => [marke(e), e]));
    for (const [m, e] of gewollt) if (!da.some((x) => marke(x) === m)) neu.push({ wer, art: e.art, ab: e.ab });
    if (aufheben) for (const x of da) if (!gewollt.has(marke(x)) && (aufheben !== "ruht" || x.art === "ruht")) frei.push(x.key);
  }
  return { neu, frei };
}

/** Die Änderungen in ein gelesenes (oder noch nicht geschriebenes) Buch eintragen. @returns {number} neue Zeilen */
export function einschraenkungenInsBuch(b, liste, { aufheben = false, grund = "ablage" } = {}) {
  const { neu, frei } = aenderungenAmBuch(b, liste, aufheben);
  const am = new Date().toISOString();
  if (neu.length && !b[PERSONSPERRE]) b[PERSONSPERRE] = {};
  for (const e of neu) b[PERSONSPERRE][randomBytes(32).toString("hex")] = { am, grund, ...e };
  if (frei.length && !b[PERSONFREI]) b[PERSONFREI] = {};
  for (const k of frei) b[PERSONFREI][k] = { am, grund };
  return neu.length + frei.length;
}

async function eintragen(store, liste, wahl) {
  if (!liste.length) return 0;
  let zahl = 0;
  await kontobuchFortschreiben(store, (b) => (zahl = einschraenkungenInsBuch(b, liste, wahl)) > 0);
  return zahl;
}

/** Personen eines Kerns: Schlüssel → { mandantId, personId, soll }. Doppelte Kennungen zählen zusammen. */
function personenIm(raum, kern) {
  const aus = new Map();
  for (const m of kern && Array.isArray(kern.mandanten) ? kern.mandanten : []) {
    if (!m || !Array.isArray(m.personen)) continue;
    for (const p of m.personen) {
      if (!hatKennung(p)) continue;
      const wer = personKennung(raum, m.id, String(p.id));
      const e = aus.get(wer) || { wer, mandantId: m.id, personId: String(p.id), soll: [] };
      e.soll.push(...einschraenkungen(p));
      aus.set(wer, e);
    }
  }
  return aus;
}

const gleich = (a, b) => a.map(marke).sort().join() === b.map(marke).sort().join();

/**
 * Nach einem gelungenen Schreibvorgang (bestand.mjs): Neue Einschränkungen ins Buch, weggefallene dort aufheben. Entfernte
 * Personen (auch mit ihrem Betrieb) zählen als ausgeschieden. Wirft nie: Der Widerruf in der Ablage wirkt schon; was
 * hier scheitert, holt der nächste Serverstart aus der Ablage nach.
 */
export async function einschraenkungenFesthalten(store, raum, alterStand, neuerStand) {
  try {
    if (!alterStand) return;
    const alt = personenIm(raum, alterStand), neu = personenIm(raum, neuerStand);
    const liste = [];
    for (const [wer, x] of neu) if (!alt.has(wer) || !gleich(alt.get(wer).soll, x.soll)) liste.push(x);
    for (const [wer] of alt) if (!neu.has(wer)) liste.push({ wer, soll: [{ art: "austritt", ab: "" }] });
    if (!liste.length) return;
    /* Nur lesen, solange nichts einzutragen ist: Ein Stand ohne Einschränkung legt kein Buch an. */
    const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
    const buch = await kontobuchLesen(zustandsVerzeichnis());
    /* Ist der Stand dieses Raums nicht angewandt (widerrufstand-tor.mjs), fehlt der Ablage womöglich eine
       Einschränkung: dann nur ergänzen, nichts aufheben. */
    const aufheben = !widerrufstandZuFuer(raum) && (nurRuhe.getStore() ? "ruht" : true);
    const { neu: dazu, frei } = aenderungenAmBuch(buch, liste, aufheben);
    if (dazu.length || frei.length) await eintragen(store, liste, { aufheben, grund: "gespeichert" });
  } catch {
    await protokoll("schreiben", "system", "fehler", `${raum}: Widerrufstand der Personen nicht festgehalten`, { weg: "bestand" })
      .catch(() => {});
  }
}

async function raeume(store) {
  const { BESTAND_PRAEFIXE } = await import("./widerrufbuch.mjs");
  const aus = new Set();
  for (const praefix of BESTAND_PRAEFIXE)
    for (const b of (await store.list({ prefix: praefix })).blobs) aus.add(b.key.slice(praefix.length));
  return aus;
}

/** Jeden lesbaren Kern besuchen (alle Räume oder `nur` diese). @returns {Promise<string[]>} unlesbare Räume */
async function jeKern(store, arbeit, nur = null) {
  const { bestandKernLesenStreng } = await import("./bestand.mjs");
  const unlesbar = [];
  for (const raum of nur || await raeume(store)) {
    let g;
    try { g = await bestandKernLesenStreng(store, raum); } catch { g = null; }
    if (!g || !g.bestand) { unlesbar.push(raum); continue; }
    await arbeit(raum, g.bestand);
  }
  return unlesbar;
}

/** Die Einschränkungen, die eine Ablage trägt. */
export async function einschraenkungenLesen(store) {
  const aus = [];
  await jeKern(store, (raum, kern) => {
    for (const x of personenIm(raum, kern).values()) if (x.soll.length) aus.push({ wer: x.wer, soll: x.soll });
  });
  return aus;
}

/** Einschränkungen (aus dieser oder einer anderen Ablage) ins Buch — nur hinzufügen. */
export async function einschraenkungenNachtragen(store, liste) {
  return eintragen(store, liste, { aufheben: false, grund: "ablage" });
}

/**
 * Ein Durchgang: das Buch auf die Ablage (alle Räume oder `nur` diese) anwenden. Ein Fehler an einem Raum hält die
 * anderen nicht auf; er steht in `gescheitert`. Wirft nur, wenn der gemeinsame Bestand (Buch, Raumliste) nicht prüfbar ist.
 * `zahlen` wird fortgeschrieben.
 */
async function anwenden(store, { jetzt, zahlen, nur = null }) {
  const offen = offeneEinschraenkungen(await kontobuchGeprueft(store));
  /** @type {string[]} */ const gescheitert = [];
  /** @type {any} */ let fehler = null;
  if (!offen.size) return { unlesbar: [], gescheitert, fehler };
  const heute = betriebstag(jetzt);
  const { ruheNachtragen } = await import("./bestand.mjs");
  const raumAnwenden = async (raum, kern) => {
    const nachtragen = [], beenden = [];
    for (const x of personenIm(raum, kern).values()) {
      const zeilen = offen.get(x.wer);
      const m = kern.mandanten.find((y) => y && y.id === x.mandantId);
      const p = zeilen && geltendePerson(m, x.personId, heute);
      if (!p) continue;
      const austritte = zeilen.filter((e) => e.art === "austritt");
      const wirksam = austritte.some((e) => !e.ab || e.ab < heute);
      const kuenftig = austritte.map((e) => e.ab).filter((ab) => ab && ab >= heute).sort()[0];
      const ruhen = !p.zugangRuht && (wirksam || zeilen.some((e) => e.art === "ruht"));
      const datum = kuenftig && (!p.austritt || String(p.austritt) > kuenftig) ? kuenftig : undefined;
      const wer = { mandantId: x.mandantId, personId: x.personId };
      if (wirksam) beenden.push(wer);
      if (ruhen || datum) nachtragen.push({ ...wer, ruht: ruhen, austritt: datum });
    }
    /* Erst beenden, dann ruhen: Nach einem Abbruch dazwischen findet der nächste Durchgang die Personen noch geltend. */
    if (beenden.length) {
      const { zugaengeDerPersonenZurueckziehen } = await import("./wiedereintritt-zugaenge.mjs");
      const r = await zugaengeDerPersonenZurueckziehen(store, { raum, personen: beenden, durch: "Rückkehr der Person" });
      zahlen.beendet += r.betroffen.length;
    }
    if (nachtragen.length) await ruheNachtragen(store, raum, nachtragen);
    zahlen.ruht += nachtragen.filter((x) => x.ruht).length;
  };
  const unlesbar = await jeKern(store, async (raum, kern) => {
    try { await raumAnwenden(raum, kern); }
    catch (e) { gescheitert.push(raum); fehler = fehler || e; }
  }, nur);
  return { unlesbar, gescheitert, fehler };
}

const raumFehler = ({ gescheitert, fehler }) => new Error(
  `Abgleich in ${gescheitert.length} Raum/Räumen gescheitert (${fehler && fehler.message ? fehler.message : fehler}).`, { cause: fehler });

/**
 * Das Buch auf die Ablage anwenden (Wiederherstellung; Serverstart über widerrufstandBeimStart): Wer laut Buch ruht,
 * ruht; wer laut Buch ausgeschieden ist und in der Ablage noch gilt, verliert seine Zugänge. Ein künftiger Austritt wird
 * als Datum übernommen.
 * @returns {Promise<{ruht: number, beendet: number, unlesbar: number}>}
 */
export async function widerrufstandAnwenden(store, { jetzt = new Date() } = {}) {
  const zahlen = { ruht: 0, beendet: 0 };
  const r = await anwenden(store, { jetzt, zahlen });
  if (r.gescheitert.length) throw raumFehler(r);
  return { ...zahlen, unlesbar: r.unlesbar.length };
}

/**
 * Nur ein Raum, für Werkzeuge im eigenen Prozess (sie sehen die Raumsperre des Servers nicht): vor jeder Handlung dort
 * anwenden. Wirft, wenn der Raum nicht vollständig abgeglichen ist.
 * @returns {Promise<{ruht: number, beendet: number}>}
 */
export async function widerrufstandRaumAnwenden(store, raum, { jetzt = new Date() } = {}) {
  const zahlen = { ruht: 0, beendet: 0 };
  const r = await anwenden(store, { jetzt, zahlen, nur: [raum] });
  if (r.gescheitert.length || r.unlesbar.length) throw raumFehler(r);
  return zahlen;
}

/**
 * Serverstart: wie widerrufstandAnwenden, aber vorübergehende Fehler begrenzt wiederholen. Wiederholt werden nur die
 * Räume, die gescheitert oder nicht lesbar waren. Was danach noch offen ist, steht in `gesperrt` (der Aufrufer sperrt
 * genau diese Räume). Wirft nur, wenn der gemeinsame Bestand (Buch, Raumliste) nicht prüfbar ist.
 * @returns {Promise<{ruht: number, beendet: number, unlesbar: number, gesperrt: string[], ursache: string}>}
 */
export async function widerrufstandBeimStart(store, { jetzt = new Date(), versuche = 3, pause = 1000 } = {}) {
  const zahlen = { ruht: 0, beendet: 0 };
  /** @type {string[]|null} */ let nur = null;
  for (let n = 1; ; n++) {
    let r = null;
    try { r = await anwenden(store, { jetzt, zahlen, nur }); }
    catch (e) { if (n >= versuche) throw e; }
    if (r) {
      const offen = [...r.gescheitert, ...r.unlesbar];
      if (!offen.length || n >= versuche)
        return { ...zahlen, unlesbar: r.unlesbar.length, gesperrt: offen,
          ursache: r.gescheitert.length ? raumFehler(r).message : "" };
      nur = offen;
    }
    await new Promise((ok) => setTimeout(ok, pause * n));
  }
}

/**
 * Ohne verlässlichen Widerrufstand (nur bei stehendem Server): Kein alter Zugang gilt. Jede Person mit Zugang ruht
 * (umkehrbar: entsperren bzw. neue Einladung), offene Einladungen enden; Zugangscodes ohne Person und benannte
 * Verwalterschlüssel lassen sich nicht ruhen und werden gesperrt. Betreiberzugänge bleiben (zweiter Faktor) und werden
 * gezählt, damit der Betreiber sie prüft. Wiederholbar: Ein abgebrochener Lauf wird mit demselben Aufruf vollendet.
 * `unlesbar`: Räume, deren Personen NICHT ruhend gesetzt werden konnten.
 */
export async function alleZugaengeRuhen(store, { jetzt = new Date() } = {}) {
  const { alleKontenStreng, kontoSchreiben } = await import("./konten.mjs");
  const { gesperrtesKonto, VERWALTER_PRAEFIX } = await import("./widerrufbuch.mjs");
  const { ruheNachtragen } = await import("./bestand.mjs");
  const { einladungenDerPersonenWiderrufen, personenMitOffenerEinladung } = await import("./einladungen.mjs");
  const zahlen = { personen: 0, codes: 0, verwalter: 0, einladungen: 0, betreiber: 0, unlesbar: 0 };
  const GRUND = "ohne-widerrufstand", am = jetzt.toISOString();
  /** @type {Map<string, Set<string>>} Raum → Personenkennungen mit Zugang (Betrieb unbekannt: in jedem) */
  const mitZugang = new Map();
  const merken = (raum, personId) => {
    if (!mitZugang.has(raum)) mitZugang.set(raum, new Set());
    mitZugang.get(raum).add(String(personId));
  };
  for (const [h, k] of Object.entries(await alleKontenStreng(store, { beschaedigt: new Set() }))) {
    if (!k || k.gesperrt) continue;
    if (k.rolle === "betreiber") { zahlen.betreiber++; continue; }
    if (k.person !== undefined && k.person !== null && k.person !== "") {
      /* Am Zugang selbst, VOR dem Ruhen: `entsperren` hängt so nicht am Protokoll im Zustandsverzeichnis. */
      await kontoSchreiben(store, h, { ...k, ohneWiderrufstand: am });
      merken(k.bestand, k.person); continue;
    }
    await kontoSchreiben(store, h, gesperrtesKonto(k, GRUND, am));
    zahlen.codes++;
  }
  for (const b of (await store.list({ prefix: "mitglied:" })).blobs) {
    const m = await store.get(b.key, { type: "json" });
    if (m && m.status !== "entzogen" && m.person !== undefined && m.person !== null && m.person !== "") {
      await store.setJSON(b.key, { ...m, ohneWiderrufstand: am });
      merken(m.raum, m.person);
    }
  }
  for (const b of (await store.list({ prefix: "feedperson:" })).blobs) {
    const [, raum, , personId] = b.key.split(":");
    if (raum && personId) merken(raum, personId);
  }
  for (const b of (await store.list({ prefix: VERWALTER_PRAEFIX })).blobs) {
    const v = await store.get(b.key, { type: "json" });
    if (!v || v.gesperrt) continue;
    await store.setJSON(b.key, gesperrtesKonto(v, GRUND, am));
    zahlen.verwalter++;
  }
  zahlen.unlesbar = (await jeKern(store, async (raum, kern) => {
    const ruhen = [];
    for (const m of kern.mandanten || []) {
      const ids = (m && Array.isArray(m.personen) ? m.personen : []).filter(hatKennung).map((p) => String(p.id));
      if (!ids.length) continue;
      const eingeladen = await personenMitOffenerEinladung(store, { raum, mandantId: m.id, personen: ids });
      const mit = new Set([...(mitZugang.get(raum) || []), ...eingeladen]);
      for (const id of ids) if (mit.has(id)) ruhen.push({ mandantId: m.id, personId: id });
    }
    /* Erst ruhen, dann die Einladungen beenden: Nach einem Abbruch dazwischen findet der nächste Lauf sie noch offen. */
    if (ruhen.length) await ruheNachtragen(store, raum, ruhen);
    zahlen.personen += ruhen.length;
    for (const m of kern.mandanten || []) {
      const ids = (m && Array.isArray(m.personen) ? m.personen : []).filter(hatKennung).map((p) => String(p.id));
      if (ids.length) zahlen.einladungen += (await einladungenDerPersonenWiderrufen(store, { raum, mandantId: m.id, personen: ids })).length;
    }
  })).length;
  return zahlen;
}

/**
 * Die Marke eines Widerrufstands: über alle Einschränkungen der drei Bücher (nicht über Kennungen der Bücher und
 * vermerkte Wiederherstellungen). Derselbe Stand, auch nach Vereinigung mit älteren Kopien, ergibt dieselbe Marke.
 * @param {{codes: any, konten: any, loeschungen: any}} buecher  je das gelesene Buch oder null
 */
export function widerrufstandMarke({ codes, konten, loeschungen }) {
  const zeilen = [];
  const zahlen = { codes: 0, konten: 0, loeschungen: 0 };
  const abschnitte = (art, b, namen) => {
    for (const n of namen) for (const [k, v] of Object.entries((b && b[n]) || {})) {
      zeilen.push(`${art}/${n}/${k}${n === "mitglieder" ? `/${v.generation}` : ""}`);
      zahlen[art]++;
    }
  };
  abschnitte("codes", codes, ["eintraege", "verwalter", "betriebe", "regime"]);
  const fest = new Set(["fassung", "id", "ids", "siegel", "wiederherstellungen"]);
  abschnitte("konten", konten, Object.keys(konten || {}).filter((n) => !fest.has(n)));
  for (const e of (loeschungen && loeschungen.eintraege) || []) { zeilen.push(`loeschungen/${JSON.stringify(e)}`); zahlen.loeschungen++; }
  const wert = createHash("sha256").update(zeilen.sort().join("\n")).digest("hex").slice(0, 24);
  return { marke: wert, zahlen };
}
