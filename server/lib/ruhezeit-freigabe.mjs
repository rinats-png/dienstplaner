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
   Als Ausnahme gilt eine Unterschreitung nur, wenn § 5 Abs. 2 ArbZG mit allen Voraussetzungen trägt
   (ruhezeit-ausnahme.mjs: hinterlegter Bereich, höchstens eine Stunde, Ausgleich ≥ 12 h im Kalendermonat oder in vier
   Wochen — erfüllt oder eingeplant). Der Vermerk trennt die Zustände (abs2: erfuellt, geplant, offen, versaeumt);
   „geplant“ wird nie als erfüllt gezählt. Offene und versäumte Ausgleiche zählen als Unterschreitung.
   Die Freigabe selbst bleibt möglich (E-19); die Oberfläche zeigt die Zahl vor und nach der Freigabe.

   Gerechnet wird der Plan aus Sicht des Servers (fachpruefung.mjs dienstAm: Abweichung, sonst Schichtfolge; ohne
   Posten). Abgeschlossene Monate werden nicht freigegeben und hier nicht umgeschrieben.
   ========================================================================== */
import { addDays, ruhezeitLageFuer } from "./regelwerk.mjs";
import { dienstAm as dienstAmServer } from "./fachpruefung.mjs";
import { abs2Hinterlegung, abs2Zuordnung, abs2Zustand, abs2Ruhen, abs2Heute, abs2PersonAusgeschlossen } from "./ruhezeit-ausnahme.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
/* Um den Monat herum: die Ruhe zum Vormonat, vier Wochen für den Ausgleich nach § 5 Abs. 2 — und eine weitere Spanne,
   damit Verkürzungen der Nachbarmonate, die um dieselben Ausgleiche konkurrieren, mitgezählt werden (jeder nur einmal). */
const RAND_TAGE = 62;

const letzterTag = (ym) => { const [y, mo] = ym.split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };

/**
 * Ruhezeiten unter 11 h, die in den Monat `ym` fallen (Tag des nächsten Dienstbeginns im Monat).
 * @param {any} m Betrieb @param {string} ym JJJJ-MM
 * @param {{ dienstAm?: (p: any, d: string) => any, heute?: string }} [k] heute: JJJJ-MM-TT (sonst der heutige Tag in Berlin)
 * @returns {{ unterschreitungen: number, ausnahmenAbs2: number, abs2: { erfuellt: number, geplant: number, offen: number, versaeumt: number },
 *   liste: { personId: any, tag: string, vorTag: string, stunden: number, geteilt: boolean, abs2: ReturnType<typeof abs2Zustand> }[] }}
 */
export function ruhezeitUnterschreitungen(m, ym, k = {}) {
  const aus = { unterschreitungen: 0, ausnahmenAbs2: 0, abs2: { erfuellt: 0, geplant: 0, offen: 0, versaeumt: 0 }, liste: /** @type {any[]} */ ([]) };
  if (!istObjekt(m) || !MONAT.test(ym)) return aus;
  const dienst = typeof k.dienstAm === "function" ? k.dienstAm : (p, d) => dienstAmServer(m, p, d);
  const arten = new Map((Array.isArray(m.dienstarten) ? m.dienstarten : []).filter(istObjekt).map((d) => [String(d.id), d]));
  const anfang = `${ym}-01`, ende = letzterTag(ym);
  const von = addDays(anfang, -RAND_TAGE), bis = addDays(ende, RAND_TAGE);
  const h = abs2Hinterlegung(m.einstellungen);
  const heute = typeof k.heute === "string" ? k.heute : abs2Heute();
  for (const p of Array.isArray(m.personen) ? m.personen : []) {
    if (!istObjekt(p)) continue;
    const ruhen = abs2Ruhen((d) => dienst(p, d), (id) => arten.get(String(id)), von, bis);
    const ausgleich = h.gueltig ? abs2Zuordnung(ruhen) : new Map();
    ruhen.forEach((r, i) => {
      if (r.tag < anfang || r.tag > ende) return;
      const pLage = ruhezeitLageFuer(m.einstellungen && m.einstellungen.ruhezeit, p, r.vorTag);
      if (r.stunden >= pLage.gesetzlich) return;
      const aus2 = h.gueltig ? (abs2PersonAusgeschlossen(p, r.vorTag) || abs2PersonAusgeschlossen(p, r.tag)) : null;      // Jugendliche, Mutterschutz: keine Ausnahme
      const abs2 = abs2Zustand(aus2 ? { gueltig: false, grund: aus2 } : h, r.stunden, r.tag, ausgleich.has(i) ? ausgleich.get(i) : null, heute);
      if (abs2.erfuellt) aus.ausnahmenAbs2++; else aus.unterschreitungen++;
      if (abs2.zustand) aus.abs2[abs2.zustand]++;
      aus.liste.push({ personId: p.id, tag: r.tag, vorTag: r.vorTag, stunden: Math.round(r.stunden * 10) / 10, geteilt: r.geteilt, abs2 });
    });
  }
  return aus;
}

/** Der Vermerk an der Freigabe: nur Zahlen, keine Person, kein Tag. Zustände der Ausgleiche zum Zeitpunkt der Freigabe. */
export function ruhezeitVermerk(m, ym, jetzt = new Date(), k = {}) {
  const r = ruhezeitUnterschreitungen(m, ym, { heute: abs2Heute(jetzt), ...k });
  return { unterschreitungen: r.unterschreitungen, ausnahmenAbs2: r.ausnahmenAbs2, abs2: r.abs2, geprueft: jetzt.toISOString() };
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
