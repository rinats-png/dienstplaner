/* ==========================================================================
   PLATZHALTER — beim Zusammenführen ersetzen.

   Der Adapter `urlaubsfristen(m, p, stichtag)` entsteht parallel in
   src/lib/fachlogik.js. Sobald er dort steht: diese Datei löschen und in
   src/ansichten/urlaubsfristen.jsx aus "../lib/fachlogik.js" importieren.

   Vereinfachung gegenüber dem Adapter: Der Verbrauch je Jahr kommt als Summe je
   Abwesenheit aus urlaubskonto (nicht je Tag), ohne Krankheitstage (§ 9) und ohne
   Arbeitstage je Woche.
   ========================================================================== */
import { einstellungVon, urlaubsfristenRechnen, KONTEN_FELD } from "../../server/lib/urlaubsfristen.mjs";
import { anspruchImJahr } from "../../server/lib/urlaubsanspruch.mjs";
import { urlaubskonto } from "./fachlogik.js";

export function urlaubsfristen(m, p, stichtag) {
  const einstellung = einstellungVon(m);
  if (!einstellung || !p) return null;
  const bisJahr = Math.max(einstellung.ab, Number(String(stichtag).slice(0, 4)));
  const ansprueche = {}, verbrauch = [];
  for (let j = einstellung.ab; j <= bisJahr; j++) {
    ansprueche[j] = anspruchImJahr(p, j);
    for (const z of urlaubskonto(m, p, j).zeilen)
      if (z.tage > 0) verbrauch.push({ datum: z.von < `${j}-01-01` ? `${j}-01-01` : z.von, tage: z.tage });
  }
  const konto = m[KONTEN_FELD] && m[KONTEN_FELD][p.id];
  return urlaubsfristenRechnen({ einstellung, stichtag, bisJahr, ansprueche, verbrauch,
    altbestand: typeof p.urlaubsuebertrag === "number" ? p.urlaubsuebertrag : 0, eintritt: p.eintritt || null,
    austritt: p.austritt || null, ereignisse: konto && Array.isArray(konto.ereignisse) ? konto.ereignisse : [] });
}
