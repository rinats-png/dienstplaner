/* ==========================================================================
   MODUL GETEILTERDIENST — Geteilte Dienste (WP-19, Strang B)

   Ein geteilter Dienst ist eine Dienstart mit einem zweiten Abschnitt
   (`zweiterAbschnitt: { start, ende }`, die Felder gibt es seit der
   Dienstformen-Einführung; `start`/`ende` der Dienstart sind der erste
   Abschnitt). Dazwischen liegt eine Lücke, die keine Arbeitszeit ist.

   Nach der Entscheidungsmatrix (Empfehlungen, vorläufig bis zur
   Nutzerentscheidung):
     T1 a  Ruhezeit ab dem Ende des zweiten Abschnitts; die Lücke ist keine
           Ruhezeit (§ 5 ArbZG). Der Bestand (fachpruefung.mjs) kennt nur den
           ersten Abschnitt und würde die Ruhe zu lang rechnen — dieses
           Modul prüft mit dem Gesamtfenster und meldet einen Hinweis.
     T2 b  Höchstspanne (Beginn Abschnitt 1 bis Ende Abschnitt 2): Der Betrieb
           trägt die Grenze ein; Vorgabe 0 = keine Grenze.
     T3 a  Kommen und Gehen je Abschnitt: istJeAbschnitt ordnet zwei
           Stempelpaare den Abschnitten zu. Die Ablage von zwei Paaren je Tag
           im Stempelmodell ist seit W56 D-2 über `abschnitt2` / `zweiterAbschnitt`
           angebunden (zeiterfassung.mjs, modul-stempelabschnitt.mjs, istdaten.mjs).

   Befunde sind vorläufige Registerregeln (GETEILT-RUHE-01, GETEILT-SPANNE-01),
   höchstens Hinweis, nur bei aktivem Modul. Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { modulAktiv, modulParameter, BRANCHENMODULE, betrieblicheGrenzeStand, grenzeText, grenzeNichtWirksamText } from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";
import { between, fenster, ruhezeitAusgenommen, uhrversatz } from "./regelwerk.mjs";
import { addDays, geteilteAbschnitte } from "./schutzpruefung.mjs";

const UHRZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const UHRZEIT_ENDE = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const min = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
const r2 = (x) => Math.round(x * 100) / 100;
const N1_FMT = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n1 = (v) => N1_FMT.format(Number(v));
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const rufbereitschaft = ruhezeitAusgenommen;   // dieselbe Funktion wie jede Ruhezeitprüfung (regelwerk.mjs)

/** @param {any} da */
export const istGeteilt = (da) => istObjekt(da) && !!da.zweiterAbschnitt;

/** Meldungen zur einen Gültigkeitsregel (geteilteAbschnitte, server/lib/schutzpruefung.mjs; W10 L-9). */
const FEHLER_TEXT = Object.freeze({
  form: "zweiter Abschnitt erwartet { start, ende }.",
  zeit: "Beide Abschnitte brauchen Beginn und Ende als Uhrzeit (HH:MM).",
  gleich: "Ein Abschnitt hat Beginn und Ende zur selben Zeit.",
  luecke: "Der zweite Abschnitt muss nach einer Lücke auf den ersten folgen.",
  ueber24: "Beide Abschnitte zusammen dauern über 24 Stunden.",
});

/**
 * Die zwei Abschnitte in Minuten ab Mitternacht des Diensttages (der zweite
 * kann hinter 1440 liegen). Null, wenn die Form nicht stimmt.
 * @param {any} da
 * @returns {{ von: number, bis: number }[] | null}
 */
function abschnitteRoh(da) {
  const g = geteilteAbschnitte(da);
  return g && "abschnitte" in g ? g.abschnitte : null;
}

/**
 * Prüft die Form eines geteilten Dienstes. Keine geteilte Dienstart → null.
 * Dieselbe Regel zählt die Arbeitszeit (dauer): ein ungültiger zweiter Abschnitt zählt nicht.
 * @param {any} da
 * @returns {string | null}
 */
export function pruefeGeteiltenDienst(da) {
  if (!istGeteilt(da)) return null;
  const g = geteilteAbschnitte(da);
  if (!g || !("fehler" in g)) return null;
  return `Dienstart ${String(da.name || da.id || "Dienst").slice(0, 60)}: ${FEHLER_TEXT[g.fehler]}`;
}

/**
 * Arbeitszeit, Lücke und Spanne eines geteilten Dienstes.
 * @param {any} da
 */
export function geteilteZeiten(da) {
  const a = istGeteilt(da) && !pruefeGeteiltenDienst(da) ? abschnitteRoh(da) : null;
  if (!a) return null;
  return { arbeitH: r2((a[0].bis - a[0].von + a[1].bis - a[1].von) / 60), lueckeH: r2((a[1].von - a[0].bis) / 60),
    spanneH: r2((a[1].bis - a[0].von) / 60), abschnitte: a };
}

/** Beginn des ersten und Ende des zweiten Abschnitts in Minuten ab Mitternacht des Diensttages. @param {any} da */
export function geteiltesFenster(da) {
  const z = geteilteZeiten(da);
  return z ? { von: z.abschnitte[0].von, bis: z.abschnitte[1].bis } : null;
}

/**
 * Stempelzeiten je Abschnitt (T3 a). Eine Zeit gehört zu dem Abschnitt, den
 * das Paar überlappt; ein einziges Paar über die Lücke zählt nur den
 * Anteil in den Abschnitten (die Lücke ist keine Arbeitszeit).
 * @param {any} da
 * @param {{ start: string, ende: string }[]} paare
 * @returns {{ abschnitte: { istH: number }[], fehlt: number[], ausserhalb: boolean, durchgehend: boolean } | null}
 */
export function istJeAbschnitt(da, paare) {
  const z = geteilteZeiten(da);
  if (!z) return null;
  const ist = [0, 0];
  let ausserhalb = false, durchgehend = false;
  for (const p of Array.isArray(paare) ? paare : []) {
    if (!p || !UHRZEIT.test(p.start || "") || !UHRZEIT_ENDE.test(p.ende || "") || p.start === p.ende) { ausserhalb = true; continue; }
    let s = min(p.start); if (s < z.abschnitte[0].von - 720) s += 1440;
    let e = min(p.ende); if (e <= s) e += 1440;
    let treffer = z.abschnitte.map((ab) => Math.max(0, Math.min(e, ab.bis) - Math.max(s, ab.von)));
    if (!treffer[0] && !treffer[1] && s < z.abschnitte[0].von) {
      const s2 = s + 1440, e2 = e + 1440;
      const t2 = z.abschnitte.map((ab) => Math.max(0, Math.min(e2, ab.bis) - Math.max(s2, ab.von)));
      if (t2[0] || t2[1]) { s = s2; e = e2; treffer = t2; }
    }
    if (!treffer[0] && !treffer[1]) ausserhalb = true;
    if (treffer[0] && treffer[1]) durchgehend = true;
    /* Überschneidet das Paar nur einen Abschnitt, zählt seine ganze Dauer dorthin (auch Mehrarbeit über das
       geplante Ende); überspannt es die Lücke, zählt nur der Anteil in den Abschnitten. */
    if (treffer[0] && treffer[1]) treffer.forEach((t, i) => { ist[i] += t; });
    else if (treffer[0]) ist[0] += e - s;
    else if (treffer[1]) ist[1] += e - s;
  }
  return { abschnitte: ist.map((t) => ({ istH: r2(t / 60) })), fehlt: ist.flatMap((t, i) => (t === 0 ? [i] : [])), ausserhalb, durchgehend };
}

const regelNach = (id) => {
  const r = REGELN_BRANCHEN.find((x) => x.id === id);
  if (!r) throw new Error(`${id} fehlt im Branchenkatalog.`);
  return r;
};

const tagKurz = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

/** Gesamtfenster einer Dienstart an einem Tag in absoluten Minuten; geteilte Dienste bis zum Ende des zweiten Abschnitts. */
function absFenster(da, tag) {
  const basis = between("2000-01-01", tag) * 1440;
  const g = istGeteilt(da) ? geteiltesFenster(da) : null;
  if (g) return [basis + g.von, basis + g.bis];
  return fenster(tag, da);
}

const addTage = addDays;

/**
 * Höchstspanne (T2 b) eines geteilten Dienstes am Tag: nur bei wirkendem Modul und gültigem zweitem Abschnitt, gegen die
 * wirksame betriebliche Grenze (E-3: Grundlage Pflicht, nie über 13 h, nur im Gültigkeitszeitraum). Ein eingetragener, aber
 * nicht wirksamer Wert wird nicht geprüft — das sagt ein offener Hinweis. Gemeinsam für Einteilung und Planprüfung (W251).
 * @param {any} m
 * @param {any} da
 * @param {string} d
 * @param {{ auswerten: (r: any, k: any) => any, module?: readonly any[] }} o
 * @returns {any} Befund oder null
 */
export function geteiltSpanneBefund(m, da, d, { auswerten, module = BRANCHENMODULE }) {
  if (!da || !modulAktiv(m, "geteilterdienst", module) || !istGeteilt(da) || pruefeGeteiltenDienst(da)) return null;
  const stand = betrieblicheGrenzeStand(m, "geteilterdienst", "hoechstSpanneStunden", d, module);
  if (stand.zustand !== "wirksam") {
    const text = grenzeNichtWirksamText(stand, d);
    return text ? alsEinteilungsBefund(regelNach("GETEILT-SPANNE-01"), { zustand: "offen", text }) : null;
  }
  const grenze = /** @type {number} */ (stand.wert);
  const r = { ...regelNach("GETEILT-SPANNE-01"), parameter: { groesse: "Spanne in Stunden", hoechstens: grenze } };
  const z = geteilteZeiten(da);
  const erg = auswerten(r, { wert: z.spanneH, datum: d });
  const b = erg.status === "verletzt" ? alsEinteilungsBefund(r, { ...erg,
    text: `Spanne ${n1(z.spanneH)} h von Beginn des ersten bis Ende des zweiten Abschnitts, ${grenzeText(stand.grundlage)}: ${n1(grenze)} h` }) : null;
  return b ? { ...b, quelle: grenzeText(stand.grundlage) } : null;
}

/**
 * Befunde zu einem geteilten Dienst (und zur Ruhezeit zu einem geteilten
 * Nachbardienst). Inaktives Modul → keine Befunde.
 * @param {any} m Betrieb
 * @param {any} da Dienstart der geprüften Einteilung
 * @param {string} d Tag
 * @param {{ person?: any, dienstAm: (p: any, d: string) => any, auswerten: (r: any, k: any) => any, module?: readonly any[] }} o
 */
export function geteilterdienstBefunde(m, da, d, { person, dienstAm, auswerten, module = BRANCHENMODULE }) {
  if (!da) return [];
  /* W13 M-1 (Koordinatorentscheidung 2026-12-03): Modul aus oder Pilot beendet — ein gespeicherter zweiter Abschnitt zählt
     weiter (geplante Arbeit; Stunden ändern sich durch das Abschalten nicht rückwirkend), aber nie unsichtbar: offener Hinweis. */
  if (!modulAktiv(m, "geteilterdienst", module)) {
    if (!istGeteilt(da)) return [];
    const fehler = pruefeGeteiltenDienst(da);
    const z = da.zweiterAbschnitt;
    const lage = typeof z === "object" && typeof z.start === "string" && typeof z.ende === "string" ? ` ${z.start}–${z.ende}` : "";
    const b = alsEinteilungsBefund(regelNach("GETEILT-RUHE-01"), { zustand: "offen", text: fehler
      ? `${fehler} Das Modul „Geteilte Dienste“ wirkt nicht; der zweite Abschnitt zählt nicht.`
      : `Zweiter Abschnitt${lage} gespeichert, das Modul „Geteilte Dienste“ wirkt nicht (aus oder Paket nicht gebucht): `
        + "er zählt weiter als geplante Arbeitszeit; Ruhezeit ab seinem Ende und Spanne werden nicht geprüft." });
    return b ? [b] : [];
  }
  const aus = [];
  const dienstarten = Array.isArray(m && m.dienstarten) ? m.dienstarten : [];
  const formFehler = pruefeGeteiltenDienst(da);
  const eigenGeteilt = istGeteilt(da) && !formFehler;

  /* Ungültiger zweiter Abschnitt (W10 L-9; etwa Altbestand oder Wiederherstellen — der Schreibweg weist ihn ab): er zählt
     weder in Arbeitszeit, Konto und Lohn (dauer) noch in Ruhezeit und Spanne. Hinweis, offen: nicht bewertbar. */
  if (formFehler) {
    const b = alsEinteilungsBefund(regelNach("GETEILT-RUHE-01"), { zustand: "offen",
      text: `${formFehler} Der zweite Abschnitt zählt nicht — Arbeitszeit nur erster Abschnitt, Ruhezeit ab dessen Ende nicht bewertbar.` });
    if (b) aus.push(b);
  }

  const spanne = geteiltSpanneBefund(m, da, d, { auswerten, module });
  if (spanne) aus.push(spanne);

  /* Ruhezeit (T1 a): ab Ende des zweiten Abschnitts, die Lücke zählt nicht. Dienstarten einmalig indizieren. */
  if (typeof dienstAm === "function" && UHRZEIT.test(da.start || "") && UHRZEIT_ENDE.test(da.ende || "") && !rufbereitschaft(da)) {
    const nachId = new Map();
    let hatGeteilt = eigenGeteilt;
    for (const x of dienstarten) {
      if (!x) continue;
      nachId.set(String(x.id), x);
      if (!hatGeteilt && istGeteilt(x)) hatGeteilt = true;
    }
    if (hatGeteilt) {
      const [von, bis] = absFenster(da, d);
      const r = regelNach("GETEILT-RUHE-01");
      for (const off of [-2, -1, 1, 2]) {
        const dd = addTage(d, off);
        const id = dienstAm(person, dd);
        if (!id) continue;
        const anderer = nachId.get(String(id));
        if (!anderer || !anderer.start || !anderer.ende || rufbereitschaft(anderer)) continue;
        if (!eigenGeteilt && !(istGeteilt(anderer) && !pruefeGeteiltenDienst(anderer))) continue;
        const [oVon, oBis] = absFenster(anderer, dd);
        const ruhe = oVon > von
          ? (oVon - bis + uhrversatz(bis, oVon)) / 60
          : (von - oBis + uhrversatz(oBis, von)) / 60;
        const erg = auswerten(r, { wert: Math.max(0, r2(ruhe)), datum: d });
        if (erg.status !== "verletzt") continue;
        const b = alsEinteilungsBefund(r, { ...erg,
          text: `Ruhezeit ${n1(Math.max(0, ruhe))} h zum Dienst am ${tagKurz(dd)} — gerechnet ab Ende des zweiten Abschnitts, die Lücke zählt nicht` });
        if (b) { aus.push(b); break; }
      }
    }
  }
  return aus;
}

/** Horizont der Rückfrage beim Abschalten (W13 M-1 b): die nächsten 13 Wochen ab heute. */
export const GETEILT_WARN_TAGE = 91;

/**
 * Wie viele künftige Dienste (heute bis heute + GETEILT_WARN_TAGE − 1) haben einen gespeicherten zweiten Abschnitt?
 * Für die Rückfrage beim Abschalten des Moduls (W13 M-1 b); `dienstAm(person, tag)` liefert die Dienstart-Kennung.
 * @param {any} m @param {string} ab JJJJ-MM-TT @param {(p: any, d: string) => any} dienstAm
 */
export function geteilteDiensteKuenftig(m, ab, dienstAm, tage = GETEILT_WARN_TAGE) {
  const geteilt = new Set((Array.isArray(m && m.dienstarten) ? m.dienstarten : []).filter(istGeteilt).map((x) => String(x.id)));
  if (!geteilt.size || typeof dienstAm !== "function") return 0;
  const personen = (Array.isArray(m.personen) ? m.personen : []).filter(istObjekt);
  let n = 0;
  for (let i = 0; i < tage; i++) {
    const d = addTage(ab, i);
    for (const p of personen) { const id = dienstAm(p, d); if (id !== null && id !== undefined && geteilt.has(String(id))) n++; }
  }
  return n;
}

/**
 * Planprüfung (W13, Zusammenfassung zu M-1 c): Wirkt „Geteilte Dienste“ nicht, ein Hinweis je Person und Zeitraum statt je
 * Tag — Zahl der Dienste mit gespeichertem zweiten Abschnitt, erster und letzter Tag. Wirkt das Modul oder gibt es keinen
 * solchen Dienst: null. Der Aufrufer (server/lib/engine/befunde.mjs) fragt kein Modul selbst ab (G10).
 * @param {any} m Betrieb @param {any} p Person @param {string} von @param {string} bis
 * @param {(p: any, d: string) => any} dienstAm Dienstart-Id der Person am Tag oder null
 * @returns {{ anzahl: number, erster: string, letzter: string, text: string } | null}
 */
export function geteiltInaktivZusammenfassung(m, p, von, bis, dienstAm, module = BRANCHENMODULE) {
  if (modulAktiv(m, "geteilterdienst", module) || typeof dienstAm !== "function") return null;
  const geteilt = new Set((Array.isArray(m && m.dienstarten) ? m.dienstarten : []).filter(istGeteilt).map((x) => String(x.id)));
  if (!geteilt.size) return null;
  const tage = [];
  for (let d = von; d <= bis; d = addTage(d, 1)) { const id = dienstAm(p, d); if (id !== null && id !== undefined && geteilt.has(String(id))) tage.push(d); }
  if (!tage.length) return null;
  const kurz = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
  const erster = tage[0], letzter = tage[tage.length - 1];
  const zeit = tage.length === 1 ? `1 Dienst am ${kurz(erster)}` : `${tage.length} Dienste vom ${kurz(erster)} bis ${kurz(letzter)}`;
  return { anzahl: tage.length, erster, letzter,
    text: `${zeit} mit gespeichertem zweiten Abschnitt; das Modul „Geteilte Dienste“ wirkt nicht (aus oder Paket nicht gebucht). `
      + "Der zweite Abschnitt zählt weiter als geplante Arbeitszeit; Ruhezeit ab seinem Ende und Spanne werden nicht geprüft." };
}

/**
 * Rückfrage beim Abschalten (W13 M-1 b): Wird „Geteilte Dienste“ von an auf nicht-an gesetzt und haben künftige Dienste einen
 * zweiten Abschnitt, der Text der Rückfrage mit ihrer Zahl — sonst null. Der Aufrufer (Kernaktion branchenmoduleSetzen) fragt
 * kein Modul selbst ab (G10, pruefungen/modul-kern-nachtrag.test.js N7).
 * @param {any} m Betrieb vor der Änderung @param {any} neu neue Schalter (einstellungen.branchenmodule)
 * @param {string} heute JJJJ-MM-TT @param {(p: any, d: string) => any} dienstAm
 */
export function geteiltAbschaltRueckfrage(m, neu, heute, dienstAm) {
  const vorher = m && m.einstellungen && m.einstellungen.branchenmodule && m.einstellungen.branchenmodule.geteilterdienst;
  if (!vorher || vorher.an !== true || (neu && neu.geteilterdienst && neu.geteilterdienst.an === true)) return null;
  const n = geteilteDiensteKuenftig(m, heute, dienstAm);
  if (!n) return null;
  return `Geteilte Dienste ausschalten? ${n} künftige Dienste in den nächsten ${GETEILT_WARN_TAGE} Tagen haben einen zweiten Abschnitt. `
    + "Er zählt weiter als Arbeitszeit und bleibt im Plan sichtbar; Ruhezeit ab seinem Ende und die Spanne prüft dann niemand.";
}

/**
 * Schreibweg: prüft die zweiten Abschnitte der übermittelten Dienstarten.
 * Mit `altM` nur Neues oder Geändertes streng (Review-Auflage 2).
 * @param {any} neuM
 * @param {any} [altM]
 * @returns {{ grund?: string }}
 */
export function geteilterdienstZusammen(neuM, altM) {
  const vorher = new Map((Array.isArray(altM && altM.dienstarten) ? altM.dienstarten : [])
    .filter((x) => x && typeof x === "object").map((x) => [String(x.id), JSON.stringify(x)]));
  for (const da of Array.isArray(neuM && neuM.dienstarten) ? neuM.dienstarten : []) {
    if (da && typeof da === "object" && vorher.get(String(da.id)) === JSON.stringify(da)) continue;
    const f = pruefeGeteiltenDienst(da);
    if (f) return { grund: f };
  }
  return {};
}
