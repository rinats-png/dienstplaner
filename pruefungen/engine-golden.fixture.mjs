/* WP-I12 — Fixture und Messung für den Verhaltensvergleich der Planrechnung.
   Die Golden-Datei (fixtures/engine-golden.json) wurde mit der Fassung VOR der Extraktion
   (bda8b68, src/lib/fachlogik.js) erzeugt; der Test rechnet mit der heutigen Fassung nach.
   Feste Uhr und festes Zufallsmuster machen Betrieb und Ergebnis wiederholbar.
   17.12.2026, Monatssoll nach Arbeitszeit- und Schichtmodell (Betreiberentscheidung Planer Nr. 3; server/lib/monatssoll.mjs): Die Rechnung
   des Solls hat sich bewusst geändert — Personen mit Schichtfolge haben ihr Soll an den Diensttagen der Folge (Wochenstunden durch die
   mittleren Arbeitstage der Folge je Woche) statt pauschal Montag bis Freitag. Neu aufgenommen sind deshalb in den drei Demobetrieben
   genau `soll`, `sollWerte`, `konto` und `kontoWerte` (z. B. Sicherheit November 2026: 159,6 h → 171,9 h, Konto entsprechend niedriger);
   Befunde, Besetzung, personTag, ist, Nachttage, Fachkraft, Verteilung und Kennzahlen sind bit-gleich geblieben, der leere Betrieb
   ganz. Personen ohne Modell rechnen auf den Cent wie zuvor (pruefungen/intelligence-planer-monatssoll.test.js, Gruppe 1).
   17.12.2026, Abwesenheitsgutschrift nach dem gemeinsamen Arbeitszeitmodell (Betreiberentscheidung 15.12.2026; gutschriftTag in
   server/lib/monatssoll.mjs): Bezahlte Abwesenheit schreibt in der Schichtfolge das Tagessoll des Tags gut (Wochenstunden durch die
   Arbeitstage der Folge je Woche) statt pauschal Wochenstunden / 5 je Plantag, am Feiertag ohne Soll nichts (keine Doppelgutschrift).
   Neu aufgenommen sind deshalb in den drei Demobetrieben genau `ist`, `konto` und `kontoWerte` (z. B. Sicherheit, sechste Person,
   Teilzeit mit Quote: Konto −39 → −23,3; Produktion: 91,2 → 100,7); `soll`, `sollWerte`, Befunde, Besetzung, personTag, Nachttage,
   Fachkraft, Verteilung und Kennzahlen sind bit-gleich geblieben, der leere Betrieb ganz
   (Regeln und Zahlen: pruefungen/intelligence-soll-gutschrift.test.js).
   29.12.2026, PB-36-11 (explizite Qualifikationsgrundlage in src/lib/fachlogik.js): `baueMandant()` nutzt keinen
   §-34a-Bundesrecht-Fallback mehr. `Sachkunde §34a` (demo1) trägt weiterhin ausdrücklich `ebene: "bund"`,
   `bezug: "taetigkeit"`, `grundlage: "§ 34a Abs. 1a GewO"` (danger/sperrt); `Staplerschein` (demo3) trägt wie
   server/lib/branchen.mjs `ebene: "betrieb"`, `bezug: "taetigkeit"`, `grundlage: "DGUV Vorschrift 68, DGUV Grundsatz
   308-001 — Beauftragung durch den Betrieb, Unterweisung jährlich"`. Dadurch ändert sich ausschließlich
   `demo3-produktion`: `sperre` bleibt 23 (jetzt `warn` statt fälschlich `danger`), `schwer` 23→0, `regelsatz` 1→2
   (Info `sperreOhneGesetz`), `befunde` 144→145 und `pruefen.sha`. Leerbetrieb, demo1 und demo2 sind bit-gleich. */
import { createHash } from "node:crypto";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";

export const FEST = "2026-11-06T10:00:00.000Z";
export const VON = "2026-11-01";
export const BIS = "2026-11-30";
export const MONAT = "2026-11";

export function zufall(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);

/** Alle Betriebe der Fixture: der leere Betrieb (leerbetrieb.mjs) und die drei Demobetriebe (fachlogik). */
export function betriebe(F) {
  const leer = baueLeerenBetrieb({ name: "Leerer Testbetrieb", branche: "pflege", email: "x@example.org", land: "HE", raum: "m-leer" }).mandanten[0];
  const demo = F.startbestand().mandanten;
  return [["leer", leer], ...demo.map((m, i) => [`demo${i + 1}-${m.branche}`, m])];
}

/** Misst die Planrechnung eines Betriebs: Zählwerte und Prüfsummen. */
export function messen(F, m) {
  const tage = []; for (let i = 1; i <= 30; i++) tage.push(`${MONAT}-${String(i).padStart(2, "0")}`);
  const bef = F.pruefen(m, VON, BIS);
  const arten = {}; for (const b of bef) arten[b.art] = (arten[b.art] || 0) + 1;
  const bes = tage.map((d) => F.besetzung(m, d));
  const pt = m.personen.map((p) => tage.map((d) => F.personTag(m, p, d)));
  const soll = m.personen.map((p) => F.sollStunden(m, p, MONAT));
  const ist = m.personen.map((p) => F.istStunden(m, p, MONAT));
  /* ANW-T01-1: Die Golden-Datei pinnt die Monatsend-Rechnung (heute kontoPrognose). stundenkonto rechnet seither nur bis
     heute (der festen Uhr, 06.11.) und hat eigene Prüfungen (anw-t01-1-stundenkonto.test.js). Ohne Kontobeginn gleich. */
  const konto = m.personen.map((p) => (F.kontoPrognose || F.stundenkonto)(m, p, MONAT));
  const nacht = m.personen.slice(0, 12).map((p) => F.nachtTageImJahr(m, p, 2026));
  const fk = tage.slice(0, 10).map((d) => m.dienstarten.map((da) => F.fachkraftLage(m, d, da.id)));
  return {
    personen: m.personen.length, dienstarten: m.dienstarten.length,
    pruefen: { anzahl: bef.length, arten, sha: sha(bef) },
    besetzung: sha(bes), personTag: sha(pt), soll: sha(soll), ist: sha(ist), konto: sha(konto), nachtTage: sha(nacht),
    kontoWerte: konto.slice(0, 6), sollWerte: soll.slice(0, 6),
    fachkraft: sha(fk), verteilung: sha(F.verteilung(m, MONAT)),
    kennzahlen: (() => { try { return F.planKennzahlen(m, VON, BIS); } catch (e) { return { fehler: String(e && e.message).slice(0, 80) }; } })(),
  };
}
