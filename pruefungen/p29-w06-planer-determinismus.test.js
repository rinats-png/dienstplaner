/* ==========================================================================
   P29-W06 (IDs 18.01, 19.02, 20.01) — Determinismus, Fail-Closed-Grenzen,
   Abbruch-/Timeout-Sicherheit und Referenzdaten-Konsistenz

   Prüft:
   - Determinismus & idempotente Re-Läufe von P0-A (planerEinstieg, planeVorschlag,
     planerAutoLauf), PlanerVerbessern (planVerbessern, verbesserungAbgleich,
     verbesserungNachrechnen) und qa-referenz-75 (inkl. Personenreihenfolge-Invarianz)
   - Strikte maxFolge/maxNachtFolge-Prüfung (undefined, null, "", "6", NaN,
     Infinity, -Infinity, negativ, 0, Bruchzahl, >366, Boolean, Objekt, Array)
     ohne Regelaufweichung in regelwerk, planungsreife, planungsreife-konfig,
     planer und planer-verbessern (keine Number-Koersion, kein Infinity-Formfehler)
   - Abbruch- und Timeout-Sicherheit im Rechenpool (kein Teilergebnis,
     Besitzschutz, Pool-Erholung nach Abbruch/Timeout, schliessen) sowie
     planerAutoErholen nach Neustart
   - bereich/zugehoerigkeit- und Regelkonsistenz in allen Referenzdatensätzen
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  FOLGE_EINSTELLUNG_MAX,
  maxFolgeLage,
  maxNachtFolgeLage,
  ruhezeitReifeLage,
} from "../server/lib/regelwerk.mjs";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";
import {
  planerEinstieg,
  planeVorschlag,
} from "../server/lib/engine/planer.mjs";
import {
  planVerbessern,
  verbesserungAbgleich,
  verbesserungNachrechnen,
} from "../server/lib/engine/planer-verbessern.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import {
  AUTO_STATE_KEY,
  autoAufgabeId,
  planerAutoVormerken,
  planerAutoErholen,
  planerAutoLauf,
  planerAutoStatusAbrufen,
} from "../server/lib/planer-auto.mjs";
import {
  rechenpoolErzeugen,
  RECHENPOOL_CODES,
} from "../server/lib/planer-rechenpool.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import {
  pruefePlanungsKonfig,
  regelFeldBestandHinweis,
} from "../src/lib/planungsreife-konfig.js";
import { baueQaBestand } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { testbetriebBestand } from "../werkzeug/testbetriebe-bestand.mjs";
import { SAETZE, erzeugeSatz } from "../werkzeug/pilot-seeds.mjs";
import {
  baueReferenzfirma,
  baueGrossbestandSzenario,
} from "../werkzeug/crystal15-v3-abnahme/referenzfirma-fixture.mjs";

const HEUTE = "2026-12-20";
const YM = "2027-01";
const UNGUELTIGE_FOLGE = [
  undefined,
  null,
  "",
  "   ",
  "6",
  " 6 ",
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  -1,
  -366,
  0,
  1.5,
  367,
  1e9,
  true,
  false,
  {},
  [],
];

const tempOrdner = [];
afterEach(() => {
  while (tempOrdner.length) {
    rmSync(tempOrdner.pop(), { recursive: true, force: true });
  }
});

function speicherAblage() {
  const map = new Map();
  const meta = new Map();
  return {
    async get(k, opt) {
      if (!map.has(k)) return null;
      const raw = map.get(k);
      return opt && opt.type === "json" ? JSON.parse(raw) : raw;
    },
    async getMetadata(k) {
      if (!map.has(k)) return null;
      return { etag: meta.get(k)?.etag || '"v1"', metadata: meta.get(k)?.metadata || {} };
    },
    async getWithMetadata(k, opt) {
      if (!map.has(k)) return null;
      const raw = map.get(k);
      return {
        data: opt && opt.type === "json" ? JSON.parse(raw) : raw,
        etag: meta.get(k)?.etag || '"v1"',
        metadata: meta.get(k)?.metadata || {},
      };
    },
    async set(k, v, opt) {
      map.set(k, typeof v === "string" ? v : JSON.stringify(v));
      const n = (meta.get(k)?.n || 0) + 1;
      meta.set(k, { n, etag: `"v${n}"`, metadata: opt?.metadata || {} });
    },
    async setJSON(k, v, opt) {
      map.set(k, JSON.stringify(v));
      const n = (meta.get(k)?.n || 0) + 1;
      meta.set(k, { n, etag: `"v${n}"`, metadata: opt?.metadata || {} });
    },
    async delete(k) {
      map.delete(k);
      meta.delete(k);
    },
    async list({ prefix = "" } = {}) {
      return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

function autoBetrieb(einstExtra = {}, personenAnzahl = 4) {
  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
  return {
    id: "det-b1",
    name: "Determinismus-Testbetrieb",
    bundesland: "NW",
    personen: Array.from({ length: personenAnzahl }, (_, i) => ({
      id: `p${i + 1}`,
      vorname: `Vor${i + 1}`,
      nachname: `Nach${i + 1}`,
      rolle: i === 0 ? "leitung" : "mitarbeiter",
      bereich: "e1",
      zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      eintritt: "2025-01-01",
      austritt: null,
      wochenstunden: 40,
      geburtstag: "1990-01-01",
      qualifikationen: [],
      einschraenkungen: {},
      imSchichtdienst: true,
    })),
    einheiten: [{ id: "e1", name: "Einheit 1" }],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
    ],
    qualifikationen: [],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    einstellungen: {
      planFreigabe: true,
      planFreigabePflicht: true,
      ruhezeit: 12,
      maxFolge: 5,
      maxNachtFolge: 3,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "automatisch", ...stempel },
      },
      ...einstExtra,
    },
  };
}

function konfliktBetrieb(einstExtra = {}) {
  const m = autoBetrieb(einstExtra, 5);
  m.abweichungen = {
    "p1|2027-01-09": "S",
    "p1|2027-01-10": "F",
  };
  return m;
}

describe("P29-W06 (18.01) — Determinismus & idempotente Re-Läufe (P0-A, PlanerVerbessern, qa-referenz-75)", () => {
  it("qa-referenz-75 liefert bei identischer Eingabe und umgekehrter Personenreihenfolge identischen Plan und Score", { timeout: 30000 }, () => {
    const qa = baueQaBestand({ stichtag: HEUTE });
    const ref = qa.mandanten.find((m) => m.id === "qa-referenz-75");
    const refNeg = qa.mandanten.find((m) => m.id === "qa-referenz-75-negativ");
    expect(ref).toBeTruthy();
    expect(refNeg).toBeTruthy();

    const r1 = mitTagesdatum(HEUTE, () => planeVorschlag(structuredClone(ref), YM, { freigabe: true, sollOrientiert: true }));
    const r2 = mitTagesdatum(HEUTE, () => planeVorschlag(structuredClone(ref), YM, { freigabe: true, sollOrientiert: true }));
    expect(r1.status).toBe("ok");
    expect(r1.gesetzt.length).toBeGreaterThan(0);
    expect(r1.rang.gesetz).toBe(0);
    expect(r1.rang.muss).toBe(0);
    expect(r1).toEqual(r2);

    const rev = structuredClone(ref);
    rev.personen.reverse();
    const r3 = mitTagesdatum(HEUTE, () => planeVorschlag(rev, YM, { freigabe: true, sollOrientiert: true }));
    expect(r3.status).toBe("ok");
    expect(r3.gesetzt).toEqual(r1.gesetzt);
    expect(r3.offen).toEqual(r1.offen);
    expect(r3.rang).toEqual(r1.rang);

    const rNeg = mitTagesdatum(HEUTE, () => planeVorschlag(structuredClone(refNeg), YM, { freigabe: true, sollOrientiert: true }));
    expect(rNeg.gesetzt).toEqual([]);
  });

  it("planVerbessern ist bei identischer Eingabe deterministisch und besteht verbesserungAbgleich", () => {
    const m = konfliktBetrieb();
    const v1 = planVerbessern(structuredClone(m), YM, { heute: HEUTE });
    const v2 = planVerbessern(structuredClone(m), YM, { heute: HEUTE });
    expect(v1.ok).toBe(true);
    expect(v1.aenderungen.length).toBe(1);
    expect(v1).toEqual(v2);
    expect(verbesserungAbgleich(m, YM, v1, { heute: HEUTE })).toEqual({ ok: true });

    const { wirkung: _w, ...ohneWirkung } = v1.aenderungen[0];
    expect(_w).toBeTruthy();
    const nach = verbesserungNachrechnen(m, YM, [ohneWirkung], { heute: HEUTE });
    expect(nach.ok).toBe(true);
    expect(nach.wirkung).toEqual(v1.aenderungen[0].wirkung);

    const rev = structuredClone(m);
    rev.personen.reverse();
    const vRev = planVerbessern(rev, YM, { heute: HEUTE });
    expect(vRev).toEqual(v1);
  });

  it("planerAutoLauf (direkt: true) ist deterministisch bei festem `jetzt` und überspringt unveränderte Re-Läufe idempotent", async () => {
    const store = speicherAblage();
    const m = autoBetrieb();
    await bestandSchreiben(store, "p29-w06-raum", { version: 1, mandanten: [m] });
    const t0 = Date.parse("2026-12-20T10:00:00.000Z");
    const jetzt = new Date(t0);
    const sitzung = { bestand: "p29-w06-raum", betrieb: "det-b1", mandantId: "det-b1", rolle: "leitung", person: "p1" };

    await planerAutoVormerken(store, { raum: "p29-w06-raum", mandantId: "det-b1", monate: [YM], ausloeser: "manuell", jetztMs: t0, debounceMs: 0 });
    const lauf1 = await planerAutoLauf(store, { jetzt, direkt: true });
    expect(lauf1.ergebnisse[0].status).toBe("entwurf_bereit");
    const st1 = await planerAutoStatusAbrufen({ store, sitzung, ym: YM, jetzt });
    expect(st1.status).toBe(200);
    expect(st1.daten.entwurf.erzeugtAm).toBe(jetzt.toISOString());
    expect(st1.daten.aufgabe.aufgabeId).toBe(autoAufgabeId("p29-w06-raum", "det-b1", YM, st1.daten.entwurf.basis));

    await planerAutoVormerken(store, { raum: "p29-w06-raum", mandantId: "det-b1", monate: [YM], ausloeser: "aenderung", jetztMs: t0, debounceMs: 0 });
    const skip = await planerAutoLauf(store, { jetzt, direkt: true });
    expect(skip.ergebnisse[0].status).toBe("uebersprungen");
    expect(skip.ergebnisse[0].grund).toBe("basis-unveraendert");

    await planerAutoVormerken(store, { raum: "p29-w06-raum", mandantId: "det-b1", monate: [YM], ausloeser: "manuell", jetztMs: t0, debounceMs: 0 });
    const lauf2 = await planerAutoLauf(store, { jetzt, direkt: true });
    expect(lauf2.ergebnisse[0].status).toBe("entwurf_bereit");
    const st2 = await planerAutoStatusAbrufen({ store, sitzung, ym: YM, jetzt });
    expect(st2.daten.entwurf).toEqual(st1.daten.entwurf);
  });
});

describe("P29-W06 (18.01) — Strikte maxFolge/maxNachtFolge-Prüfung ohne Regelaufweichung", () => {
  it("regelwerk, planungsreife und planungsreife-konfig lehnen alle ungültigen Werte inkl. >366 fail-closed ab", () => {
    expect(maxFolgeLage(1).gueltig).toBe(true);
    expect(maxFolgeLage(FOLGE_EINSTELLUNG_MAX).gueltig).toBe(true);
    expect(maxNachtFolgeLage(1).gueltig).toBe(true);
    expect(maxNachtFolgeLage(FOLGE_EINSTELLUNG_MAX).gueltig).toBe(true);

    for (const bad of UNGUELTIGE_FOLGE) {
      const label = `wert=${String(bad)}`;
      expect(maxFolgeLage(bad).gueltig, label).toBe(false);
      expect(maxNachtFolgeLage(bad).gueltig, label).toBe(false);

      const mF = autoBetrieb({ maxFolge: bad });
      expect(planungsreife(mF, { von: `${YM}-01`, bis: `${YM}-31`, heute: HEUTE }).bereit, `reife maxFolge ${label}`).toBe(false);
      expect(pruefePlanungsKonfig(mF).some((b) => b.feld === "maxFolge"), `konfig maxFolge ${label}`).toBe(true);
      expect(regelFeldBestandHinweis("maxFolge", bad), `hinweis maxFolge ${label}`).toBeTruthy();

      const mN = autoBetrieb({ maxNachtFolge: bad });
      expect(planungsreife(mN, { von: `${YM}-01`, bis: `${YM}-31`, heute: HEUTE }).bereit, `reife maxNachtFolge ${label}`).toBe(false);
      expect(pruefePlanungsKonfig(mN).some((b) => b.feld === "maxNachtFolge"), `konfig maxNachtFolge ${label}`).toBe(true);
      expect(regelFeldBestandHinweis("maxNachtFolge", bad), `hinweis maxNachtFolge ${label}`).toBeTruthy();
    }
  });

  it("planerEinstieg blockt bei ungültigem maxFolge/maxNachtFolge auch mit teilplan: true; planeVorschlag setzt 0 Dienste", () => {
    for (const bad of [undefined, null, Number.NaN, -1, 0, "6", 1.5, 367, Number.POSITIVE_INFINITY]) {
      const mF = autoBetrieb({ maxFolge: bad });
      const eF = mitTagesdatum(HEUTE, () => planerEinstieg(mF, YM, { freigabe: true, sollOrientiert: true, teilplan: true, heute: HEUTE }));
      expect(eF.status, `planerEinstieg maxFolge=${String(bad)}`).toBe("nicht_planungsreif");
      expect(eF.gesetzt).toEqual([]);

      const pvF = mitTagesdatum(HEUTE, () => planeVorschlag(mF, YM, { freigabe: true, sollOrientiert: true }));
      expect(pvF.gesetzt, `planeVorschlag maxFolge=${String(bad)}`).toEqual([]);

      const mN = autoBetrieb({ maxNachtFolge: bad });
      const eN = mitTagesdatum(HEUTE, () => planerEinstieg(mN, YM, { freigabe: true, sollOrientiert: true, teilplan: true, heute: HEUTE }));
      expect(eN.status, `planerEinstieg maxNachtFolge=${String(bad)}`).toBe("nicht_planungsreif");
      expect(eN.gesetzt).toEqual([]);
    }
  });

  it("planVerbessern nimmt bei ungültigem maxFolge (inkl. '6', true, 1.5, 367, Infinity) 0 Änderungen vor und liefert keinen form-Fehler", () => {
    for (const bad of UNGUELTIGE_FOLGE) {
      const m = konfliktBetrieb({ maxFolge: bad });
      const r = planVerbessern(m, YM, { heute: HEUTE });
      expect(r.ok, `maxFolge=${String(bad)}: ${JSON.stringify(r)}`).toBe(true);
      expect(r.aenderungen, `maxFolge=${String(bad)}`).toEqual([]);
      expect(Number.isFinite(r.aufwand.verbraucht), `verbraucht maxFolge=${String(bad)}`).toBe(true);
      expect(verbesserungAbgleich(m, YM, r, { heute: HEUTE }), `abgleich maxFolge=${String(bad)}`).toEqual({ ok: true });
    }
  });
});

describe("P29-W06 (19.02) — Abbruch-, Timeout- und Neustart-Sicherheit", () => {
  function testWorkerDatei() {
    const dir = mkdtempSync(path.join(tmpdir(), "p29-w06-worker-"));
    tempOrdner.push(dir);
    const datei = path.join(dir, "worker.mjs");
    writeFileSync(
      datei,
      [
        'import { parentPort } from "node:worker_threads";',
        'parentPort.on("message", (n) => {',
        '  if (!n || n.typ !== "rechnen") return;',
        '  const ms = Number(n.optionen?.warteMs ?? 0);',
        '  if (ms > 0) {',
        '    setTimeout(() => parentPort.postMessage({ typ: "fertig", id: n.id, ergebnis: { ok: true, teil: false } }), ms);',
        '    return;',
        '  }',
        '  parentPort.postMessage({ typ: "fertig", id: n.id, ergebnis: { ok: true, teil: false } });',
        '});',
      ].join("\n"),
    );
    return pathToFileURL(datei);
  }

  it("liefert bei Timeout und Abbruch kein Teilergebnis, schützt Besitz und hält den Pool nutzbar", async () => {
    const pool = rechenpoolErzeugen({
      workerDatei: testWorkerDatei(),
      arten: { probe: ["warteMs"] },
      grenzen: { worker: 1, laufzeitMs: 80, terminateMs: 1000, wiederverwendenMs: 0 },
    });
    const m = autoBetrieb();
    const besitzA = { raum: "r1", mandantId: "det-b1", wer: "p:p1" };
    const besitzB = { raum: "r1", mandantId: "det-b1", wer: "p:p2" };
    try {
      const z1 = pool.einreihen({ art: "probe", besitz: besitzA, bestand: m, ym: YM, heute: HEUTE, optionen: { warteMs: 500 } });
      expect(z1.ok).toBe(true);
      const r1 = await pool.warten(z1.auftragId, besitzA);
      expect(r1.zustand).toBe("fehler");
      expect(r1.code).toBe(RECHENPOOL_CODES.zeit);
      expect(r1.ergebnis).toBeNull();

      const z2 = pool.einreihen({ art: "probe", besitz: besitzA, bestand: m, ym: YM, heute: HEUTE, optionen: { warteMs: 500 } });
      expect(z2.ok).toBe(true);
      expect(pool.abbrechen(z2.auftragId, besitzB)).toEqual({ ok: false, code: RECHENPOOL_CODES.unbekannt });
      expect(pool.abbrechen(z2.auftragId, besitzA)).toEqual({ ok: true, zustand: "abgebrochen" });
      const r2 = await pool.warten(z2.auftragId, besitzA);
      expect(r2.zustand).toBe("abgebrochen");
      expect(r2.code).toBe(RECHENPOOL_CODES.abgebrochen);
      expect(r2.ergebnis).toBeNull();

      const z3 = pool.einreihen({ art: "probe", besitz: besitzA, bestand: m, ym: YM, heute: HEUTE, optionen: { warteMs: 0 } });
      expect(z3.ok).toBe(true);
      const r3 = await pool.warten(z3.auftragId, besitzA);
      expect(r3.zustand).toBe("fertig");
      expect(r3.ergebnis).toEqual({ ok: true, teil: false });

      const z4 = pool.einreihen({ art: "probe", besitz: besitzA, bestand: m, ym: YM, heute: HEUTE, optionen: { warteMs: 500 } });
      expect(z4.ok).toBe(true);
      await pool.schliessen();
      const r4 = await pool.warten(z4.auftragId, besitzA);
      expect(r4.zustand).toBe("fehler");
      expect(r4.code).toBe(RECHENPOOL_CODES.geschlossen);
      expect(r4.ergebnis).toBeNull();
    } finally {
      await pool.schliessen();
    }
  });

  it("planerAutoErholen setzt hängende laeuft/eingereiht-Aufgaben deterministisch auf wartet_debounce zurück", async () => {
    const store = speicherAblage();
    await store.setJSON(AUTO_STATE_KEY, {
      version: 1,
      aufgaben: {
        "r|b|2027-01": { raum: "r", mandantId: "b", ym: "2027-01", zustand: "laeuft", faelligAb: 999 },
        "r|b|2027-02": { raum: "r", mandantId: "b", ym: "2027-02", zustand: "eingereiht", faelligAb: 999 },
        "r|b|2027-03": { raum: "r", mandantId: "b", ym: "2027-03", zustand: "entwurf_bereit", faelligAb: 1 },
      },
    });
    const erg = await planerAutoErholen(store, 5000);
    expect(erg.erholt).toBe(2);
    const nach = await store.get(AUTO_STATE_KEY, { type: "json" });
    expect(nach.aufgaben["r|b|2027-01"].zustand).toBe("wartet_debounce");
    expect(nach.aufgaben["r|b|2027-01"].faelligAb).toBe(5000);
    expect(nach.aufgaben["r|b|2027-02"].zustand).toBe("wartet_debounce");
    expect(nach.aufgaben["r|b|2027-03"].zustand).toBe("entwurf_bereit");
  });
});

describe("P29-W06 (20.01) — bereich/zugehoerigkeit- und Regelkonsistenz in Referenzdaten", () => {
  function pruefeReferenzMandant(m, { erwarteRegeln = true } = {}) {
    const einheitIds = new Set((m.einheiten || []).map((e) => e.id));
    if ((m.personen || []).length > 0) {
      expect(einheitIds.size, `${m.id}: einheiten`).toBeGreaterThan(0);
    }

    for (const p of m.personen || []) {
      const zug = p.zugehoerigkeit;
      expect(Array.isArray(zug) && zug.length > 0, `${m.id}/${p.id}: zugehoerigkeit fehlt`).toBe(true);
      for (let i = 0; i < zug.length; i++) {
        expect(einheitIds.has(zug[i].einheitId), `${m.id}/${p.id}: zugehoerigkeit einheitId=${zug[i].einheitId}`).toBe(true);
        if (i > 0) expect(zug[i].ab >= zug[i - 1].ab, `${m.id}/${p.id}: zugehoerigkeit unsortiert`).toBe(true);
      }
      if (p.bereich !== "ALLE") {
        expect(einheitIds.has(p.bereich), `${m.id}/${p.id}: bereich=${p.bereich}`).toBe(true);
        const erlaubt = new Set([zug[0].einheitId, zug[zug.length - 1].einheitId]);
        expect(erlaubt.has(p.bereich), `${m.id}/${p.id}: bereich=${p.bereich} != zugehoerigkeit`).toBe(true);
      }
    }

    if (erwarteRegeln) {
      expect(maxFolgeLage(m.einstellungen?.maxFolge).gueltig, `${m.id}: maxFolge`).toBe(true);
      expect(maxNachtFolgeLage(m.einstellungen?.maxNachtFolge).gueltig, `${m.id}: maxNachtFolge`).toBe(true);
      expect(ruhezeitReifeLage(m.einstellungen?.ruhezeit).gueltig, `${m.id}: ruhezeit`).toBe(true);
    }
  }

  it("alle 7 QA-Betriebe (inkl. qa-referenz-75 & negativ), 5 Testbetriebe und 2 Pilot-Seeds sind konsistent", () => {
    const qa = baueQaBestand({ stichtag: HEUTE });
    expect(qa.mandanten).toHaveLength(7);
    for (const m of qa.mandanten) pruefeReferenzMandant(m, { erwarteRegeln: true });
    const ref75 = qa.mandanten.find((m) => m.id === "qa-referenz-75");
    expect(ref75.einstellungen).toMatchObject({ maxFolge: 5, maxNachtFolge: 4, ruhezeit: 11 });

    const tb = testbetriebBestand();
    for (const m of tb.mandanten) pruefeReferenzMandant(m, { erwarteRegeln: true });

    for (const s of Object.keys(SAETZE)) {
      const satz = erzeugeSatz(s);
      expect(satz.mandanten.length, `pilot-seed ${s}`).toBeGreaterThan(0);
      for (const m of satz.mandanten) pruefeReferenzMandant(m, { erwarteRegeln: true });
    }
  });

  it("Crystal-1.5-Referenzfirma & Großbestand haben konsistente bereich/zugehoerigkeit und keine stillen Regel-Defaults", () => {
    const rf = baueReferenzfirma();
    pruefeReferenzMandant(rf, { erwarteRegeln: false });
    expect(rf.einstellungen).toBeUndefined();

    const gb = baueGrossbestandSzenario({ anzahlPersonen: 100 });
    pruefeReferenzMandant(gb, { erwarteRegeln: false });
    expect(gb.einstellungen).toBeUndefined();
  });
});
