/* Bedienbarkeit jenseits des Telefons: der reine Teil der Messspec (ohne Browser und ohne Playwright), damit pruefungen/bedienbarkeit-messung.test.js
   ihn laden kann. Die Messung selbst: e2e/bedienbarkeit.mjs und e2e/bedienbarkeit-messung.spec.mjs. */

/** Die gemessenen Breiten: Tablet hoch, Tablet quer, Schreibtisch. */
export const BREITEN = Object.freeze([
  Object.freeze({ id: "768x1024", w: 768, h: 1024, art: "Tablet hoch" }),
  Object.freeze({ id: "1024x768", w: 1024, h: 768, art: "Tablet quer" }),
  Object.freeze({ id: "1440x900", w: 1440, h: 900, art: "Desktop" }),
]);
/** Niedrige Fenster: Tablet quer mit Tastatur und Telefon quer (Dialoge müssen rollen, das Ende muss erreichbar sein). */
export const KLEIN = Object.freeze([
  Object.freeze({ id: "1024x480", w: 1024, h: 480, art: "Tablet quer, niedrig" }),
  Object.freeze({ id: "844x390", w: 844, h: 390, art: "Telefon quer" }),
]);
export const THEMEN = Object.freeze([{ thema: "hell", system: "light" }, { thema: "dunkel", system: "dark" }]);

/**
 * Rein: Funde des Tab-Laufs (je Schritt { name, innen, verdeckt, sichtbar }) als Texte. `innen`: der Punkt liegt (zu mehr als der Hälfte)
 * im Fenster; `verdeckt`: die Mitte des fokussierten Elements wird von einem fremden Element überdeckt; `sichtbar`: das Element hat eine Fläche.
 * @param {{name:string, innen:boolean, verdeckt:string|null, sichtbar:boolean}[]} schritte @returns {string[]}
 */
export function fokusBewerten(schritte) {
  const funde = [];
  for (const s of schritte) {
    if (!s.sichtbar) funde.push(`${s.name}: Fokus auf einem Element ohne Fläche`);
    else if (!s.innen) funde.push(`${s.name}: Fokus außerhalb des Fensters`);
    else if (s.verdeckt) funde.push(`${s.name}: Fokus verdeckt von ${s.verdeckt}`);
  }
  return [...new Set(funde)];
}

