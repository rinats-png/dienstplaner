/* ==========================================================================
   MONATSPLAN: PERSONENZEILEN (Design-Abgleich 08, W3, Auftrag des Koordinators 2026-12-03;
   Surge W30 / W23 P2-4: Zeilen-Memoization & progressives Listenfenster für 400+ MA)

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
   Große Einheiten (> 60 Personen, z. B. 400 MA × 31 Tage = 12.400 Zellen) werden analog zur Jahresansicht über
   useListenFenster schrittweise geladen; in der Druckansicht (@media print / beforeprint) erscheinen alle Zeilen.
   ========================================================================== */
import { memo, useState, useMemo, useRef, useEffect } from "react";
import { einheitAm, einheitenImZeitraum, landFuerEinheit } from "../../server/lib/fachpruefung.mjs";
import { aktiveImZeitraum, personTag, istStunden, abwArt } from "../lib/fachlogik.js";
import { useListenFenster, ListenFensterLeiste } from "../lib/listenfenster.js";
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

/** Standard-Fenstergröße für große Einheiten im Monatsplan-Personenraster (analog zu jahresansicht.jsx:44). */
export const PERSONEN_FENSTER_SCHWELLE = 60;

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

/** Vorberechnete Tagesmetadaten samt stabiler Öffnen-Rückrufe je Kalendertag (1 Funktion je Tag statt N × 31). */
export function baueTagMeta(tage, bundesland, oeffneTagFn) {
  return tage.map((d) => ({
    d,
    kurz: fKurz(d),
    ruhig: dow(d) >= 5 || !!feiertag(d, bundesland),
    oeffne: () => { if (typeof oeffneTagFn === "function") oeffneTagFn(d); },
  }));
}

function dienstGleich(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id
    && a.kurz === b.kurz
    && a.name === b.name
    && a.farbe === b.farbe
    && a.start === b.start
    && a.ende === b.ende
    && JSON.stringify(a.abschnitte || null) === JSON.stringify(b.abschnitte || null);
}

function personenzeileGleich(alt, neu) {
  if (
    alt.zellenAktion !== neu.zellenAktion
    || alt.einheitId !== neu.einheitId
    || alt.einheitLabel !== neu.einheitLabel
    || alt.tagMeta !== neu.tagMeta
    || alt.d0 !== neu.d0
    || alt.stunden !== neu.stunden
    || alt.ym !== neu.ym
    || alt.farbBg !== neu.farbBg
  ) return false;
  if (alt.m === neu.m && alt.p === neu.p && alt.map === neu.map) return true;
  const ap = alt.p, np = neu.p;
  if (
    ap.id !== np.id
    || ap.vorname !== np.vorname
    || ap.nachname !== np.nachname
    || ap.funktion !== np.funktion
    || ap.rolle !== np.rolle
  ) return false;
  if (neu.stunden) {
    const aIst = istStunden(alt.m, ap, alt.ym);
    const nIst = istStunden(neu.m, np, neu.ym);
    if (Boolean(aIst.nichtVerfuegbar) !== Boolean(nIst.nichtVerfuegbar)) return false;
    if (!nIst.nichtVerfuegbar && n1(aIst.gesamt) !== n1(nIst.gesamt)) return false;
  }
  const eid = neu.einheitId;
  for (let i = 0; i < neu.tagMeta.length; i += 1) {
    const d = neu.tagMeta[i].d;
    const at = personTag(alt.m, ap, d);
    const nt = personTag(neu.m, np, d);
    if (at.quelle !== nt.quelle) return false;
    const aHier = at.quelle !== "extern" && String(einheitAm(ap, d)) === eid;
    const nHier = nt.quelle !== "extern" && String(einheitAm(np, d)) === eid;
    if (aHier !== nHier) return false;
    if (nHier) {
      const aAbw = at.abwesenheit ? at.abwesenheit.art : null;
      const nAbw = nt.abwesenheit ? nt.abwesenheit.art : null;
      if (aAbw !== nAbw) return false;
      const aDa = alt.map[at.dienstId] || null;
      const nDa = neu.map[nt.dienstId] || null;
      if (!dienstGleich(aDa, nDa)) return false;
    }
  }
  return true;
}

/** Einzelne memoisierte Personenzeile (React.memo mit zellgenauer Gleichheitsprüfung). */
export const Personenzeile = memo(function Personenzeile({
  m, p, einheitId, einheitLabel, tagMeta, map, d0, stunden, ym, farbBg, zellenAktion,
}) {
  void farbBg; /* Erzwingt Neuaufbau bei Themenwechsel (global mutiertes C). */
  const ist = stunden ? istStunden(m, p, ym) : null;
  const pName = nameVon(p);
  return (
    <tr className="row mk-person">
      <th scope="row" style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--c15-plan-fix, var(--v4-flaeche))", textAlign: "left",
        padding: "5px 20px 5px 34px", borderBottom: `1px solid ${C.lineSoft}`, fontWeight: 400 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <span aria-hidden="true" style={{ width: 26, height: 26, flex: "none", borderRadius: "var(--v4-r-pille)", display: "inline-flex",
            alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700, background: C.accentLight, color: C.dim }}>
            {kuerzel(p)}</span>
          <div><div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>{pName}</div>
            <div style={{ fontSize: 11, color: C.dimmer, whiteSpace: "nowrap" }}>
              {[p.funktion, rolle(p.rolle).kurz].filter(Boolean).join(" · ")}</div></div>
        </div></th>
      {tagMeta.map(({ d, kurz: tagKurz, ruhig, oeffne }) => {
        const t = personTag(m, p, d);
        const hier = t.quelle !== "extern" && String(einheitAm(p, d)) === einheitId;
        const da = hier ? map[t.dienstId] : null;
        const abw = hier ? t.abwesenheit : null;
        const was = t.quelle === "extern" ? "nicht beschäftigt" : !hier ? `andere ${einheitLabel}`
          : t.quelle === "entwurf" && !abw ? "Entwurf, nicht sichtbar"
            : abw ? abwArt(abw.art).label : da ? da.name : "frei";
        const kurz = abw ? abwArt(abw.art).kurz : da ? da.kurz : "";
        const aktion = hier && zellenAktion ? zellenAktion(p, d, einheitId, t, da) : null;
        const name = `${kurz ? `${kurz} · ` : ""}${pName} am ${tagKurz}: ${was}${aktion ? " · " + aktion.text : ""}`;
        const bedienung = aktion?.gesperrt
          ? { role: "gridcell", "aria-disabled": true, "aria-label": name }
          : zelleBedienbar(aktion?.waehle || oeffne, name);
        return (
          <td key={d} ref={aktion?.ref} {...aktion?.zeiger} {...bedienung}
            style={{ padding: "3px 1px", textAlign: "center", cursor: "pointer", borderBottom: `1px solid ${C.lineSoft}`,
              ...(aktion ? { height: 44, minWidth: 44, cursor: aktion.gesperrt ? "default" : "pointer" } : {}),
              ...(aktion?.zeiger ? { touchAction: "pinch-zoom", userSelect: "none", WebkitTouchCallout: "none" } : {}),
              ...(aktion?.markiert ? { outline: `2px solid ${C.accent}`, outlineOffset: -2 } : {}),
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
}, personenzeileGleich);

function istDruckAnsicht() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    const mql = window.matchMedia("print");
    return !!(mql && mql.media === "print" && mql.matches);
  } catch {
    return false;
  }
}

function useDruckModus(druckProp) {
  const [druckEvent, setDruckEvent] = useState(istDruckAnsicht);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
    const an = () => setDruckEvent(true);
    const aus = () => setDruckEvent(false);
    window.addEventListener("beforeprint", an);
    window.addEventListener("afterprint", aus);
    let mql = null;
    try { mql = typeof window.matchMedia === "function" ? window.matchMedia("print") : null; } catch { mql = null; }
    const wechsel = (ev) => setDruckEvent(!!(ev && ev.matches));
    if (mql && mql.media === "print" && typeof mql.addEventListener === "function") mql.addEventListener("change", wechsel);
    return () => {
      if (typeof window.removeEventListener === "function") {
        window.removeEventListener("beforeprint", an);
        window.removeEventListener("afterprint", aus);
      }
      if (mql && mql.media === "print" && typeof mql.removeEventListener === "function") mql.removeEventListener("change", wechsel);
    };
  }, []);
  return druckProp === true || druckEvent;
}

/** Zeilen je Person unter dem Kopf einer Einheit. `stunden`: Spalte „Std.“ am Ende. */
const PersonenzeilenInnen = memo(function PersonenzeilenInnen({
  m, e, personen, tage, map, d0, oeffneTag, stunden, ym, farbBg, zellenAktion,
  schwelle = PERSONEN_FENSTER_SCHWELLE, fenster: fensterModus = "auto", druck: druckProp = false,
}) {
  const einheitId = String(e.id);
  const einheitLabel = m && m.einheitLabel;
  const oeffneTagRef = useRef(oeffneTag);
  oeffneTagRef.current = oeffneTag;
  const tageSchluessel = tage.join(",");
  const bundesland = landFuerEinheit(m, e.id);
  const tagMeta = useMemo(() => {
    const liste = tageSchluessel ? tageSchluessel.split(",") : [];
    return baueTagMeta(liste, bundesland, (d) => {
      if (typeof oeffneTagRef.current === "function") oeffneTagRef.current(d);
    });
  }, [tageSchluessel, bundesland]);

  const druck = useDruckModus(druckProp);
  const wirksameSchwelle = Number.isFinite(schwelle) && schwelle > 0 ? Math.floor(schwelle) : PERSONEN_FENSTER_SCHWELLE;
  const resetKey = `${einheitId}|${ym || tage[0] || ""}`;
  /* Im Monatsplan wird `personen` bereits außen über useListenFenster(..., 60) auf <= 60 begrenzt und erst auf
     Nutzerwunsch schrittweise vergrößert; beim direkten Rendern einer großen Einheit (> 60 MA) startet `personen.length`
     oberhalb der Schwelle und aktiviert das einheitseigene Listenfenster ohne doppelte Leiste im Monatsplan. */
  const [autoFenster, setAutoFenster] = useState(() => ({
    key: resetKey,
    aktiv: personen.length > wirksameSchwelle,
  }));
  let autoAktiv = autoFenster.aktiv;
  if (autoFenster.key !== resetKey) {
    autoAktiv = personen.length > wirksameSchwelle;
    setAutoFenster({ key: resetKey, aktiv: autoAktiv });
  }
  const fensterAktiv = fensterModus === true || (fensterModus === "auto" && autoAktiv);
  const listenFenster = useListenFenster(personen.length, wirksameSchwelle, resetKey);
  const alleZeigen = druck || !fensterAktiv;
  const sichtbarePersonen = useMemo(
    () => (alleZeigen || !listenFenster.hatMehr ? personen : personen.slice(0, listenFenster.zeigen)),
    [alleZeigen, listenFenster.hatMehr, listenFenster.zeigen, personen],
  );
  const stundenAktiv = Boolean(stunden);
  const spalten = tage.length + 1 + (stundenAktiv ? 1 : 0);

  return (<>
    {sichtbarePersonen.map((p) => (
      <Personenzeile
        key={`${einheitId}|${p.id}`}
        m={m}
        p={p}
        einheitId={einheitId}
        einheitLabel={einheitLabel}
        tagMeta={tagMeta}
        map={map}
        d0={d0}
        stunden={stundenAktiv}
        ym={ym}
        farbBg={farbBg}
        zellenAktion={druck ? null : zellenAktion}
      />
    ))}
    {fensterAktiv && !druck && personen.length > wirksameSchwelle && (
      <tr className="noprint mk-fenster-zeile">
        <td colSpan={spalten}>
          <ListenFensterLeiste fenster={listenFenster} gesamt={personen.length} schwelle={wirksameSchwelle} einheit="Personen" />
        </td>
      </tr>
    )}
  </>);
});

export function Personenzeilen(props) {
  return <PersonenzeilenInnen {...props} farbBg={C.bg} />;
}
