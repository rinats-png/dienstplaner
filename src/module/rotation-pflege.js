/* ==========================================================================
   ROTATION — Einsätze, Zugehörigkeitswechsel und Ziele eintragen (M-UI-4, WP-19 Strang B)

   Kein JSX (wie posten-pflege.js): rotation.jsx (Übersicht) bleibt
   unverändert (V4-Pin).

   Nur die Leitung (org.edit): Eine Rotation berührt die Zugehörigkeit und ist
   mitbestimmungsrelevant (X2, § 99 BetrVG — RO-1/RO-2 nicht neu geprüft).
   Arten (X2 a, X3 b): „Einsatz“ (befristet, mit Ende), „Zugehörigkeit“
   (Wechsel ab einem Tag, Ende offen) und „Ziel“ (Pflichtstation, Datum der
   Festlegung, ohne Ende). Ein Dienstplaneintrag ändert die Zugehörigkeit
   nie. Die Maske prüft wie der Server (pruefeRotationEintrag: Person,
   Einheit des Betriebs, Tage, Form); der Server entscheidet (rotationZusammen,
   modul-wege.mjs). Einträge lassen sich entfernen, nicht ändern (neu anlegen).
   ========================================================================== */
import { createElement as h, useState } from "react";
import { pruefeRotationEintrag, rotationListe, ROTATION_ARTEN } from "../../server/lib/modul-rotation.mjs";
import { RotationUebersicht } from "./rotation.jsx";
import { RAHMEN, FELD, EINGABE, ZEILE, UEBERSCHRIFT, knopf, liste, istObjekt, personName, neueKennung, meldungZeile, statusZeile,
  modulSchreibeVon, NUR_LEITUNG } from "./modul-pflege.js";

const ART_TEXT = Object.freeze({ einsatz: "Einsatz (befristet)", zugehoerigkeit: "Wechsel der Zugehörigkeit", ziel: "Ziel (Pflichtstation)" });

/** Schreibweg: nur die Leitung, nur rotationen. @param {any} k @param {readonly any[]} [register] */
export const rotationSchreibeVon = (k, register) => modulSchreibeVon(k, ["rotationen"], { modul: "rotation", stufe: "leitung", liste: register });

/**
 * Der neue Eintrag aus den Formularwerten — oder ein Grund (Prüfung wie der Server).
 * @param {any} m @param {{ person: string, art: string, einheit: string, von: string, bis: string, pflicht: boolean }} f
 * @returns {{ rotationen: any } | { grund: string }}
 */
export function rotationEintragen(m, f) {
  if (!f.person) return { grund: "Bitte eine Person wählen." };
  const w = istObjekt(m && m.rotationen) ? m.rotationen : {};
  const id = neueKennung("rot", rotationListe(w).map((x) => x.id));
  const e = { id, personId: String(f.person), art: f.art, einheitId: f.einheit, von: f.von,
    ...(f.art !== "ziel" && f.bis ? { bis: f.bis } : {}), ...(f.art === "ziel" ? { pflicht: f.pflicht === true } : {}) };
  const g = pruefeRotationEintrag(e, { einheiten: liste(m && m.einheiten) });
  if (g) return { grund: g };
  return { rotationen: { ...w, [`${id}|${e.von}`]: e } };
}

/** @param {{ m: any, heute: string, schreibe: ((feld: string, wert: any) => void) | null }} props */
export function RotationPflege({ m, heute, schreibe }) {
  const einheiten = liste(m && m.einheiten);
  const leerF = { person: "", art: "einsatz", einheit: einheiten[0] ? einheiten[0].id : "", von: heute || "", bis: "", pflicht: true };
  const [f, setF] = useState(leerF);
  const [meldung, setMeldung] = useState("");
  const [status, setStatus] = useState("");
  if (!schreibe) return h("p", { style: { margin: 0 } }, `Rotation eintragen: ${NUR_LEITUNG}`);
  const personen = liste(m.personen).filter((p) => p.status !== "ausgetreten");
  const w = istObjekt(m.rotationen) ? m.rotationen : {};
  const einheitName = (id) => ((einheiten.find((e) => e.id === id) || {}).name || "Einheit");
  const pName = (pid) => personName(liste(m.personen).find((p) => String(p.id) === String(pid)));
  const einheitGewaehlt = f.einheit && einheiten.some((e) => e.id === f.einheit) ? f.einheit : (einheiten[0] ? einheiten[0].id : "");
  const eintragen = () => {
    const r = rotationEintragen(m, { ...f, einheit: einheitGewaehlt });
    if ("grund" in r) { setMeldung(r.grund); setStatus(""); return; }
    setMeldung(""); setStatus("Rotation eingetragen — wird gespeichert.");
    schreibe("rotationen", r.rotationen);
    setF({ ...leerF, einheit: einheitGewaehlt });
  };
  const eintraege = Object.entries(w).filter(([, e]) => istObjekt(e)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return h("section", { "aria-label": "Rotation eintragen", style: { ...RAHMEN, display: "grid", gap: 8, maxWidth: "100%" } },
    h("h4", { style: UEBERSCHRIFT }, "Rotation eintragen"),
    h("p", { style: { margin: 0 } }, "Ein Wechsel der Zugehörigkeit ist mitbestimmungsrelevant. Ein Ziel gilt als erfüllt, wenn ein abgeschlossener Einsatz in der Einheit liegt — das ersetzt keine Weiterbildungsbescheinigung."),
    eintraege.length > 0 && h("ul", { "aria-label": "Eingetragene Rotationen", style: { margin: 0, paddingLeft: 18 } }, eintraege.map(([k, e]) => {
      const text = `${pName(e.personId)}: ${ART_TEXT[e.art] || e.art} ${einheitName(e.einheitId)} ab ${e.von}${e.bis ? ` bis ${e.bis}` : ""}${e.art === "ziel" ? (e.pflicht === false ? " (wahlweise)" : " (Pflicht)") : ""}`;
      return h("li", { key: k, style: { display: "grid", gap: 4 } }, text,
        h("div", null, knopf(`Rotation entfernen: ${text}`, () => {
          const neu = { ...w }; delete neu[k];
          setMeldung(""); setStatus("Entfernt — wird gespeichert.");
          schreibe("rotationen", neu);
        })));
    })),
    h("label", { style: FELD }, "Person",
      h("select", { "aria-label": "Person", value: f.person, style: EINGABE, onChange: (e) => setF({ ...f, person: e.target.value }) },
        h("option", { value: "" }, "— Person wählen —"),
        personen.map((p) => h("option", { key: p.id, value: p.id }, personName(p))))),
    h("label", { style: FELD }, "Art",
      h("select", { "aria-label": "Art", value: f.art, style: EINGABE, onChange: (e) => setF({ ...f, art: e.target.value }) },
        ROTATION_ARTEN.map((a) => h("option", { key: a, value: a }, ART_TEXT[a] || a)))),
    h("label", { style: FELD }, "Einheit",
      h("select", { "aria-label": "Einheit", value: einheitGewaehlt, style: EINGABE, onChange: (e) => setF({ ...f, einheit: e.target.value }) },
        einheiten.map((e) => h("option", { key: e.id, value: e.id }, e.name || e.id)))),
    h("div", { style: ZEILE },
      h("label", { style: FELD }, f.art === "ziel" ? "Festgelegt am" : "Von", h("input", { "aria-label": f.art === "ziel" ? "Festgelegt am" : "Von", type: "date", value: f.von, onChange: (e) => setF({ ...f, von: e.target.value }) })),
      f.art !== "ziel" && h("label", { style: FELD }, f.art === "einsatz" ? "Bis" : "Bis (leer = offen)", h("input", { "aria-label": f.art === "einsatz" ? "Bis" : "Bis (leer = offen)", type: "date", value: f.bis, onChange: (e) => setF({ ...f, bis: e.target.value }) }))),
    f.art === "ziel" && h("label", { style: ZEILE },
      h("input", { type: "checkbox", checked: f.pflicht, onChange: (e) => setF({ ...f, pflicht: e.target.checked }) }),
      h("span", null, "Pflichtstation")),
    h("div", null, knopf("Rotation eintragen", eintragen, { disabled: !f.person || !f.von || !einheitGewaehlt })),
    meldungZeile(meldung),
    statusZeile(status));
}

/** Die eine Oberfläche des Moduls am Ort „betrieb“: Übersicht (rotation.jsx) und Eintragen (index.js). */
export function RotationErgaenzung({ k, register }) {
  return h("div", { style: { display: "grid", gap: 10 } },
    h(RotationUebersicht, { m: k.m, datum: k.heute, heute: k.heute, personen: Object.fromEntries(liste(k.personen).map((x) => [x.id, personName(x)])) }),
    h(RotationPflege, { m: k.m, heute: k.heute, schreibe: rotationSchreibeVon(k, register) }));
}
