/* ==========================================================================
   WIDERRUFBUCH-SICHERUNG — Vereinigen, Rücksprung erkennen, Alterswarnung
   (BE-3, Betreiberentscheidung 2026-11-14, Option A;
   docs/acc45/ENTSCHEIDUNG-BE1-BE3.md §3, docs/acc45/ABNAHME-V4-BE3-WIDERRUFBUCH-SICHERUNG.md)

   Die beiden Widerrufbücher im Zustandsverzeichnis — Zugangscodes (E-M6,
   widerrufbuch.mjs, `zugang-widerrufe.json`) und Konten (BE-1/BE-2,
   kontowiderrufbuch.mjs, `konto-widerrufe.json`) — liegen bewusst NICHT in
   der Sicherung der Ablage. Ein eigener Job (deploy/sicherung/
   widerrufbuch-sicherung.sh) sichert sie stündlich in ein eigenes restic-
   Repository. Dieses Modul enthält die reine Logik dafür, ohne restic:

     Vereinigen   Beide Bücher enthalten nur EINSCHRÄNKUNGEN (Widerrufe,
                  Abschlüsse, Regime, Mindestgenerationen, Pflicht-Faktoren,
                  verbrauchte Codes). Mehr Einträge heißen nie mehr Zugang.
                  Deshalb ist die Vereinigung zweier Stände DERSELBEN Umgebung
                  sicher: Was in einem der beiden steht, steht danach im
                  Ergebnis; nichts wird entfernt, Mindestgenerationen nehmen
                  das Maximum. Ein vorhandener Eintrag bleibt unverändert
                  (idempotent). Siegel und Herkunft prüft der Aufrufer
                  (werkzeug/ablage-sicherung.mjs widerrufbuch-vereinen) vorher.
     Rücksprung   `fehlendeEintraege(aktuell, vorher)`: Einträge der letzten
                  Sicherung, die im aktuellen Buch fehlen. Ein Buch wird nur
                  fortgeschrieben — fehlt etwas, wurde ein ÄLTERER, gültig
                  gesiegelter Stand zurückgelegt (Restrisiko R-1 aus E-M6,
                  z. B. Schnappschuss über Ablage UND Zustand). Der Job sichert
                  dann nicht (sonst verdrängte der alte Stand den neuen als
                  „letzten“) und meldet „ruecksprung“; /gesund warnt, bis
                  `widerrufbuch-vereinen` die Kopie zurückgeführt hat.
     Alter        /gesund (Prüfung „widerrufbuchsicherung“): Statusdatei des
                  Jobs (Pfad in CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS, wie die
                  Sicherung der Ablage) — gescheitert, Rücksprung, älter als
                  SICHERUNG_WARNUNG_STUNDEN oder ein Buch, das sich vor mehr als
                  NACHLAUF_MINUTEN nach der letzten erfolgreichen Sicherung
                  geändert hat: WARNUNG. Nie mehr: Eine ausgefallene Sicherung
                  sperrt keine Anmeldung (die Bücher selbst sind ja gültig).
                  Fail-closed bleibt allein Sache der Bücher (unlesbar, fremd,
                  falsches Siegel → 503 wie bisher).

   Grenzwerte sind feste, dokumentierte Konstanten — nicht je Betrieb und
   nicht über die Umgebung einstellbar. Keine Kennung, kein Pfad und kein
   Geheimnis verlässt dieses Modul; /gesund bekommt nur Stufe, Text und Alter.
   ========================================================================== */

import { lstat, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { BUCH_DATEI, buchLesen } from "./widerrufbuch.mjs";
import { KONTOBUCH_DATEI, kontobuchVereinen, kontobuchLesen, zustandRuecksprungSetzen } from "./kontowiderrufbuch.mjs";
import { LOESCHBUCH_DATEI, loeschbuchVereinen, loeschbuchFehlend, loeschbuchLesen } from "./loeschbuch.mjs";
import { WR4_VORGANGSBUCH } from "./betreiber-wiederherstellung.mjs";
import { VERLUSTBUCH_DATEI } from "./verlustbuch.mjs";
import { ENTWICKLUNGSUMGEBUNGEN } from "./umgebung.mjs";
import { ART_JOB, ART_PROBE, NICHT_BEGLAUBIGT, statusLesen, kopienPruefen } from "./sicherungsstatus.mjs";

/** Der Job läuft stündlich. Drei Stunden ohne Erfolg = mindestens zwei ausgefallene Läufe. */
export const SICHERUNG_WARNUNG_STUNDEN = 3;
/** Ein Buch, das sich geändert hat, muss spätestens nach so vielen Minuten gesichert sein (ein Lauf plus Spielraum). */
export const NACHLAUF_MINUTEN = 90;
/** Name der Umgebungsvariable mit dem Pfad der Statusdatei im Container. */
export const STATUS_VARIABLE = "CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS";

/** Die siegel-/ankergebundenen JSON-Bücher: Art → Dateiname. */
export const BUECHER = Object.freeze({ codes: BUCH_DATEI, konten: KONTOBUCH_DATEI, loeschungen: LOESCHBUCH_DATEI });
/** Zusätzliche Append-Only-Protokolle (JSONL) unter CENTRIC_ZUSTAND (separat von `BUECHER`, ohne Anker-/ID-Schema). */
export const ZUSATZ_BUECHER = Object.freeze({ wr4: WR4_VORGANGSBUCH, verlust: VERLUSTBUCH_DATEI });
/** Zusätzliche JSON-Mengen-Widerrufbücher unter CENTRIC_ZUSTAND (separat von `BUECHER`/`ZUSATZ_BUECHER`, ohne HMAC-Siegel/Anker). */
export const JSON_SET_BUECHER = Object.freeze({ lohnfreigabe: "lohnfreigabe-widerruf.json" });

const JSON_SET_GEN_MUSTER = /^g-[0-9a-f]{16}$/;
const UTF8_STRENG = new TextDecoder("utf-8", { fatal: true });

/**
 * Strenge Auswertung eines JSON-Mengen-Widerrufbuchs (wie werkzeug/ablage-sicherung.mjs lohnfreigabeParsen).
 * Wirft Error bei jedem Struktur-, Typ-, UTF-8- oder JSON-Fehler.
 * @param {Buffer} roh
 */
function jsonSetParsen(roh) {
  let text;
  try { text = UTF8_STRENG.decode(roh); }
  catch { throw new Error("ungültiges UTF-8"); }
  if (!text.trim()) throw new Error("leere Datei");
  let daten;
  try { daten = JSON.parse(text); }
  catch { throw new Error("ungültiges JSON"); }
  if (!istMap(daten)) throw new Error("kein JSON-Objekt");
  if (!Object.hasOwn(daten, "eintraege") || !Array.isArray(daten.eintraege)
    || !daten.eintraege.every((/** @type {any} */ x) => typeof x === "string"))
    throw new Error("eintraege ist kein String-Array");
  const hatFassung = Object.hasOwn(daten, "fassung");
  const istV1 = !hatFassung || daten.fassung === 1;
  const istV2 = hatFassung && daten.fassung === 2;
  if (!istV1 && !istV2) throw new Error("ungültige fassung");
  const hatGen = Object.hasOwn(daten, "generation");
  const genGueltig = typeof daten.generation === "string" && JSON_SET_GEN_MUSTER.test(daten.generation);
  if (istV2 && !genGueltig) throw new Error("ungültige oder fehlende generation bei fassung 2");
  if (istV1 && hatGen && !genGueltig) throw new Error("ungültige generation bei fassung 1");
  return {
    fassung: istV2 ? 2 : 1,
    generation: genGueltig ? /** @type {string} */ (daten.generation) : null,
    menge: new Set(/** @type {string[]} */ (daten.eintraege)),
  };
}

/**
 * Prüft ein JSON-Mengen-Widerrufbuch auf Verlust, fehlende Datei oder Generationswechsel gegenüber der Kopie.
 * @param {ReturnType<typeof jsonSetParsen>|null} aktuell
 * @param {ReturnType<typeof jsonSetParsen>|null} vorher
 * @returns {number} 0 = unversehrt (gleich, Superset oder v1→v2-Upgrade), >0 = Rücksprung
 */
function jsonSetFehlend(aktuell, vorher) {
  if (!vorher) return 0;
  if (!aktuell) return vorher.menge.size > 0 || vorher.generation !== null ? Math.max(1, vorher.menge.size) : 0;
  let missing = 0;
  for (const e of vorher.menge) if (!aktuell.menge.has(e)) missing += 1;
  if (vorher.generation !== null && aktuell.generation !== vorher.generation) return 1 + missing;
  return missing;
}

/**
 * Prüft ein Append-Only-Protokoll (JSONL) auf fehlende/gekürzte/veränderte Zeilen gegenüber dem gesicherten Stand.
 * @param {Buffer|string|null|undefined} aktuellRoh
 * @param {Buffer|string|null|undefined} vorherRoh
 * @returns {number} 0 = unversehrt (gleich oder rein fortgeschrieben), >0 = Rücksprung/Veränderung
 */
export function appendOnlyFehlend(aktuellRoh, vorherRoh) {
  if (vorherRoh === null || vorherRoh === undefined) return 0;
  const vor = Buffer.isBuffer(vorherRoh) ? vorherRoh : Buffer.from(String(vorherRoh));
  if (vor.length === 0) return 0;
  const zeilen = (buf) => buf.toString("utf8").split("\n").filter((z) => z.trim().length > 0).length;
  const vorZeilen = Math.max(1, zeilen(vor));
  if (aktuellRoh === null || aktuellRoh === undefined) return vorZeilen;
  const akt = Buffer.isBuffer(aktuellRoh) ? aktuellRoh : Buffer.from(String(aktuellRoh));
  if (akt.length < vor.length) return Math.max(1, vorZeilen - zeilen(akt));
  if (!akt.subarray(0, vor.length).equals(vor)) return vorZeilen;
  return 0;
}

const istMap = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const CODES_ABSCHNITTE = ["eintraege", "verwalter", "betriebe", "regime"];
const KONTO_FEST = new Set(["fassung", "id", "ids", "konten", "mitglieder", "wiederherstellungen", "siegel"]);

/** Haben zwei Bücher eine gemeinsame Herkunft (eine gemeinsame Kennung)? Sonst stammt eines aus einer anderen Umgebung. */
export const gemeinsameHerkunft = (a, b) => Array.isArray(a?.ids) && Array.isArray(b?.ids) && a.ids.some((i) => b.ids.includes(i));

function idsVereinen(ziel, quelle) {
  let neu = 0;
  for (const id of quelle.ids || []) if (!ziel.ids.includes(id)) { ziel.ids.push(id); neu++; }
  return neu;
}

function wiederherstellungenVereinen(ziel, quelle) {
  const schluessel = (w) => JSON.stringify([String(w?.zeit), String(w?.sicherungErstellt)]);
  const da = new Set((ziel.wiederherstellungen || []).map(schluessel));
  let neu = 0;
  for (const w of quelle.wiederherstellungen || []) {
    if (!istMap(w) || da.has(schluessel(w))) continue;
    ziel.wiederherstellungen.push({ zeit: String(w.zeit), sicherungErstellt: String(w.sicherungErstellt) });
    da.add(schluessel(w));
    neu++;
  }
  if (neu) ziel.wiederherstellungen.sort((x, y) => String(x.zeit).localeCompare(String(y.zeit)));
  return neu;
}

/**
 * Buch der Zugangscodes: `quelle` in `ziel` vereinigen (beide geprüft, gleiche Herkunft). Nur hinzufügen; ein
 * vorhandener Eintrag bleibt, wie er ist (bei Betrieben wird nur eine fehlende Personenkennung ergänzt).
 * @returns {number} Zahl der Änderungen (0: nichts Neues)
 */
export function codesbuchVereinen(ziel, quelle) {
  let neu = 0;
  for (const a of CODES_ABSCHNITTE) {
    if (!istMap(ziel[a])) ziel[a] = {};
    for (const [k, v] of Object.entries(istMap(quelle[a]) ? quelle[a] : {})) {
      const da = ziel[a][k];
      if (!da) { ziel[a][k] = { ...v }; neu++; }
      else if (a === "betriebe" && !da.person && v && v.person) { ziel[a][k] = { ...da, person: String(v.person) }; neu++; }
    }
  }
  return neu + idsVereinen(ziel, quelle) + wiederherstellungenVereinen(ziel, quelle);
}

/**
 * Konto-Buch: `quelle` in `ziel` (kontobuchVereinen: Konten, Mindestgenerationen als Maximum, alle weiteren
 * Abschnitte wie Pflicht-Faktoren und verbrauchte Codes) und zusätzlich die vermerkten Wiederherstellungen.
 * @returns {number} Zahl der Änderungen
 */
export function kontobuchVereinigen(ziel, quelle) {
  const vorher = ziel.ids.length;
  const neu = kontobuchVereinen(ziel, quelle);
  return neu + (ziel.ids.length - vorher) + wiederherstellungenVereinen(ziel, quelle);
}

/** S-4: Das Löschbuch ist eine Kette — nur fortsetzbar (loeschbuchVereinen wirft bei Widerspruch). @param {string} art */
export const vereinen = (art, ziel, quelle) => (art === "codes" ? codesbuchVereinen(ziel, quelle)
  : art === "loeschungen" ? loeschbuchVereinen(ziel, quelle) : kontobuchVereinigen(ziel, quelle));

/** Alle Einträge eines Buchs (über alle Abschnitte). @param {"codes"|"konten"|"loeschungen"} art */
export function eintragZahl(b, art) {
  if (!istMap(b)) return 0;
  if (art === "loeschungen") return Array.isArray(b.eintraege) ? b.eintraege.length : 0;
  if (art === "codes") return CODES_ABSCHNITTE.reduce((n, a) => n + (istMap(b[a]) ? Object.keys(b[a]).length : 0), 0);
  let n = 0;
  for (const [k, v] of Object.entries(b)) if ((k === "konten" || k === "mitglieder" || !KONTO_FEST.has(k)) && istMap(v)) n += Object.keys(v).length;
  return n;
}

/**
 * Wie viele Einträge von `vorher` fehlen in `aktuell` (oder sind dort schwächer: Mindestgeneration kleiner)?
 * Fehlt `aktuell` ganz, fehlt alles (mindestens 1: ein verschwundenes Buch ist immer ein Befund).
 * @param {any} aktuell @param {any} vorher @param {"codes"|"konten"|"loeschungen"} art
 */
export function fehlendeEintraege(aktuell, vorher, art) {
  if (!vorher) return 0;
  if (art === "loeschungen") return loeschbuchFehlend(aktuell, vorher);
  if (!aktuell) return Math.max(1, eintragZahl(vorher, art));
  let fehlt = 0;
  const pruefe = (a) => {
    const da = istMap(aktuell[a]) ? aktuell[a] : {};
    for (const [k, v] of Object.entries(istMap(vorher[a]) ? vorher[a] : {})) {
      if (!Object.hasOwn(da, k)) fehlt++;
      else if (art === "konten" && a === "mitglieder" && !(Number(da[k].generation) >= Number(v.generation))) fehlt++;
    }
  };
  if (art === "codes") CODES_ABSCHNITTE.forEach(pruefe);
  else for (const k of Object.keys(vorher)) if ((k === "konten" || k === "mitglieder" || !KONTO_FEST.has(k)) && istMap(vorher[k])) pruefe(k);
  return fehlt;
}

/**
 * Exit-Codes des Jobs deploy/sicherung/widerrufbuch-sicherung.sh (Tabelle dort und in
 * docs/acc45/ABNAHME-V4-BE3-WIDERRUFBUCH-SICHERUNG.md §2.2.1). 3 gilt NUR für einen erkannten Rücksprung.
 */
export const EXIT_BEDEUTUNG = Object.freeze({ 1: "(Fehler)", 2: "(Buch beschädigt oder fremd)", 3: "(Rücksprung)", 4: "(restic gescheitert)",
  5: "(Vergleichsstand fehlt)", 75: "(anderer Lauf aktiv)", 78: "(Konfiguration)", 124: "(Zeitgrenze Container)" });

/**
 * Lage der Sicherung aus der Statusdatei des Jobs — reine Funktion (feste Uhr in den Prüfungen).
 * @param {any} st  Inhalt der Statusdatei (null: nicht lesbar)
 * @param {{jetzt: number, buchGeaendertMs?: number|null}} o  buchGeaendertMs: jüngste Änderung eines der Bücher
 * @returns {{stufe: "ok"|"warnung", text?: string, ergebnis?: string, alterStunden?: number}}
 */
export function sicherungLage(st, { jetzt, buchGeaendertMs = null }) {
  if (!istMap(st)) return { stufe: "warnung", text: "Statusdatei nicht lesbar" };
  if (st === NICHT_BEGLAUBIGT)
    return { stufe: "warnung", ergebnis: "siegel", text: "Statusdatei nicht beglaubigt (Siegel fehlt oder ungültig; der Sicherungsjob des Hosts "
      + "veröffentlicht sie mit dem Werkzeug des laufenden Bildes — BEREITSTELLUNG.md, „Statusbereitstellung“)" };
  const ergebnis = /^[a-z-]{1,20}$/.test(String(st.ergebnis)) ? String(st.ergebnis) : "unbekannt";
  const erfolg = Date.parse(st.letzte_erfolgreiche || "");
  const alterStunden = Number.isFinite(erfolg) ? Math.round(((jetzt - erfolg) / 3600000) * 10) / 10 : undefined;
  const werte = { ergebnis, ...(alterStunden === undefined ? {} : { alterStunden }) };
  if (ergebnis === "ruecksprung")
    return { stufe: "warnung", ...werte, text: "Widerrufbuch kennt Einträge der letzten Sicherung nicht (älterer Stand zurückgelegt?) — "
      + "widerrufbuch-vereinen ausführen (BEREITSTELLUNG.md §5.4)" };
  if (ergebnis === "vergleich-fehlt")
    return { stufe: "warnung", ...werte, text: "kein Vergleichsstand für diese Host-Kennung, obwohl frühere Sicherungen bekannt sind — "
      + "Rücksprungprüfung nicht möglich, nichts gesichert; RESTIC_HOST prüfen oder bewusst --erster-lauf (BETRIEB-SICHERUNG.md §7)" };
  if (ergebnis !== "ok") {
    const schritt = /^[a-z-]{1,40}$/.test(String(st.schritt)) ? String(st.schritt) : "unbekannt";
    const code = Number.isInteger(st.code) && st.code > 0 && st.code < 256 ? st.code : null;
    const art = code === null ? "" : `, Code ${code}${EXIT_BEDEUTUNG[code] ? ` ${EXIT_BEDEUTUNG[code]}` : ""}`;
    return { stufe: "warnung", ...werte, text: `letzter Lauf gescheitert (Schritt ${schritt}${art}) — Anmeldungen sind davon nicht betroffen` };
  }
  if (alterStunden === undefined) return { stufe: "warnung", ...werte, text: "keine erfolgreiche Sicherung bekannt" };
  if (alterStunden > SICHERUNG_WARNUNG_STUNDEN)
    return { stufe: "warnung", ...werte, text: `letzte erfolgreiche Sicherung älter als ${SICHERUNG_WARNUNG_STUNDEN} Stunden` };
  if (Number.isFinite(buchGeaendertMs) && /** @type {number} */ (buchGeaendertMs) > erfolg
    && jetzt - /** @type {number} */ (buchGeaendertMs) > NACHLAUF_MINUTEN * 60000)
    return { stufe: "warnung", ...werte, text: `Widerrufbuch seit mehr als ${NACHLAUF_MINUTEN} Minuten geändert und noch nicht gesichert` };
  return { stufe: "ok", ...werte };
}

/**
 * Für /gesund. Ohne CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: „nicht eingerichtet“ (wie die Sicherung der Ablage).
 * @param {{jetzt?: number}} [o]
 */
export async function widerrufbuchSicherungPruefen({ jetzt = Date.now() } = {}) {
  const datei = (process.env[STATUS_VARIABLE] || "").trim();
  /* W13 B1: Mit CENTRIC_ABLOESEBUCH=true ist die Variable Pflicht — ohne sie ist die Rücksprungprüfung stumm aus, und
     das Ablösebuch antwortet 503. */
  const an = process.env.CENTRIC_ABLOESEBUCH === "true";
  if (!datei) return an
    ? { stufe: "kritisch", text: `${STATUS_VARIABLE} fehlt bei CENTRIC_ABLOESEBUCH=true — Ablösebuch 503 (BEREITSTELLUNG.md)` }
    : { stufe: "ok", text: `nicht eingerichtet (${STATUS_VARIABLE})` };
  /* W13 (b): Rücksprung des Zustands gegen die letzte Buchsicherung — vor allem anderen (fail-closed, siehe unten). */
  const rs = await zustandRuecksprungPruefen();
  if (rs.fehlend > 0)
    return { stufe: "warnung", text: `Rücksprung des Zustands: ${rs.fehlend} Einträge der letzten Buchsicherung fehlen in `
      + `${rs.buecher.join(", ")} — Server stoppen, widerrufbuch-vereinen mit der letzten Kopie (BEREITSTELLUNG.md §5.4)` };
  /* B2: Kopie fehlt oder nicht prüfbar — mit aktivem Ablösebuch ein Fehler (503 dort), sonst nur bei echtem Befund. */
  if (rs.fehler && an) return { stufe: "kritisch", text: `letzte Buchsicherung nicht prüfbar (${rs.fehler}) — Ablösebuch 503` };
  if (rs.fehler && rs.fehler !== KEINE_KOPIE) return { stufe: "warnung", text: `letzte Buchsicherung nicht prüfbar (${rs.fehler})` };
  const st = await statusLesen(datei, ART_JOB);
  let buchGeaendertMs = null;
  try {
    const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
    const verz = zustandsVerzeichnis();
    for (const n of [...Object.values(BUECHER), ...Object.values(ZUSATZ_BUECHER), ...Object.values(JSON_SET_BUECHER)]) {
      try {
        const m = (await stat(path.join(verz, n))).mtimeMs;
        if (buchGeaendertMs === null || m > buchGeaendertMs) buchGeaendertMs = m;
      } catch { /* Buch fehlt: kein Alter */ }
    }
  } catch { /* Zustandsverzeichnis unklar: meldet die Prüfung „schluessel“ */ }
  return sicherungLage(st, { jetzt, buchGeaendertMs });
}

/* --------------------------------------------------------------------------
   W51: Sicherungsnachweis für Z10 (Betreiberentscheidung 04.12. nach 09:00, Nr. 3)
   „Z10 erst nach wirksamer, geprüfter Widerrufbuch-Sicherung. Fehlt ein Status oder widerspricht er sich, gilt das
   fail-closed für Z10.“ Anders als /gesund (nur Warnung, die Anmeldung bleibt) schließt dieser Nachweis allein den
   Verlustweg (kontowiederherstellung-zugang.mjs) und meldet /einrichten „nicht bereit“. Gelesen werden die Statusdatei
   des Jobs (CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS) und die der monatlichen Probe daneben (widerrufbuch-probe.sh).
   Nur Gründe als Kürzel nach außen — keine Pfade, keine Kennungen.
   -------------------------------------------------------------------------- */
/** Statusdatei der Probe (widerrufbuch-probe.sh), im selben Ordner wie die des Jobs. */
export const PROBE_STATUS_DATEI = "widerrufbuch-probe-status.json";
/** Die Probe läuft monatlich (am 5.); länger als 35 Tage ohne bestandene Probe = mindestens ein Lauf fehlt. */
export const PROBE_HOECHSTALTER_TAGE = 35;
/** Spielraum für Uhrabweichung zwischen Job und Server. */
const ZUKUNFT_MS = 5 * 60000;
const VOLLER_NACHWEIS = "check+liste+rueckholung+siegel";
/** W63 (Entscheidung Nr. 3): eigenes Repository UND eigenes Passwort, von Job und Probe gegen die Ablage geprüft
 *  (deploy/sicherung/gemeinsam.sh, eigenes_repository_pruefen). „ungeprueft“ oder fehlend: kein Nachweis. */
const GETRENNT = "repo+passwort";
/** W63: Die Probe muss das ganze Repository gelesen haben (restic check --read-data). */
const PROBE_CHECK = "read-data";
const istZahl = (x) => Number.isInteger(x) && x >= 0;
const istId = (x) => typeof x === "string" && /^[0-9a-f]{8,64}$/.test(x);
const istRepo = (x) => typeof x === "string" && /^[0-9a-f]{16}$/.test(x);
/** Dieselbe Snapshot-ID, auch wenn eine Seite die Kurzkennung trägt. */
const gleicheId = (a, b) => a.startsWith(b) || b.startsWith(a);
const zeitVon = (x) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(x) ? Date.parse(x) : NaN);

/**
 * Reine Bewertung beider Nachweise (feste Uhr in den Prüfungen). null = Datei fehlt oder ist nicht lesbar.
 * @param {any} st  Status des Jobs  @param {any} pr  Status der Probe  @param {{jetzt: number}} o
 * @returns {{ok: true}|{ok: false, grund: string}}
 */
export function nachweisLage(st, pr, { jetzt }) {
  const nein = (grund) => ({ ok: false, grund });
  if (st === null || st === undefined) return nein("status-fehlt");
  if (st === NICHT_BEGLAUBIGT) return nein("status-siegel");
  if (!istMap(st) || st.art !== "widerrufbuch" || typeof st.ergebnis !== "string") return nein("status-widerspruch");
  if (st.ergebnis !== "ok") return nein("status-nicht-ok");
  const zeit = zeitVon(st.zeit);
  if (!Number.isFinite(zeit) || zeitVon(st.letzte_erfolgreiche) !== zeit || zeit > jetzt + ZUKUNFT_MS
    || !istId(st.snapshot_id) || !istZahl(st.snapshots) || st.snapshots < 1 || !istZahl(st.buecher) || st.buecher < 1
    || st.fehlend !== 0 || st.nachweis !== VOLLER_NACHWEIS || !istRepo(st.repo) || st.getrennt !== GETRENNT) return nein("status-widerspruch");
  if (jetzt - zeit > SICHERUNG_WARNUNG_STUNDEN * 3600000) return nein("status-alt");
  if (pr === null || pr === undefined) return nein("probe-fehlt");
  if (pr === NICHT_BEGLAUBIGT) return nein("probe-siegel");
  if (!istMap(pr) || pr.art !== "widerrufbuch-probe" || typeof pr.ergebnis !== "string") return nein("probe-widerspruch");
  if (pr.ergebnis !== "ok") return nein("probe-nicht-ok");
  const pz = zeitVon(pr.zeit);
  if (!Number.isFinite(pz) || pz > jetzt + ZUKUNFT_MS || !istZahl(pr.snapshots) || pr.snapshots < 1 || !istId(pr.neuester)
    || pr.live_fehlend !== 0 || pr.gegenprobe !== "erkannt" || !istZahl(pr.gegenprobe_fehlend) || pr.gegenprobe_fehlend < 1
    || pr.getrennt !== GETRENNT || pr.check !== PROBE_CHECK)
    return nein("probe-widerspruch");
  /* Opus-Review W51: dasselbe Repository; lief die Probe nach dem letzten Job, prüfte sie dessen Snapshot. */
  if (!istRepo(pr.repo) || pr.repo !== st.repo) return nein("probe-widerspruch");
  if (pz >= zeit && !gleicheId(pr.neuester, st.snapshot_id)) return nein("probe-widerspruch");
  if (jetzt - pz > PROBE_HOECHSTALTER_TAGE * 86400000) return nein("probe-alt");
  return { ok: true };
}

/** @type {((datei: string) => Promise<any>)|undefined} */
let nachweisLeserFn;
/**
 * Leser der Statusdateien ersetzen (nur Prüfungen, wirkt nur bei NODE_ENV=test: Läufe mit gedrehter Uhr stellen den stündlichen Job nach,
 * pruefungen/hilfen/abloesebuch-wirksam.mjs). `undefined` stellt das Lesen der Datei wieder her. Bewertet wird immer
 * mit nachweisLage — der Leser liefert nur Inhalte (null = fehlt).
 * @param {((datei: string) => Promise<any>)|undefined} fn
 */
export function nachweisLeser(fn) { nachweisLeserFn = fn; }

/**
 * Für Z10 und /einrichten: beide Statusdateien lesen (beglaubigt, sicherungsstatus.mjs) und bewerten. Ohne
 * CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: „status-fehlt“ (fail-closed).
 * @param {{jetzt?: number, env?: Record<string, string|undefined>}} [o]
 */
export async function z10Sicherungsnachweis({ jetzt = Date.now(), env = process.env } = {}) {
  const datei = (env[STATUS_VARIABLE] || "").trim();
  if (!datei) return { ok: false, grund: "status-fehlt" };
  /* Der ersetzte Leser gilt nur in Prüfungen (Opus-Review W51) — im Betrieb immer die Dateien. */
  const ersatz = nachweisLeserFn && process.env.NODE_ENV === "test" ? nachweisLeserFn : null;
  const lies = (/** @type {string} */ p, /** @type {string} */ art) => (ersatz ? ersatz(p) : statusLesen(p, art, { env }));
  return nachweisLage(await lies(datei, ART_JOB), await lies(path.join(path.dirname(datei), PROBE_STATUS_DATEI), ART_PROBE), { jetzt });
}

/* --------------------------------------------------------------------------
   W13 (b): Rücksprung des Zustands erkennen (Start und /gesund)
   Der Job legt nach jeder erfolgreichen, nachgeprüften Sicherung eine Kopie der gesicherten Bücher neben seine
   Statusdatei (`<Ordner der Statusdatei>/widerrufbuch-letzte/`, nur HMAC-Kennungen, 0600). Fehlen im aktuellen Buch
   Einträge dieser Kopie (dieselbe Logik wie `fehlendeEintraege` im Job), wurde das Zustandsverzeichnis zurückgelegt —
   etwa aus einer Handkopie. Dann gilt: fail-closed für alles, was die Bücher als Sperre lesen und hinter einem dunklen
   Schalter steht (Ablösebuch CENTRIC_ABLOESEBUCH, Löschbuch (S-4): 503), und /gesund warnt, bis
   `widerrufbuch-vereinen` die Kopie zurückgeführt hat. Keine Kopie: nichts zu prüfen.
   -------------------------------------------------------------------------- */
export const LETZTE_KOPIE = "widerrufbuch-letzte";
const LESER = { codes: (v) => buchLesen(v), konten: (v) => kontobuchLesen(v), loeschungen: (v) => loeschbuchLesen(v) };

/**
 * @returns {Promise<{fehlend: number, buecher: string[], fehler?: string}>}
 */
/** Befund „keine Kopie“: der Job lief noch nie (oder legt keine Kopie ab). Mit CENTRIC_ABLOESEBUCH=true: 503. */
export const KEINE_KOPIE = "keine Kopie der letzten Buchsicherung";
/** Name im Befund, wenn der Sicherungsjob selbst den Rücksprung gemeldet hat (statt eines Buchs). */
export const JOB_MELDUNG = "Meldung des Sicherungsjobs";
/** B2: höchste gesehene Eintragszahl je Buch, in der Ablage (nicht im Zustand) — fängt einen Rücksprung NUR des Zustands. */
export const HOECHSTSTAND = "widerrufbuch:hoechststand";

/**
 * @returns {Promise<{fehlend: number, buecher: string[], fehler?: string}>}
 */
export async function zustandRuecksprungPruefen() {
  let r = await zustandRuecksprungErheben();
  /* W13 L-1: Fehlt die Kopie oder ist sie nicht prüfbar (etwa während der Job sie ersetzt), einmal nach
     KOPIE_NACHLESEN_MS neu lesen. Ein Befund mit Fehler wird nicht zwischengespeichert (ms 0: die nächste Prüfung des
     Ablösebuchs erhebt neu) — eine kurze Lücke führt so höchstens zu einem einzelnen 503, nie zu 5 Minuten. */
  if (r.fehler && !r.fehler.endsWith("fehlt") && process.env.CENTRIC_ABLOESEBUCH === "true") {
    await new Promise((ok) => setTimeout(ok, KOPIE_NACHLESEN_MS));
    r = await zustandRuecksprungErheben();
  }
  zustandRuecksprungSetzen(r.fehlend, { fehler: r.fehler || null, ...(r.fehler ? { ms: 0 } : {}) });
  return r;
}
/**
 * Vorprüfung VOR dem Einschalten von CENTRIC_ABLOESEBUCH=true (und des Verlustwegs): Wäre das Ablösebuch prüfbar? Mit
 * dem Schalter antwortet jede Anmeldung mit zweitem Faktor 503, wenn es das nicht ist — die Vorprüfung zeigt das vorher.
 * Nur lesend (auch der Höchststand der Bücher wird nicht nachgezogen); nach außen nur Kürzel und Texte ohne Pfade.
 * `verlustwegBereit` zusätzlich mit dem Sicherungsnachweis (z10Sicherungsnachweis: Job, Probe, getrenntes Repository).
 * @param {{jetzt?: number, env?: Record<string, string|undefined>}} [o]
 * @returns {Promise<{abloesebuchBereit: boolean, verlustwegBereit: boolean, punkte: {id: string, ok: boolean, text: string}[]}>}
 */
export async function abloesebuchVorpruefung({ jetzt = Date.now(), env = process.env } = {}) {
  /** @type {{id: string, ok: boolean, text: string}[]} */ const punkte = [];
  const p = (/** @type {string} */ id, /** @type {boolean} */ ok, /** @type {string} */ text) => { punkte.push({ id, ok, text }); return ok; };
  const gebunden = !ENTWICKLUNGSUMGEBUNGEN.includes(String(env.NODE_ENV || "").trim().toLowerCase());
  p("gebunden", gebunden, gebunden ? "NODE_ENV ist nicht development/test: das Ablösebuch ist gebunden."
    : "NODE_ENV ist development oder test: das Ablösebuch wäre nicht gebunden (im Betrieb NODE_ENV=production).");
  const datei = String(env[STATUS_VARIABLE] || "").trim();
  const variable = p("status-variable", datei !== "", datei ? `${STATUS_VARIABLE} ist gesetzt.`
    : `${STATUS_VARIABLE} fehlt (Pfad der beglaubigten Statusdatei des Sicherungsjobs im Zustandsverzeichnis, z. B. /zustand/sicherung-status/widerrufbuch-status.json).`);
  let statusOk = false, kopieOk = false;
  /** @type {{ok: true}|{ok: false, grund: string}} */ let nachweis = { ok: false, grund: "status-fehlt" };
  if (variable) {
    const st = await statusLesen(datei, ART_JOB, { env });
    const lage = sicherungLage(st, { jetzt });
    statusOk = p("status", lage.stufe === "ok", lage.stufe === "ok"
      ? `Statusdatei des Jobs: letzte erfolgreiche Sicherung vor ${lage.alterStunden} Stunden.` : `Statusdatei des Jobs: ${lage.text}`);
    const r = await zustandRuecksprungErheben({ nurLesen: true, env });
    kopieOk = p("kopie", !r.fehler && r.fehlend === 0, r.fehlend > 0
      ? `Rücksprung des Zustands: ${r.fehlend} Einträge der letzten Buchsicherung fehlen in ${r.buecher.join(", ")} (widerrufbuch-vereinen).`
      : r.fehler ? `Kopie der letzten Buchsicherung nicht nutzbar: ${r.fehler} (der Job muss einmal erfolgreich gelaufen sein).`
        : "Kopie der letzten Buchsicherung vorhanden, nichts fehlt.");
    nachweis = await z10Sicherungsnachweis({ jetzt, env });
  } else {
    p("status", false, "Statusdatei nicht prüfbar (Variable fehlt).");
    p("kopie", false, "Kopie der letzten Buchsicherung nicht prüfbar (Variable fehlt).");
  }
  p("sicherungsnachweis", nachweis.ok, nachweis.ok ? "Sicherungsnachweis für den Verlustweg erfüllt (Job, Probe, getrenntes Repository)."
    : `Sicherungsnachweis für den Verlustweg nicht erfüllt: ${"grund" in nachweis ? nachweis.grund : "?"}.`);
  const abloesebuchBereit = gebunden && variable && statusOk && kopieOk;
  return { abloesebuchBereit, verlustwegBereit: abloesebuchBereit && nachweis.ok, punkte };
}

/** W13 L-1: Wartezeit vor dem zweiten Lesen der Kopie. */
export const KOPIE_NACHLESEN_MS = 1000;

/** @param {{nurLesen?: boolean, env?: Record<string, string|undefined>}} [o]  nurLesen: den Höchststand nicht nachziehen (Vorprüfung schreibt nie). */
async function zustandRuecksprungErheben({ nurLesen = false, env = process.env } = {}) {
  const datei = (env[STATUS_VARIABLE] || "").trim();
  if (!datei) return { fehlend: 0, buecher: [], fehler: `${STATUS_VARIABLE} fehlt` };
  const kopie = path.join(path.dirname(datei), LETZTE_KOPIE);
  /* Beglaubigung der Kopien (sicherungsstatus.mjs): in der Auslieferung zählt nur eine Kopie, deren Prüfsumme der Host gesiegelt
     hat — sonst ersetzte eine ältere, gültig gesiegelte Kopie die neue und verdeckte einen Rücksprung. */
  const beglaubigung = await kopienPruefen(kopie, [...Object.values(BUECHER), ...Object.values(ZUSATZ_BUECHER), ...Object.values(JSON_SET_BUECHER)], { env });
  if (beglaubigung.fehler) return { fehlend: 0, buecher: [], fehler: beglaubigung.fehler };
  let fehlend = 0, kopien = 0;
  /** @type {string[]} */ const buecher = [];
  /** @type {any} */ let store = null, hoechst = null;
  try {
    const { getStore } = await import("./ablage.mjs");
    store = getStore({ name: "centric", consistency: "strong" });
    const h = await store.get(HOECHSTSTAND, { type: "json" });
    hoechst = h && typeof h === "object" && !Array.isArray(h) ? h : {};
  } catch { store = null; hoechst = null; }
  /** @type {Record<string, number>} */ const zahlen = {};
  try {
    const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
    const verz = zustandsVerzeichnis();
    for (const [art, n] of Object.entries(BUECHER)) {
      let jetzt = null;
      try { jetzt = await LESER[art](verz); } catch { return { fehlend: 0, buecher: [], fehler: `Buch ${n} nicht prüfbar` }; }
      let f = 0;
      let alt = null;
      let da = true;
      try { await stat(path.join(kopie, n)); }
      catch (e) {
        if (/** @type {any} */ (e)?.code === "ENOENT") da = false;
        else return { fehlend: 0, buecher: [], fehler: `Kopie ${n} nicht prüfbar` };
      }
      if (da) {
        try { alt = await LESER[art](kopie); } catch { return { fehlend: 0, buecher: [], fehler: `Kopie ${n} nicht prüfbar` }; }
        if (alt) {
          kopien++;
          if (jetzt && !gemeinsameHerkunft(jetzt, alt)) return { fehlend: 0, buecher: [], fehler: `Kopie ${n} aus anderer Umgebung` };
          f = fehlendeEintraege(jetzt, alt, /** @type {any} */ (art));
        }
      }
      /* B2: weniger Einträge als je gesehen (zustand-fremd gemerkt). */
      const z = eintragZahl(jetzt, /** @type {any} */ (art));
      zahlen[art] = z;
      if (hoechst && Number.isInteger(hoechst[art]) && hoechst[art] > z) f = Math.max(f, hoechst[art] - z);
      if (f > 0) { fehlend += f; buecher.push(n); }
    }
    for (const z of Object.values(ZUSATZ_BUECHER)) {
      let vorRoh = null;
      try { vorRoh = await readFile(path.join(kopie, z)); }
      catch (e) {
        if (/** @type {any} */ (e)?.code !== "ENOENT") return { fehlend: 0, buecher: [], fehler: `Kopie ${z} nicht prüfbar` };
      }
      if (!vorRoh || vorRoh.length === 0) continue;
      let aktRoh = null;
      try { aktRoh = await readFile(path.join(verz, z)); }
      catch (e) {
        if (/** @type {any} */ (e)?.code !== "ENOENT") return { fehlend: 0, buecher: [], fehler: `Buch ${z} nicht prüfbar` };
      }
      const zf = appendOnlyFehlend(aktRoh, vorRoh);
      if (zf > 0) { fehlend += zf; buecher.push(z); }
    }
    for (const j of Object.values(JSON_SET_BUECHER)) {
      let vorRoh = null;
      try { vorRoh = await readFile(path.join(kopie, j)); }
      catch (e) {
        if (/** @type {any} */ (e)?.code !== "ENOENT") return { fehlend: 0, buecher: [], fehler: `Kopie ${j} nicht prüfbar` };
      }
      if (vorRoh === null) continue;
      let vor;
      try { vor = jsonSetParsen(vorRoh); }
      catch { return { fehlend: 0, buecher: [], fehler: `Kopie ${j} nicht prüfbar` }; }
      const aktPfad = path.join(verz, j);
      let akt = null;
      let aktDa = true;
      try {
        const lst = await lstat(aktPfad);
        if (!lst.isFile()) return { fehlend: 0, buecher: [], fehler: `Buch ${j} nicht prüfbar` };
      } catch (e) {
        if (/** @type {any} */ (e)?.code === "ENOENT") aktDa = false;
        else return { fehlend: 0, buecher: [], fehler: `Buch ${j} nicht prüfbar` };
      }
      if (aktDa) {
        let aktRoh;
        try { aktRoh = await readFile(aktPfad); }
        catch (e) {
          if (/** @type {any} */ (e)?.code === "ENOENT") aktRoh = null;
          else return { fehlend: 0, buecher: [], fehler: `Buch ${j} nicht prüfbar` };
        }
        if (aktRoh !== null) {
          try { akt = jsonSetParsen(aktRoh); }
          catch { return { fehlend: 0, buecher: [], fehler: `Buch ${j} nicht prüfbar` }; }
        }
      }
      const jf = jsonSetFehlend(akt, vor);
      if (jf > 0) { fehlend += jf; buecher.push(j); }
    }
  } catch (e) { return { fehlend: 0, buecher: [], fehler: String(/** @type {Error} */ (e).message || e).slice(0, 80) }; }
  /* Meldung des Jobs: Hat der Sicherungsjob gegen sein Repository außer Haus einen Rücksprung erkannt (Status „ruecksprung“,
     beglaubigt), gilt das hier wie ein Befund der Kopie. Die Kopie liegt im Zustandsverzeichnis und läge nach einem Schnappschuss
     über Ablage UND Zustand mit zurück; der Job vergleicht dagegen mit der Sicherung außer Haus. Erst der nächste erfolgreiche
     Lauf (nach widerrufbuch-vereinen) nimmt die Meldung zurück. */
  const meldung = await statusLesen(datei, ART_JOB, { env });
  if (istMap(meldung) && meldung !== NICHT_BEGLAUBIGT && meldung.ergebnis === "ruecksprung") {
    fehlend += Number.isInteger(meldung.fehlend) && meldung.fehlend > 0 ? meldung.fehlend : 1;
    buecher.push(JOB_MELDUNG);
  }
  /* Höchststand nachziehen (nur wenn nichts fehlt; nie verkleinern). */
  if (store && hoechst && !fehlend && !nurLesen) {
    const neu = { ...hoechst };
    let anders = false;
    for (const [art, z] of Object.entries(zahlen)) if (!(Number.isInteger(neu[art]) && neu[art] >= z)) { neu[art] = z; anders = true; }
    if (anders) await store.setJSON(HOECHSTSTAND, neu).catch(() => {});
  }
  return { fehlend, buecher, ...(kopien ? {} : { fehler: KEINE_KOPIE }) };
}
