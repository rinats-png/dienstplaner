/* ==========================================================================
   ANLAGEN — Pflege der Anlagen (M-UI-4, WP-19 Strang C)

   Kein JSX (wie posten-pflege.js): anlagen.jsx (Übersicht) und die
   Betriebsmittelansicht bleiben unverändert (V4-Pins). Die Betriebsmittel-
   ansicht kennt die Art „anlage“ nicht (MITTEL_ARTEN, gepinnt); angelegt und
   gepflegt werden Anlagen deshalb hier.

   Eine Anlage ist ein Betriebsmittel der Art „anlage“ (Matrix A1 a) mit
   Mindestbesetzung je Dienstart und Laufzeitkalender (Wochenmuster plus
   Ausnahmen je Tag, A2 a). Ohne Laufzeitkalender bleibt die Anlage „nicht
   bewertbar“. Gearbeitet wird an einem Entwurf; erst „Änderungen übernehmen“
   schreibt, und nur wenn pruefeAnlage nichts beanstandet. Der Server prüft
   Form (anlagenZusammen), Rechte (Voll-Schreibweg: Leitung, Planung), das
   wirkende Modul (modul-altwege.mjs) und den Waisenschutz: Eine Anlage, auf
   die noch eine Kompetenz verweist, lässt sich nicht entfernen.
   ========================================================================== */
import { createElement as h, useState } from "react";
import { istAnlage, pruefeAnlage, ANLAGE_ART, ANLAGEN_GRENZEN, anlageVerweise } from "../../server/lib/modul-anlagen.mjs";
import { AnlagenUebersicht } from "./anlagen.jsx";
import { RAHMEN, FELD, EINGABE, ZEILE, UEBERSCHRIFT, knopf, liste, neueKennung, meldungZeile, statusZeile, modulSchreibeVon, NUR_PLANUNG, useSpeicherStatus, useEntwurf, VERALTET, konfliktAktiv, konfliktZeile, KONFLIKT_OFFEN } from "./modul-pflege.js";

const WOCHENTAGE = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const NAME_MAX = 80;

/** Der Schreibweg der Anlagen-Pflege: Leitung und Planung, nur Feld betriebsmittel, nur bei wirkendem Modul. @param {any} k @param {readonly any[]} [register] */
export const anlagenSchreibeVon = (k, register) => modulSchreibeVon(k, ["betriebsmittel"], { modul: "anlagen", stufe: "planung", liste: register });

/**
 * Die Betriebsmittel nach dem Übernehmen: übrige Betriebsmittel unverändert an ihrem Platz, Anlagen aus dem Entwurf
 * (geänderte an ihrem Platz, entfernte weg, neue am Ende).
 * @param {any[]} bestand gespeicherte Betriebsmittel @param {any[]} entwurf Anlagen
 */
export function betriebsmittelMitAnlagen(bestand, entwurf) {
  const nach = new Map(entwurf.map((a) => [String(a.id), a]));
  const aus = [];
  for (const x of Array.isArray(bestand) ? bestand : []) {
    if (!istAnlage(x)) { aus.push(x); continue; }
    if (nach.has(String(x.id))) { aus.push(nach.get(String(x.id))); nach.delete(String(x.id)); }
  }
  return [...aus, ...nach.values()];
}

/** Erster Fehler des Entwurfs (Name, Form) oder "". @param {any[]} entwurf */
export function anlagenFehler(entwurf) {
  for (const a of entwurf) {
    if (typeof a.name !== "string" || !a.name.trim()) return "Jede Anlage braucht einen Namen.";
    const f = pruefeAnlage(a);
    if (f) return f;
  }
  return "";
}

function AnlageFeld({ a, dienstarten, setze, entferne, tag }) {
  const l = a.laufzeit && Array.isArray(a.laufzeit.wochentage) ? a.laufzeit : null;
  const ausnahmen = l && Array.isArray(l.ausnahmen) ? l.ausnahmen : [];
  const setzeLaufzeit = (patch) => setze({ laufzeit: { wochentage: l ? l.wochentage : [true, true, true, true, true, false, false], ...(ausnahmen.length ? { ausnahmen } : {}), ...patch } });
  const titel = a.name || "Neue Anlage";
  return h("article", { "aria-label": `Anlage ${titel}`, style: { ...RAHMEN, display: "grid", gap: 8 } },
    h("label", { style: FELD }, "Name der Anlage",
      h("input", { value: a.name || "", maxLength: NAME_MAX, style: EINGABE, onChange: (e) => setze({ name: e.target.value }) })),
    dienstarten.map((d) => h("label", { key: d.id, style: FELD }, `Mindestbesetzung im Dienst ${d.name || d.id}`,
      h("input", { type: "number", min: 0, max: ANLAGEN_GRENZEN.besetzungMax, step: 1, style: EINGABE, inputMode: "numeric",
        value: a.mindestBesetzung && a.mindestBesetzung[d.id] !== undefined ? a.mindestBesetzung[d.id] : "",
        onChange: (e) => {
          const rest = { ...(a.mindestBesetzung || {}) };
          if (e.target.value === "") delete rest[d.id]; else rest[d.id] = Number(e.target.value);
          setze({ mindestBesetzung: Object.keys(rest).length ? rest : undefined });
        } }))),
    h("label", { style: FELD }, `Grundlage der Mindestbesetzung von ${titel} (Dokument, Datum; keine Personenangaben; ohne Angabe: Grundlage nicht hinterlegt)`,
      h("input", { value: a.grundlage || "", maxLength: ANLAGEN_GRENZEN.grundlageMax, style: EINGABE,
        onChange: (e) => setze({ grundlage: e.target.value === "" ? undefined : e.target.value }) })),
    h("fieldset", { style: { margin: 0, display: "grid", gap: 6 } },
      h("legend", null, `Laufzeit von ${titel}`),
      h("label", { style: ZEILE },
        h("input", { type: "checkbox", checked: !!l, onChange: (e) => (e.target.checked ? setzeLaufzeit({}) : setze({ laufzeit: undefined })) }),
        h("span", null, `Laufzeitkalender für ${titel} hinterlegen (ohne: nicht bewertbar)`)),
      l && h("div", { style: ZEILE }, WOCHENTAGE.map((w, i) => h("label", { key: w, style: ZEILE },
        h("input", { type: "checkbox", checked: l.wochentage[i] === true,
          onChange: (e) => setzeLaufzeit({ wochentage: l.wochentage.map((x, j) => (j === i ? e.target.checked : x)) }) }),
        h("span", null, `läuft ${w}`)))),
      l && ausnahmen.map((x, i) => h("div", { key: `${i}-${x.datum}`, style: ZEILE },
        h("label", { style: FELD }, `Ausnahme ${i + 1}: Tag`,
          h("input", { type: "date", value: x.datum, onChange: (e) => setzeLaufzeit({ ausnahmen: ausnahmen.map((y, j) => (j === i ? { ...y, datum: e.target.value } : y)) }) })),
        h("label", { style: FELD }, `Ausnahme ${i + 1}: Betrieb`,
          h("select", { value: x.laeuft ? "laeuft" : "steht",
            onChange: (e) => setzeLaufzeit({ ausnahmen: ausnahmen.map((y, j) => (j === i ? { ...y, laeuft: e.target.value === "laeuft" } : y)) }) },
          h("option", { value: "laeuft" }, "läuft"), h("option", { value: "steht" }, "steht"))),
        knopf(`Ausnahme ${i + 1} entfernen`, () => {
          const rest = ausnahmen.filter((_, j) => j !== i);
          setze({ laufzeit: { wochentage: l.wochentage, ...(rest.length ? { ausnahmen: rest } : {}) } });
        }))),
      l && h("div", null, knopf(`Ausnahme für ${titel} hinzufügen`, () => setzeLaufzeit({ ausnahmen: [...ausnahmen, { datum: tag, laeuft: false }] }),
        { disabled: ausnahmen.length >= ANLAGEN_GRENZEN.ausnahmenMax }))),
    h("div", null, knopf(`Anlage ${titel} entfernen`, () => entferne(a.id))));
}

/** @param {{ m: any, datum: string, schreibe: ((feld: string, wert: any) => void) | null }} props */
export function AnlagenPflege({ m, datum, schreibe }) {
  const gespeichert = liste(m && m.betriebsmittel).filter(istAnlage);
  const [entwurf, setEntwurf, veraltet, verwerfen] = useEntwurf(gespeichert);
  const [meldung, setMeldung] = useState("");
  const [status, setStatus, warte] = useSpeicherStatus();
  if (!schreibe) return h("p", null, `Anlagen: ${NUR_PLANUNG}`);
  const konflikt = konfliktAktiv();
  const dienstarten = liste(m.dienstarten).filter((d) => d.id);
  const fehler = anlagenFehler(entwurf);
  const geaendert = JSON.stringify(entwurf) !== JSON.stringify(gespeichert);
  const setze = (id, patch) => setEntwurf(entwurf.map((a) => {
    if (a.id !== id) return a;
    const n = { ...a, ...patch };
    for (const f of Object.keys(patch)) if (patch[f] === undefined) delete n[f];
    return n;
  }));
  const entferne = (id) => {
    /* Waisenschutz wie am Server: eine Anlage mit Kompetenzen (Maschinenqualifikation) bleibt, bis die Kompetenzen gelöst sind. */
    const v = anlageVerweise(m, id);
    if (v.length) { setMeldung(`Die Anlage hat noch ${v.length === 1 ? "eine Kompetenz" : `${v.length} Kompetenzen`} (${v.join(", ")}) — erst in der Ansicht Kompetenzen lösen.`); return; }
    setMeldung(""); setStatus("");
    setEntwurf(entwurf.filter((a) => a.id !== id));
  };
  return h("section", { "aria-label": "Anlagen pflegen", style: { display: "grid", gap: 10, maxWidth: "100%" } },
    h("h4", { style: UEBERSCHRIFT }, "Anlagen pflegen"),
    h("p", { style: { margin: 0 } }, "Anlagen mit Mindestbesetzung je Dienst und Laufzeitkalender. Unterbesetzung ist ein Hinweis, keine Sperre."),
    entwurf.map((a) => h(AnlageFeld, { key: a.id, a, dienstarten, tag: datum, setze: (patch) => setze(a.id, patch), entferne })),
    h("div", { style: ZEILE },
      knopf("Anlage hinzufügen", () => setEntwurf([...entwurf, { id: neueKennung("anl", liste(m.betriebsmittel).map((x) => x.id)), art: ANLAGE_ART, name: "" }]))),
    meldungZeile(veraltet ? VERALTET : meldung || (geaendert ? fehler : "")),
    konfliktZeile(konflikt),
    statusZeile(geaendert ? "" : status),
    h("div", { style: ZEILE },
      knopf("Anlagen übernehmen", () => {
        if (veraltet || konflikt) { setMeldung(konflikt ? KONFLIKT_OFFEN : VERALTET); return; }
        const neu = betriebsmittelMitAnlagen(m.betriebsmittel, entwurf);
        setMeldung("");
        warte("Anlagen übernommen — wird gespeichert.", m, "betriebsmittel", neu);
        schreibe("betriebsmittel", neu);
      }, { disabled: !geaendert || !!fehler || veraltet || konflikt }),
      knopf("Anlagen verwerfen", () => { verwerfen(); setMeldung(""); setStatus(""); }, { disabled: !geaendert })));
}

/** Die eine Oberfläche des Moduls am Ort „tag“: Übersicht (anlagen.jsx) und Pflege (index.js). */
export function AnlagenErgaenzung({ k, register }) {
  return h("div", { style: { display: "grid", gap: 10 } },
    h(AnlagenUebersicht, { m: k.m, datum: k.datum }),
    h(AnlagenPflege, { m: k.m, datum: k.datum, schreibe: anlagenSchreibeVon(k, register) }));
}
