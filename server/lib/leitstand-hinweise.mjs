/* ==========================================================================
   LEITSTAND-HINWEISE OHNE KI (WP-I29: F11 Frühwarnungen, F12 Abschluss-Prüfliste, F4 Wochenbriefing)

   Die deterministische Seite der drei Funktionen der Spezifikation: nur Ereignisse, die eine Schwelle verletzen, feste
   Reihenfolge, gleiche Eingabe = gleiche Ausgabe. Kein Modell, kein Netz, kein Schreiben, keine Ablage, kein Nachtlauf —
   gerechnet auf Anforderung. Nur Zählwerte, Tage und Dienst-/Einheitsnamen, nie Personen. Keine Vorhersage über Einzelne.

   Schwellen: K-40 Unterdeckung 21 Tage, K-42 Nachweise 21 Tage. K-41 (Überstundengrenze) hat im Betrieb kein Feld, und
   für „Zuschlagszuordnung“, „Vormonatsabweichung“ und „fehlende Zeiterfassung“ (F12) ist nicht festgelegt, was zählt:
   diese stehen unter `nichtBewertet`, nie still.
   ========================================================================== */
import { pruefen } from "./engine/befunde.mjs";
import { besetzung, stundenkonto } from "./engine/plan.mjs";
import { nachweisStand, imDienst, imDienstZeitraum } from "./fachpruefung.mjs";
import { ohneEintrittPrueffaelle } from "./isteinfrieren.mjs";
import { offenePunkte } from "./monatsabschluss.mjs";
import { addDays } from "./regelwerk.mjs";

export const LEITSTAND_SCHWELLEN = Object.freeze({ unterdeckungTage: 21, nachweisTage: 21, briefingTage: 7 });
export const LEITSTAND_GRENZE = Object.freeze({ personenTage: 200000, ereignisse: 200 });
/** Verbindliche, ehrliche Liste der nicht deterministisch bewerteten Prüffelder (nie still, nie erfunden). */
export const LEITSTAND_NICHT_BEWERTET = Object.freeze({
  F11: Object.freeze(["ueberstundengrenze"]),
  F12: Object.freeze(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]),
});
export const LEITSTAND_NICHT_BEWERTET_GRUENDE = Object.freeze({
  ueberstundengrenze: "Im Betrieb ist keine verbindliche Überstundengrenze als Datenfeld hinterlegt.",
  zuschlagszuordnung: "Die Zuschlagszuordnung ist fachlich nicht abschließend festgelegt und wird vorläufig nicht automatisch bewertet.",
  vormonatsabweichung: "Für Abweichungen zum Vormonat ist keine verbindliche Schwellen- oder Vergleichsregel festgelegt.",
  fehlende_zeiterfassung: "Es ist nicht festgelegt, welche fehlenden Zeiterfassungen gegenüber Plan oder Abwesenheit als Fehler zählen.",
});

const nein = (grund) => ({ ok: false, grund });
const liste = (x) => (Array.isArray(x) ? x : []);
const personen = (n) => `${n} ${n === 1 ? "Person" : "Personen"}`;
const datumText = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const vergleich = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const nachDatum = (a, b) => vergleich(a.datum, b.datum) || vergleich(a.art, b.art) || vergleich(a.id, b.id);

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const istDatum = (s) => typeof s === "string" && TAG.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

function pruefbar(m, tage) {
  if (!m || !Array.isArray(m.personen) || !Array.isArray(m.dienstarten) || !Array.isArray(m.einheiten)
    || !m.einstellungen || typeof m.einstellungen !== "object" || Array.isArray(m.einstellungen)) return "betrieb-ungueltig";
  return m.personen.length * tage > LEITSTAND_GRENZE.personenTage ? "aufwand" : null;
}

/** Offene Stellen je Tag und Dienst (Besetzung wie im Plan; „Bedarf nicht festgelegt“ ist keine Unterdeckung). */
function unterdeckungen(m, von, bis) {
  const aus = [];
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    const b = besetzung(m, d);
    for (const da of m.dienstarten) {
      const e = b[da.id];
      if (!e || e.bedarfOffen) continue;
      const fehlt = Math.max(0, -e.diff);
      if (!fehlt && !e.qualFehlt) continue;
      aus.push({ id: `unterdeckung|${d}|${da.id}`, art: "unterdeckung", datum: d, anzahl: fehlt, ziel: "plan",
        satz: `${da.name} am ${datumText(d)}: ${fehlt ? `${fehlt === 1 ? "1 Person fehlt" : `${fehlt} Personen fehlen`}` : "nötige Qualifikation fehlt"}.` });
    }
  }
  return aus;
}

/** Befunde der Planprüfung, je Tag gezählt. */
function befundeJeTag(befunde, art, ziel, satz) {
  const je = new Map();
  for (const x of befunde) je.set(x.datum, (je.get(x.datum) || 0) + 1);
  return [...je].map(([d, n]) => ({ id: `${art}|${d}`, art, datum: d, anzahl: n, ziel, satz: satz(n, datumText(d)) }));
}

/** Nachweise, die im Zeitraum ablaufen (ohne Nur-Status-Nachweise: sie haben kein Datum). */
function nachweisAblaeufe(m, heute, tage) {
  const je = new Map();
  for (const p of m.personen) {
    if (!imDienst(p, heute)) continue;
    for (const q of liste(p.qualifikationen)) {
      const s = nachweisStand(m, p, q, heute);
      if (s.ablauf && s.tage >= 0 && s.tage <= tage) je.set(s.ablauf, (je.get(s.ablauf) || 0) + 1);
    }
  }
  return [...je].map(([d, n]) => ({ id: `nachweisablauf|${d}`, art: "nachweisablauf", datum: d, anzahl: n, ziel: "personal",
    satz: `${n === 1 ? "1 Nachweis läuft" : `${n} Nachweise laufen`} am ${datumText(d)} ab.` }));
}

/** F11. @param {any} m Betrieb @param {string} heute JJJJ-MM-TT */
export function fruehwarnungen(m, heute) {
  if (!istDatum(heute)) return nein("datum-ungueltig");
  const tage = LEITSTAND_SCHWELLEN.unterdeckungTage;
  const grund = pruefbar(m, tage + 1);
  if (grund) return nein(grund);
  const bis = addDays(heute, tage);
  const befunde = pruefen(m, heute, bis).filter((x) => x.datum >= heute && x.datum <= bis);
  const alle = [
    ...unterdeckungen(m, heute, bis),
    ...befundeJeTag(befunde.filter((x) => x.art === "ruhezeit"), "ruhezeit", "plan", (n, d) => `${n === 1 ? "1 Ruhezeitbefund" : `${n} Ruhezeitbefunde`} am ${d}.`),
    ...befundeJeTag(befunde.filter((x) => x.art === "urlaub"), "urlaubsueberschneidung", "plan", (n, d) => `Am ${d} ist die Urlaubsgrenze in ${n === 1 ? "1 Einheit" : `${n} Einheiten`} überschritten.`),
    ...nachweisAblaeufe(m, heute, LEITSTAND_SCHWELLEN.nachweisTage),
  ].sort(nachDatum);
  return { ok: true, von: heute, bis, ereignisse: alle.slice(0, LEITSTAND_GRENZE.ereignisse), abgeschnitten: alle.length > LEITSTAND_GRENZE.ereignisse,
    nichtBewertet: ["ueberstundengrenze"] };
}

const SCHWERE = Object.freeze({ pruefen: 1, hinweis: 2 });

/** F12. @param {any} m Betrieb @param {string} ym Monat JJJJ-MM */
export function abschlussPruefliste(m, ym) {
  if (typeof ym !== "string" || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(ym)) return nein("monat-ungueltig");
  const grund = pruefbar(m, 31);
  if (grund) return nein(grund);
  const von = `${ym}-01`;
  let bis = von;
  while (addDays(bis, 1).slice(0, 7) === ym) bis = addDays(bis, 1);
  let negativ = 0, kontoUnbekannt = 0;
  for (const p of m.personen) {
    if (!imDienstZeitraum(p, von, bis)) continue;
    const k = stundenkonto(m, p, ym);
    if (!Number.isFinite(k)) kontoUnbekannt++;
    else if (k < 0) negativ++;
  }
  const anfrageTag = (a) => (a && istDatum(a.von) ? a.von : (a && istDatum(a.datum) ? a.datum : null));
  const tausch = liste(m.anfragen).filter((a) => { const d = anfrageTag(a); return a && a.typ === "tausch" && a.status === "offen" && d !== null && d <= bis; }).length;
  const antraegeOffen = liste(m.anfragen).filter((a) => { const d = anfrageTag(a); return a && a.typ !== "tausch" && a.status === "offen" && d !== null && d <= bis; }).length;
  const ohneEintritt = ohneEintrittPrueffaelle(m, ym).length;
  const offen = offenePunkte(m, ym, undefined);
  /* offenePunkte liest nur m.einstempeln und m.erfassung — getrennt von m.anfragen (keine Doppelzählung zu antrag_offen). */
  const zaehl = (x) => (Number.isFinite(x) ? x : 0);
  const korrekturOffen = zaehl(offen.antraege);
  const selbstKlaerungOffen = zaehl(offen.selbstKlaerungen);
  const stempelOffen = zaehl(offen.offeneStempel);
  const pruefungOffen = zaehl(offen.zurPruefung);
  const punkte = [];
  const punkt = (art, anzahl, schwere, ziel, satz) => { if (anzahl) punkte.push({ id: `${art}|${ym}`, art, anzahl, schwere, ziel, satz }); };
  punkt("stempel_ohne_eintritt", ohneEintritt, "pruefen", "personal", `${personen(ohneEintritt)} mit Stempeln ohne Eintrittsdatum: Stunden nicht abgerechnet.`);
  punkt("tausch_offen", tausch, "pruefen", "tauschboerse", `${tausch === 1 ? "1 Tausch ist" : `${tausch} Tausche sind`} noch nicht bestätigt.`);
  punkt("antrag_offen", antraegeOffen, "pruefen", "antraege", `${antraegeOffen === 1 ? "1 weiterer Antrag ist" : `${antraegeOffen} weitere Anträge sind`} noch offen.`);
  punkt("korrektur_offen", korrekturOffen, "pruefen", "zeiten", `${korrekturOffen === 1 ? "1 Korrektur- oder Bestätigungsantrag ist" : `${korrekturOffen} Korrektur- oder Bestätigungsanträge sind`} noch offen.`);
  punkt("selbstklaerung_offen", selbstKlaerungOffen, "pruefen", "zeiten", `${selbstKlaerungOffen === 1 ? "1 Korrekturantrag in eigener Sache ist" : `${selbstKlaerungOffen} Korrekturanträge in eigener Sache sind`} offen (Klärung).`);
  punkt("stempel_unvollstaendig", stempelOffen, "pruefen", "zeiten", `${stempelOffen === 1 ? "1 Stempel ist" : `${stempelOffen} Stempel sind`} unvollständig oder mit Konflikt.`);
  punkt("konto_negativ", negativ, "hinweis", "konten", `${personen(negativ)} mit Stundenkonto im Minus.`);
  punkt("konto_nicht_verfuegbar", kontoUnbekannt, "hinweis", "konten", `Stundenkonto für ${personen(kontoUnbekannt)} nicht verfügbar.`);
  punkt("erfassung_unbestaetigt", pruefungOffen, "hinweis", "zeiten", `${pruefungOffen === 1 ? "1 Zeiterfassung ist" : `${pruefungOffen} Zeiterfassungen sind`} noch nicht bestätigt.`);
  punkte.sort((a, b) => SCHWERE[a.schwere] - SCHWERE[b.schwere] || vergleich(a.art, b.art));
  return { ok: true, ym, punkte, nichtBewertet: ["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"] };
}

const BRIEFING_RANG = Object.freeze({ verstoss: 1, luecke: 2, vorgang: 3, frist: 4 });

/** F4: die nächsten sieben Tage, Reihenfolge nach Schwere, Nähe, Anzahl. @param {any} m @param {string} heute */
export function wochenbriefing(m, heute) {
  if (!istDatum(heute)) return nein("datum-ungueltig");
  const grund = pruefbar(m, LEITSTAND_SCHWELLEN.briefingTage);
  if (grund) return nein(grund);
  const bis = addDays(heute, LEITSTAND_SCHWELLEN.briefingTage - 1);
  /* Unterbesetzung und Qualifikation stehen als Lücke, nicht noch einmal als Verstoß. */
  const verstoesse = pruefen(m, heute, bis).filter((x) => x.datum >= heute && x.datum <= bis && x.schwere === "danger" && x.art !== "besetzung" && x.art !== "qualifikation");
  const punkte = [
    ...befundeJeTag(verstoesse, "verstoss", "pruef", (n, d) => `${n === 1 ? "1 Verstoß" : `${n} Verstöße`} am ${d}.`),
    ...befundeJeTag(unterdeckungen(m, heute, bis), "luecke", "plan", (n, d) => `${n === 1 ? "1 Dienst ist" : `${n} Dienste sind`} am ${d} nicht ausreichend besetzt.`),
    ...nachweisAblaeufe(m, heute, LEITSTAND_SCHWELLEN.briefingTage - 1).map((x) => ({ ...x, id: `frist|${x.datum}`, art: "frist" })),
  ];
  const offen = liste(m.anfragen).filter((a) => a && a.status === "offen").length;
  if (offen) punkte.push({ id: "vorgang|offen", art: "vorgang", datum: heute, anzahl: offen, ziel: "antraege",
    satz: `${offen === 1 ? "1 Anfrage wartet" : `${offen} Anfragen warten`} auf eine Entscheidung.` });
  punkte.sort((a, b) => BRIEFING_RANG[a.art] - BRIEFING_RANG[b.art] || vergleich(a.datum, b.datum) || b.anzahl - a.anzahl || vergleich(a.id, b.id));
  return { ok: true, von: heute, bis, punkte: punkte.slice(0, LEITSTAND_GRENZE.ereignisse).map((p, i) => ({ id: p.id, art: p.art, prioritaet: i + 1, satz: p.satz, ziel: p.ziel })),
    abgeschnitten: punkte.length > LEITSTAND_GRENZE.ereignisse };
}
