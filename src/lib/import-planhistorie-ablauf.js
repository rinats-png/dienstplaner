/* ==========================================================================
   IMP-7 — Ablauf der Musteranalyse historischer Dienstpläne (reine Logik, ohne React)

   wahl → ergebnis (Spaltenzuordnung, Muster, Zeitraumauswahl). Nur lesend: Es gibt hier keine Übernahme.
   Erkannte Muster lassen sich als Modelltabelle (Modell, Tag, Dienst) an den geprüften Schichtmodell-Import
   (A2) weitergeben; dort gelten Prüfzeitraum, Arbeitszeitprüfung und ausdrückliche Bestätigung.
   ========================================================================== */
import { fehlerText } from "./import-ablauf.js";
import { csvText } from "../csvfeld.js";

export const PLAN_FELD_TEXT = Object.freeze({ personalnummer: "Personalnummer", datum: "Datum", dienst: "Dienst" });

const csv = (w) => {
  const roh = String(w ?? "");
  if (roh === "-") return '"-"';
  const sicher = csvText(roh);
  return /^"(?:[^"]|"")*"$/s.test(sicher) ? sicher : `"${sicher.replace(/"/g, '""')}"`;
};

/** Modelltabelle (CSV) aus den übernehmbaren Mustern; leer, wenn keines übernehmbar ist. Keine Personendaten. */
export function modelltabelle(gruppen) {
  const l = (gruppen || []).filter((g) => g && g.modellFaehig);
  if (!l.length) return "";
  return ["Modell;Tag;Dienst", ...l.flatMap((g) => g.kuerzel.map((k, i) => `${csv(`Muster ${g.nr}`)};${i + 1};${csv(k)}`))].join("\n") + "\n";
}

const anfang = () => ({ schritt: "wahl", laeuft: false, fehler: null, vorgang: null, blatt: 0, spalten: [], zuordnung: {},
  fehlendePflicht: [], ergebnis: null, von: "", bis: "", zeitraum: null });

export function erzeugePlanhistorieAblauf(schnittstelle) {
  let z = anfang();
  const hoerer = new Set();
  const setze = (teil) => { z = { ...z, ...teil }; for (const h of hoerer) h(z); };
  const exklusiv = async (fn) => {
    if (z.laeuft) return false;
    setze({ laeuft: true, fehler: null });
    try { return await fn(); } finally { setze({ laeuft: false }); }
  };
  const abgelehnt = (r) => {
    setze(r && r.code === "NICHT_GEFUNDEN" ? { ...anfang(), fehler: fehlerText(r) } : { fehler: fehlerText(r) });
    return false;
  };
  const analysieren = async (zuordnung) => {
    const r = await schnittstelle.analyse({ vorgang: z.vorgang, blatt: zuordnung ? z.blatt : undefined, zuordnung });
    if (!r.ok) return abgelehnt(r);
    const d = r.daten;
    const ergebnis = d.zaehler ? d : null;
    setze({ schritt: "ergebnis", blatt: d.blatt, spalten: d.spalten || [], zuordnung: d.zuordnung || {},
      fehlendePflicht: d.fehlendePflicht || [], ergebnis, zeitraum: null,
      von: ergebnis?.daten?.erstes || "", bis: ergebnis?.daten?.letztes || "" });
    return true;
  };
  return {
    zustand: () => z,
    abonnieren: (f) => { hoerer.add(f); return () => hoerer.delete(f); },
    hochladen: (datei) => exklusiv(async () => {
      if (!datei) return false;
      const r = await schnittstelle.upload(datei, "planhistorie");
      if (!r.ok) return abgelehnt(r);
      setze({ vorgang: r.daten.vorgang });
      return analysieren(undefined);
    }),
    zuordnen: (feld, index) => exklusiv(() => {
      const neu = { ...z.zuordnung };
      if (index === "" || index === null || index === undefined) delete neu[feld]; else neu[feld] = Number(index);
      return analysieren(neu);
    }),
    zeitraumSetzen: (von, bis) => { if (!z.laeuft) setze({ von, bis, fehler: null }); },
    zeitraumAuswerten: () => exklusiv(async () => {
      if (!z.von || !z.bis || z.von > z.bis) { setze({ fehler: "Bitte einen Zeitraum wählen (von nicht nach bis)." }); return false; }
      const r = await schnittstelle.zeitraumVorschau({ vorgang: z.vorgang, von: z.von, bis: z.bis });
      if (!r.ok) return abgelehnt(r);
      setze({ ergebnis: r.daten, zeitraum: r.daten.zeitraum });
      return true;
    }),
    verwerfen: () => {
      const v = z.vorgang;
      z = anfang();
      for (const h of hoerer) h(z);
      if (v) void schnittstelle.verwerfen({ vorgang: v });
    },
  };
}
