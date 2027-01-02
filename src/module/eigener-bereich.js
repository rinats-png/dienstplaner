/* ==========================================================================
   EIGENER BEREICH IN „MEINE SCHICHTEN“ (BP-B1, WP-19.4, 2026-12-10)

   Beschäftigte sehen, welchem Bereich (Wohnbereich, Wachabteilung, Rettungsmittel — wie der
   Betrieb ihn benannt hat) sie an ihren kommenden Diensten zugeordnet sind. Ohne diese Karte
   hatte die Server-Sicht (sicht.mjs: bereichsPlan „eigen“, Bereiche der Einheit) keine Oberfläche.

   Eingehängt in src/ansichten/meineschichten.jsx (eine Zeile). Kein JSX (createElement, wie
   arbeitsplatz.js); vorhandene Bausteine (Card, CardHead) und Tokens (C.*), keine neuen Farben
   oder Formwerte.

   Regeln:
     - Nur wenn das Modul „bereichsplan“ laut Sicht wirkt (zugriff.js modulWirktLautSicht: Paket,
       Status, Schalter; ausgeschaltet oder geplant heißt: keine Karte, Meine Schichten bleibt
       unverändert).
     - Nur der eigene Schlüssel „<eigene Person>|<Tag>“ des Betriebsfelds bereichsPlan; nie die
       Zuordnung einer anderen Person, auch wenn die Sicht (Planung, Leitung) sie enthielte.
     - Nur Tage mit veröffentlichtem Dienst (kein Entwurf, keine Abwesenheit); der Server liefert
       Beschäftigten zusätzlich keine Zuordnung im Entwurfsmonat (sicht.mjs eigenOhneEntwurf).
     - Der Bereichsname kommt aus den Bereichen der Einheiten; eine unbekannte Kennung wird nie
       roh angezeigt (der Tag erscheint dann nicht).
   Maßgeblich bleibt der Server; die Karte zeigt nur, was er geliefert hat, und schreibt nichts.
   ========================================================================== */
import { createElement as h } from "react";
import { Card, CardHead } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { fKurz, DOW, heute } from "../lib/datum.js";
import { dow, addDays } from "../regelwerk.js";
import { personTag } from "../lib/fachlogik.js";
import { einheitAm } from "../../server/lib/fachpruefung.mjs";
import { modulWirktLautSicht } from "./zugriff.js";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Name des Bereichs mit dieser Kennung; zuerst in der Einheit der Person am Tag, sonst in jeder Einheit. null: unbekannt. */
function bereichsName(m, einheitId, bereichId) {
  if (typeof bereichId !== "string" || !bereichId) return null;
  const einheiten = (Array.isArray(m.einheiten) ? m.einheiten : []).filter(istObjekt);
  const finde = (liste) => {
    for (const e of liste) {
      const b = (Array.isArray(e.bereiche) ? e.bereiche : []).find((x) => istObjekt(x) && x.id === bereichId);
      if (b && typeof b.name === "string" && b.name.trim()) return b.name.trim();
    }
    return null;
  };
  return finde(einheiten.filter((e) => einheitId && String(e.id) === String(einheitId))) || finde(einheiten);
}

/**
 * Die eigenen Bereichszuordnungen an den Tagen (rein): [{ datum, dienstId, bereich }] in Tagesfolge.
 * Leer, wenn das Modul laut Sicht nicht wirkt.
 * @param {any} m @param {any} ich @param {readonly string[]} tage
 */
export function eigeneBereicheAnTagen(m, ich, tage) {
  if (!istObjekt(m) || !istObjekt(ich) || ich.id === undefined || ich.id === null || !modulWirktLautSicht(m, "bereichsplan")) return [];
  const plan = istObjekt(m.bereichsPlan) ? m.bereichsPlan : {};
  const aus = [];
  for (const d of Array.isArray(tage) ? tage : []) {
    const id = Object.prototype.hasOwnProperty.call(plan, `${ich.id}|${d}`) ? plan[`${ich.id}|${d}`] : undefined;
    if (id === undefined) continue;
    const t = personTag(m, ich, d);
    if (!t || !t.dienstId || t.abwesenheit || t.quelle === "entwurf") continue;
    const name = bereichsName(m, einheitAm(ich, d), id);
    if (name) aus.push({ datum: d, dienstId: t.dienstId, bereich: name });
  }
  return aus;
}

/**
 * Karte „Mein Bereich“ — nichts, solange das Modul nicht wirkt. Ohne `tage`: die nächsten 28 Tage ab heute.
 * @param {{ m: any, ich: any, tage?: readonly string[] }} props
 */
export function EigenerBereich({ m, ich, tage = Array.from({ length: 28 }, (_, i) => addDays(heute(), i)) }) {
  if (!istObjekt(m) || !modulWirktLautSicht(m, "bereichsplan")) return null;
  const zeilen = eigeneBereicheAnTagen(m, ich, tage);
  const dienste = new Map((Array.isArray(m.dienstarten) ? m.dienstarten : []).filter(istObjekt).map((d) => [d.id, d]));
  return h(Card, { style: { marginBottom: 16 }, role: "region", "aria-label": "Mein Bereich" },
    h(CardHead, null, "Mein Bereich"),
    zeilen.length === 0
      ? h("p", { style: { margin: 0, padding: "14px 22px", fontSize: 13.5, color: C.dim } },
        "In den kommenden Tagen bist du noch keinem Bereich zugeordnet.")
      : h("ul", { style: { listStyle: "none", margin: 0, padding: 0 } },
        zeilen.map((z) => {
          const da = dienste.get(z.dienstId);
          return h("li", { key: z.datum, style: { display: "flex", alignItems: "baseline", gap: 18, rowGap: 4, flexWrap: "wrap",
            padding: "12px 22px", borderBottom: `1px solid ${C.lineSoft}`, overflowWrap: "anywhere" } },
          h("span", { style: { width: 104, flexShrink: 0, fontSize: 14, fontWeight: 500 } }, `${fKurz(z.datum)} ${DOW[dow(z.datum)]}`),
          h("span", { style: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: 500 } }, z.bereich),
          da && h("span", { style: { fontSize: 12.5, color: C.dimmer } }, da.name || z.dienstId));
        })));
}
