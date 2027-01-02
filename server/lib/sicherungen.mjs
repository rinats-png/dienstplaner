/* ==========================================================================
   SICHERUNGEN — betriebsbezogen anlegen, ausgeben und wiederherstellen

   Bis Oktober 2026 arbeiteten Sicherung, Vollausgabe und Wiederherstellung
   auf dem ganzen Raum. In einem Raum mit mehreren Betrieben hieß das: Die
   Leitung eines Betriebs lud die Rohdaten aller Betriebe herunter, und eine
   Wiederherstellung setzte alle Betriebe auf einen alten Stand zurück —
   samt Reihenfolge, Rollen, Vertragsfeldern und Protokollen. Sie ging an
   jeder Prüfung des Schreibwegs vorbei (rechte.mjs) und konnte damit mehr
   als ein gewöhnliches Speichern. Anlegen und Auflisten durfte jede Rolle,
   ohne Bremse; zwanzig Sicherungen einer Pflegekraft verdrängten jeden
   Wiederherstellungspunkt des Tages.

   Hier steht die reine Logik — ohne Speicher, damit sie sich prüfen lässt.
   Die Endpunkte stehen in server/funktionen/daten.mjs.
   ========================================================================== */

import { BUCHUNGEN_FELD, ersterBuchungstag } from "./stundenkonto-buchungen.mjs";
import { beschaeftigungBeiWiederherstellung } from "./beschaeftigung.mjs";
import { gespeicherterBetrieb, rollenwechselErlaubt, VERTRAGSFELDER, BETREIBERSTAMM, darfPlanFreigeben, anonymWertGueltig } from "./rechte.mjs";
import { PERSONENFELDER, VOLL_PERSON, VOLL_BETRIEB, NUR_LEITUNG_FELDER, siehtLeitungsfelder } from "./sicht.mjs";
import { stempelBeiWiederherstellung } from "./stempelintegritaet.mjs";
import { abschlussBeiWiederherstellung } from "./monatsabschluss.mjs";
import { urlaubskontenAusGespeichert } from "./urlaubskonto.mjs";
import { raeumen, vorschau, berichtstext, aufbewahrungFehler, datenschutzModus } from "./aufbewahrung.mjs";
import { LOESCHREGELN, gesperrteArten, regelnFuer, mandantMitRegelfristen, aufbewahrungNachRaeumen } from "./loeschregeln.mjs";
import { regelregisterWirksam, wirksameRegeln } from "./regelregister.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { planFreigabeAktiv } from "./planfreigabe.mjs";
import { MODULEINSTELLUNGEN_FELDER } from "./branchenmodule.mjs";
import { KI_FELD, kiSteuerungSystemSperreStand } from "./ki-steuerung.mjs";
import { versionNachWiederherstellung, PRUEFUNG, NACHARBEIT_HINWEIS, ENTWURFSMODELL_AN, betriebMarkiert } from "./entwurfsmodell.mjs";
export { NACHARBEIT_HINWEIS };
import { moduldatenBeiWiederherstellung } from "./modulschreibwege.mjs";
import { RUECKGAENGIG_FELD } from "./planer-rueckgaengig.mjs";
import { lohnfreigabeAusGespeichert } from "./lohnfreigabe-person.mjs";
import { lohnartenEditorAn } from "./schalter.mjs";
import { FRUEHERE_NUMMERN, fruehereNummern, personalnummerNorm } from "./personalnummer.mjs";
/* W86 (Opus-Befund 2): Nachträge nach Art. 16 nur zu Datensätzen, die es nach dem Wiederherstellen gibt. */
import { berichtigungenBereinigen } from "./modul-berichtigung.mjs";
import { vollausgabeFreigabePruefen } from "./betriebs-richtlinien.mjs";
export { vollausgabeFreigabePruefen } from "./betriebs-richtlinien.mjs";
import { RESTORE_NEBENABLAGEN, SICHERUNGS_STAFFEL_VARIANTE_1 } from "./sicherungs-staffel.mjs";
import { skIstTechnischeSicherung } from "./sicherungsschluessel.mjs";
export { RESTORE_NEBENABLAGEN };

/* S-9 Block 6.4 — Alle 10 Pflichtkategorien des Wiederherstellungsschutzes. */
export const RESTORE_SCHUTZ_KATEGORIEN = Object.freeze([
  Object.freeze({ nr: 1, schluessel: "loeschungen", titel: "Dokumentierte Löschungen (Löschbuch & Löschläufe)", schicht: "loeschbuch" }),
  Object.freeze({ nr: 2, schluessel: "anonymisierungen", titel: "Anonymisierte Personen (inkl. Folgefelder)", schicht: "bestand+loeschbuch" }),
  Object.freeze({ nr: 3, schluessel: "geloeschteKonten", titel: "Gelöschte Konten", schicht: "loeschbuch" }),
  Object.freeze({ nr: 4, schluessel: "widerrufeneMitgliedschaften", titel: "Widerrufene Mitgliedschaften", schicht: "kontowiderrufbuch" }),
  Object.freeze({ nr: 5, schluessel: "gesperrteZugangscodes", titel: "Gesperrte Zugangscodes und Verwalterschlüssel", schicht: "widerrufbuch" }),
  Object.freeze({ nr: 6, schluessel: "widerrufeneZweifaktoren", titel: "Widerrufene 2FA-Faktoren und verbrauchte Codes", schicht: "kontowiderrufbuch" }),
  Object.freeze({ nr: 7, schluessel: "entzogeneBerechtigungen", titel: "Entzogene Berechtigungen, Rollen und Geheimnisse", schicht: "bestand+widerrufbuch" }),
  Object.freeze({ nr: 8, schluessel: "sperrenVertragsstaende", titel: "Sperren, Vertragsstände, Betreiberstamm und Regime-Marken", schicht: "bestand+widerrufbuch" }),
  Object.freeze({ nr: 9, schluessel: "aufbewahrungsregeln", titel: "Heutige Aufbewahrungs- und Löschregeln", schicht: "bestand+regelregister" }),
  Object.freeze({ nr: 10, schluessel: "op09Nebenablagen", titel: "OP-09-Nebenablagen (vertragliche und S-9-Ablagen)", schicht: "nebenablagen", praefixe: RESTORE_NEBENABLAGEN }),
]);

const RESTORE_STATUS_OK = new Set(["geprueft", "angewandt", "geschuetzt"]);
const RESTORE_TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;
const RESTORE_SPERR_STATUS = new Set(["aktiv", "aufgehoben", "abgelaufen"]);
const RESTORE_SPERR_UMFAENGE = new Set(["betrieb", "datenklasse", "person", "vorgang"]);

function restoreTagEcht(t) {
  if (typeof t !== "string" || !RESTORE_TAG_MUSTER.test(t)) return false;
  const ms = Date.parse(`${t}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === t;
}

function sperrenStandUngueltig(mandant) {
  if (!mandant || typeof mandant !== "object") return false;
  if (mandant.aufbewahrung !== undefined && mandant.aufbewahrung !== null
    && (typeof mandant.aufbewahrung !== "object" || Array.isArray(mandant.aufbewahrung))) return true;
  const quellen = [];
  if (Object.hasOwn(mandant, "loeschsperren") && mandant.loeschsperren !== undefined) quellen.push(mandant.loeschsperren);
  if (mandant.aufbewahrung && Object.hasOwn(mandant.aufbewahrung, "loeschsperren") && mandant.aufbewahrung.loeschsperren !== undefined) {
    quellen.push(mandant.aufbewahrung.loeschsperren);
  }
  const mandantId = mandant.id !== undefined ? String(mandant.id) : null;
  for (const liste of quellen) {
    if (!Array.isArray(liste)) return true;
    for (const e of liste) {
      if (!e || typeof e !== "object" || Array.isArray(e)) return true;
      if (mandantId && e.mandantId !== undefined && String(e.mandantId) !== mandantId) return true;
      if (!RESTORE_SPERR_STATUS.has(e.status) || !RESTORE_SPERR_UMFAENGE.has(e.umfang)) return true;
      if (!restoreTagEcht(e.gueltigAb)) return true;
      if (e.gueltigBis !== undefined && e.gueltigBis !== null && (!restoreTagEcht(e.gueltigBis) || e.gueltigBis < e.gueltigAb)) return true;
      if (e.status === "abgelaufen" && !e.gueltigBis) return true;
      if (e.status === "aufgehoben" && !restoreTagEcht(e.aufgehobenAm)) return true;
    }
  }
  return false;
}

/**
 * Liefert die vollständige 10-Kategorien-Prüfliste für §6.4-Wiederherstellungsschutz.
 * @param {{ schutzStatus?: Record<string, string>, ungeklaerteKategorien?: string[], datenrettungAktiv?: boolean }} [kontext]
 */
export function restoreSchutzCheckliste(kontext = {}) {
  const statusMap = kontext && kontext.schutzStatus && typeof kontext.schutzStatus === "object" && !Array.isArray(kontext.schutzStatus)
    ? kontext.schutzStatus
    : {};
  const ungeklaert = new Set(
    Array.isArray(kontext && kontext.ungeklaerteKategorien)
      ? kontext.ungeklaerteKategorien.map((k) => String(k))
      : [],
  );
  const kategorien = RESTORE_SCHUTZ_KATEGORIEN.map((k) => {
    if (ungeklaert.has(k.schluessel)) {
      return { ...k, failClosed: true, status: "ungeklaert" };
    }
    const rohStatus = Object.hasOwn(statusMap, k.schluessel) ? statusMap[k.schluessel] : "erforderlich";
    const status = typeof rohStatus === "string" && rohStatus ? rohStatus : "nicht_pruefbar";
    return {
      ...k,
      failClosed: true,
      status,
    };
  });
  const fehlendeKategorien = kategorien.filter((k) => !RESTORE_STATUS_OK.has(k.status)).map((k) => k.schluessel);
  return {
    fassung: 1,
    datenrettungAusnahme: kontext?.datenrettungAktiv === true,
    letzteBrauchbareSicherungSchuetzen: SICHERUNGS_STAFFEL_VARIANTE_1.letzteBrauchbareSicherungSchuetzen,
    alleGeprueft: fehlendeKategorien.length === 0,
    fehlendeKategorien,
    nebenablagenPraefixe: RESTORE_NEBENABLAGEN,
    kategorien,
  };
}

/* Wer Sicherungen seines Betriebs anlegen und sehen darf. Die Leitung
   verwaltet den Betrieb; `kunde` ist der eigene Probierraum mit allen
   Rechten, und die Datenschutzansicht bietet dort vor dem Löschlauf
   „Vorher sichern" an. Planung, Schichtverantwortung, Beschäftigte und
   Betriebsrat nicht. */
export const SICHERUNG_ROLLEN = ["leitung", "kunde"];

/* Wer zurückspielen darf: nur die Leitung. Es gibt dafür keine Oberfläche;
   die Wiederherstellung ist der schwerste Eingriff in einen Betrieb. */
export const WIEDERHERSTELLEN_ROLLEN = ["leitung"];

/* Zustellwege und Geheimnisse einer Person kommen nie aus einer Sicherung
   zurück: Ein rotiertes Kalender-Geheimnis oder eine erneuerte
   Push-Anmeldung darf nicht auf einen alten, womöglich bekannten Wert
   springen. */
const PERSON_GEHEIMNISSE = ["kalenderGeheim", "kalenderVerweis", "kalenderStand",
  "pushSchluessel", "zustellung"];

/** Zeitmarke einer Sicherung: Datum, Uhrzeit, vier Zufallsziffern.
    Die Ziffern halten zwei Sicherungen derselben Sekunde auseinander —
    allein aber nicht sicher (1:10 000, CI-Check #577): Angelegt wird deshalb
    nur über sicherungAnlegen (unten). `versuch` rückt die Ziffern weiter. */
export function markeNeu(jetzt = new Date(), zufall = Math.random, versuch = 0) {
  const zeit = jetzt.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const ziffern = (Math.floor(zufall() * 10000) + versuch) % 10000;
  return `${zeit}-${String(ziffern).padStart(4, "0")}`;
}
export const MARKE = /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}(-\d{4})?$/;

/* --------------------------------------------------------------------------
   W78 P6 (5): AUSNAHMEWEG DATENRETTUNG (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md:23 „außergewöhnliche Datenrettung über
   dokumentierten Weg“). Mit freigegebener Planwirkung spielt /api/wiederherstellen die Schichtmodelle nach Variante B
   zurück (geschützte Tage aus dem jetzigen Stand). Soll eine Sicherung ausnahmsweise GANZ zurück, gibt ein Verwalter mit
   eingerichtetem zweiten Faktor und frischem Code (POST /einrichten/datenrettung) genau EINE Wiederherstellung frei:
   Raum, Betrieb, Marke, Grund (Pflicht), höchstens eine Stunde, einmalig. Die Leitung löst sie mit `datenrettung: true`
   aus. Der festgeschriebene Wirkungsbeginn und sein Nachweis bleiben auch dann (bestand.mjs, wirkungsbeginnFestschreiben).
   Abgelaufen, verbraucht, unlesbar oder für etwas anderes: keine Freigabe (fail-closed). Eine zurückgespielte alte
   Freigabe ist längst abgelaufen.
   -------------------------------------------------------------------------- */
export const DATENRETTUNG_GUELTIG_MS = 60 * 60 * 1000;
export const DATENRETTUNG_GRUND = Object.freeze({ min: 20, max: 300 });
/** W96: was eine freigegebene Datenrettung zurückspielt — Freigabetext und Protokoll nennen es ausdrücklich. */
export const DATENRETTUNG_WIRKUNG = "Wirkung: Schichtmodelle und Ist-Zeiten wie in der Sicherung (Ist-Zeiten seit der Sicherung werden "
  + "zurückgedreht; gestempelte Tage folgen den heutigen Stempeln)";
const datenrettungSchluessel = (/** @type {string} */ raum) => `datenrettung:${raum}`;

/**
 * Eine Freigabe ablegen (ersetzt eine frühere desselben Raums).
 * @param {any} store @param {{ raum: string, betrieb: string, marke: string, grund: string, durch: string, jetzt?: Date }} a
 * @returns {Promise<{ bis: string }>}
 */
export async function datenrettungFreigeben(store, { raum, betrieb, marke, grund, durch, jetzt = new Date() }) {
  const bis = new Date(jetzt.getTime() + DATENRETTUNG_GUELTIG_MS).toISOString();
  await store.setJSON(datenrettungSchluessel(raum), { betrieb, marke, grund, durch, am: jetzt.toISOString(), bis });
  return { bis };
}

/**
 * Die gültige Freigabe für genau diesen Betrieb und diese Marke — oder null.
 * @param {any} store @param {string} raum @param {{ betrieb: string, marke: string, jetzt?: Date }} o
 * @returns {Promise<null | { betrieb: string, marke: string, grund: string, durch: string, am: string, bis: string }>}
 */
export async function datenrettungGueltig(store, raum, { betrieb, marke, jetzt = new Date() }) {
  let f;
  try { f = await store.get(datenrettungSchluessel(raum), { type: "json" }); } catch { return null; }
  if (!f || typeof f !== "object" || f.betrieb !== betrieb || f.marke !== marke || typeof f.bis !== "string"
    || typeof f.grund !== "string" || typeof f.durch !== "string") return null;
  const bis = Date.parse(f.bis);
  return Number.isFinite(bis) && jetzt.getTime() < bis ? f : null;
}

/** Die Freigabe verbrauchen (vor dem ersten Schreiben). @param {any} store @param {string} raum */
export async function datenrettungVerbrauchen(store, raum) { await store.delete(datenrettungSchluessel(raum)); }

/**
 * V17: Eine verbrauchte Freigabe zurücklegen, wenn nachweislich nichts zurückgespielt wurde — unverändert (gleicher
 * Ablauf) und nie über eine inzwischen erteilte neue.
 * @param {any} store @param {string} raum @param {object} freigabe wie von datenrettungGueltig gelesen
 */
export async function datenrettungZuruecklegen(store, raum, freigabe) {
  return store.setJSONWennNeu(datenrettungSchluessel(raum), freigabe);
}

/** Wie oft bei einer belegten Marke neu gebildet wird, bevor das Anlegen scheitert. */
export const MARKE_VERSUCHE = 50;

/**
 * Eine Sicherung unter `sicherung:<raum>:<marke>` anlegen — nie über eine
 * vorhandene. Bis November 2026 schrieben alle Stellen mit setJSON: Zwei
 * Sicherungen eines Raums in derselben Sekunde mit gleichen Zufallsziffern
 * überschrieben einander still (CI-Check #577). Jetzt atomar über
 * setJSONWennNeu (ablage.mjs: link() → EEXIST, auch zwischen Prozessen); ist
 * die Marke belegt, wird eine neue gebildet (gleiche Sekunde, Ziffern rücken
 * weiter), höchstens `versuche` Mal — danach Fehler statt Überschreiben.
 * Gibt die Marke zurück.
 * @param {{ setJSONWennNeu?: Function }} store
 * @param {string} raum
 * @param {any} daten
 * @param {{ metadata?: object, jetzt?: Date, zufall?: () => number, versuche?: number }} [o]
 * @returns {Promise<string>}
 */
export async function sicherungAnlegen(store, raum, daten,
  { metadata = {}, jetzt = new Date(), zufall = Math.random, versuche = MARKE_VERSUCHE } = {}) {
  if (!store || typeof store.setJSONWennNeu !== "function")
    throw new Error("Sicherung nicht angelegt: Ablage ohne atomares Anlegen.");
  for (let versuch = 0; versuch < versuche; versuch++) {
    const marke = markeNeu(jetzt, zufall, versuch);
    if (await store.setJSONWennNeu(`sicherung:${raum}:${marke}`, daten, { metadata })) return marke;
  }
  throw new Error(`Sicherung nicht angelegt: ${versuche} Marken dieser Sekunde sind belegt (nichts überschrieben).`);
}

/** Der Betrieb dieser Sitzung im gespeicherten Bestand — oder null. */
export function eigenerBetrieb(bestand, sitzung) {
  const ort = gespeicherterBetrieb(bestand, sitzung);
  if (!ort || !ort.betrieb || typeof ort.betrieb.id !== "string") return null;
  return ort;
}

/** Was in eine manuelle Sicherung kommt: nur der eigene Betrieb. */
export function betriebsSicherung(bestand, ort, { stand = null, durch = null, jetzt = new Date(), einsatzNachweise = [] } = {}) {
  /* session am Betrieb ist kein Bestandsfeld (Commit D1c) — auch nicht in einer neuen Sicherung. */
  const { session, ...mandant } = ort.betrieb; // eslint-disable-line no-unused-vars
  return {
    centric: "sicherung", fassung: 2, umfang: "betrieb",
    mandantId: ort.betrieb.id, erzeugt: jetzt.toISOString(), stand, durch,
    mandant,
    /* N08C: liegt neben dem Bestand (lib/einsatz-nachweis.mjs); ohne Einträge fehlt das Feld. */
    ...(einsatzNachweise.length ? { einsatzNachweise } : {}),
  };
}

/** Den Betrieb mit dieser Kennung aus einer Sicherung holen — aus einer
    betriebsbezogenen (fassung 2) oder einer raumweiten (automatische und
    ältere Sicherungen: ein ganzer Bestand). */
export function betriebAusSicherung(sicherung, mandantId) {
  if (!sicherung || typeof sicherung !== "object") return null;
  if (sicherung.umfang === "betrieb")
    return sicherung.mandantId === mandantId && sicherung.mandant
      && sicherung.mandant.id === mandantId ? sicherung.mandant : null;
  if (Array.isArray(sicherung.mandanten)) {
    const treffer = sicherung.mandanten.filter((m) => m && m.id === mandantId);
    return treffer.length === 1 ? treffer[0] : null;
  }
  return null;
}

/** S-3 (Betreiberentscheidung Datensicherung 2026-12-03): Sicherungen vor dem Datenschutzlauf sind eine eigene Kategorie
    mit höchstens VORLAUF_TAGE Tagen Aufbewahrung — keine andere Regel (20 neueste, Tages-/Wochenpunkte) verlängert sie.
    Erkannt an der Marke `vorlauf: "datenschutzlauf"` oder, für den Altbestand, am Text VORLAUF_DURCH; nur automatische. */
export const VORLAUF_DURCH = "automatisch vor dem Datenschutzlauf";
export const VORLAUF_TAGE = 7;
export const istVorlauf = (meta) => !!meta && meta.automatisch === "ja"
  && (meta.vorlauf === "datenschutzlauf" || meta.durch === VORLAUF_DURCH);

/** Zu welchem Kontingent gehört eine Sicherung? Automatische, je Betrieb
    manuelle und ältere raumweite werden getrennt ausgedünnt — eine Flut
    manueller Sicherungen verdrängt so keinen automatischen Schutzpunkt
    und keine Sicherung eines anderen Betriebs. */
export function kontingent(meta) {
  if (istVorlauf(meta)) return "vorlauf";
  if (meta && meta.automatisch === "ja") return "automatisch";
  if (meta && meta.mandantId) return `betrieb:${meta.mandantId}`;
  return "raum";
}

const sicherungExplizitUnbrauchbar = (meta) => !!meta && typeof meta === "object"
  && (meta.verwendbar === false || meta.beschaedigt === true || meta.pruefstatus === "defekt" || meta.integritaet === "fehler");
const sicherungNachweislichVerwendbar = (meta) => !!meta && typeof meta === "object"
  && (meta.verwendbar === true || meta.integritaet === "ok" || meta.pruefstatus === "verified" || meta.pruefstatus === "geprueft");
const markeZeitMs = (e) => {
  if (e && e.meta && typeof e.meta.zeit === "string") {
    const t = Date.parse(e.meta.zeit);
    if (Number.isFinite(t)) return t;
  }
  const m = /^(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})-(\d{2})/.exec(String((e && e.marke) || ""));
  return m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) : NaN;
};

/** Welche Sicherungen fallen weg? Je Kontingent die zwanzig neuesten,
    von älteren Tagen je die jüngste; bei `CENTRIC_RESTIC_STAFFEL=variante1`
    greift zusätzlich die 30-Tage-Grenze. Geschützt wird die neueste
    nachweislich brauchbare Sicherung (oder, falls keine verifiziert ist, die
    neueste nicht-defekte Sicherung mit Warnung). Eingabe: [{ key, marke, meta }].
    @param {Array<{ key: string, marke: string, meta?: any }>} eintraege
    @param {number} [behaltenNeueste]
    @param {{ jetzt?: Date | string, staffel?: string, onWarnung?: (info: { code: string, verifiziert: boolean }) => void }} [o]
    @returns {string[]} */
export function auszuduennen(eintraege, behaltenNeueste = 20, o = {}) {
  const staffelNorm = String((o && o.staffel !== undefined ? o.staffel : process.env.CENTRIC_RESTIC_STAFFEL) || "").trim().toLowerCase();
  const istVariante1 = staffelNorm === "variante1";
  const maxAlterTage = istVariante1 ? SICHERUNGS_STAFFEL_VARIANTE_1.inApp : null;
  const jetztMs = o && o.jetzt !== undefined
    ? (o.jetzt instanceof Date ? o.jetzt.getTime() : Date.parse(String(o.jetzt)))
    : Date.now();
  const nachKontingent = new Map();
  for (const e of eintraege) {
    const k = kontingent(e.meta);
    if (!nachKontingent.has(k)) nachKontingent.set(k, []);
    nachKontingent.get(k).push(e);
  }
  const weg = [];
  for (const liste of nachKontingent.values()) {
    const sortiert = [...liste].sort((a, b) => String(b.marke).localeCompare(String(a.marke)));
    /* Letzte nachweislich brauchbare Sicherung eines Kontingents bleibt immer erhalten (S-9 Block 6.1).
       Ist keine explizit geprüft, schützt die Logik die neueste nicht-defekte Sicherung. */
    const nichtDefekt = sortiert.filter((e) => !sicherungExplizitUnbrauchbar(e.meta));
    const ausdruecklich = nichtDefekt.find((e) => sicherungNachweislichVerwendbar(e.meta)) || null;
    const geschuetzt = ausdruecklich || nichtDefekt[0] || null;
    const geschuetztKey = geschuetzt ? geschuetzt.key : null;
    const effektivesMinimum = Math.max(1, Number.isFinite(behaltenNeueste) ? behaltenNeueste : 20);
    const tage = new Set();
    let warnungNoetig = false;
    sortiert.forEach((e, i) => {
      if (e.key === geschuetztKey) {
        if (istVariante1 && maxAlterTage !== null && Number.isFinite(jetztMs)) {
          const z = markeZeitMs(e);
          if (Number.isFinite(z) && (jetztMs - z) / 86400000 > maxAlterTage) warnungNoetig = true;
        }
        return;
      }
      if (istVariante1 && maxAlterTage !== null && Number.isFinite(jetztMs)) {
        const z = markeZeitMs(e);
        if (Number.isFinite(z) && (jetztMs - z) / 86400000 > maxAlterTage) {
          weg.push(e.key);
          return;
        }
      }
      if (i < effektivesMinimum) return;
      const tag = String(e.marke).slice(0, 10);
      if (tage.has(tag)) weg.push(e.key);
      else tage.add(tag);
    });
    if (geschuetzt && !ausdruecklich && istVariante1) warnungNoetig = true;
    if (typeof o?.onWarnung === "function" && (warnungNoetig || (!geschuetztKey && sortiert.length > 0))) {
      o.onWarnung({
        code: !geschuetztKey ? "keine_brauchbare_sicherung" : "letzte_sicherung_unverifiziert_oder_ueberaltert",
        verifiziert: Boolean(ausdruecklich),
      });
    }
  }
  return weg;
}

/** Ein Eintrag der Liste, wie ihn die Leitung sieht. Raumweite Sicherungen
    erscheinen, weil sich der eigene Betrieb aus ihnen zurückholen lässt —
    wer sie angelegt hat, nur bei automatischen (dann steht dort kein Name). */
export function listenEintrag(marke, meta, eigeneId) {
  const m = meta || {};
  if (m.mandantId && m.mandantId !== eigeneId) return null;
  const automatisch = m.automatisch === "ja";
  return { marke, zeit: m.zeit || null, automatisch,
    umfang: m.mandantId ? "betrieb" : "raum",
    durch: m.mandantId || automatisch ? (m.durch || null) : null };
}

/** W94 F13: Zahl der Ist-Schlüssel, in denen sich jetziger Stand und Sicherung unterscheiden (geändert, neu, gelöscht). */
function istUnterschiede(jetztE, sicherE) {
  const a = jetztE && typeof jetztE === "object" && !Array.isArray(jetztE) ? jetztE : {};
  const b = sicherE && typeof sicherE === "object" && !Array.isArray(sicherE) ? sicherE : {};
  let n = 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) n++;
  return n;
}
const hat = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const eigenSetzen = (o, k, v) => {
  if (k === "__proto__") Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
  else o[k] = v;
};

/** W94 F13: der zurückgespielte Betrieb mit der Erfassung des jetzigen Stands (fehlt sie dort, fehlt sie auch danach). */
function mitErfassung(m, alt) {
  if (hat(alt, "erfassung")) return { ...m, erfassung: alt.erfassung };
  const { erfassung: _weg, ...ohne } = m;
  return ohne;
}
const schluessel = (x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.keys(x) : []);
/** W96: Stempel, die nur die Sicherung hat, kommen zurück (WP-06) — dann mit ihrer Ist-Zeit aus der Sicherung (dort vom
    Server aus Original bzw. Korrektur abgeleitet), nie ohne sie. Gibt den Betrieb und die Zahl solcher Stempel zurück.
    W104: getrennt gezählt — mitIst (Ist-Zeit aus der Sicherung übernommen) und ohneIst (die Sicherung hat keine). */
function stempelNurSicherungMitIst(m, sicherE, jetztS) {
  const da = new Set(schluessel(jetztS));
  const nur = schluessel(m.einstempeln).filter((k) => !da.has(k));
  const quelle = sicherE && typeof sicherE === "object" && !Array.isArray(sicherE) ? sicherE : {};
  const mitIst = nur.filter((k) => hat(quelle, k));
  const ohneIst = nur.length - mitIst.length;
  if (!mitIst.length) return { mandant: m, anzahl: nur.length, mitIst: 0, ohneIst };
  const erfassung = { ...(m.erfassung && typeof m.erfassung === "object" ? m.erfassung : {}) };
  for (const k of mitIst) eigenSetzen(erfassung, k, quelle[k]);
  return { mandant: { ...m, erfassung }, anzahl: nur.length, mitIst: mitIst.length, ohneIst };
}

/**
 * Den eigenen Betrieb aus einer Sicherung zurückspielen.
 *
 * Gibt den neuen Bestand zurück oder { verweigert, status }. Ersetzt wird
 * genau der Betrieb der Sitzung, an seiner Stelle. Alle anderen Betriebe und
 * die oberste Ebene bleiben, wie sie sind. Aus dem jetzigen Stand bleiben:
 * Vertragsfelder, Protokoll und Planänderungen des Betriebs, anonymisierte
 * Personen, Zustellwege und Geheimnisse. Rollen werden geprüft wie beim
 * Speichern — eine Sicherung holt keine höhere Rolle zurück, als die Leitung
 * vergeben dürfte.
 *
 * Ebenso aus dem jetzigen Stand: alles, was die Leitung beim gewöhnlichen
 * Speichern nicht schreiben darf — die Rechnungsstammdaten des Betreibers
 * (BETREIBERSTAMM), Felder außerhalb ihrer Sicht im Betrieb (VOLL_BETRIEB)
 * und an bestehenden Personen (VOLL_PERSON, für die eigene Person
 * PERSONENFELDER), also etwa Bank-, Steuer- und Lohnangaben. Dieselbe Grenze
 * wie vollRueckfuellen in rechte.mjs. Bis hierher kamen diese Felder aus der
 * Sicherung zurück: Die Leitung konnte eine USt-ID des Betreibers oder eine
 * geänderte IBAN auf einen älteren Stand zurückdrehen. Personen, die es
 * heute nicht mehr gibt, kommen vollständig aus der Sicherung zurück — das
 * ist Wiederherstellen, kein Zurückdrehen.
 *
 * @param {any} jetzt
 * @param {any} sicherung
 * @param {any} sitzung
 * @param {{ marke?: string, sicherungsZeit?: (string|null), automatisch?: boolean, zeitquelle?: (string|null), heute?: Date, datenschutz?: string,
 *   befunde?: ({ sperrend: number, warnend: number }|null), istAusSicherung?: boolean, register?: any, anker?: any, pfeffer?: string,
 *   regeln?: Record<string, any>, registerWirksam?: boolean, loeschwirkungFreigegeben?: (boolean|undefined), schutzNachweis?: any }} [o]
 *   istAusSicherung: nur Datenrettung (W94 F13) — Ist-Zeiten aus der Sicherung statt aus dem jetzigen Stand
 *   befunde: Ergebnis der vorher (budgetiert, asynchron) gerechneten Fachprüfung (P18-6 b, M-13) — nur Entwurfsmodell
 *   datenschutz: Modus des Datenschutzlaufs („an" löscht nach Fristen, sonst nur melden)
 */
export function betriebWiederherstellen(jetzt, sicherung, sitzung,
  { marke, sicherungsZeit, automatisch = false, zeitquelle = null, heute = new Date(), datenschutz = datenschutzModus(), befunde = null,
    istAusSicherung = false, register = null, anker = null, pfeffer = undefined, regeln = LOESCHREGELN,
    registerWirksam = undefined, loeschwirkungFreigegeben = undefined, schutzNachweis = undefined } = {}) {
  /* Fail-closed auf fehlendem, beschädigtem, fremdem oder nicht prüfbarem Zustand (S-9 Block 6.4). */
  if (!jetzt || typeof jetzt !== "object" || Array.isArray(jetzt) || !Array.isArray(jetzt.mandanten))
    return { verweigert: "Aktueller Bestand fehlt oder ist beschädigt.", status: 409 };
  if (!sicherung || typeof sicherung !== "object" || Array.isArray(sicherung))
    return { verweigert: "Diese Sicherung fehlt oder ist beschädigt.", status: 404 };
  const ort = eigenerBetrieb(jetzt, sitzung);
  if (!ort) return { verweigert: "Zu dieser Sitzung gehört kein gespeicherter Betrieb.", status: 409 };
  const alt = ort.betrieb;
  if (sicherung.umfang === "betrieb" && (typeof sicherung.mandantId !== "string" || sicherung.mandantId !== alt.id))
    return { verweigert: "Diese Sicherung enthält den eigenen Betrieb nicht (fremder Stand).", status: 404 };
  const aus = betriebAusSicherung(sicherung, alt.id);
  if (!aus) return { verweigert: "Diese Sicherung enthält den eigenen Betrieb nicht.", status: 404 };
  if (aus.personen !== undefined && !Array.isArray(aus.personen))
    return { verweigert: "Die Sicherung enthält eine beschädigte Personenliste.", status: 422 };
  if (schutzNachweis !== undefined) {
    if (!schutzNachweis || typeof schutzNachweis !== "object" || Array.isArray(schutzNachweis))
      return { verweigert: "Schutznachweis für die Wiederherstellung ist ungültig.", status: 503 };
    if (Array.isArray(schutzNachweis.ungeklaerteKategorien) && schutzNachweis.ungeklaerteKategorien.length > 0) {
      const offen = schutzNachweis.ungeklaerteKategorien.map((k) => String(k));
      return {
        verweigert: `Ungeklärter neuerer Stand bei Wiederherstellungskategorien (${offen.join(", ")}) — Verarbeitung zurückgehalten (fail-closed).`,
        status: 503,
        code: "RESTORE_SCHUTZ_UNPRUEFBAR",
        kategorie: offen[0],
        zurueckgehalteneKategorien: offen,
      };
    }
    if (schutzNachweis.kategorienStatus !== undefined) {
      if (!schutzNachweis.kategorienStatus || typeof schutzNachweis.kategorienStatus !== "object" || Array.isArray(schutzNachweis.kategorienStatus)) {
        return { verweigert: "Kategorienstatus im Schutznachweis ist ungültig.", status: 503, code: "RESTORE_SCHUTZ_UNPRUEFBAR" };
      }
      for (const k of RESTORE_SCHUTZ_KATEGORIEN) {
        if (Object.hasOwn(schutzNachweis.kategorienStatus, k.schluessel)
          && !RESTORE_STATUS_OK.has(schutzNachweis.kategorienStatus[k.schluessel])) {
          return {
            verweigert: `Kategorie ${k.schluessel} hat einen ungeklärten oder fehlgeschlagenen Stand — Wiederherstellung verweigert (fail-closed).`,
            status: 503,
            code: "RESTORE_SCHUTZ_UNPRUEFBAR",
            kategorie: k.schluessel,
          };
        }
      }
    }
    const pflichtPruefungen = [
      ["loeschbuchPruefbar", "loeschungen", "Löschbuch ist nicht prüfbar"],
      ["anonymisierungenPruefbar", "anonymisierungen", "Anonymisierungsstand ist nicht prüfbar"],
      ["geloeschteKontenPruefbar", "geloeschteKonten", "Löschstatus gelöschter Konten ist nicht prüfbar"],
      ["mitgliedschaftenPruefbar", "widerrufeneMitgliedschaften", "Konto-Widerrufbuch (Mitgliedschaften) ist nicht prüfbar"],
      ["widerrufbuchPruefbar", "gesperrteZugangscodes", "Widerrufbuch (Zugangscodes) ist nicht prüfbar"],
      ["gesperrteZugangscodesPruefbar", "gesperrteZugangscodes", "Gesperrte Zugangscodes sind nicht prüfbar"],
      ["kontobuchPruefbar", "widerrufeneMitgliedschaften", "Konto-Widerrufbuch ist nicht prüfbar"],
      ["zweifaktorPruefbar", "widerrufeneZweifaktoren", "2FA-Widerrufstand ist nicht prüfbar"],
      ["entzogeneBerechtigungenPruefbar", "entzogeneBerechtigungen", "Entzogene Berechtigungen sind nicht prüfbar"],
      ["sperrenVertragsstaendePruefbar", "sperrenVertragsstaende", "Sperr- und Vertragsstände sind nicht prüfbar"],
      ["aufbewahrungsregelnPruefbar", "aufbewahrungsregeln", "Aufbewahrungs- und Löschregeln sind nicht prüfbar"],
      ["nebenablagenGeschuetzt", "op09Nebenablagen", "Schutz der OP-09-Nebenablagen ist nicht nachgewiesen"],
      ["zustellstandGeklaert", "op09Nebenablagen", "Neuerer Zustellstand ist ungeklärt"],
    ];
    for (const [feld, kategorie, grund] of pflichtPruefungen) {
      if (Object.hasOwn(schutzNachweis, feld) && schutzNachweis[feld] !== true) {
        return { verweigert: `${grund} — Wiederherstellung verweigert (fail-closed).`, status: 503, code: "RESTORE_SCHUTZ_UNPRUEFBAR", kategorie };
      }
    }
  }

  /* Was ein Löschlauf entfernt oder anonymisiert hat, kommt nicht zurück.
     Bis November 2026 wurde dafür jede Sicherung abgelehnt, die vor oder am
     Tag des letzten Löschlaufs entstand. Seit der Löschlauf täglich auf dem
     Server läuft (datenschutzlauf.mjs), wäre das fast jede Sicherung — ein
     älterer Betrieb hätte praktisch nie mehr zurückspielen können (WP-26, H3).
     Jetzt wird der zurückgespielte Betrieb vor dem Schreiben noch einmal durch
     den Löschlauf geschickt (raeumen, mit den heutigen Fristen): Was nach den
     Fristen fort sein muss, ist es auch danach; anonymisierte Personen bleiben
     anonymisiert (unten). Die Sicherungszeit spielt dafür keine Rolle mehr —
     wohl aber für die Löschvermerke des Ausnahmewegs (unten, dritter Review F1):
     Sie wirken nur auf Sicherungen, die vor dem Vermerk entstanden. Quelle: die
     Metadaten-Zeit der Ablage, sonst `erzeugt` der Betriebssicherung, sonst
     unbekannt (dann wirkt jeder Vermerk). */
  /* Vierter Review N-1 / fünfter Review B-1: Eine automatische Sicherung („vor Verlust") entsteht im selben
     Speichervorgang wie ein Vermerk. Seit dem fünften Review trägt jede NEUE automatische Sicherung als Zeit
     die Lesezeit des gesicherten Stands (vor dem Zusammenführen) und die Markierung `zeitquelle: "lesezeit"`;
     dann gilt diese Zeit wie bei einer manuellen Sicherung (ein Vermerk derselben Anfrage ist jünger und wirkt,
     eine spätere Berichtigung oder Neuplanung bleibt erhalten). Nur eine automatische Sicherung OHNE diese
     Markierung (Altbestand, Zeit nicht verlässlich) gilt als „Zeit unbekannt": dort wirkt jeder Vermerk. */
  const zeitDerSicherung = (automatisch && zeitquelle !== "lesezeit") ? null
    : typeof sicherungsZeit === "string" && sicherungsZeit ? sicherungsZeit
    : (sicherung && typeof sicherung.erzeugt === "string" && sicherung.erzeugt ? sicherung.erzeugt : null);

  const jetztPersonen = new Map((alt.personen || []).filter(Boolean).map((p) => [String(p.id), p]));
  const personen = (Array.isArray(aus.personen) ? aus.personen : []).map((p) => {
    if (!p || typeof p !== "object") return p;
    const heute2 = jetztPersonen.get(String(p.id));
    if (heute2 && heute2.anonym) return heute2;                 // anonymisiert bleibt anonymisiert
    const rein = { ...p };
    for (const f of PERSON_GEHEIMNISSE) {
      if (hat(heute2, f)) rein[f] = heute2[f];
      else delete rein[f];
    }
    if (heute2) {
      /* Was die zurückspielende Leitung selbst liest und schreibt, geht auf den Stand der Sicherung zurück — auch die
         Urlaubsangaben nur für die Leitung (sie stehen bewusst in keinem der beiden Kataloge). */
      const sichtbar = [...(String(p.id) === String(sitzung.person) ? PERSONENFELDER : VOLL_PERSON),
        ...(siehtLeitungsfelder(sitzung.rolle) ? NUR_LEITUNG_FELDER : [])];
      for (const f of new Set([...Object.keys(rein), ...Object.keys(heute2)])) {
        if (sichtbar.includes(f)) continue;
        if (hat(heute2, f)) eigenSetzen(rein, f, heute2[f]);
        else delete rein[f];
      }
      /* W248c: Seit der Sicherung benutzte Nummern gehen nicht verloren (fail-closed, W204) — Vereinigung aus der Liste der
         Sicherung, der jetzigen Liste und der jetzigen Nummer, falls sie von der zurückgespielten abweicht. Nie gekürzt
         (über FRUEHERE_MAX ist ohnehin jede weitere Änderung gesperrt). Anonymisierte kommen oben schon unverändert zurück. */
      const liste = new Set([...fruehereNummern(p), ...fruehereNummern(heute2)]);
      const nJetzt = personalnummerNorm(heute2.personalnummer);
      if (nJetzt && nJetzt !== personalnummerNorm(rein.personalnummer)) liste.add(nJetzt);
      if (liste.size) rein[FRUEHERE_NUMMERN] = [...liste];
      else delete rein[FRUEHERE_NUMMERN];
      /* Buchungen im Stundenkonto (Nr. 97): wie Dienstbuch und Übergaben nur angehängt — eine Sicherung nimmt keine weg
         (sonst wäre Ausgezahltes erneut auszahlbar). Jetziger Stand, dazu nach Kennung, was nur die Sicherung hat. */
      const gebucht = Array.isArray(heute2[BUCHUNGEN_FELD]) ? heute2[BUCHUNGEN_FELD] : [];
      const bekannt = new Set(gebucht.map((b) => b && b.id));
      const alle = [...gebucht, ...(Array.isArray(p[BUCHUNGEN_FELD]) ? p[BUCHUNGEN_FELD] : []).filter((b) => b && !bekannt.has(b.id))];
      if (alle.length) rein[BUCHUNGEN_FELD] = alle;
      else delete rein[BUCHUNGEN_FELD];
    }
    /* Wertform von `anonym` (rechte.mjs anonymWertFehler): Aus der Sicherung kommt nur wahr, falsch oder fehlend; sonst gilt
       der jetzige Stand der Person, ohne ihn fehlt das Feld. Abgewiesen wird die Rücksicherung deswegen nicht. */
    if (!anonymWertGueltig(rein.anonym)) {
      if (hat(heute2, "anonym")) rein.anonym = heute2.anonym;
      else delete rein.anonym;
    }
    /* W248c Nacharbeit: Eine in der Sicherung anonyme Person ohne Nummer bringt nie frühere Nummern mit — auch wenn es sie nur
       dort gibt. Nur genau `anonym === true` UND ohne Nummer (wie vomServerAnonymisiert): Bei jedem anderen Wert und mit Nummer
       bleibt die Liste stehen (W204). */
    if (p.anonym === true && !personalnummerNorm(p.personalnummer)) delete rein[FRUEHERE_NUMMERN];
    return rein;
  });

  /* Interne Vorgaben (WP-I4, Review #561 Befund 2): gelten weiter, wie sie heute sind (unten). Weicht die Sicherung ab, steht das im Protokoll. */
  const vorgabenAbweichend = JSON.stringify(aus.vorgaben) !== JSON.stringify(alt.vorgaben);
  const basisId = `w-${marke || "?"}`;
  const vorhandeneIds = new Set((Array.isArray(alt.protokoll) ? alt.protokoll : []).map((e) => (e && typeof e === "object" ? String(e.id ?? "") : "")));
  let eintragId = basisId;
  for (let nr = 2; vorhandeneIds.has(eintragId); nr++) eintragId = `${basisId}-${nr}`;
  const eintrag = { id: eintragId, zeit: heute.toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
    text: `Betrieb aus der Sicherung ${marke || "?"} wiederhergestellt${vorgabenAbweichend ? " · interne Vorgaben aus dem aktuellen Stand behalten (nicht aus der Sicherung)" : ""}` };
  const zurueck = { ...aus, id: alt.id, personen,
    protokoll: [eintrag, ...(Array.isArray(alt.protokoll) ? alt.protokoll : [])],
    aenderungen: alt.aenderungen };
  if (!hat(alt, "aenderungen")) delete zurueck.aenderungen;
  const behalten = ["id", "personen", "protokoll", "aenderungen"];
  for (const feld of new Set([...Object.keys(zurueck), ...Object.keys(alt)])) {
    if (behalten.includes(feld) || VOLL_BETRIEB.includes(feld)) continue;
    if (hat(alt, feld)) eigenSetzen(zurueck, feld, alt[feld]);
    else delete zurueck[feld];
  }
  for (const feld of [...VERTRAGSFELDER, ...BETREIBERSTAMM]) {
    if (hat(alt, feld)) zurueck[feld] = alt[feld];
    else delete zurueck[feld];
  }
  /* Buchungen im Stundenkonto (Nr. 97): Läge der Kontobeginn der Sicherung hinter einer Buchung, gilt der jetzige weiter. */
  {
    const gebucht = ersterBuchungstag(zurueck), kb = zurueck.einstellungen && zurueck.einstellungen.kontobeginn;
    if (gebucht && typeof kb === "string" && kb > gebucht) {
      const z = { ...zurueck.einstellungen }, a = alt.einstellungen || {};
      for (const f of ["kontobeginn", "kontobeginnGeaendertAm", "kontobeginnGeaendertVon"]) {
        if (hat(a, f)) z[f] = a[f]; else delete z[f];
      }
      zurueck.einstellungen = z;
    }
  }
  /* Rückgängig-Daten der Planvorschlag- und Verbessern-Übernahme (planerRueckgaengig, WP-I7/WP-I9; Betreiberentscheidung 2026-11-28 a):
     Sie gehören zu genau dem Plan, auf dem die Übernahme lief. Nach dem Rückspielen ist das nicht mehr dieser Plan — weder der
     heutige Datensatz (er stammt aus der Zeit VOR dem Rückspiel) noch einer aus der Sicherung darf greifen. Sie entfallen. */
  delete zurueck[RUECKGAENGIG_FELD];
  /* Übergaben (E-11, Betreiberentscheidung 2026-12-03): abgeschlossen sind sie unveränderlich — eine Sicherung ändert keine,
     holt keine im Löschlauf entfernte zurück und nimmt keine seither abgeschlossene oder ergänzte weg. Sie bleiben, wie sie heute sind. */
  if (hat(alt, "uebergaben")) zurueck.uebergaben = alt.uebergaben; else delete zurueck.uebergaben;
  /* Dienstbuch (M-8b, Koordinator 2026-12-03): append-only wie die Übergaben — eine Sicherung entfernt keinen neueren
     Eintrag und keine Berichtigung, ändert keinen und holt keinen im Löschlauf entfernten zurück (Datenschutz). */
  if (hat(alt, "dienstbuch")) zurueck.dienstbuch = alt.dienstbuch; else delete zurueck.dienstbuch;
  /* Vertragsereignis-Mitteilungen (OP09 W4-2): nur vom Server erzeugt, überleben Wiederherstellungen.
     Vereinigung nach Kennung; der aktuelle Stand (alt.nachrichten) gewinnt bei gleicher Kennung, ohne Duplikate. */
  {
    const istVertragsNachricht = (n) => !!n && typeof n === "object"
      && n.art === "vertragsereignis" && typeof n.id === "string" && n.id.startsWith("n-vertrag-");
    const aktuelleVertrag = new Map();
    for (const n of Array.isArray(alt.nachrichten) ? alt.nachrichten : []) {
      if (istVertragsNachricht(n) && !aktuelleVertrag.has(n.id)) aktuelleVertrag.set(n.id, n);
    }
    if (aktuelleVertrag.size) {
      const weg = Symbol("weg");
      const gesehen = new Set();
      const basis = Array.isArray(zurueck.nachrichten) ? zurueck.nachrichten : [];
      const gemerged = basis.map((n) => {
        if (istVertragsNachricht(n) || (n && typeof n === "object" && typeof n.id === "string" && aktuelleVertrag.has(n.id))) {
          if (gesehen.has(n.id)) return weg;
          gesehen.add(n.id);
          return aktuelleVertrag.has(n.id) ? aktuelleVertrag.get(n.id) : n;
        }
        return n;
      }).filter((n) => n !== weg);
      const fehlend = [];
      for (const [id, n] of aktuelleVertrag) {
        if (!gesehen.has(id)) fehlend.push(n);
      }
      zurueck.nachrichten = fehlend.length ? [...fehlend, ...gemerged] : gemerged;
    }
  }
  /* Zuschlagsbasis (W9-Lohn 4, W10 M-14): entsteht nur über POST /api/zuschlagsbasis (mit Verlauf) — eine Sicherung dreht sie
     nicht zurück; sie bleibt, wie sie heute ist. */
  if (hat(alt, "zuschlagsbasis")) zurueck.zuschlagsbasis = alt.zuschlagsbasis; else delete zurueck.zuschlagsbasis;
  /* Zuschlagsregeln (W71 S6): Der Verlauf bleibt der heutige — eine Sicherung löscht keine Änderung aus ihm. Mit
     CENTRIC_LOHNARTEN_EDITOR entstehen auch die Regeln nur über POST /api/zuschlagsregeln (mit Verlauf); dann dreht die
     Sicherung sie nicht zurück. */
  if (hat(alt, "zuschlaegeVerlauf")) zurueck.zuschlaegeVerlauf = alt.zuschlaegeVerlauf; else delete zurueck.zuschlaegeVerlauf;
  if (lohnartenEditorAn()) { if (hat(alt, "zuschlaege")) zurueck.zuschlaege = alt.zuschlaege; else delete zurueck.zuschlaege; }

  /* Planfreigabe (WP-23): Die Pflicht samt Wann/Wer gilt weiter, wie sie heute ist — eine alte
     Sicherung (vor WP-23 oder vor der Aktivierung) schaltet den Entwurfsschutz nicht still ab.
     Wirkte der Filter bisher nur über Freigaben und hat die Sicherung keine, bleiben die
     jetzigen Freigaben (Vereinigung): sonst sähen Beschäftigte danach wieder Entwürfe. */
  const altE = alt.einstellungen && typeof alt.einstellungen === "object" ? alt.einstellungen : {};
  if (hat(altE, "planFreigabePflicht")) {
    const z = { ...(zurueck.einstellungen && typeof zurueck.einstellungen === "object" ? zurueck.einstellungen : {}) };
    for (const f of ["planFreigabePflicht", "planFreigabePflichtGeaendertAm", "planFreigabePflichtGeaendertVon"]) {
      if (hat(altE, f)) z[f] = altE[f]; else delete z[f];
    }
    zurueck.einstellungen = z;
  }
  /* Branchenmodule (WP-19.0): Schalter samt Mitbestimmungsbestätigung, betriebliche Regelwerte, das
     Modulprotokoll und die Löschvermerke gelten weiter, wie sie heute sind. Eine alte Sicherung schaltet
     kein Modul ohne Bestätigung ein, hebt keinen Regelwert an und kürzt das Protokoll nicht. */
  {
    const z = { ...(zurueck.einstellungen && typeof zurueck.einstellungen === "object" ? zurueck.einstellungen : {}) };
    /* Intelligence-Steuerung (WP-I16): Schalter, Pause und Protokoll gelten weiter, wie sie heute sind —
       eine alte Sicherung hebt keine Pause des Betriebsrats auf und schaltet nichts ein.
       Entwurfsmodell (P18, Review M-1): die Marke `entwurfsmodell` setzt nur der Migrationsweg — aus einer Sicherung
       wird sie weder gesetzt noch gelöscht (rechte.mjs entwurfsmodellAusGespeichert). */
    for (const f of [...MODULEINSTELLUNGEN_FELDER, KI_FELD, "s34a", "entwurfsmodell", "mitbestimmungsnachweis"]) {
      if (hat(altE, f)) z[f] = altE[f]; else delete z[f];
    }
    /* E7.3: Freischaltung der Einsatzauswertung gilt weiter wie heute — keine alte Sicherung setzt oder löscht sie. */
    if (hat(altE, "einsatzAuswertung")) z.einsatzAuswertung = altE.einsatzAuswertung; else delete z.einsatzAuswertung;
    /* Review #716 C-2: Sind die heutigen Einstellungen selbst unlesbar (kein Objekt; vorhanden, aber Text, Liste, Zahl, Wahrheitswert), ist der
       frühere Zustand der Steuerung — auch eine Pause des Betriebsrats — nicht bekannt. Dann wird die Steuerung nicht still gelöscht, sondern
       die Sperre durch das System gesetzt (fail closed, mit Vermerk, keine Pause vorgetäuscht, nichts aus der Sicherung eingeschaltet).
       Ein fehlendes Feld `einstellungen` ist „nicht vorhanden“, nicht unlesbar. */
    if (alt.einstellungen !== undefined && alt.einstellungen !== null && (typeof alt.einstellungen !== "object" || Array.isArray(alt.einstellungen)))
      z[KI_FELD] = kiSteuerungSystemSperreStand(alt.einstellungen, heute.toISOString());
    if ((zurueck.einstellungen && typeof zurueck.einstellungen === "object") || Object.keys(z).length) zurueck.einstellungen = z;
  }
  /* Interne Vorgaben (WP-I4): wie die Branchenmodule — sie gelten weiter, wie sie heute sind, samt Modulprotokoll (oben). Aus der Sicherung
     käme sonst eine Vorgabe an der Löschsperre, am Server-Test und an der Stufengrenze von vorgabenZusammen vorbei. */
  if (hat(alt, "vorgaben")) zurueck.vorgaben = alt.vorgaben; else delete zurueck.vorgaben;
  /* Moduldaten (zweiter Opus-Review M3, Betreiber-Ergänzung A4):
     - Die Daten eines Moduls, das heute nur lesbar ist (G3), kommen aus dem jetzigen Stand —
       sonst wäre Wiederherstellen ein Umweg am Nur-Lesen vorbei (ohne Ausnahmeweg, ohne Protokoll).
     - Was über den Ausnahmeweg gelöscht oder berichtigt wurde (Art. 16/17), kommt nicht zurück:
       Die Löschvermerke (einstellungen.moduldatenLoeschvermerke, gehasht) wirken auf die Sicherung,
       auch wenn das Modul inzwischen wieder eingeschaltet ist.
     - Eine Ausnahmeangabe (moduldatenAusnahme) ist nie Teil eines Betriebs (H1). */
  const md = moduldatenBeiWiederherstellung(alt, zurueck, undefined, { sicherungsZeit: zeitDerSicherung });
  /* Dritter Review F4: Geschlüsselte Löschvermerke ohne Serverschlüssel (CENTRIC_PFEFFER fehlt) sind nicht
     prüfbar — dann kein Wiederherstellen, statt Gelöschtes womöglich zurückzubringen (fail-closed). */
  if (md.unpruefbar) return { verweigert: "Löschvermerke des Datenschutz-Ausnahmewegs sind ohne den Serverschlüssel "
    + "(CENTRIC_PFEFFER) nicht prüfbar — er fehlt oder wurde gegenüber dem Schlüssel geändert, mit dem die Vermerke "
    + "entstanden. Wiederherstellen erst, wenn der Server wieder mit demselben Schlüssel läuft.", status: 503 };
  /* RB-1: Freigaben und Planstände kommen nur für eine Rolle mit plan.publish aus der Sicherung (heute nur
     die Leitung, WIEDERHERSTELLEN_ROLLEN; nie die Altrolle kunde, RB-3) — sonst gilt der jetzige Stand. */
  if (!darfPlanFreigeben(sitzung && sitzung.rolle)) {
    for (const f of ["freigaben", "planstaende"]) {
      if (hat(alt, f)) zurueck[f] = alt[f]; else delete zurueck[f];
    }
  }
  if (planFreigabeAktiv(alt) && !planFreigabeAktiv(zurueck)) {
    zurueck.freigaben = { ...(zurueck.freigaben && typeof zurueck.freigaben === "object" ? zurueck.freigaben : {}),
      ...(alt.freigaben && typeof alt.freigaben === "object" ? alt.freigaben : {}) };
  }

  /* Wann/Wer der Ortsangaben (WP-20, N8): Die Liste der Einsatzorte und die Ortsmodi der Dienstarten kommen aus
     der Sicherung — mit deren Vermerk. Fehlt er (Sicherung vor dem Vermerk) und der Stand ändert sich dadurch,
     ist die Wiederherstellung selbst die Änderung: jetzt, durch die zurückspielende Person. Bleibt der Stand
     gleich, gilt der gespeicherte Vermerk weiter. */
  {
    const jetztIso = heute.toISOString();
    const wer = sitzung && sitzung.person !== undefined ? sitzung.person : null;
    const gleichJ = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    delete zurueck.einsatzorteGeaendertAm; delete zurueck.einsatzorteGeaendertVon;
    if ("einsatzorteGeaendertAm" in aus) {
      zurueck.einsatzorteGeaendertAm = aus.einsatzorteGeaendertAm;
      if ("einsatzorteGeaendertVon" in aus) zurueck.einsatzorteGeaendertVon = aus.einsatzorteGeaendertVon;
    } else if (!gleichJ(aus.einsatzorte, alt.einsatzorte)) {
      zurueck.einsatzorteGeaendertAm = jetztIso; zurueck.einsatzorteGeaendertVon = wer;
    } else {
      if ("einsatzorteGeaendertAm" in alt) zurueck.einsatzorteGeaendertAm = alt.einsatzorteGeaendertAm;
      if ("einsatzorteGeaendertVon" in alt) zurueck.einsatzorteGeaendertVon = alt.einsatzorteGeaendertVon;
    }
    const altD = new Map((Array.isArray(alt.dienstarten) ? alt.dienstarten : []).filter((d) => d && typeof d === "object").map((d) => [String(d.id), d]));
    if (Array.isArray(zurueck.dienstarten)) {
      zurueck.dienstarten = zurueck.dienstarten.map((d) => {
        if (!d || typeof d !== "object" || "ortGeaendertAm" in d) return d;
        const v = altD.get(String(d.id));
        const geaendert = v ? !Object.is(v.ortModus, d.ortModus) || !Object.is(v.einsatzortId, d.einsatzortId)
          : d.ortModus !== undefined || d.einsatzortId !== undefined;
        return geaendert ? { ...d, ortGeaendertAm: jetztIso, ortGeaendertVon: wer } : d;
      });
    }
    if (zurueck.einsatzortAm && typeof zurueck.einsatzortAm === "object" && !Array.isArray(zurueck.einsatzortAm)) {
      const altEa = alt.einsatzortAm && typeof alt.einsatzortAm === "object" && !Array.isArray(alt.einsatzortAm)
        ? alt.einsatzortAm : {};
      zurueck.einsatzortAm = Object.fromEntries(Object.entries(zurueck.einsatzortAm).map(([k, e]) => {
        if (!e || typeof e !== "object" || Array.isArray(e) || "geaendertAm" in e) return [k, e];
        const v = Object.prototype.hasOwnProperty.call(altEa, k) && altEa[k] && typeof altEa[k] === "object" ? altEa[k] : null;
        const geaendert = !v
          || !Object.is(v.ortModus, e.ortModus)
          || !Object.is(v.einsatzortId, e.einsatzortId)
          || !Object.is(v.dienstId, e.dienstId);
        return [k, geaendert ? { ...e, geaendertAm: jetztIso, geaendertVon: wer } : e];
      }));
    }
  }

  /* Stempel sind Belege (WP-06, lib/stempelintegritaet.mjs): Eine Wiederherstellung nimmt keinen
     Stempel zurück und setzt keinen auf einen älteren Stand. Was heute gespeichert ist, bleibt —
     mit Korrekturen und abgeleiteter Ist-Zeit; dazu kommen Stempel, die nur die Sicherung hat.
     Das kommt VOR den Fristen: Was die Aufbewahrungsfrist überschritten hat, löscht der
     Datenschutzlauf (Modus „an") — auch aus dem, was die Sicherung zurückbringt
     (Art. 5 Abs. 1 lit. e DSGVO). Umgekehrt käme Gelöschtes zurück. */
  /* Lohnfreigabe (W52): Einzelrechte, ihr Verlauf und die Einführung des Standards gelten weiter, wie sie heute sind — eine
     alte Sicherung gibt kein Recht zurück und nimmt keine Einführung zurück (lohnfreigabe-person.mjs). */
  const st0 = stempelBeiWiederherstellung(alt, beschaeftigungBeiWiederherstellung(alt, lohnfreigabeAusGespeichert(alt, zurueck, { neueBehalten: true })));
  /* Monatsabschluss (WP-16): Der Abschlussstand bleibt der heutige, und in heute abgeschlossenen Monaten
     bleiben Stempel und Ist-Zeiten, wie sie heute sind — eine Sicherung öffnet keinen Monat und dreht
     kein abgeschlossenes Ist zurück. Vor den Fristen (gleicher Grund wie oben). */
  /* Urlaubskonten (Ereignisse, nur angehängt) und Urlaubsfristen bleiben wie heute: eine Sicherung löscht keinen Hinweis,
     keine Kenntnisnahme und keine Korrektur still. */
  const st1 = { ...st0, mandant: urlaubskontenAusGespeichert(alt, abschlussBeiWiederherstellung(alt, st0.mandant).mandant, { neueBehalten: true }) };
  /* W94 F13: Ist-Zeiten (Erfassung samt Selbstauskünften und ihren Entscheidungen) sind Belege wie Stempel — sie ändern sich
     nur über Zeitbestätigung, Korrekturantrag und deren Freigabe durch eine zweite Person (bzw. das Speichern fremder Zeiten).
     Eine normale Rücksicherung drehte sonst die Entscheidung einer zweiten Person still zurück, über die eigene Zeit wie über
     die anderer (zwei Leitungen gegenseitig). Daher: die Erfassung ganz aus dem jetzigen Stand — geändert, neu und gelöscht
     bleibt, wie es ist; das Zusammensetzen kann so nicht scheitern. Ausnahmeweg: die Datenrettung mit Freigabe eines
     Verwalters (istAusSicherung, nur die Route mit gültiger Freigabe) nimmt die Ist-Zeiten der Sicherung. */
  /* W96: die Zahl wird in beiden Fällen gezählt und protokolliert — behaltene Ist-Zeiten (normal) bzw. aus der Sicherung
     übernommene, also zurückgedrehte (Datenrettung); vorher stand bei der Datenrettung immer 0.
     Stempel nur in der Sicherung (W96, Opus-Befund niedrig): Sie kommen zurück (WP-06, Stempel sind Belege), bisher aber
     ohne ihre Ist-Zeit (die Erfassung kam ganz aus dem jetzigen Stand). Jetzt kein Stempel ohne Ist-Zeit: Ein solcher Stempel
     bringt seine Ist-Zeit aus der Sicherung mit — dort vom Server aus Original bzw. Korrektur abgeleitet. Heute gibt es für
     diesen Tag keinen Stempel und damit keine Entscheidung einer zweiten Person, die zurückgedreht würde (Korrekturen hängen
     am Stempel und kommen mit ihm). Die Datenrettung nimmt sie ohnehin aus der Sicherung (stempelBeiWiederherstellung). */
  const ohneNur = istAusSicherung ? null : mitErfassung(st1.mandant, alt);
  const nurS = istAusSicherung ? { mandant: st1.mandant, anzahl: 0, mitIst: 0, ohneIst: 0 }
    : stempelNurSicherungMitIst(ohneNur, st1.mandant.erfassung, alt.einstempeln);
  const stempelNurSicherung = nurS.anzahl;
  /* W104 (Opus, niedrig): Zahl und Text sagen genau, was übernommen wurde — Ist-Zeiten mit ihrem Stempel aus der Sicherung
     getrennt von Stempeln, zu denen die Sicherung keine Ist-Zeit hat (vorher hieß beides „samt Ist-Zeit“). */
  const { mitIst: istMitStempel, ohneIst: stempelOhneIst } = nurS;
  const st = { ...st1, mandant: nurS.mandant };
  /* normal: Ist-Zeiten, die vom Stand der Sicherung abweichen und behalten wurden; Datenrettung: zurückgedrehte. */
  const istAnzahl = istAusSicherung ? istUnterschiede(alt.erfassung, st1.mandant.erfassung)
    : istUnterschiede(st.mandant.erfassung, st1.mandant.erfassung);
  const behaltenText = [st.behalten ? `${st.behalten} Stempel` : "", istAnzahl ? `${istAnzahl} Ist-Zeit(en)` : ""].filter(Boolean).join(", ");
  const teile = istAusSicherung
    ? [st.behalten ? `${st.behalten} Stempel aus dem aktuellen Stand behalten` : "",
      `${istAnzahl} Ist-Zeit(en) wie in der Sicherung übernommen (Datenrettung)`]
    : [behaltenText ? `${behaltenText} aus dem aktuellen Stand behalten` : "",
      istMitStempel ? `${istMitStempel} Stempel nur in der Sicherung samt Ist-Zeit übernommen` : "",
      stempelOhneIst ? `${stempelOhneIst} Stempel nur in der Sicherung ohne Ist-Zeit übernommen (die Sicherung hat keine)` : ""];
  const zusatz = teile.filter(Boolean).join(" · ");
  const stempelProtokoll = zusatz
    ? { ...st.mandant, protokoll: [{ ...eintrag, text: `${eintrag.text} · ${zusatz}` },
      ...(Array.isArray(alt.protokoll) ? alt.protokoll : [])] }
    : st.mandant;

  /* Mit den heutigen Fristen des Betriebs (nicht denen der Sicherung), am
     heutigen Tag in Berlin (wie der Datenschutzlauf). Gelöscht wird nur im
     Modus „an" (N-3) — bei „aus" und „vorschau" löscht auch der Lauf nicht;
     dann wird nur gemeldet, was nach den Fristen fällig wäre. Eine ungültige
     Fristangabe löscht nie (fail-closed, wie im Lauf). */
  const heuteIso = heuteBerlin(heute);
  /* Entwurfsmodell (WP-23 Option C, P18-6): Version, Entwürfe und Entwurfszellen aus dem jetzigen Stand — die Version läuft
     nie zurück; ein geänderter veröffentlichter Inhalt wird eine neue Version „wiederherstellung“ (ohne Mitteilung).
     VOR den Fristen (Review W10 M-1): sonst setzte die Übernahme aus dem jetzigen Stand die eben geräumten Felder wieder ein,
     und der Bericht meldete sie trotzdem als gelöscht. */
  /* P18-6 b (§4, Koordinator E-1, M-13): Die Befunde rechnet die Route einmal vor der Raumsperre (budgetiert, asynchron)
     und reicht sie herein. sperrend = 0: neue Version `wiederherstellung` mit den Befunden im Verlauf. sperrend > 0: die
     künftigen Plandaten kommen als Entwurf; veröffentlicht bleibt der heutige Plan (Notweg, keine Daten verloren). */
  const mitVersion = versionNachWiederherstellung(alt, stempelProtokoll, { am: heute.toISOString(), heute: heuteIso, sitzung, befunde });
  const pruefung = mitVersion && mitVersion[PRUEFUNG] ? mitVersion[PRUEFUNG] : null;
  /* Heutige Aufbewahrungsangaben (einschl. erweiterter/verschachtelter Individualwerte) gelten weiter;
     eine alte Sicherung bringt keine Aufbewahrungsüberschreibungen in einen Betrieb ohne eigene zurück. */
  const mitFristen = hat(alt, "aufbewahrung") && alt.aufbewahrung !== undefined
    ? { ...mitVersion, aufbewahrung: alt.aufbewahrung }
    : (() => {
      const rest = { ...mitVersion };
      delete rest.aufbewahrung;
      return rest;
    })();
  const ungueltig = aufbewahrungFehler(mitFristen.aufbewahrung);
  /* S-8: nur bestätigte Regeln wenden das Zurückspielen an — wie der Datenschutzlauf (loeschregeln.mjs). */
  const basisRegeln = regeln || LOESCHREGELN;
  const rrWirksam = registerWirksam !== undefined ? Boolean(registerWirksam) : regelregisterWirksam();
  const aktiveRegeln = wirksameRegeln(basisRegeln, register, heuteIso, {
    wirksam: rrWirksam,
    loeschwirkungFreigegeben,
    anker,
    pfeffer,
  });
  const gesperrt = gesperrteArten(aktiveRegeln, heuteIso);
  const laufMandant = aktiveRegeln === LOESCHREGELN ? mitFristen : mandantMitRegelfristen(mitFristen, aktiveRegeln);
  const quellenRegeln = aktiveRegeln === LOESCHREGELN ? null : regelnFuer(aktiveRegeln);
  let ergebnis = mitFristen;
  let fristen;
  if (ungueltig) {
    fristen = { modus: datenschutz, geloescht: false, faellig: null, text: `Nicht nach Fristen bereinigt: ${ungueltig}` };
  } else if (datenschutz === "an") {
    const r = quellenRegeln
      ? raeumen(laufMandant, heuteIso, { gesperrt, regeln: quellenRegeln })
      : raeumen(mitFristen, heuteIso, { gesperrt });
    ergebnis = laufMandant === mitFristen ? r.mandant : aufbewahrungNachRaeumen(r.mandant, mitFristen);
    fristen = { modus: datenschutz, geloescht: r.bericht.gesamt > 0, faellig: r.bericht.gesamt, text: berichtstext(r.bericht) };
  } else {
    const plan = quellenRegeln
      ? vorschau(laufMandant, heuteIso, { gesperrt, regeln: quellenRegeln })
      : vorschau(mitFristen, heuteIso, { gesperrt });
    fristen = { modus: datenschutz, geloescht: false, faellig: plan.gesamt,
      text: plan.gesamt ? `Nach den Fristen fällig, aber nicht gelöscht (Datenschutzlauf „${datenschutz}"): ${berichtstext(plan, { faellig: true })}`
        : berichtstext(plan) };
  }
  ergebnis = berichtigungenBereinigen(ergebnis);
  const neu = { ...jetzt, mandanten: jetzt.mandanten.map((m, i) => (i === ort.index ? ergebnis : m)) };
  const rw = rollenwechselErlaubt(jetzt, neu, sitzung);
  if (!rw.ok) return { verweigert: rw.grund, status: 403 };
  const sn = schutzNachweis && typeof schutzNachweis === "object" ? schutzNachweis : {};
  const katStatus = sn.kategorienStatus && typeof sn.kategorienStatus === "object" && !Array.isArray(sn.kategorienStatus)
    ? sn.kategorienStatus : {};
  const sperrenFehler = sperrenStandUngueltig(alt);
  const schutzCheckliste = restoreSchutzCheckliste({
    datenrettungAktiv: istAusSicherung === true,
    ungeklaerteKategorien: Array.isArray(sn.ungeklaerteKategorien) ? sn.ungeklaerteKategorien : [],
    schutzStatus: {
      loeschungen: sn.loeschbuchPruefbar === true ? "angewandt" : (katStatus.loeschungen || "erforderlich_extern"),
      anonymisierungen: Object.hasOwn(sn, "anonymisierungenPruefbar")
        ? (sn.anonymisierungenPruefbar === true ? "angewandt" : "fehler")
        : (katStatus.anonymisierungen || "angewandt"),
      geloeschteKonten: sn.geloeschteKontenPruefbar === true ? "angewandt" : (katStatus.geloeschteKonten || "erforderlich_extern"),
      widerrufeneMitgliedschaften: sn.mitgliedschaftenPruefbar === true || sn.kontobuchPruefbar === true
        ? "geprueft" : (katStatus.widerrufeneMitgliedschaften || "erforderlich_extern"),
      gesperrteZugangscodes: sn.gesperrteZugangscodesPruefbar === true || sn.widerrufbuchPruefbar === true
        ? "geprueft" : (katStatus.gesperrteZugangscodes || "erforderlich_extern"),
      widerrufeneZweifaktoren: sn.zweifaktorPruefbar === true ? "geprueft" : (katStatus.widerrufeneZweifaktoren || "erforderlich_extern"),
      entzogeneBerechtigungen: Object.hasOwn(sn, "entzogeneBerechtigungenPruefbar")
        ? (sn.entzogeneBerechtigungenPruefbar === true ? "angewandt" : "fehler")
        : (katStatus.entzogeneBerechtigungen || "angewandt"),
      sperrenVertragsstaende: sperrenFehler || sn.sperrenVertragsstaendePruefbar === false
        ? "fehler" : (katStatus.sperrenVertragsstaende || "angewandt"),
      aufbewahrungsregeln: ungueltig || sn.aufbewahrungsregelnPruefbar === false
        ? "fehler" : (katStatus.aufbewahrungsregeln || "angewandt"),
      // Ein fehlender externer Beleg oder ungeklärter Zustellstand darf die Checkliste nicht vervollständigen.
      op09Nebenablagen: Object.hasOwn(sn, "nebenablagenGeschuetzt") && sn.nebenablagenGeschuetzt === true
        && (!Object.hasOwn(sn, "zustellstandGeklaert") || sn.zustellstandGeklaert === true)
        ? "geschuetzt" : "erforderlich_extern",
    },
  });
  const schutzFehler = schutzCheckliste.kategorien.filter((k) => k.status === "fehler");
  if (schutzFehler.length > 0) {
    const namen = schutzFehler.map((k) => k.schluessel).join(", ");
    return {
      verweigert: `Wiederherstellungsschutz meldet Fehler (${namen}) — Wiederherstellung verweigert (fail-closed).`,
      status: 422,
      code: "WIEDERHERSTELLUNG_SCHUTZ_FEHLER",
      schutzCheckliste,
      wiederaufnahmeGesperrt: true,
    };
  }
  return { bestand: neu, fristen, stempelBehalten: st.behalten, stempelNurSicherung,
    istZeiten: { quelle: istAusSicherung ? "sicherung" : "jetzt", anzahl: istAnzahl, ...(istMitStempel ? { ausSicherung: istMitStempel } : {}) },
    ...(stempelOhneIst ? { stempelOhneIst } : {}), ...(pruefung ? { pruefung } : {}),
    schutzCheckliste,
    wiederaufnahmeGesperrt: !schutzCheckliste.alleGeprueft,
    zurueckgehalteneKategorien: schutzCheckliste.fehlendeKategorien };
}

/* --------------------------------------------------------------------------
   DATENEXPORT (Vollausgabe) — zwei Umfänge, beide als Positivliste

   Bis Oktober 2026 ging der eigene Betrieb hier roh hinaus: mit den
   Kalender- und Push-Geheimnissen aller Personen, der internen Notiz des
   Betreibers, Konditionen und Rechnungsangaben, unbekannten Feldern. Für
   die Leitung war das ein Umweg an der Lesesicht vorbei (Commit 1e.3), und
   mit einem fremden Kalendergeheimnis ließ sich dessen Feed lesen und
   überschreiben.

   Jetzt zwei ausdrückliche Kataloge. Was nicht darin steht, geht nicht
   hinaus. In keinem: technische Geheimnisse (EXPORT_GEHEIMNISSE) und
   Betreiberinterna (die Betriebsfelder außerhalb von VOLL_BETRIEB).

   - leitung: die Lesesicht der Leitung (VOLL_PERSON, VOLL_BETRIEB) ohne
     Zustellfelder — keine Daten, die ihr die normale Sicht nicht gibt; für
     alle Personen gleich, auch die eigene.
   - sicherung (Sicherungsschlüssel, externe Datenmitnahme): dazu die
     Personaldaten des Kunden (Bank, Steuer, Sozialversicherung, Lohn,
     Notfallkontakt, frühere Anmeldeadresse).

   Sammlungen, Plan und Regelwerk gehen in beiden vollständig hinaus — die
   Leitung liest sie auch in der normalen Sicht vollständig.

   Das ist ein Datenexport, kein Wiederherstellungsformat: Zurückgespielt
   wird aus den Sicherungen auf dem Server (oben) bzw. mit
   werkzeug/ablage-sicherung.mjs.
   -------------------------------------------------------------------------- */
export const EXPORT_GEHEIMNISSE = ["kalenderGeheim", "kalenderVerweis", "kalenderStand", "pushSchluessel", "zustellung"];
export const EXPORT_BETRIEB = VOLL_BETRIEB;
export const EXPORT_PERSON = {
  leitung: VOLL_PERSON.filter((x) => !EXPORT_GEHEIMNISSE.includes(x)),
  sicherung: [...PERSONENFELDER.filter((x) => !EXPORT_GEHEIMNISSE.includes(x)), ...NUR_LEITUNG_FELDER],
};
const nimmNur = (o, felder) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => felder.includes(k)));

/** Der Betrieb im Umfang des Exports. modus: "leitung" oder "sicherung". */
/** P18-6 „Export: Leitung vollständig“: die Serverfelder des Entwurfsmodells, nur in der Vollausgabe der Leitung (dunkel). */
export const EXPORT_ENTWURFSMODELL = Object.freeze(["veroeffentlichung", "entwuerfe", "entwurfAbweichungen"]);
export function exportBetrieb(m, { modus, an = ENTWURFSMODELL_AN }) {
  const personFelder = EXPORT_PERSON[modus];
  if (!personFelder) throw new Error(`Unbekannter Exportumfang: ${modus}`);
  const aus = nimmNur(m, EXPORT_BETRIEB);
  /* Nur die Leitung, nur mit Schalter und Marke; der Sicherungsschlüssel nie (die Wiederherstellung nimmt die Felder ohnehin aus
     dem jetzigen Stand, P18-2). */
  if (modus === "leitung" && an === true && betriebMarkiert(m))
    for (const f of EXPORT_ENTWURFSMODELL) if (Object.prototype.hasOwnProperty.call(m, f)) aus[f] = m[f];
  if (Array.isArray(m.personen)) aus.personen = m.personen.map((p) => (p && typeof p === "object" ? nimmNur(p, personFelder) : p));
  return aus;
}

/**
 * Was die Vollausgabe hergibt: den eigenen Betrieb, nicht den Raum.
 * Ein Sicherungsschlüssel trägt seit Oktober 2026 die Kennung seines
 * Betriebs. Ältere Schlüssel ohne Kennung gelten nur in einem Raum mit
 * genau einem Betrieb — sonst wäre unklar, welchen sie meinen.
 * Trennt automatisierte technische Backups (`skIstTechnischeSicherung(sitzung)`)
 * sauber von vollständigen Kundenexporten (`kunden_vollausgabe`, inkl.
 * `lohnabrechnung`, `einzelfall`, `anbieterwechsel` und Altbestand ohne Zweck).
 * Bei `o.pilotRichtlinie` (auch `null` oder unvollständigem Profil) oder
 * `o.freigabePflicht === true` (Beschlüsse #29/#31/#32): fail-closed Prüfung
 * auf Betreiber-Abwicklung, ausdrücklich exportberechtigte Person, zweiten
 * Kontaktweg und zulässige Übergabeart.
 */
export function vollausgabeBetrieb(bestand, sitzung, o = undefined) {
  const istSchluessel = Boolean(sitzung && sitzung.nurSicherung === true);
  const istTechnischesBackup = skIstTechnischeSicherung(sitzung);
  const exportArt = istTechnischesBackup ? "technische_sicherung" : "kunden_vollausgabe";
  let freigabe = null;
  const hatRichtlinienAuftrag = Boolean(o && Object.hasOwn(o, "pilotRichtlinie") && o.pilotRichtlinie !== undefined);
  const freigabePflicht = o && Object.hasOwn(o, "freigabePflicht")
    ? Boolean(o.freigabePflicht && !istTechnischesBackup)
    : !istTechnischesBackup;
  if (hatRichtlinienAuftrag) {
    const pr = o.pilotRichtlinie;
    const fr = vollausgabeFreigabePruefen(pr ? pr.profil : null, pr ? pr.antrag : null);
    if (!fr.ok) {
      return {
        verweigert: "Die Vollausgabe erfüllt die Freigaberichtlinie nicht.",
        status: 403,
        code: fr.code || "RICHTLINIE_ABGEWIESEN",
        fehler: [...fr.fehler],
      };
    }
    freigabe = fr;
  } else if (freigabePflicht) {
    return {
      verweigert: "Die Vollausgabe erfordert eine vollständige Freigaberichtlinie, Betreiber-Abwicklung, ausdrücklich exportberechtigte Person und Bestätigung über einen zweiten Kontaktweg.",
      status: 403,
      code: "BETREIBER_ABWICKLUNG_ERFORDERLICH",
      fehler: ["Vollständige Vollausgabe ohne gültige Freigaberichtlinie und Betreiber-Abwicklung ist gesperrt."],
    };
  }
  const liste = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  let zielBetrieb = null;
  let zielModus = "leitung";
  let zielAn = undefined;
  if (istSchluessel) {
    /* Nr. 46: Umfang des Schlüssels (sicherungsschluessel.mjs, SK_UMFAENGE). „betrieb" liefert den Katalog der Leitung,
       ohne die Felder des Entwurfsmodells; ohne Angabe (älterer Schlüssel) bleibt es beim Katalog „sicherung". */
    zielModus = sitzung.umfang === "betrieb" ? "leitung" : "sicherung";
    zielAn = false;
    if (sitzung.mandantId) {
      zielBetrieb = liste.find((x) => x && x.id === sitzung.mandantId) || null;
      if (!zielBetrieb) return { verweigert: "Der Betrieb dieses Schlüssels besteht nicht mehr.", status: 404 };
    } else if (liste.length === 1) {
      zielBetrieb = liste[0];
    } else {
      return { verweigert: "Dieser ältere Sicherungsschlüssel ist keinem Betrieb zugeordnet. "
        + "Bitte einen neuen anlegen.", status: 403 };
    }
  } else {
    const ort = eigenerBetrieb(bestand, sitzung);
    if (!ort) return { verweigert: "Kein Betrieb vorhanden.", status: 404 };
    zielBetrieb = ort.betrieb;
  }
  if (freigabe && freigabe.mandantId !== zielBetrieb.id) {
    return {
      verweigert: "Die Vollausgabe erfüllt die Freigaberichtlinie nicht.",
      status: 403,
      code: "MANDANT_ABWEICHUNG",
      fehler: ["Kontaktprofil passt nicht zu diesem Betrieb."],
    };
  }
  const betrieb = zielAn === false
    ? exportBetrieb(zielBetrieb, { modus: zielModus, an: false })
    : exportBetrieb(zielBetrieb, { modus: zielModus });
  return freigabe
    ? { betrieb, modus: zielModus, exportArt, uebergabe: freigabe.uebergabe }
    : { betrieb, modus: zielModus, exportArt };
}
