/* ==========================================================================
   ERFÜLLUNGSBERICHT IM PLANVORSCHLAG (WP-I8, Oberfläche für Leitung und Planung) — reine Teile, keine Uhr, kein Netz.

   Die Antwort von POST /api/planer-vorschlag trägt `bericht` (Kennungen und Zahlen, server/lib/engine/erfuellungsbericht.mjs) oder `bericht: null`
   mit `berichtGrund`. Diese Datei macht daraus Anzeigetexte (src/ansichten/planer-vorschlag.jsx): je Kategorie in der Rangfolge ein Status mit
   klarem Text, die offenen Stellen mit Wo (Tag, Dienst), Warum (Ursache) und Wegen. Grundsätze:
   - Keine Rohkennung und kein Servertext in der Oberfläche: jede Kennung kommt aus einer Tabelle hier; eine unbekannte Kennung gibt einen
     neutralen Platzhalter, nie den Rohtext.
   - „Nicht bewertbar“ ist nie „erfüllt“. Bei Gesetz, Muss und Soll heißt „erfüllt“ nur: keine Befunde in den eigenen, vorgeschlagenen
     Einteilungen, Bestand nicht geprüft — das steht immer dabei (Pflichttext), nie ein „erfüllt“ allein.
   - Keine Gesamtnote, keine Prozente, keine Werte je Person. Namen nur hier aus dem eigenen Bestand (Dienst, Qualifikation, Vorgabe), nie von Personen.
   - Was sich nicht lesen oder prüfen lässt, ist „nicht bewertbar“ bzw. „nicht verfügbar“, nie ein stilles „in Ordnung“.
   ========================================================================== */
import { BERICHT_RANGFOLGE, AUSSAGE_VORSCHLAG, VERTEILUNG_MINDESTGRUPPE, BERICHT_URSACHEN, BERICHT_GRUENDE } from "../../server/lib/engine/erfuellungsbericht.mjs";
import { BEFUND_KATALOG } from "../../server/lib/bestaetigungen.mjs";
import { vorgabeRegelId } from "../../server/lib/vorgaben.mjs";
import { fKurz, DOW } from "./datum.js";
import { dow } from "../regelwerk.js";
import { grundVorgabeText, vorschlagZeilen } from "./planer-oberflaeche.js";
import { tageswunschZeile } from "./tageswunsch-text.js";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const zahl = (x) => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : null);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const NEUTRAL = "nicht bezeichnet";

export const BERICHT_TEXTE = Object.freeze({
  titel: "Erfüllungsbericht",
  hinweis: "Zählwerte zu diesem Vorschlag, keine Gesamtnote und keine Bewertung einzelner Personen. Die Liste folgt der Rangfolge: Gesetz geht vor Qualifikation, Besetzung, Muss-Vorgaben, Soll-Vorgaben, Verteilung und Wünschen.",
  massgeblich: "Maßgeblich",
  erstesProblem: "Erstes Problem",
  keinProblem: "Erstes Problem: keines gefunden. Das heißt nicht, dass alles erfüllt ist: nicht bewertbare Kategorien sind nicht geprüft.",
  kategorienTitel: "Ergebnis je Kategorie",
  konflikteTitel: "Offene Stellen: Wo, Warum, Wege",
  keineKonflikte: "Es gibt keine offene Stelle.",
  springerTitel: "Springer in den Einheiten",
  springerHinweis: "Diese Springerdienste ordnet der Vorschlag am Tag einer Einheit zu. Die Zuordnung gilt erst, wenn Sie die Einteilung übernehmen; veröffentlichte Pläne ändert der Vorschlag nicht.",
  springerGrund: "dort fehlte sonst eine Besetzung oder eine Fachkraft zur Quote",
  wo: "Wo",
  warum: "Warum",
  wege: "Wege",
  wegeHinweis: "Wege sind Zählungen, keine Empfehlung: Sie zeigen, welche Regeln bei wie vielen Personen im Weg stehen. Bindende Regeln sind gekennzeichnet; sie lassen sich nicht aufheben.",
  bindend: "bindend",
  keineWege: "Für diese Ursache werden keine Wege berechnet.",
  wegeLeer: "Es wurde kein Weg gefunden.",
  wegeUnvollstaendig: "Die Wege ließen sich nicht vollständig berechnen; es wird keiner behauptet.",
  nichtVerfuegbar: "Erfüllungsbericht nicht verfügbar",
  vorschlagBleibt: "Der Vorschlag selbst bleibt davon unberührt.",
  kleineGruppe: `Gruppe kleiner als ${VERTEILUNG_MINDESTGRUPPE} Personen: Zahlen werden nicht genannt.`,
  zahlenNichtLesbar: "Zahlen nicht lesbar.",
  grundUnbekannt: "Grund nicht bewertbar",
  vorgabenMonatTitel: "Erfüllung je Vorgabe und Monat",
  vorgabenNichtImPlanHinweis: "Im Plan nicht berücksichtigt.",
  variantenTitel: "Variantenvergleich",
  variantenHinweis: "Vergleich nur anhand von Zählwerten in der Rangfolge – keine Gesamtnote, keine Prozente, keine Werte je Person.",
  variantenEineVariante: "Für einen Variantenvergleich wird mindestens eine weitere berechnete Variante benötigt.",
});

/** Ab dieser Anzahl werden weitere offene Stellen im Erfüllungsbericht einklappbar dargestellt (WP-I8 / W-OP-30). */
export const KONFLIKTE_SICHTBAR_MAX = 5;

/** Feste Anzeigenamen für bekannte Planungsvarianten (keine Rohkennungen, keine Servertexte). */
export const VARIANTEN_NAME = Object.freeze({
  ausgewogen: "Ausgewogen",
  wunschnah: "Wunschnah",
  stabil: "Möglichst stabil",
});

/** Beschriftung des Aufklappbereichs für weitere offene Stellen. */
export const weitereKonflikteTitel = (n) => `Weitere ${n} offene ${n === 1 ? "Stelle" : "Stellen"} anzeigen`;

/**
 * Teilt eine Konfliktliste in sofort sichtbare und aufklappbare Einträge (Standard: ab mehr als 5 Einträgen).
 * @param {any} konflikte @param {number} [max]
 * @returns {{ sichtbar: any[], weitere: any[], eingeklappt: boolean, gesamt: number }}
 */
export function konflikteAufteilen(konflikte, max = KONFLIKTE_SICHTBAR_MAX) {
  const liste = Array.isArray(konflikte) ? konflikte : [];
  const limit = Number.isInteger(max) && max > 0 ? max : KONFLIKTE_SICHTBAR_MAX;
  if (liste.length <= limit) return { sichtbar: liste, weitere: [], eingeklappt: false, gesamt: liste.length };
  return { sichtbar: liste.slice(0, limit), weitere: liste.slice(limit), eingeklappt: true, gesamt: liste.length };
}

/** Rangfolge der Kategorien mit Anzeigename (Reihenfolge = BERICHT_RANGFOLGE des Rechenkerns). */
export const BERICHT_KATEGORIE_NAME = Object.freeze({
  gesetz: "Gesetz und Schutzvorschriften", qualifikation: "Qualifikation", besetzung: "Besetzung", muss: "Muss-Vorgaben", soll: "Soll-Vorgaben",
  verteilung: "Verteilung (nachgelagert)", wunsch: "Wünsche",
});
/** Status der Anzeige. „erfuellt_im_vorschlag“ gibt es nur für Gesetz, Muss und Soll (nur die eigenen Einteilungen sind geprüft). */
export const BERICHT_STATUS_TEXT = Object.freeze({
  erfuellt: "Erfüllt", erfuellt_im_vorschlag: "Im Vorschlag ohne Befund", verletzt: "Verletzt", offen: "Offen", "nicht-bewertbar": "Nicht bewertbar",
});
/** Kategorien, deren „erfüllt“ nur die eigenen Einteilungen des Vorschlags betrifft. */
const NUR_VORSCHLAG = Object.freeze(["gesetz", "muss", "soll"]);
const NUR_VORSCHLAG_WORT = Object.freeze({ gesetz: "Gesetzesbefunde", muss: "Befunde zu Muss-Vorgaben", soll: "Befunde zu Soll-Vorgaben" });

/** Grund einer nicht bewertbaren Kategorie. */
export const BERICHT_GRUND_TEXT = Object.freeze({
  keine_einteilung_im_vorschlag: "Der Vorschlag enthält keine Einteilung, die sich prüfen ließ.",
  keine_vorgabe: "Es ist keine Vorgabe dieser Art aktiv.",
  keine_anforderung: "Für diesen Monat gibt es keine Anforderung dieser Art.",
  bedarf_nicht_festgelegt: "Bei mindestens einem Dienst ist der Bedarf nicht festgelegt.",
  vorgaben_nicht_vollstaendig_geprueft: "Die Vorgaben ließen sich nicht vollständig prüfen.",
  nicht_bewertet: "Wünsche bewertet der Planer noch nicht.",
  wunsch_nicht_vollstaendig: "Die Wünsche ließen sich nicht vollständig bewerten.",
});
/** Grund einer einzelnen nicht bewertbaren Wunschvorgabe (Kennungen aus wunsch.mjs). */
export const WUNSCH_GRUND_TEXT = Object.freeze({
  aufwand: "Der Rechenaufwand für diesen Monat war zu groß; die Wunschvorgabe wurde nicht bewertet.",
  zu_viele_vorgaben: "Es gibt mehr aktive Vorgaben, als zugleich bewertet werden; diese Wunschvorgabe wurde nicht bewertet.",
  wunsch_regelart: "Diese Regelart mit der Stärke Wunsch wird im Plan nicht bewertet.",
  nicht_auswertbar: "Die Parameter der Wunschvorgabe sind nicht auswertbar.",
  kein_bewertbarer_wunschtag: "Im Zeitraum liegt kein bewertbarer Wunschtag.",
});
/** Ursache einer offenen Stelle (Wertliste BERICHT_URSACHEN des Rechenkerns). */
export const BERICHT_URSACHE_TEXT = Object.freeze({
  besetzt: "Bei der Nachrechnung ist die Stelle besetzt.",
  direktMoeglich: "Es gibt Personen ohne Regelhindernis; die Besetzung ist eine Frage der Planung, nicht einer Regel.",
  hindernisse: "Alle verfügbaren Personen scheitern an Regeln.",
  keinPersonal: "Es gibt keine Person, die für diesen Dienst in Frage kommt.",
  unvollstaendig: "Die Ursache ließ sich nicht vollständig bestimmen.",
  qualifikationFehlt: "Die nötige Qualifikation ist nicht ausreichend vorhanden.",
});
/** Grund, den der Planer für eine offene Stelle nennt (Wertliste BERICHT_GRUENDE des Rechenkerns). */
export const BERICHT_STELLE_GRUND_TEXT = Object.freeze({
  aufwand: "Der Rechenaufwand eines Laufs reichte nicht aus, diese Stelle zu besetzen. Nach der Übernahme setzt ein weiterer Vorschlag auf dem übernommenen Stand auf.",
  vorgabe: "Eine Vorgabe des Betriebs verhindert die Einteilung.",
  verdraengung: "Eine andere Einteilung hat Vorrang.",
  folgeVorwaerts: "Die Einteilung würde an einem Folgetag eine Regel verletzen.",
  nachtfolge: "Die Einteilung würde die Grenze für Nachtdienste in Folge verletzen.",
  ersatzruhe: "Die Einteilung würde den Anspruch auf Ersatzruhe verletzen.",
  sonntagsfrei: "Die Einteilung würde die Regel zu freien Sonntagen verletzen.",
  hoechstzahl: "Alle zulässigen Personen haben ihr Monatssoll und die Höchstzahl zusätzlicher Dienste erreicht.",
  einheit: "In der Einheit, der die Besetzung fehlt, steht keine zulässige Person mehr zur Verfügung, auch nicht aus dem Springerpool. Personen anderer Einheiten teilt der Vorschlag dort nicht ein.",
  fachkraftquote: "Die Fachkraftquote ist nicht erreichbar: Es steht keine weitere Fachkraft zur Verfügung, die ohne Regelverstoß eingeteilt werden darf.",
  unbekannt: "Der Grund ließ sich nicht bestimmen.",
});
/** Kein Bericht: Grund (feste Kennungen des Servers, server/lib/planer-aktion.mjs BERICHT_FEHLER; „anderer_monat“ entscheidet die Oberfläche). */
export const BERICHT_NICHT_VERFUEGBAR = Object.freeze({
  aufwand: "Der Rechenaufwand für diesen Monat ist zu groß.",
  ergebnis_passt_nicht: "Das Ergebnis passt nicht zum aktuellen Plan.",
  fehler: "Bei der Berechnung ist ein Fehler aufgetreten.",
  bericht_ungueltig: "Der Bericht war nicht lesbar.",
  anderer_monat: "Der Bericht gehört zu einem anderen Monat.",
});

const hat = (t, k) => typeof k === "string" && Object.hasOwn(t, k);
/** „Do 03.12.“ */
const tagText = (d) => `${DOW[dow(d)]} ${fKurz(d)}`;
const personen = (n) => `${n} ${n === 1 ? "Person" : "Personen"}`;
const NAME = (liste, id, fallback) => {
  const x = (Array.isArray(liste) ? liste : []).find((e) => istObjekt(e) && String(e.id) === String(id));
  return x && typeof x.name === "string" && x.name.trim() ? x.name.trim() : fallback;
};
/** Anzeigetext einer Regelkennung: Regel einer Vorgabe des Betriebs (VORGABE-<ID>) mit dem Namen der Vorgabe, sonst aus dem Befundkatalog; unbekannt: neutral.
    Bindende (sperrende) Regeln sind gekennzeichnet. */
function regelText(k, m) {
  if (typeof k === "string" && k.startsWith("VORGABE-")) {
    const v = (m && Array.isArray(m.vorgaben) ? m.vorgaben : []).find((x) => istObjekt(x) && vorgabeRegelId(x) === k);
    return v && typeof v.name === "string" && v.name.trim() ? `„Vorgabe: ${v.name.trim()}“` : `„Vorgabe ${NEUTRAL}“`;
  }
  if (!hat(BEFUND_KATALOG, k)) return `„Regel ${NEUTRAL}“`;
  const e = /** @type {any} */ (BEFUND_KATALOG)[k];
  return `„${e.text}“${e.sperrt ? ` (${BERICHT_TEXTE.bindend})` : ""}`;
}
const regelnText = (regeln, m) => (Array.isArray(regeln) && regeln.length ? `${regeln.length === 1 ? "die Regel" : "die Regeln"} ${regeln.map((k) => regelText(k, m)).join(" und ")}` : `eine Regel ${NEUTRAL}`);

/** Kein Bericht: ehrlicher Hinweis mit Grund (nie der Rohtext oder die Rohkennung des Servers). */
export function berichtNichtVerfuegbar(grund) {
  const g = hat(BERICHT_NICHT_VERFUEGBAR, grund) ? BERICHT_NICHT_VERFUEGBAR[grund] : "Grund nicht bekannt";
  return { verfuegbar: false, text: `${BERICHT_TEXTE.nichtVerfuegbar} (${g}). ${BERICHT_TEXTE.vorschlagBleibt}` };
}

/** Pflichttext zu „erfüllt“ bei Gesetz, Muss und Soll: nur die eigenen Einteilungen sind geprüft. */
export function pflichtText(kategorie, n) {
  const einteilungen = n === 1 ? "der 1 vorgeschlagenen Einteilung" : `den ${n} vorgeschlagenen Einteilungen`;
  return `Keine ${NUR_VORSCHLAG_WORT[kategorie]} in ${einteilungen} – Bestand nicht geprüft`;
}

/* Tageswünsche der Beschäftigten im Bericht: Text in src/lib/tageswunsch-text.js (auch für „Plan verbessern“ und den Planungsassistenten). */
export { tageswunschZeile };

/** Eine Kategorie: Anzeigestatus (nie „erfüllt“ ohne lesbare Zahlen; Gesetz, Muss, Soll nie „erfüllt“ allein), Zählzeilen, Hinweis. */
function kategorieAnzeige(k, m) {
  const name = k.kategorie;
  let status = hat(BERICHT_STATUS_TEXT, k.status) && k.status !== "erfuellt_im_vorschlag" ? k.status : "nicht-bewertbar";
  const zeilen = [];
  let hinweis = null, lesbar = true;
  if (NUR_VORSCHLAG.includes(name)) {
    const n = zahl(k.geprueft), v = zahl(k.verletzt);
    lesbar = n !== null && v !== null;
    if (lesbar && status === "erfuellt") { status = "erfuellt_im_vorschlag"; hinweis = pflichtText(name, n); }
    if (lesbar && status === "verletzt") zeilen.push(`${v} ${v === 1 ? "Befund" : "Befunde"} in ${n === 1 ? "der 1 vorgeschlagenen Einteilung" : `den ${n} vorgeschlagenen Einteilungen`}; Bestand nicht geprüft.`);
    const g = zahl(k.vorgaben);
    if (name !== "gesetz" && g !== null) zeilen.push(`Aktive Vorgaben dieser Art: ${g}.`);
  } else if (name === "qualifikation") {
    const s = zahl(k.stellen), o = zahl(k.offen);
    lesbar = s !== null && o !== null;
    if (lesbar) zeilen.push(`${s} ${s === 1 ? "Stelle" : "Stellen"} mit Qualifikationsbedarf, davon ${o} ohne die nötige Qualifikation.`);
  } else if (name === "besetzung") {
    const s = zahl(k.stellen), vo = zahl(k.voll), o = zahl(k.offen), f = zahl(k.fehlt), b = zahl(k.bedarfOffen);
    lesbar = [s, vo, o, f, b].every((x) => x !== null);
    if (lesbar) {
      zeilen.push(`${vo} von ${s} Stellen voll besetzt.`);
      if (o > 0) zeilen.push(`${o} ${o === 1 ? "Stelle" : "Stellen"} offen; insgesamt ${f === 1 ? "fehlt 1 Person" : `fehlen ${f} Personen`}.`);
      if (b > 0) zeilen.push(`Bei ${b} ${b === 1 ? "Dienst" : "Diensten"} ist der Bedarf nicht festgelegt.`);
    }
  } else if (name === "verteilung") {
    const liste = Array.isArray(k.vorgaben) ? k.vorgaben.filter(istObjekt) : [];
    const e = zahl(k.erfuellt), v = zahl(k.verletzt), nb = zahl(k.nichtBewertbar);
    lesbar = e !== null && v !== null && nb !== null;
    if (lesbar) zeilen.push(`${e} erfüllt, ${v} verletzt, ${nb} nicht bewertbar.`);
    for (const x of liste) {
      const sx = hat(BERICHT_STATUS_TEXT, x.status) && x.status !== "erfuellt_im_vorschlag" ? x.status : "nicht-bewertbar";
      const vname = NAME(m && m.vorgaben, x.vorgabeId, "Verteilungsvorgabe");
      let z = `${vname}: ${BERICHT_STATUS_TEXT[sx]}`;
      if (x.kleineGruppe === true) z += `. ${BERICHT_TEXTE.kleineGruppe}`;
      else {
        const sp = zahl(x.spannweite), mx = zahl(x.maxAbweichung);
        if (sp !== null) z += `. Spannweite ${sp}${mx !== null ? `, erlaubt höchstens ${mx}` : ""}`;
        if (sx === "nicht-bewertbar") z += `. ${grundVorgabeText(x.grund)}`;
      }
      zeilen.push(`${z}${/[.!?]$/.test(z) ? "" : "."}`);
    }
  } else if (name === "wunsch") {
    const g = zahl(k.vorgaben);
    if (g !== null) zeilen.push(`Aktive Wunsch-Vorgaben: ${g}.`);
    for (const x of Array.isArray(k.vorgaben) ? k.vorgaben.filter(istObjekt) : []) {
      const sx = hat(BERICHT_STATUS_TEXT, x.status) && x.status !== "erfuellt_im_vorschlag" ? x.status : "nicht-bewertbar";
      let z = `${NAME(m && m.vorgaben, x.vorgabeId, "Wunschvorgabe")}: ${BERICHT_STATUS_TEXT[sx]}.`;
      const e = zahl(x.erfuellt), ne = zahl(x.nichtErfuellt), u = zahl(x.unbekannt);
      if (x.kleineGruppe === true) z += " Kleine Gruppe: Zahlen werden nicht genannt.";
      else if (e !== null && ne !== null) z += ` ${e} Wunschtage erfüllt, ${ne} nicht erfüllt${u ? `, ${u} nicht bewertbar` : ""}.`;
      else if (sx === "nicht-bewertbar" && x.grund) z += ` ${hat(WUNSCH_GRUND_TEXT, x.grund) ? WUNSCH_GRUND_TEXT[x.grund] : BERICHT_TEXTE.grundUnbekannt}`;
      zeilen.push(z);
    }
    const tz = tageswunschZeile(k.tageswuensche);
    if (tz) zeilen.push(tz);
  }
  if (!lesbar) { zeilen.push(BERICHT_TEXTE.zahlenNichtLesbar); if (status === "erfuellt" || status === "erfuellt_im_vorschlag") { status = "nicht-bewertbar"; hinweis = null; } }
  if (status === "nicht-bewertbar" && !hinweis) hinweis = hat(BERICHT_GRUND_TEXT, k.grund) ? BERICHT_GRUND_TEXT[k.grund] : BERICHT_TEXTE.grundUnbekannt;
  return { kategorie: name, name: BERICHT_KATEGORIE_NAME[name], status, statusText: BERICHT_STATUS_TEXT[status], zeilen, hinweis, massgeblich: false, erstesProblem: false };
}

/** Eine offene Stelle: Wo (Tag, Dienst, was fehlt), Warum (Ursache, kleinste Regelmenge), Wege (Zählungen aus der Nachrechnung). */
function konfliktAnzeige(x, m, i) {
  const dienst = NAME(m && m.dienstarten, x.dienstId, "Dienst");
  const fehlt = zahl(x.fehlt);
  const was = [];
  if (fehlt) was.push(fehlt === 1 ? "1 Person fehlt" : `${fehlt} Personen fehlen`);
  if (x.qualFehlt === true) {
    const q = (Array.isArray(x.fehlendeQualifikationen) ? x.fehlendeQualifikationen : []).filter(istObjekt).map((e) => {
      const nt = zahl(e.noetig), ist = zahl(e.ist);
      return `${NAME(m && m.qualifikationen, e.qid, "Qualifikation")}${nt !== null && ist !== null ? ` (nötig ${nt}, vorhanden ${ist})` : ""}`;
    });
    was.push(`Qualifikation fehlt${q.length ? `: ${q.join(", ")}` : ""}`);
  }
  if (x.quoteFehlt === true) was.push("Fachkraftquote nicht erreicht");
  if (x.bedarfOffen === true) was.push("Bedarf nicht festgelegt");
  const warum = [];
  if (hat(BERICHT_STELLE_GRUND_TEXT, x.grund)) warum.push(BERICHT_STELLE_GRUND_TEXT[x.grund]);
  else if (x.ursache === "grund" || x.grund !== undefined) warum.push(`Grund ${NEUTRAL}.`);
  else warum.push(hat(BERICHT_URSACHE_TEXT, x.ursache) ? BERICHT_URSACHE_TEXT[x.ursache] : `Ursache ${NEUTRAL}.`);
  if (x.ursache === "hindernisse" && Array.isArray(x.regeln) && x.regeln.length) warum.push(`Kleinste Ursache: ${regelnText(x.regeln, m)}.`);
  if (x.vorgabenUnvollstaendig === true) warum.push(BERICHT_GRUND_TEXT.vorgaben_nicht_vollstaendig_geprueft);
  const wege = [];
  let wegeText = null;
  if (x.wegeStatus === "berechnet") {
    for (const w of (Array.isArray(x.wege) ? x.wege : []).filter(istObjekt)) {
      const p = zahl(w.personen), d = zahl(w.deckt);
      if (p === null) continue;
      wege.push(`Wenn ${regelnText(w.regeln, m)} nicht gälte, kämen ${personen(p)} in Frage${d !== null && fehlt ? `; das deckt höchstens ${d} von ${fehlt} fehlenden` : ""}.`);
    }
    if (!wege.length) wegeText = BERICHT_TEXTE.wegeLeer;
  } else if (x.wegeStatus === "keine") wegeText = BERICHT_TEXTE.keineWege;
  else wegeText = BERICHT_TEXTE.wegeUnvollstaendig;
  return { key: `${x.datum}|${i}`, wo: `${tagText(x.datum)} · ${dienst}`, was: was.length ? `${was.join("; ")}.` : "", warum, wege, wegeText };
}

/**
 * Personalkapazität (Planer, `kapazitaet`): Text nur, wenn Monatssoll und zugelassene Mehrarbeit zusammen nicht für die fehlenden Besetzungen
 * reichen — dann bleibt mindestens die Differenz offen, gleich wie geplant wird. Summen über den Betrieb, keine Werte je Person. Sonst null.
 * @param {any} k @returns {string | null}
 */
export function kapazitaetText(k) {
  if (!istObjekt(k)) return null;
  const f = zahl(k.fehltVorher), s = zahl(k.bisSoll), h = zahl(k.hoechstens);
  if (f === null || s === null || h === null || h < s || f <= h) return null;
  const n = f - h;
  return `Personalkapazität: Vor dem Vorschlag fehlten ${f} Besetzungen. Bis zum Monatssoll können die Personen im Schichtdienst zusammen noch ${s} ${s === 1 ? "Dienst" : "Dienste"} übernehmen, mit der zugelassenen Mehrarbeit höchstens ${h}. Mindestens ${n === 1 ? "1 Besetzung bleibt" : `${n} Besetzungen bleiben`} deshalb in diesem Monat offen – das liegt an der Personalstärke, nicht an einer einzelnen Regel.`;
}

/**
 * Bedarf je Einheit (Planer, `einheiten`): Stand der Einheiten mit dem Vorschlag — fehlende Besetzungen, was davon Springer ohne Tageszuordnung
 * decken, was danach offen bleibt, überzählige Besetzungen und verfehlte Fachkraftquoten. Summen über die Einheiten, keine Person. Text nur,
 * wenn es etwas zu sagen gibt; ungültige Form: null.
 * @param {any} x @returns {string | null}
 */
export function einheitenText(x) {
  if (!istObjekt(x)) return null;
  const f = zahl(x.fehlt), u = zahl(x.ueber), q = zahl(x.quoteFehlt), s = zahl(x.springerOhneZuordnung), n = zahl(x.netto);
  if (f === null || u === null || q === null || s === null || n === null) return null;
  const z = x.springerZugeordnet === undefined ? 0 : zahl(x.springerZugeordnet);
  if (z === null) return null;
  if (!f && !u && !q && !z) return null;
  const teile = [];
  if (z) teile.push(`${z === 1 ? "1 Springerdienst wird" : `${z} Springerdienste werden`} am jeweiligen Tag einer Einheit zugeordnet, in der sonst jemand fehlte; die folgenden Zahlen rechnen damit`);
  if (f) {
    const gedeckt = Math.min(f, s);
    teile.push(`In den Einheiten ${f === 1 ? "fehlt 1 Besetzung" : `fehlen zusammen ${f} Besetzungen`}`
      + (gedeckt ? `; ${gedeckt === 1 ? "1 davon deckt ein Dienst" : `${gedeckt} davon decken Dienste`} aus dem Springerpool, sobald die Planung die Springer am Tag einer Einheit zuordnet` : "")
      + (n ? `; ${n === 1 ? "1 bleibt" : `${n} bleiben`} offen` : ""));
  }
  if (u) teile.push(`${u === 1 ? "1 Besetzung liegt" : `${u} Besetzungen liegen`} über dem Bedarf einer Einheit`);
  if (q) teile.push(`In ${q === 1 ? "1 Dienst" : `${q} Diensten`} erreicht eine Einheit die Fachkraftquote nicht`);
  return `Bedarf je Einheit: ${teile.join(". ")}.`;
}

/**
 * Die Springerdienste mit Tageszuordnung (`einheitId` am Eintrag des Vorschlags) als Zeilen für die Leitung: Tag, Person, Dienst, Einheit und Grund.
 * Namen nur aus dem eigenen Bestand (wie die Vorschlagsliste); Einträge ohne Zuordnung oder mit unbekannter Einheit fehlen. Rein; wirft nie.
 * @param {any} m Betrieb @param {any} eintraege `eintraege` der Antwort @returns {string[]}
 */
export function springerZuordnungZeilen(m, eintraege) {
  try {
    return vorschlagZeilen(m, eintraege).filter((z) => z.einheitName)
      .map((z) => `${tagText(z.datum)} · ${z.personName} (${z.dienstName}) → ${z.einheitName}: ${BERICHT_TEXTE.springerGrund}.`);
  } catch {
    return [];
  }
}

/**
 * Verwendete Mehrarbeit (Planer, `mehrarbeit`): die Grenze, mit der dieser Vorschlag gerechnet wurde — Dienste über dem Monatssoll je
 * Vollzeitkraft, woher der Wert stammt, und ob die Ausgleichsgrenze des Stundenkontos die Mehrarbeit einzelner Personen kürzt. Summen über
 * den Betrieb, keine Werte je Person. Ungültige Form: null.
 * @param {any} x @returns {string | null}
 */
export function mehrarbeitText(x) {
  if (!istObjekt(x)) return null;
  const d = zahl(x.dienste), n = zahl(x.kontoGekuerzt);
  const ohneKonto = x.kontoGrenze === null;
  const g = typeof x.kontoGrenze === "number" && Number.isFinite(x.kontoGrenze) && x.kontoGrenze >= 0 ? x.kontoGrenze : null;
  if (d === null || n === null || (g === null && !ohneKonto) || !["standard", "einstellung", "aufruf"].includes(x.quelle)) return null;
  const quelle = x.quelle === "einstellung" ? "Einstellung des Betriebs" : x.quelle === "standard" ? "Standard, im Betrieb nichts eingestellt" : "Vorgabe dieses Laufs";
  const grenze = String(g).replace(".", ",");
  const ohne = " Die Ausgleichsgrenze des Stundenkontos begrenzt die Mehrarbeit erst, wenn der Betrieb sie einstellt.";
  const zahlText = d === 0 ? "Mehrarbeit: Der Vorschlag teilt niemanden über das Monatssoll hinaus ein"
    : `Mehrarbeit: Der Vorschlag teilt eine Vollzeitkraft höchstens ${d} ${d === 1 ? "Dienst" : "Dienste"} über ihr Monatssoll hinaus ein, Teilzeit anteilig`;
  /* Harte Grenze des Stundenkontos (kontogrenzen.mjs): Sperre des Vorschlags; die Ausgleichsgrenze ist daneben nur Hinweis. */
  const ws = typeof x.kontoWarnschwelle === "number" && Number.isFinite(x.kontoWarnschwelle) && x.kontoWarnschwelle >= 0 ? x.kontoWarnschwelle : null;
  const uw = zahl(x.kontoUeberWarnung);
  if (x.kontoArt === "hart" && g !== null && ws !== null && uw !== null) {
    const hart = d === 0 ? "" : n > 0 ? ` Bei ${n} ${n === 1 ? "Person sperrt" : "Personen sperrt"} die harte Grenze des Stundenkontos (${grenze} h) weitere Mehrarbeit: Der Vorschlag hebt kein Konto darüber.`
      : ` Die harte Grenze des Stundenkontos (${grenze} h) sperrt dabei bei niemandem.`;
    const hinweis = d === 0 || uw === 0 ? "" : ` Hinweis: Bei ${uw} ${uw === 1 ? "Person kann" : "Personen kann"} das Konto mit der zugelassenen Mehrarbeit über die Ausgleichsgrenze (${String(ws).replace(".", ",")} h) steigen; das ist keine Sperre.`;
    return `${zahlText} (${quelle}).${hart}${hinweis} Jede Einteilung besteht unabhängig davon die Regelprüfung (Ruhezeit, Tages- und Wochengrenzen, Dienste in Folge).`;
  }
  const konto = d === 0 ? "" : ohneKonto ? ohne : n > 0 ? ` Bei ${n} ${n === 1 ? "Person begrenzt" : "Personen begrenzt"} die Ausgleichsgrenze des Stundenkontos (${grenze} h) die Mehrarbeit zusätzlich.`
    : ` Die Ausgleichsgrenze des Stundenkontos (${grenze} h) kürzt dabei bei niemandem.`;
  return `${zahlText} (${quelle}).${konto} Jede Einteilung besteht unabhängig davon die Regelprüfung (Ruhezeit, Tages- und Wochengrenzen, Dienste in Folge).`;
}

/**
 * Die Anzeigeform des Erfüllungsberichts. `bericht` und `grund` stammen aus der Antwort des Servers (`bericht`, `berichtGrund`), `m` ist der eigene
 * Bestand (Namen von Dienst, Qualifikation, Vorgabe), `ym` der angezeigte Monat. Wirft nie.
 * `eintraege` (wahlweise): die Einträge des Vorschlags; Springerdienste mit Tageszuordnung stehen dann als Zeilen unter den Notizen.
 * @param {any} bericht @param {any} grund @param {any} m @param {string} [ym] @param {any} [eintraege]
 * @returns {any}
 */
export function berichtAnzeige(bericht, grund, m, ym, eintraege = null) {
  try {
    if (!istObjekt(bericht) || bericht.ok !== true || !Array.isArray(bericht.kategorien) || !Array.isArray(bericht.konflikte)) return berichtNichtVerfuegbar(bericht === null || bericht === undefined ? grund : "bericht_ungueltig");
    const kategorien = BERICHT_RANGFOLGE.map((n) => bericht.kategorien.find((k) => istObjekt(k) && k.kategorie === n)).filter(Boolean).map((k) => kategorieAnzeige(k, m));
    if (!kategorien.length) return berichtNichtVerfuegbar("bericht_ungueltig");
    if (typeof ym === "string" && bericht.ym !== ym) return berichtNichtVerfuegbar("anderer_monat");   // der Bericht gehört zu genau einem Monat
    const markiere = (feld, ref) => {
      const k = istObjekt(ref) ? kategorien.find((x) => x.kategorie === ref.kategorie) : null;
      if (k) k[feld] = true;
      return k ? { kategorie: k.kategorie, name: k.name, status: k.status, statusText: k.statusText } : null;
    };
    const massgeblich = markiere("massgeblich", bericht.massgeblich);
    const erstesProblem = markiere("erstesProblem", bericht.erstesProblem);
    const z = istObjekt(bericht.zusammenfassung) && istObjekt(bericht.zusammenfassung.konflikte) ? bericht.zusammenfassung.konflikte : {};
    const konflikte = bericht.konflikte.filter((x) => istObjekt(x) && typeof x.datum === "string" && TAG.test(x.datum)).map((x, i) => konfliktAnzeige(x, m, i));
    const gesamt = zahl(z.gesamt), gelistet = zahl(z.gelistet), uU = zahl(z.ursacheUnvollstaendig), wU = zahl(z.wegeUnvollstaendig);
    const notizen = [];
    if (z.abgeschnitten === true && gesamt !== null && gelistet !== null) notizen.push(`Es werden ${gelistet} von ${gesamt} offenen Stellen aufgeführt.`);
    if (uU) notizen.push(`Bei ${uU} ${uU === 1 ? "Stelle" : "Stellen"} ließ sich die Ursache nicht vollständig bestimmen.`);
    if (wU) notizen.push(`Bei ${wU} ${wU === 1 ? "Stelle" : "Stellen"} sind die Wege nicht vollständig.`);
    const zf = istObjekt(bericht.zusammenfassung) ? bericht.zusammenfassung : {};
    const kap = kapazitaetText(zf.kapazitaet);
    if (kap) notizen.push(kap);
    const ein = einheitenText(zf.einheiten);
    if (ein) notizen.push(ein);
    const mehr = mehrarbeitText(zf.mehrarbeit);
    if (mehr) notizen.push(mehr);
    const tausch = zahl(zf.getauscht);
    if (tausch) notizen.push(`${tausch} ${tausch === 1 ? "Einteilung wurde" : "Einteilungen wurden"} übergeben oder getauscht, um Verteilung oder Wünsche besser zu erfüllen.`);
    const ohne = (Array.isArray(zf.vorgabenNichtImPlan) ? zf.vorgabenNichtImPlan : []).filter(istObjekt).map((x) => NAME(m && m.vorgaben, x.vorgabeId, "Vorgabe"));
    if (ohne.length) notizen.push(`Im Plan nicht berücksichtigt: ${ohne.join(", ")}.`);
    const springer = springerZuordnungZeilen(m, eintraege);
    if (springer.length) notizen.push(`${BERICHT_TEXTE.springerTitel}: ${BERICHT_TEXTE.springerHinweis}`, ...springer);
    return { verfuegbar: true, massgeblich, erstesProblem, kategorien, konflikte, notizen };
  } catch {
    return berichtNichtVerfuegbar("fehler");
  }
}

/** Zur Prüfung: die Wertlisten des Rechenkerns, für die diese Datei Texte hat. */
export const BERICHT_KENNUNGEN = Object.freeze({ ursachen: BERICHT_URSACHEN, gruende: BERICHT_GRUENDE, aussage: AUSSAGE_VORSCHLAG });

const YM_RE = /^\d{4}-\d{2}$/;
const monatLabel = (ym) => (typeof ym === "string" && YM_RE.test(ym) ? `${ym.slice(5, 7)}/${ym.slice(0, 4)}` : "");
const statusVon = (s) => (hat(BERICHT_STATUS_TEXT, s) && s !== "erfuellt_im_vorschlag" ? s : "nicht-bewertbar");
const istGueltigesYm = (ym) => typeof ym === "string" && YM_RE.test(ym) && Number(ym.slice(5, 7)) >= 1 && Number(ym.slice(5, 7)) <= 12;

/**
 * Aufbereitung der Erfüllung je Vorgabe und Monat aus einem Erfüllungsbericht (WP-I8).
 * Keine Rohkennungen, keine Personennamen, keine Prozente, keine Gesamtnote. Kleine Gruppen nennen keine Zahlen.
 * Muss- und Soll-Vorgaben werden nur als Kategoriesumme auf den eigenen Vorschlagseinteilungen geführt (nie je Vorgabe erfunden).
 * @param {any} bericht @param {any} [m] @param {string | null} [ym]
 */
export function vorgabeErfuellungJeMonat(bericht, m = null, ym = null) {
  try {
    if (!istObjekt(bericht) || bericht.ok !== true || !Array.isArray(bericht.kategorien) || !istGueltigesYm(bericht.ym)) {
      return { verfuegbar: false, ym: null, monatText: null, eintraege: [], kategorieSummen: [], zaehler: null, text: berichtNichtVerfuegbar("bericht_ungueltig").text };
    }
    if (typeof ym === "string" && bericht.ym !== ym) {
      return { verfuegbar: false, ym: null, monatText: null, eintraege: [], kategorieSummen: [], zaehler: null, text: berichtNichtVerfuegbar("anderer_monat").text };
    }
    /** @type {any[]} */
    const eintraege = [];
    const zaehler = { erfuellt: 0, verletzt: 0, nichtBewertbar: 0, nichtImPlan: 0 };
    const zaehlStatus = (s) => {
      if (s === "erfuellt") zaehler.erfuellt++;
      else if (s === "verletzt") zaehler.verletzt++;
      else zaehler.nichtBewertbar++;
    };

    const vt = bericht.kategorien.find((k) => istObjekt(k) && k.kategorie === "verteilung");
    if (vt && Array.isArray(vt.vorgaben)) {
      vt.vorgaben.filter(istObjekt).forEach((x, idx) => {
        const status = statusVon(x.status);
        const klein = x.kleineGruppe === true;
        const name = NAME(m && m.vorgaben, x.vorgabeId, "Verteilungsvorgabe");
        let detail = "";
        if (klein) detail = BERICHT_TEXTE.kleineGruppe;
        else {
          const sp = zahl(x.spannweite), mx = zahl(x.maxAbweichung);
          if (sp !== null) detail = `Spannweite ${sp}${mx !== null ? `, erlaubt höchstens ${mx}` : ""}.`;
          if (status === "nicht-bewertbar") detail = `${detail ? `${detail} ` : ""}${grundVorgabeText(x.grund)}`;
        }
        zaehlStatus(status);
        eintraege.push({ key: `${bericht.ym}|vt|${idx}`, ym: bericht.ym, kategorie: "verteilung", kategorieName: BERICHT_KATEGORIE_NAME.verteilung,
          name, status, statusText: BERICHT_STATUS_TEXT[status], kleineGruppe: klein, detail });
      });
    }

    const wu = bericht.kategorien.find((k) => istObjekt(k) && k.kategorie === "wunsch");
    if (wu && Array.isArray(wu.vorgaben)) {
      wu.vorgaben.filter(istObjekt).forEach((x, idx) => {
        const status = statusVon(x.status);
        const klein = x.kleineGruppe === true;
        const name = NAME(m && m.vorgaben, x.vorgabeId, "Wunschvorgabe");
        let detail = "";
        if (klein) detail = BERICHT_TEXTE.kleineGruppe;
        else {
          const e = zahl(x.erfuellt), ne = zahl(x.nichtErfuellt), u = zahl(x.unbekannt);
          if (e !== null && ne !== null) detail = `${e} Wunschtage erfüllt, ${ne} nicht erfüllt${u ? `, ${u} nicht bewertbar` : ""}.`;
          else if (status === "nicht-bewertbar" && x.grund) detail = hat(WUNSCH_GRUND_TEXT, x.grund) ? WUNSCH_GRUND_TEXT[x.grund] : BERICHT_TEXTE.grundUnbekannt;
        }
        zaehlStatus(status);
        eintraege.push({ key: `${bericht.ym}|wu|${idx}`, ym: bericht.ym, kategorie: "wunsch", kategorieName: BERICHT_KATEGORIE_NAME.wunsch,
          name, status, statusText: BERICHT_STATUS_TEXT[status], kleineGruppe: klein, detail });
      });
    }

    const zf = istObjekt(bericht.zusammenfassung) ? bericht.zusammenfassung : {};
    const nichtImPlan = Array.isArray(zf.vorgabenNichtImPlan) ? zf.vorgabenNichtImPlan.filter(istObjekt) : [];
    nichtImPlan.forEach((x, idx) => {
      const name = NAME(m && m.vorgaben, x.vorgabeId, "Vorgabe");
      zaehler.nichtBewertbar++;
      zaehler.nichtImPlan++;
      eintraege.push({ key: `${bericht.ym}|nip|${idx}`, ym: bericht.ym, kategorie: "nicht-im-plan", kategorieName: "Nicht berücksichtigt",
        name, status: "nicht-bewertbar", statusText: BERICHT_STATUS_TEXT["nicht-bewertbar"], kleineGruppe: false, detail: BERICHT_TEXTE.vorgabenNichtImPlanHinweis });
    });

    const kategorieSummen = ["muss", "soll"]
      .map((katName) => bericht.kategorien.find((k) => istObjekt(k) && k.kategorie === katName))
      .filter(Boolean)
      .map((k) => {
        const a = kategorieAnzeige(k, m);
        return { kategorie: a.kategorie, name: a.name, status: a.status, statusText: a.statusText,
          aktiveVorgaben: zahl(k.vorgaben), geprueft: zahl(k.geprueft), verletzt: zahl(k.verletzt), hinweis: a.hinweis, zeilen: a.zeilen };
      });

    return { verfuegbar: true, ym: bericht.ym, monatText: monatLabel(bericht.ym), eintraege, kategorieSummen, zaehler };
  } catch {
    return { verfuegbar: false, ym: null, monatText: null, eintraege: [], kategorieSummen: [], zaehler: null, text: berichtNichtVerfuegbar("fehler").text };
  }
}

/**
 * Aggregiert mehrere Monatsberichte (sortiert nach Monat aufsteigend). Ungültige Einträge werden ehrlich als nicht verfügbar gezählt.
 * @param {any} berichte @param {any} [m]
 */
export function vorgabeErfuellungUeberMonate(berichte, m = null) {
  const liste = Array.isArray(berichte) ? berichte : [];
  const monate = [];
  const gesamt = { monateVerfuegbar: 0, monateNichtVerfuegbar: 0, erfuellt: 0, verletzt: 0, nichtBewertbar: 0, nichtImPlan: 0 };
  for (const b of liste) {
    const e = vorgabeErfuellungJeMonat(b, m);
    if (!e.verfuegbar || !e.zaehler) { gesamt.monateNichtVerfuegbar++; continue; }
    gesamt.monateVerfuegbar++;
    gesamt.erfuellt += e.zaehler.erfuellt;
    gesamt.verletzt += e.zaehler.verletzt;
    gesamt.nichtBewertbar += e.zaehler.nichtBewertbar;
    gesamt.nichtImPlan += e.zaehler.nichtImPlan;
    monate.push(e);
  }
  monate.sort((a, b) => (a.ym < b.ym ? -1 : a.ym > b.ym ? 1 : 0));
  return { monate, gesamt };
}

const VARIANTEN_KENNZAHLEN = Object.freeze([
  Object.freeze({ feld: "gesetzVerletzt", label: "Gesetzesbefunde (im Vorschlag)" }),
  Object.freeze({ feld: "qualOffen", label: "Offene Qualifikationsstellen" }),
  Object.freeze({ feld: "besetzungOffen", label: "Offene Besetzungsstellen" }),
  Object.freeze({ feld: "fehltPersonen", label: "Fehlende Personenbesetzungen" }),
  Object.freeze({ feld: "mussVerletzt", label: "Muss-Befunde (im Vorschlag)" }),
  Object.freeze({ feld: "sollVerletzt", label: "Soll-Befunde (im Vorschlag)" }),
  Object.freeze({ feld: "verteilungVerletzt", label: "Verletzte Verteilungsvorgaben" }),
  Object.freeze({ feld: "wunschNichtErfuellt", label: "Nicht erfüllte Wunschtage" }),
  Object.freeze({ feld: "konflikteGesamt", label: "Offene Stellen gesamt" }),
]);

/** Reiner Zählwert aus einer Kategorie; nicht bewertbar oder unlesbar liefert immer null (nie 0). */
function kennzahlenAusBericht(roh, anzeige) {
  const kat = (n) => (Array.isArray(roh.kategorien) ? roh.kategorien.find((k) => istObjekt(k) && k.kategorie === n) : null);
  const katAnz = (n) => anzeige.kategorien.find((k) => k.kategorie === n) || null;
  const wertBei = (n, feld) => {
    const k = kat(n), ka = katAnz(n);
    if (!k || !ka || ka.status === "nicht-bewertbar") return null;
    return zahl(k[feld]);
  };
  const wu = kat("wunsch"), wuAnz = katAnz("wunsch");
  const wuListe = wu && Array.isArray(wu.vorgaben) ? wu.vorgaben.filter(istObjekt) : [];
  const wunschKleineGruppe = wuListe.some((x) => x.kleineGruppe === true);
  let wunschNichtErfuellt = null;
  if (wu && wuAnz && wuAnz.status !== "nicht-bewertbar" && wuListe.length > 0 && !wunschKleineGruppe) {
    const werte = wuListe.map((x) => zahl(x.nichtErfuellt));
    if (werte.every((v) => v !== null)) wunschNichtErfuellt = werte.reduce((s, v) => s + v, 0);
  }
  const zk = istObjekt(roh.zusammenfassung) && istObjekt(roh.zusammenfassung.konflikte) ? roh.zusammenfassung.konflikte : {};
  const konflikteGesamt = zahl(zk.gesamt) !== null ? zahl(zk.gesamt) : anzeige.konflikte.length;
  return {
    gesetzVerletzt: wertBei("gesetz", "verletzt"),
    qualOffen: wertBei("qualifikation", "offen"),
    besetzungOffen: wertBei("besetzung", "offen"),
    fehltPersonen: wertBei("besetzung", "fehlt"),
    mussVerletzt: wertBei("muss", "verletzt"),
    sollVerletzt: wertBei("soll", "verletzt"),
    verteilungVerletzt: wertBei("verteilung", "verletzt"),
    wunschNichtErfuellt,
    wunschKleineGruppe,
    konflikteGesamt,
  };
}

/**
 * Aufbereitung eines Variantenvergleichs anhand reiner Zählwerte in der Rangfolge (WP-I8).
 * Keine Gesamtnote, keine Prozente, keine Werte je Person, keine Rohkennungen. „Nicht bewertbar“ wird nie als 0 gewertet.
 * @param {any} varianten Liste von `{ schluessel, bericht, grund? }`
 * @param {any} [m] @param {string | null} [ym]
 */
export function variantenVergleich(varianten, m = null, ym = null) {
  try {
    const liste = Array.isArray(varianten) ? varianten.filter(istObjekt) : [];
    const spalten = liste.map((v, idx) => {
      const schluessel = typeof v.schluessel === "string" && hat(VARIANTEN_NAME, v.schluessel) ? v.schluessel : null;
      const name = schluessel ? VARIANTEN_NAME[schluessel] : `Variante ${NEUTRAL}`;
      const anzeige = berichtAnzeige(v.bericht, v.grund, m, ym);
      if (!anzeige.verfuegbar) {
        return { key: `var-${idx}`, name, verfuegbar: false, hinweis: anzeige.text, massgeblich: null, erstesProblem: null, kennzahlen: null };
      }
      return {
        key: `var-${idx}`,
        name,
        verfuegbar: true,
        hinweis: null,
        massgeblich: anzeige.massgeblich,
        erstesProblem: anzeige.erstesProblem,
        kennzahlen: kennzahlenAusBericht(v.bericht, anzeige),
      };
    });
    const verfuegbare = spalten.filter((s) => s.verfuegbar && s.kennzahlen);
    const vergleichbar = verfuegbare.length >= 2;
    const unterschiede = VARIANTEN_KENNZAHLEN.map(({ feld, label }) => {
      const werte = spalten.map((s) => ({ key: s.key, name: s.name, wert: s.verfuegbar && s.kennzahlen ? s.kennzahlen[feld] : null,
        text: !s.verfuegbar || !s.kennzahlen || s.kennzahlen[feld] === null
          ? (feld === "wunschNichtErfuellt" && s.kennzahlen && s.kennzahlen.wunschKleineGruppe ? BERICHT_TEXTE.kleineGruppe : BERICHT_STATUS_TEXT["nicht-bewertbar"])
          : String(s.kennzahlen[feld]) }));
      const pruefWerte = verfuegbare.map((s) => s.kennzahlen[feld]);
      if (!vergleichbar || pruefWerte.some((x) => x === null)) return { feld, label, status: "nicht-vergleichbar", kleinsterWert: null, werte };
      const gleich = pruefWerte.every((x) => x === pruefWerte[0]);
      return { feld, label, status: gleich ? "gleich" : "unterschied", kleinsterWert: Math.min(...pruefWerte), werte };
    });
    return {
      anzahl: spalten.length,
      verfuegbarAnzahl: verfuegbare.length,
      nichtVerfuegbarAnzahl: spalten.length - verfuegbare.length,
      vergleichbar,
      hinweis: vergleichbar ? BERICHT_TEXTE.variantenHinweis : BERICHT_TEXTE.variantenEineVariante,
      spalten,
      unterschiede,
    };
  } catch {
    return { anzahl: 0, verfuegbarAnzahl: 0, nichtVerfuegbarAnzahl: 0, vergleichbar: false, hinweis: BERICHT_TEXTE.variantenEineVariante, spalten: [], unterschiede: [] };
  }
}
