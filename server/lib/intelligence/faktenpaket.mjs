/* ==========================================================================
   INTELLIGENCE — FAKTENPAKET BILDEN (WP-I11)

   Ablauf (jede Stufe verweigert im Zweifel):

   1. Sitzung: Rolle, Person, Raum (`sitzung.bestand`) und Betrieb stammen
      aus der Sitzung, nie aus der Anfrage. Die Eingabe darf weder Raum
      noch Betrieb noch Rolle tragen (Schema).
   2. Funktion und Rolle gegen die Positivliste (positivliste.mjs): ohne
      Eintrag oder ohne Nennung der Rolle kein Paket (Default verweigern).
   3. Bestand nur über ladeBestand(raum der Sitzung). Der Betrieb wird über
      den Index der Sitzung gewählt, ohne Rückfall auf einen anderen.
   4. ROLLENSICHT: bestandFuerRolle (rechte.mjs → sicht.mjs). Ab hier wird
      nur noch die Sicht gelesen, nie der Rohbestand.
   5. Fakten = Sicht ∩ Positivliste der Funktion. Felder mit Herkunft
      „sicht" liest dieses Modul selbst; „berechnete" Felder kommen aus
      einer Faktenquelle (Rechenkern, WP-I12), bekommen nur eine
      eingefrorene Kopie der Sicht und werden einzeln geprüft (Feld erlaubt,
      Art des Werts, Person/Einheit in der Sicht, Schutzbefunde neutral).
      Freitextfelder (Notizen, Gründe, Anmerkungen, Texte) liest der
      Bildner nirgends.
   6. Alias statt Kennung (alias.mjs) — für Personen, Einheiten und
      Dienstarten (opak, Review F5). Bei externem Modell (Vorgabe) hängt
      kein Schutzbefund an einer Person. Ein Bezug ist nur Verweis auf
      etwas in der Sicht (Dienstart, Person, Einheit), nie Freitext (F1).
      Die Alias-Karte bleibt im Server.
   7. Schema (schemas.mjs) und Leck-Prüfung (leckpruefung.mjs) mit der
      Sperrliste aus dem ROHEN Betrieb. Verdacht → Paket verworfen,
      Audit-Ereignis ohne Inhalt, Fehler KI_LECK. Fail closed.

   Kein Netz, kein Anbieter, keine Umgebungsvariable, kein Schreiben.
   ========================================================================== */

import { bestandFuerRolle } from "../rechte.mjs";
import { zugehoerigkeitsAbschnitte } from "../sicht.mjs";
import { planDienst } from "../fachpruefung.mjs";
import { BEFUND_KATALOG } from "../bestaetigungen.mjs";
import { FELDER, deepFreeze } from "./felder.mjs";
import { funktionEintrag, rolleDarf, feldErlaubt, POSITIVLISTE_VERSION, FREISCHALTUNG_GESPERRT, FREMDTEXT_NUR_MASKIERT } from "./positivliste.mjs";
import { SCHEMA_VERSION, pruefeEingabe, pruefeFaktenpaket, pruefeFaktenpaketKlarnamen, wertPasstZurArt, istDatum, KENNUNG_MUSTER_TEXT,
  ZEIT_MUSTER_TEXT } from "./schemas.mjs";
import { AliasKarte, betriebIndexAusSitzung } from "./alias.mjs";
import { sperrlisteBilden, leckPruefen, istKrankheitsDienstartKuerzel } from "./leckpruefung.mjs";
import { fremdtextBloecke } from "./kapsel.mjs";
import { f7aPaketPruefen } from "./funktionen/altplan-maskierung.mjs";
import { KiFehler } from "./fehler.mjs";

export const ZEITRAUM_MAX_TAGE = 62;
export const FAKTEN_MAX = 500;
const EINHEIT_PERSONEN_FILTER_MAX = 50;
const F3_KOMPAKT_AB_PERSONEN = 40;
const F3_KANDIDATEN_FELDER = new Set(["kandidat.zulaessig", "kandidat.spielraum", "kandidat.hinderung"]);
const F15_KOMPAKT_AB_PERSONEN = 40;
const KENNUNG = new RegExp(KENNUNG_MUSTER_TEXT, "u");
const ZEIT = new RegExp(ZEIT_MUSTER_TEXT);
const KONTEXT = /^[A-Za-z0-9_.:-]{1,128}$/;
const VERSION = /^[A-Za-z0-9_.:+-]{1,40}$/;
const ROH_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const liste = (w) => (Array.isArray(w) ? w : []);
const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const tagePlus = (s, n) => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const minuten = (z) => { const [h, m] = z.split(":").map(Number); return h * 60 + m; };
const groesser = (a, b) => (a > b ? a : b);
const kleiner = (a, b) => (a < b ? a : b);

/* ------------------------------------------------------------------------
   SCHUTZBEFUNDE NEUTRAL
   Ein Befund aus einer individuellen Schutz- oder Einsatzregel verrät mit
   Person und Tag das Merkmal (Schwangerschaft, Minderjährigkeit,
   Schwerbehinderung, Wiedereingliederung). Im Paket heißt er „schutz",
   ohne Fundstelle — wie in der Sicht des Betriebsrats (sicht.mjs).
   ------------------------------------------------------------------------ */
export const BEFUND_NEUTRAL = "schutz";
const SCHUTZ_TEXT = /schutz|muschg|mutter|jarbsch|jugend|minderj|sgb.?ix|schwerbeh|behind|einschr|wiedereing|keineNacht|keinAllein|maxDienste|bem\b|gesund|krank|schwanger|still/i;
export function befundNeutral(id) {
  const s = String(id);
  if (hat(BEFUND_KATALOG, s)) return BEFUND_KATALOG[s].schutz ? BEFUND_NEUTRAL : s;
  return SCHUTZ_TEXT.test(s) ? BEFUND_NEUTRAL : s;
}

/* ------------------------------------------------------------------------
   SITZUNG UND BETRIEB
   ------------------------------------------------------------------------ */
function sitzungPruefen(s) {
  if (!istObj(s) || typeof s.rolle !== "string" || !s.rolle
    || typeof s.bestand !== "string" || !s.bestand || s.bestand.length > 200
    || s.person === undefined || s.person === null || s.person === "")
    throw new KiFehler("KI_NICHT_ANGEMELDET", "Keine gültige Sitzung.");
}

/* Der Index des Betriebs kommt aus der Sitzung — ohne Rückfall auf einen
   anderen (betriebIndexAusSitzung in alias.mjs; dieselbe Regel gilt für die
   Rückübersetzung). */

/* ------------------------------------------------------------------------
   FAKTEN AUS DER SICHT
   Rohfakt (intern, nie nach außen): { feld, person?, einheit?, ref?, wert, datum?, bis?, regel? }
   person/einheit sind Kennungen der Sicht; sie werden zu Alias.
   ------------------------------------------------------------------------ */
function imZeitraum(p, zr) {
  if (!zr) return true;
  if (typeof p.eintritt === "string" && istDatum(p.eintritt) && p.eintritt > zr.bis) return false;
  if (typeof p.austritt === "string" && istDatum(p.austritt) && p.austritt < zr.von) return false;
  return true;
}

function personEinheitenImZeitraum(p, einheiten, zr, datum) {
  const aus = new Set();
  if (!zr && !datum) return aus;
  const von = datum || zr.von;
  const bis = datum || zr.bis;
  const abschnitte = zugehoerigkeitsAbschnitte(p)
    || (p.bereich !== undefined && p.bereich !== null ? [{ von, bis, einheitId: String(p.bereich) }] : []);
  for (const a of abschnitte) {
    if (!einheiten.has(a.einheitId) || a.bis < von || a.von > bis) continue;
    aus.add(a.einheitId);
  }
  return aus;
}

function einheitPersonenImZeitraum(personen, einheitId, zr, datum) {
  const aus = new Set();
  if (!zr && !datum) return aus;
  const von = datum || zr.von;
  const bis = datum || zr.bis;
  for (const [id, p] of personen) {
    const abschnitte = zugehoerigkeitsAbschnitte(p)
      || (p.bereich !== undefined && p.bereich !== null ? [{ von, bis, einheitId: String(p.bereich) }] : []);
    if (abschnitte.some((a) => a.einheitId === einheitId && a.bis >= von && a.von <= bis)) aus.add(id);
  }
  return aus;
}

function bezugPruefen(bezug, eintrag, umfang) {
  if (!istObj(bezug) || Object.keys(bezug).some((k) => !BEZUG_SCHLUESSEL.includes(k)))
    throw new KiFehler("KI_EINGABE", "Bezug ungültig.");
  /* Eine Funktion ohne Betriebsdaten (F5, F9) hat keinen Bezug — sonst
     wäre er ein Kanal am Fremdtext vorbei (Review F1). */
  if (!eintrag.felder.length) throw new KiFehler("KI_EINGABE", "Bezug ist für diese Funktion nicht zugelassen.");
  const aus = {};
  if (bezug.personId !== undefined) {
    if (typeof bezug.personId !== "string" && typeof bezug.personId !== "number")
      throw new KiFehler("KI_EINGABE", "Bezug ungültig.");
    const pid = String(bezug.personId);
    if (!eintrag.personenbezug || !ROH_ID.test(pid) || !umfang.personen.has(pid))
      throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
    aus.personId = pid;
  }
  if (bezug.einheitId !== undefined) {
    if (typeof bezug.einheitId !== "string" && typeof bezug.einheitId !== "number")
      throw new KiFehler("KI_EINGABE", "Bezug ungültig.");
    const eid = String(bezug.einheitId);
    if (!ROH_ID.test(eid) || !umfang.einheiten.has(eid))
      throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
    aus.einheitId = eid;
  }
  if (bezug.datum !== undefined) {
    if (!istDatum(bezug.datum)) throw new KiFehler("KI_EINGABE", "Bezug ungültig.");
    aus.datum = bezug.datum;
  }
  if (bezug.schichtId !== undefined) {
    if (typeof bezug.schichtId !== "string" || !KENNUNG.test(bezug.schichtId))
      throw new KiFehler("KI_EINGABE", "Bezug ungültig.");
    /* Nur eine Dienstart der Sicht, und nur als Alias (Review F1) — sonst
       wäre die Kennung ein Freitext-Kanal an der Positivliste vorbei. */
    if (!umfang.dienste.has(bezug.schichtId)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
    aus.schichtId = bezug.schichtId;
  }
  return aus;
}

function abweichungsDiensteSammeln(sicht, personen, zr, tagFilter, alleDienste, ziel) {
  if (!zr || !istObj(sicht.abweichungen) || !personen.size) return;
  for (const [k, v] of Object.entries(sicht.abweichungen)) {
    const [pid, tag] = String(k).split("|");
    if (!personen.has(pid) || !istDatum(tag) || tag < zr.von || tag > zr.bis) continue;
    if (tagFilter !== null && tag !== tagFilter) continue;
    if (v === "-" || v === "" || v === null) continue;
    const sid = String(v);
    if (alleDienste.has(sid)) ziel.add(sid);
  }
}

/**
 * Liest die Felder der Herkunft „sicht", die die Funktion erlaubt, aus der
 * Rollensicht. Exportiert für Tests und für WP-I12 (gleiche Grundlage);
 * das Gateway ruft nur faktenpaketBilden.
 * @param {any} eintrag Eintrag der Positivliste
 * @param {any} sicht der Betrieb in der Sicht der Rolle
 * @param {{ von: string, bis: string } | null} zr
 * @param {{ funktion?: string, bezug?: { datum?: string, personId?: string, schichtId?: string, einheitId?: string },
 *   personenFilter?: Set<string>, diensteFilter?: Set<string> } | null} [opt]
 */
export function faktenAusSicht(eintrag, sicht, zr, opt = undefined) {
  const will = (f) => feldErlaubt(eintrag, f) && FELDER[f].herkunft === "sicht";
  const aus = [];
  const nichtDarstellbar = { n: 0 };
  const kennung = (w) => (typeof w === "string" || typeof w === "number") && KENNUNG.test(String(w));
  if (opt !== undefined && opt !== null && !istObj(opt)) throw new KiFehler("KI_EINGABE", "Bezug ungültig.");
  if (!istObj(sicht)) {
    if (opt && opt.bezug !== undefined) {
      bezugPruefen(opt.bezug, eintrag, { personen: new Set(), einheiten: new Set(), dienste: new Set() });
    }
    return { fakten: aus, nichtDarstellbar: 0 };
  }
  const nurStatus = new Set(liste(sicht.qualifikationen).filter((q) => istObj(q) && q.nurStatus).map((q) => String(q.id)));
  const alleEinheiten = new Set(liste(sicht.einheiten).filter((e) => istObj(e) && e.id !== undefined && ROH_ID.test(String(e.id))).map((e) => String(e.id)));
  const alleDienste = new Set(liste(sicht.dienstarten).filter((d) => istObj(d) && d.id !== undefined && d.id !== null && kennung(d.id)).map((d) => String(d.id)));

  /* Personen — nur, wer im Zeitraum beschäftigt ist. */
  const allePersonen = new Map();
  for (const p of liste(sicht.personen)) {
    if (!istObj(p) || p.id === undefined || p.id === null || !ROH_ID.test(String(p.id))) continue;
    if (!imZeitraum(p, zr)) continue;
    allePersonen.set(String(p.id), p);
  }

  /* Kompakter F3-/F15-Modus (nie alle 2.000 MA, nur Personen/Dienste aus berechneten Fakten). */
  if (opt && opt.personenFilter instanceof Set) {
    const dienste = opt.diensteFilter instanceof Set ? opt.diensteFilter : new Set();
    for (const d of liste(sicht.dienstarten)) {
      if (!istObj(d) || d.id === undefined) continue;
      if (!kennung(d.id)) { nichtDarstellbar.n++; continue; }
      const ref = String(d.id);
      if (!dienste.has(ref)) continue;
      const s = typeof d.start === "string" && ZEIT.test(d.start) ? d.start : null;
      const e = typeof d.ende === "string" && ZEIT.test(d.ende) ? d.ende : null;
      if (will("dienstart.beginn") && s) aus.push({ feld: "dienstart.beginn", ref, wert: s });
      if (will("dienstart.ende") && e) aus.push({ feld: "dienstart.ende", ref, wert: e });
      if (will("dienstart.dauer") && s && e) {
        let dauer = minuten(e) - minuten(s);
        if (dauer <= 0) dauer += 1440;
        aus.push({ feld: "dienstart.dauer", ref, wert: dauer });
      }
    }
    if (will("person.vorhanden")) {
      for (const pid of opt.personenFilter) {
        if (allePersonen.has(pid)) aus.push({ feld: "person.vorhanden", person: pid, wert: true });
      }
    }
    return { fakten: aus, nichtDarstellbar: nichtDarstellbar.n };
  }

  let personen = allePersonen;
  let einheitFilter = null;
  let dienstFilter = null;
  let tagFilter = null;
  let dienstWertFilter = null;
  let ohneZyklusUndKatalog = false;

  if (opt && opt.bezug !== undefined) {
    const b = bezugPruefen(opt.bezug, eintrag, { personen: new Set(allePersonen.keys()), einheiten: alleEinheiten, dienste: alleDienste });
    const fn = opt.funktion;
    tagFilter = b.datum ?? null;
    dienstWertFilter = b.schichtId ?? null;
    if (b.personId !== undefined) {
      const p = allePersonen.get(b.personId);
      personen = new Map([[b.personId, p]]);
      einheitFilter = personEinheitenImZeitraum(p, alleEinheiten, zr, tagFilter);
      if (b.einheitId !== undefined) einheitFilter.add(b.einheitId);
      dienstFilter = new Set();
      if (b.schichtId !== undefined) dienstFilter.add(b.schichtId);
      abweichungsDiensteSammeln(sicht, personen, zr, tagFilter, alleDienste, dienstFilter);
      if (tagFilter !== null && (!zr || (tagFilter >= zr.von && tagFilter <= zr.bis))) {
        try {
          const sichtKopie = { ...sicht, personen: liste(sicht.personen), dienstarten: liste(sicht.dienstarten),
            abwesenheiten: liste(sicht.abwesenheiten), abweichungen: istObj(sicht.abweichungen) ? sicht.abweichungen : {} };
          const planId = planDienst(sichtKopie, p, tagFilter);
          if (planId !== null && planId !== undefined && alleDienste.has(String(planId)))
            dienstFilter.add(String(planId));
        } catch { /* Sicht unvollständig — nur Abweichungen/bezug.schichtId */ }
      }
      ohneZyklusUndKatalog = true;
    } else if (b.einheitId !== undefined) {
      einheitFilter = new Set([b.einheitId]);
      const ep = einheitPersonenImZeitraum(allePersonen, b.einheitId, zr, tagFilter);
      if (fn === "F2" && ep.size > EINHEIT_PERSONEN_FILTER_MAX) {
        personen = new Map();
      } else {
        personen = new Map([...ep].map((id) => [id, allePersonen.get(id)]));
      }
      dienstFilter = new Set();
      if (b.schichtId !== undefined) {
        dienstFilter.add(b.schichtId);
      } else {
        abweichungsDiensteSammeln(sicht, personen, zr, tagFilter, alleDienste, dienstFilter);
        const einheitDienste = liste(sicht.dienstarten)
          .filter((d) => istObj(d) && d.id !== undefined && String(d.einheitId) === b.einheitId && alleDienste.has(String(d.id)))
          .map((d) => String(d.id));
        if (einheitDienste.length <= EINHEIT_PERSONEN_FILTER_MAX) {
          for (const sid of einheitDienste) dienstFilter.add(sid);
        }
      }
      ohneZyklusUndKatalog = true;
    } else if (fn === "F2") {
      /* Betriebsweiter Befund (F2 ohne personId/einheitId): Aggregat ohne Personenliste. */
      personen = new Map();
      einheitFilter = new Set();
      dienstFilter = b.schichtId !== undefined ? new Set([b.schichtId]) : new Set();
      ohneZyklusUndKatalog = true;
    } else if (b.schichtId !== undefined) {
      dienstFilter = new Set([b.schichtId]);
    }
  }

  /* Dienstarten */
  for (const d of liste(sicht.dienstarten)) {
    if (!istObj(d) || d.id === undefined) continue;
    if (!kennung(d.id)) { nichtDarstellbar.n++; continue; }
    const ref = String(d.id);
    if (dienstFilter !== null && !dienstFilter.has(ref)) continue;
    const s = typeof d.start === "string" && ZEIT.test(d.start) ? d.start : null;
    const e = typeof d.ende === "string" && ZEIT.test(d.ende) ? d.ende : null;
    if (will("dienstart.beginn") && s) aus.push({ feld: "dienstart.beginn", ref, wert: s });
    if (will("dienstart.ende") && e) aus.push({ feld: "dienstart.ende", ref, wert: e });
    if (will("dienstart.dauer") && s && e) {
      let dauer = minuten(e) - minuten(s);
      if (dauer <= 0) dauer += 1440;
      aus.push({ feld: "dienstart.dauer", ref, wert: dauer });
    }
  }
  /* Schichtfolge */
  if (!ohneZyklusUndKatalog && will("zyklus.tag") && istObj(sicht.zyklus)) {
    liste(sicht.zyklus.tage).slice(0, 366).forEach((t, i) => {
      if (t === null || t === undefined || t === "-" || t === "") return;
      if (!kennung(t)) { nichtDarstellbar.n++; return; }
      aus.push({ feld: "zyklus.tag", ref: String(i), wert: String(t) });
    });
  }
  /* Qualifikationskatalog — ohne reine Statusnachweise (Impfschutz u. a.). */
  if (!ohneZyklusUndKatalog && will("qualifikation.vorhanden")) {
    for (const q of liste(sicht.qualifikationen)) {
      if (!istObj(q) || q.id === undefined || q.nurStatus) continue;
      if (!kennung(q.id)) { nichtDarstellbar.n++; continue; }
      aus.push({ feld: "qualifikation.vorhanden", ref: String(q.id), wert: true });
    }
  }
  /* Einheiten */
  for (const e of liste(sicht.einheiten)) {
    if (!istObj(e) || e.id === undefined || !ROH_ID.test(String(e.id))) continue;
    if (einheitFilter !== null && !einheitFilter.has(String(e.id))) continue;
    if (will("einheit.vorhanden")) aus.push({ feld: "einheit.vorhanden", einheit: String(e.id), wert: true });
    if (will("einheit.pool")) aus.push({ feld: "einheit.pool", einheit: String(e.id), wert: e.pool === true });
  }

  for (const [id, p] of personen) {
    if (will("person.vorhanden")) aus.push({ feld: "person.vorhanden", person: id, wert: true });
    if (will("person.einheit") && zr) {
      const fVon = tagFilter !== null ? tagFilter : zr.von;
      const fBis = tagFilter !== null ? tagFilter : zr.bis;
      if (fVon <= zr.bis && fBis >= zr.von) {
        const abschnitte = zugehoerigkeitsAbschnitte(p)
          || (p.bereich !== undefined && p.bereich !== null ? [{ von: zr.von, bis: zr.bis, einheitId: String(p.bereich) }] : []);
        for (const a of abschnitte) {
          if (!alleEinheiten.has(a.einheitId) || a.bis < fVon || a.von > fBis) continue;
          if (einheitFilter !== null && !einheitFilter.has(a.einheitId)) continue;
          aus.push({ feld: "person.einheit", person: id, einheit: a.einheitId, wert: true,
            datum: groesser(a.von, groesser(fVon, zr.von)), bis: kleiner(a.bis, kleiner(fBis, zr.bis)) });
        }
      }
    }
    if (will("person.wochenstunden") && typeof p.wochenstunden === "number" && Number.isFinite(p.wochenstunden))
      aus.push({ feld: "person.wochenstunden", person: id, wert: p.wochenstunden });
    if (will("person.teilzeit") && hat(p, "teilzeit")) aus.push({ feld: "person.teilzeit", person: id, wert: !!p.teilzeit });
    if (will("person.springer") && hat(p, "springer")) aus.push({ feld: "person.springer", person: id, wert: p.springer === true });
    if (will("person.schichtdienst") && hat(p, "imSchichtdienst"))
      aus.push({ feld: "person.schichtdienst", person: id, wert: p.imSchichtdienst !== false });
    if (will("person.qualifikation")) {
      for (const q of liste(p.qualifikationen)) {
        if (nurStatus.has(String(q))) continue;
        if (!kennung(q)) { nichtDarstellbar.n++; continue; }
        aus.push({ feld: "person.qualifikation", person: id, wert: String(q) });
      }
    }
  }

  /* Plan: Abweichungen „Person|Tag" → Dienst oder frei. */
  if (zr && (will("schicht.dienst") || will("schicht.frei")) && istObj(sicht.abweichungen)) {
    for (const [k, v] of Object.entries(sicht.abweichungen)) {
      const [pid, tag] = String(k).split("|");
      if (!personen.has(pid) || !istDatum(tag) || tag < zr.von || tag > zr.bis) continue;
      if (tagFilter !== null && tag !== tagFilter) continue;
      if (v === "-" || v === "" || v === null) {
        if (dienstWertFilter === null && will("schicht.frei")) aus.push({ feld: "schicht.frei", person: pid, datum: tag, wert: true });
      } else if (kennung(v)) {
        if (dienstWertFilter !== null && String(v) !== dienstWertFilter) continue;
        if (will("schicht.dienst")) aus.push({ feld: "schicht.dienst", person: pid, datum: tag, wert: String(v) });
      } else nichtDarstellbar.n++;
    }
  }
  /* Abwesenheiten: nur „abwesend", nie Art, Grund, Anmerkung, Nachweis. */
  if (zr && will("abwesenheit.zeitraum")) {
    const fVon = tagFilter !== null ? tagFilter : zr.von;
    const fBis = tagFilter !== null ? tagFilter : zr.bis;
    if (fVon <= zr.bis && fBis >= zr.von) {
      for (const a of liste(sicht.abwesenheiten)) {
        if (!istObj(a) || !personen.has(String(a.personId)) || !istDatum(a.von) || !istDatum(a.bis) || a.bis < a.von) continue;
        if (a.bis < fVon || a.von > fBis) continue;
        aus.push({ feld: "abwesenheit.zeitraum", person: String(a.personId), wert: "abwesend",
          datum: groesser(a.von, groesser(fVon, zr.von)), bis: kleiner(a.bis, kleiner(fBis, zr.bis)) });
      }
    }
  }
  return { fakten: aus, nichtDarstellbar: nichtDarstellbar.n };
}

/* ------------------------------------------------------------------------
   BERECHNETE FAKTEN (Faktenquelle, WP-I12) — einzeln geprüft
   ------------------------------------------------------------------------ */
const BERECHNET_SCHLUESSEL = new Set(["feld", "person", "einheit", "ref", "wert", "datum", "bis", "regel"]);
/* Felder, deren `ref` eine Dienstart ist, und Felder, deren Wert eine
   Dienstart ist (Review F5: Dienst-Kennungen gehen nur als Alias hinein). */
const REF_IST_DIENST = new Set(["dienstart.beginn", "dienstart.ende", "dienstart.dauer", "besetzung.ist", "besetzung.soll",
  "aenderung.art", "kandidat.zulaessig", "kandidat.spielraum", "kandidat.hinderung", "ruhezeit.ist"]);
const WERT_IST_DIENST = new Set(["schicht.dienst", "zyklus.tag"]);
const STUFEN = ["hinweis", "achtung", "recht"];
const AENDERUNGEN = ["neu", "geaendert", "entfernt"];
/* Maßeinheiten auf unpersönlichen `kennzahl.wert`-Fakten ("%" wird auf den Schema-Code "prozent" abgebildet). */
const MASSEINHEIT_KENNZAHL = Object.freeze({
  min: "min", h: "h", tage: "tage", personen: "personen", prozent: "prozent", "%": "prozent", anzahl: "anzahl",
});

/** Ein berechneter Fakt — geprüft und neutralisiert, oder null (verworfen). */
function berechnetPruefen(x, eintrag, umfang, zr) {
  if (!istObj(x) || Object.getPrototypeOf(x) !== Object.prototype) return null;
  if (Object.keys(x).some((k) => !BERECHNET_SCHLUESSEL.has(k))) return null;
  const feld = x.feld;
  if (typeof feld !== "string" || !hat(FELDER, feld) || FELDER[feld].herkunft !== "berechnet") return null;
  if (!feldErlaubt(eintrag, feld)) return null;
  const def = FELDER[feld];
  const f = { feld };
  /* Person: nur, wenn das Feld sie trägt, die Funktion Personen erlaubt und
     die Person in der Sicht der Rolle steht. */
  const mitPerson = x.person !== undefined && x.person !== null;
  if (def.subjekt === "person" && !mitPerson) return null;
  if (mitPerson) {
    if (!(def.subjekt === "person" || def.personOptional) || !eintrag.personenbezug) return null;
    if (!umfang.personen.has(String(x.person))) return null;
    f.person = String(x.person);
  }
  const mitEinheit = x.einheit !== undefined && x.einheit !== null;
  if (feld === "kennzahl.wert") {
    if (mitEinheit) {
      if (typeof x.einheit !== "string" || !Object.hasOwn(MASSEINHEIT_KENNZAHL, x.einheit)) return null;
      f.masseinheit = MASSEINHEIT_KENNZAHL[x.einheit];
    }
  } else {
    if (def.subjekt === "einheit" && !mitEinheit) return null;
    if (mitEinheit) {
      if (!umfang.einheiten.has(String(x.einheit))) return null;
      f.einheit = String(x.einheit);
    }
  }
  let wert = x.wert;
  if (feld === "befund.regel" && (typeof wert === "string")) wert = befundNeutral(wert);
  if (feld === "kandidat.hinderung" && (typeof wert === "string")) wert = befundNeutral(wert);
  if (!wertPasstZurArt(def.art, wert)) return null;
  if (feld === "befund.stufe" && !STUFEN.includes(wert)) return null;
  if (feld === "aenderung.art" && !AENDERUNGEN.includes(wert)) return null;
  f.wert = wert;
  if (x.ref !== undefined) {
    if (!((typeof x.ref === "string" || typeof x.ref === "number") && KENNUNG.test(String(x.ref)))) return null;
    /* Ein Dienst-Bezug muss eine Dienstart der Sicht sein — sonst wäre er
       eine Kennung ohne Alias (Review F5). */
    if (REF_IST_DIENST.has(feld)) {
      if (!umfang.dienste.has(String(x.ref))) return null;
      f.ref = String(x.ref);
    } else f.ref = befundNeutral(x.ref);
  }
  if (x.datum !== undefined) {
    if (!istDatum(x.datum) || (zr && (x.datum < zr.von || x.datum > zr.bis))) return null;
    f.datum = x.datum;
  }
  if (x.bis !== undefined) {
    if (!istDatum(x.bis) || f.datum === undefined || x.bis < f.datum) return null;
    f.bis = zr ? kleiner(x.bis, zr.bis) : x.bis;
  }
  if (x.regel !== undefined) {
    const r = x.regel;
    if (!istObj(r) || Object.keys(r).some((k) => !["regelId", "pruefstatus", "fundstelle"].includes(k))) return null;
    if (typeof r.regelId !== "string" || !KENNUNG.test(r.regelId) || !["geprueft", "provisional", "hinweis"].includes(r.pruefstatus)) return null;
    const id = befundNeutral(r.regelId);
    f.regel = { regelId: id, pruefstatus: r.pruefstatus };
    if (id !== BEFUND_NEUTRAL && typeof r.fundstelle === "string" && !SCHUTZ_TEXT.test(r.fundstelle)) f.regel.fundstelle = r.fundstelle;
  }
  return f;
}

/* ------------------------------------------------------------------------
   BILDEN
   ------------------------------------------------------------------------ */
function zeitraumPruefen(eintrag, eingabe) {
  if (!eintrag.felder.length) return null;
  const zr = eingabe.zeitraum;
  if (!istObj(zr) || !istDatum(zr.von) || !istDatum(zr.bis) || zr.bis < zr.von)
    throw new KiFehler("KI_EINGABE", "Zeitraum fehlt oder ist ungültig.");
  if (tageZwischen(zr.von, zr.bis) + 1 > ZEITRAUM_MAX_TAGE) throw new KiFehler("KI_EINGABE", "Zeitraum zu lang.");
  return { von: zr.von, bis: zr.bis };
}

function versionenPruefen(v) {
  if (!istObj(v) || Object.keys(v).some((k) => !["engine", "regelstand", "tarifstand"].includes(k))
    || !["engine", "regelstand", "tarifstand"].every((k) => typeof v[k] === "string" && VERSION.test(v[k])))
    throw new KiFehler("KI_EINGABE", "Versionen fehlen oder sind ungültig.");
  return { schema: SCHEMA_VERSION, positivliste: POSITIVLISTE_VERSION, engine: v.engine, regelstand: v.regelstand,
    tarifstand: v.tarifstand };
}

const BEZUG_SCHLUESSEL = ["datum", "personId", "schichtId", "einheitId"];
const textNorm = (w) => (typeof w === "string" ? w.normalize("NFC").replace(/\s+/g, " ").trim() : "");
const personAnzeigename = (p) => {
  if (!istObj(p)) return null;
  const anz = textNorm(p.anzeigename);
  if (anz) return anz;
  const kombi = textNorm([textNorm(p.vorname), textNorm(p.nachname)].filter(Boolean).join(" "));
  if (kombi) return kombi;
  const name = textNorm(p.name);
  return name || null;
};
const einheitAnzeigename = (e) => {
  if (!istObj(e)) return null;
  const name = textNorm(e.name);
  return name || null;
};
function bauePersonenIndex({ raum, betriebId, betriebIndex, personen, einheiten, faktZuordnungen }) {
  const index = {};
  Object.defineProperties(index, {
    raum: { value: raum, enumerable: true },
    betriebId: { value: betriebId, enumerable: true },
    betriebIndex: { value: betriebIndex, enumerable: true },
    personen: { value: deepFreeze(personen), enumerable: true },
    einheiten: { value: deepFreeze(einheiten), enumerable: true },
    faktZuordnungen: { value: deepFreeze(faktZuordnungen), enumerable: true },
    toJSON: {
      value() {
        throw new KiFehler("KI_INTERN", "Personenindex darf nicht serialisiert werden.");
      },
      enumerable: false,
    },
    toString: { value: () => "[PersonenIndex]", enumerable: false },
    [Symbol.for("nodejs.util.inspect.custom")]: { value: () => "[PersonenIndex]", enumerable: false },
  });
  return Object.freeze(index);
}

/**
 * Bildet das Faktenpaket einer Funktion für die Sitzung.
 *
 * @param {{
 *   sitzung: { rolle: string, person: any, bestand: string, betrieb?: number|string },
 *   ladeBestand: (raum: string) => any | Promise<any>,
 *   funktion: string,
 *   eingabe?: { zeitraum?: { von: string, bis: string }, fremdtext?: string[] },
 *   bezug?: { datum?: string, personId?: string, schichtId?: string, einheitId?: string },
 *   kontext: string,
 *   aliasSchluessel?: Uint8Array,
 *   versionen: { engine: string, regelstand: string, tarifstand: string },
 *   faktenquelle?: (a: { funktion: string, sicht: any, zeitraum: any, eingabe: any }) => any[] | Promise<any[]>,
 *   audit?: (ereignis: Readonly<Record<string, any>>) => void,
 *   modellOrt?: "extern" | "lokal",
 *   modus?: "alias" | "klarnamen",
 * }} o
 *   modellOrt: wohin das Paket geht. Vorgabe „extern“ (fail closed): ein
 *   Schutzbefund wird dann nicht an eine Person gekoppelt (Review F5).
 *   modus: „alias“ (Vorgabe, bestehende HMAC-Aliase) oder „klarnamen“ (KN-1:
 *   Anzeigename als `label`, interne `id` bleibt ausschließlich serverseitig in `personenIndex`).
 * @returns {Promise<{ paket: any, aliasKarte: AliasKarte | null, modus?: "klarnamen", personenIndex?: any }>}
 */
export async function faktenpaketBilden(o) {
  const { sitzung, ladeBestand, funktion, eingabe = {}, bezug, kontext, aliasSchluessel, versionen, faktenquelle, audit,
    modellOrt, modus = "alias" } = o || /** @type {any} */ ({});
  const melden = (e) => { try { if (typeof audit === "function") audit(Object.freeze({ ...e })); } catch { /* Audit stört nie */ } };
  if (modus !== "alias" && modus !== "klarnamen") throw new KiFehler("KI_EINGABE", "Namensmodus ungültig.");
  const klarnamenModus = modus === "klarnamen";
  const verwerfen = (kategorien) => {
    melden({ art: "ki.faktenpaket.verworfen", funktion, rolle: sitzung?.rolle, kategorien: [...new Set(kategorien)].sort(),
      anzahl: kategorien.length });
    throw new KiFehler("KI_LECK", "Das Faktenpaket wurde verworfen (Datenschutzprüfung).");
  };

  sitzungPruefen(sitzung);
  const eintrag = funktionEintrag(funktion);
  if (!eintrag) throw new KiFehler("KI_FUNKTION", "Diese Funktion gibt es nicht.");
  if (!rolleDarf(eintrag, sitzung.rolle)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");

  const ev = pruefeEingabe(eingabe);
  if (!ev.ok) throw new KiFehler("KI_EINGABE", "Eingabe ungültig.");
  if (liste(eingabe.fremdtext).length && !eintrag.fremdtext)
    throw new KiFehler("KI_EINGABE", "Freitext ist für diese Funktion nicht zugelassen.");
  /* Nicht freischaltbare Funktionen (derzeit keine): Fremdtext verweigert. */
  if (liste(eingabe.fremdtext).length && hat(FREISCHALTUNG_GESPERRT, funktion))
    throw new KiFehler("KI_FUNKTION", "Diese Funktion ist mit Fremdtext noch nicht freischaltbar.");
  /* F7A: Spaltenköpfe und Beispiele einer fremden Tabelle gehen NUR als serverseitig maskiertes Paket
     (altplanTabelleMaskieren, Review F7) — rohe Zellen oder freie Überschriften nie. */
  if (liste(eingabe.fremdtext).length && hat(FREMDTEXT_NUR_MASKIERT, funktion)
    && !(funktion === "F7A" && liste(eingabe.fremdtext).every(f7aPaketPruefen)))
    throw new KiFehler("KI_FUNKTION", "Fremdtext dieser Funktion muss serverseitig maskiert sein.");
  if (modellOrt !== undefined && modellOrt !== "extern" && modellOrt !== "lokal")
    throw new KiFehler("KI_EINGABE", "Modellort ungültig.");
  const extern = modellOrt !== "lokal";
  const zr = zeitraumPruefen(eintrag, eingabe);
  const vers = versionenPruefen(versionen);
  if (typeof kontext !== "string" || !KONTEXT.test(kontext)) throw new KiFehler("KI_EINGABE", "Kontext fehlt oder ist ungültig.");
  if (bezug !== undefined && (!istObj(bezug) || Object.keys(bezug).some((k) => !BEZUG_SCHLUESSEL.includes(k))))
    throw new KiFehler("KI_EINGABE", "Bezug ungültig.");
  /* Eine Funktion ohne Betriebsdaten (F5, F9) hat keinen Bezug — sonst
     wäre er ein Kanal am Fremdtext vorbei (Review F1). */
  if (bezug !== undefined && !eintrag.felder.length) throw new KiFehler("KI_EINGABE", "Bezug ist für diese Funktion nicht zugelassen.");
  if (typeof ladeBestand !== "function") throw new KiFehler("KI_INTERN", "Kein Bestandszugriff.");

  /* Raum und Betrieb aus der Sitzung. */
  const raum = sitzung.bestand;
  const bestand = await ladeBestand(raum);
  const idx = betriebIndexAusSitzung(sitzung, bestand);
  if (idx === null) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  const roh = bestand.mandanten[idx];
  if (!istObj(roh) || roh.id === undefined || roh.id === null) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  if (hat(roh, "raum") && roh.raum !== undefined && roh.raum !== null && roh.raum !== raum)
    throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");

  /* Die Sicht der Rolle — ab hier kein Rohbestand mehr. */
  const sichtBestand = bestandFuerRolle(bestand, { ...sitzung, betrieb: idx });
  const sicht = sichtBestand && Array.isArray(sichtBestand.mandanten) ? sichtBestand.mandanten[0] : null;
  if (!istObj(sicht) || String(sicht.id) !== String(roh.id)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");

  const aktivePersonen = new Map();
  for (const p of liste(sicht.personen)) {
    if (!istObj(p) || p.id === undefined || p.id === null || !imZeitraum(p, zr)) continue;
    aktivePersonen.set(String(p.id), p);
  }
  const aktiveEinheiten = new Map(
    liste(sicht.einheiten).filter((e) => istObj(e) && e.id !== undefined).map((e) => [String(e.id), e]),
  );
  const umfang = {
    personen: new Set(aktivePersonen.keys()),
    einheiten: new Set(aktiveEinheiten.keys()),
    dienste: new Set(liste(sicht.dienstarten).filter((d) => istObj(d) && d.id !== undefined && d.id !== null).map((d) => String(d.id))),
  };
  const sperrliste = sperrlisteBilden(roh, { raum });
  const gesundheitsDienste = new Set();
  if (klarnamenModus) {
    for (const quelle of [liste(roh.dienstarten), liste(sicht.dienstarten)]) {
      for (const d of quelle) {
        if (!istObj(d)) continue;
        const dName = typeof d.name === "string" ? d.name : "";
        if ((d.id !== undefined && d.id !== null && istKrankheitsDienstartKuerzel(d.id, null, dName))
          || (typeof d.kurz === "string" && istKrankheitsDienstartKuerzel(d.kurz, null, dName))) {
          if (d.id !== undefined && d.id !== null) gesundheitsDienste.add(String(d.id));
          if (typeof d.kurz === "string" && d.kurz.trim()) gesundheitsDienste.add(d.kurz.trim());
        }
      }
    }
  }
  const istGesundheitsDienstWert = (w) => {
    if (!klarnamenModus || typeof w !== "string") return false;
    return gesundheitsDienste.has(w) || istKrankheitsDienstartKuerzel(w, sperrliste.gesundheitsDienste || null);
  };
  const gepruefterBezug = bezug !== undefined ? bezugPruefen(bezug, eintrag, umfang) : undefined;
  if (klarnamenModus && gepruefterBezug && gepruefterBezug.schichtId !== undefined
    && istGesundheitsDienstWert(String(gepruefterBezug.schichtId))) {
    verwerfen(["GESUNDHEIT"]);
  }
  let verworfen = 0;
  let berechnetRoh = [];
  if (faktenquelle !== undefined) {
    if (typeof faktenquelle !== "function") throw new KiFehler("KI_INTERN", "Faktenquelle ungültig.");
    const kopie = deepFreeze(structuredClone(sicht));
    const berechnet = await faktenquelle({ funktion, sicht: kopie, zeitraum: zr ? { ...zr } : null,
      eingabe: deepFreeze(structuredClone({ zeitraum: eingabe.zeitraum })) });
    for (const x of liste(berechnet)) {
      const f = berechnetPruefen(x, eintrag, umfang, zr);
      if (f) berechnetRoh.push(f); else verworfen++;
    }
  }
  /* Bezug-Filter für berechnete Fakten (F1/F2): vor Schutz-Entkopplung, damit
     ein Schutzbefund der bezogenen Person weiter neutralisiert und entkoppelt
     wird, aber keine fremden Personen/Befunde das Budget sprengen. */
  if (gepruefterBezug !== undefined && (funktion === "F1" || funktion === "F2")) {
    const bDatum = gepruefterBezug.datum;
    if (gepruefterBezug.personId !== undefined) {
      const pid = gepruefterBezug.personId;
      berechnetRoh = berechnetRoh.filter((f) => f.person === pid && (bDatum === undefined || f.datum === undefined || f.datum === bDatum));
    } else if (gepruefterBezug.einheitId !== undefined) {
      const eid = gepruefterBezug.einheitId;
      const ep = einheitPersonenImZeitraum(aktivePersonen, eid, zr, bDatum ?? null);
      const listetPersonen = !(funktion === "F2" && ep.size > EINHEIT_PERSONEN_FILTER_MAX);
      berechnetRoh = berechnetRoh.filter((f) => {
        if (bDatum !== undefined && f.datum !== undefined && f.datum !== bDatum) return false;
        if (f.einheit !== undefined) return f.einheit === eid;
        if (f.person !== undefined) return listetPersonen && ep.has(f.person);
        return true;
      });
    } else if (funktion === "F2") {
      berechnetRoh = berechnetRoh.filter((f) => f.person === undefined && (bDatum === undefined || f.datum === undefined || f.datum === bDatum));
    }
  }

  /* Schutzbefund bei externem Modell nicht an eine Person koppeln (Review F5):
     „schutz“ an Person und Tag verriete das Merkmal. Wo die Person optional
     ist (befund.regel), fällt sie weg; wo sie Pflicht ist (kandidat.hinderung),
     fällt der Fakt weg. Gezählt als „entkoppelt“. */
  const istSchutz = (f) => f.wert === BEFUND_NEUTRAL || (istObj(f.regel) && f.regel.regelId === BEFUND_NEUTRAL);
  let entkoppelt = 0;
  const entkoppeln = (listeFakten) => {
    const out = [];
    for (const f of listeFakten) {
      if (!extern || f.person === undefined || !istSchutz(f)) { out.push(f); continue; }
      entkoppelt++;
      if (FELDER[f.feld].subjekt === "person") continue;
      const ohnePerson = { ...f };
      delete ohnePerson.person;
      out.push(ohnePerson);
    }
    return out;
  };
  const posGeschnitten = (listeFakten) => listeFakten.filter((f) => {
    const ok = feldErlaubt(eintrag, f.feld) && (f.person === undefined || eintrag.personenbezug);
    if (!ok) verworfen++;
    return ok;
  });

  const berechnetErlaubt = entkoppeln(posGeschnitten(berechnetRoh));
  const f3Kandidaten = funktion === "F3" && gepruefterBezug === undefined
    ? berechnetErlaubt.filter((f) => F3_KANDIDATEN_FELDER.has(f.feld))
    : [];
  const baueF3Kompakt = () => {
    const kandidatPersonen = new Set();
    const kandidatDienste = new Set();
    const kandidatSchluessel = new Set();
    const kandidatPersonTage = new Set();
    for (const f of f3Kandidaten) {
      if (f.person !== undefined) kandidatPersonen.add(f.person);
      if (f.ref !== undefined && umfang.dienste.has(String(f.ref))) kandidatDienste.add(String(f.ref));
      if (f.person !== undefined) {
        kandidatSchluessel.add(`${f.person}|${f.datum || ""}|${f.ref || ""}`);
        kandidatPersonTage.add(`${f.person}|${f.datum || ""}`);
      }
    }
    const sichtKompakt = faktenAusSicht(eintrag, sicht, zr, {
      funktion: "F3",
      personenFilter: kandidatPersonen,
      diensteFilter: kandidatDienste,
    });
    const berKompakt = berechnetErlaubt.filter((f) => {
      if (F3_KANDIDATEN_FELDER.has(f.feld)) return true;
      if (f.feld === "ruhezeit.ist" && f.person !== undefined && kandidatPersonen.has(f.person)) {
        if (f.ref !== undefined) return kandidatSchluessel.has(`${f.person}|${f.datum || ""}|${f.ref}`);
        return kandidatPersonTage.has(`${f.person}|${f.datum || ""}`);
      }
      return false;
    });
    return {
      nichtDarstellbar: sichtKompakt.nichtDarstellbar,
      erlaubt: [...entkoppeln(posGeschnitten(sichtKompakt.fakten)), ...berKompakt],
    };
  };

  const f15Aenderungen = funktion === "F15" && gepruefterBezug === undefined
    ? berechnetErlaubt.filter((f) => f.feld === "aenderung.art")
    : [];
  const baueF15Kompakt = () => {
    const geaendertePersonen = new Set();
    const geaenderteDienste = new Set();
    for (const f of f15Aenderungen) {
      if (f.person !== undefined) geaendertePersonen.add(f.person);
      if (f.ref !== undefined && umfang.dienste.has(String(f.ref))) geaenderteDienste.add(String(f.ref));
    }
    const sichtKompakt = faktenAusSicht(eintrag, sicht, zr, {
      funktion: "F15",
      personenFilter: geaendertePersonen,
      diensteFilter: geaenderteDienste,
    });
    return {
      nichtDarstellbar: sichtKompakt.nichtDarstellbar,
      erlaubt: [...entkoppeln(posGeschnitten(sichtKompakt.fakten)), ...f15Aenderungen],
    };
  };

  const dedupliziereUnpersoenlicheBefunde = (listeFakten) => {
    const gesehen = new Set();
    const aus = [];
    for (const f of listeFakten) {
      if (f.person === undefined && (f.feld === "befund.regel" || f.feld === "befund.stufe")) {
        const key = [
          f.feld, f.einheit ?? "", f.ref ?? "", f.datum ?? "", f.bis ?? "",
          String(f.wert), f.regel ? `${f.regel.regelId}|${f.regel.pruefstatus}|${f.regel.fundstelle ?? ""}` : "",
        ].join("\u0001");
        if (gesehen.has(key)) continue;
        gesehen.add(key);
      }
      aus.push(f);
    }
    return aus;
  };
  const baueF18Kompakt = () => {
    const referenzierteDienste = new Set();
    const berKompakt = dedupliziereUnpersoenlicheBefunde(berechnetErlaubt);
    for (const f of berKompakt) {
      if (f.ref !== undefined && umfang.dienste.has(String(f.ref))) referenzierteDienste.add(String(f.ref));
    }
    const sichtKompakt = faktenAusSicht(eintrag, sicht, zr, {
      funktion: "F18",
      personenFilter: new Set(),
      diensteFilter: referenzierteDienste,
    });
    return {
      nichtDarstellbar: sichtKompakt.nichtDarstellbar,
      erlaubt: [...entkoppeln(posGeschnitten(sichtKompakt.fakten)), ...berKompakt],
    };
  };

  let nichtDarstellbar = 0;
  let erlaubt;
  if (f3Kandidaten.length > 0 && aktivePersonen.size > F3_KOMPAKT_AB_PERSONEN) {
    ({ nichtDarstellbar, erlaubt } = baueF3Kompakt());
  } else if (f15Aenderungen.length > 0 && aktivePersonen.size > F15_KOMPAKT_AB_PERSONEN) {
    ({ nichtDarstellbar, erlaubt } = baueF15Kompakt());
  } else {
    const sichtOpt = gepruefterBezug !== undefined ? { funktion, bezug: gepruefterBezug } : undefined;
    const sichtErg = faktenAusSicht(eintrag, sicht, zr, sichtOpt);
    nichtDarstellbar = sichtErg.nichtDarstellbar;
    const sichtErlaubt = entkoppeln(posGeschnitten(sichtErg.fakten));
    erlaubt = [...sichtErlaubt, ...berechnetErlaubt];
    if (erlaubt.length > FAKTEN_MAX && f3Kandidaten.length > 0) {
      ({ nichtDarstellbar, erlaubt } = baueF3Kompakt());
    } else if (erlaubt.length > FAKTEN_MAX && f15Aenderungen.length > 0) {
      ({ nichtDarstellbar, erlaubt } = baueF15Kompakt());
    } else if (erlaubt.length > FAKTEN_MAX && funktion === "F18" && gepruefterBezug === undefined && berechnetErlaubt.length > 0) {
      ({ nichtDarstellbar, erlaubt } = baueF18Kompakt());
    } else if (erlaubt.length > FAKTEN_MAX && funktion === "F2" && gepruefterBezug !== undefined
      && gepruefterBezug.personId === undefined && gepruefterBezug.einheitId === undefined) {
      erlaubt = [...sichtErlaubt, ...dedupliziereUnpersoenlicheBefunde(berechnetErlaubt)];
    }
  }
  if (erlaubt.length > FAKTEN_MAX) throw new KiFehler("KI_EINGABE", "Zu viele Fakten — Zeitraum oder Umfang verkleinern.");

  let paket;
  let karte = null;
  let personenIndex = null;
  let mitId;

  if (klarnamenModus) {
    /* KN-1 Klarnamen-Modus: Anzeigename direkt als `label`/`bezugLabel`,
       KEINE Aliase, KEINE synthetischen Mitarbeiterkennungen, KEINE interne `id` im Paket.
       Krankheits-/Schutz-Dienstartkürzel (K, KK, BV …) werden ausnahmslos entfernt. */
    const betriebId = String(roh.id);
    const bereinigt = erlaubt.filter((f) => {
      const def = FELDER[f.feld];
      const wertIstDienst = WERT_IST_DIENST.has(f.feld)
        || (def.art === "kennung" && typeof f.wert === "string" && umfang.dienste.has(f.wert));
      if (wertIstDienst && typeof f.wert === "string" && istGesundheitsDienstWert(f.wert)) {
        entkoppelt++;
        return false;
      }
      const refIstDienst = f.ref !== undefined
        && (REF_IST_DIENST.has(f.feld) || (f.feld !== "zyklus.tag" && umfang.dienste.has(String(f.ref))));
      if (refIstDienst && istGesundheitsDienstWert(String(f.ref))) {
        entkoppelt++;
        return false;
      }
      return true;
    });
    const referenziertePersonen = new Map();
    const referenzierteEinheiten = new Map();
    const personLabelMerken = (pid) => {
      const klarname = personAnzeigename(aktivePersonen.get(pid));
      if (!klarname) verwerfen(["STRUKTUR"]);
      if (!referenziertePersonen.has(pid)) {
        referenziertePersonen.set(pid, { id: pid, raum, betriebId, klarname });
      }
      return klarname;
    };
    const einheitLabelMerken = (eid) => {
      const eName = einheitAnzeigename(aktiveEinheiten.get(eid));
      if (!eName) verwerfen(["STRUKTUR"]);
      if (!referenzierteEinheiten.has(eid)) {
        referenzierteEinheiten.set(eid, { id: eid, name: eName });
      }
      return eName;
    };
    const eintraege = bereinigt.map((f) => {
      const def = FELDER[f.feld];
      const a = { feld: f.feld, art: def.art, wert: f.wert };
      const zuord = { raum, betriebId };
      if (def.einheit && def.art === "zahl") a.einheit = def.einheit;
      else if (f.masseinheit && def.art === "zahl") a.einheit = f.masseinheit;
      if (f.person !== undefined) {
        const klarname = personLabelMerken(f.person);
        a.label = klarname;
        zuord.personId = f.person;
        zuord.klarname = klarname;
      }
      if (f.einheit !== undefined) {
        const eName = einheitLabelMerken(f.einheit);
        if (def.subjekt === "einheit") a.label = eName;
        else a.bezugLabel = eName;
        zuord.einheitId = f.einheit;
      }
      if (f.ref !== undefined) {
        a.ref = String(f.ref);
        if (REF_IST_DIENST.has(f.feld) || (f.feld !== "zyklus.tag" && umfang.dienste.has(String(f.ref)))) {
          zuord.dienstId = String(f.ref);
        }
      }
      if (f.datum !== undefined) a.datum = f.datum;
      if (f.bis !== undefined) a.bis = f.bis;
      if (f.regel !== undefined) a.regel = f.regel;
      /* Sortierschlüssel nutzt serverseitig auch die interne ID, damit Gleichnamige deterministisch getrennt bleiben. */
      const sortKey = [
        a.feld, a.ref || "", a.datum || "",
        f.person || "", f.einheit || "",
        a.label || "", a.bezugLabel || "", String(a.wert),
      ].join("\u0001");
      return { sortKey, a, zuord };
    });
    eintraege.sort((x, y) => (x.sortKey < y.sortKey ? -1 : x.sortKey > y.sortKey ? 1 : 0));
    mitId = eintraege.map(({ a }, i) => ({ id: `f.${i}`, ...a }));
    const faktZuordnungen = eintraege.map(({ zuord }, i) => ({ faktId: `f.${i}`, ...zuord }));

    let paketBezug;
    if (gepruefterBezug !== undefined) {
      paketBezug = {};
      if (gepruefterBezug.personId !== undefined) paketBezug.label = personLabelMerken(gepruefterBezug.personId);
      if (gepruefterBezug.einheitId !== undefined) paketBezug.bezugLabel = einheitLabelMerken(gepruefterBezug.einheitId);
      if (gepruefterBezug.datum !== undefined) paketBezug.datum = gepruefterBezug.datum;
      if (gepruefterBezug.schichtId !== undefined) paketBezug.ref = String(gepruefterBezug.schichtId);
    }

    paket = { schemaVersion: SCHEMA_VERSION, namensModus: "klarnamen", funktion, versionen: vers, zeitraum: zr, fakten: mitId };
    if (paketBezug && Object.keys(paketBezug).length) paket.bezug = paketBezug;
    const bloecke = eintrag.fremdtext ? fremdtextBloecke(eingabe.fremdtext) : [];
    if (bloecke.length) paket.fremdtext = bloecke;

    personenIndex = bauePersonenIndex({
      raum,
      betriebId,
      betriebIndex: idx,
      personen: [...referenziertePersonen.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)),
      einheiten: [...referenzierteEinheiten.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)),
      faktZuordnungen,
    });
  } else {
    /* Alias — auch für Dienstarten (Review F5: paketweit opak; ein Kürzel wie
       „K“ oder „BV“ verriete sonst Krankheit oder Beschäftigungsverbot). Jede
       Kennung, die eine Dienstart der Sicht ist, wird Alias — außer dem
       Tagesindex der Schichtfolge. */
    karte = new AliasKarte({ schluessel: aliasSchluessel, raum, betriebId: String(roh.id), betriebIndex: idx, kontext });
    const dienstAlias = (w) => karte.alias("dienst", String(w));
    const fakten = erlaubt.map((f) => {
      const def = FELDER[f.feld];
      let wert = f.wert;
      if (WERT_IST_DIENST.has(f.feld) || (def.art === "kennung" && typeof wert === "string" && umfang.dienste.has(wert))) wert = dienstAlias(wert);
      const a = { feld: f.feld, art: def.art, wert };
      if (def.einheit && def.art === "zahl") a.einheit = def.einheit;
      else if (f.masseinheit && def.art === "zahl") a.einheit = f.masseinheit;
      if (f.person !== undefined) a.alias = karte.alias("person", f.person);
      if (f.einheit !== undefined) {
        if (def.subjekt === "einheit") a.alias = karte.alias("einheit", f.einheit);
        else a.bezugAlias = karte.alias("einheit", f.einheit);
      }
      if (f.ref !== undefined) {
        a.ref = REF_IST_DIENST.has(f.feld) || (f.feld !== "zyklus.tag" && umfang.dienste.has(String(f.ref))) ? dienstAlias(f.ref) : f.ref;
      }
      if (f.datum !== undefined) a.datum = f.datum;
      if (f.bis !== undefined) a.bis = f.bis;
      if (f.regel !== undefined) a.regel = f.regel;
      return a;
    });
    const schl = (a) => [a.feld, a.ref || "", a.datum || "", a.alias || "", a.bezugAlias || "", String(a.wert)].join("\u0001");
    mitId = fakten.map((a) => [schl(a), a]).sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
      .map(([, a], i) => ({ id: `f.${i}`, ...a }));

    /* Bezug der Anfrage: nur, was die Rolle sieht (bereits durch bezugPruefen verifiziert). */
    let paketBezug;
    if (gepruefterBezug !== undefined) {
      paketBezug = {};
      if (gepruefterBezug.personId !== undefined) paketBezug.alias = karte.alias("person", gepruefterBezug.personId);
      if (gepruefterBezug.einheitId !== undefined) paketBezug.bezugAlias = karte.alias("einheit", gepruefterBezug.einheitId);
      if (gepruefterBezug.datum !== undefined) paketBezug.datum = gepruefterBezug.datum;
      if (gepruefterBezug.schichtId !== undefined) paketBezug.ref = dienstAlias(gepruefterBezug.schichtId);
    }

    paket = { schemaVersion: SCHEMA_VERSION, funktion, versionen: vers, zeitraum: zr, fakten: mitId };
    if (paketBezug && Object.keys(paketBezug).length) paket.bezug = paketBezug;
    const bloecke = eintrag.fremdtext ? fremdtextBloecke(eingabe.fremdtext) : [];
    if (bloecke.length) paket.fremdtext = bloecke;
  }

  /* Schema, dann Leck-Prüfung — beide fail closed. */
  const bloecke = Array.isArray(paket.fremdtext) ? paket.fremdtext : [];
  let schema;
  try { schema = klarnamenModus ? pruefeFaktenpaketKlarnamen(paket) : pruefeFaktenpaket(paket); } catch { schema = { ok: false, fehler: ["$"] }; }
  if (!schema.ok) verwerfen(["STRUKTUR"]);
  let leck;
  try { leck = leckPruefen(paket, sperrliste, klarnamenModus ? { modus: "klarnamen" } : undefined); } catch { leck = { ok: false, befunde: [{ kategorie: "STRUKTUR" }] }; }
  if (!leck || leck.ok !== true) {
    const kategorien = liste(leck && leck.befunde).map((b) => String(b && b.kategorie));
    verwerfen(kategorien.length ? kategorien : ["STRUKTUR"]);
  }

  melden({ art: "ki.faktenpaket.gebildet", funktion, rolle: sitzung.rolle, fakten: mitId.length, verworfen,
    nichtDarstellbar, entkoppelt, fremdtext: bloecke.length, ...(klarnamenModus ? { namensModus: "klarnamen" } : {}) });
  if (klarnamenModus) return { paket: deepFreeze(paket), aliasKarte: null, modus: "klarnamen", personenIndex };
  return { paket: deepFreeze(paket), aliasKarte: karte };
}

/** Vorhandene Zeitraum-Hilfe für Aufrufer (I13): Zeitraum ab Tag, n Tage. */
export const zeitraumAb = (von, tage) => ({ von, bis: tagePlus(von, Math.max(0, tage - 1)) });
