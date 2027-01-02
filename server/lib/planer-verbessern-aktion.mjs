/* ==========================================================================
   VERBESSERN — SERVER-AKTION (WP-I9 PR-B): begutachten → Änderungsliste ansehen → Teilmenge bestätigen → rückgängig / ablehnen

   Fünf Wege (POST, server/funktionen/daten.mjs; Sitzung, Rolle, Bremse und Spur wie die Planvorschlag-Wege, planer-aktion.mjs):
     /api/planer-verbessern             { ym }                                → planVerbessern am Server auf dem ROHEN gespeicherten Bestand mit der
                                                                                 Serveruhr; die Liste wird nur am Server gehalten (Arbeitsspeicher)
     /api/planer-verbessern-uebernahme  { vorschlag, auswahl: [Index], bestaetigt } → ohne `bestaetigt: true` nur Prüfung; mit: die gewählte Teilmenge
                                                                                 unter der Raumsperre auf dem frisch gelesenen Stand NEU geprüft
                                                                                 (verbesserungNachrechnen: gemeinsam, Rang am Server), dann EIN Schreiben
     /api/planer-verbessern-rueckgaengig { uebernahme, bestaetigt }           → ohne `bestaetigt: true` nur Prüfung; mit: exakte Vorwerte zurück, einmalig
     /api/planer-verbessern-ablehnen    { vorschlag }                         → Ablehnung protokolliert, gehaltene Liste entwertet
     /api/planer-verbessern-rueckgaengig-liste { ym }                         → (nur lesen) offene Rückgängig-Datensätze der Verbessern-Übernahmen des Monats
                                                                                 (Kennung, Zahl, Zeitraum, Frist, Sperre), damit nach dem Neuladen noch zurückgenommen werden kann

   Verbindlich (Betreiberentscheidungen 2026-11-28, docs/acc45/WP-I9-nachweis.md „PR-B Übernahme (Server)“):
   - Rechte wie die Übernahme (planerAktionErlaubt): nur Leitung und Planung mit plan.edit.all, nie Demo, Kundenrolle, Schichtverantwortung,
     Betriebsrat, Beschäftigte, Sicherungsschlüssel. `kontext` nur aus Sitzung, Serveruhr und Schalter (kontextAus).
   - Planer nicht freigegeben (Notschalter PLANER_AN = false): Vorschlag und Übernahme `planer-nicht-freigegeben` VOR jedem Lesen, Rechnen oder Schreiben;
     Pause, Planer-Schalter, Hauptschalter, Mitbestimmungsfrage und Modus wie bei der Übernahme (planerSperre, fail closed).
     Rücknahme und Ablehnung brauchen nur die Rechte (sie stellen den Menschenstand her bzw. schreiben nur das Protokoll).
   - Der Client schickt nie `aenderungen`, `wirkung`, `basis`, `freigabe`, `rolle`, `demo`: unbekannte Felder 400 `anfrage-ungueltig`.
   - VERÖFFENTLICHTE Monate (freigegebeneMonate): Vorschlag, Übernahme und Rücknahme `monat-veroeffentlicht` mit Hinweis `entwurfsweg` —
     nichts gerechnet, nichts geschrieben, kein Protokoll, keine Benachrichtigung, kein automatisches Wiederöffnen. Der Entwurfsweg ist die
     bestehende Rücknahme der Freigabe durch die Leitung und die ausdrückliche erneute Freigabe (Nachweis).
   - Stabile Benutzerkennung: die Personenkennung der Sitzung (`sitzung.person`, im Betrieb vorhanden, Kennungsmuster) — nie der Name.
     Ohne sie: `benutzerkennung-fehlt` (fail closed), denn die bestätigende Person muss nachvollziehbar sein.
   - Provenienz: jede geschriebene Änderung trägt `herkunft: "centric-verbessern"`, `variante`, `uebernommenVon` (Kennung). Modulprotokoll
     (`modul: "planer"`): `verbessern-uebernommen`, `verbessern-abgelehnt`, `verbessern-rueckgaengig` mit Anzahl, Zeitraum, Rolle, Zeit,
     Kennung, Variante, Vorgang — nie Person|Tag, Namen oder Gründe. Nicht gewählte Änderungen einer Übernahme zählen als abgelehnt.
   - Mitteilungen an Beschäftigte: keine (`versandt: false`).
   - Antworten nur mit Kennungen und Zahlen, Fehler als feste Kennungen (`code`).
   - Tageswünsche der Beschäftigten (engine/planer-verbessern.mjs Kopf „TAGESWÜNSCHE“): Die Antwort des Begutachtens trägt wahlweise `tageswunsch` —
     nur Zählwerte über den Betrieb (Positivliste verbessernTageswunschFuerAntwort), unter der Mindestgruppe des Betriebs keine Zahlen; nie eine
     Person, ein Tag oder ein Gewicht. Die gehaltene Liste und die Übernahme kennen keine Wünsche.
   - Nachrechnung und Rücknahmewarnung rechnen synchron im Hauptprozess: je Raum steht höchstens eine reine Prüfung an
     (`pruefung-kurz-warten`; die bestätigte Übernahme und Rücknahme nicht). Eine unveränderte reine Prüfung auf demselben gespeicherten
     Stand wird nicht neu gerechnet. Nach
     einer langen Rechnung wird die nächste Rechnung des Raums eine Weile abgewiesen (VERBESSERN_PAUSE) — nie die Bestätigung der eben
     geprüften Auswahl und nie die bestätigte Rücknahme.
   Gehaltene Listen liegen nur im Arbeitsspeicher (wie die Planvorschläge): gebunden an Raum, Betrieb, Person und Monat, höchstens
   VERBESSERN_FRIST.hoechstMs. Ein Neustart verwirft sie — übernommen wurde dann nichts.
   ========================================================================== */
import { randomBytes } from "node:crypto";
import { PLANER_AN, PLANER_STANDARD } from "./engine/planer.mjs";
import { verbesserungNachrechnen, verbessernNeueBefunde, VERBESSERN_GRENZE, VERBESSERN_NICHT_BEWERTET, ergebnisArtVon } from "./engine/planer-verbessern.mjs";
import { vorschlagBasis, planerSperre, patchAnwenden, ersetzenAnwenden, ersetzenRueckgaengigPruefen, ersetzenRueckgaengigAnwenden, ERSETZEN_ART,
  ERSETZEN_PROTOKOLL, benutzerkennungOk } from "./engine/planer-uebernahme.mjs";
import { kontextAus, planerAktionErlaubt, planerSchreiben, planerProtokoll, planerAenderungen, planerBetrieb, planerUnterbesetzt, planerSichtbarGrund,
  planerMonatstage as tageDes, planerSatzTage, sitzungKopie as planerSitzungKopie, planerRechenstand } from "./planer-aktion.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { auftragStarten, bestandZuGrossFuerAuftrag } from "./planer-auftrag.mjs";
import { bestandLesenStreng, unterRaumsperre } from "./bestand.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { RUECKGAENGIG_FELD, RUECKGAENGIG_GRENZE, RUECKGAENGIG_ID, aufbewahrenBis, rueckgaengigFaellig, rueckgaengigListe } from "./planer-rueckgaengig.mjs";
import { entwurfsziel, entwurfVorbereiten, patchInEntwurf, rueckgaengigZiel, entwurfHashVon, KI_HERKUNFT, ZIEL_ENTWURF } from "./planer-entwurfsziel.mjs";
import { personDerSitzung } from "./platzhalter.mjs";
import { zuordnungenBereinigen } from "./einsatz-waisen.mjs";
import { kleingruppeK } from "./kleingruppe.mjs";

/** Die Wege dieser Aktion (Pfad nach „/api/“). */
export const VERBESSERN_WEGE = Object.freeze(["planer-verbessern", "planer-verbessern-uebernahme", "planer-verbessern-rueckgaengig", "planer-verbessern-ablehnen",
  "planer-verbessern-rueckgaengig-liste"]);
/** Variante der Änderungsliste (eine Liste; mehrere Varianten: Betreiberentscheidung offen). */
export const VERBESSERN_VARIANTE = "standard";
/** Höchstdauer einer gehaltenen Liste: 24 h (jede Änderung am Betrieb macht sie ohnehin ungültig: basis). */
export const VERBESSERN_FRIST = Object.freeze({ hoechstMs: 24 * 60 * 60 * 1000 });
/** Grenzen der gehaltenen Listen (Arbeitsspeicher; je Änderung rund 300 Byte): je Besitzer verdrängt die älteste eigene (nie eine laufende,
    nie eine fremde); Raum, Gesamtzahl und Gesamtgröße weisen nur ab (429). */
export const VERBESSERN_HOECHST = Object.freeze({ jeBesitzer: 5, jeRaum: 30, jeRaumAenderungen: 5000, gesamt: 2000, gesamtAenderungen: 50000 });

/** Rechnungen im Hauptprozess: ab `abMs` Dauer folgt für den Raum eine Pause von `faktor` mal der Dauer (Anteil höchstens 1 zu 1+faktor). */
export const VERBESSERN_PAUSE = Object.freeze({ abMs: 250, faktor: 4 });
/** Räume mit anstehender reiner Prüfung; Ende der Pause je Raum (performance.now). */
const PRUEFT = new Set(), PAUSE = new Map();

/** Nur für Prüfungen: Grenzen ersetzen, Dauer einer Rechnung vorgeben, vor dem Lesen anhalten (wirkt nur unter vitest). */
export const _pruefhaken = Object.seal({ hoechst: null, dauerMs: null, vorLesen: null });
const haken = () => (typeof process !== "undefined" && process.env && process.env.VITEST ? _pruefhaken : { hoechst: null, dauerMs: null, vorLesen: null });

const pausiert = (raum) => {
  if ((PAUSE.get(raum) || 0) > performance.now()) return true;
  PAUSE.delete(raum);
  return false;
};
/** Synchron rechnen und die Pause des Raums nach der Dauer setzen. */
function gemessen(raum, f) {
  const t = performance.now();
  try { return f(); } finally {
    const ms = haken().dauerMs ?? performance.now() - t;
    if (ms >= VERBESSERN_PAUSE.abMs) PAUSE.set(raum, performance.now() + VERBESSERN_PAUSE.faktor * ms);
  }
}

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const LISTE_ID = /^vv-[0-9a-f]{32}$/;
/** PLANER_AN — ausschließlich der Schalter im Code (AN seit 30.11.2026; false = Notschalter). */
const planerFrei = () => /** @type {boolean} */ (PLANER_AN) === true;

const STATUS = Object.freeze({
  "anfrage-ungueltig": 400, "monat-ungueltig": 400, "auswahl-ungueltig": 400, "auswahl-leer": 400, "auswahl-doppelt": 400, "auswahl-zu-gross": 413, "planer-bestand-zu-gross": 413,
  "keine-berechtigung": 403,
  "vorschlag-unbekannt": 404, "rueckgaengig-unbekannt": 404, "betrieb-unbekannt": 404,
  "vorschlag-abgelaufen": 410, "rueckgaengig-abgelaufen": 410,
  "verbesserung-abgelehnt": 422, "aufwand-erschoepft": 422, "rueckgaengig-ungueltig": 422, "betrieb-ungueltig": 422, "bestand-grenze": 422,
  "eintrag-abgelehnt": 422, "vorschlag-ungueltig": 422,
  "zu-viele-vorschlaege": 429, "planer-ausgelastet": 429, "pruefung-kurz-warten": 429,
  "pruefung-fehlgeschlagen": 500, "anwendung-fehlgeschlagen": 500, "schreiben-unklar": 500,
  "schreiben-fehlgeschlagen": 503, "planer-geschlossen": 503,
  "planer-nicht-freigegeben": 409, "planer-pausiert": 409, "planer-im-betrieb-aus": 409, "vergangen": 409, "monat-abgeschlossen": 409,
  "monat-veroeffentlicht": 409, "plan-sichtbar": 409, "benutzerkennung-fehlt": 409, "entwurf-unstimmig": 409, "nicht-bewertet-unbestaetigt": 409,
  "bereits-uebernommen": 409, "bereits-abgelehnt": 409, "uebernahme-laeuft": 409, "seit-vorschlag-geaendert": 409, "konflikt": 409, "protokoll-voll": 409,
  "bereits-rueckgaengig": 409, "seit-uebernahme-geaendert": 409, "bestaetigung-fehlt": 409, "anheftungen-unlesbar": 409, "zeit-ungueltig": 409, "angeheftet": 409,
});
const statusVon = (code) => STATUS[code] || 409;
/** Wohin eine Übernahme schreibt, als Anzeige für die Oberfläche (nur diese zwei Werte): „entwurf“ (nur im Entwurf des Monats, Entwurfsmodell, nie in den veröffentlichten
 *  Stand) oder „plan“ (bisheriger Weg in einen noch nicht veröffentlichten Monat). EINE Quelle: `entwurfsziel` (Schalter des Entwurfsmodells und Marke je Betrieb). */
const ZIEL_PLAN = "plan";
const zielName = (/** @type {any} */ ziel) => (ziel ? "entwurf" : ZIEL_PLAN);
const nein = (code, mehr = {}) => ({ status: statusVon(code), ausgang: "abgewiesen", spur: `Verbessern: ${code}`, daten: { ok: false, code, fehler: code, ...mehr } });
/**
 * Sehen Beschäftigte einen der Tage schon? Die EINE Sichtbarkeitssperre (planer-aktion.mjs sichtbarGrund, gemeinsam mit dem Planvorschlag,
 * WP-I7 T0): ein Tag nach heute ist nur Entwurf, wenn die Planfreigabe wirkt UND sein Monat nicht freigegeben ist (Betreiberentscheidung
 * 2026-11-28 b). null = alle Tage sind Entwurf; sonst die Absage `monat-veroeffentlicht` (Hinweis entwurfsweg), `plan-sichtbar` (Hinweis
 * planfreigabe) oder bei unlesbaren Freigabedaten `betrieb-ungueltig`.
 * @param {any} m @param {string[]} tage @param {string} heute @param {string} [ungueltig]
 */
function sichtbarAbsage(m, tage, heute, ungueltig) {
  const g = planerSichtbarGrund(m, tage, heute, ungueltig);
  return g ? nein(g.grund, g.hinweis ? { hinweis: g.hinweis } : {}) : null;
}
const abgelehntAus = (r) => (Array.isArray(r.abgelehnt) ? { abgelehnt: r.abgelehnt.map((a) => ({ index: a.index, grund: a.grund })) } : {});
const rumpfNur = (rumpf, felder) => istObjekt(rumpf) && Object.keys(rumpf).every((k) => felder.includes(k));

/** Engine-Gründe → feste Kennungen (nie ein Text des Kerns). */
const ENGINE_CODE = Object.freeze({ monat_abgeschlossen: "monat-abgeschlossen", anheftungen_unlesbar: "anheftungen-unlesbar", aufwand: "aufwand-erschoepft",
  betrieb_ungueltig: "betrieb-ungueltig", monat_ungueltig: "monat-ungueltig", heute_ungueltig: "zeit-ungueltig", ergebnis_passt_nicht: "verbesserung-abgelehnt" });
/** Prüfkennungen des Abgleichs, die nach außen dürfen (Werteliste). */
const PRUEFUNGEN = Object.freeze(["form", "kennung", "tag", "wirkung", "bestand", "dublette", "vorwert", "nachwert", "angeheftet", "vorgabe", "verdraengt",
  "nachpruefung", "ersatzruhe", "istdaten", "neuer_befund", "ausloeser"]);
/** Feste Kennungen für `aufwand-erschoepft`-Ursachen (nie Freitext, nie Personenbezug). */
const AUFWAND_DETAILS = Object.freeze(["monolithisch_nicht_partitionierbar", "teilbetrieb_ueber_grenze", "aufwand_basis_ueber_grenze"]);
export const engineNein = (r) => {
  const code = ENGINE_CODE[r && r.grund] || "pruefung-fehlgeschlagen";
  if (code === "verbesserung-abgelehnt" && PRUEFUNGEN.includes(r.pruefung)) return nein(code, { pruefung: r.pruefung });
  if (code === "aufwand-erschoepft" && AUFWAND_DETAILS.includes(r && r.grundDetail)) {
    const mehr = { grundDetail: r.grundDetail };
    if (Number.isInteger(r.basisAufwand) && r.basisAufwand >= 0) mehr.basisAufwand = r.basisAufwand;
    return nein(code, mehr);
  }
  return nein(code);
};

/** Stabile Benutzerkennung der Sitzung (Personenkennung, nie der Name) — oder null. */
export function benutzerAus(sitzung) {
  if (!istObjekt(sitzung) || personDerSitzung(sitzung) === null) return null;   // B-3: Platzhaltercode = keine Benutzerkennung
  const s = String(sitzung.person);
  return benutzerkennungOk(s) ? s : null;
}
/** Die Kennung gehört zu einer Person dieses Betriebs. */
const imBetrieb = (m, benutzer) => Array.isArray(m.personen) && m.personen.some((p) => istObjekt(p) && String(p.id) === benutzer);

/* --------------------------- gehaltene Listen (Arbeitsspeicher) --------------------------- */
/** @type {Map<string, any>} */
const LISTEN = new Map();
const besitzAus = (sitzung, mandantId, benutzer) => Object.freeze({ raum: String(sitzung.bestand), mandantId: String(mandantId), wer: `p:${benutzer}` });
const gleicherBesitz = (a, b) => a.raum === b.raum && a.mandantId === b.mandantId && a.wer === b.wer;
const grenzen = () => haken().hoechst || VERBESSERN_HOECHST;
const groesse = (v) => (Array.isArray(v.aenderungen) ? v.aenderungen.length : 0);

/** Abgelaufene Listen löschen. */
export function listenAufraeumen(jetztMs = Date.now()) {
  for (const [id, v] of LISTEN) if (jetztMs > v.gueltigBisMs) LISTEN.delete(id);
}
/** Nur für Prüfungen. */
export const _listen = { anzahl: () => LISTEN.size, leeren: () => { LISTEN.clear(); PAUSE.clear(); }, roh: (id) => LISTEN.get(id) || null };
setInterval(() => listenAufraeumen(), 10 * 60 * 1000).unref();

/** Die Liste holen — nur für den Besitzer (Raum, Person; Betrieb nach dem Lesen). { v } oder { code }. */
function listeHolen(id, sitzung, benutzer, jetztMs) {
  if (typeof id !== "string" || !LISTE_ID.test(id)) return { code: "anfrage-ungueltig" };
  const v = LISTEN.get(id);
  if (!v || !gleicherBesitz(v.besitz, besitzAus(sitzung, v.besitz.mandantId, benutzer))) return { code: "vorschlag-unbekannt" };
  /* Betrieb der Sitzung (falls sie ihn trägt) vor allem anderen: Eine Sitzung eines zweiten Betriebs im selben Raum mit gleicher Personenkennung
     unterscheidet nie „abgelaufen“ von „unbekannt“ und setzt nie die Laufmarke (Review #623 D2). */
  if (sitzung.mandantId !== undefined && sitzung.mandantId !== null && String(sitzung.mandantId) !== v.besitz.mandantId) return { code: "vorschlag-unbekannt" };
  if (jetztMs > v.gueltigBisMs) { LISTEN.delete(id); return { code: "vorschlag-abgelaufen" }; }
  return { v };
}

/** Zeitraum (Tage) einer Liste von Änderungen. */
const tageDerAenderungen = (liste) => liste.flatMap((x) => (x.zielDatum ? [x.datum, x.zielDatum] : [x.datum]));
const zusatzVon = (x) => (x.typ === "tauschen" ? { gegenDienstId: x.gegenDienstId } : x.typ === "verschieben" ? { zielDatum: x.zielDatum } : {});
const zeitraumAus = (liste) => { const t = tageDerAenderungen(liste).sort(); return { von: t[0], bis: t[t.length - 1] }; };
/** Protokolleintrag einer Ablehnung (ohne Person|Tag, Namen, Gründe). */
const ablehnungsEintrag = (liste, kontext, benutzer, vorgang) => ({ modul: "planer", art: ERSETZEN_PROTOKOLL.abgelehnt, am: kontext.jetzt, von: benutzer,
  rolle: kontext.rolle, variante: VERBESSERN_VARIANTE, anzahl: liste.length, zeitraum: zeitraumAus(liste), vorgang });

/**
 * Warnung nach einer Rücknahme (warnen, nicht sperren — Betreiberentscheidung a „auf dem aktuellen Stand neu geprüft“): Die Rücknahme stellt den
 * Ausgangsstand her, also auch seinen Konflikt; spätere unabhängige Änderungen an ANDEREN Schlüsseln können weitere Befunde ergeben. Gemeldet
 * werden nur Zahlen: TATSÄCHLICH NEU entstandene Befunde je Stufe (verbessernNeueBefunde: jetziger Stand gegen Stand mit der Rücknahme — Umgebung
 * mit Folgetagen und Monats-/Jahreswechsel, alle Personen, Ersatzruhe ± 111 Tage beider Personen, Vorgaben) und die Unterbesetzung je Tag und Dienst
 * (dieselbe Rechnung wie die Planvorschlag-Rücknahme). null je Teil = nicht bewertbar.
 * @param {any} mVor jetziger Betrieb @param {any} mNach Betrieb mit der Rücknahme @param {any[]} eintraege Schlüsselpaare des Datensatzes @param {string} heute
 */
function warnungNach(mVor, mNach, eintraege, heute) {
  const liste = Array.isArray(eintraege) ? eintraege : [];
  /* Die Dienste der wiederhergestellten Einteilungen: der Vorwert des von-Schlüssels (gerade Stellen), beim Tausch auch der zweite. Beim
     Verschieben zusätzlich der Dienst, der am Zieltag wieder wegfällt (ungerade Stelle an einem anderen Tag): dort entsteht die Lücke neu. */
  const dienste = liste.filter((e) => e && typeof e.vorher === "string" && e.vorher !== "-").map((e) => ({ schluessel: e.schluessel, nachher: e.vorher }));
  for (let i = 0; i + 1 < liste.length; i += 2) {
    const v = liste[i], n = liste[i + 1];
    if (v && n && typeof v.schluessel === "string" && typeof n.schluessel === "string" && n.schluessel.slice(-10) !== v.schluessel.slice(-10))
      dienste.push({ schluessel: n.schluessel, nachher: n.nachher });
  }
  /* Paare: gerade Stelle = von-Schlüssel (wiederhergestellte Einteilung), ungerade = Gegenstück (wird frei bzw. beim Tausch ebenfalls wiederhergestellt). */
  const paare = [];
  const person = (k) => k.slice(0, k.lastIndexOf("|"));
  for (let i = 0; i + 1 < liste.length; i += 2) {
    const v = liste[i], n = liste[i + 1];
    if (!v || !n || typeof v.schluessel !== "string" || typeof n.schluessel !== "string") continue;
    const datum = v.schluessel.slice(-10), freiDatum = n.schluessel.slice(-10);
    paare.push({ datum, dienstId: v.vorher, wiederPersonId: person(v.schluessel), freiPersonId: person(n.schluessel), ...(freiDatum !== datum ? { freiDatum } : {}) });
    if (typeof n.vorher === "string" && n.vorher !== "-") paare.push({ datum, dienstId: n.vorher, wiederPersonId: person(n.schluessel), freiPersonId: person(v.schluessel) });
  }
  let befunde = null;
  try { befunde = paare.length ? verbessernNeueBefunde(mVor, mNach, paare, { heute }) : null; } catch { befunde = null; }
  /* Nie „unbedenklich“: Ausgleichszeitraum und Wunsch sind nie bewertet; jede Lücke (null, nichtBewertbar > 0) heißt „nicht vollständig bewertbar“. */
  return { befunde, unterbesetzt: dienste.length ? planerUnterbesetzt(mNach, dienste, heute) : null, vollstaendigBewertbar: false,
    nichtBewertet: VERBESSERN_NICHT_BEWERTET.filter((k) => k === "ausgleichszeitraum" || k === "wunsch") };
}
const WARNUNG_UNBEWERTBAR = Object.freeze({ befunde: null, unterbesetzt: null, vollstaendigBewertbar: false, nichtBewertet: ["ausgleichszeitraum", "wunsch"] });

/* ------------------------------------- Wege ------------------------------------- */

/** Ausgang einer Berechnung als Protokollzeile: nur Zustand, Zahlen und feste Kennungen (nie Person, Tag oder Namen). */
function ergebnisSpur({ code, daten }) {
  const d = daten && daten.ok === true ? daten : null;
  if (!d) return { ausgang: "abgewiesen", spur: `Verbessern Ergebnis: nicht durchgeführt (${code || "unbekannt"})` };
  const k = d.konflikte, offen = d.ungeprueft + d.konflikteAbgeschnitten;
  const rest = offen ? `, ${offen} von ${k} Konflikten nicht geprüft` : d.aufwand.ausgeschoepft ? ", an der Rechengrenze beendet" : "";
  const text = {
    gefunden: `gefunden, ${d.aenderungen.length} Änderungen${rest && `, unvollständig${rest}`}`,
    "ohne-verbesserung": `Suche abgeschlossen ohne Verbesserung (${k} Konflikte)`,
    "keine-zulaessige": `keine zulässige Änderung (${k} Konflikte)`,
    "kein-tag": "kein Tag nach heute",
    blockiert: `blockiert (${d.blockiert} von ${k} Konflikten)`,
    unvollstaendig: `unvollständig${rest}${d.nichtBewertbar ? `, ${d.nichtBewertbar} Konflikte nicht bewertbar` : ""}`,
  }[d.ergebnisArt];
  return { ausgang: "erfolg", spur: `Verbessern Ergebnis: ${text}` };
}

/**
 * POST /api/planer-verbessern — Plan begutachten (Knopfdruck). Nichts wird geschrieben.
 * `vermerken(ausgang, spur)`: schreibt den Ausgang der Hintergrundberechnung ins Protokoll.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date, vermerken?: (ausgang: string, spur: string) => any }} e
 */
export async function verbessernVorschlag({ store, sitzung, rumpf, jetzt, vermerken }) {
  const kontext = kontextAus(sitzung, jetzt);
  if (!planerAktionErlaubt(sitzung)) return nein("keine-berechtigung");
  if (!kontext.freigabe) return nein("planer-nicht-freigegeben");
  if (!rumpfNur(rumpf, ["ym"])) return nein("anfrage-ungueltig");
  if (typeof rumpf.ym !== "string" || !MONAT.test(rumpf.ym)) return nein("monat-ungueltig");
  const benutzer = benutzerAus(sitzung);
  if (!benutzer) return nein("benutzerkennung-fehlt");
  const ym = rumpf.ym;
  const heute = betriebstag(jetzt);
  if (ym < heute.slice(0, 7)) return nein("vergangen");
  if (await bestandZuGrossFuerAuftrag(store, sitzung.bestand)) return nein("planer-bestand-zu-gross");
  const v = await verbessernVorpruefen(store, sitzung, ym, heute, jetzt, kontext, benutzer);
  if (v.absage) return v.absage;
  /* B-4 Schritt 2: gerechnet wird im Faden (planer-auftrag.mjs); Antwort 202 mit der Auftragskennung, die Liste baut der Abschluss. */
  const s = planerSitzungKopie(sitzung);
  const st = auftragStarten({ art: "verbessern", besitz: v.besitz, m: v.m, ym, heute, basis: v.basis,
    amEnde: (x) => { if (vermerken) { const z = ergebnisSpur(x); Promise.resolve(vermerken(z.ausgang, z.spur)).catch(() => {}); } },
    abschluss: async (erg) => {
      const fertig = (x) => ({ zustand: x.daten.ok === true ? "fertig" : "fehlgeschlagen", code: x.daten.ok === true ? null : x.daten.code, status: x.status, daten: x.daten });
      if (!planerFrei()) return fertig(nein("planer-nicht-freigegeben"));
      const w = await verbessernVorpruefen(store, s, ym, heute, jetzt, kontextAus(s, jetzt), benutzer);
      if (w.absage) return fertig(w.absage);
      if (w.besitz.mandantId !== v.besitz.mandantId) return fertig(nein("betrieb-unbekannt"));   // derselbe Betrieb wie beim Start
      /* W98: auch ein Nachtrag nach Art. 16 seit dem Start macht das Gerechnete veraltet. */
      if (w.basis !== v.basis || w.entwurf !== v.entwurf || w.nachtraege !== v.nachtraege || w.ziel !== v.ziel)
        return { zustand: "veraltet", code: "seit-vorschlag-geaendert", status: 409, daten: null };
      /* Gebunden wird an die Grundlage, auf der GERECHNET wurde (v.basis), nie an die frisch gelesene: so bleibt die Basis-Prüfung der Übernahme wirksam. */
      return fertig(verbessernEintragen({ .../** @type {any} */ (w), basis: v.basis, ym, r: erg && typeof erg === "object" ? erg.verbessern : null }));
    } });
  if (!st.ok) return nein(st.code, st.grund ? { grund: st.grund } : {});
  return { status: 202, ausgang: "erfolg", spur: "Verbessern: Auftrag angenommen", daten: { ok: true, auftragId: st.auftragId, zustand: st.zustand, ym } };
}

/**
 * Zählauftrag für das Plan-Gutachten (F18): dieselben Sperren, Rechte und Grenzen wie /api/planer-verbessern, dieselbe Rechnung im
 * Faden mit demselben Aufwandsbudget. Keine gehaltene Liste, kein Protokoll, nichts geschrieben; `auswerten(r)` liefert nur Zahlen.
 * `optionen` nennt den Standard-Startwert ausdrücklich: So teilt sich der Auftrag nie mit dem der Verbessern-Fläche (anderes Ergebnis).
 * @param {{ store: any, sitzung: any, ym: string, jetzt: Date, auswerten: (r: any) => Promise<any> }} e
 * @returns {Promise<string | null>} Auftragskennung (Stand über GET /api/planer-auftrag/<id>) oder null: hier nicht verfügbar
 */
export async function verbessernZaehlAuftrag({ store, sitzung, ym, jetzt, auswerten }) {
  const kontext = kontextAus(sitzung, jetzt);
  const benutzer = benutzerAus(sitzung);
  const heute = betriebstag(jetzt);
  if (!planerAktionErlaubt(sitzung) || !kontext.freigabe || !benutzer || ym < heute.slice(0, 7)) return null;
  if (await bestandZuGrossFuerAuftrag(store, sitzung.bestand)) return null;
  const v = await verbessernVorpruefen(store, sitzung, ym, heute, jetzt, kontext, benutzer);
  /* Monat mit Entwurf: begutachtet wird dort ein anderer Stand als im Gutachten — dann keine Zahl. */
  if (v.absage || v.entwurf !== null) return null;
  const s = planerSitzungKopie(sitzung);
  const nein409 = { zustand: "veraltet", code: "seit-vorschlag-geaendert", status: 409, daten: null };
  const st = auftragStarten({ art: "verbessern", besitz: v.besitz, m: v.m, ym, heute, basis: v.basis, optionen: { startwert: PLANER_STANDARD.startwert },
    abschluss: async (erg) => {
      const w = await verbessernVorpruefen(store, s, ym, heute, jetzt, kontextAus(s, jetzt), benutzer);
      if (w.absage || w.basis !== v.basis || w.entwurf !== v.entwurf || w.nachtraege !== v.nachtraege) return nein409;
      const r = erg && typeof erg === "object" ? erg.verbessern : null;
      if (!r || r.ok !== true) return { zustand: "fehlgeschlagen", code: "pruefung-fehlgeschlagen", status: 422, daten: null };
      return { zustand: "fertig", status: 200, daten: await auswerten(r) };
    } });
  return st.ok ? st.auftragId : null;
}

/** Prüfungen vor dem Rechnen und im Abschluss (frisch gelesen): Betrieb, Abschluss, Sichtbarkeit, Sperre, Person, Grenzen nach Zahl, Basis. */
async function verbessernVorpruefen(store, sitzung, ym, heute, jetzt, kontext, benutzer) {
  const mit = await bestandLesenStreng(store, sitzung.bestand);
  const roh = planerBetrieb(mit, sitzung);
  if (!roh) return { absage: nein("betrieb-unbekannt") };
  if (monatAbgeschlossen(roh, ym)) return { absage: nein("monat-abgeschlossen") };
  /* P18-12: im Monat mit Version (Entwurfsmodell) begutachtet auf „veröffentlicht ⊕ Entwurf“; sonst die Sichtbarkeitssperre. */
  const ziel = entwurfsziel(roh, ym);
  const ev = ziel ? entwurfVorbereiten(roh, ym, [], heute, benutzer) : null;
  if (ev && ev.grund) return { absage: nein(ev.grund) };
  /* W98: begutachtet (Faden, Basis) mit den wirkenden Nachträgen nach Art. 16; ohne Schalter derselbe Stand. */
  const rechen = planerRechenstand(ev ? ev.sicht : roh);
  const m = rechen.m;
  const nachtraege = rechen.nachtraege;
  /* Die Liste ist auch an den Entwurf gebunden (Hash des Kopfes, P18-12). */
  const entwurf = ev ? entwurfHashVon(ev.roh, ym) : null;
  const sichtbar = ev ? null : sichtbarAbsage(m, tageDes(ym), heute);
  if (sichtbar) return { absage: sichtbar };
  const sperre = planerSperre(m, kontext);
  if (sperre) return { absage: nein(sperre) };
  if (!imBetrieb(m, benutzer)) return { absage: nein("benutzerkennung-fehlt") };
  const besitz = besitzAus(sitzung, m.id, benutzer);
  const jetztMs = jetzt.getTime();
  listenAufraeumen(jetztMs);
  /* Grenzen (bis zum Eintragen ohne await): dieselbe Regel wie die Planvorschläge. */
  const ersetzt = [...LISTEN.values()].find((x) => gleicherBesitz(x.besitz, besitz) && x.ym === ym && !x.laeuft);
  const G = grenzen();
  const offen = [...LISTEN.values()].filter((x) => x !== ersetzt);
  const eigene = offen.filter((x) => gleicherBesitz(x.besitz, besitz));
  const verdraengbar = eigene.filter((x) => !x.laeuft).sort((a, b) => a.angelegt - b.angelegt);
  const zuViele = Math.max(0, eigene.length + 1 - G.jeBesitzer);
  if (zuViele > verdraengbar.length) return { absage: nein("zu-viele-vorschlaege") };
  const weg = verdraengbar.slice(0, zuViele);
  const bleibt = offen.filter((x) => !weg.includes(x));
  const imRaum = bleibt.filter((x) => x.besitz.raum === besitz.raum && x.besitz.mandantId === besitz.mandantId);
  if (bleibt.length >= G.gesamt || imRaum.length >= G.jeRaum) return { absage: nein("zu-viele-vorschlaege") };
  const basis = vorschlagBasis(m, ym);
  if (!basis) return { absage: nein("betrieb-ungueltig") };
  return { m, besitz, basis, entwurf, nachtraege, ersetzt, weg, bleibt, imRaum, G, jetztMs, ziel: zielName(ziel) };
}

const TW_STATUS = Object.freeze(["erfuellt", "verletzt", "nicht-bewertbar"]);
const TW_GRUND = /^[A-Za-z0-9_.-]{1,64}$/;
/**
 * Zählwerte der Tageswünsche für die Antwort (Positivliste; Form wie engine/wunsch.mjs tageswunschZaehlwerte): nur Status, Zahl der Personen mit
 * Wunsch und die Zählwerte je Wunschart — jedes andere Feld bleibt zurück. Die Mindestgruppe gilt hier ERNEUT mit dem frisch gelesenen Betrieb
 * (der Rechenfaden rechnet auf einer Projektion): unter ihr stehen statt der Zahlen null und `kleineGruppe`. Unlesbares: null (kein Feld).
 * @param {any} t @param {any} m Betrieb (frisch gelesen)
 */
export function verbessernTageswunschFuerAntwort(t, m) {
  const zahl = (x) => Number.isInteger(x) && x >= 0;
  const zn = (x) => x === null || zahl(x);
  if (!istObjekt(t) || !TW_STATUS.includes(t.status) || !zahl(t.personen)) return null;
  const grund = typeof t.grund === "string" && TW_GRUND.test(t.grund) ? { grund: t.grund } : {};
  if (!hat(t, "erfuellt")) return t.status === "nicht-bewertbar" ? { status: t.status, ...grund, personen: t.personen } : null;
  const art = (a) => (istObjekt(a) && [a.erfuellt, a.nichtErfuellt, a.unbekannt].every(zn) ? a : null);
  const mo = art(t.moechte), ln = art(t.lieberNicht);
  if (![t.erfuellt, t.nichtErfuellt, t.unbekannt].every(zn) || !mo || !ln) return null;
  const klein = t.kleineGruppe === true || t.personen < kleingruppeK(m);
  const z = (x) => (klein ? null : x);
  const aus = (a) => ({ erfuellt: z(a.erfuellt), nichtErfuellt: z(a.nichtErfuellt), unbekannt: z(a.unbekannt) });
  return { status: t.status, ...grund, personen: t.personen, ...(klein ? { kleineGruppe: true } : {}), ...aus(t), moechte: aus(mo), lieberNicht: aus(ln) };
}

/** Der bisherige Datensatz zu einer gerechneten Änderungsliste (synchron: kein Wettlauf zwischen Grenzen und Eintragen). */
function verbessernEintragen({ m = null, ym, besitz, basis, entwurf = null, nachtraege = null, ersetzt, weg, bleibt, imRaum, G, jetztMs, r, ziel = ZIEL_PLAN }) {
  if (!r || r.ok !== true) return engineNein(r);
  const liste = r.aenderungen.map((x) => Object.freeze({ typ: x.typ, datum: x.datum, dienstId: x.dienstId, vonPersonId: x.vonPersonId, nachPersonId: x.nachPersonId, grund: x.grund, ...zusatzVon(x) }));
  if (liste.length > VERBESSERN_GRENZE.aenderungen) return nein("vorschlag-ungueltig");
  if (imRaum.reduce((s, v) => s + groesse(v), 0) + liste.length > G.jeRaumAenderungen) return nein("zu-viele-vorschlaege");
  if (bleibt.reduce((s, v) => s + groesse(v), 0) + liste.length > G.gesamtAenderungen) return nein("zu-viele-vorschlaege");
  const zaehler = { konflikte: r.konflikte, konflikteAbgeschnitten: r.konflikteAbgeschnitten, unveraendert: r.unveraendert, mitgeloest: r.mitgeloest,
    ungeprueft: r.ungeprueft, angeheftet: r.angeheftet, blockiert: r.blockiert, ohneZulaessige: r.ohneZulaessige, nichtBewertbar: r.nichtBewertbar };
  const aufwand = { grenze: r.aufwand.grenze, verbraucht: r.aufwand.verbraucht, ausgeschoepft: r.aufwand.ausgeschoepft };
  const nichtBewertet = [...r.nichtBewertet];
  if (ersetzt) LISTEN.delete(ersetzt.id);
  if (liste.length) for (const v of weg) LISTEN.delete(v.id);
  const tageswunsch = verbessernTageswunschFuerAntwort(r.tageswunsch, m);
  const gemeinsam = { ym, variante: VERBESSERN_VARIANTE, ziel, ergebnisArt: ergebnisArtVon(r), ...zaehler, nichtBewertet, aufwand, mitteilungen: { versandt: false },
    ...(tageswunsch ? { tageswunsch } : {}) };
  if (!liste.length) return { status: 200, ausgang: "erfolg", spur: "Verbessern: 0 Änderungen", daten: { ok: true, vorschlag: null, aenderungen: [], ...gemeinsam } };
  const id = `vv-${randomBytes(16).toString("hex")}`;
  const gueltigBisMs = jetztMs + VERBESSERN_FRIST.hoechstMs;
  LISTEN.set(id, { id, besitz, ym, angelegt: jetztMs, gueltigBisMs, zustand: "offen", laeuft: false, basis, entwurf, nachtraege, ziel, aenderungen: Object.freeze(liste),
    nichtBewertet: Object.freeze(nichtBewertet) });
  return { status: 201, ausgang: "erfolg", spur: `Verbessern: ${liste.length} Änderungen vorgeschlagen`,
    daten: { ok: true, vorschlag: id, gueltigBis: new Date(gueltigBisMs).toISOString(),
      aenderungen: r.aenderungen.map((x, index) => ({ index, typ: x.typ, datum: x.datum, dienstId: x.dienstId, vonPersonId: x.vonPersonId, nachPersonId: x.nachPersonId,
        grund: x.grund, ...zusatzVon(x), wirkung: { vorher: { ...x.wirkung.vorher }, nachher: { ...x.wirkung.nachher } } })), ...gemeinsam } };
}

/** Auswahl: Indizes in die gehaltene Liste (ganze Zahlen, eindeutig). { auswahl } oder { code }. */
function auswahlAus(roh, liste) {
  if (!Array.isArray(roh)) return { code: "auswahl-ungueltig" };
  if (!roh.length) return { code: "auswahl-leer" };
  if (roh.length > VERBESSERN_GRENZE.aenderungen) return { code: "auswahl-zu-gross" };
  const gesehen = new Set();
  for (const i of roh) {
    if (!Number.isInteger(i) || i < 0 || i >= liste.length) return { code: "auswahl-ungueltig" };
    if (gesehen.has(i)) return { code: "auswahl-doppelt" };
    gesehen.add(i);
  }
  const sortiert = [...roh].sort((a, b) => a - b);
  return { indizes: sortiert, auswahl: sortiert.map((i) => ({ ...liste[i] })), rest: liste.filter((_, i) => !gesehen.has(i)) };
}

/**
 * POST /api/planer-verbessern-uebernahme — Teilmenge prüfen (ohne `bestaetigt: true`) oder übernehmen.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} e
 */
export async function verbessernUebernahme({ store, sitzung, rumpf, jetzt }) {
  if (!planerAktionErlaubt(sitzung)) return nein("keine-berechtigung");
  if (!planerFrei()) return nein("planer-nicht-freigegeben");
  if (!rumpfNur(rumpf, ["vorschlag", "auswahl", "bestaetigt", "nichtBewertetBestaetigt"]) || (hat(rumpf, "bestaetigt") && typeof rumpf.bestaetigt !== "boolean")
    || (hat(rumpf, "nichtBewertetBestaetigt") && typeof rumpf.nichtBewertetBestaetigt !== "boolean")) return nein("anfrage-ungueltig");
  const benutzer = benutzerAus(sitzung);
  if (!benutzer) return nein("benutzerkennung-fehlt");
  const bestaetigt = rumpf.bestaetigt === true;
  const kontext = kontextAus(sitzung, jetzt, bestaetigt);
  const h = listeHolen(rumpf.vorschlag, sitzung, benutzer, jetzt.getTime());
  if (h.code) return nein(h.code);
  const v = h.v;
  if (v.zustand === "uebernommen") return nein("bereits-uebernommen");
  if (v.zustand === "abgelehnt") return nein("bereits-abgelehnt");
  if (v.laeuft) return nein("uebernahme-laeuft");
  const a = auswahlAus(rumpf.auswahl, v.aenderungen);
  if (a.code) return nein(a.code);
  /* Reine Prüfung (schreibt nichts): je Raum steht höchstens eine an. */
  const raum = String(sitzung.bestand);
  if (!bestaetigt && PRUEFT.has(raum)) return nein("pruefung-kurz-warten");
  /* Mehrfachklick: die Marke steht VOR dem ersten await; nur wer sie setzt, nimmt sie wieder weg. */
  const markeGesetzt = bestaetigt;
  if (markeGesetzt) v.laeuft = true;
  else PRUEFT.add(raum);
  try {
    return await unterRaumsperre(raum, async () => {
      if (!bestaetigt && haken().vorLesen) await haken().vorLesen();
      const mit = await bestandLesenStreng(store, sitzung.bestand);
      const m = planerBetrieb(mit, sitzung);
      if (!m || String(m.id) !== v.besitz.mandantId) return nein("vorschlag-unbekannt");
      if (v.zustand === "uebernommen") return nein("bereits-uebernommen");
      if (v.zustand === "abgelehnt") return nein("bereits-abgelehnt");
      if (LISTEN.get(v.id) !== v) return nein("vorschlag-unbekannt");   // verdrängt oder verbraucht (Review #623 D1)
      const heute = betriebstag(jetzt);
      if (monatAbgeschlossen(m, v.ym)) return nein("monat-abgeschlossen");
      /* P18-12: im Monat mit Version schreibt die Übernahme in den Entwurf (gerechnet auf „veröffentlicht ⊕ Entwurf“); sonst die Sperre. */
      const ziel = entwurfsziel(m, v.ym);
      const sichtbar = ziel ? null : sichtbarAbsage(m, tageDerAenderungen(a.auswahl), heute);
      if (sichtbar) return sichtbar;
      const sperre = planerSperre(m, kontext);
      if (sperre) return nein(sperre);
      if (!imBetrieb(m, benutzer)) return nein("benutzerkennung-fehlt");
      if (tageDerAenderungen(a.auswahl).some((d) => d <= heute)) return nein("vergangen");
      const ev = ziel ? entwurfVorbereiten(m, v.ym, tageDerAenderungen(a.auswahl), heute, benutzer) : null;
      if (ev && ev.grund) return nein(ev.grund);
      /* W98: geprüft mit den wirkenden Nachträgen (wie gerechnet); geschrieben unten auf `m` bzw. `ev.roh`. */
      const rechen = planerRechenstand(ev ? ev.sicht : m);
      if ((v.nachtraege || null) !== rechen.nachtraege) { LISTEN.delete(v.id); return nein("seit-vorschlag-geaendert"); }
      const mr = rechen.m;
      const basis = vorschlagBasis(mr, v.ym);
      /* Das Ziel (Entwurf oder Plan) gehört zur Liste: hat es sich seit dem Begutachten geändert (Veröffentlichung, Schalter, Marke), gilt die Liste als veraltet. */
      if (!basis || basis !== v.basis || (ev && (v.entwurf || null) !== entwurfHashVon(ev.roh, v.ym)) || zielName(ziel) !== v.ziel) { LISTEN.delete(v.id); return nein("seit-vorschlag-geaendert"); }
      /* Ohne die ausdrückliche Bestätigung des Nicht-Bewerteten wird gar nicht erst gerechnet. */
      if (bestaetigt && rumpf.nichtBewertetBestaetigt !== true) return nein("bestaetigung-fehlt", { nichtBewertet: [...v.nichtBewertet] });
      /* NEU geprüft auf genau diesem Stand: die gewählte Teilmenge gemeinsam, Rang am Server (nie die Wirkung der gehaltenen Liste).
         Wiederverwendet wird nur auf demselben gespeicherten Stand (jedes Schreiben zählt ihn weiter): die Grundlage oben sieht den
         Monat ± 31 Tage, die Nachrechnung liest weiter (Ersatzruhe, Sonntagsfrei im Jahr). */
      const stand = JSON.stringify([mit.stand, mit.zeit]);
      const gewaehlt = `${heute}|${[...rumpf.auswahl].sort((x, y) => x - y).join(",")}`;
      const eben = v.geprueft && v.geprueft.gewaehlt === gewaehlt ? v.geprueft : null;
      /** @type {any} */
      let nr;
      /* Die erste Bestätigung nach einer bestandenen reinen Prüfung rechnet immer neu. Blieb ihr Schreiben aus, gilt ihr Ergebnis für
         denselben Stand weiter: ohne neue Rechnung, also auch in der Pause. */
      if (eben && eben.stand === stand && !(bestaetigt && eben.frisch && eben.nr.ok)) nr = eben.nr;
      else {
        if (pausiert(raum) && !(bestaetigt && eben && eben.frisch)) return nein("pruefung-kurz-warten");
        nr = gemessen(raum, () => verbesserungNachrechnen(mr, v.ym, a.auswahl, { heute }));
        v.geprueft = { gewaehlt, stand, nr, frisch: !bestaetigt };   // `frisch`: einmal ohne Pause bestätigbar
      }
      if (!nr.ok) return engineNein(nr);
      if (nr.nichtBewertet.some((x) => !v.nichtBewertet.includes(x))) return nein("nicht-bewertet-unbestaetigt", { nichtBewertet: [...nr.nichtBewertet] });
      const ergebnis = { anzahl: a.auswahl.length, nichtGewaehlt: a.rest.length, zeitraum: zeitraumAus(a.auswahl), ziel: zielName(ziel), wirkung: nr.wirkung, nichtBewertet: [...nr.nichtBewertet] };
      if (!bestaetigt) return { status: 200, ausgang: "erfolg", spur: `Verbessern geprüft: ${a.auswahl.length} Änderungen`,
        daten: { ok: true, geprueft: true, geschrieben: false, ...ergebnis } };
      /** @type {any} */
      const r = ersetzenAnwenden(mr, v.ym, a.auswahl, kontext, { benutzer, basis: v.basis, variante: VERBESSERN_VARIANTE });
      if (!r.ok) return nein(r.grund);
      const id = `pu-${randomBytes(16).toString("hex")}`;
      let neuM, satz;
      if (ev) {
        /* Entwurf: Zellen mit der Herkunft des Servers, nie `abweichungen`; keine Änderungseinträge (sichtbar wird erst die Veröffentlichung). */
        const pe = patchInEntwurf(ev.roh, v.ym, r.patch, { herkunft: KI_HERKUNFT.verbessern, am: kontext.jetzt, von: ev.von, version: ziel.version, heute });
        if (!pe.ok) return nein(pe.grund);
        neuM = pe.mandant;
        satz = { id, vorschlag: v.id, ...r.rueckgaengig, ziel: ZIEL_ENTWURF, version: ziel.version, entwurfVorher: pe.vorher, aufbewahrenBis: aufbewahrenBis(v.ym) };
      } else {
        const pa = patchAnwenden(m, r.patch);
        if (!pa.ok) return nein("anwendung-fehlgeschlagen");
        neuM = planerAenderungen(zuordnungenBereinigen(m, pa.mandant).mandant, r.aenderungen);   // Dienst entfallen: Tageszuordnung mit (einsatz-waisen.mjs)
        satz = { id, vorschlag: v.id, ...r.rueckgaengig, aufbewahrenBis: aufbewahrenBis(v.ym) };
      }
      neuM = planerProtokoll(neuM, { ...r.protokoll, vorgang: v.id }, heute, false);
      if (!neuM) return nein("protokoll-voll");
      if (a.rest.length) {
        neuM = planerProtokoll(neuM, ablehnungsEintrag(a.rest, kontext, benutzer, v.id), heute, false);
        if (!neuM) return nein("protokoll-voll");
      }
      const rest = rueckgaengigFaellig(neuM, heute, { abgeschlossen: (ym) => monatAbgeschlossen(neuM, ym) }).rest;
      const saetze = [...rest, satz].sort((x, y) => String(x.am).localeCompare(String(y.am)));
      let verdraengt = 0;
      while (saetze.length > RUECKGAENGIG_GRENZE.saetze) { saetze.shift(); verdraengt += 1; }
      neuM = { ...neuM, [RUECKGAENGIG_FELD]: saetze };
      const w = await planerSchreiben(store, String(sitzung.bestand), mit, m, neuM, "Verbessern", (x) => rueckgaengigListe(x).some((s) => s.id === id), sitzung);
      if (!w.ok) return nein(w.code);
      v.zustand = "uebernommen";
      v.aenderungen = Object.freeze([]);
      return { status: 200, ausgang: "erfolg", spur: `Verbessern übernommen: ${a.auswahl.length} Änderungen, ${a.rest.length} abgelehnt`,
        daten: { ok: true, geschrieben: true, uebernahme: id, ...ergebnis, rueckgaengigBis: satz.aufbewahrenBis, rueckgaengigVerdraengt: verdraengt,
          mitteilungen: { versandt: false, planFreigegeben: r.mitteilungen.planFreigegeben, betroffenePersonen: r.mitteilungen.betroffenePersonen }, etag: w.stand } };
    });
  } finally {
    if (markeGesetzt) v.laeuft = false;
    else PRUEFT.delete(raum);
  }
}

/**
 * POST /api/planer-verbessern-rueckgaengig — Rücknahme prüfen (ohne `bestaetigt: true`) oder ausführen. Nur die Rechte (keine Planer-Freigabe);
 * einmalig (der Datensatz entfällt im selben Schreiben).
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} e
 */
export async function verbessernRueckgaengig({ store, sitzung, rumpf, jetzt }) {
  if (!planerAktionErlaubt(sitzung)) return nein("keine-berechtigung");
  if (!rumpfNur(rumpf, ["uebernahme", "bestaetigt"]) || (hat(rumpf, "bestaetigt") && typeof rumpf.bestaetigt !== "boolean")
    || typeof rumpf.uebernahme !== "string" || !RUECKGAENGIG_ID.test(rumpf.uebernahme)) return nein("anfrage-ungueltig");
  const benutzer = benutzerAus(sitzung);
  if (!benutzer) return nein("benutzerkennung-fehlt");
  const bestaetigt = rumpf.bestaetigt === true;
  const kontext = kontextAus(sitzung, jetzt, bestaetigt);
  /* Die reine Prüfung rechnet die Warnung: wie die Prüfung der Übernahme. Die bestätigte Rücknahme wird nie abgewiesen. */
  const raum = String(sitzung.bestand);
  if (!bestaetigt) {
    if (PRUEFT.has(raum) || pausiert(raum)) return nein("pruefung-kurz-warten");
    PRUEFT.add(raum);
  }
  const rechnen = async () => unterRaumsperre(raum, async () => {
    if (!bestaetigt && haken().vorLesen) await haken().vorLesen();
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = planerBetrieb(mit, sitzung);
    if (!m) return nein("betrieb-unbekannt");
    /* Nur Verbessern-Datensätze; ein Planvorschlag-Datensatz hat seinen eigenen Weg (wie unbekannt). */
    const satz = rueckgaengigListe(m).find((s) => s.id === rumpf.uebernahme && s.art === ERSETZEN_ART);
    if (!satz) return nein("rueckgaengig-unbekannt");
    const heute = betriebstag(jetzt);
    const gilt = rueckgaengigFaellig({ [RUECKGAENGIG_FELD]: [satz] }, heute, { abgeschlossen: (ym) => monatAbgeschlossen(m, ym) }).rest.length === 1;
    if (!gilt) return nein(monatAbgeschlossen(m, satz.ym) ? "monat-abgeschlossen" : "rueckgaengig-abgelaufen");
    /* P18-12: Ziel des Datensatzes — Entwurf nur bei derselben Version, nie der veröffentlichte Stand. */
    const rz = rueckgaengigZiel(m, satz);
    if ("grund" in rz) return nein(rz.grund, { hinweis: "entwurfsweg" });
    const sichtbar = rz.ziel ? null : sichtbarAbsage(m, planerSatzTage(satz), heute, "rueckgaengig-ungueltig");
    if (sichtbar) return sichtbar;
    if (!imBetrieb(m, benutzer)) return nein("benutzerkennung-fehlt");
    const ev = rz.ziel ? entwurfVorbereiten(m, satz.ym, planerSatzTage(satz), heute, benutzer) : null;
    if (ev && ev.grund) return nein(ev.grund);
    const mr = ev ? ev.sicht : m;
    if (!bestaetigt) {
      const p = /** @type {any} */ (ersetzenRueckgaengigPruefen(mr, satz.ym, satz, kontext));
      if (!p.ok) return nein(p.grund, abgelehntAus(p));
      const probeZu = p.eintraege.filter((e) => hat(e, "einsatz")).map((e) => [e.schluessel, e.einsatz]);
      const probe = patchAnwenden(mr, {
        abweichungen: Object.fromEntries(p.eintraege.map((e) => [e.schluessel, e.vorher])),
        ...(probeZu.length ? { einsatzbereiche: Object.fromEntries(probeZu) } : {}),
      });
      return { status: 200, ausgang: "erfolg", spur: `Verbessern Rücknahme geprüft: ${p.eintraege.length / 2} Änderungen`,
        daten: { ok: true, geprueft: true, geschrieben: false, anzahl: p.eintraege.length / 2, ziel: zielName(rz.ziel),
          warnung: probe.ok ? gemessen(raum, () => warnungNach(mr, probe.mandant, p.eintraege, heute)) : WARNUNG_UNBEWERTBAR } };
    }
    const r = /** @type {any} */ (ersetzenRueckgaengigAnwenden(mr, satz.ym, satz, kontext, { benutzer, variante: VERBESSERN_VARIANTE }));
    if (!r.ok) return nein(r.grund, abgelehntAus(r));
    let neuM, nachher;
    if (ev) {
      const pe = patchInEntwurf(ev.roh, satz.ym, r.patch, { herkunft: KI_HERKUNFT.verbessern, am: kontext.jetzt, von: ev.von, version: rz.ziel.version, heute,
        zurueck: istObjekt(satz.entwurfVorher) ? satz.entwurfVorher : null });
      if (!pe.ok) return nein(pe.grund);
      const pn = patchAnwenden(mr, r.patch);
      nachher = pn.ok ? pn.mandant : null;
      neuM = planerProtokoll(pe.mandant, { ...r.protokoll, vorgang: satz.id }, heute, true);
    } else {
      const pa = patchAnwenden(m, r.patch);
      if (!pa.ok) return nein("anwendung-fehlgeschlagen");
      neuM = planerProtokoll(planerAenderungen(zuordnungenBereinigen(m, pa.mandant).mandant, r.aenderungen), { ...r.protokoll, vorgang: satz.id }, heute, true);
      nachher = neuM;
    }
    const rest = rueckgaengigFaellig(neuM, heute, { abgeschlossen: (ym) => monatAbgeschlossen(neuM, ym) }).rest.filter((s) => s.id !== satz.id);
    const { [RUECKGAENGIG_FELD]: _weg, ...ohne } = neuM; // eslint-disable-line no-unused-vars
    neuM = rest.length ? { ...ohne, [RUECKGAENGIG_FELD]: rest } : ohne;
    const w = await planerSchreiben(store, String(sitzung.bestand), mit, m, neuM, "Verbessern",
      (x) => !rueckgaengigListe(x).some((s) => s.id === satz.id) && hat(x, "abweichungen"), sitzung);
    if (!w.ok) return nein(w.code);
    return { status: 200, ausgang: "erfolg", spur: `Verbessern zurückgenommen: ${r.protokoll.anzahl} Änderungen`,
      daten: { ok: true, geschrieben: true, anzahl: r.protokoll.anzahl, zeitraum: r.protokoll.zeitraum, ziel: zielName(rz.ziel), warnung: nachher ? warnungNach(mr, nachher, satz.eintraege, heute) : WARNUNG_UNBEWERTBAR, etag: w.stand } };
  });
  try { return await rechnen(); } finally { if (!bestaetigt) PRUEFT.delete(raum); }
}

/**
 * POST /api/planer-verbessern-ablehnen — die ganze gehaltene Liste ablehnen: `verbessern-abgelehnt` atomar ins Modulprotokoll, Liste entwertet.
 * Nur die Rechte (kein Planlauf, keine Planänderung).
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} e
 */
export async function verbessernAblehnen({ store, sitzung, rumpf, jetzt }) {
  if (!planerAktionErlaubt(sitzung)) return nein("keine-berechtigung");
  if (!rumpfNur(rumpf, ["vorschlag"])) return nein("anfrage-ungueltig");
  const benutzer = benutzerAus(sitzung);
  if (!benutzer) return nein("benutzerkennung-fehlt");
  const kontext = kontextAus(sitzung, jetzt);
  const h = listeHolen(rumpf.vorschlag, sitzung, benutzer, jetzt.getTime());
  if (h.code) return nein(h.code);
  const v = h.v;
  if (v.zustand === "uebernommen") return nein("bereits-uebernommen");
  if (v.zustand === "abgelehnt") return nein("bereits-abgelehnt");
  if (v.laeuft) return nein("uebernahme-laeuft");
  v.laeuft = true;
  try {
    return await unterRaumsperre(String(sitzung.bestand), async () => {
      const mit = await bestandLesenStreng(store, sitzung.bestand);
      const m = planerBetrieb(mit, sitzung);
      if (!m || String(m.id) !== v.besitz.mandantId) return nein("vorschlag-unbekannt");
      if (LISTEN.get(v.id) !== v || v.zustand !== "offen") return nein("bereits-abgelehnt");
      if (!imBetrieb(m, benutzer)) return nein("benutzerkennung-fehlt");
      const heute = betriebstag(jetzt);
      const neuM = planerProtokoll(m, ablehnungsEintrag(v.aenderungen, kontext, benutzer, v.id), heute, false);
      if (!neuM) return nein("protokoll-voll");
      const w = await planerSchreiben(store, String(sitzung.bestand), mit, m, neuM, "Verbessern",
        (x) => istObjekt(x.einstellungen) && Array.isArray(x.einstellungen.modulprotokoll)
          && x.einstellungen.modulprotokoll.some((e) => istObjekt(e) && e.art === ERSETZEN_PROTOKOLL.abgelehnt && e.vorgang === v.id), sitzung);
      if (!w.ok) return nein(w.code);
      const anzahl = v.aenderungen.length;
      v.zustand = "abgelehnt";
      v.aenderungen = Object.freeze([]);
      LISTEN.delete(v.id);
      return { status: 200, ausgang: "erfolg", spur: `Verbessern abgelehnt: ${anzahl} Änderungen`, daten: { ok: true, geschrieben: true, abgelehnt: anzahl, etag: w.stand } };
    });
  } finally {
    v.laeuft = false;
  }
}

/**
 * POST /api/planer-verbessern-rueckgaengig-liste — die offenen Rückgängig-Datensätze der VERBESSERN-Übernahmen des eigenen Betriebs für einen Monat
 * (damit die Oberfläche nach dem Neuladen noch zurücknehmen kann; die Kennung `pu-…` wäre sonst verloren). NUR LESEN, nur die Rechte (wie die
 * Rücknahme selbst unabhängig von der Planer-Freigabe). Je Eintrag allein Kennung, Monat, Zahl der Änderungen, Zeitraum (Tage, ohne Personen),
 * letzter Tag der Rücknahme und `gesperrt`: null oder die feste Kennung der Sichtbarkeitssperre (T0: Beschäftigte sehen einen der Tage schon —
 * die Rücknahme würde abgelehnt; dieselbe Prüfung wie bei der Rücknahme selbst). Nie Person|Tag, Namen, Vorwerte oder Zeitpunkte. Datensätze des
 * Planvorschlags stehen nicht hier (eigene Liste), abgelaufene und abgeschlossene Monate auch nicht; unbrauchbare Datensätze werden nicht angeboten.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} e
 */
export async function verbessernRueckgaengigListe({ store, sitzung, rumpf, jetzt }) {
  if (!planerAktionErlaubt(sitzung)) return nein("keine-berechtigung");
  if (!rumpfNur(rumpf, ["ym"])) return nein("anfrage-ungueltig");
  if (typeof rumpf.ym !== "string" || !MONAT.test(rumpf.ym)) return nein("monat-ungueltig");
  const ym = rumpf.ym;
  let m;
  try {
    m = planerBetrieb(await bestandLesenStreng(store, sitzung.bestand), sitzung);
  } catch {
    return nein("pruefung-fehlgeschlagen");
  }
  if (!m) return nein("betrieb-unbekannt");
  const heute = betriebstag(jetzt);
  const TAG = /^\d{4}-\d{2}-\d{2}$/;
  const gilt = rueckgaengigFaellig(m, heute, { abgeschlossen: (x) => monatAbgeschlossen(m, x) }).rest;
  const eintraege = [];
  for (const s of gilt) {
    if (!istObjekt(s) || s.ym !== ym || s.art !== ERSETZEN_ART) continue;
    const tage = planerSatzTage(s);
    /* Je Änderung zwei Schlüssel (von und nach): ungerade Zahl, leer oder unlesbar → nicht anbieten (die Rücknahme würde ihn ohnehin ablehnen). */
    if (!tage.length || tage.length % 2 !== 0 || !tage.every((d) => TAG.test(d))) continue;
    const sortiert = [...tage].sort();
    /* P18-12: ein Entwurfs-Datensatz ist nur bei derselben Version frei; ein Datensatz ohne Ziel im Monat mit Version ist gesperrt. */
    const rz = rueckgaengigZiel(m, s);
    const sperre = "grund" in rz ? { grund: rz.grund } : rz.ziel ? null : planerSichtbarGrund(m, tage, heute, "rueckgaengig-ungueltig");
    eintraege.push({ am: String(s.am || ""), uebernahme: s.id, ym: s.ym, anzahl: tage.length / 2, von: sortiert[0], bis: sortiert[sortiert.length - 1],
      rueckgaengigBis: aufbewahrenBis(s.ym), gesperrt: sperre ? sperre.grund : null, ziel: s.ziel === ZIEL_ENTWURF ? "entwurf" : ZIEL_PLAN });
  }
  /* Neueste zuerst (die Zeit der Übernahme dient nur der Reihenfolge und geht nicht hinaus). */
  eintraege.sort((x, y) => y.am.localeCompare(x.am) || String(x.uebernahme).localeCompare(String(y.uebernahme)));
  return { status: 200, ausgang: "erfolg", spur: `Verbessern Rücknahme-Liste: ${eintraege.length} Einträge`,
    daten: { ok: true, ym, eintraege: eintraege.map((x) => ({ uebernahme: x.uebernahme, ym: x.ym, anzahl: x.anzahl, von: x.von, bis: x.bis, rueckgaengigBis: x.rueckgaengigBis,
      gesperrt: x.gesperrt, ziel: x.ziel })) } };
}

/**
 * Verteiler für daten.mjs.
 * @param {string} weg @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} e
 */
export function verbessernAktion(weg, e) {
  if (weg === "planer-verbessern") return verbessernVorschlag(e);
  if (weg === "planer-verbessern-uebernahme") return verbessernUebernahme(e);
  if (weg === "planer-verbessern-rueckgaengig") return verbessernRueckgaengig(e);
  if (weg === "planer-verbessern-ablehnen") return verbessernAblehnen(e);
  if (weg === "planer-verbessern-rueckgaengig-liste") return verbessernRueckgaengigListe(e);
  return Promise.resolve(nein("anfrage-ungueltig"));
}
