/* ==========================================================================
   FUNKTIONSDIENST — Bereiche pflegen und Personen einteilen (M-UI-4, WP-19 Strang B)

   Kein JSX (wie posten-pflege.js): funktionsdienst.jsx (Übersicht) bleibt
   unverändert (V4-Pin).

   FunktionsEinteilung  Auswahlfeld je Person im Dienst (funktionsPlan,
                        „Person|Tag“ → Bereich) — Leitung und Planung
                        (Voll-Schreibweg). Die Felder stehen nur dort, wo die
                        Namen ohnehin sichtbar sind.
   FunktionsbereichePflege  Funktionsbereiche (Name, Soll je Dienstart,
                        verlangte Qualifikationen) — nur die Leitung (org.edit,
                        F1 a vorläufig). Entwurf; „übernehmen“ schreibt nur,
                        wenn pruefeFunktionsbereiche nichts beanstandet. Ein
                        Bereich mit Einteilungen lässt sich nicht entfernen
                        (Waisenschutz, wie der Server: funktionsZusammen).
   Der Server prüft Rechte (modul-wege.mjs), Form, Verweise und das wirkende
   Modul und entscheidet.
   ========================================================================== */
import { createElement as h, useState } from "react";
import { pruefeFunktionsbereiche, FUNKTION_GRENZEN } from "../../server/lib/modul-funktionsdienst.mjs";
import { FunktionsUebersicht } from "./funktionsdienst.jsx";
import { RAHMEN, FELD, EINGABE, ZEILE, UEBERSCHRIFT, knopf, liste, istObjekt, personName, neueKennung, meldungZeile, statusZeile,
  modulSchreibeVon, NUR_LEITUNG, NUR_PLANUNG, useSpeicherStatus, useEntwurf, VERALTET, konfliktAktiv, konfliktZeile, KONFLIKT_OFFEN } from "./modul-pflege.js";

/** Schreibweg der Einteilung: Leitung und Planung, nur funktionsPlan. @param {any} k @param {readonly any[]} [register] */
export const funktionsPlanSchreibeVon = (k, register) => modulSchreibeVon(k, ["funktionsPlan"], { modul: "funktionsdienst", stufe: "planung", liste: register });
/** Schreibweg der Bereiche: nur die Leitung, nur funktionsbereiche. @param {any} k @param {readonly any[]} [register] */
export const funktionsBereicheSchreibeVon = (k, register) => modulSchreibeVon(k, ["funktionsbereiche"], { modul: "funktionsdienst", stufe: "leitung", liste: register });

/**
 * Die Einteilung nach der Wahl eines Bereichs (leer: Einteilung aufheben).
 * @param {any} plan @param {any} personId @param {string} datum @param {string} bereichId
 */
export function funktionsEinteilungSetzen(plan, personId, datum, bereichId) {
  const neu = { ...(istObjekt(plan) ? plan : {}) };
  const k = `${personId}|${datum}`;
  if (bereichId) neu[k] = bereichId; else delete neu[k];
  return neu;
}

/** Kennungen der Funktionsbereiche, auf die die Einteilung zeigt. @param {any} m */
export const belegteFunktionsbereiche = (m) => new Set(Object.values(istObjekt(m && m.funktionsPlan) ? m.funktionsPlan : {}));

/** @param {{ m: any, datum: string, personenImDienst: any[], schreibe: ((feld: string, wert: any) => void) | null }} props */
export function FunktionsEinteilung({ m, datum, personenImDienst, schreibe }) {
  const [fehler, setFehler] = useState("");
  const [status, setStatus, warte] = useSpeicherStatus();
  const konflikt = konfliktAktiv();
  const bereiche = liste(m && m.funktionsbereiche);
  const personen = Array.isArray(personenImDienst) ? personenImDienst : [];
  if (!schreibe) return h("p", { style: { margin: 0 } }, `Einteilung auf Funktionsbereiche: ${NUR_PLANUNG}`);
  if (!bereiche.length || !personen.length) return null;
  const plan = istObjekt(m.funktionsPlan) ? m.funktionsPlan : {};
  const waehle = (p, wert) => {
    if (konflikt) { setFehler(KONFLIKT_OFFEN); setStatus(""); return; }
    const neu = funktionsEinteilungSetzen(m.funktionsPlan, p.id, datum, wert);
    setFehler("");
    warte("Einteilung übernommen — wird gespeichert.", m, "funktionsPlan", neu);
    schreibe("funktionsPlan", neu);
  };
  return h("div", { style: { ...RAHMEN, display: "grid", gap: 8 } },
    h("h4", { style: UEBERSCHRIFT }, `Einteilung auf Funktionsbereiche am ${datum}`),
    personen.map((p) => {
      const aktuell = plan[`${p.id}|${datum}`];
      const bekannt = bereiche.some((b) => b.id === aktuell);
      return h("label", { key: p.id, style: FELD }, personName(p),
        h("select", { "aria-label": `Funktionsbereich für ${personName(p)} am ${datum}`, style: EINGABE, disabled: konflikt,
          value: aktuell === undefined ? "" : aktuell,
          onChange: (e) => waehle(p, e.target.value) },
        h("option", { value: "" }, "— kein Funktionsbereich —"),
        aktuell !== undefined && !bekannt && h("option", { value: aktuell }, "unbekannter Bereich"),
        bereiche.map((b) => h("option", { key: b.id, value: b.id }, b.name))));
    }),
    konfliktZeile(konflikt),
    meldungZeile(fehler),
    statusZeile(status));
}

/** @param {{ m: any, schreibe: ((feld: string, wert: any) => void) | null }} props */
export function FunktionsbereichePflege({ m, schreibe }) {
  const gespeichert = liste(m && m.funktionsbereiche);
  const [entwurf, setEntwurf, veraltet, verwerfen] = useEntwurf(gespeichert);
  const [meldung, setMeldung] = useState("");
  const [status, setStatus, warte] = useSpeicherStatus();
  if (!schreibe) return h("p", { style: { margin: 0 } }, `Funktionsbereiche: ${NUR_LEITUNG}`);
  const konflikt = konfliktAktiv();
  const dienstarten = liste(m.dienstarten).filter((d) => d.id);
  const quals = liste(m.qualifikationen).filter((q) => q.id);
  const fehler = pruefeFunktionsbereiche(entwurf) || "";
  const geaendert = JSON.stringify(entwurf) !== JSON.stringify(gespeichert);
  const belegt = belegteFunktionsbereiche(m);
  const setze = (id, patch) => setEntwurf(entwurf.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  return h("section", { "aria-label": "Funktionsbereiche pflegen", style: { display: "grid", gap: 10, maxWidth: "100%" } },
    h("h4", { style: UEBERSCHRIFT }, "Funktionsbereiche pflegen"),
    h("p", { style: { margin: 0 } }, "Funktionsbereiche (etwa OP, Anästhesie, Endoskopie) mit Soll je Dienst und verlangten Qualifikationen. Fehlende Besetzung oder Qualifikation sind Hinweise, keine Sperre."),
    entwurf.map((b) => {
      const titel = b.name || "Neuer Funktionsbereich";
      const bq = Array.isArray(b.qualifikationen) ? b.qualifikationen : [];
      return h("article", { key: b.id, "aria-label": `Funktionsbereich ${titel}`, style: { ...RAHMEN, display: "grid", gap: 8 } },
        h("label", { style: FELD }, "Name des Funktionsbereichs",
          h("input", { value: b.name || "", maxLength: FUNKTION_GRENZEN.textMax, style: EINGABE, onChange: (e) => setze(b.id, { name: e.target.value }) })),
        dienstarten.map((d) => h("label", { key: d.id, style: FELD }, `Soll von ${titel} im Dienst ${d.name || d.id}`,
          h("input", { type: "number", min: 0, max: FUNKTION_GRENZEN.sollMax, step: 1, inputMode: "numeric", style: EINGABE,
            value: b.soll && b.soll[d.id] !== undefined ? b.soll[d.id] : "",
            onChange: (e) => {
              const soll = { ...(b.soll || {}) };
              if (e.target.value === "") delete soll[d.id]; else soll[d.id] = Number(e.target.value);
              const { soll: _alt, ...ohne } = b; void _alt;
              setEntwurf(entwurf.map((x) => (x.id === b.id ? (Object.keys(soll).length ? { ...ohne, soll } : ohne) : x)));
            } }))),
        quals.length > 0 && h("fieldset", { style: { margin: 0, display: "grid", gap: 4 } },
          h("legend", null, `Verlangte Qualifikationen für ${titel}`),
          quals.map((q) => h("label", { key: q.id, style: ZEILE },
            h("input", { type: "checkbox", checked: bq.includes(q.id),
              onChange: (e) => setze(b.id, { qualifikationen: e.target.checked ? [...bq, q.id] : bq.filter((x) => x !== q.id) }) }),
            h("span", null, q.name || q.id)))),
        h("div", null, knopf(`Funktionsbereich ${titel} entfernen`, () => {
          if (belegt.has(b.id)) { setMeldung(`${titel}: Es sind noch Personen eingeteilt — erst die Einteilungen lösen.`); return; }
          setMeldung(""); setEntwurf(entwurf.filter((x) => x.id !== b.id));
        })));
    }),
    h("div", { style: ZEILE },
      knopf("Funktionsbereich hinzufügen", () => setEntwurf([...entwurf, { id: neueKennung("fb", entwurf.map((x) => x.id)), name: "" }]),
        { disabled: entwurf.length >= FUNKTION_GRENZEN.bereiche })),
    meldungZeile(veraltet ? VERALTET : meldung || (geaendert ? fehler : "")),
    konfliktZeile(konflikt),
    statusZeile(geaendert ? "" : status),
    h("div", { style: ZEILE },
      knopf("Funktionsbereiche übernehmen", () => {
        if (veraltet || konflikt) { setMeldung(konflikt ? KONFLIKT_OFFEN : VERALTET); return; }
        setMeldung("");
        warte("Funktionsbereiche übernommen — wird gespeichert.", m, "funktionsbereiche", entwurf);
        schreibe("funktionsbereiche", entwurf);
      }, { disabled: !geaendert || !!fehler || veraltet || konflikt }),
      knopf("Funktionsbereiche verwerfen", () => { verwerfen(); setMeldung(""); setStatus(""); }, { disabled: !geaendert })));
}

/** Die eine Oberfläche des Moduls am Ort „tag“: Übersicht, Einteilung, Pflege (index.js). */
export function FunktionsErgaenzung({ k, register }) {
  return h("div", { style: { display: "grid", gap: 10 } },
    h(FunktionsUebersicht, { m: k.m, datum: k.datum, dienstId: k.dienstId, personenImDienst: k.personenImDienst || null }),
    h(FunktionsEinteilung, { m: k.m, datum: k.datum, personenImDienst: k.personenImDienst || [], schreibe: funktionsPlanSchreibeVon(k, register) }),
    h(FunktionsbereichePflege, { m: k.m, schreibe: funktionsBereicheSchreibeVon(k, register) }));
}
