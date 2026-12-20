/* ==========================================================================
   MONATSPLAN: PERSONENZEILEN (Design-Abgleich 08, W3, Auftrag des Koordinators 2026-12-03)

   Die Referenz (design/referenz/ansichten, 08_Monatsplan hell und dunkel) führt das Raster je Person. Die Zeile je Schichtgruppe
   trägt Schichtfolge, Versatz, Kopfzahl, Abwesende und den IMP-6-Hinweis — sie bleibt als Kopf, darunter stehen die
   Personen der Gruppe. So geht keine Angabe verloren.

   Sicht: nur was die Rolle sehen darf.
   - Wer alle Pläne sieht (plan.view.all), sieht alle Gruppen. Wer nur die eigene Einheit plant (plan.edit.unit, etwa die
     Schichtverantwortung), sieht nur die Personen des eigenen Bereichs (eine echte Einheit, nicht „ALLE“) und keine
     Person, die der Server als „fremd“ markiert. Beschäftigte und alle übrigen: keine Personenzeilen.
   - Entwurfstage nimmt personTag selbst heraus (quelle „entwurf“, m.sichtEntwuerfe des Servers).
   - Die Stundenspalte nur mit account.view.all; der Wert ist die vorhandene Monatssumme istStunden (dort mit eigenem
     Rollenschutz, sonst „–“).

   Bedienung: Die Tageszellen sind Rasterzellen (zelleBedienbar) — Pfeiltasten, Pos1/Ende, Bild auf/ab und Eingabe
   (öffnet den Tag) wie in den übrigen Zeilen. Der zugängliche Name beginnt mit dem sichtbaren Kürzel (WCAG 2.5.3).
   ========================================================================== */
import { memo } from "react";
import { einheitAm, einheitenImZeitraum } from "../../server/lib/fachpruefung.mjs";
import { aktiveImZeitraum, personTag, istStunden, abwArt } from "../lib/fachlogik.js";
import { darf } from "../lib/berechtigung.js";
import { rolle } from "../lib/rollen.js";
import { zelleBedienbar } from "../ui/raster.js";
import { SchichtChip } from "../crystal15/PlanGlas.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { dow } from "../regelwerk.js";
import { fKurz } from "../lib/datum.js";
import { n1 } from "../lib/format.js";
import { feiertag } from "../../server/lib/feiertage.mjs";

/** Darf die Sitzung die Personen dieser Einheit im Monatsplan sehen? W14 L-1: plan.edit.unit ohne plan.view.all verlangt
 *  eine echte eigene Einheit — „ALLE“ (oder kein Bereich) zählt nur zusammen mit plan.view.all. */
export function personenSichtbar(sitz, einheitId) {
  if (darf(sitz, "plan.view.all")) return true;
  if (!darf(sitz, "plan.edit.unit")) return false;
  const b = sitz.person && sitz.person.bereich;
  return typeof b === "string" && b !== "" && b !== "ALLE" && b === String(einheitId);
}

/** Stundenspalte: nur mit Einsicht in alle Konten (die Monatssumme gibt es schon: istStunden). */
export const stundenSichtbar = (sitz) => darf(sitz, "account.view.all");

const nameVon = (p) => `${p.vorname} ${p.nachname}`.trim();
const kuerzel = (p) => `${(p.vorname || "").charAt(0)}${(p.nachname || "").charAt(0)}`.toUpperCase();

/** Personen einer Einheit im Monat, gefiltert nach Sicht und Suche (Name oder Funktion). */
export function personenDerEinheit(m, sitz, e, tage, suche = "") {
  if (!personenSichtbar(sitz, e.id)) return [];
  const von = tage[0], bis = tage[tage.length - 1];
  const s = suche.trim().toLowerCase();
  return aktiveImZeitraum(m, von, bis)
    /* W14 L-1: der Servermerker „fremd“ (sicht.mjs, umfangVon) — außerhalb der Sicht der Rolle, auch wenn die
       Zugehörigkeit im angezeigten Monat noch in dieser Einheit lag. */
    .filter((p) => p.sichtbereich !== "fremd")
    .filter((p) => einheitenImZeitraum(p, von, bis).includes(e.id))
    .filter((p) => !s || `${nameVon(p)} ${p.funktion || ""}`.toLowerCase().includes(s));
}

/** Zeilen je Person unter dem Kopf einer Einheit. `stunden`: Spalte „Std.“ am Ende. */
const PersonenzeilenInnen = memo(function PersonenzeilenInnen({ m, e, personen, tage, map, d0, oeffneTag, stunden, ym, farbBg }) {
  void farbBg; /* Erzwingt Neuaufbau bei Themenwechsel (global mutiertes C). */
  const tagMeta = tage.map((d) => ({
    d,
    kurz: fKurz(d),
    ruhig: dow(d) >= 5 || !!feiertag(d, m.bundesland),
  }));
  return (<>{personen.map((p) => {
    const ist = stunden ? istStunden(m, p, ym) : null;
    return (
      <tr key={`${e.id}|${p.id}`} className="row mk-person">
        <th scope="row" style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--c15-plan-fix, var(--v4-flaeche))", textAlign: "left",
          padding: "5px 20px 5px 34px", borderBottom: `1px solid ${C.lineSoft}`, fontWeight: 400 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <span aria-hidden="true" style={{ width: 26, height: 26, flex: "none", borderRadius: "var(--v4-r-pille)", display: "inline-flex",
              alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700, background: C.accentLight, color: C.dim }}>
              {kuerzel(p)}</span>
            <div><div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>{nameVon(p)}</div>
              <div style={{ fontSize: 11, color: C.dimmer, whiteSpace: "nowrap" }}>
                {[p.funktion, rolle(p.rolle).kurz].filter(Boolean).join(" · ")}</div></div>
          </div></th>
        {tagMeta.map(({ d, kurz: tagKurz, ruhig }) => {
          const t = personTag(m, p, d);
          const hier = t.quelle !== "extern" && String(einheitAm(p, d)) === String(e.id);
          const da = hier ? map[t.dienstId] : null;
          const abw = hier ? t.abwesenheit : null;
          const was = t.quelle === "extern" ? "nicht beschäftigt" : !hier ? `andere ${m.einheitLabel}`
            : t.quelle === "entwurf" && !abw ? "Entwurf, nicht sichtbar"
              : abw ? abwArt(abw.art).label : da ? da.name : "frei";
          const kurz = abw ? abwArt(abw.art).kurz : da ? da.kurz : "";
          return (
            <td key={d} {...zelleBedienbar(() => oeffneTag(d), `${kurz ? `${kurz} · ` : ""}${nameVon(p)} am ${tagKurz}: ${was}`)}
              style={{ padding: "3px 1px", textAlign: "center", cursor: "pointer", borderBottom: `1px solid ${C.lineSoft}`,
                background: d === d0 ? C.accentLight : ruhig ? C.flaecheStill : "transparent" }}>
              <div style={{ display: "flex", justifyContent: "center" }}>
                {hier ? <SchichtChip da={da} abw={abw} size={23} stumm /> : <span style={{ width: 23, height: 23 }} />}</div>
            </td>);
        })}
        {stunden && (
          <td style={{ padding: "5px 14px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "right", whiteSpace: "nowrap",
            fontSize: 12.5, fontWeight: 600, ...NUM }}>
            {ist.nichtVerfuegbar ? <span style={{ color: C.dimmer, fontWeight: 400 }}>–</span> : `${n1(ist.gesamt)} h`}</td>)}
      </tr>);
  })}</>);
});

export function Personenzeilen(props) {
  return <PersonenzeilenInnen {...props} farbBg={C.bg} />;
}
