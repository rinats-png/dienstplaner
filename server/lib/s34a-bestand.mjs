/* ==========================================================================
   § 34a GewO — BESTANDSPRÜFUNG (Betreiberentscheidung 12.12.2026)

   Wer ist wo ohne Nachweis eingeteilt? Ein Bericht, sonst nichts: Er ändert
   keinen Plan und sperrt nichts. Bei noch nicht aktivierter Prüfung rechnet
   er so, als wäre sie es (nicht eingeordnete Dienstarten gelten als
   Bewachungsaufgabe). Grundlage: Abweichungen und Schichtfolge ab heute über
   `tage` Tage, dazu spätere ausdrückliche Einteilungen. Aus Gruppendiensten
   besetzte Posten rechnet nur die Oberfläche; maßgeblich ist der Gruppendienst.

   Rein: keine Ablage.
   ========================================================================== */
import { s34aAktiv, s34aEinrichten, s34aEinordnung, s34aFehlt } from "./s34a.mjs";
import { dienstAm, qualGueltig, einheitAm, imDienstZeitraum } from "./fachpruefung.mjs";
import { addDays } from "./regelwerk.mjs";

export const S34A_BESTAND_TAGE = 120;

export function s34aBestand(m, heute, { tage = S34A_BESTAND_TAGE } = {}) {
  const probe = s34aAktiv(m) ? m : s34aEinrichten(m);
  const bis = addDays(heute, tage);
  const horizont = Array.from({ length: tage + 1 }, (_, i) => addDays(heute, i));
  const spaeter = new Map();                                                 // pid → Tage nach dem Horizont
  for (const k of Object.keys(probe.abweichungen || {})) {
    const [pid, d] = k.split("|");
    if (d > bis) { if (!spaeter.has(pid)) spaeter.set(pid, []); spaeter.get(pid).push(d); }
  }
  const dienstarten = new Map((probe.dienstarten || []).map((x) => [String(x.id), x]));
  const einheiten = new Map((probe.einheiten || []).map((x) => [String(x.id), x.name]));
  const personen = [];
  for (const p of probe.personen || []) {
    if (!p || !imDienstZeitraum(p, heute, "9999-12-31")) continue;
    const z = { personId: p.id, name: `${p.nachname || ""}, ${p.vorname || ""}`, anzahl: 0, erster: null, letzter: null,
      einheiten: new Set(), dienstarten: new Set(), fehlt: new Set() };
    for (const d of [...horizont, ...(spaeter.get(String(p.id)) || []).sort()]) {
      const id = dienstAm(probe, p, d);
      const da = id && dienstarten.get(String(id));
      const f = da && s34aFehlt(probe, p, da, (qid) => qualGueltig(probe, p, qid, d));
      if (!f) continue;
      z.anzahl++;
      if (!z.erster) z.erster = d;
      z.letzter = d;
      z.dienstarten.add(da.name);
      const e = einheiten.get(String(einheitAm(p, d)));
      if (e) z.einheiten.add(e);
      for (const x of f.fehlt) z.fehlt.add(x);
    }
    if (z.anzahl) personen.push({ ...z, einheiten: [...z.einheiten], dienstarten: [...z.dienstarten], fehlt: [...z.fehlt] });
  }
  personen.sort((a, b) => (a.erster === b.erster ? a.name.localeCompare(b.name) : a.erster < b.erster ? -1 : 1));
  return { bis, personen, einteilungen: personen.reduce((n, x) => n + x.anzahl, 0),
    offeneDienstarten: (probe.dienstarten || []).filter((x) => !x.archiviert && s34aEinordnung(x).offen).map((x) => x.name) };
}
