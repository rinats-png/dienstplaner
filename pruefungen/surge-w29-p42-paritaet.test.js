/* ==========================================================================
   P42 (SURGE W29) — WP-48.9 Server-Perf Parität, Sicherheit & Absturzfestigkeit
   // zeit-ok: relativer Ablaufzeitpunkt (+2s) für Sperr-/Aktualitätsprüfung

   Prüft verlustfreie Byte-Gleichwertigkeit, kooperative Event-Loop-Freigabe,
   Fail-Closed-Sicherheit und Crash-Safety der P42-Optimierungen:
     1. [P1-2a] `jsonBytesFestSchritte` & `jsonBytes` (WeakMap `JSON_BYTES` +
        `monatsTeileMap`): exakte Byte-Parität zu `Buffer.byteLength(JSON.stringify(...))`
        kalt, warm, nach Teil-PUT (11/12 Scherben aus Cache, 1 neu), Mehrmandanten,
        Unicode/Surrogate sowie Sonderfälle (`undefined`, `toJSON`, nicht-fest).
     2. [P1-2b] `tiefEinfrierenSchritte`, `stabilSchritte` / `monatsTexte`,
        `zerlegenSchritte` (`monatsTeileMap`) und `teileGeprueft`-Fast-Path:
        kooperatives Yielding, exakte Versions-/Zerlegen-Parität und weiterhin
        strikte Abweisung manipulierter (auch eingefrorener!) Fremdmonatsschlüssel
        mit `TEILE_UNGUELTIG`.
     3. [P1-1] Vorserialisierung (`schritteVorbereiten` + `rohJson`) und
        Sammel-Verzeichnis-Sync (`kannSammelSync` / `verzeichnisSynchronisieren`):
        identische Dateiumschläge & ETags auf Platte (dateiStore vs. Wrapper ohne
        Sammel-Sync), gültige Journal-Prüfsumme, Wiederanlauf nach Abbruch
        mitten in `schritteAusfuehren`, unveränderte `Object.keys(store)`.
     4. [P2-2] `server.mjs` `regMetaCache`: wiederholtes `GET /` liefert
        identische Antwort ohne `content-encoding` (`w-crystal-b`), Änderung an
        `index.html` (Größe/mtime) invalidiert den Speicher-Cache sofort.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile, writeFile, utimes, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";

import {
  inHaeppchen,
  synchron,
  jsonBytesSchritte,
  tiefEinfrierenSchritte,
  monatsTeileMap,
  hatMonatsTeile,
  FREEZE_TAKT,
} from "../server/lib/nachgeben.mjs";
import { zerlegen, zerlegenSchritte, kernSchluessel, scherbenSchluessel } from "../server/lib/scherben.mjs";
import { teileVersionen, teileVersionenSchritte, stabil } from "../server/lib/teilweg.mjs";
import { festMerken } from "../server/lib/fest.mjs";

let wurzel;
let getStore, dateiname, kannSammelSync, verzeichnisSynchronisieren;
let B;

function probeBestand({ personen = 8, monate = 6, id = "m-probe" } = {}) {
  const abweichungen = {}, erfassung = {}, einstempeln = {};
  for (let mo = 0; mo < monate; mo++) {
    const jahr = 2026;
    const monat = String(mo + 1).padStart(2, "0");
    for (let p = 1; p <= personen; p++) {
      for (const tag of ["02", "11", "24"]) {
        const k = `p${p}|${jahr}-${monat}-${tag}`;
        abweichungen[k] = tag === "24" ? "N" : "F";
        erfassung[k] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: tag === "11" ? "Übergabe € 😀" : "" };
        einstempeln[k] = { start: "05:59", ende: "14:01", markierungen: tag === "24" ? ["spaet"] : [], ort: "Haus-Nord" };
      }
    }
  }
  return {
    version: 9,
    betreiber: { name: "Probe-Betreiber" },
    mandanten: [
      {
        id,
        name: "Pflegeheim Probe",
        einheiten: [{ id: "e1", name: "WB 1" }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "N", name: "Nacht", start: "21:00", ende: "06:00" }],
        personen: Array.from({ length: personen }, (_, i) => ({
          id: `p${i + 1}`, vorname: `Vor${i + 1}`, nachname: `Nach${i + 1}`, rolle: i === 0 ? "leitung" : "mitarbeiter",
          bereich: i === 0 ? "ALLE" : "e1", qualifikationen: ["q1"], zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
        })),
        abwesenheiten: [],
        anfragen: [],
        nachrichten: [],
        abweichungen,
        erfassung,
        einstempeln,
        istEingefroren: {},
      },
    ],
  };
}

function httpGet(port, pfad, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: pfad, method: "GET", headers }, (res) => {
      const teile = [];
      res.on("data", (c) => teile.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(teile) }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function mitServer(envExtra, statikDir, datenDir, fn) {
  const port = 37000 + Math.floor(Math.random() * 15000);
  const kind = spawn(process.execPath, ["server.mjs"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      CENTRIC_DATEN: datenDir,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_STATIK: statikDir,
      CENTRIC_AUFRAEUMEN: "aus",
      CENTRIC_PFEFFER: "pfeffer-p42-paritaet-test-0123456789",
      ...envExtra,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    let bereit = false;
    for (let i = 0; i < 60; i++) {
      try {
        const r = await httpGet(port, "/gesund");
        if (r.status === 200) { bereit = true; break; }
      } catch { /* startet noch */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!bereit) throw new Error("Test-Server nicht rechtzeitig bereit");
    return await fn(port);
  } finally {
    kind.kill("SIGTERM");
    await new Promise((r) => kind.once("exit", r));
  }
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p42-paritaet-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-p42-paritaet-test-0123456789";
  const ablage = await import("../server/lib/ablage.mjs");
  getStore = ablage.getStore;
  dateiname = ablage.dateiname;
  kannSammelSync = ablage.kannSammelSync;
  verzeichnisSynchronisieren = ablage.verzeichnisSynchronisieren;
  B = await import("../server/lib/bestand.mjs");
});

afterAll(async () => {
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("P42 [P1-2a]: jsonBytesFestSchritte & JSON_BYTES + monatsTeileMap Parität", () => {
  it("liefert auf bestandLesenGeteilt kalt, warm und nach Teil-PUT exakt dieselbe Bytezahl wie Buffer.byteLength(JSON.stringify)", async () => {
    const store = getStore({ name: "p42-bytes", consistency: "strong" });
    const raum = "r-bytes-1";
    const b = probeBestand({ personen: 6, monate: 6 });
    await B.bestandSchreiben(store, raum, b, { durch: "Test" });

    const g1 = await B.bestandLesenGeteilt(store, raum);
    expect(g1).toBeTruthy();
    expect(hatMonatsTeile(g1.bestand.mandanten[0].abweichungen)).toBe(true);
    expect(hatMonatsTeile(g1.bestand.mandanten[0].erfassung)).toBe(true);
    expect(hatMonatsTeile(g1.bestand.mandanten[0].einstempeln)).toBe(true);

    const soll1 = Buffer.byteLength(JSON.stringify(g1.bestand), "utf8");
    expect(await inHaeppchen(B.jsonBytesFestSchritte(g1.bestand))).toBe(soll1);
    expect(await inHaeppchen(B.jsonBytesFestSchritte(g1.bestand))).toBe(soll1); // warm
    expect(B.jsonBytes(g1.bestand)).toBe(soll1);

    // Ein Monat per teileSchreiben ändern -> 5/6 Scherben unverändert (Cache-Hit), 1 Scherbe neu
    const z = zerlegen(g1.bestand);
    const s3 = structuredClone(z.scherben.get("m-probe::2026-03"));
    s3.felder.abweichungen["p1|2026-03-15"] = "N";
    s3.felder.erfassung["p1|2026-03-15"] = { start: "21:00", ende: "06:00", bestaetigt: true, grund: "Nachtdienst äöüß €" };
    const r = await B.teileSchreiben(store, raum, { scherben: [s3] }, {
      erwarteterStand: g1.stand,
      erwarteteEpoche: g1.epoche,
      durch: "Test",
    });
    expect(r.ok).toBe(true);

    const g2 = await B.bestandLesenGeteilt(store, raum);
    const soll2 = Buffer.byteLength(JSON.stringify(g2.bestand), "utf8");
    expect(soll2).not.toBe(soll1);
    expect(await inHaeppchen(B.jsonBytesFestSchritte(g2.bestand))).toBe(soll2);
    expect(B.jsonBytes(g2.bestand)).toBe(soll2);
    expect(await inHaeppchen(jsonBytesSchritte(g2.bestand))).toBe(soll2);
  });

  it("behandelt Sonderfälle (nicht-fest, undefined/Function/Symbol, toJSON, leere Mandanten, Primitives) exakt wie jsonBytesSchritte", async () => {
    const festM = Object.freeze({ id: "m1", x: 1, u: undefined, f: () => 1 });
    festMerken(festM);
    const festToJson = Object.freeze({ id: "m2", toJSON: () => ({ ersatz: "ja" }) });
    festMerken(festToJson);
    const faelle = [
      null,
      42,
      "hallo €",
      [1, 2, 3],
      { mandanten: [] },
      { mandanten: [{ id: "m0", a: 1 }] },
      { mandanten: [festM], extra: undefined, fn: () => 2, sym: Symbol("s"), ok: "ja" },
      { mandanten: [festToJson], version: 9 },
      { toJSON: () => ({ root: 1 }), mandanten: [festM] },
    ];
    for (const wert of faelle) {
      const soll = Buffer.byteLength(JSON.stringify(wert), "utf8");
      expect(await inHaeppchen(B.jsonBytesFestSchritte(wert))).toBe(soll);
      expect(synchron(B.jsonBytesFestSchritte(wert))).toBe(soll);
    }
  });
});

describe("P42 [P1-2b]: tiefEinfrierenSchritte, stabilSchritte/monatsTexte, zerlegenSchritte & teileGeprueft", () => {
  it("tiefEinfrierenSchritte friert tief ein, überspringt bereits Gefrorenes und gibt alle FREEZE_TAKT Schritte ab", () => {
    const gefroren = Object.freeze({ bleiben: Object.freeze([1, 2]) });
    const obj = { fest: gefroren, leer: [], liste: Array.from({ length: FREEZE_TAKT * 3 }, (_, i) => ({ i, sub: { k: `v${i}`, markierungen: [] } })) };
    const itGen = tiefEinfrierenSchritte(obj);
    let yields = 0;
    while (!itGen.next().done) yields++;
    expect(yields).toBeGreaterThanOrEqual(3);
    expect(Object.isFrozen(obj)).toBe(true);
    expect(Object.isFrozen(obj.leer)).toBe(true);
    expect(Object.isFrozen(obj.liste)).toBe(true);
    expect(Object.isFrozen(obj.liste[0])).toBe(true);
    expect(Object.isFrozen(obj.liste[0].sub)).toBe(true);
    expect(Object.isFrozen(obj.liste[0].sub.markierungen)).toBe(true);
  });

  it("teileVersionenSchritte liefert mit monatsTeileMap & stabilSchritte exakt dieselben Versionen und gibt kooperativ ab", async () => {
    const store = getStore({ name: "p42-versionen", consistency: "strong" });
    const raum = "r-vers-1";
    await B.bestandSchreiben(store, raum, probeBestand({ personen: 12, monate: 4 }), { durch: "Test" });

    const g = await B.bestandLesenGeteilt(store, raum);
    const klon = structuredClone(g.bestand); // ohne istFest und ohne monatsTeileMap

    // Yield-Zählung auf kaltem stabilSchritte-Durchlauf prüfen
    const gen = teileVersionenSchritte(klon, "m-probe");
    let yields = 0;
    let r = gen.next();
    while (!r.done) { yields++; r = gen.next(); }
    expect(yields).toBeGreaterThan(20);

    const vRef = teileVersionen(klon, "m-probe");
    const vFest1 = await inHaeppchen(teileVersionenSchritte(g.bestand, "m-probe"), { budgetMs: 0 });
    const vFest2 = await inHaeppchen(teileVersionenSchritte(g.bestand, "m-probe"), { budgetMs: 0 });
    expect(vFest1).toEqual(vRef);
    expect(vFest2).toEqual(vRef);
    expect(Object.keys(vFest1)).toEqual(Object.keys(vRef));

    // Auch stabil() selbst liefert bei Sonderwerten dieselbe Ausgabe wie stabilSchritte (indirekt über Version)
    const sonder = structuredClone(klon);
    sonder.mandanten[0].erfassung["p1|2026-01-09"] = { a: [1, undefined, { z: 2, a: 1, u: undefined }], b: "€😀" };
    expect(await inHaeppchen(teileVersionenSchritte(sonder, "m-probe"), { budgetMs: 0 })).toEqual(teileVersionen(sonder, "m-probe"));
    expect(stabil(sonder.mandanten[0].erfassung["p1|2026-01-09"])).toBe('{"a":[1,null,{"a":1,"z":2}],"b":"€😀"}');
  });

  it("zerlegenSchritte mit monatsTeileMap ist tiefengleich zur Voll-Zerlegung und teileGeprueft bleibt fail-closed", async () => {
    const store = getStore({ name: "p42-zerlegen", consistency: "strong" });
    const raum = "r-zerl-1";
    await B.bestandSchreiben(store, raum, probeBestand({ personen: 5, monate: 4 }), { durch: "Test" });

    const gAuswahl = await B.unterRaumsperre(raum, () =>
      B.bestandLesenAuswahlStreng(store, raum, () => ["m-probe::2026-01", "m-probe::2026-02"]));
    expect(hatMonatsTeile(gAuswahl.bestand.mandanten[0].erfassung)).toBe(true);
    expect(monatsTeileMap(gAuswahl.bestand.mandanten[0].erfassung)?.size).toBe(2);

    const zSchnell = await inHaeppchen(zerlegenSchritte(gAuswahl.bestand));
    const zRef = zerlegen(structuredClone(gAuswahl.bestand));
    expect(zSchnell.kern).toEqual(zRef.kern);
    expect([...zSchnell.scherben.keys()]).toEqual([...zRef.scherben.keys()]);
    for (const [id, s] of zRef.scherben) {
      expect(zSchnell.scherben.get(id)).toEqual(s);
    }

    // Unveränderte eingefrorene Scherbe mit gelesen: akzeptiert
    const s1 = zSchnell.scherben.get("m-probe::2026-01");
    const s2Neu = {
      mandantId: "m-probe",
      monat: "2026-02",
      felder: { ...zSchnell.scherben.get("m-probe::2026-02").felder, abweichungen: { ...zSchnell.scherben.get("m-probe::2026-02").felder.abweichungen, "p1|2026-02-28": "N" } },
    };
    const ok = await B.teileSchreiben(store, raum, { scherben: [s1, s2Neu] }, {
      erwarteterStand: gAuswahl.stand,
      erwarteteEpoche: gAuswahl.epoche,
      gelesen: gAuswahl,
      durch: "Test",
    });
    expect(ok.ok).toBe(true);
    expect(ok.geschrieben).toBe(1);

    // Manipulierte, fremd-eingefrorene Scherbe (nicht === g.s.felder[f]) muss trotz gelesen mit TEILE_UNGUELTIG scheitern!
    const gNeu = await B.unterRaumsperre(raum, () =>
      B.bestandLesenAuswahlStreng(store, raum, () => ["m-probe::2026-01"]));
    const fremdGefroren = Object.freeze({ "p1|2099-05-01": "F" });
    await expect(B.teileSchreiben(store, raum, {
      scherben: [{ mandantId: "m-probe", monat: "2026-01", felder: { abweichungen: fremdGefroren, erfassung: {}, einstempeln: {}, istEingefroren: {} } }],
    }, {
      erwarteterStand: gNeu.stand,
      erwarteteEpoche: gNeu.epoche,
      gelesen: gNeu,
      durch: "Test",
    })).rejects.toMatchObject({ code: B.TEILE_UNGUELTIG });
  });
});

describe("P42 [P1-1]: Vorserialisierung, Sammel-Verzeichnis-Sync & Absturzfestigkeit", () => {
  it("schreibt byte-gleiche Umschläge/ETags wie ohne Sammel-Sync und erhält die Store-Schnittstelle", async () => {
    const storeA = getStore({ name: "p42-sync-a", consistency: "strong" });
    const storeBBasis = getStore({ name: "p42-sync-b", consistency: "strong" });
    const storeB = { ...storeBBasis }; // Wrapper: kannSammelSync === false

    expect(kannSammelSync(storeA)).toBe(true);
    expect(kannSammelSync(storeB)).toBe(false);
    expect(Object.keys(storeA).sort()).toEqual([
      "bytes", "delete", "get", "getMetadata", "getWithMetadata", "list", "set", "setJSON", "setJSONWennNeu",
    ]);

    const b = probeBestand({ personen: 4, monate: 3 });
    await B.bestandSchreiben(storeA, "r1", b, { durch: "Gleich" });
    await B.bestandSchreiben(storeB, "r1", b, { durch: "Gleich" });

    // Alle Scherben müssen byte-identische Umschläge und identische ETags tragen
    for (const mon of ["2026-01", "2026-02", "2026-03"]) {
      const k = scherbenSchluessel("r1", "m-probe", mon);
      const rawA = await readFile(path.join(wurzel, "p42-sync-a", dateiname(k)), "utf8");
      const rawB = await readFile(path.join(wurzel, "p42-sync-b", dateiname(k)), "utf8");
      expect(rawA).toBe(rawB);
    }
    const kernA = await storeA.getWithMetadata(kernSchluessel("r1"), { type: "json" });
    const kernB = await storeB.getWithMetadata(kernSchluessel("r1"), { type: "json" });
    expect(kernA.etag).toBe(kernB.etag);
    expect(kernA.data).toEqual(kernB.data);

    // Direktes verzeichnisSynchronisieren auf realem Store & Wrapper (no-op) wirft nicht
    await expect(verzeichnisSynchronisieren(storeA)).resolves.toBeUndefined();
    await expect(verzeichnisSynchronisieren(storeB)).resolves.toBeUndefined();
  });

  it("bleibt bei Abbruch nach Journal-Festschreibung vollständig wiederanlauffähig (Prüfsumme + Journal-Wiedergabe)", async () => {
    const real = getStore({ name: "p42-crash", consistency: "strong" });
    const raum = "r-crash-1";
    const b1 = probeBestand({ personen: 4, monate: 2 });
    await B.bestandSchreiben(real, raum, b1, { durch: "Init" });
    const g1 = await B.bestandLesenStreng(real, raum);

    // Abbruch direkt nach Journal-Schreiben (beim 2. setJSON = Kern) auf einem Proxy um real
    let schreibNr = 0;
    let journalGesehen = null;
    const absturzProxy = new Proxy(real, {
      get(target, prop, receiver) {
        if (prop === "setJSON") {
          return async (k, v, o) => {
            schreibNr++;
            if (schreibNr === 1 && String(k) === B.journalSchluessel(raum)) {
              const res = await target.setJSON(k, v, o);
              journalGesehen = await readFile(path.join(wurzel, "p42-crash", dateiname(k)), "utf8");
              return res;
            }
            if (schreibNr === 2) throw new Error("Simulierter Stromausfall nach Journal");
            return target.setJSON(k, v, o);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const b2 = structuredClone(g1.bestand);
    b2.mandanten[0].abweichungen["p1|2026-01-19"] = "N";
    await expect(B.bestandSchreiben(absturzProxy, raum, b2, {
      erwarteterStand: g1.stand,
      durch: "CrashTest",
    })).rejects.toThrow("Simulierter Stromausfall nach Journal");

    // Journal liegt gültig auf Platte (Prüfsumme aus schritteVorbereiten stimmt mit pruefsummeVon überein!)
    expect(journalGesehen).toBeTruthy();
    const pruef = await B.journalPruefen(real, raum);
    expect(pruef.zustand).toBe("gueltig");

    // Leser überlagert das Journal vollständig
    const ueberlagert = await B.bestandLesenStreng(real, raum);
    expect(ueberlagert.bestand.mandanten[0].abweichungen["p1|2026-01-19"]).toBe("N");

    // Nächster Schreiber führt das Journal auf dem echten Sammel-Sync-Store zu Ende und löscht es
    const b3 = structuredClone(ueberlagert.bestand);
    b3.mandanten[0].abweichungen["p2|2026-02-19"] = "F";
    const ok = await B.bestandSchreiben(real, raum, b3, {
      erwarteterStand: ueberlagert.stand,
      durch: "NachLauf",
    });
    expect(ok.ok).toBe(true);
    expect((await B.journalPruefen(real, raum)).zustand).toBe("keins");
    const danach = await B.bestandLesenStreng(real, raum);
    expect(danach.bestand.mandanten[0].abweichungen["p1|2026-01-19"]).toBe("N");
    expect(danach.bestand.mandanten[0].abweichungen["p2|2026-02-19"]).toBe("F");
  });
});

describe("P42 [P2-2]: server.mjs regMetaCache Parität & Invalidierung", () => {
  it("cacht regMeta-index.html im RAM und invalidiert sofort bei geänderter Datei", async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), "centric-p42-regmeta-"));
    const statik = path.join(tmp, "dist");
    const daten = path.join(tmp, "daten");
    await mkdir(statik);
    await mkdir(daten);
    const indexPfad = path.join(statik, "index.html");
    await writeFile(indexPfad, "<!doctype html><html><head><title>V1</title></head><body>eins</body></html>\n", "utf8");

    try {
      await mitServer(
        { CENTRIC_PUBLIC_REGISTRATION: "true", CENTRIC_DEMO_REGISTRIERUNG: "true" },
        statik,
        daten,
        async (port) => {
          const r1 = await httpGet(port, "/", { "accept-encoding": "br" });
          const r2 = await httpGet(port, "/", { "accept-encoding": "br" });
          expect(r1.status).toBe(200);
          expect(r1.headers["content-encoding"]).toBeUndefined();
          expect(String(r1.headers.etag)).toMatch(/-reg"$/);
          expect(r1.body.toString("utf8")).toContain('<meta name="centric-registrierung" content="1">');
          expect(r1.body.toString("utf8")).toContain("<title>V1</title>");
          expect(r2.body.equals(r1.body)).toBe(true);
          expect(r2.headers.etag).toBe(r1.headers.etag);

          // 304 mit passendem ETag
          const r304 = await httpGet(port, "/", { "if-none-match": String(r1.headers.etag) });
          expect(r304.status).toBe(304);

          // Datei auf Platte ändern -> Cache muss sofort invalidieren
          await writeFile(indexPfad, "<!doctype html><html><head><title>V2-Neu</title></head><body>zwei</body></html>\n", "utf8");
          const jetzt = new Date(Date.now() + 2000);
          await utimes(indexPfad, jetzt, jetzt);
          const r3 = await httpGet(port, "/");
          expect(r3.status).toBe(200);
          expect(r3.body.toString("utf8")).toContain("<title>V2-Neu</title>");
          expect(r3.body.toString("utf8")).toContain('<meta name="centric-registrierung" content="1">');
          expect(r3.headers.etag).not.toBe(r1.headers.etag);
        },
      );
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }, 30000);
});
