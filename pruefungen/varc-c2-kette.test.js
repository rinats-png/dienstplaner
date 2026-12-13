/* ==========================================================================
   Variante C, Schritt C2: Prüfungen auf der Auswahl, Aufruf im Teilweg hinter CENTRIC_TEILPUT_INKREMENTELL
   (docs/acc45/VARIANTE-C-PLAN.md §2, §3 I1/I4/I5/I8, §4 C2). Läufer: pruefungen/hilfen/w177-orakel.mjs (feste Uhr,
   feste Zufallsfolge, eigene Ablage je Lauf).

   1. Schalter aus (unbelegt und jeder Wert außer genau „true"; „true" ohne CENTRIC_TEILSPEICHERUNG): Antworten mit
      Kopfzeilen und alle Dateien BYTE-gleich zum Lauf ohne Variable; die Auswahl wird nie gelesen, der Segmentschreiber
      mit Parität nie gerufen.
   2. Schalter an: je Änderungsart und Rolle (Leitung, Planung, Beschäftigte, Leitung des zweiten Betriebs, Betriebsrat)
      dieselben Schritte über Stufe 1 und über C: Antworten byte-gleich, Ablage und Protokoll inhaltlich gleich (JSON
      ohne Schlüsselreihenfolge: der Segmentschreiber trägt den Standvermerk in anderer Reihenfolge fort). Gezählt wird,
      dass C wirklich geschrieben hat bzw. wo es auf Stufe 1 zurückfiel.
   3. konflikt, unbestimmt und epoche aus dem Segmentschreiber: 503, nichts geschrieben, eine Protokollzeile.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { ausgangsbestand, lauf, unterschiede } from "./hilfen/w177-orakel.mjs";

/* ---- Feste Zufallsfolge wie W177 ---- */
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

/* ---- Zähler am Schreiber: Auswahl gelesen, Segmentschreiber mit Parität; wahlweise ein erzwungenes Ergebnis ---- */
vi.mock("../server/lib/bestand.mjs", async (orig) => {
  const o = await orig();
  const z = () => globalThis.__varcC2 || { auswahl: 0, paritaet: 0, erzwingen: null };
  return { ...o,
    /* ausserhalb (C5): liest zusätzlich eine Scherbe, die nicht in der Auswahl der Kette steht — wie eine Kette, die
       Monatsdaten außerhalb der Auswahl trägt. */
    bestandLesenAuswahlStreng: (store, raum, waehle) => {
      z().auswahl += 1;
      const mehr = z().ausserhalb;
      return o.bestandLesenAuswahlStreng(store, raum, mehr ? (k) => { const w = waehle(k); return w ? [...w, mehr] : w; } : waehle);
    },
    teileSchreiben: (...a) => {
      const opt = a[3] || {};
      if (opt.paritaet === true) {
        z().paritaet += 1;
        if (z().erzwingen) return Promise.resolve({ ok: false, grund: z().erzwingen });
      }
      return o.teileSchreiben(...a);
    } };
});
/* struktur (C5): strukturAenderung erzwungen. Mit reinen Zellen ist sie heute nicht erreichbar (jede Kernänderung geht
   schon vor dem Lesen auf Stufe 1); der Rückfall sichert den Horizont, falls eine Zelle je Struktur ändert. */
vi.mock("../server/lib/schutzdurchsetzung.mjs", async (orig) => {
  const o = await orig();
  return { ...o, strukturAenderung: (...a) => (globalThis.__varcC2 && globalThis.__varcC2.struktur ? true : o.strukturAenderung(...a)) };
});

vi.setConfig({ testTimeout: 600_000, hookTimeout: 120_000 });

const STUFE1 = Object.freeze({ name: "Stufe 1", umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: undefined } });
const C = Object.freeze({ name: "Variante C", umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: "true" } });

const UMGEBUNG_VORHER = { CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE, CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
  CENTRIC_TEILPUT_INKREMENTELL: process.env.CENTRIC_TEILPUT_INKREMENTELL, CENTRIC_TEILSPEICHERUNG: process.env.CENTRIC_TEILSPEICHERUNG };
beforeAll(() => {
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
});
afterAll(() => {
  globalThis.__varcC2 = null;
  for (const [k, v] of Object.entries(UMGEBUNG_VORHER)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});

/** Ein Lauf mit Zählern. */
async function gezaehlt(laeufer, bestand, schritte, erzwingen = null, extra = {}) {
  globalThis.__varcC2 = { auswahl: 0, paritaet: 0, erzwingen, ...extra };
  try {
    const e = await lauf(vi, laeufer, bestand, schritte);
    return { ...e, zaehler: { auswahl: globalThis.__varcC2.auswahl, paritaet: globalThis.__varcC2.paritaet } };
  } finally { globalThis.__varcC2 = null; }
}

const json = (t) => { try { return { ok: true, w: JSON.parse(t) }; } catch { return { ok: false }; } };
/** Inhalt gleich: JSON ohne Schlüsselreihenfolge, Zeilenprotokolle je Zeile, sonst Text. */
function inhaltGleich(a, b) {
  if (a === b) return true;
  const ja = json(a), jb = json(b);
  /* Hülle der Dateiablage: `etag` ist der Hash der Bytes — bei gleichem Inhalt in anderer Schlüsselfolge anders. */
  const ohneEtag = (w) => (w && typeof w === "object" && "fassung" in w && "daten" in w ? { ...w, etag: null } : w);
  if (ja.ok && jb.ok) return isDeepStrictEqual(ohneEtag(ja.w), ohneEtag(jb.w));
  const la = a.split("\n"), lb = b.split("\n");
  return la.length === lb.length && la.every((x, i) => x === lb[i] || (json(x).ok && json(lb[i]).ok && isDeepStrictEqual(json(x).w, json(lb[i]).w)));
}
/** Unterschiede Stufe 1 ↔ C: Antworten byte-gleich (wie W147), Dateien dem Inhalt nach. */
function gleichwertig(a, b) {
  const aus = unterschiede({ ...a, dateien: {} }, { ...b, dateien: {} });
  for (const k of Object.keys(a.dateien)) if (!(k in b.dateien)) aus.push(`Datei nur in Stufe 1: ${k}`);
  for (const k of Object.keys(b.dateien)) if (!(k in a.dateien)) aus.push(`Datei nur in C: ${k}`);
  for (const k of Object.keys(a.dateien)) if (k in b.dateien && !inhaltGleich(a.dateien[k], b.dateien[k])) aus.push(`Datei ${k}`);
  return aus;
}

const z = (feld, k, neu) => ({ feld, k, neu });
const IST = (start, ende, bestaetigt = false) => ({ start, ende, bestaetigt, grund: "" });

/** Fälle: Schritte je Rolle über den Teilweg; `c` = Mindestzahl der Schreibvorgänge über C (0: alles Stufe 1). */
const FAELLE = Object.freeze([
  { fall: "abweichung", c: 5, schritte: [
    ["LT", [z("abweichungen", "a1|2026-12-15", "F"), z("abweichungen", "b1|2026-12-17", null)]],
    ["PL", [z("abweichungen", "b1|2026-12-16", "N")]],
    ["A1", [z("abweichungen", "a1|2026-12-18", "F")]],
    ["A1", [z("abweichungen", "b1|2026-12-18", "F")]],                     // fremde Person: 403 TEILE_FREMD
    ["L2", [z("abweichungen", "c1|2026-12-15", "F")]],
    ["L2", [z("abweichungen", "a1|2026-12-16", "F")]],                     // Person des anderen Betriebs
    ["BR", [z("abweichungen", "m0|2026-12-15", "F")]],
    ["LT", [z("abweichungen", "a1|2026-11-30", "N"), z("abweichungen", "a1|2026-12-01", "F")]],   // Ruhezeit über die Monatsgrenze
    ["LT", [z("abweichungen", "m0|2026-12-20", "Q")]],                     // unbekannte Dienstart
    ["LT", [z("abweichungen", "m0|2026-12-31", "N"), z("abweichungen", "m0|2027-01-01", "-")]],  // Jahresgrenze
  ] },
  { fall: "ist", c: 3, schritte: [
    ["LT", [z("erfassung", "b1|2026-12-01", IST("06:00", "14:00"))]],
    ["PL", [z("erfassung", "m0|2026-12-01", IST("06:00", "13:00", true))]],
    ["A1", [z("erfassung", "a1|2026-12-01", IST("06:00", "14:00"))]],      // eigene Ist-Zeit
    ["L2", [z("erfassung", "c1|2026-12-01", IST("06:00", "14:00"))]],
    ["BR", [z("erfassung", "b1|2026-11-25", IST("06:00", "14:00"))]],
    ["LT", [z("erfassung", "a1|2026-11-30", IST("06:00", "15:00", true))]],   // gestempelter Tag
  ] },
  { fall: "abschluss", c: 3, vorlauf: async (api) => { await api.abschluss("LT", { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true }); },
    schritte: [
      ["LT", [z("abweichungen", "a1|2026-10-17", "-")]],
      ["LT", [z("erfassung", "a1|2026-10-10", IST("06:00", "13:00", true))]],
      ["PL", [z("abweichungen", "b1|2026-10-24", "F")]],
      ["A1", [z("erfassung", "a1|2026-10-17", IST("06:00", "14:00"))]],
      ["L2", [z("abweichungen", "c1|2026-10-17", "-")]],
      ["LT", [z("abweichungen", "a1|2026-12-10", "-")]],
    ] },
  /* Die geänderte Zelle allein liegt im Dezember; die Ruhezeit hängt am gespeicherten Nachtdienst im November (Umfeld, I4). */
  { fall: "Umfeld über die Monatsgrenze", c: 2, schritte: [
    ["LT", [z("abweichungen", "m0|2026-12-01", "-")]],
    ["LT", [z("abweichungen", "m0|2026-11-30", "N")]],
    ["LT", [z("abweichungen", "m0|2026-12-01", "F")]],
    ["PL", [z("abweichungen", "m0|2026-12-01", "F")]],
  ] },
  { fall: "neue und entfallende Scherbe", c: 2, schritte: [
    ["LT", [z("abweichungen", "m0|2027-06-10", "F")]],
    ["LT", [z("abweichungen", "m0|2027-06-10", null)]],
  ] },
  { fall: "Kernänderung (Rückfall vor dem Lesen)", c: 0, schritte: [
    ["LT", [], { dienstarten: (w) => w.map((d) => (d.id === "F" ? { ...d, ende: "14:15" } : d)) }],
    ["PL", [z("abweichungen", "b1|2026-12-16", "N")], { zyklus: () => ["F", "N", "-", "F", "N", "-"] }],
    /* Personen tragen den Startsaldo; ob er sich noch ändern darf, hängt an früheren Konto-Monaten. */
    ["LT", [], { personen: (w) => w.map((p) => (p.id === "a1" ? { ...p, nachname: "Neu" } : p)) }],
  ] },
]);

const spiel = (f) => async (api) => {
  if (f.vorlauf) await f.vorlauf(api);
  for (const [i, [r, zellen, kern]] of f.schritte.entries()) await api.aendern("teil", r, zellen, kern || {}, ` #${i}`);
};

describe("C2: Schalter aus ⇒ byte-gleich, die Auswahl wird nie gelesen", () => {
  const f = FAELLE[0];
  let basis;
  beforeAll(async () => { basis = await gezaehlt(STUFE1, ausgangsbestand(), spiel(f)); });

  it.each([["leer", ""], ["1", "1"], ["TRUE", "TRUE"], [" true", " true"], ["ja", "ja"]])("CENTRIC_TEILPUT_INKREMENTELL=%s", async (_n, wert) => {
    const e = await gezaehlt({ umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: wert } }, ausgangsbestand(), spiel(f));
    expect(unterschiede(basis, e)).toEqual([]);
    expect(e.zaehler).toEqual({ auswahl: 0, paritaet: 0 });
  });

  it("ohne Variable: Stufe 1 liest nie die Auswahl", () => {
    expect(basis.zaehler).toEqual({ auswahl: 0, paritaet: 0 });
  });

  it("genau „true\" ohne CENTRIC_TEILSPEICHERUNG wirkt nicht (Voll-PUT und GET byte-gleich, Teilweg 404)", async () => {
    const schritte = async (api) => {
      const g = await api.lesen("LT");
      await api.voll("LT", api.vollRumpf(g, [z("abweichungen", "a1|2026-12-15", "F")]));
      await api.teile("LT", { format: 1, epoche: "", zellen: [] });
    };
    const ohne = await gezaehlt({ umgebung: { CENTRIC_TEILSPEICHERUNG: undefined, CENTRIC_TEILPUT_INKREMENTELL: undefined } }, ausgangsbestand(), schritte);
    const mit = await gezaehlt({ umgebung: { CENTRIC_TEILSPEICHERUNG: undefined, CENTRIC_TEILPUT_INKREMENTELL: "true" } }, ausgangsbestand(), schritte);
    expect(unterschiede(ohne, mit)).toEqual([]);
    expect(mit.antworten.at(-1).status).toBe(404);
    expect(mit.zaehler).toEqual({ auswahl: 0, paritaet: 0 });
  });
});

describe("C2: Schalter an ⇒ gleichwertig zu Stufe 1 je Änderungsart und Rolle", () => {
  it.each(FAELLE.map((f) => [f.fall, f]))("%s", async (_n, f) => {
    const s1 = await gezaehlt(STUFE1, ausgangsbestand(), spiel(f));
    const c = await gezaehlt(C, ausgangsbestand(), spiel(f));
    if (process.env.VARC_ZEIGEN) for (const d of gleichwertig(s1, c)) if (d.startsWith("Datei ")) { const k = d.slice(6); console.log(k, "\nS1", s1.dateien[k], "\nC ", c.dateien[k]); }
    expect(gleichwertig(s1, c)).toEqual([]);
    expect(s1.zaehler.paritaet).toBe(0);
    if (f.c) expect(c.zaehler.paritaet).toBeGreaterThanOrEqual(f.c);
    else expect(c.zaehler).toEqual({ auswahl: 0, paritaet: 0 });
    /* Jeder Fall hat Annahmen; die Absagen der Rollen sind dieselben (byte-gleich oben). */
    expect(c.antworten.some((x) => x.schritt.startsWith("POST /api/bestand/teile") && x.status === 200)).toBe(true);
  });

  it("Konflikt (veraltete Basis): Absage wie Stufe 1, mit den Versionen aller Monate (Rückfall)", async () => {
    const schritte = async (api) => {
      const g = await api.lesen("LT");
      await api.teile("LT", api.delta(g, [z("abweichungen", "a1|2026-12-15", "F")]), " erster");
      await api.teile("LT", api.delta(g, [z("abweichungen", "a1|2026-12-15", "N")]), " veraltet");
    };
    const s1 = await gezaehlt(STUFE1, ausgangsbestand(), schritte);
    const c = await gezaehlt(C, ausgangsbestand(), schritte);
    expect(c.antworten.at(-1).status).toBe(409);
    expect(JSON.parse(c.antworten.at(-1).text).code).toBe("TEILE_KONFLIKT");
    expect(gleichwertig(s1, c)).toEqual([]);
    expect(c.zaehler.paritaet).toBe(1);
  });
});

/* C6-Durchsicht: `anheftenZusammen` (anheften.mjs) liest je angehefteter Zelle die Einteilung; fehlt sie in der
   gelesenen Auswahl, gälte die Anheftung als verwaist und würde aufgehoben. */
describe("C6: Anheftungen an Einteilungen außerhalb der Auswahl (Rückfall)", () => {
  const anheften = (tag) => (b) => {
    const m = b.mandanten[0];
    m.abweichungen[`m0|${tag}`] = "F";
    m.angeheftet = { [`m0|${tag}`]: { am: "2026-11-01T08:00:00.000Z", vonRolle: "leitung" } };
  };
  const schritte = async (api) => { await api.aendern("teil", "LT", [z("abweichungen", "a1|2026-12-15", "F")], {}, " fern"); };

  it.each([["Zukunft", "2027-08-10"], ["Vergangenheit", "2025-08-12"]])("%s: die Anheftung bleibt wie auf Stufe 1", async (_n, tag) => {
    const bestand = ausgangsbestand({ zusatz: anheften(tag) });
    const s1 = await gezaehlt(STUFE1, bestand, schritte);
    const c = await gezaehlt(C, bestand, schritte);
    expect(c.antworten.at(-1).status).toBe(200);
    expect(c.gespeichert.mandanten[0].angeheftet[`m0|${tag}`]).not.toHaveProperty("aufgehobenAm");
    expect(gleichwertig(s1, c)).toEqual([]);
    expect(c.zaehler.paritaet).toBe(0);
  });

  it("innerhalb der Auswahl: kein Rückfall, gleichwertig", async () => {
    const bestand = ausgangsbestand({ zusatz: anheften("2026-12-22") });
    const s1 = await gezaehlt(STUFE1, bestand, schritte);
    const c = await gezaehlt(C, bestand, schritte);
    expect(gleichwertig(s1, c)).toEqual([]);
    expect(c.zaehler.paritaet).toBe(1);
  });
});

describe("C6: Schrumpfung ab der Schwelle (Rückfall)", () => {
  it("viele gelöschte Einteilungen: Antworten und Ablage (samt Sicherung) wie auf Stufe 1", async () => {
    const schritte = async (api) => {
      const g = await api.lesen("LT");
      const zellen = Object.keys(g.bestand.mandanten[0].abweichungen)
        .filter((k) => k.startsWith("m0|2026-12-") || k.startsWith("a1|2026-12-") || k.startsWith("b1|2026-12-")).map((k) => z("abweichungen", k, null));
      await api.teile("LT", api.delta(g, zellen), " leeren");
    };
    const viele = (b) => { const m = b.mandanten[0]; for (let i = 1; i <= 28; i++) for (const p of ["a1", "b1", "m0"]) m.abweichungen[`${p}|2026-12-${String(i).padStart(2, "0")}`] = "F"; };
    const bestand = ausgangsbestand({ zusatz: viele });
    const s1 = await gezaehlt(STUFE1, bestand, schritte);
    const c = await gezaehlt(C, bestand, schritte);
    expect(c.antworten.at(-1).status).toBe(200);
    expect(gleichwertig(s1, c)).toEqual([]);
    /* Die Auswahl wurde gelesen (kein Rückfall wegen ihrer Größe), geschrieben hat aber Stufe 1. */
    expect(c.zaehler).toEqual({ auswahl: 1, paritaet: 0 });
  });
});

describe("C2: konflikt, unbestimmt und epoche aus dem Segmentschreiber ⇒ 503, nichts geschrieben", () => {
  it.each([["konflikt"], ["unbestimmt"], ["epoche"]])("%s", async (grund) => {
    const schritte = async (api) => { await api.aendern("teil", "LT", [z("abweichungen", "a1|2026-12-15", "F")], {}, " erzwungen"); };
    const nichts = await gezaehlt(C, ausgangsbestand(), async () => {});
    const e = await gezaehlt(C, ausgangsbestand(), schritte, grund);
    const a = e.antworten.at(-1);
    expect(a.status).toBe(503);
    expect(JSON.parse(a.text)).toEqual({ fehler: "Gerade lässt sich nicht sicher speichern.", code: "TEILWEG_ABLAGE",
      text: "Es wurde nichts gespeichert. Bitte gleich noch einmal versuchen." });
    expect(e.gespeichert).toEqual(nichts.gespeichert);
    expect(e.zaehler.paritaet).toBe(1);
    const protokoll = Object.entries(e.dateien).filter(([k]) => !(k in nichts.dateien) || nichts.dateien[k] !== e.dateien[k])
      .map(([, v]) => v).join("\n");
    expect(protokoll).toContain(`Teilweg (Auswahl): ${grund}`);
  });
});

/* C5 (Rest): Rückfälle, die erst in der Kette entschieden werden — fällige Anonymisierung beim Speichern (W248b),
   Strukturänderung (Horizont) und Monatsdaten außerhalb der Auswahl. Je Fall: Antworten und Ablage wie Stufe 1, die
   Auswahl wurde gelesen, geschrieben hat Stufe 1 (nie der Segmentschreiber, nie ein Teilbestand über bestandSchreiben). */
describe("C5: Rückfälle anonym, struktur und ausserhalb", () => {
  const schritte = async (api) => { await api.aendern("teil", "LT", [z("abweichungen", "a1|2026-12-15", "F")], {}, " zelle"); };

  it("anonym: eine zur Anonymisierung fällige Person im Betrieb ⇒ Stufe 1", async () => {
    const faellig = (b) => { const m = b.mandanten[0]; m.personen.push({ ...m.personen[0], id: "z1", vorname: "Alt", nachname: "Ausgeschieden", austritt: "2023-06-30" }); };
    const bestand = ausgangsbestand({ zusatz: faellig });
    const s1 = await gezaehlt(STUFE1, bestand, schritte);
    const c = await gezaehlt(C, bestand, schritte);
    expect(c.antworten.at(-1).status).toBe(200);
    expect(gleichwertig(s1, c)).toEqual([]);
    expect(c.zaehler).toEqual({ auswahl: 1, paritaet: 0 });
  });

  it("struktur: Strukturänderung (erzwungen) ⇒ Stufe 1 vor der Bremse", async () => {
    const s1 = await gezaehlt(STUFE1, ausgangsbestand(), schritte, null, { struktur: true });
    const c = await gezaehlt(C, ausgangsbestand(), schritte, null, { struktur: true });
    expect(c.antworten.at(-1).status).toBe(200);
    expect(gleichwertig(s1, c)).toEqual([]);
    expect(c.zaehler).toEqual({ auswahl: 1, paritaet: 0 });
  });

  it("ausserhalb: Monatsdaten außerhalb der Auswahl ⇒ Stufe 1, keine Scherbe geht verloren", async () => {
    /* 2025-03 trägt Einträge (Ausgangsbestand) und liegt weit außerhalb der Auswahl zum 15.12.2026. */
    expect(Object.keys(ausgangsbestand().mandanten[0].erfassung).some((k) => k.includes("|2025-03-"))).toBe(true);
    const s1 = await gezaehlt(STUFE1, ausgangsbestand(), schritte);
    const c = await gezaehlt(C, ausgangsbestand(), schritte, null, { ausserhalb: "m1::2025-03" });
    expect(c.antworten.at(-1).status).toBe(200);
    expect(gleichwertig(s1, c)).toEqual([]);
    expect(c.zaehler).toEqual({ auswahl: 1, paritaet: 0 });
  });

  /* Die 409-Absage aus der Stempel-Integrität bei veraltetem Stand (konfliktAntwort) trüge den gelesenen Stand. Auf dem
     Teilweg ist sie nicht erreichbar (etag = jetzt.stand); auf dem C-Weg ginge sie auf Stufe 1, nie mit einem Teilbestand. */
  it("konfliktAntwort: auf dem C-Weg Rückfall statt Antwort mit Teilbestand (Textpin)", async () => {
    const { readFile } = await import("node:fs/promises");
    const q = await readFile(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(q).toMatch(/const konfliktAntwort = async \(monat\) => \{\n\s*if \(c\) return \{ stufe1: "veraltet" \};\n\s*await protokoll\("schreiben", ks, "konflikt", monat, wer\);/);
  });
});
