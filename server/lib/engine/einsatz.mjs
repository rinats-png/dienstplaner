/* ==========================================================================
   RECHENKERN — EINSATZPRÜFUNG UND ERSATZSUCHE (WP-I12a)

   hindernisBefunde (darf diese Person an diesem Tag diesen Dienst leisten?),
   ersatzVorschlaege (Ersatzsuche für einen unterbesetzten Dienst, sortiert
   nach Eignung) und ihre Schließung: nachtJahr, wochenStundenGeplant, die
   Verfügbarkeitsfenster. Aus src/lib/fachlogik.js unverändert herausgelöst
   (Text der Funktionen gleich); die Fachlogik des Clients reicht sie weiter:
   eine Implementierung. Auf dem Server erreichbar, weil das Docker-Bild src/
   nicht enthält.

   Einziger Haken: die Regelkennung im Regelregister (regelIdFuerBefund,
   src/regelregister.js, nur im Client; WP-I12 Frage 6). Der Client setzt ihn
   beim Laden von fachlogik.js; ohne Haken (Server) gilt null.
   ========================================================================== */
import { addDays, montag, toMin, dow, dauerAm, pad, stundengrenzeHinweis, maxFolgeLage, maxNachtFolgeLage } from "../regelwerk.mjs";
import { ohneZeiten } from "../schutzpruefung.mjs";
import { einteilungsBefunde, RUHE_GETEILT as RUHE_GETEILT_F, RUHE_GETEILT_BETRIEB, einheitAm, einheitDienst, imDienst, nachtAnteil, nachtschwelle, schichtmodellWirkungAm, schichtmodellLageTeilrolle,
  schichtmodellLageAm, schichtfolgeAm, landFuerEinheit, qualGueltig as fpQualGueltig, nachweisStand as fpNachweisStand } from "../fachpruefung.mjs";
import { feiertagFuer, eingefrorenerTag } from "../isteinfrieren.mjs";
import { feiertage } from "../feiertage.mjs";
import { tagNr, tagAus } from "../schutzpruefung.mjs";
import { ersatzruheBefunde, sonntagsfreiBefund, sonntagsArbeit, istNachtdienst } from "./befunde.mjs";
import { istVerfuegbar, zeitraumJahr } from "../istdaten.mjs";
import { vorgabenBefunde, neuesVorgabenBudget, vorgabenUeberGrenze } from "../vorgabenwirkung.mjs";
import { sperrtBefund as sperrtArt } from "../bestaetigungen.mjs";
import { memo, besetzung, personTag, abwesenheitAm, abwArt, kontoPrognose, kontoUndNacht, istStunden, daByIdFuer, ptagLaufCacheLesen, ptagLaufCacheSetzen } from "./plan.mjs";
import { heute, istIsoTagGueltig } from "./zeit.mjs";
import { branchenAktivLeer } from "../branchenbefunde.mjs";
import { modulQualScore } from "../modul-qualscore.mjs";
import { bereitschaftIndex } from "../modul-bereitschaftsdienst.mjs";
import { n1, DOW } from "./textformat.mjs";
import { anheftungenLesen, anheftungSperrt } from "./anheften.mjs";

/* Rang der Warnstufen (src/warnstufen.js hält dieselbe Tabelle mit Beschriftung; Test: gleicher Rang). */
const STUFEN_RANG = { hinweis: 1, achtung: 2, recht: 3 };
export const stufeRang = (s) => (Object.prototype.hasOwnProperty.call(STUFEN_RANG, s) ? STUFEN_RANG[s] : STUFEN_RANG.hinweis);

/* Ruhezeit nach einem geteilten Dienst (§ 5 Abs. 1 ArbZG: ab Ende des letzten Abschnitts): Seit der Betreiberentscheidung
   12.12.2026 (Abschnitt 3) meldet sie die Einsatzprüfung selbst (fachpruefung.mjs einteilungsBefunde, ruhezeitGeteilt /
   ruhezeitGeteiltBetrieb) — eine Rechnung, Warnung mit Bestätigung, keine Sperre. Vorschläge schließen beide aus. */
export { RUHE_GETEILT } from "../fachpruefung.mjs";
const GETEILT = new Set([RUHE_GETEILT_F, RUHE_GETEILT_BETRIEB]);
const EMPTY_DATUM_SET = new Set();
/** Hindert der Befund einen VORSCHLAG (Ersatzsuche, Planer)? Nie für Speichern oder Übernahme verwenden. */
export const hindertVorschlag = (b) => stufeRang(b.stufe) >= 2 || GETEILT.has(b.regel);
/** Ist der Befund eine Ruhezeit, die nur wegen des zweiten Abschnitts eines geteilten Dienstes fehlt? */
export const istRuheGeteilt = (b) => !!b && GETEILT.has(b.regel);

/* Haken: Regelkennung im Regelregister. Ohne Haken keine Kennung (null). */
/* Typangabe nur für die Typprüfung (seit RB-5 liegt diese Datei im geprüften Graphen). */
/** @type {(b: any) => any} */
let regelIdHaken = () => null;
export const regelIdHakenSetzen = (f) => { regelIdHaken = typeof f === "function" ? f : () => null; };
const regelIdFuerBefund = (b) => regelIdHaken(b);

/* Quellenangaben für Schutzbefunde ohne Fundstelle: Den Grund einer
   Einsatzregel oder Einschränkung nennt CENTRIC nie. */
export const SCHUTZ_QUELLE_NEUTRAL = "Schutzvorschrift oder Einsatzregel für diese Person";
export const SCHUTZ_QUELLE_EINSCHRAENKUNG = "Schutzvorschrift oder Einsatzeinschränkung für diese Person";

export const einschr = (p) => p.einschraenkungen || {};

export function nachtJahr(m, p, jahr, opt) {
  if (m && m.sichtIstDaten && !istVerfuegbar(m, p, zeitraumJahr(jahr))) return { stunden: null, anzahl: null, nichtVerfuegbar: true };
  return memo(m, `nacht|${p.id}|${jahr}`, () => {
    let h = 0, n = 0;
    for (let x = 1; x <= 12; x++) {
      const r = istStunden(m, p, `${jahr}-${pad(x)}`, opt);
      if (r.abschlussLuecke) return { stunden: null, anzahl: null, nichtVerfuegbar: true, abschlussLuecke: true };
      h += r.nacht; n += r.naechte;
    }
    return { stunden: Math.round(h * 10) / 10, anzahl: n };
  });
}

/** Drei Zeitfenster je Tag. Ein Dienst fällt in das Fenster, in dem er beginnt. */
export const FENSTER = [
  { id: 0, name: "Vormittag", von: 0, bis: 719 },
  { id: 1, name: "Nachmittag", von: 720, bis: 1079 },
  { id: 2, name: "Nacht", von: 1080, bis: 1439 },
];
export const fensterVon = (da) => {
  const s = toMin(da.start);
  return s < 720 ? 0 : s < 1080 ? 1 : 2;
};
/**
 * Kann die Person an diesem Tag diesen Dienst leisten?
 * Ohne gepflegte Verfügbarkeit gilt: immer verfügbar.
 */
export function verfuegbarFuer(p, datum, da) {
  const v = p.verfuegbarkeit;
  if (!v || !v.aktiv || !v.raster || ohneZeiten(da)) return true;
  const idx = dow(datum) * 3 + fensterVon(da);
  return v.raster[idx] !== false;
}

/** Die in der Kalenderwoche von d schon geplanten Stunden einer Person. */
export function wochenStundenGeplant(m, p, d) {
  const mo = montag(d);
  let std = 0;
  for (let i = 0; i < 7; i++) {
    const tag = addDays(mo, i);
    const t = personTag(m, p, tag);
    if (!t.dienstId) continue;
    const x = m.dienstarten.find((y) => y.id === t.dienstId);
    if (x) std += dauerAm(tag, x);
  }
  return std;
}

/**
 * Prüft, ob eine Person an einem Tag einen bestimmten Dienst leisten kann,
 * und liefert die Befunde mit Stufe, Quelle und Text — leer bedeutet
 * regelkonform. Die Befunde gehen in den Warndialog. Ob ein Befund sperrt
 * (kein „dennoch", Bewerbung, Selbstplanung, Zuschlag, Übernahme blockiert)
 * oder warnt, steht an genau einer Stelle: SPERR_REGELN in src/warnstufen.js
 * (Review WP-10, H1 — bis zur Fachentscheidung die strenge Kette-B-Variante).
 * `regel` ist der Schlüssel dort.
 * `opt.vorgabenBudget`: das Rechenbudget des äußeren Einstiegs für interne Vorgaben (WP-I5); ohne eines hat dieser Aufruf sein eigenes.
 * `opt.vorgemerkt(p, tag)`: Tage, die außerhalb des Plans schon belegt sind (Selbstplanung: eigene Einträge der Runde);
 * zählen nur für die Höchstzahl Dienste je Woche.
 * `opt.vorgabenAutomatisch`: die Einteilung geschieht ohne Mensch (Planungsassistent): ungeprüfte Muss-Vorgaben gelten dann als Achtung.
 */
export function hindernisBefunde(m, p, d, da, opt) {
  const g = [];
  /* regel: Schlüssel im Befundkatalog (sperrt oder warnt, BEFUND_KATALOG);
     regelId: Kennung im Regelregister (Fundstelle, Quellenstand) — beides
     Kennungen, kein Text. */
  const push = (stufe, text, quelle, art, regel, regelId) => g.push({ stufe, text, quelle, art: art || "regel",
    regel: regel || art || "regel", sperrt: sperrtArt(regel || art || "regel"),
    regelId: regelId === undefined ? regelIdFuerBefund({ art: art || "regel", quelle }) : regelId });
  /* Die Fachprüfung der Einteilung (WP-22): einteilungsBefunde in
     server/lib/fachpruefung.mjs — dieselbe, mit der der Server prüft (keine
     zweite Prüflogik). Darin die eine Schutzprüfung schutzEinsatz (mit den
     Einstellungen des Betriebs), Einschränkungen an der Person, verbindliche
     Qualifikationen, Einweisungen, Ruhezeit, Höchstzahl je Woche,
     Alleindienst und die Tagesgrenze. Den Plan liefert hier personTag
     (Posten, Springer, Teilzeit), die Besetzung besetzung(). Den Grund einer
     neutralen Einsatzregel oder Einschränkung nennt kein Befund. */
  const heuteTag = opt && istIsoTagGueltig(opt.heuteTag) ? opt.heuteTag : heute();
  const daById = (opt && opt.daById) || daByIdFuer(m);
  const vorab = opt && opt.branchenVorab;
  const bAktiv = vorab && vorab.aktivByM && !(opt && typeof opt.nachtraege === "function") ? vorab.aktivByM.get(m) : null;
  const branchenLeer = branchenAktivLeer(bAktiv, da);
  const fach = einteilungsBefunde(m, p, da, d, {
    dienstAm: (x, t) => personTag(m, x, t).dienstId || null,
    alleinOhnePartner: (x, t, daId) => {
      const b = besetzung(m, t)[daId];
      return !(b ? b.personen : []).some((y) => y.id !== x.id && !einschr(y).keinAlleindienst);
    },
    heute: heuteTag,
    daById,
    ...(opt && typeof opt.vorgemerkt === "function" ? { vorgemerkt: opt.vorgemerkt } : {}),
    /* Abgeschlossene Zeiträume bleiben unverändert: kein neuer Ruhezeitbefund des geteilten Dienstes dort. */
    eingefroren: (x, t) => eingefrorenerTag(m, x, t) !== undefined,
    /* Branchenmodule (WP-19): die Besetzung des Dienstes so, wie sie mit dieser
       Einteilung wäre. Befunde nur aus aktiven Modulen, höchstens Hinweis. */
    ...(branchenLeer ? {} : { branchen: { personenImDienst: (t, daId) => {
      const l = ((besetzung(m, t) || {})[daId] || { personen: [] }).personen;
      return l.some((y) => y.id === p.id) ? l : [...l, p];
    },
    personenImDienstBasis: (t, daId) => ((besetzung(m, t) || {})[daId] || { personen: [] }).personen,
    verbindlich: !!(opt && opt.verbindlich),
    ...(vorab ? { vorab } : {}),
    /* W94: Nachträge nach Art. 16 als Wert vom Rand (Schalter CENTRIC_BERICHTIGUNG_NACHTRAG dort gelesen); ohne: gespeicherter Wert. */
    ...(opt && typeof opt.nachtraege === "function" ? { nachtraege: opt.nachtraege } : {}) } }),
  });
  const fachPush = (b) => {
    const regelId = b.art === "schutz" ? (b.neutral || b.quelle === SCHUTZ_QUELLE_EINSCHRAENKUNG ? null
      : regelIdFuerBefund({ art: "schutz", quelle: b.quelle })) : undefined;
    push(b.stufe, b.text, b.quelle, b.art, b.regel, regelId);
  };
  for (let i = 0; i < fach.length; i += 1) if (fach[i].regel === "bestand") fachPush(fach[i]);
  /* Eine Abwesenheit ist ein Datenkonflikt, keine Planungsregel: Der Dialog
     bietet an, sie für diesen Tag aufzuheben. */
  const abw = abwesenheitAm(m, p.id, d);
  if (abw) push("achtung", `abwesend (${abwArt(abw.art).label})`, "Abwesenheit", "abwesend", "abwesend");
  for (let i = 0; i < fach.length; i += 1) {
    const r = fach[i].regel;
    if (r === "schutz" || r === "schutzWeich" || r === "schutzOffen" || r === "schutzHinweis" || r === "keineNacht") fachPush(fach[i]);
  }
  if (!verfuegbarFuer(p, d, da))
    push("achtung", `nicht verfügbar (${FENSTER[fensterVon(da)].name} ${DOW[dow(d)]})`, "Verfügbarkeit der Person", "regel", "verfuegbarkeit");
  for (let i = 0; i < fach.length; i += 1) {
    const r = fach[i].regel;
    if (r === "qualifikationGesetzlich" || r === "qualifikationBetrieblich" || r === "bewachungNachweis" || r === "kompetenz") fachPush(fach[i]);
  }
  const tz = p.teilzeit;
  if (tz && tz.aktiv && tz.modus === "wochentage" && !(tz.wochentage || []).includes(dow(d)))
    push("achtung", "arbeitet an diesem Wochentag nicht", "Teilzeitvereinbarung", "regel", "teilzeit");
  for (let i = 0; i < fach.length; i += 1) {
    const r = fach[i].regel;
    if (r === "ruhezeitGesetz" || r === "ruhezeitAbs2" || r === "ruhezeitAbs2Ausgleich" || r === "ruhezeitBetrieb"
      || r === "maxDiensteWoche" || r === "maxDiensteWocheBetrieb" || r === "keinAlleindienst" || r === "tagesgrenze") fachPush(fach[i]);
  }
  for (let i = 0; i < fach.length; i += 1) {
    const b = fach[i];
    if (istRuheGeteilt(b)) {
      fachPush(b);
      Object.assign(g[g.length - 1], { tag: b.tag, entspricht: b.entspricht });
    }
  }
  /* Branchenmodule (WP-19): Hinweise mit eigener Regelkennung aus dem Register; bei verbindlich=true/Modul-Schalter oder geprüftem Regelwert (G4/G5) als „achtung“ (nie Sperre). Bereitschaft wird zentral über branchenBefunde geprüft (keine Duplikate, DST-sicher, ruhezeitAusgenommen). */
  for (let i = 0; i < fach.length; i += 1) {
    const b = fach[i];
    if (b.regel === "branche") push(b.stufe, b.text, b.quelle, b.art, b.regel, /** @type {any} */ (b).regelId || null);
  }
  /* Interne Vorgaben des Betriebs (WP-I5): Muss = Achtung mit Bestätigung, Soll = Hinweis, sperrt nie; Budget je Anfrage. */
  if (m.vorgaben !== undefined && (!Array.isArray(m.vorgaben) || m.vorgaben.length > 0)) {
    for (const b of vorgabenBefunde(m, p, d, da, { dienstAm: (x, t) => personTag(m, x, t).dienstId || null, einheitAm, abwesendAm: (x, t) => { const ab = abwesenheitAm(m, x.id, t); return ab ? ab.art : null; }, budget: opt && opt.vorgabenBudget, automatisch: !!(opt && opt.vorgabenAutomatisch) }))
      push(b.stufe, b.text, b.quelle, b.art, b.regel, b.regelId);
  }
  // Dienste in Folge (Einstellung des Betriebs; fail-closed: ohne gültige Grenze nicht bewertbar)
  const mfLage = maxFolgeLage(m && m.einstellungen ? m.einstellungen.maxFolge : undefined);
  if (!mfLage.gueltig) {
    push("achtung", mfLage.hinweis, "Einstellung Dienste in Folge (nicht bewertbar)", "regel", "folge");
  } else {
    const maxFolge = /** @type {number} */ (mfLage.wert);
    let lauf = 0;
    const dNrF = tagNr(d);
    for (let i = 1; i <= maxFolge + 1; i++) {
      const td = Number.isInteger(dNrF) ? tagAus(dNrF - i) : addDays(d, -i);
      if (personTag(m, p, td).dienstId) lauf++; else break;
    }
    if (lauf >= maxFolge)
      push("achtung", `${lauf} Dienste in Folge davor`, `höchstens ${maxFolge} Dienste in Folge (Einstellung des Betriebs)`,
        "regel", "folge");
  }
  return g;
}

/**
 * Bestandspersonen eines Tags gegen den Bestand, frisch gerechnet: Jede Person OHNE eigene Einteilung an diesem Tag muss dort denselben
 * Dienst haben wie im Bestand (Review #572 A1, Posten: eine Einteilung kann eine andere Person aus der Postenbesetzung verdrängen oder
 * hineinziehen; dann hätte sie einen Dienst, den niemand geprüft hat). Gibt die Zahl der veränderten Personen zurück. Arbeit: P Tagesabfragen
 * je Stand (der Bestand liegt im Zwischenspeicher). Ohne Posten ändert eine Einteilung keine andere Person (personTag hängt nur über die
 * Postenbesetzung von anderen ab). Aus planer.mjs hierher (gemeinsam mit planeMonat, Review #577); `liste` (wahlweise) sammelt die
 * veränderten Personen mit ihrem Dienst vorher und nachher.
 * @param {any} bestand Bestand als Stand (Abweichungen des Bestands) @param {any} stand @param {string} d @param {{ has: (k: string) => boolean }} eigene Schlüssel personId|tag
 * @param {{ person: any, vorher: any, nachher: any }[]} [liste]
 */
export function verdraengt(bestand, stand, d, eigene, liste) {
  let n = 0;
  for (const x of bestand.personen) {
    if (eigene.has(`${x.id}|${d}`)) continue;
    const nachher = personTag(stand, x, d).dienstId || null, vorher = personTag(bestand, x, d).dienstId || null;
    if (nachher !== vorher) { n++; if (liste) liste.push({ person: x, vorher, nachher }); }
  }
  return n;
}

const _branchenVorab = new WeakMap();
/** Optionales branchenVorab je Stand (nur von planer.mjs gesetzt; ändert keine Fachlogik, spart modulAktiv-Neuberechnung in folgeVorwaerts). */
export function branchenVorabSetzen(stand, vorab) {
  if (stand && typeof stand === "object") {
    if (vorab) _branchenVorab.set(stand, vorab);
    else _branchenVorab.delete(stand);
  }
}

/**
 * Vorwärtsprüfung einer Einteilung (Betreiberentscheidung 26.11., WP-I5/I7): Eine Einteilung der Person p am Tag d darf an SPÄTEREN Tagen
 * derselben Person keinen Befund ab Achtung auslösen, den es auf dem Stand davor nicht gab. Einzige einseitige Regel in hindernisBefunde
 * ist „folge“ (Dienste in Folge, zählt nur rückwärts); Ruhezeit (±2 Tage), Dienste je Woche (ganze Woche) und Vorgaben (Fenster um d)
 * rechnet die Prüfung am Tag d schon in beide Richtungen. Betroffen sind deshalb nur die zusammenhängenden Diensttage der Person ab d+1,
 * solange ihr Lauf rückwärts auf dem Stand davor unter maxFolge bleibt (danach bestand der Befund schon; Fenster = maxFolge Tage).
 * Für jeden dieser Tage wird hindernisBefunde frisch auf beiden Ständen gerufen (keine eigene Regellogik): Befunde ab Achtung ohne
 * Vorgaben (Regel + Text; Vorgaben sind an d schon symmetrisch geprüft und belasten so kein Monatsbudget); einer, der davor nicht bestand,
 * lehnt ab. Kosten 2 je Tag, VOR der Arbeit über `leisten(k)` angemeldet (false = Budget leer). Ohne Dienst an d+1: keine Arbeit.
 * `stand` (wahlweise): der Stand mit der Einteilung; sonst der Stand davor mit der Abweichung p|d = da.
 * @param {any} vorher Stand ohne die Einteilung @param {any} p @param {string} d @param {any} da @param {(k: number) => boolean} leisten
 * @param {any} [stand]
 * @returns {null | "aufwand" | { tag: string, regel: string, text: string }}
 */
export function folgeVorwaerts(vorher, p, d, da, leisten, stand) {
  const mfLage = maxFolgeLage(vorher && vorher.einstellungen ? vorher.einstellungen.maxFolge : undefined);
  if (!mfLage.gueltig) return { tag: d, regel: "folge", text: mfLage.hinweis };   // fail-closed
  const max = /** @type {number} */ (mfLage.wert);
  const tage = [];
  const dNrV = tagNr(d);
  for (let j = 1; j - 1 < max; j++) {
    const t = Number.isInteger(dNrV) ? tagAus(dNrV + j) : addDays(d, j);
    const id = personTag(vorher, p, t).dienstId;
    if (!id) break;
    tage.push({ t, id });
  }
  if (!tage.length) return null;
  if (!leisten(2 * tage.length)) return "aufwand";
  const ptagV = !stand ? ptagLaufCacheLesen(vorher) : null;
  /* `vorgaben` liest ausschließlich über `personTag` (ptagLaufCache), nutzt hier ein eigenes verworfenes Budget 0, und
     `vorgabe*`-Befunde werden unten ohnehin herausgefiltert — deshalb muss `abweichungen` auch mit Vorgaben nicht kopiert werden. */
  const ohneAbwKopie = !stand && ptagV && !ptagV.hasOverride
    && !memo(vorher, "pfHatPosten", () => Array.isArray(vorher.dienstarten) && vorher.dienstarten.some((y) => y && y.posten))
    && !vorher.sichtEntwuerfe;
  const neu = stand || (ohneAbwKopie ? { ...vorher } : { ...vorher, abweichungen: { ...vorher.abweichungen, [`${p.id}|${d}`]: da.id } });
  if (ohneAbwKopie) {
    ptagLaufCacheSetzen(neu, { basis: ptagV.basis, abByPerson: ptagV.abByPerson, hasOverride: true, overridePid: p.id, overrideDay: d, overrideVal: da.id });
  }
  const branchenVorab = _branchenVorab.get(vorher) || _branchenVorab.get(neu) || null;
  if (branchenVorab && branchenVorab.aktivByM && branchenVorab.aktivByM.has(vorher) && !branchenVorab.aktivByM.has(neu)) {
    branchenVorab.aktivByM.set(neu, branchenVorab.aktivByM.get(vorher));
  }
  const daByIdV = daByIdFuer(vorher);
  const heuteTag = branchenVorab && istIsoTagGueltig(branchenVorab.heuteTag) ? branchenVorab.heuteTag : heute();
  const hOpt = branchenVorab
    ? { vorgabenBudget: neuesVorgabenBudget(/** @type {any} */ (0)), vorgabenAutomatisch: false, branchenVorab, daById: daByIdV, heuteTag }
    : { vorgabenBudget: neuesVorgabenBudget(/** @type {any} */ (0)), vorgabenAutomatisch: false, daById: daByIdV, heuteTag };
  const harte = (st, t, dx) => new Set(hindernisBefunde(st, p, t, dx, hOpt)
    .filter((b) => stufeRang(b.stufe) >= 2 && !String(b.regel).startsWith("vorgabe")).map((b) => `${b.regel}|${b.text}`));
  for (const { t, id } of tage) {
    const dx = daByIdV.get(id);
    if (!dx) return { tag: t, regel: "unbekannt", text: "Dienst unbekannt (nicht prüfbar)" };   // fail-closed
    const alt = harte(vorher, t, dx);
    for (const k of harte(neu, t, dx)) if (!alt.has(k)) return { tag: t, regel: k.slice(0, k.indexOf("|")), text: k.slice(k.indexOf("|") + 1) };
  }
  return null;
}

/** Budget der Planbefunde je Aufruf (planeMonat, Planer) in Personentagen: Obergrenze, Begründung und Messung im Nachweis (WP-I7). */
export const PLANBEFUND_GRENZE = 40000000;
const LAENDER_KENNUNG = new Set(["BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV", "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH"]);
/** Ersatzruhe-Fristen in Tagen (§ 11 Abs. 3 ArbZG; regelwerk.mjs ERSATZ_TAGE_*): ein Anspruch erreicht Tage im Abstand frist − 1. */
const ERSATZ_WEITE_SONNTAG = 13, ERSATZ_WEITE_FEIERTAG = 55;
/** Rand der Prüfansicht für die Zuordnung (ersatzruheBefunde: RAND 56) und die Reichweite, in der eine Einteilung eine Monatsansicht
    berühren kann (Rand + Suche eines Anspruchs am Rand). */
const ERSATZ_RAND = 56, ERSATZ_REICHWEITE = ERSATZ_RAND + ERSATZ_WEITE_FEIERTAG;
/** Länder des Betriebs (Sitz und Standorte): landFuerEinheit liefert für jede Person eines davon. */
const laenderDes = (m) => [...new Set([m.bundesland, ...((m.standorte || []).map((s) => s && s.bundesland))].filter(Boolean))];
/** Feiertage in a … b, vereinigt über alle Länder des Betriebs (Obergrenze für jede Person). */
const feiertageIn = (m, a, b) => {
  const s = new Set();
  for (let y = Number(a.slice(0, 4)); y <= Number(b.slice(0, 4)); y++) for (const l of laenderDes(m)) for (const t of Object.keys(feiertage(y, l))) if (t >= a && t <= b) s.add(t);
  return s.size;
};

/** Erster und letzter Tag des Kalendermonats von t. */
const monatVon = (t) => `${t.slice(0, 7)}-01`;
const monatBis = (t) => { const [y, m] = t.slice(0, 7).split("-").map(Number); return addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`, -1); };
/** Monatsansichten (Prüfansicht je Kalendermonat), deren Rechnung den Tag d lesen kann: d in [Monatsanfang − 111, Monatsende + 111]. */
const MONATE_UM_CACHE = new Map();
const monateUm = (d) => {
  let l = MONATE_UM_CACHE.get(d);
  if (!l) {
    l = [];
    for (let f = monatVon(addDays(d, -ERSATZ_REICHWEITE)); f <= addDays(d, ERSATZ_REICHWEITE); f = addDays(monatBis(f), 1)) l.push(Object.freeze([f, monatBis(f)]));
    Object.freeze(l);
    if (MONATE_UM_CACHE.size > 4096) MONATE_UM_CACHE.clear();
    MONATE_UM_CACHE.set(d, l);
  }
  return l;
};
const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1;
const ERSATZ_AUFWAND_CACHE = new Map();
/** Obergrenze der Arbeit der Ersatzruhe-Prüfung einer Monatsansicht in Personentagen, je Stand: Tage des Zuordnungsfensters (Monat ± 56)
    plus die Suche je möglichem Anspruch (jeder Sonntag 26, jeder Feiertag eines Landes des Betriebs 110 Tage). */
const ersatzAufwandAnsicht = (m, f, l) => {
  const laender = memo(m, "pfLaenderKey", () => laenderDes(m).slice().sort().join(","));
  const ck = `${laender}|${f}|${l}`;
  let v = ERSATZ_AUFWAND_CACHE.get(ck);
  if (v === undefined) {
    const a = addDays(f, -ERSATZ_RAND), b = addDays(l, ERSATZ_RAND), n = tageZwischen(a, b);
    v = n + (Math.ceil(n / 7) + 1) * 2 * ERSATZ_WEITE_SONNTAG + feiertageIn(m, a, b) * 2 * ERSATZ_WEITE_FEIERTAG;
    if (ERSATZ_AUFWAND_CACHE.size > 4096) ERSATZ_AUFWAND_CACHE.clear();
    ERSATZ_AUFWAND_CACHE.set(ck, v);
  }
  return v;
};

/**
 * Obergrenze des Aufwands von planbefundeNeu für eine Einteilung an einem Tag des Jahres `jahr` in Personentagen (für Reserven, z. B.
 * die Nachprüfung des Planers): Nachtlauf 2 · (maxNachtFolge + 1), Jahresbilanz 2 · 366 (sonntagsfreiBefund sucht den letzten Sonntag, freieSonntage
 * zählt: zweimal das ganze Jahr), Auslöseprüfung 110, Ersatzruhe in höchstens 9
 * Monatsansichten zu je zwei Ständen mit der größten Zahl an Feiertagen in einem Fenster von 143 Tagen (Jahre jahr − 1 … jahr + 1).
 */
export function planbefundAufwandHoechst(m, jahr) {
  const maxLage = maxNachtFolgeLage(m && m.einstellungen ? m.einstellungen.maxNachtFolge : undefined);
  const max = maxLage.gueltig ? /** @type {number} */ (maxLage.wert) : 0;
  const n = 31 + 2 * ERSATZ_RAND;
  const tage = [];
  for (let y = jahr - 1; y <= jahr + 1; y++) for (const l of laenderDes(m)) tage.push(...Object.keys(feiertage(y, l)));
  const fei = [...new Set(tage)].sort();
  let h = 0;
  for (let i = 0; i < fei.length; i++) { const bis = addDays(fei[i], n - 1); let k = i; while (k < fei.length && fei[k] <= bis) k++; h = Math.max(h, k - i); }
  const ansicht = n + (Math.ceil(n / 7) + 1) * 2 * ERSATZ_WEITE_SONNTAG + h * 2 * ERSATZ_WEITE_FEIERTAG;
  return 2 * (max + 1) + 2 * 366 + 2 * ERSATZ_WEITE_FEIERTAG + 9 * 2 * ansicht;
}

/**
 * Obergrenze des Aufwands von planbefundeNeu für Aufrufer, die viele Einteilungen EINES Kalendermonats auf DEMSELBEN Stand prüfen und die
 * Zwischenergebnisse des Stands mit den Einteilungen je Person behalten (`merk.neu`; Nachprüfung des Planers). Genau gerechnet für die
 * Monatsansichten, die ein Tag des Monats `ym` berühren kann (monateUm), mit den Feiertagen dieser Ansichten — nicht die Obergrenze eines
 * beliebigen Tags des Jahres (planbefundAufwandHoechst):
 * - `jePerson` fällt je Person einmal an: Jahresbilanz der Sonntage (2 · Tage des Jahres) und die Ersatzruhe aller berührbaren
 *   Monatsansichten auf dem Stand mit den Einteilungen;
 * - `jeEinteilung` je Einteilung: Nachtlauf 2 · (maxNachtFolge + 1), Auslöseprüfung 110 und die Ersatzruhe der Ansichten des Tags auf dem
 *   Stand ohne sie (der Tag des Monats mit der größten Summe).
 * Ohne Zwischenergebnisse ist je Einteilung jePerson + jeEinteilung nötig.
 * @param {any} m @param {string} ym Monat JJJJ-MM @returns {{ jeEinteilung: number, jePerson: number }}
 */
export function planbefundAufwandMonat(m, ym) {
  const maxLage = maxNachtFolgeLage(m && m.einstellungen ? m.einstellungen.maxNachtFolge : undefined);
  const nacht = 2 * ((maxLage.gueltig ? /** @type {number} */ (maxLage.wert) : 0) + 1);
  const jahr = ym.slice(0, 4);
  const kosten = new Map();
  let groesste = 0;
  for (let d = `${ym}-01`; d.slice(0, 7) === ym; d = addDays(d, 1)) {
    let summe = 0;
    for (const [f, l] of monateUm(d)) { if (!kosten.has(f)) kosten.set(f, ersatzAufwandAnsicht(m, f, l)); summe += kosten.get(f); }
    groesste = Math.max(groesste, summe);
  }
  return { jeEinteilung: nacht + 2 * ERSATZ_WEITE_FEIERTAG + groesste,
    jePerson: 2 * tageZwischen(`${jahr}-01-01`, `${jahr}-12-31`) + [...kosten.values()].reduce((x, y) => x + y, 0) };
}

/**
 * Planbefunde, die eine Einteilung NEU auslöst (Betreiberentscheidung 26.11. Variante A, WP-I5/I7; Reviews #579/#584 B-1, #588): die drei
 * Regeln aus der Planprüfung, die hindernisBefunde nicht kennt, Stand davor gegen Stand mit der Einteilung, in beide Richtungen um d:
 * - `nachtfolge` (betrieblich, Einstellung `maxNachtFolge`): nur wenn d neu ein Nachtdienst ist. Ist der Lauf von Nachtdiensten durch d
 *   danach länger als `maxNachtFolge`, lehnt die Einteilung ab — auch wenn er schon vorher zu lang war (Verlängerung, beide Richtungen;
 *   wie `folge` in hindernisBefunde). Ein zu langer Lauf an anderer Stelle sperrt nicht. Grenze keine ganze Zahl ≥ 1: nicht bewertbar.
 * - `sonntagsfrei` (§ 11 Abs. 1, gesetzlich): nur wenn d ein Sonntag ist und neu gearbeitet wird. Bilanz des ganzen Kalenderjahrs
 *   (sonntagsfreiBefund über das Jahr: jeder geplante Sonntag zählt); weniger als 15 freie Sonntage danach lehnt ab, auch wenn es davor
 *   schon so war.
 * - `ersatzruhe` (§ 11 Abs. 3, gesetzlich): nur wenn an d neu gearbeitet wird und d ein Sonn- oder Feiertag ist oder ein gearbeiteter
 *   Sonntag in ± 13 bzw. Feiertag in ± 55 Tagen d als Ersatzruhetag brauchen kann (sonst liest keine Zuordnung d). Dann für JEDE
 *   Monatsansicht, deren Rechnung d lesen kann (Monat ± 111), genau die Rechnung der Prüfansicht (ersatzruheBefunde Monatsanfang …
 *   Monatsende) vorher und nachher; ein Befund, den es in einer dieser Ansichten vorher nicht gab, lehnt ab. Alle anderen Monatsansichten
 *   lesen d nicht und bleiben gleich. Ansichten mit anderem Schnitt (z. B. 14 Tage) rechnen die Ersatzruhe je Kalendermonat
 *   (pruefen → ersatzruheMonatsweise, WP-I7 Teil 5) und sind damit abgedeckt. Bundesland
 *   unbekannt (Feiertage nicht bestimmbar): nicht bewertbar.
 * Nicht bewertbar ⇒ abgelehnt (ohne Rechenarbeit, ohne Aufwand). Aufwand in Personentagen (Tage, die eine Regel betrachtet), als
 * Obergrenze VOR der Arbeit über `leisten(k)` angemeldet (false = Budget leer ⇒ "aufwand"): Nachtlauf 2 · (maxNachtFolge + 1),
 * Jahresbilanz zweimal die Tage des Jahres (Suche des letzten Sonntags und Zählung, Review #588), Auslöseprüfung der Ersatzruhe 110, Ersatzruhe je Ansicht und Stand ersatzAufwandAnsicht. Ohne neuen
 * Nacht- oder Arbeitstag an d keine Arbeit und kein Aufwand. `stand` (wahlweise): der Stand mit der Einteilung; sonst der Stand davor mit
 * der Abweichung p|d = da. Der Stand danach unterscheidet sich für p nur am Tag d (eine Einteilung; Posten wirken nur am selben Tag).
 * `merk` (wahlweise, Zwischenergebnisse des Aufrufers; ändert nie das Ergebnis, nur die Rechenarbeit):
 * - `arbeitVorher(t)`: „arbeitet p am Tag t auf dem Stand davor“ — MUSS für jeden Tag denselben Wert liefern wie
 *   sonntagsArbeit(vorher, p)(t). Der Planer hält diese Werte je Tag über viele Stände (ein Stand unterscheidet sich vom vorigen nur an
 *   einem Tag), statt sie für jeden Kandidaten über das ganze Jahr neu zu lesen.
 * - `alt`: Map Monatsansicht → Tage mit Ersatzruhe-Befund auf dem Stand DAVOR. Nur zulässig, solange sich die Arbeitstage der Person
 *   gegenüber dem Stand, auf dem der Speicher gefüllt wurde, nicht geändert haben (der Aufrufer verwirft ihn sonst). Was dort liegt,
 *   wird nicht neu gerechnet und nicht angemeldet.
 * - `neuAus`: Map, in die die Rechnung die Tage mit Ersatzruhe-Befund auf dem Stand MIT der Einteilung je Monatsansicht ablegt (nur
 *   Ausgabe). Wird die Einteilung danach gesetzt, sind das die `alt`-Werte der Person auf dem neuen Stand.
 * - `neu`: { ersatz: Map, sonntag: Map } — Ergebnisse auf dem Stand MIT der Einteilung (Ersatzruhe je Monatsansicht, Jahresbilanz der
 *   Sonntage je Jahr). Nur zulässig, wenn alle Aufrufe mit demselben Speicher dieselbe Person auf demselben Stand `stand` prüfen
 *   (Nachprüfung: jede Einteilung der Person gegen den fertigen Plan). Was dort schon liegt, wird nicht neu gerechnet und nicht
 *   angemeldet.
 * @param {any} vorher @param {any} p @param {string} d @param {any} da @param {(k: number) => boolean} leisten @param {any} [stand]
 * @param {{ arbeitVorher?: (t: string) => boolean, alt?: Map<string, Set<string>>, neuAus?: Map<string, Set<string>>, neu?: { ersatz: Map<string, { datum: string, text: string }[]>, sonntag: Map<string, any> } }} [merk]
 * @returns {null | "aufwand" | { tag: string, regel: string, text: string }}
 */
export function planbefundeNeu(vorher, p, d, da, leisten, stand, merk) {
  const daById = daByIdFuer(vorher);
  const hatPosten = memo(vorher, "pfHatPosten", () => Array.isArray(vorher.dienstarten) && vorher.dienstarten.some((y) => y && y.posten));
  /* Ohne Posten und ohne explizites `stand` muss `vorher.abweichungen` NIEMALS kopiert werden:
     sonntagsfreiBefund und ersatzruheBefunde lesen ausschließlich die übergebene Prädikatfunktion `aN`. */
  const ohneKopie = !stand && !hatPosten;
  const neu = ohneKopie ? vorher : (stand || { ...vorher, abweichungen: { ...vorher.abweichungen, [`${p.id}|${d}`]: da.id } });
  const nachtAm = (st, t) => { const id = personTag(st, p, t).dienstId; return istNachtdienst(st, id ? daById.get(id) || null : null); };
  const nachtAmVorher = (t) => nachtAm(vorher, t);
  const mNeu = merk && merk.neu ? merk.neu : null;
  /* Alle Tage außer d aus dem Stand davor (dessen Zwischenspeicher, z. B. die Postenbesetzung, gilt; sonst rechnete jeder Kandidat sie
     für jeden Tag neu). */
  const aV = merk && merk.arbeitVorher ? merk.arbeitVorher : sonntagsArbeit(vorher, p);
  let aNd, nachtNeu;
  if (ohneKopie) {
    const tV = personTag(vorher, p, d);
    const aktivD = tV.quelle !== "extern" && tV.quelle !== "entwurf" && !tV.abwesenheit;
    aNd = aktivD && !!da && da.form !== "ruf";
    nachtNeu = aktivD && istNachtdienst(vorher, da) && !nachtAmVorher(d);
  } else {
    const idNeu = personTag(neu, p, d).dienstId;
    aNd = sonntagsArbeit(neu, p)(d);
    nachtNeu = istNachtdienst(neu, idNeu ? daById.get(idNeu) || null : null) && !nachtAmVorher(d);
  }
  const aN = (t) => (t === d ? aNd : aV(t));
  const aVNr = typeof /** @type {any} */ (aV).nr === "function" ? /** @type {any} */ (aV).nr : null;
  const dNrBase = aVNr ? tagNr(d) : NaN;
  if (aVNr && Number.isInteger(dNrBase)) {
    aN.nr = (n) => (n === dNrBase ? aNd : aVNr(n));
  }
  const arbeitNeu = aNd && !aV(d);
  const sonntag = arbeitNeu && dow(d) === 6;
  /* Nicht bewertbar: nie bestanden (inkl. Obergrenze gegen DoS/Infinity). */
  const maxLage = maxNachtFolgeLage(vorher && vorher.einstellungen ? vorher.einstellungen.maxNachtFolge : undefined);
  if (nachtNeu && !maxLage.gueltig)
    return { tag: d, regel: "nachtfolge", text: "Grenze für Nachtdienste in Folge ungültig oder leer (nicht bewertbar)" };
  const max = /** @type {number} */ (maxLage.wert);
  if (arbeitNeu && !LAENDER_KENNUNG.has(landFuerEinheit(vorher, einheitAm(p, d))))
    return { tag: d, regel: "ersatzruhe", text: "Bundesland unbekannt: Feiertage und Ersatzruhetage nicht bewertbar" };
  const jahr = d.slice(0, 4);
  const sonntagFertig = sonntag && !!mNeu && mNeu.sonntag.has(jahr);
  const k = (nachtNeu ? 2 * (max + 1) : 0) + (sonntag && !sonntagFertig ? 2 * tageZwischen(`${jahr}-01-01`, `${jahr}-12-31`) : 0) + (arbeitNeu ? 2 * ERSATZ_WEITE_FEIERTAG : 0);
  if (!k) return null;
  if (!leisten(k)) return "aufwand";
  if (nachtNeu) {
    /* Lauf durch d: je Seite höchstens max + 1 Tage (dann steht „zu lang“ fest). */
    let lauf = 1, voll = false;
    const dNrN = tagNr(d);
    for (const s of [-1, 1]) {
      let i = 1;
      for (; i <= max + 1 && nachtAmVorher(Number.isInteger(dNrN) ? tagAus(dNrN + s * i) : addDays(d, s * i)); i++) lauf++;
      if (i > max + 1) voll = true;
    }
    if (lauf > max)
      return { tag: d, regel: "nachtfolge", text: `${voll ? "mehr als " : ""}${voll ? max + 1 : lauf} Nachtdienste in Folge, Grenzwert ${max}` };
  }
  if (sonntag) {
    const b = sonntagFertig ? mNeu.sonntag.get(jahr) : sonntagsfreiBefund(neu, p, `${jahr}-01-01`, `${jahr}-12-31`, aN).befund;
    if (mNeu && !sonntagFertig) mNeu.sonntag.set(jahr, b);
    if (b) return { tag: d, regel: "sonntagsfrei", text: b.text };
  }
  if (!arbeitNeu) return null;
  const einLand = memo(vorher, "pfEinLand", () => {
    const l0 = vorher && vorher.bundesland;
    if (!Array.isArray(vorher && vorher.standorte) || vorher.standorte.length === 0) return l0 || null;
    for (const s of vorher.standorte) if (s && s.bundesland && s.bundesland !== l0) return null;
    return l0 || null;
  });
  const dNr = einLand ? tagNr(d) : NaN;
  let claimNrs = null;
  if (einLand && Number.isInteger(dNr)) {
    const minNr = dNr - ERSATZ_WEITE_FEIERTAG;
    const maxNr = dNr + ERSATZ_WEITE_FEIERTAG;
    const minStr = tagAus(minNr);
    const maxStr = tagAus(maxNr);
    const y1 = (minStr.charCodeAt(0) - 48) * 1000 + (minStr.charCodeAt(1) - 48) * 100 + (minStr.charCodeAt(2) - 48) * 10 + (minStr.charCodeAt(3) - 48);
    const y2 = (maxStr.charCodeAt(0) - 48) * 1000 + (maxStr.charCodeAt(1) - 48) * 100 + (maxStr.charCodeAt(2) - 48) * 10 + (maxStr.charCodeAt(3) - 48);
    const ft1 = feiertage(y1, einLand);
    const ft2 = y2 !== y1 ? feiertage(y2, einLand) : null;
    claimNrs = [];
    if (sonntag || !!ft1[d] || (ft2 && !!ft2[d])) claimNrs.push(dNr);
    const sStart = dNr - ERSATZ_WEITE_SONNTAG;
    const sRem = (6 - ((((sStart + 3) % 7) + 7) % 7) + 7) % 7;
    for (let c = sStart + sRem; c <= dNr + ERSATZ_WEITE_SONNTAG; c += 7) {
      if (c !== dNr && (aVNr ? aVNr(c) : aV(tagAus(c)))) claimNrs.push(c);
    }
    const fKeys = ft2 ? [...Object.keys(ft1), ...Object.keys(ft2)] : Object.keys(ft1);
    for (let fi = 0; fi < fKeys.length; fi++) {
      const hStr = fKeys[fi];
      const hNr = tagNr(hStr);
      if (hNr !== dNr && hNr >= minNr && hNr <= maxNr && (aVNr ? aVNr(hNr) : aV(hStr))) claimNrs.push(hNr);
    }
    if (claimNrs.length === 0) return null;
  } else {
    let ersatz = sonntag || !!feiertagFuer(vorher, d, p);
    for (let i = -ERSATZ_WEITE_FEIERTAG; i <= ERSATZ_WEITE_FEIERTAG && !ersatz; i++) {
      if (!i) continue;
      const t = addDays(d, i);
      if (((dow(t) === 6 && Math.abs(i) <= ERSATZ_WEITE_SONNTAG) || feiertagFuer(vorher, t, p)) && aV(t)) ersatz = true;
    }
    if (!ersatz) return null;
  }
  const ansichten = monateUm(d);
  const mAlt = merk && merk.alt ? merk.alt : null;
  const zielAnsichten = claimNrs === null ? ansichten : ansichten.filter(([f, l]) => {
    const wVon = tagNr(f) - ERSATZ_RAND;
    const wBis = tagNr(l) + ERSATZ_RAND;
    for (let ci = 0; ci < claimNrs.length; ci++) {
      const c = claimNrs[ci];
      if (c >= wVon && c <= wBis) return true;
    }
    if (merk && merk.neuAus && mAlt && mAlt.has(f)) merk.neuAus.set(f, mAlt.get(f));
    return false;
  });
  if (!zielAnsichten.length) return null;
  if (!leisten(zielAnsichten.reduce((s, [f, l]) => s + ((mNeu && mNeu.ersatz.has(f) ? 0 : 1) + (mAlt && mAlt.has(f) ? 0 : 1)) * ersatzAufwandAnsicht(vorher, f, l), 0))) return "aufwand";
  for (const [f, l] of zielAnsichten) {
    let alt = mAlt ? mAlt.get(f) : undefined;
    if (!alt) {
      const altListe = ersatzruheBefunde(vorher, p, f, l, aV);
      alt = altListe.length ? new Set(altListe.map((b) => b.datum)) : EMPTY_DATUM_SET;
      if (mAlt) mAlt.set(f, alt);
    }
    let liste = mNeu ? mNeu.ersatz.get(f) : undefined;
    if (!liste) { liste = ersatzruheBefunde(neu, p, f, l, aN); if (mNeu) mNeu.ersatz.set(f, liste); }
    if (merk && merk.neuAus) merk.neuAus.set(f, liste.length ? new Set(liste.map((b) => b.datum)) : EMPTY_DATUM_SET);
    const n = liste.find((b) => !alt.has(b.datum));
    if (n) return { tag: n.datum, regel: "ersatzruhe", text: n.text };
  }
  return null;
}

/** Erstellt einmaligen Schnappschuss-Index für schnelle wiederholte ersatzZaehlen()-Läufe (z. B. belastbarkeit). */
export function erstelleErsatzIndex(m) {
  const abwMap = m && m.abweichungen;
  const abwByPerson = new Map();
  if (abwMap && typeof abwMap === "object") {
    for (const k in abwMap) {
      if (!Object.prototype.hasOwnProperty.call(abwMap, k)) continue;
      const sep = k.lastIndexOf("|");
      if (sep <= 0) continue;
      const pid = k.slice(0, sep);
      const tag = k.slice(sep + 1);
      let pm = abwByPerson.get(pid);
      if (!pm) { pm = new Map(); abwByPerson.set(pid, pm); }
      pm.set(tag, abwMap[k]);
    }
  }
  const absByPerson = new Map();
  const abws = Array.isArray(m && m.abwesenheiten) ? m.abwesenheiten : [];
  for (let i = 0; i < abws.length; i += 1) {
    const a = abws[i];
    if (!a) continue;
    let l = absByPerson.get(a.personId);
    if (!l) { l = []; absByPerson.set(a.personId, l); }
    l.push(a);
  }
  const hatPosten = Array.isArray(m && m.dienstarten) && m.dienstarten.some((x) => x && x.posten && x.quelle);
  const hatFolge = !!(m && m.zyklus && Array.isArray(m.zyklus.tage) && m.zyklus.tage.length && typeof m.anker === "string");
  const rw = m && m.einstellungen && m.einstellungen.regelwerte;
  const hatBranchenRegelwerte = !!(rw && typeof rw === "object" && Object.keys(rw).length > 0);
  const hatVorgaben = vorgabenUeberGrenze(m).wirkend > 0;
  const sicht = (m && m.sichtEntwuerfe) || null;
  const anh = anheftungenLesen(m);
  const daById = daByIdFuer(m);
  return { abwByPerson, absByPerson, hatPosten, hatFolge, hatBranchenRegelwerte, hatVorgaben, sicht, anh, daById,
    hatFreeze: !!(m && m.istEingefroren && typeof m.istEingefroren === "object" && Object.keys(m.istEingefroren).length > 0) };
}

export function ersatzZaehlen(m, d, dienstId, opt) {
  const vorgabenBudget = (opt && opt.vorgabenBudget) || neuesVorgabenBudget();
  const vorgabenAutomatisch = !!(opt && opt.vorgabenAutomatisch);
  const nachtraege = (opt && opt.nachtraege) || undefined;
  const idx = (opt && (opt.idx || opt.ersatzIndex)) || null;
  const da = idx ? idx.daById.get(dienstId) : m.dienstarten.find((x) => x.id === dienstId);
  if (!da) return 0;
  const anh = idx ? idx.anh : anheftungenLesen(m);
  const rw = !idx && m.einstellungen && m.einstellungen.regelwerte;
  const hatBranchenRegelwerte = idx ? idx.hatBranchenRegelwerte : !!(rw && typeof rw === "object" && Object.keys(rw).length > 0);
  const hatVorgaben = idx ? idx.hatVorgaben : vorgabenUeberGrenze(m).wirkend > 0;
  const hatPosten = idx ? idx.hatPosten : (Array.isArray(m.dienstarten) && m.dienstarten.some((x) => x && x.posten && x.quelle));
  const sicht = idx ? idx.sicht : (m.sichtEntwuerfe || null);
  const hatFreeze = idx ? idx.hatFreeze : !!(m && m.istEingefroren && typeof m.istEingefroren === "object" && Object.keys(m.istEingefroren).length > 0);
  const abwByPerson = idx ? idx.abwByPerson : null;
  const absByPerson = idx ? idx.absByPerson : null;
  const hatWirkung = schichtmodellWirkungAm(d, m);
  const mfLage = maxFolgeLage(m && m.einstellungen ? m.einstellungen.maxFolge : undefined);
  if (!mfLage.gueltig) return 0; // fail-closed: ohne gültige Folgengrenze keine zulässigen Ersatzpersonen
  const maxFolge = /** @type {number} */ (mfLage.wert);
  const personenListe = m.personen;
  const vorTage = new Array(maxFolge + 1);
  for (let k = 0; k <= maxFolge; k += 1) vorTage[k] = addDays(d, -(k + 1));
  const dienstAmPerson = (x, t) => personTag(m, x, t).dienstId || null;
  const alleinOhnePartner = (x, t, daId) => {
    const b = besetzung(m, t)[daId];
    return !(b ? b.personen : []).some((y) => y.id !== x.id && !einschr(y).keinAlleindienst);
  };
  const eingefroren = hatFreeze ? (x, t) => eingefrorenerTag(m, x, t) !== undefined : () => false;
  const heuteTag = opt && istIsoTagGueltig(opt.heuteTag) ? opt.heuteTag : heute();
  const wt = dow(d);
  let anzahl = 0;
  for (let i = 0; i < personenListe.length; i += 1) {
    const p = personenListe[i];
    const pid = String(p.id);
    const abwVonP = abwByPerson ? (abwByPerson.get(pid) || null) : null;
    const hatZug = Array.isArray(p.zugehoerigkeit) && p.zugehoerigkeit.length > 0;
    const kannFast = !!(abwByPerson && !hatPosten && !hatWirkung && !sicht && !hatZug && !p.sichtEntwuerfe);
    if (kannFast) {
      if (p.imSchichtdienst === false) continue;
      if (anheftungSperrt(anh, p.id, d)) continue;
      if (!imDienst(p, d)) continue;
      const pAbs = absByPerson.get(p.id);
      if (pAbs) {
        let abwesend = false;
        for (let aIdx = 0; aIdx < pAbs.length; aIdx += 1) {
          const a = pAbs[aIdx];
          if (a.von <= d && a.bis >= d) { abwesend = true; break; }
        }
        if (abwesend) continue;
      }
      if (abwVonP) {
        const ab = abwVonP.get(d);
        if (ab !== undefined && ab !== "-") continue;
      }
      if (!hatVorgaben) {
        if (!verfuegbarFuer(p, d, da)) continue;
        const tz = p.teilzeit;
        if (tz && tz.aktiv && tz.modus === "wochentage" && !(tz.wochentage || []).includes(wt)) continue;
        if (abwVonP) {
          let lauf = 0;
          for (let k = 0; k <= maxFolge; k += 1) {
            const ab = abwVonP.get(vorTage[k]);
            if (ab !== undefined && ab !== "-") lauf += 1; else break;
          }
          if (lauf >= maxFolge) continue;
        }
        const fastDienstAm = (_x, t) => {
          if (!abwVonP) return null;
          const ab = abwVonP.get(t);
          if (ab === undefined || ab === "-") return null;
          if (pAbs) {
            for (let aIdx = 0; aIdx < pAbs.length; aIdx += 1) {
              const a = pAbs[aIdx];
              if (a.von <= t && a.bis >= t) return null;
            }
          }
          return ab;
        };
        const fachOpt = {
          dienstAm: fastDienstAm,
          alleinOhnePartner,
          heute: heuteTag,
          eingefroren,
          ...(hatBranchenRegelwerte ? { branchen: { personenImDienst: (t, daId) => {
            const l = ((besetzung(m, t) || {})[daId] || { personen: [] }).personen;
            return l.some((y) => y.id === p.id) ? l : [...l, p];
          }, ...(nachtraege ? { nachtraege } : {}) } } : {}),
        };
        const fach = einteilungsBefunde(m, p, da, d, fachOpt);
        let blockiert = false;
        for (let j = 0; j < fach.length; j += 1) {
          if (hindertVorschlag(fach[j])) { blockiert = true; break; }
        }
        if (!blockiert) anzahl += 1;
        continue;
      }
    }
    if (personTag(m, p, d).dienstId) continue;
    if (!hatVorgaben) {
      if (p.imSchichtdienst === false) continue;
      if (anheftungSperrt(anh, p.id, d)) continue;
      if (!imDienst(p, d)) continue;
      if (abwesenheitAm(m, p.id, d)) continue;
      if (!verfuegbarFuer(p, d, da)) continue;
      const tz = p.teilzeit;
      if (tz && tz.aktiv && tz.modus === "wochentage" && !(tz.wochentage || []).includes(wt)) continue;
      let lauf = 0;
      for (let k = 0; k <= maxFolge; k += 1) {
        if (personTag(m, p, vorTage[k]).dienstId) lauf += 1; else break;
      }
      if (lauf >= maxFolge) continue;
      const fachOpt = {
        dienstAm: dienstAmPerson,
        alleinOhnePartner,
        heute: heuteTag,
        eingefroren,
        ...(hatBranchenRegelwerte ? { branchen: { personenImDienst: (t, daId) => {
          const l = ((besetzung(m, t) || {})[daId] || { personen: [] }).personen;
          return l.some((y) => y.id === p.id) ? l : [...l, p];
        }, ...(nachtraege ? { nachtraege } : {}) } } : {}),
      };
      const fach = einteilungsBefunde(m, p, da, d, fachOpt);
      let blockiert = false;
      for (let j = 0; j < fach.length; j += 1) {
        if (hindertVorschlag(fach[j])) { blockiert = true; break; }
      }
      if (!blockiert) anzahl += 1;
      continue;
    }
    const bef = hindernisBefunde(m, p, d, da, { vorgabenBudget, vorgabenAutomatisch, nachtraege, heuteTag, daById: idx ? idx.daById : daByIdFuer(m) });
    if (bef.some(hindertVorschlag)) continue;
    if (anheftungSperrt(anh, p.id, d)) continue;
    if (p.imSchichtdienst === false) continue;
    anzahl += 1;
  }
  return anzahl;
}

/**
 * Ersatzsuche für einen unterbesetzten Dienst.
 * Sortiert nach Eignung: Qualifikation, Stundenkonto im Minus, Belastungsausgleich.
 */
export function ersatzVorschlaege(m, d, dienstId, ctx, opt) {
  /* WP-I5: ein Budget je äußerem Einstieg — wer eines übergibt (opt oder ctx), bekommt kein neues; sonst eines für alle Personen dieser Suche. */
  const vorgabenBudget = (opt && opt.vorgabenBudget) || (ctx && ctx.vorgabenBudget) || neuesVorgabenBudget();
  const vorgabenAutomatisch = !!((opt && opt.vorgabenAutomatisch) || (ctx && ctx.vorgabenAutomatisch));
  const nachtraege = (opt && opt.nachtraege) || (ctx && ctx.nachtraege) || undefined;   // W94: wie hindernisBefunde
  if (!m || !Array.isArray(m.dienstarten)) return [];
  const daByIdOpt = (opt && opt.daById) || (ctx && ctx.daById) || daByIdFuer(m);
  const da = daByIdOpt.get(dienstId);
  if (!da) return [];
  const ym = d.slice(0, 7);
  const b = besetzung(m, d)[dienstId];
  const fehlendeQuals = (b.qual || []).filter((q) => !q.ok).map((q) => q.qid);
  const jahr = Number(d.slice(0, 4));
  let einspruengeJe = ctx && ctx.einspruenge ? ctx.einspruenge : null;
  if (!einspruengeJe) {
    einspruengeJe = {};
    for (const e of m.einspruenge || []) einspruengeJe[e.personId] = (einspruengeJe[e.personId] || 0) + 1;
  }
  const mittel = ctx && typeof ctx.mittelEinspruenge === "number"
    ? ctx.mittelEinspruenge
    : (m.personen.length ? (m.einspruenge || []).length / m.personen.length : 0);
  let qualById = (opt && opt.qualById) || (ctx && ctx.qualById) || null;
  if (!qualById) {
    qualById = new Map();
    if (Array.isArray(m.qualifikationen)) {
      for (let i = 0; i < m.qualifikationen.length; i += 1) {
        const q = m.qualifikationen[i];
        if (q && !qualById.has(q.id)) qualById.set(q.id, q);
      }
    }
  }
  const istNachtDa = nachtAnteil(da, m.einstellungen) >= nachtschwelle(m.einstellungen);
  const wirkungAn = schichtmodellWirkungAm(d, m);
  // Einmalige O(E + D + A)-Vorab-Indizes für den gesamten Lauf (vermeidet O(P × E) / O(P × A)).
  const bdIndex = (opt && opt.bdIndex) || (m && m.bereitschaft && typeof m.bereitschaft === "object" ? bereitschaftIndex(m) : null);
  const daById = daByIdOpt;
  // Bewertet wird der Abstand zum Median, nicht der absolute Kontostand.
  // Sonst wirkt ein systematischer Überhang auf alle gleich und die Reihung wird beliebig.
  let median, nachtMittel, kontenMap = null, nachtMap = null, kontoOpt = undefined;
  if (ctx) { median = ctx.median; nachtMittel = ctx.nachtMittel; }
  else {
    const abwMonate = new Set();
    const abMap = m && m.abweichungen;
    if (abMap && typeof abMap === "object") {
      for (const k in abMap) {
        if (!Object.prototype.hasOwnProperty.call(abMap, k)) continue;
        const sep = k.lastIndexOf("|");
        if (sep > 0) abwMonate.add(k.slice(0, sep + 8));
      }
    }
    const erfMonate = new Set();
    const erfMap = m && m.erfassung;
    if (erfMap && typeof erfMap === "object") {
      for (const k in erfMap) {
        if (!Object.prototype.hasOwnProperty.call(erfMap, k)) continue;
        const sep = k.lastIndexOf("|");
        if (sep > 0) erfMonate.add(k.slice(0, sep + 8));
      }
    }
    kontoOpt = { abwMonate, erfMonate };
    kontenMap = new Map();
    nachtMap = new Map();
    const konten = [];
    let nachtSum = 0, nachtCount = 0;
    for (let i = 0; i < m.personen.length; i += 1) {
      const x = m.personen[i];
      if (!imDienst(x, d)) continue;
      const kn = kontoUndNacht(m, x, ym, jahr, kontoOpt);
      const k = kn.kto;
      kontenMap.set(x.id, k);
      if (k !== null) konten.push(k);
      const nj = kn.nacht !== null ? kn.nacht : nachtJahr(m, x, jahr, kontoOpt).anzahl;
      nachtMap.set(x.id, nj);
      if (nj !== null) { nachtSum += nj; nachtCount++; }
    }
    konten.sort((a, b2) => a - b2);
    median = konten.length ? konten[Math.floor(konten.length / 2)] : 0;
    nachtMittel = nachtCount ? nachtSum / nachtCount : 0;
  }

  /* Einmal prüfen (WP-11): was ab „Achtung" wiegt, hindert; Hinweise (nicht bewertbar) stehen bei den Gründen.
     Geprüft und bei Gleichstand gereiht in stabiler Reihenfolge der Personenkennung (kein Array-Order-Bias, § 6.3). */
  /* Anheften (WP-I7 Teil 6): an einem angehefteten Tag (auch „frei“) schlägt die Suche die Person nicht vor — die Automatik (planeMonat,
     Planer) setzt dort nichts; unlesbare Karte: niemand (fail closed, anheften.mjs). Eine manuelle Änderung hebt die Anheftung auf (Server). */
  const anh = (opt && opt.anh) || (ctx && ctx.anh) || anheftungenLesen(m);
  const heuteTag = (opt && istIsoTagGueltig(opt.heuteTag) ? opt.heuteTag : null) || (ctx && istIsoTagGueltig(ctx.heuteTag) ? ctx.heuteTag : null) || heute();
  const out = [];
  const branchenVorab = (opt && opt.branchenVorab) || (ctx && ctx.branchenVorab) || {
    bdIndexByM: bdIndex ? new WeakMap([[m, bdIndex]]) : new WeakMap(),
    rotationByM: new WeakMap(),
    pflegeIdxByM: new WeakMap(),
    anlagenIdxByM: new WeakMap(),
    anlagenBedarfByMD: new WeakMap(),
    maschinenIdxByM: new WeakMap(),
    aktivByM: new WeakMap(),
  };
  if (bdIndex && branchenVorab.bdIndexByM && !branchenVorab.bdIndexByM.has(m)) branchenVorab.bdIndexByM.set(m, bdIndex);
  /** @type {any} */
  const befOpt = { vorgabenBudget, vorgabenAutomatisch, nachtraege, bdIndex, daById, branchenVorab };
  if (heuteTag) befOpt.heuteTag = heuteTag;
  const aktivErsatz = branchenVorab.aktivByM ? (branchenVorab.aktivByM.get(m) || null) : null;
  const personenListe = ctx && Array.isArray(ctx.personenSortiert) && ctx.personenSortiert.length === m.personen.length
    ? ctx.personenSortiert
    : [...m.personen].sort((a, b2) => (String(a.id) < String(b2.id) ? -1 : String(a.id) > String(b2.id) ? 1 : 0));
  for (const p of personenListe) {
    const t = personTag(m, p, d);
    if (t.dienstId) continue;                      // hat bereits Dienst
    const bef = hindernisBefunde(m, p, d, da, befOpt);
    const g = [];
    let ruheGeteilt = false;
    let befHinweise = null;
    for (let bi = 0; bi < bef.length; bi += 1) {
      const b = bef[bi];
      const rg = istRuheGeteilt(b);
      if (rg) ruheGeteilt = true;
      if (stufeRang(b.stufe) >= 2 || rg) g.push(b.text);
      else if (b.stufe === "hinweis") {
        if (!befHinweise) befHinweise = [];
        befHinweise.push(`Hinweis: ${b.text}`);
      }
    }
    if (anheftungSperrt(anh, p.id, d)) g.push(anh.ok ? "Einteilung an diesem Tag angeheftet" : "Anheftungen nicht lesbar");
    /* Befund 8 (W1-Livelauf, 2026-12-03): Wer nicht im Schichtdienst ist (Organisationsleitung, Planung, Betriebsrat …), wird nicht
       vorgeschlagen — wie in offene-schichten, planhilfen, Mehrfachplanung. Damit setzen planeMonat, Planer und Verbessern ihn nicht;
       von Hand eintragen bleibt möglich. Ohne Angabe (Altbestand) gilt wie überall: im Schichtdienst. */
    if (p.imSchichtdienst === false) g.push("nicht im Schichtdienst");
    const kto = ctx ? (ctx.konten.has(p.id) ? ctx.konten.get(p.id) : 0) : (kontenMap && kontenMap.has(p.id) ? kontenMap.get(p.id) : kontoPrognose(m, p, ym, kontoOpt));
    const eigene = ctx ? (ctx.einspruenge[p.id] || 0) : (einspruengeJe[p.id] || 0);
    const passendeQuals = fehlendeQuals.length ? fehlendeQuals.filter((q) => fpQualGueltig(m, p, q, heuteTag)) : [];
    const gruende = [];
    let punkte = 0;
    // Abgelaufene Nachweise senken die Eignung deutlich
    let abgelaufenCount = 0;
    const pQuals = Array.isArray(p.qualifikationen) ? p.qualifikationen : [];
    for (let qi = 0; qi < pQuals.length; qi += 1) {
      if (fpNachweisStand(m, p, pQuals[qi], heuteTag).stand === "abgelaufen") abgelaufenCount++;
    }
    if (abgelaufenCount) { punkte -= 25 * abgelaufenCount;
      gruende.push(`${abgelaufenCount} Nachweis abgelaufen`); }
    if (passendeQuals.length) { punkte += 45 * passendeQuals.length;
      gruende.push(`bringt ${passendeQuals.map((q) => (qualById.get(q) || {}).kurz).join(", ")}`); }
    /* W11/P0-C: Additives Ranking aus Branchenmodul-Qualifikationen (Pflege, Maschine, Posten, Funktionsbereich). */
    const modQual = modulQualScore(m, p, d, da, { qualGueltig: fpQualGueltig, heute: heuteTag, aktiv: aktivErsatz });
    if (modQual.punkte) { punkte += modQual.punkte; for (const mg of modQual.gruende) gruende.push(mg); }
    /* Ohne Ist-Daten (Rollenschutz) gibt es kein Konto — dann keine Aussage dazu. */
    const relKto = typeof kto === "number" && Number.isFinite(kto) && Number.isFinite(median) ? kto - median : null;
    if (relKto === null) gruende.push("Stundenkonto nicht verfügbar");
    else if (relKto < -3) { punkte += Math.min(30, -relKto * 2); gruende.push(`${n1(Math.abs(relKto))} h unter dem Mittel`); }
    else if (relKto > 3) { punkte -= Math.min(28, relKto * 2); gruende.push(`${n1(relKto)} h über dem Mittel`); }
    else gruende.push("Stundenkonto im Mittel");
    if (eigene < mittel - .5) { punkte += 14; gruende.push("selten eingesprungen"); }
    else if (eigene > mittel + .5) { punkte -= 12; gruende.push(`${eigene}× eingesprungen`); }
    if (p.springer) { punkte += 28; gruende.push("Springerpool"); }
    else {
      const eid = einheitAm(p, d);
      /* IMP-6 Planwirkung (Vorgabe aus): die Folge des zugeordneten Modells; aus wörtlich wie bisher (schichtfolgeAm).
         Review #429 Hinweis 3: An Tagen ohne eindeutiges Modell (Lücke nach Q5, Überschneidung, ungültige Zuordnung)
         gilt weder „hätte regulär frei“ noch „in der Dienstphase“ — beides wäre eine Aussage über eine Folge, die es an
         diesem Tag nicht gibt. Neutral: keine Punkte, der Grund wird genannt (die Planung entscheidet). */
      const lage = wirkungAn ? schichtmodellLageAm(m, p, d) : null;   // vor dem Stichtag (P2-27): wie AUS
      /* W71 P6 (7), P2-30 B: Teilrollen rechnen nicht selbst; die Lage-Art kommt vom Server (schichtfolgeServer). Dieselben Regeln wie
         bei vollen Rollen: kein Modell und Klärung neutral; „offen“ (außerhalb des Fensters) ebenso — nie „in der Dienstphase“. */
      const teilLage = lage ? null : schichtmodellLageTeilrolle(p, d);
      if (lage && (lage.art === "keine" || lage.art === "uneindeutig" || lage.art === "ungueltig"))
        gruende.push(lage.art === "keine" ? "kein Schichtmodell an diesem Tag" : "Schichtmodell unklar (Klärung)");
      else if (teilLage)
        gruende.push(teilLage === "keine" ? "kein Schichtmodell an diesem Tag" : teilLage === "klaerung" ? "Schichtmodell unklar (Klärung)"
          : "Schichtmodell an diesem Tag nicht bekannt");
      else if (schichtfolgeAm(m, p, d, () => eid && einheitDienst(m, eid, d))) { punkte -= 10; gruende.push("hätte regulär frei"); }
      else { punkte += 8; gruende.push("in der Dienstphase"); }
      if (p.teilzeit && p.teilzeit.aktiv) { punkte -= 6; gruende.push("Teilzeit"); }
    }
    const nj = ctx ? (ctx.nachtAnzahl.get(p.id) || 0) : (nachtMap && nachtMap.has(p.id) ? nachtMap.get(p.id) : nachtJahr(m, p, jahr).anzahl);
    if (istNachtDa && nj > nachtMittel + 3) {
      punkte -= 8; gruende.push(`${nj} Nachtdienste im Jahr`); }
    /* Weiche Schutzregeln sind seit WP-11 „Achtung" (oben in g, wie im
       Warndialog); hier nur, was nichts zu bestätigen hat: nicht Bewertbares
       und die Wochenstundengrenze (S2a). Kein Befund steht doppelt. */
    if (befHinweise) for (let hi = 0; hi < befHinweise.length; hi += 1) gruende.push(befHinweise[hi]);
    const grenze = stundengrenzeHinweis(p, da, d, () => wochenStundenGeplant(m, p, d));
    if (grenze) gruende.push(`Hinweis: ${grenze.text}`);
    out.push({ person: p, punkte: Math.round(punkte), gruende, hindernisse: g, moeglich: g.length === 0, ...(ruheGeteilt ? { ruheGeteilt: true } : {}) });
  }
  out.sort((a, b2) => (a.moeglich !== b2.moeglich) ? (a.moeglich ? -1 : 1)
    : (b2.punkte - a.punkte) || (String(a.person.id) < String(b2.person.id) ? -1 : String(a.person.id) > String(b2.person.id) ? 1 : 0));
  return out;
}

/**
 * Nicht-Domino-Folgeprüfung (P0-C § 6.2 & F3): liefert die Regelkennung, wenn die Übernahme von `da` am Tag `d`
 * an späteren Tagen der Person oder in der Bilanz (Dienste in Folge, Nachtfolge, freie Sonntage, Ersatzruhe § 11 ArbZG)
 * einen neuen Befund auslöst; sonst null. `stand`: der gedachte Stand OHNE die Übernahme. Fehler gelten fail-closed als Hindernis.
 * @param {any} stand @param {any} p @param {string} d @param {any} da
 * @returns {string | null}
 */
export function folgeHinderung(stand, p, d, da) {
  if (!stand || typeof stand !== "object") return "nichtPruefbar";
  try {
    const f = folgeVorwaerts(stand, p, d, da, () => true);
    if (f === "aufwand") return "nichtPruefbar";
    if (f) return f.regel === "unbekannt" || /nicht bewertbar/.test(String(f.text || "")) ? "nichtPruefbar" : "folge";
    /** @type {any} */
    const z = planbefundeNeu(stand, p, d, da, () => true);
    return z ? String(z.regel || "nichtPruefbar") : null;
  } catch { return "nichtPruefbar"; }
}

/**
 * W192 (F8, Nachbesserung): Prüfstand der internen Vorgaben über die eingeteilten Dienste eines Zeitraums (Monatskachel „Prüfung“).
 * Rechnet jede Einteilung mit EINEM Vorgaben-Budget (VORGABEN_WIRKUNG_GRENZE.aufwand, wie je Anfrage) und meldet, ob die Bewertung
 * vollständig war: nicht vollständig über der Wirkgrenze (nichtBewertet > 0) oder wenn das Rechenbudget vorher aufgebraucht ist —
 * auch unter 50 Vorgaben. Die Befunde selbst zeigt die Einteilung; hier zählt nur die Vollständigkeit. Rein, Aufwand durch das Budget begrenzt.
 * `opt.aufwand`: kleineres Budget (Prüfungen); `opt.dienstAm`: Dienstkennung je Person und Tag (sonst der Plan).
 * @param {any} m Betrieb @param {string[]} tage
 * @param {{ aufwand?: number, dienstAm?: (p: any, d: string) => any }} [opt]
 * @returns {{ nichtBewertet: number, budgetAus: boolean, vollstaendig: boolean }}
 */
export function vorgabenPruefstandMonat(m, tage, opt = {}) {
  const rechne = () => {
    const ueber = vorgabenUeberGrenze(m);
    const aufwand = Number.isInteger(opt.aufwand) && /** @type {number} */ (opt.aufwand) >= 0 ? opt.aufwand : undefined;
    const budget = neuesVorgabenBudget(aufwand);
    const dienstAm = typeof opt.dienstAm === "function" ? opt.dienstAm : (/** @type {any} */ x, /** @type {string} */ t) => personTag(m, x, t).dienstId || null;
    const abwesendAm = (/** @type {any} */ x, /** @type {string} */ t) => { const ab = abwesenheitAm(m, x.id, t); return ab ? ab.art : null; };
    const da = new Map((Array.isArray(m && m.dienstarten) ? m.dienstarten : []).map((x) => [x.id, x]));
    if (ueber.wirkend > 0) {
      aus: for (const p of Array.isArray(m.personen) ? m.personen : []) {
        if (!p || typeof p !== "object") continue;
        for (const d of tage) {
          const dx = da.get(dienstAm(p, d));
          if (!dx) continue;
          vorgabenBefunde(m, p, d, dx, { dienstAm, einheitAm, abwesendAm, budget });
          if (budget.ausgeschoepft) break aus;
        }
      }
    }
    const nichtBewertet = ueber.nichtBewertet.length;
    return { nichtBewertet, budgetAus: budget.ausgeschoepft === true, vollstaendig: nichtBewertet === 0 && budget.ausgeschoepft !== true };
  };
  if (opt.aufwand !== undefined || opt.dienstAm || !m || typeof m !== "object" || !tage.length) return rechne();
  return memo(m, `vps|${tage[0]}|${tage[tage.length - 1]}|${tage.length}`, rechne);
}
