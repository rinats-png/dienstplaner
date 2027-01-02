/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { ISTDATEN_TEXT } from "../istdaten.js";
import { einheitAm, imDienst } from "../../server/lib/fachpruefung.mjs";
import { addDays, montag, dauerAm, ruhezeitStunden, ruhezeitAusgenommen, stundengrenzeHinweis, istNachtdienst } from "../regelwerk.js";
import { heute, fLang, fKurz } from "./datum.js";
import { n1, sgn, zweiterZeiten } from "./format.js";
import { stufeRang, ruhezeitStufe } from "../warnstufen.js";
import { pruefeSchicht as ppugvPruefen } from "../ppugv.js";
import { brancheVon } from "../../server/lib/branchen.mjs";
import { abwesenheitAm, besetzung, personTag, kontoPrognose, wochenStundenGeplant, hindernisBefunde, istFachkraft } from "./fachlogik.js";


/* ==========================================================================
   MANDANTENRECHNER
   Wie viele Planer-Zugänge, wie viele große Standorte — daraus ergibt sich
   der monatliche Preis. Die Zahl der Beschäftigten geht nicht mehr ein.
   ========================================================================== */

/* `preisFuer` steht in stufen.js: dieselbe Rechnung wie `preis(db, m)`,
   nur ohne einen echten Mandanten dahinter — für den Mandantenrechner,
   in dem der Betreiber eine Größe durchspielt, bevor es sie gibt, und
   für den öffentlichen Rechner vor der Anmeldung. */

const mitProbeAnfragen = (m, probeAnfragen) => (probeAnfragen && probeAnfragen.length
  ? { ...m, abwesenheiten: [...m.abwesenheiten, ...probeAnfragen.map((a) => ({
      id: `p_${a.id}`, personId: a.personId, art: a.art, von: a.von, bis: a.bis, notiz: "Probe" }))] }
  : m);

/** Auslastungsgrad der Woche ab `von`: wie viele Personen im Schichtdienst sind an mindestens einem Tag abwesend
 *  (mit den Probe-Anträgen)? { abwesend, gesamt, quote } — quote gerundet in Prozent. */
export function wochenQuote(m, von, probeAnfragen) {
  const mitProbe = mitProbeAnfragen(m, probeAnfragen);
  let abw = 0, gesamt = 0;
  for (const p of m.personen) {
    if (!imDienst(p, von) || p.imSchichtdienst === false) continue;
    gesamt++;
    for (let i = 0; i < 7; i++) if (abwesenheitAm(mitProbe, p.id, addDays(von, i))) { abw++; break; }
  }
  return { abwesend: abw, gesamt, quote: gesamt ? Math.round((abw / gesamt) * 100) : 0 };
}

/** Quote als Text: „unter 1 %“, solange jemand fehlt — eine gerundete 0 läse sich wie „niemand“. */
export const abwesendText = ({ quote, abwesend }) => (abwesend > 0 && quote === 0 ? "unter 1 %" : `${quote} %`);

function zaehleBesetzungsBefunde(m, d) {
  const b = besetzung(m, d);
  let anzahl = 0;
  for (const k of Object.keys(b)) {
    const e = b[k];
    if (e.diff < 0) anzahl += 1;
    const qual = e.qual;
    if (Array.isArray(qual)) {
      for (let i = 0; i < qual.length; i += 1) {
        if (!qual[i].ok) anzahl += 1;
      }
    }
  }
  return anzahl;
}

/** Kapazität einer Woche mit und ohne die ausgewählten Anträge. */
export function wochenKapazitaet(m, wochen, probeAnfragen) {
  const start = montag(heute());
  const probe = Array.isArray(probeAnfragen) ? probeAnfragen : [];
  const mitProbe = mitProbeAnfragen(m, probe);
  const out = [];
  for (let w = 0; w < wochen; w++) {
    const von = addDays(start, w * 7), bis = addDays(von, 6);
    const betroffen = probe.filter((a) => a.von <= bis && a.bis >= von);
    let jetzt = 0, dann = 0;
    for (let i = 0; i < 7; i += 1) {
      const d = addDays(von, i);
      const jTag = zaehleBesetzungsBefunde(m, d);
      jetzt += jTag;
      if (betroffen.length && betroffen.some((a) => a.von <= d && a.bis >= d)) {
        dann += zaehleBesetzungsBefunde(mitProbe, d);
      } else {
        dann += jTag;
      }
    }
    // Auslastungsgrad: wie viele Personen sind in dieser Woche abwesend?
    const { abwesend, quote } = wochenQuote(m, von, probe);
    out.push({ kw: w, von, bis, jetzt, dann,
      neu: Math.max(0, dann - jetzt), quote, abwesend,
      stand: dann > jetzt ? "kippt" : dann ? "eng" : "frei" });
  }
  return out;
}

/* ============================== MONATSPLAN =============================== */
/** Tagesindex-Bereich [startIdx, endIdx] einer Abwesenheit innerhalb eines Monatsrasters. */
export function monatsIndexBereich(a, von, bis, tageLaenge) {
  const pStart = a.von > von ? Number(a.von.slice(8, 10)) - 1 : 0;
  const pEnd = a.bis < bis ? Number(a.bis.slice(8, 10)) - 1 : tageLaenge - 1;
  return [
    Number.isFinite(pStart) ? Math.max(0, pStart) : 0,
    Number.isFinite(pEnd) ? Math.min(tageLaenge - 1, pEnd) : tageLaenge - 1,
  ];
}

/** Zählt Änderungsprotokoll-Einträge eines Monats (YYYY-MM). */
export function zaehleAenderungenImMonat(aenderungen, ym) {
  if (!Array.isArray(aenderungen)) return 0;
  let n = 0;
  const praefix = `${ym}-`;
  for (let i = 0; i < aenderungen.length; i += 1) {
    const a = aenderungen[i];
    if (a && typeof a.datum === "string" && a.datum.startsWith(praefix)) n += 1;
  }
  return n;
}
/* --------------------------------------------------------------------------
   MONATSLAGE

   Die Frage einer Planerin lautet nicht „wie sieht der Monat aus", sondern
   „wo muss ich ran". Bis hierher musste sie dafür rund fünfhundert Zellen
   absuchen — die Antwort stand im Raster, aber nirgends als Antwort.

   Ausgewertet wird, was ohnehin schon berechnet ist: besetzung() läuft für
   jeden Tag des Monats. Hier wird daraus nur eine Rangfolge.
   -------------------------------------------------------------------------- */
export function monatsLage(m, tage, bes) {
  const treffer = [];
  /* ANW-T04-2: Ohne festgelegten Bedarf (nur 0 oder offen) gibt es nichts zu erfüllen — das Fazit darf dann nicht
     „besetzt“ sagen. */
  let mitBedarf = false, ohneBedarf = false;
  for (const d of tage) {
    const je = bes[d] || {};
    let stufe = 0;
    const gruende = [];
    for (const [dienstId, b] of Object.entries(je)) {
      const da = m.dienstarten.find((x) => x.id === dienstId);
      const name = da ? da.kurz || da.name : dienstId;
      if (b.bedarfOffen) ohneBedarf = true;
      else if (b.soll > 0 || (b.qual || []).length > 0) mitBedarf = true;
      if (b.status === "danger") {
        stufe = 2;
        gruende.push(`${name} ${b.anzahl - b.soll}`);
      } else if (b.status === "warn") {
        stufe = Math.max(stufe, 1);
        gruende.push(`${name} ${b.anzahl - b.soll}`);
      }
      /* Eine fehlende Fachkraft wiegt schwerer als eine fehlende Kraft:
         Die Quote ist in der Pflege nachweispflichtig. */
      if (b.qualFehlt) { stufe = 2; gruende.push(`${name} Quote`); }
    }
    if (stufe) treffer.push({ datum: d, stufe, text: gruende.slice(0, 2).join(" · ") });
  }
  return {
    tage: treffer,
    mitBedarf, ohneBedarf,
    dringend: treffer.filter((x) => x.stufe === 2).length,
    knapp: treffer.filter((x) => x.stufe === 1).length,
  };
}

/* ==========================================================================
   SCHNELLBESETZUNG — aus dem Lagebild heraus
   Zeigt vor dem Eintragen, welche Folgen die Einteilung hätte, und bietet
   als Alternative die Anfrage über einen Nachrichtendienst an.
   ========================================================================== */
/** Was passiert, wenn diese Person diesen Dienst übernimmt? */
export function folgenPruefen(m, person, datum, dienstId) {
  const da = m.dienstarten.find((x) => x.id === dienstId);
  if (!da) return { hindernisse: [], hinweise: [] };
  /* Einmal geprüft (WP-11): Hindernisse ab „Achtung" — darin auch die
     weichen Schutzregeln, wie im Warndialog —, als Hinweis nur nicht
     Bewertbares und die Wochenstundengrenze. Kein Befund doppelt. */
  const bef = hindernisBefunde(m, person, datum, da);
  /* Die Nachbartage nennt die Schleife unten selbst (ab dem letzten Abschnitt): kein doppelter Ruhezeitbefund des geteilten Dienstes. */
  const nachbar = (b) => (b.regel === "ruhezeitGeteilt" || b.regel === "ruhezeitGeteiltBetrieb") && (b.tag === addDays(datum, -1) || b.tag === addDays(datum, 1));
  const hind = bef.filter((b) => stufeRang(b.stufe) >= 2 && !nachbar(b)).map((b) => b.text);
  const hinweise = bef.filter((b) => b.stufe === "hinweis" && !nachbar(b)).map((b) => ({ art: "warn", text: b.text }));
  const grenze = stundengrenzeHinweis(person, da, datum, () => wochenStundenGeplant(m, person, datum));
  if (grenze) hinweise.push({ art: "warn", text: grenze.text });
  const map = Object.fromEntries(m.dienstarten.map((x) => [x.id, x]));

  // Folgeschichten in beide Richtungen ausdrücklich benennen
  for (const off of [-1, 1]) {
    const dd = addDays(datum, off);
    const t = personTag(m, person, dd);
    if (!t.dienstId) continue;
    const other = map[t.dienstId];
    if (!other) continue;
    /* Ruhezeit ab Ende der täglichen Arbeitszeit (geteilter Dienst: letzter Abschnitt) bis zum Beginn des ersten — die eine
       Rechnung ruhezeitStunden (mit Zeitumstellung, Betreiberentscheidung 12.12.2026). Rufbereitschaft zählt nicht. */
    if (!other.start || !other.ende || ruhezeitAusgenommen(other) || ruhezeitAusgenommen(da)) continue;
    const ruhe = off > 0 ? ruhezeitStunden(datum, da, other, 1) : ruhezeitStunden(dd, other, da, 1);
    /* Dieselbe Bewertung wie in hindernisBefunde (ruhezeitStufe): Gesetz
       unterschritten → danger, nur Betriebsgrenze → warn. Bis WP-11 rechnete
       folgenPruefen mit eigener Grenze und meldete beides als danger. */
    const rs = ruhezeitStufe(ruhe, m.einstellungen.ruhezeit, person, off > 0 ? datum : dd);
    hinweise.push({ art: rs === "recht" ? "danger" : rs ? "warn" : "info",
      text: off > 0
        ? `Am Folgetag ${fKurz(dd)} bereits ${other.name} (${other.start}–${other.ende}${zweiterZeiten(other)}) — Ruhezeit ${n1(Math.max(0, ruhe))} h`
        : `Am Vortag ${fKurz(dd)} bereits ${other.name} (${other.start}–${other.ende}${zweiterZeiten(other)}) — Ruhezeit ${n1(Math.max(0, ruhe))} h` });
  }
  // Dienste in Folge nach der Einteilung
  let serie = 1;
  for (let i = 1; i <= 10; i++) { if (personTag(m, person, addDays(datum, -i)).dienstId) serie++; else break; }
  for (let i = 1; i <= 10; i++) { if (personTag(m, person, addDays(datum, i)).dienstId) serie++; else break; }
  if (serie > m.einstellungen.maxFolge)
    hinweise.push({ art: "danger", text: `Ergibt ${serie} Dienste am Stück, Grenzwert ist ${m.einstellungen.maxFolge}` });
  else if (serie >= m.einstellungen.maxFolge - 1)
    hinweise.push({ art: "warn", text: `Ergibt ${serie} Dienste am Stück` });

  // Wochenarbeitszeit
  const mo = montag(datum);
  let std = dauerAm(datum, da);
  for (let i = 0; i < 7; i++) {
    const tag = addDays(mo, i);
    const t = personTag(m, person, tag);
    if (t.dienstId && tag !== datum) { const x = map[t.dienstId]; if (x) std += dauerAm(tag, x); }
  }
  if (std > 48) hinweise.push({ art: "danger", text: `Ergibt ${n1(std)} h in dieser Kalenderwoche — über der Höchstgrenze von 48 h` });
  else if (std > 44) hinweise.push({ art: "warn", text: `Ergibt ${n1(std)} h in dieser Kalenderwoche` });

  const kto = kontoPrognose(m, person, datum.slice(0, 7));
  /* Ohne Ist-Daten keine Hochrechnung — null + Dauer wäre eine erfundene Zahl. */
  hinweise.push({ art: "info", text: kto === null ? `Stundenkonto: ${ISTDATEN_TEXT}` : `Stundenkonto danach etwa ${sgn(kto + dauerAm(datum, da))} h` });
  return { hindernisse: hind, hinweise, dienstart: da };
}

/** Vorformulierte Anfrage für einen Nachrichtendienst. */
export function anfrageText(m, datum, dienstId, fehlt) {
  const da = m.dienstarten.find((x) => x.id === dienstId);
  return [
    `${m.name} — kurzfristige Dienstanfrage`,
    ``,
    `${fLang(datum)}`,
    `${da ? `${da.name}, ${da.start} bis ${da.ende}${zweiterZeiten(da, " bis ")} Uhr` : dienstId}`,
    da && da.ort ? `Ort: ${da.ort}` : ``,
    fehlt === 1 ? "Es fehlt 1 Person." : fehlt > 1 ? `Es fehlen ${fehlt} Personen.` : `Verstärkung gesucht.`,
    ``,
    `Wer übernehmen kann, bitte kurz zurückmelden.`,
  ].filter(Boolean).join("\n");
}

const PPUGV_BRANCHEN = new Set(["pflege", "klinik"]);

/** Gelten PpUGV und PPP-RL für die Branche des Betriebs? Altkennungen löst brancheVon auf. */
export function ppugvBrancheAktiv(branche) {
  return PPUGV_BRANCHEN.has(brancheVon(branche).id);
}

/** Die Schicht-für-Schicht-Prüfung einer Einheit für die Tage eines Monats.
 *  Steht als eigene Funktion, weil Untergrenzen und Startseite dieselbe
 *  Antwort brauchen — gerechnet wird nur in ppugv.js. */
export function ppugvZeilen(m, einheit, tage) {
  if (!einheit) return [];
  /* Welche Dienstart zählt als Tag-, welche als Nachtschicht? Der Betrieb
     entscheidet das über das Nachtkennzeichen der Dienstart. */
  const schichtVon = (da) => (istNachtdienst(da) ? "nacht" : "tag");
  const aus = [];
  for (const d of tage) {
    for (const schicht of ["tag", "nacht"]) {
      const imDienstHeute = m.personen.filter((p) => {
        if (!imDienst(p, d)) return false;
        if (einheitAm(p, d) !== einheit.id) return false;
        const t = personTag(m, p, d);
        if (!t.dienstId) return false;
        const da = m.dienstarten.find((x) => x.id === t.dienstId);
        return da && schichtVon(da) === schicht;
      });
      const fach = imDienstHeute.filter((p) => istFachkraft(m, p)).length;
      const hilf = imDienstHeute.length - fach;
      const b = (m.belegung || {})[`${einheit.id}|${d}|${schicht}`] || {};
      aus.push({ datum: d, schicht,
        ...ppugvPruefen({ bereich: einheit.ppugvBereich || null, schicht, datum: d,
          patienten: b.patienten === undefined ? null : b.patienten,
          fachkraefte: fach, hilfskraefte: hilf }),
        erfasst: b.patienten !== undefined && b.patienten !== null && b.patienten !== "" });
    }
  }
  return aus;
}
