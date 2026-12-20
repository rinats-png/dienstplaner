/* P0-A — Autonome Dienstplanung (§ 4.1–§ 4.7): TEST A (headless Auto-Entwurf) & TEST C (ehrlicher Teilplan / Defizit) */
import { describe, it, expect } from "vitest";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";
import { planerEinstieg, planerModusWirksam, rangVergleich } from "../server/lib/engine/planer.mjs";
import { kiSteuerungAnwenden, kiSteuerungLesen, PLANER_GEWICHTE_STANDARD } from "../server/lib/ki-steuerung.mjs";
import {
  AUTO_HERKUNFT,
  AUTO_STATE_KEY,
  autoAufgabeId,
  planerAutoVormerken,
  planerAutoErholen,
  planerAutoLauf,
  planerAutoSweep,
  planerAutoStatusAbrufen,
} from "../server/lib/planer-auto.mjs";
import { bestandLesenStreng, bestandSchreiben } from "../server/lib/bestand.mjs";

function memoryStore() {
  const map = new Map();
  const meta = new Map();
  return {
    async get(k, opt) {
      if (!map.has(k)) return null;
      const raw = map.get(k);
      if (opt && opt.type === "json") return JSON.parse(raw);
      return raw;
    },
    async getMetadata(k) {
      if (!map.has(k)) return null;
      return { etag: meta.get(k)?.etag || `"v1"`, metadata: meta.get(k)?.metadata || {} };
    },
    async getWithMetadata(k, opt) {
      if (!map.has(k)) return null;
      const raw = map.get(k);
      return { data: opt && opt.type === "json" ? JSON.parse(raw) : raw, etag: meta.get(k)?.etag || `"v1"`, metadata: meta.get(k)?.metadata || {} };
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
    async delete(k) { map.delete(k); meta.delete(k); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
    _raw: map,
  };
}

function basisBetrieb({ modus = "automatisch", mitLueckePerson = false, bedarfProTag = 1, personenAnzahl = 4, freigabe = false, angeheftet = null } = {}) {
  const personen = [];
  for (let i = 1; i <= personenAnzahl; i++) {
    personen.push({
      id: `p${i}`,
      vorname: `Vor${i}`,
      nachname: `Nach${i}`,
      bereich: "e1",
      zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      eintritt: "2025-01-01",
      wochenstunden: mitLueckePerson && i === personenAnzahl ? 0 : 40,
      qualifikationen: [],
      imSchichtdienst: true,
    });
  }
  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
  return {
    id: "b1",
    name: "Testbetrieb",
    personen,
    einheiten: [{ id: "e1", name: "Station 1" }],
    dienstarten: [{
      id: "F",
      name: "Früh",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      mindest: { mo_do: bedarfProTag, fr: bedarfProTag, sa: bedarfProTag, so: bedarfProTag },
    }],
    qualifikationen: [],
    abwesenheiten: [],
    abweichungen: {},
    ...(angeheftet ? { angeheftet } : {}),
    freigaben: freigabe ? { "2027-02": { am: "2026-12-01T09:00:00.000Z", durch: "p1" } } : {},
    vorgaben: [],
    wuensche: [],
    einstellungen: {
      planFreigabe: true,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        ...(modus ? { planerModus: { modus, ...stempel } } : {}),
      },
    },
  };
}

describe("P0-A § 4.1 — Planungsreife Priorisierung & Direktlinks", () => {
  it("sortiert Lücken nach Priorität (kritisch vor hoch vor hinweis) und liefert strukturierte Direktlinks", () => {
    const m = basisBetrieb({ mitLueckePerson: true, personenAnzahl: 2 });
    m.personen[0].eintritt = undefined;
    const r = planungsreife(m, { von: "2027-02-01", bis: "2027-02-28", heute: "2026-12-20" });
    expect(r.bereit).toBe(false);
    expect(r.luecken.length).toBeGreaterThanOrEqual(2);
    const rang = { kritisch: 0, hoch: 1, hinweis: 2 };
    for (let i = 1; i < r.lueckenPriorisiert.length; i++) {
      expect(rang[r.lueckenPriorisiert[i - 1].prioritaet]).toBeLessThanOrEqual(rang[r.lueckenPriorisiert[i].prioritaet]);
    }
    const std = r.luecken.find((l) => l.punkt === "vertragsstunden");
    expect(std.prioritaet).toBe("kritisch");
    expect(std.ziel).toEqual({ ansicht: "personal", bereich: "vertragsstunden", ids: ["p2"] });
    expect(std.text).not.toContain("Nach2");
  });
});

describe("P0-A § 4.4–4.5 — Harte Regeln vs. weiche Optimierungsgewichte", () => {
  it("harte Stufen (gesetz, besetzung, muss) bleiben vor weichen Gewichten unverrückbar", () => {
    const g = { besetzung: 100, sollTreue: 10, fairness: 10, wunsch: 100, stabilitaet: 10, mehrarbeitScheu: 10 };
    const a = { gesetz: 0, besetzung: 2, muss: 0, soll: 0, verteilung: 0, wunsch: 0, stabilitaet: 0 };
    const b = { gesetz: 0, besetzung: 1, muss: 0, soll: 99, verteilung: 99, wunsch: 99, stabilitaet: 99 };
    expect(rangVergleich(a, b, g)).toBeGreaterThan(0);

    const w1 = { gesetz: 0, besetzung: 0, muss: 0, soll: 10, verteilung: 10, wunsch: 0, stabilitaet: 10 };
    const w2 = { gesetz: 0, besetzung: 0, muss: 0, soll: 0, verteilung: 0, wunsch: 5, stabilitaet: 0 };
    expect(rangVergleich(w1, w2, g)).toBeLessThan(0);
  });

  it("validiert planerGewichte in kiSteuerungAnwenden (nur Leitung, 0..100, besetzung >= 1)", () => {
    const leitung = { rolle: "leitung", person: "p1", demo: false };
    const res = kiSteuerungAnwenden(null, { planerGewichte: { ...PLANER_GEWICHTE_STANDARD, wunsch: 95 } }, leitung, "2026-12-20T10:00:00.000Z");
    expect(res.grund).toBeUndefined();
    const gelesen = kiSteuerungLesen({ kiSteuerung: res.stand });
    expect(gelesen.planerGewichte.wunsch).toBe(95);

    const bad = kiSteuerungAnwenden(null, { planerGewichte: { besetzung: 0 } }, leitung, "2026-12-20T10:00:00.000Z");
    expect(bad.grund).toBeTruthy();
  });
});

describe("P0-A TEST A — Headless Auto-Entwurf ohne offenen Browser/Knopfdruck", () => {
  it("lässt Bestandskunden ohne Wahl im Standardmodus 'knopfdruck' (striktes Opt-in)", async () => {
    const store = memoryStore();
    const mDefault = basisBetrieb({ modus: null });
    expect(planerModusWirksam(mDefault.einstellungen, true)).toBe("knopfdruck");
    await bestandSchreiben(store, "raum-default", { version: 1, mandanten: [mDefault] });
    const sweep = await planerAutoSweep(store, { raeume: ["raum-default"], jetzt: new Date("2026-12-20T10:00:00.000Z") });
    expect(sweep.vorgemerkt).toBe(0);
  });

  it("bündelt Serienänderungen per Debounce, übersteht Neustart, erzeugt Entwurf ohne Knopfdruck und schützt angeheftet/freigaben", async () => {
    const store = memoryStore();
    const m = basisBetrieb({
      modus: "automatisch",
      personenAnzahl: 4,
      bedarfProTag: 1,
      angeheftet: { "p1|2027-02-02": { am: "2026-12-01T10:00:00.000Z", vonRolle: "leitung" } },
    });
    const abwVorher = JSON.stringify(m.abweichungen);
    const anhVorher = JSON.stringify(m.angeheftet);
    await bestandSchreiben(store, "raum-auto", { version: 1, mandanten: [m] });

    const t0 = Date.parse("2026-12-20T10:00:00.000Z");
    for (let i = 0; i < 5; i++) {
      await planerAutoVormerken(store, { raum: "raum-auto", mandantId: "b1", monate: ["2027-02"], jetztMs: t0 + i * 2000, debounceMs: 30_000 });
    }
    const vorFrist = await planerAutoLauf(store, { jetzt: new Date(t0 + 10_000), direkt: true });
    expect(vorFrist.verarbeitet).toBe(0);

    /* Simulierter Neustart während eines laufenden Jobs */
    const state = await store.get(AUTO_STATE_KEY, { type: "json" });
    const onlyKey = Object.keys(state.aufgaben)[0];
    state.aufgaben[onlyKey].zustand = "laeuft";
    await store.setJSON(AUTO_STATE_KEY, state);
    const erholung = await planerAutoErholen(store, t0 + 40_000);
    expect(erholung.erholt).toBe(1);

    const lauf = await planerAutoLauf(store, { jetzt: new Date(t0 + 40_000), direkt: true });
    expect(lauf.verarbeitet).toBe(1);
    expect(lauf.ergebnisse[0].status).toBe("entwurf_bereit");

    const id1 = autoAufgabeId("raum-auto", "b1", "2027-02", lauf.ergebnisse[0].ergebnis?.basis || "");
    expect(id1.startsWith("auto-")).toBe(true);

    const stResp = await planerAutoStatusAbrufen({
      store,
      sitzung: { bestand: "raum-auto", betrieb: "b1", mandantId: "b1", rolle: "leitung", person: "p1" },
      ym: "2027-02",
      jetzt: new Date(t0 + 41_000),
    });
    expect(stResp.status).toBe(200);
    expect(stResp.daten.entwurf.herkunft).toBe(AUTO_HERKUNFT);
    expect(stResp.daten.entwurf.veroeffentlicht).toBe(false);
    expect(stResp.daten.entwurf.uebernommen).toBe(false);
    expect(stResp.daten.entwurf.gesetzt.some((g) => g.personId === "p1" && g.datum === "2027-02-02")).toBe(false);

    /* Rohbestand (abweichungen, angeheftet) bleibt unberührt */
    const nach = (await bestandLesenStreng(store, "raum-auto")).bestand;
    expect(JSON.stringify(nach.mandanten[0].abweichungen)).toBe(abwVorher);
    expect(JSON.stringify(nach.mandanten[0].angeheftet)).toBe(anhVorher);

    /* Loop-Schutz: identische Basis wird nicht erneut gerechnet */
    await planerAutoVormerken(store, { raum: "raum-auto", mandantId: "b1", monate: ["2027-02"], jetztMs: t0 + 50_000, debounceMs: 0 });
    const lauf2 = await planerAutoLauf(store, { jetzt: new Date(t0 + 50_000), direkt: true });
    expect(lauf2.ergebnisse[0].status).toBe("uebersprungen");
  });

  it("überschreibt niemals einen bereits veröffentlichten Monat", async () => {
    const store = memoryStore();
    const m = basisBetrieb({ modus: "automatisch", freigabe: true });
    await bestandSchreiben(store, "raum-frei", { version: 1, mandanten: [m] });
    const t0 = Date.parse("2026-12-20T10:00:00.000Z");
    await planerAutoVormerken(store, { raum: "raum-frei", mandantId: "b1", monate: ["2027-02"], jetztMs: t0, debounceMs: 0 });
    const lauf = await planerAutoLauf(store, { jetzt: new Date(t0), direkt: true });
    expect(lauf.ergebnisse[0].status).toBe("nicht_bereit");
    expect(lauf.ergebnisse[0].code).toBe("monat-veroeffentlicht");
  });
});

describe("P0-A TEST C — Unlösbar / lokal blockiert: ehrlicher Teilplan + Defizit + 0 Regelbrüche", () => {
  it("liefert bei lokal fehlenden Vertragsstunden ohne teilplan 'nicht_planungsreif' und mit teilplan einen zulässigen Teilplan", () => {
    const m = basisBetrieb({ modus: "automatisch", mitLueckePerson: true, personenAnzahl: 4, bedarfProTag: 1 });
    const ohne = planerEinstieg(m, "2027-02", { knopf: false, heute: "2026-12-20" });
    expect(ohne.status).toBe("nicht_planungsreif");

    const mit = planerEinstieg(m, "2027-02", { knopf: false, heute: "2026-12-20", teilplan: true, sollOrientiert: true });
    expect(mit.status).toBe("teilplan");
    expect(mit.teilplan).toBe(true);
    expect(mit.ausgeschlosseneIds.personen).toEqual(["p4"]);
    expect(mit.gesetzt.some((g) => g.personId === "p4")).toBe(false);
    expect(mit.rang.gesetz).toBe(0);
    expect(mit.rang.muss).toBe(0);
    expect(mit.voraussetzungen.length).toBeGreaterThan(0);
  });

  it("meldet bei unlösbarem Bedarf ehrliche offene Stellen ohne verdeckte Regelbrüche", () => {
    const m = basisBetrieb({ modus: "automatisch", personenAnzahl: 2, bedarfProTag: 4 });
    const r = planerEinstieg(m, "2027-02", { knopf: false, heute: "2026-12-20", sollOrientiert: true });
    expect(r.status).toBe("ok");
    expect(r.offen.length).toBeGreaterThan(0);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
  });

  it("blockiert globale Unmöglichkeit (veröffentlichter Monat / keine Dienstarten) auch mit teilplan: true", () => {
    const m = basisBetrieb({ modus: "automatisch", freigabe: true });
    const r = planerEinstieg(m, "2027-02", { knopf: false, heute: "2026-12-20", teilplan: true });
    expect(r.status).toBe("nicht_planungsreif");
  });
});

describe("P0-A HTTP-Sonde — /api/planer-auto-status und /api/planer-auto-ausloesen", () => {
  it("weist unbefugte Rollen ab (403) und erlaubt Planung/Leitung Statusabruf & Anstoßen", async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-p0a-http-"));
    const vorherDaten = process.env.CENTRIC_DATEN;
    const vorherAblage = process.env.CENTRIC_ABLAGE;
    const vorherPfeffer = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
      const schutz = await import("../server/lib/schutz.mjs");
      for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { default: datenHandler } = await import("../server/funktionen/daten.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      await bestandSchreiben(store, "p0a-http-raum", { version: 9, mandanten: [basisBetrieb({ modus: "automatisch" })] }, { durch: "Pruefung" });

      const maSitzung = await sitzungAnlegen({ bestand: "p0a-http-raum", name: "MA", rolle: "mitarbeiter", person: "p1", betrieb: 0, mandantId: "b1" }, 3600 * 1000);
      const plSitzung = await sitzungAnlegen({ bestand: "p0a-http-raum", name: "PL", rolle: "planer", person: "p1", betrieb: 0, mandantId: "b1" }, 3600 * 1000);

      const maHdr = { host: "localhost:3000", origin: "http://localhost:3000", authorization: `Bearer ${maSitzung.token}` };
      const plHdr = { host: "localhost:3000", origin: "http://localhost:3000", authorization: `Bearer ${plSitzung.token}` };

      const rMaStatus = await datenHandler(new Request("http://localhost:3000/api/planer-auto-status?ym=2027-02", { method: "GET", headers: maHdr }), {});
      expect(rMaStatus.status).toBe(403);
      const rMaAusloesen = await datenHandler(new Request("http://localhost:3000/api/planer-auto-ausloesen", {
        method: "POST", headers: { ...maHdr, "content-type": "application/json" }, body: JSON.stringify({ ym: "2027-02" }),
      }), {});
      expect(rMaAusloesen.status).toBe(403);

      const rPlStatus = await datenHandler(new Request("http://localhost:3000/api/planer-auto-status?ym=2027-02", { method: "GET", headers: plHdr }), {});
      expect(rPlStatus.status).toBe(200);
      const statusJson = await rPlStatus.json();
      expect(statusJson.ok).toBe(true);
      expect(statusJson.ym).toBe("2027-02");

      const rPlAusloesen = await datenHandler(new Request("http://localhost:3000/api/planer-auto-ausloesen", {
        method: "POST", headers: { ...plHdr, "content-type": "application/json" }, body: JSON.stringify({ ym: "2027-02" }),
      }), {});
      expect(rPlAusloesen.status).toBe(202);
      const ausloesenJson = await rPlAusloesen.json();
      expect(ausloesenJson.ok).toBe(true);
      expect(ausloesenJson.zustand).toBe("wartet_debounce");
    } finally {
      if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = vorherDaten;
      if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = vorherAblage;
      if (vorherPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = vorherPfeffer;
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});
