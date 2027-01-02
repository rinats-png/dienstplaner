/* ==========================================================================
   BETRIEBSPROTOKOLL IM TEILWEG ANHÄNGEN (T-04)

   Befund (Großbetrieb über dem Anfragelimit): Die Leitungsaktionen „Antrag entscheiden“ und „Person anlegen“ legen im Bestand der Seite
   einen Protokolleintrag an. Der Teilweg trug ihn nicht (`protokoll` ist Nur-Server): Rückfall auf den Voll-PUT, und der liegt bei
   einem sehr großen Bestand über dem Anfragelimit (413). Jetzt geht der Eintrag über den Teilweg als reines ANHÄNGEN:
   `anhaengen: { protokoll: [{ id, zeit, text }] }`, neueste zuerst — Fähigkeit `teile.anhaengen` (ohne eigenen Schalter).

   1. Form (Server): gültig, Rolle (nur Vollschreibrecht), Grenzen, kein ganzes Kernfeld `protokoll` daneben, Altfeld bleibt Nur-Server.
   2. teileAnwenden: vorn anlegen in der gegebenen Reihenfolge, bekannte Kennung ignoriert (Wiederholung), nichts Bestehendes
      geändert, Kappung allein am Ende (300), nie ein Konflikt.
   3. Auswahl: ein reiner Anhang braucht keinen Horizont.
   4. Handler: Fähigkeit je Rolle, Stufe 1 und leichter Weg gleichwertig, gespeichert wie nach dem Voll-PUT mit ergänzter Liste,
      zwei Sitzungen auf demselben (alten) Stand verlieren keinen Eintrag, andere Rollen und Betriebe, Rückwärtskompatibilität.
   5. Oberfläche (teilkonflikt.js): Delta, Rumpf, Rückfall bei allem anderen als Anhängen, Basis nach dem Speichern, neu aufsetzen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import * as T from "../src/app/teilkonflikt.js";
import * as W from "../src/app/teilweg-steuerung.js";
import { ausgangsbestand, lauf } from "./hilfen/w177-orakel.mjs";

vi.setConfig({ testTimeout: 600_000, hookTimeout: 120_000 });

const SCHALTER = ["CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_TEILPUT_INKREMENTELL", "CENTRIC_TEILSPEICHERUNG", "CENTRIC_ANTRAG_SEGMENTWEISE"];
const VORHER = Object.fromEntries(SCHALTER.map((k) => [k, process.env[k]]));
beforeAll(() => {
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
  delete process.env.CENTRIC_ANTRAG_SEGMENTWEISE;   // der Anhang braucht keinen weiteren Schalter
});
afterAll(() => { for (const [k, v] of Object.entries(VORHER)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });

const STUFE1 = Object.freeze({ umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: undefined, CENTRIC_ANTRAG_SEGMENTWEISE: undefined } });
const LEICHT = Object.freeze({ umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: "true", CENTRIC_ANTRAG_SEGMENTWEISE: undefined } });

const kopie = (x) => JSON.parse(JSON.stringify(x));
const lg = (id, text = `Eintrag ${id}`) => ({ id, zeit: "14.11.2026, 10:00:00", text });
const rumpfA = (g, ...liste) => ({ format: 1, epoche: (g.teile || {}).epoche || "abcdef0123456789", durch: "Pruefung", anhaengen: { protokoll: liste } });
const protokollVon = (b, i = 0) => (b.mandanten[i].protokoll || []).map((x) => x.id);

/* ------------------------------------------------------------------------ */
describe("Form und Rolle (Server)", () => {
  let S;
  beforeAll(async () => { S = await import("../server/lib/teilweg.mjs"); });
  const sitz = { rolle: "leitung", person: "l1" };
  const r = (x) => ({ format: 1, epoche: "abcdef0123456789", ...x });

  it("ein reiner Anhang ist eine gültige Änderung — für Leitung, Planung und Kundenrolle", () => {
    for (const rolle of ["leitung", "planer", "kunde"])
      expect(S.teileFormFehler(r({ anhaengen: { protokoll: [lg("l_a1"), lg("l_a2")] } }), { rolle, person: null }), rolle).toBeNull();
    expect(S.ANHANG_FELDER).toEqual(["protokoll"]);
  });
  it.each(["subplaner", "mitarbeiter", "betriebsrat"])("Rolle %s: abgewiesen (422), sie bleiben beim bisherigen Weg", (rolle) => {
    expect(S.teileFormFehler(r({ anhaengen: { protokoll: [lg("l_a1")] } }), { rolle, person: "a1" })).toMatchObject({ status: 422, code: "TEILE_UNGUELTIG" });
  });
  it.each([
    ["kein Objekt", { anhaengen: [] }],
    ["anderes Feld", { anhaengen: { anfragen: [lg("l_a1")] } }],
    ["leere Liste", { anhaengen: { protokoll: [] } }],
    ["keine Liste", { anhaengen: { protokoll: lg("l_a1") } }],
    ["Kennung fehlt", { anhaengen: { protokoll: [{ zeit: "x", text: "y" }] } }],
    ["Kennung ungültig", { anhaengen: { protokoll: [lg("a b")] } }],
    ["Zeit fehlt", { anhaengen: { protokoll: [{ id: "l_a1", text: "y" }] } }],
    ["Text leer", { anhaengen: { protokoll: [{ ...lg("l_a1"), text: "" }] } }],
    ["Text keine Zeichenkette", { anhaengen: { protokoll: [{ ...lg("l_a1"), text: { a: 1 } }] } }],
    ["unbekannte Angabe", { anhaengen: { protokoll: [{ ...lg("l_a1"), durch: "ich" }] } }],
    ["doppelte Kennung", { anhaengen: { protokoll: [lg("l_a1"), lg("l_a1", "anderer Text")] } }],
    ["Liste statt Eintrag", { anhaengen: { protokoll: [[lg("l_a1")]] } }],
  ])("abgewiesen: %s", (_n, x) => { expect(S.teileFormFehler(r(x), sitz)).toMatchObject({ status: 422, code: "TEILE_UNGUELTIG" }); });
  it("zu viele und zu lange Einträge: 413", () => {
    const viele = Array.from({ length: S.ANHANG_GRENZEN.jeFeld + 1 }, (_, i) => lg(`l_v${i}`));
    expect(S.teileFormFehler(r({ anhaengen: { protokoll: viele } }), sitz)).toMatchObject({ status: 413 });
    expect(S.teileFormFehler(r({ anhaengen: { protokoll: [{ ...lg("l_a1"), text: "x".repeat(S.ANHANG_GRENZEN.textZeichen + 1) }] } }), sitz)).toMatchObject({ status: 422 });
  });
  it("das ganze Kernfeld `protokoll` bleibt Nur-Server: weiter abgewiesen, auch neben einem Anhang", () => {
    expect(S.teileFormFehler(r({ kern: { protokoll: { basis: "0".repeat(32), wert: [lg("l_a1")] } } }), sitz)).toMatchObject({ status: 422 });
    expect(S.teileFormFehler(r({ kern: { protokoll: { basis: "0".repeat(32), wert: [] } }, anhaengen: { protokoll: [lg("l_a1")] } }), sitz)).toMatchObject({ status: 422 });
    expect(S.KERNFELDER).not.toContain("protokoll");
  });
  it("Anhang zusammen mit Zellen und Kernfeldern ist gültig; ohne alles bleibt „Keine Änderung“", () => {
    expect(S.teileFormFehler(r({ zellen: [{ feld: "abweichungen", k: "a1|2026-12-15", alt: null, neu: "F" }], anhaengen: { protokoll: [lg("l_a1")] } }), sitz)).toBeNull();
    expect(S.teileFormFehler(r({}), sitz)).toMatchObject({ status: 422, grund: "Keine Änderung übergeben." });
  });
  it("Gleichlauf der Grenzen mit der Oberfläche", () => {
    expect({ ...T.ANHANG_GRENZEN }).toEqual({ ...S.ANHANG_GRENZEN });
    expect([...T.ANHANG_FELDER]).toEqual([...S.ANHANG_FELDER]);
  });
});

/* ------------------------------------------------------------------------ */
describe("teileAnwenden: nur anhängen", () => {
  let S;
  beforeAll(async () => { S = await import("../server/lib/teilweg.mjs"); });
  const sicht = (protokoll, mehr = {}) => ({ mandanten: [{ id: "m1", protokoll, ...mehr }] });
  const an = (protokoll, ...liste) => S.teileAnwenden(sicht(protokoll), "m1", { anhaengen: { protokoll: liste } });

  it("neue Einträge vorn, in der angegebenen Reihenfolge; Bestehendes bleibt unverändert und an seinem Platz", () => {
    const alt = [lg("l_0"), lg("l_1")];
    const a = an(alt, lg("l_n2"), lg("l_n1"));
    expect(a.konflikt).toBeUndefined();
    expect(a.virtuell.mandanten[0].protokoll).toEqual([lg("l_n2"), lg("l_n1"), lg("l_0"), lg("l_1")]);
    expect(a.virtuell.mandanten[0].protokoll[2]).toBe(alt[0]);
    expect(alt).toEqual([lg("l_0"), lg("l_1")]);   // die Sicht selbst bleibt unverändert
  });
  it("Wiederholung und Eintrag der anderen Sitzung: bekannte Kennung wird ignoriert (auch mit anderem Text) — nie ersetzt", () => {
    const alt = [lg("l_n1", "Original"), lg("l_0")];
    const a = an(alt, lg("l_n1", "ANDERS"), lg("l_n2"));
    expect(a.virtuell.mandanten[0].protokoll).toEqual([lg("l_n2"), lg("l_n1", "Original"), lg("l_0")]);
    const b = an(alt, lg("l_n1", "ANDERS"));
    expect(b.virtuell.mandanten[0].protokoll).toEqual(alt);
  });
  it("ohne Liste im Betrieb: wird angelegt", () => {
    expect(S.teileAnwenden({ mandanten: [{ id: "m1" }] }, "m1", { anhaengen: { protokoll: [lg("l_a1")] } }).virtuell.mandanten[0].protokoll).toEqual([lg("l_a1")]);
  });
  it("Kappung ausschließlich am Ende und nur serverseitig", () => {
    const max = S.ANHANG_GRENZEN.behalten;
    const alt = Array.from({ length: max }, (_, i) => lg(`l_${i}`));
    const a = an(alt, lg("l_neu"));
    const p = a.virtuell.mandanten[0].protokoll;
    expect(p).toHaveLength(max);
    expect(p[0].id).toBe("l_neu");
    expect(p[1].id).toBe("l_0");
    expect(p[max - 1].id).toBe(`l_${max - 2}`);   // nur das letzte ist herausgefallen
    /* ohne neuen Eintrag (alles bekannt) wird nichts gekappt, auch nicht bei einer längeren Liste */
    const lang = Array.from({ length: max + 20 }, (_, i) => lg(`l_${i}`));
    expect(an(lang, lg("l_3")).virtuell.mandanten[0].protokoll).toHaveLength(max + 20);
  });
  it("kein Konflikt, nichts berührt außer dem Feld; andere Felder des Betriebs unverändert", () => {
    const s = sicht([lg("l_0")], { personen: [{ id: "p1" }], abweichungen: { "p1|2026-12-01": "F" } });
    const a = S.teileAnwenden(s, "m1", { anhaengen: { protokoll: [lg("l_a1")] } });
    expect(a.beruehrt).toEqual({ kern: [], monate: [] });
    expect(a.virtuell.mandanten[0].personen).toBe(s.mandanten[0].personen);
    expect(a.virtuell.mandanten[0].abweichungen).toBe(s.mandanten[0].abweichungen);
  });
  it("zusammen mit einem Konflikt eines Kernfelds: alles oder nichts", () => {
    const s = sicht([lg("l_0")], { personen: [{ id: "p1" }] });
    const a = S.teileAnwenden(s, "m1", { kern: { personen: { basis: "0".repeat(32), wert: [] } }, anhaengen: { protokoll: [lg("l_a1")] } });
    expect(a.virtuell).toBeUndefined();
    expect(a.konflikt.kern.map((k) => k.feld)).toEqual(["personen"]);
  });
});

/* ------------------------------------------------------------------------ */
describe("Auswahl: ein Anhang braucht keinen Horizont", () => {
  let A;
  beforeAll(async () => { A = await import("../server/lib/teilweg-auswahl.mjs"); });
  const r = (x) => ({ format: 1, epoche: "abcdef0123456789", ...x });
  it("nur Anhang: kein Rückfall, keine Monate außer den Grenzmonaten", () => {
    expect(A.c2Rueckfall(r({ anhaengen: { protokoll: [lg("l_a1")] } }))).toBeNull();
    expect(A.teilwegMonate(r({ anhaengen: { protokoll: [lg("l_a1")] } }), "2026-12-03")).toEqual({ monate: [] });
  });
  it("anderes Feld oder falsche Form: Stufe 1; mit Kern ebenso (wie bisher)", () => {
    expect(A.c2Rueckfall(r({ anhaengen: { personen: [lg("l_a1")] } }))).toBe("anhang");
    expect(A.c2Rueckfall(r({ anhaengen: [] }))).toBe("anhang");
    expect(A.c2Rueckfall(r({ kern: { personen: { basis: "0".repeat(32), wert: [] } }, anhaengen: { protokoll: [lg("l_a1")] } }))).toBe("kern");
  });
});

/* ------------------------------------------------------------------------ */
describe("Handler", () => {
  const bestandMit = (n = 2) => ausgangsbestand({ zusatz: (b) => {
    b.mandanten[0].protokoll = Array.from({ length: n }, (_, i) => lg(`l_alt${i}`));
    b.mandanten[1].protokoll = [lg("l_fremd0")];
  } });
  const gezaehlt = (laeufer, bestand, schritte) => lauf(vi, laeufer, bestand, schritte);

  it("GET meldet die Fähigkeit nur Rollen mit Vollschreibrecht, ohne eigenen Schalter; nicht ohne Teilweg", async () => {
    const hole = async (umg, rolle) => { let t; await gezaehlt({ umgebung: { CENTRIC_TEILPUT_INKREMENTELL: undefined, CENTRIC_ANTRAG_SEGMENTWEISE: undefined, ...umg } }, bestandMit(), async (api) => { t = (await api.lesen(rolle)).teile; }); return t; };
    const an = { CENTRIC_TEILSPEICHERUNG: "true" };
    expect((await hole(an, "LT")).anhaengen).toEqual(["protokoll"]);
    expect((await hole(an, "PL")).anhaengen).toEqual(["protokoll"]);
    expect((await hole(an, "A1")).anhaengen).toBeUndefined();
    expect((await hole(an, "LT")).eintraege).toEqual(["personen"]);   // der Antragsschalter bleibt unabhängig (T-05: personen immer mit Teilweg)
    expect(await hole({ CENTRIC_TEILSPEICHERUNG: undefined }, "LT")).toBeUndefined();
  });

  const folge = async (api) => {
    let g = await api.lesen("LT");
    await api.teile("LT", rumpfA(g, lg("l_neu01", "Antrag entschieden")), " Anhang");
    await api.teile("LT", rumpfA(g, lg("l_neu01", "Antrag entschieden")), " Wiederholung (neue Kennung)");
    g = await api.lesen("PL");
    await api.teile("PL", rumpfA(g, lg("l_neu03"), lg("l_neu02")), " Planung, zwei");
    g = await api.lesen("A1");
    await api.teile("A1", rumpfA(g, lg("l_ma0001")), " Beschäftigte");
    g = await api.lesen("BR");
    await api.teile("BR", rumpfA(g, lg("l_br0001")), " Betriebsrat");
    g = await api.lesen("LT");
    await api.teile("LT", { format: 1, epoche: g.teile.epoche, kern: { protokoll: { basis: "0".repeat(32), wert: [lg("l_ers001")] } } }, " ganzes Feld");
    g = await api.lesen("L2");
    await api.teile("L2", rumpfA(g, lg("l_zweit01")), " anderer Betrieb");
  };

  it("Stufe 1 und leichter Weg: gleiche Antworten und Ablage; je Rolle die erwarteten Absagen; Mandantentrennung", async () => {
    const s1 = await gezaehlt(STUFE1, bestandMit(), folge);
    const c = await gezaehlt(LEICHT, bestandMit(), folge);
    const stati = (l) => l.antworten.filter((x) => x.schritt.startsWith("POST /api/bestand/teile")).map((x) => `${x.schritt.replace("POST /api/bestand/teile", "").trim()}:${x.status}`);
    expect(stati(c)).toEqual(stati(s1));
    expect(stati(s1)).toEqual(["Anhang LT:200", "Wiederholung (neue Kennung) LT:200", "Planung, zwei PL:200", "Beschäftigte A1:422", "Betriebsrat BR:403",
      "ganzes Feld LT:422", "anderer Betrieb L2:200"]);
    for (const l of [s1, c]) {
      expect(protokollVon(l.gespeichert, 0)).toEqual(["l_neu03", "l_neu02", "l_neu01", "l_alt0", "l_alt1"]);
      expect(protokollVon(l.gespeichert, 1)).toEqual(["l_zweit01", "l_fremd0"]);
      expect(l.gespeichert.mandanten[0].protokoll[2]).toEqual(lg("l_neu01", "Antrag entschieden"));
    }
    expect(c.gespeichert.mandanten[0].protokoll).toEqual(s1.gespeichert.mandanten[0].protokoll);
  });

  it("gespeichert wird dasselbe wie nach dem Voll-PUT mit der ergänzten Liste", async () => {
    const teil = await gezaehlt(LEICHT, bestandMit(), async (api) => {
      const g = await api.lesen("LT");
      expect((await api.teile("LT", rumpfA(g, lg("l_neu02"), lg("l_neu01")))).status).toBe(200);
    });
    const voll = await gezaehlt(STUFE1, bestandMit(), async (api) => {
      await api.aendern("voll", "LT", [], { protokoll: (l) => [lg("l_neu02"), lg("l_neu01"), ...l] });
    });
    expect(voll.antworten.filter((x) => x.schritt.startsWith("PUT")).map((x) => x.status)).toEqual([200]);
    expect(teil.gespeichert.mandanten[0].protokoll).toEqual(voll.gespeichert.mandanten[0].protokoll);
  });

  it("zwei Sitzungen auf demselben, alten Stand: beide Einträge bleiben (kein Konflikt, kein Verlust), auch zusammen mit einer Planänderung", async () => {
    for (const laeufer of [STUFE1, LEICHT]) {
      let a, b, c, danach;
      const e = await gezaehlt(laeufer, bestandMit(), async (api) => {
        const alt1 = await api.lesen("LT"), alt2 = await api.lesen("PL");
        a = await api.teile("LT", rumpfA(alt1, lg("l_lt0001", "Antrag von der Leitung entschieden")));
        b = await api.teile("PL", rumpfA(alt2, lg("l_pl0001", "Person von der Planung angelegt")));
        /* dritter auf ganz altem Stand, mit Zelle */
        c = await api.teile("LT", { ...rumpfA(alt1, lg("l_lt0002")), zellen: [{ feld: "abweichungen", k: "a1|2026-12-20", alt: null, neu: "F" }] });
        danach = await api.lesen("LT");
      });
      expect([a.status, b.status, c.status], laeufer === LEICHT ? "leicht" : "Stufe 1").toEqual([200, 200, 200]);
      expect(protokollVon(e.gespeichert)).toEqual(["l_lt0002", "l_pl0001", "l_lt0001", "l_alt0", "l_alt1"]);
      expect(protokollVon(danach.bestand)).toEqual(protokollVon(e.gespeichert));
      expect(e.gespeichert.mandanten[0].abweichungen["a1|2026-12-20"]).toBe("F");
    }
  });

  it("Kappung am Ende im Handler: der Stand bleibt bei höchstens 300 Einträgen, die ältesten fallen heraus", async () => {
    const e = await gezaehlt(STUFE1, bestandMit(300), async (api) => {
      const g = await api.lesen("LT");
      expect((await api.teile("LT", rumpfA(g, lg("l_neu01")))).status).toBe(200);
    });
    const p = protokollVon(e.gespeichert);
    expect(p).toHaveLength(300);
    expect(p[0]).toBe("l_neu01");
    expect(p[1]).toBe("l_alt0");
    expect(p[299]).toBe("l_alt298");
  });

  it("Wiederholung mit derselben Anfragekennung: gleiche Antwort, genau ein Eintrag; mit anderem Inhalt: Absage", async () => {
    let w1, w2, w3;
    const e = await gezaehlt(LEICHT, bestandMit(), async (api) => {
      const g = await api.lesen("LT");
      const r1 = { ...rumpfA(g, lg("l_neu01")), anfrage: "wiederholung-0001" };
      w1 = await api.teile("LT", r1);
      w2 = await api.teile("LT", r1);
      w3 = await api.teile("LT", { ...rumpfA(g, lg("l_neu09")), anfrage: "wiederholung-0001" });
    });
    expect([w1.status, w2.status, w3.status]).toEqual([200, 200, 422]);
    expect(w3.j.code).toBe("ANFRAGE_WIEDERVERWENDET");
    expect(protokollVon(e.gespeichert)).toEqual(["l_neu01", "l_alt0", "l_alt1"]);
  });

  it("ältere Oberfläche (Voll-PUT mit ganzer Liste) funktioniert unverändert", async () => {
    const e = await gezaehlt(STUFE1, bestandMit(), async (api) => {
      await api.aendern("voll", "LT", [], { protokoll: (l) => [lg("l_voll01"), ...l] });
      await api.aendern("voll", "PL", [], { protokoll: (l) => [lg("l_voll02"), ...l] });
    });
    expect(protokollVon(e.gespeichert)).toEqual(["l_voll02", "l_voll01", "l_alt0", "l_alt1"]);
  });
});

/* ------------------------------------------------------------------------ */
describe("Oberfläche (teilkonflikt.js, teilweg-steuerung.js)", () => {
  const V = (c) => c.repeat(32);
  let nr = 0;
  const neueKennung = () => `pruef-${String(++nr).padStart(6, "0")}`;
  const betrieb = (protokoll, mehr = {}) => ({ id: "m1", name: "Haus", personen: [{ id: "a1", vorname: "Ana", nachname: "Alt" }], abwesenheiten: [],
    abweichungen: {}, erfassung: {}, anfragen: [], protokoll, ...mehr });
  const getAntwort = (m, { faehig = true, rolle = "leitung" } = {}) => ({ bestand: { session: { mandantId: "m1", rolle }, mandanten: [m] }, etag: 7,
    teile: { format: 1, epoche: "e0e0e0e0", versionen: { "kern:anfragen": V("a"), "kern:abwesenheiten": V("b"), "kern:personen": V("c") },
      ...(faehig ? { anhaengen: ["protokoll"] } : {}) } });
  const start = (m = betrieb([lg("l_0")]), o = {}) => T.teilwegStart(getAntwort(m, o), "m1", o.rolle || "leitung");
  const mitSitzung = (m) => ({ version: 9, session: { mandantId: "m1" }, mandanten: [m] });
  function attrappe({ posts = [], gets = [] } = {}) {
    const log = { posts: [], gets: 0 };
    return { log,
      senden: async (rumpf) => { log.posts.push(kopie(rumpf)); const a = posts.shift(); return typeof a === "function" ? a(rumpf) : a || { status: 200, daten: { ok: true } }; },
      holen: async () => { log.gets += 1; const g = gets.shift(); return typeof g === "function" ? g() : g || { status: 200, daten: getAntwort(betrieb([lg("l_0")])) }; } };
  }
  const lauf2 = (z, bestand, srv, mehr = {}) => W.teilSpeichern(z, { bestand, durch: "Leitung", sitzung: "s-eins", neueKennung, senden: srv.senden, holen: srv.holen, ...mehr });

  it("ohne Fähigkeit: wie bisher Rückfall auf den Voll-PUT", () => {
    const z = start(betrieb([lg("l_0")]), { faehig: false });
    expect(z.anhaengen).toBeUndefined();
    expect(T.deltaBilden(z, betrieb([lg("l_n"), lg("l_0")]))).toEqual({ voll: "feld:protokoll" });
  });
  it("mit Fähigkeit: neue Einträge vorn werden angehängt, kein Kernfeld; Reihenfolge neueste zuerst", () => {
    const z = start();
    expect(z.anhaengen).toEqual(["protokoll"]);
    const d = T.deltaBilden(z, betrieb([lg("l_n2"), lg("l_n1"), lg("l_0")])).delta;
    expect(d).toEqual({ kern: {}, zellen: [], anhaengen: [{ feld: "protokoll", id: "l_n2", eintrag: lg("l_n2") }, { feld: "protokoll", id: "l_n1", eintrag: lg("l_n1") }] });
    expect(T.segmente(d)).toEqual(["a:protokoll:l_n2", "a:protokoll:l_n1"]);
    expect(T.deltaBilden(z, betrieb([lg("l_0")]))).toEqual({ leer: true });
  });
  it("Basis ohne Protokoll (Altbestand): der erste Eintrag wird angehängt", () => {
    const m = betrieb(undefined); delete m.protokoll;
    const z = T.teilwegStart(getAntwort(m), "m1", "leitung");
    expect(T.deltaBilden(z, betrieb([lg("l_n1")])).delta.anhaengen).toHaveLength(1);
  });
  it("Antrag entscheiden: Kernfeld und Protokolleintrag zusammen, ein Rumpf, der die Formprüfung des Servers besteht", async () => {
    const S = await import("../server/lib/teilweg.mjs");
    const z = start();
    const lokal = betrieb([lg("l_n1"), lg("l_0")], { anfragen: [{ id: "r-1", personId: "a1", status: "genehmigt" }] });
    const d = T.deltaBilden(z, lokal).delta;
    const r = T.rumpfBauen(z, d, { durch: "Leitung", neueKennung, sitzung: "s" }).rumpf;
    expect(Object.keys(r.kern)).toEqual(["anfragen"]);
    expect(r.anhaengen).toEqual({ protokoll: [lg("l_n1")] });
    expect(S.teileFormFehler(r, { rolle: "leitung", person: "l1" })).toBeNull();
    const a = S.teileAnwenden({ mandanten: [betrieb([lg("l_0")])] }, "m1", { ...r, kern: {} });
    expect(a.virtuell.mandanten[0].protokoll.map((x) => x.id)).toEqual(["l_n1", "l_0"]);
  });
  it("Beschäftigte: das lokale Protokoll geht weiter nie hinaus (L-01)", () => {
    const z = T.teilwegStart(getAntwort(betrieb([]), { faehig: false, rolle: "mitarbeiter" }), "m1", "mitarbeiter");
    expect(T.deltaBilden(z, betrieb([lg("l_n1")], { anfragen: [{ id: "r-1" }] })).delta.kern).toHaveProperty("anfragen");
    expect(JSON.stringify(T.deltaBilden(z, betrieb([lg("l_n1")], { anfragen: [{ id: "r-1" }] })).delta)).not.toContain("l_n1");
  });
  it.each([
    ["Eintrag in der Mitte geändert", () => betrieb([lg("l_n1"), lg("l_0", "geändert")])],
    ["Eintrag in der Mitte entfernt (Rest ist kein Anfang)", () => betrieb([lg("l_n1"), lg("l_2")])],
    ["alter Eintrag vorn entfernt", () => betrieb([])],
    ["neuer Eintrag nicht vorn", () => betrieb([lg("l_0"), lg("l_n1")])],
    ["unbekannte Angabe am Eintrag", () => betrieb([{ ...lg("l_n1"), durch: "ich" }, lg("l_0")])],
    ["Kennung ungültig", () => betrieb([lg("a b"), lg("l_0")])],
    ["Text leer", () => betrieb([{ ...lg("l_n1"), text: "" }, lg("l_0")])],
    ["Text zu lang", () => betrieb([lg("l_n1", "x".repeat(T.ANHANG_GRENZEN.textZeichen + 1)), lg("l_0")])],
    ["doppelte Kennung", () => betrieb([lg("l_n1"), lg("l_n1"), lg("l_0")])],
    ["keine Liste", () => betrieb("x")],
  ])("nicht darstellbar als Anhang → Rückfall (nichts geht still verloren): %s", (_n, lokal) => {
    const r = T.deltaBilden(start(betrieb([lg("l_0"), lg("l_1")])), lokal());
    expect(r.delta).toBeUndefined();
    expect(r.voll).toMatch(/^(anhang|form|zu-gross):?/);
  });
  it("lokale Kappung der Oberfläche (kürzere Liste als die Basis) ist kein Löschen: die Basisliste bleibt unberührt, nichts wird gesendet", () => {
    const basis = Array.from({ length: 250 }, (_, i) => lg(`l_${i}`));
    const z = start(betrieb(basis));
    const lokal = betrieb(basis.slice(0, 200));
    expect(T.deltaBilden(z, lokal)).toEqual({ leer: true });
    const mitNeu = betrieb([lg("l_neu"), ...basis.slice(0, 199)]);
    const d = T.deltaBilden(z, mitNeu).delta;
    expect(d.anhaengen.map((x) => x.id)).toEqual(["l_neu"]);
  });
  it("Speichern gegen den echten Ablauf: ein POST, Basis trägt den Eintrag, danach nichts mehr zu senden; Wiederholung des Delta unnötig", async () => {
    const z = start();
    const srv = attrappe();
    const lokal = mitSitzung(betrieb([lg("l_n1"), lg("l_0")]));
    const r = await lauf2(z, lokal, srv);
    expect(r.ergebnis).toBe("gespeichert");
    expect(srv.log.posts).toHaveLength(1);
    expect(srv.log.posts[0].anhaengen).toEqual({ protokoll: [lg("l_n1")] });
    expect(srv.log.posts[0].kern).toBeUndefined();
    expect(r.teil.basis.protokoll.map((x) => x.id)).toEqual(["l_n1", "l_0"]);
    expect(T.deltaBilden(r.teil, T.mandantAus(lokal, "m1"))).toEqual({ leer: true });
    /* der nächste Eintrag baut auf der neuen Basis auf */
    const lokal2 = mitSitzung(betrieb([lg("l_n2"), lg("l_n1"), lg("l_0")]));
    const r2 = await lauf2(r.teil, lokal2, srv);
    expect(r2.ergebnis).toBe("gespeichert");
    expect(srv.log.posts[1].anhaengen).toEqual({ protokoll: [lg("l_n2")] });
  });
  it("Absage des Servers: der Eintrag bleibt ausstehend (nicht verloren), die nächste Runde sendet ihn erneut", async () => {
    const z = start();
    const srv = attrappe({ posts: [{ status: 403, daten: { fehler: "Keine Schreibberechtigung." } }] });
    const lokal = mitSitzung(betrieb([lg("l_n1"), lg("l_0")]));
    const r = await lauf2(z, lokal, srv);
    expect(r.ergebnis).toBe("fehler");
    expect(T.deltaBilden(r.teil, T.mandantAus(lokal, "m1")).delta.anhaengen.map((x) => x.id)).toEqual(["l_n1"]);
    const r2 = await lauf2(r.teil, lokal, srv);
    expect(r2.ergebnis).toBe("gespeichert");
    expect(srv.log.posts).toHaveLength(2);
  });
  it("Netz weg (Ausgang unklar): dieselbe Sendung mit derselben Kennung; danach neu aufsetzen gegen einen Stand, der den Eintrag schon hat: keine Doppelung", async () => {
    const z = start();
    const lokal = mitSitzung(betrieb([lg("l_n1"), lg("l_0")]));
    const srv = attrappe({ posts: [{ status: null, netz: true }] });
    const r = await lauf2(z, lokal, srv);
    expect(r.ergebnis).toBe("fehler");
    expect(r.teil.unklar).toEqual(["a:protokoll:l_n1"]);
    /* Der Server hatte ihn doch gespeichert (und ein anderer Eintrag kam dazu): frischer Stand */
    const frisch = getAntwort(betrieb([lg("l_x9"), lg("l_n1"), lg("l_0")]));
    const n = T.neuAufsetzen(r.teil, frisch, T.mandantAus(lokal, "m1"));
    expect(n.ergebnis).toBe("aufgesetzt");
    expect(n.lokal.protokoll.map((x) => x.id)).toEqual(["l_x9", "l_n1", "l_0"]);
    expect(n.zustand.unklar).toEqual([]);
    expect(T.deltaBilden(n.zustand, n.lokal)).toEqual({ leer: true });
  });
  it("neu aufsetzen gegen einen Stand ohne den Eintrag: er bleibt ausstehend und liegt vorn vor fremden Einträgen", () => {
    const z = start();
    const lokal = betrieb([lg("l_n1"), lg("l_0")]);
    const frisch = getAntwort(betrieb([lg("l_x9"), lg("l_0")]));
    const n = T.neuAufsetzen(z, frisch, lokal);
    expect(n.ergebnis).toBe("aufgesetzt");
    expect(n.lokal.protokoll.map((x) => x.id)).toEqual(["l_n1", "l_x9", "l_0"]);
    expect(T.deltaBilden(n.zustand, n.lokal).delta.anhaengen.map((x) => x.id)).toEqual(["l_n1"]);
  });
  it("409 auf ein anderes Kernfeld: der Protokolleintrag bleibt ausstehend und geht nach der Entscheidung mit hinaus; kein Verlust", async () => {
    const z = start(betrieb([lg("l_0")], { anfragen: [{ id: "r-1", status: "offen" }] }));
    const lokal = mitSitzung(betrieb([lg("l_n1"), lg("l_0")], { anfragen: [{ id: "r-1", status: "genehmigt" }] }));
    const srv = attrappe({ posts: [{ status: 409, daten: { code: "TEILE_KONFLIKT", versionen: { "kern:anfragen": V("d") },
      konflikt: { kern: [{ feld: "anfragen", aktuell: [{ id: "r-1", status: "abgelehnt" }], version: V("d") }], zellen: [] } } }] });
    const r = await lauf2(z, lokal, srv);
    expect(r.ergebnis).toBe("konflikt");
    expect(r.teil.basis.protokoll.map((x) => x.id)).toEqual(["l_0"]);
    const aus = W.teilEntscheiden(r.teil, { "k:anfragen": "fremd" }, lokal);
    expect(aus.bestand.mandanten[0].protokoll.map((x) => x.id)).toEqual(["l_n1", "l_0"]);
    const r2 = await lauf2(aus.teil, aus.bestand, srv);
    expect(r2.ergebnis).toBe("gespeichert");
    expect(srv.log.posts[1].anhaengen).toEqual({ protokoll: [lg("l_n1")] });
    expect(srv.log.posts[1].kern).toBeUndefined();
  });
  it("Rückfall auf den Voll-PUT (z. B. Kernfeld zu groß): das Protokoll bleibt wie bisher in der Liste, beide Sitzungen behalten ihre Einträge", () => {
    const z = start();
    const lokal = betrieb([lg("l_x"), lg("l_0")]);
    const frisch = getAntwort(betrieb([lg("l_y"), lg("l_0")]));
    const v = W.vollVorbereiten(z, lokal, frisch);
    expect(v.ergebnis).toBe("voll");
    expect(v.lokal.protokoll.map((e) => e.id)).toEqual(["l_x", "l_y", "l_0"]);
  });
});
