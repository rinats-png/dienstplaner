/* ==========================================================================
   MEIN EINSATZ IN „MEINE SCHICHTEN“ (Branchenmodule: Posten, Bereitschaft, Rotation; 17.12.2026)

   Beschäftigte sehen, wo sie an ihren kommenden Tagen eingeteilt sind: auf welchem Posten eines Objekts (Sicherheit),
   in welchem Bereitschaftsfenster (Klinik) und in welchem Rotationseinsatz (Klinik). Der Server liefert ihnen diese
   Einteilungen längst nur für sich selbst (sicht.mjs: postenPlan, bereitschaft, rotationen „eigen“; objekte nur mit
   eigener Einteilung); ohne diese Karte hatten sie keine Oberfläche.

   Eingehängt in src/ansichten/meineschichten.jsx und src/ansichten/mobil.jsx (je eine Zeile), neben „Mein Bereich“
   (eigener-bereich.js). Kein JSX (createElement); vorhandene Bausteine (Card, CardHead) und Tokens (C.*).

   Regeln:
     - Je Abschnitt nur, wenn das Modul laut Sicht wirkt (zugriff.js modulWirktLautSicht); sonst keine Karte.
     - Nur Schlüssel der eigenen Person; nie die Einteilung einer anderen Person, auch wenn die Sicht sie enthielte.
     - Posten: nur Tage mit veröffentlichtem Dienst (kein Entwurf, keine Abwesenheit); Name von Objekt und Posten aus
       den gelieferten Objekten, eine unbekannte Kennung wird nie roh angezeigt. Ein Postenwechsel nennt die Uhrzeiten.
     - Bereitschaft: nur das Fenster (Beginn bis Ende). Die Stufe, der Anrechnungsfaktor und die Inanspruchnahmen
       gehen Beschäftigten nicht zu (Sachfeld nur für Planung und Leitung; Anrechnung ist offen) und stehen hier nicht.
     - Rotation: nur wirksame Einsätze und bestätigte Wechsel der Zugehörigkeit; ein Ziel (Checkliste) und ein
       unbestätigter Wechsel erscheinen nicht — nichts wird als gültig dargestellt, was die Leitung nicht bestätigt hat.
   Maßgeblich bleibt der Server; die Karte zeigt nur, was er geliefert hat, und schreibt nichts.
   ========================================================================== */
import { createElement as h } from "react";
import { Card, CardHead } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { fKurz, DOW, heute } from "../lib/datum.js";
import { dow, addDays } from "../regelwerk.js";
import { personTag } from "../lib/fachlogik.js";
import { postenAbschnitte } from "../../server/lib/modul-posten.mjs";
import { rotationListe, rotationWirksam } from "../../server/lib/modul-rotation.mjs";
import { modulWirktLautSicht } from "./zugriff.js";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (w) => (Array.isArray(w) ? w.filter(istObjekt) : []);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const eigen = (plan, ich, d) => (istObjekt(plan) && Object.prototype.hasOwnProperty.call(plan, `${ich.id}|${d}`) ? plan[`${ich.id}|${d}`] : undefined);
const tagText = (d) => `${fKurz(d)} ${DOW[dow(d)]}`;
const datumText = (d) => d.split("-").reverse().join(".");

/** „Objekt, Posten“ zu einer Posten-Kennung aus den gelieferten Objekten; null: unbekannt. @param {any} m @param {any} id */
function postenName(m, id) {
  for (const o of liste(m.objekte)) {
    const p = liste(o.posten).find((x) => x.id === id);
    if (p && typeof p.name === "string" && p.name.trim())
      return { text: `${typeof o.name === "string" && o.name.trim() ? `${o.name.trim()}, ` : ""}${p.name.trim()}`, alleinarbeit: p.alleinarbeit === true };
  }
  return null;
}

/**
 * Die eigenen Posten an den Tagen (rein): [{ datum, dienstId, teile: [{ ab, name, alleinarbeit }] }] in Tagesfolge.
 * Ein Eintrag mit unbekanntem Posten (oder unlesbarem Wechsel) fehlt. Leer, wenn das Modul laut Sicht nicht wirkt.
 * @param {any} m @param {any} ich @param {readonly string[]} tage
 */
export function eigenePostenAnTagen(m, ich, tage) {
  if (!istObjekt(m) || !istObjekt(ich) || ich.id === undefined || ich.id === null || !modulWirktLautSicht(m, "posten")) return [];
  const aus = [];
  for (const d of Array.isArray(tage) ? tage : []) {
    const wert = eigen(m.postenPlan, ich, d);
    if (wert === undefined) continue;
    const t = personTag(m, ich, d);
    if (!t || !t.dienstId || t.abwesenheit || t.quelle === "entwurf") continue;
    const abschnitte = postenAbschnitte(wert);
    if (!abschnitte) continue;
    const teile = abschnitte.map((a) => ({ ab: a.ab, ...postenName(m, a.posten) }));
    if (teile.some((x) => !x.text)) continue;
    aus.push({ datum: d, dienstId: t.dienstId, teile });
  }
  return aus;
}

/**
 * Die eigenen Bereitschaftsfenster an den Tagen (rein): [{ datum, beginn, ende }]. Nur Fenster, keine Stufe, kein Faktor.
 * @param {any} m @param {any} ich @param {readonly string[]} tage
 */
export function eigeneBereitschaftAnTagen(m, ich, tage) {
  if (!istObjekt(m) || !istObjekt(ich) || ich.id === undefined || ich.id === null || !modulWirktLautSicht(m, "bereitschaftsdienst")) return [];
  const aus = [];
  for (const d of Array.isArray(tage) ? tage : []) {
    const e = eigen(m.bereitschaft, ich, d);
    if (istObjekt(e) && typeof e.beginn === "string" && typeof e.ende === "string") aus.push({ datum: d, beginn: e.beginn, ende: e.ende });
  }
  return aus;
}

/**
 * Die eigenen Rotationen im Zeitraum (rein): [{ von, bis, art, einheit }] nach Beginn. Wirksame Einsätze, die an einem der Tage laufen, und bestätigte
 * Wechsel der Zugehörigkeit, die in den Tagen beginnen; kein Ziel, kein unbestätigter Wechsel.
 * @param {any} m @param {any} ich @param {readonly string[]} tage
 */
export function eigeneRotationen(m, ich, tage) {
  if (!istObjekt(m) || !istObjekt(ich) || ich.id === undefined || ich.id === null || !modulWirktLautSicht(m, "rotation")) return [];
  const t = Array.isArray(tage) ? tage.filter((d) => typeof d === "string" && TAG.test(d)).sort() : [];
  if (!t.length) return [];
  const [erster, letzter] = [t[0], t[t.length - 1]];
  const einheiten = new Map(liste(m.einheiten).map((e) => [String(e.id), e]));
  return rotationListe(m.rotationen)
    .filter((e) => String(e.personId) === String(ich.id) && rotationWirksam(e) && typeof e.von === "string" && e.von <= letzter
      /* Ein Einsatz zählt, solange er im Zeitraum läuft; ein Wechsel der Zugehörigkeit nur, wenn er im Zeitraum beginnt (danach ist er der Stand). */
      && (e.art === "einsatz" ? !e.bis || e.bis >= erster : e.von >= erster))
    .map((e) => ({ von: e.von, bis: typeof e.bis === "string" && e.bis ? e.bis : null, art: e.art, einheit: einheiten.get(String(e.einheitId)) }))
    .filter((e) => e.einheit && typeof e.einheit.name === "string" && e.einheit.name.trim())
    .sort((a, b) => (a.von < b.von ? -1 : a.von > b.von ? 1 : 0))
    .map((e) => ({ von: e.von, bis: e.bis, art: e.art, einheit: e.einheit.name.trim() }));
}

const ZEILE = { display: "flex", alignItems: "baseline", gap: 18, rowGap: 4, flexWrap: "wrap", padding: "12px 22px",
  borderBottom: `1px solid ${C.lineSoft}`, overflowWrap: "anywhere" };
const TAGSPALTE = { width: 104, flexShrink: 0, fontSize: 14, fontWeight: 500 };
const HAUPT = { flex: 1, minWidth: 0, fontSize: 15, fontWeight: 500 };
const NEBEN = { fontSize: 12.5, color: C.dimmer };
const UEBER = { margin: 0, padding: "12px 22px 0", fontSize: 12.5, fontWeight: 600, color: C.dim };

/**
 * Karte „Mein Einsatz“ — nichts, solange kein betroffenes Modul wirkt. Ohne `tage`: die nächsten 28 Tage ab heute.
 * @param {{ m: any, ich: any, tage?: readonly string[] }} props
 */
export function EigenerEinsatz({ m, ich, tage = Array.from({ length: 28 }, (_, i) => addDays(heute(), i)) }) {
  if (!istObjekt(m) || !istObjekt(ich)) return null;
  const mitPosten = modulWirktLautSicht(m, "posten"), mitBereitschaft = modulWirktLautSicht(m, "bereitschaftsdienst"), mitRotation = modulWirktLautSicht(m, "rotation");
  if (!mitPosten && !mitBereitschaft && !mitRotation) return null;
  const dienste = new Map(liste(m.dienstarten).map((d) => [d.id, d]));
  const posten = eigenePostenAnTagen(m, ich, tage), bereitschaft = eigeneBereitschaftAnTagen(m, ich, tage), rotationen = eigeneRotationen(m, ich, tage);
  const leer = !posten.length && !bereitschaft.length && !rotationen.length;
  const zeile = (key, ...kinder) => h("li", { key, style: ZEILE }, ...kinder);
  return h(Card, { style: { marginBottom: 16 }, role: "region", "aria-label": "Mein Einsatz" },
    h(CardHead, null, "Mein Einsatz"),
    leer && h("p", { style: { margin: 0, padding: "14px 22px", fontSize: 13.5, color: C.dim } },
      "In den kommenden Tagen ist für dich kein Posten, keine Bereitschaft und keine Rotation eingetragen."),
    posten.length > 0 && h("div", { role: "group", "aria-label": "Mein Posten" },
      h("p", { style: UEBER }, "Posten"),
      h("ul", { style: { listStyle: "none", margin: 0, padding: 0 } }, posten.map((z) => {
        const da = dienste.get(z.dienstId);
        return zeile(z.datum,
          h("span", { style: TAGSPALTE }, tagText(z.datum)),
          h("span", { style: HAUPT }, ...z.teile.map((t, i) => h("span", { key: i, style: { display: "block" } },
            `${t.ab ? `ab ${t.ab} Uhr: ` : ""}${t.text}`, t.alleinarbeit ? " (Alleinarbeit)" : ""))),
          da && h("span", { style: NEBEN }, da.name || z.dienstId));
      }))),
    bereitschaft.length > 0 && h("div", { role: "group", "aria-label": "Meine Bereitschaft" },
      h("p", { style: UEBER }, "Bereitschaft"),
      h("ul", { style: { listStyle: "none", margin: 0, padding: 0 } }, bereitschaft.map((z) => zeile(z.datum,
        h("span", { style: TAGSPALTE }, tagText(z.datum)),
        h("span", { style: HAUPT }, `Bereitschaft ${z.beginn} bis ${z.ende} Uhr`))))),
    rotationen.length > 0 && h("div", { role: "group", "aria-label": "Meine Rotation" },
      h("p", { style: UEBER }, "Rotation"),
      h("ul", { style: { listStyle: "none", margin: 0, padding: 0 } }, rotationen.map((z) => zeile(`${z.art}|${z.von}|${z.einheit}`,
        h("span", { style: HAUPT }, `${z.art === "einsatz" ? "Einsatz" : "Zugehörigkeit"}: ${z.einheit}`),
        h("span", { style: NEBEN }, z.bis ? `${datumText(z.von)} bis ${datumText(z.bis)}` : `ab ${datumText(z.von)}`))))));
}
