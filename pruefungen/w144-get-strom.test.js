/* ==========================================================================
   W144: GET /api/bestand ALS STROM (CENTRIC_BESTAND_STROM, Vorgabe aus)

   docs/acc45/TEILPUT-STUFE2.md Abschnitt 7.3 Schritt 3 und Abschnitt 9. Mit Schalter wird die Antwort von GET /api/bestand
   nicht mehr in einem Stück mit JSON.stringify gebaut, sondern in Häppchen (lib/nachgeben.mjs, jsonSchritte/jsonStrom)
   und als Strom ausgeliefert; die Bytezahl für die Lesebremse (bytesMerken) zählt dieselben Häppchen, ohne den Text zu
   bauen.

   - Text: jsonSchritte ergibt byte-gleich JSON.stringify — an den Rändern der Spezifikation (toJSON mit Schlüssel,
     umhüllte Werte, undefined/Funktion/Symbol in Objekt und Liste, NaN/-0, Unicode und einzelne Ersatzzeichen,
     __proto__ als eigenes Feld, Lücken, Getter; Zyklus und BigInt werfen wie JSON.stringify) und an einem ganzen
     erzeugten Bestand. Die Bytezahl gleich Buffer.byteLength(JSON.stringify(…)).
   - Schleife: Während der Strom gelesen wird, kommt ein Zeitgeber regelmäßig dran (Lücke < 30 ms).
   - Abbruch mitten im Strom: Der Leser bekommt einen Fehler, nie ein gültiges JSON; der Client (src/speicher.js lies())
     übernimmt nichts.
   - Über den Handler, alt gegen neu ohne Maske: Status, alle Kopfzeilen und jedes Byte des Rumpfs gleich (Leitung mit
     Größenwarnung und Teilweg, Beschäftigte, leerer Raum). Schalter nur bei genau „true“.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { jsonSchritte, jsonStrom, jsonBytesSchritte, synchron, inHaeppchen } from "../server/lib/nachgeben.mjs";
import { bestandErzeugen, monateBis } from "../werkzeug/wp48-messung.mjs";

/* Die Bytezahl, die GET /api/bestand für die Lesebremse vermerkt (bytesMerken bzw. bytesMerkenH), wird mitgeschrieben. */
vi.mock("../server/lib/bestandgroesse.mjs", async (original) => {
  const echt = await original();
  return { ...echt, groesseVermerken: (raum, bytes) => { (globalThis.__w144bytes ||= []).push(bytes); return echt.groesseVermerken(raum, bytes); } };
});

const SCHALTER = "CENTRIC_BESTAND_STROM";
const text = (wert) => { const teile = []; synchron(jsonSchritte(wert, (s) => { teile.push(s); })); return teile.join(""); };
const stromText = async (wert, o) => new Response(jsonStrom(wert, o)).text();

/* ------------------------------------------------------------------ Text */
describe("jsonSchritte: byte-gleich JSON.stringify", () => {
  const faelle = {
    leer: [{}, [], "", 0, null, true, false],
    zahlen: [1, -1, 0.1, 1e21, 1e-7, -0, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER, 5e-324],
    zeichen: ["a\"b\\c", "\n\r\t\b\f\u0000\u001f\u007f", "äöü ß €", "😀", "\ud800", "\udc00x", "  ", "</script>"],
    objekt: { b: 1, a: 2, 10: "zehn", 2: "zwei", "-1": "minus", "": "leer", "ä": "ü", "😀": 1 },
    ausgelassen: { u: undefined, f: () => 1, s: Symbol("x"), n: null, bleibt: 1 },
    liste: [undefined, () => 1, Symbol("y"), null, 1, , 3],   // mit Lücke an Stelle 5
    verschachtelt: { a: [{ b: [[], {}, [[[]]]], c: { d: { e: { f: "tief" } } } }], g: [1, [2, [3, [4]]]] },
    datum: { d: new Date(Date.UTC(2026, 11, 5, 1, 2, 3)), liste: [new Date(0)] },
    umhuellt: { n: Object(5), s: Object("x"), b: Object(false), liste: [Object(1), Object("y")] },
    tojsonSchluessel: { feld: { toJSON: (k) => `schluessel:${k}` }, liste: [{ toJSON: (k) => `index:${k}` }] },
    tojsonUndefined: { weg: { toJSON: () => undefined }, liste: [{ toJSON: () => undefined }] },
    tojsonObjekt: { o: { toJSON: () => ({ x: [1, { y: 2 }] }) } },
    tojsonDatum: { o: { toJSON: () => new Date(0) } },
    protoFeld: JSON.parse('{"__proto__": {"x": 1}, "a": 2}'),
    ohneProto: Object.assign(Object.create(null), { z: 1, a: [1] }),
    getter: Object.defineProperty({ a: 1 }, "b", { enumerable: true, get: () => [1, 2] }),
    nichtAufzaehlbar: Object.defineProperty({ a: 1 }, "b", { enumerable: false, value: 2 }),
    vererbt: Object.assign(Object.create({ geerbt: 1 }), { eigen: 2 }),
    klasse: new (class K { constructor() { this.x = 1; } })(),
    mapSet: { m: new Map([[1, 2]]), s: new Set([1]) },
    viele: Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`k${i}`, i % 3 ? { s: "x", n: i, l: [i, null] } : `w${i}`])),
    langeListe: Array.from({ length: 5000 }, (_, i) => (i % 2 ? [i, { a: i }] : i)),
  };
  for (const [name, wert] of Object.entries(faelle)) {
    it(`Fall ${name}`, async () => {
      for (const w of Array.isArray(wert) && name === "leer" || name === "zahlen" || name === "zeichen" ? wert : [wert]) {
        const soll = JSON.stringify(w);
        expect(text(w)).toBe(soll);
        expect(await stromText(w)).toBe(soll);
        expect(synchron(jsonBytesSchritte(w))).toBe(Buffer.byteLength(soll, "utf8"));
      }
    });
  }
  it("oberste Ebene undefined bzw. Funktion: kein Text (wie JSON.stringify → undefined)", () => {
    expect(JSON.stringify(undefined)).toBeUndefined();
    expect(text(undefined)).toBe("");
    expect(text(() => 1)).toBe("");
  });
  it("Zyklus und BigInt werfen TypeError wie JSON.stringify; ein toJSON, das wirft, wirft durch", async () => {
    const z = { a: [1] }; z.a.push(z);
    expect(() => JSON.stringify(z)).toThrow(TypeError);
    expect(() => text(z)).toThrow(TypeError);
    expect(() => text({ a: [1n] })).toThrow(TypeError);
    expect(() => text({ a: { toJSON: () => { throw new RangeError("innen"); } } })).toThrow(RangeError);
    /* geteilter Verweis ist kein Zyklus */
    const g = { x: 1 };
    expect(text({ a: g, b: [g, g] })).toBe(JSON.stringify({ a: g, b: [g, g] }));
  });
  it("ganzer erzeugter Bestand (60 × 6) und seine Bytezahl", async () => {
    const b = bestandErzeugen(60, monateBis("2026-11", 6));
    b.mandanten[0].personen[0].vorname = "Zoë \"Ü\" 😀 \ud800";
    const soll = JSON.stringify({ bestand: b, etag: "7", rolle: "leitung" });
    expect(await stromText({ bestand: b, etag: "7", rolle: "leitung" })).toBe(soll);
    expect(await inHaeppchen(jsonBytesSchritte(b))).toBe(Buffer.byteLength(JSON.stringify(b), "utf8"));
  }, 60000);
});

/* ------------------------------------------------------------- Schleife */
describe("jsonStrom gibt die Ereignisschleife frei", () => {
  /* W149: Vorher maß der Test die Lücke mit der Wanduhr und einem setTimeout-Zeitgeber. Unter Parallellast
     (--maxWorkers=2 neben dem W147-Rahmen) riss er gelegentlich, weil der Rechner und nicht der Strom die Lücke
     machte. Jetzt läuft eine virtuelle Uhr: performance.now() rückt bei jedem Ablesen um SCHRITT_MS vor, und jsonStrom
     liest sie einmal je Erzeugungsschritt. Die Lücke zählt also Arbeit zwischen zwei Runden der Ereignisschleife,
     nicht Rechnerzeit. Gemessen wird sie mit einem setImmediate-Taktgeber, der jede Runde einmal drankommt. Die Grenze
     bleibt 30 ms. Zusätzlich gilt die engere Grenze Budget plus zwei Ablesungen: Beim alten Fehler (getrennte Uhr je
     Stück) wäre sie verletzt. */
  it("großer Bestand: während des Lesens kommt die Ereignisschleife spätestens nach 30 ms dran (virtuelle Uhr)", async () => {
    const b = bestandErzeugen(150, monateBis("2026-11", 12));
    const SCHRITT_MS = 0.05;
    let virtuell = 0;
    const jetzt = vi.spyOn(performance, "now").mockImplementation(() => (virtuell += SCHRITT_MS));
    let luecke = 0, ticks = 0, stuecke = 0, bytes = 0;
    try {
      const strom = jsonStrom({ bestand: b });
      let letzte = performance.now(), laeuft = true;
      const takt = () => { if (!laeuft) return; const t = performance.now(); luecke = Math.max(luecke, t - letzte); letzte = t; ticks += 1; setImmediate(takt); };
      setImmediate(takt);
      const leser = strom.getReader();
      for (;;) { const r = await leser.read(); if (r.done) break; stuecke += 1; bytes += r.value.byteLength; }
      laeuft = false;
    } finally { jetzt.mockRestore(); }
    expect(bytes).toBe(Buffer.byteLength(JSON.stringify({ bestand: b }), "utf8"));
    expect(stuecke).toBeGreaterThan(10);
    expect(ticks).toBeGreaterThan(5);
    expect(luecke, `größte Lücke ${luecke.toFixed(2)} ms (virtuell)`).toBeLessThan(30);
    expect(luecke, `größte Lücke ${luecke.toFixed(2)} ms (virtuell)`).toBeLessThanOrEqual(1 + 3 * SCHRITT_MS + 1e-9);
  }, 120000);
});

/* ---------------------------------------------------------------- Abbruch */
describe("Abbruch mitten im Strom", () => {
  const kaputt = () => {
    const b = bestandErzeugen(20, monateBis("2026-11", 3));
    Object.defineProperty(b.mandanten[0], "zzzKaputt", { enumerable: true, get: () => { throw new Error("Lesefehler mitten im Strom"); } });
    return b;
  };
  it("der Leser bekommt einen Fehler; das bis dahin Empfangene ist kein gültiges JSON", async () => {
    const leser = jsonStrom({ bestand: kaputt() }, { stueckZeichen: 1024 }).getReader();
    const empfangen = [];
    let fehler = null;
    try { for (;;) { const r = await leser.read(); if (r.done) break; empfangen.push(Buffer.from(r.value)); } } catch (e) { fehler = e; }
    expect(fehler && fehler.message).toBe("Lesefehler mitten im Strom");
    expect(empfangen.length).toBeGreaterThan(0);
    expect(() => JSON.parse(Buffer.concat(empfangen).toString("utf8"))).toThrow();
    await expect(new Response(jsonStrom({ bestand: kaputt() })).json()).rejects.toThrow();
  });
  it("abgebrochener Leser: Strom wird beendet (cancel), der Erzeuger läuft nicht weiter", async () => {
    let gelesen = 0;
    const b = { l: Array.from({ length: 20000 }, (_, i) => ({ get x() { gelesen += 1; return i; } })) };
    const leser = jsonStrom(b, { stueckZeichen: 256 }).getReader();
    await leser.read();
    await leser.cancel();
    const stand = gelesen;
    await new Promise((r) => setTimeout(r, 20));
    expect(gelesen).toBe(stand);
    expect(gelesen).toBeLessThan(20000);
  });
});

/* ------------------------------------------------------------ Handler */
const WIRT = "127.0.0.1:3000";
const RAUM = "w144-strom";
const LEER = "w144-leer";
let wurzel, laden, B, sitzungAnlegen;
let nr = 0;
const anfrage = async (token) => {
  nr += 1;
  vi.resetModules();   // frischer Prozesszustand je Anfrage: kein gemerkter Bytewert, keine Bremse aus einem früheren Lauf
  const daten = (await import("../server/funktionen/daten.mjs")).default;
  const a = await daten(new Request(`http://${WIRT}/api/bestand`, { method: "GET",
    headers: { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.144.${Math.floor(nr / 250) % 250}.${nr % 250}`,
      authorization: `Bearer ${token}` } }), {});
  return { status: a.status, kopf: [...a.headers], strom: a.body instanceof ReadableStream, roh: Buffer.from(await a.arrayBuffer()) };
};
const tok = async (raum, person, rolle, einheit) => (await sitzungAnlegen({ bestand: raum, name: `S ${person}`, rolle, person, betrieb: 0,
  mandantId: "m1", einheit }, 3600 * 1000)).token;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w144-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const { personenAngleichen } = await import("../server/lib/gestalt.mjs");
  const b = personenAngleichen(bestandErzeugen(40, monateBis("2026-11", 6)));
  b.mandanten[0].id = "m1";
  b.mandanten[0].personen[1].vorname = "Zoë \"Ü\" 😀";
  await B.bestandSchreiben(laden(), RAUM, b, { durch: "Pruefung" });
  globalThis.__w144 = b;
}, 60000);
afterAll(async () => {
  delete process.env[SCHALTER]; delete process.env.CENTRIC_TEILSPEICHERUNG;
  await rm(wurzel, { recursive: true, force: true });
});
afterEach(() => { delete process.env[SCHALTER]; vi.unstubAllGlobals(); });

describe("GET /api/bestand über den Handler: alt gegen neu, ohne Maske", () => {
  const vergleich = async (token) => {
    delete process.env[SCHALTER];
    globalThis.__w144bytes = [];
    const alt = await anfrage(token);
    const bytesAlt = globalThis.__w144bytes;
    process.env[SCHALTER] = "true";
    globalThis.__w144bytes = [];
    const neu = await anfrage(token);
    expect(neu.status).toBe(alt.status);
    expect(neu.kopf).toEqual(alt.kopf);
    expect(neu.roh.equals(alt.roh), "Rumpf byte-gleich").toBe(true);
    expect(globalThis.__w144bytes, "vermerkte Bytezahl gleich").toEqual(bytesAlt);
    return { alt, neu, bytes: bytesAlt };
  };
  it("Leitung (mit Teilweg und Größenangabe): gleich, und neu kommt als Strom", async () => {
    const b = globalThis.__w144;
    const leitung = b.mandanten[0].personen.find((p) => p.rolle === "leitung");
    const { alt, neu, bytes } = await vergleich(await tok(RAUM, leitung.id, "leitung", null));
    expect(alt.status).toBe(200);
    const gespeichert = (await B.bestandLesenStreng(laden(), RAUM)).bestand;
    expect(bytes).toEqual([Buffer.byteLength(JSON.stringify(gespeichert), "utf8")]);
    const d = JSON.parse(neu.roh.toString("utf8"));
    expect(d.bestand.mandanten.length).toBe(1);
    expect(d.teile && d.teile.epoche).toBeTruthy();
    expect(neu.strom).toBe(true);
    expect(neu.kopf.map(([k]) => k)).not.toContain("content-length");
  }, 60000);
  it("Beschäftigte (Teilsicht): gleich", async () => {
    const b = globalThis.__w144;
    const ma = b.mandanten[0].personen.find((p) => p.rolle === "mitarbeiter");
    const { alt } = await vergleich(await tok(RAUM, ma.id, "mitarbeiter", ma.bereich));
    expect(alt.status).toBe(200);
  }, 60000);
  it("leerer Raum (bestand: null): gleich", async () => {
    const { alt } = await vergleich(await tok(LEER, "p1", "leitung", null));
    expect(JSON.parse(alt.roh.toString("utf8")).bestand).toBeNull();
  }, 60000);
  it("Schalter nur bei genau „true“: „1“, „TRUE“, „ true“, „ja“ liefern den alten Weg (kein Strom-Erzeuger)", async () => {
    const b = globalThis.__w144;
    const leitung = b.mandanten[0].personen.find((p) => p.rolle === "leitung");
    const t = await tok(RAUM, leitung.id, "leitung", null);
    const N = await import("../server/lib/nachgeben.mjs");
    for (const w of ["1", "TRUE", " true", "ja", "true"]) {
      process.env[SCHALTER] = w;
      vi.resetModules();
      const aufrufe = { n: 0 };
      vi.doMock("../server/lib/nachgeben.mjs", () => ({ ...N, jsonStrom: (...a) => { aufrufe.n += 1; return N.jsonStrom(...a); } }));
      const daten = (await import("../server/funktionen/daten.mjs")).default;
      nr += 1;
      const a = await daten(new Request(`http://${WIRT}/api/bestand`, { method: "GET", headers: { host: WIRT, origin: `http://${WIRT}`,
        "x-forwarded-for": `10.145.${Math.floor(nr / 250) % 250}.${nr % 250}`, authorization: `Bearer ${t}` } }), {});
      expect(a.status, w).toBe(200);
      await a.arrayBuffer();
      expect(aufrufe.n, w).toBe(w === "true" ? 1 : 0);   // „true“: Gegenprobe, dass die Zählung greift
      vi.doUnmock("../server/lib/nachgeben.mjs");
    }
  }, 60000);
});

/* ---------------------------------------------------------- Client */
describe("Client: ein abgebrochener Strom wird nie als Bestand übernommen", () => {
  const speicherAttrappe = (vorab = {}) => { const m = new Map(Object.entries(vorab)); return { getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };
  it("lies(): 200 mit abgebrochenem Rumpf → Fehler „Laden fehlgeschlagen.“, kein ETag übernommen", async () => {
    vi.resetModules();
    vi.stubGlobal("sessionStorage", speicherAttrappe({ "centric:token": "t-w144" }));
    vi.stubGlobal("localStorage", speicherAttrappe());
    let teil = 0;
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({
      pull(c) { if (teil++ === 0) c.enqueue(new TextEncoder().encode('{"bestand":{"mandanten":[{"id":"m1"')); else c.error(new Error("abgebrochen")); },
    }), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } }));
    const SP = await import("../src/speicher.js");
    await expect(SP.lies()).rejects.toThrow("Laden fehlgeschlagen.");
    expect(SP.zugangsdaten()).toBeFalsy();
  });
});
