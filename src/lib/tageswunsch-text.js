/* ==========================================================================
   TAGESWÜNSCHE DER BESCHÄFTIGTEN — Text der Zählwerte (Erfüllungsbericht, „Plan verbessern“, Planungsassistent)

   Eine Zeile aus den Zählwerten des Rechenkerns (server/lib/engine/wunsch.mjs tageswunschZaehlwerte): nur Summen über den Betrieb, nie eine
   Person, ein Tag oder ein Gewicht. Unter der Mindestgruppe nennt der Kern keine Zahlen; dann steht hier nur der Hinweis. Eigenes kleines Modul
   ohne Abhängigkeiten, damit Flächen den Text zeigen können, ohne den Erfüllungsbericht zu laden. Rein; wirft nie.
   ========================================================================== */
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const zahl = (x) => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : null);

/** Tageswünsche der Beschäftigten: nur Zählwerte über den Betrieb (nie eine Person); null ohne Angabe. @param {any} t @returns {string | null} */
export function tageswunschZeile(t) {
  if (!istObjekt(t)) return null;
  const kopf = "Wunschdienste der Beschäftigten";
  if (t.kleineGruppe === true) return `${kopf}: Kleine Gruppe: Zahlen werden nicht genannt.`;
  const e = zahl(t.erfuellt), ne = zahl(t.nichtErfuellt), u = zahl(t.unbekannt);
  if (e === null || ne === null) return `${kopf}: nicht bewertet.`;
  const je = (a, name) => { const x = istObjekt(a) ? zahl(a.erfuellt) : null, y = istObjekt(a) ? zahl(a.nichtErfuellt) : null; return x === null || y === null || x + y === 0 ? null : `${name} ${x} von ${x + y}`; };
  const teile = [je(t.moechte, "„möchte arbeiten“"), je(t.lieberNicht, "„lieber nicht“")].filter(Boolean);
  return `${kopf}: ${e} von ${e + ne} erfüllt${teile.length ? ` (${teile.join(", ")})` : ""}${u ? `, ${u} nicht bewertbar (Abwesenheit)` : ""}.`;
}
