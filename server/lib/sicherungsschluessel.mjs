/* ==========================================================================
   SICHERUNGSSCHLÜSSEL: WIDERRUF, VERMERK, GRENZEN (SI-P1, Betreiberentscheidung 2026-11-07)

   Drei Dinge, die zusammengehören:

   1. ENDGÜLTIGER WIDERRUF. Ein Sicherungsschlüssel (`sk:<hash>`) gilt nur, solange sein Ersteller die Leitung
      seines Betriebs ist (arbeitssitzung.mjs, sicherungsschluesselPruefen). Wird er aus einem Grund widerrufen, der
      an einem Zustand der Welt hängt (Passwort geändert, Sicherheitsreset, Konto oder Zugang gesperrt, Ersteller
      ausgetreten oder herabgestuft), schreibt dieses Modul zuerst einen WIDERRUFSVERMERK (`skw:<hash>`) und löscht
      dann den Schlüssel. Der Vermerk bleibt bis zum ursprünglichen Ablauf des Schlüssels liegen. Er ist der Grund, warum
      ein widerrufener Schlüssel nie wieder aufleben kann, auch wenn der Zugang entsperrt, die Personalliste oder ein
      früherer Kontostand zurückgespielt oder ein gelöschter Datensatz wieder angelegt wird: Wer einen Schlüssel
      vorlegt, für den ein Vermerk besteht, wird abgewiesen, gleichgültig, was der Schlüsseldatensatz sagt.

   2. ERKENNBARER FEHLER. Eine Sicherungsautomatisierung, deren Schlüssel widerrufen wurde, bekommt eine eindeutige
      Antwort (401 mit Grund), nicht das stumme „nicht angemeldet" eines unbekannten Tokens. Der Vermerk enthält nur
      Grund, Zeit und Ablauf, nie den Schlüssel selbst. Er ist nur mit dem richtigen Schlüssel auffindbar (Hashwert),
      verrät also einem Außenstehenden nichts. Die Liste der Leitung zeigt widerrufene Schlüssel mit Grund.

   3. GRENZEN. Standardlaufzeit 90 Tage, Höchstlaufzeit 180 Tage (bis 14.12.2026: 365; Betreiberentscheidung 9 vom
      15.12.2026), höchstens fünf gleichzeitig aktive Schlüssel je Betrieb. Die Verkürzung gilt nur für NEUE Schlüssel:
      Ein bestehender behält seinen Ablauf (Übergang), damit keine laufende Sicherung ohne Vorwarnung abbricht. Wann
      welcher Schlüssel abläuft und wann zu erneuern ist, liefert sicherungsschluessel-ablauf.mjs.

   Diese Datei kennt keine Rolle und keinen Endpunkt. Sie ist ohne Abhängigkeit von accounts.mjs, damit accounts.mjs sie
   einbinden kann (kein Importkreis, wie bei feedwiderruf.mjs).
   ========================================================================== */

import { createHash } from "node:crypto";
import { sitzungsSpeicher } from "./sitzungen.mjs";
import { dauerhaftUnlesbar } from "./konten.mjs";
import { bindungErneuern } from "./schluesselepoche.mjs";

export const SK_STANDARD_TAGE = 90;
export const SK_HOECHST_TAGE = 180;
/** Die Höchstlaufzeit bis 14.12.2026. Schlüssel, die damit angelegt wurden, laufen weiter bis zu ihrem Ablauf; nur noch
    für die Dauer eines Vermerks zu einem Schlüssel ohne lesbaren Ablauf (er darf nicht kürzer leben als der Schlüssel). */
export const SK_FRUEHERE_HOECHST_TAGE = 365;
export const SK_HOECHSTZAHL = 5;
/** Ein Vermerk überlebt den Schlüssel um nichts; sicherheitshalber ein Tag Zuschlag gegen Uhrabweichungen. */
const VERMERK_ZUSCHLAG = 24 * 3600 * 1000;

const hash = (s) => createHash("sha256").update(String(s)).digest("hex");

/** Der Raumindex: Welche Schlüssel gehören zu einem Raum? Damit sucht der Abgleich nach einer Änderung nicht in allen
    Räumen (`sk:` ist global). Der Wert trägt den Raum, damit die Raumlöschung ihn mitnimmt. */
export const raumIndex = (raum, hashHex) => `skraum:${raum}:${hashHex}`;

/** Die verständliche Warnung, die vor einer Passwortänderung oder einem Sicherheitsreset erscheinen muss. */
export const SK_WARNUNG_PASSWORT =
  "Wenn du dein Passwort änderst oder die Sicherheit deines Kontos zurücksetzt, enden alle Sicherungsschlüssel, "
  + "die du angelegt hast, dauerhaft. Automatische Sicherungen, die so einen Schlüssel benutzen, fallen dann aus, "
  + "bis du einen neuen Schlüssel einrichtest. Alte Schlüssel werden nie wieder gültig.";

/** Verständliche Texte zu den Gründen, wie sie in Liste und Antwort erscheinen. */
const GRUND_TEXT = {
  "passwort-geaendert": "Das Passwort des Erstellers wurde geändert.",
  "sicherheitsreset": "Die Sicherheit des Kontos des Erstellers wurde zurückgesetzt.",
  "konto-gesperrt": "Das Konto des Erstellers wurde gesperrt.",
  "zugang-gesperrt": "Der Zugang des Erstellers wurde gesperrt.",
  "von-der-leitung-widerrufen": "Die Leitung hat den Schlüssel widerrufen.",
  "ersteller-berechtigung": "Der Ersteller ist nicht mehr Leitung dieses Betriebs.",
  "ablage-wiederhergestellt": "Die Daten wurden aus einer Sicherung wiederhergestellt. Danach gilt kein früherer "
    + "Sicherungsschlüssel mehr; eine Leitung muss einen neuen anlegen.",
  "ohne-epoche": "Der Schlüssel stammt aus der Zeit vor dem Wiederherstellungsschutz und muss neu angelegt werden.",
  "vorzeitig-abgeloest": "Der Schlüssel wurde durch einen neueren, geprüften Schlüssel ersetzt und vorzeitig beendet.",
};
export const widerrufText = (grund) =>
  GRUND_TEXT[String(grund)] || "Der Ersteller darf den Schlüssel nicht mehr haben.";

/** Gründe, die die Prüfung (sicherungsschluesselPruefen) liefert, auf einen der festen Texte abgebildet. */
export function grundAusPruefung(g) {
  const s = String(g || "");
  if (s === "sk-epoche") return "passwort-geaendert";
  if (s === "sk-account-status") return "konto-gesperrt";
  if (s === "sk-zugang-gesperrt") return "zugang-gesperrt";
  if (s === "sk-wiederherstellung") return "ablage-wiederhergestellt";
  if (s === "sk-ohne-epoche") return "ohne-epoche";
  return "ersteller-berechtigung";
}

/**
 * Einen Schlüsseldatensatz widerrufen: erst der Vermerk, dann das Löschen. Scheitert das Löschen, schützt der Vermerk
 * trotzdem. Scheitert der Vermerk, wird trotzdem gelöscht (schützt vor dem Hauptweg der Wiederbelebung) und `"ohne-vermerk"` gemeldet.
 * @param {string} schluessel  der Ablageschlüssel `sk:<hash>`
 * @param {any} sk  der Datensatz
 * @param {string} grund
 * @param {{ablage?: any, jetzt?: () => number}} [o]
 * @returns {Promise<false|"voll"|"ohne-vermerk"|"ohne-bindung">}  `"voll"`: Vermerk steht (und der Schlüssel ist gelöscht oder durch den Vermerk gesperrt);
 *   `"ohne-vermerk"`: gelöscht, aber der Vermerk konnte nicht geschrieben werden; `false`: weder noch
 */
export async function schluesselWiderrufen(schluessel, sk, grund, { ablage = null, jetzt = Date.now } = {}) {
  if (typeof schluessel !== "string" || !schluessel.startsWith("sk:")) return false;
  const a = ablage || sitzungsSpeicher();
  const bis = Number(sk && sk.bis);
  const vermerk = {
    bestand: sk && typeof sk.bestand === "string" ? sk.bestand : null,
    mandantId: sk && typeof sk.mandantId === "string" ? sk.mandantId : null,
    grund: String(grund || "ersteller-berechtigung").slice(0, 40),
    am: new Date(jetzt()).toISOString(),
    angelegt: sk && typeof sk.angelegt === "string" ? sk.angelegt : null,
    ersteller: sk && sk.ersteller && typeof sk.ersteller.name === "string" ? sk.ersteller.name.slice(0, 80) : null,
    /* Der Zweck, damit die Ablaufüberwachung (sicherungsschluessel-ablauf.mjs) das Ende eines einmaligen Schlüssels nicht
       als Unterbrechung einer Sicherung liest. Ältere Vermerke haben ihn nicht (dann zählen sie wie ein wiederkehrender). */
    zweck: sk && typeof sk.zweck === "string" ? sk.zweck.slice(0, 40) : null,
    /* Bis dahin ist der Vermerk nötig; danach wäre auch ein wieder aufgetauchter Schlüssel abgelaufen. */
    bis: Number.isFinite(bis) ? bis + VERMERK_ZUSCHLAG : jetzt() + (SK_FRUEHERE_HOECHST_TAGE + 1) * 86400000,
  };
  /* Zuerst die Bindung außerhalb der Ablage erneuern (schluesselepoche.mjs): Eine Kopie der Ablage von vor diesem
     Widerruf passt danach nicht mehr und wird als Wiederherstellung erkannt, samt neuer Epoche. Ohne das brächte das
     Zurückspielen einer solchen Kopie den Schlüssel und das Fehlen seines Vermerks zurück. Gibt es noch keine Epoche,
     gilt ohnehin kein Schlüssel. Misslingt es, wird trotzdem widerrufen, aber nicht als vollständig gemeldet. */
  let gebunden = true;
  try { await bindungErneuern({ ablage: a, nurWennVorhanden: true }); } catch { gebunden = false; }
  let vermerkt = true;
  try {
    await a.setJSON(`skw:${schluessel.slice(3)}`, vermerk);
  } catch { vermerkt = false; }
  /* Gelöscht wird auch ohne Vermerk: Schon das Löschen schützt vor dem Hauptweg der Wiederbelebung (zurückgespielter
     Zustand ohne den Schlüsseldatensatz). Fehlt der Vermerk, wird das als Fehler gemeldet. */
  const weg = await a.delete(schluessel).then(() => true, () => false);
  if (sk && typeof sk.bestand === "string") await a.delete(raumIndex(sk.bestand, schluessel.slice(3))).catch(() => {});
  if (!weg && !vermerkt) return false;
  if (!vermerkt) return "ohne-vermerk";
  return gebunden ? "voll" : "ohne-bindung";
}

/**
 * Den Vermerk zu einem vorgelegten Schlüssel (dem Rohwert, wie ihn der Aufrufer hat) lesen.
 * @param {string} roh
 * @param {{ablage?: any, jetzt?: () => number}} [o]
 * @returns {Promise<{grund: string, am: string, text: string}|null>}
 *   `null`: kein Vermerk (oder abgelaufen oder nicht lesbar: dann gilt, was der Schlüsseldatensatz sagt).
 */
export async function widerrufsVermerk(roh, { ablage = null, jetzt = Date.now } = {}) {
  if (!roh || typeof roh !== "string") return null;
  const a = ablage || sitzungsSpeicher();
  const v = await a.get(`skw:${hash(roh)}`, { type: "json" }).catch(() => null);
  if (!v || typeof v !== "object") return null;
  if (Number.isFinite(v.bis) && v.bis < jetzt()) return null;
  return { grund: String(v.grund || ""), am: String(v.am || ""), text: widerrufText(v.grund) };
}

/**
 * Alle Schlüssel widerrufen, auf die das Prädikat passt. Findet sie über die Liste `sk:` (die Schlüssel sind wenige).
 * Fehler stören den Aufrufer nicht (die Prüfung beim Gebrauch widerruft ohnehin), werden aber gezählt.
 * @param {(sk: any) => (boolean|Promise<boolean>)} passt
 * @param {string} grund
 * @param {{ablage?: any, jetzt?: () => number, beschaedigteUebergehen?: boolean}} [o]  dauerhaft unlesbare Schlüssel (sie
 *   gelten nicht) zählen dann nicht als Fehler
 * @returns {Promise<{widerrufen: number, fehler: number}>}
 */
export async function schluesselWiderrufenWenn(passt, grund, { ablage = null, jetzt = Date.now, beschaedigteUebergehen = false } = {}) {
  const a = ablage || sitzungsSpeicher();
  let widerrufen = 0;
  let fehler = 0;
  let blobs;
  try {
    ({ blobs } = await a.list({ prefix: "sk:" }));
  } catch { return { widerrufen, fehler: 1 }; }
  for (const b of blobs) {
    let gelesen = false;
    try {
      const sk = await a.get(b.key, { type: "json" });
      gelesen = true;
      if (!sk || !(await passt(sk))) continue;
      const r = await schluesselWiderrufen(b.key, sk, grund, { ablage: a, jetzt });
      if (r) widerrufen++;
      if (r !== "voll") fehler++;
    } catch (e) { if (gelesen || !(beschaedigteUebergehen && dauerhaftUnlesbar(e))) fehler++; }
  }
  return { widerrufen, fehler };
}

/** Die Schlüssel, die ein Konto angelegt hat (Ersteller-Art „konto"). */
export const schluesselDesKontos = (accountId) => (sk) =>
  !!sk && !!sk.ersteller && sk.ersteller.art === "konto" && sk.ersteller.accountId === accountId;

/** Die Schlüssel, die diese Zugänge (Prüfsummen) angelegt haben (Ersteller-Art „code"). */
export const schluesselDerZugaenge = (konten) => (sk) =>
  !!sk && !!sk.ersteller && sk.ersteller.art === "code" && konten.has(sk.ersteller.konto);

/**
 * Wie viele aktive Schlüssel hat das Konto? Für die Warnung vor einer Passwortänderung. Gezählt wird, was ein
 * Schlüssel des Kontos ist und noch nicht abgelaufen; ob der Ersteller gerade noch Leitung ist, prüft der Gebrauch.
 * @param {string} accountId
 * @param {{ablage?: any, jetzt?: () => number}} [o]
 * @returns {Promise<{anzahl: number, warnung: string|null}>}
 */
export async function schluesselDesKontosZaehlen(accountId, { ablage = null, jetzt = Date.now } = {}) {
  const a = ablage || sitzungsSpeicher();
  let anzahl = 0;
  const gehoert = schluesselDesKontos(accountId);
  try {
    const { blobs } = await a.list({ prefix: "sk:" });
    for (const b of blobs) {
      const sk = await a.get(b.key, { type: "json" }).catch(() => null);
      if (gehoert(sk) && Number(sk.bis) >= jetzt()) anzahl++;
    }
  } catch { /* nicht zählbar: die Warnung erscheint trotzdem */ }
  return { anzahl, warnung: SK_WARNUNG_PASSWORT };
}

/* ==========================================================================
   UMFANG UND ZWECK (Nr. 46)

   Ein Schlüssel trägt seinen Umfang und seinen Zweck. Umfang „betrieb": die Vollausgabe im Katalog der Leitung
   (sicherungen.mjs EXPORT_PERSON.leitung). Umfang „personal": zusätzlich die Personaldaten (Katalog „sicherung");
   nur ausdrücklich gewählt, nur mit einem Zweck aus SK_ZWECKE und nur mit frischem zweitem Faktor (daten.mjs).
   Ohne Angabe entsteht ein Schlüssel im Umfang „betrieb" für die Datensicherung — so legen bestehende Werkzeuge und
   Skripte, die nur `tage` schicken, weiter Schlüssel an. Schlüssel aus der Zeit davor (ohne `umfang`) behalten ihren
   Umfang bis zum Ablauf, damit laufende Sicherungen nicht ausfallen; die Liste weist sie aus.
   Die Laufzeit richtet sich nach dem Zweck: wiederkehrende Abrufe länger, einmalige kurz.
   ========================================================================== */
export const SK_UMFAENGE = Object.freeze(["betrieb", "personal"]);
export const SK_ZWECKE = Object.freeze({
  datensicherung: Object.freeze({ umfang: "betrieb", hoechstTage: SK_HOECHST_TAGE, wiederkehrend: true, technischeSicherung: true, freigabePflicht: false, text: "Datensicherung" }),
  lohnabrechnung: Object.freeze({ umfang: "personal", hoechstTage: 90, wiederkehrend: true, technischeSicherung: false, freigabePflicht: true, text: "Regelmäßige Lohnabrechnung" }),
  anbieterwechsel: Object.freeze({ umfang: "personal", hoechstTage: 14, wiederkehrend: false, technischeSicherung: false, freigabePflicht: true, text: "Wechsel des Lohn- oder Personalsystems" }),
  einzelfall: Object.freeze({ umfang: "personal", hoechstTage: 7, wiederkehrend: false, technischeSicherung: false, freigabePflicht: true, text: "Einmaliger Export (Anlass angeben)" }),
});

/** W35-31: Nur genuine technische Sicherungsschlüssel (`zweck === "datensicherung"`) gelten als `technische_sicherung`.
 *  Kundenexport-Schlüssel (`anbieterwechsel`, `einzelfall`, `lohnabrechnung`, Altbestand ohne Zweck) durchlaufen die W35-31-Freigabe.
 *  @param {any} sk
 *  @returns {boolean} */
export const skIstTechnischeSicherung = (sk) =>
  Boolean(sk && sk.nurSicherung === true && sk.zweck === "datensicherung");
export const SK_ANMERKUNG_MAX = 120;
/** Wie lange eine bestandene Bestätigung mit dem zweiten Faktor für dieselbe Sitzung und denselben Zweck wiederverwendet wird. */
export const SK_FAKTOR_WIEDER_MS = 5 * 60 * 1000;

/**
 * Die Angaben zum Anlegen lesen. Rein; nie ein Ja im Zweifel.
 * @param {any} rumpf
 * @returns {{ ok: true, umfang: string, zweck: string, anmerkung: string|null, tage: number }
 *   | { ok: false, fehler: string }}
 */
export function skAnlageLesen(rumpf) {
  const r = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
  const umfang = r.umfang === undefined || r.umfang === null ? "betrieb" : r.umfang;
  if (!SK_UMFAENGE.includes(umfang)) return { ok: false, fehler: "Unbekannter Umfang (betrieb oder personal)." };
  const zweck = r.zweck === undefined || r.zweck === null ? (umfang === "betrieb" ? "datensicherung" : null) : r.zweck;
  if (zweck === null) return { ok: false, fehler: "Für einen Schlüssel mit Personaldaten ist ein Zweck anzugeben." };
  const z = typeof zweck === "string" && Object.prototype.hasOwnProperty.call(SK_ZWECKE, zweck) ? SK_ZWECKE[zweck] : null;
  if (!z) return { ok: false, fehler: "Unbekannter Zweck." };
  if (z.umfang !== umfang) return { ok: false, fehler: "Zweck und Umfang passen nicht zusammen." };
  const anm = typeof r.anmerkung === "string" ? r.anmerkung.replace(/\s+/g, " ").trim() : "";
  if (anm.length > SK_ANMERKUNG_MAX) return { ok: false, fehler: `Der Anlass ist zu lang (höchstens ${SK_ANMERKUNG_MAX} Zeichen).` };
  if (zweck === "einzelfall" && !anm) return { ok: false, fehler: "Für einen einmaligen Export ist der Anlass anzugeben." };
  const standard = Math.min(SK_STANDARD_TAGE, z.hoechstTage);
  const tage = Math.min(z.hoechstTage, Math.max(1, Math.floor(Number(r.tage)) || standard));
  return { ok: true, umfang, zweck, anmerkung: anm || null, tage };
}

/** Umfang eines Schlüssels für Liste und Protokoll: betrieb, personal oder bisher (ohne Angabe angelegt). */
export const skUmfangAnzeige = (sk) => (sk && SK_UMFAENGE.includes(sk.umfang) ? sk.umfang : "bisher");

/* ==========================================================================
   VORZEITIGER WIDERRUF ÄLTERER SCHLÜSSEL (Stabilisierung S2, vorbereitet)

   Ohne Aufrufer im Server: kein Endpunkt, kein neues Recht, kein Zeitlauf. Produktiv nur nach ausdrücklicher
   operativer Freigabe. Ein Widerruf ist endgültig; der Weg zurück ist allein ein neuer Schlüssel der Leitung.
   Deshalb wird nur beendet, was ein vom Betreiber als geprüft benannter, jüngerer Schlüssel desselben Betriebs und
   Zwecks ablöst. Schlüssel ohne Zweck (vor Nr. 46) löst jeder wiederkehrende Zweck ab; liefert der Ersatz keine
   Personaldaten, der alte aber schon, nur mit `schmalerErlaubt`.

   Auflagen aus dem Review (B1, B2), verbindlich in den Funktionen, damit ein künftiges Werkzeug sie nicht übersehen kann:

   B1  `beenden`: die ausdrückliche Liste der Kennungen, die enden sollen. Der Plan ist die Schnittmenge aus dem
       Genannten und dem, was der Ersatz ablösen darf. Was ein Ersatz „auch noch" ablösen würde (ein zweiter Lohn-
       Schlüssel, ein Altschlüssel, den die Datensicherung benutzt), endet nie ungenannt. Wird etwas genannt, das nicht
       enden darf (`nichtBeendbar`, mit Grund), gibt es keine Bestätigung und keine Ausführung. Ohne `beenden` zeigt die
       Vorschau nur die Kandidaten; ausgeführt wird dann nichts.
   B2  `ausfuehrung`: „serverprozess" (der Aufruf kommt aus dem laufenden Serverprozess) oder „server-gestoppt". Das
       Zweite verlangt einen Nachweis `serverGestoppt` (async, muss genau `true` liefern; ein Werkzeug prüft damit wie
       werkzeug/ablage-sicherung.mjs `serverLaeuft`, dass unter der Adresse des Dienstes nichts antwortet). Er wird vor der
       Vorschau und vor jedem einzelnen Widerruf gefragt. Der Grund: Widerruf und Prüfung erneuern oder lesen die
       Bindung der Schlüsselepoche (schluesselepoche.mjs), und deren Reihenfolge gilt nur innerhalb eines Prozesses. Liest
       ein laufender Server zwischen den beiden Schreibvorgängen, beginnt er eine neue Epoche und beendet ALLE Schlüssel.
       Ohne Art oder ohne Nachweis geschieht nichts, auch keine Prüfung. Ob die Art stimmt, kann die Bibliothek nicht
       wissen: Sie muss der tatsächlichen Ausführung entsprechen; das gehört in den Review jedes Aufrufers.

   `pruefen` ist die Prüfung beim Gebrauch (arbeitssitzung.mjs, sicherungsschluesselPruefen); sie wird übergeben, weil
   jenes Modul dieses einbindet. Sie liest die Epoche über den Standardspeicher: `ablage` darf daher nicht von
   `sitzungsSpeicher()` abweichen (sonst steht die Bindung in zwei Ablagen und der nächste Ersatzcheck meldet eine
   „Wiederherstellung"); die Tests übergeben eine andere nur, um Schreibfehler nachzustellen.
   ========================================================================== */

/**
 * @typedef {object} AbloesungsAuftrag
 * @property {string} raum
 * @property {string} mandantId
 * @property {string[]} ersatz  Kennungen (acht Zeichen aus der Liste) der geprüften neuen Schlüssel
 * @property {string[]} [beenden]  Kennungen der Schlüssel, die enden sollen (B1); Pflicht zum Ausführen
 * @property {"serverprozess"|"server-gestoppt"} ausfuehrung  Pflicht (B2)
 * @property {() => Promise<boolean>} [serverGestoppt]  Pflicht bei „server-gestoppt": liefert genau `true`, wenn der Dienst steht
 * @property {(sk: any) => Promise<{ok: boolean, endgueltig?: boolean}>} pruefen
 * @property {boolean} [schmalerErlaubt]
 * @property {any} [ablage]  Dieselbe Ablage wie `pruefen` und der Serverbetrieb (`sitzungsSpeicher()`); `pruefen` liest die
 *   Epoche über die Standardablage, eine abweichende Ablage ergäbe eine Fehlprüfung.
 * @property {() => number} [jetzt]
 */

const KENNUNG = /^[0-9a-f]{8}$/;
const liefertPersonaldaten = (sk) => skUmfangAnzeige(sk) !== "betrieb";
const juengerAls = (a, b) => String(a.angelegt || "") > String(b.angelegt || "");
/** Lässt sich ein geprüfter Ersatz daraus machen? Heutiges Format und ein wiederkehrender Zweck. */
const alsErsatzGeeignet = (sk) => SK_UMFAENGE.includes(sk.umfang)
  && Object.prototype.hasOwnProperty.call(SK_ZWECKE, sk.zweck) && SK_ZWECKE[sk.zweck].wiederkehrend;

const AUSFUEHRUNGEN = Object.freeze(["serverprozess", "server-gestoppt"]);

/** Auflage B2. `null`: darf weitermachen; sonst der Grund. Unklar heißt nein.
 * @param {{ausfuehrung?: any, serverGestoppt?: any}} auftrag */
async function ausfuehrungsFehler({ ausfuehrung, serverGestoppt }) {
  if (typeof ausfuehrung !== "string" || !AUSFUEHRUNGEN.includes(ausfuehrung)) return "ausfuehrung-fehlt";
  if (ausfuehrung !== "server-gestoppt") return null;
  if (typeof serverGestoppt !== "function") return "server-nachweis-fehlt";
  let gestoppt = false;
  try { gestoppt = (await serverGestoppt()) === true; } catch { gestoppt = false; }
  return gestoppt ? null : "server-laeuft";
}

async function ersatzGilt(e, { a, pruefen, jetzt }) {
  if (await a.get(`skw:${e.hashHex}`, { type: "json" })) return false;
  const sk = await a.get(`sk:${e.hashHex}`, { type: "json" });
  return !!sk && Number(sk.bis) >= jetzt() && (await pruefen(sk)).ok === true;
}

/** Plan samt ganzer Prüfsummen; die bleiben in diesem Modul.
 * @param {Partial<AbloesungsAuftrag>} auftrag */
async function abloesungErheben({ raum, mandantId, ersatz, beenden, pruefen, schmalerErlaubt = false, ablage = null, jetzt = Date.now }) {
  const nein = (grund) => ({ ok: /** @type {const} */ (false), grund });
  if (typeof pruefen !== "function") return nein("pruefung-fehlt");
  if (!raum || !mandantId) return nein("betrieb-fehlt");
  if (!Array.isArray(ersatz) || !ersatz.length || !ersatz.every((k) => KENNUNG.test(String(k)))) return nein("ersatz-fehlt");
  /* B1: Die Liste der zu beendenden Kennungen. `undefined`: nur Vorschau der Kandidaten. */
  /** @type {string[]|null} */
  let genannt = null;
  if (beenden !== undefined) {
    if (!Array.isArray(beenden) || !beenden.every((k) => typeof k === "string" && KENNUNG.test(k))) return nein("beenden-ungueltig");
    if (!beenden.length) return nein("beenden-fehlt");
    genannt = [...new Set(beenden)];
  }
  const a = ablage || sitzungsSpeicher();

  /** @type {{hashHex: string, sk: any}[]} */
  const alle = [];
  let unlesbar = 0;
  const { blobs } = await a.list({ prefix: "sk:" });
  for (const b of blobs) {
    let sk;
    try { sk = await a.get(b.key, { type: "json" }); } catch (e) {
      if (!dauerhaftUnlesbar(e)) throw e;
      unlesbar++;
      continue;
    }
    if (sk && sk.bestand === raum && sk.mandantId === mandantId) alle.push({ hashHex: b.key.slice(3), sk });
  }

  const neue = [];
  for (const kennung of new Set(ersatz)) {
    const treffer = alle.filter((e) => e.hashHex.startsWith(kennung));
    if (treffer.length !== 1) return nein("ersatz-unbekannt");
    const [e] = treffer;
    if (await a.get(`skw:${e.hashHex}`, { type: "json" })) return nein("ersatz-unbekannt");
    if (!alsErsatzGeeignet(e.sk)) return nein("ersatz-nicht-geeignet");
    if (!(await ersatzGilt(e, { a, pruefen, jetzt }))) return nein("ersatz-ungueltig");
    neue.push(e);
  }

  const widerrufen = [];
  const behalten = [];
  alle.sort((x, y) => String(x.sk.angelegt || "").localeCompare(String(y.sk.angelegt || "")) || x.hashHex.localeCompare(y.hashHex));
  for (const e of alle) {
    const { sk, hashHex } = e;
    const zeile = { kennung: hashHex.slice(0, 8), angelegt: sk.angelegt || null, umfang: skUmfangAnzeige(sk),
      zweck: typeof sk.zweck === "string" ? sk.zweck : null };
    const bleibt = (grund) => behalten.push({ ...zeile, grund });
    if (neue.includes(e)) { bleibt("ersatz"); continue; }
    if (await a.get(`skw:${hashHex}`, { type: "json" })) { bleibt("bereits-widerrufen"); continue; }
    if (!(Number(sk.bis) >= jetzt())) { bleibt("abgelaufen"); continue; }
    const p = await pruefen(sk);
    if (!p.ok) { bleibt(p.endgueltig ? "wirkungslos" : "nicht-pruefbar"); continue; }
    const passend = neue.filter((n) => !zeile.zweck || n.sk.zweck === zeile.zweck);
    if (!passend.length) { bleibt("kein-ersatz-gleichen-zwecks"); continue; }
    const juengere = passend.filter((n) => juengerAls(n.sk, sk));
    if (!juengere.length) { bleibt("neuer-als-ersatz"); continue; }
    const voll = juengere.find((n) => !liefertPersonaldaten(sk) || liefertPersonaldaten(n.sk));
    if (!voll && !schmalerErlaubt) { bleibt("umfang-schmaler"); continue; }
    widerrufen.push({ zeile: { ...zeile, umfangSchmaler: !voll }, hashHex, ersatz: voll || juengere[0] });
  }

  /* B1: Nur das Genannte endet. Was der Ersatz sonst noch ablösen dürfte, bleibt; was genannt ist, aber nicht enden darf,
     steht mit seinem Grund in `nichtBeendbar` (in der Reihenfolge der Nennung). */
  /** @type {{kennung: string, grund: string}[]} */
  const nichtBeendbar = [];
  let endend = widerrufen;
  if (genannt) {
    endend = widerrufen.filter((w) => genannt.includes(w.zeile.kennung));
    for (const w of widerrufen) if (!endend.includes(w)) behalten.push({ ...w.zeile, grund: "nicht-genannt" });
    for (const k of genannt) {
      if (endend.some((w) => w.zeile.kennung === k)) continue;
      nichtBeendbar.push({ kennung: k, grund: (behalten.find((z) => z.kennung === k && z.grund !== "nicht-genannt") || { grund: "unbekannt" }).grund });
    }
  }

  /* Die Bestätigung hängt an dem, was geschieht: welche Schlüssel enden, wodurch ersetzt, mit oder ohne Verlust.
     Ohne Liste der zu beendenden Kennungen oder mit Unmöglichem darin gibt es keine. */
  const bestaetigung = genannt && !nichtBeendbar.length
    ? hash(JSON.stringify([raum, mandantId, neue.map((n) => n.hashHex).sort(),
      endend.map((w) => [w.hashHex, w.ersatz.hashHex, w.zeile.umfangSchmaler])])).slice(0, 16)
    : null;
  return { ok: /** @type {const} */ (true), widerrufen: endend, behalten, nichtBeendbar, unlesbar, bestaetigung };
}

/**
 * Vorschau: Welche Schlüssel würden enden, welche bleiben und warum? Widerruft nichts. Eine Ausnahme: Passt die
 * Schlüsselepoche schon vorher nicht mehr zur Ablage, beginnt die Prüfung des Ersatzes eine neue (bestehendes, gewolltes
 * Verhalten, siehe schluesselepoche.mjs; alle Schlüssel wären ohnehin ungültig). Deshalb gilt B2 auch hier. Lässt sich
 * die Ablage nicht lesen, gibt es keinen Plan.
 * Ohne `beenden`: `widerrufen` sind die Kandidaten, `bestaetigung` ist null. Mit `beenden`: `widerrufen` ist die
 * Schnittmenge, `nichtBeendbar` nennt, was sich nicht beenden lässt; nur ohne Unmögliches gibt es eine Bestätigung.
 * @param {AbloesungsAuftrag} auftrag
 */
export async function altschluesselPlan(auftrag) {
  const art = await ausfuehrungsFehler(auftrag);
  if (art) return { ok: false, grund: art };
  let p;
  try { p = await abloesungErheben(auftrag); } catch { return { ok: false, grund: "ablage-nicht-lesbar" }; }
  return p.ok === true ? { ...p, widerrufen: p.widerrufen.map((w) => w.zeile) } : p;
}

/**
 * Den Plan ausführen, nur mit `beenden` (B1), gültiger Ausführungsart (B2) und der Bestätigung aus der Vorschau
 * desselben Stands. Vor jedem Widerruf werden die Ausführungsart (bei „server-gestoppt" der Nachweis) und der Ersatz
 * erneut geprüft; beim ersten Fehler ist Schluss. `widerrufen` nennt die vollständig beendeten Schlüssel (fürs
 * Protokoll). In `fehler` heißt `ohne-vermerk` oder `ohne-bindung`: gelöscht, aber gegen ein Zurückspielen nicht
 * vollständig geschützt; `nicht-gespeichert`: der Schlüssel gilt weiter.
 * Nur im Serverprozess oder bei gestopptem Server aufrufen: Jeder Widerruf erneuert Epoche und Bindung nacheinander; liest der
 * laufende Server dazwischen, erkennt er einen Rücksprung und beendet alle Schlüssel. Ein künftiger Aufrufer muss das
 * (wie `werkzeug/ablage-sicherung.mjs`) selbst prüfen; ein Aufrufer gibt es noch nicht.
 * @param {AbloesungsAuftrag & {bestaetigung?: string}} auftrag
 */
export async function altschluesselWiderrufen(auftrag) {
  /** @type {string[]} */ const widerrufen = [];
  /** @type {{kennung: string, grund: string}[]} */ const fehler = [];
  const nein = (grund) => ({ ok: false, grund, widerrufen, fehler });
  const art = await ausfuehrungsFehler(auftrag);
  if (art) return nein(art);
  if (auftrag.beenden === undefined) return nein("beenden-fehlt");
  try {
    const p = await abloesungErheben(auftrag);
    if (p.ok !== true) return nein(p.grund);
    if (p.nichtBeendbar.length) return nein("beenden-nicht-moeglich");
    if (!p.bestaetigung || auftrag.bestaetigung !== p.bestaetigung) return nein("plan-geaendert");
    const { pruefen, jetzt = Date.now } = auftrag;
    const a = auftrag.ablage || sitzungsSpeicher();
    for (const w of p.widerrufen) {
      /* Der Server kann inzwischen gestartet sein. */
      const unterwegs = await ausfuehrungsFehler(auftrag);
      if (unterwegs) return nein(unterwegs);
      if (!(await ersatzGilt(w.ersatz, { a, pruefen, jetzt }))) return nein("ersatz-ungueltig");
      const sk = await a.get(`sk:${w.hashHex}`, { type: "json" });
      if (!sk) continue;
      const r = await schluesselWiderrufen(`sk:${w.hashHex}`, sk, "vorzeitig-abgeloest", { ablage: a, jetzt });
      if (r === "voll") { widerrufen.push(w.zeile.kennung); continue; }
      fehler.push({ kennung: w.zeile.kennung, grund: r || "nicht-gespeichert" });
      return nein("widerruf-unvollstaendig");
    }
  } catch {
    return nein("ablage-nicht-lesbar");
  }
  return { ok: true, widerrufen, fehler };
}
