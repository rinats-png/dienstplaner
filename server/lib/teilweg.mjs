/* ==========================================================================
   TEILSPEICHERUNG (WP-48.3) — Delta je Segment mit Versionen

   Entwurf: docs/acc45/WP48-TEILSPEICHERUNG.md, Abschnitt 2 und 4.2.

   Grundsatz (2.1): Ein Teil-PUT ist definiert als der Voll-PUT von
   Sicht(gespeichert) ⊕ Δ. Diese Datei rechnet NUR die Form, die Versionen,
   die Erwartungswerte und den virtuellen Vollrumpf. Rechte, Stempel,
   Abschluss, Fachprüfung, Gestalt und Schreiben bleiben die unveränderte
   Schreibkette in daten.mjs (PUT /api/bestand) — es gibt keinen zweiten
   Rechtepfad. Die Listen hier sind Verteidigung in der Tiefe: Sie können
   nur strenger sein als der Voll-PUT, nie großzügiger.

   Segmente:
   - Kernfeld `kern:<feld>`: ganzer Feldwert des eigenen Betriebs, ersetzt,
     mit Basisversion (sha256-Präfix über stabiles JSON des Felds in der
     SICHT der Rolle — nie über verborgene Daten, sonst Seitenkanal).
   - Monatszelle `abweichungen`/`erfassung`, Schlüssel `Person|JJJJ-MM-TT`,
     mit Erwartungswert `alt` (compare-and-set); `neu: null` löscht.
   - Nur Server (nie im Delta, 422): Stempel, eingefrorenes Ist,
     Monatsabschluss, Protokoll, Vertragsfelder, Kennung/Stand/Sitzung.
     Einzige Ausnahme beim Protokoll (T-04): reines ANHÄNGEN neuer Einträge
     (`anhaengen`, siehe ANHANG_FELDER); das ganze Feld bleibt Nur-Server.
   ========================================================================== */

import { createHash } from "node:crypto";
import { BETRIEB } from "./sicht.mjs";
import { MONATSFELDER, monatVon } from "./scherben.mjs";
import { synchron, TAKT, monatsTeileMap, istTiefGefroren } from "./nachgeben.mjs";
import { teilwegAn, planNachtragAn, antragSegmentweiseAn } from "./schalter.mjs";
import { istFest } from "./fest.mjs";

export const TEILWEG_FORMAT = 1;

/** Grenzen je Anfrage (4.2 „Größenlimits je Segment"). */
export const TEILE_GRENZEN = Object.freeze({
  rumpfBytes: 2 * 1024 * 1024,
  zellen: 5000,
  kernfelder: 25,
  kernfeldBytes: 1024 * 1024,
  zellwertBytes: 4 * 1024,
  tiefe: 64,
});

/** Iterativ (ohne Rekursion): ist irgendein Wert tiefer als max verschachtelt? */
export function zuTief(x, max) {
  const stapel = [[x, 0]];
  while (stapel.length) {
    const [w, d] = stapel.pop();
    if (!w || typeof w !== "object") continue;
    if (d >= max) return true;
    for (const v of Array.isArray(w) ? w : Object.values(w)) if (v && typeof v === "object") stapel.push([v, d + 1]);
  }
  return false;
}

/** Zellfelder: flache Schlüssel/Wert-Paare je Person und Tag. */
export const ZELLFELDER = Object.freeze(["abweichungen", "erfassung"]);

/** Kernfelder, die nie über den Teilweg kommen — der Server oder der Betreiber setzt sie. */
export const NUR_SERVER = Object.freeze([
  /* Kennung, Stand, Sitzung */
  "id", "session", "version", "stand",
  /* Ist und Abschluss: nur über die eigenen Endpunkte (Stempeln, Korrektur, Abschluss) */
  "einstempeln", "istEingefroren", "monatsabschluss", "protokoll",
  /* entstehen nur in der Antwort (rechte.mjs abgeleiteteEntfernen) */
  "sichtIstDaten", "auswertungBetriebsrat", "klaerung", "festEingeplant", "eigeneEinsatzorte", "sichtGeltung", "sichtStandard", "sichtVertretungArt", "sichtPersonalansatz",
  /* Kaufmännisches und Vertragliches (sicht.mjs BETRIEB) und der Vertragsstatus */
  "tarif", "seit", "bis", "testTage", "selbstAngelegt", "preisgestaltung", "rabattGrund",
  "kontakt", "kontaktName", "anschrift", "ustId", "notiz", "raum",
  "pakete", "status", "stichtag", "laeuftAb",
  /* Preisversion des Vertrags (W14 M-2): nur über POST /api/preisversion */
  "preisversion", "preisversionZustimmungen",
  /* gehört dem Betreiber */
  "adressAenderungen",
  /* Rückgängig-Daten der Planvorschlag-Übernahme (WP-I7 Stufe 2): nur die eigene Server-Aktion (planer-aktion.mjs) */
  "planerRueckgaengig",
  /* Entwurfsmodell (P18-2, WP-23 Option C): Versionen, Entwürfe und Entwurfszellen nur über die eigenen Serverwege */
  "veroeffentlichung", "entwuerfe", "entwurfAbweichungen",
  /* Wirkungsbeginn der Schichtmodelle je Betrieb (E-9): nur der Server schreibt ihn fest (schichtmodell-sperre.mjs) */
  "schichtmodellWirkungAb",
  "zuschlaegeVerlauf",   // W71 S6: Verlauf der Zuschlagsregeln (nur POST /api/zuschlagsregeln)
  "lohnfreigabeVerlauf", // W8-A (S7): Verlauf der Lohnfreigabe-Rechte (nur Server)
  "schichtmodellWirkungNachweis",
]);

/** Kernfelder, die der Teilweg annimmt: der Positivkatalog (sicht.mjs BETRIEB) ohne Monats- und Serverfelder. */
export const KERNFELDER = Object.freeze(Object.keys(BETRIEB)
  .filter((f) => !MONATSFELDER.includes(f) && !NUR_SERVER.includes(f)));

/** Listenfelder, die der Teilweg je Eintrag (Kennung) ändert statt als ganze Liste:
 *  `personen` immer mit CENTRIC_TEILSPEICHERUNG (T-05, reiche Personalakten über 1 MB),
 *  `anfragen` zusätzlich nur mit CENTRIC_ANTRAG_SEGMENTWEISE (E-K1). */
export const EINTRAG_FELDER = Object.freeze(["anfragen", "personen"]);
export const EINTRAG_IMMER = Object.freeze(["personen"]);
/** Aktive Eintragsfelder nach Schaltern (Reihenfolge fest). */
export const erlaubteEintragFelder = () => (antragSegmentweiseAn() ? EINTRAG_FELDER : teilwegAn() ? EINTRAG_IMMER : []);
/** Grenzen der Eintragsänderungen je Anfrage. */
export const EINTRAG_GRENZEN = Object.freeze({ jeFeld: 100, eintragBytes: 32 * 1024 });
const EINTRAG = new Set(["id", "alt", "neu"]);
const EINTRAG_ID = /^[A-Za-z0-9_.:-]{1,80}$/;
const OBEN = new Set(["format", "epoche", "anfrage", "durch", "kern", "zellen", "eintraege", "anhaengen"]);
const ZELLE = new Set(["feld", "k", "alt", "neu"]);
const KERNTEIL = new Set(["basis", "wert"]);
const SCHLUESSEL = /^([^|]{1,64})\|(\d{4})-(\d{2})-(\d{2})$/;
const VERSION = /^[0-9a-f]{32}$/;
const ANFRAGE = /^[A-Za-z0-9_-]{8,64}$/;

/* ANHÄNGEN (T-04, Betriebsprotokoll im Teilweg): Listenfelder, die der Teil-PUT NUR anhängt — `anhaengen: { protokoll: [Eintrag] }`.
   Kein Erwartungswert, kein Konflikt: Der Server legt neue Einträge (Kennung `id`) VORN an, ein Eintrag mit bekannter Kennung wird
   ignoriert (Wiederholung, andere Sitzung), nichts Bestehendes wird geändert oder entfernt. Die Kappung am Ende der Liste macht
   allein der Server. Das ganze Feld bleibt Nur-Server (NUR_SERVER, `kern:protokoll` wird weiter abgewiesen). Nur für Rollen mit
   Vollschreibrecht (sie sehen das Protokoll; für alle anderen schreibt die Kette es nach eigenen Regeln oder gar nicht).
   Fähigkeit im GET: `teile.anhaengen` (ohne sie schickt die Oberfläche den Eintrag auf dem bisherigen Weg). */
export const ANHANG_FELDER = Object.freeze(["protokoll"]);
export const ANHANG_ROLLEN = Object.freeze(["leitung", "planer", "kunde"]);
/** `behalten`: Kappung der Liste nach dem Anhängen (so viele hat die Oberfläche bisher höchstens behalten). */
export const ANHANG_GRENZEN = Object.freeze({ jeFeld: 50, eintragBytes: 8 * 1024, zeitZeichen: 64, textZeichen: 2000, behalten: 300 });
const ANHANG_EINTRAG = new Set(["id", "zeit", "text"]);

/**
 * Form der Anhänge: { feld: [{ id, zeit, text }] }, neueste zuerst. Nie dasselbe Feld zugleich als Kernfeld; keine doppelte Kennung.
 * @returns {null | { grund: string, status: number, code: string }}
 */
function anhaengenFormFehler(a, kern, sitzung) {
  const f = (grund, status = 422, code = "TEILE_UNGUELTIG") => ({ status, code, grund });
  if (a === undefined) return null;
  if (!a || typeof a !== "object" || Array.isArray(a)) return f("anhaengen ist kein Objekt.");
  for (const feld of Object.keys(a)) {
    if (!ANHANG_FELDER.includes(feld)) return f(`Das Feld ${feld.slice(0, 40)} wird nicht angehängt.`);
    if (!ANHANG_ROLLEN.includes(sitzung.rolle)) return f(`Das Feld ${feld} ändert sich für diese Rolle nicht über die Teilspeicherung.`);
    if (Object.prototype.hasOwnProperty.call(kern, feld)) return f(`Das Feld ${feld} kommt angehängt oder ganz, nicht beides.`);
    const liste = a[feld];
    if (!Array.isArray(liste) || !liste.length) return f(`Anhänge von ${feld}: keine Liste.`);
    if (liste.length > ANHANG_GRENZEN.jeFeld) return f("Zu viele Einträge auf einmal — bitte in Schritten speichern.", 413, "TEILE_ZU_GROSS");
    const gesehen = new Set();
    for (const x of liste) {
      if (!x || typeof x !== "object" || Array.isArray(x)) return f(`Anhang von ${feld}: Form ungültig.`);
      for (const k of Object.keys(x)) if (!ANHANG_EINTRAG.has(k)) return f(`Anhang von ${feld}: unbekannte Angabe ${k.slice(0, 40)}.`);
      if (typeof x.id !== "string" || !EINTRAG_ID.test(x.id)) return f(`Anhang von ${feld}: Kennung ungültig.`);
      if (typeof x.zeit !== "string" || !x.zeit || x.zeit.length > ANHANG_GRENZEN.zeitZeichen) return f(`Anhang von ${feld}: Zeit ungültig.`);
      if (typeof x.text !== "string" || !x.text || x.text.length > ANHANG_GRENZEN.textZeichen) return f(`Anhang von ${feld}: Text ungültig.`);
      if (groesse(x) > ANHANG_GRENZEN.eintragBytes) return f("Eintrag zu groß.", 413, "TEILE_ZU_GROSS");
      if (gesehen.has(x.id)) return f(`Anhang von ${feld} doppelt übergeben.`);
      gesehen.add(x.id);
    }
  }
  return null;
}

/** Stabiles JSON (Schlüssel sortiert, undefined wie fehlend). */
export function stabil(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) {
    let out = "[";
    for (let i = 0; i < x.length; i++) {
      if (i) out += ",";
      const e = x[i];
      out += e === undefined ? "null" : stabil(e);
    }
    return `${out}]`;
  }
  const ks = Object.keys(x).sort();
  let out = "{";
  let erst = true;
  for (let i = 0; i < ks.length; i++) {
    const k = ks[i];
    const v = x[k];
    if (v === undefined) continue;
    out += erst ? `${JSON.stringify(k)}:${stabil(v)}` : `,${JSON.stringify(k)}:${stabil(v)}`;
    erst = false;
  }
  return `${out}}`;
}

/** Version eines Segmentinhalts: sha256-Präfix (32 Hex) über stabiles JSON. */
export const version = (x) => createHash("sha256").update(stabil(x)).digest("hex").slice(0, 32);

/** JSON-gleich (fehlend ≙ null). */
export const gleich = (a, b) => stabil(a === undefined ? null : a) === stabil(b === undefined ? null : b);

const groesse = (x) => Buffer.byteLength(stabil(x), "utf8");

function datumGueltig(j, m, t) {
  const d = new Date(Date.UTC(Number(j), Number(m) - 1, Number(t)));
  return d.getUTCFullYear() === Number(j) && d.getUTCMonth() === Number(m) - 1 && d.getUTCDate() === Number(t);
}

/**
 * Form der Eintragsänderungen: { feld: [{ id, alt, neu }] } — alt = erwarteter Stand des Eintrags (null: es gibt ihn noch nicht),
 * neu = gewünschter Stand (null: Eintrag entfällt). Nie dasselbe Feld zugleich als ganzes Kernfeld; keine doppelte Kennung.
 * @returns {null | { grund: string, status: number, code: string }}
 */
function eintraegeFormFehler(e, kern, sitzung) {
  const f = (grund, status = 422, code = "TEILE_UNGUELTIG") => ({ status, code, grund });
  if (e === undefined) return null;
  if (!e || typeof e !== "object" || Array.isArray(e)) return f("eintraege ist kein Objekt.");
  const erlaubt = erlaubteEintragFelder();
  for (const feld of Object.keys(e)) {
    if (!erlaubt.includes(feld)) return f(`Das Feld ${feld.slice(0, 40)} ändert sich nicht je Eintrag.`);
    if (Object.prototype.hasOwnProperty.call(kern, feld)) return f(`Das Feld ${feld} kommt je Eintrag oder ganz, nicht beides.`);
    const liste = e[feld];
    if (!Array.isArray(liste) || !liste.length) return f(`Einträge von ${feld}: keine Liste.`);
    if (liste.length > EINTRAG_GRENZEN.jeFeld) return f("Zu viele Einträge auf einmal — bitte in Schritten speichern.", 413, "TEILE_ZU_GROSS");
    const gesehen = new Set();
    for (const z of liste) {
      if (!z || typeof z !== "object" || Array.isArray(z)) return f(`Eintrag von ${feld}: Form ungültig.`);
      for (const k of Object.keys(z)) if (!EINTRAG.has(k)) return f(`Eintrag von ${feld}: unbekannte Angabe ${k.slice(0, 40)}.`);
      if (typeof z.id !== "string" || !EINTRAG_ID.test(z.id)) return f(`Eintrag von ${feld}: Kennung ungültig.`);
      if (!("alt" in z) || !("neu" in z)) return f(`Eintrag von ${feld}: alt und neu sind Pflicht (null = es gibt den Eintrag nicht).`);
      if (z.alt === null && z.neu === null) return f(`Eintrag von ${feld}: keine Änderung.`);
      for (const w of [z.alt, z.neu]) {
        if (w === null) continue;
        if (typeof w !== "object" || Array.isArray(w)) return f(`Eintrag von ${feld}: Form ungültig.`);
        if (w.id !== z.id) return f(`Eintrag von ${feld}: die Kennung im Eintrag weicht ab.`);
        if (groesse(w) > EINTRAG_GRENZEN.eintragBytes) return f("Eintrag zu groß.", 413, "TEILE_ZU_GROSS");
      }
      if (gesehen.has(z.id)) return f(`Eintrag von ${feld} doppelt übergeben.`);
      gesehen.add(z.id);
      /* D-06: Beschäftigte ändern über den Teilweg nur eigene Anträge (oder erlaubte offene Tausch-Interaktionen) —
         fremde Anträge nie still verwerfen (200 ok:true), sondern fail-closed mit 403 TEILE_FREMD abweisen. */
      if (feld === "anfragen" && sitzung && sitzung.rolle === "mitarbeiter") {
        const ich = sitzung.person !== null && sitzung.person !== undefined && String(sitzung.person).trim() !== ""
          ? String(sitzung.person).trim()
          : null;
        if (!ich) return f("Anträge ändern sich ohne zugeordnete Person nicht.", 403, "TEILE_FREMD");
        const pid = (x) => {
          if (!x || x.personId === null || x.personId === undefined) return null;
          const roh = String(x.personId);
          return roh.trim() !== "" && roh === roh.trim() ? roh : null;
        };
        const altPid = z.alt ? pid(z.alt) : null;
        const neuPid = z.neu ? pid(z.neu) : null;
        if (z.alt === null) {
          if (neuPid !== ich) return f("Anträge anderer Personen lassen sich nicht anlegen.", 403, "TEILE_FREMD");
        } else if (z.neu === null) {
          if (altPid !== ich) return f("Anträge anderer Personen lassen sich nicht löschen.", 403, "TEILE_FREMD");
        } else if (altPid === ich) {
          if (neuPid !== ich) return f("Eigene Anträge lassen sich nicht auf andere Personen übertragen.", 403, "TEILE_FREMD");
        } else {
          const VERBOTENE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
          const nurFeldGeaendert = (erlaubtFeld) => {
            const schluessel = new Set([...Object.keys(z.alt), ...Object.keys(z.neu)]);
            for (const k of schluessel) {
              if (VERBOTENE_KEYS.has(k)) return false;
              if (k === erlaubtFeld) continue;
              if (Object.hasOwn(z.alt, k) !== Object.hasOwn(z.neu, k)) return false;
              if (!gleich(z.alt[k], z.neu[k])) return false;
            }
            return true;
          };
          const partnerFehlt = z.alt.partnerId === null || z.alt.partnerId === undefined || z.alt.partnerId === "";
          const partnerTypOk = typeof z.alt.partnerId === "string" || typeof z.alt.partnerId === "number";
          const hatFesterPartner = !partnerFehlt && partnerTypOk;
          const partnerRaw = hatFesterPartner ? String(z.alt.partnerId) : null;
          const basisTauschOffen = z.alt.typ === "tausch" && z.alt.status === "offen"
            && z.neu.typ === "tausch" && z.neu.status === "offen"
            && altPid !== null && neuPid === altPid
            && (partnerFehlt || partnerTypOk);
          let tauschErlaubt = false;
          if (basisTauschOffen && hatFesterPartner) {
            const altAntwortOffen = z.alt.partnerAntwort === undefined || z.alt.partnerAntwort === "offen";
            const neuAntwortGueltig = z.neu.partnerAntwort === "zugestimmt" || z.neu.partnerAntwort === "abgelehnt";
            tauschErlaubt = partnerRaw === ich && partnerRaw === partnerRaw.trim()
              && altAntwortOffen && neuAntwortGueltig
              && nurFeldGeaendert("partnerAntwort");
          } else if (basisTauschOffen && partnerFehlt) {
            const altI = z.alt.interessenten === undefined ? [] : z.alt.interessenten;
            const neuI = z.neu.interessenten;
            const nurTypOk = (arr) => Array.isArray(arr) && arr.every((p) => typeof p === "string" || typeof p === "number");
            const ohneMich = (arr) => arr.filter((p) => String(p) !== ich);
            const anzahlIch = (arr) => arr.filter((p) => String(p) === ich).length;
            tauschErlaubt = nurTypOk(altI) && nurTypOk(neuI)
              && anzahlIch(neuI) <= 1
              && gleich(ohneMich(altI), ohneMich(neuI))
              && nurFeldGeaendert("interessenten");
          }
          if (!tauschErlaubt) return f("Anträge anderer Personen ändern sich so nicht.", 403, "TEILE_FREMD");
        }
      }
    }
  }
  return null;
}

/**
 * Prüft die Form eines Teil-Rumpfs (4.2). Gibt null oder { status, code, grund } zurück.
 * Der Betrieb kommt nie aus dem Rumpf, nur aus der Sitzung.
 * @param {any} r
 * @param {{ rolle: string, person: string|null }} sitzung
 */
export function teileFormFehler(r, sitzung) {
  const f = (grund, status = 422, code = "TEILE_UNGUELTIG") => ({ status, code, grund });
  if (!r || typeof r !== "object" || Array.isArray(r)) return f("Kein Teil-Rumpf übergeben.");
  /* Vor jeder Rekursion (stabil, groesse): Tiefe begrenzt — 200 000 verschachtelte Listen liefen sonst über den Stapel. */
  if (zuTief(r, TEILE_GRENZEN.tiefe)) return f("Die Änderung ist zu tief verschachtelt.");
  if (groesse(r) > TEILE_GRENZEN.rumpfBytes) return f("Zu viele Änderungen auf einmal — bitte in Schritten speichern.", 413, "TEILE_ZU_GROSS");
  /* W189 (F31 b): `nachtrag` (Grund je vergangener Zelle) nur mit CENTRIC_PLAN_NACHTRAG; die Form prüft daten.mjs. */
  for (const k of Object.keys(r)) if (!OBEN.has(k) && !(k === "nachtrag" && planNachtragAn())) return f(`Unbekanntes Feld ${k.slice(0, 40)}.`);
  if (r.eintraege !== undefined && !antragSegmentweiseAn()
    && (!teilwegAn() || !r.eintraege || typeof r.eintraege !== "object" || Array.isArray(r.eintraege)
      || Object.prototype.hasOwnProperty.call(r.eintraege, "anfragen")))
    return f("Unbekanntes Feld eintraege.");
  if (r.format !== TEILWEG_FORMAT) return f("Unbekanntes Format.");
  if (typeof r.epoche !== "string" || !/^[0-9a-f]{8,64}$/.test(r.epoche)) return f("Epoche fehlt.");
  if (r.anfrage !== undefined && (typeof r.anfrage !== "string" || !ANFRAGE.test(r.anfrage))) return f("Ungültige Anfragekennung.");
  if (r.durch !== undefined && (typeof r.durch !== "string" || r.durch.length > 200)) return f("Ungültige Angabe durch.");

  const kern = r.kern === undefined ? {} : r.kern;
  if (!kern || typeof kern !== "object" || Array.isArray(kern)) return f("kern ist kein Objekt.");
  const felder = Object.keys(kern);
  if (felder.length > TEILE_GRENZEN.kernfelder) return f("Zu viele Kernfelder auf einmal — bitte in Schritten speichern.", 413, "TEILE_ZU_GROSS");
  for (const feld of felder) {
    if (MONATSFELDER.includes(feld) || NUR_SERVER.includes(feld)) return f(`Das Feld ${feld} ändert sich nicht über die Teilspeicherung.`);
    if (!KERNFELDER.includes(feld)) return f(`Unbekanntes Kernfeld ${feld.slice(0, 40)}.`);
    const t = kern[feld];
    if (!t || typeof t !== "object" || Array.isArray(t)) return f(`Kernfeld ${feld}: Form ungültig.`);
    for (const k of Object.keys(t)) if (!KERNTEIL.has(k)) return f(`Kernfeld ${feld}: unbekannte Angabe ${k.slice(0, 40)}.`);
    if (typeof t.basis !== "string" || !VERSION.test(t.basis)) return f(`Kernfeld ${feld}: Basisversion fehlt.`);
    /* Kein „fehlt = löschen" (Lehre WP-23b/19.0): null oder fehlend ist keine Löschung, sondern ein Fehler. */
    if (t.wert === undefined || t.wert === null) return f(`Kernfeld ${feld}: Wert fehlt.`);
    if (groesse(t.wert) > TEILE_GRENZEN.kernfeldBytes) return f(`Kernfeld ${feld} ist zu groß — bitte in Schritten speichern.`, 413, "TEILE_ZU_GROSS");
  }

  const zellen = r.zellen === undefined ? [] : r.zellen;
  if (!Array.isArray(zellen)) return f("zellen ist keine Liste.");
  if (zellen.length > TEILE_GRENZEN.zellen) return f("Zu viele Zellen auf einmal — bitte in Schritten speichern.", 413, "TEILE_ZU_GROSS");
  const eintraegeFehler = eintraegeFormFehler(r.eintraege, kern, sitzung);
  if (eintraegeFehler) return f(eintraegeFehler.grund, eintraegeFehler.status, eintraegeFehler.code);
  const anhangFehler = anhaengenFormFehler(r.anhaengen, kern, sitzung);
  if (anhangFehler) return f(anhangFehler.grund, anhangFehler.status, anhangFehler.code);
  const nEintraege = (r.eintraege === undefined ? 0 : Object.values(r.eintraege).reduce((n, l) => n + l.length, 0))
    + (r.anhaengen === undefined ? 0 : Object.values(r.anhaengen).reduce((n, l) => n + l.length, 0));
  if (!felder.length && !zellen.length && !nEintraege) return f("Keine Änderung übergeben.");
  const gesehen = new Set();
  for (const z of zellen) {
    if (!z || typeof z !== "object" || Array.isArray(z)) return f("Zelle: Form ungültig.");
    for (const k of Object.keys(z)) if (!ZELLE.has(k)) return f(`Zelle: unbekannte Angabe ${k.slice(0, 40)}.`);
    if (!ZELLFELDER.includes(z.feld)) return f("Zelle: Feld nicht erlaubt.");
    const m = typeof z.k === "string" ? SCHLUESSEL.exec(z.k) : null;
    if (!m || !datumGueltig(m[2], m[3], m[4])) return f("Zelle: Schlüssel ungültig.");
    if (!("neu" in z)) return f("Zelle: neuer Wert fehlt (null löscht).");
    if (groesse(z.neu) > TEILE_GRENZEN.zellwertBytes || groesse(z.alt) > TEILE_GRENZEN.zellwertBytes) return f("Zelle: Wert zu groß.", 413, "TEILE_ZU_GROSS");
    const id = `${z.feld}\u0000${z.k}`;
    if (gesehen.has(id)) return f("Zelle doppelt übergeben.");
    gesehen.add(id);
    /* Frühe Grobprüfung (4.2): Beschäftigte ändern nur Zellen der eigenen Person. Die volle Prüfung macht die
       Schreibkette auf dem virtuellen Rumpf; diese hier kann nur strenger sein. */
    if (sitzung.rolle === "mitarbeiter" && (!sitzung.person || m[1] !== String(sitzung.person)))
      return f("Angaben anderer Personen ändern sich so nicht.", 403, "TEILE_FREMD");
  }
  return null;
}

/** Der eigene Betrieb in der Sicht: über die Kennung des gespeicherten eigenen Betriebs. */
export function sichtBetrieb(sicht, mandantId) {
  if (!sicht || !Array.isArray(sicht.mandanten)) return null;
  return sicht.mandanten.find((m) => m && typeof m === "object" && m.id === mandantId) || null;
}

/** Versionen aller Segmente der Sicht (2.3 „Fähigkeit"): Kernfelder und Monatsscherben. */
export function teileVersionen(sicht, mandantId) {
  return synchron(teileVersionenSchritte(sicht, mandantId));
}

/* W131 (Häppchen, lib/nachgeben.mjs): Versionen und Monatsinhalte auch als Schritte-Generator — `yield` bietet alle TAKT
   Einträge bzw. nach jedem Segment eine Pause an; dieselben Werte in derselben Reihenfolge. */
const MASKE = TAKT - 1;

/* Feste Werte (lib/fest.mjs: Teile eines geteilten Stands, sie ändern sich nie): Versionen werden einmal gerechnet
   und gemerkt (nur 32-Hex-Zeichen, nie mehr-MB-Strings). */
const VERSION_FEST = new WeakMap();
/** abwObj/LEER_FELD_SCHLUESSEL → WeakMap(erfObj/LEER_FELD_SCHLUESSEL → 32-Hex-Version). */
const MONAT_VERSION = new WeakMap();
const LEER_FELD_SCHLUESSEL = Object.freeze({});

/** 64-KB-Puffer für Streaming-SHA-256 (hält ein nachlaufendes High-Surrogate zurück, damit UTF-8 exakt identisch ist). */
function erstelleHashPuffer(h) {
  let puffer = "";
  return {
    schreibe(s) {
      puffer += s;
      if (puffer.length >= 65536) {
        const last = puffer.charCodeAt(puffer.length - 1);
        if (last >= 0xd800 && last <= 0xdbff) {
          h.update(puffer.slice(0, -1));
          puffer = puffer.slice(-1);
        } else {
          h.update(puffer);
          puffer = "";
        }
      }
    },
    beenden() {
      if (puffer) { h.update(puffer); puffer = ""; }
      return h.digest("hex").slice(0, 32);
    },
  };
}

/** Wie stabil(x), aber direkt gestreamt und kooperativ in Schritten mit TAKT-Yields (ohne großen Gesamtstring im Heap). */
function* stabilStreamSchritte(x, schreibe, z) {
  if (x === undefined) { schreibe("null"); return; }
  if (x === null || typeof x !== "object") { schreibe(/** @type {string} */ (JSON.stringify(x))); return; }
  if (Array.isArray(x)) {
    schreibe("[");
    for (let i = 0; i < x.length; i++) {
      if (i) schreibe(",");
      const e = x[i];
      if (e === undefined) schreibe("null");
      else if (e === null || typeof e !== "object") schreibe(/** @type {string} */ (JSON.stringify(e)));
      else yield* stabilStreamSchritte(e, schreibe, z);
      if ((++z.n & MASKE) === 0) yield;
    }
    schreibe("]");
    return;
  }
  const ks = Object.keys(x).sort();
  schreibe("{");
  let erst = true;
  for (let i = 0; i < ks.length; i++) {
    const k = ks[i];
    const v = x[k];
    if (v === undefined) continue;
    schreibe(erst ? `${JSON.stringify(k)}:` : `,${JSON.stringify(k)}:`);
    erst = false;
    if (v === null || typeof v !== "object") {
      schreibe(/** @type {string} */ (JSON.stringify(v)));
    } else if (!Array.isArray(v)) {
      const vks = Object.keys(v);
      let klein = vks.length <= 16;
      if (klein) {
        for (let j = 0; j < vks.length; j++) {
          const vv = v[vks[j]];
          if (vv !== null && typeof vv === "object") { klein = false; break; }
        }
      }
      if (klein) schreibe(stabil(v));
      else yield* stabilStreamSchritte(v, schreibe, z);
    } else {
      yield* stabilStreamSchritte(v, schreibe, z);
    }
    if ((++z.n & MASKE) === 0) yield;
  }
  schreibe("}");
}

function* versionAuchFestSchritte(x, z) {
  const fest = istFest(x) || istTiefGefroren(x);
  if (fest) {
    const gemerkt = VERSION_FEST.get(x);
    if (gemerkt !== undefined) return gemerkt;
  }
  const h = createHash("sha256");
  const p = erstelleHashPuffer(h);
  yield* stabilStreamSchritte(x, p.schreibe, z);
  const v = p.beenden();
  if (fest) VERSION_FEST.set(x, v);
  return v;
}

/** Streamt den stabilen Monatsinhalt { abweichungen: {…}, erfassung: {…} } direkt in SHA-256 (nur 32-Hex-Zeichen gemerkt). */
function* monatVersionSchritte(abwObj, erfObj, abwFest, erfFest, z) {
  const kAbw = abwObj === undefined ? LEER_FELD_SCHLUESSEL : abwObj;
  const kErf = erfObj === undefined ? LEER_FELD_SCHLUESSEL : erfObj;
  const kannMerken = abwFest && erfFest && typeof kAbw === "object" && kAbw !== null && typeof kErf === "object" && kErf !== null;
  if (kannMerken) {
    const sub = MONAT_VERSION.get(kAbw);
    if (sub) {
      const gemerkt = sub.get(kErf);
      if (gemerkt !== undefined) return gemerkt;
    }
  }
  const h = createHash("sha256");
  const p = erstelleHashPuffer(h);
  p.schreibe("{");
  for (let i = 0; i < ZELLFELDER_SORTIERT.length; i++) {
    const f = ZELLFELDER_SORTIERT[i];
    const obj = f === "abweichungen" ? abwObj : erfObj;
    p.schreibe(i ? `,${JSON.stringify(f)}:` : `${JSON.stringify(f)}:`);
    if (obj) yield* stabilStreamSchritte(obj, p.schreibe, z);
    else p.schreibe(LEER);
  }
  p.schreibe("}");
  const digest = p.beenden();
  if (kannMerken) {
    let sub = MONAT_VERSION.get(kAbw);
    if (!sub) { sub = new WeakMap(); MONAT_VERSION.set(kAbw, sub); }
    sub.set(kErf, digest);
  }
  return digest;
}

/* Der stabile Text eines Monatsinhalts { abweichungen: {…}, erfassung: {…} } ist die Folge der Zellfelder in sortierter
   Reihenfolge mit dem stabilen Text je Feld. */
const ZELLFELDER_SORTIERT = [...ZELLFELDER].sort();
const LEER = stabil({});

/** teileVersionen in Schritten (W131), gestreamt ohne große STABIL_TEIL-Strings im Heap. */
export function* teileVersionenSchritte(sicht, mandantId) {
  const m = sichtBetrieb(sicht, mandantId);
  if (!m) return {};
  const aus = {};
  const z = { n: 0 };
  for (const feld of Object.keys(m)) if (KERNFELDER.includes(feld)) { aus[`kern:${feld}`] = yield* versionAuchFestSchritte(m[feld], z); yield; }
  /* Dieselben Monate in derselben Folge wie monatsInhalte: erst die des ersten Zellfelds, dann neue des nächsten. */
  const quellen = new Map();
  const festJeFeld = new Map();
  const monate = [];
  const gesehen = new Set();
  for (const feld of ZELLFELDER) {
    const w = m[feld];
    if (!w || typeof w !== "object" || Array.isArray(w)) continue;
    const teile = monatsTeileMap(w);
    if (teile) {
      quellen.set(feld, teile);
      festJeFeld.set(feld, istFest(w) ? "feld" : "teil");
      for (const monat of teile.keys()) if (!gesehen.has(monat)) { gesehen.add(monat); monate.push(monat); }
      yield;
      continue;
    }
    const je = new Map();
    const ks = Object.keys(w);
    for (let i = 0; i < ks.length; i++) {
      if (((i + 1) & MASKE) === 0) yield;
      const k = ks[i];
      const monat = monatVon(k) || "ohne";
      let o = je.get(monat);
      if (!o) { o = {}; je.set(monat, o); }
      o[k] = w[k];
    }
    quellen.set(feld, je);
    festJeFeld.set(feld, false);
    for (const monat of je.keys()) if (!gesehen.has(monat)) { gesehen.add(monat); monate.push(monat); }
  }
  const abwMap = quellen.get("abweichungen");
  const erfMap = quellen.get("erfassung");
  const abwArt = festJeFeld.get("abweichungen") || false;
  const erfArt = festJeFeld.get("erfassung") || false;
  for (const monat of monate) {
    const abwObj = abwMap?.get(monat);
    const erfObj = erfMap?.get(monat);
    const abwFest = abwObj === undefined || abwArt === "feld" || (abwArt === "teil" && istTiefGefroren(abwObj));
    const erfFest = erfObj === undefined || erfArt === "feld" || (erfArt === "teil" && istTiefGefroren(erfObj));
    aus[`${mandantId}::${monat}`] = yield* monatVersionSchritte(abwObj, erfObj, abwFest, erfFest, z);
    yield;
  }
  return aus;
}

/** Monat → { abweichungen: {…}, erfassung: {…} } aus der Sicht (nur die Zellfelder). In Schritten (W131). */
function* monatsInhalte(m, nur = null, nurFelder = ZELLFELDER) {
  const je = new Map();
  if (nur && nur.size === 0) return je;
  /* W16B-3: Einzelmonat (JJJJ-MM) direkt per Zeichencode vergleichen — vermeidet monatVon-Slice-Allokation je Schlüssel. */
  const einzel = nur && nur.size === 1 ? nur.values().next().value : null;
  const direkt = typeof einzel === "string" && /^\d{4}-\d{2}$/.test(einzel) ? einzel : null;
  const c0 = direkt ? direkt.charCodeAt(0) : 0, c1 = direkt ? direkt.charCodeAt(1) : 0;
  const c2 = direkt ? direkt.charCodeAt(2) : 0, c3 = direkt ? direkt.charCodeAt(3) : 0;
  const c4 = direkt ? direkt.charCodeAt(4) : 0, c5 = direkt ? direkt.charCodeAt(5) : 0;
  const c6 = direkt ? direkt.charCodeAt(6) : 0;
  let z = 0;
  for (const feld of nurFelder) {
    const w = m[feld];
    if (!w || typeof w !== "object" || Array.isArray(w)) continue;
    const ks = Object.keys(w);
    for (let i = 0; i < ks.length; i++) {
      if ((++z & MASKE) === 0) yield;
      const k = ks[i];
      let monat;
      if (direkt) {
        const p = k.indexOf("|");
        if (p < 0 || k.length < p + 8) continue;
        if (k.charCodeAt(p + 1) !== c0 || k.charCodeAt(p + 2) !== c1 || k.charCodeAt(p + 3) !== c2
          || k.charCodeAt(p + 4) !== c3 || k.charCodeAt(p + 5) !== c4 || k.charCodeAt(p + 6) !== c5
          || k.charCodeAt(p + 7) !== c6) continue;
        monat = direkt;
      } else {
        monat = monatVon(k) || "ohne";
        if (nur && !nur.has(monat)) continue;
      }
      if (!je.has(monat)) je.set(monat, Object.fromEntries(ZELLFELDER.map((f) => [f, {}])));
      je.get(monat)[feld][k] = w[k];
    }
  }
  return je;
}

/** Versionen nur der berührten Segmente (Antwort 200). */
export function beruehrteVersionen(sicht, mandantId, beruehrt) {
  return synchron(beruehrteVersionenSchritte(sicht, mandantId, beruehrt));
}

/** beruehrteVersionen in Schritten (W131): Streaming-SHA-256 mit MONAT_VERSION-Cache (ohne STABIL_TEIL-Strings). */
export function* beruehrteVersionenSchritte(sicht, mandantId, beruehrt) {
  const m = sichtBetrieb(sicht, mandantId);
  if (!m) return {};
  const aus = {};
  const z = { n: 0 };
  for (const feld of beruehrt.kern) {
    const h = createHash("sha256");
    const p = erstelleHashPuffer(h);
    yield* stabilStreamSchritte(m[feld], p.schreibe, z);
    aus[`kern:${feld}`] = p.beenden();
    yield;
  }
  const monate = new Set(beruehrt.monate);
  if (!monate.size) return aus;
  const teilMaps = new Map();
  const festJeFeld = new Map();
  const fehlendeFelder = [];
  for (const feld of ZELLFELDER) {
    const w = m[feld];
    if (!w || typeof w !== "object" || Array.isArray(w)) continue;
    const teile = monatsTeileMap(w);
    if (!teile) { fehlendeFelder.push(feld); continue; }
    teilMaps.set(feld, teile);
    festJeFeld.set(feld, istFest(w) ? "feld" : "teil");
  }
  const inhalte = fehlendeFelder.length ? yield* monatsInhalte(m, monate, fehlendeFelder) : null;
  const abwTeile = teilMaps.get("abweichungen");
  const erfTeile = teilMaps.get("erfassung");
  const abwArt = festJeFeld.get("abweichungen") || false;
  const erfArt = festJeFeld.get("erfassung") || false;
  for (const monat of monate) {
    const abwObj = abwTeile ? abwTeile.get(monat) : inhalte?.get(monat)?.abweichungen;
    const erfObj = erfTeile ? erfTeile.get(monat) : inhalte?.get(monat)?.erfassung;
    const abwFest = abwObj === undefined || abwArt === "feld" || (abwArt === "teil" && istTiefGefroren(abwObj));
    const erfFest = erfObj === undefined || erfArt === "feld" || (erfArt === "teil" && istTiefGefroren(erfObj));
    aus[`${mandantId}::${monat}`] = yield* monatVersionSchritte(abwObj, erfObj, abwFest, erfFest, z);
    yield;
  }
  return aus;
}

/**
 * Wendet ein (formgeprüftes) Delta auf die Sicht an (2.3 Schritte 4–6).
 * Ein einziger Konflikt → alles oder nichts: { konflikt } ohne virtuellen Rumpf.
 * Sonst { virtuell, beruehrt }: die Sicht mit dem eigenen Betrieb ⊕ Δ. Die Sicht selbst bleibt unverändert.
 * @param {any} sicht       bestandFuerAntwort(gespeichert, sitzung)
 * @param {string} mandantId Kennung des eigenen Betriebs (aus dem gespeicherten Stand, nie aus dem Rumpf)
 * @param {any} delta
 */
export function teileAnwenden(sicht, mandantId, delta) {
  const m = sichtBetrieb(sicht, mandantId);
  if (!m) return { fehlt: true };
  const konfliktKern = [];
  const konfliktZellen = [];
  const neu = { ...m };
  const beruehrt = { kern: [], monate: [] };
  for (const [feld, t] of Object.entries(delta.kern || {})) {
    const aktuell = m[feld];
    /* Basis passt, oder der Wert ist schon der aktuelle (Wiederholung ohne Wirkung). */
    const aktVer = version(aktuell);
    if (t.basis !== aktVer && !gleich(t.wert, aktuell)) {
      konfliktKern.push({ feld, aktuell: aktuell === undefined ? null : aktuell, version: aktVer });
      continue;
    }
    neu[feld] = t.wert;
    beruehrt.kern.push(feld);
  }
  const monate = new Set();
  const kopiert = new Set();
  for (const z of delta.zellen || []) {
    const quelle = m[z.feld] && typeof m[z.feld] === "object" && !Array.isArray(m[z.feld]) ? m[z.feld] : {};
    const aktuell = Object.prototype.hasOwnProperty.call(quelle, z.k) ? quelle[z.k] : undefined;
    const sAkt = stabil(aktuell === undefined ? null : aktuell);
    const sAlt = stabil(z.alt === undefined ? null : z.alt);
    const sNeu = stabil(z.neu === undefined ? null : z.neu);
    if (sAlt !== sAkt && sNeu !== sAkt) {
      konfliktZellen.push({ feld: z.feld, k: z.k, aktuell: aktuell === undefined ? null : aktuell });
      continue;
    }
    if (sNeu === sAkt) continue;
    if (!kopiert.has(z.feld)) { neu[z.feld] = { ...quelle }; kopiert.add(z.feld); }
    if (z.neu === null) delete neu[z.feld][z.k];
    else neu[z.feld][z.k] = z.neu;
    monate.add(z.k.split("|")[1].slice(0, 7));
  }
  /* Einträge (CENTRIC_ANTRAG_SEGMENTWEISE): je Kennung gegen den erwarteten Stand genau dieses Eintrags. Passt `alt`, wird
     angelegt (vorn), ersetzt (an Ort und Stelle) oder entfernt; steht der Eintrag schon auf `neu`, ist es eine Wiederholung
     ohne Wirkung. Sonst hat inzwischen jemand anderes diesen Eintrag geändert: Konflikt mit dem aktuellen Eintrag. */
  const konfliktEintraege = [];
  for (const [feld, liste] of Object.entries(delta.eintraege || {})) {
    let ziel = Array.isArray(m[feld]) ? m[feld] : [];
    const index = new Map();
    /** @type {Set<string> | null} */
    let duplikate = null;
    const indexAufbauen = (arr) => {
      index.clear();
      duplikate = null;
      for (let j = 0; j < arr.length; j++) {
        const x = arr[j];
        if (!x || typeof x !== "object" || typeof x.id !== "string") continue;
        if (!index.has(x.id)) index.set(x.id, j);
        else { if (!duplikate) duplikate = new Set(); duplikate.add(x.id); }
      }
    };
    indexAufbauen(ziel);
    let kopie = null;
    /** Neue Einträge (unshift-Reihenfolge: zuletzt eingefügter steht am Ende, beim Zusammenbauen rückwärts vorn angefügt). */
    const kopf = [];
    const geloescht = new Set();
    const geseheneIds = new Set();
    const flushen = () => {
      if (!kopf.length && !geloescht.size) return;
      const basis = kopie || ziel;
      const neuListe = [];
      for (let j = kopf.length - 1; j >= 0; j--) neuListe.push(kopf[j]);
      for (let j = 0; j < basis.length; j++) if (!geloescht.has(j)) neuListe.push(basis[j]);
      kopf.length = 0;
      geloescht.clear();
      kopie = neuListe;
      ziel = kopie;
      indexAufbauen(kopie);
    };
    for (const z of liste) {
      if (geseheneIds.has(z.id)) flushen();
      geseheneIds.add(z.id);
      const i = index.has(z.id) ? index.get(z.id) : -1;
      const aktuell = i >= 0 ? ziel[i] : null;
      const sAkt = stabil(aktuell === undefined ? null : aktuell);
      const sAlt = stabil(z.alt === undefined ? null : z.alt);
      const sNeu = stabil(z.neu === undefined ? null : z.neu);
      if (sAlt !== sAkt) {
        if (sNeu !== sAkt) konfliktEintraege.push({ feld, id: z.id, aktuell });
        continue;
      }
      if (sNeu === sAkt) continue;
      if (!kopie) { kopie = ziel.slice(); ziel = kopie; }
      if (z.neu === null) {
        if (duplikate && duplikate.has(z.id)) {
          flushen();
          const idx = index.has(z.id) ? index.get(z.id) : -1;
          if (idx >= 0) { kopie.splice(idx, 1); indexAufbauen(kopie); }
        } else {
          geloescht.add(i);
          index.delete(z.id);
        }
      } else if (i >= 0) {
        kopie[i] = z.neu;
        if (!z.neu || typeof z.neu !== "object" || z.neu.id !== z.id) {
          flushen();
          indexAufbauen(kopie);
        }
      } else {
        kopf.push(z.neu);
        if (z.neu && typeof z.neu === "object" && typeof z.neu.id === "string" && z.neu.id !== z.id) flushen();
      }
    }
    if (kopf.length || geloescht.size) flushen();
    if (kopie) neu[feld] = kopie;
    if (!beruehrt.kern.includes(feld)) beruehrt.kern.push(feld);
  }
  /* Anhänge (T-04): nur anhängen — neue Kennungen vorn in der angegebenen Reihenfolge, bekannte Kennungen ignoriert, nie ein
     Konflikt; danach die Kappung am Ende (allein hier). Nichts Bestehendes wird verändert. Die Kennung des Anhangs zählt gegen
     das, was die Sicht der Rolle zeigt (Voll-Rollen sehen das ganze Feld). */
  for (const [feld, liste] of Object.entries(delta.anhaengen || {})) {
    const ziel = Array.isArray(m[feld]) ? m[feld] : [];
    const da = new Set();
    for (const x of ziel) if (x && typeof x === "object" && x.id !== undefined && x.id !== null) da.add(String(x.id));
    const neue = [];
    for (const x of liste) { if (da.has(x.id)) continue; da.add(x.id); neue.push(x); }
    if (!neue.length) continue;
    neu[feld] = [...neue, ...ziel].slice(0, ANHANG_GRENZEN.behalten);
  }
  if (konfliktKern.length || konfliktZellen.length || konfliktEintraege.length)
    return { konflikt: { kern: konfliktKern, zellen: konfliktZellen, ...(konfliktEintraege.length ? { eintraege: konfliktEintraege } : {}) } };
  beruehrt.monate = [...monate].sort();
  return { virtuell: { ...sicht, mandanten: sicht.mandanten.map((x) => (x === m ? neu : x)) }, beruehrt };
}

/* ---------------------------------------------------------------------------
   Wiederholschutz (2.3 Schritt 7, Review PR #224)

   Dieselbe Anfragekennung DERSELBEN SITZUNG mit DEMSELBEN Rumpf bekommt die
   gespeicherte Antwort, ohne neu zu schreiben. Derselbe Schlüssel mit einem
   ANDEREN Rumpf ist ein Fehler des Absenders (422 ANFRAGE_WIEDERVERWENDET) —
   nie ein stilles „schon erledigt", sonst ginge die zweite Änderung verloren.

   Der Vermerk liegt in der Ablage, unter derselben Raumsperre direkt nach dem
   Speichern geschrieben: Er überlebt einen Neustart (sonst ginge eine
   Wiederholung nach fremdem Zurücksetzen — A null→F, B F→null, A wiederholt —
   über den Erwartungswert wieder durch, ABA).

   Schlüssel: teilanfrage:<raum>:<Sitzung>:<Zeit>:<Anfrage> — Sitzung und
   Anfrage gehasht, die Zeit (Basis 36) im Namen. Ablauf und Zählung kommen so
   allein aus dem Verzeichnis, ohne eine Datei zu lesen.

   Begrenzt (Review Delta #224, Befund 1): höchstens GRENZEN.jeSitzung
   gültige Vermerke je Sitzung und GRENZEN.jeRaum je Raum. Ist eine Grenze
   erreicht, wird eine NEUE Anfrage mit Kennung abgewiesen (429
   TEILANFRAGEN_VOLL, nichts geschrieben) — es wird nie ein gültiger Vermerk
   verdrängt, denn ein verdrängter Vermerk könnte eine doppelte Anwendung
   zulassen. Nur Abgelaufenes wird entfernt: das der eigenen Sitzung unter der
   Sperre (höchstens jeSitzung Einträge), der Rest des Raums AUSSERHALB der
   Sperre, höchstens GRENZEN.aufraeumenJeLauf je Lauf, höchstens alle zehn
   Minuten je Raum.

   Grenzen der Wirkung: gemerkt wird nur ein Erfolg, GRENZEN.frist lang, je
   Sitzung. Eine Wiederholung aus einer ANDEREN Sitzung (auch nach erneutem
   Anmelden, etwa aus einem Offline-Puffer — Auflage für WP-48.5), nach
   Ablauf oder mit neuer Kennung prüft nur die Erwartungswerte. Bricht der
   Prozess genau zwischen Speichern und Vermerk ab, fehlt der Vermerk.
   --------------------------------------------------------------------------- */
export const TEILANFRAGE_PRAEFIX = "teilanfrage:";
/** Veränderbar nur für Prüfungen (wie schutz.mjs GRENZEN). */
export const TEILANFRAGE_GRENZEN = { frist: 24 * 60 * 60 * 1000, jeSitzung: 200, jeRaum: 20000, aufraeumenJeLauf: 500, aufraeumenAbstand: 10 * 60 * 1000 };
const aufgeraeumt = new Map();
const AUFGERAEUMT_MAX = 5000;

const h = (s, n) => createHash("sha256").update(s).digest("hex").slice(0, n);
const sitzungsPraefix = (raum, sitzungsKennung) => `${TEILANFRAGE_PRAEFIX}${raum}:${h(`s|${sitzungsKennung}`, 32)}:`;
const anfrageTeil = (sitzungsKennung, anfrage) => h(`${sitzungsKennung}|${anfrage}`, 40);
const ZEITSTELLEN = 10;
/** Aus dem Schlüsselnamen: { zeit, anfrage } oder null. */
function zerlege(schluessel) {
  const m = /:([0-9a-z]{10}):([0-9a-f]{40})$/.exec(schluessel);
  return m ? { zeit: parseInt(m[1], 36), anfrage: m[2] } : null;
}
const gueltig = (e, jetzt) => !!e && jetzt - e.zeit <= TEILANFRAGE_GRENZEN.frist;

/** Abdruck des Rumpfs ohne die Anfragekennung (stabil, formgeprüft — also begrenzt tief). */
export const rumpfAbdruck = (r) => version({ ...r, anfrage: undefined });

/**
 * Unter der Raumsperre, vor dem Schreiben.
 * @returns {Promise<{ frei: true } | { gleich: true, antwort: any } | { gleich: false } | { voll: "sitzung"|"raum" }>}
 */
export async function anfragePruefen(store, raum, sitzungsKennung, anfrage, abdruck, jetzt = Date.now()) {
  if (!anfrage || !sitzungsKennung) return { frei: true };
  const praefix = sitzungsPraefix(raum, sitzungsKennung);
  const teil = anfrageTeil(sitzungsKennung, anfrage);
  const { blobs } = await store.list({ prefix: praefix });
  let eigene = 0;
  for (const b of blobs) {
    const e = zerlege(b.key);
    if (!gueltig(e, jetzt)) { await store.delete(b.key).catch(() => {}); continue; }
    if (e.anfrage === teil) {
      const v = await store.get(b.key, { type: "json" });
      /* Unlesbarer Vermerk zur selben Kennung: fail-closed wie „anderer Inhalt" (nie neu anwenden). */
      return v && typeof v === "object" && v.abdruck === abdruck ? { gleich: true, antwort: v.antwort } : { gleich: false };
    }
    eigene++;
  }
  if (eigene >= TEILANFRAGE_GRENZEN.jeSitzung) return { voll: "sitzung" };
  const raumListe = await store.list({ prefix: `${TEILANFRAGE_PRAEFIX}${raum}:` });
  let imRaum = 0;
  for (const b of raumListe.blobs) if (gueltig(zerlege(b.key), jetzt)) imRaum++;
  if (imRaum >= TEILANFRAGE_GRENZEN.jeRaum) return { voll: "raum" };
  return { frei: true };
}

/** Unter der Raumsperre, direkt nach dem erfolgreichen Schreiben. */
export async function anfrageMerken(store, raum, sitzungsKennung, anfrage, abdruck, antwortDaten, jetzt = Date.now()) {
  if (!anfrage || !sitzungsKennung) return;
  const schluessel = `${sitzungsPraefix(raum, sitzungsKennung)}${jetzt.toString(36).padStart(ZEITSTELLEN, "0")}:${anfrageTeil(sitzungsKennung, anfrage)}`;
  await store.setJSON(schluessel, { abdruck, antwort: antwortDaten });
}

/** AUSSERHALB der Raumsperre: Abgelaufenes des Raums wegräumen, begrenzt je Lauf. Gibt die Zahl der entfernten zurück. */
export async function anfragenAufraeumen(store, raum, jetzt = Date.now()) {
  if (jetzt - (aufgeraeumt.get(raum) || 0) < TEILANFRAGE_GRENZEN.aufraeumenAbstand) return 0;
  aufgeraeumt.delete(raum);
  if (aufgeraeumt.size >= AUFGERAEUMT_MAX) {
    for (const [k, t] of aufgeraeumt) if (jetzt - t >= TEILANFRAGE_GRENZEN.aufraeumenAbstand) aufgeraeumt.delete(k);
    while (aufgeraeumt.size >= AUFGERAEUMT_MAX) aufgeraeumt.delete(aufgeraeumt.keys().next().value);
  }
  aufgeraeumt.set(raum, jetzt);
  let weg = 0;
  try {
    const { blobs } = await store.list({ prefix: `${TEILANFRAGE_PRAEFIX}${raum}:` });
    for (const b of blobs) {
      if (weg >= TEILANFRAGE_GRENZEN.aufraeumenJeLauf) break;
      if (!gueltig(zerlege(b.key), jetzt)) { await store.delete(b.key).catch(() => {}); weg++; }
    }
  } catch { /* nächstes Mal */ }
  return weg;
}
