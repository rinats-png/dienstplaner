#!/usr/bin/env node
/* abgrenzung.mjs — wertet das Ergebnis-JSON eines Laufs der Wiederherstellungsprobe gegen erwartete-abweichungen.json aus
   (Betreiberentscheidung 15.12.2026, Entscheidung 5 Option B).

   Aufruf:  node werkzeug/wiederherstellungsprobe/abgrenzung.mjs <original|p0r> <Ergebnis.json>
   Exit:    0 grün · 1 rot („erneut untersuchen“) · 2 Aufruffehler (Variante, Datei, Liste)

   Regeln
     p0r      (maßgebliche Probe, wh-lauf-p0r.mjs): jede der 55 Prüfungen wie erwartet, 0 Abweichungen => „55/55“.
     original (Vergleichslauf, wh-lauf.mjs):      genau die acht dokumentierten Abweichungen, jeweils mit dem dokumentierten
                                                  Befund (Erwartung soll, Befund ist, Kennzeichen „bekannt“) => „wie dokumentiert“.
     Rot ist jede zusätzliche, jede fehlende und jede veränderte Abweichung, jede fehlende oder unbekannte oder doppelte
     Prüfung (die Probe selbst wurde verändert), jedes in sich widersprüchliche Ergebnis (ok passt nicht zu soll/ist) und ein
     Ergebnis, das nicht zur gewählten Variante gehört. Es wird nichts gelockert: Eine Abweichung, die verschwindet, ist
     ebenso zu untersuchen wie eine neue.

   Die Zahlen der Entscheidung stehen hier fest (ERWARTET), damit die Liste nicht still verändert werden kann: Wer sie ändert,
   ändert Code und Test und damit den Review. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HIER = path.dirname(fileURLToPath(import.meta.url));
export const LISTE_PFAD = path.join(HIER, "erwartete-abweichungen.json");

/** Vorgabe der Entscheidung 5 Option B (15.12.2026). */
export const ERWARTET = Object.freeze({
  original: Object.freeze({ feld: "vergleich", pruefungen: 52, abweichungen: 8, name: "Originalprobe (Vergleichslauf)" }),
  p0r: Object.freeze({ feld: "massgeblich", pruefungen: 55, abweichungen: 0, name: "p0r-Probe (maßgeblich)" }),
});

/** Kanonische Darstellung (Schlüssel sortiert), damit die Reihenfolge der Felder keine Rolle spielt. */
const kanon = (x) => JSON.stringify(x, (_k, w) => (w && typeof w === "object" && !Array.isArray(w)
  ? Object.fromEntries(Object.keys(w).sort().map((k) => [k, w[k]])) : w));
const gleich = (a, b) => kanon(a) === kanon(b);
const kurz = (x) => { const t = kanon(x); return t.length > 160 ? `${t.slice(0, 157)}...` : t; };

export function lesenListe(pfad = LISTE_PFAD) {
  return JSON.parse(readFileSync(pfad, "utf8"));
}

/** Prüft die Liste selbst; wirft bei jeder Unstimmigkeit (eine beschädigte Liste darf nie still etwas freigeben). */
export function pruefeListe(liste) {
  const fehler = (t) => { throw new Error(`Liste erwartete-abweichungen.json: ${t}`); };
  if (!liste || typeof liste !== "object" || liste.format !== 1) fehler("Format 1 erwartet");
  for (const [variante, vorgabe] of Object.entries(ERWARTET)) {
    const teil = liste[vorgabe.feld];
    if (!teil || typeof teil !== "object") fehler(`Abschnitt „${vorgabe.feld}“ fehlt`);
    if (teil.variante !== variante) fehler(`Abschnitt „${vorgabe.feld}“ gehört zu Variante „${teil.variante}“, erwartet „${variante}“`);
    const kenn = teil.kennungen;
    if (!Array.isArray(kenn) || kenn.some((k) => typeof k !== "string") || new Set(kenn).size !== kenn.length) fehler(`${vorgabe.feld}: Kennungen fehlen oder sind doppelt`);
    if (kenn.length !== vorgabe.pruefungen || teil.pruefungen !== vorgabe.pruefungen) fehler(`${vorgabe.feld}: ${kenn.length} Kennungen, vorgegeben sind ${vorgabe.pruefungen} Prüfungen`);
    const abw = teil.abweichungen;
    if (!Array.isArray(abw) || abw.length !== vorgabe.abweichungen) fehler(`${vorgabe.feld}: ${Array.isArray(abw) ? abw.length : "keine"} Abweichungen, vorgegeben sind ${vorgabe.abweichungen}`);
    const ids = new Set();
    for (const a of abw) {
      if (!a || typeof a.kennung !== "string" || !kenn.includes(a.kennung) || ids.has(a.kennung)) fehler(`${vorgabe.feld}: Kennung „${a && a.kennung}“ unbekannt oder doppelt`);
      ids.add(a.kennung);
      if (!("soll" in a) || !("ist" in a) || typeof a.bekannt !== "boolean") fehler(`${a.kennung}: soll, ist oder bekannt fehlen`);
      if (gleich(a.soll, a.ist)) fehler(`${a.kennung}: soll und ist sind gleich, das wäre keine Abweichung`);
    }
  }
  return liste;
}

/**
 * Bewertet ein Ergebnis-JSON.
 * @param {object} ergebnis geparstes lauf-*.json der Probe
 * @param {"original"|"p0r"} variante welche Probe das Ergebnis erzeugt haben soll
 * @param {object} [liste] erwartete Abweichungen (Vorgabe: erwartete-abweichungen.json)
 */
export function bewerte(ergebnis, variante, liste = lesenListe()) {
  const vorgabe = ERWARTET[variante];
  if (!vorgabe) throw new Error(`Variante „${variante}“ unbekannt (original oder p0r)`);
  pruefeListe(liste);
  const teil = liste[vorgabe.feld];
  const b = { variante, name: vorgabe.name, gruen: false, status: "rot", pruefungen: 0, abweichungen: 0,
    zusaetzlich: [], fehlend: [], veraendert: [], fehlendePruefungen: [], unbekanntePruefungen: [], inkonsistent: [], meldungen: [] };
  const rot = (...m) => { b.meldungen.push(...m); };

  const liste_ = ergebnis && !Array.isArray(ergebnis) && typeof ergebnis === "object" ? ergebnis.pruefungen : null;
  if (!Array.isArray(liste_) || liste_.length === 0 || liste_.some((p) => !p || typeof p.id !== "string" || typeof p.ok !== "boolean"
    || typeof p.bekannt !== "boolean" || !("soll" in p) || !("ist" in p))) {
    rot("Ergebnis unlesbar oder unvollständig (Feld „pruefungen“ mit id, soll, ist, ok, bekannt je Prüfung erwartet): erneut untersuchen.");
    return b;
  }
  b.pruefungen = liste_.length;

  const nachId = new Map();
  for (const p of liste_) {
    if (nachId.has(p.id)) rot(`Kennung ${p.id} kommt mehrfach vor: erneut untersuchen.`);
    else nachId.set(p.id, p);
  }
  const bekannt = new Set(teil.kennungen);
  b.fehlendePruefungen = teil.kennungen.filter((k) => !nachId.has(k));
  b.unbekanntePruefungen = [...nachId.keys()].filter((k) => !bekannt.has(k));
  if (b.fehlendePruefungen.length) rot(`Prüfung(en) fehlen im Ergebnis: ${b.fehlendePruefungen.join(", ")}. Entweder wurde die Probe verändert oder ein Lauf kam nicht bis zum Ende: erneut untersuchen.`);
  if (b.unbekanntePruefungen.length) rot(`Unbekannte Prüfung(en) im Ergebnis: ${b.unbekanntePruefungen.join(", ")}. Gehört das Ergebnis zur anderen Probe oder wurde die Probe erweitert (dann Liste und Test bewusst anpassen)? erneut untersuchen.`);

  /* Wirkliche Abweichung = soll ungleich ist; das Feld ok muss damit übereinstimmen. */
  const abweichend = [];
  for (const p of nachId.values()) {
    const wirklich = !gleich(p.soll, p.ist);
    if (wirklich !== !p.ok) { b.inkonsistent.push(p.id); }
    if (wirklich) abweichend.push(p);
  }
  if (b.inkonsistent.length) rot(`Ergebnis widerspricht sich bei ${b.inkonsistent.join(", ")} (ok passt nicht zu soll/ist): erneut untersuchen.`);
  b.abweichungen = abweichend.length;

  const erwartet = new Map(teil.abweichungen.map((a) => [a.kennung, a]));
  for (const p of abweichend) {
    const e = erwartet.get(p.id);
    if (!e) { b.zusaetzlich.push(p.id); continue; }
    if (!gleich(p.soll, e.soll) || !gleich(p.ist, e.ist) || p.bekannt !== e.bekannt) {
      b.veraendert.push({ kennung: p.id, erwartet: { soll: e.soll, ist: e.ist, bekannt: e.bekannt }, tatsaechlich: { soll: p.soll, ist: p.ist, bekannt: p.bekannt } });
    }
  }
  for (const e of teil.abweichungen) {
    const p = nachId.get(e.kennung);
    if (p && gleich(p.soll, p.ist)) b.fehlend.push(e.kennung);
  }
  if (b.zusaetzlich.length) rot(`Zusätzliche Abweichung(en), nicht dokumentiert: ${b.zusaetzlich.join(", ")}: erneut untersuchen.`);
  if (b.fehlend.length) rot(`Dokumentierte Abweichung(en) traten nicht auf: ${b.fehlend.join(", ")}. Das Produkt oder die Probe hat sich verändert: erneut untersuchen.`);
  for (const v of b.veraendert) {
    rot(`Abweichung ${v.kennung} hat einen anderen Befund als dokumentiert (dokumentiert: erwartet ${kurz(v.erwartet.soll)}, Befund ${kurz(v.erwartet.ist)}; jetzt: erwartet ${kurz(v.tatsaechlich.soll)}, Befund ${kurz(v.tatsaechlich.ist)}): erneut untersuchen.`);
  }

  if (b.meldungen.length === 0) {
    b.gruen = true;
    if (variante === "p0r") { b.status = `${b.pruefungen}/${b.pruefungen}`; b.meldungen.push(`${vorgabe.name}: ${b.status} Prüfungen wie erwartet, 0 Abweichungen.`); }
    else {
      b.status = "wie dokumentiert";
      b.meldungen.push(`${vorgabe.name}: ${b.pruefungen} Prüfungen, genau die ${b.abweichungen} dokumentierten Abweichungen (${teil.abweichungen.map((a) => a.kennung).join(", ")}) mit dem dokumentierten Befund: wie dokumentiert.`);
    }
  }
  return b;
}

function hauptprogramm(argv) {
  const [variante, datei, ...rest] = argv;
  const aufruf = "Aufruf: node werkzeug/wiederherstellungsprobe/abgrenzung.mjs <original|p0r> <Ergebnis.json>";
  if (!variante || !datei || rest.length || !ERWARTET[variante]) { console.error(aufruf); return 2; }
  let ergebnis;
  try { ergebnis = JSON.parse(readFileSync(datei, "utf8")); } catch (e) { console.error(`Ergebnisdatei nicht lesbar: ${e.message}\n${aufruf}`); return 2; }
  let b;
  try { b = bewerte(ergebnis, variante); } catch (e) { console.error(String(e.message || e)); return 2; }
  for (const m of b.meldungen) console.log(m);
  console.log(`${b.gruen ? "GRUEN" : "ROT"} (${b.name}): ${b.status}`);
  return b.gruen ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = hauptprogramm(process.argv.slice(2));
