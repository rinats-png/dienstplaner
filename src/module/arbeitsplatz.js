/* ==========================================================================
   BRANCHENMODULE FÜR BESCHÄFTIGTE UND SCHICHTVERANTWORTUNG (W3, 2026-12-03)

   Die Moduloberflächen hingen nur in „Betrieb“ (Leitung, Planung, kern.jsx).
   Zugriffstabellen und Server erlauben aber mehr:
     - Wachbuch: Beschäftigte sehen ihre eigenen Einträge und tragen ein, wenn
       sie am Tag auf einem Posten eingeteilt sind (WB-1); die Schicht-
       verantwortung liest die Einträge ihrer Einheit;
     - Bereiche: die Schichtverantwortung ordnet ihre Leute Bereichen der
       eigenen Einheit zu (bereichsPlanSchicht).
   Diese Ansicht zeigt genau das — dieselben Einhängepunkte aus ./index.js
   (eine Liste), derselbe Basiskontext (zugriff.js modulKontext), keine
   Schalter, keine Pflege, kein Export. Welche Module: zugriff.js
   arbeitsplatzModule. Zur Zuordnung stehen nur Personen, die am Tag zur
   eigenen Einheit gehören. Maßgeblich bleibt der Server: Er liefert nur die
   eigenen Daten (sicht.mjs) und prüft jeden Schreibweg.

   Eingehängt in App.jsx (Ansicht „module“) und am Telefon (mobil.jsx,
   Mehr → Wachbuch). Kein JSX (createElement, wie posten-pflege.js); Form nur
   über das Token var(--v4-r-klein), keine Farb- oder Formliteralwerte.
   ========================================================================== */
import { createElement as h, useState } from "react";
import { BRANCHENMODULE } from "../../server/lib/branchenmodule.mjs";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { einheitAm } from "../../server/lib/fachpruefung.mjs";
import { besetzung } from "../lib/fachlogik.js";
import { MODUL_OBERFLAECHEN } from "./index.js";
import { arbeitsplatzModule, modulKontext, sitzungsRolle } from "./zugriff.js";

const RAHMEN = { border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere", maxWidth: "100%" };
const FELD = { display: "grid", gap: 4, maxWidth: "100%" };

/** Personen des Dienstes am Tag, die an diesem Tag zur eigenen Einheit gehören (ohne Einheit: niemand). */
export function personenDerEinheit(personen, eigene, tag) {
  if (typeof eigene !== "string" || !eigene) return [];
  return (Array.isArray(personen) ? personen : []).filter((p) => p && String(einheitAm(p, tag) || "") === eigene);
}

/**
 * Einleitung je Rolle (W7-4): Die Schichtverantwortung liest das Wachbuch ihrer Einheit und trägt nicht ein (WACHBUCH_EINTRAG_ROLLEN);
 * die Bereiche pflegen Leitung und Planung (bereichSchreibenFuer „voll“). Beschäftigte sehen ihre eigenen Einträge.
 * @param {string | null} rolle @param {readonly string[]} ids @param {any} einheit
 */
export function einleitung(rolle, ids, einheit) {
  if (rolle !== "subplaner") return "Deine Einträge im Wachbuch. Eintragen kannst du, wenn du an diesem Tag auf einem Posten eingeteilt bist.";
  const teile = einheit ? [`Einheit ${einheit.name || einheit.id}:`] : [];
  if (ids.includes("wachbuch")) teile.push("Wachbuch-Einträge deiner Einheit (nur lesen).");
  if (ids.includes("bereichsplan")) teile.push("Zuordnung zu den Bereichen deiner Einheit; die Bereiche pflegen Leitung und Planung.");
  return teile.join(" ");
}

/**
 * ohneTitel: eingebettet in ein Blatt mit eigenem Titel (Telefon „Wachbuch“) — dann ohne die Überschrift „Branchenmodule“
 * und, bei nur einer Moduloberfläche, ohne deren Überschrift (sie wiederholte den Blatttitel). Die Abschnitte behalten
 * ihren zugänglichen Namen.
 * @param {{ sitz: any, akt: any, liste?: readonly any[], ohneTitel?: boolean }} props
 */
export function ModulArbeitsplatz({ sitz, akt, liste = BRANCHENMODULE, ohneTitel = false }) {
  const m = sitz && sitz.mandant;
  const dienstarten = (m && Array.isArray(m.dienstarten) ? m.dienstarten : []).filter((d) => d && d.id);
  /* Wie in kern.jsx: Ein geleertes Datumsfeld behält den letzten Tag. */
  const [{ feld, tag }, setTagWahl] = useState(() => ({ feld: betriebstag(), tag: betriebstag() }));
  const [dienstId, setDienstId] = useState(dienstarten[0] ? dienstarten[0].id : "");
  const gewaehltDienstId = dienstarten.some((d) => String(d.id) === String(dienstId))
    ? dienstId
    : (dienstarten[0] ? dienstarten[0].id : "");
  const ids = arbeitsplatzModule(sitz, liste);
  if (!m || !ids.length)
    return h("p", null, "Kein Branchenmodul für deine Rolle eingeschaltet. Was die Leitung einschaltet, erscheint hier.");
  const k = modulKontext({ sitz });
  const imDienst = ((besetzung(m, tag) || {})[gewaehltDienstId] || { personen: [] }).personen || [];
  /* darf: keine Pflege- und Exportwege hier (nur Leitung und Planung, in „Betrieb“). */
  const basis = { m, heute: betriebstag(), darf: () => false, akt, ...k,
    datum: tag, dienstId: gewaehltDienstId, einheitId: k.eigeneEinheit || "", personenImDienst: personenDerEinheit(imDienst, k.eigeneEinheit, tag) };
  const oberflaechen = MODUL_OBERFLAECHEN.filter((e) => e.ort === "tag" && ids.includes(/** @type {any} */ (e.modul)));
  const einheit = (Array.isArray(m.einheiten) ? m.einheiten : []).find((e) => e && String(e.id) === String(k.eigeneEinheit));
  const mitBereichen = ids.includes("bereichsplan");
  return h("section", { "aria-label": "Branchenmodule", style: { display: "grid", gap: 12, maxWidth: "100%" } },
    !ohneTitel && h("h2", { style: { margin: 0, fontSize: 18 } }, "Branchenmodule"),
    h("p", { style: { margin: 0 } }, einleitung(sitzungsRolle(sitz), ids, einheit)),
    h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
      h("label", { style: FELD }, "Tag", h("input", { type: "date", value: feld, onChange: (e) => { const v = e.target.value; setTagWahl((w) => ({ feld: v, tag: v || w.tag })); } })),
      mitBereichen && dienstarten.length > 0 && h("label", { style: FELD }, "Dienst",
        h("select", { value: gewaehltDienstId, onChange: (e) => setDienstId(e.target.value) },
          dienstarten.map((d) => h("option", { key: d.id, value: d.id }, d.name || d.id))))),
    !feld && h("p", { role: "status", style: { margin: 0 } }, `Kein Tag gewählt — angezeigt wird weiter der ${tag.split("-").reverse().join(".")}.`),
    oberflaechen.map((x) => h("section", { key: x.modul, style: RAHMEN, "aria-label": x.titel },
      !(ohneTitel && oberflaechen.length === 1) && h("h3", { style: { margin: 0, fontSize: 15 } }, x.titel),
      x.ansicht(basis))));
}
