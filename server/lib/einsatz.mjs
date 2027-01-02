/* ==========================================================================
   EINSATZ — zusammenhängender Einsatz und zeitabschnittsbezogene Auswertung (N08C-EINSAETZE)

   Betreiberentscheidung 2026-12-11 (N08C, Option C+): Ungeplant verlängerte Einsätze bleiben als EIN zusammenhängender
   Einsatz erhalten. Intern wird er in Zeitabschnitte (Kalendertage der Betriebs-/Standortzeitzone) zerlegt und je
   Abschnitt ausgewertet: Arbeitszeit, Pausen, Kalendertagswechsel, Nacht-/Sonntags-/Feiertags-/Samstagsanteile,
   Monatswechsel, Zeitkonto- und Lohnexportsummen, Ruhezeit ab dem TATSÄCHLICHEN Dienstende. Abgeschlossene
   Abrechnungsmonate werden geschützt (einsatzAbschlussSperre).

   Zeitgrundlage: UTC (Zeitpunkte als ISO-8601 mit ausdrücklichem Versatz, nie eine Wanduhr ohne Zone). Die fachliche
   Berechnung läuft in der Betriebszone (Vorgabe Europe/Berlin, E1); Sommer-/Winterzeit folgt aus den Zeitpunkten
   selbst (ein Kalendertag hat 23, 24 oder 25 Stunden), nicht aus Uhrzeit-Heuristiken.

   Was dieses Modul NICHT tut (Betreiber- oder Tarifwissen, nicht erfunden):
   - Keine Vergütungsbewertung: keine Zuschlagssätze, Lohnarten, Tarifregeln. Es liefert Zeitanteile; Arbeitszeit
     (ArbZG) und Vergütungsbasis (verguetungMin, konfigurierbarer Pausenabzug) bleiben getrennt (P2-23).
   - Keine Rechtmäßigkeitsbewertung: Höchstarbeitszeit und Ruhezeit melden nur Unterschreitungen/Überschreitungen der
     Grundregeln (§ 3, § 4, § 5 ArbZG); Ausnahmen (Opt-out, Tarif, § 5 Abs. 2/3) werden NICHT unterstellt — ohne
     nachgewiesene Grundlage gibt es nie eine positive Bewertung. Befunde werden nie unterdrückt.
   - Keine Zuordnungsentscheidung für bestehende Rechnungen: die Auswertung ist intern; Konto, Abschluss und Lohnexport
     rechnen unverändert (schattenMonat zeigt nur die Abweichung zur heutigen Rechnung).
   Nichts hier liest die Uhr oder schreibt Daten.
   ========================================================================== */
import { betriebstag, zeitpunktAusWanduhr, kalendertagEcht, BETRIEBSZONE, zoneErlaubt } from "./betriebszeit.mjs";
import { addDays, dow, NACHT_VON, NACHT_BIS } from "./schutzpruefung.mjs";
import { pausePflicht, HOECHST_TAG, ruhezeitLageFuer, bruttoAm, istMinderjaehrigAm } from "./regelwerk.mjs";
import { abschlussSperre } from "./monatsabschluss.mjs";
import { JUGEND_FREIZEIT_STUNDEN } from "./jarbschg13.mjs";

const MIN = 60000;
/** Technische Plausibilitätsgrenze (kein Fachwert): ein Einsatz länger als so viele Tage ist kein Einsatz, sondern ein Fehler. */
export const EINSATZ_HARTGRENZE_TAGE = 14;
/** Ab so vielen Stunden (einschliesslich) schwerwiegender Befund mit Prüfung, keine Sperre (Betreiberentscheidung 13.12., 3A). */
export const EINSATZ_MAX_STUNDEN_VORGABE = 72;

/** Fehlercodes (Einsatz nicht auswertbar). */
export const EINSATZ_FEHLER = Object.freeze({
  ZEIT_UNGUELTIG: "EINSATZ_ZEIT_UNGUELTIG",
  ENDE_VOR_BEGINN: "EINSATZ_ENDE_VOR_BEGINN",
  UNPLAUSIBEL: "EINSATZ_UNPLAUSIBEL",
  ZONE_UNBEKANNT: "EINSATZ_ZONE_UNBEKANNT",
  PAUSE_UNGUELTIG: "EINSATZ_PAUSE_UNGUELTIG",
});

/** Befundcodes. warnung = fachlich auffällig und sichtbar; hinweis = Information. */
export const EINSATZ_BEFUND = Object.freeze({
  UEBER_24H: "EINSATZ_UEBER_24H",
  UEBER_GRENZE: "EINSATZ_UEBER_GRENZE",
  MONATSWECHSEL: "EINSATZ_MONATSWECHSEL",
  UMSTELLUNG: "EINSATZ_UMSTELLUNG",
  PAUSE_ANGABE_FEHLT: "EINSATZ_PAUSE_ANGABE_FEHLT",
  PAUSE_LAGE_UNBEKANNT: "EINSATZ_PAUSE_LAGE_UNBEKANNT",
  PAUSE_ZU_KURZ: "EINSATZ_PAUSE_ZU_KURZ",
  PAUSE_AUSSERHALB: "EINSATZ_PAUSE_AUSSERHALB",
  TAGESGRENZE: "EINSATZ_TAGESGRENZE",
  FEIERTAG_UNBEKANNT: "EINSATZ_FEIERTAG_STANDORT_UNBEKANNT",
  UEBERSCHNEIDUNG: "EINSATZ_UEBERSCHNEIDUNG",
  RUHE_UNBEKANNT: "EINSATZ_RUHE_UNBEKANNT",
  JUGEND_FREIZEIT: "EINSATZ_JUGEND_FREIZEIT",
});

/**
 * Befunde, die schon aus Dauer und Pausensumme folgen — dieselbe Regel für Auswertung und Nachweis.
 * @param {{anwesenheitMin: number, pauseMin: number, jugendlich?: boolean, maxStunden?: number|null}} e
 * @returns {{dauer: Array<{art: string, code: string, text: string}>, recht: Array<{art: string, code: string, text: string}>}}
 */
export function dauerBefunde({ anwesenheitMin, pauseMin, jugendlich = false, maxStunden = EINSATZ_MAX_STUNDEN_VORGABE }) {
  const dauer = [], recht = [];
  if (anwesenheitMin > 1440) dauer.push({ art: "hinweis", code: EINSATZ_BEFUND.UEBER_24H, text: `Der Einsatz dauert ${Math.round(anwesenheitMin / 6) / 10} Stunden und geht über 24 Stunden hinaus; er bleibt ein zusammenhängender Einsatz.` });
  if (maxStunden !== null && anwesenheitMin >= maxStunden * 60) dauer.push({ art: "schwerwiegend", code: EINSATZ_BEFUND.UEBER_GRENZE, text: `Schwerwiegender Befund: Der Einsatz dauert ${maxStunden} Stunden oder länger. Die Leitung muss ihn prüfen.` });
  const nettoStd = (anwesenheitMin - pauseMin) / 60;
  const noetig = pausePflicht(nettoStd, jugendlich);
  if (noetig > 0 && pauseMin < noetig)
    recht.push({ art: "warnung", code: EINSATZ_BEFUND.PAUSE_ZU_KURZ, text: `Pause ${pauseMin} min bei ${Math.round(nettoStd * 10) / 10} Stunden Arbeitszeit; nötig sind mindestens ${noetig} min (§ 4 ArbZG${jugendlich ? ", § 11 JArbSchG" : ""}).` });
  if (nettoStd > HOECHST_TAG)
    recht.push({ art: "warnung", code: EINSATZ_BEFUND.TAGESGRENZE, text: `${Math.round(nettoStd * 10) / 10} Stunden Arbeitszeit im zusammenhängenden Einsatz — mehr als ${HOECHST_TAG} Stunden lässt § 3 ArbZG auch mit Ausgleich nicht zu. Keine Bewertung einer Ausnahme.` });
  return { dauer, recht };
}

const ISO_ZEIT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
/** ISO-Zeitpunkt mit Versatz → ms (auf die Minute abgeschnitten, wie die gespeicherten Uhrzeiten), sonst null. */
function lesen(x) {
  if (typeof x !== "string" || !ISO_ZEIT.test(x)) return null;
  const ms = Date.parse(x);
  return Number.isFinite(ms) ? Math.floor(ms / MIN) * MIN : null;
}
const iso = (ms) => new Date(ms).toISOString();
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ueberlapp = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Nachtfenster (23:00–06:00) eines Kalendertags als Zeitpunkte: [0:00,6:00) und [23:00,24:00) des Tages. */
function nachtFenster(tag, zone) {
  const n = addDays(tag, 1);
  return [[zeitpunktAusWanduhr(tag, 0, zone), zeitpunktAusWanduhr(tag, NACHT_BIS, zone)],
    [zeitpunktAusWanduhr(tag, NACHT_VON, zone), zeitpunktAusWanduhr(n, 0, zone)]];
}

/** Pausen prüfen, auf den Einsatz begrenzen und vereinigen. @returns {{fehler: string}|{pausen: Array<{von:number,bis:number,bezahlt:boolean}>, befunde: object[]}} */
function pausenLesen(roh, s, e) {
  const befunde = [];
  if (!Array.isArray(roh)) return { fehler: EINSATZ_FEHLER.PAUSE_UNGUELTIG };
  const aus = [];
  for (const p of roh) {
    const v = objekt(p) ? lesen(p.von) : null, b = objekt(p) ? lesen(p.bis) : null;
    if (v === null || b === null || b <= v) return { fehler: EINSATZ_FEHLER.PAUSE_UNGUELTIG };
    const von = Math.max(v, s), bis = Math.min(b, e);
    if (bis <= von) { befunde.push({ art: "warnung", code: EINSATZ_BEFUND.PAUSE_AUSSERHALB, text: "Eine Pause liegt ausserhalb des Einsatzes und zählt nicht." }); continue; }
    if (von !== v || bis !== b) befunde.push({ art: "warnung", code: EINSATZ_BEFUND.PAUSE_AUSSERHALB, text: "Eine Pause ragt über den Einsatz hinaus; nur der Teil im Einsatz zählt." });
    aus.push({ von, bis, bezahlt: p.bezahlt === true });
  }
  aus.sort((x, y) => x.von - y.von);
  for (let i = 1; i < aus.length; i++) if (aus[i].von < aus[i - 1].bis) return { fehler: EINSATZ_FEHLER.PAUSE_UNGUELTIG };   // Überlappung: nie raten
  return { pausen: aus, befunde };
}

/**
 * Wertet einen zusammenhängenden Einsatz zeitabschnittsbezogen aus.
 * @param {{startAm: string, endeAm: string, pausen?: Array<{von: string, bis: string, bezahlt?: boolean}>, pauseMin?: number|null}} einsatz
 *   Zeitpunkte ISO-8601 mit Versatz (UTC „Z"); pausen = tatsächliche Pausenzeiten (bevorzugt), pauseMin = nur die Summe.
 * @param {{zone?: string, feiertag?: (tag: string) => (string|null), pausenAbzug?: "unbezahlte"|"alle"|"keine",
 *   maxStunden?: number|null, jugendlich?: boolean}} [opt]
 *   feiertag: standortbezogene Feiertagsprüfung (Standort-Bundesland des Aufrufers); fehlt sie, gibt es den Befund
 *   EINSATZ_FEIERTAG_STANDORT_UNBEKANNT und keinen Feiertag. pausenAbzug: Vergütungsbasis (Vorgabe: unbezahlte Pausen).
 * @returns {{ok: false, fehler: string, text: string} | {ok: true, zone: string, startAm: string, endeAm: string, anwesenheitMin: number,
 *   pauseMin: number, arbeitMin: number, verguetungMin: number, abschnitte: object[], summen: object, jeMonat: Record<string, object>,
 *   monate: string[], befunde: Array<{art: string, code: string, text: string}>}}
 */
export function einsatzAuswerten(einsatz, opt = {}) {
  const zone = opt.zone ?? BETRIEBSZONE;
  const zu = (fehler, text) => ({ ok: /** @type {const} */ (false), fehler, text });
  if (!zoneErlaubt(zone)) return zu(EINSATZ_FEHLER.ZONE_UNBEKANNT, "Zeitzone nicht zugelassen.");
  const s = objekt(einsatz) ? lesen(einsatz.startAm) : null, e = objekt(einsatz) ? lesen(einsatz.endeAm) : null;
  if (s === null || e === null) return zu(EINSATZ_FEHLER.ZEIT_UNGUELTIG, "Beginn und Ende brauchen vollständige Zeitpunkte mit Datum und Zeitzone.");
  if (e <= s) return zu(EINSATZ_FEHLER.ENDE_VOR_BEGINN, "Das Ende liegt nicht nach dem Beginn.");
  if (e - s > EINSATZ_HARTGRENZE_TAGE * 1440 * MIN) return zu(EINSATZ_FEHLER.UNPLAUSIBEL, `Ein Einsatz über ${EINSATZ_HARTGRENZE_TAGE} Tage ist nicht plausibel.`);

  const befunde = [];
  const dauerMin = (e - s) / MIN;
  /* ---- Pausen: tatsächliche Zeiten bevorzugen; sonst Summe (Lage unbekannt); sonst Angabe fehlt (transparent) ---- */
  let pausen = null, summe = null;
  if (einsatz.pausen !== undefined && einsatz.pausen !== null) {
    const p = pausenLesen(einsatz.pausen, s, e);
    if ("fehler" in p) return zu(p.fehler, "Pausen sind ungültig (Beginn/Ende, Überlappung).");
    pausen = p.pausen; befunde.push(...p.befunde);
  } else if (einsatz.pauseMin !== undefined && einsatz.pauseMin !== null) {
    if (!Number.isInteger(einsatz.pauseMin) || einsatz.pauseMin < 0 || einsatz.pauseMin >= dauerMin) return zu(EINSATZ_FEHLER.PAUSE_UNGUELTIG, "Die Pause muss eine ganze Minutenzahl sein und kürzer als der Einsatz.");
    summe = einsatz.pauseMin;
    befunde.push({ art: "hinweis", code: EINSATZ_BEFUND.PAUSE_LAGE_UNBEKANNT, text: "Nur die Pausensumme ist bekannt: Annahme, die Pause verteilt sich gleichmässig über die Anwesenheit." });
  } else {
    summe = 0;
    befunde.push({ art: "warnung", code: EINSATZ_BEFUND.PAUSE_ANGABE_FEHLT, text: "Keine Pausenangabe: gerechnet wird ohne Pause; bitte die tatsächlichen Pausen erfassen." });
  }
  const pauseGesamt = pausen ? pausen.reduce((a, p) => a + (p.bis - p.von) / MIN, 0) : summe;
  if (pauseGesamt >= dauerMin) return zu(EINSATZ_FEHLER.PAUSE_UNGUELTIG, "Die Pausen sind nicht kürzer als der Einsatz.");

  /* ---- Zerlegung an den Mitternachten der Zone ---- */
  const feiertagFn = typeof opt.feiertag === "function" ? opt.feiertag : null;
  if (!feiertagFn) befunde.push({ art: "warnung", code: EINSATZ_BEFUND.FEIERTAG_UNBEKANNT, text: "Kein Standort für die Feiertagsprüfung angegeben: Feiertage werden nicht berücksichtigt." });
  /** @type {any[]} */
  const abschnitte = [];
  let tag = betriebstag(new Date(s), zone);
  for (let n = 0; n <= EINSATZ_HARTGRENZE_TAGE + 1; n++) {
    const tagVon = zeitpunktAusWanduhr(tag, 0, zone), tagBis = zeitpunktAusWanduhr(addDays(tag, 1), 0, zone);
    const von = Math.max(s, tagVon), bis = Math.min(e, tagBis);
    if (bis > von) {
      const anw = (bis - von) / MIN;
      const fenster = nachtFenster(tag, zone);
      const nachtAnw = fenster.reduce((a, [f0, f1]) => a + ueberlapp(von, bis, f0, f1), 0) / MIN;
      const name = feiertagFn ? feiertagFn(tag) : null;
      abschnitte.push({ tag, monat: tag.slice(0, 7), wochentag: dow(tag), von: iso(von), bis: iso(bis), anwesenheitMin: anw,
        tagLaengeMin: (tagBis - tagVon) / MIN, feiertag: name || null,
        klasse: name ? "feiertag" : dow(tag) === 6 ? "sonntag" : dow(tag) === 5 ? "samstag" : "werktag",
        _von: von, _bis: bis, _nachtAnw: nachtAnw, _fenster: fenster });
    }
    if (tagBis >= e) break;
    tag = addDays(tag, 1);
  }
  /* ---- Pausen je Abschnitt ---- */
  if (pausen) {
    for (const a of abschnitte) {
      const teile = pausen.map((p) => ({ ...p, min: ueberlapp(a._von, a._bis, p.von, p.bis) / MIN })).filter((p) => p.min > 0);
      a.pauseMin = teile.reduce((x, p) => x + p.min, 0);
      a.pauseUnbezahltMin = teile.filter((p) => !p.bezahlt).reduce((x, p) => x + p.min, 0);
      a._nachtPause = a._fenster.reduce((x, [f0, f1]) => x + pausen.reduce((y, p) => y + ueberlapp(Math.max(a._von, p.von), Math.min(a._bis, p.bis), f0, f1), 0), 0) / MIN;
    }
  } else {
    /* Summe gleichmässig nach Anwesenheit verteilt, grösster Rest zuerst (die Summe stimmt exakt). */
    let rest = summe;
    const anteile = abschnitte.map((a, i) => { const x = summe * a.anwesenheitMin / dauerMin; return { i, fl: Math.floor(x), r: x - Math.floor(x) }; });
    rest -= anteile.reduce((x, y) => x + y.fl, 0);
    for (const t of [...anteile].sort((p, q) => q.r - p.r || p.i - q.i)) { if (rest <= 0) break; t.fl += 1; rest -= 1; }
    abschnitte.forEach((a, i) => { a.pauseMin = anteile[i].fl; a.pauseUnbezahltMin = anteile[i].fl; });
  }
  const abzugAlle = opt.pausenAbzug === "alle", abzugKeine = opt.pausenAbzug === "keine";
  for (const a of abschnitte) {
    a.arbeitMin = a.anwesenheitMin - a.pauseMin;                       // ArbZG: Ruhepausen sind keine Arbeitszeit, bezahlt oder nicht
    a.verguetungMin = a.anwesenheitMin - (abzugKeine ? 0 : abzugAlle ? a.pauseMin : a.pauseUnbezahltMin);
    a.nachtAnwesenheitMin = a._nachtAnw;
    a.nachtArbeitMin = pausen ? a._nachtAnw - a._nachtPause
      : a.anwesenheitMin > 0 ? Math.round(a._nachtAnw * a.arbeitMin / a.anwesenheitMin) : 0;
    const k = a.klasse;
    a.zuschlag = {
      anwesenheit: { nacht: a.nachtAnwesenheitMin, sonntag: k === "sonntag" ? a.anwesenheitMin : 0, feiertag: k === "feiertag" ? a.anwesenheitMin : 0, samstag: k === "samstag" ? a.anwesenheitMin : 0 },
      arbeitszeit: { nacht: a.nachtArbeitMin, sonntag: k === "sonntag" ? a.arbeitMin : 0, feiertag: k === "feiertag" ? a.arbeitMin : 0, samstag: k === "samstag" ? a.arbeitMin : 0 },
    };
    delete a._von; delete a._bis; delete a._nachtAnw; delete a._nachtPause; delete a._fenster;
  }
  /* ---- Summen, je Monat ---- */
  const leer = () => ({ anwesenheitMin: 0, pauseMin: 0, arbeitMin: 0, verguetungMin: 0,
    zuschlag: { anwesenheit: { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 }, arbeitszeit: { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 } } });
  const addieren = (z, a) => {
    for (const f of ["anwesenheitMin", "pauseMin", "arbeitMin", "verguetungMin"]) z[f] += a[f];
    for (const b of ["anwesenheit", "arbeitszeit"]) for (const art of ["nacht", "sonntag", "feiertag", "samstag"]) z.zuschlag[b][art] += a.zuschlag[b][art];
  };
  const summen = leer(), jeMonat = {};
  for (const a of abschnitte) { addieren(summen, a); addieren(jeMonat[a.monat] ??= { ...leer(), tage: [] }, a); jeMonat[a.monat].tage.push(a.tag); }
  const monate = Object.keys(jeMonat);

  /* ---- Befunde (nie unterdrückt) ---- */
  const ausDauer = dauerBefunde({ anwesenheitMin: summen.anwesenheitMin, pauseMin: pauseGesamt, jugendlich: opt.jugendlich === true,
    maxStunden: opt.maxStunden === undefined ? EINSATZ_MAX_STUNDEN_VORGABE : opt.maxStunden });
  befunde.push(...ausDauer.dauer);
  if (monate.length > 1) befunde.push({ art: "hinweis", code: EINSATZ_BEFUND.MONATSWECHSEL, text: "Der Einsatz reicht über einen Monatswechsel; die Anteile werden je Monat getrennt ausgewiesen." });
  if (abschnitte.some((a) => a.tagLaengeMin !== 1440)) befunde.push({ art: "hinweis", code: EINSATZ_BEFUND.UMSTELLUNG, text: "Der Einsatz berührt eine Nacht der Zeitumstellung; gerechnet wird mit der tatsächlich verstrichenen Zeit." });
  befunde.push(...ausDauer.recht);

  return { ok: true, zone, startAm: iso(s), endeAm: iso(e), anwesenheitMin: summen.anwesenheitMin, pauseMin: summen.pauseMin,
    arbeitMin: summen.arbeitMin, verguetungMin: summen.verguetungMin, abschnitte, summen, jeMonat, monate, befunde };
}

/**
 * Ruhezeit ab dem TATSÄCHLICHEN Dienstende bis zum nächsten Beginn (§ 5 ArbZG, nur Grundregel). Gerechnet in wirklich
 * verstrichener Zeit (Zeitumstellung, Kalendertagsgrenzen). Es gibt nie eine positive Rechtmäßigkeitsbewertung: Ausnahmen
 * (Opt-out, Tarif, § 5 Abs. 2/3 ArbZG) werden nicht unterstellt; `unterschritten` false heisst nur „Grundregel erfüllt“.
 * Bei Jugendlichen (`opt.jugendlich === true` oder `opt.person` unter 18 am Bezugstag bzw. Beginn des vorigen Einsatzes
 * `opt.bezugsTag ?? opt.startAm ?? e` in Europe/Berlin) gilt nach E7.2 verbindlich die harte 12-Stunden-Grenze
 * (§ 13 JArbSchG): `noetigStunden` ist mindestens 12, `unterschritten` ist `true` unter 12 h, und der Befund ist
 * `schwere: "danger"` — unabhängig vom Alt-Schalter.
 * @param {string} endeAm tatsächliches Ende des vorigen Einsatzes @param {string} naechsterBeginnAm Beginn des nächsten (Ist oder Plan)
 * @param {{einstellung?: unknown, jugendlich?: boolean, person?: any, bezugsTag?: string | number | Date, startAm?: string | number | Date}} [opt] einstellung = einstellungen.ruhezeit des Betriebs
 * @returns {{bewertbar: false, grund: string, befund?: {art: string, code: string, text: string}} | {bewertbar: true, stunden: number, noetigStunden: number, unterschritten: boolean, hinweis: string, befund?: {art: string, schwere: string, code: string, text: string}}}
 */
export function ruheNachEinsatz(endeAm, naechsterBeginnAm, opt = {}) {
  const e = lesen(endeAm), n = lesen(naechsterBeginnAm);
  if (e === null || n === null) return { bewertbar: false, grund: "Ende oder nächster Beginn fehlt als vollständiger Zeitpunkt." };
  if (n < e) return { bewertbar: false, grund: "Der nächste Beginn liegt vor dem Ende des vorigen Einsatzes (Überschneidung).",
    befund: { art: "warnung", code: EINSATZ_BEFUND.UEBERSCHNEIDUNG, text: "Zwei Einsätze derselben Person überschneiden sich; die Ruhezeit lässt sich nicht bewerten. Bitte durch die Leitung klären." } };
  const bezug = opt.bezugsTag ?? opt.startAm ?? e;
  const istJugend = opt.jugendlich === true || (opt.person != null && istMinderjaehrigAm(opt.person, bezug));
  const lage = ruhezeitLageFuer(opt.einstellung, opt.person, bezug, istJugend);
  const stunden = (n - e) / 3600000;
  const gerundet = Math.round(stunden * 100) / 100;
  const unterschritten = stunden < lage.stunden;
  /* E7.2 / PB-33 (§ 13 JArbSchG): harte 12-h-Sperre für Jugendliche (< 18 am Bezugstag/Beginn des vorigen Einsatzes). */
  const befund = istJugend && stunden < JUGEND_FREIZEIT_STUNDEN
    ? { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT,
      text: `${gerundet.toLocaleString("de-DE")} h Ruhezeit. Sperre (§ 13 JArbSchG): Jugendliche (< 18) brauchen nach der täglichen Arbeitszeit mindestens ${JUGEND_FREIZEIT_STUNDEN} Stunden ununterbrochene Freizeit.` }
    : undefined;
  return { bewertbar: true, stunden: gerundet, noetigStunden: lage.stunden, unterschritten,
    hinweis: "Nur die Grundregel; Ausnahmen werden nicht unterstellt und nicht bewertet.",
    ...(befund ? { befund } : {}) };
}

/**
 * Ruhezeiten zwischen aufeinanderfolgenden Einsätzen einer Person (nach Beginn sortiert).
 * Ein Eintrag mit `endeUnbekannt`/`beginnUnbekannt` (Text in `unbekannt`) macht die Ruhezeit auf dieser Seite sichtbar unbekannt.
 * @param {Array<{startAm: string, endeAm: string|null, beginnUnbekannt?: boolean, endeUnbekannt?: boolean, unbekannt?: string, jugendlich?: boolean}>} einsaetze
 * @param {{einstellung?: unknown, jugendlich?: boolean, person?: any, bezugsTag?: string | number | Date}} [opt]
 */
export function ruheFolge(einsaetze, opt = {}) {
  const l = (Array.isArray(einsaetze) ? einsaetze : []).filter((x) => objekt(x) && lesen(x.startAm) !== null).sort((a, b) => lesen(a.startAm) - lesen(b.startAm));
  const aus = [];
  for (let i = 0; i + 1 < l.length; i++) {
    const a = l[i], b = l[i + 1], text = a.endeUnbekannt ? a.unbekannt : b.beginnUnbekannt ? b.unbekannt : null;
    const ruheOpt = a.jugendlich === undefined ? { ...opt, startAm: a.startAm } : { ...opt, jugendlich: a.jugendlich, startAm: a.startAm };
    aus.push(text
      ? { nach: a.endeUnbekannt ? null : a.endeAm, vor: b.beginnUnbekannt ? null : b.startAm, bewertbar: false, grund: "Ende oder nächster Beginn unbekannt.",
        befund: { art: "hinweis", code: EINSATZ_BEFUND.RUHE_UNBEKANNT, text } }
      : { nach: a.endeAm, vor: b.startAm, ...ruheNachEinsatz(a.endeAm, b.startAm, ruheOpt) });
  }
  return aus;
}

/**
 * Schutz abgeschlossener Abrechnungsmonate: Berührt der Einsatz an irgendeinem Kalendertag einen abgeschlossenen Monat,
 * gibt es die Sperre des ersten solchen Monats (wie abschlussSperre), sonst null. Geprüft werden ALLE Kalendertage — nicht
 * nur der Schichttag —, damit ein Einsatz über den Monatswechsel nie still in einen abgeschlossenen Folgemonat läuft.
 * @param {object} m Betrieb @param {string} startAm @param {string} endeAm @param {string} [zone]
 * @param {number} [maxTage] längste Spanne, die der Aufrufer annimmt
 */
export function einsatzAbschlussSperre(m, startAm, endeAm, zone = BETRIEBSZONE, maxTage = EINSATZ_HARTGRENZE_TAGE) {
  const s = lesen(startAm), e = lesen(endeAm);
  if (s === null || e === null || e < s || !zoneErlaubt(zone)) return { status: 422, code: EINSATZ_FEHLER.ZEIT_UNGUELTIG, grund: "Zeitpunkte des Einsatzes ungültig." };
  /* Fail-closed: eine Spanne über der Hartgrenze wird nie teilweise geprüft (sonst fielen spätere Monate still durch). */
  if (e - s > maxTage * 1440 * MIN) return { status: 422, code: EINSATZ_FEHLER.UNPLAUSIBEL, grund: `Ein Einsatz über ${maxTage} Tage ist nicht plausibel.` };
  let tag = betriebstag(new Date(s), zone);
  const letzter = betriebstag(new Date(Math.max(s, e - 1)), zone);
  /* höchstens Hartgrenze + 2 Kalendertage (Anfangs- und Endtag angeschnitten); danach nie „nicht gesperrt“ */
  for (let n = 0; n <= maxTage + 2; n++) {
    const sp = abschlussSperre(m, tag);
    if (sp) return sp;
    if (tag >= letzter) return null;
    tag = addDays(tag, 1);
  }
  return { status: 422, code: EINSATZ_FEHLER.UNPLAUSIBEL, grund: "Die Tage des Einsatzes ließen sich nicht vollständig prüfen." };
}

/**
 * Der Einsatz hinter einem Stempel (Original, UTC-Zeitpunkte startAm/endeAm); null ohne beide. Pausen: nur die Summe
 * (die Stempeluhr kennt keine Lage).
 * @param {any} e Stempel @returns {{startAm: string, endeAm: string, pauseMin: number|null}|null}
 */
export function einsatzAusStempel(e) {
  if (!objekt(e) || lesen(e.startAm) === null || lesen(e.endeAm) === null) return null;
  const p = e.pause;
  return { startAm: e.startAm, endeAm: e.endeAm, pauseMin: Number.isInteger(p) && p >= 0 ? p : null };
}

/**
 * Der Einsatz hinter einer bestätigten Ist-Zeit (Uhrzeit-Paar am Schichttag, höchstens 24 Stunden): Beginn als Zeitpunkt
 * der Zone, Ende = Beginn + wirkliche Dauer (bruttoAm, Zeitumstellung). Nicht bestätigt oder ungültig → null.
 * @param {any} er Eintrag aus `erfassung` @param {string} tag Schichttag @param {string} [zone]
 */
export function einsatzAusErfassung(er, tag, zone = BETRIEBSZONE) {
  const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!objekt(er) || er.bestaetigt !== true || !UHR.test(String(er.start)) || !(UHR.test(String(er.ende)) || er.ende === "24:00") || !kalendertagEcht(tag)) return null;
  const startMin = Number(er.start.slice(0, 2)) * 60 + Number(er.start.slice(3));
  const s = zeitpunktAusWanduhr(tag, startMin, zone);
  const stunden = bruttoAm(tag, { start: er.start, ende: er.ende });
  if (!(stunden > 0)) return null;
  const e = s + Math.round(stunden * 60) * MIN;
  const p = er.pause;
  return { startAm: iso(s), endeAm: iso(e), pauseMin: Number.isInteger(p) && p >= 0 && p < Math.round(stunden * 60) ? p : null };
}

/**
 * Vorschlag zur Zusammenführung (nur lesend): Ein offen gebliebener Beginn und das nächste, ohne Beginn gestempelte
 * Ende (START_FEHLT) derselben Person können EIN zusammenhängender Einsatz sein — auch über mehrere Tage. Liegt
 * dazwischen ein neuer Beginn, gibt es keinen Vorschlag. Die Leitung entscheidet; geschrieben wird hier nichts (N08C-REST: Bestätigung).
 * @param {object} m Betrieb @param {string|number} personId
 * @returns {Array<{personId: string, beginnTag: string, endeTag: string, startAm: string, endeAm: string, dauerMin: number}>}
 */
export function einsatzVorschlaege(m, personId) {
  const st = objekt(m && m.einstempeln) ? m.einstempeln : {};
  const pre = `${personId}|`;
  const tage = Object.keys(st).filter((k) => k.startsWith(pre)).map((k) => k.slice(pre.length)).filter(kalendertagEcht).sort();
  const aus = [];
  for (const t of tage) {
    const a = st[`${pre}${t}`];
    if (!objekt(a) || !a.start || a.ende || lesen(a.startAm) === null) continue;
    const folge = tage.find((d) => d > t && objekt(st[`${pre}${d}`]) && (st[`${pre}${d}`].start || st[`${pre}${d}`].ende));
    const b = folge ? st[`${pre}${folge}`] : null;
    if (!b || b.start || lesen(b.endeAm) === null) continue;
    const dauerMin = (lesen(b.endeAm) - lesen(a.startAm)) / MIN;
    if (dauerMin > 0 && dauerMin <= EINSATZ_HARTGRENZE_TAGE * 1440)
      aus.push({ personId: String(personId), beginnTag: t, endeTag: folge, startAm: a.startAm, endeAm: b.endeAm, dauerMin });
  }
  return aus;
}
