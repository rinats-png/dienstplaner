/* ==========================================================================
   Geteilter Stand zum Lesen (server/lib/bestand.mjs, bestandLesenGeteilt)

   - Inhalt, Stand, Zeit, Urheber und Epoche sind dieselben wie bei bestandLesenStreng.
   - Solange Kern und Monate auf der Platte unverändert sind, kommt dasselbe, tief eingefrorene Ergebnis zurück.
   - Jeder Schreibvorgang (voller Weg, Segmentschreiber, an der Anwendung vorbei) ist beim nächsten Lesen sichtbar.
   - Dieselbe Klammer wie das strenge Lesen ohne Sperre: Bewegt sich der Kern während des Lesens, wird neu gelesen; ein
     liegendes Journal, die Altform, eine verschwundene oder beschädigte Scherbe gehen den bisherigen Weg (gleiche
     Ergebnisse, gleiche Fehler).
   - Der Schreibweg (segmente) liest die Monate geteilt: derselbe Bestand, dieselben Abdrücke.
   Nur synthetische Daten.
   Aufruf: npx vitest run pruefungen/k1-bestand-geteilt.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, A, B, store, nr = 0;
const raumNeu = () => `k1g${++nr}`;
const person = (id) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle: "mitarbeiter", status: "aktiv" });
const bestand = (extra = {}) => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m1", name: "Eins", personen: [person("p1"), person("p2")],
  abweichungen: { "p1|2026-10-05": "F", "p1|2026-11-05": "S", "p2|2026-12-01": "N" },
  erfassung: { "p1|2026-10-05": { start: "06:00", ende: "14:00" } }, anfragen: [], ...extra }] });
const dateiVon = async (schluessel) => {
  const dir = path.join(wurzel, "centric");
  const n = (await readdir(dir)).find((x) => decodeURIComponent(x.replace(/\.json$/, "")) === schluessel);
  return n ? path.join(dir, n) : null;
};
const kernDaten = (g) => ({ bestand: g.bestand, stand: g.stand, zeit: g.zeit, durch: g.durch, epoche: g.epoche });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "k1-bestand-geteilt-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  A = await import("../server/lib/ablage.mjs");
  B = await import("../server/lib/bestand.mjs");
  store = A.getStore({ name: "centric", consistency: "strong" });
});
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });
beforeEach(() => { A.geteiltLeeren(); B.geteilterStandLeeren(); A.GETEILT.grenzeBytes = null; });

describe("bestandLesenGeteilt", () => {
  it("liefert dasselbe wie bestandLesenStreng", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    const streng = await B.bestandLesenStreng(store, raum);
    const g = await B.bestandLesenGeteilt(store, raum);
    expect(kernDaten(g)).toEqual(kernDaten(streng));
    expect(JSON.stringify(g.bestand)).toBe(JSON.stringify(streng.bestand));
    expect(Object.keys(g.bestand.mandanten[0].abweichungen)).toEqual(Object.keys(streng.bestand.mandanten[0].abweichungen));
  });

  it("unveränderte Platte: dasselbe Objekt, tief eingefroren", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    const eins = await B.bestandLesenGeteilt(store, raum);
    const zwei = await B.bestandLesenGeteilt(A.getStore({ name: "centric" }), raum);
    expect(zwei).toBe(eins);
    expect(Object.isFrozen(eins)).toBe(true);
    expect(Object.isFrozen(eins.bestand.mandanten[0].abweichungen)).toBe(true);
    expect(Object.isFrozen(eins.bestand.mandanten[0].personen[0])).toBe(true);
    expect(() => { eins.bestand.mandanten[0].abweichungen["p1|2026-10-06"] = "F"; }).toThrow(TypeError);
    expect(() => { eins.bestand.mandanten[0].personen[0].rolle = "leitung"; }).toThrow(TypeError);
  });

  it("jeder Schreibvorgang ist beim nächsten Lesen sichtbar (voller Weg, Segmentschreiber)", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    const eins = await B.bestandLesenGeteilt(store, raum);
    const neu = JSON.parse(JSON.stringify(eins.bestand));
    neu.mandanten[0].abweichungen["p2|2026-10-09"] = "S";
    const r = await B.bestandSchreiben(store, raum, neu, { durch: "Prüfung", erwarteterStand: eins.stand });
    expect(r.ok).toBe(true);
    const zwei = await B.bestandLesenGeteilt(store, raum);
    expect(zwei).not.toBe(eins);
    expect(zwei.stand).toBe(String(r.stand));
    expect(zwei.bestand.mandanten[0].abweichungen["p2|2026-10-09"]).toBe("S");
    expect(eins.bestand.mandanten[0].abweichungen["p2|2026-10-09"]).toBe(undefined);
    /* Segmentschreiber: nur eine Scherbe, Kern bleibt inhaltlich — der Stand wechselt trotzdem. */
    const t = await B.teileSchreiben(store, raum, { scherben: [{ mandantId: "m1", monat: "2026-11",
      felder: { abweichungen: { "p1|2026-11-05": "N" } } }] }, { erwarteterStand: zwei.stand, erwarteteEpoche: zwei.epoche, durch: "Prüfung" });
    expect(t.ok).toBe(true);
    const drei = await B.bestandLesenGeteilt(store, raum);
    expect(drei.stand).toBe(String(t.stand));
    expect(drei.bestand.mandanten[0].abweichungen["p1|2026-11-05"]).toBe("N");
    expect(kernDaten(drei)).toEqual(kernDaten(await B.bestandLesenStreng(store, raum)));
  });

  it("eine an der Anwendung vorbei geänderte Scherbe (gleiche Länge, gleicher Stand) wird gesehen", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    const eins = await B.bestandLesenGeteilt(store, raum);
    const d = await dateiVon(`scherbe:${raum}:m1:2026-12`);
    const text = await readFile(d, "utf8");
    expect(text).toContain('"p2|2026-12-01":"N"');
    await writeFile(d, text.replace('"p2|2026-12-01":"N"', '"p2|2026-12-01":"F"'));
    const zwei = await B.bestandLesenGeteilt(store, raum);
    expect(zwei.stand).toBe(eins.stand);
    expect(zwei.bestand.mandanten[0].abweichungen["p2|2026-12-01"]).toBe("F");
    expect(JSON.stringify(zwei.bestand)).toBe(JSON.stringify((await B.bestandLesenStreng(store, raum)).bestand));
  });

  it("bewegt sich der Kern während des Lesens, wird neu gelesen (nie alter Kern mit neuen Monaten)", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    const vorher = await B.bestandLesenStreng(store, raum);
    let einmal = true, listen = 0;
    const lauernd = { ...store, async list(o) {
      listen += 1;
      if (einmal) {
        einmal = false;
        const neu = JSON.parse(JSON.stringify(vorher.bestand));
        neu.mandanten[0].abweichungen["p1|2026-10-05"] = "N";
        neu.mandanten[0].personen[0].nachname = "Neu";
        expect((await B.bestandSchreiben(store, raum, neu, { durch: "Zweiter", erwarteterStand: vorher.stand })).ok).toBe(true);
      }
      return store.list(o);
    } };
    const g = await B.bestandLesenGeteilt(lauernd, raum);
    const nachher = await B.bestandLesenStreng(store, raum);
    expect(listen).toBeGreaterThanOrEqual(2);
    expect(kernDaten(g)).toEqual(kernDaten(nachher));
    expect(g.bestand.mandanten[0].personen[0].nachname).toBe("Neu");
    expect(g.bestand.mandanten[0].abweichungen["p1|2026-10-05"]).toBe("N");
  });

  it("liegendes Journal: Ergebnis wie das strenge Lesen (Journal überlagert), nichts wird gemerkt", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    const alt = await B.bestandLesenGeteilt(store, raum);
    /* Ein Schreibvorgang, der nach dem Journal abbricht: Die Ablage wirft beim ersten Setzen nach dem Journal. */
    const neu = JSON.parse(JSON.stringify(alt.bestand));
    neu.mandanten[0].abweichungen["p1|2026-11-05"] = "F";
    let journalLiegt = false;
    const brechend = { ...store, async setJSON(k, w, o) {
      if (journalLiegt) throw Object.assign(new Error("Platte voll (Prüfung)"), { code: "ENOSPC" });
      await store.setJSON(k, w, o);
      if (k === B.journalSchluessel(raum)) journalLiegt = true;
    } };
    await expect(B.bestandSchreiben(brechend, raum, neu, { durch: "Abbruch", erwarteterStand: alt.stand })).rejects.toThrow();
    expect((await B.journalPruefen(store, raum)).zustand).toBe("gueltig");
    const streng = await B.bestandLesenStreng(store, raum);
    const g = await B.bestandLesenGeteilt(store, raum);
    expect(kernDaten(g)).toEqual(kernDaten(streng));
    expect(g.bestand.mandanten[0].abweichungen["p1|2026-11-05"]).toBe("F");
    expect(g).not.toBe(alt);
    expect(await B.bestandLesenGeteilt(store, raum)).not.toBe(g);
  });

  it("kein Raum: null; Altform: wie das strenge Lesen", async () => {
    expect(await B.bestandLesenGeteilt(store, raumNeu())).toBe(null);
    const raum = raumNeu();
    await store.setJSON(B.altBestandSchluessel(raum), bestand(), { metadata: { zeit: "2026-01-01T00:00:00.000Z", durch: "Alt" } });
    const g = await B.bestandLesenGeteilt(store, raum);
    expect(g).toEqual(await B.bestandLesenStreng(store, raum));
    expect(g.unzerlegt).toBe(true);
  });

  it("beschädigte oder verschwundene Scherbe: derselbe Fehler wie das strenge Lesen", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    await B.bestandLesenGeteilt(store, raum);
    await writeFile(await dateiVon(`scherbe:${raum}:m1:2026-11`), "{ kaputt");
    await expect(B.bestandLesenStreng(store, raum)).rejects.toMatchObject({ code: B.BESTAND_UNLESBAR });
    await expect(B.bestandLesenGeteilt(store, raum)).rejects.toMatchObject({ code: B.BESTAND_UNLESBAR });
  });

  it("Ablage ohne geteiltes Lesen: der bisherige Weg", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    const ohne = { ...store, getWithMetadata: (k, o) => store.getWithMetadata(k, o && { type: o.type }) };
    const g = await B.bestandLesenGeteilt(ohne, raum);
    expect(kernDaten(g)).toEqual(kernDaten(await B.bestandLesenStreng(store, raum)));
    expect(Object.isFrozen(g.bestand)).toBe(false);
  });

  it("begrenzt: ein Stand über der Grenze wird gelesen, aber nicht gemerkt", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    A.GETEILT.grenzeBytes = 200;
    const eins = await B.bestandLesenGeteilt(store, raum);
    const zwei = await B.bestandLesenGeteilt(store, raum);
    expect(zwei).not.toBe(eins);
    expect(kernDaten(zwei)).toEqual(kernDaten(eins));
    expect(B.geteilterStandZahl()).toBe(0);
  });
});

describe("Schreibweg liest die Monate geteilt (segmente)", () => {
  it("derselbe Bestand und dieselben Abdrücke wie ohne geteiltes Lesen; unveränderte Scherben werden nicht geschrieben", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    const ohne = { ...store, getWithMetadata: (k, o) => store.getWithMetadata(k, o && { type: o.type }) };
    const a = await B.unterRaumsperre(raum, () => B.bestandLesenStreng(ohne, raum, { segmente: true, merken: false }));
    const b = await B.unterRaumsperre(raum, () => B.bestandLesenStreng(store, raum, { segmente: true, merken: false }));
    const c = await B.unterRaumsperre(raum, () => B.bestandLesenStreng(store, raum, { segmente: true, merken: false }));
    expect(JSON.stringify(b.bestand)).toBe(JSON.stringify(a.bestand));
    expect(kernDaten(c)).toEqual(kernDaten(a));
    expect(A.geteiltStand().treffer).toBeGreaterThanOrEqual(3);          // drei Monate beim zweiten geteilten Lesen
    /* Schreiben mit dem geteilt gelesenen Stand: nur der geänderte Monat wird geschrieben, Abdrücke wie auf dem bisherigen Weg. */
    const neu = { ...c.bestand, mandanten: [{ ...c.bestand.mandanten[0], abweichungen: { ...c.bestand.mandanten[0].abweichungen, "p2|2026-10-20": "F" } }] };
    const r = await B.bestandSchreiben(store, raum, neu, { durch: "Prüfung", erwarteterStand: c.stand, gelesen: c });
    expect(r.ok).toBe(true);
    const raum2 = raumNeu();
    await B.bestandSchreiben(ohne, raum2, bestand(), { durch: "Prüfung" });
    const a2 = await B.unterRaumsperre(raum2, () => B.bestandLesenStreng(ohne, raum2, { segmente: true, merken: false }));
    const neu2 = { ...a2.bestand, mandanten: [{ ...a2.bestand.mandanten[0], abweichungen: { ...a2.bestand.mandanten[0].abweichungen, "p2|2026-10-20": "F" } }] };
    const r2 = await B.bestandSchreiben(ohne, raum2, neu2, { durch: "Prüfung", erwarteterStand: a2.stand, gelesen: a2 });
    expect(r.geschrieben).toEqual(r2.geschrieben);
    const g1 = await B.bestandLesenStreng(store, raum), g2 = await B.bestandLesenStreng(store, raum2);
    expect(JSON.stringify(g1.bestand)).toBe(JSON.stringify(g2.bestand));
    const vermerk = async (rm) => JSON.stringify(Object.entries((await store.get(`stand:${rm}:${g1.stand}`, { type: "json" }))?.abdruecke || {})
      .map(([k, v]) => [k.replace(rm, "R"), v]).sort());
    expect(await vermerk(raum)).toBe(await vermerk(raum2));
  });
});

describe("geteilter Stand über einen neuen Kern hinweg", () => {
  it("unberührte Monatsfelder bleiben dieselben Objekte, berührte nicht; der Inhalt ist immer der des strengen Lesens", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    const eins = await B.bestandLesenGeteilt(store, raum);
    /* Nur der Kern ändert sich (ein Antrag). */
    const neu = JSON.parse(JSON.stringify(eins.bestand));
    neu.mandanten[0].anfragen = [{ id: "r1", personId: "p1", typ: "abwesenheit", status: "offen" }];
    expect((await B.bestandSchreiben(store, raum, neu, { durch: "Prüfung", erwarteterStand: eins.stand })).ok).toBe(true);
    const zwei = await B.bestandLesenGeteilt(store, raum);
    expect(zwei).not.toBe(eins);
    expect(zwei.bestand.mandanten[0]).not.toBe(eins.bestand.mandanten[0]);
    expect(zwei.bestand.mandanten[0].anfragen.length).toBe(1);
    expect(zwei.bestand.mandanten[0].abweichungen).toBe(eins.bestand.mandanten[0].abweichungen);
    expect(zwei.bestand.mandanten[0].erfassung).toBe(eins.bestand.mandanten[0].erfassung);
    expect(JSON.stringify(zwei.bestand)).toBe(JSON.stringify((await B.bestandLesenStreng(store, raum)).bestand));
    /* Ein Monat ändert sich: Das berührte Feld ist ein neues Objekt mit dem neuen Inhalt. */
    const neu2 = JSON.parse(JSON.stringify(zwei.bestand));
    neu2.mandanten[0].abweichungen["p2|2026-11-11"] = "F";
    expect((await B.bestandSchreiben(store, raum, neu2, { durch: "Prüfung", erwarteterStand: zwei.stand })).ok).toBe(true);
    const drei = await B.bestandLesenGeteilt(store, raum);
    expect(drei.bestand.mandanten[0].abweichungen).not.toBe(zwei.bestand.mandanten[0].abweichungen);
    expect(drei.bestand.mandanten[0].abweichungen["p2|2026-11-11"]).toBe("F");
    expect(zwei.bestand.mandanten[0].abweichungen["p2|2026-11-11"]).toBe(undefined);
    expect(JSON.stringify(drei.bestand)).toBe(JSON.stringify((await B.bestandLesenStreng(store, raum)).bestand));
    /* Ein Monat entfällt ganz (Scherbe gelöscht): nichts Altes bleibt stehen. */
    const neu3 = JSON.parse(JSON.stringify(drei.bestand));
    delete neu3.mandanten[0].abweichungen["p2|2026-12-01"];
    expect((await B.bestandSchreiben(store, raum, neu3, { durch: "Prüfung", erwarteterStand: drei.stand })).ok).toBe(true);
    const vier = await B.bestandLesenGeteilt(store, raum);
    expect("p2|2026-12-01" in vier.bestand.mandanten[0].abweichungen).toBe(false);
    expect(JSON.stringify(vier.bestand)).toBe(JSON.stringify((await B.bestandLesenStreng(store, raum)).bestand));
  });

  it("zwei Betriebe im Raum: Monatsfelder werden nie über Betriebe hinweg übernommen", async () => {
    const raum = raumNeu();
    const b = bestand();
    b.mandanten.push({ id: "m2", name: "Zwei", personen: [person("q1")], abweichungen: { "q1|2026-10-05": "N" }, erfassung: {}, anfragen: [] });
    await B.bestandSchreiben(store, raum, b, { durch: "Prüfung" });
    const eins = await B.bestandLesenGeteilt(store, raum);
    const neu = JSON.parse(JSON.stringify(eins.bestand));
    neu.mandanten[1].abweichungen["q1|2026-10-05"] = "F";
    neu.mandanten.reverse();                              // andere Reihenfolge der Betriebe im Kern
    expect((await B.bestandSchreiben(store, raum, neu, { durch: "Prüfung", erwarteterStand: eins.stand })).ok).toBe(true);
    const zwei = await B.bestandLesenGeteilt(store, raum);
    const streng = await B.bestandLesenStreng(store, raum);
    expect(JSON.stringify(zwei.bestand)).toBe(JSON.stringify(streng.bestand));
    const m1 = zwei.bestand.mandanten.find((m) => m.id === "m1"), m2 = zwei.bestand.mandanten.find((m) => m.id === "m2");
    expect(m1.abweichungen).toBe(eins.bestand.mandanten[0].abweichungen);
    expect(m2.abweichungen["q1|2026-10-05"]).toBe("F");
    expect(Object.keys(m2.abweichungen)).toEqual(["q1|2026-10-05"]);
  });

  it("Monatseinträge im Kern selbst (Altform eines Felds): nichts wird übernommen, der Inhalt stimmt", async () => {
    const raum = raumNeu();
    await B.bestandSchreiben(store, raum, bestand(), { durch: "Prüfung" });
    const eins = await B.bestandLesenGeteilt(store, raum);
    /* An der Anwendung vorbei: ein Eintrag ohne Monat steht im Kern (er gehört zu keiner Scherbe). */
    const neu = JSON.parse(JSON.stringify(eins.bestand));
    neu.mandanten[0].abweichungen["ohne-tag"] = "F";
    expect((await B.bestandSchreiben(store, raum, neu, { durch: "Prüfung", erwarteterStand: eins.stand })).ok).toBe(true);
    const zwei = await B.bestandLesenGeteilt(store, raum);
    const streng = await B.bestandLesenStreng(store, raum);
    expect(JSON.stringify(zwei.bestand)).toBe(JSON.stringify(streng.bestand));
    expect(zwei.bestand.mandanten[0].abweichungen["ohne-tag"]).toBe("F");
  });
});

describe("Größe des Bestands als JSON (jsonBytes)", () => {
  it("dieselbe Zahl wie Buffer.byteLength(JSON.stringify(…)) — für den geteilten Stand aus gemerkten Teilen, sonst gerechnet", async () => {
    const raum = raumNeu();
    const b = bestand({ notiz: "Größe ä ö ü ß € 😀 \u2028 \" \\ /", leer: {}, liste: [], zahl: 1.5e-7, nichts: null, wahr: true, "schlüssel ä": { "tief€": [1, "ä", null, { x: [] }] } });
    b.mandanten.push({ id: "m2", name: "Zwei", personen: [], abweichungen: {}, anfragen: [] });
    b.oben = { "ä": "ü" };
    await B.bestandSchreiben(store, raum, b, { durch: "Prüfung" });
    const soll = async () => Buffer.byteLength(JSON.stringify((await B.bestandLesenStreng(store, raum)).bestand), "utf8");
    const eins = await B.bestandLesenGeteilt(store, raum);
    expect(B.jsonBytes(eins.bestand)).toBe(await soll());
    expect(B.jsonBytes(eins.bestand)).toBe(await soll());                       // aus dem Gemerkten
    const neu = JSON.parse(JSON.stringify(eins.bestand));
    neu.mandanten[0].anfragen = [{ id: "r1", text: "ä".repeat(50) }];
    neu.mandanten[0].abweichungen["p1|2026-10-07"] = "N";
    expect((await B.bestandSchreiben(store, raum, neu, { durch: "Prüfung", erwarteterStand: eins.stand })).ok).toBe(true);
    const zwei = await B.bestandLesenGeteilt(store, raum);
    expect(B.jsonBytes(zwei.bestand)).toBe(await soll());
    /* Nicht fest (veränderbar, mit undefined und Datum): gerechnet wie bisher. */
    for (const x of [{ a: undefined, b: [undefined, () => 1], c: new Date(0), mandanten: [{ id: "x", f: undefined }] }, { mandanten: "kein Feld" }, [], "text", 5, null])
      expect(B.jsonBytes(x)).toBe(Buffer.byteLength(JSON.stringify(x), "utf8"));
    expect(() => B.jsonBytes(undefined)).toThrow();
  });
});
