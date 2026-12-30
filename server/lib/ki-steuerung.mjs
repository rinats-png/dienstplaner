/* ==========================================================================
   INTELLIGENCE — BETRIEBSSTEUERUNG (WP-I16)

   Je Betrieb: Hauptschalter, Schalter je Funktion (F1…F18), die Frage nach
   Betriebsrat/Personalrat/MAV und die Pause. Alles steht in
   `einstellungen.kiSteuerung` des Betriebs und läuft durch den einen
   Speicherweg (zusammenfuehren, server/lib/rechte.mjs) — kein neuer Weg.

   Vorgabe: ALLES AUS. Fehlt etwas, ist es ungültig oder nicht lesbar, ist die
   Antwort nein (fail closed). Dieses Modul schaltet nichts ein, verdrahtet
   nichts und liest keine Umgebung: Der Prozessschalter kommt als Parameter
   (`prozess`, "an" nur bei genau diesem Wert) vom Aufrufer; das Anbinden an die
   Umgebung (server.mjs) bleibt Betreiberfreigabe.

   WER DARF WAS (Betreiberentscheidung P2-8, Variante A, 2026-11-25; produktive Rechte und endgültige
   Wiederaktivierungsregeln erst nach rechtlicher Prüfung — hier gebaut und getestet, nicht freigegeben):
   - Leitung (Rolle „leitung“, nicht Demo): Hauptschalter, Schalter je Funktion, die Frage nach der
     Mitbestimmungsvertretung, die Pause (des Betriebsrats) AUFHEBEN (Wiederaktivierung) und eine EIGENE Pause
     (`leitungPause`) SETZEN und aufheben (Betreiberentscheidung 2026-11-26): ausdrücklich, ohne den Betreiberschalter
     CENTRIC_KI_BR_PAUSE. ZWEI getrennte Pausen mit eigenem Stempel (`am`/`nr`/`vonRolle`): `pause` (Betriebsrat; im Altbestand
     auch die frühere „ja“-Pause) und `leitungPause` (Leitung, auch die Antwort „ja“). Intelligence ist pausiert, solange EINE aktiv
     ist; keine überschreibt oder hebt die andere auf. Die besondere Konten-Sperre (Betriebsrat-Zugänge) löst NUR `pause` aus
     (kiBrPauseAktiv), nie die Leitungspause.
   - Betriebsrat: ausschließlich die Pause SETZEN — und nur, wenn der Betreiberschalter CENTRIC_KI_BR_PAUSE
     nicht auf „aus“ steht (Vorgabe AN seit 19.12.2026, § 6.5; der Aufrufer reicht ihn als `schalter` durch, dieses Modul liest keine Umgebung).
     Aus: der Betriebsrat schreibt nirgends, wie bisher.
   - Die Antwort „ja“ auf die Frage setzt die Leitung-Pause (Server, nicht die Anfrage; Betreiberentscheidung 2026-11-26, spät);
     sie gilt, bis die Leitung sie aufhebt.
   - Sperre durch das System (`systemSperre`, Betreiberentscheidung 01.12.): setzt nur der Server, wenn er einen unlesbaren Stand ersetzt
     (Rolle „system“, eigenes Ereignis „system-sperre“); sie ist keine Pause des Betriebsrats und löst die Konten-Sperre nicht aus.
     Aufheben nur die Leitung (Compare-and-set), Ereignis „system-sperre-aufgehoben“.
   - Alle anderen Rollen (Planung, Schichtverantwortung, Beschäftigte, Kunde, Betreiber, Demo): nie. Die Planung
     sieht den Stand, ändert ihn nicht.
   - Die normale Dienstplanung bleibt unberührt: Die Pause sperrt nur `intelligenceErlaubt`.
   - Rollenvergabe (roles.assign) hebelt die Schutzfunktion nicht aus: Bei aktiver Pause lassen sich Betriebsrat-Konten
     weder anlegen, ändern noch entfernen (`betriebsratKontenSperre`, eingehängt in `rollenwechselErlaubt`); jede
     Änderung an Betriebsrat-Konten steht im Betriebsprotokoll (`betriebsratKontenZeilen`).
   - Pausierung bei der Leitung VERLANGEN (Betreiberentscheidung A-6, 03.12.2026; CENTRIC_KI_BR_PAUSE bleibt aus): Der Betriebsrat
     (die Rolle der Mitbestimmungsvertretung) legt im eigenen Betrieb ein Verlangen an (`pauseVerlangen`, Status „offen“), unabhängig vom
     Schalter. Es pausiert NICHTS und setzt keinen Schalter; die Leitung bekommt eine Server-Mitteilung (vorhandener Zustellweg) und
     entscheidet selbst: „abgelehnt“ oder „pausiert“ — Letzteres nur, wenn Intelligence tatsächlich pausiert ist (ihre eigene
     `leitungPause`, ausdrücklich in derselben oder einer früheren Anfrage gesetzt). Compare-and-set auf die Revisionsnummer `nr`; ein
     offenes Verlangen genügt (kein zweites, keine zweite Mitteilung).
   Wer, was und wann steht im Protokoll des Betriebs (Rolle und Personenkennung, nie Namen oder Inhalte); wann und
   von wem setzt der Server, mitgeschickte Werte zählen nie.

   Dieses Modul importiert nichts aus dem Intelligence-Ordner (Rechenkern-Grenze); die
   Funktionsliste und die Rollenliste sind hier festgehalten und werden von
   pruefungen/intelligence-steuerung.test.js mit der Positivliste abgeglichen.
   ========================================================================== */

import { servermitteilung } from "./mitteilungen.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { laufenderTag } from "./planfreigabe.mjs";
import { MEHRARBEIT, MEHRARBEIT_FELD, mehrarbeitWertOk, mehrarbeitGrenzen } from "./planer-mehrarbeit.mjs";

/** F1…F18 (Spiegel von FUNKTIONEN_IDS in schemas.mjs, per Test abgeglichen). */
export const KI_FUNKTIONEN = Object.freeze(["F1", "F2", "F3", "F4", "F5", "F6", "F7A", "F8", "F9", "F10",
  "F11", "F12", "F13", "F14", "F15", "F16", "F17", "F18"]);
/** Rollen, die überhaupt auslösen dürfen (Spiegel von ROLLEN_ERLAUBT, per Test abgeglichen). */
export const KI_ROLLEN_AUSLOESEN = Object.freeze(["leitung", "planer", "mitarbeiter"]);
/** Funktionen, die nicht eingeschaltet werden dürfen (Spiegel von FREISCHALTUNG_GESPERRT, per Test abgeglichen). Derzeit keine:
    F7A ist für den lokalen, serverseitig maskierten Weg freigegeben; externe Modellaufrufe bleiben am Budget-Tor (apiBudget) zu. */
export const KI_GESPERRT = Object.freeze({});

export const KI_FELD = "kiSteuerung";
const KI_TEILE = Object.freeze(["betrieb", "funktion", "frage", "pauseAufheben", "pauseSetzen", "leitungPause", "planerModus", "planerSchalter", "planerMehrarbeit", "planerGewichte", "systemSperre",
  "pauseVerlangen", "verlangenEntscheiden"]);
/** A-6: Status des Verlangens `kiSteuerung.pauseVerlangen` ({ status, nr, am, vonRolle, vonPerson }). */
export const KI_VERLANGEN_STATUS = Object.freeze(["offen", "pausiert", "abgelehnt"]);
/** A-6: Art der Server-Mitteilung an die Leitung (mitteilungen.mjs ZUSTELLARTEN; Kennung „n-kipause-…“, nurVomServer). */
export const KI_VERLANGEN_ART = "kiPauseVerlangt";
const KI_VERLANGEN_TITEL = "Pausierung der Intelligence verlangt";
const KI_VERLANGEN_TEXT = "Die Arbeitnehmervertretung verlangt, die Intelligence-Funktionen dieses Betriebs zu pausieren. Bitte in den Einstellungen "
  + "entscheiden. Bis dahin läuft alles unverändert; die normale Dienstplanung ist nicht betroffen.";
/** Sperre durch das System (Betreiberentscheidung 01.12., Review PR #715): `kiSteuerung.systemSperre` ({ aktiv, nr, am, vonRolle, vonPerson }).
    Setzt NUR der Server, wenn er einen unlesbaren Stand ersetzt (Rolle `system`); sie sperrt Intelligence wie eine Pause, ist aber weder
    eine Pause des Betriebsrats noch der Leitung und löst die Betriebsrat-Kontensperre nicht aus (kiBrPauseAktiv liest nur `pause`).
    Aufheben nur die Leitung, protokolliert, Compare-and-set wie bei den Pausen. */
export const KI_SYSTEM_SPERRE = "systemSperre";
const SYSTEM_SPERRE_HINWEIS = "Stand der Steuerung nicht lesbar; der frühere Zustand der Pause des Betriebsrats ist nicht bekannt.";
/** Betriebsmodus der Planer-Funktion (WP-I7 Teil 5, Betreiberentscheidung 26.11.): aus, nur auf Knopfdruck, automatisch. Gespeichert in
    `kiSteuerung.planerModus` ({ modus, am, vonRolle, vonPerson }); ändern darf nur die Leitung. Ein fehlender oder unbekannter Wert ist
    hier nie „automatisch“: was gilt, sagt planerModusWirksam (engine/planer.mjs; Vorgabe AUS bis zur Freigabe). */
export const KI_PLANER_MODI = Object.freeze(["aus", "knopfdruck", "automatisch"]);
/** Eigener Schalter des deterministischen Planers je Betrieb (WP-I7 Teil 6, Betreiberentscheidung 27.11.): `kiSteuerung.planerSchalter`
    ({ an, am, vonRolle, vonPerson }), getrennt von den Funktionen mit Modellaufrufen (F13 „Planvorschlag“ bleibt nur die KI-Erklärfunktion).
    Ändern darf nur die Leitung (nicht Demo). Fehlend oder unlesbar = AUS. Vorrangig bleiben Pause, Hauptschalter und die Frage nach der
    Mitbestimmungsvertretung (kiPlanerEntscheidung); global PLANER_AN (engine/planer.mjs). */
export const KI_PLANER_SCHALTER = "planerSchalter";
/** Mehrarbeit im Planvorschlag je Betrieb (Betreiberentscheidung, Planer Nr. 1; planer-mehrarbeit.mjs): `kiSteuerung.planerMehrarbeit`
    ({ dienste, am, vonRolle, vonPerson }) — höchstens so viele Dienste über dem Monatssoll je Vollzeitkraft. Ändern darf nur die Leitung
    (nicht Demo); der Server nimmt nur ganze Zahlen von 0 bis zur Grenze des Betriebs an (mehrarbeitGrenzen). Fehlend oder unlesbar = Standard
    (bisheriges Verhalten, nie mehr). Der Wert lockert keine Regel: jede Einteilung besteht dieselbe Einsatzprüfung. */
export const KI_PLANER_MEHRARBEIT = MEHRARBEIT_FELD;
/** Weiche Optimierungsgewichte des Planers je Betrieb (P0-A, § 4.5): `kiSteuerung.planerGewichte` ({ besetzung, sollTreue, fairness, wunsch,
    stabilitaet, mehrarbeitScheu, am, vonRolle, vonPerson }), ganze Zahlen 0..100 (besetzung: 1..100). Ändern darf nur die Leitung (nicht Demo)
    über PUT /api/bestand (derzeit ohne eigene Eingabemaske).
    Wirkung im Planer (`engine/planer.mjs`, `rangVergleich`): sortiert ausschließlich die vier weichen Stufen (`soll` ← `sollTreue`,
    `verteilung` ← `fairness`, `wunsch` ← `wunsch`, `stabilitaet` ← `stabilitaet`) absteigend in streng lexikografischer Reihenfolge
    (Gleichstand: Programmreihenfolge); eine gewichtete Summe zwischen Stufen gibt es nicht. `besetzung` und `mehrarbeitScheu` werden geprüft
    und gespeichert, verändern `rangVergleich` aber nicht (`besetzung` bleibt harte Stufe; `mehrarbeitScheu` wird nur in Alternativprofilen
    mitgeführt). Lockert niemals harte Stufen oder Ausschlussbedingungen (Gesetz/ArbZG, Qualifikation, Abwesenheit, Anheftung, veröffentlichte
    Monate, Muss-Vorgaben). Hinweis: in `PLANER_GEWICHTE_STANDARD` liegt `stabilitaet` (50) über `wunsch` (40); ohne gespeicherte
    `planerGewichte` gilt dagegen die feste `RANGFOLGE` (`wunsch` vor `stabilitaet`). */
export const KI_PLANER_GEWICHTE = "planerGewichte";
export const PLANER_GEWICHTE_SCHLUESSEL = Object.freeze(["besetzung", "sollTreue", "fairness", "wunsch", "stabilitaet", "mehrarbeitScheu"]);
export const PLANER_GEWICHTE_STANDARD = Object.freeze({ besetzung: 100, sollTreue: 70, fairness: 60, wunsch: 40, stabilitaet: 50, mehrarbeitScheu: 60 });
export const KI_PROTOKOLL_GRENZE = 200;
export const KI_FRAGE_ANTWORTEN = Object.freeze(["ja", "nein"]);

export const KI_RECHTE = Object.freeze({
  leitung: Object.freeze(["betrieb", "funktion", "frage", "pauseAufheben", "leitungPause", "planerModus", "planerSchalter", "planerMehrarbeit", "planerGewichte", "systemSperre", "verlangenEntscheiden"]),
  /* pauseSetzen nur hinter CENTRIC_KI_BR_PAUSE (kiPauseDurchBetriebsrat); pauseVerlangen ohne Schalter (A-6). */
  betriebsrat: Object.freeze(["pauseSetzen", "pauseVerlangen"]),
});

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* ------------------------------------------------------------------ Lesen */

const stempelOk = (s) => istObjekt(s) && typeof s.am === "string" && s.am.length <= 40
  && (s.vonRolle === undefined || typeof s.vonRolle === "string")
  && (s.vonPerson === undefined || s.vonPerson === null || typeof s.vonPerson === "string" || typeof s.vonPerson === "number");

/* Die Pause trägt zusätzlich eine Revisionsnummer `nr` (nur der Server vergibt sie, je Setzen/Aufheben +1). Fehlt sie, gilt 0. */
const nrOk = (n) => n === undefined || (Number.isInteger(n) && n >= 0 && n <= 1e9);
const pauseOk = (p) => istObjekt(p) && typeof p.aktiv === "boolean" && stempelOk(p) && nrOk(p.nr);
const nrVon = (p) => (p && Number.isInteger(p.nr) ? p.nr : 0);
const planerModusOk = (x) => istObjekt(x) && typeof x.modus === "string" && KI_PLANER_MODI.includes(x.modus) && stempelOk(x);
const schalterOk = (x) => istObjekt(x) && typeof x.an === "boolean" && stempelOk(x);
const mehrarbeitOk = (x) => istObjekt(x) && mehrarbeitWertOk(x.dienste) && stempelOk(x);
const gewichtWertOk = (k, v) => Number.isInteger(v) && v >= (k === "besetzung" ? 1 : 0) && v <= 100;
export function planerGewichteOk(x) {
  if (!istObjekt(x) || !stempelOk(x)) return false;
  let mindestEins = false;
  for (const k of PLANER_GEWICHTE_SCHLUESSEL) {
    if (!hat(x, k)) continue;
    if (!gewichtWertOk(k, x[k])) return false;
    mindestEins = true;
  }
  return mindestEins;
}
/** Normalisiert beliebige Teil-Gewichte auf die vollständige Positivliste (ungültige/fehlende Werte = Standard). */
export function planerGewichteNormalisieren(x) {
  const o = istObjekt(x) ? x : {};
  /** @type {Record<string, number>} */
  const aus = {};
  for (const k of PLANER_GEWICHTE_SCHLUESSEL) aus[k] = gewichtWertOk(k, o[k]) ? o[k] : PLANER_GEWICHTE_STANDARD[k];
  return Object.freeze(aus);
}
const verlangenOk = (x) => istObjekt(x) && KI_VERLANGEN_STATUS.includes(x.status) && stempelOk(x) && nrOk(x.nr);

/**
 * Der gespeicherte Stand, streng gelesen. Alles Ungültige heißt „nicht vorhanden“
 * (also aus); ein einzelner kaputter Eintrag macht nur sich selbst zu „aus“.
 * @param {any} e einstellungen des Betriebs
 * @returns {null | { betrieb: any, funktionen: Record<string, any>, betriebsratFrage: any, pause: any, pauseUngueltig: boolean, leitungPause: any, leitungPauseUngueltig: boolean, planerMehrarbeit: any, planerGewichte: any, planerModus: any, planerModusUngueltig: boolean, planerSchalter: any, planerSchalterUngueltig: boolean, systemSperre: any, systemSperreUngueltig: boolean, systemSperreNeu?: boolean, pauseVerlangen: any, protokoll: any[] }}
 */
export function kiSteuerungLesen(e) {
  if (!istObjekt(e) || !hat(e, KI_FELD) || !istObjekt(e[KI_FELD])) return null;
  const s = e[KI_FELD];
  const fn = {};
  if (istObjekt(s.funktionen)) {
    for (const id of KI_FUNKTIONEN) {
      if (hat(s.funktionen, id) && istObjekt(s.funktionen[id]) && typeof s.funktionen[id].an === "boolean" && stempelOk(s.funktionen[id]))
        fn[id] = { ...s.funktionen[id] };
    }
  }
  return {
    betrieb: istObjekt(s.betrieb) && typeof s.betrieb.an === "boolean" && stempelOk(s.betrieb) ? { ...s.betrieb } : null,
    funktionen: fn,
    betriebsratFrage: istObjekt(s.betriebsratFrage) && KI_FRAGE_ANTWORTEN.includes(s.betriebsratFrage.antwort) && stempelOk(s.betriebsratFrage)
      ? { ...s.betriebsratFrage } : null,
    pause: pauseOk(s.pause) ? { ...s.pause } : null,
    pauseUngueltig: hat(s, "pause") && !pauseOk(s.pause),
    leitungPause: pauseOk(s.leitungPause) ? { ...s.leitungPause } : null,
    leitungPauseUngueltig: hat(s, "leitungPause") && !pauseOk(s.leitungPause),
    planerModus: planerModusOk(s.planerModus) ? { ...s.planerModus } : null,
    planerModusUngueltig: hat(s, "planerModus") && !planerModusOk(s.planerModus),
    planerSchalter: schalterOk(s.planerSchalter) ? { ...s.planerSchalter } : null,
    planerSchalterUngueltig: hat(s, "planerSchalter") && !schalterOk(s.planerSchalter),
    /* Mehrarbeit im Planvorschlag: ein unlesbarer Wert gilt als nicht vorhanden (Standard), er sperrt nichts. */
    planerMehrarbeit: mehrarbeitOk(s[KI_PLANER_MEHRARBEIT]) ? { ...s[KI_PLANER_MEHRARBEIT] } : null,
    /* Weiche Optimierungsgewichte (P0-A, § 4.5): ein unlesbarer Wert gilt als nicht vorhanden (feste Rangfolge ohne Gewichte), er lockert nichts. */
    planerGewichte: planerGewichteOk(s[KI_PLANER_GEWICHTE]) ? { ...s[KI_PLANER_GEWICHTE] } : null,
    systemSperre: pauseOk(s[KI_SYSTEM_SPERRE]) ? { ...s[KI_SYSTEM_SPERRE] } : null,
    systemSperreUngueltig: hat(s, KI_SYSTEM_SPERRE) && !pauseOk(s[KI_SYSTEM_SPERRE]),
    /* A-6: ein ungültiges Verlangen gilt als nicht vorhanden; es pausiert ohnehin nichts. */
    pauseVerlangen: verlangenOk(s.pauseVerlangen) ? { ...s.pauseVerlangen } : null,
    protokoll: Array.isArray(s.protokoll) ? s.protokoll.filter((x) => istObjekt(x) && typeof x.art === "string" && stempelOk(x)).slice(-KI_PROTOKOLL_GRENZE) : [],
  };
}

/* ----------------------------------------------------------------- Helfer */

/**
 * Darf diese Funktion in diesem Betrieb für diese Rolle jetzt laufen — mit dem Grund, wenn nicht.
 * Alle Bedingungen müssen ausdrücklich erfüllt sein; alles Fehlende oder Ungültige heißt nein.
 *   1. Prozessschalter genau "an" (Parameter `prozess`, vom Aufrufer aus der Umgebung gelesen; Vorgabe aus)
 *   2. Rolle in KI_ROLLEN_AUSLOESEN (Betriebsrat, Betreiber, Kunde, Schichtverantwortung nie)
 *   3. Funktion F1…F18 (nicht gesperrt)
 *   4. Hauptschalter des Betriebs an
 *   5. Frage nach der Mitbestimmungsvertretung beantwortet
 *   6. Pause ausdrücklich nicht aktiv (die Leitung hat aufgehoben oder es gibt keine Vertretung)
 *   7. Schalter der Funktion an
 * @param {any} betrieb der Betrieb (Mandant) mit `einstellungen`
 * @param {string} funktion
 * @param {string} rolle
 * @param {{ prozess?: unknown }} [o]
 * @returns {{ erlaubt: boolean, code: "OK" | "KI_AUS" | "KI_PAUSIERT" | "KI_FUNKTION" | "KI_ROLLE" | "KI_EINGABE" }}
 */
export function intelligenceEntscheidung(betrieb, funktion, rolle, o = {}) {
  try {
    const nein = (code) => ({ erlaubt: false, code });
    if (typeof funktion !== "string" || typeof rolle !== "string" || !istObjekt(betrieb)) return nein("KI_EINGABE");
    if (!o || o.prozess !== "an") return nein("KI_AUS");
    if (!KI_FUNKTIONEN.includes(funktion) || hat(KI_GESPERRT, funktion)) return nein("KI_FUNKTION");
    if (!KI_ROLLEN_AUSLOESEN.includes(rolle)) return nein("KI_ROLLE");
    const code = kiBetriebsEntscheidung(betrieb.einstellungen, funktion);
    return code === "OK" ? { erlaubt: true, code } : nein(code);
  } catch {
    return { erlaubt: false, code: "KI_EINGABE" };
  }
}

/**
 * Der betriebliche Teil der Entscheidung (Schritte 4–7 oben, eine Stelle; der Planer hat seit WP-I7 Teil 6 einen eigenen Schalter,
 * kiPlanerEntscheidung — F13 schaltet ihn nicht mehr): Pause (auch ein
 * unlesbarer Stand) vor jedem Schalter, Hauptschalter an, Frage nach der Mitbestimmungsvertretung beantwortet („ja“ erst nach
 * aufgehobener Pause), Schalter der Funktion an. Ohne Rolle und Prozessschalter (die prüft der Aufrufer). Rein; wirft nie.
 * @param {any} einstellungen @param {string} funktion
 * @returns {"OK" | "KI_AUS" | "KI_PAUSIERT" | "KI_FUNKTION" | "KI_EINGABE"}
 */
export function kiBetriebsEntscheidung(einstellungen, funktion) {
  try {
    if (typeof funktion !== "string" || !KI_FUNKTIONEN.includes(funktion) || hat(KI_GESPERRT, funktion)) return "KI_FUNKTION";
    const v = betriebsVoraussetzungen(einstellungen);
    if (v.code !== "OK") return v.code;
    if (!hat(v.s.funktionen, funktion) || v.s.funktionen[funktion].an !== true) return "KI_AUS";
    return "OK";
  } catch {
    return "KI_EINGABE";
  }
}

/**
 * Die gemeinsamen Voraussetzungen des Betriebs (Schritte 4–6, eine Stelle für Funktionen und Planer): Pause (auch ein unlesbarer Stand)
 * vor jedem Schalter, Hauptschalter an, Frage nach der Mitbestimmungsvertretung beantwortet („ja“ erst nach aufgehobener Pause).
 * Wirft nur bei Programmfehlern (die Aufrufer fangen).
 * @param {any} einstellungen
 * @returns {{ code: "OK" | "KI_AUS" | "KI_PAUSIERT", s: any }}
 */
function betriebsVoraussetzungen(einstellungen) {
  if (kiSteuerungUnlesbar(einstellungen)) return { code: "KI_PAUSIERT", s: null };
  const s = kiSteuerungLesen(einstellungen);
  if (!s) return { code: "KI_AUS", s };
  /* Die Pause geht vor jedem Schalter. Ein unlesbarer Pausenstand (vorhanden, aber ungültig) zählt als aktiv. */
  if (s.pauseUngueltig || (s.pause && s.pause.aktiv === true) || s.leitungPauseUngueltig || (s.leitungPause && s.leitungPause.aktiv === true)
    || s.systemSperreUngueltig || (s.systemSperre && s.systemSperre.aktiv === true)) return { code: "KI_PAUSIERT", s };
  if (!s.betrieb || s.betrieb.an !== true) return { code: "KI_AUS", s };
  if (!s.betriebsratFrage) return { code: "KI_AUS", s };
  /* „Ja“: erst nach der ausdrücklichen Aufhebung einer Pause durch die Leitung (vorhanden und aufgehoben) — die „ja“-Pause liegt
     heute in `leitungPause`, im Altbestand in `pause`; ohne jede aufgehobene Pause bleibt es gesperrt (fail closed). */
  if (s.betriebsratFrage.antwort === "ja" && !((s.leitungPause && s.leitungPause.aktiv === false) || (s.pause && s.pause.aktiv === false))) return { code: "KI_PAUSIERT", s };
  return { code: "OK", s };
}

/**
 * Der betriebliche Teil der Entscheidung für den deterministischen Planer (WP-I7 Teil 6, Betreiberentscheidung 27.11.): dieselben
 * Voraussetzungen wie jede Funktion (Pause, Hauptschalter, Mitbestimmungsfrage; betriebsVoraussetzungen), dann der EIGENE Schalter
 * `planerSchalter` — nicht F13 (Modellaufrufe). Fehlend oder unlesbar = AUS. Rein; wirft nie.
 * @param {any} einstellungen
 * @returns {"OK" | "KI_AUS" | "KI_PAUSIERT" | "KI_EINGABE"}
 */
export function kiPlanerEntscheidung(einstellungen) {
  try {
    const v = betriebsVoraussetzungen(einstellungen);
    if (v.code !== "OK") return v.code;
    if (v.s.planerSchalterUngueltig || !v.s.planerSchalter || v.s.planerSchalter.an !== true) return "KI_AUS";
    return "OK";
  } catch {
    return "KI_EINGABE";
  }
}

/** Kurzform: nur ja oder nein. Der Aufrufer reicht den Prozessschalter als `{ prozess }` durch. */
export function intelligenceErlaubt(betrieb, funktion, rolle, o = {}) {
  return intelligenceEntscheidung(betrieb, funktion, rolle, o).erlaubt === true;
}

/* ---------------------------------------------------------------- Schreiben */

const wer = (sitzung) => (sitzung && (typeof sitzung.person === "string" || typeof sitzung.person === "number") ? sitzung.person : null);

/**
 * Wendet die Absicht einer Anfrage auf den gespeicherten Stand an. Rein; wirft nie.
 * Die Absicht hat dieselbe Gestalt wie der Stand: betrieb.an, funktionen.<id>.an, betriebsratFrage.antwort,
 * pause.aktiv. Alles andere (am, von, Protokoll) zählt nicht. Ein unveränderter Wert ist keine Änderung.
 * @param {ReturnType<typeof kiSteuerungLesen>} alt
 * @param {any} absicht
 * @param {{ rolle: string, person?: any, demo?: boolean }} sitzung
 * @param {string} jetzt ISO-Zeit
 * @param {{ systemSperreArt?: string, mehrarbeitHoechst?: number }} [o] Art des selbst unlesbaren gespeicherten Werts der Sperre durch das System (für den Vermerk, nie der Inhalt); `mehrarbeitHoechst`: höchste einstellbare Mehrarbeit dieses Betriebs (planer-mehrarbeit.mjs)
 * @returns {{ grund: string } | { stand: any, ereignisse: any[] }}
 */
export function kiSteuerungAnwenden(alt, absicht, sitzung, jetzt, o = {}) {
  const darfRecht = (r) => !!sitzung && sitzung.demo !== true && Object.hasOwn(KI_RECHTE, sitzung.rolle) && KI_RECHTE[sitzung.rolle].includes(r);
  const stand = alt
    ? { betrieb: alt.betrieb, funktionen: { ...alt.funktionen }, betriebsratFrage: alt.betriebsratFrage, pause: alt.pauseUngueltig ? { aktiv: true, nr: 1, am: jetzt, vonRolle: "system", vonPerson: null } : alt.pause,
      leitungPause: alt.leitungPauseUngueltig ? { aktiv: true, nr: 1, am: jetzt, vonRolle: "system", vonPerson: null } : alt.leitungPause,
      /* Unlesbarer Betriebsmodus: beim nächsten Schreiben AUS (fail closed), nie geraten. */
      planerModus: alt.planerModusUngueltig ? { modus: "aus", am: jetzt, vonRolle: "system", vonPerson: null } : alt.planerModus,
      /* Unlesbarer Schalter des Planers: beim nächsten Schreiben AUS (fail closed). */
      planerSchalter: alt.planerSchalterUngueltig ? { an: false, am: jetzt, vonRolle: "system", vonPerson: null } : alt.planerSchalter,
      planerMehrarbeit: alt.planerMehrarbeit || null,
      planerGewichte: alt.planerGewichte || null,
      /* Sperre durch das System: neu (unlesbarer Stand wird ersetzt) oder selbst unlesbar ⇒ aktiv, Rolle system (fail closed). */
      systemSperre: alt.systemSperreNeu || alt.systemSperreUngueltig ? { aktiv: true, nr: 1, am: jetzt, vonRolle: "system", vonPerson: null } : (alt.systemSperre || null),
      pauseVerlangen: alt.pauseVerlangen || null,
      protokoll: [...alt.protokoll] }
    : { betrieb: null, funktionen: {}, betriebsratFrage: null, pause: null, leitungPause: null, planerModus: null, planerSchalter: null, planerMehrarbeit: null, planerGewichte: null, systemSperre: null,
      pauseVerlangen: null, protokoll: [] };
  const ereignisse = [];
  if (absicht === undefined || absicht === null) return { stand, ereignisse };
  /* Ohne Recht an irgendeinem Teil zählt die Anfrage nicht: Der gespeicherte Stand bleibt (wie branchenmoduleZusammen). */
  if (!KI_TEILE.some(darfRecht)) return { stand, ereignisse };
  if (!istObjekt(absicht)) return { grund: "Intelligence-Steuerung: erwartet wird ein Objekt." };
  const stempel = { am: jetzt, vonRolle: sitzung && typeof sitzung.rolle === "string" ? sitzung.rolle : "unbekannt", vonPerson: wer(sitzung) };

  /* Jeder Teil zählt nur für die Rolle, die ihn ändern darf. Für jede andere Rolle wird der gesendete Wert
     ignoriert und der gespeicherte bleibt — eine veraltete Kopie scheitert so nie an Teilen, die sie nicht ändern darf
     (und eine Fälschung bleibt ohne Wirkung). Abgewiesen wird nur, wer sein Recht mit ungültigen Werten ausübt. */
  if (hat(absicht, "pause") && (darfRecht("pauseSetzen") || darfRecht("pauseAufheben"))) {
    const p = absicht.pause;
    if (!istObjekt(p) || (hat(p, "aktiv") && typeof p.aktiv !== "boolean")) return { grund: "Intelligence-Steuerung: Die Pause braucht den Wert „aktiv“ (wahr oder falsch)." };
    const jetztAktiv = stand.pause ? stand.pause.aktiv === true : false;
    /* Setzen nur mit dem Recht des Betriebsrats (nur über kiPauseDurchBetriebsrat, hinter dem Schalter), Aufheben nur mit dem
       der Leitung; die jeweils andere Richtung zählt nicht. Die Leitung setzt hier nie: ihre eigene Pause ist `leitungPause`. */
    const setzen = hat(p, "aktiv") && p.aktiv === true && !jetztAktiv && darfRecht("pauseSetzen");
    /* Aufheben ist ein Compare-and-set auf den Stempel der Pause: Die Anfrage muss die Pause nennen, die die Leitung gesehen
       hat (`am` UND die vom Server vergebene Revisionsnummer `nr`; `am` allein genügt nicht, weil Aufheben und erneutes
       Pausieren in dieselbe Millisekunde fallen können). Eine veraltete oder blinde Kopie (Rückschreiben einer älteren Sicht) hebt eine neuere Pause nie auf.
       Ein unlesbarer Pausenstand lässt sich ohne Stempel aufheben (sonst bliebe er für immer gesperrt). */
    const gesehen = !!alt && (alt.pauseUngueltig || (!!alt.pause && typeof p.am === "string" && p.am === alt.pause.am
      && typeof p.nr === "number" && p.nr === nrVon(alt.pause)));
    const aufheben = hat(p, "aktiv") && p.aktiv === false && jetztAktiv && gesehen && darfRecht("pauseAufheben");
    if (setzen || aufheben) {
      stand.pause = { aktiv: p.aktiv, nr: nrVon(stand.pause) + 1, ...stempel };
      ereignisse.push({ art: p.aktiv ? "pause-gesetzt" : "pause-aufgehoben", ziel: "betrieb", wert: p.aktiv, ...stempel });
    }
  }
  /* Die EIGENE Pause der Leitung (Betreiberentscheidung 2026-11-26): eigener Zustand mit eigenem Stempel, ohne den Schalter; sie
     berührt `pause` (Betriebsrat, „ja“) nie, und das Aufheben berührt nur sie. Aufheben wieder als Compare-and-set (am UND nr). */
  if (hat(absicht, "leitungPause") && darfRecht("leitungPause")) {
    const p = absicht.leitungPause;
    if (!istObjekt(p) || (hat(p, "aktiv") && typeof p.aktiv !== "boolean")) return { grund: "Intelligence-Steuerung: Die Pause der Leitung braucht den Wert „aktiv“ (wahr oder falsch)." };
    const jetztAktiv = stand.leitungPause ? stand.leitungPause.aktiv === true : false;
    const setzen = hat(p, "aktiv") && p.aktiv === true && !jetztAktiv;
    const gesehen = !!alt && (alt.leitungPauseUngueltig || (!!alt.leitungPause && typeof p.am === "string" && p.am === alt.leitungPause.am
      && typeof p.nr === "number" && p.nr === nrVon(alt.leitungPause)));
    const aufheben = hat(p, "aktiv") && p.aktiv === false && jetztAktiv && gesehen;
    if (setzen || aufheben) {
      stand.leitungPause = { aktiv: p.aktiv, nr: nrVon(stand.leitungPause) + 1, ...stempel };
      ereignisse.push({ art: p.aktiv ? "leitungspause-gesetzt" : "leitungspause-aufgehoben", ziel: "betrieb", wert: p.aktiv, ...stempel });
    }
  }
  /* Sperre durch das System: nur AUFHEBEN, nur die Leitung (setzen kann sie nur der Server). Compare-and-set auf am UND nr der GESPEICHERTEN
     Sperre (Review #716 C-3): Im ersetzenden Schreibvorgang gibt es noch keine gespeicherte Sperre, also kein Aufheben — erst die nächste
     Anfrage mit deren Stempel. Ohne Stempel nur eine selbst unlesbare gespeicherte Sperre (sonst bliebe sie für immer). */
  if (hat(absicht, KI_SYSTEM_SPERRE) && darfRecht("systemSperre")) {
    const p = absicht[KI_SYSTEM_SPERRE];
    if (!istObjekt(p) || (hat(p, "aktiv") && typeof p.aktiv !== "boolean")) return { grund: "Intelligence-Steuerung: Die Sperre durch das System braucht den Wert „aktiv“ (wahr oder falsch)." };
    const jetztAktiv = stand.systemSperre ? stand.systemSperre.aktiv === true : false;
    const gesehen = !!alt && alt.systemSperreNeu !== true && (alt.systemSperreUngueltig || (!!alt.systemSperre && typeof p.am === "string" && p.am === alt.systemSperre.am
      && typeof p.nr === "number" && p.nr === nrVon(alt.systemSperre)));
    if (hat(p, "aktiv") && p.aktiv === false && jetztAktiv && gesehen) {
      stand.systemSperre = { aktiv: false, nr: nrVon(stand.systemSperre) + 1, ...stempel };
      ereignisse.push({ art: "system-sperre-aufgehoben", ziel: "betrieb", wert: false, ...stempel });
    }
  }
  if (hat(absicht, "betrieb") && darfRecht("betrieb")) {
    const b = absicht.betrieb;
    if (!istObjekt(b) || (hat(b, "an") && typeof b.an !== "boolean")) return { grund: "Intelligence-Steuerung: Der Hauptschalter braucht den Wert „an“ (wahr oder falsch)." };
    if (hat(b, "an") && b.an !== (stand.betrieb ? stand.betrieb.an : false)) {
      if (b.an === true && !(absicht.betriebsratFrage && KI_FRAGE_ANTWORTEN.includes(absicht.betriebsratFrage.antwort)) && !stand.betriebsratFrage)
        return { grund: "Vor dem Einschalten ist die Frage zu beantworten, ob es einen Betriebsrat, Personalrat oder eine Mitarbeitervertretung gibt." };
      stand.betrieb = { an: b.an, ...stempel };
      ereignisse.push({ art: b.an ? "betrieb-an" : "betrieb-aus", ziel: "betrieb", wert: b.an, ...stempel });
    }
  }
  if (hat(absicht, "betriebsratFrage") && darfRecht("frage")) {
    const f = absicht.betriebsratFrage;
    if (!istObjekt(f) || (hat(f, "antwort") && !KI_FRAGE_ANTWORTEN.includes(f.antwort))) return { grund: "Intelligence-Steuerung: Die Antwort auf die Frage nach der Vertretung ist „ja“ oder „nein“." };
    if (hat(f, "antwort") && f.antwort !== (stand.betriebsratFrage ? stand.betriebsratFrage.antwort : null)) {
      const vorher = stand.betriebsratFrage ? stand.betriebsratFrage.antwort : null;
      stand.betriebsratFrage = { antwort: f.antwort, ...stempel };
      ereignisse.push({ art: "frage", ziel: "betriebsrat", wert: f.antwort, ...stempel });
      /* „Ja“ → keine Modellaufrufe, bis die Leitung die Pause aufhebt. Das setzt der Server, nicht die Anfrage. Betreiberentscheidung
         2026-11-26 (spät): Die durch die Leitung ausgelöste „ja“-Pause ist eine LEITUNG-PAUSE (`leitungPause`, eigener Stempel), keine
         Betriebsrat-Pause — sie löst die Konten-Sperre nicht aus und lässt eine bestehende (auch aufgehobene) `pause` unberührt.
         Eine ausdrücklich beschlossene stellvertretende Betriebsrat-Pause ist nicht modelliert (Entscheidung nötig, WP-I16-Nachweis). */
      if (f.antwort === "ja" && vorher !== "ja" && !(stand.leitungPause && stand.leitungPause.aktiv === true)) {
        stand.leitungPause = { aktiv: true, nr: nrVon(stand.leitungPause) + 1, ...stempel };
        ereignisse.push({ art: "leitungspause-gesetzt", ziel: "einrichtung", wert: true, ...stempel });
      }
    }
  }
  /* Betriebsmodus der Planer-Funktion (WP-I7 Teil 5): nur die Leitung; erwartet einer der drei Werte, sonst abgewiesen. Ein unveränderter
     Wert ist keine Änderung. Er schaltet nichts frei: ohne Freigabe des Planers (PLANER_AN) gilt im Betrieb AUS. */
  if (hat(absicht, "planerModus") && darfRecht("planerModus")) {
    const w = absicht.planerModus;
    if (!istObjekt(w) || (hat(w, "modus") && !KI_PLANER_MODI.includes(w.modus))) return { grund: "Intelligence-Steuerung: Der Betriebsmodus des Planers ist „aus“, „knopfdruck“ oder „automatisch“." };
    if (hat(w, "modus") && w.modus !== (stand.planerModus ? stand.planerModus.modus : null)) {
      stand.planerModus = { modus: w.modus, ...stempel };
      ereignisse.push({ art: "planermodus", ziel: "planer", wert: w.modus, ...stempel });
    }
  }
  /* Eigener Schalter des deterministischen Planers (WP-I7 Teil 6): nur die Leitung; erwartet „an“ (wahr oder falsch), sonst abgewiesen.
     Allein schaltet er nichts frei: Pause, Hauptschalter, Frage und PLANER_AN gehen vor (kiPlanerEntscheidung, planerModusWirksam). */
  if (hat(absicht, KI_PLANER_SCHALTER) && darfRecht("planerSchalter")) {
    const w = absicht[KI_PLANER_SCHALTER];
    if (!istObjekt(w) || (hat(w, "an") && typeof w.an !== "boolean")) return { grund: "Intelligence-Steuerung: Der Schalter des Planers braucht den Wert „an“ (wahr oder falsch)." };
    if (hat(w, "an") && w.an !== (stand.planerSchalter ? stand.planerSchalter.an : false)) {
      stand.planerSchalter = { an: w.an, ...stempel };
      ereignisse.push({ art: w.an ? "planer-an" : "planer-aus", ziel: "planer", wert: w.an, ...stempel });
    }
  }
  /* Mehrarbeit im Planvorschlag (planer-mehrarbeit.mjs): nur die Leitung; ganze Zahl von 0 bis zur Grenze des Betriebs (`o.mehrarbeitHoechst`,
     vom Schreibweg aus den Dienstarten und Wochenstunden des Betriebs gerechnet; ohne Angabe die feste Obergrenze). Ein unveränderter Wert
     ist keine Änderung. Protokoll wie bei den anderen Einstellungen des Planers: Art, Ziel, neuer Wert, Wann, Rolle, Wer. */
  if (hat(absicht, KI_PLANER_MEHRARBEIT) && darfRecht("planerMehrarbeit")) {
    const w = absicht[KI_PLANER_MEHRARBEIT];
    const hoechst = Number.isInteger(o.mehrarbeitHoechst) && o.mehrarbeitHoechst >= 0 && o.mehrarbeitHoechst <= MEHRARBEIT.hoechst ? o.mehrarbeitHoechst : MEHRARBEIT.hoechst;
    if (!istObjekt(w) || (hat(w, "dienste") && !mehrarbeitWertOk(w.dienste)))
      return { grund: `Intelligence-Steuerung: Die Mehrarbeit im Planvorschlag ist eine ganze Zahl von 0 bis ${MEHRARBEIT.hoechst} Diensten.` };
    if (hat(w, "dienste") && w.dienste !== (stand.planerMehrarbeit ? stand.planerMehrarbeit.dienste : null)) {
      if (w.dienste > hoechst)
        return { grund: `Die Mehrarbeit im Planvorschlag ist in diesem Betrieb auf höchstens ${hoechst} ${hoechst === 1 ? "Dienst" : "Dienste"} je Monat begrenzt (gesetzliche Wochenarbeitszeit von durchschnittlich ${MEHRARBEIT.gesetzWoche} Stunden, § 3 ArbZG).` };
      stand.planerMehrarbeit = { dienste: w.dienste, ...stempel };
      ereignisse.push({ art: "planer-mehrarbeit", ziel: "planer", wert: w.dienste, ...stempel });
    }
  }
  /* Optimierungsgewichte des Planers (P0-A, § 4.5; derzeit ohne eigene Eingabemaske, nur über PUT /api/bestand durch die Leitung).
     Sortiert in `rangVergleich` nur die vier weichen Stufen streng lexikografisch; `besetzung` (1..100) und `mehrarbeitScheu` (0..100)
     verändern den Stufenvergleich nicht. Das Protokoll nennt nur die Art „planer-gewichte“ ohne Einzelwerte. */
  if (hat(absicht, KI_PLANER_GEWICHTE) && darfRecht("planerGewichte")) {
    const w = absicht[KI_PLANER_GEWICHTE];
    if (!istObjekt(w)) return { grund: "Intelligence-Steuerung: Die Optimierungsgewichte des Planers brauchen ein Objekt mit ganzen Zahlen von 0 bis 100 (besetzung: 1 bis 100)." };
    const neuG = {};
    let geaendert = false;
    for (const k of PLANER_GEWICHTE_SCHLUESSEL) {
      if (!hat(w, k)) {
        neuG[k] = stand.planerGewichte && gewichtWertOk(k, stand.planerGewichte[k]) ? stand.planerGewichte[k] : PLANER_GEWICHTE_STANDARD[k];
        continue;
      }
      if (!gewichtWertOk(k, w[k]))
        return { grund: `Intelligence-Steuerung: Gewicht „${k}“ muss eine ganze Zahl von ${k === "besetzung" ? 1 : 0} bis 100 sein.` };
      neuG[k] = w[k];
      if (!stand.planerGewichte || stand.planerGewichte[k] !== w[k]) geaendert = true;
    }
    if (geaendert) {
      stand.planerGewichte = { ...neuG, ...stempel };
      ereignisse.push({ art: "planer-gewichte", ziel: "planer", wert: "aktualisiert", ...stempel });
    }
  }
  if (hat(absicht, "funktionen") && darfRecht("funktion")) {
    const w = absicht.funktionen;
    if (!istObjekt(w)) return { grund: "Intelligence-Steuerung: Die Funktionen brauchen je Kennung den Wert „an“." };
    for (const [id, x] of Object.entries(w)) {
      if (!KI_FUNKTIONEN.includes(id)) return { grund: `Intelligence-Steuerung: Die Funktion „${String(id).slice(0, 12)}“ gibt es nicht.` };
      if (!istObjekt(x) || (hat(x, "an") && typeof x.an !== "boolean")) return { grund: `Intelligence-Steuerung: Funktion ${id} braucht den Wert „an“ (wahr oder falsch).` };
      if (!hat(x, "an") || x.an === (hat(stand.funktionen, id) ? stand.funktionen[id].an : false)) continue;
      if (x.an === true && hat(KI_GESPERRT, id)) return { grund: `Funktion ${id} lässt sich noch nicht einschalten.` };
      stand.funktionen[id] = { an: x.an, ...stempel };
      ereignisse.push({ art: x.an ? "funktion-an" : "funktion-aus", ziel: id, wert: x.an, ...stempel });
    }
  }
  /* A-6: Pausierung bei der Leitung verlangen. Nach den Pausen (eine in derselben Anfrage gesetzte leitungPause zählt schon). Der
     Betriebsrat legt an (nur „offen“, nur ohne offenes Verlangen, `nr` = gesehene Revision, damit eine veraltete Kopie kein neues
     erzeugt); die Leitung entscheidet (nur ein offenes, `nr` gesehen). „Offen“ von der Leitung und jede Entscheidung des Betriebsrats
     zählen nicht (Rücksenden des gelesenen Stands). Die Entscheidung pausiert nie selbst: „pausiert“ verlangt eine tatsächlich aktive Pause. */
  if (hat(absicht, "pauseVerlangen") && (darfRecht("pauseVerlangen") || darfRecht("verlangenEntscheiden"))) {
    const v = absicht.pauseVerlangen;
    if (!istObjekt(v) || (hat(v, "status") && !KI_VERLANGEN_STATUS.includes(v.status)) || (hat(v, "nr") && !(Number.isInteger(v.nr) && v.nr >= 0)))
      return { grund: "Intelligence-Steuerung: Das Verlangen braucht den Status „offen“, „pausiert“ oder „abgelehnt“." };
    const bisher = stand.pauseVerlangen;
    const offen = !!bisher && bisher.status === "offen";
    const gesehen = hat(v, "nr") ? v.nr === nrVon(bisher) : !bisher;
    const pausiert = (!!stand.leitungPause && stand.leitungPause.aktiv === true) || (!!stand.pause && stand.pause.aktiv === true)
      || (!!stand.systemSperre && stand.systemSperre.aktiv === true);
    if (v.status === "offen" && darfRecht("pauseVerlangen") && !offen && gesehen) {
      /* Review Low 1: Ist Intelligence schon pausiert, gibt es nichts zu verlangen (keine Mitteilung an die Leitung). */
      if (pausiert) return { grund: "Intelligence ist bereits pausiert; ein Verlangen ist nicht nötig." };
      stand.pauseVerlangen = { status: "offen", nr: nrVon(bisher) + 1, ...stempel };
      ereignisse.push({ art: "pause-verlangt", ziel: "betrieb", wert: "offen", ...stempel });
    } else if ((v.status === "pausiert" || v.status === "abgelehnt") && darfRecht("verlangenEntscheiden") && offen && hat(v, "nr") && gesehen) {
      if (v.status === "pausiert" && !pausiert)
        return { grund: "Intelligence-Steuerung: „Pausiert“ gilt erst, wenn die Leitung die Pause selbst gesetzt hat." };
      stand.pauseVerlangen = { status: v.status, nr: nrVon(bisher) + 1, ...stempel };
      ereignisse.push({ art: `pause-verlangen-${v.status}`, ziel: "betrieb", wert: v.status, ...stempel });
    }
  }
  /* Review #716 C-5: Eine selbst unlesbare gespeicherte Sperre durch das System wird bei einem Schreibvorgang, der etwas ablegt, durch eine
     lesbare aktive ersetzt (fail closed, oben im Stand). Das steht nicht mehr still: derselbe Vermerk wie beim Ersetzen eines unlesbaren
     Stands (Art des Werts, keine Person, nie der Inhalt), vor den Ereignissen dieser Anfrage. Ohne Ereignis wird nichts abgelegt, der Wert bleibt liegen. */
  if (alt && alt.systemSperreUngueltig === true && ereignisse.length) {
    ereignisse.unshift({ art: "system-sperre", ziel: "betrieb", wert: typeof o.systemSperreArt === "string" ? o.systemSperreArt : "sonstiges",
      hinweis: SYSTEM_SPERRE_HINWEIS, am: jetzt, vonRolle: "system", vonPerson: null });
  }
  stand.protokoll = [...stand.protokoll, ...ereignisse].slice(-KI_PROTOKOLL_GRENZE);
  return { stand, ereignisse };
}

/** Den Stand für die Ablage zusammensetzen: nur bekannte Felder, in fester Reihenfolge. */
function standFuerAblage(s) {
  const aus = {};
  if (s.betrieb) aus.betrieb = s.betrieb;
  if (Object.keys(s.funktionen).length) aus.funktionen = s.funktionen;
  if (s.betriebsratFrage) aus.betriebsratFrage = s.betriebsratFrage;
  if (s.pause) aus.pause = s.pause;
  if (s.leitungPause) aus.leitungPause = s.leitungPause;
  if (s.planerModus) aus.planerModus = s.planerModus;
  if (s.planerSchalter) aus.planerSchalter = s.planerSchalter;
  if (s.planerMehrarbeit) aus[KI_PLANER_MEHRARBEIT] = s.planerMehrarbeit;
  if (s.planerGewichte) aus[KI_PLANER_GEWICHTE] = s.planerGewichte;
  if (s.systemSperre) aus[KI_SYSTEM_SPERRE] = s.systemSperre;
  if (s.pauseVerlangen) aus.pauseVerlangen = s.pauseVerlangen;
  if (s.protokoll.length) aus.protokoll = s.protokoll;
  return aus;
}

/**
 * Der eine Schreibweg für Leitung, Planung und alle Rollen mit Vollschreibrecht (Aufruf in zusammenfuehren).
 * Der gespeicherte Stand ist die Grundlage; die Anfrage trägt nur eine Absicht. Ein mitgeschickter Stand
 * (Wann/Wer, Protokoll) zählt nie. Rollen ohne Recht werden bei einer Änderung abgewiesen (grund).
 * @param {any} altM @param {any} neuM @param {{ rolle: string, person?: any, demo?: boolean }} sitzung
 * @param {{ jetzt?: string }} [o]
 * @returns {{ mandant: any, grund?: undefined } | { grund: string, mandant?: undefined }}
 */
export function kiSteuerungZusammen(altM, neuM, sitzung, o = {}) {
  if (!istObjekt(neuM)) return { mandant: neuM };
  const altE = altM && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
  /* Review PR #715, Betreiberentscheidung 01.12.: Ein vorhandener, aber UNLESBARER Stand (kiSteuerungUnlesbar: Feld kein Objekt, oder die
     Einstellungen selbst kein Objekt) gilt fail closed als gesperrt. Er darf beim Schreiben nicht still zu einem leeren Stand werden: Grundlage
     ist dann ein synthetischer Stand mit der SPERRE DURCH DAS SYSTEM (eigener Zustand, Rolle „system“). Keine Pause des Betriebsrats wird
     vorgetäuscht, die Betriebsrat-Kontensperre bleibt unberührt (D5). Aufheben ist ein eigenes, protokolliertes Ereignis der Leitung. */
  const unlesbar = !!altM && hat(altM, "einstellungen") && kiSteuerungUnlesbar(altM.einstellungen);
  const alt = unlesbar ? unlesbarerStand() : kiSteuerungLesen(altE);
  const gespeichert = hat(altE, KI_FELD) ? altE[KI_FELD] : undefined;
  const neuE = istObjekt(neuM.einstellungen) ? neuM.einstellungen : null;
  const absicht = echoOhne(neuE && hat(neuE, KI_FELD) ? neuE[KI_FELD] : undefined, gespeichert, unlesbar);
  const jetzt = o.jetzt || new Date().toISOString();
  /* Grenze der Mehrarbeit aus dem Betrieb, wie er gespeichert werden soll (Dienstarten, Wochenstunden); nicht rechenbar: feste Obergrenze. */
  let mehrarbeitHoechst = /** @type {number} */ (MEHRARBEIT.hoechst);
  try { mehrarbeitHoechst = mehrarbeitGrenzen(neuM).hoechst; } catch { mehrarbeitHoechst = MEHRARBEIT.hoechst; }
  const aus = kiSteuerungAnwenden(alt, absicht, sitzung, jetzt, { systemSperreArt: sperreArt(altE), mehrarbeitHoechst });
  if ("grund" in aus) return { grund: aus.grund };
  const e = { ...(neuE || {}) };
  /* Unlesbar und nichts geändert: der gespeicherte Wert bleibt genau so liegen (Sperre gilt weiter). Ersetzt wird er (mit Vermerk), wenn es
     ihn als Feld nicht gibt (die Einstellungen selbst unlesbar), die Leitung die Steuerung ändert oder die Sperre ausdrücklich anspricht
     (Aufheben braucht danach den Stempel der gespeicherten Sperre, C-3). */
  const sperreAngesprochen = unlesbar && istObjekt(absicht) && hat(absicht, KI_SYSTEM_SPERRE) && !!sitzung && sitzung.demo !== true
    && Object.hasOwn(KI_RECHTE, sitzung.rolle) && KI_RECHTE[sitzung.rolle].includes("systemSperre");
  if (aus.ereignisse.length || (unlesbar && gespeichert === undefined) || sperreAngesprochen) {
    e[KI_FELD] = standFuerAblage(unlesbar ? mitSystemSperreVermerk(aus.stand, altM.einstellungen, jetzt) : aus.stand);
  } else if (gespeichert !== undefined) e[KI_FELD] = gespeichert;      // unverändert: genau der gespeicherte Stand
  else delete e[KI_FELD];
  return { mandant: { ...neuM, einstellungen: e } };
}

/** Der Vermerk „system-sperre“ (Rolle system, nur die Art des unlesbaren Werts, keine Person) als erstes Ereignis des ersetzenden Stands. */
function mitSystemSperreVermerk(stand, einstellungen, jetzt) {
  return { ...stand, protokoll: [{ art: "system-sperre", ziel: "betrieb", wert: unlesbarArt(einstellungen), hinweis: SYSTEM_SPERRE_HINWEIS, am: jetzt,
    vonRolle: "system", vonPerson: null }, ...stand.protokoll].slice(-KI_PROTOKOLL_GRENZE) };
}

/** Grundlage beim Schreiben über einen unlesbaren Stand: nichts an, keine Pause (weder Betriebsrat noch Leitung), aber die Sperre durch
    das System (fail closed); Protokoll leer. */
function unlesbarerStand() {
  return { betrieb: null, funktionen: {}, betriebsratFrage: null, pause: null, pauseUngueltig: false, leitungPause: null, leitungPauseUngueltig: false,
    planerModus: null, planerModusUngueltig: false, planerSchalter: null, planerSchalterUngueltig: false, planerMehrarbeit: null, planerGewichte: null,
    systemSperre: null, systemSperreUngueltig: false, systemSperreNeu: true, pauseVerlangen: null, protokoll: [] };
}

/** Nur die Art eines unlesbaren Werts fürs Protokoll, nie sein Inhalt. */
const wertArt = (x) => (x === null ? "null" : Array.isArray(x) ? "liste" : typeof x === "string" ? "text" : typeof x === "number" ? "zahl"
  : typeof x === "boolean" ? "wahrheitswert" : "sonstiges");
function unlesbarArt(e) {
  return istObjekt(e) ? wertArt(e[KI_FELD]) : `einstellungen-${wertArt(e)}`;
}
/** Art des gespeicherten Werts `systemSperre`, wenn er vorhanden und unlesbar ist (ein Objekt mit ungültiger Form heißt „objekt“); sonst undefined. */
function sperreArt(einstellungen) {
  const s = istObjekt(einstellungen) && hat(einstellungen, KI_FELD) && istObjekt(einstellungen[KI_FELD]) ? einstellungen[KI_FELD] : null;
  if (!s || !hat(s, KI_SYSTEM_SPERRE) || pauseOk(s[KI_SYSTEM_SPERRE])) return undefined;
  return istObjekt(s[KI_SYSTEM_SPERRE]) ? "objekt" : wertArt(s[KI_SYSTEM_SPERRE]);
}

/**
 * Der Stand der Steuerung für einen Betrieb, dessen Einstellungen UNLESBAR sind (kein Objekt), wenn etwas sie ersetzt (Review #716 C-2,
 * Wiederherstellung): nichts an, keine Pause (weder Betriebsrat noch Leitung vorgetäuscht), aber die Sperre durch das System samt
 * Vermerk (Art des Werts, kein Inhalt). Rein; im Ablageformat. Die Leitung hebt sie wie jede System-Sperre mit ihrem Stempel auf.
 * @param {any} einstellungen der unlesbare Wert
 * @param {string} [jetzt] ISO-Zeit
 */
export function kiSteuerungSystemSperreStand(einstellungen, jetzt = new Date().toISOString()) {
  const r = kiSteuerungAnwenden(unlesbarerStand(), undefined, null, jetzt);
  if ("grund" in r) throw new Error("Intelligence-Steuerung: Grundstand nicht anwendbar.");   // nie: ohne Absicht gibt es keinen Grund
  return standFuerAblage(mitSystemSperreVermerk(r.stand, einstellungen, jetzt));
}

/**
 * Was die Rolle nur zurückschickt, wie sie es gelesen hat, ist keine Absicht (Review PR #715, Nebenbefund): Bei unlesbarem Stand zählt ein
 * Wert, der kein Objekt ist, nicht; bei lesbarem Stand fällt jeder Teil weg, der dem gespeicherten gleicht (auch je Funktion). Für gültige
 * Teile ändert das nichts (unverändert ist keine Änderung); ein unlesbarer Teil ließ sonst jeden normalen Speichervorgang scheitern.
 */
function echoOhne(absicht, gespeichert, unlesbar) {
  if (unlesbar) return istObjekt(absicht) ? absicht : undefined;
  if (!istObjekt(absicht) || !istObjekt(gespeichert)) return absicht;
  const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const aus = {};
  for (const [k, v] of Object.entries(absicht)) {
    if (hat(gespeichert, k) && gleich(v, gespeichert[k])) continue;
    if (k === "funktionen" && istObjekt(v) && istObjekt(gespeichert.funktionen)) {
      aus[k] = Object.fromEntries(Object.entries(v).filter(([id, w]) => !(hat(gespeichert.funktionen, id) && gleich(w, gespeichert.funktionen[id]))));
    } else aus[k] = v;
  }
  return aus;
}

/**
 * Der Weg des Betriebsrats: Er schreibt sonst nirgends, hier genau das Setzen der Pause (nie das Aufheben; nur mit dem Schalter) und
 * das Verlangen der Pausierung bei der Leitung (A-6, ohne Schalter; mit Server-Mitteilung an jede aktive Leitung des Betriebs). Aus dem gespeicherten Stand
 * entsteht der neue; aus der Anfrage zählt nur `kiSteuerung.pause.aktiv` des eigenen Betriebs. Jede Änderung
 * eines anderen Teils der Steuerung (Hauptschalter, Funktion, Frage) wird ignoriert (der gespeicherte Wert bleibt);
 * abgewiesen wird nur eine ungültige Pause. Ohne Änderung der Pause: null
 * (wie bisher: keine Schreibberechtigung).
 * @param {any} gespeicherterBetrieb @param {any} geschickterBetrieb @param {{ rolle: string, person?: any, demo?: boolean }} sitzung
 * @returns {null | { verweigert: string } | { mandant: any }}
 */
export function kiPauseDurchBetriebsrat(gespeicherterBetrieb, geschickterBetrieb, sitzung, o = {}) {
  /* Betreiberschalter CENTRIC_KI_BR_PAUSE (Vorgabe an; nur genau „aus“ schaltet ab, siehe schalter.mjs:176):
     `o.schalter === true` (aus `kiBetriebsratPauseAn()`) erlaubt dem Betriebsrat das Setzen der Pause. Aus: zählt allein das Verlangen (A-6). */
  const mitSchalter = !!o && o.schalter === true;
  if (!sitzung || sitzung.rolle !== "betriebsrat" || sitzung.demo === true) return null;
  if (!istObjekt(gespeicherterBetrieb) || !istObjekt(geschickterBetrieb)) return null;
  const altE = istObjekt(gespeicherterBetrieb.einstellungen) ? gespeicherterBetrieb.einstellungen : {};
  const neuE = istObjekt(geschickterBetrieb.einstellungen) ? geschickterBetrieb.einstellungen : null;
  if (!neuE || !hat(neuE, KI_FELD)) return null;
  const roh = neuE[KI_FELD];
  const absicht = mitSchalter ? roh : (istObjekt(roh) && hat(roh, "pauseVerlangen") ? { pauseVerlangen: roh.pauseVerlangen } : null);
  if (absicht === null) return null;
  /* Review #716 C-1: Auf einem ganz unlesbaren Stand bleibt die Sperre durch das System samt Vermerk erhalten; die Pause des Betriebsrats
     kommt zusätzlich. Die Rechte des Betriebsrats bleiben dieselben (nur die Pause setzen; die Sperre heben nur die Leitung auf). */
  const unlesbar = hat(gespeicherterBetrieb, "einstellungen") && kiSteuerungUnlesbar(gespeicherterBetrieb.einstellungen);
  const alt = unlesbar ? unlesbarerStand() : kiSteuerungLesen(altE);
  const jetzt = o.jetzt || new Date().toISOString();
  const r = kiSteuerungAnwenden(alt, absicht, sitzung, jetzt, { systemSperreArt: sperreArt(altE) });
  if ("grund" in r) return { verweigert: r.grund };
  if (!r.ereignisse.length) return null;
  const stand = unlesbar ? mitSystemSperreVermerk(r.stand, gespeicherterBetrieb.einstellungen, jetzt) : r.stand;
  const mandant = { ...gespeicherterBetrieb, einstellungen: { ...altE, [KI_FELD]: standFuerAblage(stand) } };
  return { mandant: r.ereignisse.some((x) => x.art === "pause-verlangt") ? mitVerlangenMitteilungen(mandant, stand.pauseVerlangen.nr, o.heute) : mandant };
}

/**
 * A-6: Server-Mitteilungen an jede heute aktive Leitung des Betriebs zu einem neuen Verlangen — über den vorhandenen Weg (`nachrichten`
 * mit `quelle`; zugestellt wird nach dem Speichern durch den Server, daten.mjs). Fester Titel und Text, ohne Namen oder Kennung des Mitglieds.
 * @param {any} m @param {number} nr @param {string} [heute]
 */
function mitVerlangenMitteilungen(m, nr, heute = laufenderTag()) {
  const basis = Array.isArray(m.nachrichten) ? m.nachrichten : [];
  const vorhanden = new Set(basis.filter(istObjekt).map((n) => String(n.id)));
  const dazu = [];
  for (const p of (Array.isArray(m.personen) ? m.personen : []).filter(istObjekt)) {
    if (p.rolle !== "leitung" || !aktivePerson(m, p.id, heute) || p.eintritt === null || p.eintritt === ""
      || (typeof p.eintritt === "string" && p.eintritt > heute)) continue;
    const id = `n-kipause-${m.id}-${nr}-${p.id}`;
    if (vorhanden.has(id)) continue;
    dazu.push(servermitteilung({ id, personId: p.id, art: KI_VERLANGEN_ART, titel: KI_VERLANGEN_TITEL, text: KI_VERLANGEN_TEXT,
      ziel: "einstellungen", quelle: { art: "kiPauseVerlangen", nr } }));
  }
  return dazu.length ? { ...m, nachrichten: [...dazu, ...basis] } : m;
}

/* ------------------------------------------------- Neuer Betrieb, Sicherung, Sicht */

/** Ein neu angelegter Betrieb bringt keine Steuerung mit — sie entsteht nur über den Schreibweg. */
export function kiSteuerungVerwerfen(m) {
  if (!istObjekt(m) || !istObjekt(m.einstellungen) || !hat(m.einstellungen, KI_FELD)) return m;
  const { [KI_FELD]: _weg, ...rest } = m.einstellungen; // eslint-disable-line no-unused-vars
  return { ...m, einstellungen: rest };
}

/**
 * Die Steuerung in der Sicht einer Rolle (server/lib/sicht.mjs).
 * Leitung, Planung, Kundenrolle: ganzer Stand samt Protokoll (sie gelangen über die Vollsicht dorthin, nicht hierher).
 * Betriebsrat: Stand und Protokoll ohne Personenkennung. Beschäftigte und Schichtverantwortung: nichts
 * (der Plan nennt für sie nichts; die Mitarbeiterinformation ist ein eigenes Paket).
 * @param {any} e einstellungen @param {string} rolle
 */
export function kiSteuerungSicht(e, rolle, o = {}) {
  /* Koordinator 03.12.2026 (A-6): Der Betriebsrat bekommt genau EINEN Wahrheitswert `brPauseWirkt` — ob seine eigene Pause wirkt
     (Aufrufer reicht `kiBetriebsratPauseAn()` durch; Vorgabe an, nur genau „aus“ schaltet ab, siehe schalter.mjs:176) —, damit die Oberfläche
     keinen Knopf zeigt, der mit 403 endet. Nichts sonst über die Konfiguration; nie gespeichert (standFuerAblage kennt das Feld nicht).
     Die Prüfung bleibt in kiPauseDurchBetriebsrat. */
  const mitMerkmal = istObjekt(o) && hat(o, "brPauseWirkt");   // nur wenn der Aufrufer (sicht.mjs) den Schalter durchreicht
  const merkmal = mitMerkmal ? { brPauseWirkt: o.brPauseWirkt === true } : {};
  /* Ohne gespeicherte Steuerung bleibt die Sicht unverändert (Golden-Hash der Rollensichten); die Oberfläche liest ein fehlendes Merkmal
     als „wirkt nicht“ (fail closed) und zeigt dann nur das Verlangen. */
  if (!istObjekt(e) || !hat(e, KI_FELD)) return e;
  const rest = Object.fromEntries(Object.entries(e).filter(([k]) => k !== KI_FELD));
  if (rolle !== "betriebsrat") return rest;
  const s2 = kiSteuerungLesen(e);
  if (!s2) return mitMerkmal ? { ...rest, [KI_FELD]: merkmal } : rest;
  const ohnePerson = (x) => (x ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== "vonPerson")) : x);
  return { ...rest, [KI_FELD]: { ...merkmal, ...standFuerAblage({
    betrieb: ohnePerson(s2.betrieb),
    funktionen: Object.fromEntries(Object.entries(s2.funktionen).map(([k, v]) => [k, ohnePerson(v)])),
    betriebsratFrage: ohnePerson(s2.betriebsratFrage), pause: ohnePerson(s2.pause), leitungPause: ohnePerson(s2.leitungPause),
    planerModus: ohnePerson(s2.planerModus), planerSchalter: ohnePerson(s2.planerSchalter), planerMehrarbeit: ohnePerson(s2.planerMehrarbeit), planerGewichte: ohnePerson(s2.planerGewichte), systemSperre: ohnePerson(s2.systemSperre),
    pauseVerlangen: ohnePerson(s2.pauseVerlangen), protokoll: s2.protokoll.map(ohnePerson) }) } };
}

/**
 * Zeilen für das Betriebsprotokoll des Servers zu den neuen Einträgen — nur Art und Ziel, keine Person, kein Inhalt.
 * @param {any} altB @param {any} neuB
 * @returns {string[]}
 */
export function kiSteuerungProtokollZeilen(altB, neuB) {
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter(istObjekt);
  const protokollVon = (m) => { const s = kiSteuerungLesen(istObjekt(m.einstellungen) ? m.einstellungen : null); return s ? s.protokoll : []; };
  const altP = new Map(betriebe(altB).map((m) => [m.id, new Set(protokollVon(m).map((x) => JSON.stringify(x)))]));
  const sauber = (x) => String(x || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 30);
  const zeilen = [];
  for (const m of betriebe(neuB)) {
    const bekannt = altP.get(m.id) || new Set();
    for (const x of protokollVon(m)) if (!bekannt.has(JSON.stringify(x))) zeilen.push(`${sauber(x.art)} ${sauber(x.ziel)} (${sauber(x.vonRolle)})`);
  }
  return zeilen;
}

/**
 * Die Steuerung in der Vollsicht (Leitung, Planung, Kundenrolle): Wer von den Betriebsratsmitgliedern die Pause gesetzt
 * oder aufgehoben hat, steht nicht darin — nur die Rolle „Betriebsrat“. Die Personenkennung bleibt in der Ablage.
 * @param {any} e einstellungen
 */
export function kiSteuerungSichtVoll(e) {
  if (!istObjekt(e) || !hat(e, KI_FELD) || !istObjekt(e[KI_FELD])) return e;
  const k = e[KI_FELD];
  const ohne = (x) => (istObjekt(x) && x.vonRolle === "betriebsrat" && hat(x, "vonPerson") ? Object.fromEntries(Object.entries(x).filter(([n]) => n !== "vonPerson")) : x);
  const aus = { ...k };
  if (hat(k, "pause")) aus.pause = ohne(k.pause);
  if (hat(k, "pauseVerlangen")) aus.pauseVerlangen = ohne(k.pauseVerlangen);
  if (Array.isArray(k.protokoll)) aus.protokoll = k.protokoll.map(ohne);
  return { ...e, [KI_FELD]: aus };
}

/* ------------------------------------------------- Rollenvergabe und Betriebsrat-Konten */

const brSchluessel = (personen) => new Set((Array.isArray(personen) ? personen : [])
  .filter((p) => istObjekt(p) && p.rolle === "betriebsrat")
  .map((p) => [p.id, p.status || "", p.austritt || "", p.anonym ? 1 : 0].join("|")));

/**
 * Ist die Pause des Betriebsrats (`pause`; im Altbestand auch eine früher durch „ja“ gesetzte) aktiv? Nur sie löst die besondere
 * Konten-Sperre aus (Betreiberentscheidung 2026-11-26), nicht die eigene Pause der Leitung. Ein vorhandener, aber
 * unlesbarer Pausenstand zählt als aktiv (fail closed).
 */
export function kiBrPauseAktiv(einstellungen) {
  const s = kiSteuerungLesen(einstellungen);
  return !!s && (s.pauseUngueltig || (!!s.pause && s.pause.aktiv === true));
}

/**
 * Ist der Stand der Steuerung vorhanden, aber unlesbar (Review #595 B-1)? Das Feld `kiSteuerung` ist da, aber kein einfaches Objekt
 * (Text, Liste, Zahl, Wahrheitswert, null), oder die Einstellungen selbst sind kein Objekt. Ein fehlendes Feld (undefined) ist
 * „nicht vorhanden“, nicht unlesbar. Unlesbar heißt fail closed: Pause, Planer AUS.
 */
export function kiSteuerungUnlesbar(einstellungen) {
  if (einstellungen === undefined || einstellungen === null) return false;
  if (!istObjekt(einstellungen)) return true;
  return hat(einstellungen, KI_FELD) && einstellungen[KI_FELD] !== undefined && !istObjekt(einstellungen[KI_FELD]);
}

/** Ist Intelligence pausiert (EINE der beiden Pausen oder die Sperre durch das System aktiv oder unlesbar, auch ein unlesbarer Stand der ganzen Steuerung)? */
export function kiPauseAktiv(einstellungen) {
  if (kiSteuerungUnlesbar(einstellungen)) return true;
  const s = kiSteuerungLesen(einstellungen);
  return !!s && (s.pauseUngueltig || s.leitungPauseUngueltig || (!!s.pause && s.pause.aktiv === true) || (!!s.leitungPause && s.leitungPause.aktiv === true)
    || s.systemSperreUngueltig || (!!s.systemSperre && s.systemSperre.aktiv === true));
}

/**
 * Sperre gegen das Aushebeln der Pause über die Rollenvergabe: Bei aktiver Pause darf niemand — auch der
 * Betreiber nicht (er hat in rollenwechselErlaubt den höchsten Rang und unterliegt der Sperre ebenso) — Betriebsrat-Konten anlegen, auf diese Rolle umstellen, davon wegstellen, entfernen, deaktivieren oder ihren
 * Austritt ändern. (Ohne aktive Pause gelten die bisherigen Regeln von rollenvergabe.mjs; die Änderung steht im
 * Betriebsprotokoll.) Rein; wirft nie.
 * @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter Betrieb
 * @returns {{ ok: boolean, grund: string | null }}
 */
export function betriebsratKontenSperre(altM, neuM) {
  try {
    if (!istObjekt(altM) || !istObjekt(neuM)) return { ok: true, grund: null };
    if (!kiBrPauseAktiv(istObjekt(altM.einstellungen) ? altM.einstellungen : null)) return { ok: true, grund: null };
    const a = brSchluessel(altM.personen);
    const n = brSchluessel(neuM.personen);
    if (a.size === n.size && [...a].every((x) => n.has(x))) return { ok: true, grund: null };
    return { ok: false, grund: "Solange die Intelligence-Funktionen pausiert sind, lassen sich Betriebsrat-Zugänge weder anlegen, ändern noch entfernen. Die Leitung hebt zuerst die Pause auf." };
  } catch {
    return { ok: false, grund: "Betriebsrat-Zugänge lassen sich gerade nicht ändern." };
  }
}

/**
 * Zeilen für das Betriebsprotokoll zu Änderungen an Betriebsrat-Konten — nur Zahlen, keine Person.
 * @param {any} altB @param {any} neuB
 * @returns {string[]}
 */
export function betriebsratKontenZeilen(altB, neuB) {
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter(istObjekt);
  const alt = new Map(betriebe(altB).map((m) => [m.id, brSchluessel(m.personen)]));
  const zeilen = [];
  for (const m of betriebe(neuB)) {
    if (!alt.has(m.id)) continue;
    const a = alt.get(m.id); const n = brSchluessel(m.personen);
    const plus = [...n].filter((x) => !a.has(x)).length;
    const minus = [...a].filter((x) => !n.has(x)).length;
    if (plus || minus) zeilen.push(`betriebsrat-konten +${plus} -${minus}`);
  }
  return zeilen;
}
