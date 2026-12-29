/* ==========================================================================
   ANTRÄGE IM SEGMENTWEG (E-K1, CENTRIC_ANTRAG_SEGMENTWEISE)

   Der Teil-PUT ändert Anträge (Kernfeld `anfragen`) je EINTRAG: { eintraege: { anfragen: [{ id, alt, neu }] } }, alt = erwarteter
   Stand genau dieses Eintrags (null: noch nicht da), neu = gewünschter (null: entfällt). Geprüft wird:

   1. Form, Schalter (nur genau „true“; ohne CENTRIC_TEILSPEICHERUNG wirkungslos), Fähigkeit im GET.
   2. teileAnwenden: anlegen vorn, ändern an Ort und Stelle, entfernen, Wiederholung ohne Wirkung, Konflikt je Eintrag mit dem
      aktuellen Eintrag (nie eine fremde Entscheidung überschreiben), alles oder nichts.
   3. Auswahl: Anträge allein brauchen keinen Horizont (leichter Weg), Kern oder fremde Listenfelder gehen auf Stufe 1.
   4. Gleichwertigkeit (Läufer wie varc-c2-kette): Stufe 1 und leichter Weg liefern byte-gleiche Antworten und inhaltlich gleiche
      Ablage; je Rolle dieselben Absagen. Der gespeicherte Antragsbestand ist derselbe wie nach dem Voll-PUT mit ganzer Liste.
   5. Konflikt über den Handler: 409 TEILE_KONFLIKT mit `konflikt.eintraege`, nichts geschrieben; Protokollzeile je Vorgang
      (Kennung und Vorgang, nie Namen).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { ausgangsbestand, inhaltGleich, lauf, unterschiede } from "./hilfen/w177-orakel.mjs";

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


vi.setConfig({ testTimeout: 600_000, hookTimeout: 120_000 });

const AUS = Object.freeze({ name: "Stufe 1", umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: undefined, CENTRIC_ANTRAG_SEGMENTWEISE: "true" } });
const LEICHT = Object.freeze({ name: "leichter Weg", umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: "true", CENTRIC_ANTRAG_SEGMENTWEISE: "true" } });
const SCHALTER = ["CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_TEILPUT_INKREMENTELL", "CENTRIC_TEILSPEICHERUNG", "CENTRIC_ANTRAG_SEGMENTWEISE"];
const VORHER = Object.fromEntries(SCHALTER.map((k) => [k, process.env[k]]));
beforeAll(() => {
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
});
afterAll(() => {
  globalThis.__varcC2 = null;
  for (const [k, v] of Object.entries(VORHER)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});

async function gezaehlt(laeufer, bestand, schritte, erzwingen = null) {
  globalThis.__varcC2 = { auswahl: 0, paritaet: 0, erzwingen };
  try {
    const e = await lauf(vi, laeufer, bestand, schritte);
    return { ...e, zaehler: { auswahl: globalThis.__varcC2.auswahl, paritaet: globalThis.__varcC2.paritaet } };
  } finally { globalThis.__varcC2 = null; }
}
function gleichwertig(a, b) {
  const aus = unterschiede({ ...a, dateien: {} }, { ...b, dateien: {} });
  for (const k of Object.keys(a.dateien)) if (!(k in b.dateien)) aus.push(`Datei nur in Stufe 1: ${k}`);
  for (const k of Object.keys(b.dateien)) if (!(k in a.dateien)) aus.push(`Datei nur im leichten Weg: ${k}`);
  for (const k of Object.keys(a.dateien)) if (k in b.dateien && !inhaltGleich(a.dateien[k], b.dateien[k])) aus.push(`Datei ${k}`);
  return aus;
}

/* ---- Anträge (erfundene Angaben, feste Kennungen) ---- */
const antrag = (id, personId, extra = {}) => ({ id, personId, status: "offen", typ: "abwesenheit", art: "urlaub",
  von: "2027-02-01", bis: "2027-02-05", erstellt: "03.12.2026, 09:00:00", antwort: "", ...extra });
const VORHANDEN = [antrag("r-alt00001", "a1", { von: "2027-03-01", bis: "2027-03-02" }), antrag("r-alt00002", "b1", { von: "2027-03-08", bis: "2027-03-09" }),
  antrag("r-alt00003", "c1", { von: "2027-03-15", bis: "2027-03-16" })];
const mitAntraegen = () => ausgangsbestand({ zusatz: (b) => { b.mandanten[0].anfragen = [VORHANDEN[0], VORHANDEN[1]]; b.mandanten[1].anfragen = [VORHANDEN[2]]; } });
const e = (alt, neu) => ({ id: (alt || neu).id, alt, neu });
const rumpf = (g, ...eintraege) => ({ format: 1, epoche: (g.teile || {}).epoche || "", durch: "Pruefung", eintraege: { anfragen: eintraege } });

/** Der Eintrag, wie ihn die Sicht der Rolle jetzt zeigt (die Kette normalisiert beim Speichern) — so liest ihn auch die Oberfläche. */
const aktuell = async (api, rolle, id) => (((await api.lesen(rolle)).bestand.mandanten[0].anfragen) || []).find((x) => x.id === id) || null;
const NEU1 = antrag("r-neu00001", "a1");
const NEU2 = antrag("r-neu00002", "a1", { von: "2027-04-01", bis: "2027-04-03", art: "sonderurlaub" });
const ABGELEHNT = (a) => ({ ...a, status: "abgelehnt", antwort: "Nicht möglich", entschieden: "03.12.2026, 10:00:00", durch: "Test Leitung" });

/** Die Schritte, die Stufe 1 und leichter Weg gleich durchlaufen. */
const folge = async (api) => {
  let g = await api.lesen("A1");
  await api.teile("A1", rumpf(g, e(null, NEU1)), " stellen");
  /* Dieselbe Anlage noch einmal (aus anderer Sitzung, nach Ablauf des Wiederholschutzes): der Eintrag steht schon, normalisiert
     — ein Konflikt mit dem aktuellen Eintrag, nie ein zweiter Antrag. */
  await api.teile("A1", rumpf(g, e(null, NEU1)), " Wiederholung (neue Kennung, ohne Wirkung)");
  const gestellt = await aktuell(api, "A1", NEU1.id);
  g = await api.lesen("A1");
  await api.teile("A1", rumpf(g, e(gestellt, null)), " zurückziehen");
  await api.teile("A1", rumpf(g, e(null, NEU1), e(null, NEU2)), " zwei stellen");
  const eins = await aktuell(api, "LT", NEU1.id);
  g = await api.lesen("LT");
  await api.teile("LT", rumpf(g, e(eins, ABGELEHNT(eins))), " ablehnen");
  g = await api.lesen("A1");
  await api.teile("A1", rumpf(g, e(eins, null)), " Zurückziehen nach der Entscheidung: Konflikt");
  await api.teile("A1", rumpf(g, e(null, antrag("r-fremd001", "b1"))), " Antrag einer anderen Person");
  g = await api.lesen("L2");
  await api.teile("L2", rumpf(g, e(null, antrag("r-zweit001", "c1"))), " anderer Betrieb");
  await api.teile("L2", rumpf(g, e(VORHANDEN[0], null)), " Antrag des anderen Betriebs: nicht sichtbar");
  g = await api.lesen("BR");
  await api.teile("BR", rumpf(g, e(null, antrag("r-br000001", "m0"))), " Betriebsrat");
};
const ERWARTET_200 = 4;   // stellen, zurückziehen, zwei stellen, ablehnen (Wiederholung und Konflikt nicht gezählt)

describe("Form und Schalter", () => {
  let T;
  beforeAll(async () => { process.env.CENTRIC_TEILSPEICHERUNG = "true"; process.env.CENTRIC_ANTRAG_SEGMENTWEISE = "true"; T = await import("../server/lib/teilweg.mjs"); });
  const sitz = { rolle: "leitung", person: "l1" };
  const basis = (eint) => ({ format: 1, epoche: "abcdef0123456789", eintraege: { anfragen: eint } });

  it("ein gültiger Rumpf mit nur Einträgen ist gültig", () => {
    expect(T.teileFormFehler(basis([e(null, NEU1)]), sitz)).toBeNull();
    expect(T.teileFormFehler(basis([e(NEU1, null)]), sitz)).toBeNull();
    expect(T.teileFormFehler(basis([e(NEU1, ABGELEHNT(NEU1))]), sitz)).toBeNull();
  });
  it.each([
    ["kein Objekt", { format: 1, epoche: "abcdef0123456789", eintraege: [] }],
    ["unbekanntes Feld", { format: 1, epoche: "abcdef0123456789", eintraege: { abwesenheiten: [e(null, NEU1)] } }],
    ["leere Liste", basis([])],
    ["beides null", basis([{ id: "r-x0000001", alt: null, neu: null }])],
    ["alt fehlt", basis([{ id: NEU1.id, neu: NEU1 }])],
    ["neu fehlt", basis([{ id: NEU1.id, alt: NEU1 }])],
    ["Kennung weicht ab", basis([{ id: "r-x0000001", alt: null, neu: NEU1 }])],
    ["Kennung ungültig", basis([{ id: "a b", alt: null, neu: { ...NEU1, id: "a b" } }])],
    ["unbekannte Angabe", basis([{ ...e(null, NEU1), extra: 1 }])],
    ["doppelt", basis([e(null, NEU1), e(null, NEU1)])],
    ["Liste statt Eintrag", basis([{ id: NEU1.id, alt: null, neu: [NEU1] }])],
  ])("abgewiesen: %s", (_n, r) => { expect(T.teileFormFehler(r, sitz)).toMatchObject({ status: 422, code: "TEILE_UNGUELTIG" }); });
  it("zu viele Einträge und zu großer Eintrag: 413", () => {
    const viele = Array.from({ length: 101 }, (_, i) => e(null, antrag(`r-v${String(i).padStart(7, "0")}`, "a1")));
    expect(T.teileFormFehler(basis(viele), sitz)).toMatchObject({ status: 413, code: "TEILE_ZU_GROSS" });
    expect(T.teileFormFehler(basis([e(null, { ...NEU1, antwort: "x".repeat(40 * 1024) })]), sitz)).toMatchObject({ status: 413 });
  });
  it("dasselbe Feld nicht zugleich als ganzes Kernfeld", () => {
    const r = { ...basis([e(null, NEU1)]), kern: { anfragen: { basis: "0".repeat(32), wert: [NEU1] } } };
    expect(T.teileFormFehler(r, sitz)).toMatchObject({ status: 422 });
  });
  it("Schalter aus oder nicht genau „true“: das Feld ist unbekannt", () => {
    for (const w of [undefined, "", "1", "TRUE", " true", "ja"]) {
      if (w === undefined) delete process.env.CENTRIC_ANTRAG_SEGMENTWEISE; else process.env.CENTRIC_ANTRAG_SEGMENTWEISE = w;
      expect(T.teileFormFehler(basis([e(null, NEU1)]), sitz), String(w)).toMatchObject({ status: 422, grund: "Unbekanntes Feld eintraege." });
    }
    process.env.CENTRIC_ANTRAG_SEGMENTWEISE = "true";
    delete process.env.CENTRIC_TEILSPEICHERUNG;
    expect(T.teileFormFehler(basis([e(null, NEU1)]), sitz)).toMatchObject({ status: 422 });
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
  });
});

describe("teileAnwenden je Eintrag", () => {
  let T;
  beforeAll(async () => { process.env.CENTRIC_TEILSPEICHERUNG = "true"; process.env.CENTRIC_ANTRAG_SEGMENTWEISE = "true"; T = await import("../server/lib/teilweg.mjs"); });
  const sicht = (anfragen) => ({ mandanten: [{ id: "m1", anfragen }] });
  const an = (anfragen, ...eint) => T.teileAnwenden(sicht(anfragen), "m1", { eintraege: { anfragen: eint } });

  it("anlegen vorn, ändern an Ort und Stelle, entfernen; berührt ist das Feld", () => {
    const a = an([VORHANDEN[0], VORHANDEN[1]], e(null, NEU1));
    expect(a.virtuell.mandanten[0].anfragen.map((x) => x.id)).toEqual([NEU1.id, VORHANDEN[0].id, VORHANDEN[1].id]);
    expect(a.beruehrt.kern).toEqual(["anfragen"]);
    const b = an(a.virtuell.mandanten[0].anfragen, e(VORHANDEN[0], ABGELEHNT(VORHANDEN[0])));
    expect(b.virtuell.mandanten[0].anfragen.map((x) => x.status)).toEqual(["offen", "abgelehnt", "offen"]);
    const c = an(b.virtuell.mandanten[0].anfragen, e(NEU1, null));
    expect(c.virtuell.mandanten[0].anfragen.map((x) => x.id)).toEqual([VORHANDEN[0].id, VORHANDEN[1].id]);
  });
  it("die Sicht selbst bleibt unverändert", () => {
    const liste = [VORHANDEN[0]];
    const s = sicht(liste);
    T.teileAnwenden(s, "m1", { eintraege: { anfragen: [e(null, NEU1)] } });
    expect(liste).toEqual([VORHANDEN[0]]);
    expect(s.mandanten[0].anfragen).toBe(liste);
  });
  it("Wiederholung ohne Wirkung: steht der Eintrag schon auf neu", () => {
    expect(an([NEU1, VORHANDEN[0]], e(null, NEU1)).virtuell.mandanten[0].anfragen.map((x) => x.id)).toEqual([NEU1.id, VORHANDEN[0].id]);
    expect(an([VORHANDEN[0]], e(NEU1, null)).virtuell.mandanten[0].anfragen).toEqual([VORHANDEN[0]]);
  });
  it("Konflikt: jemand hat den Eintrag inzwischen entschieden — der aktuelle Eintrag kommt zurück, nichts wird angewandt", () => {
    const entschieden = ABGELEHNT(NEU1);
    const r = an([entschieden, VORHANDEN[0]], e(NEU1, null), e(VORHANDEN[0], ABGELEHNT(VORHANDEN[0])));
    expect(r.virtuell).toBeUndefined();
    expect(r.konflikt.eintraege).toEqual([{ feld: "anfragen", id: NEU1.id, aktuell: entschieden }]);
    expect(r.konflikt.kern).toEqual([]);
  });
  it("Konflikt: Anlegen, obwohl es die Kennung schon mit anderem Inhalt gibt; Ändern eines inzwischen entfernten Eintrags", () => {
    expect(an([{ ...NEU1, art: "krank" }], e(null, NEU1)).konflikt.eintraege[0]).toMatchObject({ id: NEU1.id });
    expect(an([], e(NEU1, ABGELEHNT(NEU1))).konflikt.eintraege).toEqual([{ feld: "anfragen", id: NEU1.id, aktuell: null }]);
  });
  it("ein anderer Antrag in der Liste ist kein Konflikt (ganze Liste wäre einer)", () => {
    const r = an([antrag("r-andere01", "b1"), NEU1, VORHANDEN[1]], e(NEU1, null));
    expect(r.konflikt).toBeUndefined();
    expect(r.virtuell.mandanten[0].anfragen.map((x) => x.id)).toEqual(["r-andere01", VORHANDEN[1].id]);
  });
  it("Schlüsselreihenfolge ändert nichts", () => {
    const umgedreht = Object.fromEntries(Object.entries(NEU1).reverse());
    expect(an([NEU1], e(umgedreht, null)).konflikt).toBeUndefined();
  });
  it("ohne Liste im Betrieb: Anlegen geht, Ändern ist ein Konflikt, Entfernen ist schon erledigt", () => {
    expect(T.teileAnwenden({ mandanten: [{ id: "m1" }] }, "m1", { eintraege: { anfragen: [e(null, NEU1)] } }).virtuell.mandanten[0].anfragen).toEqual([NEU1]);
    expect(T.teileAnwenden({ mandanten: [{ id: "m1" }] }, "m1", { eintraege: { anfragen: [e(NEU1, ABGELEHNT(NEU1))] } }).konflikt).toBeDefined();
  });
});

describe("Auswahl: Anträge allein brauchen keinen Horizont", () => {
  let A;
  beforeAll(async () => { process.env.CENTRIC_TEILSPEICHERUNG = "true"; process.env.CENTRIC_ANTRAG_SEGMENTWEISE = "true"; A = await import("../server/lib/teilweg-auswahl.mjs"); });
  const r = (x) => ({ format: 1, epoche: "abcdef0123456789", ...x });
  it("nur Einträge: kein Rückfall, keine Monate außer den Grenzmonaten", () => {
    expect(A.c2Rueckfall(r({ eintraege: { anfragen: [e(null, NEU1)] } }))).toBeNull();
    expect(A.teilwegMonate(r({ eintraege: { anfragen: [e(null, NEU1)] } }), "2026-12-03")).toEqual({ monate: [] });
  });
  it("Kern, oder ein anderes Listenfeld: Stufe 1", () => {
    expect(A.c2Rueckfall(r({ kern: { nachrichten: { basis: "0".repeat(32), wert: [] } }, eintraege: { anfragen: [e(null, NEU1)] } }))).toBe("kern");
    expect(A.c2Rueckfall(r({ eintraege: { personen: [e(null, NEU1)] } }))).toBe("eintrag");
  });
  it("mit Zellen: die Monate der Zellen", () => {
    const m = A.teilwegMonate(r({ zellen: [{ feld: "abweichungen", k: "a1|2026-12-15", alt: null, neu: "F" }], eintraege: { anfragen: [e(null, NEU1)] } }), "2026-12-03");
    expect(m.monate.length).toBeGreaterThan(0);
  });
  it("ohne alles: weiter leer", () => {
    expect(A.teilwegMonate(r({}), "2026-12-03")).toEqual({ rueckfall: "leer" });
  });
});

describe("Handler: Fähigkeit, Gleichwertigkeit, Konflikt, Protokoll", () => {
  it("GET meldet die Fähigkeit nur mit dem Schalter (genau true)", async () => {
    const lesen = (umg) => gezaehlt({ umgebung: { CENTRIC_TEILPUT_INKREMENTELL: undefined, ...umg } }, mitAntraegen(), async (api) => { const g = await api.lesen("LT"); api.__teile = g.teile; });
    const hole = async (umg) => { let t; await gezaehlt({ umgebung: { CENTRIC_TEILPUT_INKREMENTELL: undefined, ...umg } }, mitAntraegen(), async (api) => { t = (await api.lesen("LT")).teile; }); return t; };
    expect((await hole({ CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_ANTRAG_SEGMENTWEISE: "true" })).eintraege).toEqual(["anfragen", "personen"]);
    for (const w of [undefined, "1", "TRUE", " true"]) expect((await hole({ CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_ANTRAG_SEGMENTWEISE: w })).eintraege, String(w)).not.toContain("anfragen");
    expect(lesen).toBeTypeOf("function");
  });

  it("Schalter aus: ein Rumpf mit Einträgen wird abgewiesen, nichts geschrieben", async () => {
    const aus = { umgebung: { CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_TEILPUT_INKREMENTELL: undefined, CENTRIC_ANTRAG_SEGMENTWEISE: undefined } };
    const ohne = await gezaehlt(aus, mitAntraegen(), async (api) => { await api.lesen("A1"); });
    const mit = await gezaehlt(aus, mitAntraegen(), async (api) => {
      const g = await api.lesen("A1");
      const a = await api.teile("A1", rumpf(g, e(null, NEU1)));
      expect(a.status).toBe(422);
    });
    expect(mit.gespeichert.mandanten[0].anfragen.map((x) => x.id)).toEqual(ohne.gespeichert.mandanten[0].anfragen.map((x) => x.id));
  });

  it("Stufe 1 und leichter Weg: byte-gleiche Antworten, inhaltlich gleiche Ablage; Anträge laufen leicht", async () => {
    const s1 = await gezaehlt(AUS, mitAntraegen(), folge);
    const c = await gezaehlt(LEICHT, mitAntraegen(), folge);
    expect(gleichwertig(s1, c)).toEqual([]);
    expect(s1.zaehler.paritaet).toBe(0);
    expect(c.zaehler.paritaet).toBeGreaterThanOrEqual(ERWARTET_200);
    const stati = c.antworten.filter((x) => x.schritt.startsWith("POST /api/bestand/teile")).map((x) => `${x.schritt.replace("POST /api/bestand/teile", "").trim()}:${x.status}`);
    expect(stati).toEqual(["stellen A1:200", "Wiederholung (neue Kennung, ohne Wirkung) A1:409", "zurückziehen A1:200", "zwei stellen A1:200", "ablehnen LT:200",
      "Zurückziehen nach der Entscheidung: Konflikt A1:409", "Antrag einer anderen Person A1:403", "anderer Betrieb L2:200",
      "Antrag des anderen Betriebs: nicht sichtbar L2:200", "Betriebsrat BR:403"]);
    /* Mandantentrennung: der Betrieb des anderen Teams ändert nichts am Antrag des ersten. */
    expect(c.gespeichert.mandanten[0].anfragen.some((x) => x.id === VORHANDEN[0].id)).toBe(true);
    expect(c.gespeichert.mandanten[1].anfragen.map((x) => x.id)).toEqual(["r-zweit001", VORHANDEN[2].id]);
  });

  it("gespeichert wird je Rolle dasselbe wie nach dem Voll-PUT mit der ganzen Liste", async () => {
    const schritteTeil = async (api) => {
      let g = await api.lesen("A1");
      await api.teile("A1", rumpf(g, e(null, NEU1)));
      g = await api.lesen("LT");
      const eins = await aktuell(api, "LT", NEU1.id);
      await api.teile("LT", rumpf(g, e(eins, ABGELEHNT(eins))));
      g = await api.lesen("A1");
      await api.teile("A1", rumpf(g, e(null, NEU2)));
      await api.teile("A1", rumpf(g, e(await aktuell(api, "A1", NEU2.id), null)));
    };
    const schritteVoll = async (api) => {
      await api.aendern("voll", "A1", [], { anfragen: (l) => [NEU1, ...l] });
      await api.aendern("voll", "LT", [], { anfragen: (l) => l.map((x) => (x.id === NEU1.id ? ABGELEHNT(NEU1) : x)) });
      await api.aendern("voll", "A1", [], { anfragen: (l) => [NEU2, ...l] });
      await api.aendern("voll", "A1", [], { anfragen: (l) => l.filter((x) => x.id !== NEU2.id) });
    };
    const teil = await gezaehlt(LEICHT, mitAntraegen(), schritteTeil);
    const voll = await gezaehlt(AUS, mitAntraegen(), schritteVoll);
    if (process.env.ANTRAG_ZEIGEN) console.log(teil.antworten.map((x) => `${x.schritt} ${x.status} ${x.status >= 400 ? x.text.slice(0, 600) : ""}`).join("\n"));
    const schreibStatus = (l) => l.antworten.filter((x) => !x.schritt.startsWith("GET")).map((x) => x.status);
    expect(schreibStatus(teil)).toEqual(schreibStatus(voll));
    expect(teil.gespeichert.mandanten[0].anfragen).toEqual(voll.gespeichert.mandanten[0].anfragen);
    expect(teil.gespeichert.mandanten[0].anfragen.map((x) => x.id)).toEqual([NEU1.id, VORHANDEN[0].id, VORHANDEN[1].id]);
    expect(teil.gespeichert.mandanten[0].anfragen[0].status).toBe("abgelehnt");
  });

  it("Konflikt über den Handler: 409 TEILE_KONFLIKT mit dem aktuellen Eintrag, nichts geschrieben; der Antrag einer anderen Person stört nicht", async () => {
    let konflikt, danach, vorher, andere;
    const e1 = await gezaehlt(LEICHT, mitAntraegen(), async (api) => {
      let g = await api.lesen("LT");
      const v1 = await aktuell(api, "LT", VORHANDEN[1].id), v0 = await aktuell(api, "LT", VORHANDEN[0].id);
      const veraltet = await api.lesen("PL");
      await api.teile("LT", rumpf(g, e(v1, ABGELEHNT(v1))));        // entscheidet den Antrag von b1
      vorher = JSON.stringify((await api.lesen("LT")).bestand.mandanten[0].anfragen);
      konflikt = await api.teile("PL", rumpf({ teile: { epoche: veraltet.teile.epoche } }, e(v1, null)));  // Zurückziehen auf dem alten Stand
      andere = await api.teile("PL", rumpf({ teile: { epoche: veraltet.teile.epoche } }, e(v0, ABGELEHNT(v0))));  // anderer Antrag: kein Konflikt
      danach = JSON.stringify((await api.lesen("LT")).bestand.mandanten[0].anfragen);
    });
    expect(e1).toBeDefined();
    expect(konflikt.status).toBe(409);
    expect(konflikt.j.code).toBe("TEILE_KONFLIKT");
    expect(konflikt.j.konflikt.eintraege).toHaveLength(1);
    expect(konflikt.j.konflikt.eintraege[0]).toMatchObject({ feld: "anfragen", id: VORHANDEN[1].id, aktuell: { id: VORHANDEN[1].id, status: "abgelehnt" } });
    expect(konflikt.j.bestand).toBeUndefined();
    expect(andere.status).toBe(200);
    const l = JSON.parse(danach);
    expect(l.find((x) => x.id === VORHANDEN[1].id).status).toBe("abgelehnt");
    expect(l.find((x) => x.id === VORHANDEN[0].id).status).toBe("abgelehnt");
    expect(JSON.parse(vorher).find((x) => x.id === VORHANDEN[0].id).status).toBe("offen");
    expect(JSON.parse(vorher).find((x) => x.id === VORHANDEN[1].id).status).toBe("abgelehnt");
  });

  it("Genehmigen mit Abwesenheit (Kernfeld dabei) geht auf Stufe 1, die Einträge bleiben je Kennung geprüft", async () => {
    const abw = { id: "ab-test001", personId: "a1", art: "urlaub", von: VORHANDEN[0].von, bis: VORHANDEN[0].bis, notiz: "" };
    const genehmigt = { ...VORHANDEN[0], status: "genehmigt", antwort: "", entschieden: "03.12.2026, 10:00:00", durch: "Test Leitung" };
    let ergebnis;
    const c = await gezaehlt(LEICHT, mitAntraegen(), async (api) => {
      const g = await api.lesen("LT");
      const v0 = await aktuell(api, "LT", VORHANDEN[0].id);
      ergebnis = await api.teile("LT", { ...rumpf(g, e(v0, genehmigt)),
        kern: { abwesenheiten: { basis: g.teile.versionen["kern:abwesenheiten"], wert: [abw] } } });
    });
    expect(ergebnis.status).toBe(200);
    expect(c.zaehler.paritaet).toBe(0);
    expect(c.gespeichert.mandanten[0].abwesenheiten.map((x) => x.id)).toEqual(["ab-test001"]);
    expect(c.gespeichert.mandanten[0].anfragen.find((x) => x.id === VORHANDEN[0].id).status).toBe("genehmigt");
  });

  it("Protokoll: je Anfrage eine Zeile mit Kennung und Vorgang, ohne Namen und Zeiträume", async () => {
    const c = await gezaehlt(LEICHT, mitAntraegen(), async (api) => {
      let g = await api.lesen("A1");
      await api.teile("A1", rumpf(g, e(null, NEU1)));
      g = await api.lesen("LT");
      const eins = await aktuell(api, "LT", NEU1.id);
      await api.teile("LT", rumpf(g, e(eins, ABGELEHNT(eins))));
    });
    const zeilen = Object.entries(c.dateien).filter(([k]) => /antrag/.test(k) || /spur/.test(k)).map(([, v]) => v).join("\n");
    expect(zeilen).toContain(`${NEU1.id}: gestellt`);
    expect(zeilen).toContain(`${NEU1.id}: offen→abgelehnt`);
    expect(zeilen).not.toContain("Nicht möglich");
    expect(zeilen).not.toContain("2027-02-01");
  });

  it("die Rollen der Antragstellung sind unverändert: Absagen der Kette wie bei Stufe 1 (fremde Person 403 TEILE_FREMD, Betriebsrat 403)", async () => {
    const c = await gezaehlt(LEICHT, mitAntraegen(), folge);
    const sicht = (name) => c.antworten.find((x) => x.schritt.includes(name));
    expect(sicht("Antrag einer anderen Person").status).toBe(403);
    expect(JSON.parse(sicht("Antrag einer anderen Person").text).code).toBe("TEILE_FREMD");
    expect(sicht("Betriebsrat").status).toBe(403);
    expect(sicht("Konflikt").status).toBe(409);
    expect(JSON.parse(sicht("Konflikt").text).konflikt.eintraege[0]).toMatchObject({ id: NEU1.id, aktuell: { status: "abgelehnt" } });
  });
});
