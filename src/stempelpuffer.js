/* ==========================================================================
   STEMPELPUFFER — Stempeln ohne Netz (WP-07)

   Jedes Stempeln wird zuerst als Ereignis auf dem Gerät abgelegt und erst
   danach gesendet. Ein Ereignis trägt:

     id          zufällige Kennung (UUID v4, crypto) — bleibt bei jeder
                 Wiederholung dieselbe; der Server macht daraus genau einen
                 Stempel (server/lib/zeiterfassung.mjs, ereignisFinden)
     erfasstAm   Uhrzeit des Geräts beim Drücken; der Server plausibilisiert
                 sie gegen seinen Eingang (stempelEreignis)
     inhaber     wem die Warteschlange gehört (Raum, Betrieb, Person der
                 Sitzung, vom Server als Prüfsumme geliefert)
     reihe       Reihenfolge der Erfassung — gesendet wird streng in dieser
                 Reihenfolge, je Inhaber; ein Ende geht nie vor seinem Beginn

   Zustände: „wartet" (nicht quittiert — vorläufig), „bestaetigt" (der
   Server hat den Stempel gespeichert), „abgelehnt" (der Server hat
   endgültig abgesagt; bleibt sichtbar mit Grund, bis die Person ihn zur
   Kenntnis nimmt oder erneut senden lässt). Ein Ereignis verschwindet nie
   still: Gelöscht wird nur, was bestätigt und älter als einen Tag ist, oder
   was die Person ausdrücklich verwirft.

   Abgelegt wird in IndexedDB; geht das nicht (alter Browser, gesperrter
   Speicher), in localStorage; geht auch das nicht, im Arbeitsspeicher — dann
   meldet `dauerhaft()` false und die Oberfläche sagt, dass ein Neustart den
   Stempel verlieren würde.

   Rein bis auf die Speicheradapter: Senden, Uhr und Speicher werden
   übergeben, damit sich Reihenfolge, Wiederholung und Idempotenz ohne
   Browser prüfen lassen (pruefungen/stempelpuffer.test.js).
   ========================================================================== */

import { POSITION_GRUENDE } from "../server/lib/geo.mjs";

export const BESTAETIGT_HALTEN_MS = 24 * 60 * 60 * 1000;
/** Nach dieser Frist wird eine zwischengespeicherte Koordinate bei wartenden Einträgen beim Abmelden entfernt (der Stempel selbst bleibt). */
export const KOORD_PUFFER_TTL_MS = 24 * 60 * 60 * 1000;
export const SCHLUESSEL_DB = "centric-stempel-schluessel";
const SCHLUESSEL_STORE = "schluessel";
const SCHLUESSEL_ID = "puffer-v1";
const AES_VERSION = 1;
const AES_ALGO = "AES-GCM";
const UTF8_ENC = new TextEncoder();
const UTF8_DEC = new TextDecoder();
export const WARTEN_MIN_MS = 2000;
export const WARTEN_MAX_MS = 5 * 60 * 1000;
/** Streuung auf Retry-After (wie STEMPEL_429_STREUUNG in speicher.js). */
export const RETRY_STREUUNG = 0.2;
/** W136 (c′): Obergrenze des wachsenden Abstands bei Last (429, 503 SPEICHERN_BELEGT), außer Retry-After verlangt mehr. */
export const LAST_WARTEN_MAX_MS = 60 * 1000;

/** Wartet ein Stempel, weil der Server ausgelastet war — Lastbremse (429) oder Raumsperre voll (503 SPEICHERN_BELEGT)? */
export const istLast = (status, code) => status === 429 || (status === 503 && code === "SPEICHERN_BELEGT");

/** Eine kryptografisch zufällige UUID v4. Nie Math.random. */
export function neueKennung(c = globalThis.crypto) {
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  if (!c || typeof c.getRandomValues !== "function") throw new Error("Kein sicherer Zufall verfügbar.");
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Wartezeit nach dem n-ten Fehlversuch: 2 s, 4 s, 8 s … höchstens 5 min. */
export const wartezeit = (versuche) =>
  Math.min(WARTEN_MAX_MS, WARTEN_MIN_MS * 2 ** Math.max(0, Math.min(20, versuche - 1)));

/* -------------------- Verschlüsselung (AES-256-GCM) --------------------- */

const bytesZuB64 = (bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
const b64ZuBytes = (b64) => {
  const s = atob(b64);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
};

/** Prüft, ob ein gespeicherter Datensatz ein AES-GCM-Geheimtextumschlag ist. */
export const istVerschluesselt = (eintrag) => !!(eintrag && typeof eintrag === "object"
  && eintrag.v === AES_VERSION && eintrag.alg === AES_ALGO
  && typeof eintrag.id === "string" && eintrag.id.length > 0
  && typeof eintrag.iv === "string" && eintrag.iv.length > 0
  && typeof eintrag.ct === "string" && eintrag.ct.length > 0);

/** Erzeugt einen nicht-exportierbaren AES-256-GCM-Schlüssel (Web Crypto). */
export async function schluesselErzeugen(c = globalThis.crypto) {
  if (!c || !c.subtle || typeof c.subtle.generateKey !== "function")
    throw new Error("Web Crypto AES-GCM nicht verfügbar.");
  return c.subtle.generateKey({ name: AES_ALGO, length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Verschlüsselt ein Stempelereignis mit frischem 96-Bit-IV und AAD-Bindung an `id`. */
export async function eintragVerschluesseln(eintrag, schluessel, c = globalThis.crypto) {
  if (!eintrag || typeof eintrag !== "object" || typeof eintrag.id !== "string" || !eintrag.id)
    throw new Error("Ereignis ohne Kennung.");
  const iv = c.getRandomValues(new Uint8Array(12));
  const aad = UTF8_ENC.encode(eintrag.id);
  const klartext = UTF8_ENC.encode(JSON.stringify(eintrag));
  const ctBuf = await c.subtle.encrypt({ name: AES_ALGO, iv, additionalData: aad }, schluessel, klartext);
  return { id: eintrag.id, v: AES_VERSION, alg: AES_ALGO, iv: bytesZuB64(iv), ct: bytesZuB64(new Uint8Array(ctBuf)) };
}

/** Entschlüsselt einen AES-GCM-Umschlag und prüft die ID-/AAD-Bindung. */
export async function eintragEntschluesseln(umschlag, schluessel, c = globalThis.crypto) {
  if (!istVerschluesselt(umschlag)) throw new Error("Ungültiger Geheimtextumschlag.");
  const iv = b64ZuBytes(umschlag.iv);
  const ct = b64ZuBytes(umschlag.ct);
  const aad = UTF8_ENC.encode(umschlag.id);
  const klarBuf = await c.subtle.decrypt({ name: AES_ALGO, iv, additionalData: aad }, schluessel, ct);
  const ev = JSON.parse(UTF8_DEC.decode(new Uint8Array(klarBuf)));
  if (!ev || typeof ev !== "object" || ev.id !== umschlag.id) throw new Error("Ereigniskennung stimmt nicht überein.");
  return ev;
}

/** Lädt oder erzeugt den nicht-exportierbaren AES-256-GCM-Schlüssel in einer getrennten IndexedDB. */
export async function idbSchluesselLaden(idb, dbName = SCHLUESSEL_DB, c = globalThis.crypto) {
  const db = await new Promise((ok, nein) => {
    const r = idb.open(dbName, 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(SCHLUESSEL_STORE))
        r.result.createObjectStore(SCHLUESSEL_STORE, { keyPath: "id" });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => nein(r.error || new Error("Schlüsselspeicher nicht verfügbar"));
    r.onblocked = () => nein(new Error("Schlüsselspeicher blockiert"));
  });
  const tx = (modus, f) => new Promise((ok, nein) => {
    const t = db.transaction(SCHLUESSEL_STORE, modus);
    const s = t.objectStore(SCHLUESSEL_STORE);
    let erg;
    const r = f(s);
    if (r) r.onsuccess = () => { erg = r.result; };
    t.oncomplete = () => ok(erg);
    t.onerror = () => nein(t.error);
    t.onabort = () => nein(t.error || new Error("abgebrochen"));
  });
  const alle = (await tx("readonly", (s) => s.getAll())) || [];
  const vorhanden = alle.find((x) => x && x.id === SCHLUESSEL_ID && x.key);
  if (vorhanden) return vorhanden.key;
  const neu = await schluesselErzeugen(c);
  try {
    await tx("readwrite", (s) => (typeof s.add === "function"
      ? s.add({ id: SCHLUESSEL_ID, key: neu })
      : s.put({ id: SCHLUESSEL_ID, key: neu })));
    return neu;
  } catch (fehler) {
    /* Zwei Reiter haben gleichzeitig erstmals geöffnet: Der Gewinner-Schlüssel bleibt erhalten, kein Überschreiben. */
    if (fehler && fehler.name === "ConstraintError") {
      const nachher = (await tx("readonly", (s) => s.getAll())) || [];
      const gewinner = nachher.find((x) => x && x.id === SCHLUESSEL_ID && x.key);
      if (gewinner) return gewinner.key;
    }
    throw fehler;
  }
}

/** Umhüllt einen Speicheradapter mit AES-256-GCM. Klartext-Altbestand bleibt lesbar (Null-Datenverlust). */
export function speicherVerschluesselt(basis, schluessel, c = globalThis.crypto) {
  return {
    art: basis.art,
    dauerhaft: basis.dauerhaft,
    verschluesselt: true,
    alle: async () => {
      const roh = await basis.alle();
      const aus = [];
      for (const eintrag of roh) {
        if (!eintrag || typeof eintrag !== "object") continue;
        if (!istVerschluesselt(eintrag)) { aus.push(eintrag); continue; }
        try { aus.push(await eintragEntschluesseln(eintrag, schluessel, c)); }
        catch { /* manipulierter oder unlesbarer Umschlag wird verworfen */ }
      }
      return aus;
    },
    setzen: async (e) => { await basis.setzen(await eintragVerschluesseln(e, schluessel, c)); },
    entfernen: async (id) => { await basis.entfernen(id); },
  };
}

/* ------------------------------ Speicher -------------------------------- */

/* Ein Neuladen verwirft den gesamten flüchtigen Puffer dieses Reiters. Der
   Schutz braucht nur ein Ja/Nein, auch während die Anzeige noch nachlädt. */
let fluechtigerBestand = null;
export function fluechtigeStempelOffen() {
  if (!fluechtigerBestand) return false;
  for (const e of fluechtigerBestand.values()) {
    if (e.zustand === "wartet" || e.zustand === "abgelehnt") return true;
  }
  return false;
}

/** Im Arbeitsspeicher — für Prüfungen und als letzter Rückfall. */
export function speicherFluechtig() {
  return fluechtigerSpeicher(new Map());
}

function fluechtigerSpeicher(daten) {
  return { art: "fluechtig", dauerhaft: false,
    alle: async () => [...daten.values()].map((e) => ({ ...e })),
    setzen: async (e) => { daten.set(e.id, { ...e }); },
    entfernen: async (id) => { daten.delete(id); } };
}

/** localStorage (oder ein gleichartiger Speicher) — je Ereignis ein Feld, damit
    zwei Reiter, die gleichzeitig ablegen, sich nichts überschreiben. */
export function speicherLokal(ls, praefix = "centric:stempelpuffer:", opt = {}) {
  const schluessel = () => { const k = []; for (let i = 0; i < ls.length; i++) { const x = ls.key(i); if (x && x.startsWith(praefix)) k.push(x); } return k; };
  const basis = { art: "lokal", dauerhaft: true,
    alle: async () => schluessel().map((k) => { try { return JSON.parse(ls.getItem(k)); } catch { return null; } })
      .filter((e) => e && typeof e === "object" && e.id),
    setzen: async (e) => { ls.setItem(praefix + e.id, JSON.stringify(e)); },
    entfernen: async (id) => { ls.removeItem(praefix + id); } };
  return opt && opt.schluessel ? speicherVerschluesselt(basis, opt.schluessel, opt.crypto) : basis;
}

/** IndexedDB — der Normalfall. Wirft, wenn die Datenbank nicht zu öffnen ist. */
export async function speicherIndexedDB(idb, name = "centric-stempel", opt = {}) {
  const db = await new Promise((ok, nein) => {
    const r = idb.open(name, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains("ereignisse")) r.result.createObjectStore("ereignisse", { keyPath: "id" }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => nein(r.error || new Error("IndexedDB nicht verfügbar"));
    r.onblocked = () => nein(new Error("IndexedDB blockiert"));
  });
  const tx = (modus, f) => new Promise((ok, nein) => {
    const t = db.transaction("ereignisse", modus);
    const s = t.objectStore("ereignisse");
    let erg;
    const r = f(s);
    if (r) r.onsuccess = () => { erg = r.result; };
    t.oncomplete = () => ok(erg);
    t.onerror = () => nein(t.error);
    t.onabort = () => nein(t.error || new Error("abgebrochen"));
  });
  const basis = { art: "indexeddb", dauerhaft: true,
    alle: async () => (await tx("readonly", (s) => s.getAll())) || [],
    setzen: async (e) => { await tx("readwrite", (s) => s.put({ ...e })); },
    entfernen: async (id) => { await tx("readwrite", (s) => s.delete(id)); } };
  return opt && opt.schluessel ? speicherVerschluesselt(basis, opt.schluessel, opt.crypto) : basis;
}

/** Den besten verfügbaren Speicher wählen: IndexedDB (mit AES-256-GCM falls Web Crypto verfügbar), sonst localStorage, sonst flüchtig. */
export async function speicherWaehlen(umgebung = globalThis) {
  try {
    if (umgebung.indexedDB) {
      const basis = await speicherIndexedDB(umgebung.indexedDB);
      const c = umgebung.crypto || globalThis.crypto;
      if (c && c.subtle && typeof c.subtle.generateKey === "function") {
        try {
          const schluessel = await idbSchluesselLaden(umgebung.indexedDB, SCHLUESSEL_DB, c);
          return speicherVerschluesselt(basis, schluessel, c);
        } catch { /* Kein Schlüsselspeicher verfügbar: Stempel darf im Funkloch nicht verloren gehen. */ }
      }
      return basis;
    }
  } catch { /* weiter */ }
  try {
    const ls = umgebung.localStorage;
    if (ls) { ls.setItem("centric:stempelpuffer-probe", "1"); ls.removeItem("centric:stempelpuffer-probe"); return speicherLokal(ls); }
  } catch { /* weiter */ }
  const daten = new Map();
  if (umgebung === globalThis) fluechtigerBestand = daten;
  return fluechtigerSpeicher(daten);
}

/* ------------------------------ Ereignisse ------------------------------ */

/**
 * Ein neues Stempelereignis. `koord` nur, wenn die Geo-Prüfung an ist
 * (stempelvorgang.js, positionHolen) — sonst null; mehr wird nicht abgelegt.
 */
export async function erfassen(speicher, { art, datum = null, koord = null, positionGrund = null, inhaber, jetzt = new Date(), kennung = neueKennung,
  offline = false, pause = null, kontakt = null }) {
  if (art !== "start" && art !== "ende") throw new Error("Nur start oder ende.");
  if (!inhaber) throw new Error("Ohne Inhaber wird kein Stempel abgelegt.");
  const alle = await speicher.alle();
  const reihe = alle.reduce((n, e) => Math.max(n, Number(e.reihe) || 0), 0) + 1;
  /* Pause (WP-16): nur beim Ende, wie eingegeben — der Server prüft sie (eine ungültige kostet nie den Stempel). */
  const p = art === "ende" && pause !== null && pause !== undefined && pause !== "" && Number.isFinite(Number(pause)) ? Number(pause) : null;
  const ev = { id: kennung(), art, datum, inhaber, reihe, erfasstAm: jetzt.toISOString(), offline: !!offline, pause: p,
    koord: koord && typeof koord.lat === "number" && typeof koord.lon === "number"
      ? { lat: koord.lat, lon: koord.lon, accuracy: typeof koord.accuracy === "number" ? koord.accuracy : null } : null,
    zustand: "wartet", versuche: 0, naechsterVersuchAm: 0, fehler: null, quittung: null };
  /* Ohne Position nur der Grund als Code (Spezifikation B4) — nie ein Freitext, nie neben einer Koordinate. */
  if (!ev.koord && POSITION_GRUENDE.includes(positionGrund)) ev.positionGrund = positionGrund;
  /* ZEIT-D: nur, wenn der Server die Plausibilitätsprüfung meldet (lib/zeit-hinweise.js); sonst fehlen die Felder. */
  if (kontakt) { ev.letzterKontaktAm = kontakt.letzterKontaktAm; ev.monotonMs = kontakt.monotonMs; }
  await speicher.setzen(ev);
  return ev;
}

/** Die Ereignisse eines Inhabers, in Erfassungsreihenfolge. Fremde nie. */
export async function ereignisseVon(speicher, inhaber) {
  if (!inhaber) return [];
  return (await speicher.alle()).filter((e) => e && e.inhaber === inhaber)
    .sort((a, b) => (a.reihe - b.reihe) || String(a.erfasstAm).localeCompare(String(b.erfasstAm)));
}

/**
 * Was eine Antwort des Servers für das Ereignis bedeutet.
 * @returns {"ok"|"voruebergehend"|"endgueltig"|"halt"}
 *   halt: abgemeldet oder fremde Sitzung — liegen lassen, nichts weiter senden
 */
export function antwortArt(status, daten) {
  const code = daten && daten.code;
  if (status === 200 && daten && daten.ok) return "ok";
  if (status === 401 || code === "STEMPEL_FREMDE_SITZUNG") return "halt";
  if (status === 409 && code === "STEMPEL_KONFLIKT") return "voruebergehend";
  if (status === 400 || status === 404 || status === 409 || status === 403 || status === 422) return "endgueltig";
  return "voruebergehend";                      // 0 (Netz), 408, 429, 5xx, 200 ohne ok
}

/** Quittiert oder abgesagt: Die Hinweise zur Gerätezeit (ZEIT-D) werden wie der Standort nicht mehr gebraucht. */
const ohneHinweise = ({ letzterKontaktAm, monotonMs, ...rest }) => rest;

/**
 * Die wartenden Ereignisse eines Inhabers senden — streng der Reihe nach.
 * Ein vorübergehender Fehler hält die Reihe an (nichts überholt ein
 * früheres Ereignis); eine endgültige Absage nicht (ein abgelehnter Beginn
 * darf sein Ende nicht festhalten — das wird dann ohne Beginn gespeichert
 * und zur Prüfung markiert).
 *
 * @param {object} speicher
 * @param {string} inhaber
 * @param {(ev) => Promise<{status:number, daten:any, warteMs?:number|null}>} senden
 * @param {{ jetzt?: () => number, beiQuittung?: (ev, daten) => void }} [opt]
 */
export async function abarbeiten(speicher, inhaber, senden, { jetzt = () => Date.now(), beiQuittung, zufall = Math.random } = {}) {
  const ergebnisse = {};
  if (!inhaber) return { ergebnisse, angehalten: "ohne-inhaber" };
  let angehalten = null;
  for (const ev of await ereignisseVon(speicher, inhaber)) {
    if (ev.zustand === "bestaetigt") {
      if (jetzt() - (Date.parse(ev.bestaetigtAm) || 0) > BESTAETIGT_HALTEN_MS) await speicher.entfernen(ev.id);
      continue;
    }
    if (ev.zustand !== "wartet") continue;
    if (angehalten) { ergebnisse[ev.id] = { art: "wartet" }; continue; }
    if ((ev.naechsterVersuchAm || 0) > jetzt()) { angehalten = "wartezeit"; ergebnisse[ev.id] = { art: "wartet" }; continue; }
    const versuch = { ...ev, versuche: (ev.versuche || 0) + 1 };
    let r;
    try { r = await senden(versuch); } catch (e) { r = { status: 0, daten: null, fehler: String((e && e.message) || e) }; }
    const art = antwortArt(r.status, r.daten);
    if (art === "ok") {
      const d = r.daten;
      /* Quittiert: Der Standort (nur im Geo-Modus abgelegt) wird nicht mehr
         gebraucht und bleibt nicht auf dem Gerät (Review A2, H8+). */
      const neu = { ...ohneHinweise(versuch), koord: null, positionGrund: null, zustand: "bestaetigt", bestaetigtAm: new Date(jetzt()).toISOString(), fehler: null,
        quittung: { datum: d.datum || null, zeit: d.zeit || null, offline: !!d.offline, wiederholt: !!d.wiederholt,
          markierungen: Array.isArray(d.markierungen) ? d.markierungen : [] } };
      await speicher.setzen(neu);
      ergebnisse[ev.id] = { art: "ok", daten: d };
      if (beiQuittung) { try { beiQuittung(neu, d); } catch { /* Anzeige darf das Senden nicht stören */ } }
    } else if (art === "endgueltig") {
      const grund = (r.daten && (r.daten.text || r.daten.fehler)) || `Abgelehnt (Status ${r.status}).`;
      const fehler = { grund: String(grund), code: (r.daten && r.daten.code) || null, status: r.status };
      if (r.status === 409 && fehler.code === "MONAT_ABGESCHLOSSEN" && r.daten.lohnexportiert === true)
        fehler.lohnexportiert = true;
      await speicher.setzen({ ...ohneHinweise(versuch), koord: null, positionGrund: null, zustand: "abgelehnt", fehler });
      ergebnisse[ev.id] = { art: "abgelehnt", grund: String(grund) };
    } else if (art === "halt") {
      /* Der Versuch zählt nicht: Es lag an der Sitzung, nicht am Ereignis. */
      angehalten = r.status === 401 ? "abgemeldet" : "fremde-sitzung";
      ergebnisse[ev.id] = { art: "wartet" };
    } else {
      /* Retry-After (Bremse WP-47) mit 0–20 % Streuung wie SP.stempeln (wartezeitMitStreuung): nie kürzer als
         verlangt, und nicht alle Geräte, die dieselbe Sperre traf, kommen im selben Augenblick wieder. */
      const z = Math.min(1, Math.max(0, Number(zufall()) || 0));
      const code = (r.daten && typeof r.daten.code === "string" && r.daten.code) || null;
      const verlangt = typeof r.warteMs === "number" && r.warteMs > 0 ? Math.min(r.warteMs, 60 * 60 * 1000) : 0;
      /* W136 (c′, STEMPELPFAD.md): Bei Last (429, 503 SPEICHERN_BELEGT) wächst der Abstand wie ohne Netz, höchstens bis
         LAST_WARTEN_MAX_MS — nie kürzer als Retry-After. Vorher kamen alle wartenden Geräte alle 5–6 s wieder und
         stellten sich erneut an dieselbe Raumsperre. */
      const warte = istLast(r.status, code)
        ? Math.round(Math.max(verlangt, Math.min(LAST_WARTEN_MAX_MS, wartezeit(versuch.versuche))) * (1 + RETRY_STREUUNG * z))
        : verlangt > 0 ? Math.round(verlangt * (1 + RETRY_STREUUNG * z)) : wartezeit(versuch.versuche);
      /* Offline wird ein Ereignis nur durch einen echten Netzausfall (keine
         Antwort). Eine Antwort wie 429/503 (Bremse, WP-47) heißt: Der Server
         ist erreichbar — die Wiederholung bleibt ein gewöhnliches Stempeln
         mit der Serverzeit beim Eintreffen (Review A4). */
      await speicher.setzen({ ...versuch, offline: !!versuch.offline || !r.status, naechsterVersuchAm: jetzt() + warte,
        fehler: { grund: r.status ? `Server vorübergehend nicht bereit (Status ${r.status}).` : "Kein Netz.", status: r.status || 0,
          ...(code ? { code } : {}) } });
      angehalten = "voruebergehend";
      ergebnisse[ev.id] = { art: "wartet", status: r.status || 0, ...(code ? { code } : {}) };
    }
  }
  return { ergebnisse, angehalten };
}

/**
 * Beim Abmelden (Review A2): Bestätigtes der Person entfernen — es liegt
 * beim Server. Wartendes bleibt (sonst ginge ein Stempel verloren),
 * Abgelehntes ebenfalls (verschwindet nie still); beide tragen nach Quittung
 * oder Absage keinen Standort mehr. Gibt die Zahl der wartenden zurück.
 */
export async function abmeldenAufraeumen(
  speicher,
  inhaber,
  { jetzt = () => Date.now(), koordTtlMs = KOORD_PUFFER_TTL_MS, koordEntfernen = false } = {},
) {
  let wartend = 0;
  const jetztMs = jetzt();
  for (const e of await ereignisseVon(speicher, inhaber)) {
    if (e.zustand === "bestaetigt") await speicher.entfernen(e.id);
    else if (e.zustand === "wartet") {
      wartend++;
      const erfasstMs = e.erfasstAm ? Date.parse(e.erfasstAm) : NaN;
      const ttlAbgelaufen = Number.isFinite(koordTtlMs) && koordTtlMs >= 0
        && Number.isFinite(erfasstMs) && (jetztMs - erfasstMs) >= koordTtlMs;
      if ((e.koord || e.positionGrund) && (koordEntfernen === true || ttlAbgelaufen)) {
        await speicher.setzen({ ...e, koord: null, positionGrund: null });
      }
    } else if (e.koord || e.positionGrund) {
      await speicher.setzen({ ...e, koord: null, positionGrund: null });
    }
  }
  return wartend;
}

/** Ein geschlossener Monat kann wieder geöffnet werden, außer nach bestätigtem Lohnexport. */
export function erneutMoeglich(ev) {
  const f = ev?.fehler;
  return ev?.zustand === "abgelehnt" && !(f?.status === 409 && f.code === "MONAT_ABGESCHLOSSEN" && f.lohnexportiert === true);
}

/** Ein abgelehntes Ereignis noch einmal senden lassen (ausdrücklich). */
export async function erneutSenden(speicher, id, inhaber) {
  const ev = (await speicher.alle()).find((e) => e.id === id && e.inhaber === inhaber);
  if (!erneutMoeglich(ev)) return false;
  await speicher.setzen({ ...ev, zustand: "wartet", naechsterVersuchAm: 0, fehler: null });
  return true;
}

/** Ein abgelehntes oder bestätigtes Ereignis zur Kenntnis nehmen (ausdrücklich). Wartende nie. */
export async function verwerfen(speicher, id, inhaber) {
  const ev = (await speicher.alle()).find((e) => e.id === id && e.inhaber === inhaber);
  if (!ev || ev.zustand === "wartet") return false;
  await speicher.entfernen(id);
  return true;
}

/** Der Rumpf für /api/stempeln. `gesendetAm` ist die Uhr des Geräts beim Absenden. */
export function rumpfFuer(ev, gesendet = new Date(), { mitHinweisen = true } = {}) {
  return { art: ev.art, datum: ev.datum || null, clientEventId: ev.id, erfasstAm: ev.erfasstAm,
    gesendetAm: gesendet.toISOString(), offline: !!ev.offline, inhaber: ev.inhaber,
    lat: ev.koord ? ev.koord.lat : null, lon: ev.koord ? ev.koord.lon : null,
    accuracy: ev.koord && typeof ev.koord.accuracy === "number" ? ev.koord.accuracy : null,
    ...(ev.art === "ende" && typeof ev.pause === "number" ? { pause: ev.pause } : {}),
    ...(!ev.koord && POSITION_GRUENDE.includes(ev.positionGrund) ? { positionGrund: ev.positionGrund } : {}),
    ...(mitHinweisen && typeof ev.letzterKontaktAm === "string"
      ? { letzterKontaktAm: ev.letzterKontaktAm, monotonMs: ev.monotonMs } : {}) };
}

/** Wartezeit aus Retry-After (Sekunden oder HTTP-Datum) — oder null. */
export function retryAfterMs(wert, jetzt = Date.now()) {
  if (wert === null || wert === undefined || wert === "") return null;
  const n = Number(wert);
  if (Number.isFinite(n) && n >= 0) return n * 1000;
  const t = Date.parse(String(wert));
  return Number.isFinite(t) ? Math.max(0, t - jetzt) : null;
}

/* Der zuletzt bekannte Stand der eigenen Ereignisse — für die Anzeige
   (stempelvorgang.js, stempelVorgang: vorläufige Stempel). Gesetzt von der
   Speicherschicht, wann immer sich der Puffer ändert. */
let schnappschuss = [];
export const vorlaeufigeSetzen = (liste) => { schnappschuss = Array.isArray(liste) ? liste : []; };
export const vorlaeufige = () => schnappschuss;
