/* ==========================================================================
   W-OP-73 — § 113c SGB XI (PeBeM) Hinweis-UI (Zero-Pin, kein JSX, Crystal 1.5)

   Ausgelagert aus pflegequal.jsx (V4-Pin bleibt unverändert); ohne JSX wie
   pflegequal-pflege.js / posten-pflege.js für V4-3b-Dateizahl-Parität.
   Rein hinweisgebend — keine gesetzliche Konformitätszusicherung, keine
   erfundenen Normwerte/Fachkraftquoten, strikte FN-12-Trennung.
   ========================================================================== */
import { createElement as h, Fragment } from "react";
import { bewertePebemEinheit } from "../../server/lib/modul-pebem.mjs";

const PEBEM_STATUS_TEXT = Object.freeze({
  geprueft: "geprüft",
  vorlaeufig: "vorläufig",
  abgelaufen: "abgelaufen",
  zurueckgezogen: "zurückgezogen",
});

function pebemFassungVon(m, fassung) {
  if (fassung && typeof fassung === "object" && !Array.isArray(fassung)) return fassung;
  const p = m && m.pebem;
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  if (Array.isArray(p.versionen)) {
    return p.versionen.length > 0 ? p.versionen[p.versionen.length - 1] : null;
  }
  if ("fassung" in p) {
    return p.fassung && typeof p.fassung === "object" && !Array.isArray(p.fassung) ? p.fassung : null;
  }
  return p;
}

const prozentText = (anteil) => (Number.isFinite(anteil) ? `${Math.round(anteil * 1000) / 10} %` : "nicht angegeben");

/**
 * Hinweisgebende Anzeige zu § 113c SGB XI (PeBeM) mit strikter Versorgungstrennung (FN-12).
 * Keine gesetzliche Konformitätszusicherung, keine erfundenen Normwerte, keine Sperrwirkung.
 *
 * @param {{ m?: any, einheit?: any, fassung?: any, heute?: string }} props
 */
export function PebemHinweis({ m, einheit, fassung, heute }) {
  if (!einheit || typeof einheit !== "object" || Array.isArray(einheit)) return null;
  const aktivFassung = pebemFassungVon(m, fassung);
  if (!aktivFassung) return null;
  let erg;
  try {
    erg = bewertePebemEinheit(einheit, {
      fassung: aktivFassung,
      qualifikationen: Array.isArray(m && m.qualifikationen) ? m.qualifikationen : [],
      pflegeNiveaus: Array.isArray(m && m.pflegeNiveaus) ? m.pflegeNiveaus : [],
      heute,
    });
  } catch {
    return null;
  }
  if (!erg || typeof erg !== "object") return null;
  const statusText = PEBEM_STATUS_TEXT[erg.pruefstatus] || PEBEM_STATUS_TEXT.vorlaeufig;
  const warnungen = (erg.warnungen || []).filter((t) => !(erg.zustand === "nicht_anwendbar" && (t === erg.grund || /\(null\)/.test(t))));
  const k = erg.kennzahlen;
  return h("section", {
    className: "karte-still",
    "data-modul": "pebem-113c",
    "aria-label": "Pflege-Personalbemessung (§ 113c SGB XI)",
  },
  h("p", null, "Pflege-Personalbemessung (§ 113c SGB XI) — rein hinweisgebend — keine gesetzliche Konformitätszusicherung"),
  h("p", null, `Version: ${erg.pebemVersion || "nicht angegeben"} · Stand: ${erg.stand || "nicht angegeben"} · Prüfstatus: ${statusText}`),
  erg.zustand === "nicht_anwendbar"
    ? h("p", { role: "note" }, `Nicht anwendbar: ${erg.grund || "Versorgungsform nicht vollstationär"}`)
    : h(Fragment, null,
      h("p", null, `Zustand: ${erg.zustand}`),
      k && k.bewohnerGesamt != null ? h("p", null, `Bewohner erfasst: ${k.bewohnerGesamt}`) : null,
      k && k.fachkraefte != null && k.pflegekraefte != null
        ? h("p", null, `Fachkräfte: ${k.fachkraefte} · Pflegekräfte: ${k.pflegekraefte}${Number.isFinite(k.fachkraftAnteilIst) ? ` · Fachkraftanteil (Ist): ${prozentText(k.fachkraftAnteilIst)}` : ""}`)
        : null,
      k && k.betreuungGetrennt != null
        ? h("p", null, `Betreuungskräfte (getrennt, nicht in § 113c gezählt): ${k.betreuungGetrennt}`)
        : null,
      k && Number.isFinite(k.fachkraftAnteilZiel)
        ? h("p", null, `Hinterlegter Zielanteil (unverbindlich): ${prozentText(k.fachkraftAnteilZiel)}${k.zielErreicht === true ? " (rechnerisch im Rahmen, keine Konformitätszusicherung)" : ""}${k.zielErreicht === false ? " (rechnerisch unterschritten, hinweisgebend)" : ""}`)
        : null),
  ...(erg.fehler || []).map((t, i) => h("p", { key: `f-${i}-${t}`, role: "note" }, `Hinweis (Eingabe): ${t}`)),
  ...warnungen.map((t, i) => h("p", { key: `w-${i}-${t}`, role: "note" }, `Warnung: ${t}`)));
}
