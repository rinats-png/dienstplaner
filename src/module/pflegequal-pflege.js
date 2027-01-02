/* ==========================================================================
   PFLEGEQUALIFIKATIONEN — Niveaus pflegen (M-UI-4, WP-19 Strang B)

   Kein JSX (wie posten-pflege.js): pflegequal.jsx (Verteilung) bleibt
   unverändert (V4-Pin).

   Niveaus sind Gruppen von Qualifikationen des Betriebs (Q1 a+b): Name,
   Gruppe (Fachkraft, Assistenz, Betreuung, Sonstige), Versorgungsform (nur
   wo angegeben) und die Qualifikationen. Nur die Leitung (org.edit). Die
   Maske prüft wie der Server (pruefePflegeNiveaus): bekannte
   Qualifikationen, jede höchstens in einem Niveau, Fachkraft-Qualifikationen
   nur als Fachkraft, Betreuungsqualifikationen (§ 43b SGB XI) nur in der
   Gruppe Betreuung (Q2 a, FN-14). Der Server entscheidet (pflegeZusammen).
   Besetzungswerte (Q3 b, W21-P): Moduleinstellungen mit Vorgabe 0 = keine Prüfung
   (parameter-pflege.js); die Werte sind fachlich offen und werden nie vorbelegt.
   ========================================================================== */
import { createElement as h } from "react";
import { pruefePflegeNiveaus, pflegequalBefunde, PFLEGE_GRUPPEN, PFLEGE_VERSORGUNG, PFLEGE_GRENZEN } from "../../server/lib/modul-pflegequal.mjs";
import { BRANCHENMODULE, modulAktiv } from "../../server/lib/branchenmodule.mjs";
import { PEBEM_STANDARD_VERSIONEN } from "../../server/lib/modul-pebem.mjs";
import { pruefeRegel } from "../../server/lib/regelbaukasten.mjs";
import { PflegeVerteilung } from "./pflegequal.jsx";
import { PebemHinweis } from "./pebem-hinweis.js";
import { ModulParameterPflege } from "./parameter-pflege.js";
import { RAHMEN, FELD, EINGABE, ZEILE, UEBERSCHRIFT, knopf, liste, neueKennung, meldungZeile, statusZeile, modulSchreibeVon, NUR_LEITUNG, useSpeicherStatus, useEntwurf, VERALTET } from "./modul-pflege.js";

const GRUPPE_TEXT = Object.freeze({ fachkraft: "Fachkraft", assistenz: "Assistenz", betreuung: "Betreuung (§ 43b SGB XI)", sonstige: "Sonstige" });
const VERSORGUNG_TEXT = Object.freeze({ "": "nicht angegeben", vollstationaer: "vollstationär", ambulant: "ambulant", beides: "beides" });

/** Schreibweg: nur die Leitung, nur pflegeNiveaus. @param {any} k @param {readonly any[]} [register] */
export const pflegeNiveausSchreibeVon = (k, register) => modulSchreibeVon(k, ["pflegeNiveaus"], { modul: "pflegequal", stufe: "leitung", liste: register });

/** @param {{ m: any, schreibe: ((feld: string, wert: any) => void) | null }} props */
export function PflegeNiveausPflege({ m, schreibe }) {
  const gespeichert = liste(m && m.pflegeNiveaus);
  const [entwurf, setEntwurf, veraltet, verwerfen] = useEntwurf(gespeichert);
  const [status, setStatus, warte] = useSpeicherStatus();
  if (!schreibe) return h("p", { style: { margin: 0 } }, `Pflegeniveaus: ${NUR_LEITUNG}`);
  const quals = liste(m.qualifikationen).filter((q) => q.id);
  const fehler = pruefePflegeNiveaus(entwurf, liste(m.qualifikationen), gespeichert) || "";
  const geaendert = JSON.stringify(entwurf) !== JSON.stringify(gespeichert);
  const setze = (id, patch) => setEntwurf(entwurf.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  return h("section", { "aria-label": "Pflegeniveaus pflegen", style: { display: "grid", gap: 10, maxWidth: "100%" } },
    h("h4", { style: UEBERSCHRIFT }, "Pflegeniveaus pflegen"),
    h("p", { style: { margin: 0 } }, "Niveaus als Gruppen von Qualifikationen. Betreuungskräfte (§ 43b SGB XI) zählen nie als Pflege- oder Fachkraft. Die Verteilung ist eine Kennzahl; geprüft wird nur gegen Mindestwerte, die der Betrieb in den Moduleinstellungen einträgt (0 = keine Prüfung, nur Hinweis)."),
    !quals.length && h("p", { style: { margin: 0 } }, "Der Betrieb hat noch keine Qualifikationen (Ansicht Betrieb, Qualifikationen)."),
    entwurf.map((n) => {
      const titel = n.name || "Neues Niveau";
      const nq = Array.isArray(n.qualifikationen) ? n.qualifikationen : [];
      return h("article", { key: n.id, "aria-label": `Niveau ${titel}`, style: { ...RAHMEN, display: "grid", gap: 8 } },
        h("label", { style: FELD }, "Name des Niveaus",
          h("input", { value: n.name || "", maxLength: PFLEGE_GRENZEN.nameMax, style: EINGABE, onChange: (e) => setze(n.id, { name: e.target.value }) })),
        h("label", { style: FELD }, `Gruppe von ${titel}`,
          h("select", { value: n.gruppe, style: EINGABE, onChange: (e) => setze(n.id, { gruppe: e.target.value }) },
            PFLEGE_GRUPPEN.map((g) => h("option", { key: g, value: g }, GRUPPE_TEXT[g] || g)))),
        h("label", { style: FELD }, `Versorgungsform von ${titel}`,
          h("select", { value: n.versorgung || "", style: EINGABE, onChange: (e) => setze(n.id, { versorgung: e.target.value || null }) },
            PFLEGE_VERSORGUNG.map((v) => h("option", { key: v || "leer", value: v || "" }, VERSORGUNG_TEXT[v || ""])))),
        quals.length > 0 && h("fieldset", { style: { margin: 0, display: "grid", gap: 4 } },
          h("legend", null, `Qualifikationen in ${titel}`),
          quals.map((q) => h("label", { key: q.id, style: ZEILE },
            h("input", { type: "checkbox", checked: nq.includes(q.id),
              onChange: (e) => setze(n.id, { qualifikationen: e.target.checked ? [...nq, q.id] : nq.filter((x) => x !== q.id) }) }),
            h("span", null, `${q.name || q.id}${q.fachkraft === true ? " (Fachkraft)" : ""}`)))),
        h("div", null, knopf(`Niveau ${titel} entfernen`, () => { setStatus(""); setEntwurf(entwurf.filter((x) => x.id !== n.id)); })));
    }),
    h("div", { style: ZEILE },
      knopf("Niveau hinzufügen", () => setEntwurf([...entwurf, { id: neueKennung("niv", entwurf.map((x) => x.id)), name: "", gruppe: "sonstige", versorgung: null, qualifikationen: [] }]),
        { disabled: entwurf.length >= PFLEGE_GRENZEN.niveaus })),
    meldungZeile(veraltet ? VERALTET : geaendert ? fehler : ""),
    statusZeile(geaendert ? "" : status),
    h("div", { style: ZEILE },
      knopf("Niveaus übernehmen", () => { schreibe("pflegeNiveaus", entwurf); warte("Niveaus übernommen — wird gespeichert.", m, "pflegeNiveaus", entwurf); }, { disabled: !geaendert || !!fehler || veraltet }),
      knopf("Niveaus verwerfen", () => { verwerfen(); setStatus(""); }, { disabled: !geaendert })));
}

/** Die eine Oberfläche des Moduls am Ort „tag“: Verteilung (pflegequal.jsx), Live-Hinweise (Q3 b), optionaler PeBeM-Hinweis (§ 113c SGB XI), Pflege der Niveaus und Einstellungen (index.js). */
export function PflegeQualErgaenzung({ k, register }) {
  const personen = Array.isArray(k && k.personenImDienst) ? k.personenImDienst : [];
  const da = k && Array.isArray(k.m && k.m.dienstarten) ? k.m.dienstarten.find((x) => x && x.id === k.dienstId) : null;
  const daName = (da && da.name) || (k && k.dienstId) || "aktuell";
  const einheit = (k && k.einheit)
    || (k && k.einheitId && Array.isArray(k.m && k.m.einheiten) ? k.m.einheiten.find((e) => e && e.id === k.einheitId) : null)
    || null;
  const befunde = k && typeof k.qualGueltig === "function" && personen.length > 0
    ? pflegequalBefunde(k.m, { id: k.dienstId || "dienst", name: daName }, k.datum || k.heute || "",
      personen[0], personen, { auswerten: pruefeRegel, qualGueltig: k.qualGueltig, heute: k.heute || k.datum || "" })
    : [];
  const hatEigenesPebem = !!(k && k.m && Object.prototype.hasOwnProperty.call(k.m, "pebem") && k.m.pebem !== undefined && k.m.pebem !== null);
  const pebemAktiv = !!einheit && !!k && !!k.m && (hatEigenesPebem || modulAktiv(k.m, "pflegequal", BRANCHENMODULE));
  return h("div", { style: { display: "grid", gap: 10 } },
    h(PflegeVerteilung, { m: k.m, personenImDienst: personen, qualGueltig: k.qualGueltig, heute: k.heute }),
    pebemAktiv ? h(PebemHinweis, {
      m: k.m,
      einheit,
      fassung: hatEigenesPebem ? undefined : PEBEM_STANDARD_VERSIONEN[0],
      heute: k.heute || k.datum || undefined,
    }) : null,
    befunde.map((b, i) => h("p", { key: `${b.regelId || "pq"}-${i}`, role: "note", style: { margin: 0 } }, `Hinweis: ${b.text}`)),
    h(PflegeNiveausPflege, { m: k.m, schreibe: pflegeNiveausSchreibeVon(k, register) }),
    h(ModulParameterPflege, { k, modul: "pflegequal" }));
}
