/* ==========================================================================
   PLANVORSCHLAG — SERVER-AKTION (WP-I7, Stufe 2): erzeugen → ansehen → Übernahme bestätigen → rückgängig

   Drei Wege (POST, server/funktionen/daten.mjs, Sitzung wie jeder Weg dort):
     /api/planer-vorschlag    { ym }                                → Vorschlag des eigenen Planers (planerEinstieg, Knopfdruck),
                                                                       serverseitig gehalten samt `basis` (vorschlagBasis). B-4 Schritt 2:
                                                                       Antwort 202 { auftragId }; gerechnet im Faden (planer-auftrag.mjs),
                                                                       der Datensatz unten steht im Auftrag (GET /api/planer-auftrag/<id>)
     /api/planer-uebernahme   { vorschlag, auswahl: [Index], bestaetigt } → ohne `bestaetigt: true` nur Prüfung (nichts geschrieben);
                                                                       mit: Patch auf `abweichungen` (und, für Springerdienste mit Einheit, die
                                                                       Tageszuordnung `einsatzbereiche` derselben Schlüssel), ein Schreibvorgang
     /api/planer-rueckgaengig { uebernahme, bestaetigt }            → ohne `bestaetigt: true` nur Prüfung; mit: Vorwerte zurück,
                                                                       Rückgängig-Datensatz entwertet (einmalig)

     /api/planer-rueckgaengig-liste { ym }                          → (Stufe 3, nur lesen) offene Rückgängig-Datensätze des Monats: Kennung, Zahl, Zeitraum, Frist;
                                                                       nur die Rechte, nie die Planer-Freigabe (C-4)

   Verbindlich (Review #612, Verdrahtungsliste in docs/acc45/WP-I7-nachweis.md):
   - Der Client schickt nur Kennungen und Indizes — nie `gesetzt`, `basis`, Patch, `freigabe`, `rolle`, `demo`. Unbekannte Felder im
     Rumpf: 400 `anfrage-ungueltig` (keine Übernahme von Feldern aus dem Rumpf).
   - `kontext` nur hier gebaut: `rolle` = Rolle der Sitzung (wirksame Rolle aus daten.mjs, „kunde“ bleibt „kunde“, keine Abbildung auf
     Leitung), `demo` = echtes Boolean (`sitzung.demo === true`), `jetzt` = Serveruhr (ISO), `freigabe` = PLANER_AN (AN seit 30.11.2026),
     `bestaetigt` nur aus dem ausdrücklichen Feld der Übernahme/Rücknahme.
   - Planer nicht freigegeben (Notschalter PLANER_AN = false): `planer-nicht-freigegeben`, VOR jedem Lesen, Rechnen oder Schreiben. Rückgängig braucht nur
     die Rechte (C-4: stellt nur den Menschenstand her).
   - Sichtbarkeitssperre (WP-I7 T0, Betreiberentscheidung 2026-11-28 b): Vorschlag, Übernahme und Rücknahme ändern keinen künftigen Tag, den
     Beschäftigte schon sehen — `monat-veroeffentlicht` (Hinweis `entwurfsweg`) bzw. `plan-sichtbar` (Betrieb ohne Planfreigabe, Hinweis
     `planfreigabe`); unlesbare Freigabedaten `betrieb-ungueltig`. Dieselbe Prüfung wie der Verbessern-Weg (sichtbarGrund), nach Rolle, Besitz
     und Mandant, nichts gerechnet oder geschrieben.
   - Übernahme nie über zusammenfuehren / PUT /api/bestand / anheftenZusammen: Rohstand unter der Raumsperre lesen, uebernahmeAnwenden auf
     genau diesem Stand, patchAnwenden allein auf `abweichungen` (samt Tageszuordnung derselben Schlüssel), dann EIN bestandSchreiben mit erwartetem Stand (Journal: alles oder
     nichts) — Patch, Änderungseinträge, Modulprotokoll und Rückgängig-Datensatz zusammen. 409 bei Konflikt; der nächste Versuch rechnet
     aus dem frisch gelesenen Stand neu (nie ein alter Patch auf neuem Stand).
   - Erfüllungsbericht (WP-I8): Die Antwort von /api/planer-vorschlag trägt zusätzlich `bericht` (erfuellungsbericht zum selben Ergebnis, nur Kennungen und Zahlen,
     Positivliste) oder `bericht: null` mit `berichtGrund`; er wird nur in der Antwort geliefert (nicht am Server gehalten), kommt nie vom Client und ändert nichts an der Übernahme.
   - Mitteilungen an Beschäftigte: keine (`versandt: false`; Betreiberentscheidung offen).
   - Antworten ohne Personennamen; Fehler als feste Kennungen (`code`).
   Vorschläge liegen nur im Arbeitsspeicher (wie die Importvorgänge, import/vorgaenge.mjs; genau ein Prozess je Ablage,
   prozesssperre.mjs): gebunden an Raum, Betrieb, Person/Rolle und Monat, höchstens VORSCHLAG_FRIST.hoechstMs. Ein Neustart verwirft sie —
   übernommen wurde dann nichts. Die Rückgängig-Daten liegen am Betrieb (planer-rueckgaengig.mjs).
   ========================================================================== */
import { randomBytes } from "node:crypto";
import { PLANER_AN } from "./engine/planer.mjs";
import { auftragStarten, bestandZuGrossFuerAuftrag, uebernahmeImPoolRechnen } from "./planer-auftrag.mjs";
import { erfuellungsbericht, BERICHT_RANGFOLGE, BERICHT_GRENZE } from "./engine/erfuellungsbericht.mjs";
import { WEGE_MAX } from "./engine/luckenursache.mjs";
import { VORGABEN_WIRKUNG_GRENZE } from "./vorgaben.mjs";
import { vorschlagBasis, rueckgaengigPruefen, rueckgaengigAnwenden, patchAnwenden, darfUebernehmen,
  UEBERNAHME_GRENZE } from "./engine/planer-uebernahme.mjs";
import { mitTagesdatum } from "./engine/zeit.mjs";
import { besetzung } from "./engine/plan.mjs";
import { fachkraftQuoteDienste, fachkraftQuoteLuecke } from "./engine/befunde.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { nachgeben } from "./nachgeben.mjs";
import { eigenerMandant } from "./rechte.mjs";
import { modulprotokollFaellig, modulprotokollUeberGrenze } from "./branchenmodule.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { freigegebeneMonate, planFreigabeAktiv, istEntwurfstag } from "./planfreigabe.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { RUECKGAENGIG_FELD, RUECKGAENGIG_GRENZE, RUECKGAENGIG_ID, aufbewahrenBis, rueckgaengigFaellig, rueckgaengigListe } from "./planer-rueckgaengig.mjs";
import { entwurfsziel, entwurfVorbereiten, patchInEntwurf, rueckgaengigZiel, entwurfHashVon, KI_HERKUNFT, ZIEL_ENTWURF } from "./planer-entwurfsziel.mjs";
import { personDerSitzung } from "./platzhalter.mjs";
import { planerRechenstandAus } from "./planer-berichtigung.mjs";
import { modulBerichtigungAn, berichtWunschAn, kiNotschalterGreift } from "./schalter.mjs";
import { kiBetriebsEntscheidung } from "./ki-steuerung.mjs";
import { PLANERTEXT_AN, vorschlagText } from "./planer-erklaerung.mjs";

/** Die Wege dieser Aktion (Pfad nach „/api/“). */
export const PLANER_WEGE = Object.freeze(["planer-vorschlag", "planer-uebernahme", "planer-rueckgaengig", "planer-rueckgaengig-liste"]);
/** Höchstdauer eines Vorschlags (Arbeitsspeicher): 24 h — ein Planungstag; jede Änderung am Betrieb macht ihn ohnehin ungültig (basis). */
export const VORSCHLAG_FRIST = Object.freeze({ hoechstMs: 24 * 60 * 60 * 1000 });
/** Grenzen der gehaltenen Vorschläge (Arbeitsspeicher). Je Besitzer (Raum, Betrieb, Person bzw. Rolle ohne Person): höchstens jeBesitzer;
    ein neuer Vorschlag verdrängt bei Überschreitung den ÄLTESTEN desselben Besitzers (nie einen laufenden, nie einen fremden). Je Person und Monat
    ersetzt ein neuer ohnehin den alten. Alle übrigen Grenzen weisen nur ab (429) und verdrängen nie über Besitzer hinweg; sie schützen den Speicher
    (rund 250 Byte je Einteilung):
    - jeRaum: Zahl der Vorschläge je (Raum, Betrieb); jeRaumEintraege: Summe ihrer Einteilungen (10000, also etwa 2,5 MB). Ein Vorschlag darf bis
      UEBERNAHME_GRENZE.eintraege (2000) Einteilungen haben; die Größengrenze je Raum verhindert, dass wenige große Vorschläge eines Raums die
      globale Grenze füllen und andere Betriebe sperren.
    - gesamtEintraege: Summe aller Einteilungen (100000, etwa 25 MB) — das ist die engere globale Grenze; gesamt (2000 Vorschläge) greift erst bei
      sehr kleinen Vorschlägen (im Mittel höchstens 50 Einteilungen). Bei 10000 je Raum füllen erst zehn Räume mit Höchstlast die globale Grenze. */
export const VORSCHLAG_HOECHST = Object.freeze({ jeBesitzer: 5, jeRaum: 30, jeRaumEintraege: 10000, gesamt: 2000, gesamtEintraege: 100000 });
/** Drosselung schwerer Übernahme-Prüfungen (R2, analog VERBESSERN_PAUSE): ab `abMs` Dauer folgt für den Raum eine Pause von `faktor` mal
    der Dauer. Die Bestätigung einer eben geprüften Auswahl und die bestätigte Rücknahme bleiben frei. `uebernahmePruefen` und
    `uebernahmeAnwenden` laufen über den bestehenden Rechenpool (`uebernahmeImPoolRechnen`, `planer-auftrag.mjs` / `planer-rechenworker.mjs`)
    mit synchronem Rückfall bei deaktiviertem/ausgelastetem/geschlossenem Pool oder unwirksamer Speichergrenze; `uebernahmeAusfuehren` gibt an den
    Phasengrenzen davor und danach über `nachgeben()` (`setImmediate`) je eine Runde der Ereignisschleife frei — bei vollständig erhaltener
    Atomizität unter `unterRaumsperre` und `erwarteterStand`. */
export const UEBERNAHME_PAUSE = Object.freeze({ abMs: 250, faktor: 4 });
/** Räume mit anstehender reiner Übernahme-Prüfung; Ende der Pause je Raum (performance.now). */
const PRUEFT = new Set(), PAUSE = new Map();

/** Nur für Prüfungen (Fehler- und Konfliktinjektion). Wirkt ausschließlich unter vitest (process.env.VITEST); im Betrieb wird es nie
    gelesen, auch wenn jemand es setzt. `freigabe` gibt es bewusst nicht. */
export const _pruefhaken = Object.seal({ ablage: null, vorSchreiben: null, nachlesen: null, hoechst: null, bericht: null, erklaerung: null, dauerMs: null, vorLesen: null });
const KEINE_HAKEN = Object.freeze({ ablage: null, vorSchreiben: null, nachlesen: null, hoechst: null, bericht: null, erklaerung: null, dauerMs: null, vorLesen: null });
const haken = () => (typeof process !== "undefined" && process.env && process.env.VITEST ? _pruefhaken : KEINE_HAKEN);

const pausiert = (raum) => {
  if ((PAUSE.get(raum) || 0) > performance.now()) return true;
  PAUSE.delete(raum);
  return false;
};
/** Im Rechenpool (oder Rückfall) rechnen und die Pause des Raums nach der Dauer setzen (analog VERBESSERN_PAUSE). */
async function gemessen(raum, f) {
  const t = performance.now();
  try { return await f(); } finally {
    const ms = haken().dauerMs ?? performance.now() - t;
    if (ms >= UEBERNAHME_PAUSE.abMs) PAUSE.set(raum, performance.now() + UEBERNAHME_PAUSE.faktor * ms);
  }
}

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const VORSCHLAG_ID = /^pv-[0-9a-f]{32}$/;
/** PLANER_AN — ausschließlich der Schalter im Code (AN seit 30.11.2026; false = Notschalter). Nie aus der Anfrage. */
const planerFrei = () => /** @type {boolean} */ (PLANER_AN) === true;

/** Statuscode je Kennung (Fehlertexte kommen später aus der Oberfläche). */
const STATUS = Object.freeze({
  "anfrage-ungueltig": 400, "monat-ungueltig": 400, "auswahl-ungueltig": 400, "auswahl-leer": 400, "auswahl-doppelt": 400,
  "auswahl-nicht-im-vorschlag": 400, "auswahl-zu-gross": 413, "vorschlag-zu-gross": 413, "planer-bestand-zu-gross": 413,
  "keine-berechtigung": 403,
  "vorschlag-unbekannt": 404, "rueckgaengig-unbekannt": 404, "betrieb-unbekannt": 404,
  "vorschlag-abgelaufen": 410, "rueckgaengig-abgelaufen": 410,
  "eintrag-abgelehnt": 422, "nachpruefung-nicht-bestanden": 422, "nicht-planungsreif": 422, "vorschlag-ungueltig": 422,
  "rueckgaengig-ungueltig": 422, "betrieb-ungueltig": 422, "bestand-grenze": 422,
  "zu-viele-vorschlaege": 429, "planer-ausgelastet": 429, "pruefung-kurz-warten": 429,
  "pruefung-fehlgeschlagen": 500, "anwendung-fehlgeschlagen": 500, "schreiben-unklar": 500,
  "schreiben-fehlgeschlagen": 503, "planer-geschlossen": 503,
  /* Zustand (409): Planer-Freigabe und -Schalter, Zeit/Abschluss, Mehrfachklick, Konflikt, Grenze des Protokolls. */
  "planer-nicht-freigegeben": 409, "planer-pausiert": 409, "planer-im-betrieb-aus": 409, "vergangen": 409, "monat-abgeschlossen": 409,
  "monat-veroeffentlicht": 409, "plan-sichtbar": 409, "benutzerkennung-fehlt": 409, "entwurf-unstimmig": 409,
  "bereits-uebernommen": 409, "uebernahme-laeuft": 409, "seit-vorschlag-geaendert": 409, "konflikt": 409, "protokoll-voll": 409,
  "bereits-rueckgaengig": 409, "seit-uebernahme-geaendert": 409, "bestaetigung-fehlt": 409, "anheftungen-unlesbar": 409, "zeit-ungueltig": 409,
});
/** Unbekannte Kennung (aus dem Kern neu hinzugekommen): 409 — nie Erfolg. */
const statusVon = (code) => STATUS[code] || 409;
/** Absage: nur Kennung (und bei Einträgen Index + Kennung, nie Person|Tag oder Namen). */
const nein = (code, mehr = {}) => ({ status: statusVon(code), ausgang: "abgewiesen", spur: `Planvorschlag: ${code}`,
  daten: { ok: false, code, fehler: code, ...mehr } });
const abgelehntAus = (r) => (Array.isArray(r.abgelehnt) ? { abgelehnt: r.abgelehnt.map((a) => ({ index: a.index, grund: a.grund, ...(Array.isArray(a.regeln) ? { regeln: a.regeln } : {}) })) } : {});

/** Rumpf: einfaches Objekt nur mit den genannten Feldern. */
const rumpfNur = (rumpf, felder) => istObjekt(rumpf) && Object.keys(rumpf).every((k) => felder.includes(k));

/**
 * Der Kontext der Übernahme-Logik — nur hier, nur aus Sitzung, Serveruhr und Schalter. Kein Feld aus der Anfrage außer `bestaetigt`
 * (ausdrücklich true), und auch das nur für Übernahme und Rücknahme.
 * @param {any} sitzung @param {Date} jetzt @param {boolean} [bestaetigt]
 */
export function kontextAus(sitzung, jetzt, bestaetigt = false) {
  return Object.freeze({ rolle: istObjekt(sitzung) && typeof sitzung.rolle === "string" ? sitzung.rolle : "", demo: istObjekt(sitzung) && sitzung.demo === true,
    jetzt: jetzt.toISOString(), freigabe: planerFrei(), bestaetigt: bestaetigt === true });
}

/** Darf diese Sitzung die Wege überhaupt nutzen? Leitung/Planung mit plan.edit.all, nie Demo, Sicherungsschlüssel, Intelligence-, Platzhalter- oder Support-Sitzung. */
export function planerAktionErlaubt(sitzung) {
  return istObjekt(sitzung) && sitzung.nurSicherung !== true && sitzung.intelligence !== true
    && sitzung.platzhalter !== true && sitzung.support !== true
    && darfUebernehmen(kontextAus(sitzung, new Date(0)));
}

/* --------------------------- Vorschläge (Arbeitsspeicher) --------------------------- */
/** @type {Map<string, any>} */
const VORSCHLAEGE = new Map();
/** Wem gehört ein Vorschlag? Aus der Sitzung, nie aus dem Rumpf. */
function besitzAus(sitzung, mandantId) {
  return Object.freeze({ raum: String(sitzung.bestand), mandantId: String(mandantId),
    wer: sitzung.person !== null && sitzung.person !== undefined ? `p:${sitzung.person}` : `r:${sitzung.rolle}` });
}
const gleicherBesitz = (a, b) => a.raum === b.raum && a.mandantId === b.mandantId && a.wer === b.wer;

/** Abgelaufene Vorschläge und abgelaufene Raum-Pausen löschen. */
export function vorschlaegeAufraeumen(jetztMs = Date.now()) {
  for (const [id, v] of VORSCHLAEGE) if (jetztMs > v.gueltigBisMs) VORSCHLAEGE.delete(id);
  const jetztPerf = performance.now();
  for (const [raum, bis] of PAUSE) if (bis <= jetztPerf) PAUSE.delete(raum);
}

/** Den Vorschlag holen — nur für den Besitzer. { v } oder { code }. */
function vorschlagHolen(id, besitz, jetztMs) {
  if (typeof id !== "string" || !VORSCHLAG_ID.test(id)) return { code: "anfrage-ungueltig" };
  const v = VORSCHLAEGE.get(id);
  if (!v || !gleicherBesitz(v.besitz, besitz)) return { code: "vorschlag-unbekannt" };
  if (jetztMs > v.gueltigBisMs) { VORSCHLAEGE.delete(id); return { code: "vorschlag-abgelaufen" }; }
  return { v };
}

/** Die Grenzen: im Betrieb immer VORSCHLAG_HOECHST (der Haken wirkt nur unter vitest). */
const grenzen = () => haken().hoechst || VORSCHLAG_HOECHST;
/** Zahl der Einteilungen eines gehaltenen Vorschlags (übernommene halten keine mehr). */
const groesse = (v) => (v.vorschlag && Array.isArray(v.vorschlag.gesetzt) ? v.vorschlag.gesetzt.length : 0);

/** Nur für Prüfungen. */
export const _vorschlaege = { anzahl: () => VORSCHLAEGE.size, leeren: () => { VORSCHLAEGE.clear(); PAUSE.clear(); }, roh: (id) => VORSCHLAEGE.get(id) || null };

/* Alle 10 Minuten aufräumen, auch ohne Zugriff (unref: hält den Prozess nicht am Leben). */
setInterval(() => vorschlaegeAufraeumen(), 10 * 60 * 1000).unref();

/* ------------------------------------- Hilfen ------------------------------------- */
/**
 * W98 (Betreiberauftrag Nr. 15): der Stand, mit dem Planer, Verbessern und Übernahme rechnen — mit CENTRIC_BERICHTIGUNG_NACHTRAG die
 * wirkenden Nachträge nach Art. 16 in `postenPlan`/`bereichsPlan` (wie die Anzeige), sonst derselbe Betrieb. Nur zum Rechnen: geschrieben
 * wird auf den Rohstand (`m` bzw. `ev.roh`). `nachtraege` bindet Vorschlag und Liste an den Stand der Nachträge (planer-berichtigung.mjs).
 * @param {any} m @returns {{ m: any, nachtraege: string | null }}
 */
export const planerRechenstand = (m) => planerRechenstandAus(m, { an: modulBerichtigungAn() });

/** Den eigenen Betrieb aus dem Rohstand (nie die Sicht). */
function eigener(mit, sitzung) {
  const m = mit && mit.bestand ? eigenerMandant(mit.bestand, sitzung) : null;
  return istObjekt(m) && (typeof m.id === "string" || typeof m.id === "number") ? m : null;
}
/** Modulprotokoll anhängen (Grenze wie anheften.mjs). `immer`: auch über der Grenze (Rücknahme geht immer). null = Grenze erreicht. */
function mitProtokoll(m, eintrag, heute, immer) {
  const einst = istObjekt(m.einstellungen) ? m.einstellungen : {};
  let bisher = Array.isArray(einst.modulprotokoll) ? einst.modulprotokoll : [];
  if (modulprotokollUeberGrenze(bisher, [eintrag], "Rückgängig")) bisher = modulprotokollFaellig({ einstellungen: { modulprotokoll: bisher } }, heute).rest;
  if (modulprotokollUeberGrenze(bisher, [eintrag], "Rückgängig") && !immer) return null;
  return { ...m, einstellungen: { ...einst, modulprotokoll: [...bisher, eintrag] } };
}
/** Änderungseinträge anhängen. */
const mitAenderungen = (m, neu) => ({ ...m, aenderungen: [...(Array.isArray(m.aenderungen) ? m.aenderungen : []), ...neu] });
/** Unterbesetzung nach einer Rücknahme (vorhandene Besetzungslogik, ohne Personen): je betroffenem Tag und Dienst die Lücke.
    Mit wirkender Fachkraftquote (befunde.mjs fachkraftQuoteDienste) zählt auch eine verfehlte Quote bei voller Kopfzahl als Lücke:
    `quoteFehlt` nennt die fehlenden Fachkräfte (nur dann im Eintrag; ohne wirkende Quote ist das Ergebnis wie bisher). */
function unterbesetztNach(m, eintraege, heute) {
  try {
    return mitTagesdatum(heute, () => {
      const aus = [];
      const gesehen = new Set();
      const quote = fachkraftQuoteDienste(m);
      const besByTag = new Map();
      for (const e of eintraege) {
        const datum = e.schluessel.slice(-10);
        const k = `${datum}|${e.nachher}`;
        if (gesehen.has(k)) continue;
        gesehen.add(k);
        let tagBes = besByTag.get(datum);
        if (!tagBes) { tagBes = besetzung(m, datum); besByTag.set(datum, tagBes); }
        const b = tagBes[e.nachher];
        const quoteFehlt = b && quote.size ? fachkraftQuoteLuecke(m, b, quote.get(e.nachher)) : 0;
        if (b && (b.diff < 0 || b.qualFehlt || quoteFehlt > 0)) aus.push({ datum, dienstId: e.nachher, fehlt: Math.max(0, -b.diff), qualFehlt: !!b.qualFehlt, ...(quoteFehlt > 0 ? { quoteFehlt } : {}) });
      }
      return aus.sort((a, b) => a.datum.localeCompare(b.datum) || String(a.dienstId).localeCompare(String(b.dienstId)));
    });
  } catch {
    return null;   // nicht bewertbar: nie „keine Lücke“ behaupten
  }
}

/**
 * Schreiben unter der Sperre: EIN bestandSchreiben mit erwartetem Stand. Bei einer Ausnahme: frisch nachlesen, ob der Datensatz
 * `merkmal(m)` festgeschrieben ist (Journal) — dann gilt es als geschrieben.
 */
async function schreiben(storeRoh, raum, mit, mandantAlt, mandantNeu, durch, merkmal, sitzung) {
  const h = haken();
  const store = h.ablage ? h.ablage(storeRoh) : storeRoh;
  const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === mandantAlt ? mandantNeu : x)) };
  const form = pruefeGestalt(neu, { vorher: mit.bestand });
  if (!form.ok) return { code: "bestand-grenze" };
  if (h.vorSchreiben) await h.vorSchreiben({ store: storeRoh, raum });
  try {
    const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch });
    return erg.ok ? { ok: true, stand: erg.stand || null } : { code: "konflikt" };
  } catch {
    try {
      const nach = await bestandLesenStreng(h.nachlesen ? h.nachlesen(storeRoh) : storeRoh, raum);
      const m = eigener(nach, sitzung);
      if (m && String(m.id) === String(mandantAlt.id) && merkmal(m)) return { ok: true, stand: nach.stand || null };
      return { code: "schreiben-fehlgeschlagen" };
    } catch {
      return { code: "schreiben-unklar" };
    }
  }
}

/**
 * SICHTBARKEITSSPERRE (Betreiberentscheidung 2026-11-28 b; WP-I7 T0): Intelligence ändert nie still, was Beschäftigte schon sehen. Die EINE
 * Prüfung für Planvorschlag (Vorschlag, Übernahme, Rücknahme) und Verbessern (planer-verbessern-aktion.mjs) — bis zur Trennung von Entwurf und
 * veröffentlichtem Stand (Option C, genehmigt, nicht umgesetzt) fail closed. Grundlage ist dieselbe Entscheidung wie für die Sicht der
 * Beschäftigten (planfreigabe.mjs istEntwurfstag): ein Tag nach heute ist nur Entwurf, wenn die Planfreigabe im Betrieb wirkt (Pflicht oder
 * mindestens ein freigegebener Monat) UND sein Monat nicht freigegeben ist. Tagesgenau; Tage bis heute zählen nicht (die sperrt „vergangen“).
 * Fail closed: `freigaben` vorhanden, aber kein einfaches Objekt (unlesbar) → `betrieb-ungueltig`; ein Tag, der kein JJJJ-MM-TT ist → `ungueltig`
 * (Vorgabe `betrieb-ungueltig`; die Rücknahme nennt `rueckgaengig-ungueltig`); ungültiges `heute` → `zeit-ungueltig`.
 * Die Absage trägt nur die Kennung und einen festen Hinweis (nie Tag, Monat, Person oder Freigabedaten). Aufrufen erst NACH Rolle, Besitz und
 * Mandant (die Kennung verrät sonst den Freigabestand eines fremden Betriebs).
 * @param {any} m Betrieb (Rohstand) @param {string[]} tage betroffene Tage JJJJ-MM-TT @param {string} heute Betriebstag
 * @param {string} [ungueltig] Kennung für einen unlesbaren Tag
 * @returns {null | { grund: string, hinweis?: string }} null = alle Tage sind Entwurf
 */
function sichtbarGrund(m, tage, heute, ungueltig = "betrieb-ungueltig") {
  if (typeof heute !== "string" || !TAGMUSTER.test(heute)) return { grund: "zeit-ungueltig" };
  if (!istObjekt(m) || !Array.isArray(tage)) return { grund: "betrieb-ungueltig" };
  if (hat(m, "freigaben") && m.freigaben !== undefined && m.freigaben !== null && !istObjekt(m.freigaben)) return { grund: "betrieb-ungueltig" };
  if (!planFreigabeAktiv(m)) return { grund: "plan-sichtbar", hinweis: "planfreigabe" };
  for (const d of tage) {
    if (typeof d !== "string" || !TAGMUSTER.test(d)) return { grund: ungueltig };
    if (d > heute && !istEntwurfstag(m, d, heute))
      return freigegebeneMonate(m).has(d.slice(0, 7)) ? { grund: "monat-veroeffentlicht", hinweis: "entwurfsweg" } : { grund: "plan-sichtbar", hinweis: "planfreigabe" };
  }
  return null;
}
/** Absage dieses Wegs zur Sichtbarkeitssperre, oder null. */
const sichtbarAbsage = (m, tage, heute, ungueltig) => {
  const g = sichtbarGrund(m, tage, heute, ungueltig);
  return g ? nein(g.grund, g.hinweis ? { hinweis: g.hinweis } : {}) : null;
};
/** Alle Tage eines Monats JJJJ-MM. */
const tageDes = (ym) => { const n = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate(); return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`); };
/** Tage der Einträge eines Rückgängig-Datensatzes (Schlüssel „Person|JJJJ-MM-TT“); unlesbar bleibt unlesbar (die Sperre lehnt ab). */
const tageDesSatzes = (satz) => (istObjekt(satz) && Array.isArray(satz.eintraege) ? satz.eintraege : [null]).map((e) => (istObjekt(e) && typeof e.schluessel === "string" ? e.schluessel.slice(-10) : ""));

/* Gemeinsame Hilfen für den Verbessern-Weg (WP-I9 PR-B, server/lib/planer-verbessern-aktion.mjs): dasselbe Schreiben (EIN bestandSchreiben mit
   erwartetem Stand, Nachlesen bei Ausnahme), dasselbe Modulprotokoll, dieselben Änderungseinträge und dieselbe Sichtbarkeitssperre — kein zweiter
   Mechanismus. */
export { schreiben as planerSchreiben, mitProtokoll as planerProtokoll, mitAenderungen as planerAenderungen, eigener as planerBetrieb, unterbesetztNach as planerUnterbesetzt,
  sichtbarGrund as planerSichtbarGrund, tageDes as planerMonatstage, tageDesSatzes as planerSatzTage };

/* ------------------------------ Erfüllungsbericht (WP-I8) ------------------------------ */
/** Die festen Kennungen, wenn es keinen Bericht gibt (die Oberfläche setzt den Text; nie ein Fehlertext des Kerns). */
/** Erlaubte Schlüssel der Varianten neben dem Vorschlag selbst (Plan 7.4; planer.mjs VARIANTEN_SCHLUESSEL). */
const VARIANTEN_ERLAUBT = Object.freeze(["wunschnah", "stabil"]);
export const BERICHT_FEHLER = Object.freeze(["aufwand", "ergebnis_passt_nicht", "fehler", "bericht_ungueltig"]);

/* Schema der Antwort: Typ JE SCHLÜSSEL (nicht nur Schlüsselliste). Zählwerte sind ganze Zahlen ≥ 0, nie Listen (der Kern hält Personen-Kennungen als Listen
   vor und macht daraus Zahlen); Listen stehen nur unter den dafür vorgesehenen Schlüsseln mit fester Höchstlänge; Zeichenketten sind Kennungen nach Muster,
   Dienst- und Qualifikationskennungen müssen im Bestand des Betriebs stehen. Abgeglichen mit der Berichtsform von erfuellungsbericht.mjs. */
const KENNUNG = /^[A-Za-z0-9_.-]{1,64}$/;
const TAGMUSTER = /^\d{4}-\d{2}-\d{2}$/;
const TYP = Object.freeze({ zahl: "zahl", zahlNull: "zahlNull", mass: "mass", massNull: "massNull", wahr: "wahr", kennung: "kennung", kennungNull: "kennungNull",
  tag: "tag", dienst: "dienst", qual: "qual", leer: "leer" });
const O = (felder) => ({ felder });
const L = (el, max) => ({ el, max });
const J = (je) => ({ je });
const SCH_PROBLEM = O({ kategorie: TYP.kennung, status: TYP.kennung });
const SCH_VORGABE = O({ vorgabeId: TYP.kennungNull, staerke: TYP.kennungNull, groesse: TYP.kennungNull, status: TYP.kennung, grund: TYP.kennung, maxAbweichung: TYP.massNull,
  spannweite: TYP.massNull, ueberschreitung: TYP.massNull, kleineGruppe: TYP.wahr, personen: TYP.zahl, nichtBewertbar: TYP.zahl, ausserhalb: TYP.zahl,
  erfuellt: TYP.zahlNull, nichtErfuellt: TYP.zahlNull, unbekannt: TYP.zahlNull });   // Wunschvorgaben (CENTRIC_BERICHT_WUNSCH)
/* Tageswünsche der Beschäftigten (erfuellungsbericht.mjs tageswunschAngabe): nur Zählwerte über den Betrieb, null unter der Mindestgruppe. */
const SCH_WUNSCHART = O({ erfuellt: TYP.zahlNull, nichtErfuellt: TYP.zahlNull, unbekannt: TYP.zahlNull });
const SCH_TAGESWUENSCHE = O({ status: TYP.kennung, grund: TYP.kennung, personen: TYP.zahl, kleineGruppe: TYP.wahr, erfuellt: TYP.zahlNull, nichtErfuellt: TYP.zahlNull,
  unbekannt: TYP.zahlNull, moechte: SCH_WUNSCHART, lieberNicht: SCH_WUNSCHART });
const SCH_KATEGORIE = O({ tageswuensche: SCH_TAGESWUENSCHE, kategorie: TYP.kennung, rang: TYP.zahl, umfang: TYP.kennung, bestandGeprueft: TYP.wahr, geprueft: TYP.zahl, verletzt: TYP.zahl,
  vorgaben: J((x) => (Array.isArray(x) ? L(SCH_VORGABE, VORGABEN_WIRKUNG_GRENZE.aktive) : TYP.zahl)), status: TYP.kennung, grund: TYP.kennung, aussage: TYP.kennung,
  stellen: TYP.zahl, offen: TYP.zahl, voll: TYP.zahl, bedarf: TYP.zahl, fehlt: TYP.zahl, bedarfOffen: TYP.zahl, nachgelagert: TYP.wahr, summeUeberschreitung: TYP.massNull,
  erfuellt: TYP.zahl, nichtBewertbar: TYP.zahl });
const SCH_WEG = O({ regeln: L(TYP.kennung, 20), personen: TYP.zahl, deckt: TYP.zahl });
const FEHLENDE_QUAL_MAX = 50;
const SCH_KONFLIKT = O({ datum: TYP.tag, dienstId: TYP.dienst, art: TYP.kennung, fehlt: TYP.zahl, qualFehlt: TYP.wahr, quoteFehlt: TYP.wahr, bedarfOffen: TYP.wahr, ursache: TYP.kennung, regeln: L(TYP.kennung, 20),
  grund: TYP.kennung, vorgabenUnvollstaendig: TYP.wahr, wegeStatus: TYP.kennung, wege: L(SCH_WEG, WEGE_MAX),
  fehlendeQualifikationen: L(O({ qid: TYP.qual, noetig: TYP.zahl, ist: TYP.zahl }), FEHLENDE_QUAL_MAX) });
const SCH_BERICHT = O({ ok: TYP.wahr, ym: TYP.kennung, startwert: TYP.zahlNull, massgeblich: SCH_PROBLEM, erstesProblem: J((x) => (x === null ? TYP.leer : SCH_PROBLEM)),
  zusammenfassung: O({
    kategorien: O({ erfuellt: TYP.zahl, erfuelltImVorschlag: TYP.zahl, verletzt: TYP.zahl, offen: TYP.zahl, nichtBewertbar: TYP.zahl }),
    stellen: O({ gesamt: TYP.zahl, voll: TYP.zahl, offen: TYP.zahl, bedarfOffen: TYP.zahl }), qualifikation: O({ stellen: TYP.zahl, offen: TYP.zahl }),
    eigeneEinteilungen: TYP.zahl, getauscht: TYP.zahl,
    einheiten: O({ fehlt: TYP.zahl, ueber: TYP.zahl, quoteFehlt: TYP.zahl, springerOhneZuordnung: TYP.zahl, netto: TYP.zahl, springerZugeordnet: TYP.zahl }), kapazitaet: O({ fehltVorher: TYP.zahl, bisSoll: TYP.zahl, hoechstens: TYP.zahl }),
    mehrarbeit: O({ dienste: TYP.zahl, quelle: TYP.kennung, kontoGrenze: TYP.massNull, kontoGekuerzt: TYP.zahl,
      kontoArt: TYP.kennung, kontoWarnschwelle: TYP.mass, kontoUeberWarnung: TYP.zahl }),
    vorgabenNichtImPlan: L(O({ vorgabeId: TYP.kennung, regelart: TYP.kennung, staerke: TYP.kennung, grund: TYP.kennung }), VORGABEN_WIRKUNG_GRENZE.aktive),
    konflikte: O({ gesamt: TYP.zahl, gelistet: TYP.zahl, abgeschnitten: TYP.wahr, mitWegen: TYP.zahl, wegeUnvollstaendig: TYP.zahl, ursacheUnvollstaendig: TYP.zahl }) }),
  kategorien: L(SCH_KATEGORIE, BERICHT_RANGFOLGE.length), konflikte: L(SCH_KONFLIKT, BERICHT_GRENZE.konflikte) });
/** Obergrenze der Knoten (Werte, Listen, Objekte) eines Berichts, aus den Obergrenzen des Kerns abgeleitet: je Konflikt 10 Werte, 20 Regeln, 50 fehlende Qualifikationen
    mit je 4 Knoten, höchstens WEGE_MAX Wege mit je 24 Knoten; dazu Kategorien (7 × 25 Knoten, höchstens 50 Verteilungsvorgaben mit je 14), die Zählwerte der Tageswünsche (16) und die Zusammenfassung. */
const KNOTEN_JE_KONFLIKT = 10 + (1 + 20) + (1 + FEHLENDE_QUAL_MAX * 4) + (1 + WEGE_MAX * 24) + 1;
export const BERICHT_KNOTEN_MAX = BERICHT_GRENZE.konflikte * KNOTEN_JE_KONFLIKT + BERICHT_RANGFOLGE.length * 25 + VORGABEN_WIRKUNG_GRENZE.aktive * 14 * 2 + VORGABEN_WIRKUNG_GRENZE.aktive * 5 + 100 + 16;

/** Kopie von `x` nach Schema `s`, oder undefined (ungültig). Zählt die Knoten; über der Grenze ctx.zuGross. @param {any} s @param {any} x @param {any} ctx */
function berichtKopie(s, x, ctx) {
  if (++ctx.n > ctx.max) { ctx.zuGross = true; return undefined; }
  if (typeof s === "string") {
    switch (s) {
      case TYP.zahl: return Number.isInteger(x) && x >= 0 ? x : undefined;
      case TYP.zahlNull: return x === null ? null : Number.isInteger(x) && x >= 0 ? x : undefined;
      case TYP.mass: return typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : undefined;
      case TYP.massNull: return x === null ? null : typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : undefined;
      case TYP.wahr: return typeof x === "boolean" ? x : undefined;
      case TYP.kennung: return typeof x === "string" && KENNUNG.test(x) ? x : undefined;
      case TYP.kennungNull: return x === null ? null : typeof x === "string" && KENNUNG.test(x) ? x : undefined;
      case TYP.tag: return typeof x === "string" && TAGMUSTER.test(x) ? x : undefined;
      case TYP.dienst: return (typeof x === "string" || typeof x === "number") && ctx.dienste.has(String(x)) ? x : undefined;
      case TYP.qual: return (typeof x === "string" || typeof x === "number") && ctx.quals.has(String(x)) ? x : undefined;
      case TYP.leer: return x === null ? null : undefined;
      default: return undefined;
    }
  }
  if (s.je) { ctx.n--; return berichtKopie(s.je(x), x, ctx); }
  if (s.el !== undefined) {
    if (!Array.isArray(x) || x.length > s.max) return undefined;
    const aus = [];
    for (const y of x) { const k = berichtKopie(s.el, y, ctx); if (k === undefined) return undefined; aus.push(k); }
    return aus;
  }
  if (!istObjekt(x)) return undefined;
  const aus = {};
  for (const [k, y] of Object.entries(x)) {
    if (!hat(s.felder, k)) return undefined;
    const w = berichtKopie(s.felder[k], y, ctx);
    if (w === undefined) return undefined;
    aus[k] = w;
  }
  return aus;
}

/**
 * Der Erfüllungsbericht (server/lib/engine/erfuellungsbericht.mjs) zum soeben berechneten Vorschlag, für die Antwort: Kennungen und Zahlen,
 * geprüft gegen das Schema oben (Typ je Schlüssel). Wirft nie. Kein Bericht ist nie ein Grund, den Vorschlag zu verwerfen:
 * `{ bericht: null, berichtGrund }` mit einer Kennung aus BERICHT_FEHLER (zu groß: `aufwand`).
 * @param {any} m Bestand vor dem Planer @param {any} ergebnis Ergebnis des Planers (Status ok) @param {(m: any, e: any) => any} [rechnen] nur für Prüfungen
 * @param {{ knoten?: number }} [grenze] nur für Prüfungen
 * @returns {{ bericht: any, berichtGrund: string | null }}
 */
export function berichtFuerAntwort(m, ergebnis, rechnen = erfuellungsbericht, grenze = {}) {
  try {
    const b = rechnen(m, ergebnis);
    if (!istObjekt(b)) return { bericht: null, berichtGrund: "fehler" };
    if (b.ok !== true) return { bericht: null, berichtGrund: typeof b.grund === "string" && BERICHT_FEHLER.includes(b.grund) ? b.grund : "fehler" };
    const dienste = new Set((istObjekt(m) && Array.isArray(m.dienstarten) ? m.dienstarten : []).filter(istObjekt).map((d) => String(d.id)));
    const quals = new Set();
    for (const d of istObjekt(m) && Array.isArray(m.dienstarten) ? m.dienstarten : []) if (istObjekt(d) && istObjekt(d.mindestQual)) for (const q of Object.keys(d.mindestQual)) quals.add(q);
    const ctx = { n: 0, max: Number.isInteger(grenze.knoten) ? grenze.knoten : BERICHT_KNOTEN_MAX, zuGross: false, dienste, quals };
    const kopie = berichtKopie(SCH_BERICHT, b, ctx);
    if (ctx.zuGross) return { bericht: null, berichtGrund: "aufwand" };
    return istObjekt(kopie) ? { bericht: kopie, berichtGrund: null } : { bericht: null, berichtGrund: "bericht_ungueltig" };
  } catch {
    return { bericht: null, berichtGrund: "fehler" };
  }
}

/* ------------------------------------- Wege ------------------------------------- */

/**
 * POST /api/planer-vorschlag — Vorschlag erzeugen (nur Knopfdruck, nie automatisch übernommen).
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} e
 */
export async function vorschlagErzeugen({ store, sitzung, rumpf, jetzt }) {
  const kontext = kontextAus(sitzung, jetzt);
  if (!planerAktionErlaubt(sitzung)) return nein("keine-berechtigung");
  if (!kontext.freigabe) return nein("planer-nicht-freigegeben");
  if (!rumpfNur(rumpf, ["ym", "varianten"])) return nein("anfrage-ungueltig");
  if (typeof rumpf.ym !== "string" || !MONAT.test(rumpf.ym)) return nein("monat-ungueltig");
  /* 54-F13: Variantenvergleich nur auf ausdrückliche Anfrage (ausdrücklich true oder false); es kostet zwei weitere Planläufe im Faden. */
  if (rumpf.varianten !== undefined && typeof rumpf.varianten !== "boolean") return nein("anfrage-ungueltig");
  const ym = rumpf.ym;
  const heute = betriebstag(jetzt);
  if (ym < heute.slice(0, 7)) return nein("vergangen");
  if (await bestandZuGrossFuerAuftrag(store, sitzung.bestand)) return nein("planer-bestand-zu-gross");
  const v = await vorschlagVorpruefen(store, sitzung, ym, heute, jetzt);
  if (v.absage) return v.absage;
  /* B-4 Schritt 2: gerechnet wird im Faden (planer-auftrag.mjs), nie hier. Antwort 202 mit der Auftragskennung; den Vorschlag baut der
     Abschluss unten auf frisch gelesenem Stand (bisheriger Datensatz, gehalten wie bisher). */
  const s = sitzungKopie(sitzung);
  const st = auftragStarten({ art: "vorschlag", besitz: v.besitz, m: v.m, ym, heute, basis: v.basis,
    /* sollOrientiert (planer.mjs, Kopf): Höchstzahl je Person nach dem Monatssoll statt pauschal — der Vorschlag füllt auch einen Monat ohne
       Schichtfolge und schont Teilzeit; jede Einteilung besteht dieselbe Einsatzprüfung wie bisher. */
    optionen: { freigabe: kontext.freigabe, sollOrientiert: true, ...(rumpf.varianten === true ? { alternativen: true } : {}), ...(berichtWunschAn() ? { berichtWunsch: true } : {}) },   // CENTRIC_BERICHT_WUNSCH: der Faden liest keine Schalter
    abschluss: (erg) => vorschlagAbschliessen({ store, sitzung: s, ym, heute, jetzt, basis: v.basis, entwurf: v.entwurf, nachtraege: v.nachtraege,
      startBesitz: v.besitz, ergebnis: erg }) });
  if (!st.ok) return nein(st.code, st.grund ? { grund: st.grund } : {});
  return { status: 202, ausgang: "erfolg", spur: "Planvorschlag: Auftrag angenommen", daten: { ok: true, auftragId: st.auftragId, zustand: st.zustand, ym } };
}

/** Nur die Felder der Sitzung, die der Abschluss braucht (Lesen des eigenen Betriebs, Besitz) — die Sitzung selbst wird nicht gehalten. */
export const sitzungKopie = (s) => Object.freeze({ bestand: s.bestand, betrieb: s.betrieb, mandantId: s.mandantId, person: s.person, rolle: s.rolle, demo: s.demo === true });

/**
 * Prüfungen vor dem Rechnen (Betrieb, Abschluss, Sichtbarkeit, Grenzen nach Zahl, Basis) — beim Einreihen und im Abschluss auf frisch
 * gelesenem Stand dieselben. { m, besitz, basis, ... } oder { absage }.
 */
async function vorschlagVorpruefen(store, sitzung, ym, heute, jetzt) {
  const mit = await bestandLesenStreng(store, sitzung.bestand);
  const roh = eigener(mit, sitzung);
  if (!roh) return { absage: nein("betrieb-unbekannt") };
  if (monatAbgeschlossen(roh, ym)) return { absage: nein("monat-abgeschlossen") };
  /* P18-12: im Monat mit Version (Entwurfsmodell) gerechnet auf „veröffentlicht ⊕ Entwurf“; sonst die Sichtbarkeitssperre (T0): kein Vorschlag
     für einen Monat, dessen künftige Tage Beschäftigte schon sehen — nichts gerechnet. */
  const ziel = entwurfsziel(roh, ym);
  const ev = ziel ? entwurfVorbereiten(roh, ym, [], heute, personDerSitzung(sitzung)) : null;
  if (ev && ev.grund) return { absage: nein(ev.grund) };
  /* W98: gerechnet (Faden, Basis, Bericht) mit den wirkenden Nachträgen nach Art. 16; ohne Schalter derselbe Stand. */
  const rechen = planerRechenstand(ev ? ev.sicht : roh);
  const m = rechen.m;
  const nachtraege = rechen.nachtraege;
  /* Der Vorschlag ist auch an den Entwurf gebunden (Hash des Kopfes; Basis-Fingerprint um entwuerfe[ym].entwurf, P18-12). */
  const entwurf = ev ? entwurfHashVon(ev.roh, ym) : null;
  const sichtbar = ev ? null : sichtbarAbsage(m, tageDes(ym), heute);
  if (sichtbar) return { absage: sichtbar };
  const besitz = besitzAus(sitzung, m.id);
  const jetztMs = jetzt.getTime();
  vorschlaegeAufraeumen(jetztMs);
  const ersetzt = [...VORSCHLAEGE.values()].find((v) => gleicherBesitz(v.besitz, besitz) && v.ym === ym && !v.laeuft);
  /* Grenzen (alles bis zum Eintragen unten läuft ohne await, also ohne Wettlauf): je Besitzer verdrängt der älteste eigene, nie ein laufender;
     Raum (Zahl, Größe), Gesamtzahl und Gesamtgröße weisen nur ab. Verdrängt wird erst beim Eintragen (ein misslungener Planlauf verwirft nichts). */
  const G = grenzen();
  const offen = [...VORSCHLAEGE.values()].filter((v) => v !== ersetzt);
  const eigene = offen.filter((v) => gleicherBesitz(v.besitz, besitz));
  const verdraengbar = eigene.filter((v) => !v.laeuft).sort((a, b) => a.angelegt - b.angelegt);   // sort ist stabil: bei gleicher Zeit zählt die Reihenfolge des Anlegens
  const zuViele = Math.max(0, eigene.length + 1 - G.jeBesitzer);
  if (zuViele > verdraengbar.length) return { absage: nein("zu-viele-vorschlaege") };   // nur laufende übrig: nie einen laufenden verdrängen
  const weg = verdraengbar.slice(0, zuViele);
  const bleibt = offen.filter((v) => !weg.includes(v));
  const imRaum = bleibt.filter((v) => v.besitz.raum === besitz.raum && v.besitz.mandantId === besitz.mandantId);   // der eigene Raum samt Betrieb, nie ein fremder
  if (bleibt.length >= G.gesamt || imRaum.length >= G.jeRaum) return { absage: nein("zu-viele-vorschlaege") };
  const basis = vorschlagBasis(m, ym);
  if (!basis) return { absage: nein("betrieb-ungueltig") };
  return { m, besitz, basis, entwurf, nachtraege, ersetzt, weg, bleibt, imRaum, G, jetztMs };
}

/**
 * Abschluss eines Vorschlag-Auftrags im Hauptfaden (B-4 Schritt 2): frisch lesen, dieselben Prüfungen wie vor dem Einreihen, Planungsgrundlage
 * vergleichen (abweichend ⇒ `veraltet`, nichts gehalten), dann der bisherige Datensatz. Die Planer-Freigabe gilt weiter (Notschalter PLANER_AN = false ⇒ abgelehnt).
 * Der Betrieb muss derselbe sein wie beim Start (startBesitz.mandantId; sonst `betrieb-unbekannt`, nichts gehalten).
 * @param {{ store: any, sitzung: any, ym: string, heute: string, jetzt: Date, basis: string, entwurf: (string|null), nachtraege?: (string|null), startBesitz: any, ergebnis: any }} e
 * @returns {Promise<{ zustand: string, code?: string | null, status: number, daten: any }>}
 */
async function vorschlagAbschliessen({ store, sitzung, ym, heute, jetzt, basis, entwurf, nachtraege = null, startBesitz, ergebnis }) {
  const fertig = (x) => ({ zustand: x.daten.ok === true ? "fertig" : "fehlgeschlagen", code: x.daten.ok === true ? null : x.daten.code, status: x.status, daten: x.daten });
  if (!planerFrei()) return fertig(nein("planer-nicht-freigegeben"));
  const v = await vorschlagVorpruefen(store, sitzung, ym, heute, jetzt);
  if (v.absage) return fertig(v.absage);
  if (v.besitz.mandantId !== startBesitz.mandantId) return fertig(nein("betrieb-unbekannt"));
  /* W98: auch ein Nachtrag nach Art. 16 seit dem Start macht das Gerechnete veraltet. */
  if (v.basis !== basis || v.entwurf !== entwurf || v.nachtraege !== nachtraege)
    return { zustand: "veraltet", code: "seit-vorschlag-geaendert", status: 409, daten: null };
  const { m, besitz, ersetzt, weg, bleibt, imRaum, G, jetztMs } = v;
  const r = istObjekt(ergebnis) ? ergebnis.planer : null;
  return fertig(vorschlagEintragen({ m, ym, heute, jetztMs, besitz, basis, entwurf, nachtraege, ersetzt, weg, bleibt, imRaum, G, r,
    bericht: () => { if (ergebnis.berichtFehler === true) throw new Error("bericht"); return ergebnis.bericht; },
    varianten: istObjekt(ergebnis) && Array.isArray(ergebnis.varianten) ? ergebnis.varianten : null }));
}

/** Der bisherige Datensatz zu einem gerechneten Vorschlag (synchron, ohne await: kein Wettlauf zwischen Prüfung der Grenzen und Eintragen). */
function vorschlagEintragen({ m, ym, jetztMs, heute, besitz, basis, entwurf = null, nachtraege = null, ersetzt, weg, bleibt, imRaum, G, r, bericht: berichtAusFaden, varianten = null }) {
  if (!r || r.status !== "ok") {
    const st = r && r.status;
    if (st === "pausiert") return nein("planer-pausiert");
    if (st === "aus" || st === "wartet") return nein("planer-im-betrieb-aus");
    if (st === "nicht_planungsreif")
      return nein("nicht-planungsreif", { voraussetzungen: (Array.isArray(r.voraussetzungen) ? r.voraussetzungen : []).map((v) => ({ punkt: String(v.punkt), text: String(v.text) })) });
    return nein("vorschlag-ungueltig");
  }
  const gesetzt = (Array.isArray(r.gesetzt) ? r.gesetzt : []).map((g) => Object.freeze({ personId: g.personId, datum: g.datum, dienstId: g.dienstId, art: g.art }));
  /* Tageszuordnungen der Springerdienste (`tageszuordnungen` des Planers, planer-einheit.mjs Regel 3a): die Einheit, deren Lücke der Springer
     füllt — eine Kennung des Betriebs wie `dienstId`, kein Personenfeld. Gehalten am Vorschlag (die Übernahme liest sie nur von dort) und in
     der Antwort als `einheitId` am Eintrag. Nur Zuordnungen zu gesetzten Schlüsseln, je Schlüssel eine. */
  const gesetztSchl = new Set(gesetzt.map((g) => `${g.personId}|${g.datum}`));
  const zuMerk = new Map();
  for (const z of Array.isArray(r.tageszuordnungen) ? r.tageszuordnungen : []) {
    const k = istObjekt(z) ? `${z.personId}|${z.datum}` : "";
    if (gesetztSchl.has(k) && !zuMerk.has(k) && typeof z.einheitId === "string" && z.einheitId.length > 0 && z.einheitId.length <= 120) zuMerk.set(k, z.einheitId);
  }
  const tageszuordnungen = gesetzt.filter((g) => zuMerk.has(`${g.personId}|${g.datum}`)).map((g) => Object.freeze({ personId: g.personId, datum: g.datum, einheitId: zuMerk.get(`${g.personId}|${g.datum}`) }));
  const mitEinheit = (g) => (zuMerk.has(`${g.personId}|${g.datum}`) ? { einheitId: zuMerk.get(`${g.personId}|${g.datum}`) } : {});
  if (gesetzt.length > UEBERNAHME_GRENZE.eintraege) return nein("vorschlag-zu-gross");
  if (imRaum.reduce((s, v) => s + groesse(v), 0) + gesetzt.length > G.jeRaumEintraege) return nein("zu-viele-vorschlaege");   // Größe je Raum
  if (bleibt.reduce((s, v) => s + groesse(v), 0) + gesetzt.length > G.gesamtEintraege) return nein("zu-viele-vorschlaege");
  const offenAnzahl = Array.isArray(r.offen) ? r.offen.length : 0;
  /* Abschnittsweise Planung (PR #809): ausdrücklich und nie vom Client — nur aus dem Planergebnis, nur Zahlen und Wahrheitswerte. */
  const abschnittsAngaben = abschnittAus(r);
  /* Erfüllungsbericht (WP-I8) zum selben Ergebnis, kein zweiter Planlauf: gerechnet im Faden (B-4), hier nur gegen das Schema geprüft und kopiert.
     Er steht nur in der Antwort (am Server wird er nicht gehalten) und kommt nie vom Client. Kein Bericht verwirft den Vorschlag nicht. */
  const { bericht, berichtGrund } = mitTagesdatum(heute, () => berichtFuerAntwort(m, r, haken().bericht || berichtAusFaden));
  /* F13 (WP-I34): Erklärtext nur bei Konstante UND freigegebener Funktion des Betriebs; sonst fehlt das Feld ganz. */
  const erklaert = (PLANERTEXT_AN === true || haken().erklaerung === true) && !kiNotschalterGreift(besitz.raum, besitz.mandantId)
    && kiBetriebsEntscheidung(m.einstellungen, "F13") === "OK" ? { erklaerung: vorschlagText(bericht) } : {};
  /* 54-F13 Variantenvergleich (nur auf Anfrage): je Variante der Bericht gegen dasselbe Schema, nur Kennung der Variante und Zählwerte. Die Varianten
     werden nicht gehalten und nicht übernommen (nur der Vorschlag selbst); ein fehlender Bericht verwirft weder sie noch den Vorschlag. */
  const variantenAntwort = Array.isArray(varianten)
    ? { varianten: varianten.filter((v) => istObjekt(v) && VARIANTEN_ERLAUBT.includes(v.schluessel)).slice(0, VARIANTEN_ERLAUBT.length).map((v) => {
      const e = mitTagesdatum(heute, () => berichtFuerAntwort(m, r, haken().bericht || (() => { if (v.berichtFehler === true) throw new Error("bericht"); return v.bericht; })));
      return { schluessel: v.schluessel, bericht: e.bericht, berichtGrund: e.berichtGrund };
    }) } : {};
  if (ersetzt) VORSCHLAEGE.delete(ersetzt.id);
  if (gesetzt.length) for (const v of weg) VORSCHLAEGE.delete(v.id);   // nur wenn wirklich ein neuer Vorschlag eingetragen wird
  if (!gesetzt.length) return { status: 200, ausgang: "erfolg", spur: "Planvorschlag erzeugt: 0 Einteilungen",
    daten: { ok: true, vorschlag: null, ym, modus: r.modus, eintraege: [], offen: offenAnzahl, bericht, berichtGrund, ...variantenAntwort, ...abschnittsAngaben, ...erklaert } };
  const id = `pv-${randomBytes(16).toString("hex")}`;
  const gueltigBisMs = jetztMs + VORSCHLAG_FRIST.hoechstMs;
  VORSCHLAEGE.set(id, { id, besitz, ym, angelegt: jetztMs, gueltigBisMs, zustand: "offen", laeuft: false, entwurf, nachtraege,
    vorschlag: Object.freeze({ status: "ok", ym, gesetzt: Object.freeze(gesetzt), basis, ...(tageszuordnungen.length ? { tageszuordnungen: Object.freeze(tageszuordnungen) } : {}) }) });
  return { status: 201, ausgang: "erfolg", spur: `Planvorschlag erzeugt: ${gesetzt.length} Einteilungen`,
    daten: { ok: true, vorschlag: id, ym, modus: r.modus, gueltigBis: new Date(gueltigBisMs).toISOString(),
      eintraege: gesetzt.map((g, index) => ({ index, personId: g.personId, datum: g.datum, dienstId: g.dienstId, art: g.art, ...mitEinheit(g) })), offen: offenAnzahl, bericht, berichtGrund, ...variantenAntwort, ...abschnittsAngaben, ...erklaert } };
}

/** Nicht-negative ganze Zahl oder 0 (nie ein Wert vom Client; nur aus dem Planergebnis). */
const zahl0 = (x) => (Number.isInteger(x) && x >= 0 ? x : 0);
/**
 * Abschnittsweise Planung (PR #809): `teilvorschlag` (auch bei `partition.gekappt`), `fortsetzungMoeglich` und `abschnitt` (nur Zahlen).
 * Nur bei einem echten Teilvorschlag (`teilvorschlag === true`) ausgegeben; im normalen Ein-Abschnitt-Lauf fehlen die drei Felder
 * vollständig (100 % abwärtskompatibler API-Vertrag; fehlendes `teilvorschlag` heißt `false`).
 * @param {any} r Planergebnis
 */
export function abschnittAus(r) {
  const teilvorschlag = !!r && (r.teilvorschlag === true || (istObjekt(r.partition) && r.partition.gekappt === true));
  if (!teilvorschlag) return {};
  const fortsetzungMoeglich = r.fortsetzungMoeglich !== false;
  const a = istObjekt(r) && istObjekt(r.abschnitt) ? r.abschnitt : null;
  const anzahl = Array.isArray(r && r.gesetzt) ? r.gesetzt.length : 0;
  const einheitenGesamt = a ? zahl0(a.einheitenGesamt) : 1;
  const einheitenGeplant = a ? Math.min(zahl0(a.einheitenGeplant), einheitenGesamt) : 0;
  return { teilvorschlag: true, fortsetzungMoeglich,
    abschnitt: { einheitenGeplant, einheitenGesamt, einheitenOffen: Math.max(0, einheitenGesamt - einheitenGeplant), einteilungen: anzahl } };
}

/** Auswahl aus dem Rumpf: Indizes in den gehaltenen Vorschlag (ganze Zahlen, eindeutig). { auswahl } oder { code }. */
function auswahlAus(roh, gesetzt) {
  if (!Array.isArray(roh)) return { code: "auswahl-ungueltig" };
  if (!roh.length) return { code: "auswahl-leer" };
  if (roh.length > UEBERNAHME_GRENZE.eintraege) return { code: "auswahl-zu-gross" };
  const gesehen = new Set();
  for (const i of roh) {
    if (!Number.isInteger(i) || i < 0 || i >= gesetzt.length) return { code: "auswahl-ungueltig" };
    if (gesehen.has(i)) return { code: "auswahl-doppelt" };
    gesehen.add(i);
  }
  return { auswahl: roh.map((i) => ({ personId: gesetzt[i].personId, datum: gesetzt[i].datum, dienstId: gesetzt[i].dienstId })) };
}

/**
 * POST /api/planer-uebernahme — Übernahme prüfen (ohne `bestaetigt: true`) oder ausführen.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} e
 */
export async function uebernahmeAusfuehren({ store, sitzung, rumpf, jetzt }) {
  if (!planerAktionErlaubt(sitzung)) return nein("keine-berechtigung");
  if (!planerFrei()) return nein("planer-nicht-freigegeben");
  if (!rumpfNur(rumpf, ["vorschlag", "auswahl", "bestaetigt"]) || (hat(rumpf, "bestaetigt") && typeof rumpf.bestaetigt !== "boolean"))
    return nein("anfrage-ungueltig");
  const bestaetigt = rumpf.bestaetigt === true;
  const kontext = kontextAus(sitzung, jetzt, bestaetigt);
  const jetztMs = jetzt.getTime();
  /* Besitz zuerst nur über Raum und Person/Rolle prüfen; den Betrieb bestätigt das Lesen unten (Mandantengrenze). */
  const kandidat = typeof rumpf.vorschlag === "string" ? VORSCHLAEGE.get(rumpf.vorschlag) : undefined;
  const besitzVorab = kandidat ? besitzAus(sitzung, kandidat.besitz.mandantId) : besitzAus(sitzung, "");
  const h = vorschlagHolen(rumpf.vorschlag, besitzVorab, jetztMs);
  if (h.code) return nein(h.code);
  const v = h.v;
  if (v.zustand === "uebernommen") return nein("bereits-uebernommen");
  if (v.laeuft) return nein("uebernahme-laeuft");
  const a = auswahlAus(rumpf.auswahl, v.vorschlag.gesetzt);
  if (a.code) return nein(a.code);
  /* Reine Prüfung (schreibt nichts): je Raum steht höchstens eine an (analog VERBESSERN_PAUSE). */
  const raum = String(sitzung.bestand);
  if (!bestaetigt && PRUEFT.has(raum)) return nein("pruefung-kurz-warten");
  /* Mehrfachklick: die Marke steht VOR dem ersten await; eine zweite Anfrage mit derselben Kennung bekommt 409. */
  /* Nur wer die Marke gesetzt hat, nimmt sie wieder weg (eine Prüfung ohne Bestätigung löscht nie die Marke einer laufenden Übernahme). */
  const markeGesetzt = bestaetigt;
  if (markeGesetzt) v.laeuft = true;
  else PRUEFT.add(raum);
  try {
    return await unterRaumsperre(raum, async () => {
      if (!bestaetigt && haken().vorLesen) await haken().vorLesen();
      const mit = await bestandLesenStreng(store, sitzung.bestand);
      const m = eigener(mit, sitzung);
      if (!m || String(m.id) !== v.besitz.mandantId) return nein("vorschlag-unbekannt");
      if (VORSCHLAEGE.get(v.id) !== v || v.zustand !== "offen") return nein("bereits-uebernommen");
      const heute = betriebstag(jetzt);
      if (monatAbgeschlossen(m, v.ym)) return nein("monat-abgeschlossen");
      /* Sichtbarkeitssperre (T0) — nach Rolle, Besitz und Mandant, vor jeder Prüfung des Kerns; auch die Prüfung ohne Bestätigung. Auf dem frisch
         gelesenen Stand: ein seit dem Vorschlag freigegebener Monat sperrt tagesgenau. Der Vorschlag bleibt gehalten (nichts verbraucht). */
      /* P18-12: im Monat mit Version schreibt die Übernahme in den Entwurf (gerechnet auf „veröffentlicht ⊕ Entwurf“); sonst die Sperre. */
      const ziel = entwurfsziel(m, v.ym);
      const ev = ziel ? entwurfVorbereiten(m, v.ym, a.auswahl.map((x) => x.datum), heute, personDerSitzung(sitzung)) : null;
      if (ev && ev.grund) return nein(ev.grund);
      /* Der Entwurf hat sich seit dem Vorschlag geändert: verbraucht (wie eine geänderte Basis). */
      if (ev && (v.entwurf || null) !== entwurfHashVon(ev.roh, v.ym)) { VORSCHLAEGE.delete(v.id); return nein("seit-vorschlag-geaendert"); }
      const sichtbar = ziel ? null : sichtbarAbsage(m, a.auswahl.map((x) => x.datum), heute);
      if (sichtbar) return sichtbar;
      /* W98: geprüft mit den wirkenden Nachträgen (wie gerechnet); geschrieben unten auf `m` bzw. `ev.roh`. Ein Nachtrag seit dem
         Vorschlag: verbraucht (wie eine geänderte Basis). */
      const rechen = planerRechenstand(ev ? ev.sicht : m);
      if ((v.nachtraege || null) !== rechen.nachtraege) { VORSCHLAEGE.delete(v.id); return nein("seit-vorschlag-geaendert"); }
      const mr = rechen.m;
      const stand = JSON.stringify([mit.stand, mit.zeit]);
      const gewaehlt = `${heute}|${rumpf.auswahl.slice().sort((x, y) => x - y).join(",")}`;
      const eben = v.geprueft && v.geprueft.gewaehlt === gewaehlt && v.geprueft.stand === stand ? v.geprueft : null;
      /* Tageszuordnung der Springerdienste (planer-uebernahme.mjs, Kopf): im Entwurfsweg steht sie als `einheit` an der Entwurfszelle und gilt
         erst mit der Veröffentlichung (planer-entwurfsziel.mjs); `einsatzbereiche` des veröffentlichten Stands bleibt unberührt. */
      if (!bestaetigt) {
        const bereinigtErlaubt = Boolean(v.geprueft && v.geprueft.stand === stand && v.geprueft.restKey === gewaehlt);
        if (pausiert(raum) && !bereinigtErlaubt) return nein("pruefung-kurz-warten");
        if (bereinigtErlaubt) v.geprueft = null;
        await nachgeben();
        const p = /** @type {any} */ (await gemessen(raum, () => uebernahmeImPoolRechnen({
          art: "uebernahme-pruefen", besitz: v.besitz, m: mr, ym: v.ym, heute,
          vorschlag: v.vorschlag, auswahl: a.auswahl, kontext,
        })));
        let restKey = null;
        if (!p.ok && p.grund === "eintrag-abgelehnt" && Array.isArray(p.abgelehnt) && p.abgelehnt.length > 0) {
          const weg = new Set(p.abgelehnt.map((x) => (Number.isInteger(x?.index) ? rumpf.auswahl[x.index] : undefined)).filter(Number.isInteger));
          const rest = rumpf.auswahl.filter((i) => !weg.has(i));
          if (rest.length > 0 && rest.length < rumpf.auswahl.length)
            restKey = `${heute}|${rest.slice().sort((x, y) => x - y).join(",")}`;
        }
        if (VORSCHLAEGE.get(v.id) === v) v.geprueft = { gewaehlt, stand, frisch: p.ok === true, restKey };
        if (!p.ok) {
          if (p.grund === "seit-vorschlag-geaendert") VORSCHLAEGE.delete(v.id);
          return nein(p.grund, abgelehntAus(p));
        }
        return { status: 200, ausgang: "erfolg", spur: `Planvorschlag geprüft: ${p.eintraege.length} Einteilungen`,
          daten: { ok: true, geprueft: true, geschrieben: false, anzahl: p.eintraege.length } };
      }
      if (pausiert(raum) && !(eben && eben.frisch)) return nein("pruefung-kurz-warten");
      v.geprueft = null;
      /* R2: Ereignisschleife vor und nach der synchronen Übernahme-Rechnung freigeben (setImmediate); die Raumsperre (AsyncLocalStorage)
         und der erwartete Stand bleiben vollständig erhalten. */
      await nachgeben();
      const r = /** @type {any} */ (await gemessen(raum, () => uebernahmeImPoolRechnen({
        art: "uebernahme-anwenden", besitz: v.besitz, m: mr, ym: v.ym, heute,
        vorschlag: v.vorschlag, auswahl: a.auswahl, kontext,
      })));
      if (!r.ok) {
        /* Der Stand hat sich seit dem Vorschlag geändert: der Vorschlag ist verbraucht, ein neuer muss gerechnet werden. */
        if (r.grund === "seit-vorschlag-geaendert") VORSCHLAEGE.delete(v.id);
        return nein(r.grund, abgelehntAus(r));
      }
      await nachgeben();
      const id = `pu-${randomBytes(16).toString("hex")}`;
      let neuM, satz;
      if (ev) {
        /* Entwurf: Zellen mit der Herkunft des Servers, nie `abweichungen`; keine Änderungseinträge (sichtbar wird erst die Veröffentlichung). */
        const pe = patchInEntwurf(ev.roh, v.ym, r.patch, { herkunft: KI_HERKUNFT.vorschlag, am: kontext.jetzt, von: ev.von, version: ziel.version, heute });
        if (!pe.ok) return nein(pe.grund);
        neuM = pe.mandant;
        satz = { id, vorschlag: v.id, ...r.rueckgaengig, ziel: ZIEL_ENTWURF, version: ziel.version, entwurfVorher: pe.vorher, aufbewahrenBis: aufbewahrenBis(v.ym) };
      } else {
        const pa = patchAnwenden(m, r.patch);
        if (!pa.ok) return nein("anwendung-fehlgeschlagen");
        neuM = mitAenderungen(pa.mandant, r.aenderungen);
        satz = { id, vorschlag: v.id, ...r.rueckgaengig, aufbewahrenBis: aufbewahrenBis(v.ym) };
      }
      neuM = mitProtokoll(neuM, r.protokoll, heute, false);
      if (!neuM) return nein("protokoll-voll");
      const rest = rueckgaengigFaellig(neuM, heute, { abgeschlossen: (ym) => monatAbgeschlossen(neuM, ym) }).rest;
      const saetze = [...rest, satz].sort((x, y) => String(x.am).localeCompare(String(y.am)));
      let verdraengt = 0;
      while (saetze.length > RUECKGAENGIG_GRENZE.saetze) { saetze.shift(); verdraengt += 1; }
      neuM = { ...neuM, [RUECKGAENGIG_FELD]: saetze };
      const w = await schreiben(store, raum, mit, m, neuM, "Planvorschlag",
        (x) => rueckgaengigListe(x).some((s) => s.id === id), sitzung);
      if (!w.ok) return nein(w.code);
      PAUSE.delete(raum);
      v.zustand = "uebernommen";
      v.vorschlag = null;
      v.geprueft = null;
      return { status: 200, ausgang: "erfolg", spur: `Planvorschlag übernommen: ${r.protokoll.anzahl} Einteilungen`,
        daten: { ok: true, geschrieben: true, uebernahme: id, anzahl: r.protokoll.anzahl, zeitraum: r.protokoll.zeitraum,
          rueckgaengigBis: satz.aufbewahrenBis, rueckgaengigVerdraengt: verdraengt, mitteilungen: { versandt: false, planFreigegeben: r.mitteilungen.planFreigegeben, betroffenePersonen: r.mitteilungen.betroffenePersonen },
          etag: w.stand } };
    });
  } finally {
    if (markeGesetzt) v.laeuft = false;
    else PRUEFT.delete(raum);
  }
}

/**
 * POST /api/planer-rueckgaengig — Rücknahme prüfen (ohne `bestaetigt: true`) oder ausführen. Nur die Rechte, keine Planer-Freigabe
 * (C-4). Einmalig: der Datensatz wird im selben Schreibvorgang entfernt.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} e
 */
export async function rueckgaengigAusfuehren({ store, sitzung, rumpf, jetzt }) {
  if (!planerAktionErlaubt(sitzung)) return nein("keine-berechtigung");
  if (!rumpfNur(rumpf, ["uebernahme", "bestaetigt"]) || (hat(rumpf, "bestaetigt") && typeof rumpf.bestaetigt !== "boolean")
    || typeof rumpf.uebernahme !== "string" || !RUECKGAENGIG_ID.test(rumpf.uebernahme)) return nein("anfrage-ungueltig");
  const bestaetigt = rumpf.bestaetigt === true;
  const kontext = kontextAus(sitzung, jetzt, bestaetigt);
  return unterRaumsperre(String(sitzung.bestand), async () => {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = eigener(mit, sitzung);
    if (!m) return nein("betrieb-unbekannt");
    const satz = rueckgaengigListe(m).find((s) => s.id === rumpf.uebernahme);
    if (!satz) return nein("rueckgaengig-unbekannt");
    const heute = betriebstag(jetzt);
    const gilt = rueckgaengigFaellig({ [RUECKGAENGIG_FELD]: [satz] }, heute, { abgeschlossen: (ym) => monatAbgeschlossen(m, ym) }).rest.length === 1;
    if (!gilt) return nein(monatAbgeschlossen(m, satz.ym) ? "monat-abgeschlossen" : "rueckgaengig-abgelaufen");
    /* Sichtbarkeitssperre (T0) wie beim Verbessern: auch die Rücknahme ändert keinen Tag, den Beschäftigte schon sehen (Prüfung und Ausführung). */
    /* P18-12: Ziel des Datensatzes. Entwurf nur bei derselben Version; nach einer Veröffentlichung (oder ein Datensatz ohne Ziel in einem Monat
       mit Version) nie — das schriebe den veröffentlichten Stand. */
    const rz = rueckgaengigZiel(m, satz);
    if ("grund" in rz) return nein(rz.grund, { hinweis: "entwurfsweg" });
    const ev = rz.ziel ? entwurfVorbereiten(m, satz.ym, tageDesSatzes(satz), heute, personDerSitzung(sitzung)) : null;
    if (ev && ev.grund) return nein(ev.grund);
    const sichtbar = rz.ziel ? null : sichtbarAbsage(m, tageDesSatzes(satz), heute, "rueckgaengig-ungueltig");
    if (sichtbar) return sichtbar;
    const mr = ev ? ev.sicht : m;
    if (!bestaetigt) {
      const p = /** @type {any} */ (rueckgaengigPruefen(mr, satz.ym, satz, kontext));
      if (!p.ok) return nein(p.grund, abgelehntAus(p));
      const probe = patchAnwenden(mr, { abweichungen: Object.fromEntries(p.eintraege.map((e) => [e.schluessel, e.vorher])) });
      return { status: 200, ausgang: "erfolg", spur: `Planvorschlag Rücknahme geprüft: ${p.eintraege.length} Einteilungen`,
        daten: { ok: true, geprueft: true, geschrieben: false, anzahl: p.eintraege.length,
          unterbesetzt: probe.ok ? unterbesetztNach(probe.mandant, p.eintraege, heute) : null } };
    }
    const r = /** @type {any} */ (rueckgaengigAnwenden(mr, satz.ym, satz, kontext));
    if (!r.ok) return nein(r.grund, abgelehntAus(r));
    let neuM;
    if (ev) {
      const pe = patchInEntwurf(ev.roh, satz.ym, r.patch, { herkunft: KI_HERKUNFT.vorschlag, am: kontext.jetzt, von: ev.von, version: rz.ziel.version, heute,
        zurueck: istObjekt(satz.entwurfVorher) ? satz.entwurfVorher : null });
      if (!pe.ok) return nein(pe.grund);
      neuM = mitProtokoll(pe.mandant, r.protokoll, heute, true);
    } else {
      const pa = patchAnwenden(m, r.patch);
      if (!pa.ok) return nein("anwendung-fehlgeschlagen");
      neuM = mitProtokoll(mitAenderungen(pa.mandant, r.aenderungen), r.protokoll, heute, true);
    }
    const rest = rueckgaengigFaellig(neuM, heute, { abgeschlossen: (ym) => monatAbgeschlossen(neuM, ym) }).rest.filter((s) => s.id !== satz.id);
    const { [RUECKGAENGIG_FELD]: _weg, ...ohne } = neuM; // eslint-disable-line no-unused-vars
    neuM = rest.length ? { ...ohne, [RUECKGAENGIG_FELD]: rest } : ohne;
    const eintraege = satz.eintraege;
    const w = await schreiben(store, String(sitzung.bestand), mit, m, neuM, "Planvorschlag",
      (x) => !rueckgaengigListe(x).some((s) => s.id === satz.id) && hat(x, "abweichungen"), sitzung);
    if (!w.ok) return nein(w.code);
    return { status: 200, ausgang: "erfolg", spur: `Planvorschlag zurückgenommen: ${r.protokoll.anzahl} Einteilungen`,
      daten: { ok: true, geschrieben: true, anzahl: r.protokoll.anzahl, zeitraum: r.protokoll.zeitraum,
        unterbesetzt: unterbesetztNach(ev ? entwurfVorbereiten(neuM, satz.ym, [], heute, personDerSitzung(sitzung)).sicht || neuM : neuM, eintraege, heute), etag: w.stand } };
  });
}

/**
 * POST /api/planer-rueckgaengig-liste — die offenen Rückgängig-Datensätze des eigenen Betriebs für einen Monat (Stufe 3: damit die
 * Oberfläche nach dem Neuladen noch zurücknehmen kann; die Kennung `pu-…` wäre sonst verloren). NUR LESEN, nur die Rechte (C-4:
 * wie die Rücknahme selbst unabhängig von der Planer-Freigabe). Je Eintrag allein Kennung, Monat, Zahl, Zeitraum (Tage, ohne Personen)
 * und letzter Tag der Rücknahme — nie Person|Tag, Namen oder Vorwerte. Abgelaufene und abgeschlossene Datensätze zählen nicht.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} e
 */
export async function rueckgaengigListeAusgeben({ store, sitzung, rumpf, jetzt }) {
  if (!planerAktionErlaubt(sitzung)) return nein("keine-berechtigung");
  if (!rumpfNur(rumpf, ["ym"])) return nein("anfrage-ungueltig");
  if (typeof rumpf.ym !== "string" || !MONAT.test(rumpf.ym)) return nein("monat-ungueltig");
  const ym = rumpf.ym;
  let m;
  try {
    m = eigener(await bestandLesenStreng(store, sitzung.bestand), sitzung);
  } catch {
    return nein("pruefung-fehlgeschlagen");
  }
  if (!m) return nein("betrieb-unbekannt");
  const heute = betriebstag(jetzt);
  const TAG = /^\d{4}-\d{2}-\d{2}$/;
  const gilt = rueckgaengigFaellig(m, heute, { abgeschlossen: (x) => monatAbgeschlossen(m, x) }).rest;
  const eintraege = [];
  for (const s of gilt) {
    if (s.ym !== ym || s.art !== "planer-uebernahme") continue;   // nur Planvorschlag-Übernahmen (Verbessern-Datensätze: eigener Weg, WP-I9)
    const tage = (Array.isArray(s.eintraege) ? s.eintraege : []).map((x) => (istObjekt(x) && typeof x.schluessel === "string" ? x.schluessel.slice(-10) : "")).filter((d) => TAG.test(d)).sort();
    if (!tage.length) continue;   // unbrauchbarer Datensatz: nicht anbieten (die Rücknahme würde ihn ohnehin ablehnen)
    eintraege.push({ am: String(s.am || ""), uebernahme: s.id, ym: s.ym, anzahl: tage.length, von: tage[0], bis: tage[tage.length - 1], rueckgaengigBis: aufbewahrenBis(s.ym) });
  }
  /* Neueste zuerst (die Zeit der Übernahme dient nur der Reihenfolge und geht nicht hinaus). */
  eintraege.sort((x, y) => y.am.localeCompare(x.am) || x.uebernahme.localeCompare(y.uebernahme));
  return { status: 200, ausgang: "erfolg", spur: `Planvorschlag Rückgängig-Liste: ${eintraege.length} Einträge`,
    daten: { ok: true, ym, eintraege: eintraege.map((e) => ({ uebernahme: e.uebernahme, ym: e.ym, anzahl: e.anzahl, von: e.von, bis: e.bis, rueckgaengigBis: e.rueckgaengigBis })) } };
}

/**
 * Verteiler für daten.mjs.
 * @param {string} weg @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} e
 */
export function planerAktion(weg, e) {
  if (weg === "planer-vorschlag") return vorschlagErzeugen(e);
  if (weg === "planer-uebernahme") return uebernahmeAusfuehren(e);
  if (weg === "planer-rueckgaengig") return rueckgaengigAusfuehren(e);
  if (weg === "planer-rueckgaengig-liste") return rueckgaengigListeAusgeben(e);
  return Promise.resolve(nein("anfrage-ungueltig"));
}
