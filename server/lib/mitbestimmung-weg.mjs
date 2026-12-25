/* ==========================================================================
   MITBESTIMMUNGS-WORKFLOW — Weg (PB-29): reine Verarbeitung für POST/GET /api/mitbestimmung

   Verdrahtet den Fachkern lib/mitbestimmung-workflow.mjs (Statusmaschine, Rollentrennung, Hash-Kette) mit der Ablage eines
   Betriebs. Rein: keine Ablage, keine Sitzung, keine Uhr — beides liefert server/funktionen/mitbestimmung.mjs.
   Schalter CENTRIC_MITBESTIMMUNG_WORKFLOW (nur genau `true`, Vorgabe aus); die Wege antworten sonst 404.

   Sicherheitsgrenzen (bleiben unverändert aus dem Fachkern):
   - Keine Genehmigungsfiktion durch Fristablauf; nur die Vertretung stimmt zu, lehnt ab, widerruft oder nimmt Auflagen ab.
   - Leitung/Planung legt an und legt vor; die Vertretung sieht Entwürfe nicht.
   - Ein Akteur ohne eindeutigen Geltungsbereich (Betriebsrat ohne eindeutige Einheit; Planung) kann nichts schreiben (fail-closed).
   - Der Weg ist bewusst NICHT tarifgebunden: die Mitbestimmung ist gesetzlich und darf nicht an einen Tarif geknüpft werden.
   ========================================================================== */
import { createHash } from "node:crypto";
import {
  vorgangErstellen, workflowUebergang, auflageErfuellen, pruefeWorkflowVerlauf, fristStatusPruefen,
  geltungsbereichPruefen, istVertretungsAkteur,
} from "./mitbestimmung-workflow.mjs";

export const MITBESTIMMUNG_PRAEFIX = "mitbestimmung:";
/** Ablageschlüssel der Vorgänge eines Betriebs (Raum + Hash der Betriebskennung; wie die Einsatznachweise). */
export const mitbestimmungSchluessel = (/** @type {string} */ raum, /** @type {any} */ mandantId) =>
  `${MITBESTIMMUNG_PRAEFIX}${raum}:${createHash("sha256").update(String(mandantId)).digest("hex")}`;

/** Technische Grenzen (Schutz der Ablage, keine Fachwerte). */
export const VORGAENGE_MAX = 500;
export const SNAPSHOT_MAX_ZEICHEN = 8000;
export const TITEL_MAX = 200;
export const AKTIONEN = Object.freeze(["anlegen", "uebergang", "auflage"]);

/** Abbildung der Absagecodes des Fachkerns auf HTTP-Status. */
const STATUS_JE_CODE = Object.freeze({
  WORKFLOW_DEAKTIVIERT: 404,
  ROLLENTRENNUNG: 403,
  GELTUNGSBEREICH_UNKLAR: 403,
  GELTUNGSBEREICH_FREMD: 403,
  HASH_DRIFT: 409,
  UEBERGANG_UNZULAESSIG: 409,
  STATUS_UNGUELTIG: 409,
  AUFLAGEN_OFFEN: 409,
  VERLAUF_UNGUELTIG: 409,
});

const istObjekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);
const fehler = (/** @type {number} */ status, /** @type {string} */ code, /** @type {string} */ text) => ({ ok: /** @type {const} */ (false), status, code, fehler: text });
const ausAbsage = (/** @type {any} */ a) => fehler(STATUS_JE_CODE[/** @type {keyof typeof STATUS_JE_CODE} */ (a.code)] ?? 422, String(a.code), String(a.grund));

/**
 * Der Akteur der Fachprüfung aus der Sitzung. Nur Leitung (Vorlage, Erfüllungsvermerk) und Betriebsrat/Personalrat/MAV (Entscheidung)
 * sind schreibberechtigt; jeder andere Akteur trägt keinen Geltungsbereich und scheitert fail-closed.
 * @param {{ rolle: string, person?: any, einheit?: string | null }} sitzung
 */
export function akteurAusSitzung(sitzung) {
  if (!istObjekt(sitzung)) return Object.freeze({ rolle: "", person: undefined, einheit: undefined });
  const { rolle, person, einheit } = sitzung;
  const durch = typeof person === "string" || typeof person === "number" ? String(person) : undefined;
  if (rolle === "leitung") return Object.freeze({ rolle, person: durch, einheit: "ALLE" });
  if (rolle === "betriebsrat") return Object.freeze({ rolle, person: durch, einheit: typeof einheit === "string" && einheit.trim() ? einheit : undefined });
  return Object.freeze({ rolle, person: durch, einheit: undefined });
}

/** Darf dieser Akteur den Vorgang überhaupt sehen? Die Vertretung nur vorgelegte Vorgänge ihres Geltungsbereichs. */
function sichtbar(/** @type {any} */ v, /** @type {any} */ akteur) {
  if (akteur.rolle === "leitung" || akteur.rolle === "planer") return true;
  if (!istVertretungsAkteur(akteur) || v.status === "entwurf") return false;
  return geltungsbereichPruefen(v, akteur).ok === true;
}

/** Die Sicht eines Vorgangs für die Antwort: der Vorgang selbst, die Fristlage (ohne Fiktion) und die Gültigkeit der Hash-Kette. */
export function vorgangSicht(/** @type {any} */ v, /** @type {string} */ heute) {
  const kette = pruefeWorkflowVerlauf(v);
  return { ...v, frist: fristStatusPruefen(v, { heute }), verlaufGueltig: kette.ok === true };
}

/** Die sichtbaren Vorgänge für die Liste (GET). @param {any[]} liste @param {any} akteur @param {string} heute */
export function vorgaengeSichtbar(liste, akteur, heute) {
  return liste.filter((v) => istObjekt(v) && sichtbar(v, akteur)).map((v) => vorgangSicht(v, heute));
}

/**
 * Eine Schreibaktion. Liefert die neue Liste (nie die alte verändert) oder eine Absage mit HTTP-Status.
 * @param {any[]} liste bisherige Vorgänge des Betriebs
 * @param {any} rumpf Rumpf der Anfrage
 * @param {{ akteur: any, jetzt: Date, id: string }} ctx
 */
export function mitbestimmungAktion(liste, rumpf, { akteur, jetzt, id }) {
  if (!istObjekt(rumpf)) return fehler(400, "ANGABEN", "Ungültig.");
  const am = jetzt.toISOString();
  if (rumpf.aktion === "anlegen") {
    if (liste.length >= VORGAENGE_MAX) return fehler(422, "LIMIT", `Höchstens ${VORGAENGE_MAX} Vorgänge je Betrieb.`);
    if (typeof rumpf.titel !== "string" || rumpf.titel.trim().length === 0 || rumpf.titel.length > TITEL_MAX) {
      return fehler(422, "ANGABEN", `Der Titel ist Pflicht (höchstens ${TITEL_MAX} Zeichen).`);
    }
    let groesse = Infinity;
    try { groesse = JSON.stringify(rumpf.snapshot ?? null).length; } catch { /* nicht serialisierbar */ }
    if (groesse > SNAPSHOT_MAX_ZEICHEN) return fehler(422, "SNAPSHOT_ZU_GROSS", `Der Schnappschuss darf höchstens ${SNAPSHOT_MAX_ZEICHEN} Zeichen umfassen.`);
    const r = vorgangErstellen({
      id, gegenstand: rumpf.gegenstand, titel: rumpf.titel, geltungsbereich: rumpf.geltungsbereich,
      snapshot: rumpf.snapshot, fristBis: rumpf.fristBis, am, akteur, begruendung: rumpf.begruendung,
    });
    if (r.ok === false || !("vorgang" in r)) return ausAbsage(r);
    return { ok: /** @type {const} */ (true), liste: [...liste, r.vorgang], vorgang: r.vorgang };
  }
  if (rumpf.aktion === "uebergang" || rumpf.aktion === "auflage") {
    if (typeof rumpf.id !== "string" || !rumpf.id) return fehler(422, "ANGABEN", "Die Vorgangskennung fehlt.");
    const i = liste.findIndex((v) => istObjekt(v) && v.id === rumpf.id);
    /* Die Vertretung kennt Entwürfe und fremde Geltungsbereiche nicht: gleiche Antwort wie bei einer unbekannten Kennung. */
    if (i < 0 || !sichtbar(liste[i], akteur)) return fehler(404, "VORGANG_UNBEKANNT", "Vorgang nicht gefunden.");
    const r = rumpf.aktion === "uebergang"
      ? workflowUebergang(liste[i], {
        zielStatus: rumpf.zielStatus, am, akteur, begruendung: rumpf.begruendung, auflagen: rumpf.auflagen,
        aktuellerSnapshotHash: rumpf.aktuellerSnapshotHash,
      })
      : auflageErfuellen(liste[i], {
        auflageId: rumpf.auflageId, nachweis: rumpf.nachweis, am, akteur, aktuellerSnapshotHash: rumpf.aktuellerSnapshotHash,
      });
    if (r.ok === false || !("vorgang" in r)) return ausAbsage(r);
    const neu = liste.slice();
    neu[i] = r.vorgang;
    return { ok: /** @type {const} */ (true), liste: neu, vorgang: r.vorgang };
  }
  return fehler(422, "AKTION", "Das ist hier nicht möglich.");
}
