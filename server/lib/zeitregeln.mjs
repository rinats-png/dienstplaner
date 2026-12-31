/* ==========================================================================
   REGELHINWEISE ZU GESTEMPELTEN ZEITEN (WP-14, C3 und C4)

   Eine gestempelte Zeit ohne geplanten Dienst — und jede Korrektur einer
   Ist-Zeit — durchläuft vorher keine der Prüfungen, die der Plan durchläuft.
   Hier laufen sie nach: Pause (§ 4 ArbZG), Tageshöchstzeit (§ 3), Ruhezeit
   (§ 5) gegen die Nachbartage, Mutterschutz und Jugendschutz.

   Es sind Hinweise, keine Absagen: Gearbeitet ist gearbeitet, und die
   Leitung entscheidet mit dem Wissen darüber. Sie stehen im Korrekturereignis
   (`hinweise`) und in der Antwort. Ein Hinweis ist ein Text mit Kennung:
   { code, text }.
   ========================================================================== */

import { brutto, bruttoAm, dauerAm, fenster, pausePflicht, pausenAnwesenheit, pausenAnwesenheitAm, pausenLuecke, ruhezeitStunden, ruhezeitLageFuer, toMin, uhrversatz, HOECHST_TAG } from "./regelwerk.mjs";
import { alterAm, zweiterAbschnittLage } from "./schutzpruefung.mjs";
import { dienstAm } from "./fachpruefung.mjs";
import { giltAlsIst } from "./pruefstand.mjs";

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagPlus = (t, n) => new Date(Date.parse(`${t}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const zeitText = (h) => String(Math.round(h * 10) / 10).replace(".", ",");

/** Nacht im Sinne der Schutzgesetze für Hinweise: vor 6 oder nach 20 Uhr. */
const NACHT_VOR = "06:00", NACHT_NACH = "20:00";
function inderNacht(start, ende) {
  const s = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
  const e = Number(ende.slice(0, 2)) * 60 + Number(ende.slice(3));
  const nv = 6 * 60, nn = 20 * 60;
  return s < nv || s >= nn || e > nn || e <= nv || e <= s;      // über Mitternacht zählt immer
}

const alsZahl = (x) => {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x === "string" && x.trim() !== "") {
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

/**
 * Auflage C1: Die Pause muss kleiner sein als die Anwesenheit (Beginn bis Ende, auch über Mitternacht).
 * Sonst wäre die Netto-Dauer null oder negativ — und Konto, Lohn und Export mit ihr.
 * Mit Tag (WP-14b, M2) gilt die wirkliche Anwesenheit: In der Frühjahrsnacht sind
 * 01:00–04:00 zwei Stunden, in der Herbstnacht 01:00–03:00 drei (bruttoAm).
 * @param {string} start "HH:MM"
 * @param {string} ende  "HH:MM"
 * @param {number} pause Minuten
 * @param {string} [datum] "JJJJ-MM-TT" — der Tag des Beginns
 * @param {{start: string, ende: string}|null} [zweiter] geteilter Dienst (GD-B1): zweiter Abschnitt — die Pause ist die des
 *   ganzen Tages, die Anwesenheit sind dann beide Abschnitte zusammen (ohne die Lücke). Ein Abschnitt, der nicht hinter den
 *   ersten passt, bleibt außer Betracht (wie bei regelHinweise).
 * @returns {boolean} true, wenn die Pause die Anwesenheit erreicht oder übersteigt
 */
export function pauseZuLang(start, ende, pause, datum, zweiter) {
  let min = Math.round((TAG.test(String(datum || "")) ? bruttoAm(datum, { start, ende }) : brutto({ start, ende })) * 60);
  const lage2 = objekt(zweiter) && UHR.test(String(zweiter.start)) && UHR.test(String(zweiter.ende))
    ? zweiterAbschnittLage({ start, ende, zweiterAbschnitt: { start: zweiter.start, ende: zweiter.ende } }) : null;
  if (lage2) {
    const z = { start: zweiter.start, ende: zweiter.ende };
    const mitTag = TAG.test(String(datum || ""));
    const zTag = mitTag && lage2.von >= 1440 ? tagPlus(datum, Math.floor(lage2.von / 1440)) : datum;
    min += Math.round((mitTag ? bruttoAm(zTag, z) : brutto(z)) * 60);
  }
  const p = alsZahl(pause);
  return p !== null && p >= min;
}

/** Ab dieser Abweichung (Minuten) zwischen Uhrzeit-Dauer und gemessener Dauer ist ein Stempel zur Prüfung (M2). */
export const UHR_ABWEICHUNG_MINUTEN = 30;

/**
 * WP-14b (M2): Passt die gemessene Dauer eines Stempels (Minuten zwischen den eindeutigen Zeitpunkten) nicht
 * zu den gespeicherten Uhrzeiten? Gerechnet mit Zeitumstellung (bruttoAm). An gewöhnlichen Tagen und in der
 * Frühjahrsnacht stimmen beide überein; in der Herbstnacht ist „02:00–02:59" zweimal da — dann weichen sie um
 * eine Stunde oder fast einen Tag ab. Die Schwelle (30 min) fängt auch die Abweichung von genau 60 Minuten.
 * @returns {boolean}
 */
export function uhrDauerAbweichend(datum, start, ende, minuten) {
  const m = alsZahl(minuten);
  if (!TAG.test(String(datum)) || !UHR.test(String(start)) || !UHR.test(String(ende)) || m === null) return false;
  return Math.abs(Math.round(bruttoAm(datum, { start, ende }) * 60) - m) > UHR_ABWEICHUNG_MINUTEN;
}

/**
 * WP-14b (M1): Ein Abweisungsgrund, wie er ins Betriebsprotokoll (Spur) darf — die Spur liest der Betreiber.
 * Uhrzeiten, Tage und Person|Tag-Schlüssel fallen heraus (Ist-Zeiten sind Personendaten; WP-16b); der Rest des Satzes bleibt als Grund lesbar.
 * @param {unknown} grund
 * @returns {string}
 */
export const spurGrund = (grund) => String(grund ?? "")
  .replace(/[^\s|:]+\|\d{4}-\d{2}-\d{2}/g, "…")                         // WP-16b: weder Person|Tag
  .replace(/\d{4}-\d{2}-\d{2}/g, "…")                                    // noch ein bloßer Tag; ein Monat (JJJJ-MM) bleibt
  .replace(/\b([01]?\d|2[0-3]):[0-5]\d\b/g, "…").slice(0, 300);

/** WP-14b (M1): Hinweise im Protokoll nur als Anzahl — nie die Kennungen (MUTTERSCHUTZ, JUGENDSCHUTZ: Art. 9). */
export const spurHinweise = (hinweise) => {
  const n = Array.isArray(hinweise) ? hinweise.length : 0;
  return n ? ` · ${n} ${n === 1 ? "Hinweis" : "Hinweise"}` : "";
};

/**
 * Hinweise zu einer Ist-Zeit.
 * @param {any} m        Betrieb (personen, erfassung, einstellungen)
 * @param {string|number} personId
 * @param {string} datum "JJJJ-MM-TT"
 * @param {{start: string, ende: string, pause?: (number|null), zweiterAbschnitt?: ({start: string, ende: string}|null)}} ist
 *   zweiterAbschnitt: geteilter Dienst (W56 D-2, Review Nr. 1/2) — § 3 zählt beide Abschnitte, eine Lücke ab 15 min ist
 *   Ruhepause (§ 4, W13 L-3), die Ruhezeit (§ 5) läuft ab dem Ende des zweiten; ungültig bleibt er außer Betracht.
 * @returns {Array<{code: string, text: string}>}
 */
export function regelHinweise(m, personId, datum, ist) {
  const aus = [];
  if (!objekt(ist) || !UHR.test(String(ist.start)) || !UHR.test(String(ist.ende)) || !TAG.test(String(datum))) return aus;
  const pauseRoh = alsZahl(ist.pause);
  const pause = pauseRoh !== null && pauseRoh >= 0 ? pauseRoh : 0;
  const z2 = objekt(ist.zweiterAbschnitt) ? { start: ist.zweiterAbschnitt.start, ende: ist.zweiterAbschnitt.ende } : null;
  const geteilt = !!z2 && !!zweiterAbschnittLage({ start: ist.start, ende: ist.ende, zweiterAbschnitt: z2 });
  const dienst = geteilt ? { start: ist.start, ende: ist.ende, pause, zweiterAbschnitt: z2 } : { start: ist.start, ende: ist.ende, pause };
  /* Mit Zeitumstellung (WP-14b, M2). Geteilt: beide Abschnitte (dauerAm), Anwesenheit ohne Lücke ab 15 min ebenfalls mit Zeitumstellung. */
  const z = geteilt ? zweiterAbschnittLage(dienst) : null;
  let anwesend;
  if (geteilt) {
    const [von, bis] = fenster(datum, dienst);
    const basis = von - toMin(dienst.start);
    const versatz = uhrversatz(von, bis) + (z ? uhrversatz(basis + z.von, basis + z.bis) : 0);
    anwesend = Math.max(0, Math.round((pausenAnwesenheit(dienst) + versatz / 60) * 100) / 100);
  } else {
    anwesend = bruttoAm(datum, dienst);
  }
  const netto = geteilt ? dauerAm(datum, dienst) : anwesend - pause / 60;
  /* Unrundete Minuten für Schwellen (sonst z. B. 580/60 = 9,67 h → +12 s Fehlalarm an 4,5/6/9 h). */
  const anwesendExakt = pausenAnwesenheitAm(datum, dienst);
  const pruefNetto = (Math.round(anwesendExakt * 60) - pause) / 60;
  const luecke = geteilt ? pausenLuecke(dienst) : 0;
  const p = (m && Array.isArray(m.personen) ? m.personen : []).find((x) => x && String(x.id) === String(personId));
  const alter = p ? alterAm(p.geburtstag || p.geburtsdatum, datum) : null;
  const jugendlich = alter !== null && alter < 18;

  /* C4: Pause (§ 4 ArbZG; Jugendliche § 11 JArbSchG, WP-16) — gegen die Anwesenheit gerechnet (wie pauseGenuegt:
     eine Lücke unter 15 min zählt als Anwesenheit, W13 L-1). */
  const noetig = pausePflicht(pruefNetto, jugendlich);
  const norm = jugendlich ? "§ 11 JArbSchG" : "§ 4 ArbZG";
  if (pause + luecke < noetig)
    aus.push({ code: "PAUSE", text: pause
      ? `Pause ${pause} min eingetragen, nötig sind ${noetig} min bei ${zeitText(anwesend)} h Anwesenheit (${norm}).`
      : `Keine Pause erfasst, nötig sind ${noetig} min bei ${zeitText(anwesend)} h Anwesenheit (${norm}).` });

  /* Die Pause macht den größten Teil der Anwesenheit aus: ein Hinweis, keine Sperre (die Sperre ist pauseZuLang). */
  if (pause > 0 && pause * 2 > anwesend * 60 && !pauseZuLang(ist.start, ist.ende, pause, datum, geteilt ? z2 : undefined))
    aus.push({ code: "PAUSE_LANG", text: `Pause ${pause} min bei ${zeitText(anwesend)} h Anwesenheit — die Pause ist der größte Teil der Schicht. Bitte prüfen.` });

  /* C3: Tageshöchstzeit (§ 3 ArbZG). */
  if (netto > HOECHST_TAG)
    aus.push({ code: "TAGESGRENZE", text: `${zeitText(netto)} h netto — mehr als ${HOECHST_TAG} h werktäglich lässt § 3 ArbZG auch mit Ausgleich nicht zu.` });

  /* C3: Ruhezeit (§ 5 ArbZG) zu den bestätigten Zeiten des Vor- und Folgetags. */
  const erf = objekt(m && m.erfassung) ? m.erfassung : {};
  /* Grenze nie unter 11 h (Jugendliche < 18: mind. 12 h, § 13 JArbSchG), fehlend oder ungültig 11 h. */
  const einstellungRuhe = m && m.einstellungen ? m.einstellungen.ruhezeit : undefined;
  const nachbar = (t) => {
    let e = erf[`${personId}|${t}`];
    if (!giltAlsIst(e)) return null;
    /* „Wie geplant“ bestätigt (Beginn und Ende leer) ist die Planzeit, samt zweitem Abschnitt — wie in istdaten.mjs. */
    if (!e.start && !e.ende && p) {
      const id = dienstAm(m, p, t);
      const da = id ? (m.dienstarten || []).find((x) => x && String(x.id) === String(id)) : null;
      if (da) e = da;
    }
    if (!(UHR.test(String(e.start)) && UHR.test(String(e.ende)))) return null;
    /* Mit zweitem Abschnitt (W56, Review Nr. 2): ruhezeitStunden rechnet ab dessen Ende. */
    return objekt(e.zweiterAbschnitt) ? { start: e.start, ende: e.ende, zweiterAbschnitt: { start: e.zweiterAbschnitt.start, ende: e.zweiterAbschnitt.ende } }
      : { start: e.start, ende: e.ende };
  };
  const davorTag = tagPlus(datum, -1);
  const davor = nachbar(davorTag);
  if (davor) {
    const h = ruhezeitStunden(davorTag, davor, dienst, 1);
    const lage = ruhezeitLageFuer(einstellungRuhe, p, davorTag);
    const hinw = lage.hinweis && lage.angehoben !== "jugendschutz" ? ` ${lage.hinweis}.` : "";
    const normRuhe = lage.jugendlich ? "§ 13 JArbSchG" : "§ 5 ArbZG";
    if (!(h >= lage.stunden)) aus.push({ code: "RUHEZEIT", text: `Nur ${zeitText(h)} h Ruhezeit seit dem Dienst am Vortag (nötig: ${lage.stunden} h, ${normRuhe}).${hinw}` });
  }
  const danach = nachbar(tagPlus(datum, 1));
  if (danach) {
    const h = ruhezeitStunden(datum, dienst, danach, 1);
    const lage = ruhezeitLageFuer(einstellungRuhe, p, datum);
    const hinw = lage.hinweis && lage.angehoben !== "jugendschutz" ? ` ${lage.hinweis}.` : "";
    const normRuhe = lage.jugendlich ? "§ 13 JArbSchG" : "§ 5 ArbZG";
    if (!(h >= lage.stunden)) aus.push({ code: "RUHEZEIT", text: `Nur ${zeitText(h)} h Ruhezeit bis zum Dienst am Folgetag (nötig: ${lage.stunden} h, ${normRuhe}).${hinw}` });
  }

  /* C3: Mutterschutz und Jugendschutz — Zeiten vor 6 und nach 20 Uhr. */
  if (p && (inderNacht(ist.start, ist.ende) || (geteilt && inderNacht(z2.start, z2.ende)))) {
    if (p.mutterschutz === true)
      aus.push({ code: "MUTTERSCHUTZ", text: `Arbeit zwischen ${NACHT_NACH} und ${NACHT_VOR} Uhr bei Mutterschutz (§ 5 MuSchG) — bitte prüfen.` });
    if (jugendlich)
      aus.push({ code: "JUGENDSCHUTZ", text: `Arbeit zwischen ${NACHT_NACH} und ${NACHT_VOR} Uhr bei einer Person unter 18 Jahren (§ 14 JArbSchG) — bitte prüfen.` });
  }
  return aus;
}
