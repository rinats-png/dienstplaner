/* WP-I12a — Messung für den Verhaltensvergleich von hindernisBefunde, ersatzVorschlaege, nachtJahr und
   verfuegbarFuer. Die Golden-Datei (fixtures/engine-einsatz-golden.json) wurde mit der Fassung VOR der Extraktion
   (src/lib/fachlogik.js im Stand 38fc7d0, Funktionen noch dort) erzeugt; der Test rechnet mit der heutigen Fassung
   nach. Bewusste Abweichung (Befund 8, „nicht im Schichtdienst“) nimmt w2-nachtrag.mjs vor dem Vergleich zurück. 17.12.2026: Das Golden der drei Demobetriebe ist nach der Demo-Vorlage mit gesetzlichen Pausen (Dienstpausen je Dienstart, Nordwacht 41→38 Wochenstunden; src/lib/fachlogik.js) neu aufgenommen — geändert hat sich die EINGABE (Demodaten), nicht die Rechnung: Sicherheit Befunde, Kandidaten (1090→1085) und Nachtjahr; Pflege und Produktion nur die Ersatzvorschläge (Netto-Stunden); der leere Betrieb blieb bit-gleich. Feste Uhr und festes Zufallsmuster: siehe engine-golden.fixture.mjs.
   17.12.2026, Monatssoll nach Arbeitszeit- und Schichtmodell (Betreiberentscheidung Planer Nr. 3; server/lib/monatssoll.mjs): Die Rechnung
   des Solls hat sich bewusst geändert (Soll an den Diensttagen der Schichtfolge statt pauschal Montag bis Freitag). Das Stundenkonto
   geht in Punkte und Gründe der Ersatzvorschläge ein; neu aufgenommen ist deshalb in den drei Demobetrieben genau die Prüfsumme
   `ersatzVorschlaege.sha` — Zahl der Aufrufe und der Kandidaten, hindernisBefunde, nachtJahr und verfuegbarFuer sind bit-gleich
   geblieben, der leere Betrieb ganz.
   17.12.2026, Abwesenheitsgutschrift nach dem gemeinsamen Arbeitszeitmodell (Betreiberentscheidung 15.12.2026; gutschriftTag in
   server/lib/monatssoll.mjs): Bezahlte Abwesenheit schreibt in der Schichtfolge das Tagessoll des Tags gut statt pauschal
   Wochenstunden / 5, am Feiertag ohne Soll nichts. Damit ändern sich Ist und Stundenkonto der Personen mit Abwesenheit, und das Konto
   geht in Punkte und Gründe der Ersatzvorschläge ein: neu aufgenommen ist in den drei Demobetrieben wieder genau die Prüfsumme
   `ersatzVorschlaege.sha` — Zahl der Aufrufe und der Kandidaten, hindernisBefunde, nachtJahr und verfuegbarFuer sind bit-gleich
   geblieben, der leere Betrieb ganz.
   29.12.2026, PB-36-11 (explizite Qualifikationsgrundlage in src/lib/fachlogik.js): `Staplerschein` (demo3) wird nicht mehr
   fälschlich als Bundesrecht (§ 34a GewO) eingestuft, sondern wie server/lib/branchen.mjs als betriebliche Festlegung
   (DGUV Vorschrift 68 / Grundsatz 308-001). Neu aufgenommen sind in `demo3-produktion` genau `hindernisBefunde.sha`
   (210/196 unverändert) und `ersatzVorschlaege.sha` (15/300 unverändert); Leerbetrieb, demo1 und demo2 sind bit-gleich. */
import { createHash } from "node:crypto";
import { ersatzOhneW2Nachtrag } from "./w2-nachtrag.mjs";

const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
const TAGE = ["2026-11-02", "2026-11-05", "2026-11-09", "2026-11-14", "2026-11-17", "2026-11-22", "2026-11-28"];

/** Misst die Funktionen auf einem Betrieb. `F` ist ein Modul mit diesen Funktionen (alt oder neu). */
export function messenEinsatz(F, m) {
  const personen = m.personen.filter((_, i) => i % 5 === 0).slice(0, 18);
  const hb = [];
  for (const p of personen) for (const d of TAGE) for (const da of m.dienstarten.slice(0, 5)) {
    hb.push(F.hindernisBefunde(m, p, d, da).map((b) => [b.stufe, b.text, b.quelle, b.art, b.regel, b.sperrt, b.regelId ?? null]));
  }
  const ev = [];
  for (const d of TAGE.slice(0, 5)) for (const da of m.dienstarten.slice(0, 5))
    ev.push(ersatzOhneW2Nachtrag(m, F.ersatzVorschlaege(m, d, da.id)).map((k) => [k.person.id, k.punkte, k.gruende, k.hindernisse, k.moeglich]));
  const nj = personen.map((p) => F.nachtJahr(m, p, 2026));
  const vf = [];
  for (const p of personen) for (const d of TAGE) for (const da of m.dienstarten) vf.push(F.verfuegbarFuer(p, d, da));
  return {
    personen: m.personen.length,
    hindernisBefunde: { anzahl: hb.length, mitBefund: hb.filter((x) => x.length).length, sha: sha(hb) },
    ersatzVorschlaege: { anzahl: ev.length, kandidaten: ev.reduce((a, x) => a + x.length, 0), sha: sha(ev) },
    nachtJahr: sha(nj), verfuegbarFuer: sha(vf),
  };
}
