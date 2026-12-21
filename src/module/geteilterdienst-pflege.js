/* ==========================================================================
   GETEILTE DIENSTE — zweiter Abschnitt der Dienstart pflegen (M-UI-4, WP-19 Strang B)

   Kein JSX (wie posten-pflege.js): geteilterdienst.jsx (Anzeige) und der
   Dienstarten-Editor (src/ansichten/dienstarten.jsx) bleiben unverändert
   (V4-Pins). Der Editor hat für `zweiterAbschnitt` kein Eingabefeld; gepflegt
   wird der zweite Abschnitt deshalb hier, am Einhängeort „dienstart“ (je
   Dienstart des Betriebs).

   Der erste Abschnitt sind Beginn und Ende der Dienstart (Dienstarten-Editor),
   der zweite liegt nach einer Lücke, die keine Arbeitszeit ist (T1 a). Die
   Maske prüft wie der Server (pruefeGeteiltenDienst: Uhrzeiten, Lücke,
   höchstens 24 Stunden Spanne) und schreibt erst mit „übernehmen“. Der Server
   prüft Form (geteilterdienstZusammen), Rechte (Dienstarten: org.edit oder
   pattern.edit — Leitung, Planung) und das wirkende Modul (modul-altwege.mjs).
   ========================================================================== */
import { createElement as h, useState } from "react";
import { pruefeGeteiltenDienst } from "../../server/lib/modul-geteilterdienst.mjs";
import { AbschnittsAnzeige } from "./geteilterdienst.jsx";
import { FELD, EINGABE, ZEILE, knopf, liste, meldungZeile, statusZeile, modulSchreibeVon, NUR_PLANUNG, useSpeicherStatus } from "./modul-pflege.js";

/** Der Schreibweg: Leitung und Planung, nur Feld dienstarten, nur bei wirkendem Modul. @param {any} k @param {readonly any[]} [register] */
export const geteilterdienstSchreibeVon = (k, register) => modulSchreibeVon(k, ["dienstarten"], { modul: "geteilterdienst", stufe: "planung", liste: register });

/**
 * Die Dienstarten mit gesetztem (oder entferntem: null) zweiten Abschnitt der Dienstart `id` — oder ein Grund.
 * @param {any[]} dienstarten @param {any} id @param {{ start: string, ende: string } | null} abschnitt
 * @returns {{ dienstarten: any[] } | { grund: string }}
 */
export function zweiterAbschnittSetzen(dienstarten, id, abschnitt) {
  const da = liste(dienstarten).find((d) => d.id === id);
  if (!da) return { grund: "Dienstart unbekannt." };
  const neu = { ...da, zweiterAbschnitt: abschnitt ? { start: abschnitt.start, ende: abschnitt.ende } : null };
  const f = abschnitt ? pruefeGeteiltenDienst(neu) : null;
  if (f) return { grund: f };
  return { dienstarten: dienstarten.map((d) => (d && d.id === id ? neu : d)) };
}

/** @param {{ m: any, da: any, schreibe: ((feld: string, wert: any) => void) | null }} props */
export function ZweiterAbschnittPflege({ m, da, schreibe }) {
  const z = da && da.zweiterAbschnitt && typeof da.zweiterAbschnitt === "object" ? da.zweiterAbschnitt : null;
  const [offen, setOffen] = useState(false);
  const [f, setF] = useState({ start: z ? z.start : "", ende: z ? z.ende : "" });
  const [meldung, setMeldung] = useState("");
  const [status, setStatus, warte] = useSpeicherStatus();
  if (!da || !da.id) return null;
  const name = da.name || da.id;
  if (!schreibe) return z ? null : h("p", { style: { margin: 0 } }, `${name}: kein zweiter Abschnitt. ${NUR_PLANUNG}`);
  const uebernehmen = (abschnitt) => {
    const r = zweiterAbschnittSetzen(m.dienstarten, da.id, abschnitt);
    if ("grund" in r) { setMeldung(r.grund); setStatus(""); return; }
    setMeldung("");
    warte(abschnitt ? `Zweiter Abschnitt von ${name} übernommen — wird gespeichert.` : `Zweiter Abschnitt von ${name} entfernt — wird gespeichert.`, m, "dienstarten", r.dienstarten);
    setOffen(false);
    schreibe("dienstarten", r.dienstarten);
  };
  return h("div", { style: { display: "grid", gap: 10 } },
    !z && !offen && h("p", { style: { margin: 0 } }, `${name} (${da.start || "?"}–${da.ende || "?"}): kein zweiter Abschnitt.`),
    !offen && h("div", { style: ZEILE },
      knopf(z ? `Zweiten Abschnitt von ${name} bearbeiten` : `Zweiten Abschnitt für ${name} anlegen`, () => { setF({ start: z ? z.start : "", ende: z ? z.ende : "" }); setMeldung(""); setOffen(true); }),
      z && knopf(`Zweiten Abschnitt von ${name} entfernen`, () => uebernehmen(null))),
    offen && h("fieldset", { style: { margin: 0, display: "grid", gap: 6 } },
      h("legend", null, `Zweiter Abschnitt von ${name} (erster Abschnitt ${da.start || "?"}–${da.ende || "?"})`),
      h("label", { style: FELD }, `Beginn des zweiten Abschnitts von ${name}`,
        h("input", { type: "time", value: f.start, style: EINGABE, onChange: (e) => setF({ ...f, start: e.target.value }) })),
      h("label", { style: FELD }, `Ende des zweiten Abschnitts von ${name}`,
        h("input", { type: "time", value: f.ende, style: EINGABE, onChange: (e) => setF({ ...f, ende: e.target.value }) })),
      h("div", { style: ZEILE },
        knopf(`Zweiten Abschnitt von ${name} übernehmen`, () => uebernehmen({ start: f.start, ende: f.ende }), { disabled: !f.start || !f.ende }),
        knopf("Abbrechen", () => { setOffen(false); setMeldung(""); }))),
    meldungZeile(meldung),
    statusZeile(status));
}

/** Die eine Oberfläche des Moduls am Ort „dienstart“: Anzeige (geteilterdienst.jsx) und Pflege (index.js). */
export function GeteilterDienstErgaenzung({ k, register }) {
  return h("div", { style: { display: "grid", gap: 10, padding: "14px 0 12px", borderTop: "1px solid var(--v4-line-soft, currentColor)" } },
    h(AbschnittsAnzeige, { da: k.da }),
    h(ZweiterAbschnittPflege, { m: k.m, da: k.da, schreibe: geteilterdienstSchreibeVon(k, register) }));
}
