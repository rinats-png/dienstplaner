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
function personenEinschraenkungenGleich(alterStand, neuerStand) {
  if (alterStand === neuerStand) return true;
  const ma = alterStand && Array.isArray(alterStand.mandanten) ? alterStand.mandanten : null;
  const mn = neuerStand && Array.isArray(neuerStand.mandanten) ? neuerStand.mandanten : null;
  if (!ma || !mn || ma.length !== mn.length) return false;
  for (let i = 0; i < ma.length; i++) {
    const a = ma[i], n = mn[i];
    if (a === n) continue;
    const pa = a && Array.isArray(a.personen) ? a.personen : null;
    const pn = n && Array.isArray(n.personen) ? n.personen : null;
    if (!pa && !pn) continue;
    if (!pa || !pn || !a || !n || a.id !== n.id || pa.length !== pn.length) return false;
    for (let j = 0; j < pa.length; j++) {
      const x = pa[j], y = pn[j];
      if (x === y) continue;
      const hx = hatKennung(x), hy = hatKennung(y);
      if (!hx && !hy) continue;
      if (!hx || !hy || String(x.id) !== String(y.id)) return false;
      if (!!x.anonym !== !!y.anonym || x.status !== y.status || x.austritt !== y.austritt || !!x.zugangRuht !== !!y.zugangRuht) return false;
    }
  }
  return true;
}

export async function einschraenkungenFesthalten(store, raum, alterStand, neuerStand) {
  try {
    if (!alterStand || personenEinschraenkungenGleich(alterStand, neuerStand)) return;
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

/* ==========================================================================
   RÜCKSPRUNG DES WIDERRUFSTANDS (P0, Betreiberentscheidung 3 vom 15.12.2026; Review-Auflagen B1–B5, H3)
   Ein Widerrufbuch wächst nur. Trägt es weniger, als schon gesehen wurde, liegt ein älterer Stand vor, und Widerrufe
   dazwischen fehlen. Dann gilt kein Zugang mit möglicherweise widerrufenen Daten: das ganze Tor zu
   (widerrufstand-tor.mjs; Betreiber ausgenommen, nichts wird widerrufen oder entfernt, bestehende Sitzungen 503).
   Global, weil die Bücher allen Mandanten gemeinsam sind: Ist ihr Stand zweifelhaft, ist er es für jeden.

   HÖCHSTSTAND an zwei Orten: in der Ablage (`widerrufbuch:hoechststand`) und gespiegelt im Zustandsverzeichnis
   (`widerrufstand-hoechststand.json`), je Buch Anzahl und Buchlinie (eigene Kennung `id`). Geschrieben vom Server nach
   jedem Schreiben eines Buchs und im Takt — nie verkleinert, nie auf eine andere Linie umgestellt. Eine neue Linie
   beginnt allein das Werkzeug (`…-neu`, „ohne Widerrufstand“) und vermerkt sie dabei selbst.

   Befunde (Quelle):
     laufend               im Prozess gesehenes Buch kürzer (Codes bei jedem Lesen, alle Bücher im Takt) — mit Referenz
     hoechststand          Buch kürzer als der Höchststand derselben Linie
     linie                 Buch einer anderen Linie als vermerkt, oder Ablage und Spiegel nennen verschiedene Linien
     hoechststand-unlesbar Höchststand (Ablage oder Spiegel) nicht lesbar
     hoechststand-fehlt    Spiegel fehlt, die Ablage trägt einen (fehlt nur die Ablage-Hälfte oder beide: ALARM-Hinweis,
                           Prüfung gegen die vorhandene Hälfte — Rücksicherung ohne --zustand bzw. Erstinbetriebnahme)
     sperrvermerk          Sperrvermerk in der Ablage ohne passende Sperrdatei (gelöscht?)
     letzte-kopie          Statuskopie des Sicherungsjobs (widerrufbuchsicherung.mjs)
     wiederherstellung-marke  Werkzeug hat über eine Marke zurückgespielt (Gleichheit, nicht Aktualität)

   SPERRE an zwei Orten: `<Zustand>/widerrufstand-sperre.json` (0600; Referenzbücher unter
   `widerrufstand-sperre-referenz/<Zeit>/`) und Sperrvermerk `widerrufstand:sperre` in der Ablage. Fehlt eine Hälfte und
   ist die andere offen: gesperrt und ALARM. Aufgehoben nur durch `ablage-sicherung.mjs widerrufstand-freigeben`.

   GRENZE DER NACHWEISKRAFT: Höchststand und Sperrvermerke sind nicht gesiegelt. Die lokale Erkennung ergänzt die Kopie
   außer Haus und ersetzt sie nicht; der Zugriff auf data/ und zustand/ ist auf den Betreiber zu beschränken.
   ========================================================================== */
export const SPERRE_DATEI = "widerrufstand-sperre.json";
export const SPERRE_REFERENZ = "widerrufstand-sperre-referenz";
export const SPERRVERMERK = "widerrufstand:sperre";
export const HOECHST_SPIEGEL = "widerrufstand-hoechststand.json";
const SPERRE_FASSUNG = 1;
/** Takt der laufenden Prüfung (ms). Fest, nicht einstellbar (Review B6: 10 s statt 30 s). */
export const RUECKSPRUNG_TAKT_MS = 10000;
/** Wartezeit vor dem zweiten, frischen Lesen, bevor ein Befund „Höchststand“ oder „Linie“ sperrt (gleichzeitiges Schreiben). */
export const RUECKSPRUNG_NACHLESEN_MS = 300;
/** Bücher, deren Höchststand verglichen wird (die Zugangsbücher; das Löschbuch hat seine eigene Kette). */
export const HOECHST_ARTEN = Object.freeze(["codes", "konten"]);

const istMap = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const stempel = (d = new Date()) => d.toISOString().replace(/[:.]/g, "-");

async function zustandsOrt() {
  const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
  return zustandsVerzeichnis();
}

async function buchLeser() {
  const [{ buchLesen }, { loeschbuchLesen }] = await Promise.all([import("./widerrufbuch.mjs"), import("./loeschbuch.mjs")]);
  return { codes: (v) => buchLesen(v), konten: (v) => kontobuchLesen(v), loeschungen: (v) => loeschbuchLesen(v) };
}

async function atomarSchreiben(datei, inhalt) {
  const { mkdir, open, rename, rm } = await import("node:fs/promises");
  const pfad = await import("node:path");
  const verz = pfad.dirname(datei);
  await mkdir(verz, { recursive: true, mode: 0o700 });
  const tmp = `${datei}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
  const fh = await open(tmp, "wx", 0o600);
  try { await fh.writeFile(inhalt); await fh.sync(); } finally { await fh.close(); }
  try { await rename(tmp, datei); } catch (e) { await rm(tmp, { force: true }); throw e; }
  try { const dh = await open(verz, "r"); try { await dh.sync(); } finally { await dh.close(); } } catch { /* Windows */ }
}

/** Eine JSON-Datei lesen: {lage: "fehlt"|"unlesbar"|"da", wert}. */
async function jsonDatei(datei) {
  const { readFile } = await import("node:fs/promises");
  let roh;
  try { roh = await readFile(datei, "utf8"); }
  catch (e) { return /** @type {any} */ (e).code === "ENOENT" ? { lage: "fehlt", wert: null } : { lage: "unlesbar", wert: null }; }
  try { const o = JSON.parse(roh); return istMap(o) ? { lage: "da", wert: o } : { lage: "unlesbar", wert: null }; }
  catch { return { lage: "unlesbar", wert: null }; }
}

/* ---------- Sperre ---------- */

/**
 * Die festgehaltene Sperre lesen. null: keine Datei. Unlesbar oder beschädigt: `{offen: true, beschaedigt: true}`.
 * @param {string} verz Zustandsverzeichnis
 * @returns {Promise<null|{offen: boolean, beschaedigt?: boolean, inhalt?: any}>}
 */
export async function sperreLesen(verz) {
  const pfad = await import("node:path");
  const d = await jsonDatei(pfad.join(verz, SPERRE_DATEI));
  if (d.lage === "fehlt") return null;
  const o = d.wert;
  if (!o || o.fassung !== SPERRE_FASSUNG || o.art !== "widerrufstand-sperre" || !Array.isArray(o.erkennungen))
    return { offen: true, beschaedigt: true };
  return { offen: !istMap(o.freigabe), inhalt: o };
}

/** Sperrvermerk der Ablage: {da: false} | {da: true, id} (unlesbar zählt als da, ohne id). @param {any} store */
export async function sperrvermerkLesen(store) {
  try {
    const v = await store.get(SPERRVERMERK, { type: "json" });
    if (v === null || v === undefined) return { da: false };
    return { da: true, id: istMap(v) && typeof v.id === "string" ? v.id : null };
  } catch { return { da: true, id: null }; }
}

/**
 * Eine Erkennung festhalten (Sperre öffnen oder ergänzen), Referenzbücher ablegen, Sperrvermerk in der Ablage setzen.
 * Wirft bei Schreibfehler der Datei (der Aufrufer meldet; das Tor im Speicher bleibt zu).
 * @param {string} verz @param {{quelle: string, buecher?: string[], fehlend?: number}} befund
 * @param {Record<string, any>|null} [referenz] Art → gesiegeltes Buch  @param {any} [store] Ablage für den Sperrvermerk
 */
export async function sperreFesthalten(verz, befund, referenz = null, store = null) {
  const pfad = await import("node:path");
  const { BUECHER } = await import("./widerrufbuchsicherung.mjs");
  const jetzt = new Date();
  let ordner = null;
  if (referenz && Object.values(referenz).some(Boolean)) {
    ordner = `${SPERRE_REFERENZ}/${stempel(jetzt)}`;
    for (const [art, b] of Object.entries(referenz))
      if (b && BUECHER[art]) await atomarSchreiben(pfad.join(verz, ordner, BUECHER[art]), JSON.stringify(b));
  }
  const alt = await sperreLesen(verz);
  const basis = alt && alt.offen && !alt.beschaedigt ? alt.inhalt
    : { fassung: SPERRE_FASSUNG, art: "widerrufstand-sperre", id: randomBytes(16).toString("hex"), seit: jetzt.toISOString(), erkennungen: [] };
  if (typeof basis.id !== "string") basis.id = randomBytes(16).toString("hex");
  if (alt && alt.beschaedigt) basis.vorherBeschaedigt = true;
  basis.erkennungen.push({ zeit: jetzt.toISOString(), quelle: String(befund.quelle).slice(0, 40),
    buecher: (befund.buecher || []).map(String), fehlend: Number(befund.fehlend) || 0, ...(ordner ? { referenz: ordner } : {}) });
  delete basis.freigabe;
  await atomarSchreiben(pfad.join(verz, SPERRE_DATEI), JSON.stringify(basis, null, 1));
  if (store) await store.setJSON(SPERRVERMERK, { id: basis.id, seit: basis.seit });
  return basis;
}

/**
 * Freigabe vermerken (nur das Werkzeug, nach der Prüfung): zuerst Sperrvermerk der Ablage weg, dann die Datei (bleibt als
 * Nachweis) freigegeben.
 * @param {string} verz @param {{aktenzeichen: string, marke: string, kopien: number, zeit?: string}} f @param {any} store
 */
export async function sperreFreigeben(verz, f, store) {
  const pfad = await import("node:path");
  const s = await sperreLesen(verz);
  let neu;
  if (s && !s.beschaedigt) neu = { ...s.inhalt };
  else neu = { fassung: SPERRE_FASSUNG, art: "widerrufstand-sperre", id: randomBytes(16).toString("hex"), seit: new Date().toISOString(),
    erkennungen: [], ...(s ? { vorherBeschaedigt: true } : { ohneDatei: true }) };
  neu.freigabe = { zeit: f.zeit || new Date().toISOString(), aktenzeichen: f.aktenzeichen, marke: f.marke, kopien: f.kopien };
  /* Reihenfolge (Review R1): erst der Vermerk, dann die Datei. Bricht es dazwischen ab, ist die Datei noch offen: Der Start
     sperrt und setzt den Vermerk neu; die Freigabe ist wiederholbar. */
  await store.delete(SPERRVERMERK);
  await atomarSchreiben(pfad.join(verz, SPERRE_DATEI), JSON.stringify(neu, null, 1));
  return neu;
}

/* ---------- Höchststand ---------- */

/** Höchststand der Ablage lesen: {lage, wert}. @param {any} store */
export async function hoechstAblageLesen(store) {
  const { HOECHSTSTAND } = await import("./widerrufbuchsicherung.mjs");
  try {
    const h = await store.get(HOECHSTSTAND, { type: "json" });
    if (h === null || h === undefined) return { lage: "fehlt", wert: null };
    return istMap(h) ? { lage: "da", wert: h } : { lage: "unlesbar", wert: null };
  } catch { return { lage: "unlesbar", wert: null }; }
}
/** Spiegel im Zustandsverzeichnis lesen. @param {string} verz */
export async function hoechstSpiegelLesen(verz) {
  const pfad = await import("node:path");
  return jsonDatei(pfad.join(verz, HOECHST_SPIEGEL));
}

/**
 * Beide Hälften zu einem Vergleichswert: je Buch die größte Zahl derselben Linie. Nennen beide verschiedene Linien:
 * `konflikt`. Ältere Vermerke ohne Linie zählen nur mit ihrer Zahl.
 * @param {any[]} haelften @returns {{wert: Record<string, any>, konflikt: string[]}}
 */
export function hoechstVereinen(haelften) {
  /** @type {Record<string, any>} */ const wert = { buch: {} };
  /** @type {string[]} */ const konflikt = [];
  for (const art of HOECHST_ARTEN) {
    let linie = null, zahl = null;
    for (const h of haelften) {
      if (!istMap(h)) continue;
      const l = istMap(h.buch) && typeof h.buch[art] === "string" ? h.buch[art] : null;
      if (l && linie && l !== linie) { if (!konflikt.includes(art)) konflikt.push(art); continue; }
      if (l) linie = l;
      if (Number.isInteger(h[art])) zahl = Math.max(zahl ?? 0, h[art]);
    }
    if (linie) wert.buch[art] = linie;
    if (zahl !== null) wert[art] = zahl;
  }
  return { wert, konflikt };
}

/**
 * Bücher gegen den Vergleichswert: Linie abweichend oder weniger Einträge?
 * @param {any} wert @param {Record<string, any>} buecher @param {(b: any, art: any) => number} eintragZahl
 * @param {Record<string, string>} BUECHER
 * @returns {{linie: string[], fehlend: number, buecher: string[]}}
 */
export function hoechstPruefen(wert, buecher, eintragZahl, BUECHER) {
  /** @type {string[]} */ const linie = [];
  /** @type {string[]} */ const welche = [];
  let fehlend = 0;
  for (const art of HOECHST_ARTEN) {
    const b = buecher[art];
    if (!b || !istMap(wert)) continue;
    const l = istMap(wert.buch) ? wert.buch[art] : undefined;
    if (typeof l === "string" && l !== b.id) { linie.push(BUECHER[art]); continue; }
    if (Number.isInteger(wert[art]) && wert[art] > eintragZahl(b, art)) { fehlend += wert[art] - eintragZahl(b, art); welche.push(BUECHER[art]); }
  }
  return { linie, fehlend, buecher: welche };
}

/**
 * Neuer Vergleichswert nach dem Stand der Bücher: je Buch derselben Linie das Maximum. Andere Linie: unverändert (das
 * ist ein Befund, kein Neubeginn) — außer für `neueLinie` (nur das Werkzeug).
 * @param {any} wert @param {Record<string, any>} buecher @param {(b: any, art: any) => number} eintragZahl
 * @param {string[]} [neueLinie]
 */
export function hoechstNachziehen(wert, buecher, eintragZahl, neueLinie = []) {
  const neu = istMap(wert) ? { ...wert, buch: istMap(wert.buch) ? { ...wert.buch } : {} } : { buch: {} };
  for (const art of HOECHST_ARTEN) {
    const b = buecher[art];
    if (!b || typeof b.id !== "string") continue;
    const z = eintragZahl(b, art);
    if (neueLinie.includes(art)) { neu.buch[art] = b.id; neu[art] = z; continue; }
    const l = neu.buch[art];
    if (typeof l === "string" && l !== b.id) continue;
    neu.buch[art] = b.id;
    neu[art] = Math.max(Number.isInteger(neu[art]) ? neu[art] : 0, z);
  }
  return neu;
}
const jsonGleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Beide Hälften schreiben (Ablage und Spiegel), nur wenn sich etwas ändert.
 * @param {any} store @param {string} verz @param {any} neu @param {{ablage: any, spiegel: any}} alt
 */
export async function hoechstSchreiben(store, verz, neu, alt) {
  const pfad = await import("node:path");
  const { HOECHSTSTAND } = await import("./widerrufbuchsicherung.mjs");
  if (!jsonGleich(neu, alt.spiegel)) await atomarSchreiben(pfad.join(verz, HOECHST_SPIEGEL), JSON.stringify(neu));
  const ablage = istMap(alt.ablage) ? { ...alt.ablage, ...neu } : neu;   // andere Felder (z. B. loeschungen) bleiben
  if (!jsonGleich(ablage, alt.ablage)) await store.setJSON(HOECHSTSTAND, ablage);
}

/** Höchstens so lange gilt ein unverändertes Buch als gelesen (dann wieder voll mit Siegelprüfung). */
export const GEMERKT_HOECHSTENS_MS = 60000;
/** @type {Map<string, {ino: number, size: number, mtimeMs: number, ctimeMs: number, zeit: number, buch: any}>} */
const gemerkt = new Map();
/**
 * Ein Buch lesen — unverändert (gleiche inode, Größe, Änderungs- und Statuszeit) und vor weniger als 60 s voll gelesen:
 * das gemerkte Ergebnis (Review R4: der Takt soll große Bücher nicht alle 10 s mit Siegelprüfung lesen). Jede Änderung,
 * ein Ersetzen (andere inode) und jeder Fehler lesen voll; nur erfolgreich gelesene Bücher werden gemerkt.
 * @param {string} verz @param {string} art @param {(v: string) => Promise<any>} lies @param {number} [jetzt]
 */
export async function buchGemerkt(verz, art, lies, jetzt = Date.now()) {
  const pfad = await import("node:path");
  const { stat } = await import("node:fs/promises");
  const { BUECHER } = await import("./widerrufbuchsicherung.mjs");
  const datei = pfad.join(verz, BUECHER[/** @type {"codes"} */ (art)]);
  let st = null;
  try { st = await stat(datei); } catch { st = null; }
  const m = gemerkt.get(datei);
  if (st && m && m.ino === st.ino && m.size === st.size && m.mtimeMs === st.mtimeMs && m.ctimeMs === st.ctimeMs
    && jetzt - m.zeit >= 0 && jetzt - m.zeit < GEMERKT_HOECHSTENS_MS) return m.buch;
  gemerkt.delete(datei);
  const buch = await lies(verz);
  if (st && buch) gemerkt.set(datei, { ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, zeit: jetzt, buch });
  return buch;
}

/** Die Bücher eines Zustandsverzeichnisses, ohne zu werfen (nicht lesbar: null — das melden die Bücher selbst). */
async function buecherOhneFehler(verz, { merken = false } = {}) {
  const leser = await buchLeser();
  /** @type {Record<string, any>} */ const aus = {};
  for (const [art, lies] of Object.entries(leser)) {
    try { aus[art] = merken ? await buchGemerkt(verz, art, lies) : await lies(verz); } catch { aus[art] = null; }
  }
  return aus;
}

/**
 * Nur Bücher, die zur Ablage gehören (Anker in `ids`), werden mit dem Höchststand verglichen. Ein fremdes Buch weist seine
 * eigene Ankerprüfung ab (503, ohne bleibende Sperre); eine zurückgelegte ältere Linie trägt den Anker weiter und wird
 * hier als Befund erkannt (Review B3).
 * @param {any} store @param {Record<string, any>} buecher
 */
async function zurAblage(store, buecher) {
  const [{ ANKER_SCHLUESSEL }, { KONTOBUCH_ANKER }] = await Promise.all([import("./widerrufbuch.mjs"), import("./kontowiderrufbuch.mjs")]);
  /** @type {Record<string, string>} */ const anker = { codes: ANKER_SCHLUESSEL, konten: KONTOBUCH_ANKER };
  /** @type {Record<string, any>} */ const aus = { ...buecher };
  for (const art of HOECHST_ARTEN) {
    const b = buecher[art];
    if (!b) continue;
    let a = null;
    try { a = await store.get(anker[art], { type: "json" }); } catch { a = null; }
    if (istMap(a) && typeof a.id === "string" && !(Array.isArray(b.ids) && b.ids.includes(a.id))) aus[art] = null;
  }
  return aus;
}

/* ---------- Server ---------- */

/** @type {{verz: string, buecher: Record<string, any>}|null} */
let zuletzt = null;
let ueberwachung = /** @type {any} */ (null);
let festhaltenAngemeldet = false;
/** @type {any} */ let ablage = null;
/** Hinweis „Erstinbetriebnahme“ nur einmal je Prozess. */
let erstHinweis = false;

/** Fehlt in `aktuell` etwas aus `vorher`? */
async function fehlendJeBuch(aktuell, vorher) {
  const { fehlendeEintraege, BUECHER } = await import("./widerrufbuchsicherung.mjs");
  const { buchFehlend } = await import("./widerrufbuch.mjs");
  let fehlend = 0;
  /** @type {string[]} */ const welche = [];
  for (const art of Object.keys(BUECHER)) {
    const v = vorher[art];
    if (!v) continue;
    const a = aktuell[art];
    /* Fehlt das Buch oder ist es nicht lesbar, sperrt es selbst (503); das ist kein Rücksprung. */
    if (!a) continue;
    let f;
    if (art === "codes") f = buchFehlend(a, v);
    else if (typeof v.id === "string" && typeof a.id === "string" && v.id !== a.id) f = 1;
    else f = fehlendeEintraege(a, v, /** @type {any} */ (art));
    if (f > 0) { fehlend += f; welche.push(BUECHER[art]); }
  }
  return { fehlend, buecher: welche };
}

/** Festhalten anmelden (einmal je Prozess): Sperrdatei + Sperrvermerk, Referenz nur bei laufender Erkennung, Protokoll. */
async function festhaltenAnmelden() {
  if (festhaltenAngemeldet) return;
  festhaltenAngemeldet = true;
  const { widerrufstandBeiRuecksprungFesthalten } = await import("./widerrufstand-tor.mjs");
  widerrufstandBeiRuecksprungFesthalten(async (r) => {
    if (r.quelle === "festgehalten") return;
    try {
      const verz = await zustandsOrt();
      /* Das zuletzt Gesehene ist nur bei einer Erkennung im laufenden Betrieb eine Referenz; beim Start sind es die
         Bücher, deren Stand gerade zweifelhaft ist. */
      const laufend = r.quelle === "laufend" && zuletzt && zuletzt.verz === verz;
      const referenz = { ...(laufend ? zuletzt.buecher : {}), ...(r.referenz || {}) };
      await sperreFesthalten(verz, r, referenz, ablage);
    } catch (e) {
      console.error(`FEHLER Widerrufstand: Sperre nach Rücksprung nicht vollständig festgehalten (${/** @type {Error} */ (e).message || e}) — `
        + "sie gilt bis zum Neustart; danach nur, wenn der Rücksprung erneut erkannt wird.");
    }
    await protokoll("widerrufstand", "system", "fehler",
      `Rücksprung des Widerrufstands (${r.quelle}): ${r.fehlend} Einträge fehlen in ${r.buecher.join(", ") || "-"}; Zugänge gesperrt`,
      { weg: "widerrufstand-ruecksprung" }).catch(() => {});
  });
}

/**
 * Der Befund der Startprüfung, ohne etwas zu schreiben oder zu sperren (auch für Werkzeuge bei gestopptem Server):
 * Sperre (Datei, Vermerk), Höchststand (Ablage, Spiegel) gegen die Bücher, Buchlinie.
 * @param {any} store @param {string} verz @param {Record<string, any>} buecher
 * @param {{s?: any, v?: any}} [schon] bereits gelesene Sperre und Vermerk
 * @returns {Promise<{befund: null|{quelle: string, buecher: string[], fehlend: number}, ha: any, hz: any}>}
 */
export async function ruecksprungBefund(store, verz, buecher, schon = {}) {
  const { eintragZahl, BUECHER } = await import("./widerrufbuchsicherung.mjs");
  const s = schon.s !== undefined ? schon.s : await sperreLesen(verz);
  const v = schon.v !== undefined ? schon.v : await sperrvermerkLesen(store);
  const ha0 = { lage: "fehlt", wert: null };
  const mit = (/** @type {any} */ b, ha = ha0, hz = ha0) => ({ befund: { buecher: [], fehlend: 0, ...b }, ha, hz });
  if (s && s.offen) return mit({ quelle: s.beschaedigt ? "sperre-unlesbar" : "festgehalten" });
  /* Review R1: Ein vorhandener Vermerk sperrt IMMER — auch wenn die Datei „freigegeben“ sagt. */
  if (v.da) return mit({ quelle: "sperrvermerk" });
  const ha = await hoechstAblageLesen(store), hz = await hoechstSpiegelLesen(verz);
  if (ha.lage === "unlesbar" || hz.lage === "unlesbar") return mit({ quelle: "hoechststand-unlesbar" }, ha, hz);
  const neuesFormat = (/** @type {any} */ h) => istMap(h) && istMap(h.buch) && Object.keys(h.buch).length > 0;
  /* Spiegel weg, Ablage trägt ihn: Der Zustand (mit den Büchern) wurde angefasst — sperren. Ablage-Hälfte weg, Spiegel da:
     auch nach einer Rücksicherung der Ablage ohne --zustand; die Bücher liegen beim Spiegel und werden gegen ihn
     geprüft — Hinweis, keine Sperre. */
  if (hz.lage === "fehlt" && neuesFormat(ha.wert)) return mit({ quelle: "hoechststand-fehlt" }, ha, hz);
  const { wert, konflikt } = hoechstVereinen([ha.wert, hz.wert]);
  if (konflikt.length) return mit({ quelle: "linie", buecher: konflikt.map((a) => BUECHER[a]) }, ha, hz);
  const p = hoechstPruefen(wert, await zurAblage(store, buecher), eintragZahl, BUECHER);
  if (p.linie.length) return mit({ quelle: "linie", buecher: p.linie }, ha, hz);
  if (p.fehlend > 0) return mit({ quelle: "hoechststand", buecher: p.buecher, fehlend: p.fehlend }, ha, hz);
  return { befund: null, ha, hz };
}

/** Lesend für Werkzeuge: Befund der Startprüfung für das Zustandsverzeichnis `verz` (null: keiner). @param {any} store @param {string} verz */
export async function widerrufstandLesendPruefen(store, verz) {
  return (await ruecksprungBefund(store, verz, await buecherOhneFehler(verz))).befund;
}

/**
 * Serverstart, VOR dem Start der Bücher (die sammeln aus der Ablage nach und verdeckten den Befund): Sperre (Datei und
 * Vermerk), Höchststand (Ablage und Spiegel) gegen die Bücher, Ausgangsstand für die laufende Prüfung.
 * @param {any} store
 * @returns {Promise<{gesperrt: boolean, quelle?: string, fehlend?: number, buecher?: string[], hinweis?: string, hinweisArt?: string}>}
 */
export async function widerrufstandRuecksprungBeimStart(store) {
  const { widerrufstandRuecksprungSperren } = await import("./widerrufstand-tor.mjs");
  const { eintragZahl } = await import("./widerrufbuchsicherung.mjs");
  ablage = store;
  await festhaltenAnmelden();
  const verz = await zustandsOrt();
  const buecher = await buecherOhneFehler(verz);
  zuletzt = { verz, buecher };
  const sperren = (/** @type {any} */ b) => { widerrufstandRuecksprungSperren(b); return { gesperrt: true, ...b }; };

  const s = await sperreLesen(verz);
  const v = await sperrvermerkLesen(store);
  if (s && s.offen && !v.da && !s.beschaedigt)
    /* Schon festgehalten: fehlt der Vermerk, nachtragen (eine unlesbare Datei wird beim Festhalten lesbar neu geschrieben). */
    await store.setJSON(SPERRVERMERK, { id: s.inhalt.id, seit: s.inhalt.seit }).catch(() => {});
  const r = await ruecksprungBefund(store, verz, buecher, { s, v });
  if (r.befund) return sperren(r.befund);
  const { ha, hz } = r;
  if (ha.lage === "fehlt" && hz.lage === "da")
    return { gesperrt: false, hinweisArt: "ablage-haelfte-fehlt", hinweis: "Höchststand fehlt in der Ablage — geprüft gegen den "
      + "Spiegel im Zustand, ohne Befund; er wird neu angelegt." };
  if (ha.lage === "fehlt" && hz.lage === "fehlt" && HOECHST_ARTEN.some((a) => buecher[a] && eintragZahl(buecher[a], /** @type {any} */ (a)) > 0) && !erstHinweis) {
    erstHinweis = true;
    return { gesperrt: false, hinweisArt: "beide-fehlen", hinweis: "Höchststand fehlt in Ablage und Zustand (Erstinbetriebnahme dieser Prüfung oder beide gelöscht) — "
      + "er wird jetzt angelegt; ein Rücksprung vor diesem Start ist nicht ausgeschlossen." };
  }
  return { gesperrt: false };
}

/**
 * Ein Durchgang der laufenden Prüfung: Bücher gegen das zuletzt Gesehene, die Statuskopie des Jobs (wenn eingerichtet)
 * und den Höchststand; ohne Befund den Höchststand an beiden Orten nachziehen.
 * @param {any} store
 */
export async function widerrufstandRuecksprungPruefen(store) {
  const { widerrufstandRuecksprungSperren, widerrufstandRuecksprung } = await import("./widerrufstand-tor.mjs");
  const W = await import("./widerrufbuchsicherung.mjs");
  const verz = await zustandsOrt();
  const jetzt = await buecherOhneFehler(verz, { merken: true });
  if (zuletzt && zuletzt.verz === verz) {
    const f = await fehlendJeBuch(jetzt, zuletzt.buecher);
    if (f.fehlend > 0) {
      widerrufstandRuecksprungSperren({ quelle: "laufend", buecher: f.buecher, fehlend: f.fehlend, referenz: zuletzt.buecher });
      return;
    }
  }
  /* Nicht lesbare Bücher ersetzen den Ausgangsstand nicht (das melden die Bücher selbst, 503). */
  const naechst = { ...(zuletzt && zuletzt.verz === verz ? zuletzt.buecher : {}) };
  for (const [art, b] of Object.entries(jetzt)) if (b) naechst[art] = b;
  zuletzt = { verz, buecher: naechst };
  if ((process.env[W.STATUS_VARIABLE] || "").trim()) {
    const rs = await W.zustandRuecksprungPruefen().catch(() => null);
    if (rs && rs.fehlend > 0) { widerrufstandRuecksprungSperren({ quelle: "letzte-kopie", buecher: rs.buecher, fehlend: rs.fehlend }); return; }
  }
  if (widerrufstandRuecksprung()) return;
  /** @param {Record<string, any>} buecher */
  const auswerten = async (buecher) => {
    const ha = await hoechstAblageLesen(store), hz = await hoechstSpiegelLesen(verz);
    if (ha.lage === "unlesbar" || hz.lage === "unlesbar") return null;
    const { wert, konflikt } = hoechstVereinen([ha.wert, hz.wert]);
    const passend = await zurAblage(store, buecher);
    return { ha, hz, wert, konflikt, passend, p: hoechstPruefen(wert, passend, W.eintragZahl, W.BUECHER) };
  };
  let e = await auswerten(jetzt);
  if (e && (e.konflikt.length || e.p.linie.length || e.p.fehlend > 0)) {
    /* Gleichzeitiges Schreiben: Wurde ein Buch zwischen dem Lesen der Bücher (oben) und dem Lesen des Höchststands
       fortgeschrieben, sieht es hier kürzer aus als der Höchststand — ein falscher Rücksprung, und die Sperre bleibt
       auch nach einem Neustart. Ein echter Rücksprung bleibt bei einem frischen Lesen bestehen; deshalb vor dem Sperren
       einmal kurz warten und Bücher und Höchststand frisch (ohne Gemerktes) lesen. */
    await new Promise((fertig) => setTimeout(fertig, RUECKSPRUNG_NACHLESEN_MS));
    e = await auswerten(await buecherOhneFehler(verz));
  }
  if (!e) {
    widerrufstandRuecksprungSperren({ quelle: "hoechststand-unlesbar", buecher: [], fehlend: 0 });
    return;
  }
  const { ha, hz, wert, konflikt, passend, p } = e;
  if (konflikt.length || p.linie.length) {
    widerrufstandRuecksprungSperren({ quelle: "linie", buecher: p.linie.length ? p.linie : konflikt.map((a) => W.BUECHER[a]), fehlend: 0 });
    return;
  }
  if (p.fehlend > 0) { widerrufstandRuecksprungSperren({ quelle: "hoechststand", buecher: p.buecher, fehlend: p.fehlend }); return; }
  await hoechstSchreiben(store, verz, hoechstNachziehen(wert, passend, W.eintragZahl), { ablage: ha.wert, spiegel: hz.wert });
}

/* Delta-Review (a): Fehlschläge der laufenden Prüfung in Folge. Keine Sperre (ein einzelner I/O-Fehler sperrte sonst alle
   Anmeldungen; eine Sperre bei länger anhaltendem Fehlschlag ist Betreiberentscheidung), aber nicht stumm: ab drei in
   Folge Warnung auf /gesund und eine ALARM-Zeile; WARNUNG-Zeilen höchstens alle 5 min; erster Erfolg: wieder ok. */
export const FEHLSCHLAG_ALARM_AB = 3;
export const FEHLSCHLAG_LOG_ABSTAND_MS = 5 * 60 * 1000;
const fehlschlag = { folge: 0, letzteZeile: -Infinity, alarm: false };

/**
 * Ein Durchgang im Takt, mit Zählung der Fehlschläge.
 * @param {any} store @param {number} [jetzt]
 */
export async function widerrufstandTaktDurchgang(store, jetzt = Date.now()) {
  const { widerrufstandLaufendSetzen } = await import("./widerrufstand-tor.mjs");
  try {
    await widerrufstandRuecksprungPruefen(store);
    if (fehlschlag.alarm) console.error("Widerrufstand: laufende Rücksprungprüfung wieder möglich (nach "
      + `${fehlschlag.folge} Fehlschlägen in Folge).`);
    fehlschlag.folge = 0; fehlschlag.alarm = false; fehlschlag.letzteZeile = -Infinity;
    widerrufstandLaufendSetzen(null);
  } catch (e) {
    fehlschlag.folge++;
    const grund = /** @type {Error} */ (e).message || String(e);
    if (jetzt - fehlschlag.letzteZeile >= FEHLSCHLAG_LOG_ABSTAND_MS) {
      fehlschlag.letzteZeile = jetzt;
      console.error(`WARNUNG Widerrufstand: Rücksprungprüfung gescheitert (${grund}); ${fehlschlag.folge} in Folge.`);
    }
    if (fehlschlag.folge >= FEHLSCHLAG_ALARM_AB && !fehlschlag.alarm) {
      fehlschlag.alarm = true;
      console.error(`ALARM Widerrufstand: laufende Rücksprungprüfung seit ${fehlschlag.folge} Durchgängen nicht möglich (${grund}). `
        + "Höchststand und Buchlinie werden nicht verglichen; keine Sperre (beim Start wird voll geprüft). Ursache beheben "
        + "(Ablage/Zustand beschreibbar?) (BETRIEBSHANDBUCH.md §5.2a).");
      widerrufstandLaufendSetzen(`laufende Rücksprungprüfung nicht möglich (${fehlschlag.folge} Fehlschläge in Folge)`);
    } else if (fehlschlag.alarm) {
      widerrufstandLaufendSetzen(`laufende Rücksprungprüfung nicht möglich (${fehlschlag.folge} Fehlschläge in Folge)`);
    }
  }
}

/**
 * Laufende Prüfung starten (nach dem Start der Bücher): ein Durchgang sofort, dann im Takt und nach jedem Schreiben eines
 * Buchs (widerrufstandBuchGeschrieben, Review B5).
 * @param {any} store @param {{takt?: number}} [o] @returns {() => void} anhalten
 */
export function widerrufstandRuecksprungUeberwachen(store, { takt = RUECKSPRUNG_TAKT_MS } = {}) {
  if (ueberwachung) clearInterval(ueberwachung);
  ablage = store;
  let laeuft = false, nochmal = false;
  const lauf = async () => {
    if (laeuft) { nochmal = true; return; }
    laeuft = true;
    try {
      do { nochmal = false; await widerrufstandTaktDurchgang(store); } while (nochmal);
    } finally { laeuft = false; }
  };
  void lauf();
  ueberwachung = setInterval(lauf, takt);
  if (ueberwachung.unref) ueberwachung.unref();
  let abmelden = () => {};
  void import("./widerrufstand-tor.mjs").then((t) => { abmelden = t.widerrufstandBeiBuchGeschrieben(lauf); });
  return () => { clearInterval(ueberwachung); ueberwachung = null; abmelden(); };
}

/**
 * Review R3: Fehlt nur der Höchststand der Ablage, nach dem Start der Bücher einordnen, welche Lage es ist. Haben die
 * Bücher aus der Ablage etwas eingesammelt, kannte die Ablage Widerrufe, die die Bücher (und ihr Spiegel) nicht trugen:
 * Der Zustand ist möglicherweise älter als die Ablage (zurückgelegt; der gelöschte Ablage-Höchststand hätte es gezeigt).
 * Sonst trugen die Bücher alles aus der Ablage: Rückweg (älteres data/) oder gelöschter Ablage-Höchststand.
 * Keine Sperre (die Ablage-Widerrufe sind eingesammelt); Warnung auf /gesund für die Laufzeit des Prozesses — außer bei
 * Erstinbetriebnahme/Upgrade (beide Hälften fehlen, nichts eingesammelt): dort nur die Logzeile.
 * @param {{hinweisArt?: string}} start @param {{eingesammelt: number}} buecher
 * @returns {Promise<string|null>} die ALARM-Zeile
 */
export async function widerrufstandHinweisEinordnen(start, { eingesammelt }) {
  if (start.hinweisArt !== "ablage-haelfte-fehlt" && start.hinweisArt !== "beide-fehlen") return null;
  const { widerrufstandHinweisSetzen } = await import("./widerrufstand-tor.mjs");
  const beide = start.hinweisArt === "beide-fehlen";
  const text = eingesammelt > 0
    ? `Höchststand fehlt in der Ablage${beide ? " und im Zustand" : ""}, und die Ablage kannte ${eingesammelt} Widerrufe, die die `
      + "Bücher nicht trugen (jetzt eingesammelt): Zustand möglicherweise älter als die Ablage. Bücher mit widerrufbuch-pruefen "
      + "gegen die jüngste Kopie außer Haus prüfen (BETRIEBSHANDBUCH.md §5.2a)."
    : beide
      ? "Höchststand fehlt in Ablage und Zustand (Erstinbetriebnahme dieser Prüfung oder beide gelöscht); er wird jetzt angelegt."
      : "Höchststand fehlt in der Ablage, die Bücher tragen alles aus der Ablage: Rückweg (älteres data/ zurückgelegt) oder "
        + "Höchststand der Ablage gelöscht; geprüft gegen den Spiegel im Zustand, er wird neu angelegt.";
  /* Erstinbetriebnahme bzw. Upgrade (beide fehlen, nichts eingesammelt): nur die Logzeile, kein Fehlalarm auf /gesund. */
  if (beide && eingesammelt === 0) return text;
  widerrufstandHinweisSetzen(text);
  await protokoll("widerrufstand", "system", "warnung", `Widerrufstand: ${text}`, { weg: "widerrufstand-hinweis" }).catch(() => {});
  return text;
}

/** Nur Prüfungen: Ausgangsstand vergessen. */
export function widerrufstandRuecksprungVergessen() {
  if (ueberwachung) clearInterval(ueberwachung);
  ueberwachung = null; zuletzt = null; festhaltenAngemeldet = false; ablage = null; erstHinweis = false; gemerkt.clear();
  fehlschlag.folge = 0; fehlschlag.alarm = false; fehlschlag.letzteZeile = -Infinity;
  void import("./widerrufstand-tor.mjs").then((t) => t.widerrufstandLaufendSetzen(null));
}
