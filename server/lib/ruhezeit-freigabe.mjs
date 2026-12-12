/* ==========================================================================
   PLANFREIGABE: BEKANNTE RUHEZEITUNTERSCHREITUNGEN (Betreiberentscheidung 12.12.2026, Abschnitt 3)

   „Bekannte unzulässige Einteilungen nicht still als regelkonform veröffentlichen; zulässige gesetzliche oder tarifliche
   Ausnahmen brauchen einen nachvollziehbaren, dokumentierten Entscheidungsweg; eine bloße Leitungsbestätigung ist keine
   rechtliche Ausnahme.“

   Bei jeder Freigabe eines Monats (klassisch: freigaben[JJJJ-MM] über PUT /api/bestand; Entwurfsmodell:
   /api/plan-veroeffentlichen) zählt der Server selbst, wie viele Ruhezeiten im Monat unter den 11 Stunden des § 5 Abs. 1
   ArbZG liegen — mit der einen Rechnung ruhezeitStunden (ab Ende des letzten Abschnitts, über Mitternacht, mit
   Zeitumstellung; Rufbereitschaft ausgenommen) — und vermerkt das Ergebnis AN DER FREIGABE (`ruhezeit`). Der Wert des
   Clients zählt nicht. Bestätigungen im Warndialog ändern nichts an der Zählung.
   Als Ausnahme gilt eine Unterschreitung nur, wenn § 5 Abs. 2 ArbZG mit allen Voraussetzungen erfüllt ist
   (ruhezeit-ausnahme.mjs: hinterlegter Bereich, höchstens eine Stunde, Ausgleich ≥ 12 h in der Frist im Plan).
   Die Freigabe selbst bleibt möglich (E-19); die Oberfläche zeigt die Zahl vor und nach der Freigabe.

   Gerechnet wird der Plan aus Sicht des Servers (fachpruefung.mjs dienstAm: Abweichung, sonst Schichtfolge; ohne
   Posten). Abgeschlossene Monate werden nicht freigegeben und hier nicht umgeschrieben.
   ========================================================================== */
import { addDays, ruhezeitStunden, ruhezeitAusgenommen, RUHEZEIT_GESETZ, between } from "./regelwerk.mjs";
import { dienstAm as dienstAmServer } from "./fachpruefung.mjs";
import { abs2Hinterlegung, abs2Ausgleiche, abs2Erfuellt } from "./ruhezeit-ausnahme.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
/* Um den Monat herum: zwei Tage für die Ruhe zum Vormonat, vier Wochen für den Ausgleich nach § 5 Abs. 2. */
const RAND_TAGE = 31;

const letzterTag = (ym) => { const [y, mo] = ym.split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };

/**
 * Ruhezeiten unter 11 h, die in den Monat `ym` fallen (Tag des nächsten Dienstbeginns im Monat).
 * @param {any} m Betrieb @param {string} ym JJJJ-MM
 * @param {{ dienstAm?: (p: any, d: string) => any }} [k]
 * @returns {{ unterschreitungen: number, ausnahmenAbs2: number, liste: { personId: any, tag: string, vorTag: string, stunden: number, geteilt: boolean, abs2: { erfuellt: boolean, grund: string } }[] }}
 */
export function ruhezeitUnterschreitungen(m, ym, k = {}) {
  const aus = { unterschreitungen: 0, ausnahmenAbs2: 0, liste: /** @type {any[]} */ ([]) };
  if (!istObjekt(m) || !MONAT.test(ym)) return aus;
  const dienst = typeof k.dienstAm === "function" ? k.dienstAm : (p, d) => dienstAmServer(m, p, d);
  const arten = new Map((Array.isArray(m.dienstarten) ? m.dienstarten : []).filter(istObjekt).map((d) => [String(d.id), d]));
  const anfang = `${ym}-01`, ende = letzterTag(ym);
  const von = addDays(anfang, -RAND_TAGE), bis = addDays(ende, RAND_TAGE);
  const h = abs2Hinterlegung(m.einstellungen);
  for (const p of Array.isArray(m.personen) ? m.personen : []) {
    if (!istObjekt(p)) continue;
    const reihe = [];
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      const id = dienst(p, d);
      const da = id ? arten.get(String(id)) : null;
      if (da && typeof da.start === "string" && typeof da.ende === "string" && !ruhezeitAusgenommen(da)) reihe.push({ d, da });
    }
    const ruhen = [];
    for (let i = 1; i < reihe.length; i++) {
      const abstand = between(reihe[i - 1].d, reihe[i].d);
      if (abstand > 2) { ruhen.push({ tag: reihe[i].d, vorTag: reihe[i - 1].d, stunden: abstand * 24, geteilt: false }); continue; }
      const stunden = ruhezeitStunden(reihe[i - 1].d, reihe[i - 1].da, reihe[i].da, abstand);
      ruhen.push({ tag: reihe[i].d, vorTag: reihe[i - 1].d, stunden, geteilt: !!reihe[i - 1].da.zweiterAbschnitt });
    }
    const ausgleich = h.gueltig ? abs2Ausgleiche(ruhen, h.frist) : new Map();
    ruhen.forEach((r, i) => {
      if (r.stunden >= RUHEZEIT_GESETZ || r.tag < anfang || r.tag > ende) return;
      const abs2 = abs2Erfuellt(h, r.stunden, ausgleich.has(i) ? ausgleich.get(i) : null);
      if (abs2.erfuellt) aus.ausnahmenAbs2++; else aus.unterschreitungen++;
      aus.liste.push({ personId: p.id, tag: r.tag, vorTag: r.vorTag, stunden: Math.round(r.stunden * 10) / 10, geteilt: r.geteilt, abs2 });
    });
  }
  return aus;
}

/** Der Vermerk an der Freigabe: nur Zahlen, keine Person, kein Tag. */
export function ruhezeitVermerk(m, ym, jetzt = new Date(), k = {}) {
  const r = ruhezeitUnterschreitungen(m, ym, k);
  return { unterschreitungen: r.unterschreitungen, ausnahmenAbs2: r.ausnahmenAbs2, geprueft: jetzt.toISOString() };
}

/**
 * PUT /api/bestand (rechte.mjs, vor freigabenZusammen): Für jeden neu gesetzten oder geänderten Eintrag freigaben[ym]
 * setzt der Server den Vermerk `ruhezeit` selbst; ein unveränderter Eintrag behält den gespeicherten Vermerk (auch wenn
 * der Client ihn nicht mitschickt). Ein mitgeschickter Vermerk des Clients zählt nie.
 * @param {any} altM gespeicherter Betrieb @param {any} neuM Übermittlung (bereits zusammengeführt bis hierher)
 * @returns {any} neuM mit Vermerken
 */
export function freigabeRuhezeitVermerken(altM, neuM, jetzt = new Date()) {
  if (!istObjekt(neuM) || !istObjekt(neuM.freigaben)) return neuM;
  const altF = altM && istObjekt(altM.freigaben) ? altM.freigaben : {};
  const ohne = (x) => { if (!istObjekt(x)) return x; const rest = { ...x }; delete rest.ruhezeit; return rest; };
  const gleich = (a, b) => JSON.stringify(ohne(a)) === JSON.stringify(ohne(b));
  const stand = { ...(istObjekt(altM) ? altM : {}), ...neuM };
  const f = { ...neuM.freigaben };
  let geaendert = false;
  for (const [ym, v] of Object.entries(f)) {
    if (!istObjekt(v)) continue;
    const alt = altF[ym];
    if (istObjekt(alt) && gleich(alt, v)) {
      if (JSON.stringify(alt.ruhezeit) !== JSON.stringify(v.ruhezeit)) {
        f[ym] = "ruhezeit" in alt ? { ...v, ruhezeit: alt.ruhezeit } : ohne(v);
        geaendert = true;
      }
      continue;
    }
    if (!MONAT.test(ym)) continue;                                              // Form prüft freigabenZusammen
    f[ym] = { ...ohne(v), ruhezeit: ruhezeitVermerk(stand, ym, jetzt) };
    geaendert = true;
  }
  return geaendert ? { ...neuM, freigaben: f } : neuM;
}
