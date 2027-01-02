/* ==========================================================================
   WP-27 — AUSWERTUNG FÜR DEN BETRIEBSRAT: nur Aggregate, Mindestgruppe k = 5

   Der Betriebsrat (audit.view) bekommt aus dem vollständigen Bestand Summen je
   Monat und Einheit: Dienste, Nachtdienste, Sonntagsdienste, lange Dienste,
   Ruhezeit unter 11 Stunden, bestätigte Ist-Stunden. Unter fünf Personen keine
   Zahlen; ist eine Einheit gesperrt, auch die Gesamtzeile des Monats.
   k = 5 seit 2026-11-29 (Betreiberentscheidung P1, server/lib/kleingruppe.mjs),
   vorher 3: die Fixtures sind entsprechend vergrößert (k − 1 unterdrückt, k
   angezeigt), die Grenze selbst prüft „Mindestgruppe k = 5“ unten.
   Personen werden nie genannt. Andere Rollen bekommen das Feld nicht; mitgeschickt
   wird es nie gespeichert.

   Aufruf: npx vitest run pruefungen/br-auswertung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { appQuelle } from "./app-quelle.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import { bestandFuerRolle, zusammenfuehren, MATRIX } from "../server/lib/rechte.mjs";
import { betriebsratAuswertung, auswertungHolen, auswertungenVergessen, auswertungStatistik, istSchluessel, aggSchluessel, BR_MINDESTGRUPPE, BR_HAEPPCHEN_MS, BR_NEUBERECHNUNG_MS, BR_MAX_GLEICHZEITIG } from "../server/lib/br-auswertung.mjs";
import { istStunden, sollStunden } from "../server/lib/engine/plan.mjs";
import { median, urteil } from "./laufzeitmessung.mjs";
import { unterRaumsperre } from "../server/lib/raumsperre.mjs";
import { aufbauen } from "./hilfen/szenario.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { istZeitFuer } from "../src/istdaten.js";
import { csvFeld, csvText } from "../src/csvfeld.js";

const HEUTE = heuteBerlin();
const tag = (n) => tagePlus(HEUTE, n);
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `NAME-${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", zugehoerigkeit: einheit === "ALLE" ? [] : [{ ab: "2020-01-01", einheitId: einheit }], ...extra });
const GROSS = ["g1", "g2", "g3", "g4", "g5"], KLEIN = ["k1", "k2", "k3", "k4"];
const bestand = () => ({ version: 1, stand: 7, mandanten: [{ id: "m1", name: "Haus",
  einheiten: [{ id: "gross", versatzTage: 0 }, { id: "klein", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 },
    { id: "L", name: "Lang", start: "07:00", ende: "19:00", pause: 30 }],
  zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] }, anker: "2026-01-05", einstellungen: { ruhezeit: 11 },
  /* k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3: „gross“ 3 → 5 Personen (k), „klein“ 2 → 4 Personen (k − 1). */
  personen: [...GROSS.map((id) => person(id, "mitarbeiter", "gross")), ...KLEIN.map((id) => person(id, "mitarbeiter", "klein")),
    person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE"), person("r1", "betriebsrat", "ALLE")],
  abweichungen: { [`g1|${tag(-3)}`]: "N", [`g2|${tag(-3)}`]: "L", [`g3|${tag(-10)}`]: "F" },
  erfassung: { [`g3|${tag(-10)}`]: { start: "06:00", ende: "15:00", bestaetigt: true } },
  nachrichten: [], anfragen: [], abwesenheiten: [], bestaetigungen: [] }] });
const SITZ = { BR: { rolle: "betriebsrat", person: "r1", betrieb: 0 }, PL: { rolle: "planer", person: "p1", betrieb: 0 },
  LT: { rolle: "leitung", person: "l1", betrieb: 0 }, MA: { rolle: "mitarbeiter", person: "g1", betrieb: 0 },
  SV: { rolle: "subplaner", person: "g1", betrieb: 0 } };

/** Eine Ablage im Speicher wie server/lib/ablage.mjs (get/setJSON/setJSONWennNeu atomar/list/delete), mit Zählern;
    `raeume`: Räume, deren Kern (kern:<raum>) besteht. */
const testAblage = (raeume = []) => {
  const daten = new Map(raeume.map((r) => [`kern:${r}`, { raum: r }]));
  const zaehler = { list: 0, delete: 0, schreiben: 0 };
  const kopie = (v) => JSON.parse(JSON.stringify(v));
  return { daten, zaehler,
    get: async (k) => (daten.has(k) ? kopie(daten.get(k)) : null),
    setJSON: async (k, v) => { zaehler.schreiben++; daten.set(k, kopie(v)); },
    setJSONWennNeu: async (k, v) => { zaehler.schreiben++; if (daten.has(k)) return false; daten.set(k, kopie(v)); return true; },
    list: async ({ prefix }) => { zaehler.list++; return { blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
    delete: async (k) => { zaehler.delete++; daten.delete(k); } };
};

describe("die Auswertung selbst", () => {
  const a = betriebsratAuswertung(bestand().mandanten[0], HEUTE);
  const zeile = (monat, eid) => a.zeilen.find((z) => z.monat === monat && z.einheitId === eid);
  it("Mindestgruppe: die Einheit mit vier Personen (k − 1) ohne Zahlen", () => {   // k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3 (zwei Personen)
    const z = zeile(HEUTE.slice(0, 7), "klein");
    expect(z).toEqual({ monat: HEUTE.slice(0, 7), einheitId: "klein", personen: `<${BR_MINDESTGRUPPE}`, gesperrt: true });
  });
  it("Zweitsperre: ist eine Einheit gesperrt, fehlt auch die Gesamtzeile des Monats", () => {
    expect(zeile(HEUTE.slice(0, 7), null)).toMatchObject({ gesperrt: true });
    expect(zeile(HEUTE.slice(0, 7), null).dienste).toBeUndefined();
  });
  it("die große Einheit: Summen, Nacht und lange Dienste aus dem Plan; das Ist einer einzelnen Person bleibt verborgen", () => {
    const monat = tag(-3).slice(0, 7);
    const z = zeile(monat, "gross");
    expect(z.gesperrt).toBe(false);
    expect(z.personen).toBe(5);                                            // k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3
    expect(z.nachtdienste).toBeGreaterThanOrEqual(1);
    expect(z.langeDienste).toBeGreaterThanOrEqual(1);
    expect(z.istErfasst).toBeNull();
    expect(z.istStunden).toBeNull();
  });
  it("keine Person, kein Name, keine Kennung", () => {
    expect(JSON.stringify(a)).not.toMatch(/NAME-|"g1"|"k1"|"r1"/);
  });
});

/* Review F1: Das Ist zählt nur, wer bestätigt hat — eine eigene Mindestgruppe, eine Wartezeit, eine Zweitsperre. */
describe("Ist-Zeiten: Mindestgruppe der Beitragenden, Wartezeit, Zweitsperre (F1)", () => {
  const TAG = "2026-05-12";                                                // ein Dienstag im Mai 2026
  const SPAET = "2026-06-20";                                              // Frist zum Nachbestätigen (14 Tage) nach Monatsende vorbei
  const FRUEH = "2026-06-05";                                              // Monat vorbei, Frist läuft noch
  const mit = (bestaetigt, { zweiteEinheit = 0, zweiteBestaetigt = 0 } = {}) => {
    const personen = [], erfassung = {};
    const neu = (pre, n, b, einheit) => {
      for (let i = 0; i < n; i++) {
        personen.push(person(`${pre}${i}`, "mitarbeiter", einheit));
        if (i < b) erfassung[`${pre}${i}|${TAG}`] = { start: "06:00", ende: "15:00", bestaetigt: true };
      }
    };
    neu("a", 6, bestaetigt, "A");                                          // k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3: A 4 → 6 Personen
    if (zweiteEinheit) neu("b", zweiteEinheit, zweiteBestaetigt, "B");
    return { id: "m1", name: "Haus", einheiten: [{ id: "A", versatzTage: 0 }, { id: "B", versatzTage: 0 }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] }, anker: "2026-01-05", einstellungen: {},
      personen, abweichungen: {}, erfassung, abwesenheiten: [], nachrichten: [], anfragen: [], bestaetigungen: [] };
  };
  const z = (m, heute, eid) => betriebsratAuswertung(m, heute).zeilen.find((r) => r.monat === "2026-05" && r.einheitId === eid);

  it("eine Einheit mit 6 Personen, nur eine bestätigt: kein Ist (vorher: 8,5 Stunden einer Person)", () => {
    const r = z(mit(1), SPAET, "A");
    expect(r.personen).toBe(6);
    expect(r.gesperrt).toBe(false);
    expect(r.istStunden).toBeNull();
    expect(r.istErfasst).toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/8\.5|8,5/);
  });
  /* k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3: Grenze 4/5 statt 2/3 Beitragende; 5 × 8,5 h = 42,5 h. */
  it("vier bestätigt (k − 1): weiter kein Ist; fünf (k): die Summe", () => {
    expect(z(mit(4), SPAET, "A").istStunden).toBeNull();
    expect(z(mit(4), SPAET, "A").istErfasst).toBeNull();
    const r = z(mit(5), SPAET, "A");
    expect(r.istErfasst).toBe(5);
    expect(r.istStunden).toBe(42.5);
  });
  it("vor Ablauf der Frist zum Nachbestätigen: kein Ist, auch mit fünf Beitragenden", () => {
    expect(z(mit(5), FRUEH, "A").istStunden).toBeNull();
    expect(z(mit(5), "2026-05-20", "A").istStunden).toBeNull();            // Monat noch nicht abgeschlossen
    expect(z(mit(5), SPAET, "A").istStunden).toBe(42.5);
  });
  it("Differenzbildung: zwei Stände vor Ablauf der Frist (vorher fünf, nachher sechs Bestätigungen) ergeben dieselbe Ausgabe", () => {
    const a = JSON.stringify(betriebsratAuswertung(mit(5), FRUEH));
    const b = JSON.stringify(betriebsratAuswertung(mit(6), FRUEH));
    expect(b).toBe(a);                                                     // die sechste Person ist nicht als Unterschied sichtbar
  });
  it("Zweitsperre für das Ist: trägt eine Einheit mit 1 bis k − 1 Personen bei, fällt auch das Ist der Gesamtzeile weg", () => {
    const m = mit(5, { zweiteEinheit: 5, zweiteBestaetigt: 4 });           // B: Plan mit 5 Personen (frei), Ist von 4 (unter k)
    expect(z(m, SPAET, "A").istStunden).toBe(42.5);
    expect(z(m, SPAET, "B").gesperrt).toBe(false);
    expect(z(m, SPAET, "B").istStunden).toBeNull();
    const gesamt = z(m, SPAET, null);
    expect(gesamt.gesperrt).toBe(false);
    expect(gesamt.istStunden).toBeNull();                                  // sonst Gesamt minus A = B
    expect(gesamt.istErfasst).toBeNull();
  });
  it("beide Einheiten mit je fünf Beitragenden: die Gesamtzeile zeigt die Summe", () => {
    const m = mit(5, { zweiteEinheit: 5, zweiteBestaetigt: 5 });
    expect(z(m, SPAET, null).istStunden).toBe(85);                         // 2 × 42,5
    expect(z(m, SPAET, null).istErfasst).toBe(10);
  });
  it("eine Einheit ganz ohne Ist sperrt die Gesamtzeile nicht", () => {
    const m = mit(5, { zweiteEinheit: 5, zweiteBestaetigt: 0 });
    expect(z(m, SPAET, null).istStunden).toBe(42.5);
  });
});

/* Review F2 + N1: Schlüssel Raum + Tag; im Mindestabstand neu; unter Schreiblast fertig. */
describe("Hintergrundrechnung: Raum + Tag, Mindestabstand, Schreiblast (F2, N1)", () => {
  const warte = async (a) => {
    for (let i = 0; i < 400; i++) {
      const r = auswertungHolen(a);
      if (r.fertig) return r;
      await new Promise((w) => setTimeout(w, 5));
    }
    throw new Error("nicht fertig");
  };
  const mandant = (namen) => { const b = bestand().mandanten[0]; b.personen = b.personen.filter((p) => !namen.includes(p.id)); return b; };
  beforeEach(() => auswertungenVergessen());

  it("der erste Abruf blockiert nicht: noch nicht fertig, dann fertig, mit Zeitstempel", async () => {
    const a = { raum: "raum-a", heute: HEUTE, mandant: bestand().mandanten[0] };
    expect(auswertungHolen(a).fertig).toBe(false);
    const r = await warte(a);
    expect(r.wert.zeilen.length).toBeGreaterThan(0);
    expect(new Date(r.berechnetUm).getTime()).toBeGreaterThan(Date.now() - 60000);
  });
  it("zwei Räume mit gleicher Betriebskennung und gleichem Tag teilen nie ein Ergebnis", async () => {
    const voll = { raum: "raum-1", heute: HEUTE, mandant: bestand().mandanten[0] };
    const anders = { raum: "raum-2", heute: HEUTE, mandant: mandant(GROSS) };   // gleiche id „m1“, andere Leute
    const a = (await warte(voll)).wert;
    const b = (await warte(anders)).wert;
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    expect(a.zeilen.some((z) => z.einheitId === "gross" && !z.gesperrt)).toBe(true);
    expect(b.zeilen.some((z) => z.einheitId === "gross" && !z.gesperrt)).toBe(false);
    expect(auswertungHolen(voll)).toMatchObject({ fertig: true });          // jeder Raum behält seins
  });
  it("innerhalb des Mindestabstands liefert ein anderer Stand das letzte Ergebnis — kein neuer Lauf", async () => {
    const t0 = Date.now();
    const alt = { raum: "raum-3", heute: HEUTE, mandant: bestand().mandanten[0], jetzt: t0 };
    const a = (await warte(alt)).wert;
    const gestartet = auswertungStatistik().gestartet;
    const neu = { raum: "raum-3", heute: HEUTE, mandant: mandant(GROSS), jetzt: t0 + BR_NEUBERECHNUNG_MS - 1000 };
    const r = auswertungHolen(neu);
    expect(r.fertig).toBe(true);
    expect(JSON.stringify(r.wert)).toBe(JSON.stringify(a));
    expect(auswertungStatistik().gestartet).toBe(gestartet);
  });
  it("nach dem Mindestabstand wird neu gerechnet; bis dahin gilt das letzte Ergebnis (nie „wird berechnet“)", async () => {
    const alt = { raum: "raum-4", heute: HEUTE, mandant: bestand().mandanten[0] };
    const a = (await warte(alt)).wert;
    const spaeter = { raum: "raum-4", heute: HEUTE, mandant: mandant(GROSS), jetzt: Date.now() + BR_NEUBERECHNUNG_MS + 1000 };
    const r1 = auswertungHolen(spaeter);
    expect(r1.fertig).toBe(true);                                           // das alte Ergebnis, sofort
    expect(JSON.stringify(r1.wert)).toBe(JSON.stringify(a));
    for (let i = 0; i < 400 && auswertungHolen(spaeter).berechnetUm === r1.berechnetUm; i++) await new Promise((w) => setTimeout(w, 5));
    expect(auswertungHolen(spaeter).berechnetUm).not.toBe(r1.berechnetUm);
    expect(JSON.stringify(auswertungHolen(spaeter).wert)).not.toBe(JSON.stringify(a));
  });
  it("ein anderer Tag ist ein neuer Eintrag, der Vortag desselben Raums wird verworfen", async () => {
    const m = bestand().mandanten[0];
    await warte({ raum: "raum-5", heute: HEUTE, mandant: m });
    const morgen = { raum: "raum-5", heute: tag(1), mandant: m };
    expect(auswertungHolen(morgen).fertig).toBe(false);
    await warte(morgen);
    expect(auswertungHolen({ raum: "raum-5", heute: HEUTE, mandant: m, jetzt: 0 }).fertig).toBe(false);
  });
  it("ohne Raum wird nichts gemerkt", () => {
    expect(auswertungHolen({ raum: "", heute: HEUTE, mandant: bestand().mandanten[0] }).fertig).toBe(false);
  });
  it("Quelltext: kein Schlüssel aus Betriebskennung und m.stand, der Stand der Ablage ist kein Schlüssel", () => {
    const q = readFileSync(path.join(process.cwd(), "server/lib/br-auswertung.mjs"), "utf8");
    expect(q).not.toMatch(/m\.stand|m && m\.stand/);
    expect(q).toMatch(/const schluesselVon = \(raum, betrieb, tag\)/);        // K1: der Betrieb steht im Schlüssel
  });

  /* Review N1: Schreiblast. Der Stand wechselt bei jedem Abruf (jeder Schreibvorgang macht einen neuen). */
  it("unter Schreiblast: trotz Standwechsel bei jedem Abruf wird das Ergebnis fertig — mit genau einem Lauf", async () => {
    const personen = [];
    for (let i = 0; i < 600; i++) personen.push(person(`w${i}`, "mitarbeiter", `e${i % 6}`));
    const m = { ...bestand().mandanten[0], einheiten: Array.from({ length: 6 }, (_, i) => ({ id: `e${i}`, versatzTage: 0 })), personen };
    let stand = 0, fertig = null, abrufe = 0;
    const t0 = performance.now();
    while (!fertig && performance.now() - t0 < 60000) {
      stand++; abrufe++;
      const r = auswertungHolen({ raum: "last", stand, heute: HEUTE, mandant: { ...m } });   // jeder Abruf: neuer Stand, neues Objekt
      if (r.fertig) fertig = r;
      else await new Promise((w) => setTimeout(w, 10));
    }
    expect(fertig, `nach ${abrufe} Abrufen nicht fertig`).toBeTruthy();
    expect(auswertungStatistik().gestartet).toBe(1);                       // nicht je Stand ein Lauf (CPU-Bindung)
    expect(abrufe).toBeGreaterThan(5);
  }, 90000);
  it("viele Räume gleichzeitig: höchstens BR_MAX_GLEICHZEITIG Rechnungen laufen", async () => {
    /* ein Betrieb, dessen Rechnung länger dauert als die Schleife (sonst wären kleine Läufe schon fertig) */
    const personen = [];
    for (let i = 0; i < 600; i++) personen.push(person(`v${i}`, "mitarbeiter", `e${i % 6}`));
    const m = { ...bestand().mandanten[0], einheiten: Array.from({ length: 6 }, (_, i) => ({ id: `e${i}`, versatzTage: 0 })), personen };
    for (let i = 0; i < 12; i++) auswertungHolen({ raum: `viele-${i}`, heute: HEUTE, mandant: m });
    expect(auswertungStatistik().laeuft).toBeLessThanOrEqual(BR_MAX_GLEICHZEITIG);
    expect(auswertungStatistik().gestartet).toBeLessThanOrEqual(BR_MAX_GLEICHZEITIG);
    for (let i = 0; i < 2000 && auswertungStatistik().laeuft > 0; i++) await new Promise((w) => setTimeout(w, 5));   // nichts in den nächsten Test mitnehmen
  }, 90000);
});

/* Restpunkt N1(3): Ist nach Fristende einfrieren — keine Differenz aus zwei Ausgaben. */
describe("Ist nach der Frist: eingefroren, Korrekturen nur ausgewiesen", () => {
  const SPAET = "2026-06-20";
  /* k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3: 6 Personen, 5 bestätigt (vorher 4 und 3); 5 × 8,5 h = 42,5 h. */
  const mitErfassung = (stunden) => {
    const personen = [], erfassung = {};
    for (let i = 0; i < 6; i++) {
      personen.push(person(`a${i}`, "mitarbeiter", "A"));
      if (i < 5) erfassung[`a${i}|2026-05-12`] = { start: "06:00", ende: i === 0 ? stunden : "15:00", bestaetigt: true };
    }
    return { id: "m1", name: "Haus", einheiten: [{ id: "A", versatzTage: 0 }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] }, anker: "2026-01-05", einstellungen: {}, personen, abweichungen: {}, erfassung,
      abwesenheiten: [], nachrichten: [], anfragen: [], bestaetigungen: [] };
  };
  const warte = async (a) => { for (let i = 0; i < 400; i++) { const r = auswertungHolen(a); if (r.fertig) return r; await new Promise((w) => setTimeout(w, 5)); } throw new Error("nicht fertig"); };
  const zeile = (w) => w.zeilen.find((r) => r.monat === "2026-05" && r.einheitId === "A");
  beforeEach(() => auswertungenVergessen());

  it("die Planung korrigiert eine bestätigte Zeit nach der Frist: die Ausgabe bleibt, mit Hinweis ohne Zahl", async () => {
    const jetzt = Date.now();
    const erste = zeile((await warte({ raum: "frost", heute: SPAET, mandant: mitErfassung("15:00"), jetzt })).wert);
    expect(erste.istStunden).toBe(42.5);
    const spaeter = { raum: "frost", heute: SPAET, mandant: mitErfassung("17:00"), jetzt: jetzt + BR_NEUBERECHNUNG_MS + 1000 };
    const zweite = auswertungHolen(spaeter);
    for (let i = 0; i < 400 && auswertungHolen({ ...spaeter, jetzt }).berechnetUm === zweite.berechnetUm; i++) await new Promise((w) => setTimeout(w, 5));
    const z2 = zeile(auswertungHolen({ ...spaeter, jetzt }).wert);
    expect(zweite.fertig).toBe(true);
    expect(z2.istStunden).toBe(42.5);                                      // nicht 44,5: keine Differenz von 2 Stunden
    expect(z2.istErfasst).toBe(5);
    expect(z2.istKorrigiert).toBe(true);
    expect(erste.istKorrigiert).toBeUndefined();
  });
  it("ohne Korrektur kein Hinweis", async () => {
    const jetzt = Date.now();
    expect(zeile((await warte({ raum: "ruhig", heute: SPAET, mandant: mitErfassung("15:00"), jetzt })).wert).istStunden).toBe(42.5);   // das Ist steht wirklich da
    const erst = auswertungHolen({ raum: "ruhig", heute: SPAET, mandant: mitErfassung("15:00"), jetzt: jetzt + BR_NEUBERECHNUNG_MS + 1000 });
    for (let i = 0; i < 400 && auswertungHolen({ raum: "ruhig", heute: SPAET, mandant: mitErfassung("15:00"), jetzt }).berechnetUm === erst.berechnetUm; i++) await new Promise((w) => setTimeout(w, 5));
    expect(zeile(auswertungHolen({ raum: "ruhig", heute: SPAET, mandant: mitErfassung("15:00") }).wert).istKorrigiert).toBeUndefined();
  });
});

/* Review K1: ein Raum, zwei Betriebe — jedes Ergebnis gehört genau einem Betrieb. */
describe("Mandantentrennung im Zwischenspeicher: zwei Betriebe in einem Raum (K1)", () => {
  const betriebMit = (id, n, einheit) => {
    const personen = [];
    for (let i = 0; i < n; i++) personen.push(person(`${id}-${i}`, "mitarbeiter", einheit));
    return { id, name: `Betrieb ${id}`, einheiten: [{ id: einheit, versatzTage: 0 }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] }, anker: "2026-01-05", einstellungen: {}, personen, abweichungen: {}, erfassung: {},
      abwesenheiten: [], nachrichten: [], anfragen: [], bestaetigungen: [] };
  };
  const warte = async (a) => { for (let i = 0; i < 600; i++) { const r = auswertungHolen(a); if (r.fertig) return r; await new Promise((w) => setTimeout(w, 5)); } throw new Error("nicht fertig"); };
  beforeEach(() => auswertungenVergessen());

  it("Betrieb A (60 Personen) und B (30) im selben Raum und am selben Tag: je eigene Zahlen, nie dasselbe Objekt", async () => {
    const mA = betriebMit("mA", 60, "eA"), mB = betriebMit("mB", 30, "eB");
    const a = await warte({ raum: "gemeinsam", heute: HEUTE, mandant: mA });
    const b = await warte({ raum: "gemeinsam", heute: HEUTE, mandant: mB });
    expect(a.wert).not.toBe(b.wert);
    const gesamt = (w) => w.zeilen.filter((z) => z.einheitId === null && !z.gesperrt).map((z) => z.personen);
    expect(new Set(gesamt(a.wert))).toEqual(new Set([60]));
    expect(new Set(gesamt(b.wert))).toEqual(new Set([30]));
    expect(JSON.stringify(b.wert)).not.toContain("eA");
    expect(JSON.stringify(a.wert)).not.toContain("eB");
    /* und beim zweiten Abruf von A kommt weiter A */
    expect(new Set(gesamt(auswertungHolen({ raum: "gemeinsam", heute: HEUTE, mandant: mA }).wert))).toEqual(new Set([60]));
  });
  it("ein Abruf des anderen Betriebs während der Rechnung startet einen eigenen Lauf (nicht „läuft schon“)", async () => {
    const mA = betriebMit("mA", 400, "eA"), mB = betriebMit("mB", 30, "eB");
    expect(auswertungHolen({ raum: "parallel", heute: HEUTE, mandant: mA }).fertig).toBe(false);
    expect(auswertungHolen({ raum: "parallel", heute: HEUTE, mandant: mB }).fertig).toBe(false);
    expect(auswertungStatistik().gestartet).toBe(2);
    const b = await warte({ raum: "parallel", heute: HEUTE, mandant: mB });
    expect(b.wert.zeilen.find((z) => z.einheitId === null && !z.gesperrt).personen).toBe(30);
    await warte({ raum: "parallel", heute: HEUTE, mandant: mA });
  });
  it("ein Betrieb ohne Kennung bekommt nichts", () => {
    expect(auswertungHolen({ raum: "r", heute: HEUTE, mandant: { ...betriebMit("x", 3, "e"), id: undefined } }).fertig).toBe(false);
    expect(auswertungStatistik().gestartet).toBe(0);
  });
  it("das Eingefrorene gehört ebenfalls zum Betrieb", async () => {
    const SPAET = "2026-06-20";
    /* k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3: 6 Personen, 5 bestätigt (vorher 4 und 3). */
    const mit = (id, stunden) => {
      const m = betriebMit(id, 6, "A");
      for (let i = 0; i < 5; i++) m.erfassung[`${id}-${i}|2026-05-12`] = { start: "06:00", ende: i === 0 ? stunden : "15:00", bestaetigt: true };
      return m;
    };
    const a = await warte({ raum: "frost2", heute: SPAET, mandant: mit("mA", "15:00") });
    const b = await warte({ raum: "frost2", heute: SPAET, mandant: mit("mB", "17:00") });
    const z = (w) => w.zeilen.find((r) => r.monat === "2026-05" && r.einheitId === "A");
    expect(z(a.wert).istStunden).toBe(42.5);                              // 5 × 8,5 h
    expect(z(b.wert).istStunden).toBe(44.5);                              // + 2 h: nicht das eingefrorene Ist des anderen Betriebs
    expect(z(b.wert).istKorrigiert).toBeUndefined();
  });
});

/* Review F1-Rest: Das Eingefrorene überlebt einen Neustart (dauerhaft in der Ablage). */
describe("Ist eingefroren: dauerhaft, ein Neustart ändert die Ausgabe nicht", () => {
  const SPAET = "2026-06-20";
  /* Der Raum besteht (kern:<raum>) — ohne Kern schreibt die Auswertung nichts mehr (Nachtrag B2). */
  const ablageNeu = () => testAblage(["neustart", "laufend", "defekt", "voll", "aufraeumen"]);
  /* k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3: 6 Personen, 5 bestätigt (vorher 4 und 3); 5 × 8,5 h = 42,5 h. */
  const mitErfassung = (stunden, id = "m1") => {
    const personen = [], erfassung = {};
    for (let i = 0; i < 6; i++) {
      personen.push(person(`a${i}`, "mitarbeiter", "A"));
      if (i < 5) erfassung[`a${i}|2026-05-12`] = { start: "06:00", ende: i === 0 ? stunden : "15:00", bestaetigt: true };
    }
    return { id, name: "Haus", einheiten: [{ id: "A", versatzTage: 0 }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] }, anker: "2026-01-05", einstellungen: {}, personen, abweichungen: {}, erfassung,
      abwesenheiten: [], nachrichten: [], anfragen: [], bestaetigungen: [] };
  };
  const warte = async (a) => { for (let i = 0; i < 600; i++) { const r = auswertungHolen(a); if (r.fertig) return r; await new Promise((w) => setTimeout(w, 5)); } throw new Error("nicht fertig"); };
  const zeile = (w) => w.zeilen.find((r) => r.monat === "2026-05" && r.einheitId === "A");
  beforeEach(() => auswertungenVergessen());

  it("Neustart zwischen den Ausgaben: 24 Stunden vorher, 26 Stunden nachher (Korrektur der Einzelperson) — dieselbe Zahl, Hinweis", async () => {
    const ablage = ablageNeu();
    const vorher = zeile((await warte({ raum: "neustart", heute: SPAET, mandant: mitErfassung("15:00"), ablage })).wert);
    expect(vorher.istStunden).toBe(42.5);
    auswertungenVergessen();                                              // der Prozess startet neu: der Speicher ist leer, die Ablage bleibt
    const nachher = zeile((await warte({ raum: "neustart", heute: SPAET, mandant: mitErfassung("17:00"), ablage })).wert);
    expect(nachher.istStunden).toBe(42.5);                                // nicht 44,5
    expect(nachher.istErfasst).toBe(5);
    expect(nachher.istKorrigiert).toBe(true);
    expect(vorher.istKorrigiert).toBeUndefined();
  });
  it("ohne Neustart ebenso (Speicher und Ablage stimmen überein)", async () => {
    const ablage = ablageNeu();
    const t = Date.now();
    await warte({ raum: "laufend", heute: SPAET, mandant: mitErfassung("15:00"), ablage, jetzt: t });
    const spaeter = { raum: "laufend", heute: SPAET, mandant: mitErfassung("17:00"), ablage, jetzt: t + BR_NEUBERECHNUNG_MS + 1000 };
    const erst = auswertungHolen(spaeter);
    for (let i = 0; i < 600 && auswertungHolen({ ...spaeter, jetzt: t }).berechnetUm === erst.berechnetUm; i++) await new Promise((w) => setTimeout(w, 5));
    expect(zeile(auswertungHolen({ ...spaeter, jetzt: t }).wert).istStunden).toBe(42.5);
  });
  it("Ablage nicht lesbar: das Ist der Zeile wird nicht ausgegeben (fail-closed), nichts wird geraten", async () => {
    const kaputt = { ...ablageNeu(), get: async () => { throw new Error("Ablage nicht erreichbar"); } };
    const w = (await warte({ raum: "defekt", heute: SPAET, mandant: mitErfassung("15:00"), ablage: kaputt })).wert;
    expect(zeile(w).istStunden).toBeNull();
    expect(zeile(w).istErfasst).toBeNull();
    expect(zeile(w).personen).toBe(6);                                     // Plan-Zahlen bleiben
  });
  it("Ablage nicht beschreibbar: ebenfalls kein Ist (nichts ausgeben, was nicht gesichert ist)", async () => {
    const schreibsperre = { ...ablageNeu(), setJSON: async () => { throw new Error("voll"); }, setJSONWennNeu: async () => { throw new Error("voll"); } };
    expect(zeile((await warte({ raum: "voll", heute: SPAET, mandant: mitErfassung("15:00"), ablage: schreibsperre })).wert).istStunden).toBeNull();
  });
  it("Aufräumen: Monate vor dem Auswertungszeitraum verschwinden, aktuelle bleiben; fremde Betriebe bleiben unberührt", async () => {
    const ablage = ablageNeu();
    await ablage.setJSON(istSchluessel("aufraeumen", "m1", "2025-01"), { zeilen: { A: { istStunden: 1, istErfasst: 1 } } });
    await ablage.setJSON(istSchluessel("aufraeumen", "m2", "2025-01"), { zeilen: { A: { istStunden: 2, istErfasst: 1 } } });
    await warte({ raum: "aufraeumen", heute: SPAET, mandant: mitErfassung("15:00"), ablage });
    expect(await ablage.get(istSchluessel("aufraeumen", "m1", "2025-01"))).toBeNull();
    expect(await ablage.get(istSchluessel("aufraeumen", "m1", "2026-05"))).toBeTruthy();
    expect(await ablage.get(istSchluessel("aufraeumen", "m2", "2025-01"))).toBeTruthy();
  });
});

/* ==========================================================================
   NACHTRAG WP-27b (Opus-Nachprüfung)
   ========================================================================== */
const B_TAG = "2026-05-12";                                                  // Dienstag
const B_SPAET = "2026-06-20";                                                // Monat Mai frei (Frist vorbei)
const B_F = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 };
const bBetrieb = (personen, erfassung, extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "A", versatzTage: 0 }, { id: "B", versatzTage: 0 }],
  dienstarten: [B_F], zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] }, anker: "2026-01-05", einstellungen: {}, personen, abweichungen: {}, erfassung,
  abwesenheiten: [], nachrichten: [], anfragen: [], bestaetigungen: [], ...extra });
/** Einheit A: 6 Personen, a0–a4 bestätigt (a0 nach der Korrektur bis 17 Uhr). Einheit B: 5 Personen, b0–b3 bestätigt, b4 langer Dienst in Prüfung (oder bestätigt, `b2`).
    k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3: A vorher 4 Personen/3 bestätigt, B 3 Personen/2 bestätigt (b2 offen). */
const zweiEinheiten = ({ korrektur = false, b2 = false } = {}) => {
  const personen = [], erfassung = {};
  for (let i = 0; i < 6; i++) {
    personen.push(person(`a${i}`, "mitarbeiter", "A"));
    if (i < 5) erfassung[`a${i}|${B_TAG}`] = { start: "06:00", ende: i === 0 && korrektur ? "17:00" : "15:00", bestaetigt: true };
  }
  for (let i = 0; i < 5; i++) {
    personen.push(person(`b${i}`, "mitarbeiter", "B"));
    erfassung[`b${i}|${B_TAG}`] = i < 4 || b2 ? { start: "06:00", ende: "15:00", bestaetigt: true }
      : { start: "06:00", ende: "17:30", bestaetigt: false, grund: "LANGER_DIENST" };
  }
  return bBetrieb(personen, erfassung);
};
/** Nur Einheit A mit 6 Personen, fünf bestätigt (k = 5 seit 2026-11-29, Betreiberentscheidung P1; vorher 4 und drei). */
const nurA = (korrektur = false) => {
  const personen = [], erfassung = {};
  for (let i = 0; i < 6; i++) {
    personen.push(person(`a${i}`, "mitarbeiter", "A"));
    if (i < 5) erfassung[`a${i}|${B_TAG}`] = { start: "06:00", ende: i === 0 && korrektur ? "17:00" : "15:00", bestaetigt: true };
  }
  return bBetrieb(personen, erfassung, { einheiten: [{ id: "A", versatzTage: 0 }] });
};
/** Einen neuen Lauf erzwingen (nach dem Mindestabstand) und sein Ergebnis holen. */
const neuRechnen = async (a) => {
  const vorher = auswertungStatistik().fertig;
  auswertungHolen({ ...a, jetzt: Date.now() + 2 * BR_NEUBERECHNUNG_MS });
  for (let i = 0; i < 1200 && auswertungStatistik().fertig === vorher; i++) await new Promise((w) => setTimeout(w, 5));
  expect(auswertungStatistik().fertig, "Lauf nicht fertig").toBeGreaterThan(vorher);
  return auswertungHolen({ ...a, jetzt: 0 }).wert;
};
const zeileVon = (w, eid, monat = "2026-05") => w.zeilen.find((r) => r.monat === monat && r.einheitId === eid);
/** Gesamt minus alle Einheiten mit Ist — muss null sein, sonst ergibt die Differenz Zeiten, die keine Zeile zeigt. */
const differenz = (w, monat = "2026-05") => {
  const zs = w.zeilen.filter((z) => z.monat === monat && !z.gesperrt);
  const g = zs.find((z) => z.einheitId === null);
  if (!g || typeof g.istStunden !== "number") return 0;
  return Math.round((g.istStunden - zs.filter((z) => z.einheitId !== null && typeof z.istStunden === "number").reduce((s, z) => s + z.istStunden, 0)) * 10) / 10;
};

describe("Nachtrag WP-27b B1/B3: das Ist eines Monats atomar eingefroren", () => {
  beforeEach(() => auswertungenVergessen());

  for (const mitAblage of [true, false]) {
    it(`Sonde P1 (${mitAblage ? "Ablage" : "ohne Ablage"}): Korrektur + späte Bestätigung — Gesamt − B − A ergibt nie die Korrektur einer Einzelperson`, async () => {
      const ablage = mitAblage ? testAblage(["p1"]) : null;
      const erste = await neuRechnen({ raum: "p1", heute: B_SPAET, mandant: zweiEinheiten(), ablage });
      expect(zeileVon(erste, "A").istStunden).toBe(42.5);                 // 5 × 8,5 h
      expect(zeileVon(erste, "B").istStunden).toBeNull();                 // 4 Beitragende (k − 1)
      expect(zeileVon(erste, null).istStunden).toBeNull();                // Zweitsperre
      /* Danach: die Leitung korrigiert a0 um +2 h und bestätigt den offenen Dienst von b4. */
      const zweite = await neuRechnen({ raum: "p1", heute: B_SPAET, mandant: zweiEinheiten({ korrektur: true, b2: true }), ablage });
      expect(zeileVon(zweite, "A")).toMatchObject({ istStunden: 42.5, istErfasst: 5, istKorrigiert: true });
      expect(zeileVon(zweite, "B")).toMatchObject({ istStunden: null, istErfasst: null, istNichtVerfuegbar: true });
      expect(zeileVon(zweite, null)).toMatchObject({ istStunden: null, istErfasst: null, istNichtVerfuegbar: true });
      for (const w of [erste, zweite]) expect(differenz(w)).toBe(0);
    });
  }
  it("Sonde P2: vorübergehender Ablagefehler beim ersten Einfrieren — der ganze Monat ohne Ist, danach ein Rahmen aus einem Guss", async () => {
    const ablage = testAblage(["p2"]);
    let kaputt = true;
    const wennNeu = ablage.setJSONWennNeu, setz = ablage.setJSON;
    ablage.setJSONWennNeu = async (k, v) => { if (k.startsWith("brist:") && kaputt) { kaputt = false; throw new Error("Ablage kurz weg"); } return wennNeu(k, v); };
    ablage.setJSON = async (k, v) => { if (k.startsWith("brist:") && kaputt) { kaputt = false; throw new Error("Ablage kurz weg"); } return setz(k, v); };
    const erste = await neuRechnen({ raum: "p2", heute: B_SPAET, mandant: zweiEinheiten({ b2: true }), ablage });
    for (const eid of ["A", "B", null]) expect(zeileVon(erste, eid).istStunden, String(eid)).toBeNull();
    const zweite = await neuRechnen({ raum: "p2", heute: B_SPAET, mandant: zweiEinheiten({ korrektur: true, b2: true }), ablage });
    expect(zeileVon(zweite, "A").istStunden).toBe(44.5);                  // 5 × 8,5 + 2 (Korrektur a0)
    expect(zeileVon(zweite, "B").istStunden).toBe(42.5);                  // 5 × 8,5
    expect(zeileVon(zweite, null).istStunden).toBe(87);
    for (const w of [erste, zweite]) expect(differenz(w)).toBe(0);
  });
  it("ein Schlüssel je Monat (brist:<raum>:<betrieb>:<monat>), keine Schlüssel je Einheit", async () => {
    const ablage = testAblage(["schluessel"]);
    await neuRechnen({ raum: "schluessel", heute: B_SPAET, mandant: zweiEinheiten({ b2: true }), ablage });
    const brist = [...ablage.daten.keys()].filter((k) => k.startsWith("brist:"));
    expect(brist).toEqual([istSchluessel("schluessel", "m1", "2026-05")]);
    expect(ablage.daten.get(brist[0]).zeilen).toEqual({ A: { istStunden: 42.5, istErfasst: 5 }, B: { istStunden: 42.5, istErfasst: 5 }, "*": { istStunden: 85, istErfasst: 10 } });
  });
  it("B3: ein anderer Lauf hat den Monat zwischen Lesen und Schreiben eingefroren — ausgegeben wird der gespeicherte Rahmen, nicht der eigene", async () => {
    const ablage = testAblage(["rennen"]);
    const k = istSchluessel("rennen", "m1", "2026-05");
    ablage.daten.set(k, { am: "x", zeilen: { A: { istStunden: 24, istErfasst: 3 }, "*": { istStunden: 24, istErfasst: 3 } } });
    const lies = ablage.get;
    let erstesLesen = true;
    ablage.get = async (kk, o) => { if (kk === k && erstesLesen) { erstesLesen = false; return null; } return lies(kk, o); };
    const w = await neuRechnen({ raum: "rennen", heute: B_SPAET, mandant: nurA(), ablage });
    expect(zeileVon(w, "A")).toMatchObject({ istStunden: 24, istErfasst: 3, istKorrigiert: true });
    expect(zeileVon(w, null)).toMatchObject({ istStunden: 24, istErfasst: 3 });
    expect(ablage.daten.get(k).zeilen.A.istStunden).toBe(24);             // nicht überschrieben
  });
  /* W187 = F38 (Betreiberentscheidung 2026-12-05 11:00): `am` des Rahmens nur noch auf den Monat genau (JJJJ-MM) — bei einem
     einköpfigen Betriebsrat sonst mittelbar einer Person zuzuordnen (wann der erste Abruf war). Funktion unverändert. */
  it("F38: ein neuer Rahmen trägt `am` nur als Monat (JJJJ-MM), keine Uhrzeit, keinen Tag", async () => {
    const ablage = testAblage(["f38-neu"]);
    const vor = new Date().toISOString().slice(0, 7);
    await neuRechnen({ raum: "f38-neu", heute: B_SPAET, mandant: zweiEinheiten(), ablage });
    const nach = new Date().toISOString().slice(0, 7);
    const r = ablage.daten.get(istSchluessel("f38-neu", "m1", "2026-05"));
    expect(Object.keys(r).sort()).toEqual(["am", "zeilen"]);
    expect(r.am).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
    expect([vor, nach]).toContain(r.am);
    expect(r.zeilen.A).toEqual({ istStunden: 42.5, istErfasst: 5 });
  });
  /* F38-Nachtrag (Weg 1, Koordinator 2026-12-05): Der frühere Pin „bleibt unverändert" galt nur bis zum Nachtrag — ein Rahmen mit
     vollem Zeitstempel wird jetzt beim Lesen einmalig auf den Monat vergröbert. Für unlesbares oder fehlendes `am` gilt er weiter. */
  const ALT_ZEILEN = { A: { istStunden: 24, istErfasst: 3 }, "*": { istStunden: 24, istErfasst: 3 } };
  const altRahmen = (raum, am) => {
    auswertungenVergessen();
    const ablage = testAblage([raum]);
    const k = istSchluessel(raum, "m1", "2026-05");
    const rahmen = { ...(am === undefined ? {} : { am }), zeilen: JSON.parse(JSON.stringify(ALT_ZEILEN)) };
    ablage.daten.set(k, JSON.parse(JSON.stringify(rahmen)));
    return { ablage, k, rahmen };
  };
  it("F38 Altbestand: unlesbares oder fehlendes `am` gilt wie bisher und bleibt unverändert", async () => {
    for (const [i, am] of ["x", "2026-06-15", "", undefined].entries()) {
      const { ablage, k, rahmen } = altRahmen(`f38-alt-${i}`, am);
      const w = await neuRechnen({ raum: `f38-alt-${i}`, heute: B_SPAET, mandant: nurA(), ablage });
      expect(zeileVon(w, "A"), String(am)).toMatchObject({ istStunden: 24, istErfasst: 3, istKorrigiert: true });   // WP-27b-Schutz
      expect(ablage.daten.get(k), String(am)).toEqual(rahmen);                                                      // keine Umschreibung
      expect(ablage.zaehler.schreiben, String(am)).toBe(0);
    }
  });
  it("F38-Nachtrag: ein alter Rahmen mit vollem Zeitstempel trägt nach dem Lesen nur den Monat; Zeilen, WP-27b und Ergebnis gleich", async () => {
    const vergleich = altRahmen("f38-vgl", "2026-06");
    const erwartet = await neuRechnen({ raum: "f38-vgl", heute: B_SPAET, mandant: nurA(), ablage: vergleich.ablage });
    const { ablage, k, rahmen } = altRahmen("f38-voll", "2026-06-15T08:12:33.123Z");
    const vorher = JSON.stringify(rahmen.zeilen);
    const w = await neuRechnen({ raum: "f38-voll", heute: B_SPAET, mandant: nurA(), ablage });
    const nach = ablage.daten.get(k);
    expect(nach.am).toBe("2026-06");
    expect(Object.keys(nach)).toEqual(Object.keys(rahmen));
    expect(JSON.stringify(nach.zeilen)).toBe(vorher);                                                            // bytegleich
    expect(zeileVon(w, "A")).toMatchObject({ istStunden: 24, istErfasst: 3, istKorrigiert: true });            // WP-27b-Schutz
    expect(zeileVon(w, "A")).toEqual(zeileVon(erwartet, "A"));
    expect(zeileVon(w, null)).toEqual(zeileVon(erwartet, null));
    expect(ablage.zaehler.schreiben).toBe(1);
    /* Zweites Lesen schreibt nicht erneut. */
    auswertungenVergessen();
    const w2 = await neuRechnen({ raum: "f38-voll", heute: B_SPAET, mandant: nurA(), ablage });
    expect(ablage.zaehler.schreiben).toBe(1);
    expect(ablage.daten.get(k)).toEqual(nach);
    expect(zeileVon(w2, "A")).toEqual(zeileVon(w, "A"));
  });
  it("F38-Nachtrag: scheitert das Zurückschreiben, bleibt die Auswertung gleich, kein Fehler — das nächste Lesen versucht es erneut", async () => {
    const { ablage, k, rahmen } = altRahmen("f38-fehl", "2026-06-15T08:12:33.123Z");
    const setJSON = ablage.setJSON;
    ablage.setJSON = async () => { throw new Error("Ablage gestört"); };
    const w = await neuRechnen({ raum: "f38-fehl", heute: B_SPAET, mandant: nurA(), ablage });
    expect(zeileVon(w, "A")).toMatchObject({ istStunden: 24, istErfasst: 3, istKorrigiert: true });
    expect(ablage.daten.get(k)).toEqual(rahmen);
    ablage.setJSON = setJSON;
    auswertungenVergessen();
    const w2 = await neuRechnen({ raum: "f38-fehl", heute: B_SPAET, mandant: nurA(), ablage });
    expect(ablage.daten.get(k).am).toBe("2026-06");
    expect(zeileVon(w2, "A")).toEqual(zeileVon(w, "A"));
  });
  it("F38-Nachtrag: ist die Raumsperre belegt, rechnet die Auswertung ohne Umschreiben fertig; danach wird nachgeholt", async () => {
    const { ablage, k, rahmen } = altRahmen("f38-sperre", "2026-06-15T08:12:33.123Z");
    let loesen = () => {};
    const gehalten = unterRaumsperre("f38-sperre", () => new Promise((r) => { loesen = r; }));
    const w = await neuRechnen({ raum: "f38-sperre", heute: B_SPAET, mandant: nurA(), ablage });
    expect(zeileVon(w, "A")).toMatchObject({ istStunden: 24, istErfasst: 3, istKorrigiert: true });
    expect(ablage.daten.get(k)).toEqual(rahmen);
    expect(ablage.zaehler.schreiben).toBe(0);
    loesen();
    await gehalten;
    auswertungenVergessen();
    await neuRechnen({ raum: "f38-sperre", heute: B_SPAET, mandant: nurA(), ablage });
    expect(ablage.daten.get(k).am).toBe("2026-06");
    expect(ablage.zaehler.schreiben).toBe(1);
  });
  it("F38-Nachtrag: ein gelöschter Raum (kein Kern) wird durch das Vergröbern nicht wiederbelebt", async () => {
    const { ablage, k } = altRahmen("f38-weg", "2026-06-15T08:12:33.123Z");
    const lies = ablage.get;
    ablage.get = async (kk, o) => (kk === "kern:f38-weg" ? null : lies(kk, o));
    await neuRechnen({ raum: "f38-weg", heute: B_SPAET, mandant: nurA(), ablage }).catch(() => null);
    expect(ablage.zaehler.schreiben).toBe(0);
    expect(ablage.daten.get(k).am).toBe("2026-06-15T08:12:33.123Z");
  });
  it("ein unlesbarer Rahmen (kein Objekt mit zeilen) gibt kein Ist aus", async () => {
    const ablage = testAblage(["schrott"]);
    ablage.daten.set(istSchluessel("schrott", "m1", "2026-05"), { istStunden: 25.5, istErfasst: 3 });   // Form der Vorgängerfassung
    const w = await neuRechnen({ raum: "schrott", heute: B_SPAET, mandant: nurA(), ablage });
    expect(zeileVon(w, "A").istStunden).toBeNull();
  });
});

describe("Nachtrag WP-27b B2/B4: keine Waisen nach der Raumlöschung, Aufräumen ohne Listen", () => {
  beforeEach(() => auswertungenVergessen());
  const brist = (a) => [...a.daten.keys()].filter((k) => k.startsWith("brist:"));

  it("B2: Raum ohne Kern (gelöscht) — die Rechnung schreibt nichts und gibt kein Ist aus", async () => {
    const ablage = testAblage([]);
    const w = await neuRechnen({ raum: "weg", heute: B_SPAET, mandant: nurA(), ablage });
    expect(brist(ablage)).toEqual([]);
    expect(zeileVon(w, "A").istStunden).toBeNull();
  });
  it("B2: raumLoeschen während der laufenden Rechnung — danach keine brist-Schlüssel", async () => {
    const ablage = testAblage(["mitten"]);
    const vorher = auswertungStatistik().fertig;
    auswertungHolen({ raum: "mitten", heute: B_SPAET, mandant: nurA(), ablage });
    ablage.daten.delete("kern:mitten");                                    // die Löschung läuft, während gerechnet wird
    for (let i = 0; i < 1200 && auswertungStatistik().fertig === vorher; i++) await new Promise((w) => setTimeout(w, 5));
    expect(brist(ablage)).toEqual([]);
  });
  it("B2: geschrieben wird unter der Raumsperre (wie raumLoeschen) und nur mit Kern (Quelltext)", () => {
    const q = readFileSync(path.join(process.cwd(), "server/lib/br-auswertung.mjs"), "utf8");
    expect(q).toMatch(/unterRaumsperre\(raum,/);
    expect(q).toMatch(/kernSchluessel\(raum\)/);
  });
  it("B4: Aufräumen liest die Ablage nie ganz (kein list) und löscht nur einmal je Monat", async () => {
    const ablage = testAblage(["takt"]);
    const alt = istSchluessel("takt", "m1", "2025-11");                    // vor dem Auswertungszeitraum (ab 2025-12)
    const fremd = istSchluessel("takt", "m2", "2025-11");
    ablage.daten.set(alt, { zeilen: {} });
    ablage.daten.set(fremd, { zeilen: {} });
    await neuRechnen({ raum: "takt", heute: B_SPAET, mandant: nurA(), ablage });
    expect(ablage.daten.has(alt)).toBe(false);
    expect(ablage.daten.has(fremd)).toBe(true);
    const geloescht = ablage.zaehler.delete;
    ablage.daten.set(alt, { zeilen: {} });
    await neuRechnen({ raum: "takt", heute: B_SPAET, mandant: nurA(), ablage });   // derselbe Monat: nichts
    expect(ablage.zaehler.delete).toBe(geloescht);
    expect(ablage.daten.has(alt)).toBe(true);
    await neuRechnen({ raum: "takt", heute: "2026-07-20", mandant: nurA(), ablage });   // Monatswechsel
    expect(ablage.daten.has(alt)).toBe(false);
    expect(ablage.daten.has(fremd)).toBe(true);
    expect(ablage.zaehler.list).toBe(0);
  });
});

describe("W188 (Opus-Prüfung, optional): Aufräumen unter der Raumsperre", () => {
  beforeEach(() => auswertungenVergessen());
  it("Sperre belegt: die Auswertung rechnet fertig, gelöscht wird nichts; danach holt der nächste Lauf das Aufräumen nach", async () => {
    const ablage = testAblage(["sperre-auf"]);
    const alt = istSchluessel("sperre-auf", "m1", "2025-11");
    /* Erst ohne Sperre: die Rahmen entstehen (das Anlegen braucht die Sperre selbst, B2). */
    await neuRechnen({ raum: "sperre-auf", heute: B_SPAET, mandant: nurA(), ablage });
    ablage.daten.set(alt, { zeilen: {} });
    const geloescht = ablage.zaehler.delete;
    let loesen = () => {};
    const gehalten = unterRaumsperre("sperre-auf", () => new Promise((r) => { loesen = r; }));
    try {
      const w = await neuRechnen({ raum: "sperre-auf", heute: "2026-07-20", mandant: nurA(), ablage });   // Monatswechsel: aufräumen fällig
      expect(zeileVon(w, "A")).toMatchObject({ istStunden: 42.5 });
      expect(ablage.daten.has(alt)).toBe(true);
      expect(ablage.zaehler.delete).toBe(geloescht);
    } finally { loesen(); await gehalten; }
    await neuRechnen({ raum: "sperre-auf", heute: "2026-07-20", mandant: nurA(), ablage });   // derselbe Monat: wird nachgeholt
    expect(ablage.daten.has(alt)).toBe(false);
  });
  it("die Quelle: aufraeumen löscht unter unterRaumsperre", () => {
    const q = readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), "../server/lib/br-auswertung.mjs"), "utf8");
    const f = q.slice(q.indexOf("async function aufraeumen("), q.indexOf("async function aufraeumen(") + 1500);
    expect(f).toMatch(/unterRaumsperre\(raum,/);
  });
});

describe("Nachtrag WP-27b B5: Ist wie im Stundenkonto, Rufbereitschaft wie in der Fachprüfung", () => {
  const SA = "2026-05-16";                                                   // Samstag: kein Plan
  /* k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3: sechs statt vier Personen, fünf statt drei Beitragende. */
  const sechs = (erf = () => null, extra = {}) => {
    const personen = [], erfassung = {};
    for (let i = 0; i < 6; i++) {
      personen.push(person(`a${i}`, "mitarbeiter", "A"));
      const e = erf(i);
      if (e) Object.assign(erfassung, e);
    }
    return bBetrieb(personen, erfassung, { einheiten: [{ id: "A", versatzTage: 0 }], ...extra });
  };
  const bestaetigt = (i, e = {}) => ({ [`a${i}|${B_TAG}`]: { start: "06:00", ende: "15:00", bestaetigt: true, ...e } });
  const zeileA = (m) => zeileVon(betriebsratAuswertung(m, B_SPAET), "A");

  it("(a) WP-13: bestätigte ungeplante Dienste zählen im Ist und bei den Beitragenden (10 statt 5); an einem Abwesenheitstag nicht", () => {
    const m = sechs((i) => ({ ...(i < 5 ? bestaetigt(i) : {}),
      [`a${i}|${SA}`]: { start: "08:00", ende: "12:00", bestaetigt: true, ungeplant: true } }),
    { abwesenheiten: [{ personId: "a5", von: SA, bis: SA, art: "krank" }] });
    const z = zeileA(m);
    expect(z.istErfasst).toBe(10);
    expect(z.istStunden).toBe(62.5);                                       // 5 × 8,5 + 5 × 4 (a5 abwesend: ihr ungeplanter Dienst zählt nicht)
    expect(z.dienste).toBe(zeileA(sechs((i) => (i < 5 ? bestaetigt(i) : null))).dienste);   // der Plan bleibt der Plan
  });
  it("(a) nur bestätigte ungeplante Dienste: fünf Beitragende allein aus ungeplanten Diensten geben das Ist frei, vier nicht", () => {
    const ungeplant = (n, b = true) => sechs((i) => (i < n ? { [`a${i}|${SA}`]: { start: "08:00", ende: "12:00", bestaetigt: b, ungeplant: true } } : null));
    const z = zeileA(ungeplant(5));
    expect(z.istErfasst).toBe(5);
    expect(z.istStunden).toBe(20);                                         // 5 × 4 h
    expect(zeileA(ungeplant(4)).istStunden).toBeNull();                    // k − 1
    expect(zeileA(ungeplant(5, false)).istStunden).toBeNull();             // unbestätigt zählt nicht
  });
  it("(b) WP-14: die bei der Korrektur genannte Pause gilt (43 statt 42,5) — dieselbe Rechnung wie das Konto (istZeitFuer)", () => {
    const m = sechs((i) => (i < 5 ? bestaetigt(i, i === 0 ? { pause: 0 } : {}) : null));
    const z = zeileA(m);
    expect(z.istStunden).toBe(43);                                         // 9 + 4 × 8,5
    const konto = m.personen.slice(0, 5).reduce((s, p) => s + istZeitFuer(m, p, B_TAG, B_F).std, 0);
    expect(z.istStunden).toBe(Math.round(konto * 10) / 10);
  });
  /* Dienst 16–6 Uhr (14 h) für a0–a2 am Dienstag; am Mittwoch Frühdienst ab 6 Uhr: als Arbeitszeit drei lange Dienste und drei Ruhezeiten unter 11 h. */
  const mitR = (merker) => {
    const R = { id: "R", name: "Ruf", start: "16:00", ende: "06:00", ...merker };
    return zeileA(sechs(() => null, { dienstarten: [B_F, R], abweichungen: { [`a0|${B_TAG}`]: "R", [`a1|${B_TAG}`]: "R", [`a2|${B_TAG}`]: "R" } }));
  };
  it("(c) Rufbereitschaft mit {\"form\":\"ruf\"}: kein langer Dienst, kein Ruhezeitverstoß (0 statt 3)", () => {
    const z = mitR({ form: "ruf" });
    expect(z.gesperrt).toBe(false);
    expect(z.langeDienste).toBe(0);
    expect(z.ruhezeitUnter11).toBe(0);
    expect(mitR({ form: "ruf", rufbereitschaft: true, ruhezeitNeutral: true })).toMatchObject({ langeDienste: 0, ruhezeitUnter11: 0 });
  });
  /* P5 2026-11-29: Merker allein nimmt nicht aus — ohne form „ruf“ zählt der Dienst wie ein Regeldienst (bis dahin 0). */
  for (const merker of [{ rufbereitschaft: true }, { ruhezeitNeutral: true }, { rufbereitschaft: true, ruhezeitNeutral: true }]) {
    it(`(c) nur Merker ${JSON.stringify(merker)} ohne form „ruf“: gezählt wie ein Regeldienst (3 lange Dienste, 3 Ruhezeiten unter 11 h)`, () => {
      const z = mitR(merker);
      expect(z.gesperrt).toBe(false);
      expect(z.langeDienste).toBe(3);
      expect(z.ruhezeitUnter11).toBe(3);
      const regel = mitR({});
      expect({ langeDienste: z.langeDienste, ruhezeitUnter11: z.ruhezeitUnter11 }).toEqual({ langeDienste: regel.langeDienste, ruhezeitUnter11: regel.ruhezeitUnter11 });
    });
  }
  it("(c) Quelltext: dieselbe Merkerfunktion wie die Fachprüfung, keine eigene form-Abfrage", () => {
    const q = readFileSync(path.join(process.cwd(), "server/lib/br-auswertung.mjs"), "utf8");
    expect(q).toMatch(/import \{[^}]*\brufbereitschaft\b[^}]*\} from "\.\/fachpruefung\.mjs"/);
    expect(q).not.toMatch(/form !== "ruf"|form === "ruf"/);
    expect(q).toMatch(/import \{[^}]*\bistZeitFuer\b[^}]*\} from "\.\/istdaten\.mjs"/);
  });
});

/* Betreiberentscheidung 2026-11-29 (P1, server/lib/kleingruppe.mjs): zentrale Mindestgruppe k = 5, je Betrieb nur
   erhöhbar (einstellungen.kleingruppeK, ganze Zahl), nie unter 5. Vorher hier k = 3. */
describe("Mindestgruppe k = 5 (Betreiberentscheidung 2026-11-29, P1)", () => {
  /** Ein Betrieb mit je einer Einheit E<n> aus n Personen (alle mit Frühdienst nach dem Zyklus). */
  const mitEinheiten = (groessen, einstellungen = {}) => {
    const personen = [];
    for (const n of groessen) for (let i = 0; i < n; i++) personen.push(person(`e${n}-${i}`, "mitarbeiter", `E${n}`));
    return bBetrieb(personen, {}, { einheiten: groessen.map((n) => ({ id: `E${n}`, versatzTage: 0 })), einstellungen });
  };
  const mai = (m) => {
    const w = betriebsratAuswertung(m, B_SPAET);
    return { mindest: w.mindestgruppe, z: (eid) => zeileVon(w, eid) };
  };
  const unterdrueckt = (z, k) => expect(z).toEqual({ monat: "2026-05", einheitId: z.einheitId, personen: `<${k}`, gesperrt: true });   // keine Zahlen
  const gezeigt = (z, n) => { expect(z.gesperrt).toBe(false); expect(z.personen).toBe(n); expect(z.dienste).toBeGreaterThan(0); };

  it("die Untergrenze ist 5 und steht in der Ausgabe", () => {
    expect(BR_MINDESTGRUPPE).toBe(5);
    expect(mai(mitEinheiten([5])).mindest).toBe(5);
  });
  it("Einheiten mit 3 und 4 Personen: „<5“, gesperrt, keine Zahlen; mit 5 Personen: Zahlen; die Gesamtzeile gesperrt, solange eine Einheit unter 5 liegt", () => {
    const { z } = mai(mitEinheiten([3, 4, 5]));
    unterdrueckt(z("E3"), 5);
    unterdrueckt(z("E4"), 5);
    gezeigt(z("E5"), 5);
    unterdrueckt(z(null), 5);                                              // Zweitsperre: sonst Gesamt − E5 = E3 + E4
    unterdrueckt(mai(mitEinheiten([4, 6])).z(null), 5);
  });
  it("keine Einheit unter 5: die Gesamtzeile zeigt die Zahlen", () => {
    const { z } = mai(mitEinheiten([5, 6]));
    gezeigt(z("E5"), 5);
    gezeigt(z("E6"), 6);
    gezeigt(z(null), 11);
  });
  it("ein Betrieb mit kleingruppeK 7: 5 und 6 Personen unterdrückt, 7 angezeigt", () => {
    const { mindest, z } = mai(mitEinheiten([5, 6, 7], { kleingruppeK: 7 }));
    expect(mindest).toBe(7);
    unterdrueckt(z("E5"), 7);
    unterdrueckt(z("E6"), 7);
    gezeigt(z("E7"), 7);
    unterdrueckt(z(null), 7);
    gezeigt(mai(mitEinheiten([7, 8], { kleingruppeK: 7 })).z(null), 15);
  });
  for (const k of [3, 0, -1, "9", 4.5]) {
    it(`kleingruppeK ${JSON.stringify(k)}: wirksam 5 (nie senkbar, ungültig zählt nicht)`, () => {
      const { mindest, z } = mai(mitEinheiten([4, 5], { kleingruppeK: k }));
      expect(mindest).toBe(5);
      unterdrueckt(z("E4"), 5);
      gezeigt(z("E5"), 5);
    });
  }
});

/* Kleingruppenschutz auch für Eingefrorenes (2026-11-29): Ein Rahmen, der noch unter k = 3 eingefroren wurde, gibt
   das Ist einer Zeile, die heute unter k = 5 liegt, nicht mehr aus. */
describe("Eingefrorenes Ist unter k = 3: heute unter k, nicht mehr ausgegeben", () => {
  beforeEach(() => auswertungenVergessen());
  /** Einheit A: 6 Personen (der Plan ist frei), davon n mit bestätigtem Ist (je 8,5 h). */
  const mitIst = (n) => {
    const personen = [], erfassung = {};
    for (let i = 0; i < 6; i++) {
      personen.push(person(`a${i}`, "mitarbeiter", "A"));
      if (i < n) erfassung[`a${i}|${B_TAG}`] = { start: "06:00", ende: "15:00", bestaetigt: true };
    }
    return bBetrieb(personen, erfassung, { einheiten: [{ id: "A", versatzTage: 0 }] });
  };
  const alterRahmen = (ablage, raum, stunden, n) => {
    const k = istSchluessel(raum, "m1", "2026-05");
    ablage.daten.set(k, { am: "2026-06-15T00:00:00.000Z", zeilen: { A: { istStunden: stunden, istErfasst: n }, "*": { istStunden: stunden, istErfasst: n } } });
    return k;
  };
  for (const n of [3, 4]) {
    it(`Rahmen mit Ist für A (damals ${n} ≥ 3), heute ${n} Beitragende: istStunden und istErfasst null, nicht der eingefrorene Wert`, async () => {
      const raum = `frost-k${n}`;
      const ablage = testAblage([raum]);
      const k = alterRahmen(ablage, raum, n * 8.5, n);
      const w = await neuRechnen({ raum, heute: B_SPAET, mandant: mitIst(n), ablage });
      expect(zeileVon(w, "A")).toMatchObject({ gesperrt: false, personen: 6, istStunden: null, istErfasst: null });
      expect(zeileVon(w, null)).toMatchObject({ gesperrt: false, istStunden: null, istErfasst: null });
      expect(ablage.daten.get(k).zeilen.A).toEqual({ istStunden: n * 8.5, istErfasst: n });   // der Rahmen bleibt, wie er ist (keine Umschreibung)
    });
  }
  it("Gegenprobe: heute 5 Beitragende — der eingefrorene Rahmen gilt weiter (mit Korrekturhinweis)", async () => {
    const ablage = testAblage(["frost-k5"]);
    alterRahmen(ablage, "frost-k5", 40, 5);
    const w = await neuRechnen({ raum: "frost-k5", heute: B_SPAET, mandant: mitIst(5), ablage });
    expect(zeileVon(w, "A")).toMatchObject({ istStunden: 40, istErfasst: 5, istKorrigiert: true });   // nicht die frische Rechnung 42,5
    expect(zeileVon(w, null)).toMatchObject({ istStunden: 40, istErfasst: 5 });
  });
});

describe("Nachtrag WP-27b B6: Betrieb ohne Kennung, CSV, Doku", () => {
  beforeEach(() => auswertungenVergessen());
  it("ein Betrieb ohne Kennung: klarer Fehler (ungueltig), kein endloses „wird berechnet“", () => {
    const r = auswertungHolen({ raum: "r", heute: HEUTE, mandant: { ...nurA(), id: undefined } });
    expect(r).toEqual({ fertig: false, ungueltig: true });
    expect(auswertungStatistik().gestartet).toBe(0);
  });
  it("CSV: Freitext gegen Formel-Injection geschützt, Trennzeichen und Anführungszeichen maskiert; Zahlen unverändert", () => {
    for (const [ein, aus] of [["=SUMME(A1:A9)", "'=SUMME(A1:A9)"], ["+49 30", "'+49 30"], ["-1", "'-1"], ["@heute", "'@heute"], ["\tWohnbereich", "\"'\tWohnbereich\""],
      [" =1+1", "' =1+1"], ["Station; Nord", '"Station; Nord"'], ['Haus "A"', '"Haus ""A"""'], ["=a;b", "\"'=a;b\""], ["Wohnbereich 1", "Wohnbereich 1"]])
      expect(csvText(ein), JSON.stringify(ein)).toBe(aus);
    expect(csvFeld("-2,50")).toBe("-2,50");
    expect(csvFeld("a;b")).toBe('"a;b"');
  });
  it("CSV der Auswertung: Einheitsnamen über csvText, Zellen über csvFeld", () => {
    const app = appQuelle();
    const f = app.slice(app.indexOf("function BetriebsratAuswertung"), app.indexOf("/* ================================ ANWENDUNG"));
    expect(f).toContain("csvText(einheit(z.einheitId))");
    expect(f).toMatch(/SPALTEN\.map\(\(\[k\]\) => csvFeld\(zelle\(z, k\)\)\)/);
    expect(app).toMatch(/import \{[^}]*csvFeld[^}]*csvText[^}]*\} from "\.\/csvfeld\.js"/);
  });
  it("Doku: kein „nie gespeichert“, kein „Stand der Ablage“ mehr; brist mit Betrieb und Monat", () => {
    const lies = (d) => readFileSync(path.join(process.cwd(), d), "utf8");
    const zeile = lies("RECHTEMATRIX.md").split("\n").find((l) => l.includes("`GET /api/br-auswertung`"));
    expect(zeile).not.toMatch(/nie gespeichert|je Raum und Tag/);
    expect(zeile).toContain("brist:<raum>:<betrieb>:<monat>");
    expect(lies("docs/acc45/wp27-nachweis.md")).not.toContain("Nichts davon wird gespeichert");
    expect(lies("docs/acc45/wp27-nachweis.md")).toContain("Nachtrag Opus-Nachprüfung");
    expect(lies("server/lib/br-auswertung.mjs")).not.toMatch(/Stand der\s+Ablage und Tag/);
  });
});

/* Review F3: 2000 Personen blockieren den gemeinsamen Prozess nicht. */
describe("Event-Loop: 2000 Personen, kein Block über 50 ms (F3)", () => {
  const gross = (n) => {
    const personen = [];
    for (let i = 0; i < n; i++) personen.push(person(`x${i}`, "mitarbeiter", `e${i % 20}`));
    return { id: "m1", name: "Haus", einheiten: Array.from({ length: 20 }, (_, i) => ({ id: `e${i}`, versatzTage: i % 7 })),
      dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00", pause: 30 }, { id: "S", name: "S", start: "12:00", ende: "19:00" }, { id: "N", name: "N", start: "22:00", ende: "06:00" }],
      zyklus: { tage: ["F", "F", "S", "S", "N", "-", "-"] }, anker: "2026-01-05", einstellungen: {}, personen, abweichungen: {}, erfassung: {},
      abwesenheiten: [], nachrichten: [], anfragen: [], bestaetigungen: [] };
  };
  it("im Hintergrund in Häppchen: gleiche Zahlen wie am Stück, längster Block unter 50 ms (Median)", async () => {
    const { monitorEventLoopDelay } = await import("node:perf_hooks");
    const m = gross(2000);
    const stueck = betriebsratAuswertung(m, HEUTE);                       // am Stück (Vergleich)
    let nr = 0;
    const messen = async () => {
      const h = monitorEventLoopDelay({ resolution: 5 });
      h.enable();
      await new Promise((w) => setTimeout(w, 30));                       // erst ein Messtakt als Bezug — sonst fällt ein Block davor aus der Messung
      const a = { raum: `gross-${++nr}`, heute: HEUTE, mandant: m };
      let r = auswertungHolen(a);
      const t0 = performance.now();
      while (!r.fertig) { await new Promise((w) => setTimeout(w, 2)); r = auswertungHolen(a); if (performance.now() - t0 > 120000) throw new Error("zu langsam"); }
      h.disable();
      return { wert: r.wert, block: h.max / 1e6 };
    };
    await messen();                                                       // aufwärmen
    const laeufe = [await messen(), await messen(), await messen()];
    expect(JSON.stringify(laeufe[0].wert)).toBe(JSON.stringify(stueck));
    const med = median(laeufe.map((l) => l.block));
    console.log(`Auswertung 2000 Personen: Event-Loop-Verzögerung ${laeufe.map((l) => l.block.toFixed(1)).join(" / ")} ms`);
    const u = urteil(med, 50, BR_HAEPPCHEN_MS);
    if (u.warnung) console.warn(u.warnung);
    /* Lokal (belastete Maschine, Speicherbereinigung von 25–60 ms) nur eine Warnung bis 150 ms; in CI bleibt 50 ms hart. */
    if (!process.env.CI && !u.ok && med < 150) console.warn(`WARNUNG: Median ${med.toFixed(1)} ms (in CI wäre ab 50 ms rot)`);
    else expect(u.ok, `Median Event-Loop-Verzögerung ${med.toFixed(1)} ms`).toBe(true);
  }, 300000);
});

describe("nur der Betriebsrat, nie gespeichert, nicht im Bestand", () => {
  it("die Auswertung steht in keiner Sicht auf den Bestand (eigener Weg, F3)", () => {
    for (const k of ["BR", "PL", "LT", "MA", "SV"]) expect(bestandFuerRolle(bestand(), SITZ[k]).mandanten[0].auswertungBetriebsrat, k).toBeUndefined();
  });
  it("mitgeschickt: nie gespeichert", () => {
    const g = bestand();
    const s = JSON.parse(JSON.stringify(bestandFuerRolle(g, SITZ.PL)));
    s.mandanten[0].auswertungBetriebsrat = { zeilen: [{ monat: "x" }] };
    const e = zusammenfuehren(g, s, SITZ.PL);
    expect(e.verweigert).toBeFalsy();
    expect(e.mandanten[0].auswertungBetriebsrat).toBeUndefined();
  });
});

/* Review F4: der Weg selbst, je Rolle; die Serverprüfung ist belegt (Mutanten). */
describe("GET /api/br-auswertung je Rolle (F4)", () => {
  let Z;
  const LIMIT = 90000;
  beforeAll(async () => { Z = await aufbauen("brauswertung"); }, LIMIT);
  afterAll(async () => { await Z.abbauen(); });
  beforeEach(async () => { await Z.taktLeeren(); });
  const hole = (token) => Z.bearer(Z.daten, "/api/br-auswertung", token);
  const bis = async (token) => {
    for (let i = 0; i < 200; i++) {
      const r = await hole(token);
      if (r.status !== 202) return r;
      await new Promise((w) => setTimeout(w, 20));
    }
    throw new Error("nicht fertig");
  };
  const fuerRolle = async (rolle) => {
    const ich = await Z.arbeitsbereich(`br-${rolle}`, { rolle });
    return ich.token;
  };
  it("Betriebsrat mit audit.view: erst „berechnet“ oder gleich fertig, am Ende die Aggregate ohne Personenbezug", async () => {
    const t = await fuerRolle("betriebsrat");
    const r = await bis(t);
    expect(r.status).toBe(200);
    expect(r.daten.status).toBe("fertig");
    expect(Array.isArray(r.daten.auswertung.zeilen)).toBe(true);
    expect(r.daten.auswertung.mindestgruppe).toBe(BR_MINDESTGRUPPE);
    expect(JSON.stringify(r.daten)).not.toMatch(/Rina|Schmitt|Weber|p_1|p_2/);
  }, LIMIT);
  it("der Betriebsrat bekommt die Auswertung auch in GET /api/bestand nicht", async () => {
    const t = await fuerRolle("betriebsrat");
    const b = await Z.bearer(Z.daten, "/api/bestand", t);
    expect(b.status).toBe(200);
    expect(JSON.stringify(b.daten)).not.toContain("auswertungBetriebsrat");
  }, LIMIT);
  it.each(["leitung", "planer", "subplaner", "mitarbeiter"])("%s: 403", async (rolle) => {
    const t = await fuerRolle(rolle);
    const r = await hole(t);
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.daten)).not.toContain("zeilen");
  }, LIMIT);
  it("raumLoeschen räumt das eingefrorene Ist (brist:) des Raums, nicht das anderer Räume", async () => {
    const RL = await import("../server/lib/raumloeschung.mjs");
    const raum = Z.raum("brist"), fremd = Z.raum("brist-fremd");
    await Z.laden().setJSON(istSchluessel(raum, "m1", "2026-05"), { zeilen: { A: { istStunden: 1, istErfasst: 1 } } });
    await Z.laden().setJSON(istSchluessel(fremd, "m1", "2026-05"), { zeilen: { A: { istStunden: 1, istErfasst: 1 } } });
    const r = await RL.raumLoeschen(Z.laden(), Z.ablageArbeit(), raum);
    expect(r.vollstaendig, JSON.stringify(r.fehler)).toBe(true);
    expect(await Z.laden().get(istSchluessel(raum, "m1", "2026-05"), { type: "json" })).toBeNull();
    expect(await Z.laden().get(istSchluessel(fremd, "m1", "2026-05"), { type: "json" })).toBeTruthy();
  }, LIMIT);
  it("ohne Anmeldung: 401", async () => {
    expect((await hole(null)).status).toBe(401);
  }, LIMIT);
  /* Nachtrag WP-27b B6: Kundenrolle und Betreiber haben audit.view bzw. keine Betriebsrolle — trotzdem 403. */
  it.each(["kunde", "betreiber"])("%s: 403 am Endpunkt", async (rolle) => {
    const raum = Z.raum(`br6-${rolle}`);
    await Z.betriebAnlegen(raum);
    const { token } = await Z.legacySitzung(raum, { rolle, person: rolle === "betreiber" ? null : "p_1" });
    const r = await hole(token);
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.daten)).not.toContain("zeilen");
  }, LIMIT);
  /* Nachtrag WP-27b B6: zwei Betriebe in einem Raum — am Endpunkt bekommt der Betriebsrat von Betrieb 2 nur Betrieb 2. */
  it("zwei Betriebe in einem Raum: der Betriebsrat des zweiten Betriebs bekommt nur dessen Zahlen", async () => {
    const raum = Z.raum("br6-zwei");
    const leute = (pre, n, einheit) => Array.from({ length: n }, (_, i) => ({ id: `${pre}${i}`, vorname: "V", nachname: `NAME-${pre}${i}`, rolle: "mitarbeiter",
      status: "aktiv", bereich: einheit, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] }));
    const betrieb = (id, einheit, personen) => ({ id, name: `Haus ${id}`, einheiten: [{ id: einheit, name: `Bereich ${einheit}` }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] },
      anker: "2026-01-05", personen });
    const e = await Z.B.bestandSchreiben(Z.laden(), raum, { version: 5, mandanten: [
      betrieb("m1", "e1", [...leute("x", 7, "e1"), { id: "p_1", vorname: "Rina", nachname: "Schmitt", rolle: "leitung", status: "aktiv", bereich: "ALLE", imSchichtdienst: false }]),
      betrieb("m2", "e2", [...leute("y", 5, "e2"), { id: "r2", vorname: "Rat", nachname: "Zwei", rolle: "betriebsrat", status: "aktiv", bereich: "ALLE", imSchichtdienst: false }]),
    ] }, { durch: "Pruefung" });
    expect(e.ok, JSON.stringify(e)).toBe(true);
    const k = await Z.kontoAnlegen(`br6-zwei-${Date.now()}@example.org`);
    const mg = await Z.A.mitgliedschaftAnlegen(Z.laden(), { accountId: k.id, raum, betrieb: 1, mandantId: "m2", person: "r2", rolle: "betriebsrat", status: "aktiv" });
    expect(mg.ok, JSON.stringify(mg)).toBe(true);
    const a = await Z.anmelden(k.email);
    const w = await Z.betriebOeffnen(a.keks, raum);
    expect(w.status, JSON.stringify(w.daten)).toBe(200);
    const r = await bis(w.token);
    expect(r.status).toBe(200);
    const zeilen = r.daten.auswertung.zeilen;
    expect(zeilen.length).toBeGreaterThan(0);
    expect(new Set(zeilen.map((z) => z.einheitId))).toEqual(new Set(["e2", null]));
    expect(zeilen.filter((z) => z.einheitId === null).every((z) => z.personen === 5)).toBe(true);   // k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3: Betrieb 2 mit 5 statt 3, Betrieb 1 mit 7 statt 5 Personen
    expect(JSON.stringify(r.daten)).not.toMatch(/"e1"|NAME-|Rina/);
  }, LIMIT);
  /* Nachtrag WP-27b B6: ein Betrieb ohne Kennung — klarer Fehler statt endlos 202. */
  it("Betrieb ohne Kennung: 409 mit Text, nicht endlos „wird berechnet“", async () => {
    const raum = Z.raum("br6-ohneid");
    const e = await Z.B.bestandSchreiben(Z.laden(), raum, { version: 5, mandanten: [{ name: "Ohne Kennung", einheiten: [{ id: "e1", name: "W" }],
      personen: [{ id: "p_1", vorname: "Rat", nachname: "Eins", rolle: "betriebsrat", status: "aktiv", bereich: "ALLE" }] }] }, { durch: "Pruefung" });
    expect(e.ok, JSON.stringify(e)).toBe(true);
    const { token } = await Z.legacySitzung(raum, { rolle: "betriebsrat", person: "p_1" });
    const r = await hole(token);
    expect(r.status).toBe(409);
    expect(r.daten.fehler).toBeTruthy();
  }, LIMIT);
  it("Betriebsrat OHNE audit.view: 403 (die Serverprüfung wirkt)", async () => {
    const t = await fuerRolle("betriebsrat");
    const alt = [...MATRIX.betriebsrat];
    MATRIX.betriebsrat = alt.filter((r) => r !== "audit.view");
    try {
      const r = await hole(t);
      expect(r.status).toBe(403);
    } finally { MATRIX.betriebsrat = alt; }
    expect((await bis(t)).status).toBe(200);
  }, LIMIT);
});

describe("Oberfläche: Auswertung für den Betriebsrat, falsche Ansichten gesperrt (Quelltext)", () => {
  const app = appQuelle();
  it("audit.view öffnet die Auswertung, export.data den CSV-Export — nur Aggregate", () => {
    expect(app).toContain('["brauswertung", "Auswertung (Betriebsrat)", "BR:audit.view"]');
    expect(app).toMatch(/darf\(sitz, "export\.data"\) && <Btn onClick=\{csv\}>/);
  });
  it("die Ansicht holt die Auswertung vom eigenen Weg und wiederholt bei „wird berechnet“", () => {
    expect(app).toContain("SP.brAuswertung()");
    expect(app).toContain('r.status === "berechnet"');
    expect(app).toContain("Die Auswertung wird berechnet");
  });
  it("Leistungsnachweis (ohne Übergaben falsch) und leere Ansichten sind für den Betriebsrat gesperrt", () => {
    for (const v of ['["nachweis", "Leistungsnachweis", "plan.edit.unit"]', '["sonder", "Sondereinsätze", "OHNE_BR:', '["mittel", "Betriebsmittel", "OHNE_BR:', '["lenkzeiten", "Lenkzeiten", "OHNE_BR:'])
      expect(app, v).toContain(v);
  });
  it("Ausgleichszeitraum ohne Ist-Daten: „nicht bewertbar“ statt „eingehalten“; Urlaub ohne Konto kein NaN; Abwesenheit „abwesend“", () => {
    expect(app).toContain('ohneIstAusgleich ? "nicht bewertbar"');
    expect(app).toContain('typeof p.urlaubsanspruch === "number"');
    expect(app).toContain('id === "abwesend" ? ABW_NEUTRAL');
  });
});

/* ==========================================================================
   ISSUE #13 — Erweiterte anonymisierte BR-Aggregate (k >= 5, Zweitsperre, bragg:)
   Tagesüberschreitungen im Ist (> 10 h), Mehrarbeitsstunden (Ist − Soll),
   Ausgleichszeitraum-Überschreitungen (§ 3 ArbZG) und Standort-Ebene.
   ========================================================================== */
describe("Issue #13: Überschreitungen, Mehrarbeit, Ausgleich und Standorte (k >= 5)", () => {
  const MONAT = "2026-08";
  const TAG1 = "2026-08-11";                                                 // Dienstag
  const SPAET = "2026-09-25";                                                // Nachbestätigungsfrist vorbei
  const FRUEH = "2026-09-05";                                                // Frist läuft noch
  const F_DIENST = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 };       // 7,5 h
  const L_DIENST = { id: "L", name: "Lang", start: "06:00", ende: "16:00", pause: 30 };       // 9,5 h
  const R_DIENST = { id: "R", name: "Ruf", start: "16:00", ende: "06:00", form: "ruf" };      // 14 h Rufbereitschaft
  const basis = (personen, erfassung, extra = {}) => ({
    id: "m1", name: "Verbund",
    standorte: [{ id: "nord", name: "Nord" }, { id: "sued", name: "Süd" }],
    einheiten: [
      { id: "E1", versatzTage: 0, standortId: "nord" },
      { id: "E2", versatzTage: 0 },                                          // ohne standortId → erster Standort (nord)
      { id: "E3", versatzTage: 0, standortId: "sued" },
    ],
    dienstarten: [F_DIENST, L_DIENST, R_DIENST],
    zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] },
    anker: "2026-01-05", einstellungen: { ruhezeit: 11 },
    personen, abweichungen: {}, erfassung,
    abwesenheiten: [], nachrichten: [], anfragen: [], bestaetigungen: [], ...extra,
  });
  const gruppe = (pre, n, eid, extra = {}) => Array.from({ length: n }, (_, i) => person(`${pre}${i}`, "mitarbeiter", eid, extra));
  const bestaetigtAm = (ids, d, eintrag) => Object.fromEntries(ids.map((id) => [`${id}|${d}`, { ...eintrag }]));
  const stZeile = (w, sid, monat = MONAT) => w.standorte.find((s) => s.monat === monat && s.standortId === sid);
  const eZeile = (w, eid, monat = MONAT) => w.zeilen.find((z) => z.monat === monat && z.einheitId === eid);
  beforeEach(() => auswertungenVergessen());

  it("istUeber10: zählt bestätigte Ist-Tage > 10 h (exakt 10 h = 0, Rufbereitschaft = 0, unbestätigt = 0); < k oder vor Frist null", () => {
    const p = gruppe("a", 6, "E1");
    const erf = {
      "a0|2026-08-11": { start: "06:00", ende: "17:00", pause: 30, bestaetigt: true },       // 10,5 h → zählt (1)
      "a1|2026-08-11": { start: "06:00", ende: "16:30", pause: 30, bestaetigt: true },       // exakt 10,0 h → 0
      "a2|2026-08-11": { start: "06:00", ende: "18:00", pause: 30, bestaetigt: false },      // unbestätigt → 0
      "a3|2026-08-11": { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },       // 7,5 h → 0
      "a4|2026-08-11": { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },       // 7,5 h → 0
      "a5|2026-08-11": { start: "16:00", ende: "06:00", pause: 0, bestaetigt: true },        // Rufbereitschaft → 0
    };
    const m = basis(p, erf, {
      einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }],
      abweichungen: { "a5|2026-08-11": "R" },
    });
    const z = eZeile(betriebsratAuswertung(m, SPAET), "E1");
    expect(z.istUeber10).toBe(1);
    expect(eZeile(betriebsratAuswertung(m, FRUEH), "E1").istUeber10).toBeNull();
    /* Nur 4 bestätigt (< k = 5): null */
    const erf4 = { ...erf }; delete erf4["a4|2026-08-11"];
    expect(eZeile(betriebsratAuswertung(basis(p, erf4, { einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }], abweichungen: { "a5|2026-08-11": "R" } }), SPAET), "E1").istUeber10).toBeNull();
  });

  it("mehrarbeitStunden: entspricht Σ max(0, istStunden − sollStunden) der Engine; ohne wochenstunden null; vor Frist identisch", () => {
    const p = gruppe("a", 5, "E1", { wochenstunden: 30 });                                   // 30 h/Woche < 37,5 h Plan → Mehrarbeit
    const erf = bestaetigtAm(p.map((x) => x.id), TAG1, { start: "06:00", ende: "15:00", pause: 30, bestaetigt: true });
    const m = basis(p, erf, { einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }] });
    const erwartet = Math.round(p.reduce((s, x) => s + Math.max(0, istStunden(m, x, MONAT).gesamt - sollStunden(m, x, MONAT)), 0) * 10) / 10;
    expect(erwartet).toBeGreaterThan(0);
    const w = betriebsratAuswertung(m, SPAET);
    expect(eZeile(w, "E1").mehrarbeitStunden).toBe(erwartet);
    expect(eZeile(w, null).mehrarbeitStunden).toBe(erwartet);
    expect(stZeile(w, "nord").mehrarbeitStunden).toBe(erwartet);
    /* Ohne Wochenstunden: null (kein NaN, kein 0). */
    const ohneWs = basis(gruppe("a", 5, "E1"), erf, { einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }] });
    expect(eZeile(betriebsratAuswertung(ohneWs, SPAET), "E1").mehrarbeitStunden).toBeNull();
    /* Vor Ablauf der Nachbestätigungsfrist: Differenz zwischen 4/5/6 Bestätigungen = 0. */
    const p6 = gruppe("a", 6, "E1", { wochenstunden: 30 });
    const m5 = basis(p6, bestaetigtAm(["a0", "a1", "a2", "a3", "a4"], TAG1, { start: "06:00", ende: "15:00", pause: 30, bestaetigt: true }),
      { einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }] });
    const m6 = basis(p6, bestaetigtAm(["a0", "a1", "a2", "a3", "a4", "a5"], TAG1, { start: "06:00", ende: "15:00", pause: 30, bestaetigt: true }),
      { einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }] });
    expect(eZeile(betriebsratAuswertung(m5, FRUEH), "E1").mehrarbeitStunden).toBeNull();
    expect(JSON.stringify(betriebsratAuswertung(m6, FRUEH))).toBe(JSON.stringify(betriebsratAuswertung(m5, FRUEH)));
  });

  it("Ausgleichszeitraum (§ 3 ArbZG): Überschreitung bei > 8 h/Werktag über 24 Wochen; Abschlusslücke zählt als nicht bewertbar; kein Personenbezug", () => {
    const p = gruppe("a", 5, "E1", { wochenstunden: 40 });
    /* 6 × 9,5 h = 57 h/Woche > 48 h/Woche für a0 über alle 24 Wochen bis 2026-08-31. */
    const abw = {};
    for (let d = "2026-03-01"; d <= "2026-08-31"; d = new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)) {
      const wt = new Date(Date.parse(`${d}T00:00:00Z`)).getUTCDay();
      if (wt !== 0) abw[`a0|${d}`] = "L";
    }
    const erf = bestaetigtAm(p.map((x) => x.id), TAG1, { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true });
    const m = basis(p, erf, { einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }], abweichungen: abw });
    const w = betriebsratAuswertung(m, SPAET);
    const z = eZeile(w, "E1");
    expect(z.ausgleichBewertet).toBe(5);
    expect(z.ausgleichNichtBewertbar).toBe(0);
    expect(z.ausgleichUeberschreitungen).toBe(1);
    expect(z.ausgleichUeberhangStunden).toBeGreaterThan(100);
    expect(JSON.stringify(w)).not.toMatch(/NAME-|"a0"|"a1"/);
    /* Abschlusslücke in einem Monat des Zeitraums: nicht bewertbar statt 0 h. */
    const mLuecke = basis(p, erf, {
      einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }], abweichungen: abw,
      monatsabschluss: { "2026-06": { abgeschlossen: true, schema: 3 } }, istEingefroren: {},
    });
    expect(eZeile(betriebsratAuswertung(mLuecke, SPAET), "E1").ausgleichUeberschreitungen).toBeNull();
    /* Vor Fristende und bei < k Beitragenden: null. */
    expect(eZeile(betriebsratAuswertung(m, FRUEH), "E1").ausgleichUeberschreitungen).toBeNull();
    const erf4 = bestaetigtAm(["a0", "a1", "a2", "a3"], TAG1, { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true });
    expect(eZeile(betriebsratAuswertung(basis(p, erf4, { einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }], abweichungen: abw }), SPAET), "E1").ausgleichUeberschreitungen).toBeNull();
  });

  it("Ausgleich-Zweitsperre bei ausgleichSet = 0 und ausgleichNichtBewertbar = 1 (5 bestätigt in E2, 4 Wechsel zu E3, 1 Abschlusslücke)", () => {
    const p1 = gruppe("a", 5, "E1");
    const wechsel = Array.from({ length: 4 }, (_, i) => person(`b${i + 1}`, "mitarbeiter", "E2", {
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "E2" }, { ab: "2026-08-12", einheitId: "E3" }],
    }));
    const p2 = [person("b0", "mitarbeiter", "E2"), ...wechsel];
    const p3 = gruppe("c", 5, "E3");
    const erf = bestaetigtAm([...p1, ...p2, ...p3].map((x) => x.id), TAG1, { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true });
    /* Alle außer b0 haben einen gültigen Freeze-Eintrag in 2026-06; nur b0 erzeugt eine Abschlusslücke in E2. */
    const istEingefroren = { "*|2026-06": { v: 3, da: { 0: F_DIENST } } };
    for (const x of [...p1, ...wechsel, ...p3]) istEingefroren[`${x.id}|2026-06`] = {};
    const m = basis([...p1, ...p2, ...p3], erf, {
      monatsabschluss: { "2026-06": { abgeschlossen: true, schema: 3 } },
      istEingefroren,
    });
    const w = betriebsratAuswertung(m, SPAET);
    expect(eZeile(w, "E1")).toMatchObject({ gesperrt: false, istErfasst: 5, ausgleichBewertet: 5, ausgleichNichtBewertbar: 0, ausgleichUeberschreitungen: 0 });
    expect(eZeile(w, "E3")).toMatchObject({ gesperrt: false, istErfasst: 5, ausgleichBewertet: 9, ausgleichNichtBewertbar: 0, ausgleichUeberschreitungen: 0 });
    expect(stZeile(w, "sued")).toMatchObject({ gesperrt: false, istErfasst: 5, ausgleichBewertet: 9, ausgleichNichtBewertbar: 0, ausgleichUeberschreitungen: 0 });
    /* E2 hat 5 im Ist, aber ausgleichSet = 0 und nb = 1 → Zweitsperre auch für nord und Gesamtzeile (*): kein Rückschluss nord − E1 = 1. */
    for (const [r, erwartetErfasst] of [[eZeile(w, "E2"), 5], [stZeile(w, "nord"), 10], [eZeile(w, null), 15]]) {
      expect(r.gesperrt).toBe(false);
      expect(r.istErfasst).toBe(erwartetErfasst);
      expect(r.ausgleichUeberschreitungen).toBeNull();
      expect(r.ausgleichUeberhangStunden).toBeNull();
      expect(r.ausgleichBewertet).toBeNull();
      expect(r.ausgleichNichtBewertbar).toBeNull();
    }
  });

  it("einstellungen.ausgleichWochen: nur ganze Zahlen von 1 bis AUSGLEICH_WOCHEN (24), sonst Rückfall auf 24", () => {
    const p = gruppe("a", 5, "E1");
    /* 6 × 9,5 h = 57 h/Woche über die 24 Wochen 2026-03-17..2026-08-31; davor nur Normalzyklus (37,5 h/Woche).
       So unterscheidet sich ausgleichUeberhangStunden bei 2, 2.5, 24 und 25 Wochen eindeutig. */
    const abw = {};
    for (let d = "2026-03-17"; d <= "2026-08-31"; d = new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)) {
      const wt = new Date(Date.parse(`${d}T00:00:00Z`)).getUTCDay();
      if (wt !== 0) abw[`a0|${d}`] = "L";
    }
    const erf = bestaetigtAm(p.map((x) => x.id), TAG1, { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true });
    const rechnen = (ausgleichWochen) => eZeile(betriebsratAuswertung(basis(p, erf, {
      einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }],
      abweichungen: abw,
      einstellungen: { ruhezeit: 11, ausgleichWochen },
    }), SPAET), "E1");
    const ref24 = rechnen(24);
    expect(ref24.ausgleichUeberschreitungen).toBe(1);
    expect(ref24.ausgleichUeberhangStunden).toBeGreaterThan(100);
    const w2 = rechnen(2);
    expect(w2.ausgleichUeberschreitungen).toBe(1);
    expect(w2.ausgleichUeberhangStunden).toBeLessThan(30);
    for (const ungueltig of [0, -2, 2.5, 25, 1e7, "2", NaN, Infinity]) {
      const z = rechnen(ungueltig);
      expect(z.ausgleichBewertet, String(ungueltig)).toBe(5);
      expect(z.ausgleichUeberschreitungen, String(ungueltig)).toBe(ref24.ausgleichUeberschreitungen);
      expect(z.ausgleichUeberhangStunden, String(ungueltig)).toBe(ref24.ausgleichUeberhangStunden);
    }
  });

  it("Standort-Ebene: E1+E2 (ohne standortId → nord) und E3 (sued); Summe = Betrieb gesamt; Zweitsperre je Standort", () => {
    const p1 = gruppe("a", 5, "E1", { wochenstunden: 30 });
    const p2 = gruppe("b", 6, "E2", { wochenstunden: 30 });
    const p3 = gruppe("c", 5, "E3", { wochenstunden: 30 });
    const erf = {
      ...bestaetigtAm(p1.map((x) => x.id), TAG1, { start: "06:00", ende: "15:00", pause: 30, bestaetigt: true }),
      ...bestaetigtAm(p2.map((x) => x.id), TAG1, { start: "06:00", ende: "17:00", pause: 30, bestaetigt: true }),
      ...bestaetigtAm(p3.map((x) => x.id), TAG1, { start: "06:00", ende: "15:00", pause: 30, bestaetigt: true }),
    };
    const m = basis([...p1, ...p2, ...p3], erf);
    const w = betriebsratAuswertung(m, SPAET);
    const nord = stZeile(w, "nord"), sued = stZeile(w, "sued"), ges = eZeile(w, null);
    expect(nord.personen).toBe(11);
    expect(sued.personen).toBe(5);
    expect(nord.personen + sued.personen).toBe(ges.personen);
    expect(nord.dienste + sued.dienste).toBe(ges.dienste);
    expect(nord.istErfasst + sued.istErfasst).toBe(ges.istErfasst);
    expect(Math.round((nord.istStunden + sued.istStunden) * 10) / 10).toBe(ges.istStunden);
    expect(nord.istUeber10).toBe(6);
    expect(sued.istUeber10).toBe(0);
    expect(nord.istUeber10 + sued.istUeber10).toBe(ges.istUeber10);
    expect(Math.round((nord.mehrarbeitStunden + sued.mehrarbeitStunden) * 10) / 10).toBe(ges.mehrarbeitStunden);
    /* Plan-Zweitsperre: E2 hat 4 (< 5) → E2, nord und ges gesperrt (ohne Zahlen); sued bleibt frei. */
    const mKlein = basis([...p1, ...gruppe("b", 4, "E2", { wochenstunden: 30 }), ...p3], erf);
    const wKlein = betriebsratAuswertung(mKlein, SPAET);
    expect(eZeile(wKlein, "E2")).toEqual({ monat: MONAT, einheitId: "E2", personen: "<5", gesperrt: true });
    expect(stZeile(wKlein, "nord")).toEqual({ monat: MONAT, standortId: "nord", personen: "<5", gesperrt: true });
    expect(eZeile(wKlein, null)).toEqual({ monat: MONAT, einheitId: null, personen: "<5", gesperrt: true });
    expect(stZeile(wKlein, "sued").gesperrt).toBe(false);
    expect(stZeile(wKlein, "sued").istUeber10).toBe(0);
    /* Ist-Zweitsperre je Standort: E2 hat 5 im Plan, aber nur 4 im Ist → nord & ges ohne Ist/Mehrarbeit/Ausgleich; sued bleibt frei. */
    const erfIst4 = {
      ...bestaetigtAm(p1.map((x) => x.id), TAG1, { start: "06:00", ende: "15:00", pause: 30, bestaetigt: true }),
      ...bestaetigtAm(["b0", "b1", "b2", "b3"], TAG1, { start: "06:00", ende: "17:00", pause: 30, bestaetigt: true }),
      ...bestaetigtAm(p3.map((x) => x.id), TAG1, { start: "06:00", ende: "15:00", pause: 30, bestaetigt: true }),
    };
    const wIst4 = betriebsratAuswertung(basis([...p1, ...gruppe("b", 5, "E2", { wochenstunden: 30 }), ...p3], erfIst4), SPAET);
    for (const r of [eZeile(wIst4, "E2"), stZeile(wIst4, "nord"), eZeile(wIst4, null)]) {
      expect(r.istStunden).toBeNull();
      expect(r.istUeber10).toBeNull();
      expect(r.mehrarbeitStunden).toBeNull();
      expect(r.ausgleichUeberschreitungen).toBeNull();
    }
    expect(stZeile(wIst4, "sued").istStunden).toBe(42.5);
    /* Erhöhte Mindestgruppe kleingruppeK: 7 sperrt E1 (5), E2 (6), E3 (5), nord (wegen E1/E2) und sued. */
    const w7 = betriebsratAuswertung(basis([...p1, ...p2, ...p3], erf, { einstellungen: { kleingruppeK: 7 } }), SPAET);
    expect(stZeile(w7, "nord")).toEqual({ monat: MONAT, standortId: "nord", personen: "<7", gesperrt: true });
    expect(stZeile(w7, "sued")).toEqual({ monat: MONAT, standortId: "sued", personen: "<7", gesperrt: true });
  });

  it("bragg: Atomar eingefroren (kein Differenz-Leck bei Korrektur nach Frist), Aufräumen & Raumlöschung", async () => {
    const ablage = testAblage(["bragg-1", "bragg-alt"]);
    const p = gruppe("a", 5, "E1", { wochenstunden: 30 });
    const mk = (endeA0) => basis(p, {
      ...bestaetigtAm(["a1", "a2", "a3", "a4"], TAG1, { start: "06:00", ende: "15:00", pause: 30, bestaetigt: true }),
      "a0|2026-08-11": { start: "06:00", ende: endeA0, pause: 30, bestaetigt: true },
    }, { einheiten: [{ id: "E1", versatzTage: 0, standortId: "nord" }] });
    const erste = await neuRechnen({ raum: "bragg-1", heute: SPAET, mandant: mk("15:00"), ablage });
    expect(ablage.daten.has(aggSchluessel("bragg-1", "m1", MONAT))).toBe(true);
    expect(ablage.daten.get(aggSchluessel("bragg-1", "m1", MONAT)).am).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
    expect(eZeile(erste, "E1").istUeber10).toBe(0);
    const maVorher = eZeile(erste, "E1").mehrarbeitStunden;
    /* Nach der Frist + Neustart: Korrektur a0 auf 17:00 (+2 h, > 10 h) — alle eingefrorenen Kennzahlen bleiben gleich, mit istKorrigiert. */
    auswertungenVergessen();
    const zweite = await neuRechnen({ raum: "bragg-1", heute: SPAET, mandant: mk("17:00"), ablage });
    expect(eZeile(zweite, "E1")).toMatchObject({ istUeber10: 0, mehrarbeitStunden: maVorher, istKorrigiert: true });
    expect(stZeile(zweite, "nord")).toMatchObject({ istUeber10: 0, mehrarbeitStunden: maVorher, istKorrigiert: true });
    /* Altbestand: brist existiert ohne bragg → erweiterte Felder fail-closed null, kein nachträgliches bragg-Schreiben. */
    ablage.daten.set(istSchluessel("bragg-alt", "m1", MONAT), { am: "2026-09", zeilen: { E1: { istStunden: 40, istErfasst: 5 }, "*": { istStunden: 40, istErfasst: 5 } } });
    auswertungenVergessen();
    const alt = await neuRechnen({ raum: "bragg-alt", heute: SPAET, mandant: mk("15:00"), ablage });
    expect(ablage.daten.has(aggSchluessel("bragg-alt", "m1", MONAT))).toBe(false);
    expect(eZeile(alt, "E1").istStunden).toBe(40);
    expect(eZeile(alt, "E1").istUeber10).toBeNull();
    expect(eZeile(alt, "E1").mehrarbeitStunden).toBeNull();
    expect(stZeile(alt, "nord").istStunden).toBeNull();
    /* Aufräumen entfernt alte bragg-Schlüssel ohne list(). */
    const altAgg = aggSchluessel("bragg-1", "m1", "2025-11");
    ablage.daten.set(altAgg, { am: "2025-12", zeilen: {}, standorte: {} });
    auswertungenVergessen();
    await neuRechnen({ raum: "bragg-1", heute: SPAET, mandant: mk("15:00"), ablage });
    expect(ablage.daten.has(altAgg)).toBe(false);
    expect(ablage.zaehler.list).toBe(0);
  });

  it("raumLoeschen räumt auch bragg:-Schlüssel des Raums, nicht die fremder Räume", async () => {
    const RL = await import("../server/lib/raumloeschung.mjs");
    const ablage = testAblage(["bragg-loesch", "bragg-fremd"]);
    const k1 = aggSchluessel("bragg-loesch", "m1", MONAT), k2 = aggSchluessel("bragg-fremd", "m1", MONAT);
    await ablage.setJSON(k1, { am: "2026-09", zeilen: {}, standorte: {} });
    await ablage.setJSON(k2, { am: "2026-09", zeilen: {}, standorte: {} });
    const r = await RL.raumLoeschen(ablage, ablage, "bragg-loesch");
    expect(r.vollstaendig, JSON.stringify(r.fehler)).toBe(true);
    expect(await ablage.get(k1, { type: "json" })).toBeNull();
    expect(await ablage.get(k2, { type: "json" })).toBeTruthy();
  });
});
