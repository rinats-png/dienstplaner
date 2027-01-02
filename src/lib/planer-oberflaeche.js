/* ==========================================================================
   PLANER-OBERFLÄCHE, Stufe 1 (WP-I7 Teil 6, Betreiberentscheidung 27.11.: Bedienbarkeit vor weiteren Server-Teilen)

   Reine Teile für die Ansichten src/ansichten/planer-steuerung.jsx (Schalter und Betriebsmodus des Planers) und
   src/ansichten/anheftungen.jsx (Anheften und Lösen einzelner Einteilungen). Keine Uhr, kein Netz, keine Ablage.

   Grundsätze:
   - Rechte: dieselben Tabellen wie der Server (KI_RECHTE, darfAnheften), nicht rohe Rollenstrings an der Oberfläche; die
     Rolle ist die des Zugangs (so entscheidet der Server), sonst die der Person. Entschieden wird allein am Server.
   - Ehrlich: Gezeigt wird der WIRKSAME Zustand (planerModusWirksam, dieselbe Funktion wie der Server). Solange der Planer global nicht
     freigegeben ist (Notschalter PLANER_AN = false; seit 30.11.2026 true), steht dort „AUS“ — nie ein Schalter als wirksam. Die Voraussetzungen des Betriebs
     werden einzeln genannt (Pause, Hauptschalter, Frage nach der Vertretung, Schalter des Planers, Planungsreife).
   - Fail closed: unlesbarer Stand = AUS und Warnung; was nicht geprüft werden kann, gilt als nicht erfüllt.
   ========================================================================== */
import { PLANER_AN, planerModusWirksam } from "../../server/lib/engine/planer.mjs";
import { verteilungAufwand, verteilungVorbereiten, verteilungBewerten, nachtZaehlen, VERTEILUNG_HINWEIS } from "../../server/lib/engine/verteilung.mjs";
import { aktiveVorgaben, VORGABEN_WIRKUNG_GRENZE } from "../../server/lib/vorgaben.mjs";
import { kiSteuerungLesen, kiSteuerungUnlesbar, kiPauseAktiv, kiPlanerEntscheidung, KI_RECHTE, KI_PLANER_MODI } from "../../server/lib/ki-steuerung.mjs";
import { darfAnheften } from "../../server/lib/anheften.mjs";
import { ANGEHEFTET_FELD, anheftungenLesen, anheftungSchluesselOk } from "../../server/lib/engine/anheften.mjs";
import { personTag } from "../../server/lib/engine/plan.mjs";
import { mehrarbeitWirksam, MEHRARBEIT } from "../../server/lib/planer-mehrarbeit.mjs";
import { kontoGrenzen } from "../../server/lib/kontogrenzen.mjs";
import { pad, dim_ } from "../regelwerk.js";

export const PLANER_TEXTE = Object.freeze({
  titel: "Planer: Schalter und Betriebsmodus",
  wirksam: "Wirksam jetzt",
  globalAus: "Der Planer ist global nicht freigegeben (AUS). Schalter und Modus dieses Betriebs sind nur vorgemerkt und wirken erst nach der Freigabe.",
  wirksamAusGrund: "Der Planer ist im Betrieb derzeit aus, weil Voraussetzungen fehlen (siehe unten).",
  schalter: "Planer für diesen Betrieb",
  schalterAn: "vorgemerkt: an",
  schalterAus: "vorgemerkt: aus",
  schalterUnlesbar: "Der gespeicherte Schalter des Planers ist nicht lesbar. Es gilt AUS, bis die Leitung ihn neu setzt.",
  modus: "Betriebsmodus",
  modusUnlesbar: "Der gespeicherte Betriebsmodus ist nicht lesbar. Es gilt AUS, bis die Leitung ihn neu wählt.",
  modusNichtGewaehlt: "noch nicht gewählt (nach der Freigabe gilt „Auf Knopfdruck“)",
  steuerungUnlesbar: "Die Intelligence-Steuerung dieses Betriebs ist nicht lesbar. Der Planer bleibt AUS.",
  nurLesen: "Nur lesen: Ändern kann die Leitung.",
  demoLesen: "In der Demo lässt sich der Planer nicht ändern.",
  voraussetzungen: "Voraussetzungen im Betrieb",
  voraussetzungenHinweis: "Der Planer läuft nur, wenn alles erfüllt ist. Die Planungsreife gilt für den genannten Monat.",
  eingeschraenkt: "eingeschränkt: Planungsreife fehlt",
  eingeschraenktHinweis: "Der Planer ist im Betrieb wirksam, aber für diesen Monat entsteht kein Vorschlag, solange die Planungsreife fehlt.",
  vorgemerkt: "vorgemerkt",
  ok: "erfüllt",
  fehlt: "fehlt",
  speichern: "Wird gespeichert …",
});

/** Texte des Abschnitts „Mehrarbeit im Planvorschlag“ (Einstellungen, Planer). */
export const MEHRARBEIT_TEXTE = Object.freeze({
  titel: "Mehrarbeit im Planvorschlag",
  hinweis: "So viele Dienste darf der Planvorschlag eine Vollzeitkraft im Monat über ihr Monatssoll hinaus einteilen. Teilzeit erhält den Wert im Verhältnis ihres Solls.",
  wert: "Eingestellt",
  standard: "nichts eingestellt, es gilt der Standard",
  waehlen: "Zahl der Dienste wählen",
  grenzen: "Grenzen",
  wirkung: "Wirkung",
  wirkungRegeln: "Der Wert lockert keine Regel: Jede vorgeschlagene Einteilung besteht weiter die Prüfung von Ruhezeit, Tages- und Wochengrenzen, Diensten in Folge und Schutzregeln. Er bestimmt nur, wie viele Dienste eine Person höchstens bekommt.",
  wirkungNull: "Bei 0 teilt der Planvorschlag niemanden über das Monatssoll hinaus ein; Lücken bleiben dann eher offen.",
  wirkungBericht: "Der Bericht zum Planvorschlag nennt die verwendete Zahl und, bei wie vielen Personen das Stundenkonto die Mehrarbeit kürzt.",
  gekuerzt: "Der gespeicherte Wert liegt über der heutigen Grenze dieses Betriebs. Es gilt die Grenze.",
  unlesbar: "Der gespeicherte Wert ist nicht lesbar. Es gilt der Standard.",
});
const zahlKomma = (x) => String(Math.round(x * 100) / 100).replace(".", ",");
const diensteText = (n) => `${n} ${n === 1 ? "Dienst" : "Dienste"}`;
/**
 * Mehrarbeit im Planvorschlag für die Anzeige: wirksamer Wert, Quelle, wählbare Werte und die Grenzen als Sätze. Dieselbe Rechnung wie
 * Server und Planer (planer-mehrarbeit.mjs). Rein; wirft nie.
 * @param {any} m Betrieb
 * @returns {{ dienste: number, quelle: "standard" | "einstellung", gekuerzt: boolean, unlesbar: boolean, hoechst: number, werte: number[], wertText: string, grenzen: string[] }}
 */
export function planerMehrarbeitZustand(m) {
  let gespeichert = null, unlesbar = false;
  try {
    const e = m && m.einstellungen;
    const roh = e && typeof e === "object" && e.kiSteuerung && typeof e.kiSteuerung === "object" ? e.kiSteuerung.planerMehrarbeit : undefined;
    const s = kiSteuerungUnlesbar(e) ? null : kiSteuerungLesen(e);
    gespeichert = s && s.planerMehrarbeit ? s.planerMehrarbeit.dienste : null;
    unlesbar = roh !== undefined && gespeichert === null;
  } catch { gespeichert = null; unlesbar = true; }
  let w;
  try { w = mehrarbeitWirksam(m || {}, gespeichert); }
  catch { w = { dienste: MEHRARBEIT.standard, quelle: /** @type {"standard"} */ ("standard"), gekuerzt: false, grenzen: { wochenstunden: 40, gesetzWoche: MEHRARBEIT.gesetzWoche, mittlereDauer: 0, stundenJeMonat: 0, hoechst: MEHRARBEIT.hoechst, ausgleichGrenze: 40, standard: MEHRARBEIT.standard } }; }
  const g = w.grenzen;
  let hart = null;
  try { hart = kontoGrenzen(m || {}).hart; } catch { hart = null; }
  const werte = []; for (let i = 0; i <= g.hoechst; i++) werte.push(i);
  const grenzen = [
    g.mittlereDauer > 0
      ? `Höchstens ${diensteText(g.hoechst)} je Monat einstellbar: Das Gesetz lässt im Durchschnitt ${g.gesetzWoche} Stunden je Woche zu (§ 3 ArbZG). Bei ${zahlKomma(g.wochenstunden)} Wochenstunden in Vollzeit bleiben rund ${zahlKomma(g.stundenJeMonat)} Stunden im Monat; ein Dienst dauert im Mittel ${zahlKomma(g.mittlereDauer)} Stunden.`
      : `Höchstens ${diensteText(g.hoechst)} je Monat einstellbar. Ohne Dienstarten lässt sich die Grenze aus der gesetzlichen Wochenarbeitszeit noch nicht berechnen.`,
    hart !== null
      ? `Stundenkonto: Für diesen Betrieb ist eine harte Grenze von ${zahlKomma(hart)} Stunden hinterlegt. Der Planvorschlag plant keine Mehrarbeit, die ein Konto am Monatsende darüber höbe, auch ohne Einstellung. Die Ausgleichsgrenze von ${zahlKomma(g.ausgleichGrenze)} Stunden ist daneben ein Hinweis, keine Sperre. Dienste bis zum Monatssoll sind nicht betroffen.`
      : w.quelle === "einstellung"
      ? `Stundenkonto: Mehrarbeit bekommt eine Person nur, solange ihr Konto am Monatsende unter der Ausgleichsgrenze von ${zahlKomma(g.ausgleichGrenze)} Stunden bleibt. Dienste bis zum Monatssoll sind davon nicht betroffen.`
      : `Stundenkonto: Solange nichts eingestellt ist, rechnet der Planvorschlag wie bisher, ohne Blick auf das Stundenkonto. Sobald Sie einen Wert wählen (auch ${g.standard}), bekommt eine Person Mehrarbeit nur, solange ihr Konto am Monatsende unter der Ausgleichsgrenze von ${zahlKomma(g.ausgleichGrenze)} Stunden bleibt.`,
    "Teilzeit: anteilig nach dem Monatssoll, bei einem Wert über 0 mindestens 1 Dienst.",
  ];
  return { dienste: w.dienste, quelle: w.quelle, gekuerzt: w.gekuerzt, unlesbar, hoechst: g.hoechst, werte,
    wertText: w.quelle === "standard" ? `${diensteText(w.dienste)} (${MEHRARBEIT_TEXTE.standard})` : diensteText(w.dienste), grenzen };
}

/** Anzeigename je Modus (Wert des Servers → Text). */
export const MODUS_TEXT = Object.freeze({
  aus: { name: "AUS", hinweis: "Der Planer erstellt keine Vorschläge." },
  knopfdruck: { name: "Auf Knopfdruck", hinweis: "Ein Vorschlag entsteht nur, wenn die Planung ihn ausdrücklich anfordert." },
  automatisch: { name: "Automatisch", hinweis: "Der Planer darf Vorschläge ohne Knopfdruck erstellen. Bitte nur bewusst wählen." },
});

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TEXT = { leitung: "Leitung", planer: "Planung" };

/** Die Rolle, nach der der Server entscheidet: die des Zugangs, sonst die der Person. @param {any} sitz */
export function sitzRolle(sitz) {
  if (!sitz) return null;
  if (typeof sitz.zugangRolle === "string" && sitz.zugangRolle) return sitz.zugangRolle;
  return sitz.person && typeof sitz.person.rolle === "string" ? sitz.person.rolle : null;
}

/** Bezeichnung der Rolle für die Angabe „durch“ beim Speichern. */
export const sitzRolleText = (sitz) => TEXT[sitzRolle(sitz)] || "Leitung";

/**
 * Was die Oberfläche anbietet (Anzeige; der Server entscheidet).
 * @param {any} sitz @param {{ demo?: boolean }} [o]
 * @returns {{ sehen: boolean, steuern: boolean, anheften: boolean }}
 */
export function planerRechte(sitz, o = {}) {
  const rolle = sitzRolle(sitz);
  const demo = !!(o && o.demo) || !!(sitz && sitz.demo === true);
  const kiRecht = (r) => !!rolle && Object.hasOwn(KI_RECHTE, rolle) && KI_RECHTE[rolle].includes(r);
  return {
    sehen: (rolle === "leitung" || rolle === "planer") && !!sitz && !!sitz.mandant,
    steuern: !demo && kiRecht("planerModus") && kiRecht("planerSchalter"),
    anheften: !demo && !!rolle && darfAnheften({ rolle, demo }),
  };
}

/**
 * Zustand des Planers für die Anzeige.
 * @param {any} einstellungen Einstellungen des Betriebs
 * @param {{ freigegeben?: boolean, reife?: any, monatText?: string }} [o]
 *   freigegeben: globale Freigabe (Vorgabe PLANER_AN; Prüfungen setzen sie ausdrücklich); reife: Ergebnis von planungsreife für den Monat
 */
export function planerZustand(einstellungen, o = {}) {
  const freigegeben = o.freigegeben === undefined ? PLANER_AN === true : o.freigegeben === true;
  let steuerungUnlesbar = false, s = null;
  try { steuerungUnlesbar = kiSteuerungUnlesbar(einstellungen); s = steuerungUnlesbar ? null : kiSteuerungLesen(einstellungen); } catch { steuerungUnlesbar = true; s = null; }
  const sicher = (fn, sonst) => { try { return fn(); } catch { return sonst; } };
  const wirksam = sicher(() => planerModusWirksam(einstellungen, freigegeben), "aus");
  const pause = steuerungUnlesbar ? true : sicher(() => kiPauseAktiv(einstellungen), true);
  const frage = s && s.betriebsratFrage ? s.betriebsratFrage.antwort : null;
  const pauseAufgehoben = !!s && ((!!s.leitungPause && s.leitungPause.aktiv === false) || (!!s.pause && s.pause.aktiv === false));

  /** @type {{ id: string, ok: boolean, text: string }[]} */
  const zeilen = [];
  zeilen.push({ id: "global", ok: freigegeben, text: freigegeben ? "Planer vom Betreiber freigegeben" : "Planer global nicht freigegeben (AUS)" });
  zeilen.push({ id: "pause", ok: !pause, text: !pause ? "keine Pause der Intelligence-Funktionen"
    : steuerungUnlesbar ? "Steuerung nicht lesbar, gilt als Pause" : "Intelligence ist pausiert (Betriebsrat oder Leitung)" });
  zeilen.push({ id: "hauptschalter", ok: !!s && !!s.betrieb && s.betrieb.an === true,
    text: s && s.betrieb && s.betrieb.an === true ? "Intelligence für diesen Betrieb: an" : "Intelligence für diesen Betrieb: aus" });
  zeilen.push({ id: "frage", ok: frage === "nein" || (frage === "ja" && pauseAufgehoben),
    text: frage === null ? "Frage nach Betriebsrat, Personalrat oder Mitarbeitervertretung: noch nicht beantwortet"
      : frage === "nein" ? "Frage nach Betriebsrat, Personalrat oder Mitarbeitervertretung: beantwortet (nein)"
        : pauseAufgehoben ? "Frage nach Betriebsrat, Personalrat oder Mitarbeitervertretung: beantwortet (ja), Pause aufgehoben"
          : "Frage nach Betriebsrat, Personalrat oder Mitarbeitervertretung: „ja“, die Leitung muss die Pause erst aufheben" });
  const schalterOk = !!s && !s.planerSchalterUngueltig && !!s.planerSchalter && s.planerSchalter.an === true;
  zeilen.push({ id: "schalter", ok: schalterOk, text: schalterOk ? "Schalter des Planers: an"
    : s && s.planerSchalterUngueltig ? "Schalter des Planers: nicht lesbar, gilt als aus" : "Schalter des Planers: aus" });
  const gespeichert = s && s.planerModus && !s.planerModusUngueltig && KI_PLANER_MODI.includes(s.planerModus.modus) ? s.planerModus.modus : null;
  const modusUnlesbar = !!s && s.planerModusUngueltig === true;
  zeilen.push({ id: "modus", ok: !modusUnlesbar && gespeichert !== "aus",
    text: modusUnlesbar ? "Betriebsmodus: nicht lesbar, gilt als AUS" : gespeichert === "aus" ? "Betriebsmodus: AUS gewählt"
      : `Betriebsmodus: ${gespeichert ? MODUS_TEXT[gespeichert].name : "noch nicht gewählt (Vorgabe: Auf Knopfdruck)"}` });
  const reife = o.reife && typeof o.reife === "object" ? o.reife : null;
  const fehlt = reife && Array.isArray(reife.luecken) ? reife.luecken.filter((l) => l && !l.hinweis && typeof l.text === "string").map((l) => l.text) : [];
  const monat = typeof o.monatText === "string" && o.monatText ? o.monatText : "diesen Monat";
  zeilen.push({ id: "reife", ok: !!reife && reife.bereit === true,
    text: !reife ? `Planungsreife für ${monat}: nicht prüfbar, gilt als nicht erfüllt`
      : reife.bereit === true ? `Planungsreife für ${monat}: erfüllt`
        : `Planungsreife für ${monat}: nicht erfüllt${fehlt.length ? ` – ${fehlt.slice(0, 4).join(" ")}${fehlt.length > 4 ? ` (und ${fehlt.length - 4} weitere Hinweise)` : ""}` : ""}` });
  /* Nie „erfüllt“ zeigen, wenn der Server die betrieblichen Voraussetzungen anders sieht: die eigene Auflistung ist nur die Erklärung. */
  const entscheidung = sicher(() => kiPlanerEntscheidung(einstellungen), "KI_EINGABE");
  const betrieblich = zeilen.filter((z) => z.id !== "global" && z.id !== "reife" && z.id !== "modus");
  if (entscheidung !== "OK" && betrieblich.every((z) => z.ok)) {
    zeilen.splice(zeilen.length - 1, 0, { id: "weitere", ok: false, text: "Eine weitere Voraussetzung im Betrieb ist nicht erfüllt" });
  }
  const wirksamNach = KI_PLANER_MODI.includes(wirksam) ? wirksam : "aus";
  return {
    freigegeben, wirksam: wirksamNach,
    steuerungUnlesbar, modusUnlesbar, schalterUnlesbar: !!s && s.planerSchalterUngueltig === true,
    schalterAn: schalterOk, modusGespeichert: gespeichert,
    voraussetzungen: zeilen,
    /* Nur wenn der Server den Planer wirksam sieht UND jede Zeile erfüllt ist (Planungsreife gilt für den Monat). */
    /* Der Server sieht den Planer wirksam, aber die Planungsreife des Monats fehlt: eingeschränkt (kein Vorschlag für diesen Monat). */
    reifeFehlt: wirksamNach !== "aus" && !zeilen.find((z) => z.id === "reife").ok,
    alleErfuellt: zeilen.every((z) => z.ok) && entscheidung === "OK" && wirksamNach !== "aus",
    fehlendeGruende: zeilen.filter((z) => !z.ok).map((z) => z.text),
  };
}

/* ------------------------------------------------------------------ Anheften */

/**
 * Welcher Wert würde angeheftet? Die Einteilung der Person an diesem Tag, so wie der Plan sie zeigt: der Eintrag in `abweichungen`,
 * sonst der Dienst aus Schichtfolge/Posten (oder „-“ = frei). Abwesenheit ohne eigenen Eintrag: nicht anheftbar (sonst entstünde ein
 * Dienst, den die Abwesenheit gerade ausblendet). Rein; wirft nie.
 * @param {any} m Betrieb @param {string} personId @param {string} tag JJJJ-MM-TT
 * @returns {{ ok: true, wert: string, schluessel: string } | { ok: false, grund: string }}
 */
export function einteilungZumAnheften(m, personId, tag) {
  try {
    const schluessel = `${personId}|${tag}`;
    if (!anheftungSchluesselOk(schluessel)) return { ok: false, grund: "Bitte Person und Tag wählen." };
    const p = (m && Array.isArray(m.personen) ? m.personen : []).find((x) => x && String(x.id) === String(personId));
    if (!p) return { ok: false, grund: "Die Person gehört nicht zum Betrieb." };
    const abw = m.abweichungen && typeof m.abweichungen === "object" ? m.abweichungen : {};
    if (Object.prototype.hasOwnProperty.call(abw, schluessel)) {
      const w = abw[schluessel];
      return { ok: true, wert: w === null || w === "" ? "-" : String(w), schluessel };
    }
    const t = personTag(m, p, tag);
    if (t.quelle === "extern") return { ok: false, grund: "An diesem Tag ist die Person nicht im Dienst des Betriebs." };
    if (t.abwesenheit) return { ok: false, grund: "An diesem Tag ist die Person abwesend. Anheften ist dann nicht möglich." };
    return { ok: true, wert: t.dienstId ? String(t.dienstId) : "-", schluessel };
  } catch {
    return { ok: false, grund: "Die Einteilung ließ sich nicht prüfen." };
  }
}

/** Die Karte im Betrieb, wie gespeichert (Kopie); unlesbar: null. @param {any} m */
function karteKopie(m) {
  const l = anheftungenLesen(m);
  if (!l.ok) return null;
  const k = m && m[ANGEHEFTET_FELD];
  return istObjekt(k) ? { ...k } : {};
}

/**
 * Der Betrieb mit einer neu angehefteten Einteilung: der Wert in `abweichungen` (der Server leitet keinen Dienst her) und der Eintrag
 * in der Karte (ohne Stempel: den setzt der Server). Ein früherer Vermerk „aufgehoben“ wird durch den neuen Eintrag ersetzt.
 * @param {any} m @param {string} schluessel @param {string} wert
 * @returns {any | null} null bei unlesbarer Karte (dann wird nichts geschrieben)
 */
export function mitAnheftung(m, schluessel, wert) {
  const k = karteKopie(m);
  if (!k || !anheftungSchluesselOk(schluessel) || typeof wert !== "string" || !wert) return null;
  return { ...m, abweichungen: { ...(istObjekt(m.abweichungen) ? m.abweichungen : {}), [schluessel]: wert }, [ANGEHEFTET_FELD]: { ...k, [schluessel]: { aktiv: true } } };
}

/** Der Betrieb ohne die Anheftung dieser Einteilung (Lösen). Die Einteilung selbst bleibt. @returns {any | null} null bei unlesbarer Karte */
export function ohneAnheftung(m, schluessel) {
  const k = karteKopie(m);
  if (!k || !anheftungSchluesselOk(schluessel)) return null;
  delete k[schluessel];
  return { ...m, [ANGEHEFTET_FELD]: k };
}

/**
 * Hat der Server die Anheftung wirklich so übernommen? Geprüft am zurückgelesenen Betrieb; fehlt er oder weicht etwas ab: nein.
 * @param {"anheften" | "loesen"} art @param {string} schluessel @param {string | undefined} wert @param {any} serverM
 */
export function anheftungBestaetigt(art, schluessel, wert, serverM) {
  if (!istObjekt(serverM)) return false;
  const l = anheftungenLesen(serverM);
  if (!l.ok) return false;
  if (art === "anheften") {
    const abw = istObjekt(serverM.abweichungen) ? serverM.abweichungen : {};
    return l.aktiv.has(schluessel) && Object.prototype.hasOwnProperty.call(abw, schluessel) && String(abw[schluessel]) === String(wert);
  }
  /* Lösen: Der Serverstand muss die Karte tragen (Leitung und Planung bekommen sie; fehlt sie in der Sicht, ist das keine Bestätigung). */
  return Object.prototype.hasOwnProperty.call(serverM, ANGEHEFTET_FELD) && istObjekt(serverM[ANGEHEFTET_FELD]) && !l.aktiv.has(schluessel);
}

/** Die Tage eines Monats (JJJJ-MM-TT) für die Auswahl; ungültiger Monat: leer. @param {string} ym JJJJ-MM */
export function tageImMonat(ym) {
  const [y, mo] = String(ym).split("-").map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(mo) || mo < 1 || mo > 12) return [];
  return Array.from({ length: dim_(y, mo - 1) }, (_, i) => `${ym}-${pad(i + 1)}`);
}

/* ------------------------------------------------------------------ Verteilung (Stufe 2, nur lesen) */

/**
 * Zahl als deutscher Text für die Verteilungsanzeige: Dezimalkomma, höchstens zwei Nachkommastellen, ohne überflüssige Nullen
 * („1,5“, „6“). Rein rechnerisch (kein Intl, keine ICU-Daten), daher in jeder Umgebung gleich. Kein Wert wird auf „0“ gerundet,
 * der es nicht ist; kein Zahlenwert: „–“. Wirft nie.
 * @param {unknown} v
 */
export function zahlDe(v) {
  const x = typeof v === "number" ? v : (v === null || v === undefined || v === "" ? NaN : Number(v));
  if (!Number.isFinite(x)) return "–";
  const a = Math.abs(x), r = Math.round(a * 100) / 100;
  if (r === 0) return a === 0 ? "0" : (x < 0 ? "über −0,01" : "unter 0,01");
  return `${x < 0 ? "−" : ""}${r.toFixed(2).replace(/0+$/, "").replace(/\.$/, "").replace(".", ",")}`;
}

/** Texte zu den Gründen je Vorgabe (Wert `grund` des Servers; keine Zahl und keine Person im Text). Eine Quelle für die Ansicht und die Prüfung. */
export const VERTEILUNG_VORGABE_GRUND = Object.freeze({
  wunsch: "Eine Vorgabe mit der Stärke Wunsch wird nicht bewertet.",
  aufwand: "Der Rechenaufwand für diesen Monat war zu groß; die Vorgabe wurde nicht bewertet.",
  zu_viele_vorgaben: "Es gibt mehr aktive Vorgaben, als zugleich bewertet werden; diese wurde nicht bewertet.",
  groesse_nicht_bewertet: "Diese Größe wird noch nicht bewertet (bewertet werden nur Nachtdienste je Person und Kalendermonat).",
  nicht_auswertbar: "Die Parameter der Vorgabe sind nicht auswertbar.",
  keine_nachtdienstart: "Der Betrieb hat keine Nachtdienstart; es gibt nichts zu vergleichen.",
  weniger_als_zwei: "Weniger als zwei vergleichbare Personen; es gibt nichts zu vergleichen.",
  geltung_teilweise: VERTEILUNG_HINWEIS.geltung_teilweise,
  personen_nicht_bewertbar: "Verteilung nicht bewertbar: Der Wert einzelner Personen ist unbekannt (siehe „Nicht bewertbar“ bei den Personen).",
});
/** Texte zu den Gründen je Person (Kennungen aus VERTEILUNG_GRUENDE; ohne Merkmal der Person, nur was für den Plan zählt). */
export const VERTEILUNG_PERSON_GRUND = Object.freeze({
  geltung_teilweise: "Die Vorgabe gilt nur an einem Teil des Monats.",
  geltung_offen: "An einzelnen Tagen ist nicht entscheidbar, ob die Vorgabe gilt.",
  eintritt_austritt: "Eintritt oder Austritt im Monat; der Wert ist nicht vergleichbar.",
  nacht_teilweise_moeglich: "Nachtdienst ist nur an einem Teil des Monats möglich.",
  abwesenheit: "Abwesenheit anderer Art als Urlaub oder Krankheit im Monat.",
  teilzeitquote_offen: "Die Teilzeitquote lässt sich nicht bestimmen (Teilzeit wird bei dieser Vorgabe anteilig umgerechnet).",
  kein_nachtdienst_moeglich: "Nachtdienst ist im ganzen Monat nicht möglich; nicht in der Vergleichsgruppe.",
  nicht_im_schichtdienst: "Nicht im Schichtdienst; nicht in der Vergleichsgruppe.",
  ganzer_monat_abwesend: "Ganzer Monat Urlaub oder Krankheit; nicht in der Vergleichsgruppe.",
});
const GRUND_UNBEKANNT = "Grund nicht bewertbar";
export const grundVorgabeText = (g) => (typeof g === "string" && Object.hasOwn(VERTEILUNG_VORGABE_GRUND, g) ? VERTEILUNG_VORGABE_GRUND[g] : GRUND_UNBEKANNT);
const grundPersonText = (g) => (typeof g === "string" && Object.hasOwn(VERTEILUNG_PERSON_GRUND, g) ? VERTEILUNG_PERSON_GRUND[g] : GRUND_UNBEKANNT);

export const VERTEILUNG_ZUSTAND = Object.freeze({ erfuellt: "erfüllt", nicht_erfuellt: "nicht erfüllt", nicht_bewertbar: "nicht bewertbar" });
const STAERKE_TEXT = Object.freeze({ muss: "Muss", soll: "Soll", wunsch: "Wunsch" });

/** Gibt es im Betrieb eine aktive Verteilungsvorgabe? (billig; ohne sie zeigt die Ansicht nichts) @param {any} m */
export function hatVerteilungsvorgabe(m) {
  try { return aktiveVorgaben(m && m.vorgaben).some((v) => v.regelart === "verteilungsregel"); } catch { return false; }
}

/**
 * Verteilungsergebnis des Plans eines Monats, wie er jetzt ist (Bestand, Schichtfolge, Angeheftetes; kein Planervorschlag). Dieselbe
 * Rechnung wie der Planer (server/lib/engine/verteilung.mjs), nur gelesen: nichts wird geschrieben oder eingeteilt. Wirft nie; was nicht
 * gerechnet werden kann, ist „nicht bewertbar“ (nie „erfüllt“).
 * @param {any} m Betrieb @param {string} ym JJJJ-MM
 * @returns {{ ok: true, keine: boolean, bewertung: any } | { ok: false }}
 */
export function verteilungErgebnis(m, ym) {
  try {
    const tage = tageImMonat(ym);
    if (!tage.length || !m || typeof m !== "object") return { ok: false };
    const vt = verteilungVorbereiten(m, tage, verteilungAufwand(m, tage) <= VORGABEN_WIRKUNG_GRENZE.aufwand);
    if (!vt) return { ok: true, keine: true, bewertung: null };
    return { ok: true, keine: false, bewertung: verteilungBewerten(vt, nachtZaehlen(m, vt)) };
  } catch { return { ok: false }; }
}

/**
 * Anzeigeform eines Verteilungsergebnisses (aus verteilungErgebnis oder dem Feld `verteilung` eines Planvorschlags): je Vorgabe genau
 * einer der Zustände erfüllt / nicht erfüllt / nicht bewertbar. „Erfüllt“ nur bei Status erfuellt des Regelbaukastens; „nicht erfüllt“ nur,
 * wenn alle Werte bekannt sind; alles andere (offen, nicht bewertet, nicht anwendbar, unbekannter Status) ist nicht bewertbar.
 * @param {any} bewertung @param {any} m Betrieb (Namen, Vorgabenamen, Teilzeitregel)
 */
export function verteilungAnzeige(bewertung, m) {
  const regeln = bewertung && Array.isArray(bewertung.regeln) ? bewertung.regeln : [];
  const personen = m && Array.isArray(m.personen) ? m.personen : [];
  const vorgaben = m && Array.isArray(m.vorgaben) ? m.vorgaben : [];
  const name = (pid) => { const p = personen.find((x) => x && String(x.id) === String(pid)); return p ? (`${p.vorname || ""} ${p.nachname || ""}`.trim() || "Person") : "Person"; };
  const sortiert = (l) => l.map((x) => ({ ...x, name: name(x.personId) })).sort((a, b) => a.name.localeCompare(b.name, "de") || (a.personId < b.personId ? -1 : 1));
  const liste = regeln.filter(istObjekt).map((r) => {
    const v = vorgaben.find((x) => x && String(x.id) === String(r.vorgabeId));
    const zustand = r.status === "erfuellt" ? "erfuellt" : r.status === "verletzt" && !r.grund ? "nicht_erfuellt" : "nicht_bewertbar";
    return {
      vorgabeId: String(r.vorgabeId), name: v && typeof v.name === "string" && v.name ? v.name : "Verteilungsvorgabe",
      staerke: STAERKE_TEXT[r.staerke] || "", maxAbweichung: r.maxAbweichung, zustand, zustandText: VERTEILUNG_ZUSTAND[zustand],
      grund: zustand === "nicht_bewertbar" ? grundVorgabeText(r.grund) : null,
      teilzeitAnteilig: !!v && istObjekt(v.ausnahmen) && v.ausnahmen.teilzeitAnteilig === true,
      spannweite: typeof r.spannweite === "number" ? r.spannweite : null, ueberschreitung: typeof r.ueberschreitung === "number" ? r.ueberschreitung : null,
      personen: sortiert(Array.isArray(r.personen) ? r.personen : []),
      nichtBewertbar: sortiert(Array.isArray(r.nichtBewertbar) ? r.nichtBewertbar : []).map((x) => ({ ...x, grundText: grundPersonText(x.grund) })),
      ausserhalb: sortiert(Array.isArray(r.ausserhalb) ? r.ausserhalb : []).map((x) => ({ ...x, grundText: grundPersonText(x.grund) })),
    };
  });
  const zaehl = (z) => liste.filter((x) => x.zustand === z).length;
  return { regeln: liste, erfuellt: zaehl("erfuellt"), nichtErfuellt: zaehl("nicht_erfuellt"), nichtBewertbar: zaehl("nicht_bewertbar"),
    /* Insgesamt nur dann „bewertet“, wenn der Server es so sieht (kein Rang ohne vollständig Bewertbares). */
    gesamtBewertet: !!bewertung && bewertung.bewertet === true };
}

/* ------------------------------------------------------------------ Planvorschlag übernehmen (WP-I7 Stufe 3) */

/**
 * Text je Kennung des Servers (server/lib/planer-aktion.mjs STATUS). Eine Quelle für die Aktionen, die Ansicht und die Prüfung:
 * Servertexte und Rohkennungen erscheinen nie in der Oberfläche. Jeder Text sagt, ob etwas verändert wurde; „unklar“ nennt den
 * Weg („erst neu laden, nie blind wiederholen“).
 */
export const VORSCHLAG_FEHLER = Object.freeze({
  "anfrage-ungueltig": "Die Anfrage war nicht gültig. Es wurde nichts verändert. Bitte die Seite neu laden und noch einmal versuchen.",
  "monat-ungueltig": "Der Monat ist ungültig. Es wurde nichts verändert.",
  "auswahl-ungueltig": "Die Auswahl passt nicht zum Vorschlag. Es wurde nichts verändert. Bitte einen neuen Vorschlag erstellen.",
  "auswahl-nicht-im-vorschlag": "Die Auswahl passt nicht zum Vorschlag. Es wurde nichts verändert. Bitte einen neuen Vorschlag erstellen.",
  "auswahl-leer": "Bitte mindestens eine Einteilung auswählen.",
  "auswahl-doppelt": "Die Auswahl enthält eine Einteilung mehrfach. Es wurde nichts verändert. Bitte einen neuen Vorschlag erstellen.",
  "auswahl-zu-gross": "Die Auswahl ist zu groß. Es wurde nichts verändert. Bitte weniger Einteilungen auf einmal auswählen.",
  "vorschlag-zu-gross": "Der Vorschlag ist zu groß, um ihn zu übernehmen. Es wurde nichts verändert. Bitte den Monat in kleineren Schritten planen.",
  "keine-berechtigung": "Dafür fehlt die Berechtigung. Vorschläge übernehmen und zurücknehmen dürfen nur Leitung und Planung.",
  "vorschlag-unbekannt": "Dieser Vorschlag ist nicht mehr vorhanden, zum Beispiel nach einem Neustart des Servers. Es wurde nichts übernommen. Bitte einen neuen Vorschlag erstellen.",
  "rueckgaengig-unbekannt": "Zu dieser Übernahme gibt es nichts mehr zurückzunehmen: Sie ist schon zurückgenommen oder die Frist ist vorbei. Die Liste wird neu geladen.",
  "betrieb-unbekannt": "Der Betrieb wurde nicht gefunden. Es wurde nichts verändert. Bitte neu anmelden.",
  "vorschlag-abgelaufen": "Der Vorschlag ist abgelaufen (er gilt höchstens 24 Stunden). Es wurde nichts übernommen. Bitte einen neuen Vorschlag erstellen.",
  "rueckgaengig-abgelaufen": "Die Frist zum Zurücknehmen ist abgelaufen. Die Einteilungen bleiben, wie sie sind; Änderungen bitte von Hand vornehmen.",
  "eintrag-abgelehnt": "Mindestens eine ausgewählte Einteilung ist so nicht mehr möglich. Es wurde nichts übernommen. Die Gründe stehen bei den Einteilungen; bitte abwählen oder einen neuen Vorschlag erstellen.",
  "nachpruefung-nicht-bestanden": "Die Prüfung der ganzen Auswahl hat einen Verstoß ergeben (Regeln, Besetzung oder Vorgaben). Es wurde nichts übernommen. Bitte die Auswahl verkleinern oder einen neuen Vorschlag erstellen.",
  "nicht-planungsreif": "Dieser Monat ist noch nicht planungsreif; es entsteht kein Vorschlag. Was fehlt, steht unten.",
  "vorschlag-ungueltig": "Der Planer konnte keinen gültigen Vorschlag erstellen. Es wurde nichts verändert.",
  "vorschlag-ohne-basis": "Der Vorschlag ist unvollständig und kann nicht übernommen werden. Es wurde nichts verändert. Bitte einen neuen Vorschlag erstellen.",
  "rueckgaengig-ungueltig": "Die gespeicherten Daten dieser Übernahme sind nicht lesbar; eine Rücknahme ist nicht möglich. Änderungen bitte von Hand vornehmen.",
  "betrieb-ungueltig": "Der Stand des Betriebs ist für diese Aktion nicht lesbar oder nicht zulässig. Es wurde nichts verändert.",
  "bestand-grenze": "Der Betrieb würde dadurch die zulässige Größe überschreiten. Es wurde nichts verändert.",
  "zu-viele-vorschlaege": "Es liegen zu viele Vorschläge vor. Es wurde nichts verändert. Bitte später noch einmal versuchen.",
  "pruefung-fehlgeschlagen": "Die Prüfung ist fehlgeschlagen. Es wurde nichts verändert. Bitte später noch einmal versuchen.",
  "anwendung-fehlgeschlagen": "Die Übernahme ließ sich nicht berechnen. Es wurde nichts verändert.",
  "schreiben-unklar": "Ob die Änderung gespeichert wurde, ist unklar. Bitte nicht erneut absenden: zuerst den Plan neu laden und prüfen, ob die Einteilungen schon eingetragen sind.",
  "schreiben-fehlgeschlagen": "Das Speichern ist gerade nicht möglich. Es wurde nichts verändert. Bitte gleich noch einmal versuchen.",
  "planer-nicht-freigegeben": "Der Planer ist nicht freigegeben. Es entsteht kein Vorschlag und nichts wird übernommen. Eine frühere Übernahme lässt sich weiter zurücknehmen.",
  "planer-pausiert": "Die Intelligence-Funktionen sind pausiert (Betriebsrat oder Leitung). Es entsteht kein Vorschlag und nichts wird übernommen.",
  "planer-im-betrieb-aus": "Der Planer ist in diesem Betrieb aus, oder eine Voraussetzung fehlt (siehe „Voraussetzungen im Betrieb“ in den Einstellungen). Es wurde nichts verändert.",
  "vergangen": "Dieser Zeitraum liegt in der Vergangenheit. Rückwirkend wird nichts geändert.",
  "monat-abgeschlossen": "Der Monat ist abgeschlossen. Darin wird nichts mehr geändert.",
  "bereits-uebernommen": "Dieser Vorschlag ist schon übernommen. Bitte den Plan neu laden.",
  "uebernahme-laeuft": "Dieser Vorschlag wird gerade übernommen. Bitte kurz warten und den Plan neu laden; nicht erneut absenden.",
  "seit-vorschlag-geaendert": "Der Plan oder die Regeln haben sich seit dem Vorschlag geändert. Der Vorschlag ist verbraucht, es wurde nichts übernommen. Bitte einen neuen Vorschlag erstellen.",
  "konflikt": "Der Betrieb wurde gleichzeitig geändert. Es wurde nichts übernommen. Der Plan wird neu geladen; bitte die Auswahl danach erneut prüfen.",
  "protokoll-voll": "Das Protokoll des Moduls ist voll. Es wurde nichts übernommen. Bitte die Leitung informieren.",
  "bereits-rueckgaengig": "Diese Übernahme ist schon zurückgenommen. Es gibt nichts mehr zu tun.",
  "seit-uebernahme-geaendert": "Seit der Übernahme wurden die Einteilungen verändert. Eine Rücknahme würde diese Änderungen überschreiben; sie ist deshalb nicht möglich. Bitte von Hand ändern.",
  "bestaetigung-fehlt": "Es fehlt die ausdrückliche Bestätigung. Es wurde nichts verändert.",
  "anheftungen-unlesbar": "Die Anheftungen des Betriebs sind nicht lesbar. Aus Vorsicht wird nichts verändert, bis die Leitung sie neu gesetzt hat.",
  "zeit-ungueltig": "Die Zeitangabe des Servers war nicht verwertbar. Es wurde nichts verändert.",
  /* Verbessern (WP-I9 PR-B, server/lib/planer-verbessern-aktion.mjs); „monat-veroeffentlicht“ und „plan-sichtbar“ seit WP-I7 T0 auch für
     Vorschlag, Übernahme und Rücknahme des Planvorschlags (dieselbe Sichtbarkeitssperre, server/lib/planer-aktion.mjs sichtbarGrund) */
  "benutzerkennung-fehlt": "Dieser Zugang ist keiner Person zugeordnet. Bitte persönlich anmelden. Es wurde nichts verändert.",
  "entwurf-unstimmig": "Der Entwurf dieses Monats passt nicht mehr zum gespeicherten Stand. Es wurde nichts verändert. Bitte die Ansicht neu laden und noch einmal versuchen.",
  "monat-veroeffentlicht": "Dieser Monat ist veröffentlicht. Er wird hier nicht verändert. Für Änderungen nimmt die Leitung die Freigabe zurück und gibt den Monat danach erneut frei.",
  "plan-sichtbar": "Dieser Betrieb gibt Monatspläne nicht eigens frei; Beschäftigte sehen den Plan sofort. Deshalb wird hier nichts verändert. Bitte zuerst die Freigabe der Monatspläne aktivieren.",
  "bereits-abgelehnt": "Diese Änderungsliste ist schon abgelehnt. Bitte bei Bedarf eine neue erstellen.",
  "nicht-bewertet-unbestaetigt": "Für die gewählten Änderungen ist mehr nicht bewertet als angezeigt. Es wurde nichts übernommen. Bitte die Liste neu erstellen und prüfen.",
  "verbesserung-abgelehnt": "Die gewählten Änderungen sind auf dem aktuellen Plan so nicht mehr besser oder nicht zusammen möglich. Es wurde nichts übernommen.",
  "aufwand-erschoepft": "Die Prüfung ist für diesen Betrieb zu umfangreich und liegt über der Rechengrenze. Es wurde nichts verändert.",
  /* Laufmarke oder kurze Pause nach einer Rechnung (je Raum): Wartezeit kurz, anders als bei „planer-ausgelastet“. */
  "pruefung-kurz-warten": "Gerade läuft schon eine Prüfung, oder die letzte ist eben erst zu Ende gegangen (auch bei einer anderen angemeldeten Person). Es wurde nichts verändert. Bitte kurz warten und dann noch einmal versuchen.",
  "angeheftet": "Mindestens eine der gewählten Änderungen betrifft eine angeheftete Einteilung. Die ändert der Planer nicht. Es wurde nichts verändert.",
  /* Berechnung im Hintergrund (B-4 Schritt 2, server/lib/planer-auftrag.mjs) */
  "planer-ausgelastet": "Der Planer ist gerade ausgelastet. Es wurde nichts verändert. Bitte in einigen Minuten noch einmal versuchen.",
  "planer-geschlossen": "Der Planer steht gerade nicht zur Verfügung (der Server startet neu). Es wurde nichts verändert. Bitte gleich noch einmal versuchen.",
  "planer-zeitueberschreitung": "Die Berechnung hat zu lange gedauert und wurde beendet. Es wurde nichts verändert. Bitte später noch einmal versuchen.",
  "planer-speicher": "Die Berechnung brauchte mehr Speicher als erlaubt und wurde beendet. Es wurde nichts verändert.",
  "planer-speicher-unwirksam": "Der Planer ist auf diesem Server nicht richtig eingerichtet. Es wurde nichts verändert. Bitte den Betreiber informieren.",
  "planer-worker-ausfall": "Die Berechnung ist unerwartet abgebrochen. Es wurde nichts verändert. Bitte noch einmal versuchen.",
  "planer-ergebnis-zu-gross": "Das Ergebnis der Berechnung war zu groß. Es wurde nichts verändert.",
  "planer-bestand-zu-gross": "Der Datenbestand dieses Betriebs ist für diese Berechnung zu groß. Sie wurde nicht gestartet, es wurde nichts geprüft und nichts verändert. Ob sich der Plan verbessern lässt, ist damit offen. Bitte den Betreiber informieren.",
  "planer-rechenfehler": "Die Berechnung ist fehlgeschlagen. Es wurde nichts verändert. Bitte später noch einmal versuchen.",
  "planer-auftrag-ungueltig": "Die Berechnung ließ sich nicht starten. Es wurde nichts verändert.",
  "planer-abgebrochen": "Die Berechnung wurde abgebrochen. Es wurde nichts verändert.",
  "planer-wartezeit": "Die Berechnung dauert ungewöhnlich lange. Sie wurde abgebrochen; es wurde nichts verändert. Bitte später noch einmal versuchen.",
  "auftrag-unbekannt": "Die Berechnung ist nicht mehr vorhanden, zum Beispiel nach einem Neustart des Servers. Es wurde nichts verändert. Bitte neu starten.",
  "auftrag-beendet": "Die Berechnung war schon beendet.",
});
/** Texte zum Fortschritt einer laufenden Berechnung (Phase des Servers; unbekannte Phasen: „läuft“). */
export const PLANER_LAUF_TEXT = Object.freeze({ wartet: "Wartet auf einen freien Rechenplatz", gestartet: "Berechnung läuft", bericht: "Erfüllungsbericht wird erstellt",
  verbessern: "Plan wird begutachtet", pruefen: "Ergebnis wird geprüft", laeuft: "Berechnung läuft" });
/**
 * Fortschritt als Text: Phase bzw. Platz in der Warteschlange (nie Personen, nie Zeiten des Servers).
 * @param {any} f Stand { zustand, position, fortschritt: { phase, anteil } }
 */
export function planerLaufText(f) {
  if (!istObjekt(f)) return PLANER_LAUF_TEXT.laeuft;
  if (f.zustand === "wartet") return Number.isInteger(f.position) && f.position > 1 ? `${PLANER_LAUF_TEXT.wartet} (Platz ${f.position})` : PLANER_LAUF_TEXT.wartet;
  const p = istObjekt(f.fortschritt) ? f.fortschritt : {};
  /* Kein Prozentwert: der Anteil des Servers bezieht sich auf die Aufwandsgrenze, ein Lauf endet meist deutlich darunter (irreführend). */
  return typeof p.phase === "string" && Object.hasOwn(PLANER_LAUF_TEXT, p.phase) ? PLANER_LAUF_TEXT[p.phase] : PLANER_LAUF_TEXT.laeuft;
}
/** Texte nach Statuscode, wenn der Server keine bekannte Kennung nennt (nie ein Servertext). */
const VORSCHLAG_STATUS_TEXT = Object.freeze({
  401: "Die Anmeldung ist abgelaufen. Bitte neu anmelden. Es wurde nichts verändert.",
  403: VORSCHLAG_FEHLER["keine-berechtigung"],
  413: "Die Anfrage ist zu groß. Es wurde nichts verändert.",
  429: "Zu viele Anfragen in kurzer Zeit. Es wurde nichts verändert. Bitte etwa eine Minute warten und dann noch einmal versuchen.",
});
const VORSCHLAG_STANDARD = "Der Server hat die Anfrage nicht ausgeführt. Es wurde nichts verändert. Bitte den Plan neu laden und noch einmal versuchen.";
/** Nach diesen Kennungen ist der Stand neu zu lesen (der Server hat sich bewegt oder es ist unklar, ob). */
export const VORSCHLAG_NEU_LADEN = Object.freeze(["schreiben-unklar", "konflikt", "seit-vorschlag-geaendert", "bereits-uebernommen", "uebernahme-laeuft",
  "seit-uebernahme-geaendert", "bereits-rueckgaengig", "monat-abgeschlossen"]);
/** Nach diesen Kennungen taugt der gehaltene Vorschlag nicht mehr (nie blind wiederholen; ein neuer muss gerechnet werden). */
export const VORSCHLAG_VERBRAUCHT = Object.freeze(["vorschlag-unbekannt", "vorschlag-abgelaufen", "seit-vorschlag-geaendert", "bereits-uebernommen",
  "uebernahme-laeuft", "bereits-abgelehnt", "schreiben-unklar", "vorschlag-ohne-basis", "auswahl-ungueltig", "auswahl-nicht-im-vorschlag", "auswahl-doppelt", "vergangen", "monat-abgeschlossen"]);

/**
 * Die Absage des Servers als Anzeige: Text aus der Kennungstabelle (nie der Servertext), ob neu zu laden ist, ob der Vorschlag verbraucht
 * ist und ob unklar ist, ob gespeichert wurde. `schreibend`: die ausdrückliche Bestätigung — bei einer Antwort ohne bekannte Kennung
 * (Gateway, Absturz, keine Antwort) ist dort unklar, ob geschrieben wurde: wie `schreiben-unklar` behandeln, nie blind wiederholen.
 * @param {number} status HTTP-Status (0 = keine Antwort) @param {any} daten Antwort des Servers @param {{ schreibend?: boolean }} [o]
 * @returns {{ code: string | null, text: string, unklar: boolean, neuLaden: boolean, verbraucht: boolean }}
 */
export function planerWegFehler(status, daten, o = {}) {
  const roh = istObjekt(daten) && typeof daten.code === "string" ? daten.code : null;
  const code = roh && Object.hasOwn(VORSCHLAG_FEHLER, roh) ? roh : null;
  const ohneAntwort = !Number.isInteger(status) || status === 0 || status >= 500;
  if (code === null && o && o.schreibend === true && ohneAntwort)
    return { code: "schreiben-unklar", text: VORSCHLAG_FEHLER["schreiben-unklar"], unklar: true, neuLaden: true, verbraucht: true };
  const text = code ? VORSCHLAG_FEHLER[code] : (Object.hasOwn(VORSCHLAG_STATUS_TEXT, status) ? VORSCHLAG_STATUS_TEXT[status] : VORSCHLAG_STANDARD);
  return { code, text, unklar: code === "schreiben-unklar", neuLaden: !!code && VORSCHLAG_NEU_LADEN.includes(code), verbraucht: !!code && VORSCHLAG_VERBRAUCHT.includes(code) };
}

/** Grund, warum eine einzelne Einteilung nicht übernommen werden kann (Wert `grund` je Eintrag des Servers; ohne Person, ohne Tag). */
export const VORSCHLAG_ABLEHNUNG = Object.freeze({
  vergangen: "liegt in der Vergangenheit",
  "dienst-unbekannt": "der Dienst gibt es nicht mehr",
  "person-unbekannt": "die Person gehört nicht mehr zum Betrieb",
  "nicht-im-dienst": "die Person ist an diesem Tag nicht im Dienst des Betriebs",
  abwesend: "die Person ist an diesem Tag abwesend",
  angeheftet: "die Einteilung ist angeheftet, der Planer ändert sie nicht",
  "schluessel-belegt": "die Person ist an diesem Tag inzwischen anders eingeteilt",
  "keine-luecke": "die Lücke besteht nicht mehr",
  "einheit-zuordnung": "die vorgeschlagene Einheit für den Springerdienst passt nicht mehr",
  regel: "verstößt gegen mindestens eine harte Regel",
});
const ABLEHNUNG_UNBEKANNT = "nicht möglich (Grund nicht bewertbar)";

const NAME_PERSON = (m, pid) => {
  const p = (m && Array.isArray(m.personen) ? m.personen : []).find((x) => x && String(x.id) === String(pid));
  return p ? (`${p.vorname || ""} ${p.nachname || ""}`.trim() || "Person") : "Person (nicht im Bestand)";
};
/** Text der Vorschlagsliste vor dem Namen der Einheit, in der ein Springerdienst die Lücke füllt („… (springt ein in Wohnbereich 2)“). */
export const VORSCHLAG_SPRINGER_IN = "springt ein in";
/** Name der Einheit einer Tageszuordnung (Springerdienst, `einheitId` des Servers) aus dem eigenen Bestand; unbekannt oder ohne Angabe: null. */
const NAME_EINHEIT = (m, eid) => {
  if (typeof eid !== "string" || !eid) return null;
  const e = (m && Array.isArray(m.einheiten) ? m.einheiten : []).find((x) => x && String(x.id) === eid);
  return e ? (typeof e.name === "string" && e.name ? e.name : "Einheit") : null;
};
const NAME_DIENST = (m, did) => {
  const d = (m && Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => x && String(x.id) === String(did));
  return d && typeof d.name === "string" && d.name ? d.name : "Dienst";
};

/* ---------- Abschnittsweise Planung (PR #809): Teilvorschlag ausdrücklich kennzeichnen, nie Vollständigkeit vortäuschen ---------- */
/** Texte der Abschnittsplanung (Teilvorschlag bei mehr als 2.000 Einteilungen je Übernahme). */
export const ABSCHNITT_TEXTE = Object.freeze({
  titel: "Teilvorschlag – nicht vollständig",
  naechster: "Nächsten Abschnitt planen",
  naechsterHinweis: "Dieser Abschnitt ist übernommen. Der Plan ist noch nicht vollständig: Der nächste Abschnitt rechnet auf dem übernommenen Stand weiter und wird wieder einzeln geprüft und bestätigt.",
  rueckgaengig: "Jeder Abschnitt ist eine eigene Übernahme und lässt sich einzeln zurücknehmen – die neueste zuerst.",
});
const zahlText = (n) => Number(n).toLocaleString("de-DE");
/**
 * Abschnittsangaben der Vorschlagsantwort (`teilvorschlag`, `fortsetzungMoeglich`, `abschnitt`) als Anzeige — nur Zahlen des Servers.
 * Ohne `teilvorschlag === true`: null (vollständiger Vorschlag). Rein; wirft nie.
 * @param {any} d `daten` der Antwort
 * @returns {null | { teilvorschlag: true, fortsetzungMoeglich: boolean, einheitenGeplant: number, einheitenGesamt: number, einheitenOffen: number, einteilungen: number, text: string }}
 */
export function abschnittAnzeige(d) {
  if (!istObjekt(d) || d.teilvorschlag !== true) return null;
  const a = istObjekt(d.abschnitt) ? d.abschnitt : {};
  const ganz = (x) => (Number.isInteger(x) && x >= 0 ? x : 0);
  const einheitenGesamt = ganz(a.einheitenGesamt), einheitenGeplant = Math.min(ganz(a.einheitenGeplant), einheitenGesamt);
  const einheitenOffen = Math.max(0, einheitenGesamt - einheitenGeplant);
  const einteilungen = Array.isArray(d.eintraege) ? d.eintraege.length : ganz(a.einteilungen);
  const fortsetzungMoeglich = d.fortsetzungMoeglich === true;
  const teil1 = `Dieser Abschnitt enthält ${zahlText(einteilungen)} ${einteilungen === 1 ? "Einteilung" : "Einteilungen"} (höchstens 2.000 je Übernahme).`;
  const teil2 = einheitenGesamt > 1
    ? ` Vollständig geplant in diesem Abschnitt: ${zahlText(einheitenGeplant)} von ${zahlText(einheitenGesamt)} Einheiten; noch nicht geplant: ${zahlText(einheitenOffen)} ${einheitenOffen === 1 ? "Einheit" : "Einheiten"}.`
    : " Weitere offene Stellen dieses Monats sind in diesem Abschnitt noch nicht geplant.";
  const teil3 = fortsetzungMoeglich ? ` Nach der Übernahme plant „${ABSCHNITT_TEXTE.naechster}“ den Rest.` : "";
  return { teilvorschlag: true, fortsetzungMoeglich, einheitenGeplant, einheitenGesamt, einheitenOffen, einteilungen, text: `${teil1}${teil2}${teil3}` };
}

/**
 * Die Einträge eines Vorschlags für die Anzeige: Namen NUR hier, aus dem eigenen Bestand (die Antwort des Servers trägt nur Kennungen).
 * Sortiert nach Tag, dann Name. Rein; wirft nie; unbrauchbare Einträge fehlen.
 * @param {any} m Betrieb @param {any} eintraege `eintraege` der Antwort
 * Springerdienst mit Tageszuordnung (`einheitId`): zusätzlich `einheitName` — die Einheit, deren Lücke der Dienst füllt.
 * @returns {{ index: number, personName: string, datum: string, dienstName: string, einheitName?: string }[]}
 */
export function vorschlagZeilen(m, eintraege) {
  const TAG = /^\d{4}-\d{2}-\d{2}$/;
  return (Array.isArray(eintraege) ? eintraege : [])
    .filter((e) => istObjekt(e) && Number.isInteger(e.index) && e.index >= 0 && typeof e.datum === "string" && TAG.test(e.datum))
    .map((e) => { const einheitName = NAME_EINHEIT(m, e.einheitId);
      return { index: e.index, personName: NAME_PERSON(m, e.personId), datum: e.datum, dienstName: NAME_DIENST(m, e.dienstId), ...(einheitName ? { einheitName } : {}) }; })
    .sort((a, b) => a.datum.localeCompare(b.datum) || a.personName.localeCompare(b.personName, "de") || a.index - b.index);
}

/**
 * Die abgelehnten Einteilungen einer Prüfung: der Server nennt den Index in der gesendeten Auswahl; `gesendet` ist die Liste der
 * Vorschlags-Indizes in genau dieser Reihenfolge. Ergebnis: Vorschlags-Index und Text (nie die Rohkennung des Grundes).
 * @param {any} abgelehnt @param {number[]} gesendet @returns {{ index: number, text: string }[]}
 */
export function ablehnungen(abgelehnt, gesendet) {
  return (Array.isArray(abgelehnt) ? abgelehnt : []).filter((a) => istObjekt(a) && Number.isInteger(a.index) && a.index >= 0 && a.index < gesendet.length)
    .map((a) => ({ index: gesendet[a.index], text: typeof a.grund === "string" && Object.hasOwn(VORSCHLAG_ABLEHNUNG, a.grund) ? VORSCHLAG_ABLEHNUNG[a.grund] : ABLEHNUNG_UNBEKANNT }));
}

/**
 * Unterbesetzung nach einer Rücknahme (`unterbesetzt` des Servers). `null` oder Unlesbares heißt „nicht bewertbar“ — nie „keine Lücke“;
 * nur eine gültige leere Liste heißt „keine“. `quoteFehlt` (wahlweise, nur mit wirkender Fachkraftquote): fehlende Fachkräfte zur Quote; ein
 * unlesbarer Wert macht die ganze Angabe „nicht bewertbar“.
 * @param {any} u @param {any} m Betrieb (Dienstnamen)
 * @returns {{ zustand: "nicht_bewertbar" | "keine" | "luecken", zeilen: { datum: string, dienstName: string, fehlt: number, qualFehlt: boolean, quoteFehlt?: number }[] }}
 */
export function unterbesetztAnzeige(u, m) {
  const TAG = /^\d{4}-\d{2}-\d{2}$/;
  if (!Array.isArray(u)) return { zustand: "nicht_bewertbar", zeilen: [] };
  const zeilen = [];
  for (const x of u) {
    if (!istObjekt(x) || typeof x.datum !== "string" || !TAG.test(x.datum) || !Number.isInteger(x.fehlt) || x.fehlt < 0 || typeof x.qualFehlt !== "boolean")
      return { zustand: "nicht_bewertbar", zeilen: [] };
    if (x.quoteFehlt !== undefined && !(Number.isInteger(x.quoteFehlt) && x.quoteFehlt > 0)) return { zustand: "nicht_bewertbar", zeilen: [] };
    zeilen.push({ datum: x.datum, dienstName: NAME_DIENST(m, x.dienstId), fehlt: x.fehlt, qualFehlt: x.qualFehlt, ...(x.quoteFehlt ? { quoteFehlt: x.quoteFehlt } : {}) });
  }
  return zeilen.length ? { zustand: "luecken", zeilen } : { zustand: "keine", zeilen: [] };
}

/**
 * Darf der Knopf „Vorschlag erstellen“ wirken? Sonst der Grund als Text (null = ja). Dieselbe Entscheidung wie im Zustand des Planers
 * (planerZustand: globale Freigabe, wirksamer Modus); entschieden wird am Server. Die Rücknahme hängt nicht daran (C-4).
 * @param {{ freigegeben: boolean, wirksam: string }} z Ergebnis von planerZustand
 * @returns {string | null}
 */
export function vorschlagErstellenGrund(z) {
  if (!z || z.freigegeben !== true) return "Der Planer ist nicht freigegeben. Ein Vorschlag lässt sich erst erstellen, wenn der Betreiber den Planer freigegeben hat.";
  if (z.wirksam === "aus") return "Der Planer ist in diesem Betrieb derzeit aus (siehe „Voraussetzungen im Betrieb“ in den Einstellungen).";
  return null;
}

/**
 * Meldung zu einer bestätigten Übernahme oder Rücknahme, deren Antwort erst eintraf, nachdem der Monat gewechselt wurde: das Ergebnis darf
 * nicht dem jetzt angezeigten Monat zugeschrieben werden, soll aber auch nicht still verschwinden (geschrieben sein kann es trotzdem).
 * Erfolg heißt nur eine ausdrückliche Erfolgsantwort (`r.ok`); sonst gilt der Text der Kennung, den die Aktion schon liefert.
 * `imMonat`: nach einem Hin- und Zurückwechseln ist wieder derselbe Monat angezeigt (kein „bitte wechseln“).
 * @param {"uebernahme" | "rueckgaengig" | "ablehnung"} art @param {string} ym Monat, für den bestätigt wurde @param {any} r Ergebnis der Aktion @param {boolean} [imMonat]
 * @returns {{ ok: boolean, text: string }}
 */
export function andererMonatHinweis(art, ym, r, imMonat = false) {
  const was = art === "rueckgaengig" ? "Rücknahme" : "Übernahme";
  const gueltig = typeof ym === "string" && /^\d{4}-\d{2}$/.test(ym);
  const monat = gueltig ? `${ym.slice(5, 7)}/${ym.slice(0, 4)}` : "den vorigen Monat";   // „für den vorigen Monat“ (Akkusativ)
  const monatZu = gueltig ? monat : "dem vorigen Monat";                                  // „zu dem vorigen Monat“ (Dativ)
  /* „Alle ablehnen“ (Verbessern): ändert den Plan nie, wird aber protokolliert — auch nach dem Wechsel ehrlich melden (Monatswechsel-Ablauf L-4). */
  if (art === "ablehnung") {
    if (r && r.ok === true) return { ok: true, text: `Die Änderungsliste für ${monat} wurde abgelehnt und protokolliert, während der Monat gewechselt wurde. Der Plan bleibt unverändert.` };
    return { ok: false, text: `Zur Ablehnung für ${monat}: ${r && typeof r.text === "string" && r.text ? r.text : "Die Antwort war nicht eindeutig. Der Plan bleibt unverändert."}` };
  }
  if (r && r.ok === true) {
    const ohneMitteilung = art === "rueckgaengig" || (r.daten && r.daten.mitteilungen && r.daten.mitteilungen.versandt === false);
    return { ok: true, text: `Die ${was} für ${monat} wurde ausgeführt, während der Monat gewechselt wurde. ${imMonat ? "Die Liste der Rücknahmen ist aktualisiert." : `Bitte wieder zu ${monatZu} wechseln, um das Ergebnis zu sehen.`}${ohneMitteilung ? " Beschäftigte wurden nicht benachrichtigt." : ""}` };
  }
  return { ok: false, text: `Zur ${was} für ${monat}: ${r && typeof r.text === "string" && r.text ? r.text : "Die Antwort war nicht eindeutig. Bitte den Plan neu laden und prüfen."}` };
}

/* ------------------------------------------------------------------ Verbessern (WP-I9 PR-C): Anzeige der Änderungsliste und der Rücknahme-Warnung */

/** Grund einer vorgeschlagenen Änderung (Werteliste VERBESSERN_GRUENDE des Servers) als Text; nie die Rohkennung. Gesehen nur von Leitung und Planung. */
export const VERBESSERN_GRUND = Object.freeze({
  abwesend: "Die Person ist an diesem Tag abwesend.",
  sperre: "Für die Person gilt an diesem Tag eine Sperre.",
  schutz: "Eine Schutzregel für die Person wird verletzt.",
  nachweis: "Ein erforderlicher Nachweis fehlt.",
  einschraenkung: "Eine Einschränkung der Person wird verletzt.",
  ruhezeit: "Die Ruhezeit wird unterschritten.",
  sonntagsfrei: "Die Regel zu freien Sonntagen wird verletzt.",
  ersatzruhe: "Der Ersatzruhetag fehlt.",
  nachtfolge: "Es folgen zu viele Nachtdienste aufeinander.",
  folge: "Es folgen zu viele Dienste aufeinander.",
  qualifikation: "Dem Dienst fehlt die nötige Qualifikation.",
  fachkraft: "Dem Dienst fehlt eine Fachkraft.",
  aufgabe: "Dem Dienst fehlt eine vorbehaltene Aufgabe.",
});
const VERBESSERN_GRUND_UNBEKANNT = "Grund nicht bewertbar.";
/** Rangstufen der Wirkung (Reihenfolge des Servers: VERBESSERN_RANGFOLGE); je Stufe zählt ein kleinerer Wert besser. */
export const VERBESSERN_STUFEN = Object.freeze([["gesetz", "Gesetzliche Vorgaben"], ["qualifikation", "Qualifikation"], ["besetzung", "Besetzung"],
  ["muss", "Verbindliche Regeln"], ["soll", "Sollregeln"], ["verteilung", "Verteilung"]]);
/** Was der Server nicht bewertet (`nichtBewertet`): immer Ausgleichszeitraum und Wünsche; Soll und Verteilung, wenn unvollständig. */
export const VERBESSERN_NICHT_BEWERTET_TEXT = Object.freeze({
  ausgleichszeitraum: "Der Ausgleichszeitraum nach dem Arbeitszeitgesetz (Durchschnitt über mehrere Monate)",
  wunsch: "Wünsche der Beschäftigten",
  soll: "Sollregeln (nicht vollständig)",
  verteilung: "Verteilungsvorgaben (nicht vollständig)",
});
/** Die Liste des Nicht-Bewerteten als Texte (unbekannte Einträge: allgemein, nie die Rohkennung). */
export const verbessernNichtBewertetTexte = (liste) => (Array.isArray(liste) ? liste : []).map((k) => (typeof k === "string" && Object.hasOwn(VERBESSERN_NICHT_BEWERTET_TEXT, k)
  ? VERBESSERN_NICHT_BEWERTET_TEXT[k] : "Weitere Regeln (nicht bewertet)"));

/**
 * Die Änderungen der Liste für die Anzeige: Namen NUR hier, aus dem eigenen Bestand (die Antwort trägt nur Kennungen). Je Änderung die
 * Wirkung je Stufe (vorher → nachher; `null` = nicht bewertet). Sortiert nach Tag, dann Name, dann Index. Rein; wirft nie; unbrauchbare Einträge fehlen.
 * @param {any} m Betrieb @param {any} aenderungen `aenderungen` der Antwort
 * @returns {{ index: number, datum: string, dienstName: string, vonName: string, nachName: string, grundText: string,
 *   wirkung: { stufe: string, name: string, vorher: number | null, nachher: number | null }[] }[]}
 */
export function verbessernZeilen(m, aenderungen) {
  const TAG = /^\d{4}-\d{2}-\d{2}$/;
  const zahl = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return (Array.isArray(aenderungen) ? aenderungen : [])
    .filter((e) => istObjekt(e) && Number.isInteger(e.index) && e.index >= 0 && typeof e.datum === "string" && TAG.test(e.datum))
    .map((e) => {
      const w = istObjekt(e.wirkung) ? e.wirkung : {};
      const vor = istObjekt(w.vorher) ? w.vorher : {}, nach = istObjekt(w.nachher) ? w.nachher : {};
      return { index: e.index, datum: e.datum, dienstName: NAME_DIENST(m, e.dienstId), vonName: NAME_PERSON(m, e.vonPersonId), nachName: NAME_PERSON(m, e.nachPersonId),
        grundText: typeof e.grund === "string" && Object.hasOwn(VERBESSERN_GRUND, e.grund) ? VERBESSERN_GRUND[e.grund] : VERBESSERN_GRUND_UNBEKANNT,
        ...(e.typ === "tauschen" ? { typ: e.typ, gegenDienstName: NAME_DIENST(m, e.gegenDienstId) } : {}),
        ...(e.typ === "verschieben" && typeof e.zielDatum === "string" && TAG.test(e.zielDatum) ? { typ: e.typ, zielDatum: e.zielDatum } : {}),
        wirkung: VERBESSERN_STUFEN.map(([stufe, name]) => ({ stufe, name, vorher: zahl(vor[stufe]), nachher: zahl(nach[stufe]) })) };
    })
    .sort((a, b) => a.datum.localeCompare(b.datum) || a.vonName.localeCompare(b.vonName, "de") || a.index - b.index);
}

/**
 * Was eine Zeile der Liste tut: `satz` (Anzeige, nach Tag und Dienst) und `wer` (Kurzform für die Schaltfläche). Ohne `typ`: Ersetzen.
 * @param {{ typ?: string, vonName: string, nachName: string, dienstName: string, gegenDienstName?: string, zielDatum?: string }} z
 * @param {(d: string) => string} tag Tagesformat der Oberfläche
 */
export function verbessernZeilenText(z, tag) {
  if (z.typ === "tauschen") return { satz: `${z.vonName} und ${z.nachName} tauschen: ${z.vonName} übernimmt ${z.gegenDienstName}, ${z.nachName} übernimmt ${z.dienstName}.`,
    wer: `Tausch ${z.vonName} mit ${z.nachName}` };
  if (z.typ === "verschieben") return { satz: `Der Dienst von ${z.vonName} wird auf ${tag(z.zielDatum || "")} verschoben.`,
    wer: `${z.vonName} verschieben auf ${tag(z.zielDatum || "")}` };
  return { satz: `${z.vonName} wird durch ${z.nachName} ersetzt.`, wer: `${z.vonName} durch ${z.nachName}` };
}

/** Eine Stufe der Wirkung als Text: „2 → 1“ oder „nicht bewertet“ (nie eine Zahl, wo der Server keine nennt). */
export const verbessernWirkungText = (s) => (s && s.vorher !== null && s.nachher !== null ? `${s.vorher} → ${s.nachher}` : "nicht bewertet");

/** Die Stufen der Warnung nach einer Rücknahme (`warnung.befunde` des Servers): Anzahl NEU entstehender Befunde je Stufe. */
const WARNUNG_STUFEN = Object.freeze([["gesetz", "Gesetzliche Vorgaben"], ["qualifikation", "Qualifikation"], ["muss", "Verbindliche Regeln"],
  ["sonstige", "Sonstige Hinweise (zum Beispiel Besetzung)"], ["nichtBewertbar", "Nicht bewertbar"]]);

/**
 * Die Warnung des Servers zu einer Rücknahme als Anzeige. Nie „unbedenklich“: `befunde: null` heißt nicht bewertbar; die Zahlen nennen nur, was NEU
 * entsteht, und Ausgleichszeitraum und Wünsche sind nie bewertet.
 * @param {any} w `warnung` der Antwort @param {any} m Betrieb (Dienstnamen)
 * @returns {{ befunde: null | { zeilen: { name: string, anzahl: number }[], gesamt: number }, unterbesetzt: ReturnType<typeof unterbesetztAnzeige>, nichtBewertet: string[] }}
 */
export function verbessernWarnungAnzeige(w, m) {
  const x = istObjekt(w) ? w : {};
  const b = istObjekt(x.befunde) ? x.befunde : null;
  const gueltig = b && WARNUNG_STUFEN.every(([k]) => Number.isInteger(b[k]) && b[k] >= 0);
  const zeilen = gueltig ? WARNUNG_STUFEN.map(([k, name]) => ({ name, anzahl: b[k] })) : [];
  return { befunde: gueltig ? { zeilen, gesamt: zeilen.reduce((s, z) => s + z.anzahl, 0) } : null, unterbesetzt: unterbesetztAnzeige(x.unterbesetzt, m),
    /* Ausgleichszeitraum und Wunsch sind immer unbewertet, auch wenn der Server die Liste kürzt. */
    nichtBewertet: verbessernNichtBewertetTexte(["ausgleichszeitraum", "wunsch"]) };
}
