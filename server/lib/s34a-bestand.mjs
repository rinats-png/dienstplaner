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

/**
 * Neu angelegte Personen (Betreiberentscheidung 12.12.2026): Die Anlage bleibt möglich; brächte die Schichtfolge sie ohne
 * Nachweis in Bewachungsaufgaben, wird sie nicht angewendet (`imSchichtdienst` aus, Merker `s34aRuht`) — so entsteht an
 * keinem Tag eine wirksame Einteilung. Der Merker hält das auch gegen ältere Kopien, bis die Nachweise vorliegen; dann
 * gilt der Schichtdienst wieder (keine Oberfläche müsste ihn einschalten) — erst ab diesem Tag (`schichtdienstAb`, setzt
 * nur der Server; davor bleiben Plan und Stundenkonto, wie sie waren). Ein ohne Merker gespeichertes „nicht im
 * Schichtdienst“ ist bewusst gesetzt und bleibt.
 * `zulaessig` hält das selbsttätige Wiederaufleben zurück, wenn andere Regeln die Einteilungen sperren — sonst ließe
 * sich der Nachweis nicht speichern.
 * @param {any} alt @param {any} mandant @param {string} heute
 * @param {{ tage?: number, zulaessig?: (ruhend: any, an: any) => boolean }} [optionen]
 * @returns {{ mandant: any, konflikte: { personId: any, datum: string, art: string }[] }}
 */
export function s34aSchichtfolge(alt, mandant, heute, { tage = S34A_BESTAND_TAGE, zulaessig = () => true } = {}) {
  const konflikte = [];
  if (!mandant || !Array.isArray(mandant.personen)) return { mandant, konflikte };
  const m = { ...alt, ...mandant, abweichungen: {}, abwesenheiten: [] };    // nur, was aus der Schichtfolge käme
  if (!s34aAktiv(m)) return { mandant, konflikte };
  const vorher = new Map((alt.personen || []).filter(Boolean).map((p) => [String(p.id), p]));
  const dienstarten = new Map((m.dienstarten || []).map((x) => [String(x.id), x]));
  const erster = (p) => {
    const beginn = [heute, p.eintritt, ...(Array.isArray(p.zugehoerigkeit) ? p.zugehoerigkeit.map((z) => z && z.ab) : [])]
      .filter((d) => typeof d === "string" && d >= heute);
    for (const von of new Set(beginn)) for (let i = 0; i <= tage; i++) {
      const d = addDays(von, i);
      const id = dienstAm(m, p, d);
      const da = id && dienstarten.get(String(id));
      if (da && s34aFehlt(m, p, da, (qid) => qualGueltig(m, p, qid, d))) return d;
    }
    return null;
  };
  let geaendert = false;
  const personen = mandant.personen.map((p) => {
    if (!p || typeof p !== "object") return p;
    const a = vorher.get(String(p.id));
    const { s34aRuht: merker, schichtdienstAb: geschickt, ...rest } = p;
    const ohne = a && a.schichtdienstAb ? { ...rest, schichtdienstAb: a.schichtdienstAb } : rest;
    let neu = ohne;
    if (!a || a.s34aRuht) {
      /* Ruhend wird so geprüft, als wäre der Schichtdienst wieder an. */
      const an = a ? { ...ohne, imSchichtdienst: true, schichtdienstAb: heute } : ohne;
      const d = erster(an);
      const ruhend = { ...ohne, imSchichtdienst: false, s34aRuht: true };
      const stand = (x) => ({ ...alt, ...mandant, personen: mandant.personen.map((q) => (q === p ? x : q)) });
      if (d) {
        neu = ruhend;
        if (!a) konflikte.push({ personId: p.id, datum: d, art: "s34a" });
      } else neu = a && p.imSchichtdienst === false && !zulaessig(stand(ruhend), stand(an)) ? ruhend : an;
    } else if (merker && p.imSchichtdienst === false && a.imSchichtdienst !== false) {
      neu = { ...ohne, imSchichtdienst: true };                              // Kopie von vor dem Wiederaufleben
    }
    if (neu.s34aRuht === merker && neu.imSchichtdienst === p.imSchichtdienst && neu.schichtdienstAb === geschickt) return p;
    geaendert = true;
    return neu;
  });
  return { mandant: geaendert ? { ...mandant, personen } : mandant, konflikte };
}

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
  const ohneAbwesenheit = { ...probe, abwesenheiten: [] };
  const personen = [];
  for (const p of probe.personen || []) {
    if (!p || !imDienstZeitraum(p, heute, "9999-12-31")) continue;
    const z = { personId: p.id, name: `${p.nachname || ""}, ${p.vorname || ""}`, anzahl: 0, abwesend: 0, erster: null, letzter: null,
      einheiten: new Set(), dienstarten: new Set(), fehlt: new Set() };
    for (const d of [...horizont, ...(spaeter.get(String(p.id)) || []).sort()]) {
      /* Auch Tage mit Abwesenheit: Der geplante Dienst steht dahinter und lebt mit ihr wieder auf. */
      const id = dienstAm(ohneAbwesenheit, p, d);
      const da = id && dienstarten.get(String(id));
      const f = da && s34aFehlt(probe, p, da, (qid) => qualGueltig(probe, p, qid, d));
      if (!f) continue;
      z.anzahl++;
      if (!dienstAm(probe, p, d)) z.abwesend++;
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
