/* ==========================================================================
   MONATSABSCHLUSS (WP-16)

   Ein abgeschlossener Monat ist für die Ist-Zeiten unveränderlich, bis die
   Leitung ihn wiederöffnet. Gesperrt werden alle Schreibwege, die eine
   Ist-Zeit dieses Monats berühren — serverseitig, für jede Rolle:

     - POST /api/stempeln (auch ein offline erfasster Stempel aus dem
       Puffer, WP-07): 409 MONAT_ABGESCHLOSSEN, nie still verworfen — der
       abgewiesene Stempel steht für die Leitung am Abschluss (`abgewiesen`),
       auf dem Gerät bleibt er mit Grund sichtbar und lässt sich nach dem
       Wiederöffnen erneut senden;
     - POST /api/stempel-korrektur, /api/korrektur-antrag,
       /api/korrektur-entscheiden (WP-06, WP-14), /api/zeit-bestaetigen
       (Selbstauskunft): 409 MONAT_ABGESCHLOSSEN;
     - PUT /api/bestand: eine Änderung an `erfassung` oder `einstempeln` eines
       abgeschlossenen Monats ist 403 MONAT_ABGESCHLOSSEN (Ausnahme wie bei
       WP-06: der Löschlauf nach Ablauf der Aufbewahrungsfrist). Der Abschluss
       selbst (`monatsabschluss`) kommt beim Speichern immer aus dem
       gespeicherten Stand — über das Speichern lässt sich kein Monat
       abschließen oder wiederöffnen;
     - POST /api/wiederherstellen: Abschlussstand und Ist-Zeiten
       abgeschlossener Monate bleiben, wie sie heute sind.

   Abschließen dürfen Leitung, Planung und die Kundenrolle (staff.edit,
   Vollschreibrecht); wiederöffnen nur Leitung und Kundenrolle (org.edit) —
   immer mit Grund, protokolliert mit Wann und Wer. Korrekturen nach dem
   Wiederöffnen sind weiter Ereignisse am Stempel (WP-06) und tragen die
   Kennung der Wiederöffnung (`nachWiederoeffnung`).

   Datenschutz (H8+): Beschäftigte, Betriebsrat und Schichtverantwortung
   sehen nur, ob ein Monat abgeschlossen ist — nicht wer, wann, warum, keine
   abgewiesenen Stempel anderer (sicht.mjs, abschlussStatus).

   Form: m.monatsabschluss["JJJJ-MM"] = { abgeschlossen, am, wer, abdruck?,
   verlauf: [{ id, art: "abschluss"|"wiederoeffnung", am, wer, grund, … }],
   abgewiesen?: [{ personId, datum, art, zeit, zeitAm, offline, ereignis, am, anzahl?, abschnitt? }],
   abgewiesenGezaehlt?: { personId: Anzahl } }.
   `abdruck` ist eine Prüfsumme der Ist-Daten des Monats zum Abschluss —
   eine Änderungsanzeige (wer direkt auf die Ablage schreibt, kann sie
   neu berechnen; sie ist kein Manipulationsschutz).

   EINGEFRORENES IST (Review H1, isteinfrieren.mjs): Der Abschluss friert das
   Ist je Person und Tag ein (m.istEingefroren, auch Planzeit-Anteile, Pause
   der Dienstart, Abwesenheit). Plan, Dienstarten und Abwesenheiten bleiben
   änderbar, wirken auf den abgeschlossenen Monat aber nicht mehr: Konto,
   Lohnausgabe/DATEV, Zuschläge, Betriebsrat-Auswertung rechnen dort nur mit
   dem eingefrorenen Ist. Es gehört zu den Ist-Feldern (Prüfsumme, PUT-Sperre,
   Wiederherstellen); Wiederöffnen verwirft es (im Verlauf: wie viele
   Personentage das neu gerechnete Ist abweicht).

   KORREKTURREVISIONEN (WP-16c): Nach bestätigtem Lohnexport ist der Monat gegen einfaches Wiederöffnen gesperrt. Eine
   nachträgliche Änderung läuft als neue Revision: `korrektur-beginnen` (nur Leitung, org.edit; Anlass und Grund) legt
   die exportierte Revision N unverändert in `revisionen` ab (Zeitpunkt, Berechtigte, Abdruck, Kennung, die ausgegebenen
   Lohnzeilen kompakt), öffnet den Monat für Korrekturen (wie nach dem Wiederöffnen; das Freeze wird verworfen) und führt
   die Revision N+1. `abschliessen` schließt Revision N+1 und rechnet die Differenz der Lohnzeilen zur Revision N. Ist
   die Differenz nicht leer (lohnrelevant), braucht der Abschluss die Freigabe einer ZWEITEN Person
   (`korrektur-freigeben`, org.edit, andere Person als die, die begonnen hat), gebunden an genau diese Differenz und
   diesen Ist-Stand — jede weitere Änderung macht sie ungültig. Der Korrekturexport (`exportZeilenFuer`) enthält nur die
   Differenzzeilen, gekennzeichnet „Korrektur R2 zu R1“; er wird wie der erste Export bestätigt (`lohnexport`). Es gibt
   keine Wiederöffnungsfrist; maßgeblich ist der Exportstatus der laufenden Revision.

   ABGEWIESENE STEMPEL (Review M2/M3): höchstens ABGEWIESEN_JE_PERSON
   Einträge je Person, je Person, Tag und Art zusammengefasst (anzahl);
   alles über der Obergrenze nur gezählt; Offline-Zeiten älter als 48 h
   gekennzeichnet (alt). Löschfrist wie die Gründe (aufbewahrung.mjs), in der
   Auskunft (auskunft.mjs), bei Anonymisierung oder Löschung der Person weg.
   ========================================================================== */

import { loeschStichtag } from "./stempelintegritaet.mjs";
import { synchron, TAKT, eigenSetzen, vereinigtSchritte, monatsTeil } from "./nachgeben.mjs";
import { kontobasis } from "./stundenkonto-beginn.mjs";
import { istPrueffall } from "./pruefstand.mjs";
import { geraeumtVor } from "./stundenkonto-uebertrag.mjs";
import { IST_EINGEFROREN, istEinfrieren, istEinfrierenSchritte, istAbweichungen, zuschlagAbweichungen, FREEZE_SCHEMA, freezeStatus, datevAusFreeze, datevHinweise,
  ohneEintrittPrueffaelle, OHNE_EINTRITT_TEXT, abschlussLuecken } from "./isteinfrieren.mjs";
import { abschlussPersonenRaeumen } from "./aufbewahrung.mjs";
import { ketteAn } from "./kette.mjs";
/* W93: Lesender Stand des Abschlusses als Blattmodul (kein Importzyklus über modul-berichtigung.mjs); hier weiter exportiert. */
import { MONAT, ABSCHLUSS_FELD, monatVon, abschlussEintrag, monatAbgeschlossen } from "./monatsabschluss-stand.mjs";
import { konfliktUngeklaert } from "./modul-stempelabschnitt.mjs";
export { MONAT, ABSCHLUSS_FELD, monatVon, abschlussEintrag, monatAbgeschlossen };
/** W52: dieselbe Person — mit Einzelrecht-Schalter auch eine zweite Identität (gleiche Personalnummer). */
/* Drift-Wächter (intelligence-rechenpool-planer, -planer-projektion): Dieses Modul liegt in der Rechenkette des Planers und
   darf weder schalter.mjs noch lohnfreigabe-person.mjs importieren. Die Identitätsprüfung des Einzelrechts (S7, W52; nur mit
   CENTRIC_LOHN_FREIGABE_PERSON) reicht daten.mjs als `opt.selbeIdentitaet` herein; ohne sie zählt nur die Personenkennung. */
const dieselbe = (m, a, b, opt) => String(a) === String(b)
  || (!!opt && typeof opt.selbeIdentitaet === "function" && opt.selbeIdentitaet(m, a, b) === true);

/* Drift-Wächter (intelligence-planer-projektion): personalnummer.mjs bleibt außerhalb des Importbaums der Rechenkette;
   deshalb lokal dieselbe Normalisierung wie personalnummerNorm/fruehereNummern. */
const pnrNorm = (x) => (typeof x === "string" || typeof x === "number" ? String(x).trim().toLowerCase() : "");
const frueherePnr = (p) => {
  const l = objekt(p) && Array.isArray(p.frueherePersonalnummern) ? p.frueherePersonalnummern : [];
  return [...new Set(l.map(pnrNorm).filter(Boolean))];
};

/** Prüft, ob eine Lohnzeile der handelnden Person gehört — inklusive normalisierter/früherer Personalnummer,
    ID-Fallback aus älterem Freeze (ohne Fehlalarm bei Kollision mit fremder aktueller Personalnummer) sowie
    Zweitidentität, sofern opt.selbeIdentitaet gesetzt ist. */
function eigeneLohnzeile(m, ich, zeilen, opt) {
  const personen = Array.isArray(m && m.personen) ? m.personen : [];
  const eigene = personen.filter((x) => objekt(x) && dieselbe(m, x.id, ich, opt));
  const eigeneIds = new Set(eigene.map((x) => String(x.id)));
  const fremdeAktuell = new Set(
    personen
      .filter((x) => objekt(x) && !eigeneIds.has(String(x.id)))
      .map((x) => pnrNorm(x.personalnummer))
      .filter(Boolean),
  );
  const nummern = new Set();
  if (!eigene.length) {
    const fallback = pnrNorm(ich);
    if (fallback) nummern.add(fallback);
  }
  for (const p of eigene) {
    const aktuell = pnrNorm(p.personalnummer);
    const pid = pnrNorm(p.id);
    if (aktuell) nummern.add(aktuell);
    for (const altNr of frueherePnr(p)) nummern.add(altNr);
    if (pid && (!aktuell || !fremdeAktuell.has(pid))) nummern.add(pid);
  }
  return (Array.isArray(zeilen) ? zeilen : []).some((z) => {
    const nr = pnrNorm(z && z.personalnummer);
    return nr !== "" && nummern.has(nr);
  });
}

export { abschlussPersonenRaeumen };

/* LOHNEXPORT_AN — harte Konstante nach dem Muster von PLANER_AN (engine/planer.mjs), ausdrücklich NICHT über die Umgebung
   schaltbar; Gate G3 (docs/acc45/RELEASE-UNFERTIG.json) prüft ihren Sollwert. Der V4.0-Schnitt (2026-11-29, #647) hatte sie auf
   false gesetzt; die Betreiberanweisung vom 2026-11-29 (abends) aktiviert alle Funktionen für berechtigte Rollen: Lohnexport
   bestätigen und Korrekturrevision nach dem Lohnexport (WP-16c) laufen. Die Bremse bleibt als Notschalter im Code: stünde die
   Konstante auf false, wiese POST /api/monatsabschluss die vier Aktionen nach Rolle und Bremse mit 409 LOHNEXPORT_NICHT_FREIGEGEBEN
   ab (daten.mjs, vor jedem Lesen und Schreiben des Bestands). Rolle, Mandantentrennung, Fachprüfung und Datenverlustschutz gelten
   unverändert. Die Zuschlagsbasis (Anwesenheit statt Arbeitszeit nach Pause, WP16C-Q10) ist fachlich extern offen; die
   Lohnausgabe kennzeichnet sie als vorläufig. */
export const LOHNEXPORT_AN = true;
/** Die Aktionen hinter LOHNEXPORT_AN (Lohnexport bestätigen und die Korrekturrevision danach, WP-16c). */
export const LOHNEXPORT_AKTIONEN = Object.freeze(["lohnexport", "korrektur-beginnen", "korrektur-freigeben", "korrektur-verwerfen"]);
export const LOHNEXPORT_NICHT_FREIGEGEBEN = "LOHNEXPORT_NICHT_FREIGEGEBEN";
/** Kennzeichnung der Zuschlagsbasis (Betreiberanweisung 2026-11-29, Frage WP16C-Q10 extern offen): Der Ist-Stand rechnet die
 *  Anwesenheit, nicht die Arbeitszeit nach Pause. Erscheint in der Lohnausgabe, im Blatt zum Gegenlesen und in der Rückmeldung
 *  der Ausgabe — nie in der CSV-Datei selbst (Spaltenstruktur und Dateiname bleiben). */
export const ZUSCHLAGSBASIS_HINWEIS = "Zuschlagsbasis vorläufig: Prüfung durch das Lohnbüro steht aus.";

/* SHA-256 ohne node:crypto: Diese Datei erreicht über sicht.mjs und
   rechte.mjs auch die Oberfläche (Vite-Bündel), dort gibt es node:crypto
   nicht. Nur für die Prüfsumme der Ist-Daten, kein Geheimnis. */
const K256 = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb,
  0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f,
  0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
let _sha256Schnell = null;
let _sha256Hasher = null;
/** Nur serverseitig (z. B. bestand.mjs): registriert native node:crypto-SHA-256 (identische Ausgabe zu sha256HexJs). */
export function sha256FunktionSetzen(fn) {
  _sha256Schnell = typeof fn === "function" ? fn : null;
}
/** Nur serverseitig (z. B. bestand.mjs): registriert inkrementellen node:crypto-SHA-256-Hasher (identische Ausgabe zu sha256Hex). */
export function sha256HasherFunktionSetzen(fn) {
  _sha256Hasher = typeof fn === "function" ? fn : null;
}

export function sha256HexJs(text) {
  const daten = new TextEncoder().encode(String(text));
  const laenge = daten.length;
  const bloecke = Math.ceil((laenge + 9) / 64);
  const b = new Uint8Array(bloecke * 64);
  b.set(daten);
  b[laenge] = 0x80;
  const bits = laenge * 8;
  const dv = new DataView(b.buffer);
  dv.setUint32(b.length - 8, Math.floor(bits / 0x100000000));
  dv.setUint32(b.length - 4, bits >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < b.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, bb, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += bb; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return [...h].map((x) => x.toString(16).padStart(8, "0")).join("");
}

export function sha256Hex(text) {
  return _sha256Schnell ? _sha256Schnell(String(text)) : sha256HexJs(text);
}

const TAG = /^\d{4}-\d{2}-\d{2}$/;
export const UNGUELTIGER_MONAT = "UNGUELTIGER_MONAT";

/**
 * Eingangsprüfung des Monats der Abschlussaktionen (P2-12), vor jeder Zustandsänderung. Falsche Form (auch kein Text):
 * 422 wie bisher. Ein Jahr außerhalb 2000–2999 (dieselbe Grenze wie kalendertagEcht; die Zeitbasis rechnet dort nicht):
 * - "anlegen" (abschliessen, lohnexportBestaetigen, korrekturFreigeben): 422 UNGUELTIGER_MONAT.
 * - "oeffnen" (wiederoeffnen, korrekturBeginnen): 409 UNGUELTIGER_MONAT, auch wenn ein Abschluss gespeichert ist — ein
 *   Altmonat bleibt abgeschlossen (und exportiert); das Öffnen wäre eine Einbahnstraße, weil er sich danach nicht mehr
 *   abschließen ließe. Änderung nur durch den Betreiber (Betreiberentscheidung).
 * - "verwerfen" (korrekturVerwerfen): eine im Bestand schon laufende Korrektur eines Altmonats darf verworfen werden
 *   (nichts bleibt hängen); ohne gespeicherten Abschluss 422.
 * @param {unknown} monat @param {"anlegen"|"oeffnen"|"verwerfen"} art @param {any} [bestand]
 * @returns {null | {status: number, grund: string, code?: string}}
 */
function monatEingangFehler(monat, art, bestand = null) {
  if (typeof monat !== "string" || !MONAT.test(monat)) return { status: 422, grund: "Kein gültiger Monat (JJJJ-MM)." };
  const j = Number(monat.slice(0, 4));
  if (j >= 2000 && j <= 2999) return null;
  if (art === "oeffnen")
    return { status: 409, code: UNGUELTIGER_MONAT,
      grund: `Monat außerhalb der unterstützten Jahre 2000–2999: ${monat} bleibt, wie er ist. Eine Änderung nur durch den Betreiber.` };
  if (art === "verwerfen" && bestand && abschlussEintrag(bestand, monat)) return null;
  return { status: 422, grund: "Kein gültiger Monat (Jahr 2000 bis 2999).", code: UNGUELTIGER_MONAT };
}
export const MONAT_ABGESCHLOSSEN = "MONAT_ABGESCHLOSSEN";
/** Wiederöffnen nach bestätigtem Lohnexport: abgelehnt, Korrektur nur über den Revisionsprozess (WP-16c). */
export const KORREKTUR_ERFORDERLICH = "KORREKTUR_ERFORDERLICH";
/** Lohnexport bestätigen ohne den Stand der ausgegebenen Datei (Prüfsumme, Abschluss, Revision, Zeilen). */
export const EXPORTSTAND_FEHLT = "EXPORTSTAND_FEHLT";
/** Lohnexport für diesen Monat wurde bereits bestätigt (auch Altbestand mit lohnexportiert: true). */
export const LOHNEXPORT_BEREITS_BESTAETIGT = "LOHNEXPORT_BEREITS_BESTAETIGT";
/** Die ausgegebene Datei gehört zu einem anderen Abschlussstand (Rennen: wiederöffnet, geändert, neu abgeschlossen). */
export const EXPORTSTAND_ABWEICHEND = "EXPORTSTAND_ABWEICHEND";
/** Der Abschluss ist nicht reproduzierbar (Schema < 3 oder unbekannt): erst erneut abschließen. */
export const FREEZE_NICHT_REPRODUZIERBAR = "FREEZE_NICHT_REPRODUZIERBAR";
/** Lohnexport mit Vormonaten des Jahres, die offen sind oder beim Abschluss offen waren (Konto vorläufig; Nachtrag vierter Review A-1). */
export const VORMONAT_OFFEN = "VORMONAT_OFFEN";
/** Lohnexport, obwohl ein Vormonat seit dem Abschluss wiederöffnet und neu abgeschlossen wurde (Konto veraltet; A-1). */
export const VORMONAT_GEAENDERT = "VORMONAT_GEAENDERT";
/** Kategorien der ausdrücklichen Überstimmung (trotzVormonat) — die Spur nennt nur die Kategorie, nie den Freitext. */
export const VORMONAT_KATEGORIEN = Object.freeze({
  vor_inbetriebnahme: "Vormonate vor der Inbetriebnahme — keine Zeitdaten in CENTRIC",
  abgestimmt: "Mit dem Lohnbüro abgestimmt",
  ausgleich_folgemonat: "Abweichung wird im Folgemonat ausgeglichen",
  sonstiges: "Sonstiges (siehe Begründung)",
});
/** WP-16c: Abschluss einer Korrekturrevision mit lohnrelevanter Differenz ohne gültige Freigabe einer zweiten Person. */
export const KORREKTUR_FREIGABE_ERFORDERLICH = "KORREKTUR_FREIGABE_ERFORDERLICH";
/** WP-16c: Die exportierte Revision lässt sich nicht reproduzieren (Freeze gelöscht/unbrauchbar) — keine Differenz möglich. */
export const KORREKTUR_BASIS_FEHLT = "KORREKTUR_BASIS_FEHLT";
/** WP-16c: Die heute erzeugten Lohnzeilen weichen von den bestätigten ab (z. B. Anonymisierung) — nur ausdrücklich. */
export const KORREKTUR_BASIS_ABWEICHEND = "KORREKTUR_BASIS_ABWEICHEND";
/** WP-16c: Die Freigabe nennt die Differenz nicht (oder eine andere als heute) — die Vorschau steht in der Antwort. */
export const KORREKTUR_DIFFERENZ_FEHLT = "KORREKTUR_DIFFERENZ_FEHLT";
/** Anlässe einer Korrekturrevision (nur Kennzeichnung im Verlauf; kein Einfluss auf die Regeln). */
export const KORREKTUR_ANLAESSE = Object.freeze({
  fehler: "Fehler in den Zeiten",
  nachtrag: "Nachgereichte Zeiten (z. B. spät eingegangene Offline-Stempel)",
  gesetzlich: "Gesetzlich erforderliche Berichtigung",
  sonstiges: "Sonstiges (siehe Begründung)",
});
/** W9-Lohn 6: Exportformen des Korrekturexports. „differenz“ (Vorgabe, wie bisher) oder „storno“ (Storno und Neubuchung,
    nur mit CENTRIC_LOHN_STORNO). Keine DATEV-Vorgabe — nur die Form der Zeilen. */
export const EXPORTFORMEN = Object.freeze({ differenz: "Differenzkorrektur", storno: "Storno und Neubuchung" });
/** Höchstens so viele abgelegte Revisionen je Monat (Größe des Bestands). */
export const REVISIONEN_MAX = 50;
/** Speicherschutz: höchstens so viele Mitwirkende je Korrekturrevision werden einzeln vermerkt. Darüber (autorenVoll) können die
    gelisteten Mitwirkenden nicht freigeben — jede nicht gelistete Person mit org.edit schon. */
export const AUTOREN_MAX = 200;
export const WIEDEROEFFNEN_GRUND_MIN = 10;
export const ABSCHLUSS_GRUND_MAX = 500;
export const ABSCHLUSS_VERLAUF_MAX = 200;
export const ABGEWIESEN_MAX = 200;
/** Höchstens so viele abgewiesene Stempel je Person und Monat einzeln (Review M3); darüber nur gezählt. */
export const ABGEWIESEN_JE_PERSON = 20;
/** Obergrenzen der Zähler: je Eintrag `anzahl` (Person, Tag, Art) und je Person `abgewiesenGezaehlt`. Erreicht,
    wächst nichts mehr — kein Schreibvorgang mehr. Je Person und Monat also höchstens etwa
    ABGEWIESEN_JE_PERSON × ABGEWIESEN_ANZAHL_MAX + ABGEWIESEN_GEZAEHLT_MAX Schreibvorgänge (dazu die Bremse je Person). */
export const ABGEWIESEN_ANZAHL_MAX = 10;
export const ABGEWIESEN_GEZAEHLT_MAX = 99;
/** Offline-Zeiten, die älter als 48 Stunden ankommen (wie OFFLINE_MAX_ALTER_MS, WP-07): als `alt` gekennzeichnet. */
export const ABGEWIESEN_ALT_MS = 48 * 60 * 60 * 1000;
/** Die Sammlungen, die der Abschluss sperrt (Ist-Zeiten und Stempel samt Korrekturen und Anträgen) und das eingefrorene Ist. */
export const IST_FELDER = Object.freeze(["einstempeln", "erfassung", IST_EINGEFROREN]);

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** Läuft die Korrekturrevision (in Arbeit oder verworfen, aber noch nicht neu abgeschlossen)? Dann gilt weiter die Differenzprüfung. */
const laeuft = (k) => objekt(k) && (k.offen === true || k.verworfen === true);
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/* Wie `gleich` (JSON-Gleichheit, Reihenfolge der Schlüssel zählt), aber ohne Zeichenketten zu bauen —
   abschlussWiderspruch vergleicht je PUT alle Ist-Einträge abgeschlossener Monate (WP-16, Nachtrag M-neu-1). */
function gleichWert(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return gleich(a, b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!gleichWert(a[i], b[i])) return false;
    return true;
  }
  /* Schneller Weg: dieselben Schlüssel in derselben Reihenfolge mit gleichen Werten. Sonst entscheidet die
     JSON-Gleichheit wie vorher (Reihenfolge, undefined, Sonderfälle). */
  let na = 0;
  for (const k in a) {
    if (!Object.prototype.hasOwnProperty.call(a, k)) continue;
    na++;
    if (!gleichWert(a[k], b[k])) return gleich(a, b);
  }
  let nb = 0, reihenfolge = true;
  const ka = na <= 64 ? Object.keys(a) : null;
  for (const k in b) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) continue;
    if (ka && ka[nb] !== k) reihenfolge = false;
    nb++;
  }
  return na === nb && reihenfolge ? true : gleich(a, b);
}
const MONATSNAMEN = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** Lesbarer Monat: „Oktober 2026". */
export const monatText = (monat) => (MONAT.test(String(monat))
  ? `${MONATSNAMEN[Number(monat.slice(5, 7)) - 1]} ${monat.slice(0, 4)}` : String(monat));
const monatDesSchluessels = (k) => monatVon(String(k).split("|")[1] || "");
/** Gehört der Schlüssel zum Monat? Ohne split/RegExp, exakt gleichwertig zu monatDesSchluessels(k) === monat. */
const ziff = (c) => c >= 48 && c <= 57;
const monatGueltig7 = (m) => typeof m === "string" && m.length === 7
  && ziff(m.charCodeAt(0)) && ziff(m.charCodeAt(1)) && ziff(m.charCodeAt(2)) && ziff(m.charCodeAt(3))
  && m.charCodeAt(4) === 45
  && ((m.charCodeAt(5) === 48 && m.charCodeAt(6) >= 49 && m.charCodeAt(6) <= 57)
    || (m.charCodeAt(5) === 49 && m.charCodeAt(6) >= 48 && m.charCodeAt(6) <= 50));
const imMonat = (k, monat) => {
  if (!monatGueltig7(monat)) return false;
  const s = String(k);
  const i = s.indexOf("|");
  if (i < 0 || !s.startsWith(monat, i + 1)) return false;
  const j = s.indexOf("|", i + 1);
  const len = (j < 0 ? s.length : j) - (i + 1);
  return len === 7 || (len === 10 && s.charCodeAt(i + 8) === 45 && ziff(s.charCodeAt(i + 9)) && ziff(s.charCodeAt(i + 10)));
};

/** Gehört der Schlüssel zu einem Monat bis einschließlich `monat` (ohne Jahresgrenze)? Für die Mitwirkenden einer Korrektur. */
const bisMonat = (k, monat) => { const mon = monatDesSchluessels(k); return mon !== null && mon !== undefined && mon <= monat; };

/** Alle abgeschlossenen Monate des Betriebs. */
export function abgeschlosseneMonate(m) {
  const a = m && objekt(m[ABSCHLUSS_FELD]) ? m[ABSCHLUSS_FELD] : {};
  return Object.keys(a).filter((mon) => MONAT.test(mon) && objekt(a[mon]) && a[mon].abgeschlossen === true).sort();
}

/**
 * Die Absage eines Schreibwegs für einen Tag eines abgeschlossenen Monats —
 * oder null, wenn der Monat offen ist.
 * @returns {null | {status: number, code: string, monat: string, grund: string, lohnexportiert?: boolean}}
 */
export function abschlussSperre(m, datum) {
  if (!monatAbgeschlossen(m, datum)) return null;
  const monat = /** @type {string} */ (monatVon(datum));
  /* Nach bestätigtem Lohnexport (WP-16, Nachtrag dritter Review N-a): kein Wiederöffnen mehr — Nachträge nur über den
     Korrekturprozess. Beschäftigte sehen den Status als `lohnexportiert` (abschlussStatus). */
  const e = abschlussEintrag(m, monat);
  if (e && (objekt(e.lohnexport) || e.lohnexportiert === true))
    return { status: 409, code: MONAT_ABGESCHLOSSEN, monat, lohnexportiert: true,
      grund: `Der Monat ${monatText(monat)} ist abgeschlossen und der Lohnexport bestätigt. Ist-Zeiten dieses Monats ändern sich nur noch über den Korrekturprozess der Leitung.` };
  return { status: 409, code: MONAT_ABGESCHLOSSEN, monat,
    grund: `Der Monat ${monatText(monat)} ist abgeschlossen. Ist-Zeiten dieses Monats ändern sich erst, wenn die Leitung ihn wiederöffnet.` };
}

/* --------------------------------------------------------------------------
   Prüfsumme der Ist-Daten eines Monats
   -------------------------------------------------------------------------- */
function geordnet(x) {
  if (Array.isArray(x)) {
    const out = new Array(x.length);
    for (let i = 0; i < x.length; i++) out[i] = geordnet(x[i]);
    return out;
  }
  if (objekt(x)) {
    const ks = Object.keys(x).sort();
    const out = {};
    for (let i = 0; i < ks.length; i++) {
      const k = ks[i];
      eigenSetzen(out, k, geordnet(x[k]));
    }
    return out;
  }
  return x;
}
/** Die Ist-Daten (Stempel, Erfassung, eingefrorenes Ist) eines Monats, Schlüssel geordnet. */
export function istDesMonats(m, monat) {
  return synchron(istDesMonatsSchritte(m, monat));
}
/** Dasselbe als Schritte (W139): `yield` alle TAKT Schlüssel; ein Durchlauf ohne doppeltes Sortieren oder Object.fromEntries. */
export function* istDesMonatsSchritte(m, monat) {
  const aus = {};
  for (const feld of IST_FELDER) {
    const w = (m && monatsTeil(m[feld], monat)) || (m && objekt(m[feld]) ? m[feld] : {});
    const ks = [];
    const roh = Object.keys(w);
    let n = 0;
    for (let i = 0; i < roh.length; i++) {
      const k = roh[i];
      if (imMonat(k, monat)) ks.push(k);
      if ((++n & (TAKT - 1)) === 0) yield;
    }
    ks.sort();
    const obj = {};
    for (let i = 0; i < ks.length; i++) {
      const k = ks[i];
      eigenSetzen(obj, k, geordnet(w[k]));
      if ((++n & (TAKT - 1)) === 0) yield;
    }
    aus[feld] = obj;
    yield;
  }
  return aus;
}
function einfachJsonString(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 32 || c === 34 || c === 92 || (c >= 0xD800 && c <= 0xDFFF)) return JSON.stringify(s);
  }
  return `"${s}"`;
}
function geordnetJson(x) {
  if (x === null) return "null";
  const t = typeof x;
  if (t === "string") return einfachJsonString(x);
  if (t === "number") return Number.isFinite(x) ? String(x) : "null";
  if (t === "boolean") return x ? "true" : "false";
  if (t !== "object") return undefined;
  if (Array.isArray(x)) {
    const len = x.length;
    if (len === 0) return "[]";
    let out = "[";
    for (let i = 0; i < len; i++) {
      if (i) out += ",";
      const s = geordnetJson(x[i]);
      out += s === undefined ? "null" : s;
    }
    return `${out}]`;
  }
  const ks = Object.keys(x);
  const len = ks.length;
  if (len === 0) return "{}";
  let sortiert = true;
  for (let i = 1; i < len; i++) {
    if (ks[i - 1] > ks[i]) { sortiert = false; break; }
  }
  if (!sortiert) ks.sort();
  let out = "{";
  let erst = true;
  for (let i = 0; i < len; i++) {
    const k = ks[i];
    const sv = geordnetJson(x[k]);
    if (sv === undefined) continue;
    out += erst ? `${einfachJsonString(k)}:${sv}` : `,${einfachJsonString(k)}:${sv}`;
    erst = false;
  }
  return `${out}}`;
}
/** Prüfsumme der Ist-Daten eines Monats (32 Hex-Zeichen, SHA-256). */
export function istAbdruck(m, monat) {
  return synchron(istAbdruckSchritte(m, monat));
}
/** Dasselbe als Schritte (W139): streamt sortiertes JSON stückweise in SHA-256 ohne 25k Objektklone und ohne Gesamtstring. */
export function* istAbdruckSchritte(m, monat) {
  const hasher = _sha256Hasher ? _sha256Hasher() : null;
  const teile = hasher ? null : [];
  let puffer = "{";
  const schreiben = (s) => {
    puffer += s;
    if (puffer.length >= 65536) {
      if (hasher) hasher.update(puffer);
      else teile.push(puffer);
      puffer = "";
    }
  };
  let n = 0;
  for (let fi = 0; fi < IST_FELDER.length; fi++) {
    const feld = IST_FELDER[fi];
    schreiben(`${fi ? "," : ""}${JSON.stringify(feld)}:{`);
    const w = (m && monatsTeil(m[feld], monat)) || (m && objekt(m[feld]) ? m[feld] : {});
    const ks = [];
    const roh = Object.keys(w);
    for (let i = 0; i < roh.length; i++) {
      const k = roh[i];
      if (imMonat(k, monat)) ks.push(k);
      if ((++n & (TAKT - 1)) === 0) yield;
    }
    ks.sort();
    let erst = true;
    for (let i = 0; i < ks.length; i++) {
      const k = ks[i];
      const sv = geordnetJson(w[k]);
      if (sv !== undefined) {
        schreiben(erst ? `${JSON.stringify(k)}:${sv}` : `,${JSON.stringify(k)}:${sv}`);
        erst = false;
      }
      if ((++n & (TAKT - 1)) === 0) yield;
    }
    schreiben("}");
    yield;
  }
  schreiben("}");
  if (hasher) {
    if (puffer) hasher.update(puffer);
    return hasher.digest("hex").slice(0, 32);
  }
  if (puffer) teile.push(puffer);
  return sha256Hex(teile.join("")).slice(0, 32);
}
/**
 * Prüfsumme der Lohnausgabe-Zeilen (WP-16, Nachtrag dritter Review H-2): Personalnummer, Name, Lohnart, Bezeichnung,
 * Stunden, Monat — in der Reihenfolge der Datei (datevReihenfolge: Personalnummer, dann Lohnart; WP-16, Nachtrag
 * vierter Review N-2: vorher in der Reihenfolge der übergebenen Zeilen). Oberfläche (aus den Zeilen der Datei) und
 * Server (aus dem Freeze, datevAusFreeze) rechnen sie gleich; beim Bestätigen des Lohnexports müssen beide übereinstimmen.
 */
export function datevZeilenAbdruck(zeilen) {
  const z = (Array.isArray(zeilen) ? zeilen : []).slice().sort(datevReihenfolge).map((x) => [x.personalnummer ?? null,
    x.nachname ?? null, x.vorname ?? null, x.lohnart ?? null, x.bezeichnung ?? null, x.stunden ?? null, x.monat ?? null]);
  return sha256Hex(JSON.stringify(z)).slice(0, 32);
}
/**
 * Reihenfolge der Lohnausgabe (datevCSV der Oberfläche): Personalnummer, dann Lohnart, numerisch. Bei Gleichstand
 * entscheidet die ganze Zeile — die Prüfsumme hängt so nie an der Reihenfolge der Eingabe.
 */
export function datevReihenfolge(a, b) {
  const zeile = (x) => JSON.stringify([x.personalnummer ?? null, x.nachname ?? null, x.vorname ?? null, x.lohnart ?? null,
    x.bezeichnung ?? null, x.stunden ?? null, x.monat ?? null]);
  return String(a.personalnummer).localeCompare(String(b.personalnummer), "de", { numeric: true })
    || String(a.lohnart).localeCompare(String(b.lohnart), "de", { numeric: true })
    || (zeile(a) < zeile(b) ? -1 : zeile(a) > zeile(b) ? 1 : 0);
}
/**
 * Die heute erzeugte Lohnausgabe eines Monats mit bestätigtem Lohnexport gegen die bestätigte Zeilen-Prüfsumme
 * (WP-16, Nachtrag vierter Review A-3) — null ohne bestätigten Export.
 *   gleich      dieselben Zeilen wie bestätigt;
 *   abweichend  andere Zeilen (Anonymisierung im Löschlauf, anderer Softwarestand) — maßgeblich bleibt die bestätigte;
 *   geloescht   der Freeze ist nach Frist gelöscht (keine Zeilen mehr).
 * @param {any} m
 * @param {string} mon
 * @param {any[]} [zeilen] die Zeilen der Ausgabe (Oberfläche: datevSaetze); ohne Angabe aus dem Freeze
 */
export function lohnexportVergleich(m, mon, zeilen) {
  const e = abschlussEintrag(m, mon);
  if (!e || e.abgeschlossen !== true || !objekt(e.lohnexport)) return null;
  const bestaetigt = typeof e.lohnexport.zeilen === "string" ? e.lohnexport.zeilen : null;
  const st = freezeStatus(m, mon);
  const basis = { bestaetigt, am: e.lohnexport.am ?? null, n: e.lohnexport.n ?? null };
  if (st && st.grund === "geloescht") return { status: "geloescht", ...basis, heute: null };
  const heute = datevZeilenAbdruck(Array.isArray(zeilen) ? zeilen : exportZeilenFuer(m, mon).zeilen);
  return { status: heute === bestaetigt ? "gleich" : "abweichend", ...basis, heute };
}

/* --------------------------------------------------------------------------
   Offene Punkte vor dem Abschluss
   -------------------------------------------------------------------------- */
/**
 * Was im Monat noch offen ist: Korrekturanträge (sperren den Abschluss),
 * Stempel ohne vollständige Zeit (Beginn oder Ende fehlt, veraltet,
 * Konflikt — ohne Korrektur) und Ist-Zeiten zur Prüfung (nicht bestätigt).
 * Nur Zahlen, keine Personen.
 */
export function offenePunkte(m, monat, opt) {
  return synchron(offenePunkteSchritte(m, monat, opt));
}
/** Dasselbe als Schritte (W139): `yield` alle TAKT Schlüssel (über die Schlüssel statt Object.entries am Stück). */
export function* offenePunkteSchritte(m, monat, opt) {
  /* GD-B2: Fehlt einem geplanten geteilten Dienst das zweite Stempelpaar, ist das ein Prüffall (unvollständiger Stempel,
     Entscheidung 04.12.2026 Nr. 3 sinngemäß: Prüffall statt Kürzung). Die Modulregistry kennt diese Funktion nicht — der Aufrufer
     (Handler) übergibt `zweitesPaarFehlt(schluessel, eintrag)` nur bei wirkendem Modul; ohne sie unverändert wie bisher (die Vorschau der Korrekturrevision übergibt sie nicht; dort zählt nur differenz/abdruck). */
  const zweitesFehlt = opt && typeof opt.zweitesPaarFehlt === "function" ? opt.zweitesPaarFehlt : null;
  const st = (m && monatsTeil(m.einstempeln, monat)) || (m && objekt(m.einstempeln) ? m.einstempeln : {});
  const erf = (m && monatsTeil(m.erfassung, monat)) || (m && objekt(m.erfassung) ? m.erfassung : {});
  let antraege = 0, offeneStempel = 0, zurPruefung = 0, selbstKlaerungen = 0;
  let n = 0;
  for (const k of Object.keys(st)) {
    if ((++n & (TAKT - 1)) === 0) yield;
    const e = st[k];
    if (!imMonat(k, monat) || !objekt(e)) continue;
    /* W78 F4: Ein offener Antrag in eigener Sache ohne zweite entscheidende Person („offen – Klärung“) sperrt den
       Abschluss nicht wie ein gewöhnlicher Antrag — es zählt der Originalwert; er ist ein Prüffall mit Hinweis. */
    for (const a of Array.isArray(e.antraege) ? e.antraege : []) {
      if (!objekt(a) || a.status !== "offen") continue;
      if (a.selbstKlaerung === true) selbstKlaerungen++; else antraege++;
    }
    const ist = erf[k];
    const marken = Array.isArray(e.markierungen) ? e.markierungen : [];
    /* W56 D-2: auch ein begonnenes, nicht beendetes zweites Paar am geteilten Dienst (abschnitt2). */
    const a2offen = objekt(e.abschnitt2) && !!e.abschnitt2.start && !e.abschnitt2.ende;
    const fall = !e.start || !e.ende || a2offen || marken.includes("KONFLIKT") || marken.includes("START_VERALTET") || marken.includes("START_FEHLT")
      || (zweitesFehlt !== null && zweitesFehlt(k, e) === true);
    if (fall && !(objekt(ist) && ist.bestaetigt === true && ist.korrigiert === true && !konfliktUngeklaert(e))) offeneStempel++;
  }
  for (const k of Object.keys(erf)) {
    if ((++n & (TAKT - 1)) === 0) yield;
    const e = erf[k];
    if (!imMonat(k, monat) || !objekt(e)) continue;
    /* WP-15: Eine offene Selbstauskunft ist ein Antrag und sperrt den Abschluss wie ein Korrekturantrag. W193 (F12 C): eine
       Selbstauskunft in eigener Sache ohne zweite entscheidende Person (selbstKlaerung — setzt der Server nur mit
       CENTRIC_KORREKTUR_KLAERUNGSFRIST) ist wie ein Antrag „offen – Klärung“ ein Prüffall mit Frist, keine Sperre. */
    if (objekt(e.selbstauskunft)) {
      if (e.selbstauskunft.status === "offen") { if (e.selbstauskunft.selbstKlaerung === true) selbstKlaerungen++; else antraege++; }
      if (e.bestaetigt !== true) continue;        // offen: Antrag; abgelehnt/zurückgezogen: kein Prüffall
    }
    if (istPrueffall(e)) zurPruefung++;
  }
  return { antraege, offeneStempel, zurPruefung, ...(selbstKlaerungen ? { selbstKlaerungen } : {}) };
}

/** W78 F4: Hinweis zum Abschluss bei offenen Klärungen (nur die Zahl, keine Personen). */
export const SELBSTKLAERUNG_HINWEIS = (n) => (n === 1
  ? "1 Korrekturantrag in eigener Sache ist offen (Klärung): Im Betrieb entscheidet ihn keine zweite Person. "
  : `${n} Korrekturanträge in eigener Sache sind offen (Klärung): Im Betrieb entscheidet sie keine zweite Person. `)
  + "Es zählt die gestempelte bzw. bisherige Ist-Zeit; genehmigen kann nur der Betreiber (mit zweitem Faktor und Grund).";

/**
 * W67 (WP15-F15-2, Prüfauftrag 29.11. Nr. 4), seit W78 F4 nur noch Altbestand (neue sind gesperrt, 403 SELBSTKORREKTUR): Stempelkorrekturen in eigener Sache (Ereignis `selbstfreigabe: true`,
 * stempelintegritaet.mjs) im Monat. Sie bleiben erlaubt (Option A), sollen aber nicht unbemerkt bleiben: Die Spur
 * liest nur der Betreiber, deshalb nennt der Monatsabschluss ihre Zahl. Nur eine Zahl, keine Personen, keine Tage.
 * @param {any} m gespeicherter Betrieb
 * @param {string} monat "JJJJ-MM"
 * @returns {number}
 */
export function selbstfreigabenImMonat(m, monat) {
  return synchron(selbstfreigabenSchritte(m, monat));
}
/** Dasselbe als Schritte (W139). */
export function* selbstfreigabenSchritte(m, monat) {
  const st = (m && monatsTeil(m.einstempeln, monat)) || (m && objekt(m.einstempeln) ? m.einstempeln : {});
  let n = 0, i = 0;
  for (const k of Object.keys(st)) {
    if ((++i & (TAKT - 1)) === 0) yield;
    const e = st[k];
    if (!imMonat(k, monat) || !objekt(e) || !Array.isArray(e.korrekturen)) continue;
    for (const x of e.korrekturen) if (objekt(x) && (x.selbstfreigabe === true || x.selbstfreigabeMoeglich === true)) n++;
  }
  return n;
}

/** Hinweis an die abschließende Person (nur die Zahl). */
export const SELBSTFREIGABE_HINWEIS = (n) => (n === 1
  ? "1 Stempelkorrektur im Monat ohne zweite Person: Die korrigierende Person war selbst betroffen oder ist keiner Person zugeordnet (Selbstfreigabe). "
  : `${n} Stempelkorrekturen im Monat ohne zweite Person: Die korrigierende Person war jeweils selbst betroffen oder ist keiner Person zugeordnet (Selbstfreigabe). `)
  + "Bitte im Korrekturverlauf der Stempel gegenlesen.";
/** Kurzvermerk im Verlauf (Monatsabschluss-Oberfläche). */
export const SELBSTFREIGABE_VERMERK = (n) => ` · ${n} ${n === 1 ? "Stempelkorrektur" : "Stempelkorrekturen"} ohne zweite Person (Selbstfreigabe)`;
/** Zahl der Selbstfreigaben aus dem letzten Abschluss im Verlauf eines Monats (0 ohne). @param {any} e Eintrag monatsabschluss[monat] */
export function selbstfreigabenLetzterAbschluss(e) {
  const v = objekt(e) && Array.isArray(e.verlauf) ? e.verlauf.filter((x) => objekt(x) && x.art === "abschluss") : [];
  const n = v.length ? Number(v[v.length - 1].selbstfreigaben) : 0;
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** Stempel vom letzten Tag des Monats mit Beginn und ohne Ende (laufender Dienst über Mitternacht). */
export function laufendAmMonatsletzten(m, monat) {
  const [j, mo] = String(monat).split("-").map(Number);
  const letzter = new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10);
  const st = m && objekt(m.einstempeln) ? m.einstempeln : {};
  return Object.entries(st).filter(([k, e]) => String(k).split("|")[1] === letzter && objekt(e)
    && ((e.start && !e.ende) || (objekt(e.abschnitt2) && e.abschnitt2.start && !e.abschnitt2.ende))).length;
}

/* --------------------------------------------------------------------------
   Abschließen und wiederöffnen
   -------------------------------------------------------------------------- */
const personKennung = (w) => {
  if (!w || w.personId === undefined || w.personId === null) return null;
  const s = String(w.personId);
  return s.trim() === "" ? null : s;
};
const sitzungGesperrt = (w) => !!w && (w.demo === true || w.platzhalter === true);
const werForm = (w) => ({ personId: w && w.personId !== undefined ? w.personId : null,
  name: (w && w.name) || null, rolle: (w && w.rolle) || null,
  /* W52-Review (a): mit CENTRIC_LOHN_FREIGABE_PERSON setzt daten.mjs die Kennung des Zugangs (gekürzte HMAC, nie der Code)
     und vermerkt eine Freigabe aus dem Einzelrecht — sonst bleibt die Form wie bisher. */
  ...(w && typeof w.zugang === "string" && /^z1:[0-9a-f]{32}$/.test(w.zugang) ? { zugang: w.zugang } : {}),
  ...(w && w.einzelrecht === true ? { einzelrecht: true } : {}) });
/** W52-Review: Zwei Freigaben aus demselben Zugang sind dieselbe Person — gleich, welche Person im Bestand dahintersteht. */
const selberZugang = (a, b) => !!(a && b && typeof a.zugang === "string" && a.zugang === b.zugang);
/** W52-Review (MITTEL): Eine Freigabe aus dem Einzelrecht gilt nur, solange die Person das Recht noch hat. */
const freigabeTraegtNoch = (wer, opt) => !(wer && wer.einzelrecht === true)
  || (!!opt && typeof opt.einzelrechtNoch === "function" && opt.einzelrechtNoch(wer.personId) === true);

/**
 * Einen vergangenen Monat abschließen.
 * @param {any} m gespeicherter Betrieb
 * @param {{monat?: string, grund?: string, trotzPrueffaellen?: boolean, ohneZweiteFreigabe?: unknown, ohneZweiteFreigabeGrund?: unknown}} r
 * @param {{vorschau?: boolean, regel?: {version: number, zweiteFreigabe: boolean, am?: string}, freigabeBerechtigte?: string[], folgemonate?: boolean, ausnahmeGesetzlich?: {berechtigte: string[]}, einzelrechtNoch?: (id: any) => boolean}} [opt]  NUR intern (korrekturFreigeben) — nie aus dem Rumpf einer Anfrage
 * @param {{personId: any, name?: string|null, rolle?: string|null}} wer
 * @param {Date} jetzt
 * @param {string} id Kennung des Verlaufseintrags
 * @param {string} heute "JJJJ-MM-TT" (Berlin)
 * @returns {{status: number, grund: string, code?: string, offen?: object, differenz?: object} | {mandant: object, eintrag: object, ereignis: object, differenz?: {abdruck: string, n: number, summe: number}, differenzZeilen?: any[], hinweise?: string[]}}
 */
export function abschliessen(m, r, wer, jetzt, id, heute, opt = {}) {
  return synchron(abschliessenSchritte(m, r, wer, jetzt, id, heute, opt));
}

/**
 * Dasselbe als Schritte (W139, lib/nachgeben.mjs): offene Punkte, Einfrieren samt Konto, Prüfsumme und Selbstfreigaben
 * geben über `yield` die Ereignisschleife frei (inHaeppchen). Dieselben Schritte in derselben Reihenfolge auf denselben
 * Daten; `jetzt`, `heute` und `id` kommen fest herein. Der Betrieb gehört der Anfrage (unter der Raumsperre gelesen bzw.
 * Schnappschuss der Stufe b) — niemand ändert ihn zwischen zwei Häppchen.
 */
export function* abschliessenSchritte(m, r, wer, jetzt, id, heute, opt = {}) {
  const monat = r && r.monat;
  { const mf = monatEingangFehler(monat, "anlegen"); if (mf) return mf; }
  if (!(String(monat) < String(heute).slice(0, 7)))
    return { status: 422, grund: "Abschließen lässt sich nur ein vergangener Monat." };
  const grund = typeof (r && r.grund) === "string" ? r.grund.trim() : "";
  if (grund.length > ABSCHLUSS_GRUND_MAX) return { status: 422, grund: `Der Vermerk ist zu lang (höchstens ${ABSCHLUSS_GRUND_MAX} Zeichen).` };
  const alt = abschlussEintrag(m, monat);
  if (alt && alt.abgeschlossen === true) return { status: 409, grund: `Der Monat ${monatText(monat)} ist schon abgeschlossen.` };
  const verlauf = alt && Array.isArray(alt.verlauf) ? alt.verlauf : [];
  if (verlauf.length >= ABSCHLUSS_VERLAUF_MAX)
    return { status: 409, grund: "Dieser Monat wurde so oft abgeschlossen und wiedergeöffnet, dass der Server keinen weiteren Schritt annimmt. Bitte mit der Betriebsleitung klären." };
  const offen = yield* offenePunkteSchritte(m, monat, opt);
  if (offen.antraege)
    return { status: 409, code: "ABSCHLUSS_ANTRAEGE_OFFEN", offen,
      grund: `Im ${monatText(monat)} ${offen.antraege === 1 ? "ist noch 1 Korrekturantrag" : `sind noch ${offen.antraege} Korrekturanträge`} offen. Bitte zuerst entscheiden.` };
  /* Auflage A (Datenreview PR #130): Stempel von Personen ohne Eintritt gehen nicht ins Ist — ein Prüffall wie
     offene Stempel; der Monat schließt nicht still, nur ausdrücklich (trotzPrueffaellen), und der Verlauf vermerkt ihn. */
  const oe = ohneEintrittPrueffaelle(m, monat);
  const ohneEintritt = oe.reduce((a, x) => a + x.anzahl, 0);
  const oeText = ohneEintritt ? ` ${OHNE_EINTRITT_TEXT} (Prüffall): ${oe.length === 1 ? "1 Person" : `${oe.length} Personen`} `
    + `ohne Eintrittsdatum mit ${ohneEintritt} Stempel${ohneEintritt === 1 ? "" : "n"} — bitte zuerst das Eintrittsdatum setzen.` : "";
  const klaerungenOffen = Number(offen.selbstKlaerungen) || 0;
  if ((offen.offeneStempel || offen.zurPruefung || ohneEintritt || klaerungenOffen) && !(r && r.trotzPrueffaellen === true)) {
    /* Nutzerführung (Review WP-16): Ein am Monatsletzten begonnener Dienst ohne Ende ist meist ein
       laufender Nachtdienst. Sein Ausstempeln gehört zum Tag des Beginns — nach dem Abschluss würde es
       abgewiesen. Das sagt die Meldung, statt nur „unvollständig" zu zählen. */
    const nachtOffen = laufendAmMonatsletzten(m, monat);
    return { status: 409, code: "ABSCHLUSS_PRUEFFAELLE", offen: { ...offen, ...(nachtOffen ? { nachtOffen } : {}), ...(ohneEintritt ? { ohneEintritt } : {}) },
      grund: (offen.offeneStempel || offen.zurPruefung
        ? `Im ${monatText(monat)} sind noch ${offen.offeneStempel} unvollständige Stempel und ${offen.zurPruefung} Ist-Zeiten zur Prüfung offen.`
        : `Im ${monatText(monat)}:`)
        + (nachtOffen ? ` Davon ${nachtOffen === 1 ? "ist 1 Dienst" : `sind ${nachtOffen} Dienste`} vom Monatsletzten noch nicht ausgestempelt `
          + "(etwa ein laufender Nachtdienst): Das Ausstempeln gehört noch zu diesem Monat und würde nach dem Abschluss abgewiesen "
          + "— besser erst abschließen, wenn ausgestempelt ist." : "")
        + oeText
        + (klaerungenOffen ? ` Prüffall: ${SELBSTKLAERUNG_HINWEIS(klaerungenOffen)}` : "")
        + " Trotzdem abschließen?" };
  }
  /* Das Ist je Person und Tag einfrieren (Review H1) — am gespeicherten, vollständigen Stand. Die Prüfsumme deckt es mit. */
  const ohne = yield* ohneMonatSchritte(m[IST_EINGEFROREN], monat);
  /* ANW-T01-1 / Review F1: der Kontobeginn, mit dem dieser Abschluss rechnet — am Eintrag festgehalten (kb), damit
     Korrektur und erneuter Abschluss dieselbe Grundlage behalten. Ohne Kontobeginn kein Feld (byte-gleich wie bisher). */
  const kb = kontobasis(m, monat);
  const eingefroren = yield* istEinfrierenSchritte(m, monat);
  const mitIst = { ...m, [IST_EINGEFROREN]: yield* vereinigtSchritte(ohne, eingefroren) };
  const abdruck = yield* istAbdruckSchritte(mitIst, monat);
  /** @type {any} */
  const ereignis = { id, art: "abschluss", am: jetzt.toISOString(), wer: werForm(wer), grund, abdruck,
    ...(offen.offeneStempel || offen.zurPruefung || ohneEintritt || klaerungenOffen ? { offen: { offeneStempel: offen.offeneStempel, zurPruefung: offen.zurPruefung,
      ...(ohneEintritt ? { ohneEintritt } : {}), ...(klaerungenOffen ? { selbstKlaerungen: klaerungenOffen } : {}) } } : {}) };
  /* W67 (F15-2): Selbstfreigaben des Monats im Verlauf vermerken und der abschließenden Person nennen — keine Sperre. */
  const selbst = yield* selbstfreigabenSchritte(m, monat);
  if (selbst > 0) ereignis.selbstfreigaben = selbst;
  const selbstHinweis = [...(selbst > 0 ? [SELBSTFREIGABE_HINWEIS(selbst)] : []), ...(klaerungenOffen ? [SELBSTKLAERUNG_HINWEIS(klaerungenOffen)] : [])];
  /* Schema und Revision (WP-16 Nachtrag): Der Abschluss ist Revision 1 — revisionsfähig für WP-16c. */
  /* `stand`: Kennung dieses Abschlusses (WP-16, Nachtrag dritter Review H-2) — der Lohnexport bestätigt genau ihn;
     ein erneutes Abschließen nach dem Wiederöffnen ist ein anderer Stand, auch bei gleicher Prüfsumme. */
  const eintrag = { ...(alt || {}), abgeschlossen: true, am: ereignis.am, wer: ereignis.wer, abdruck, stand: id,
    schema: FREEZE_SCHEMA, revision: Number.isInteger(alt && alt.revision) ? alt.revision : 1, verlauf: [...verlauf, ereignis],
    ...(kb ? { kb } : {}) };
  /* W9-Lohn 5 / W10 M-15: die Freigabeberechtigten zum Abschluss (nur mit dem Schalter übergeben) — Grundlage des
     Ausnahmewegs „ohne zweite Freigabe“. Ohne Übergabe keine (auch keine alte) Liste. */
  if (Array.isArray(opt && opt.freigabeBerechtigte)) eintrag.freigabeBerechtigte = opt.freigabeBerechtigte.map(String);
  else delete eintrag.freigabeBerechtigte;
  /* Variante C (01.01.2027): die beim Beginn dieses Abschlussvorgangs geltende Regel des Vier-Augen-Prinzips wird festgeschrieben.
     Eine zweite Freigabe, die dieser Vorgang (auch in einem früheren Durchlauf nach dem Wiederöffnen) schon verlangte, entfällt
     nie — auch nicht nach einer Deaktivierung. Ohne Übergabe (interne Vorschau) bleibt der bisherige Eintrag. */
  if (objekt(opt) && objekt(opt.regel)) {
    const vorher = objekt(alt) && objekt(alt.regel) ? alt.regel : null;
    eintrag.regel = { version: Number.isInteger(opt.regel.version) ? opt.regel.version : 0,
      zweiteFreigabe: opt.regel.zweiteFreigabe === true || (vorher !== null && vorher.zweiteFreigabe === true),
      am: typeof opt.regel.am === "string" ? opt.regel.am : ereignis.am };
  }
  const mandantNeu = { ...mitIst, [ABSCHLUSS_FELD]: { ...(objekt(m[ABSCHLUSS_FELD]) ? m[ABSCHLUSS_FELD] : {}), [monat]: eintrag } };
  /* Korrekturrevision (WP-16c): Differenz der Lohnzeilen zur exportierten Revision. Lohnrelevant (nicht leer) ⇒ der Abschluss
     braucht die Freigabe einer zweiten Person für genau diese Differenz und diesen Ist-Stand; ohne sie wird nichts geschlossen. */
  const kor = alt && laeuft(alt.korrektur) ? alt.korrektur : null;
  if (kor) {
    const ex = exportZeilenFuer(mandantNeu, monat);
    const differenz = differenzKurz(ex.zeilen);
    const vorschau = !!opt && opt.vorschau === true;
    let ohneZweite = null;
    if (!vorschau && differenz.n > 0) {
      const f = kor.freigabe;
      const passt = objekt(f) && f.differenz === differenz.abdruck && f.abdruck === abdruck && freigabeTraegtNoch(f.wer, opt);
      /* Nr. 8: Ausnahmeweg bei genau einer freigabeberechtigten Person — nur mit Schalter (opt.ausnahmeGesetzlich, vom Server
         gezählt), nur ausdrücklich (genau true), nur für den bei korrektur-beginnen festgehaltenen Anlass „gesetzlich“, nur mit
         Pflichtbegründung; ohne Zugang ohne Personenkennung unter den Mitwirkenden. Die bestätigte Fassung (revisionen) bleibt
         unberührt; geschlossen wird eine neue Revision. Protokoll: Verlauf (mit Grund) und Spur (ohne Grund). */
      if (!passt && r && r.ohneZweiteFreigabe === true && objekt(opt.ausnahmeGesetzlich)) {
        if (kor.anlass !== "gesetzlich")
          return { status: 409, code: AUSNAHME_NUR_GESETZLICH,
            grund: `Ohne zweite Freigabe geht es nur bei einer gesetzlich erforderlichen Berichtigung. Diese Korrektur wurde mit dem Anlass „${KORREKTUR_ANLAESSE[kor.anlass] || kor.anlass}“ begonnen — bitte von einer zweiten Person freigeben lassen.` };
        const ich = sitzungGesperrt(wer) ? null : personKennung(wer);
        /* Review-Befund 1b: gezählt wird gegen die beim Korrekturbeginn festgehaltene Liste UND den heutigen Stand — ein
           späterer Austritt oder Rollenwechsel öffnet den Weg nicht; ohne festgehaltene Liste kein Ausnahmeweg. */
        const beiBeginn = Array.isArray(kor.freigabeBerechtigte) ? kor.freigabeBerechtigte.map(String) : [];
        const heuteListe = Array.isArray(opt.ausnahmeGesetzlich.berechtigte) ? opt.ausnahmeGesetzlich.berechtigte.map(String) : [];
        if (ich === null || [beiBeginn, heuteListe].some((liste) => liste.length !== 1 || liste[0] !== ich))
          return { status: 409, code: ZWEITE_FREIGABE_MOEGLICH,
            grund: "Ohne zweite Freigabe schließt nur die einzige freigabeberechtigte Person des Betriebs. Hier gibt es eine weitere — bitte von ihr freigeben lassen." };
        if (korrekturAutoren(m, monat, kor).has("?"))
          return { status: 403, code: "KORREKTUR_AUTOR_UNBEKANNT",
            grund: "An dieser Korrektur hat ein Zugang ohne erkennbare Person mitgewirkt — der Ausnahmeweg ist nicht möglich." };
        /* Review-Befund 2: wessen Lohnzeilen die Korrektur ändert, schließt sie nicht allein ab (wie korrekturFreigeben). */
        if (eigeneLohnzeile(m, ich, ex.zeilen, opt))
          return { status: 409, code: AUSNAHME_EIGENE_ZEILEN,
            grund: "Die Korrektur ändert eigene Lohnzeilen — ohne zweite Freigabe ist das nicht möglich. Bitte eine zweite Person freigeben lassen." };
        const g = typeof r.ohneZweiteFreigabeGrund === "string" ? r.ohneZweiteFreigabeGrund.trim() : "";
        if (g.length < OHNE_ZWEITE_FREIGABE_GRUND.min || g.length > OHNE_ZWEITE_FREIGABE_GRUND.max)
          return { status: 422, grund: `Ohne zweite Freigabe braucht der Abschluss eine Begründung der gesetzlichen Berichtigung (${OHNE_ZWEITE_FREIGABE_GRUND.min}–${OHNE_ZWEITE_FREIGABE_GRUND.max} Zeichen).` };
        ohneZweite = { anlass: "gesetzlich", grund: g };
      } else if (!passt)
        return { status: 409, code: KORREKTUR_FREIGABE_ERFORDERLICH, differenz,
          grund: `Die Korrektur für ${monatText(monat)} ändert ${differenz.n === 1 ? "1 Lohnzeile" : `${differenz.n} Lohnzeilen`}. Vor dem Abschluss gibt eine zweite Person (Leitung) genau diese Differenz frei${objekt(f) ? " — die bisherige Freigabe passt nicht mehr (Ist-Daten oder Differenz haben sich geändert)" : ""}.` };
    }
    ereignis.revision = eintrag.revision;
    ereignis.differenz = differenz;
    if (ohneZweite) ereignis.ohneZweiteFreigabe = ohneZweite;
    /* Der Vermerk gehört zu genau einem Abschluss: nach Wiederöffnen und erneutem Abschluss gilt nur, was jetzt geschah. */
    const { ohneZweiteFreigabe: _frueher, ...korBisher } = kor;
    eintrag.korrektur = { ...korBisher, offen: false, verworfen: false, geschlossenAm: ereignis.am, differenz,
      ...(differenz.n > 0 && !vorschau ? { freigabe: ohneZweite ? null : kor.freigabe } : {}),
      /* Review-Befund 4: die Begründung steht nur im Verlauf (Abschlussereignis); hier der Verweis darauf. */
      ...(ohneZweite ? { ohneZweiteFreigabe: { anlass: ohneZweite.anlass, verlauf: id, am: ereignis.am, wer: ereignis.wer } } : {}) };
    if (vorschau) return { ereignis, eintrag, differenz, mandant: mandantNeu, differenzZeilen: ex.zeilen };
    /* W9-Lohn 7: Die eigene Korrektur rechnet das Konto dieses Monats neu — ein Vermerk „Kontostand veraltet“ entfällt
       (der Verlauf behält ihn und hält das Entfallen fest). */
    if (Array.isArray(eintrag.kontoVeraltet)) {
      eintrag.verlauf = [...eintrag.verlauf, { id: `${id}-konto`, art: "konto-neu-gerechnet", am: ereignis.am, wer: ereignis.wer,
        revision: eintrag.revision, durch: eintrag.kontoVeraltet.map((x) => x.durch) }];
      delete eintrag.kontoVeraltet;
    }
    /* W9-Lohn 7 Nachtrag: Korrektur eines Dezembers mit Kontodifferenz — nicht sperrender Hinweis je Person. Bis 2026 lief
       das Konto nicht über den Jahreswechsel (Übertrag gepflegt); ab dem Jahreswechsel 2026/2027 überträgt es die Änderung
       selbst (E-KONTO-3 A), exportierte Folgemonate kennzeichnet folgemonateKennzeichnen. */
    const uebertrag = opt.folgemonate === true ? uebertragFolgejahr(mandantNeu, monat, alt) : [];
    if (uebertrag.length) ereignis.uebertragFolgejahr = { n: uebertrag.length, summe: rund2(uebertrag.reduce((a, x) => a + x.delta, 0)) };
    /* S7 (A-5): Veraltet ist ein Folgemonat auch, wenn sich nur das Konto des korrigierten Monats ändert, ohne dass eine
       Lohnzeile sich ändert (Kontostand ≤ 0 vor und nach der Korrektur: keine Zeile 1200, die Folgemonate rechnen aber
       weiter damit). Grundlage sind die bei korrektur-beginnen abgelegten Kontostände — nur Korrekturen, die mit dieser
       Version begonnen wurden; ältere ohne Ablage wie bisher nur über die Differenz. */
    const kontoGeaendert = opt.folgemonate === true && kontenGeaendert(mandantNeu, monat, alt);
    if (kontoGeaendert) ereignis.kontoGeaendert = true;
    const mitFolge = opt.folgemonate === true && (differenz.n > 0 || kontoGeaendert)
      ? folgemonateKennzeichnen(mandantNeu, monat, eintrag.revision, ereignis) : mandantNeu;
    const hinweiseK = [...uebertrag.map((x) => x.text), ...selbstHinweis];
    return { ereignis, eintrag, differenz, mandant: mitFolge, ...(hinweiseK.length ? { hinweise: hinweiseK } : {}) };
  }
  return { ereignis, eintrag, mandant: mandantNeu, ...(selbstHinweis.length ? { hinweise: selbstHinweis } : {}) };
}

/**
 * W9-Lohn 7: Nach einer lohnrelevanten Korrektur von `monat` die schon exportierten Folgemonate desselben Kalenderjahrs
 * (das Konto rechnet ab Januar) mit Mehrarbeit als Kontostand kennzeichnen. Zuwachs-Monate (Ist − Soll des Monats) hängen
 * nicht am korrigierten Monat. Nichts wird umgerechnet: Der Vermerk sagt nur, dass der exportierte Kontostand nicht mehr
 * stimmt; die Korrekturrevision des Folgemonats rechnet neu.
 */
export function folgemonateKennzeichnen(m, monat, revision, ereignis) {
  const alle = objekt(m[ABSCHLUSS_FELD]) ? m[ABSCHLUSS_FELD] : {};
  const fz = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const neu = { ...alle };
  /* E-KONTO-3 A: Ab 2027 läuft das Konto über den Jahreswechsel (Freeze mit `ja`) — dann hängen auch exportierte Monate
     der Folgejahre am korrigierten Monat, bis ein Jahr mit Neustart die Kette unterbricht. */
  const neustartAb = Object.keys(alle).filter((k) => MONAT.test(k) && k.slice(0, 4) > String(monat).slice(0, 4)
    && objekt(fz[`*|${k}`]) && fz[`*|${k}`].ja === "neustart").map((k) => k.slice(0, 4)).sort()[0] || null;
  for (const [k, e] of Object.entries(alle)) {
    if (!MONAT.test(k) || !(k > monat)) continue;
    if (k.slice(0, 4) !== String(monat).slice(0, 4)) {
      const bf = fz[`*|${k}`];
      if (!(objekt(bf) && bf.ja !== undefined) || (neustartAb && k.slice(0, 4) >= neustartAb)) continue;
    }
    if (!objekt(e) || e.abgeschlossen !== true || !objekt(e.lohnexport)) continue;
    const b = fz[`*|${k}`];
    if (objekt(b) && objekt(b.la) && objekt(b.la.mehrarbeit) && b.la.mehrarbeit.form === "zuwachs") continue;
    const vermerk = { durch: monat, revision, am: ereignis.am };
    const bisher = Array.isArray(e.kontoVeraltet) ? e.kontoVeraltet.filter((x) => !(objekt(x) && x.durch === monat)) : [];
    const verlauf = Array.isArray(e.verlauf) ? e.verlauf : [];
    neu[k] = { ...e, kontoVeraltet: [...bisher, vermerk],
      verlauf: [...verlauf, { id: `${ereignis.id}-${k}`, art: "konto-veraltet", am: ereignis.am, wer: ereignis.wer, durch: monat, revision }] };
  }
  return { ...m, [ABSCHLUSS_FELD]: neu };
}

/** Kontostände (k) je Person aus dem Freeze eines Monats; nur rechenbare. */
function kontenDesMonats(m, monat) {
  const w = objekt(m && m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const aus = {};
  for (const [k, e] of Object.entries(w)) {
    const [pid, mon] = String(k).split("|");
    if (mon === monat && pid !== "*" && objekt(e) && Number.isFinite(e.k)) aus[pid] = e.k;
  }
  return aus;
}
/** S7: Weicht ein Kontostand des neu abgeschlossenen Monats von der abgelegten Revision ab (ab 0,01 h; auch eine Person, die
    nur in einer der beiden Fassungen ein rechenbares Konto hat)? Ohne abgelegte Kontostände: false. */
function kontenGeaendert(m, monat, alt) {
  const rev = alt && Array.isArray(alt.revisionen) && alt.revisionen.length ? alt.revisionen[alt.revisionen.length - 1] : null;
  if (!rev || !objekt(rev.konten)) return false;
  const neu = kontenDesMonats(m, monat);
  for (const pid of new Set([...Object.keys(rev.konten), ...Object.keys(neu)])) {
    const a = Number(rev.konten[pid]), b = neu[pid];
    if (!Number.isFinite(a) || !Number.isFinite(b)) return true;
    if (Math.abs(rund2(b - a)) >= 0.01) return true;
  }
  return false;
}
export const UEBERTRAG_FOLGEJAHR_TEXT = "Übertrag ins Folgejahr prüfen";
/** Personen, deren Kontostand zum Dezemberende sich mit der Korrektur geändert hat: Δ in Stunden und Hinweistext. */
function uebertragFolgejahr(m, monat, alt) {
  if (String(monat).slice(5, 7) !== "12") return [];
  const rev = alt && Array.isArray(alt.revisionen) && alt.revisionen.length ? alt.revisionen[alt.revisionen.length - 1] : null;
  if (!rev || !objekt(rev.konten)) return [];
  const neu = kontenDesMonats(m, monat);
  const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const aus = [];
  for (const [pid, vorher] of Object.entries(rev.konten)) {
    if (!Number.isFinite(neu[pid])) continue;
    const delta = rund2(neu[pid] - Number(vorher));
    if (Math.abs(delta) < 0.01) continue;
    const e = w[`${pid}|${monat}`];
    const nm = objekt(e) && Array.isArray(e.nm) ? e.nm : [pid, null, null];
    const name = [nm[2], nm[1]].filter(Boolean).join(" ") || String(nm[0]);
    const d = `${delta > 0 ? "+" : ""}${String(delta).replace(".", ",")}`;
    aus.push({ pid, delta, text: `${name} (${nm[0]}): ${UEBERTRAG_FOLGEJAHR_TEXT} (Δ ${d} h)` });
  }
  return aus;
}

/** W9-Lohn 7: die gekennzeichneten Folgemonate, aufsteigend. */
export function veralteteFolgemonate(m) {
  const alle = objekt(m && m[ABSCHLUSS_FELD]) ? m[ABSCHLUSS_FELD] : {};
  return Object.entries(alle)
    .filter(([k, e]) => MONAT.test(k) && objekt(e) && Array.isArray(e.kontoVeraltet) && e.kontoVeraltet.length)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([monat, e]) => ({ monat, durch: e.kontoVeraltet }));
}

/** Eine Sammlung „personId|JJJJ-MM-TT" ohne die Einträge eines Monats. */
function ohneMonat(w, monat) {
  return synchron(ohneMonatSchritte(w, monat));
}
/** Dasselbe als Schritte (W139): eigene Felder wie Object.fromEntries (auch „__proto__"). */
function* ohneMonatSchritte(w, monat) {
  const q = objekt(w) ? w : {};
  const aus = {};
  let n = 0;
  for (const k of Object.keys(q)) {
    if (!imMonat(k, monat)) eigenSetzen(aus, k, q[k]);
    if ((++n & (TAKT - 1)) === 0) yield;
  }
  return aus;
}

/** Hat der Löschlauf schon Plandaten dieses Monats gelöscht? Dann rechnet ein neu geöffneter Monat aus Lücken: Das Freeze
    (Lohnunterlage, eigene Frist) wäre verworfen und nicht mehr herstellbar. */
function planGeraeumt(m, monat) {
  const g = geraeumtVor(m);
  return !!g && `${monat}-01` < g;
}
const PLAN_GERAEUMT_GRUND = (monat) => `Plandaten von ${monatText(monat)} sind nach der Aufbewahrungsfrist gelöscht. `
  + "Ein erneutes Öffnen verwürfe das eingefrorene Ist unwiederbringlich — bitte mit dem Betreiber klären.";

/**
 * Einen abgeschlossenen Monat wiederöffnen — mit Grund. Der Verlauf hält
 * fest, ob die Ist-Daten seit dem Abschluss unverändert sind
 * (`abdruckGleich`).
 * @returns {{status: number, grund: string, code?: string} | {mandant: object, eintrag: object, ereignis: object}}
 */
export function wiederoeffnen(m, r, wer, jetzt, id) {
  const monat = r && r.monat;
  { const mf = monatEingangFehler(monat, "oeffnen"); if (mf) return mf; }
  const grund = typeof (r && r.grund) === "string" ? r.grund.trim() : "";
  if (grund.length < WIEDEROEFFNEN_GRUND_MIN || grund.length > ABSCHLUSS_GRUND_MAX)
    return { status: 422, grund: `Wiederöffnen braucht einen Grund (${WIEDEROEFFNEN_GRUND_MIN}–${ABSCHLUSS_GRUND_MAX} Zeichen).` };
  const alt = abschlussEintrag(m, monat);
  if (!alt || alt.abgeschlossen !== true) return { status: 409, grund: `Der Monat ${monatText(monat)} ist nicht abgeschlossen.` };
  /* Nach bestätigtem Lohnexport (Betreiberentscheidung 2026-11-03): Der Originalabschluss wird nicht mehr still
     verändert — Korrekturen laufen als neue Revision (WP-16c), nicht über das Wiederöffnen.
     Altbestand mit `lohnexportiert: true` ohne `lohnexport`-Objekt ist bewusst fail-closed gesperrt (kein
     bestätigter Export-Abdruck vorhanden: Wiederöffnen → KORREKTUR_ERFORDERLICH, erneuter Export →
     LOHNEXPORT_BEREITS_BESTAETIGT, Korrekturbeginn → KORREKTUR_BASIS_ABWEICHEND; Klärung nur über den Betreiber). */
  if (objekt(alt.lohnexport) || alt.lohnexportiert === true)
    return { status: 409, code: KORREKTUR_ERFORDERLICH,
      grund: `Der Lohnexport für ${monatText(monat)} ist bestätigt. Korrekturprozess erforderlich — einfaches Wiederöffnen ist nicht mehr möglich. `
        + "Die Leitung beginnt eine Korrekturrevision (aktion korrektur-beginnen); die exportierte Revision bleibt als Revision erhalten." };
  const verlauf = Array.isArray(alt.verlauf) ? alt.verlauf : [];
  if (verlauf.length >= ABSCHLUSS_VERLAUF_MAX)
    return { status: 409, grund: "Dieser Monat wurde so oft abgeschlossen und wiedergeöffnet, dass der Server keinen weiteren Schritt annimmt. Bitte mit der Betriebsleitung klären." };
  if (Array.isArray(alt.revisionen) && alt.revisionen.length && planGeraeumt(m, monat))
    return { status: 409, code: KORREKTUR_BASIS_FEHLT, grund: PLAN_GERAEUMT_GRUND(monat) };
  const abdruck = istAbdruck(m, monat);
  /* istNeu: so viele Personentage rechnen nach dem Wiederöffnen anders als eingefroren
     (Plan, Dienstart oder Abwesenheit seit dem Abschluss geändert) — ohne Personen. zuschlagNeu: so viele Personen
     hätten andere Zuschläge (W10 L-11; etwa gestempelte geteilte Dienste ab Rechenstand 4) — ohne Namen. */
  const ereignis = { id, art: "wiederoeffnung", am: jetzt.toISOString(), wer: werForm(wer), grund, abdruck,
    abdruckGleich: abdruck === alt.abdruck, istNeu: istAbweichungen(m, monat), zuschlagNeu: zuschlagAbweichungen(m, monat) };
  /* W9-Lohn 5: eine Freigabe des ersten Lohnexports gilt nach dem Wiederöffnen nicht mehr. */
  const { abdruck: _weg, stand: _stand, exportFreigabe: _fg, ...rest } = alt;
  void _weg; void _stand; void _fg;
  /* Eine geschlossene, noch nicht exportierte Korrekturrevision (WP-16c) wird wieder offen — die Freigabe gilt nicht mehr. */
  const korrektur = objekt(alt.korrektur) ? { korrektur: { ...alt.korrektur, offen: true, freigabe: null, differenz: null } } : {};
  const eintrag = { ...rest, ...korrektur, abgeschlossen: false, am: ereignis.am, wer: ereignis.wer, verlauf: [...verlauf, ereignis] };
  /* Das eingefrorene Ist wird verworfen: Ab jetzt gilt wieder das gerechnete (Review H1). */
  return { ereignis, eintrag, mandant: { ...m, [IST_EINGEFROREN]: ohneMonat(m[IST_EINGEFROREN], monat),
    [ABSCHLUSS_FELD]: { ...m[ABSCHLUSS_FELD], [monat]: eintrag } } };
}

/**
 * Den Lohnexport eines abgeschlossenen Monats bestätigen (Betreiberentscheidung 2026-11-03): Wann, Wer und
 * die Prüfsumme des exportierten Standes. Danach ist einfaches Wiederöffnen gesperrt (KORREKTUR_ERFORDERLICH).
 * Nur der Status — der Revisions-/Korrekturprozess folgt mit WP-16c (Revision im Eintrag vorbereitet).
 * Offene oder seit dem Abschluss geänderte Vormonate: 409 VORMONAT_OFFEN / VORMONAT_GEAENDERT (mit `vormonate`), außer
 * mit trotzVormonat: true, vormonatKategorie (VORMONAT_KATEGORIEN) und vormonatGrund (Nachtrag vierter Review A-1).
 * @returns {{status: number, grund: string, code?: string, vormonate?: {offen: string[], geaendert: string[]}} | {mandant: object, eintrag: object, ereignis: object}}
 */
/** W9-Lohn 5: Codes der zweiten Freigabe beim ersten Lohnexport (Schalter CENTRIC_LOHN_ZWEITE_FREIGABE). */
export const ZWEITE_FREIGABE_FEHLT = "ZWEITE_FREIGABE_FEHLT";
export const ZWEITE_FREIGABE_SELBST = "ZWEITE_FREIGABE_SELBST";
/** Ausnahmeweg verlangt, aber im Betrieb gibt es mehr als eine freigabeberechtigte Person (oder die bestätigende ist es nicht). */
export const ZWEITE_FREIGABE_MOEGLICH = "ZWEITE_FREIGABE_MOEGLICH";
/** Pflichtbegründung des Ausnahmewegs „ohne zweite Freigabe“ (Zeichen). */
export const OHNE_ZWEITE_FREIGABE_GRUND = Object.freeze({ min: 20, max: 500 });
/** Nr. 8 (Betreiberentscheidung 04.12.2026): Der Ausnahmeweg gilt nur für Korrekturrevisionen mit Anlass „gesetzlich“ —
    nicht für den ersten Lohnexport und nicht für andere Anlässe. */
export const AUSNAHME_NUR_GESETZLICH = "AUSNAHME_NUR_GESETZLICH";
/** Nr. 8, Review-Befund 2: Im Ausnahmeweg ändert die Korrektur eigene Lohnzeilen der einzigen Leitung. */
export const AUSNAHME_EIGENE_ZEILEN = "AUSNAHME_EIGENE_ZEILEN";

/**
 * Die Prüfungen vor Freigabe und Bestätigung des Lohnexports: Monat abgeschlossen, noch nicht exportiert, reproduzierbar,
 * Prüfsumme unverändert, und der übermittelte Stand ist genau der heutige (Abdruck, Abschluss, Revision, Zeilen).
 * Rückgabe: Absage oder { monat, alt, verlauf, abdruck, revision, ex, zeilen, zeilenAbdruck }.
 */
function exportStandGeprueft(m, r) {
  const monat = r && r.monat;
  { const mf = monatEingangFehler(monat, "anlegen"); if (mf) return mf; }
  const alt = abschlussEintrag(m, monat);
  if (!alt || alt.abgeschlossen !== true)
    return { status: 409, grund: `Der Monat ${monatText(monat)} ist nicht abgeschlossen — den Lohnexport bestätigt man erst nach dem Abschluss.` };
  if (objekt(alt.lohnexport) || alt.lohnexportiert === true)
    return { status: 409, code: LOHNEXPORT_BEREITS_BESTAETIGT, grund: `Der Lohnexport für ${monatText(monat)} ist schon bestätigt.` };
  const verlauf = Array.isArray(alt.verlauf) ? alt.verlauf : [];
  if (verlauf.length >= ABSCHLUSS_VERLAUF_MAX)
    return { status: 409, grund: "Dieser Monat wurde so oft abgeschlossen und wiedergeöffnet, dass der Server keinen weiteren Schritt annimmt. Bitte mit der Betriebsleitung klären." };
  /* Nur ein reproduzierbarer Abschluss (Schema 3: Konto, Summen, Personalangaben eingefroren) lässt sich als
     exportiert bestätigen (WP-16, Nachtrag dritter Review H-1/M-1). */
  const st = freezeStatus(m, monat);
  if (!st || st.unbekannt || !st.reproduzierbar || alt.schema !== FREEZE_SCHEMA)
    return { status: 409, code: FREEZE_NICHT_REPRODUZIERBAR,
      grund: `Der Abschluss für ${monatText(monat)} ist in einem älteren oder unbekannten Format und nicht reproduzierbar. Bitte wiederöffnen und erneut abschließen, dann die Lohnausgabe neu erzeugen.` };
  const abdruck = istAbdruck(m, monat);
  if (abdruck !== alt.abdruck)
    return { status: 409, code: "ABDRUCK_ABWEICHEND",
      grund: `Die Ist-Daten für ${monatText(monat)} weichen von der Prüfsumme des Abschlusses ab. Bitte wiederöffnen und erneut abschließen, bevor der Lohnexport bestätigt wird.` };
  const revision = Number.isInteger(alt.revision) ? alt.revision : 1;
  /* Gebunden an die ausgegebene Datei (WP-16, Nachtrag dritter Review H-2): Die Oberfläche schickt Prüfsumme,
     Abschlusskennung und Revision, aus denen die Datei entstand, und die Prüfsumme ihrer Zeilen. Weicht etwas vom
     heutigen Abschluss ab (dazwischen wiederöffnet, geändert, neu abgeschlossen), wird nichts bestätigt. Die Zeilen
     rechnet der Server selbst aus dem Freeze nach (datevAusFreeze) — bestätigt wird nur, was er selbst ausgeben würde. */
  const x = r || {};
  if (typeof x.abdruck !== "string" || typeof x.zeilen !== "string" || x.stand === undefined || x.stand === null)
    return { status: 409, code: EXPORTSTAND_FEHLT,
      grund: `Bestätigt wird genau die ausgegebene Datei: Bitte zuerst die Lohnausgabe für ${monatText(monat)} erzeugen und dann bestätigen.` };
  const ex = exportZeilenFuer(m, monat);          // Revision 1: alle Zeilen; ab Revision 2 die Differenz (Korrekturexport, WP-16c)
  const zeilen = ex.zeilen;
  const zeilenAbdruck = datevZeilenAbdruck(zeilen);
  if (x.abdruck !== alt.abdruck || String(x.stand) !== String(alt.stand) || Number(x.revision ?? 1) !== revision || x.zeilen !== zeilenAbdruck)
    return { status: 409, code: EXPORTSTAND_ABWEICHEND,
      grund: `Die ausgegebene Datei gehört nicht zum heutigen Abschluss von ${monatText(monat)} (Prüfsumme, Abschluss, Revision oder Zeilen weichen ab). Nichts bestätigt — bitte die Lohnausgabe neu erzeugen und prüfen.` };
  return { monat, alt, verlauf, abdruck, revision, ex, zeilen, zeilenAbdruck };
}

/**
 * W9-Lohn 5: Den ausgegebenen Stand des ersten Lohnexports (Revision 1) freigeben — erste Person. Bestätigen muss dann
 * eine andere Person (lohnexportBestaetigen mit zweiteFreigabe). Gebunden an Abdruck, Abschluss, Revision und Zeilen;
 * Wiederöffnen verwirft die Freigabe. Ab Revision 2 gilt die Freigabe der Korrektur (korrekturFreigeben).
 * W52-Review: Eine Freigabe aus einem inzwischen entzogenen Einzelrecht trägt nicht mehr — eine andere Person darf neu freigeben.
 * @param {{einzelrechtNoch?: (id: any) => boolean}} [opt]
 */
export function lohnexportFreigeben(m, r, wer, jetzt, id, opt = {}) {
  const g = exportStandGeprueft(m, r);
  if ("status" in g) return g;
  const { monat, alt, verlauf, abdruck, revision, zeilen, zeilenAbdruck } = g;
  if (revision !== 1)
    return { status: 409, grund: `Für ${monatText(monat)} läuft ein Korrekturexport — ihn gibt die zweite Person in der Korrektur frei.` };
  const ich = personKennung(wer);
  if (ich === null || sitzungGesperrt(wer))
    return { status: 403, code: ZWEITE_FREIGABE_SELBST, grund: "Die Freigabe gibt eine erkennbare Person — Demo-, Platzhalter- oder anonyme Zugänge sind gesperrt." };
  /* W52-Review (NIEDRIG): Wer das Einzelrecht nutzt, gibt keinen Export frei, der eigene Lohnzeilen enthält. */
  if (wer && wer.einzelrecht === true && eigeneLohnzeile(m, ich, zeilen, opt))
    return { status: 403, code: "FREIGABE_EIGENE_ZEILEN", grund: "Der Export enthält eigene Lohnzeilen — die Freigabe gibt eine andere Person." };
  const fg = objekt(alt.exportFreigabe) ? alt.exportFreigabe : null;
  if (fg && fg.abdruck === abdruck && String(fg.stand) === String(alt.stand) && fg.zeilen === zeilenAbdruck && freigabeTraegtNoch(fg.wer, opt))
    return { status: 409, grund: `Der Lohnexport für ${monatText(monat)} ist schon freigegeben — bestätigen muss eine andere Person.` };
  const ereignis = { id, art: "lohnexport-freigabe", am: jetzt.toISOString(), wer: werForm(wer), abdruck, revision, stand: alt.stand,
    zeilen: zeilenAbdruck, n: zeilen.length };
  const eintrag = { ...alt, exportFreigabe: { am: ereignis.am, wer: ereignis.wer, abdruck, revision, stand: alt.stand, zeilen: zeilenAbdruck },
    verlauf: [...verlauf, ereignis] };
  return { ereignis, eintrag, mandant: { ...m, [ABSCHLUSS_FELD]: { ...m[ABSCHLUSS_FELD], [monat]: eintrag } } };
}

/**
 * Den Lohnexport eines abgeschlossenen Monats bestätigen — siehe oben. W9-Lohn 5: mit `opt.zweiteFreigabe` braucht der
 * erste Export (Revision 1) die passende Freigabe einer ANDEREN Person (lohnexportFreigeben).
 * Ausnahmeweg beim ersten Export: seit Nr. 8 (04.12.2026) keiner. `ohneZweiteFreigabe: true` wird nach den bisherigen
 * Prüfungen (Liste `freigabeBerechtigte` beim Abschluss, Begründung) mit 409 AUSNAHME_NUR_GESETZLICH abgewiesen. Der
 * Ausnahmeweg gilt nur beim Abschluss einer Korrekturrevision mit Anlass „gesetzlich“ (abschliessen); deren Export trägt
 * den Vermerk „ohne zweite Freigabe“ mit `ausnahme: "gesetzlich"`.
 * W52-Review: `opt.einzelrechtNoch(personId)` — hat die freigebende Person ihr Einzelrecht noch? (Ein Vergleich der
 * TOTP-Geheimnisse ist entfallen: jede Einrichtung hat ein eigenes Zufallsgeheimnis, ein Gerät ist nicht unterscheidbar.)
 * @param {{zweiteFreigabe?: boolean, einzelrechtNoch?: (id: any) => boolean, selbeIdentitaet?: (m: any, a: any, b: any) => boolean}} [opt]
 */
export function lohnexportBestaetigen(m, r, wer, jetzt, id, opt = {}) {
  const g = exportStandGeprueft(m, r);
  if ("status" in g) return g;
  const { monat, alt, verlauf, abdruck, revision, ex, zeilen, zeilenAbdruck } = g;
  const x = r || {};
  let freigabe = null;
  if (sitzungGesperrt(wer))
    return { status: 403, code: ZWEITE_FREIGABE_SELBST, grund: "Demo- oder Platzhalterzugänge dürfen keinen Lohnexport bestätigen." };
  if (opt.zweiteFreigabe === true && revision === 1 && x.ohneZweiteFreigabe === true) {
    const ich = personKennung(wer);
    /* W10 M-15: gezählt wird gegen die beim Abschluss festgehaltene Liste — ein Austritt oder eine Anonymisierung danach
       zählt nicht; ohne Liste (Abschluss vor dem Schalter) kein Ausnahmeweg. */
    const liste = Array.isArray(alt.freigabeBerechtigte) ? alt.freigabeBerechtigte.map(String) : [];
    if (ich === null || liste.length !== 1 || liste[0] !== ich)
      return { status: 409, code: ZWEITE_FREIGABE_MOEGLICH,
        grund: "Ohne zweite Freigabe bestätigt nur die einzige freigabeberechtigte Person des Betriebs. Hier gibt es eine weitere — bitte von ihr freigeben lassen." };
    const g = typeof x.ohneZweiteFreigabeGrund === "string" ? x.ohneZweiteFreigabeGrund.trim() : "";
    if (g.length < OHNE_ZWEITE_FREIGABE_GRUND.min || g.length > OHNE_ZWEITE_FREIGABE_GRUND.max)
      return { status: 422, grund: `Ohne zweite Freigabe braucht die Bestätigung eine Begründung (${OHNE_ZWEITE_FREIGABE_GRUND.min}–${OHNE_ZWEITE_FREIGABE_GRUND.max} Zeichen).` };
    /* Nr. 8: Der erste Lohnexport ist keine Berichtigung — der Ausnahmeweg gilt hier nie, auch nicht bei einer einzigen
       Leitung. Die zweite Freigabe ist Standard; der Ausnahmeweg steht nur der Korrekturrevision mit Anlass „gesetzlich“ offen. */
    return { status: 409, code: AUSNAHME_NUR_GESETZLICH,
      grund: "Ohne zweite Freigabe geht es nur bei einer gesetzlich erforderlichen Berichtigung (Korrektur mit Anlass „gesetzlich“), nicht beim ersten Lohnexport. Bitte eine zweite freigabeberechtigte Person freigeben lassen." };
  } else if (opt.zweiteFreigabe === true && revision === 1) {
    const fg = objekt(alt.exportFreigabe) ? alt.exportFreigabe : null;
    if (!fg || fg.abdruck !== abdruck || String(fg.stand) !== String(alt.stand) || fg.zeilen !== zeilenAbdruck)
      return { status: 409, code: ZWEITE_FREIGABE_FEHLT,
        grund: `Den ersten Lohnexport für ${monatText(monat)} gibt zuerst eine Person frei, bestätigt wird er von einer zweiten (genau dieser Stand).` };
    const ich = personKennung(wer);
    const erste = personKennung(fg.wer);
    if (ich === null || erste === null || dieselbe(m, ich, erste, opt) || selberZugang(fg.wer, wer))
      return { status: 409, code: ZWEITE_FREIGABE_SELBST, grund: "Bestätigen muss eine andere Person als die, die freigegeben hat." };
    if (!freigabeTraegtNoch(fg.wer, opt))
      return { status: 409, code: "FREIGABE_RECHT_ENTZOGEN",
        grund: "Die Person, die freigegeben hat, hat das Recht zur Lohnfreigabe nicht mehr — bitte neu freigeben lassen." };
    freigabe = { am: fg.am, wer: fg.wer };
  }
  /* Vormonate (WP-16, Nachtrag vierter Review A-1/A-2): Das Konto im Freeze rechnet mit den Vormonaten des Jahres, wie
     sie beim Abschluss waren. Ist einer offen (oder war es beim Abschluss) oder seitdem wiederöffnet und neu
     abgeschlossen, ist die Mehrarbeit vorläufig oder veraltet — bestätigt wird dann nur ausdrücklich: trotzVormonat
     (genau true), eine Kategorie aus VORMONAT_KATEGORIEN und eine Begründung (Länge wie beim Wiederöffnen). Die
     Begründung steht im Verlauf am Monat (nur Leitung und Planung), die Spur nennt nur die Kategorie. */
  const h = datevHinweise(m, monat);
  const vormonate = { offen: h ? h.vormonateOffen : [], geaendert: h ? h.vormonatGeaendert : [] };
  let trotzVormonat = null, vormonatGrund = "";
  if (vormonate.offen.length || vormonate.geaendert.length) {
    const liste = (xs) => xs.map(monatText).join(", ");
    if (x.trotzVormonat !== true)
      return { status: 409, code: vormonate.geaendert.length ? VORMONAT_GEAENDERT : VORMONAT_OFFEN, vormonate,
        grund: (vormonate.geaendert.length
          ? `Seit dem Abschluss von ${monatText(monat)} wurde ein Vormonat wiederöffnet und neu abgeschlossen (${liste(vormonate.geaendert)}) — das Konto (Mehrarbeit) dieses Monats ist veraltet.`
          : `Vormonat offen (${liste(vormonate.offen)}) — das Konto (Mehrarbeit) von ${monatText(monat)} ist vorläufig.`)
          + " Bestätigen nur ausdrücklich, mit Kategorie und Begründung." };
    const kategorie = typeof x.vormonatKategorie === "string" ? x.vormonatKategorie : "";
    vormonatGrund = typeof x.vormonatGrund === "string" ? x.vormonatGrund.trim() : "";
    if (!Object.prototype.hasOwnProperty.call(VORMONAT_KATEGORIEN, kategorie))
      return { status: 422, grund: `Bitte eine Kategorie wählen (${Object.keys(VORMONAT_KATEGORIEN).join(", ")}).` };
    if (vormonatGrund.length < WIEDEROEFFNEN_GRUND_MIN || vormonatGrund.length > ABSCHLUSS_GRUND_MAX)
      return { status: 422, grund: `Die Begründung braucht ${WIEDEROEFFNEN_GRUND_MIN}–${ABSCHLUSS_GRUND_MAX} Zeichen.` };
    trotzVormonat = { kategorie, offen: vormonate.offen, geaendert: vormonate.geaendert };
  }
  /* W10 I-s: die bei korrektur-beginnen festgehaltene Form dieser Revision (nur wenn festgehalten). */
  const formDerRevision = ex.korrekturZu !== null && objekt(alt.korrektur) && alt.korrektur.vonRevision === ex.korrekturZu
    && typeof alt.korrektur.exportform === "string" ? alt.korrektur.exportform : null;
  /* Nr. 8: Eine Korrekturrevision, die über den Ausnahmeweg (gesetzliche Berichtigung) geschlossen wurde, trägt den Vermerk
     auch an ihrem Export. */
  const ohneZweite = ex.korrekturZu !== null && objekt(alt.korrektur) && alt.korrektur.vonRevision === ex.korrekturZu
    && objekt(alt.korrektur.ohneZweiteFreigabe) ? { anlass: "gesetzlich", verlauf: alt.korrektur.ohneZweiteFreigabe.verlauf } : null;
  const ereignis = { id, art: "lohnexport", ...(freigabe ? { freigabe } : {}), ...(ohneZweite ? { ohneZweiteFreigabe: ohneZweite } : {}), am: jetzt.toISOString(), wer: werForm(wer), abdruck, revision, stand: alt.stand,
    zeilen: zeilenAbdruck, n: zeilen.length, ...(ex.korrekturZu !== null ? { korrekturZu: ex.korrekturZu } : {}),
    ...(formDerRevision ? { exportform: formDerRevision } : {}),
    ...(trotzVormonat ? { grund: vormonatGrund, trotzVormonat } : {}) };
  const { exportFreigabe: _fg, ...altOhne } = alt; // eslint-disable-line no-unused-vars
  const eintrag = { ...(freigabe ? altOhne : alt), revision, lohnexport: { am: ereignis.am, wer: ereignis.wer, ...(freigabe ? { freigabe } : {}),
    ...(ohneZweite ? { ohneZweiteFreigabe: true, ausnahme: "gesetzlich" } : {}), abdruck, revision, stand: alt.stand,
    zeilen: zeilenAbdruck, n: zeilen.length, ...(ex.korrekturZu !== null ? { korrekturZu: ex.korrekturZu } : {}),
    ...(ex.exportform ? { exportform: ex.exportform } : {}),
    ...(trotzVormonat ? { trotzVormonat } : {}) }, verlauf: [...verlauf, ereignis] };
  return { ereignis, eintrag, mandant: { ...m, [ABSCHLUSS_FELD]: { ...m[ABSCHLUSS_FELD], [monat]: eintrag } } };
}

/* --------------------------------------------------------------------------
   Korrekturrevisionen nach bestätigtem Lohnexport (WP-16c)
   -------------------------------------------------------------------------- */
const rund2 = (x) => Math.round(x * 100) / 100;

/** Strikte Stundenzahl: lehnt null, undefined, leer, boolean, NaN und Infinity ab (kein stilles 0 in Lohnkorrekturen). */
const stundenZahl = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const stundenZahlOderFehler = (v, ort) => {
  const n = stundenZahl(v);
  if (n === null) throw new RangeError(`Ungültige oder fehlende Stundenzahl in ${ort}.`);
  return n;
};

/** Die Lohnzeilen einer Revision kompakt ablegen: [Personalnummer, Lohnart, Stunden]; Bezeichnungen je Lohnart. */
function zeilenKompakt(zeilen) {
  const bez = {};
  const z = (Array.isArray(zeilen) ? zeilen : []).map((x) => {
    bez[String(x.lohnart)] = String(x.bezeichnung ?? "");
    return [String(x.personalnummer), String(x.lohnart), stundenZahlOderFehler(x.stunden, "Lohnzeile")];
  });
  return { zeilen: z, bez };
}

/** Namen je Personalnummer für Zeilen, die nur in der abgelegten Revision stehen: aus dem Freeze des Monats (wie alle
    anderen Zeilen der Ausgabe), sonst aus dem Personalstamm. Sonst änderte eine spätere Umbenennung die bestätigten Zeilen. */
function namenJePnr(m, mon) {
  const aus = new Map((Array.isArray(m && m.personen) ? m.personen : []).map((p) => [String(p && (p.personalnummer || p.id)),
    [p ? p.nachname ?? null : null, p ? p.vorname ?? null : null]]));
  for (const [k, e] of Object.entries(objekt(m && m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {}))
    if (!k.startsWith("*|") && k.split("|")[1] === mon && objekt(e) && Array.isArray(e.nm)) aus.set(String(e.nm[0]), [e.nm[1] ?? null, e.nm[2] ?? null]);
  return aus;
}

/**
 * Differenz der Lohnzeilen: neu − abgelegte Revision, je Personalnummer und Lohnart. Nur Abweichungen ab 0,01 h; die
 * Zeilen sind als Korrektur gekennzeichnet („Korrektur R2 zu R1: …“) — ein Korrekturexport, kein zweiter Vollexport.
 * @param {{revision: number, zeilen?: any[], bez?: object}} basis  die abgelegte Revision
 * @param {any[]} neu  die Lohnzeilen der neuen Revision (datevAusFreeze)
 */
function zeilenDifferenz(basis, neu, m, mon, revision) {
  /** @type {Map<string, any>} */
  const k = new Map();
  const schluessel = (p, l) => `${p}\u0001${l}`;
  const bez = objekt(basis.bez) ? basis.bez : {};
  for (const z of Array.isArray(basis.zeilen) ? basis.zeilen : []) {
    if (!Array.isArray(z)) continue;
    const key = schluessel(z[0], z[1]);
    const e = k.get(key) || { pnr: z[0], la: z[1], alt: 0, neu: 0, bez: bez[z[1]] ?? "", nach: null, vor: null };
    e.alt += stundenZahlOderFehler(z[2], "Archivrevision");
    k.set(key, e);
  }
  for (const z of Array.isArray(neu) ? neu : []) {
    const key = schluessel(String(z.personalnummer), String(z.lohnart));
    const e = k.get(key) || { pnr: String(z.personalnummer), la: String(z.lohnart), alt: 0, neu: 0, bez: z.bezeichnung ?? "", nach: null, vor: null };
    e.neu += stundenZahlOderFehler(z.stunden, "Lohnzeile");
    e.bez = z.bezeichnung ?? e.bez;
    e.nach = z.nachname ?? null;
    e.vor = z.vorname ?? null;
    k.set(key, e);
  }
  const stamm = namenJePnr(m, mon);
  const aus = [];
  for (const e of k.values()) {
    const d = rund2(e.neu - e.alt);
    if (Math.abs(d) < 0.01) continue;
    const [nach, vor] = stamm.get(String(e.pnr)) || [null, null];
    aus.push({ personalnummer: e.pnr, nachname: e.nach ?? nach, vorname: e.vor ?? vor,
      lohnart: e.la, bezeichnung: `Korrektur R${revision} zu R${basis.revision}: ${e.bez}`, stunden: d, monat: mon });
  }
  return aus.sort(datevReihenfolge);
}

/**
 * W9-Lohn 6: Storno und Neubuchung. Je Person mit Netto-Differenz (zeilenDifferenz) alle Zeilen der abgelegten Revision
 * negiert („Storno Rn zu Rm“) und alle Zeilen des neuen Stands („Neubuchung Rn“). Ohne Netto-Differenz keine Zeile; die
 * Netto-Summe je Person und Lohnart ist dieselbe wie bei der Differenzform.
 */
function stornoNeubuchung(basis, neu, m, mon, revision) {
  const betroffen = new Set(zeilenDifferenz(basis, neu, m, mon, revision).map((z) => String(z.personalnummer)));
  if (!betroffen.size) return [];
  const bez = objekt(basis.bez) ? basis.bez : {};
  const stamm = namenJePnr(m, mon);
  const namen = new Map((Array.isArray(neu) ? neu : []).map((z) => [String(z.personalnummer), [z.nachname ?? null, z.vorname ?? null]]));
  const aus = [];
  for (const z of Array.isArray(basis.zeilen) ? basis.zeilen : []) {
    if (!Array.isArray(z) || !betroffen.has(String(z[0]))) continue;
    const st = rund2(-stundenZahlOderFehler(z[2], "Archivrevision"));
    if (Math.abs(st) < 0.01) continue;
    const [nach, vor] = namen.get(String(z[0])) || stamm.get(String(z[0])) || [null, null];
    aus.push({ personalnummer: String(z[0]), nachname: nach, vorname: vor, lohnart: String(z[1]),
      bezeichnung: `Storno R${revision} zu R${basis.revision}: ${bez[z[1]] ?? ""}`, stunden: st, monat: mon });
  }
  for (const z of Array.isArray(neu) ? neu : []) {
    if (betroffen.has(String(z.personalnummer))) aus.push({ ...z, bezeichnung: `Neubuchung R${revision}: ${z.bezeichnung ?? ""}` });
  }
  return aus.sort(datevReihenfolge);
}

/**
 * S7 (A-5): Die Korrekturzeilen einer Revision gegenüber der abgelegten Fassung `basis` — „storno“ (Storno und Neubuchung)
 * oder sonst die Differenz ±. Die eine Rechnung hinter exportZeilenFuer (Server und Oberfläche); Eigenschaften in
 * pruefungen/korrektur-eigenschaften-s7.test.js.
 * @param {{revision: number, zeilen?: any[], bez?: object}} basis  @param {any[]} neu  die volle Korrekturfassung
 * @param {any} m  @param {string} mon  @param {number} revision  @param {string} [exportform]
 */
export function korrekturZeilen(basis, neu, m, mon, revision, exportform) {
  return exportform === "storno" ? stornoNeubuchung(basis, neu, m, mon, revision) : zeilenDifferenz(basis, neu, m, mon, revision);
}

/**
 * Die Zeilen, die für den Monat ausgegeben werden: Revision 1 die vollen Lohnzeilen aus dem Freeze; ab Revision 2 nur
 * die Differenz zur zuletzt exportierten Revision (Korrekturexport). Server (Bestätigen) und Oberfläche (Datei) rechnen
 * mit dieser einen Funktion.
 * @returns {{zeilen: any[], revision: number, korrekturZu: number|null, exportform?: string}}
 */
export function exportZeilenFuer(m, mon) {
  const e = abschlussEintrag(m, mon);
  const voll = datevAusFreeze(m, mon) || [];
  const revision = e && Number.isInteger(e.revision) ? e.revision : 1;
  const basis = e && Array.isArray(e.revisionen) && e.revisionen.length ? e.revisionen[e.revisionen.length - 1] : null;
  if (!basis || revision <= 1 || !Number.isInteger(basis.revision)) return { zeilen: voll, revision, korrekturZu: null };
  /* W9-Lohn 6: die bei korrektur-beginnen gewählte Form dieser Revision (eingefroren; ohne Wahl die Differenz). */
  const kor = objekt(e.korrektur) && e.korrektur.vonRevision === basis.revision ? e.korrektur : null;
  if (kor && kor.exportform === "storno")
    return { zeilen: korrekturZeilen(basis, voll, m, mon, revision, "storno"), revision, korrekturZu: basis.revision, exportform: "storno" };
  return { zeilen: korrekturZeilen(basis, voll, m, mon, revision, "differenz"), revision, korrekturZu: basis.revision };
}

/** Kurzfassung der Differenz für Antworten und Verlauf — Zahlen und Prüfsumme, keine Personen. */
const differenzKurz = (zeilen) => ({ abdruck: datevZeilenAbdruck(zeilen), n: zeilen.length,
  summe: rund2(zeilen.reduce((a, z) => a + stundenZahlOderFehler(z.stunden, "Differenzzeile"), 0)) });

/**
 * Eine Korrekturrevision beginnen (nur nach bestätigtem Lohnexport; sonst genügt das einfache Wiederöffnen).
 * Legt die exportierte Revision unverändert ab, verwirft das Freeze (wie beim Wiederöffnen) und öffnet den Monat für
 * Korrekturen. Es gibt keine Frist: maßgeblich ist der Exportstatus.
 * @param {any} m
 * @param {{monat?: string, grund?: string, anlass?: string, exportform?: unknown}} r
 * @param {{storno?: boolean, regel?: {version: number, zweiteFreigabe: boolean, am?: string}, konten?: boolean, freigabeBerechtigte?: string[]}} [opt]  W9-Lohn 6: Storno und Neubuchung erlaubt (Schalter); W9-Lohn 7: Kontostände
 *   des Dezembers festhalten (Schalter CENTRIC_LOHN_FOLGEMONATE)
 * @returns {{status: number, grund: string, code?: string} | {mandant: object, eintrag: object, ereignis: object}}
 */
export function korrekturBeginnen(m, r, wer, jetzt, id, opt = {}) {
  const monat = r && r.monat;
  { const mf = monatEingangFehler(monat, "oeffnen"); if (mf) return mf; }
  const grund = typeof (r && r.grund) === "string" ? r.grund.trim() : "";
  if (grund.length < WIEDEROEFFNEN_GRUND_MIN || grund.length > ABSCHLUSS_GRUND_MAX)
    return { status: 422, grund: `Eine Korrektur braucht einen Grund (${WIEDEROEFFNEN_GRUND_MIN}–${ABSCHLUSS_GRUND_MAX} Zeichen).` };
  const anlass = typeof (r && r.anlass) === "string" ? r.anlass : "";
  if (!Object.prototype.hasOwnProperty.call(KORREKTUR_ANLAESSE, anlass))
    return { status: 422, grund: `Bitte einen Anlass wählen (${Object.keys(KORREKTUR_ANLAESSE).join(", ")}).` };
  /* W9-Lohn 6: Exportform — ohne Angabe die Differenz; „storno“ nur mit dem Schalter (opt.storno). */
  const exportform = r && r.exportform !== undefined && r.exportform !== null ? r.exportform : "differenz";
  if (typeof exportform !== "string" || !Object.prototype.hasOwnProperty.call(EXPORTFORMEN, exportform))
    return { status: 422, grund: `Unbekannte Exportform (${Object.keys(EXPORTFORMEN).join(", ")}).` };
  if (exportform === "storno" && opt.storno !== true)
    return { status: 422, grund: "Storno und Neubuchung sind in dieser Version nicht freigeschaltet. Bitte die Differenzkorrektur wählen." };
  /* Fail-closed wie bei der Freigabe: Wer beginnt, muss als Person erkennbar sein (sonst ließe sich die Zweitperson-Regel umgehen). */
  if (personKennung(wer) === null || sitzungGesperrt(wer))
    return { status: 403, code: "KORREKTUR_PERSON_NOETIG", grund: "Eine Korrektur nach dem Lohnexport beginnt eine erkennbare Person — Demo-, Platzhalter- oder anonyme Zugänge sind gesperrt." };
  const alt = abschlussEintrag(m, monat);
  if (alt && alt.abgeschlossen !== true && objekt(alt.korrektur) && alt.korrektur.verworfen === true && alt.korrektur.offen !== true)
    return korrekturNeuBeginnen(m, alt, { monat, grund, anlass, exportform }, wer, jetzt, id, opt);
  if (!alt || alt.abgeschlossen !== true)
    return { status: 409, grund: alt && laeuft(alt.korrektur)
      ? `Für ${monatText(monat)} läuft schon eine Korrekturrevision.` : `Der Monat ${monatText(monat)} ist nicht abgeschlossen.` };
  /* Altbestand mit `lohnexportiert: true` ohne `lohnexport`-Objekt passiert diese Prüfung bewusst und fällt unten
     bei `lohnexportVergleich(m, monat) === null` fail-closed auf KORREKTUR_BASIS_ABWEICHEND (kein ungeprüfter
     Korrekturexport ohne bestätigten Export-Abdruck; Auflösung nur über den Betreiber). */
  if (!objekt(alt.lohnexport) && alt.lohnexportiert !== true)
    return { status: 409, code: "KORREKTUR_NICHT_NOETIG",
      grund: `Der Lohnexport für ${monatText(monat)} ist noch nicht bestätigt — der Monat lässt sich einfach wiederöffnen.` };
  const revisionen = Array.isArray(alt.revisionen) ? alt.revisionen : [];
  const verlauf = Array.isArray(alt.verlauf) ? alt.verlauf : [];
  if (revisionen.length >= REVISIONEN_MAX || verlauf.length >= ABSCHLUSS_VERLAUF_MAX)
    return { status: 409, grund: "Dieser Monat wurde so oft korrigiert, dass der Server keinen weiteren Schritt annimmt. Bitte mit der Betriebsleitung klären." };
  const revision = Number.isInteger(alt.revision) ? alt.revision : 1;
  /* Die exportierte Revision muss reproduzierbar sein und mit dem Abdruck des Abschlusses übereinstimmen. */
  const st = freezeStatus(m, monat);
  if (!st || st.unbekannt || !st.reproduzierbar)
    return { status: 409, code: KORREKTUR_BASIS_FEHLT,
      grund: `Der exportierte Stand von ${monatText(monat)} lässt sich nicht mehr rekonstruieren (eingefrorenes Ist gelöscht oder in einem älteren Format). Eine Korrektur ist hier nicht automatisch möglich — bitte mit dem Betreiber klären.` };
  if (planGeraeumt(m, monat)) return { status: 409, code: KORREKTUR_BASIS_FEHLT, grund: PLAN_GERAEUMT_GRUND(monat) };
  if (istAbdruck(m, monat) !== alt.abdruck)
    return { status: 409, code: "ABDRUCK_ABWEICHEND",
      grund: `Die Ist-Daten für ${monatText(monat)} weichen von der Prüfsumme des Abschlusses ab. Eine Korrektur lässt sich so nicht beginnen.` };
  const vergleich = lohnexportVergleich(m, monat);
  const basisAbweicht = !vergleich || vergleich.status !== "gleich";
  /* Restriktiv: weicht die heutige Lohnausgabe von der bestätigten ab, ist die abgelegte Revision nicht die exportierte —
     keine Korrektur (kein Umgehen mit einem Rumpf-Feld). Klärung mit dem Betreiber. */
  if (basisAbweicht)
    return { status: 409, code: KORREKTUR_BASIS_ABWEICHEND,
      grund: `Die heute erzeugten Lohnzeilen für ${monatText(monat)} weichen von den bestätigten ab (zum Beispiel nach einer Anonymisierung). Die Differenz zum bestätigten Export wäre nicht verlässlich — bitte mit dem Betreiber klären.` };
  const ex = exportZeilenFuer(m, monat);
  const voll = datevAusFreeze(m, monat) || [];
  const snap = { revision, stand: alt.stand ?? null, abdruck: alt.abdruck, am: alt.am ?? null, wer: alt.wer ?? null,
    lohnexport: alt.lohnexport, schema: alt.schema ?? null, ...zeilenKompakt(voll), zeilenN: voll.length,
    ...(ex.korrekturZu !== null ? { korrekturZu: ex.korrekturZu } : {}),
    /* W9-Lohn 7 Nachtrag / S7 (nur mit Schalter): die Kontostände der exportierten Revision — im Dezember für den Hinweis
       „Übertrag ins Folgejahr prüfen“, in jedem Monat für die Kennzeichnung der Folgemonate, wenn sich nur das Konto ändert. */
    ...(opt.konten === true ? { konten: kontenDesMonats(m, monat) } : {}) };
  /* istNeu: so viele Personentage rechnen nach dem Verwerfen des Freeze anders (Plan, Vertrags-/Tarifparameter seit
     dem Abschluss geändert) — ohne Personen; die Differenz der Lohnzeilen zeigt es beim Abschluss. */
  const istNeu = istAbweichungen(m, monat);
  /* W10 I-s: mit Schalter trägt die Revision ihre Form immer (auch „differenz“), in der Korrektur und im Ereignis. */
  const formFeld = exportform === "storno" || opt.storno === true ? { exportform } : {};
  const ereignis = { id, art: "korrektur-beginn", am: jetzt.toISOString(), wer: werForm(wer), grund, anlass, revision: revision + 1,
    vonRevision: revision, abdruck: alt.abdruck, istNeu, ...formFeld };
  const { abdruck: _a, stand: _s, lohnexport: _l, ...rest } = alt;
  void _a; void _s; void _l;
  const eintrag = { ...rest, abgeschlossen: false, am: ereignis.am, wer: ereignis.wer, revision: revision + 1,
    revisionen: [...revisionen, snap],
    korrektur: { offen: true, id, am: ereignis.am, wer: ereignis.wer, anlass, vonRevision: revision, freigabe: null, ...formFeld,
      /* Variante C: die beim Beginn dieser Korrektur geltende Regel (Protokoll; die zweite Person ist hier ohnehin immer nötig). */
      ...(objekt(opt.regel) ? { regel: { version: Number.isInteger(opt.regel.version) ? opt.regel.version : 0, zweiteFreigabe: opt.regel.zweiteFreigabe === true, am: ereignis.am } } : {}),
      /* Nr. 8, Review-Befund 1b: Grundlage des Ausnahmewegs (nur mit Schalter übergeben). */
      ...(Array.isArray(opt.freigabeBerechtigte) ? { freigabeBerechtigte: opt.freigabeBerechtigte.map(String) } : {}) },
    verlauf: [...verlauf, ereignis] };
  return { ereignis, eintrag, mandant: { ...m, [IST_EINGEFROREN]: ohneMonat(m[IST_EINGEFROREN], monat),
    [ABSCHLUSS_FELD]: { ...m[ABSCHLUSS_FELD], [monat]: eintrag } } };
}

/**
 * Neubeginn nach dem Verwerfen (Betreiberentscheidung 12.12.2026 Nr. 5). Dieselbe Revision; abgelegte Revisionen, Verlauf und
 * abgewiesene Stempel bleiben. Beginn, Anlass, Exportform und Freigabe sind neu.
 * Grenze durch die Zweitperson-Regel: Es gibt keinen Schnappschuss des Ist — Änderungen des verworfenen Vorgangs bleiben stehen.
 * Die Mitwirkenden (samt "?" und den beim Beginn festgehaltenen Freigabeberechtigten) werden deshalb nur zurückgesetzt, wenn
 * der Stand wieder genau der bestätigten Revision entspricht (Ist-Prüfsumme gleich, keine Lohnzeile); sonst gehen sie in den
 * neuen Vorgang über. Wer den verworfenen Vorgang nur begonnen hat, ohne etwas zu ändern, ist in jedem Fall wieder frei.
 */
function korrekturNeuBeginnen(m, alt, { monat, grund, anlass, exportform }, wer, jetzt, id, opt) {
  const vorher = alt.korrektur;
  const basis = Array.isArray(alt.revisionen) && alt.revisionen.length ? alt.revisionen[alt.revisionen.length - 1] : null;
  if (!basis || basis.revision !== vorher.vonRevision)
    return { status: 409, code: KORREKTUR_BASIS_FEHLT,
      grund: `Der exportierte Stand von ${monatText(monat)} ist nicht abgelegt. Eine Korrektur ist hier nicht automatisch möglich — bitte mit dem Betreiber klären.` };
  const verlauf = Array.isArray(alt.verlauf) ? alt.verlauf : [];
  if (verlauf.length >= ABSCHLUSS_VERLAUF_MAX)
    return { status: 409, grund: "Dieser Monat wurde so oft geändert, dass der Server keinen weiteren Schritt annimmt. Bitte mit der Betriebsleitung klären." };
  if (planGeraeumt(m, monat)) return { status: 409, code: KORREKTUR_BASIS_FEHLT, grund: PLAN_GERAEUMT_GRUND(monat) };
  /* Nicht berechenbar (null) zählt als wirksam. */
  const ohneWirkung = korrekturFingerabdruck(m, monat) === `${basis.abdruck}:${datevZeilenAbdruck([])}`;
  const autoren = ohneWirkung ? [] : [...korrekturAutoren(m, monat, { ...vorher, wer: null })];
  let berechtigte = Array.isArray(opt.freigabeBerechtigte) ? opt.freigabeBerechtigte.map(String) : null;
  if (!ohneWirkung && berechtigte)
    berechtigte = Array.isArray(vorher.freigabeBerechtigte) ? [...new Set([...vorher.freigabeBerechtigte.map(String), ...berechtigte])] : null;
  const formFeld = exportform === "storno" || opt.storno === true ? { exportform } : {};
  const ereignis = { id, art: "korrektur-beginn", am: jetzt.toISOString(), wer: werForm(wer), grund, anlass, revision: alt.revision,
    vonRevision: vorher.vonRevision, abdruck: basis.abdruck, neubeginn: true,
    mitwirkende: ohneWirkung ? "zurueckgesetzt" : "uebernommen", ...formFeld };
  const eintrag = { ...alt, abgeschlossen: false, am: ereignis.am, wer: ereignis.wer,
    korrektur: { offen: true, id, am: ereignis.am, wer: ereignis.wer, anlass, vonRevision: vorher.vonRevision, freigabe: null, ...formFeld,
      ...(objekt(opt.regel) ? { regel: { version: Number.isInteger(opt.regel.version) ? opt.regel.version : 0,
        zweiteFreigabe: opt.regel.zweiteFreigabe === true || (objekt(vorher.regel) && vorher.regel.zweiteFreigabe === true), am: ereignis.am } } : {}),
      ...(autoren.length ? { autoren } : {}), ...(!ohneWirkung && vorher.autorenVoll ? { autorenVoll: true } : {}),
      ...(berechtigte ? { freigabeBerechtigte: berechtigte } : {}) },
    verlauf: [...verlauf, ereignis] };
  return { ereignis, eintrag, mandant: { ...m, [ABSCHLUSS_FELD]: { ...m[ABSCHLUSS_FELD], [monat]: eintrag } } };
}

/**
 * Die Differenz einer offenen Korrekturrevision freigeben (zweite Person). Gebunden an die heutige Differenz und den
 * heutigen Ist-Stand: Ohne `differenz` im Rumpf kommt 409 KORREKTUR_DIFFERENZ_FEHLT mit der Vorschau (die Person sieht,
 * was sie freigibt); jede weitere Änderung macht die Freigabe ungültig.
 * Fail-closed: Wer beginnt, gibt nicht frei; ohne Personenkennung keine Freigabe.
 * @param {string} heute "JJJJ-MM-TT" (Berlin)
 */
/** @param {{selbeIdentitaet?: (m: any, a: any, b: any) => boolean}} [opt] */
export function korrekturFreigeben(m, r, wer, jetzt, id, heute, opt = {}) {
  const monat = r && r.monat;
  { const mf = monatEingangFehler(monat, "anlegen"); if (mf) return mf; }
  const alt = abschlussEintrag(m, monat);
  const kor = alt && laeuft(alt.korrektur) ? alt.korrektur : null;
  if (!alt || alt.abgeschlossen === true || !kor)
    return { status: 409, grund: `Für ${monatText(monat)} läuft keine offene Korrekturrevision.` };
  const ich = personKennung(wer);
  const beginn = personKennung(kor.wer);
  if (ich === null || sitzungGesperrt(wer) || beginn === null || dieselbe(m, ich, beginn, opt) || selberZugang(kor.wer, wer))
    return { status: 403, code: "KORREKTUR_ZWEITE_PERSON",
      grund: "Die Freigabe gibt eine zweite erkennbare Person — nicht die, die die Korrektur begonnen hat (Demo/Platzhalter gesperrt)." };
  /* Wer die Änderungen dieser Revision gemacht hat, gibt sie nicht frei: Autoren der Stempelkorrekturen seit Beginn und alle,
     die den Bestand seit Beginn gespeichert haben (korrekturAutorVermerken). */
  /* Hat ein Zugang ohne erkennbare Person (Code, Betreiber) Änderungen gemacht ("?"), ist nicht auszuschließen, dass dieselbe
     Person nun persönlich freigibt — fail-closed: keine Freigabe in dieser
     Revision. Verwerfen und Neubeginn heben das nicht auf, solange die Änderungen wirken (korrekturNeuBeginnen). */
  const autorenMenge = korrekturAutoren(m, monat, kor);
  if (autorenMenge.has("?"))
    return { status: 403, code: "KORREKTUR_AUTOR_UNBEKANNT",
      grund: "An dieser Korrektur hat ein Zugang ohne erkennbare Person mitgewirkt — eine Freigabe ist nicht möglich, auch nicht nach Verwerfen und Neubeginn, solange die Änderungen wirken. Weg: die Änderungen zurücknehmen, bis keine Lohnzeile mehr abweicht, den Monat abschließen, den leeren Korrekturexport bestätigen und eine neue Korrektur beginnen." };
  if (autorenMenge.has(ich) || [...autorenMenge].some((a) => dieselbe(m, a, ich, opt)))
    return { status: 403, code: "KORREKTUR_ZWEITE_PERSON",
      grund: "Die Freigabe gibt eine Person, die an dieser Korrektur nicht selbst mitgewirkt hat." };
  const verlauf = Array.isArray(alt.verlauf) ? alt.verlauf : [];
  if (verlauf.length >= ABSCHLUSS_VERLAUF_MAX)
    return { status: 409, grund: "Dieser Monat wurde so oft geändert, dass der Server keinen weiteren Schritt annimmt. Bitte mit der Betriebsleitung klären." };
  /* Vorschau: genau so, wie der Abschluss rechnen würde (ohne Freigabeprüfung). */
  const vor = abschliessen(m, { monat, trotzPrueffaellen: true }, wer, jetzt, id, heute, { vorschau: true });
  if ("status" in vor) return vor;
  /* Die Freigabe sieht, was sie freigibt: die Differenzzeilen (nur hier, an org.edit — nie in der Antwort des Abschlusses). */
  /* Nur Personalnummer, Lohnart, Bezeichnung, Stunden — keine Namen (Datensparsamkeit; die Nummer genügt der Prüfung). */
  const differenz = vor.differenz ? { ...vor.differenz, zeilen: (vor.differenzZeilen || []).map((z) => ({
    personalnummer: z.personalnummer, lohnart: z.lohnart, bezeichnung: z.bezeichnung, stunden: z.stunden })) } : null;
  /* Wessen Lohnzeilen die Korrektur ändert, gibt sie nicht frei. */
  if (differenz && eigeneLohnzeile(m, ich, differenz.zeilen, opt))
    return { status: 403, code: "KORREKTUR_ZWEITE_PERSON", grund: "Die Korrektur ändert eigene Lohnzeilen — die Freigabe gibt eine andere Person." };
  if (!differenz || differenz.n === 0)
    return { status: 409, code: "KORREKTUR_KEINE_DIFFERENZ", grund: "Die Korrektur ändert keine Lohnzeile — eine Freigabe ist nicht nötig." };
  if (typeof (r && r.differenz) !== "string")
    return { status: 409, code: KORREKTUR_DIFFERENZ_FEHLT, differenz,
      grund: "Bitte die Differenz prüfen und mit ihrer Prüfsumme freigeben (differenz)." };
  if (r.differenz !== differenz.abdruck)
    return { status: 409, code: KORREKTUR_DIFFERENZ_FEHLT, differenz,
      grund: "Die Differenz hat sich seit der Ansicht geändert — bitte neu prüfen." };
  const freigabe = { id, am: jetzt.toISOString(), wer: werForm(wer), differenz: differenz.abdruck, abdruck: vor.eintrag.abdruck, n: differenz.n };
  const ereignis = { id, art: "korrektur-freigabe", am: freigabe.am, wer: freigabe.wer, differenz: differenz.abdruck, n: differenz.n,
    revision: alt.revision };
  const eintrag = { ...alt, korrektur: { ...kor, freigabe }, verlauf: [...verlauf, ereignis] };
  return { ereignis, eintrag, differenz, mandant: { ...m, [ABSCHLUSS_FELD]: { ...m[ABSCHLUSS_FELD], [monat]: eintrag } } };
}

/** Personen, die an der offenen Korrekturrevision mitgewirkt haben (Beginn, Stempelkorrekturen seit Beginn, Speichern des Bestands). */
function korrekturAutoren(m, monat, kor) {
  const aus = new Set();
  const add = (p) => { if (p !== undefined && p !== null && String(p) !== "") aus.add(String(p)); };
  const seit = String(kor && kor.am);
  if (kor && kor.wer) add(kor.wer.personId);
  for (const p of Array.isArray(kor && kor.autoren) ? kor.autoren : []) add(p);
  for (const [k, e] of Object.entries(objekt(m && m.einstempeln) ? m.einstempeln : {})) {
    if (!bisMonat(k, monat) || !objekt(e)) continue;
    for (const x of Array.isArray(e.korrekturen) ? e.korrekturen : []) if (objekt(x) && String(x.wann) >= seit) add(x.wer && x.wer.personId);
    for (const a of Array.isArray(e.antraege) ? e.antraege : []) if (objekt(a) && objekt(a.entschieden) && String(a.entschieden.wann) >= seit) add(a.entschieden.durch && a.entschieden.durch.personId);
  }
  return aus;
}

/** Läuft für diesen Tag/Monat eine offene Korrekturrevision? (Sperre für Selbstauskunft und Wiederherstellen.) */
export function korrekturOffen(m, tagOderMonat) {
  const mon = monatVon(tagOderMonat);
  const e = mon ? abschlussEintrag(m, mon) : null;
  return !!e && objekt(e.korrektur) && e.korrektur.offen === true;
}
/** Gibt es im Betrieb irgendeine offene Korrekturrevision? */
export function hatOffeneKorrektur(m) {
  return objekt(m) && objekt(m[ABSCHLUSS_FELD]) && Object.values(m[ABSCHLUSS_FELD]).some((e) => objekt(e) && objekt(e.korrektur) && e.korrektur.offen === true);
}
/** Gibt es eine laufende Korrektur (in Arbeit oder verworfen, noch nicht neu abgeschlossen)? Dann werden Mitwirkende erfasst. */
export function hatLaufendeKorrektur(m) {
  return objekt(m) && objekt(m[ABSCHLUSS_FELD]) && Object.values(m[ABSCHLUSS_FELD]).some((e) => objekt(e) && laeuft(e.korrektur));
}
/** Die Monate mit laufender Korrektur. */
export function laufendeKorrekturMonate(m) {
  return objekt(m) && objekt(m[ABSCHLUSS_FELD]) ? Object.entries(m[ABSCHLUSS_FELD]).filter(([, e]) => objekt(e) && laeuft(e.korrektur)).map(([mon]) => mon) : [];
}

/**
 * Der Eingabe-Fingerabdruck eines Korrekturmonats: Prüfsumme des Ist-Standes, wie der Abschluss ihn einfrieren würde
 * (istEinfrieren — dieselbe Rechnung, aus der auch die Differenz entsteht), und Prüfsumme der daraus folgenden Lohnzeilen
 * (exportZeilenFuer). Ändert ein Schreibvorgang diesen Fingerabdruck, hat er die Differenz verändert. null = nicht berechenbar
 * (dann gilt die Änderung als wirksam, fail-closed).
 */
export function korrekturFingerabdruck(m, monat) {
  try {
    const alt = abschlussEintrag(m, monat);
    if (!alt) return null;
    const mitIst = { ...m, [IST_EINGEFROREN]: { ...ohneMonat(m[IST_EINGEFROREN], monat), ...istEinfrieren(m, monat) } };
    const abdruck = istAbdruck(mitIst, monat);
    const eintrag = { ...alt, abgeschlossen: true, abdruck, stand: "fingerabdruck", schema: FREEZE_SCHEMA, revision: Number.isInteger(alt.revision) ? alt.revision : 1 };
    const mandantNeu = { ...mitIst, [ABSCHLUSS_FELD]: { ...m[ABSCHLUSS_FELD], [monat]: eintrag } };
    return `${abdruck}:${datevZeilenAbdruck(exportZeilenFuer(mandantNeu, monat).zeilen)}`;
  } catch { return null; }
}

/**
 * Trägt die handelnde Person als Mitwirkende der laufenden Korrektur dieser Monate ein (zentral, bestand.mjs). Unbekannter
 * Handelnder (Zugang ohne Person) ⇒ "?" (fail-closed, siehe korrekturFreigeben). Über AUTOREN_MAX hinaus wird nur noch
 * `autorenVoll` gesetzt.
 */
export function korrekturMitwirkendeEintragen(neuM, personId, monate) {
  if (!objekt(neuM) || !objekt(neuM[ABSCHLUSS_FELD]) || !monate.length) return neuM;
  const wer = personId === undefined || personId === null || String(personId) === "" ? "?" : String(personId);
  let neu = null;
  for (const mon of monate) {
    const e = neuM[ABSCHLUSS_FELD][mon];
    if (!objekt(e) || !laeuft(e.korrektur)) continue;
    const a = Array.isArray(e.korrektur.autoren) ? e.korrektur.autoren : [];
    if (a.includes(wer)) continue;
    neu = neu || { ...neuM[ABSCHLUSS_FELD] };
    neu[mon] = { ...e, korrektur: a.length >= AUTOREN_MAX ? { ...e.korrektur, autorenVoll: true } : { ...e.korrektur, autoren: [...a, wer] } };
  }
  return neu ? { ...neuM, [ABSCHLUSS_FELD]: neu } : neuM;
}

/**
 * Inhaltlicher Vergleich (Bibliothek/Tests): Hat der Wechsel altM → neuM den Fingerabdruck eines Monats mit laufender
 * Korrektur verändert, wird die Person eingetragen.
 */
export function korrekturAutorVermerken(altM, neuM, personId) {
  const monate = laufendeKorrekturMonate(neuM).filter((mon) => {
    const a = objekt(altM) ? korrekturFingerabdruck(altM, mon) : null, b = korrekturFingerabdruck(neuM, mon);
    return a === null || b === null || a !== b;
  });
  return korrekturMitwirkendeEintragen(neuM, personId, monate);
}

/**
 * Eine Korrekturrevision verwerfen („hängende“ Korrektur, kein Ausweg sonst): nur Leitung (org.edit), mit Grund, ohne zweite
 * Person. Die Sperren (Selbstauskunft, Wiederherstellen) fallen weg; die Freigabe ist ungültig; die Revision N bleibt abgelegt.
 * Die Änderungen am Ist bleiben stehen (es gibt keinen Schnappschuss des Ist) — der Monat bleibt offen, und der nächste
 * Abschluss prüft die Differenz zur exportierten Revision weiter (Freigabe durch eine unbeteiligte Person nötig).
 * Danach ist ein Neubeginn möglich (korrekturBeginnen).
 */
export function korrekturVerwerfen(m, r, wer, jetzt, id) {
  const monat = r && r.monat;
  { const mf = monatEingangFehler(monat, "verwerfen", m); if (mf) return mf; }
  const grund = typeof (r && r.grund) === "string" ? r.grund.trim() : "";
  if (grund.length < WIEDEROEFFNEN_GRUND_MIN || grund.length > ABSCHLUSS_GRUND_MAX)
    return { status: 422, grund: `Das Verwerfen braucht einen Grund (${WIEDEROEFFNEN_GRUND_MIN}–${ABSCHLUSS_GRUND_MAX} Zeichen).` };
  const alt = abschlussEintrag(m, monat);
  if (!alt || !objekt(alt.korrektur) || alt.korrektur.offen !== true || alt.abgeschlossen === true)
    return { status: 409, grund: `Für ${monatText(monat)} läuft keine offene Korrekturrevision.` };
  const verlauf = Array.isArray(alt.verlauf) ? alt.verlauf : [];
  if (verlauf.length >= ABSCHLUSS_VERLAUF_MAX)
    return { status: 409, grund: "Dieser Monat wurde so oft geändert, dass der Server keinen weiteren Schritt annimmt. Bitte mit der Betriebsleitung klären." };
  const ereignis = { id, art: "korrektur-verwerfen", am: jetzt.toISOString(), wer: werForm(wer), grund, revision: alt.revision };
  const eintrag = { ...alt, korrektur: { ...alt.korrektur, offen: false, verworfen: true, freigabe: null, verworfenAm: ereignis.am }, verlauf: [...verlauf, ereignis] };
  return { ereignis, eintrag, mandant: { ...m, [ABSCHLUSS_FELD]: { ...m[ABSCHLUSS_FELD], [monat]: eintrag } } };
}

/** Die letzte Wiederöffnung eines (jetzt offenen) Monats — für den Vermerk an Korrekturen. */
export function letzteWiederoeffnung(m, datum) {
  const mon = monatVon(datum);
  const e = mon ? abschlussEintrag(m, mon) : null;
  if (!e || e.abgeschlossen === true || !Array.isArray(e.verlauf)) return null;
  const w = [...e.verlauf].reverse().find((x) => objekt(x) && (x.art === "wiederoeffnung" || x.art === "korrektur-beginn"));
  return w ? String(w.id) : null;
}

/**
 * Einen Stempel, der in einen abgeschlossenen Monat fiel und abgewiesen
 * wurde, am Abschluss vermerken — für die Leitung sichtbar (Prüfung statt
 * Verlust). Dieselbe Ereigniskennung wird nur einmal vermerkt. Der Vermerk
 * ändert keine Ist-Daten (Prüfsumme unverändert).
 *
 * Gegen Fluten (Review M3): Je Person, Tag und Art ein Eintrag (weitere
 * zählen `anzahl` hoch), je Person höchstens ABGEWIESEN_JE_PERSON Einträge;
 * darüber nur ein Zähler je Person (`abgewiesenGezaehlt`). Zähler bleiben an
 * ihrer Obergrenze stehen — dann kein Schreibvorgang mehr. So verdrängt
 * niemand die Einträge anderer, und erfundene Ereignisse kosten höchstens
 * begrenzt viele Schreibvorgänge. Offline-Zeiten, die älter als 48 Stunden
 * ankommen, stehen gekennzeichnet (`alt`) in derselben Liste unter derselben
 * Obergrenze — nicht nur gezählt: Das ist genau der Fall, für den der Vermerk
 * da ist (Gerät tagelang offline, Monat inzwischen abgeschlossen; die Leitung
 * braucht Person, Tag und Zeit, um über das Wiederöffnen zu entscheiden).
 */
export function abgewiesenVermerken(m, monat, v) {
  const e = abschlussEintrag(m, monat);
  if (!e) return m;
  const liste = Array.isArray(e.abgewiesen) ? e.abgewiesen : [];
  if (v.ereignis && liste.some((x) => objekt(x) && x.ereignis === v.ereignis)) return m;
  const pid = String(v.personId);
  const setze = (neuE) => ({ ...m, [ABSCHLUSS_FELD]: { ...m[ABSCHLUSS_FELD], [monat]: neuE } });
  const zaehlen = () => {
    const z = objekt(e.abgewiesenGezaehlt) ? e.abgewiesenGezaehlt : {};
    const n = Number(z[pid]) || 0;
    if (n >= ABGEWIESEN_GEZAEHLT_MAX) return m;
    return setze({ ...e, abgewiesenGezaehlt: { ...z, [pid]: n + 1 } });
  };
  const alt = !!v.offline && Date.parse(v.am) - Date.parse(v.zeitAm) > ABGEWIESEN_ALT_MS;
  /* GD-B3: Das zweite Paar eines geteilten Dienstes trägt `abschnitt: 2`; das erste (und jeder Altbestand) kein Feld. Je
     Abschnitt ein eigener Eintrag, sonst ginge der zweite Stempel desselben Tages in der Zählung des ersten unter. */
  const abschnitt = v.abschnitt === 2 ? 2 : null;
  const i = liste.findIndex((x) => objekt(x) && String(x.personId) === pid && x.datum === v.datum && x.art === v.art
    && (x.abschnitt === 2 ? 2 : null) === abschnitt);
  if (i >= 0) {
    const n = Number(liste[i].anzahl) || 1;
    if (n >= ABGEWIESEN_ANZAHL_MAX) return m;
    return setze({ ...e, abgewiesen: liste.map((x, j) => (j === i ? { ...x, anzahl: n + 1, zuletzt: v.am } : x)) });
  }
  if (liste.filter((x) => objekt(x) && String(x.personId) === pid).length >= ABGEWIESEN_JE_PERSON) return zaehlen();
  /* Obergrenze je Betrieb und Monat (WP-16, Nachtrag N1): Ist die Liste voll, wird gezählt („weitere" je
     Person) — vorher schob slice(-ABGEWIESEN_MAX) still die ältesten Einträge anderer Personen hinaus. */
  if (liste.length >= ABGEWIESEN_MAX) return zaehlen();
  const neu = { personId: v.personId, datum: v.datum, art: v.art, zeit: v.zeit || null, zeitAm: v.zeitAm || null,
    offline: !!v.offline, ...(alt ? { alt: true } : {}), ...(abschnitt ? { abschnitt } : {}), ereignis: v.ereignis || null, am: v.am };
  return setze({ ...e, abgewiesen: [...liste, neu] });
}

/* --------------------------------------------------------------------------
   Speichern (PUT /api/bestand) und Wiederherstellen
   -------------------------------------------------------------------------- */

/**
 * Personalangaben (`nm`) im eingefrorenen Ist anonymisierter oder entfernter
 * Personen bereinigen — wie aufbewahrung.mjs (raeumen) und loeschbuch.mjs.
 * Unverändert: dasselbe Objekt.
 */
function istEingefrorenPersonenRaeumen(ist, personen) {
  const aktiv = new Set(personen.filter((p) => objekt(p) && p.anonym !== true).map((p) => String(p.id)));
  let geaendert = false;
  const neu = {};
  for (const [k, v] of Object.entries(ist)) {
    const pid = String(k).split("|")[0];
    if (!k.startsWith("*|") && objekt(v) && Array.isArray(v.nm) && !aktiv.has(pid)) {
      const marker = [pid, `Ausgeschieden ${pid.slice(-4)}`, ""];
      if (v.nm.length !== 3 || v.nm[0] !== marker[0] || v.nm[1] !== marker[1] || v.nm[2] !== marker[2]) {
        eigenSetzen(neu, k, { ...v, nm: marker });
        geaendert = true;
        continue;
      }
    }
    eigenSetzen(neu, k, v);
  }
  return geaendert ? neu : ist;
}

/**
 * Beim Speichern gilt immer der gespeicherte Abschlussstand samt
 * eingefrorenem Ist — mitgeschickt ist beides wirkungslos. Einzige Folge der
 * Übermittlung: Wird eine Person anonymisiert oder entfernt, gehen ihre
 * abgewiesenen Stempel am Abschluss (Review M2) und ihre Personalangaben
 * (`nm`) im eingefrorenen Ist mit (Art. 17 DSGVO).
 */
export function abschlussAusGespeichert(altM, neuM) {
  if (!objekt(neuM)) return neuM;
  const aus = { ...neuM };
  for (const feld of [ABSCHLUSS_FELD, IST_EINGEFROREN]) {
    if (altM && Object.prototype.hasOwnProperty.call(altM, feld)) aus[feld] = altM[feld];
    else delete aus[feld];
  }
  if (Object.prototype.hasOwnProperty.call(aus, ABSCHLUSS_FELD) && Array.isArray(neuM.personen))
    aus[ABSCHLUSS_FELD] = abschlussPersonenRaeumen(aus[ABSCHLUSS_FELD], { personen: neuM.personen }).wert;
  if (Object.prototype.hasOwnProperty.call(aus, IST_EINGEFROREN) && objekt(aus[IST_EINGEFROREN]) && Array.isArray(neuM.personen))
    aus[IST_EINGEFROREN] = istEingefrorenPersonenRaeumen(aus[IST_EINGEFROREN], neuM.personen);
  return aus;
}

/**
 * Widerspricht die Übermittlung einem abgeschlossenen Monat? Geprüft für
 * Rollen mit Vollsicht (sie sehen und schreiben alle Ist-Daten). In Monaten,
 * deren Stand die Übermittlung nicht kennt (veraltete Kopie), entscheidet
 * der Drei-Wege-Abgleich beim Schreiben — wie bei WP-06.
 * @param {any} altM gespeicherter Betrieb
 * @param {any} gesendetM übermittelter Betrieb
 * @param {{vollSicht?: boolean, unveraendert?: Set<string>|null, loeschlauf?: boolean, heute?: string}} o
 * @returns {null | {schluessel: string, monat: string, grund: string}}
 */
export function abschlussWiderspruch(altM, gesendetM, o = {}) {
  if (!objekt(altM) || !objekt(gesendetM) || !o.vollSicht) return null;
  const monate = abgeschlosseneMonate(altM);
  if (!monate.length) return null;
  const stich = o.loeschlauf ? loeschStichtag(altM, o.heute) : null;
  /* Linear (WP-16, Nachtrag M-neu-1): Jeder Schlüssel wird einmal seinem Monat zugeordnet — vorher lief
     je abgeschlossenem Monat und Feld eine Schleife über alle Schlüssel aller Monate, die Laufzeit wuchs
     mit der Betriebsgröße. Ergebnis wie vorher: der früheste Monat, darin das
     erste Feld in IST_FELDER-Reihenfolge, darin der erste abweichende Schlüssel. */
  const kurz = ketteAn();                                       // WP-48.6: Abkürzungen (Vorgabe an)
  const pruefen = new Set(monate.filter((monat) => !(o.unveraendert && !o.unveraendert.has(`${altM.id}::${monat}`))));
  if (!pruefen.size) return null;
  /** @type {Map<string, {k: string, feld: string}>} */
  const erster = new Map();
  /* Der Monat je Schlüssel: Tage wiederholen sich über die Personen — einmal je Tagesteil bestimmt. */
  const monatJeTeil = new Map();
  const monatDes = (k) => {
    const s = String(k); const i = s.indexOf("|");
    const teil = i < 0 ? "" : s.slice(i + 1, s.indexOf("|", i + 1) < 0 ? undefined : s.indexOf("|", i + 1));
    let mon = monatJeTeil.get(teil);
    if (mon === undefined) { mon = monatVon(teil); monatJeTeil.set(teil, mon); }
    return mon;
  };
  for (const feld of IST_FELDER) {
    if (!Object.prototype.hasOwnProperty.call(gesendetM, feld)) continue;        // nicht mitgeschickt: unverändert
    const a = objekt(altM[feld]) ? altM[feld] : {};
    const n = objekt(gesendetM[feld]) ? gesendetM[feld] : {};
    /* WP-48.6 (segmentproportionale Kette): Dasselbe Objekt wie gespeichert — jeder Schlüssel wäre gleichWert
       mit sich selbst, keiner fehlt. Ebenso je Schlüssel derselbe Wert (gleichWert(x, x) ist immer wahr). */
    if (kurz && a === n) continue;
    const sieh = (k) => {
      if (kurz && a[k] === n[k]) return;
      const monat = monatDes(k);
      if (!monat || !pruefen.has(monat) || erster.has(monat) || gleichWert(a[k], n[k])) return;
      const tag = String(k).split("|")[1];
      if (n[k] === undefined && stich && tag < stich) return;                    // Löschlauf nach Fristablauf
      erster.set(monat, { k, feld });
    };
    for (const k of Object.keys(a)) sieh(k);
    for (const k of Object.keys(n)) if (!Object.prototype.hasOwnProperty.call(a, k)) sieh(k);
  }
  for (const monat of monate) {
    const f = erster.get(monat);
    if (!f) continue;
    return { schluessel: f.k, monat,
      grund: `Der Monat ${monatText(monat)} ist abgeschlossen — ${f.feld === "erfassung" ? "Ist-Zeiten dieses Monats ändern" : f.feld === IST_EINGEFROREN ? "Das eingefrorene Ist dieses Monats ändert" : "Stempel dieses Monats ändern"} sich erst nach dem Wiederöffnen durch die Leitung. Es wurde nichts gespeichert.` };
  }
  return null;
}

/**
 * Wiederherstellen aus einer Sicherung: Der Abschlussstand bleibt der
 * heutige, und in heute abgeschlossenen Monaten bleiben Stempel und
 * Ist-Zeiten, wie sie heute sind (kein Zurückdrehen, kein Wiederkehren) —
 * ebenso das eingefrorene Ist (heutiger Stand, nie das der Sicherung).
 * @returns {{mandant: object, monate: number}}
 */
export function abschlussBeiWiederherstellung(jetztM, zurueckM) {
  const aus = abschlussAusGespeichert(jetztM, zurueckM);
  const monate = abgeschlosseneMonate(jetztM);
  for (const feld of IST_FELDER) {
    const j = objekt(jetztM && jetztM[feld]) ? jetztM[feld] : {};
    const z = { ...(objekt(aus[feld]) ? aus[feld] : {}) };
    for (const k of new Set([...Object.keys(j), ...Object.keys(z)])) {
      if (!monate.includes(/** @type {string} */ (monatDesSchluessels(k)))) continue;
      if (k in j) z[k] = j[k]; else delete z[k];
    }
    aus[feld] = z;
  }
  return { mandant: aus, monate: monate.length };
}

/* --------------------------------------------------------------------------
   Sicht (sicht.mjs): Beschäftigte, Betriebsrat, Schichtverantwortung
   -------------------------------------------------------------------------- */
/** Nur, welche Monate abgeschlossen sind — kein Wer, Wann, Grund, Verlauf, keine abgewiesenen Stempel. */
export function abschlussStatus(w) {
  if (!objekt(w)) return {};
  return Object.fromEntries(Object.entries(w)
    .filter(([mon, e]) => MONAT.test(mon) && objekt(e) && e.abgeschlossen === true)
    .map(([mon, e]) => [mon, { abgeschlossen: true, ...(objekt(e.lohnexport) ? { lohnexportiert: true } : {}),
      /* W9-Lohn 7: nur Monat und Revision der Korrektur, keine Personen */
      /* W9-Lohn 8: Status, Anlass-Codes und Ergebnis des Klärungsvorgangs — keine Texte, keine Personen */
      ...(objekt(e.klaerung) ? { klaerung: { status: String(e.klaerung.status),
        anlaesse: (Array.isArray(e.klaerung.anlaesse) ? e.klaerung.anlaesse : []).filter(objekt).map((x) => String(x.code)),
        ...(typeof e.klaerung.ergebnis === "string" ? { ergebnis: e.klaerung.ergebnis } : {}) } } : {}),
      ...(Array.isArray(e.kontoVeraltet) && e.kontoVeraltet.length
        ? { kontoVeraltet: e.kontoVeraltet.filter(objekt).map((x) => ({ durch: String(x.durch), revision: Number(x.revision) })) } : {}) }]));
}

/* --------------------------------------------------------------------------
   W9-Lohn 8: Klärungsvorgang für nicht reproduzierbare Zeilen (CENTRIC_LOHN_KLAERUNG)
   Der Server stellt die Anlässe selbst fest; die Leitung dokumentiert mit Text. Keine Funktion hier erzeugt, ergänzt oder
   ändert Stunden, Zeilen, Freeze oder Export — maßgeblich bleibt der bestätigte Export.
   -------------------------------------------------------------------------- */
export const KLAERUNG_AKTIONEN = Object.freeze(["klaerung-oeffnen", "klaerung-vermerken", "klaerung-schliessen"]);
export const KLAERUNG_TEXT = Object.freeze({ min: 20, max: 500 });
export const KLAERUNG_ERGEBNISSE = Object.freeze({ "geklaert": "geklärt", "nicht-klaerbar": "nicht klärbar" });
export const KLAERUNG_VERLAUF_MAX = 50;
export const KEIN_KLAERUNGSANLASS = "KEIN_KLAERUNGSANLASS";

/**
 * Die Anlässe eines abgeschlossenen Monats — nur Codes und Zahlen, keine Personen:
 *   FREEZE_NICHT_REPRODUZIERBAR  Freeze unbekannt, gelöscht oder älteres Schema (Zeilen teils mit heutigen Stammdaten);
 *   EXPORT_ABWEICHEND            die heute erzeugten Zeilen weichen vom bestätigten Export ab (oder Freeze gelöscht);
 *   ZEILEN_FEHLEN                Personen ohne Freeze (Lücke) oder ohne rechenbares Konto/Zuwachs.
 * @returns {Array<{code: string} & Record<string, any>>}
 */
export function klaerungsAnlaesse(m, mon) {
  const e = abschlussEintrag(m, mon);
  if (!e || e.abgeschlossen !== true) return [];
  const aus = [];
  const st = freezeStatus(m, mon);
  if (!st || st.unbekannt || st.reproduzierbar !== true)
    aus.push({ code: "FREEZE_NICHT_REPRODUZIERBAR", grund: st && st.grund ? st.grund : `schema ${st ? st.schema : "?"}` });
  const v = lohnexportVergleich(m, mon);
  if (v && v.status !== "gleich") aus.push({ code: "EXPORT_ABWEICHEND", status: v.status });
  const luecken = abschlussLuecken(m, mon).length;
  /** @type {any} */
  const h = datevHinweise(m, mon) || {};
  const kontoFehlt = Array.isArray(h.kontoFehlt) ? h.kontoFehlt.length : 0;
  const zuwachsFehlt = Array.isArray(h.zuwachsFehlt) ? h.zuwachsFehlt.length : 0;
  if (luecken || kontoFehlt || zuwachsFehlt) aus.push({ code: "ZEILEN_FEHLEN", luecken, kontoFehlt, zuwachsFehlt });
  return aus;
}

/**
 * Klärungsvorgang eröffnen, vermerken oder schließen (nur Leitung, org.edit). Text 20–500 Zeichen in `grund`; beim
 * Schließen zusätzlich `ergebnis` (geklaert | nicht-klaerbar). Je Monat höchstens ein offener Vorgang; ein geschlossener
 * wird durch einen neuen ersetzt (Eröffnen und Schließen stehen im Verlauf des Monats).
 * @param {any} m
 * @param {{monat?: string, grund?: unknown, ergebnis?: unknown}} r
 * @param {string} aktion
 * @param {any} wer
 * @param {Date} jetzt
 * @param {string} id
 * @returns {{status: number, grund: string, code?: string} | {mandant: object, eintrag: object, ereignis: object}}
 */
export function klaerung(m, r, aktion, wer, jetzt, id) {
  const monat = r && r.monat;
  { const mf = monatEingangFehler(monat, "oeffnen"); if (mf) return mf; }
  if (!KLAERUNG_AKTIONEN.includes(aktion)) return { status: 400, grund: "Unbekannte Klärungsaktion." };
  const text = r && typeof r.grund === "string" ? r.grund.trim() : "";
  if (text.length < KLAERUNG_TEXT.min || text.length > KLAERUNG_TEXT.max)
    return { status: 422, grund: `Bitte beschreiben (${KLAERUNG_TEXT.min}–${KLAERUNG_TEXT.max} Zeichen).` };
  const alt = abschlussEintrag(m, monat);
  if (!alt || alt.abgeschlossen !== true) return { status: 409, grund: `Der Monat ${monatText(monat)} ist nicht abgeschlossen.` };
  const k = objekt(alt.klaerung) ? alt.klaerung : null;
  const offen = !!k && k.status === "offen";
  const am = jetzt.toISOString();
  const w = werForm(wer);
  const verlauf = Array.isArray(alt.verlauf) ? alt.verlauf : [];
  let neu, ereignis = null;
  if (aktion === "klaerung-oeffnen") {
    if (offen) return { status: 409, grund: `Für ${monatText(monat)} ist schon ein Klärungsvorgang offen.` };
    const anlaesse = klaerungsAnlaesse(m, monat);
    if (!anlaesse.length) return { status: 409, code: KEIN_KLAERUNGSANLASS,
      grund: `Für ${monatText(monat)} stellt der Server keinen Anlass fest: Die Zeilen lassen sich reproduzieren und stimmen mit dem bestätigten Export überein.` };
    neu = { id, status: "offen", anlaesse, eroeffnetAm: am, verlauf: [{ art: "eroeffnet", am, wer: w, text }] };
    ereignis = { id, art: "klaerung", schritt: "eroeffnet", am, wer: w, anlaesse: anlaesse.map((x) => x.code) };
  } else {
    if (!offen || !k) return { status: 409, grund: `Für ${monatText(monat)} ist kein Klärungsvorgang offen.` };
    const kv = Array.isArray(k.verlauf) ? k.verlauf : [];
    if (kv.length >= KLAERUNG_VERLAUF_MAX) return { status: 409, grund: "Dieser Klärungsvorgang hat die Höchstzahl an Vermerken erreicht. Bitte schließen." };
    if (aktion === "klaerung-vermerken") {
      neu = { ...k, verlauf: [...kv, { art: "vermerk", am, wer: w, text }] };
    } else {
      const ergebnis = r && r.ergebnis;
      if (typeof ergebnis !== "string" || !Object.prototype.hasOwnProperty.call(KLAERUNG_ERGEBNISSE, ergebnis))
        return { status: 422, grund: `Ergebnis: ${Object.keys(KLAERUNG_ERGEBNISSE).join(" oder ")}.` };
      neu = { ...k, status: "geschlossen", ergebnis, geschlossenAm: am, verlauf: [...kv, { art: "geschlossen", am, wer: w, text }] };
      ereignis = { id, art: "klaerung", schritt: "geschlossen", am, wer: w, ergebnis };
    }
  }
  if (ereignis && verlauf.length >= ABSCHLUSS_VERLAUF_MAX)
    return { status: 409, grund: "Der Verlauf dieses Monats ist voll. Bitte mit der Betriebsleitung klären." };
  const eintrag = { ...alt, klaerung: neu, ...(ereignis ? { verlauf: [...verlauf, ereignis] } : {}) };
  return { ereignis: ereignis || { id, art: "klaerung", schritt: "vermerk", am, wer: w }, eintrag,
    mandant: { ...m, [ABSCHLUSS_FELD]: { ...m[ABSCHLUSS_FELD], [monat]: eintrag } } };
}
