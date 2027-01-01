/* ==========================================================================
   LOHN-STANDARD JE BETRIEB (S7; Betreiberentscheidung 04.12.2026 09:00 Nr. 1, W52)

   „Frühestmöglicher Stichtag: 01.01.2027 (NEU-3B vorgezogen). Keine automatische globale Aktivierung an diesem Datum. Einführung je Betrieb
   nach erfolgreicher Prüfung und mindestens einem Monat Vorankündigung. Keine rückwirkenden Änderungen.“

   POST /api/lohnfreigabe-standard { mandantId, ab }            Einführung (nur Betreiber, zweiter Faktor, frische Sitzung)
   POST /api/lohnfreigabe-standard { mandantId, zuruecknehmen }  Rücknahme, nur solange der Wirkungsmonat nicht begonnen hat

   Der Wirkungsmonat `ab` liegt frühestens im ersten vollen Monat, der mindestens einen Kalendermonat nach dem Tag der
   Einführung beginnt (fruehesterWirkungsmonat), nie vor CENTRIC_LOHN_FREIGABE_STANDARD_AB und nie vor 2027-01. Die
   Einführung steht als Serverfeld im Betrieb (einstellungen.lohnFreigabeStandard: ab, eingefuehrtAm, von, verlauf), dazu
   eine Mitteilung in der App an jede aktive Leitung des Betriebs (Art lohnStandardAngekuendigt, ohne Mail und Push: die
   Art steht nicht in ZUSTELLARTEN, gewuenscht() liefert für sie nie einen Weg).

   Warum im Betrieb und nicht wie bis W47 im Zustandsverzeichnis: Die Einführung gehört zu genau einem Betrieb und zu den
   Monaten, die sie betrifft. Im Raum geht sie mit denselben Daten in die Sicherung und kommt mit ihnen zurück — nach einem
   Hostverlust passen Einführung und Abschlüsse zusammen (bis W47 hätte der Zustand gefehlt und von Hand neu geschrieben
   werden müssen). PUT /api/bestand und die Wiederherstellung aus der App halten sie aus dem gespeicherten Stand
   (lohnfreigabe-person.mjs lohnfreigabeAusGespeichert); eine alte Sicherung nimmt keine Einführung zurück. Wird der ganze
   Datenbestand vom Band zurückgespielt, gilt der Stand der Sicherung; eine Einführung nach dieser Sicherung prüft der
   Betreiber im Protokoll und wiederholt sie (RESTORE-ANLEITUNG).
   ========================================================================== */
import { lohnStichtagRoh, LOHN_FREIGABE_STANDARD_FRUEHESTENS } from "./schalter.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { personAktiv, widerrufPruefwert, tagGueltig } from "./lohnfreigabe-person.mjs";
import { widerrufen, buchStand } from "./lohnfreigabe-zugang.mjs";
import { createHmac } from "node:crypto";
import { hmacMitUebergang } from "./pfeffer-pruefen.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
export const STANDARD_ART = "lohnStandardAngekuendigt";
const MONATSNAMEN = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
/** „Juni 2027“ @param {string} ym */
export const monatText = (ym) => `${MONATSNAMEN[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const plus = (ym, n) => { const i = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };

/**
 * Frühester Wirkungsmonat bei Einführung am Tag `heute` (Berlin): der erste Monat, dessen 1. mindestens einen
 * Kalendermonat nach `heute` liegt (31.01. → 28.02. → März), nie vor dem Umgebungswert und nie vor 2027-01.
 * @param {string} heute JJJJ-MM-TT
 */
export function fruehesterWirkungsmonat(heute) {
  const ym = heute.slice(0, 7);
  const tag = Number(heute.slice(8, 10));
  const frist = tag === 1 ? plus(ym, 1) : plus(ym, 2);
  const env = lohnStichtagRoh() || LOHN_FREIGABE_STANDARD_FRUEHESTENS;
  return [frist, env, LOHN_FREIGABE_STANDARD_FRUEHESTENS].sort().at(-1);
}

/**
 * Einführung oder Rücknahme (rein). Den Betreiber, den zweiten Faktor und den Umgebungswert prüft daten.mjs.
 * @param {any} m Betrieb @param {any} r Rumpf (ohne mandantId) @param {Date} jetzt @param {string} heute JJJJ-MM-TT (Berlin)
 * @returns {{ status: number, code?: string, grund: string } | { mandant: any, ereignis: any, mitteilungen: number }}
 */
export function standardEinfuehren(m, r, jetzt, heute) {
  const x = istObjekt(r) ? r : {};
  const zurueck = x.zuruecknehmen === true;
  if (!(zurueck ? Object.keys(x).every((k) => k === "zuruecknehmen") : Object.keys(x).every((k) => k === "ab") && typeof x.ab === "string" && MONAT.test(x.ab))
    || !tagGueltig(heute) || !(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime()))
    return { status: 400, grund: "Angaben: ab (Wirkungsmonat JJJJ-MM) oder zuruecknehmen: true." };
  const ein = istObjekt(m.einstellungen) ? m.einstellungen : {};
  const alt = istObjekt(ein.lohnFreigabeStandard) ? ein.lohnFreigabeStandard : null;
  const laeuft = alt && !istObjekt(alt.zurueckgenommen) ? alt : null;
  const verlauf = alt && Array.isArray(alt.verlauf) ? alt.verlauf : [];
  if (verlauf.length >= 100) return { status: 409, grund: "Der Verlauf der Einführung ist voll." };
  const am = jetzt.toISOString();
  if (zurueck) {
    if (!laeuft) return { status: 409, code: "STANDARD_NICHT_EINGEFUEHRT", grund: "Im Betrieb ist der Standard nicht eingeführt." };
    if (heute.slice(0, 7) >= laeuft.ab)
      return { status: 409, code: "STANDARD_WIRKT_SCHON", grund: `Der Standard wirkt seit ${monatText(laeuft.ab)} — eine Rücknahme wäre rückwirkend.` };
    const ereignis = { aktion: "zurueckgenommen", ab: laeuft.ab, am, eingefuehrtAm: laeuft.eingefuehrtAm };
    return { ereignis, mitteilungen: 0, mandant: { ...m, einstellungen: { ...ein,
      lohnFreigabeStandard: { ...laeuft, zurueckgenommen: { am }, verlauf: [...verlauf, ereignis] } } } };
  }
  if (laeuft) return { status: 409, code: "STANDARD_SCHON_EINGEFUEHRT", grund: `Im Betrieb ist der Standard schon ab ${monatText(laeuft.ab)} eingeführt.` };
  const frueh = fruehesterWirkungsmonat(heute);
  if (x.ab < frueh)
    return { status: 409, code: "STANDARD_VORANKUENDIGUNG",
      grund: `Mindestens ein voller Monat Vorankündigung und nie vor dem frühesten Monat: frühestens ${monatText(frueh)}.` };
  const ereignis = { aktion: "eingefuehrt", ab: x.ab, am };
  const text = `Ab ${monatText(x.ab)} gilt im Betrieb die zweite Freigabe als Standard: Lohnexport und Korrekturen gibt eine zweite berechtigte Person frei (Vier-Augen-Prinzip). Monate davor bleiben unverändert.`;
  const neu = (Array.isArray(m.personen) ? m.personen : [])
    .filter((p) => personAktiv(p, heute) && p.rolle === "leitung" && p.id !== undefined && p.id !== null)
    .map((p) => servermitteilung({ id: `n-lohnstd-${x.ab}-${String(p.id)}-${am.replace(/[^0-9]/g, "")}`, personId: p.id, art: STANDARD_ART,
      titel: "Vorankündigung: zweite Freigabe im Lohn", text, ziel: "betrieb", quelle: undefined }));
  return { ereignis, mitteilungen: neu.length, mandant: { ...m,
    nachrichten: [...(Array.isArray(m.nachrichten) ? m.nachrichten : []), ...neu],
    einstellungen: { ...ein, lohnFreigabeStandard: { ab: x.ab, eingefuehrtAm: am, von: "betreiber", verlauf: [...verlauf, ereignis] } } } };
}

/* ==========================================================================
   W52-Review (MITTEL): Rücksicherung des ganzen Datenbestands auf einen Stand vor der Einführung.
   Die Einführungsquittung (Antwort der Einführung, signiert mit einem aus CENTRIC_PFEFFER abgeleiteten Schlüssel) belegt
   Betrieb, Raum, Wirkungsmonat und Zeitpunkt. Mit ihr stellt der Betreiber die Einführung mit dem URSPRÜNGLICHEN
   Wirkungsmonat wieder her — auch wenn eine neue Einführung jetzt an der Vorankündigung scheitern würde (die Leitungen
   wurden damals angekündigt). Eine danach zurückgenommene Einführung steht im Widerrufbuch (Zustand) und kommt mit der
   alten Quittung nicht wieder.
   ========================================================================== */
const QUITTUNG_FELDER = ["mandantId", "raum", "ab", "eingefuehrtAm"];
const quittungSchluesselFuer = (pfeffer) => createHmac("sha256", pfeffer).update("lohn-standard-quittung-v1").digest();
const quittungInhalt = (q) => QUITTUNG_FELDER.map((k) => `${k}=${String(q[k])}`).join("|");
const signieren = (q, pfeffer = process.env.CENTRIC_PFEFFER || "") => createHmac("sha256", quittungSchluesselFuer(pfeffer)).update(quittungInhalt(q)).digest("hex");

/** Quittung einer Einführung (ohne Personenbezug). @param {{mandantId: any, raum: string, ab: string, eingefuehrtAm: string}} q */
export function quittungAusstellen(q) {
  if (!process.env.CENTRIC_PFEFFER) throw new Error("CENTRIC_PFEFFER fehlt");
  const k = { mandantId: q.mandantId, raum: q.raum, ab: q.ab, eingefuehrtAm: q.eingefuehrtAm };
  return { ...k, signatur: signieren(k) };
}
/** Prüft eine Quittung gegen Betrieb und Raum; null, wenn sie nicht passt.
 *  Im OP-13-PR-3-Übergang (`CENTRIC_PFEFFER_ALT` explizit gesetzt) wird rein lesend auch der Alt-Pfeffer akzeptiert.
 *  @param {any} q @param {any} m @param {string} raum */
function quittungPruefen(q, m, raum) {
  if (!process.env.CENTRIC_PFEFFER || !istObjekt(q) || Object.keys(q).length !== QUITTUNG_FELDER.length + 1) return null;
  if (!QUITTUNG_FELDER.every((k) => typeof q[k] === "string" || (k === "mandantId" && typeof q[k] === "number")) || typeof q.signatur !== "string") return null;
  if (!/^[0-9a-f]{64}$/.test(q.signatur) || !MONAT.test(q.ab) || !Number.isFinite(Date.parse(q.eingefuehrtAm))) return null;
  if (String(q.mandantId) !== String(m.id) || q.raum !== raum) return null;
  return hmacMitUebergang(q.signatur, (pfeffer) => signieren(q, pfeffer)).ok ? q : null;
}
/**
 * Wiederherstellung nach dem Zurückspielen (rein bis auf das Widerrufbuch, das daten.mjs vorher lädt).
 * @param {any} m @param {any} r Rumpf { wiederherstellen: Quittung } @param {string} raum @param {Date} jetzt @param {string} heute
 * @returns {{ status: number, code?: string, grund: string } | { mandant: any, ereignis: any, mitteilungen: number }}
 */
export function standardWiederherstellen(m, r, raum, jetzt, heute) {
  const x = istObjekt(r) ? r : {};
  if (!Object.keys(x).every((k) => k === "wiederherstellen" || (k === "bestaetigt" && x.bestaetigt === true))
    || !tagGueltig(heute) || !(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime()))
    return { status: 400, grund: "Angaben: wiederherstellen (die Quittung der Einführung), optional bestaetigt: true." };
  const q = quittungPruefen(x.wiederherstellen, m, raum);
  if (!q) return { status: 409, code: "STANDARD_QUITTUNG", grund: "Die Quittung passt nicht zu diesem Betrieb oder ist nicht echt." };
  /* Nacharbeit 2 (Befund 4, Hostverlust): Ist das Widerrufbuch jünger als die Einführung, weiß es von einer späteren Rücknahme
     nichts — dann nur mit ausdrücklicher Bestätigung des Betreibers (Abgleich mit betrieb-protokoll.log, RESTORE-ANLEITUNG). */
  const bs = buchStand();
  if (!bs) return { status: 503, grund: "Das Widerrufbuch ist nicht nutzbar. Nichts geändert." };
  if (!(Date.parse(String(bs.angelegt)) <= Date.parse(q.eingefuehrtAm)) && x.bestaetigt !== true)
    return { status: 409, code: "STANDARD_BUCH_NEU",
      grund: "Das Widerrufbuch ist jünger als diese Einführung (Hostverlust?) — eine spätere Rücknahme ist nicht nachweisbar. Nach Abgleich mit dem Betriebsprotokoll mit bestaetigt: true wiederholen." };
  if (widerrufen(widerrufPruefwert(["standard", raum, m.id, q.eingefuehrtAm])))
    return { status: 409, code: "STANDARD_ZURUECKGENOMMEN", grund: "Diese Einführung wurde später zurückgenommen — sie kommt mit der alten Quittung nicht wieder." };
  const ein = istObjekt(m.einstellungen) ? m.einstellungen : {};
  const alt = istObjekt(ein.lohnFreigabeStandard) ? ein.lohnFreigabeStandard : null;
  if (alt && !istObjekt(alt.zurueckgenommen))
    return { status: 409, code: "STANDARD_SCHON_EINGEFUEHRT", grund: `Im Betrieb ist der Standard schon ab ${monatText(alt.ab)} eingeführt.` };
  const verlauf = alt && Array.isArray(alt.verlauf) ? alt.verlauf : [];
  if (verlauf.length >= 100) return { status: 409, grund: "Der Verlauf der Einführung ist voll." };
  const am = jetzt.toISOString();
  const ereignis = { aktion: "wiederhergestellt", ab: q.ab, am, eingefuehrtAm: q.eingefuehrtAm };
  const text = `Nach einer Wiederherstellung des Datenbestands gilt die angekündigte zweite Freigabe weiter ab ${monatText(q.ab)}.`;
  const neu = (Array.isArray(m.personen) ? m.personen : [])
    .filter((p) => personAktiv(p, heute) && p.rolle === "leitung" && p.id !== undefined && p.id !== null)
    .map((p) => servermitteilung({ id: `n-lohnstd-${q.ab}-w-${String(p.id)}-${am.replace(/[^0-9]/g, "")}`, personId: p.id, art: STANDARD_ART,
      titel: "Zweite Freigabe im Lohn: Einführung wiederhergestellt", text, ziel: "betrieb", quelle: undefined }));
  return { ereignis, mitteilungen: neu.length, mandant: { ...m,
    nachrichten: [...(Array.isArray(m.nachrichten) ? m.nachrichten : []), ...neu],
    einstellungen: { ...ein, lohnFreigabeStandard: { ab: q.ab, eingefuehrtAm: q.eingefuehrtAm, von: "betreiber", verlauf: [...verlauf, ereignis] } } } };
}
