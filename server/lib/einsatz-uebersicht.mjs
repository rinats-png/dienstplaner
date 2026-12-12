/* ==========================================================================
   EINSATZÜBERSICHT (N08C-EINSAETZE) — alle Einsätze einer Person, die einen Monat berühren, zeitabschnittsbezogen

   Quelle je Tag: die bestätigte Ist-Zeit (`erfassung`), sonst der Stempel mit vollständigen Zeitpunkten (unbestätigt).
   Dazu Vorschläge zur Zusammenführung getrennt gestempelter Einsätze (einsatzVorschlaege), die Ruhezeit ab dem
   tatsächlichen Ende und der Schattenvergleich der Zuschlagsanteile. Liest nur; keine Uhr, kein Schreiben, keine
   Bewertung der Rechtmäßigkeit. Geteilte Dienste werden gezählt ausgelassen, nie halb gerechnet.
   ========================================================================== */
import { einsatzAuswerten, einsatzAusStempel, einsatzAusErfassung, einsatzAbschlussSperre, einsatzVorschlaege,
  ruheFolge, EINSATZ_HARTGRENZE_TAGE } from "./einsatz.mjs";
import { schattenMonat } from "./einsatz-schatten.mjs";
import { feiertagFuer } from "./isteinfrieren.mjs";
import { alterAm, addDays } from "./schutzpruefung.mjs";
import { abschlussSperre } from "./monatsabschluss.mjs";
import { kalendertagEcht } from "./betriebszeit.mjs";

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** @param {any} m Betrieb @param {any} p Person dieses Betriebs @param {string} ym „JJJJ-MM" */
export function einsatzUebersicht(m, p, ym) {
  const erfassung = objekt(m.erfassung) ? m.erfassung : {};
  const stempel = objekt(m.einstempeln) ? m.einstempeln : {};
  const praefix = `${p.id}|`;
  /* Ein Einsatz aus einem früheren Schichttag kann in den Monat reichen: bis zur Hartgrenze zurück. */
  const ab = addDays(`${ym}-01`, -EINSATZ_HARTGRENZE_TAGE);
  const tage = [...new Set([...Object.keys(erfassung), ...Object.keys(stempel)]
    .filter((k) => k.startsWith(praefix)).map((k) => k.slice(praefix.length)))]
    .filter((t) => kalendertagEcht(t) && t >= ab && t.slice(0, 7) <= ym).sort();

  const einsaetze = [];
  let ausgelassen = 0;
  for (const tag of tage) {
    const er = erfassung[praefix + tag], st = stempel[praefix + tag];
    const bestaetigt = objekt(er) && er.bestaetigt === true;
    if ((bestaetigt && objekt(er.zweiterAbschnitt)) || (!bestaetigt && objekt(st) && objekt(st.abschnitt2))) {
      if (tag.slice(0, 7) === ym) ausgelassen++;
      continue;
    }
    /* Eine bestätigte Ist-Zeit ohne Uhrzeiten wird nicht durch den Stempel ersetzt. */
    const ein = bestaetigt ? einsatzAusErfassung(er, tag) : einsatzAusStempel(st);
    if (!ein) continue;
    const alter = alterAm(p.geburtstag || p.geburtsdatum, tag);
    const a = einsatzAuswerten(ein, { jugendlich: alter !== null && alter < 18,
      feiertag: (t) => { const f = feiertagFuer(m, t, p); return f ? String(f) : null; } });
    if ("fehler" in a) {
      if (tag.slice(0, 7) === ym) einsaetze.push({ tag, quelle: bestaetigt ? "erfassung" : "stempel", bestaetigt, fehler: a.fehler });
      continue;
    }
    if (!a.monate.includes(ym)) continue;
    const auswertung = { ...a, ok: undefined };
    einsaetze.push({ tag, quelle: bestaetigt ? "erfassung" : "stempel", bestaetigt,
      korrigiert: !bestaetigt && Array.isArray(st.korrekturen) && st.korrekturen.length > 0,
      abgeschlossen: !!einsatzAbschlussSperre(m, a.startAm, a.endeAm), auswertung });
  }

  const gerechnet = einsaetze.filter((e) => e.auswertung).map((e) => e.auswertung);
  return { person: String(p.id), monat: ym, einsaetze, ausgelassen,
    vorschlaege: einsatzVorschlaege(m, p.id).filter((v) => v.beginnTag.slice(0, 7) === ym || v.endeTag.slice(0, 7) === ym),
    ruhe: ruheFolge(gerechnet, { einstellung: m.einstellungen && m.einstellungen.ruhezeit }),
    /* Abgeschlossene Monate rechnen aus ihrem Freeze: kein Schattenvergleich (einsatz-schatten.mjs, Kopf). */
    schatten: abschlussSperre(m, `${ym}-01`) ? null : schattenMonat(m, p, ym) };
}
