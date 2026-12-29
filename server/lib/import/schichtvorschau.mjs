/* ==========================================================================
   IMP-6 — Schichtmodelle im Import: Analyse und Vorschau (rein, OHNE Schreiben)

   Verdrahtet die Bibliothek schichtmodelle.mjs in /api/import (art=schichtzyklus) als reines Leseergebnis. Hier wird
   nichts gespeichert, nichts in den Bestand geschrieben, nichts protokolliert. Die Übernahme (A2, mit Prüfzeitraum und
   arbeitszeitrechtlicher Prüfung im Faden) steht in schichtuebernahme.mjs.

   Datenschutz der Ausgabe (gleiche Regel wie die Altplan-Vorschau):
   - Freitext aus der Datei wird nicht zurückgegeben. Unbekannte Dienstbezeichnungen erscheinen nur als laufender Index
     mit Anzahl und Datenzeilennummern. Abwesenheitsbezeichnungen (krank, Attest, Reha, auch „krank (Grippe)“) erscheinen
     nur als Zahl und Zeilennummern und werden nie einer Dienstart oder Abwesenheit zugeordnet.
   - Modellnamen und Überschriftstexte werden gar nicht zurückgegeben: Modelle erscheinen als „Modell #n“ (Nummer in der
     Reihenfolge des ersten Auftretens) mit Länge, Zahlen und Zuordnungen; Spalten nur mit ihrer festen Rollenbezeichnung
     (Modell, Tag, Dienst, Personalnummer, Beginn, Versatz), nie mit dem Text der Überschrift.
   - Personalnummern und Namen der Zuordnungstabelle erscheinen nicht; nur Anzahlen und Zeilennummern.
   - Kürzel erscheinen nur, wenn sie zu einer Dienstart DES BETRIEBS gehören.

   Zellen: Texte über zellMax (100) Zeichen werden vor jeder Rechnung durch einen Platzhalter ersetzt; die Bibliothek meldet sie je Zeile
   anonym (Nummer, Konfliktart/Fehler ohne Wert) und hasht, vergleicht oder sucht nie mit langen Texten (Kosten sonst je Zeile ~Zellänge).

   Grenzen: je Blatt höchstens zeilenMax Datenzeilen (vor jeder Rechnung geprüft, sonst 422 PRUEFUMFANG_ZU_GROSS; die Bibliothek
   ist linear in der Zeilenzahl, die Obergrenze hält die synchrone Rechnung im Serverprozess klein); Summe der Zykluslängen aller Modelle höchstens zyklusTageMax (vor dem Lesen geprüft — die Bibliothek legt je
   Modell ein Feld der Länge der höchsten Tagesnummer an; ohne diese Prüfung ließen wenige Zeilen mit Tag 999999 sehr
   viel rechnen). Anzeige höchstens 50 Modelle, je Eintrag höchstens 20 Zeilennummern.
   ========================================================================== */

import { modelleLesen, zuordnungenLesen, MODELL_FELDER, FREI } from "./schichtmodelle.mjs";
import { zellText } from "./personen.mjs";
import { altplanStrukturAusTabelle } from "../intelligence/funktionen/altplan-tabelle.mjs";
import { ABWESENHEIT_HINWEIS } from "../intelligence/funktionen/altplan.mjs";
import { createHash } from "node:crypto";
import { schichtErgebnisHolen, schichtErgebnisMerken, _zaehler } from "./schichtcache.mjs";
import { norm as bezeichnungNormalisiert, abwesend as abwesenheitsBezeichnung } from "../bezeichnungen.mjs";
import { BETRIEB_MODELL, ZUORDNUNG_FELD, MODELLE_FELD, pruefeZuordnungen, geaenderteZeitraeume, historischeSperre, modellVerzeichnis,
  plusTage, freigegebeneMonate } from "../schichtzuordnung.mjs";
import { abgeschlosseneMonate } from "../monatsabschluss.mjs";

export const VORSCHAU_GRENZEN = Object.freeze({ zyklusTageMax: 10000, zeilenMax: 10000, zellMax: 100, modelleAnzeige: 50, zeilenJeEintrag: 20, unbekanntAnzeige: 50, dienstartenAnzeige: 30 });
/** A2: Ohne Prüfzeitraum ist die Vorschau nur eine Strukturvorschau; übernommen wird erst nach der arbeitszeitrechtlichen Prüfung. */
export const HINWEIS_ZEITRAUM = "Für die Übernahme bitte einen Prüfzeitraum wählen: Die Schichtmodelle und Zuordnungen werden dann arbeitszeitrechtlich geprüft. Gespeichert wird erst nach ausdrücklicher Bestätigung.";
export const HINWEIS_GEPRUEFT = "Arbeitszeitrechtlich geprüft für den gewählten Zeitraum. Modelle und Zuordnungen mit Befund werden nur auf ausdrückliche Wahl übernommen. Gespeichert wird erst nach ausdrücklicher Bestätigung.";

const G = VORSCHAU_GRENZEN;
const ROLLE = Object.freeze({ modell: "Modell", tag: "Tag", dienst: "Dienst", personalnummer: "Personalnummer", beginn: "Beginn", versatz: "Versatz" });
const kappen = (l, n = G.zeilenJeEintrag) => l.slice(0, n);
const kopfVon = (zeilen) => (Array.isArray(zeilen) && Array.isArray(zeilen[0]) ? zeilen[0] : []);

/** Nur Kopfzeilen prüfen (bis zu 10 führende Zeilen für versetzte Überschriften): welche Blätter sehen wie Modell- bzw. Zuordnungstabelle aus. */
export function blaetterErkennen(blaetter) {
  let modell = null, zuordnung = null;
  (Array.isArray(blaetter) ? blaetter : []).forEach((b, i) => {
    const zeilen = Array.isArray(b && b.zeilen) ? b.zeilen : [];
    const maxKopf = Math.min(zeilen.length, 10);
    for (let r = 0; r < maxKopf; r++) {
      const kopf = Array.isArray(zeilen[r]) ? zeilen[r] : [];
      if (!kopf.length) continue;
      if (modell === null && (modelleLesen({ zeilen: [kopf], dienstarten: [] }).fehlendePflicht || [1]).length === 0) { modell = i; return; }
      if (zuordnung === null && (zuordnungenLesen({ zeilen: [kopf], personen: [], modelle: [] }).fehlendePflicht || [1]).length === 0) { zuordnung = i; return; }
    }
  });
  return { modell, zuordnung };
}

/**
 * Datenschutzkonforme Strukturvorschau für Altpläne (Listen, Matrizen, transponiert, Wochenpläne,
 * Mehrfachblöcke, Legenden, Wochentags-Gegenprüfung, Mehrfachschichten & Scoped Mappings).
 * Rein lesend: speichert nichts, gibt keine Namen/Personalnummern/Diagnosen/unbekannten Kürzeltexte aus.
 */
export function altplanStrukturVorschau({ tabelle, mandant, jahr, monat, kw, dateiname, format = "tabelle", blatt, seite, mappings, standortId, vorlageId } = {}) {
  const struktur = altplanStrukturAusTabelle(tabelle, {
    jahr,
    monat,
    kw,
    dateiname,
    format,
    blatt,
    seite,
    dienstarten: (mandant && mandant.dienstarten) || [],
    personen: (mandant && mandant.personen) || [],
    mappings,
    mandantId: mandant && typeof mandant.id === "string" ? mandant.id : undefined,
    standortId,
    vorlageId,
  });
  const zustandsZaehler = { dienst: 0, leer: 0, dienstfrei: 0, abwesenheit: 0, nicht_sichtbar: 0, nicht_lesbar: 0 };
  const personenKonflikte = { mehrdeutig: 0, ocrVerdacht: 0, nummerKonflikt: 0, aehnlich: 0 };
  const gesehenePersonKonflikte = new Set();
  for (const e of struktur.eintraege) {
    if (Object.prototype.hasOwnProperty.call(zustandsZaehler, e.zellZustand)) zustandsZaehler[e.zellZustand]++;
    const pa = e.personAbgleich;
    if (pa && !pa.sicher && pa.art !== "unbekannt") {
      const pk = `${e.blockId}|${e.quelle?.zeile || ""}|${e.quelle?.spalte || ""}|${pa.art}`;
      if (!gesehenePersonKonflikte.has(pk)) {
        gesehenePersonKonflikte.add(pk);
        if (pa.art === "personalnummer-ocr") personenKonflikte.ocrVerdacht++;
        else if (pa.art === "personalnummer-konflikt") personenKonflikte.nummerKonflikt++;
        else if (pa.art === "personalnummer-aehnlich") personenKonflikte.aehnlich++;
        else if (pa.art === "name-mehrdeutig" || pa.art === "personalnummer-mehrdeutig") personenKonflikte.mehrdeutig++;
      }
    }
  }
  const mehrfachSchichten = [];
  for (const [key, list] of Object.entries(struktur.eintraegeProPersonTag)) {
    const dienste = list.filter((x) => x.zellZustand === "dienst");
    if (dienste.length > 1) {
      mehrfachSchichten.push({
        blockId: dienste[0].blockId,
        datum: dienste[0].datum,
        anzahl: dienste.length,
        ueberMitternacht: dienste.some((x) => x.ueberMitternacht),
        geteilt: dienste.some((x) => x.geteilt),
        quellen: dienste.map((x) => x.quelle),
      });
    }
    void key;
  }
  return {
    ok: struktur.status !== "nicht_erkannt",
    status: struktur.status,
    ...(struktur.grund ? { grund: struktur.grund } : {}),
    bloecke: struktur.bloecke,
    zustandsZaehler,
    abwesenheit: zustandsZaehler.abwesenheit > 0 ? { hinweis: ABWESENHEIT_HINWEIS, anzahl: zustandsZaehler.abwesenheit } : null,
    mehrfachSchichten,
    personenKonflikte,
    legende: {
      legendeHash: struktur.legende.legendeHash,
      anzahlEintraege: struktur.legende.eintraege.length,
      konflikte: struktur.legende.konflikte,
    },
    unbekannteKuerzel: struktur.unbekannteKuerzel,
    rueckfragen: struktur.rueckfragen,
  };
}

/** Spalten nur mit der festen Rollenbezeichnung, nie mit dem Überschriftstext der Datei. */
const spaltenAus = (sp) => sp.map((s) => ({ index: s.index, feld: s.feld, kopf: s.feld ? ROLLE[s.feld] : "" }));
/** Zellen mit mehr als zellMax Zeichen durch einen Platzhalter ersetzen (länger als jede erlaubte Länge der Bibliothek, aber kurz). */
const LANG = "x".repeat(G.zellMax + 1);
const zuLang = (c) => (typeof c === "string" && c.length > G.zellMax) || (c !== null && typeof c === "object" && typeof c.text === "string" && c.text.length > G.zellMax);
const gekuerzt = (zeilen) => (Array.isArray(zeilen) ? zeilen.map((r) => (Array.isArray(r) && r.some(zuLang) ? r.map((c) => (zuLang(c) ? LANG : c)) : r)) : zeilen);
/** Dieselbe Kürzung für die arbeitszeitrechtliche Prüfung (A2), damit Vorschau und Prüfung dieselben Zellen sehen. */
export const zeilenGekuerzt = gekuerzt;
const zuViele = (z) => Array.isArray(z) && z.length - 1 > G.zeilenMax;
const ZU_GROSS = { ok: false, code: "PRUEFUMFANG_ZU_GROSS", nachricht: "Die Tabelle hat zu viele Zeilen für eine Vorschau. Bitte die Datei teilen." };

/** Vorprüfung, bevor die Bibliothek rechnet: Summe der Zykluslängen (höchste Tagesnummer je Modell). */
function laengenSumme(zeilen, zuordnung) {
  const vor = modelleLesen({ zeilen: [kopfVon(zeilen)], zuordnung, dienstarten: [] });
  if (!vor.ok || (vor.fehlendePflicht || []).length) return { vor, summe: 0 };
  const iM = vor.zuordnung.modell, iT = vor.zuordnung.tag;
  const hoechste = new Map();
  for (let i = 1; i < zeilen.length; i++) {
    const z = zeilen[i];
    if (!Array.isArray(z)) continue;
    const name = zellText(z[iM]);
    if (!name || name.length > 100) continue;
    const t = z[iT];
    const tt = typeof t === "number" ? t : /^\d{1,6}$/.test(zellText(t)) ? Number(zellText(t)) : 0;
    if (Number.isInteger(tt) && tt > (hoechste.get(name) || 0)) hoechste.set(name, tt);
  }
  let summe = 0;
  for (const h of hoechste.values()) summe += h;
  return { vor, summe };
}

function dienstartenZaehlung(m) {
  const z = new Map();
  m.kuerzel.forEach((k) => { if (k !== null && k !== FREI) z.set(k, (z.get(k) || 0) + 1); });
  return [...z.entries()].map(([kurz, tage]) => ({ kurz, tage })).slice(0, G.dienstartenAnzeige);
}

/**
 * Mehrere Modelle je Person (IMP-6 Teil 2): Was die übernehmbaren Zuordnungszeilen für den Bestand bedeuten würden — nur gerechnet,
 * nie geschrieben. Je Person ergibt sich aus den Zeilen eine Kette (jede Zeile gilt bis zum Tag vor dem nächsten Beginn, die letzte
 * unbefristet); sie ersetzt die gespeicherten Zuordnungen ab dem ersten Beginn (davor bleibt, was gilt). Geprüft wird mit derselben
 * Bibliothek wie der Speicherweg (schichtzuordnung.mjs): Form, Überschneidung und Rückwirkung (vergangene Tage, abgeschlossene
 * oder freigegebene Monate). Ausgabe nur als Anzahlen und Zeilennummern — keine Person, keine Kennung, kein Datum.
 */
function modellwechselAus(mandant, datensaetze, modelle, heute) {
  const tmp = new Map(modelle.map((m, i) => [m.name, `import-${i + 1}`]));
  const probeM = { ...(mandant || {}), [MODELLE_FELD]: [
    ...((mandant && Array.isArray(mandant[MODELLE_FELD])) ? mandant[MODELLE_FELD] : []),
    ...modelle.filter((m) => m.pruefbar && m.laenge > 0).map((m) => ({ id: tmp.get(m.name), name: "Import", tage: m.tage.map((t) => (t === null ? "-" : String(t))) }))] };
  const verz = modellVerzeichnis(probeM);
  const personen = new Map(((mandant && mandant.personen) || []).filter((x) => x && typeof x === "object").map((x) => [String(x.id), x]));
  const jePerson = new Map();
  for (const d of datensaetze) if (d.vorgabe === "uebernehmen" && d.personId) {
    const l = jePerson.get(d.personId); if (l) l.push(d); else jePerson.set(d.personId, [d]);
  }
  const aus = { personen: jePerson.size, mehrereModelle: 0, uebernehmbar: 0,
    rueckwirkend: { anzahl: 0, datensaetze: [] }, klaeren: { anzahl: 0, datensaetze: [] } };
  for (const [pid, l] of jePerson) {
    l.sort((a, b) => (a.werte.beginn < b.werte.beginn ? -1 : a.werte.beginn > b.werte.beginn ? 1 : 0));
    if (new Set(l.map((d) => d.werte.modell)).size > 1) aus.mehrereModelle += 1;
    const p = personen.get(pid) || {};
    const erster = l[0].werte.beginn;
    const gespeichert = Array.isArray(p[ZUORDNUNG_FELD]) && p[ZUORDNUNG_FELD].length ? p[ZUORDNUNG_FELD]
      : [{ id: "bisher", modellId: BETRIEB_MODELL, gueltigAb: null, gueltigBis: null }];
    const davor = gespeichert.filter((z) => z && (z.gueltigAb === null || z.gueltigAb < erster))
      .map((z) => ((z.gueltigBis === null || z.gueltigBis >= erster) ? { ...z, gueltigBis: plusTage(erster, -1) } : z));
    const kette = l.map((d, i) => ({ id: `import-z${i + 1}`, modellId: tmp.get(d.werte.modell), gueltigAb: d.werte.beginn,
      gueltigBis: i + 1 < l.length ? plusTage(l[i + 1].werte.beginn, -1) : null, versatz: d.werte.versatz }));
    const neuP = { ...p, [ZUORDNUNG_FELD]: [...davor, ...kette] };
    const zeilen = l.map((d) => d.datensatz);
    const f = pruefeZuordnungen(neuP[ZUORDNUNG_FELD].map(({ geaendertAm, geaendertVon, version, ...z }) => z), verz);
    const sperre = f ? null : historischeSperre(mandant || {}, geaenderteZeitraeume(probeM, p, probeM, neuP), heute);
    const ziel = f ? aus.klaeren : sperre ? aus.rueckwirkend : null;
    if (!ziel) { aus.uebernehmbar += 1; continue; }
    ziel.anzahl += 1;
    if (ziel.datensaetze.length < G.zeilenJeEintrag) ziel.datensaetze.push(...zeilen.slice(0, G.zeilenJeEintrag - ziel.datensaetze.length));
  }
  return aus;
}

function konfliktAus(k) {
  const l = Array.isArray(k.datensaetze) ? k.datensaetze : null;
  return { art: k.art, anzahl: Number.isInteger(k.anzahl) ? k.anzahl : l ? l.length : 1,
    ...(l ? { datensaetze: kappen(l) } : {}),
    ...(Array.isArray(k.tage) ? { tage: kappen(k.tage.filter((x) => Number.isInteger(x))) } : {}) };
}

/**
 * @param {{ mandant: any, modellZeilen: any[][]|null, zuordnungZeilen?: any[][]|null, zuordnung?: any }} e
 * @returns {{ ok: true } & Record<string, any> | { ok: false, code: string, nachricht: string }}
 */
export function schichtVorschau({ mandant, modellZeilen: modellRoh, zuordnungZeilen: zuordnungRoh = null, zuordnung, heute = null }) {
  const leer = { zyklen: [], zyklenGesamt: 0, zuordnungen: null, unbekannteBezeichnungen: [], abwesenheitsartig: { anzahl: 0, zeilen: [] },
    zaehler: { modelle: 0, pruefbar: 0, datensaetze: 0, fehlerhaft: 0, zuordnungen: 0 }, fehlendePflicht: [], spalten: [], zuordnungSpalten: [] };
  /* Zeilenobergrenze VOR jeder Rechnung, für beide Blätter; danach lange Zellen kürzen. */
  if (zuViele(modellRoh) || zuViele(zuordnungRoh)) return ZU_GROSS;
  const modellZeilen = gekuerzt(modellRoh), zuordnungZeilen = gekuerzt(zuordnungRoh);
  if (!Array.isArray(modellZeilen) || !modellZeilen.length) return { ok: true, ...leer, fehlendePflicht: [...MODELL_FELDER] };
  const dienstarten = (mandant && mandant.dienstarten) || [];

  const { vor, summe } = laengenSumme(modellZeilen, zuordnung);
  if (!vor.ok) return { ok: false, code: vor.code, nachricht: vor.nachricht };
  if (vor.fehlendePflicht.length) return { ok: true, ...leer, fehlendePflicht: vor.fehlendePflicht, spalten: spaltenAus(vor.spalten) };
  if (summe > G.zyklusTageMax)
    return { ok: false, code: "PRUEFUMFANG_ZU_GROSS", nachricht: "Die Zykluslängen sind zusammen zu groß für eine Vorschau. Bitte die Datei teilen." };

  const ml = modelleLesen({ zeilen: modellZeilen, zuordnung, dienstarten });
  if (!ml.ok) return { ok: false, code: ml.code, nachricht: ml.nachricht };

  /* Unbekannte und Abwesenheitsbezeichnungen: nur Index, Zahl und Zeilen, nie der Text. */
  const index = new Map();
  const unbekannt = [];
  const abw = { anzahl: 0, zeilen: [] };
  for (const d of ml.datensaetze) {
    if (!d.konflikte.some((k) => k.art === "dienstart-unbekannt")) continue;
    const n = bezeichnungNormalisiert(d.werte.dienst);
    if (abwesenheitsBezeichnung(n)) { abw.anzahl += 1; abw.zeilen.push(d.datensatz); continue; }
    if (!index.has(n)) { index.set(n, unbekannt.length); unbekannt.push({ index: unbekannt.length + 1, anzahl: 0, zeilen: [] }); }
    const u = unbekannt[index.get(n)];
    u.anzahl += 1; u.zeilen.push(d.datensatz);
  }
  abw.zeilen = kappen(abw.zeilen);
  for (const u of unbekannt) u.zeilen = kappen(u.zeilen);

  const zyklen = ml.modelle.slice(0, G.modelleAnzeige).map((m, i) => {
    return { nr: i + 1, laenge: m.laenge, dienste: m.dienste, freieTage: m.pruefbar ? m.laenge - m.dienste : null,
      pruefbar: m.pruefbar, datensaetze: kappen(m.datensaetze), dienstarten: dienstartenZaehlung(m),
      konflikte: m.konflikte.map(konfliktAus), hinweise: m.hinweise.map((h) => ({ art: h.art })) };
  });

  let zuordnungen = null, zuordnungSpalten = [];
  if (Array.isArray(zuordnungZeilen) && zuordnungZeilen.length) {
    const zl = zuordnungenLesen({ zeilen: zuordnungZeilen, personen: (mandant && mandant.personen) || [], modelle: ml.modelle });
    if (!zl.ok) return { ok: false, code: zl.code, nachricht: zl.nachricht };
    zuordnungSpalten = spaltenAus(zl.spalten);
    if (zl.fehlendePflicht.length) zuordnungen = { gesamt: 0, fehlendePflicht: zl.fehlendePflicht };
    else {
      const nachArt = new Map();
      for (const d of zl.datensaetze) for (const k of d.konflikte) { const l = nachArt.get(k.art); if (l) l.push(d.datensatz); else nachArt.set(k.art, [d.datensatz]); }
      const personen = new Set(zl.datensaetze.filter((d) => d.personId).map((d) => d.personId));
      zuordnungen = { gesamt: zl.zaehler.gesamt, uebernehmbar: zl.datensaetze.filter((d) => d.vorgabe === "uebernehmen").length,
        fehlerhaft: zl.zaehler.fehlerhaft, mitKonflikt: zl.zaehler.konflikte, personen: personen.size,
        fehlerhafteZeilen: kappen(zl.datensaetze.filter((d) => d.fehler.length).map((d) => d.datensatz)),
        konflikte: [...nachArt.entries()].map(([art, l]) => ({ art, anzahl: l.length, datensaetze: kappen(l) })),
        ...(typeof heute === "string" ? { modellwechsel: modellwechselAus(mandant, zl.datensaetze, ml.modelle, heute) } : {}) };
    }
  }
  return { ok: true, zyklen, zyklenGesamt: ml.modelle.length, zuordnungen, unbekannteBezeichnungen: unbekannt.slice(0, G.unbekanntAnzeige),
    abwesenheitsartig: abw, zaehler: { ...ml.zaehler, datensaetze: ml.zaehler.gesamt, zuordnungen: zuordnungen ? zuordnungen.gesamt : 0 },
    fehlendePflicht: [], spalten: spaltenAus(ml.spalten), zuordnungSpalten };
}

/** Inhaltshash aller Eingaben, von denen das Ergebnis abhängt (Tabellen, Spaltenzuordnung, Dienstarten, Personen). Nur der Hash wird gehalten. */
function eingabeHash({ mandant, modellZeilen, zuordnungZeilen, zuordnung, heute = null }) {
  const h = createHash("sha256");
  const SEP = String.fromCharCode(1), NL = String.fromCharCode(10);
  const teil = (tag, x) => { h.update(tag); h.update(JSON.stringify(x === undefined ? null : x)); h.update(SEP); };
  const zeilen = (tag, z) => {
    h.update(tag);
    if (Array.isArray(z)) for (const r of z) { h.update(JSON.stringify(r === undefined ? null : r)); h.update(NL); } else h.update("-");
    h.update(SEP);
  };
  zeilen("M", modellZeilen); zeilen("Z", zuordnungZeilen);
  teil("S", zuordnung); teil("D", (mandant && mandant.dienstarten) || []); teil("P", (mandant && mandant.personen) || []);
  /* Mehrere Modelle je Person (IMP-6 Teil 2): das Ergebnis hängt auch vom Tag und von Modellen, Abschlüssen und Freigaben ab. */
  teil("H", heute); teil("SM", (mandant && mandant[MODELLE_FELD]) || []);
  teil("MA", mandant ? abgeschlosseneMonate(mandant) : []); teil("FG", mandant ? freigegebeneMonate(mandant) : []);
  teil("VO", mandant && mandant.veroeffentlichung && typeof mandant.veroeffentlichung === "object"
    ? Object.keys(mandant.veroeffentlichung).filter((k) => mandant.veroeffentlichung[k] && typeof mandant.veroeffentlichung[k] === "object" && !Array.isArray(mandant.veroeffentlichung[k])).sort()
    : []);
  return h.digest("hex");
}

/**
 * Wie `schichtVorschau`, aber das Ergebnis wird je Raum und Vorgang im Arbeitsspeicher gehalten (schichtcache.mjs), damit die
 * Vorschau nicht noch einmal rechnet, was die Analyse schon berechnet hat. Die Zeilenobergrenze gilt vor dem Hash und vor jeder
 * Rechnung; nur erfolgreiche Ergebnisse werden gehalten; ein anderer Inhalt (Hash) rechnet neu.
 * @param {{ raum: string, vorgang: string }} wo
 */
export function schichtVorschauMitSpeicher(wo, e, rechne = schichtVorschau) {
  if (zuViele(e.modellZeilen) || zuViele(e.zuordnungZeilen)) return rechne(e);
  const hash = eingabeHash(e);
  const gehalten = schichtErgebnisHolen(wo.raum, wo.vorgang, hash);
  if (gehalten) return gehalten;
  _zaehler.berechnungen += 1;
  const r = rechne(e);
  if (r && r.ok) schichtErgebnisMerken(wo.raum, wo.vorgang, hash, r);
  return r;
}
