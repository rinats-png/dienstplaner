/* ==========================================================================
   MASCHINENQUALIFIKATIONEN — Qualifikationen je Anlage anlegen (M-UI-4, WP-19 Strang C)

   Kein JSX (wie posten-pflege.js): maschinenqual.jsx (Matrix) bleibt
   unverändert (V4-Pin). Die Matrix Person × Anlage blieb leer, solange es
   weder Anlagen (anlagen-pflege.js) noch Kompetenzen zu Anlagen gab; die
   Kompetenzansicht kennt das Merkmal „befähigte Person“ nicht.

   Je Anlage legt die Maske eine Bedienungskompetenz und eine Kompetenz
   „befähigte Person“ (M3 a, zählt nicht als Bedienung) aus der Vorlage
   maschinenKompetenzVorlage an (Wiederholung 12 Monate, M2 a, vorläufig).
   Die Nachweise je Person werden wie bisher in der Ansicht Kompetenzen
   erfasst; die Matrix liest sie. Der Server prüft Form
   (maschinenqualZusammen), Rechte (Voll-Schreibweg: Leitung, Planung) und
   das wirkende Modul (modul-altwege.mjs).
   ========================================================================== */
import { createElement as h, useState } from "react";
import { istAnlage } from "../../server/lib/modul-anlagen.mjs";
import { maschinenKompetenzVorlage, pruefeMaschinenKompetenz, mitVollstaendigenNachweisen } from "../../server/lib/modul-maschinenqual.mjs";
import { kompetenzStand } from "../../server/lib/regelwerk.mjs";
import { QualifikationsMatrix } from "./maschinenqual.jsx";
import { RAHMEN, ZEILE, UEBERSCHRIFT, knopf, liste, neueKennung, meldungZeile, statusZeile, modulSchreibeVon, NUR_PLANUNG, useSpeicherStatus } from "./modul-pflege.js";

/** Der Schreibweg: Leitung und Planung, nur Feld kompetenzen, nur bei wirkendem Modul. @param {any} k @param {readonly any[]} [register] */
export const maschinenqualSchreibeVon = (k, register) => modulSchreibeVon(k, ["kompetenzen"], { modul: "maschinenqual", stufe: "planung", liste: register });

const idSchluessel = (id) => (typeof id === "string" ? (id ? id : null) : typeof id === "number" && Number.isFinite(id) ? String(id) : null);

/** Die Kompetenzen einer Anlage (Art „geraet“ mit Bezug auf die Anlage). @param {any} m @param {any} anlageId */
export const kompetenzenDerAnlage = (m, anlageId) => {
  const ziel = idSchluessel(anlageId);
  if (ziel === null) return [];
  return liste(m && m.kompetenzen).filter((k) => k.art === "geraet" && idSchluessel(k.betriebsmittelId) === ziel);
};

/**
 * Die Kompetenzen nach dem Anlegen einer Vorlage für die Anlage — oder ein Grund.
 * @param {any} m @param {any} anlage @param {boolean} befaehigt
 * @returns {{ kompetenzen: any[] } | { grund: string }}
 */
export function maschinenKompetenzAnlegen(m, anlage, befaehigt) {
  if (!istAnlage(anlage)) return { grund: "Keine Anlage." };
  if (kompetenzenDerAnlage(m, anlage.id).some((k) => (k.befaehigtePerson === true) === befaehigt))
    return { grund: `${befaehigt ? "Befähigte Person" : "Bedienung"} ist für ${anlage.name || "die Anlage"} schon angelegt.` };
  const k = { id: neueKennung("kmq", liste(m && m.kompetenzen).map((x) => x.id)), ...maschinenKompetenzVorlage(anlage, { befaehigt }) };
  const f = pruefeMaschinenKompetenz(k);
  return f ? { grund: f } : { kompetenzen: [...liste(m && m.kompetenzen), k] };
}

/** @param {{ m: any, schreibe: ((feld: string, wert: any) => void) | null }} props */
export function MaschinenQualPflege({ m, schreibe }) {
  const [meldung, setMeldung] = useState("");
  const [status, setStatus, warte] = useSpeicherStatus();
  const anlagen = liste(m && m.betriebsmittel).filter(istAnlage);
  if (!schreibe) return h("p", null, `Qualifikationen je Anlage: ${NUR_PLANUNG}`);
  if (!anlagen.length) return h("p", null, "Zuerst Anlagen anlegen (Modul Anlagenbindung).");
  const anlegen = (a, befaehigt) => {
    const r = maschinenKompetenzAnlegen(m, a, befaehigt);
    if ("grund" in r) { setMeldung(r.grund); setStatus(""); return; }
    setMeldung("");
    warte("Angelegt — wird gespeichert. Die Nachweise je Person erfasst du in der Ansicht Kompetenzen.", m, "kompetenzen", r.kompetenzen);
    schreibe("kompetenzen", r.kompetenzen);
  };
  return h("section", { "aria-label": "Qualifikationen je Anlage anlegen", style: { display: "grid", gap: 10, maxWidth: "100%" } },
    h("h4", { style: UEBERSCHRIFT }, "Qualifikationen je Anlage anlegen"),
    h("p", { style: { margin: 0 } }, "Je Anlage eine Bedienungskompetenz und eine Kompetenz „befähigte Person“ (zählt nicht als Bedienung), Wiederholung der Unterweisung jährlich (vorläufig, änderbar in der Ansicht Kompetenzen). Die Nachweise je Person stehen in der Ansicht Kompetenzen."),
    anlagen.map((a) => {
      const ks = kompetenzenDerAnlage(m, a.id);
      const hatBedienung = ks.some((k) => k.befaehigtePerson !== true);
      const hatBefaehigt = ks.some((k) => k.befaehigtePerson === true);
      return h("article", { key: a.id, "aria-label": `Qualifikationen ${a.name}`, style: { ...RAHMEN, display: "grid", gap: 6 } },
        h("h5", { style: UEBERSCHRIFT }, a.name),
        ks.length ? h("ul", { style: { margin: 0, paddingLeft: 18 } }, ks.map((k) => h("li", { key: k.id },
          `${k.name} — ${k.befaehigtePerson === true ? "befähigte Person" : "Bedienung"}${Number.isInteger(k.wiederholungMonate) ? `, Wiederholung alle ${k.wiederholungMonate} Monate` : ""}`)))
          : h("p", { style: { margin: 0 } }, "Noch keine Qualifikation hinterlegt."),
        h("div", { style: ZEILE },
          !hatBedienung && knopf(`Bedienung für ${a.name} anlegen`, () => anlegen(a, false)),
          !hatBefaehigt && knopf(`Befähigte Person für ${a.name} anlegen`, () => anlegen(a, true))));
    }),
    meldungZeile(meldung),
    statusZeile(status));
}

/** Die eine Oberfläche des Moduls am Ort „betrieb“: Matrix (maschinenqual.jsx) und Anlegen (index.js). */
export function MaschinenQualErgaenzung({ k, register }) {
  return h("div", { style: { display: "grid", gap: 10 } },
    /* M-MQ-1 (#706): bei vollständiger Sicht heißt ein fehlendes Feld „keine Nachweise“ (fehlt) — nur für die Anzeige, der Schreibweg bekommt k.m. */
    h(QualifikationsMatrix, { m: mitVollstaendigenNachweisen(k.m, k.nachweiseVollstaendig === true), datum: k.heute, stand: kompetenzStand }),
    h(MaschinenQualPflege, { m: k.m, schreibe: maschinenqualSchreibeVon(k, register) }));
}
