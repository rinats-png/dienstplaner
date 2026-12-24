/* ==========================================================================
   ERFÜLLUNGSBERICHT — HILFSKOMPONENTEN (WP-I8 / W-OP-30, zero-pin .js)

   Ausgelagert aus src/ansichten/planer-vorschlag.jsx (Zeilen-Pin 419 unverändert).
   - PlanerBerichtKonflikte: bis zu 5 offene Stellen direkt sichtbar, ab > 5 Einträgen
     werden weitere Einträge barrierefrei in einem <details>/<summary>-Block eingeklappt.
   - PlanerVorgabenMonat: Erfüllung je Vorgabe und Monat (reine Anzeige, keine Rohkennungen).
   - PlanerVariantenVergleich: Variantenvergleich auf reinen Zählwerten (keine Prozente, keine Note).

   Keine Inline-Stile, keine Farbwerte, nur Crystal-1.5-Klassen.
   ========================================================================== */
import { createElement as h, Fragment } from "react";
import { BERICHT_TEXTE, KONFLIKTE_SICHTBAR_MAX, konflikteAufteilen, weitereKonflikteTitel } from "../lib/planer-bericht.js";

function konfliktEintrag(x, T) {
  return h("li", { key: x.key },
    h("strong", null, x.wo),
    x.was ? `: ${x.was}` : "",
    h("p", null, `${T.warum}: ${x.warum.join(" ")}`),
    x.wege.length > 0
      ? h(Fragment, null,
        h("p", null, `${T.wege}:`),
        h("ul", { "aria-label": `${T.wege}: ${x.wo}` }, x.wege.map((w, i) => h("li", { key: i }, w))))
      : h("p", null, `${T.wege}: ${x.wegeText}`),
  );
}

/**
 * Offene Stellen im Erfüllungsbericht. Bei <= 5 Einträgen identische direkte Liste (kein <details>).
 * Ab > 5 Einträgen werden die weiteren Einträge barrierefrei aufklappbar gemacht.
 * @param {{ konflikte?: any[], texte?: any, maxSichtbar?: number }} p
 */
export function PlanerBerichtKonflikte({ konflikte = [], texte = BERICHT_TEXTE, maxSichtbar = KONFLIKTE_SICHTBAR_MAX }) {
  const T = texte || BERICHT_TEXTE;
  const teil = konflikteAufteilen(konflikte, maxSichtbar);
  if (teil.gesamt === 0) return h("p", null, T.keineKonflikte);
  const mehrTitel = weitereKonflikteTitel(teil.weitere.length);
  return h(Fragment, null,
    h("p", null, T.wegeHinweis),
    h("ul", { "aria-label": T.konflikteTitel }, teil.sichtbar.map((x) => konfliktEintrag(x, T))),
    teil.eingeklappt && h("details", { className: "c15-bericht-mehr", "data-testid": "planer-bericht-konflikte-mehr" },
      h("summary", { className: "c15-bericht-mehr-summary" }, mehrTitel),
      h("ul", { className: "c15-bericht-mehr-liste", "aria-label": mehrTitel }, teil.weitere.map((x) => konfliktEintrag(x, T))),
    ),
  );
}

/**
 * Anzeige der Erfüllung je Vorgabe und Monat (aus vorgabeErfuellungJeMonat).
 * @param {{ modell: any }} p
 */
export function PlanerVorgabenMonat({ modell }) {
  if (!modell) return null;
  if (!modell.verfuegbar) {
    return h("section", { className: "c15-bericht-vorgaben", "aria-label": BERICHT_TEXTE.vorgabenMonatTitel, "data-testid": "planer-bericht-vorgaben" },
      h("h4", null, BERICHT_TEXTE.vorgabenMonatTitel),
      h("p", null, modell.text),
    );
  }
  const titel = `${BERICHT_TEXTE.vorgabenMonatTitel} (${modell.monatText})`;
  return h("section", { className: "c15-bericht-vorgaben", "aria-label": titel, "data-testid": "planer-bericht-vorgaben" },
    h("h4", null, titel),
    modell.kategorieSummen.length > 0 && h("ul", { className: "c15-bericht-liste", "aria-label": "Kategoriesummen zu Vorgaben" },
      modell.kategorieSummen.map((k) => h("li", { key: k.kategorie },
        h("strong", null, `${k.name}: ${k.statusText}`),
        k.hinweis ? h("p", null, k.hinweis) : null,
        ...k.zeilen.map((z, i) => h("p", { key: i }, z)),
      )),
    ),
    modell.eintraege.length === 0
      ? h("p", null, "Keine einzeln ausgewerteten Vorgaben für diesen Monat.")
      : h("ul", { className: "c15-bericht-liste", "aria-label": titel },
        modell.eintraege.map((e) => h("li", { key: e.key },
          h("strong", null, `${e.name} (${e.kategorieName}): ${e.statusText}`),
          e.detail ? h("p", null, e.detail) : null,
        )),
      ),
  );
}

/**
 * Variantenvergleich auf reinen Zählwerten (aus variantenVergleich).
 * @param {{ vergleich: any }} p
 */
export function PlanerVariantenVergleich({ vergleich }) {
  if (!vergleich) return null;
  return h("section", { className: "c15-bericht-varianten", "aria-label": BERICHT_TEXTE.variantenTitel, "data-testid": "planer-bericht-varianten" },
    h("h4", null, BERICHT_TEXTE.variantenTitel),
    h("p", null, vergleich.hinweis),
    vergleich.spalten.length > 0 && h("ul", { className: "c15-bericht-liste", "aria-label": "Variantenübersicht" },
      vergleich.spalten.map((s) => h("li", { key: s.key },
        h("strong", null, s.name),
        s.verfuegbar
          ? h("p", null, s.erstesProblem
            ? `${BERICHT_TEXTE.erstesProblem}: ${s.erstesProblem.name} (${s.erstesProblem.statusText}).`
            : BERICHT_TEXTE.keinProblem)
          : h("p", null, s.hinweis),
      )),
    ),
    vergleich.vergleichbar && h("ul", { className: "c15-bericht-liste", "aria-label": "Kennzahlenvergleich" },
      vergleich.unterschiede.map((u) => h("li", { key: u.feld },
        h("strong", null, u.label),
        u.status === "nicht-vergleichbar" ? " (nicht vergleichbar)" : u.status === "gleich" ? " (gleich)" : " (Unterschied)",
        h("ul", { "aria-label": u.label }, u.werte.map((w) => h("li", { key: w.key }, `${w.name}: ${w.text}`))),
      )),
    ),
  );
}
