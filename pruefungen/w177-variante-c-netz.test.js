/* ==========================================================================
   W177: Prüfnetz und Vergleichsorakel für Variante C (Betreiberbeschluss F22 vom 05.12.2026, 1b und 2b)
   Grundlage: docs/acc45/VARIANTE-C-ENTWURF.md §5 „Prüfnetz“; Rahmen W147 (pruefungen/w147-variante-c-rahmen.test.js).
   Läufer und Vergleiche: pruefungen/hilfen/w177-orakel.mjs. Kein Produktcode, kein Schalter.

   An diesem Netz wird die Umsetzung gemessen. NEU ist seit C6 Variante C (CENTRIC_TEILSPEICHERUNG und
   CENTRIC_TEILPUT_INKREMENTELL). Sonst ändert sich hier nur, was als künftige Erwartung (it.todo) markiert war — mit
   begründetem Nachtrag.

   1. Orakel: Referenz ist der heutige VOLLWEG. Je Änderungsart (Plan, Abweichung, Stempel, Ist, Abschluss, Löschlauf)
      und je Rolle (Leitung, Planung, Beschäftigte, Leitung des zweiten Betriebs, Betriebsrat) laufen dieselben Schritte
      einmal über den Vollweg und einmal über NEU: gleicher Status, gleicher Fehlercode und -text, gleiche Ablage.
      Wo der Teilweg schon HEUTE anders antwortet als der Vollweg, steht das als benannte Abweichung in
      HEUTE_ANDERS (Grund, genaue Schritte) und nirgends sonst; jede weitere Abweichung ist rot.
   2. Fälle zu 1b: Altfehler in unveränderten historischen Monaten. Was die gewöhnliche Änderung heute schon nicht
      blockiert, bleibt so (grün); der Hinweislauf dazu steht in varc-c4-hinweis.test.js. Sicherheits-, Integritäts-, Rechte- und
      Mandantenprüfungen blockieren IMMER, auch neben allen Altfehlern, auf beiden Wegen (grün, muss grün bleiben).
   3. Fälle zu 2b: Grenzmonat der Lösch- und Standortfristen (Tag davor, Tag selbst, Tag danach) und ältere, längst
      fällige Löschungen: Der Löschlauf räumt sie weiter vollständig ab, kein Speichern bringt sie zurück.
   4. Parallelität (gleichzeitige Teiländerungen, Stempel, Abschluss) und Rückweg (Schalter nicht genau „true“ ⇒
      byte-gleich zum heutigen Verhalten).

   Aufruf: npx vitest run pruefungen/w177-variante-c-netz.test.js
   Diagnose: W177_ZEIGEN=<Datei> hängt alle Ausgänge an diese Datei an.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ALTFEHLER, ROLLEN, FEST, ausgang, ausgangsbestand, bestandUnterschiede, inhaltGleich, kopie, lauf as laufRoh, unterschiede } from "./hilfen/w177-orakel.mjs";
/* Module innerhalb dieser Datei wiederverwenden statt vi.resetModules() ~140-mal (Zwischenspeicher werden je Lauf geleert). */
const lauf = (v, l, b, s) => laufRoh(v, { ...l, moduleHalten: true }, b, s);
import { SZENARIEN, bestandW147 } from "./hilfen/w147-teilput-rahmen.mjs";
import { stichtage } from "../server/lib/aufbewahrung.mjs";

/* ---- Feste Zufallsfolge (wie W147): nur solange ein Lauf aktiv ist, sonst echter Zufall ---- */
vi.mock("node:crypto", async (orig) => {
  const o = await orig();
  const fest = (n) => {
    const l = globalThis.__w147;
    const b = Buffer.alloc(n);
    for (let i = 0; i < n; i++) b[i] = o.createHash("sha256").update(`w177:${l.zufall}:${i >> 5}`).digest()[i & 31];
    l.zufall += 1;
    return b;
  };
  const randomBytes = (n, cb) => {
    if (!globalThis.__w147) return o.randomBytes(n, cb);
    const b = fest(n);
    if (typeof cb === "function") { queueMicrotask(() => cb(null, b)); return undefined; }
    return b;
  };
  const randomUUID = (...a) => {
    if (!globalThis.__w147) return o.randomUUID(...a);
    const h = fest(16).toString("hex");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  };
  return { ...o, randomBytes, randomUUID, default: { ...o, randomBytes, randomUUID } };
});

/* Zähler am C-Weg: Das Netz soll nicht leer gegen Stufe 1 laufen (C6). */
const cWeg = vi.hoisted(() => ({ geschrieben: 0, wahl: [] }));
vi.mock("../server/lib/teilweg-auswahl.mjs", async (orig) => {
  const o = await orig();
  /* wahl: je Schreiben über C die gelesene und geschriebene Auswahl (C3, Scherbenzähler zu 2b). */
  return { ...o, teilwegTeile: async (...a) => { const t = await o.teilwegTeile(...a); if (t) { cWeg.geschrieben += 1; cWeg.wahl.push([...a[1]]); } return t; } };
});

/* Zähler am Stempelweg (CENTRIC_STEMPEL_SEGMENTWEISE): Der Rückwegtest unten soll nicht leer gegen den vollen Weg laufen. */
const stempelWeg = vi.hoisted(() => ({ segmentweise: 0 }));
vi.mock("../server/lib/stempel-segmentweise.mjs", async (orig) => {
  const o = await orig();
  return { ...o, stempelTeile: (...a) => { const t = o.stempelTeile(...a); if (t) stempelWeg.segmentweise += 1; return t; } };
});

/* Da die Module innerhalb dieser Datei wiederverwendet werden, trennen wir den In-Memory-Zähler von strukturBremse je Lauf,
   ohne STRUKTUR_JE_MINUTE zu lockern oder Produktcode anzufassen. */
vi.mock("../server/lib/schutzdurchsetzung.mjs", async (orig) => {
  const o = await orig();
  return { ...o, strukturBremse: (k, t) => o.strukturBremse(globalThis.__w147?.lauf ? `${k}#${globalThis.__w147.lauf}` : k, t) };
});

vi.setConfig({ testTimeout: 600_000, hookTimeout: 120_000 });

/** Läufer. NEU ist Variante C (C6): Teilweg mit CENTRIC_TEILPUT_INKREMENTELL; Referenz bleibt der Vollweg. */
const NEU = Object.freeze({ name: "NEU (Variante C)", umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: "true" } });
/** Heute (Rückweg-Bezug): Teilweg Stufe 1, der künftige Schalter nicht gesetzt. */
const HEUTE = Object.freeze({ name: "heute", umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: undefined } });

const UMGEBUNG_VORHER = { CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE, CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
  CENTRIC_TEILPUT_INKREMENTELL: process.env.CENTRIC_TEILPUT_INKREMENTELL };
beforeAll(() => {
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
});
afterAll(() => {
  globalThis.__w147 = null;
  for (const [k, v] of Object.entries(UMGEBUNG_VORHER)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});

const zeigen = async (titel, zeilen) => {
  if (process.env.W177_ZEIGEN) await writeFile(process.env.W177_ZEIGEN, `## ${titel}\n${zeilen.join("\n")}\n`, { flag: "a" });
};
const z = (feld, k, neu) => ({ feld, k, neu });

/* =====================================================================================================
   1. Orakel: je Änderungsart dieselben Schritte über den Vollweg (Referenz) und über NEU
   ===================================================================================================== */

/** Je Änderungsart: Vorlauf (Endpunkte, auf beiden Wegen gleich) und Schritte je Rolle (Zellen/Kernfelder). */
const ARTEN = Object.freeze([
  { art: "plan", schritte: [
    ["LT", [], { dienstarten: (w) => w.map((d) => (d.id === "F" ? { ...d, ende: "14:15" } : d)) }],
    ["PL", [], { zyklus: () => ["F", "N", "-", "F", "N", "-"] }],
    ["A1", [], { dienstarten: (w) => w.map((d) => (d.id === "S" ? { ...d, ende: "22:30" } : d)) }],
    ["L2", [], { dienstarten: (w) => w.map((d) => (d.id === "F" ? { ...d, start: "06:15" } : d)) }],
    ["BR", [], { dienstarten: (w) => w.map((d) => (d.id === "N" ? { ...d, pause: 45 } : d)) }],
    /* Strukturänderung mit Folge im Horizont von 120 Tagen: verletzt die Ruhezeit am 21.02.2027. */
    ["LT", [], { dienstarten: (w) => w.map((d) => (d.id === "N" ? { ...d, start: "21:00", ende: "07:30" } : d)) }],
  ] },
  { art: "abweichung", schritte: [
    ["LT", [z("abweichungen", "a1|2026-12-15", "F"), z("abweichungen", "b1|2026-12-17", null)]],
    ["PL", [z("abweichungen", "b1|2026-12-16", "N")]],
    ["A1", [z("abweichungen", "a1|2026-12-18", "F")]],
    ["A1", [z("abweichungen", "b1|2026-12-18", "F")]],
    ["L2", [z("abweichungen", "c1|2026-12-15", "F")]],
    ["L2", [z("abweichungen", "a1|2026-12-16", "F")]],                        // Person des anderen Betriebs
    ["BR", [z("abweichungen", "m0|2026-12-15", "F")]],
    ["LT", [z("abweichungen", "a1|2026-11-30", "N"), z("abweichungen", "a1|2026-12-01", "F")]],   // Ruhezeit über die Monatsgrenze
    ["LT", [z("abweichungen", "m0|2026-12-20", "Q")]],                        // unbekannte Dienstart
    ["LT", [z("abweichungen", "m0|2026-12-31", "N"), z("abweichungen", "m0|2027-01-01", "-")]],  // Jahresgrenze
  ] },
  { art: "stempel", schritte: [
    ["LT", [z("einstempeln", "a1|2026-11-30", { start: "04:00", ende: "14:05", quelle: "app" })]],
    ["PL", [z("einstempeln", "b1|2026-12-02", null)]],
    ["A1", [z("einstempeln", "a1|2026-12-02", { start: "05:00", ende: "14:05", quelle: "app" })]],
    ["L2", [z("einstempeln", "c1|2026-11-30", { start: "05:00", ende: "14:05", quelle: "app" })]],
    ["BR", [z("einstempeln", "m0|2026-11-30", null)]],
  ], nachlauf: async (api) => { await api.stempeln("A1", "start"); await api.korrektur("LT", { personId: "a1", datum: "2026-12-02", start: "05:58", ende: "14:30", grund: "Ausstempeln zu früh" }); } },
  { art: "ist", schritte: [
    ["LT", [z("erfassung", "b1|2026-12-01", { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" })]],
    ["PL", [z("erfassung", "m0|2026-12-01", { start: "06:00", ende: "13:00", bestaetigt: true, grund: "" })]],
    ["A1", [z("erfassung", "a1|2026-12-01", { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" })]],
    ["L2", [z("erfassung", "c1|2026-12-01", { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" })]],
    ["BR", [z("erfassung", "b1|2026-11-25", { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" })]],
    ["LT", [z("erfassung", "a1|2026-11-30", { start: "06:00", ende: "15:00", bestaetigt: true, grund: "" })]],   // gestempelter Tag
  ] },
  { art: "abschluss", vorlauf: async (api) => { await api.abschluss("LT", { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true }); },
    schritte: [
      ["LT", [z("abweichungen", "a1|2026-10-17", "-")]],
      ["LT", [z("erfassung", "a1|2026-10-10", { start: "06:00", ende: "13:00", bestaetigt: true, grund: "" })]],
      ["PL", [z("abweichungen", "b1|2026-10-24", "F")]],
      ["A1", [z("erfassung", "a1|2026-10-17", { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" })]],
      ["L2", [z("abweichungen", "c1|2026-10-17", "-")]],                    // anderer Betrieb: Oktober dort offen
      ["BR", [z("abweichungen", "b1|2026-10-24", "N")]],
      ["LT", [z("abweichungen", "a1|2026-12-10", "-")]],
    ], nachlauf: async (api) => { await api.abschluss("LT", { aktion: "abschliessen", monat: "2026-09", trotzPrueffaellen: true }); } },
  { art: "loeschlauf", standortAlt: false,
    vorlauf: async (api) => { const v = await api.loeschlauf("LT", { vorschau: true }); await api.loeschlauf("LT", { bestaetigt: v.j && v.j.kennung }); },
    schritte: [
      ["LT", [z("erfassung", "a1|2024-10-03", { start: "06:00", ende: "14:05", bestaetigt: true, grund: "" })]],  // abgelaufen, zurückholen
      ["LT", [z("abweichungen", "a1|2024-10-10", "F")]],
      ["PL", [z("erfassung", "b1|2026-10-03", null)]],                       // noch aufzubewahren
      ["A1", [z("abweichungen", "a1|2024-10-17", "N")]],
      ["L2", [z("erfassung", "c1|2024-10-03", null)]],
      ["BR", [z("abweichungen", "m0|2024-10-10", null)]],
      ["LT", [z("abweichungen", "a1|2026-12-15", "F")]],
    ] },
]);

/**
 * Wo der Teilweg schon HEUTE anders antwortet als der Vollweg: { "<art>": { grund, schritte: { "<index>": {voll, teil} } } }.
 * Nur Ausgänge einzelner Schritte; die Ablage muss trotzdem gleich sein (sonst HEUTE_ANDERS_ABLAGE).
 * Variante C ändert diese Liste nicht: Sie misst NEU gegen den Vollweg genauso wie heute den Teilweg.
 */
const TEILE_FELD = { status: 422, code: "TEILE_UNGUELTIG", fehler: "Die Änderung ist ungültig.", text: "Zelle: Feld nicht erlaubt. Es wurde nichts geändert." };
const STEMPEL = (text) => ({ status: 403, code: "STEMPEL_UNVERAENDERLICH", fehler: "Keine Schreibberechtigung.", text });
const GEAENDERT = "Ein gestempelter Wert lässt sich nicht ändern. Korrekturen werden als eigenes Ereignis angehängt — das Original bleibt.";
const HEUTE_ANDERS = Object.freeze({
  abweichung: { grund: "Beschäftigte ändern die Zelle einer anderen Person: Der Vollweg verwirft sie still (200, nichts gespeichert), "
    + "der Teilweg sagt es (403 TEILE_FREMD). Ablage gleich.",
  schritte: { 3: { voll: { status: 200 }, teil: { status: 403, code: "TEILE_FREMD", fehler: "Keine Schreibberechtigung.",
    text: "Angaben anderer Personen ändern sich so nicht. Es wurde nichts geändert." } } } },
  stempel: { grund: "Stempel sind kein Feld des Teilwegs: Er weist früher und mit eigenem Code ab (422 TEILE_UNGUELTIG), "
    + "der Vollweg in der Stempel-Integrität (403 STEMPEL_UNVERAENDERLICH). Beide speichern nichts; Ablage gleich.",
  schritte: { 0: { voll: STEMPEL(GEAENDERT), teil: TEILE_FELD }, 1: { voll: STEMPEL("Ein Stempel ist ein Beleg und lässt sich nicht löschen."), teil: TEILE_FELD },
    2: { voll: STEMPEL(GEAENDERT), teil: TEILE_FELD }, 3: { voll: STEMPEL(GEAENDERT), teil: TEILE_FELD } } },
});
/** Wo die Ablage nach den Schritten heute anders ist: { "<art>": { grund, felder: [...] } }. */
const HEUTE_ANDERS_ABLAGE = Object.freeze({});

const ORAKEL = new Map();
async function orakel(a) {
  if (!ORAKEL.has(a.art)) {
    const bestand = ausgangsbestand({ standortAlt: a.standortAlt !== false });
    const spiel = (weg) => async (api) => {
      if (a.vorlauf) await a.vorlauf(api);
      for (const [i, [r, zellen, kern]] of a.schritte.entries()) await api.aendern(weg, r, zellen, kern || {}, ` #${i}`);
      if (a.nachlauf) { api.zufallAb(100_000); await a.nachlauf(api); }
    };
    ORAKEL.set(a.art, { voll: await lauf(vi, NEU, bestand, spiel("voll")), teil: await lauf(vi, NEU, bestand, spiel("teil")) });
  }
  return ORAKEL.get(a.art);
}
const schreibend = (e) => e.antworten.filter((x) => !x.schritt.startsWith("GET"));

describe("W177 Orakel: NEU gegen den Vollweg je Änderungsart und Rolle", () => {
  it.each(ARTEN.map((a) => [a.art, a]))("%s: gleicher Status, Fehlercode und -text je Schritt", async (art, a) => {
    const { voll, teil } = await orakel(a);
    const v = schreibend(voll), t = schreibend(teil);
    await zeigen(`Orakel ${art}`, v.map((x, i) => `${x.schritt} | voll ${JSON.stringify(ausgang(x))} | teil ${t[i] && t[i].schritt} ${JSON.stringify(t[i] && ausgang(t[i]))}`));
    expect(t.length).toBe(v.length);
    const abw = {};
    v.forEach((x, i) => { const av = ausgang(x), at = ausgang(t[i]); if (!isGleich(av, at)) abw[i] = { voll: av, teil: at }; });
    expect(abw).toEqual(HEUTE_ANDERS[art] ? HEUTE_ANDERS[art].schritte : {});
  });
  it.each(ARTEN.map((a) => [a.art, a]))("%s: gleiche Ablage (streng gelesen, ohne Maske)", async (art, a) => {
    const { voll, teil } = await orakel(a);
    const u = bestandUnterschiede(voll.gespeichert, teil.gespeichert);
    await zeigen(`Ablage ${art}`, u.map((k) => { const [id, f, s] = k.split("."); const g = (b) => { const m = b.mandanten.find((x) => x.id === id); return JSON.stringify(s ? m[f][s] : m[f]); }; return `${k}: voll ${g(voll.gespeichert)} | teil ${g(teil.gespeichert)}`; }));
    expect(u).toEqual(HEUTE_ANDERS_ABLAGE[art] ? HEUTE_ANDERS_ABLAGE[art].felder : []);
  });
});
function isGleich(a, b) { return JSON.stringify(a) === JSON.stringify(b); }




describe("W177 Orakel: die Fälle decken Annahmen, Absagen und jede Rolle", () => {
  it("jede Änderungsart hat Annahmen und Absagen; jede Rolle kommt vor", async () => {
    const status = {};
    for (const a of ARTEN) status[a.art] = schreibend((await orakel(a)).voll).map((x) => `${x.schritt.replace(/^(PUT \/api\/bestand|POST \/api\/)/, "").trim()} ${x.status}`);
    for (const a of ARTEN) {
      expect(status[a.art].some((s) => / 200$/.test(s)), a.art).toBe(true);
      expect(status[a.art].some((s) => / 4\d\d$/.test(s)), a.art).toBe(true);
    }
    for (const r of Object.keys(ROLLEN)) expect(ARTEN.filter((a) => a.schritte.some(([x]) => x === r)).length, r).toBeGreaterThanOrEqual(5);
    expect(status).toMatchInlineSnapshot(`
      {
        "abschluss": [
          "monatsabschluss LT 200",
          "#0 LT 200",
          "#1 LT 403",
          "#2 PL 200",
          "#3 A1 200",
          "#4 L2 200",
          "#5 BR 403",
          "#6 LT 200",
          "monatsabschluss LT 200",
        ],
        "abweichung": [
          "#0 LT 200",
          "#1 PL 200",
          "#2 A1 200",
          "#3 A1 200",
          "#4 L2 200",
          "#5 L2 200",
          "#6 BR 403",
          "#7 LT 403",
          "#8 LT 403",
          "#9 LT 200",
        ],
        "ist": [
          "#0 LT 200",
          "#1 PL 200",
          "#2 A1 200",
          "#3 L2 200",
          "#4 BR 403",
          "#5 LT 403",
        ],
        "loeschlauf": [
          "loeschlauf LT 200",
          "loeschlauf LT 200",
          "#0 LT 200",
          "#1 LT 200",
          "#2 PL 403",
          "#3 A1 200",
          "#4 L2 200",
          "#5 BR 403",
          "#6 LT 200",
        ],
        "plan": [
          "#0 LT 200",
          "#1 PL 200",
          "#2 A1 200",
          "#3 L2 200",
          "#4 BR 403",
          "#5 LT 403",
        ],
        "stempel": [
          "#0 LT 403",
          "#1 PL 403",
          "#2 A1 403",
          "#3 L2 403",
          "#4 BR 403",
          "stempeln start A1 200",
          "stempel-korrektur LT 200",
        ],
      }
    `);
  });
});

/* =====================================================================================================
   2. Fälle zu 1b: Altfehler in unveränderten historischen Monaten
   ===================================================================================================== */

/** Gewöhnliche Änderungen neben den Altfehlern: Plan (Zelle), Ist (ungestempelter Tag), Struktur (Dienstart). */
const GEWOEHNLICH = async (weg, api) => {
  await api.aendern(weg, "LT", [z("abweichungen", "a1|2026-12-15", "F")], {}, " abweichung");
  await api.aendern(weg, "PL", [z("erfassung", "b1|2026-12-01", { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" })], {}, " ist");
  await api.aendern(weg, "LT", [], { dienstarten: (w) => w.map((d) => (d.id === "F" ? { ...d, ende: "14:15" } : d)) }, " plan");
};

/* F22 1b: Die NICHT-Blockade ist heute schon erfüllt (Gestalt- und Fachprüfungen vergleichen mit dem gespeicherten Stand,
   unveränderte Einträge zählen nicht) und unten als grüner Test gepinnt. Der kontrollierte Prüflauf, der Altfehler der
   Leitung meldet (früher KUENFTIG_1B, it.todo), ist mit C4 gebaut und in varc-c4-hinweis.test.js geprüft. */
describe("W177 zu 1b: Altfehler blockieren gewöhnliche Änderungen nicht (heute erfüllt, muss so bleiben)", () => {
  it.each([...Object.keys(ALTFEHLER).map((f) => [f, [f]]), ["alle zusammen", Object.keys(ALTFEHLER)]])("%s: Vollweg und NEU nehmen an, gleiche Ablage, Altfehler unverändert", async (_n, liste) => {
    const bestand = ausgangsbestand({ altfehler: liste });
    const voll = await lauf(vi, NEU, bestand, (api) => GEWOEHNLICH("voll", api));
    const teil = await lauf(vi, NEU, bestand, (api) => GEWOEHNLICH("teil", api));
    for (const e of [voll, teil]) expect(schreibend(e).map((x) => x.status)).toEqual([200, 200, 200]);
    expect(bestandUnterschiede(voll.gespeichert, teil.gespeichert)).toEqual([]);
    /* Die Altfehler waren wirklich da und sind es noch: nicht still „repariert“ oder entfernt. */
    const vorher = bestand.mandanten[0];
    for (const e of [voll, teil]) {
      const nachher = e.gespeichert.mandanten[0];
      for (const f of ["abweichungen", "erfassung", "einstempeln", "istEingefroren", "monatsabschluss"])
        for (const k of Object.keys(vorher[f] || {})) if (/2025-0[2-5]/.test(k)) expect(nachher[f][k], `${f}.${k}`).toEqual(vorher[f][k]);
    }
  });
});

/** Schutzprüfungen, die IMMER blockieren — mit allen Altfehlern im Bestand, auf beiden Wegen. Erwartet je Weg. */
const SCHUTZ = Object.freeze([
  { name: "Rechte: Betriebsrat schreibt nicht", art: "rechte",
    schritt: (weg, api) => api.aendern(weg, "BR", [z("abweichungen", "m0|2026-12-15", "F")]),
    voll: { status: 403 }, teil: { status: 403 }, unveraendert: ["abweichungen", "m0|2026-12-15"] },
  { name: "Rechte: Beschäftigte ändern keine fremde Zelle (Vollweg verwirft still)", art: "rechte",
    schritt: (weg, api) => api.aendern(weg, "A1", [z("abweichungen", "b1|2026-12-18", "F")]),
    voll: { status: 200 }, teil: { status: 403, code: "TEILE_FREMD" }, unveraendert: ["abweichungen", "b1|2026-12-18"] },
  { name: "Rechte: Beschäftigte ändern keine Struktur (beide verwerfen still)", art: "rechte",
    schritt: (weg, api) => api.aendern(weg, "A1", [], { dienstarten: (w) => w.map((d) => (d.id === "S" ? { ...d, ende: "22:30" } : d)) }),
    voll: { status: 200 }, teil: { status: 200 }, unveraendert: ["dienstarten"] },
  { name: "Rechte: Beschäftigte setzen keine Ist-Zeit über den Plan (beide verwerfen still)", art: "rechte",
    schritt: (weg, api) => api.aendern(weg, "A1", [z("erfassung", "a1|2026-12-01", { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" })]),
    voll: { status: 200 }, teil: { status: 200 }, unveraendert: ["erfassung", "a1|2026-12-01"] },
  { name: "Mandant: zweiter Betrieb schreibt nicht in den ersten", art: "mandant",
    schritt: async (weg, api) => {
      const g1 = await api.lesen("LT"), g2 = await api.lesen("L2");
      const fremd = kopie(g1.bestand.mandanten[0]); fremd.abweichungen["a1|2026-12-24"] = "N";
      return weg === "voll" ? api.voll("L2", { bestand: { ...g2.bestand, mandanten: [g2.bestand.mandanten[0], fremd] }, etag: g2.etag, durch: "Pruefung" })
        : api.teile("L2", { ...api.delta(g2, [z("abweichungen", "a1|2026-12-24", "N")]), betrieb: "m1" });
    },
    voll: { status: 403 }, teil: { status: 422, code: "TEILE_UNGUELTIG" }, unveraendert: ["abweichungen", "a1|2026-12-24"] },
  { name: "Integrität: Stempel unveränderlich", art: "integritaet",
    schritt: (weg, api) => api.aendern(weg, "LT", [z("einstempeln", "a1|2026-11-30", { start: "04:00", ende: "14:05", quelle: "app" })]),
    voll: { status: 403, code: "STEMPEL_UNVERAENDERLICH" }, teil: { status: 422, code: "TEILE_UNGUELTIG" }, unveraendert: ["einstempeln", "a1|2026-11-30"] },
  { name: "Integrität: Ist-Zeit eines gestempelten Tages", art: "integritaet",
    schritt: (weg, api) => api.aendern(weg, "LT", [z("erfassung", "a1|2026-11-30", { start: "06:00", ende: "15:00", bestaetigt: true, grund: "" })]),
    voll: { status: 403, code: "STEMPEL_UNVERAENDERLICH" }, teil: { status: 403, code: "STEMPEL_UNVERAENDERLICH" }, unveraendert: ["erfassung", "a1|2026-11-30"] },
  { name: "Integrität: veralteter Stand derselben Angabe", art: "integritaet",
    schritt: async (weg, api) => {
      const g = await api.lesen("LT");
      await api.aendern(weg, "LT", [z("abweichungen", "a1|2026-12-20", "F")]);
      return weg === "voll" ? api.voll("LT", api.vollRumpf(g, [z("abweichungen", "a1|2026-12-20", "N")]))
        : api.teile("LT", api.delta(g, [z("abweichungen", "a1|2026-12-20", "N")]));
    },
    voll: { status: 409 }, teil: { status: 409, code: "TEILE_KONFLIKT" }, wert: ["abweichungen", "a1|2026-12-20", "F"] },
  { name: "Integrität: abgeschlossener Monat", art: "integritaet",
    schritt: async (weg, api) => {
      await api.abschluss("LT", { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true });
      return api.aendern(weg, "LT", [z("erfassung", "b1|2026-10-17", { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" })]);
    },
    voll: { status: 403, code: "MONAT_ABGESCHLOSSEN" }, teil: { status: 403, code: "MONAT_ABGESCHLOSSEN" }, unveraendert: ["erfassung", "b1|2026-10-17"] },
  { name: "Integrität: neue Einteilung mit unbekannter Dienstart", art: "integritaet",
    schritt: (weg, api) => api.aendern(weg, "LT", [z("abweichungen", "m0|2026-12-20", "Q")]),
    voll: { status: 403 }, teil: { status: 403 }, unveraendert: ["abweichungen", "m0|2026-12-20"] },
  { name: "Sicherheit (Arbeitsschutz): neue Ruhezeitverletzung", art: "sicherheit",
    schritt: (weg, api) => api.aendern(weg, "LT", [z("abweichungen", "a1|2026-11-30", "N"), z("abweichungen", "a1|2026-12-01", "F")]),
    voll: { status: 403, code: "REGEL_SPERRE" }, teil: { status: 403, code: "REGEL_SPERRE" }, unveraendert: ["abweichungen", "a1|2026-12-01"] },
  { name: "Sicherheit (Arbeitsschutz): Strukturänderung mit Folge im Horizont von 120 Tagen", art: "sicherheit",
    schritt: (weg, api) => api.aendern(weg, "LT", [], { dienstarten: (w) => w.map((d) => (d.id === "N" ? { ...d, start: "21:00", ende: "07:30" } : d)) }),
    voll: { status: 403, code: "REGEL_SPERRE" }, teil: { status: 403, code: "REGEL_SPERRE" }, unveraendert: ["dienstarten"] },
]);

describe("W177 zu 1b: Sicherheits-, Integritäts-, Rechte- und Mandantenprüfungen blockieren immer (auch neben allen Altfehlern)", () => {
  it.each(SCHUTZ.map((s) => [s.name, s]))("%s", async (_n, s) => {
    for (const altfehler of [[], Object.keys(ALTFEHLER)]) {
      const bestand = ausgangsbestand({ altfehler });
      for (const weg of ["voll", "teil"]) {
        let a;
        const e = await lauf(vi, NEU, bestand, async (api) => { a = await s.schritt(weg, api); });
        const soll = s[weg];
        expect(a.status, `${weg}, Altfehler ${altfehler.length}: ${a.text.slice(0, 200)}`).toBe(soll.status);
        if (soll.code) expect(JSON.parse(a.text).code, weg).toBe(soll.code);
        const m1 = e.gespeichert.mandanten[0], m0 = bestand.mandanten[0];
        if (s.unveraendert) {
          const [f, k] = s.unveraendert;
          expect(k ? m1[f][k] : m1[f], `${weg}: ${f}${k ? `.${k}` : ""} unverändert`).toEqual(k ? m0[f][k] : m0[f]);
        }
        if (s.wert) expect(m1[s.wert[0]][s.wert[1]], weg).toBe(s.wert[2]);
        /* Mandantentrennung: Der zweite Betrieb bleibt unberührt (kein Fall schreibt dort wirksam). */
        expect(e.gespeichert.mandanten[1].abweichungen, weg).toEqual(bestand.mandanten[1].abweichungen);
      }
    }
  });
  it("jede der vier Klassen ist vertreten", () => {
    expect([...new Set(SCHUTZ.map((s) => s.art))].sort()).toEqual(["integritaet", "mandant", "rechte", "sicherheit"]);
  });
});


/* =====================================================================================================
   3. Fälle zu 2b: Grenzmonat der Lösch- und Standortfristen; ältere fällige Löschungen
   ===================================================================================================== */

const ST = stichtage({}, FEST.heute);                       // Vorgaben: Plandaten 24 Monate, Gründe/Standort 3 Monate
const tagPlus = (t, d) => new Date(Date.parse(`${t}T12:00:00Z`) + d * 86400000).toISOString().slice(0, 10);
const GRENZE = [-1, 0, 1];                                  // Tag davor, Tag selbst, Tag danach
/** Einträge an beiden Grenzen: Plan-Stichtag (Einteilung, Ist, Stempel) und Standort-Stichtag (Stempel ohne Ort). */
const grenzEintraege = (b) => grenzEintraegeZu(b, ST);
const loeschen = async (api) => { const v = await api.loeschlauf("LT", { vorschau: true }); return api.loeschlauf("LT", { bestaetigt: v.j && v.j.kennung }); };
const tageVon = (m, f) => Object.keys(m[f] || {}).map((k) => k.split("|")[1]).filter(Boolean);

describe("W177 zu 2b: Grenzmonat und ältere fällige Löschungen", () => {
  it("Stichtage der Vorgabe (Bezug der Fälle): Plandaten 2024-12-03, Standort 2026-09-03", () => {
    expect([ST.plan, ST.standort]).toEqual(["2024-12-03", "2026-09-03"]);
  });

  it("Löschlauf: alles vor dem Plan-Stichtag ist weg — Grenzmonat (Tag davor) und alle älteren Monate; Tag selbst und danach bleiben; NEU gleich heute", async () => {
    const bestand = ausgangsbestand({ standortAlt: false, zusatz: grenzEintraege });
    const neu = await lauf(vi, NEU, bestand, async (api) => { expect((await loeschen(api)).status).toBe(200); });
    /* Referenz ist hier der heutige Löschweg (POST /api/loeschlauf gibt es nur mit Teilweg; ohne ihn baut die Oberfläche
       den Voll-PUT selbst). Bis AP 7 ist NEU gleich heute; danach misst der Vergleich die Umsetzung. */
    const ref = await lauf(vi, HEUTE, bestand, async (api) => { expect((await loeschen(api)).status).toBe(200); });
    expect(bestandUnterschiede(ref.gespeichert, neu.gespeichert)).toEqual([]);
    const m = neu.gespeichert.mandanten[0], m0 = bestand.mandanten[0];
    for (const f of ["abweichungen", "erfassung", "einstempeln"]) {
      /* Vorher gab es Fälliges in mehreren alten Monaten (ältere, längst fällige Löschungen). */
      expect(new Set(tageVon(m0, f).filter((t) => t < ST.plan).map((t) => t.slice(0, 7))).size, f).toBeGreaterThanOrEqual(3);
      expect(tageVon(m, f).filter((t) => t < ST.plan), f).toEqual([]);
      for (const d of [0, 1]) expect(m[f][`a1|${tagPlus(ST.plan, d)}`], `${f} Tag ${d}`).toEqual(m0[f][`a1|${tagPlus(ST.plan, d)}`]);
    }
    /* Junge Daten bleiben unberührt (Grenzmonat der Standortfrist ohne Ortsangaben: nichts zu löschen). */
    for (const d of GRENZE) expect(m.einstempeln[`b1|${tagPlus(ST.standort, d)}`]).toEqual(m0.einstempeln[`b1|${tagPlus(ST.standort, d)}`]);
  });

  it("nach dem Löschlauf: Ist, Stempel und Einteilungen jenseits der Frist kommen über keinen Weg zurück (B-W177-1 behoben, F36/W188)", async () => {
    const bestand = ausgangsbestand({ standortAlt: false, zusatz: grenzEintraege });
    const ergebnis = {};
    for (const weg of ["voll", "teil"]) {
      const e = await lauf(vi, NEU, bestand, async (api) => {
        const alt = await api.lesen("LT");                                       // alte Kopie vor dem Löschlauf
        await loeschen(api);
        const ma = alt.bestand.mandanten[0];
        const zur = [];
        for (const k of [`a1|${tagPlus(ST.plan, -1)}`, "a1|2024-10-03"]) {
          zur.push(z("erfassung", k, ma.erfassung[k]));
          zur.push(z("abweichungen", k, ma.abweichungen[k] || "F"));
        }
        await api.aendern(weg, "LT", zur, {}, " zurueck");
      });
      ergebnis[weg] = e;
      expect(schreibend(e).map((x) => x.status), weg).toEqual([200, 200, 200]);
      const m = e.gespeichert.mandanten[0];
      for (const k of [`a1|${tagPlus(ST.plan, -1)}`, "a1|2024-10-03"]) {
        expect(m.erfassung[k], `${weg} erfassung ${k}`).toBeUndefined();
        expect(m.einstempeln[k], `${weg} einstempeln ${k}`).toBeUndefined();
        /* Befund B-W177-1, behoben mit F36 (W188, Betreiberentscheidung 2026-12-05 11:00): Bis dahin ließ sich eine
           Einteilung jenseits der Plandatenfrist nach dem Löschlauf wieder speichern (dieser Pin stand auf toBeDefined).
           Jetzt übernimmt bestandSchreiben sie nicht (plandaten-frist.mjs), auf beiden Wegen gleich — 200 mit Hinweis,
           wie die verworfenen Ist-Zeiten. Variante C muss dasselbe tun (Orakel). */
        expect(m.abweichungen[k], `${weg} abweichungen ${k}`).toBeUndefined();
      }
    }
    expect(bestandUnterschiede(ergebnis.voll.gespeichert, ergebnis.teil.gespeichert)).toEqual([]);
  });

  it("Standort-Stichtag (Grenzmonat 2026-09): Ortsangaben kommen vor dem Stichtag nie dazu; ab dem Stichtag ist es eine Stempeländerung", async () => {
    const bestand = ausgangsbestand({ standortAlt: false, zusatz: grenzEintraege });
    const ort = { start: "05:58", ende: "14:05", quelle: "app", ortStart: "Haus", geprueftStart: true, innerhalbStart: true };
    const soll = { voll: [200, 403, 403], teil: [422, 422, 422] };
    const ergebnis = {};
    for (const weg of ["voll", "teil"]) {
      const e = await lauf(vi, NEU, bestand, async (api) => {
        for (const d of GRENZE) await api.aendern(weg, "LT", [z("einstempeln", `b1|${tagPlus(ST.standort, d)}`, ort)], {}, ` ort ${d}`);
      });
      ergebnis[weg] = e;
      expect(schreibend(e).map((x) => x.status), weg).toEqual(soll[weg]);
      for (const d of GRENZE) expect(e.gespeichert.mandanten[0].einstempeln[`b1|${tagPlus(ST.standort, d)}`], `${weg} ${d}`)
        .toEqual(bestand.mandanten[0].einstempeln[`b1|${tagPlus(ST.standort, d)}`]);
    }
    expect(bestandUnterschiede(ergebnis.voll.gespeichert, ergebnis.teil.gespeichert)).toEqual([]);
  });

  /* C3 (F22 2b, früher it.todo AP 4): Variante C liest und schreibt zusätzlich die Grenzmonate der Plan- und der
     Standortfrist; stempelSichern und die Fristen (Löschlauf der Leitung, verworfene Kopien, Standort-Stichtag) rechnen
     auf diesen Monaten wie auf dem ganzen Bestand. Gezählt wird die Auswahl, die C gelesen und geschrieben hat. */
  const DEZEMBER = ["2026-10", "2026-11", "2026-12", "2027-01", "2027-02"];     // Umfeld ± 65 Tage um den 15.12.2026
  const ALT = ["2024-09", "2024-10", "2024-11", "2024-12", "2025-01", "2025-02"]; // Umfeld um den Tag vor dem Plan-Stichtag
  const sortiert = (...l) => [...new Set(l.flat())].sort().map((m) => `m1::${m}`);

  it("C3: Variante C liest beim Speichern die berührten Monate und die Grenzmonate, sonst keine alten Monate; gleiche Ablage", async () => {
    const bestand = ausgangsbestand({ standortAlt: false, zusatz: grenzEintraege });
    const schritt = (weg) => async (api) => { await api.aendern(weg, "LT", [z("abweichungen", "a1|2026-12-15", "F")], {}, " dezember"); };
    cWeg.wahl.length = 0;
    const teil = await lauf(vi, NEU, bestand, schritt("teil"));
    const voll = await lauf(vi, NEU, bestand, schritt("voll"));
    expect(cWeg.wahl).toEqual([sortiert(DEZEMBER, ST.plan.slice(0, 7), ST.standort.slice(0, 7))]);
    /* Die Grenzmonate tragen Einträge (also wirklich gelesen); ältere Monate mit Einträgen (2024-09 bis -11) nicht. */
    const m0 = bestand.mandanten[0];
    for (const mon of ["2024-12", "2026-09", "2024-09", "2024-10", "2024-11"])
      expect(Object.keys(m0.erfassung).some((k) => k.includes(`|${mon}-`)), mon).toBe(true);
    expect(schreibend(teil).map(ausgang)).toEqual(schreibend(voll).map(ausgang));
    expect(schreibend(teil).map((x) => x.status)).toEqual([200]);
    expect(bestandUnterschiede(voll.gespeichert, teil.gespeichert)).toEqual([]);
  });

  /* Fristwechsel am Monatsanfang: Mit heute 30.11. / 01.12. / 02.12.2026 steht der Plan-Stichtag am 30.11. / 01.12. /
     02.12.2024 und der Standort-Stichtag am 30.08. / 01.09. / 02.09.2026. Je Uhr: eine Zelle im Dezember 2026 und das
     Löschen einer abgelaufenen Ist-Zeit eines gestempelten Tags (Tag vor dem Plan-Stichtag, Löschlauf der Leitung über
     stempelSichern), dazu ein nicht abgelaufener gestempelter Tag (Stichtag selbst: Absage). */
  it.each([["Tag davor", "2026-11-30", "2024-11", "2026-08"], ["Tag selbst", "2026-12-01", "2024-12", "2026-09"],
    ["Tag danach", "2026-12-02", "2024-12", "2026-09"]])("C3: Fristwechsel, %s (heute %s): Grenzmonat wandert mit, Ergebnis gleich dem Vollweg", async (_n, heute, planMonat, standortMonat) => {
    const st = stichtage({}, heute);
    expect([st.plan.slice(0, 7), st.standort.slice(0, 7)]).toEqual([planMonat, standortMonat]);
    const bestand = ausgangsbestand({ standortAlt: false, zusatz: (b) => grenzEintraegeZu(b, st) });
    const uhr = Date.parse(`${heute}T09:15:00.000Z`);
    const davor = `a1|${tagPlus(st.plan, -1)}`, selbst = `a1|${st.plan}`;
    const schritte = (weg) => async (api) => {
      await api.aendern(weg, "LT", [z("abweichungen", "a1|2026-12-15", "F")], {}, " dezember");
      await api.aendern(weg, "LT", [z("erfassung", davor, null)], {}, " abgelaufen");
      await api.aendern(weg, "LT", [z("erfassung", selbst, null)], {}, " stichtag");
    };
    cWeg.wahl.length = 0;
    const teil = await lauf(vi, { ...NEU, uhr }, bestand, schritte("teil"));
    const voll = await lauf(vi, { ...NEU, uhr }, bestand, schritte("voll"));
    expect(cWeg.wahl).toEqual([sortiert(DEZEMBER, planMonat, standortMonat), sortiert(ALT, planMonat, standortMonat)]);
    expect(schreibend(teil).map(ausgang)).toEqual(schreibend(voll).map(ausgang));
    expect(schreibend(teil).map((x) => x.status)).toEqual([200, 200, 403]);
    expect(bestandUnterschiede(voll.gespeichert, teil.gespeichert)).toEqual([]);
    const m = teil.gespeichert.mandanten[0], m0 = bestand.mandanten[0];
    expect(m.erfassung[davor]).toBeUndefined();                              // abgelaufen: gelöscht
    expect(m.einstempeln[davor]).toEqual(m0.einstempeln[davor]);              // der Stempel bleibt (Datenschutzlauf)
    expect(m.erfassung[selbst]).toEqual(m0.erfassung[selbst]);                // nicht abgelaufen: unverändert
  });
});

/** Einträge an den Grenzen zu den Stichtagen `st` (Tag davor, selbst, danach). */
function grenzEintraegeZu(b, st) {
  const m = b.mandanten[0];
  for (const d of GRENZE) {
    const t = tagPlus(st.plan, d);
    m.abweichungen[`a1|${t}`] = "F";
    m.erfassung[`a1|${t}`] = { start: "06:00", ende: "14:05", bestaetigt: true, grund: "" };
    m.einstempeln[`a1|${t}`] = { start: "05:58", ende: "14:05", quelle: "app" };
    const s = tagPlus(st.standort, d);
    m.einstempeln[`b1|${s}`] = { start: "05:58", ende: "14:05", quelle: "app" };
    m.erfassung[`b1|${s}`] = { start: "06:00", ende: "14:05", bestaetigt: true, grund: "" };
  }
}

/* =====================================================================================================
   4. Parallelität und Rückweg
   ===================================================================================================== */

/** Gleichzeitige Anfragen derselben Folge. Erwartet: jede 200 oder ein sauberer 409, nichts halb gespeichert. */
const PARALLEL = Object.freeze([
  { name: "zwei Teiländerungen verschiedener Zellen aus demselben Stand", async spiel(api) {
    const gL = await api.lesen("LT"), gP = await api.lesen("PL");
    return Promise.all([api.teile("LT", api.delta(gL, [z("abweichungen", "a1|2026-12-20", "F")])), api.teile("PL", api.delta(gP, [z("abweichungen", "b1|2026-12-21", "N")]))]);
  }, wirkung: [["abweichungen", "a1|2026-12-20", "F"], ["abweichungen", "b1|2026-12-21", "N"]] },
  { name: "zwei Teiländerungen derselben Zelle", async spiel(api) {
    const gL = await api.lesen("LT"), gP = await api.lesen("PL");
    return Promise.all([api.teile("LT", api.delta(gL, [z("abweichungen", "a1|2026-12-20", "F")])), api.teile("PL", api.delta(gP, [z("abweichungen", "a1|2026-12-20", "N")]))]);
  }, eineVon: ["abweichungen", "a1|2026-12-20", ["F", "N"]] },
  { name: "Teiländerung und Stempel", async spiel(api) {
    const g = await api.lesen("LT");
    return Promise.all([api.teile("LT", api.delta(g, [z("abweichungen", "a1|2026-12-22", "F")])), api.stempeln("A1", "start")]);
  }, wirkung: [["abweichungen", "a1|2026-12-22", "F"]], stempel: true },
  { name: "Teiländerung und Monatsabschluss eines anderen Monats", async spiel(api) {
    const g = await api.lesen("LT");
    return Promise.all([api.teile("LT", api.delta(g, [z("abweichungen", "a1|2026-12-23", "F")])),
      api.abschluss("PL", { aktion: "abschliessen", monat: "2026-09", trotzPrueffaellen: true })]);
  }, wirkung: [["abweichungen", "a1|2026-12-23", "F"]], abschluss: "2026-09" },
  { name: "Teiländerung einer Ist-Zeit und Abschluss desselben Monats", async spiel(api) {
    const g = await api.lesen("LT");
    return Promise.all([api.teile("LT", api.delta(g, [z("erfassung", "b1|2026-10-17", { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" })])),
      api.abschluss("PL", { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true })]);
  }, abschluss: "2026-10", entweder: ["erfassung", "b1|2026-10-17"] },
  { name: "Vollweg und Stempel (Referenz)", async spiel(api) {
    const g = await api.lesen("LT");
    return Promise.all([api.voll("LT", api.vollRumpf(g, [z("abweichungen", "a1|2026-12-24", "F")])), api.stempeln("A1", "start")]);
  }, wirkung: [["abweichungen", "a1|2026-12-24", "F"]], stempel: true },
]);

describe("W177 Parallelität: gleichzeitige Teiländerungen, Stempel und Abschluss", () => {
  it.each(PARALLEL.map((p) => [p.name, p]))("%s: 200 oder sauberer 409, Wirkung genau der angenommenen Anfragen, Ablage streng lesbar", async (_n, p) => {
    let antworten;
    const e = await lauf(vi, NEU, ausgangsbestand(), async (api) => { antworten = await p.spiel(api); });
    for (const a of antworten) expect([200, 409], `${a.schritt}: ${a.text.slice(0, 200)}`).toContain(a.status);
    const m = e.gespeichert.mandanten[0];
    const ok = antworten.map((a) => a.status === 200);
    (p.wirkung || []).forEach(([f, k, w], i) => { if (ok[i]) expect(m[f][k], `${f}.${k}`).toBe(w); else expect(m[f][k], `${f}.${k}`).not.toBe(w); });
    if (p.eineVon) expect(p.eineVon[2]).toContain(m[p.eineVon[0]][p.eineVon[1]]);
    if (p.eineVon) expect(ok.filter(Boolean).length).toBeGreaterThanOrEqual(1);
    if (p.stempel && ok[1]) expect(m.einstempeln[`a1|${FEST.heute}`] && m.einstempeln[`a1|${FEST.heute}`].start).toBeTruthy();
    if (p.abschluss && ok[1]) expect(m.monatsabschluss[p.abschluss]).toBeTruthy();
    /* Ist-Zeit gegen Abschluss: nie beides — entweder die Ist-Zeit vor dem Abschluss, oder der Abschluss ohne sie. */
    if (p.entweder) {
      const ist = m[p.entweder[0]][p.entweder[1]];
      if (ist !== undefined && m.monatsabschluss[p.abschluss]) {
        const eingefroren = m.istEingefroren[p.entweder[1]];                // istEingefroren: "<person>|<tag>" → eingefrorenes Ist
        expect(eingefroren, "abgeschlossen mit Ist-Zeit: dann im eingefrorenen Stand").toBeTruthy();
      }
    }
    /* Der zweite Betrieb bleibt unberührt. */
    expect(e.gespeichert.mandanten[1].abweichungen).toEqual(ausgangsbestand().mandanten[1].abweichungen);
  });
  /* AP 6 (Plan §1.3 Nr. 2, §4 C2): Einen eigenen Drei-Wege-Abgleich braucht C nicht. Ein veralteter Stand mit anderer
     Zelle schreibt C unmittelbar; trifft er dieselbe Zelle, fällt die Anfrage auf Stufe 1 zurück ("abgleich"), gezählt im
     Arbeitsspeicher (rueckfaelle(), bewusst nicht im Betriebsprotokoll, I9). */
  it("AP 6: veralteter Stand: andere Zelle schreibt C, dieselbe Zelle fällt gezählt auf Stufe 1 zurück; Ergebnis gleich dem Vollweg", async () => {
    let rueckfall;
    const schritte = (weg) => async (api) => {
      const { rueckfaelle } = await import("../server/lib/teilweg-auswahl.mjs");
      const vorher = rueckfaelle();
      const gL = await api.lesen("LT"), gP = await api.lesen("PL");
      const schreibe = (r, g, zellen) => (weg === "voll" ? api.voll(r, api.vollRumpf(g, zellen)) : api.teile(r, api.delta(g, zellen)));
      await schreibe("LT", gL, [z("abweichungen", "a1|2026-12-20", "F")]);
      /* Veraltet, andere Zelle: Der Voll-PUT weist jeden veralteten Stand ab (409), der Teilweg vergleicht je Zelle
         (schon Stufe 1). Die Referenz trägt dieselbe Änderung deshalb nach dem Neuladen ein. */
      await schreibe("PL", weg === "voll" ? await api.lesen("PL") : gP, [z("abweichungen", "b1|2026-12-21", "N")]);
      await schreibe("PL", gP, [z("abweichungen", "a1|2026-12-20", "N")]);   // veraltet, dieselbe Zelle
      rueckfall = Object.fromEntries(Object.entries(rueckfaelle()).map(([g, n]) => [g, n - (vorher[g] || 0)]).filter(([, n]) => n));
    };
    const vorherC = cWeg.geschrieben;
    const teil = await lauf(vi, NEU, ausgangsbestand(), schritte("teil"));
    expect(cWeg.geschrieben - vorherC).toBe(2);
    expect(rueckfall).toEqual({ abgleich: 1 });
    const voll = await lauf(vi, NEU, ausgangsbestand(), schritte("voll"));
    const stufe1 = await lauf(vi, HEUTE, ausgangsbestand(), schritte("teil"));
    expect(schreibend(teil).map((x) => x.status)).toEqual([200, 200, 409]);
    expect(schreibend(voll).map((x) => x.status)).toEqual([200, 200, 409]);
    expect(schreibend(teil).map(ausgang)).toEqual(schreibend(stufe1).map(ausgang));
    expect(bestandUnterschiede(voll.gespeichert, teil.gespeichert)).toEqual([]);
    const m = teil.gespeichert.mandanten[0];
    expect([m.abweichungen["a1|2026-12-20"], m.abweichungen["b1|2026-12-21"]]).toEqual(["F", "N"]);
  });
});

/** W147-Folgen für den Rückweg (Antworten und alle Dateien byte-gleich). */
const RUECKWEG_FOLGEN = ["zellwechsel", "stempel-korrektur", "loeschlauf", "altfehler"];
/** Werte, die NICHT „an“ sind (Schalter gelten nur bei genau `true`, schalter.mjs). „true“ selbst setzt W177 nie. */
const NICHT_AN = ["false", "1", "TRUE", " true", "ja"];
const w147api = (api) => ({ ...api,
  delta: (g, _r, zellen, kern) => api.delta(g, zellen, kern),
  vollRumpf: (g, aendern) => { const b = kopie(g.bestand); aendern(b.mandanten[0]); return { bestand: b, etag: g.etag, durch: "Pruefung" }; },
  loeschlauf: async (r, rumpf) => (await api.loeschlauf(r, rumpf)).j,
});

describe("W177 Rückweg: Schalter nicht genau „true“ ⇒ byte-gleich zum heutigen Verhalten", () => {
  it.each(RUECKWEG_FOLGEN.map((n) => [n]))("%s", async (name) => {
    const sz = SZENARIEN.find((s) => s.name === name);
    const bestand = bestandW147({ altfehler: !!sz.altfehler, standortAlt: sz.standortAlt !== false });
    const heute = await lauf(vi, HEUTE, bestand, (api) => sz.schritte(w147api(api)));
    expect(schreibend(heute).length).toBeGreaterThan(0);
    for (const wert of NICHT_AN) {
      const l = { name: wert, umgebung: { ...HEUTE.umgebung, CENTRIC_TEILPUT_INKREMENTELL: wert } };
      expect(unterschiede(heute, await lauf(vi, l, bestand, (api) => sz.schritte(w147api(api)))), `CENTRIC_TEILPUT_INKREMENTELL=${JSON.stringify(wert)}`).toEqual([]);
    }
  });
  it("Selbsttest: eine echte Abweichung fällt auf", async () => {
    const sz = SZENARIEN.find((s) => s.name === "zellwechsel");
    const bestand = bestandW147();
    const a = await lauf(vi, HEUTE, bestand, (api) => sz.schritte(w147api(api)));
    const b = await lauf(vi, HEUTE, bestand, async (api) => { await sz.schritte(w147api(api)); await api.aendern("teil", "LT", [z("abweichungen", "m0|2026-12-27", "F")]); });
    expect(unterschiede(a, b).length).toBeGreaterThan(0);
  });
  it("AP 7: CENTRIC_TEILPUT_INKREMENTELL=true ohne CENTRIC_TEILSPEICHERUNG wirkt nicht (byte-gleich zum Server ohne Teilweg)", async () => {
    const schritte = async (api) => {
      const g = await api.lesen("LT");
      await api.voll("LT", api.vollRumpf(g, [z("abweichungen", "a1|2026-12-15", "F")]));
      await api.stempeln("A1", "start");
      await api.korrektur("LT", { personId: "a1", datum: "2026-12-02", start: "05:58", ende: "14:30", grund: "Ausstempeln zu früh" });
      await api.abschluss("LT", { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true });
      await api.teile("LT", { format: 1, epoche: "", zellen: [] });
    };
    const ohne = { CENTRIC_TEILSPEICHERUNG: undefined, CENTRIC_TEILPUT_INKREMENTELL: undefined };
    const vorherC = cWeg.geschrieben;
    const a = await lauf(vi, { umgebung: ohne }, ausgangsbestand(), schritte);
    const b = await lauf(vi, { umgebung: { ...ohne, CENTRIC_TEILPUT_INKREMENTELL: "true" } }, ausgangsbestand(), schritte);
    expect(unterschiede(a, b)).toEqual([]);
    expect(b.antworten.at(-1).status).toBe(404);                              // kein Teilweg
    expect(schreibend(b).slice(0, -1).map((x) => x.status)).toEqual([200, 200, 200, 200]);
    expect(cWeg.geschrieben).toBe(vorherC);
  });
});

/* =====================================================================================================
   Image-Wechsel (AP 7): Was C geschrieben hat, liest der Vorstand unverändert.
   Abweichung vom Plan-Stand 05.12. (73cb0ceb, 5a1dca7b): Diese Images stehen nicht mehr in der Rückwegkette; Bezug ist
   f8adcaca, der Rückweg der Auslieferung 4bf (13.12.). Die CI checkt flach aus und kennt den Commit nicht. Deshalb
   immer: (a) dieselben Dateien wie Stufe 1 (kein eigenes Format) und (b) ein frischer Prozess mit Schalter aus liest und
   schreibt darauf. Wo der Commit vorliegt, läuft (b) zusätzlich mit dessen echtem Servercode.
   ===================================================================================================== */

const VORSTAND = "f8adcaca";
const WURZEL = fileURLToPath(new URL("..", import.meta.url));
const vorstandDa = (() => {
  try { execFileSync("git", ["cat-file", "-e", `${VORSTAND}^{commit}`], { cwd: WURZEL, stdio: "ignore" }); return true; } catch { return false; }
})();

describe("W177 Image-Wechsel: der Vorstand liest den unter C geschriebenen Stand unverändert", () => {
  const schritte = async (api) => {
    await api.aendern("teil", "LT", [z("abweichungen", "a1|2026-12-15", "F"), z("abweichungen", "b1|2026-12-17", null)]);
    await api.aendern("teil", "PL", [z("erfassung", "b1|2026-12-01", { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" })]);
    await api.aendern("teil", "LT", [z("abweichungen", "m0|2027-06-10", "F")]);       // neue Scherbe
    await api.aendern("teil", "LT", [z("abweichungen", "m0|2027-07-10", "F")]);
    await api.aendern("teil", "LT", [z("abweichungen", "m0|2027-07-10", null)]);      // Scherbe entfällt wieder
  };
  let c;
  beforeAll(async () => {
    const vorher = cWeg.geschrieben;
    c = await lauf(vi, NEU, ausgangsbestand(), schritte);
    expect(cWeg.geschrieben - vorher).toBe(5);
    expect(schreibend(c).map((x) => x.status)).toEqual([200, 200, 200, 200, 200]);
  });

  /** Die Dateien des C-Laufs in eine neue Ablage legen und mit dem Servercode unter `code` in eigenem Prozess öffnen. */
  async function vorstandLiest(code) {
    const daten = await mkdtemp(path.join(tmpdir(), "centric-w177-image-"));
    try {
      for (const [n, text] of Object.entries(c.dateien)) {
        await mkdir(path.dirname(path.join(daten, n)), { recursive: true });
        await writeFile(path.join(daten, n), text);
      }
      const aus = execFileSync(process.execPath, [path.join(WURZEL, "pruefungen/hilfen/w177-vorstand-lesen.mjs"), code],
        { cwd: code, env: { PATH: process.env.PATH, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien",
          CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER, CENTRIC_TEILSPEICHERUNG: "true" }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      return JSON.parse(aus.trim().split("\n").at(-1));
    } finally { await rm(daten, { recursive: true, force: true }); }
  }
  const pruefen = (e) => {
    expect(e.get).toBe(200);
    expect(e.put).toBe(200);
    expect(bestandUnterschiede(c.gespeichert, e.gelesen)).toEqual([]);                 // streng: Scherben gegen Hash-Vermerk
    expect(bestandUnterschiede(c.gespeichert, e.nachPut)).toEqual(["m1.abweichungen.a1|2026-12-24"]);
  };

  it("kein eigenes Format: dieselben Dateien mit demselben Inhalt wie nach Stufe 1", async () => {
    const stufe1 = await lauf(vi, HEUTE, ausgangsbestand(), schritte);
    expect(Object.keys(c.dateien)).toEqual(Object.keys(stufe1.dateien));
    expect(Object.keys(c.dateien).filter((k) => !inhaltGleich(c.dateien[k], stufe1.dateien[k]))).toEqual([]);
  });
  it("frischer Prozess mit Schalter aus liest unverändert und schreibt darauf", async () => {
    pruefen(await vorstandLiest(WURZEL));
  });
  it.skipIf(!vorstandDa)(`Servercode ${VORSTAND} (nur mit voller Historie) liest unverändert und schreibt darauf`, async () => {
    const code = await mkdtemp(path.join(tmpdir(), "centric-w177-code-"));
    try {
      const archiv = path.join(code, "stand.tar");
      execFileSync("git", ["archive", "--format=tar", "-o", archiv, VORSTAND, "server", "src", "package.json"], { cwd: WURZEL });
      execFileSync("tar", ["-xf", archiv, "-C", code]);
      await symlink(path.join(WURZEL, "node_modules"), path.join(code, "node_modules"), "dir");
      pruefen(await vorstandLiest(code));
    } finally { await rm(code, { recursive: true, force: true }); }
  });
});


/* =====================================================================================================
   Rückweg auf ältere Bilder bei allen drei Lastschaltern (Aktivierung CENTRIC_TEILPUT_INKREMENTELL,
   CENTRIC_STEMPEL_SEGMENTWEISE, CENTRIC_BESTAND_FENSTER; Teilspeicherung ist in der Produktion bereits an).

   Geschrieben wird mit allen dreien: Teil-PUT nach Fensterabruf (Versionen aller Segmente aus der Fensterantwort),
   Teil-PUT auf einer neuen und einer entfallenden Scherbe, Kernänderung (Rückfall auf Stufe 1), Stempel segmentweise.
   Gelesen und beschrieben wird danach vom Servercode älterer Bilder ohne einen der Schalter (nur Teilspeicherung wie in
   der Produktion). Dateien: dieselben wie ohne die drei Schalter (kein eigenes Format).
   Bezüge: f8adcaca (Rückweg der Auslieferung 4bf) und 658fb808 (Bild der Auslieferung vom 17.12.2026); beide stehen nur
   mit voller Historie zur Verfügung (die CI checkt flach aus; dann läuft die Prüfung mit dem Stand dieses Baums).
   ===================================================================================================== */
const ALLE_DREI = Object.freeze({ name: "alle drei Lastschalter", umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: "true",
  CENTRIC_STEMPEL_SEGMENTWEISE: "true", CENTRIC_BESTAND_FENSTER: "true" } });
const KEINER = Object.freeze({ name: "keiner der drei", umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: undefined,
  CENTRIC_STEMPEL_SEGMENTWEISE: undefined, CENTRIC_BESTAND_FENSTER: "aus" } });
const BILDER = Object.freeze(["f8adcaca", "658fb808"]);

describe("W177 Rückweg: ältere Bilder lesen, was mit allen drei Lastschaltern geschrieben wurde", () => {
  /** @param {boolean} fenster Zellen nach einem Fensterabruf (nur mit BESTAND_FENSTER) statt nach dem vollen Abruf
      @param {boolean} hinweis vorher der Hinweislauf für Altfehler (nur unter C), der Mitteilung und Marke in den Betrieb schreibt */
  const folge = (fenster, hinweis = false) => async (api) => {
    if (hinweis) {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { altfehlerLauf } = await import("../server/lib/altfehler-hinweis.mjs");
      const erg = await altfehlerLauf(getStore({ name: "centric", consistency: "strong" }), { jetzt: new Date(FEST.uhr) });
      expect(erg).toMatchObject({ gemeldet: 1, fehler: 0 });
    }
    const lesenFuer = async (r) => (fenster ? api.lesenFenster(r, "2026-11", "2027-08") : api.lesen(r));
    const aendern = async (r, zellen, kern = {}) => api.teile(r, api.delta(await lesenFuer(r), zellen, kern), "");
    await aendern("LT", [z("abweichungen", "a1|2026-12-15", "F"), z("abweichungen", "b1|2026-12-17", null)]);
    await aendern("PL", [z("erfassung", "b1|2026-12-01", { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" })]);
    await aendern("LT", [z("abweichungen", "m0|2027-06-10", "F")]);                                  // neue Scherbe
    await aendern("LT", [z("abweichungen", "m0|2027-07-10", "F")]);
    await aendern("LT", [z("abweichungen", "m0|2027-07-10", null)]);                                  // Scherbe entfällt wieder
    await aendern("LT", [], { dienstarten: (w) => w.map((d) => (d.id === "F" ? { ...d, ende: "14:15" } : d)) });   // Kern: Rückfall
    api.zufallAb(100_000);
    const st = await api.stempeln("A1", "start");
    expect(st.status).toBe(200);
  };
  let alle, keiner, mitHinweis, fensterLauf, vorherC, vorherS;
  beforeAll(async () => {
    vorherC = cWeg.geschrieben; vorherS = stempelWeg.segmentweise;
    alle = await lauf(vi, ALLE_DREI, ausgangsbestand(), folge(true));
    fensterLauf = { c: cWeg.geschrieben - vorherC, stempel: stempelWeg.segmentweise - vorherS };
    keiner = await lauf(vi, KEINER, ausgangsbestand(), folge(false));
    mitHinweis = await lauf(vi, ALLE_DREI, ausgangsbestand({ altfehler: ["dienstartUnbekannt", "pauseUnplausibel"] }), folge(true, true));
  });
  it("die Schalter wirken wirklich: Teil-PUT über C (fünf Zellenänderungen), Stempel segmentweise", () => {
    expect(fensterLauf.c).toBe(5);
    expect(fensterLauf.stempel).toBe(1);
    expect(schreibend(alle).map((x) => x.status)).toEqual([200, 200, 200, 200, 200, 200, 200]);
    expect(schreibend(keiner).map((x) => x.status)).toEqual([200, 200, 200, 200, 200, 200, 200]);
  });
  it("kein eigenes Format: dieselben Dateien mit demselben Inhalt wie ohne die drei Schalter", () => {
    expect(Object.keys(alle.dateien)).toEqual(Object.keys(keiner.dateien));
    expect(Object.keys(alle.dateien).filter((k) => !inhaltGleich(alle.dateien[k], keiner.dateien[k]))).toEqual([]);
    expect(bestandUnterschiede(keiner.gespeichert, alle.gespeichert)).toEqual([]);
  });
  /** Der Stempel steht im gespeicherten Bestand (sonst wäre der Rückweg-Test leer). */
  it("der Stempel der Beschäftigten steht in der Ablage", () => {
    const e = alle.gespeichert.mandanten[0].einstempeln;
    expect(Object.keys(e).filter((k) => k.startsWith("a1|2026-12-03"))).toHaveLength(1);
  });

  async function altLiest(code, e0 = alle) {
    const daten = await mkdtemp(path.join(tmpdir(), "centric-w177-rueck-"));
    try {
      for (const [n, text] of Object.entries(e0.dateien)) {
        await mkdir(path.dirname(path.join(daten, n)), { recursive: true });
        await writeFile(path.join(daten, n), text);
      }
      const aus = execFileSync(process.execPath, [path.join(WURZEL, "pruefungen/hilfen/w177-vorstand-lesen.mjs"), code],
        { cwd: code, env: { PATH: process.env.PATH, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien",
          CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER, CENTRIC_TEILSPEICHERUNG: "true" }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      return JSON.parse(aus.trim().split("\n").at(-1));
    } finally { await rm(daten, { recursive: true, force: true }); }
  }
  const pruefenAlt = (e, e0 = alle) => {
    expect(e.get).toBe(200);
    expect(e.put).toBe(200);
    expect(bestandUnterschiede(e0.gespeichert, e.gelesen)).toEqual([]);
    expect(bestandUnterschiede(e0.gespeichert, e.nachPut)).toEqual(["m1.abweichungen.a1|2026-12-24"]);
  };
  it("dieser Stand ohne die Schalter liest streng, fensterlos und schreibt darauf (Schalter aus)", async () => {
    pruefenAlt(await altLiest(WURZEL));
  });
  it("Hinweislauf für Altfehler (nur unter C): Mitteilung und Marke stehen im Betrieb; dieser Stand ohne Schalter liest und schreibt darauf", async () => {
    const m1 = mitHinweis.gespeichert.mandanten[0];
    expect(m1.einstellungen.altfehlerHinweis).toBeTruthy();
    expect((m1.nachrichten || []).filter((n) => n.quelle && n.quelle.art === "altfehler").length).toBeGreaterThan(0);
    expect((mitHinweis.gespeichert.mandanten[1].nachrichten || []).filter((n) => n.quelle && n.quelle.art === "altfehler")).toEqual([]);
    pruefenAlt(await altLiest(WURZEL, mitHinweis), mitHinweis);
  });
  for (const bild of BILDER) {
    const da = (() => { try { execFileSync("git", ["cat-file", "-e", `${bild}^{commit}`], { cwd: WURZEL, stdio: "ignore" }); return true; } catch { return false; } })();
    it.skipIf(!da)(`Servercode ${bild} (nur mit voller Historie) liest streng und schreibt darauf (auch mit Hinweis)`, async () => {
      const code = await mkdtemp(path.join(tmpdir(), "centric-w177-code-"));
      try {
        const archiv = path.join(code, "stand.tar");
        execFileSync("git", ["archive", "--format=tar", "-o", archiv, bild, "server", "src", "package.json"], { cwd: WURZEL });
        execFileSync("tar", ["-xf", archiv, "-C", code]);
        await symlink(path.join(WURZEL, "node_modules"), path.join(code, "node_modules"), "dir");
        pruefenAlt(await altLiest(code));
        pruefenAlt(await altLiest(code, mitHinweis), mitHinweis);
      } finally { await rm(code, { recursive: true, force: true }); }
    });
  }
});

describe("W177 Netz prüft sich selbst", () => {
  it("NEU schreibt wirklich über Variante C", async () => {
    await orakel(ARTEN.find((a) => a.art === "abweichung"));
    expect(cWeg.geschrieben).toBeGreaterThan(0);
  });
  it("Orakel erkennt einen anderen Ausgang und eine andere Ablage", async () => {
    const { voll, teil } = await orakel(ARTEN[1]);
    const x = schreibend(teil)[0];
    expect(isGleich(ausgang(schreibend(voll)[0]), ausgang({ ...x, status: 409, text: JSON.stringify({ code: "TEILE_KONFLIKT" }) }))).toBe(false);
    const g = kopie(teil.gespeichert);
    g.mandanten[0].abweichungen["a1|2026-12-15"] = "N";
    g.mandanten[1].erfassung["c1|2026-12-01"] = null;
    expect(bestandUnterschiede(voll.gespeichert, g)).toEqual(["m1.abweichungen.a1|2026-12-15", "m2.erfassung.c1|2026-12-01"]);
  });
  it("HEUTE_ANDERS nennt nur Schritte, die es gibt, und jeder Eintrag hat einen Grund", () => {
    for (const [art, e] of Object.entries(HEUTE_ANDERS)) {
      const a = ARTEN.find((x) => x.art === art);
      expect(a, art).toBeTruthy();
      expect(e.grund.length, art).toBeGreaterThan(40);
      for (const i of Object.keys(e.schritte)) expect(Number(i), art).toBeLessThan(a.schritte.length);
    }
    expect(Object.keys(HEUTE_ANDERS_ABLAGE)).toEqual([]);
  });
});
