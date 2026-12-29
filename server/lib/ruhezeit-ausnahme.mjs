/* ==========================================================================
   § 5 Abs. 2 ArbZG — VERKÜRZTE RUHEZEIT NUR MIT ERFÜLLTEN ODER EINGEPLANTEN VORAUSSETZUNGEN
   (Betreiberentscheidungen 12.12.2026, Abschnitt 3, und 12.12.2026 ab 19:00, Abschnitt 2)

   Wortlaut: „Die Dauer der Ruhezeit des Absatzes 1 kann in Krankenhäusern und anderen Einrichtungen zur Behandlung,
   Pflege und Betreuung von Personen, in Gaststätten und anderen Einrichtungen zur Bewirtung und Beherbergung, in
   Verkehrsbetrieben, beim Rundfunk sowie in der Landwirtschaft und in der Tierhaltung um bis zu eine Stunde verkürzt
   werden, wenn jede Verkürzung der Ruhezeit innerhalb eines Kalendermonats oder innerhalb von vier Wochen durch
   Verlängerung einer anderen Ruhezeit auf mindestens zwölf Stunden ausgeglichen wird.“

   Daraus, und nichts darüber hinaus:
   - Bereiche: genau die sechs des Gesetzes (ABS2_BEREICHE). Keine pauschale Zehn-Stunden-Regel für Pflege- oder
     Klinikbetriebe: Die Branche des Betriebs (branchen.mjs) oder ein gebuchtes Modul setzt nichts voraus und schaltet
     nichts frei.
   - Verkürzung höchstens eine Stunde: Ruhe von mindestens 10 h und unter 11 h. Darunter gibt es keine Ausnahme nach
     Absatz 2 (andere Ausnahmen, etwa § 7 ArbZG durch Tarifvertrag, sind hier nicht abgebildet und gelten nicht).
   - Jede Verkürzung braucht ihren eigenen Ausgleich: eine ANDERE Ruhezeit derselben Person von mindestens 12 h; jeder
     Ausgleich zählt für höchstens eine Verkürzung (größtmögliche Zuordnung, abs2Zuordnung).
   - Ausgleichszeitraum: BEIDE Zeiträume des Gesetzes gelten zugleich (Entscheidung 12.12. ab 19:00, Abschnitt 2), der
     für die Verkürzung günstigere zählt. Auslegung (Handbuch, „Verkürzte Ruhezeit“):
       Kalendermonat = derselbe Kalendermonat wie die verkürzte Ruhezeit, Ausgleich davor oder danach;
       vier Wochen   = 28 Kalendertage nach dem Ende der verkürzten Ruhezeit (nicht „ein Monat“).
     Die Frist endet am späteren der beiden Tage (Monatsende, Tag + 28). Ein früher hinterlegtes Feld `frist` wirkt nicht
     mehr einschränkend.
   - Zustand je Verkürzung (abs2Zustand): „erfuellt“ (Ausgleichsruhe liegt vor heute), „geplant“ (Ausgleich nur im Plan,
     ab heute — nie als erfüllt dargestellt), „offen“ (kein Ausgleich, Frist läuft), „versaeumt“ (kein Ausgleich, Frist
     vorbei). Grundlage ist der Plan (Abweichungen, Schichtfolge); erfasste Ist-Zeiten fließen nicht ein.
   - Hinterlegt wird die Ausnahme am Betrieb (einstellungen.ruhezeitAusnahmeAbs2) mit Bereich und Nachweis (Art der
     Einrichtung, rechtliche Grundlage). Schreiben darf nur, wer den Betrieb verwaltet (org.edit) — Wer und Wann setzt der
     Server (ruhezeitAusnahmeZusammen). Eine bloße Bestätigung im Warndialog ist keine Hinterlegung und keine Ausnahme.

   Wirkung:
   - Einteilung (fachpruefung.mjs): Eine Verkürzung, deren Ausgleich erfüllt oder eingeplant ist, sperrt nicht mehr
     (ruhezeitGesetz), sondern verlangt als „ruhezeitAbs2“ die Bestätigung der Planung im Warndialog; der Server setzt das
     durch. Ohne Ausgleich im Plan, über eine Stunde oder ohne Hinterlegung bleibt die Sperre. Eine strengere Vorgabe von
     Tarif oder Betrieb (über 11 h) ersetzt sie nicht: ruhezeitBetrieb wird daneben gemeldet wie ohne Ausnahme. Die Selbstplanung kennt die
     Ausnahme nicht (sperrt weiter), Vorschläge und der Planungsassistent nutzen sie nicht.
   - Ausgleich entfällt (Entscheidung 12.12.2026): Nimmt eine Einteilung einer früheren Verkürzung ihren Ausgleich
     (abs2Entfaellt), nennt „ruhezeitAbs2Ausgleich“ beide Tage und verlangt die Bestätigung — keine Sperre; der Server
     setzt das durch. Erfasste Ist-Zeiten sind nicht betroffen.
   - Planfreigabe (ruhezeit-freigabe.mjs): als Ausnahme gezählt nur „erfuellt“ und „geplant“, getrennt ausgewiesen.

   Rein: keine Ablage, keine Uhr außer dem mitgegebenen Tag.
   ========================================================================== */
import { between, addDays, RUHEZEIT_GESETZ, ruhezeitStunden, ruhezeitAusgenommen, alterAm } from "./regelwerk.mjs";

/** Die Bereiche des § 5 Abs. 2 ArbZG, wörtlich. Schlüssel → Bezeichnung. */
export const ABS2_BEREICHE = Object.freeze({
  krankenhaus: "Krankenhäuser und andere Einrichtungen zur Behandlung, Pflege und Betreuung von Personen",
  gaststaette: "Gaststätten und andere Einrichtungen zur Bewirtung und Beherbergung",
  verkehr: "Verkehrsbetriebe",
  rundfunk: "Rundfunk",
  landwirtschaft: "Landwirtschaft",
  tierhaltung: "Tierhaltung",
});
/** Höchstens so viele Stunden darf verkürzt werden. */
export const ABS2_VERKUERZUNG_MAX = 1;
/** Der Ausgleich: eine andere Ruhezeit von mindestens so vielen Stunden. */
export const ABS2_AUSGLEICH_MIN = 12;
/** Ausgleichszeiträume des Gesetzes — beide gelten zugleich. */
export const ABS2_FRISTEN = Object.freeze({ kalendermonat: "innerhalb eines Kalendermonats", vierWochen: "innerhalb von vier Wochen" });
export const ABS2_NORM = "§ 5 Abs. 2 ArbZG";
export const ABS2_FELD = "ruhezeitAusnahmeAbs2";
/** Vier Wochen = 28 Kalendertage. */
export const ABS2_VIER_WOCHEN_TAGE = 28;
export const ABS2_NACHWEIS_MAX = 300;
/** Befundregel der Einteilung, wenn die Ausnahme greift (bestaetigungen.mjs: Achtung, Bestätigung, keine Sperre). */
export const ABS2_REGEL = "ruhezeitAbs2";
/** Befundregel, wenn eine Einteilung den Ausgleich einer anderen Verkürzung nimmt (Achtung, Bestätigung, keine Sperre). */
export const ABS2_ENTFAELLT_REGEL = "ruhezeitAbs2Ausgleich";
/** Zustände eines Ausgleichs. */
export const ABS2_ZUSTAENDE = Object.freeze({ erfuellt: "erfüllt", geplant: "geplant", offen: "offen", versaeumt: "versäumt" });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Die hinterlegte Ausnahme des Betriebs, geprüft. Gültig nur mit bekanntem Bereich, einem Nachweis (Text) und dem vom
 * Server gesetzten Wer und Wann.
 * @param {any} einstellungen
 * @returns {{ gueltig: true, bereich: string, nachweis: string } | { gueltig: false, grund: string }}
 */
export function abs2Hinterlegung(einstellungen) {
  const a = istObjekt(einstellungen) ? einstellungen[ABS2_FELD] : undefined;
  if (a === undefined || a === null) return { gueltig: false, grund: "keine Ausnahme nach § 5 Abs. 2 ArbZG hinterlegt" };
  if (!istObjekt(a)) return { gueltig: false, grund: "Hinterlegung ungültig" };
  if (typeof a.bereich !== "string" || !Object.prototype.hasOwnProperty.call(ABS2_BEREICHE, a.bereich))
    return { gueltig: false, grund: "Bereich gehört nicht zu § 5 Abs. 2 ArbZG" };
  if (typeof a.nachweis !== "string" || !a.nachweis.trim()) return { gueltig: false, grund: "Nachweis der Voraussetzungen fehlt" };
  if (typeof a.am !== "string" || !a.am || a.von === undefined || a.von === null)
    return { gueltig: false, grund: "Entscheidung nicht dokumentiert (wer, wann)" };
  return { gueltig: true, bereich: a.bereich, nachweis: a.nachweis.trim() };
}

/** Gilt § 5 Abs. 2 ArbZG für diese Person am Tag `tag` gar nicht? Grund oder null. Jugendliche: das ArbZG gilt nicht
    (§ 18 Abs. 2 ArbZG), § 13 JArbSchG verlangt 12 h ohne diese Ausnahme. Mutterschutz: § 4 Abs. 2 MuSchG verlangt
    11 h ununterbrochen, ohne Verkürzung. Dort bleibt die Elf-Stunden-Sperre. @param {any} p @param {string} tag */
export function abs2PersonAusgeschlossen(p, tag) {
  if (!istObjekt(p)) return null;
  if (p.mutterschutz) return "Mutterschutz: § 4 Abs. 2 MuSchG lässt keine Verkürzung der elf Stunden zu";
  const alter = alterAm(p.geburtstag || p.geburtsdatum, tag);
  if (alter !== null && alter < 18) return "Jugendliche: § 5 Abs. 2 ArbZG gilt nicht (§ 18 Abs. 2 ArbZG, § 13 JArbSchG)";
  return null;
}

/** Liegt die Ruhezeit im Bereich einer Verkürzung nach Absatz 2 (mindestens 10 h, unter 11 h)? */
export const istAbs2Verkuerzung = (stunden) => Number.isFinite(stunden)
  && stunden < RUHEZEIT_GESETZ && stunden >= RUHEZEIT_GESETZ - ABS2_VERKUERZUNG_MAX;

const monatsende = (tag) => {
  const [y, mo] = tag.split("-").map(Number);
  return `${tag.slice(0, 7)}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`;
};
/** Letzter Tag, an dem die Ausgleichsruhe für eine Verkürzung am Tag `verkuerzt` enden darf (der spätere beider Zeiträume). */
export function abs2Fristende(verkuerzt) {
  const m = monatsende(verkuerzt), w = addDays(verkuerzt, ABS2_VIER_WOCHEN_TAGE);
  return m > w ? m : w;
}
/** Gleicht eine Ruhe, die am Tag `tag` endet, die Verkürzung am Tag `verkuerzt` aus? Kalendermonat ODER vier Wochen. */
export function abs2InFrist(verkuerzt, tag) {
  if (tag.slice(0, 7) === verkuerzt.slice(0, 7)) return true;
  return tag > verkuerzt && between(verkuerzt, tag) <= ABS2_VIER_WOCHEN_TAGE;
}

/**
 * Ordnet die Ruhezeiten EINER Person: Welche Verkürzung hat welchen Ausgleich? Jeder Ausgleich (Ruhe ≥ 12 h, eine
 * andere Ruhezeit) deckt höchstens eine Verkürzung. Größtmögliche Zuordnung (augmentierende Wege), Verkürzungen in
 * zeitlicher Folge, je der früheste passende Ausgleich zuerst — dadurch eindeutig.
 * @param {{ tag: string, stunden: number }[]} ruhen Ruhezeiten der Person; `tag` = Tag, an dem die Ruhe endet (Dienstbeginn)
 * @returns {Map<number, string|null>} Index der Verkürzung in `ruhen` → Tag des Ausgleichs (null: keiner)
 */
export function abs2Zuordnung(ruhen) {
  const reihe = ruhen.map((r, i) => ({ ...r, i })).sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : a.i - b.i));
  const verk = reihe.filter((r) => istAbs2Verkuerzung(r.stunden));
  const ausg = reihe.filter((r) => Number.isFinite(r.stunden) && r.stunden >= ABS2_AUSGLEICH_MIN);
  const kanten = new Map(verk.map((v) => [v.i, ausg.filter((a) => a.i !== v.i && abs2InFrist(v.tag, a.tag))]));
  /** @type {Map<number, number>} Ausgleich → Verkürzung */
  const belegt = new Map();
  const versuche = (vi, gesehen) => {
    for (const a of kanten.get(vi) || []) {
      if (gesehen.has(a.i)) continue;
      gesehen.add(a.i);
      if (!belegt.has(a.i) || versuche(/** @type {number} */ (belegt.get(a.i)), gesehen)) { belegt.set(a.i, vi); return true; }
    }
    return false;
  };
  for (const v of verk) versuche(v.i, new Set());
  const tagVon = new Map(reihe.map((r) => [r.i, r.tag]));
  const aus = new Map(verk.map((v) => [v.i, /** @type {string|null} */ (null)]));
  for (const [ai, vi] of belegt) aus.set(vi, /** @type {string} */ (tagVon.get(ai)));
  return aus;
}

/**
 * Zustand einer Unterschreitung nach Absatz 2.
 * @param {ReturnType<typeof abs2Hinterlegung>} h @param {number} stunden @param {string} tag Ende der verkürzten Ruhe
 * @param {string|null} ausgleichTag @param {string} heute JJJJ-MM-TT
 * @returns {{ erfuellt: boolean, zustand: "erfuellt"|"geplant"|"offen"|"versaeumt"|null, grund: string, ausgleich: string|null, fristende: string|null }}
 *   erfuellt: Die Ausnahme trägt (Ausgleich erfüllt ODER eingeplant) — nicht zu verwechseln mit dem Zustand „erfuellt“.
 */
export function abs2Zustand(h, stunden, tag, ausgleichTag, heute) {
  const leer = { erfuellt: false, zustand: null, ausgleich: null, fristende: null };
  if (!h.gueltig) return { ...leer, grund: /** @type {{ grund: string }} */ (h).grund };
  if (!istAbs2Verkuerzung(stunden)) return { ...leer, grund: "mehr als eine Stunde unter 11 h — keine Verkürzung nach § 5 Abs. 2 ArbZG" };
  const fristende = abs2Fristende(tag);
  if (!ausgleichTag) {
    const versaeumt = fristende < heute;
    return { erfuellt: false, zustand: versaeumt ? "versaeumt" : "offen", ausgleich: null, fristende,
      grund: `${versaeumt ? "Ausgleich versäumt" : "Ausgleich offen"}: keine andere Ruhezeit von mindestens ${ABS2_AUSGLEICH_MIN} h `
        + `im Kalendermonat oder in vier Wochen ${versaeumt ? "bis" : "im Plan, Frist bis"} ${fristende}` };
  }
  const zustand = ausgleichTag < heute ? "erfuellt" : "geplant";
  return { erfuellt: true, zustand, ausgleich: ausgleichTag, fristende,
    grund: `Ausnahme nach § 5 Abs. 2 ArbZG (${ABS2_BEREICHE[h.bereich]}), Ausgleich ${zustand === "erfuellt" ? "erfüllt" : "geplant"} (Ruhe bis ${ausgleichTag})` };
}

const UHRZEIT_ABS2 = /^([01]\d|2[0-3]):[0-5]\d$/;
const zeitenOk = (da) => UHRZEIT_ABS2.test(da.start) && UHRZEIT_ABS2.test(da.ende);

/**
 * Ruhezeiten einer Person zwischen `von` und `bis` aus ihrem Plan (eine Rechnung: ruhezeitStunden ab dem Ende des
 * letzten Abschnitts, mit Zeitumstellung; Rufbereitschaft ausgenommen).
 * @param {(d: string) => any} dienstId Dienst der Person am Tag @param {(id: any) => any} art Dienstart zur Kennung
 * @returns {{ tag: string, vorTag: string, stunden: number, geteilt: boolean }[]}
 */
export function abs2Ruhen(dienstId, art, von, bis) {
  const reihe = [];
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    const id = dienstId(d);
    const da = id ? art(id) : null;
    if (da && typeof da.start === "string" && typeof da.ende === "string" && !ruhezeitAusgenommen(da)) reihe.push({ d, da });
  }
  const ruhen = [];
  for (let i = 1; i < reihe.length; i++) {
    const vor = reihe[i - 1], cur = reihe[i];
    const abstand = between(vor.d, cur.d);
    if (!zeitenOk(vor.da) || !zeitenOk(cur.da)) {
      ruhen.push({ tag: cur.d, vorTag: vor.d, stunden: NaN, geteilt: !!vor.da.zweiterAbschnitt });
      continue;
    }
    if (abstand > 2) { ruhen.push({ tag: cur.d, vorTag: vor.d, stunden: abstand * 24, geteilt: false }); continue; }
    ruhen.push({ tag: cur.d, vorTag: vor.d, stunden: ruhezeitStunden(vor.d, vor.da, cur.da, abstand),
      geteilt: !!vor.da.zweiterAbschnitt });
  }
  return ruhen;
}

/** Umgebung für die Zuordnung einer einzelnen Verkürzung: alle Ausgleiche, um die eine Verkürzung am Tag konkurrieren kann. */
const UMGEBUNG_TAGE = 64;

/**
 * Lage der verkürzten Ruhe, die am Tag `tag` endet (Einteilung, Planprüfung). null, wenn dort keine Ruhe endet.
 * @param {any} einstellungen @param {(d: string) => any} dienstId @param {(id: any) => any} art @param {string} tag @param {string} heute
 */
export function abs2Lage(einstellungen, dienstId, art, tag, heute) {
  const h = abs2Hinterlegung(einstellungen);
  if (!h.gueltig) return null;
  const ruhen = abs2Ruhen(dienstId, art, addDays(tag, -UMGEBUNG_TAGE), addDays(tag, UMGEBUNG_TAGE));
  const i = ruhen.findIndex((r) => r.tag === tag);
  if (i < 0) return null;
  const z = abs2Zuordnung(ruhen);
  return abs2Zustand(h, ruhen[i].stunden, tag, z.has(i) ? /** @type {string|null} */ (z.get(i)) : null, heute);
}

/**
 * Welche Ausgleiche nimmt die Einteilung am Tag `d`? Vergleich EINER Person: Plan vorher gegen Plan mit dieser
 * Einteilung. Gemeldet wird eine Verkürzung, die vorher einen Ausgleich hatte und jetzt keinen mehr hat, wenn `d` im
 * Ruheraum dieses Ausgleichs liegt oder die Einteilung selbst neu verkürzt (dann kann die neue Verkürzung den Ausgleich
 * an sich ziehen) — so hängt der Verlust nicht an unbeteiligten Einteilungen desselben Speicherns.
 * @param {any} einstellungen @param {any} p Person
 * @param {{ dienstId: (t: string) => any, art: (id: any) => any }} vorher
 * @param {{ dienstId: (t: string) => any, art: (id: any) => any }} nachher
 * @param {string} d @param {string} heute
 * @returns {{ verkuerzt: string, ausgleich: string, fristende: string, zustand: "offen"|"versaeumt" }[]}
 */
export function abs2Entfaellt(einstellungen, p, vorher, nachher, d, heute) {
  if (!abs2Hinterlegung(einstellungen).gueltig) return [];
  const von = addDays(d, -UMGEBUNG_TAGE), bis = addDays(d, UMGEBUNG_TAGE);
  const alt = abs2Ruhen(vorher.dienstId, vorher.art, von, bis);
  const zAlt = abs2Zuordnung(alt);
  if (![...zAlt.values()].some(Boolean)) return [];
  const neu = abs2Ruhen(nachher.dienstId, nachher.art, von, bis);
  const zNeu = abs2Zuordnung(neu);
  const schluessel = (r) => `${r.vorTag}|${r.tag}`;
  const altVerkuerzt = new Set(alt.filter((r) => istAbs2Verkuerzung(r.stunden)).map(schluessel));
  const verkuerztSelbst = neu.some((r) => istAbs2Verkuerzung(r.stunden) && (r.tag === d || r.vorTag === d) && !altVerkuerzt.has(schluessel(r)));
  const aus = [];
  for (const [i, ausgleich] of zAlt) {
    const v = alt[i];
    if (!ausgleich || abs2PersonAusgeschlossen(p, v.tag)) continue;
    const j = neu.findIndex((r) => schluessel(r) === schluessel(v));
    if (j < 0 || !zNeu.has(j) || zNeu.get(j)) continue;
    const ruhe = alt.find((r) => r.tag === ausgleich);
    if (!verkuerztSelbst && !(ruhe && ruhe.vorTag <= d && d <= ruhe.tag)) continue;
    const fristende = abs2Fristende(v.tag);
    aus.push({ verkuerzt: v.tag, ausgleich, fristende, zustand: /** @type {"offen"|"versaeumt"} */ (fristende < heute ? "versaeumt" : "offen") });
  }
  return aus;
}

/** „ (davon: 1 Ausgleich offen, …)“ aus den Zuständen eines Vermerks; leer ohne Angabe (alte Vermerke). Geplant wird nie
    als erfüllt genannt. @param {any} ruhe Vermerk oder Zählung mit `abs2` @param {string[]} schluessel Zustände in dieser Folge */
export function abs2Teile(ruhe, schluessel) {
  const z = ruhe && istObjekt(ruhe.abs2) ? ruhe.abs2 : {};
  const t = schluessel.filter((k) => Number(z[k]) > 0).map((k) => `${z[k]} Ausgleich ${ABS2_ZUSTAENDE[k]}`);
  return t.length ? ` (davon: ${t.join(", ")})` : "";
}

/** Heutiger Tag in Berlin (JJJJ-MM-TT) — ohne Abhängigkeit zur Zeiterfassung, auch in der Oberfläche nutzbar. */
export const abs2Heute = (jetzt = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(jetzt);

/* --------------------------------------------------------------------------
   SCHREIBWEG (rechte.mjs): einstellungen.ruhezeitAusnahmeAbs2
   Nur org.edit (Leitung, Kundenrolle). Form: { bereich, nachweis } (ein mitgeschicktes `frist` wird verworfen: beide
   Ausgleichszeiträume gelten) — Wer (`von`) und Wann (`am`) setzt der
   Server; mitgeschickte Werte dafür zählen nicht. Entfernen (null) nur mit org.edit. Ohne Recht oder ohne das Feld
   bleibt der gespeicherte Stand. Ein ungültiger NEUER Wert wird abgewiesen.
   -------------------------------------------------------------------------- */
/**
 * @param {any} altM @param {any} neuM @param {{ person?: any }} sitzung @param {(r: any, recht: string) => boolean} darf @param {string} rolle
 * @returns {{ mandant?: any, grund?: string }}
 */
export function ruhezeitAusnahmeZusammen(altM, neuM, sitzung, darf, rolle, jetzt = new Date()) {
  if (!istObjekt(neuM) || !istObjekt(neuM.einstellungen)) return { mandant: neuM };
  const altE = altM && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  const zurueck = () => {
    if (ABS2_FELD in altE) e[ABS2_FELD] = altE[ABS2_FELD]; else delete e[ABS2_FELD];
    return { mandant: { ...neuM, einstellungen: e } };
  };
  if (!Object.prototype.hasOwnProperty.call(e, ABS2_FELD)) return zurueck();
  const g = e[ABS2_FELD];
  const a = altE[ABS2_FELD];
  const kern = (x) => (istObjekt(x) ? JSON.stringify([x.bereich, x.nachweis]) : JSON.stringify(x === undefined ? null : x));
  if (kern(g) === kern(a)) return zurueck();                                // unverändert: Wer/Wann bleiben
  if (!darf(rolle, "org.edit")) return zurueck();
  if (g === null) { delete e[ABS2_FELD]; return { mandant: { ...neuM, einstellungen: e } }; }
  if (!istObjekt(g) || !Object.prototype.hasOwnProperty.call(ABS2_BEREICHE, g.bereich)
    || typeof g.nachweis !== "string" || !g.nachweis.trim() || g.nachweis.length > ABS2_NACHWEIS_MAX)
    return { grund: "Ausnahme nach § 5 Abs. 2 ArbZG: erwartet werden ein Bereich des Gesetzes und ein Nachweis (Art der Einrichtung, rechtliche Grundlage)." };
  e[ABS2_FELD] = { bereich: g.bereich, nachweis: g.nachweis.trim(), am: jetzt.toISOString(),
    von: sitzung && sitzung.person !== undefined ? sitzung.person : null };
  return { mandant: { ...neuM, einstellungen: e } };
}

