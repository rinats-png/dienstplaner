/* ==========================================================================
   IMP-3 — Bestätigte Übernahme: ganz oder gar nicht, über den bestehenden Weg

   Keine eigene Schreibschicht. Die Übernahme baut aus dem frisch gelesenen
   Stand (unter der Raumsperre) die Sicht der Rolle, wendet den Plan auf den
   eigenen Betrieb an und gibt das Ergebnis durch dieselben Stationen wie
   PUT /api/bestand (server/funktionen/daten.mjs):

     zusammenfuehren (rechte.mjs: Schreibumfang, Rückfüllung verborgener
     Felder, Rollenwechsel, Einheitsprüfung) → Fachprüfung (WP-22) →
     personenAngleichen/uebergabenAngleichen → Standortprüfung → pruefeGestalt
     → EIN bestandSchreiben mit erwartetem Stand (Journal, bestand.mjs).

   Zusätzlich, nur für den Import:
   - Der Plan wird unter der Sperre aus dem aktuellen Stand neu berechnet. Weicht
     er von der bestätigten Vorschau ab (jemand hat inzwischen Personen
     angelegt oder Einheiten umbenannt), wird nichts geschrieben (409).
   - Nach dem Zusammenführen wird geprüft, dass sich im Betrieb nur geändert
     hat, was der Plan sagt: neue und aktualisierte Personen, neue Einheiten,
     Standorte und Qualifikationen (die drei nur mit org.edit, siehe org.mjs). Alles andere wäre ein Fehler in einer Station — dann
     wird nichts geschrieben.
   - Wiederholschutz über den Inhalt der Datei je Betrieb (importerledigt:…),
     geprüft und gesetzt unter derselben Sperre.

   Atomar: Bis zum Journal in bestandSchreiben liegt alles nur im Speicher.
   Ein Fehler davor hinterlässt den alten Stand. Ein Fehler danach (Platte
   beim Ausführen des Journals) gilt als festgeschrieben — das Journal wird
   beim nächsten Lesen zu Ende geführt. Welcher Fall vorliegt, prüft
   `nachpruefen` nach jedem Fehler aus bestandSchreiben.
   ========================================================================== */

import { bestandGrenzenFehler, GRENZE_UNGUELTIG_CODE } from "../branchenmodule.mjs";
import { createHash, randomBytes } from "node:crypto";
import { pruefePersonalzuwachs } from "../personal-kulanz.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "../bestand.mjs";
import { planFristZaehler } from "../plandaten-frist.mjs";
import { betriebstag } from "../betriebszeit.mjs";
import { TITEL_MAX, TEXT_MAX } from "../mitteilungen.mjs";
import { s34aAktiv } from "../s34a.mjs";
import { bestandFuerRolle, zusammenfuehren, eigenerMandant, fachpruefungOffen } from "../rechte.mjs";
import { fachpruefungUebermittlungAsync } from "../schutzdurchsetzung.mjs";
import { pruefeGestalt, personenAngleichen, uebergabenAngleichen } from "../gestalt.mjs";
import { bestandStandorteFehler, bestandDienstartOrtFehler, bestandEinsatzortAmFehler } from "../geo.mjs";
import { austrittProtokollZeilen } from "../austritt.mjs";
import { analysieren, planen, anwenden } from "./personen.mjs";

/** Wiederholschutz je Datei und Betrieb: 30 Tage (wie die Betriebsspur, schutz.mjs). */
export const ERLEDIGT_FRIST_MS = 30 * 24 * 60 * 60 * 1000;
export const ERLEDIGT_PRAEFIX = "importerledigt:";
export const erledigtSchluessel = (raum, mandantId, dateiHash) =>
  `${ERLEDIGT_PRAEFIX}${raum}:${createHash("sha256").update(`${mandantId}|${dateiHash}`).digest("hex").slice(0, 48)}`;

/** Nur für die Prüfung (Fehlerinjektion). Im Betrieb immer null. */
export const _pruefhaken = { nachDatensatz: null, ablage: null };

const neueId = (praefix) => `${praefix}${randomBytes(6).toString("hex")}`;
const nein = (status, code, nachricht, mehr = {}) => ({ ok: false, status, code, nachricht, ...mehr });
const BETRIEB_GEAENDERT_ERLAUBT = new Set(["personen", "einheiten", "standorte", "qualifikationen"]);
const S34A_MSG_KEYS = Object.freeze(["art", "dringend", "erstellt", "gelesen", "id", "personId", "quelle", "text", "titel", "zeit", "ziel"]);
const S34A_QUELLE_KEYS = Object.freeze(["art", "von"]);
const S34A_TITEL = "Bewachungsaufgabe ohne Nachweis nach § 34a GewO".slice(0, TITEL_MAX);
const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;
const ISO_Z_MUSTER = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const gleicherSchluesselSatz = (obj, soll) => {
  if (Object.getOwnPropertySymbols(obj).length > 0) return false;
  const k = Object.keys(obj).sort();
  return k.length === soll.length && k.every((x, i) => x === soll[i]);
};
const echterTag = (s) => {
  if (typeof s !== "string" || !TAG_MUSTER.test(s)) return false;
  const t = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
};
const personName = (p) => (p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "") || "Jemand";
const tagMitJahr = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Erlaubt in `nachrichten` ausschließlich vorangestellte servererzeugte §-34a-Konfliktmitteilungen (`schutzKonfliktMitteilungen`). */
function nurS34aKonfliktNachrichten(altM, neuM, neueIds, optionen = {}) {
  if (!s34aAktiv(neuM)) return false;
  const altRoh = altM && altM.nachrichten;
  const neuRoh = neuM && neuM.nachrichten;
  if (altRoh !== undefined && altRoh !== null && !Array.isArray(altRoh)) return false;
  if (!Array.isArray(neuRoh)) return false;
  const altList = Array.isArray(altRoh) ? altRoh : [];
  if (neuRoh.length < altList.length) return false;
  const neueAnzahl = neuRoh.length - altList.length;
  if (neueAnzahl < 1) return false;
  const j = (x) => JSON.stringify(x ?? null);
  if (j(neuRoh.slice(neueAnzahl)) !== j(altList)) return false;

  const heute = typeof optionen.heute === "string" ? optionen.heute : betriebstag();
  const neuePersonSet = new Set((Array.isArray(neueIds) ? neueIds : []).map(String));
  const personen = (Array.isArray(neuM.personen) ? neuM.personen : []).filter(istObjekt);
  const personenById = new Map(personen.map((p) => [String(p.id), p]));
  const empfaenger = new Set(
    personen
      .filter((p) => (p.rolle === "leitung" || p.rolle === "planer") && !p.anonym
        && !(typeof p.austritt === "string" && p.austritt && p.austritt < heute))
      .map((p) => String(p.id)),
  );
  if (empfaenger.size === 0 || neuePersonSet.size === 0) return false;
  const maxNeue = Math.min(50, neuePersonSet.size) * empfaenger.size;
  if (neueAnzahl > maxNeue) return false;

  const geseheneIds = new Set(altList.filter(istObjekt).map((n) => String(n.id)));
  const datumJePerson = new Map();
  const hatVon = Object.hasOwn(optionen, "von");

  for (const msg of neuRoh.slice(0, neueAnzahl)) {
    if (!istObjekt(msg) || !gleicherSchluesselSatz(msg, S34A_MSG_KEYS)) return false;
    if (msg.personId === null || msg.personId === undefined) return false;
    const empfaengerId = String(msg.personId);
    if (!empfaenger.has(empfaengerId)) return false;
    if (typeof msg.id !== "string" || geseheneIds.has(msg.id)) return false;
    geseheneIds.add(msg.id);

    const praefix = "n-s34a-";
    const endung = `-${empfaengerId}`;
    if (!msg.id.startsWith(praefix) || !msg.id.endsWith(endung)) return false;
    const mitte = msg.id.slice(praefix.length, msg.id.length - endung.length);
    const m = /^(.+)-(\d{4}-\d{2}-\d{2})$/.exec(mitte);
    if (!m) return false;
    const [, kPersonId, datum] = m;
    if (!echterTag(datum) || !neuePersonSet.has(kPersonId)) return false;
    const wer = personenById.get(kPersonId);
    if (!wer || wer.s34aRuht !== true || wer.imSchichtdienst !== false) return false;
    if (datumJePerson.has(kPersonId) && datumJePerson.get(kPersonId) !== datum) return false;
    datumJePerson.set(kPersonId, datum);

    if (msg.art !== "planGeaendert" || msg.titel !== S34A_TITEL) return false;
    const sollText = `${personName(wer)} · ab ${tagMitJahr(datum)} — Nachweis fehlt: Die Person wurde ohne Schichtfolge angelegt. Nach dem Erfassen des Nachweises gilt die Schichtfolge.`.slice(0, TEXT_MAX);
    if (msg.text !== sollText) return false;
    if (msg.ziel !== "pruef" || msg.gelesen !== false || msg.dringend !== true) return false;
    if (typeof msg.zeit !== "string" || !msg.zeit.length || msg.zeit.length > 64) return false;
    const erstelltMs = typeof msg.erstellt === "string" && ISO_Z_MUSTER.test(msg.erstellt) ? Date.parse(msg.erstellt) : NaN;
    if (Number.isNaN(erstelltMs) || new Date(erstelltMs).toISOString() !== msg.erstellt) return false;

    if (!istObjekt(msg.quelle) || !gleicherSchluesselSatz(msg.quelle, S34A_QUELLE_KEYS)) return false;
    if (msg.quelle.art !== "schutzkonflikt") return false;
    const vonTyp = typeof msg.quelle.von;
    if (msg.quelle.von !== null && msg.quelle.von !== undefined && vonTyp !== "string" && vonTyp !== "number") return false;
    if (hatVon && (msg.quelle.von ?? null) !== (optionen.von ?? null)) return false;
  }
  return true;
}

const ADRESS_AEND_KEYS = Object.freeze(["nach", "personId", "von", "zeit"]);
const ADRESS_AEND_MAX = 200;
const normMailImport = (v) => (typeof v === "string" ? v.trim() || null : null);

/** SI-01: Erlaubt in `adressAenderungen` ausschließlich vorangestellte Serververmerke aus geplanten E-Mail-Aktualisierungen. */
function nurGeplanteAdressAenderungen(altM, neuM, plan) {
  const altRoh = altM && altM.adressAenderungen;
  const neuRoh = neuM && neuM.adressAenderungen;
  if (altRoh !== undefined && altRoh !== null && !Array.isArray(altRoh)) return false;
  if (!Array.isArray(neuRoh)) return false;
  const geplanteMailIds = new Set(
    ((plan && Array.isArray(plan.aktualisieren)) ? plan.aktualisieren : [])
      .filter((a) => a && Array.isArray(a.aenderungen) && a.aenderungen.some((ae) => ae && ae.feld === "email"))
      .map((a) => String(a.personId)),
  );
  if (geplanteMailIds.size === 0) return false;
  const altNachId = new Map(((altM && Array.isArray(altM.personen)) ? altM.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  const erwartet = [];
  for (const p of ((neuM && Array.isArray(neuM.personen)) ? neuM.personen : [])) {
    if (!istObjekt(p)) continue;
    const altP = altNachId.get(String(p.id));
    if (!altP || altP.anonym === true || p.anonym === true) continue;
    const altMail = normMailImport(altP.email);
    const neuMail = normMailImport(p.email);
    if (altMail !== neuMail) {
      if (!geplanteMailIds.has(String(altP.id))) return false;
      erwartet.push({ personId: altP.id, von: altMail, nach: neuMail });
    }
  }
  if (erwartet.length === 0) return false;
  const altList = Array.isArray(altRoh) ? altRoh : [];
  const sollLen = Math.min(ADRESS_AEND_MAX, erwartet.length + altList.length);
  if (neuRoh.length !== sollLen) return false;
  const vorabLen = Math.min(ADRESS_AEND_MAX, erwartet.length);
  for (let i = 0; i < vorabLen; i++) {
    const e = neuRoh[i];
    const s = erwartet[i];
    if (!istObjekt(e) || !gleicherSchluesselSatz(e, ADRESS_AEND_KEYS)) return false;
    if (e.personId !== s.personId || e.von !== s.von || e.nach !== s.nach) return false;
    if (typeof e.zeit !== "string" || !ISO_Z_MUSTER.test(e.zeit) || Number.isNaN(Date.parse(e.zeit))) return false;
  }
  const j = (x) => JSON.stringify(x ?? null);
  return j(neuRoh.slice(vorabLen)) === j(altList.slice(0, ADRESS_AEND_MAX - vorabLen));
}

/** Hat sich im Betrieb nur geändert, was der Plan vorsieht? */
export function nurGeplant(altM, neuM, plan, neueIds, optionen = {}) {
  const j = (x) => JSON.stringify(x ?? null);
  const schluessel = new Set([...Object.keys(altM || {}), ...Object.keys(neuM || {})]);
  for (const k of schluessel) {
    if (BETRIEB_GEAENDERT_ERLAUBT.has(k) || j(altM[k]) === j(neuM[k])) continue;
    if (k === "nachrichten" && nurS34aKonfliktNachrichten(altM, neuM, neueIds, optionen)) continue;
    if (k === "adressAenderungen" && nurGeplanteAdressAenderungen(altM, neuM, plan)) continue;
    return `Feld ${k}`;
  }
  const erlaubtP = new Set([...neueIds, ...plan.aktualisieren.map((a) => a.personId)]);
  const alt = new Map((altM.personen || []).filter(Boolean).map((p) => [String(p.id), p]));
  const neu = new Map((neuM.personen || []).filter(Boolean).map((p) => [String(p.id), p]));
  for (const [id, p] of alt) if (!neu.has(id) || (!erlaubtP.has(id) && j(p) !== j(neu.get(id)))) return "Person";
  for (const id of neu.keys()) if (!alt.has(id) && !erlaubtP.has(id)) return "Person";
  /* IMP-5: Einheiten, Standorte und Qualifikationen dürfen nur um genau die Einträge wachsen, die der Plan nennt (und die
     nur mit org.edit entstehen); Bestehendes bleibt unverändert. */
  const geplant = { einheiten: plan.neueEinheiten.length, standorte: plan.neueStandorte.length,
    qualifikationen: (plan.neueQualifikationen || []).length };
  for (const feld of ["einheiten", "standorte", "qualifikationen"]) {
    const a = (altM[feld] || []).filter(Boolean);
    const n = (neuM[feld] || []).filter(Boolean);
    if (j(n.slice(0, a.length)) !== j(a) || n.length !== a.length + geplant[feld]) return feld;
  }
  return null;
}

/** Nach einem Fehler beim Schreiben: Ist der neue Stand festgeschrieben (Journal) oder nicht? */
async function nachpruefen(store, raum, mandantId, neueIds, plan) {
  try {
    const nach = await bestandLesenStreng(store, raum);
    const m = nach && Array.isArray(nach.bestand && nach.bestand.mandanten)
      ? nach.bestand.mandanten.find((x) => x && String(x.id) === mandantId) : null;
    const personen = new Map((m && Array.isArray(m.personen) ? m.personen : []).filter(Boolean).map((p) => [String(p.id), p]));
    const neuDa = neueIds.filter((id) => personen.has(id)).length;
    /* Eine Aktualisierung gilt als angekommen, wenn alle ihre Felder den neuen Wert tragen (der Plan enthält nur echte Änderungen). */
    const aktDa = plan.aktualisieren.filter((a) => {
      const p = personen.get(a.personId);
      return p && a.aenderungen.every((ae) => String(p[ae.feld] ?? "") === String(ae.neu));
    }).length;
    const gesamt = neueIds.length + plan.aktualisieren.length;
    if (neuDa + aktDa === gesamt) return "festgeschrieben";
    if (neuDa + aktDa === 0) return "nicht";
    return "teilweise";
  } catch { return "unklar"; }
}

/**
 * Die Übernahme. Läuft vollständig unter der Raumsperre.
 *
 * Delta-Review 3a: Grundlage ist die `momentaufnahme` (Zeilen, Zuordnung, Entscheidungen, Bestätigungen,
 * Einheiten anlegen, Dateihash) aus der Anfrage, die die Übernahme ausgelöst hat — nie der Vorgang, wie er
 * nach dem Warten auf die Sperre aussieht. Der Plan aus dem aktuellen Stand muss genau den Hash der
 * `bestaetigung` dieser Anfrage tragen.
 * @param {{ store: any, sitzung: any, vorgang: any, bestaetigung: string, momentaufnahme: any, heute: string, orgEdit: boolean,
 *   planRevision?: string|null, protokolliere: (ausgang: string, zusatz: string) => Promise<void> }} e
 * @returns {Promise<any>} { ok: true, zaehler, stand } oder { ok: false, status, code, nachricht }
 */
export function uebernehmen({ store: storeRoh, sitzung, vorgang, bestaetigung, momentaufnahme: m, heute, orgEdit, planRevision = null, protokolliere }) {
  const store = _pruefhaken.ablage ? _pruefhaken.ablage(storeRoh) : storeRoh;
  const raum = vorgang.besitz.raum;
  if (!m || typeof bestaetigung !== "string" || !bestaetigung)
    return Promise.resolve(nein(409, "VORSCHAU_VERALTET", "Die Übernahme braucht die Bestätigung der aktuellen Vorschau. Es wurde nichts geändert."));
  return unterRaumsperre(raum, async () => {
    const jetzt = await bestandLesenStreng(storeRoh, raum);
    if (planRevision !== null && planRevision !== undefined
      && (!jetzt || jetzt.stand === null || jetzt.stand === undefined || String(planRevision) !== String(jetzt.stand)))
      return nein(409, "VORSCHAU_VERALTET", "Der Planstand hat sich seit dem letzten Lesen geändert. Bitte die Vorschau neu erstellen. Es wurde nichts geändert.");
    const eigener = jetzt ? eigenerMandant(jetzt.bestand, sitzung) : null;
    if (!eigener || String(eigener.id) !== vorgang.besitz.mandantId) return nein(404, "NICHT_GEFUNDEN", "Importvorgang nicht gefunden.");
    if (typeof m.dateiHash !== "string" || !m.dateiHash.trim())
      return nein(409, "VORSCHAU_VERALTET", "Die Dateikennung fehlt. Bitte die Vorschau neu erstellen. Es wurde nichts geändert.");

    /* Wiederholschutz über den Dateiinhalt (je Betrieb), unter derselben Sperre wie das Schreiben. */
    const sErl = erledigtSchluessel(raum, vorgang.besitz.mandantId, m.dateiHash);
    let erl;
    try { erl = await storeRoh.get(sErl, { type: "json" }); }
    catch {
      await protokolliere("fehler", "Wiederholschutz unlesbar");
      return nein(503, "WIEDERHOLSCHUTZ_UNLESBAR", "Der Wiederholschutz ist gerade nicht lesbar. Es wurde nichts übernommen. Bitte später erneut versuchen.");
    }
    const erlZeit = erl && typeof erl.zeit === "string" ? Date.parse(erl.zeit) : NaN;
    if (erl && (!Number.isFinite(erlZeit) || erlZeit + ERLEDIGT_FRIST_MS > Date.now()))
      return nein(409, "DATEI_BEREITS_UEBERNOMMEN", "Diese Datei wurde für diesen Betrieb bereits übernommen. Es wurde nichts geändert.",
        { frueher: { zeit: typeof erl.zeit === "string" ? erl.zeit : null, zaehler: erl.zaehler } });

    /* Der Plan aus dem aktuellen Stand und der Momentaufnahme — muss genau die bestätigte Vorschau sein. */
    const analyse = analysieren({ mandant: eigener, zeilen: m.zeilen, zuordnung: m.zuordnung, heute });
    const p = analyse.ok ? planen({ mandant: eigener, analyse, entscheidungen: m.entscheidungen,
      bestaetigungen: m.bestaetigungen, einheitenAnlegen: m.einheitenAnlegen, orgEdit }) : null;
    if (!p || !p.ok || p.hash !== bestaetigung)
      return nein(409, "VORSCHAU_VERALTET", "Der Bestand hat sich seit der Vorschau geändert. Bitte die Vorschau neu erstellen. Es wurde nichts geändert.");
    if (!p.zaehler.neu && !p.zaehler.aktualisiert)
      return nein(422, "NICHTS_ZU_UEBERNEHMEN", "Nach der Auswahl bleibt kein Datensatz zum Übernehmen. Es wurde nichts geändert.");

    /* Der Plan auf die Sicht der Rolle — genau das, was die Oberfläche über PUT /api/bestand schicken würde. */
    const angeglichen = personenAngleichen(jetzt.bestand);
    const sicht = bestandFuerRolle(angeglichen, sitzung);
    if (!sicht || !Array.isArray(sicht.mandanten) || sicht.mandanten.length !== 1 || String(sicht.mandanten[0].id) !== vorgang.besitz.mandantId)
      return nein(403, "KEINE_BERECHTIGUNG", "Keine Schreibberechtigung.");
    let angewendet;
    try {
      angewendet = anwenden(sicht.mandanten[0], p.plan, { neueId, heute, orgEdit,
        haken: _pruefhaken.nachDatensatz ? (i) => _pruefhaken.nachDatensatz(i) : null });
    } catch {
      /* Bis hierher liegt alles nur im Speicher: Ein Abbruch mitten in den Datensätzen hinterlässt nichts. */
      await protokolliere("fehler", "Anwenden abgebrochen");
      return nein(500, "UEBERNAHME_ABGEBROCHEN", "Die Übernahme wurde abgebrochen. Es wurde nichts geändert.");
    }
    const { mandant: neuM, neueIds } = angewendet;
    const gesendet = { ...sicht, mandanten: [neuM] };

    let zuSchreiben = zusammenfuehren(angeglichen, gesendet, sitzung, { fachpruefung: "aussen" });
    if (!zuSchreiben || zuSchreiben.verweigert) {
      await protokolliere("abgewiesen", "Zusammenführen verweigert");
      return nein(403, "KEINE_BERECHTIGUNG", "Diese Übernahme ist mit deiner Rolle nicht zulässig. Es wurde nichts geändert.");
    }
    const offen = fachpruefungOffen(zuSchreiben);
    if (offen) {
      const fach = await fachpruefungUebermittlungAsync(offen.alt, offen.neu, undefined, { imBereich: offen.imBereich });
      if (fach && (fach.zeitbudget || fach.sperre || fach.warnungen))
        return nein(409, "FACHPRUEFUNG", "Die Übernahme löst Prüfbefunde aus und wurde nicht ausgeführt. Bitte die Einteilungen prüfen. Es wurde nichts geändert.");
    }
    zuSchreiben = personenAngleichen(uebergabenAngleichen(zuSchreiben));

    const altM = eigenerMandant(angeglichen, sitzung);
    const nachM = (zuSchreiben.mandanten || []).find((x) => x && String(x.id) === vorgang.besitz.mandantId);
    const abweichung = nachM ? nurGeplant(altM, nachM, p.plan, neueIds, { von: sitzung.person }) : "Betrieb";
    if (abweichung) {
      await protokolliere("abgewiesen", "Änderung außerhalb des Plans");
      return nein(500, "INTERNE_PRUEFUNG", "Die Übernahme wurde aus Sicherheitsgründen nicht ausgeführt. Es wurde nichts geändert.");
    }
    if (bestandStandorteFehler(jetzt.bestand, zuSchreiben) || bestandDienstartOrtFehler(jetzt.bestand, zuSchreiben) || bestandEinsatzortAmFehler(jetzt.bestand, zuSchreiben))
      return nein(422, "STANDORT_UNGUELTIG", "Eine Standortangabe ist ungültig. Es wurde nichts geändert.");
    /* E-3: betriebliche Arbeitszeitgrenzen (unverändert blockiert nie; die Übernahme ändert sie nicht). */
    if (bestandGrenzenFehler(jetzt.bestand, zuSchreiben)) return nein(422, GRENZE_UNGUELTIG_CODE, "Eine betriebliche Grenze ist ohne gültige Grundlage oder über dem Gesetz. Es wurde nichts geändert.");
    const form = pruefeGestalt(zuSchreiben, { vorher: jetzt.bestand });
    if (!form.ok) return nein(422, "GESTALT", "Der neue Stand wäre unvollständig. Es wurde nichts geändert.");

    // BE-27 unter derselben Raumsperre und auf dem tatsächlich übernommenen Gesamtstand.
    const kulanz = await pruefePersonalzuwachs(storeRoh, raum, jetzt.bestand, zuSchreiben, heute)
      .catch(() => ({ ok: false, code: "KULANZ_UNLESBAR", fehler: "Mitarbeitergrenze nicht prüfbar." }));
    if (!kulanz.ok) return nein(kulanz.code === "PERSONAL_GRENZE" ? 422 : 503, kulanz.code, kulanz.fehler);
    let erg;
    try {
      erg = await bestandSchreiben(store, raum, zuSchreiben, { erwarteterStand: jetzt.stand, durch: "Import" });
    } catch (e) {
      const lage = await nachpruefen(storeRoh, raum, vorgang.besitz.mandantId, neueIds, p.plan);
      if (lage !== "festgeschrieben") {
        await protokolliere("fehler", `Schreiben fehlgeschlagen (${lage})`);
        if (lage === "nicht") return nein(503, "SCHREIBEN_FEHLGESCHLAGEN", "Die Übernahme ist fehlgeschlagen. Es wurde nichts geändert. Bitte erneut versuchen.");
        return nein(500, "SCHREIBEN_UNKLAR", "Die Übernahme ist fehlgeschlagen. Bitte den Personalbestand prüfen, bevor erneut übernommen wird.");
      }
      erg = { ok: true, stand: null };
      void e;
    }
    if (!erg.ok) return nein(409, "KONFLIKT", "Jemand anderes hat inzwischen gespeichert. Bitte die Vorschau neu erstellen. Es wurde nichts geändert.");
    if ("nachSpeichern" in kulanz && kulanz.nachSpeichern) {
      await kulanz.nachSpeichern().catch(() => protokolliere("fehler", "Wachstumsschutz im Tageslauf nachführen"));
    }
    /* W250: Der Personenimport setzt heute keinen Austritt; täte er es, stünde es hier im Protokoll. */
    for (const z of austrittProtokollZeilen(jetzt.bestand, zuSchreiben)) await protokolliere("austritt", z.zusatz);

    const zaehler = { neu: p.zaehler.neu, aktualisiert: p.zaehler.aktualisiert, uebersprungen: p.zaehler.uebersprungen,
      neueEinheiten: p.zaehler.neueEinheiten, neueStandorte: p.zaehler.neueStandorte,
      neueQualifikationen: p.zaehler.neueQualifikationen };
    const zaehlerMitFrist = planFristZaehler(zaehler, erg);   // X2: wegen der Plandatenfrist nicht übernommen
    const zeit = new Date().toISOString();
    await storeRoh.setJSON(sErl, { zeit, person: sitzung.person ?? null, zaehler: zaehlerMitFrist }).catch(() => {});
    return { ok: true, zaehler: zaehlerMitFrist, stand: erg.stand, zeit };
  });
}

/** Abgelaufene Wiederholschutz-Vermerke eines Raums löschen (beim Upload, ohne Zeitgeber; je Raum höchstens stündlich,
    weil das Auflisten der Ablage das ganze Verzeichnis liest). Abgelaufene Vermerke zählen ohnehin nicht (Prüfung oben). */
const zuletztAufgeraeumt = new Map();
export async function erledigteAufraeumen(store, raum, jetzt = Date.now()) {
  if (jetzt - (zuletztAufgeraeumt.get(raum) || 0) < 60 * 60 * 1000) return;
  if (zuletztAufgeraeumt.size > 5000) zuletztAufgeraeumt.clear();
  zuletztAufgeraeumt.set(raum, jetzt);
  try {
    const { blobs } = await store.list({ prefix: `${ERLEDIGT_PRAEFIX}${raum}:` });
    for (const b of blobs) {
      const v = await store.get(b.key, { type: "json" }).catch(() => null);
      const vZeit = v && typeof v.zeit === "string" ? Date.parse(v.zeit) : NaN;
      if (!v || (Number.isFinite(vZeit) && vZeit + ERLEDIGT_FRIST_MS <= jetzt)) await store.delete(b.key).catch(() => {});
    }
  } catch { /* nur Aufräumen */ }
}
