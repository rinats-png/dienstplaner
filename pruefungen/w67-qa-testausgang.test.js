/* ==========================================================================
   W67 — QA-TESTAUSGANG (hart fail-closed Opt-In, Ringpuffer, 0 Geheimnisse)
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RAUM_A = "qa-w67-a";
const RAUM_B = "qa-w67-b";

let wurzel, zustand, store, QA, handler, B, K, sitzungAnlegen;
let nr = 0;

function mandant(id, name, personen) {
  return {
    id,
    name,
    branche: "sicherheit",
    tarif: "basis",
    standorte: [{ id: "s1", name: "Hauptsitz" }],
    einheiten: [{ id: "e1", name: "Team", versatzTage: 0, standortId: "s1" }],
    personen,
    plan: {},
    schichtmodelle: [],
  };
}

function person(id, rolle) {
  return {
    id,
    vorname: "Test",
    nachname: id,
    rolle,
    einheitId: "e1",
    eintritt: "2025-01-01",
    zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
    wochenstunden: 40,
  };
}

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.67.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await handler(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }),
    {}
  );
  const roh = await res.text();
  let daten = {};
  try { daten = JSON.parse(roh); } catch { daten = {}; }
  return { ...daten, status: res.status, roh };
}

async function tokenFuer({ raum, mandantId, personId, rolle, name, demo = false }) {
  nr += 1;
  if (rolle !== "betreiber") {
    await K.kontoSchreiben(store, `w67-k-${nr}`, {
      bestand: raum,
      rolle,
      person: personId,
      betrieb: 0,
      mandantId,
      name,
    });
  }
  const s = await sitzungAnlegen(
    {
      bestand: raum || null,
      name,
      rolle,
      person: personId || null,
      betrieb: rolle === "betreiber" ? null : 0,
      mandantId: mandantId || null,
      einheit: null,
      ...(rolle === "betreiber" ? { konto: `w67-bt-${nr}` } : {}),
      zweifaktor: true,
      ...(demo ? { demo: true } : {}),
    },
    24 * 3600 * 1000
  );
  return s.token;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w67-qa-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w67-qa-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w67-qa-testausgang-0123456789";
  delete process.env.CENTRIC_QA_MODUS;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  QA = await import("../server/funktionen/qa-testausgang.mjs");
  handler = QA.default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));

  await B.bestandSchreiben(
    store,
    RAUM_A,
    { mandanten: [mandant("m-a", "QA Alpha", [person("lt-a", "leitung"), person("ma-a", "mitarbeiter")])] },
    { durch: "Test-Setup" }
  );
  await B.bestandSchreiben(
    store,
    RAUM_B,
    { mandanten: [mandant("m-b", "QA Beta", [person("lt-b", "leitung")])] },
    { durch: "Test-Setup" }
  );
}, 60000);

afterEach(() => {
  delete process.env.CENTRIC_QA_MODUS;
});

afterAll(async () => {
  delete process.env.CENTRIC_QA_MODUS;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("W67 QA-Testausgang — Fail-Closed, Auth, Ringpuffer & Geheimnisschutz", () => {
  it("liefert ohne CENTRIC_QA_MODUS=1 auf allen Routen 404 und vermerkt nichts (No-Op)", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "QA Betreiber" });

    for (const wert of [undefined, "", "0", "false", "true", "ja"]) {
      if (wert === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = wert;

      expect(QA.config.aktiv()).toBe(false);
      expect(await QA.qaTestausgangVermerken("mail", { betreff: "Darf nicht rein" }, { store })).toBe(false);

      const g = await anfrage("/api/qa/testausgang", { token: tBetreiber });
      const p = await anfrage("/api/qa/testausgang/test-eintrag", { methode: "POST", token: tBetreiber, rumpf: { art: "mail" } });
      const l = await anfrage("/api/qa/testausgang/leeren", { methode: "POST", token: tBetreiber, rumpf: {} });
      expect(g.status).toBe(404);
      expect(p.status).toBe(404);
      expect(l.status).toBe(404);
    }

    // Ring wurde garantiert nicht angelegt
    expect(await store.get("qa-testausgang:ring", { type: "json" })).toBeNull();
  });

  it("erzwingt mit CENTRIC_QA_MODUS=1 Sitzung (401), Rollenprüfung (403) und Mandantentrennung", async () => {
    process.env.CENTRIC_QA_MODUS = "1";
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "QA Betreiber" });
    const tLtA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Leitung A" });
    const tLtB = await tokenFuer({ raum: RAUM_B, mandantId: "m-b", personId: "lt-b", rolle: "leitung", name: "Leitung B" });
    const tMaA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "ma-a", rolle: "mitarbeiter", name: "MA A" });

    // Ohne Sitzung → 401
    expect((await anfrage("/api/qa/testausgang")).status).toBe(401);
    expect((await anfrage("/api/qa/testausgang/test-eintrag", { methode: "POST", rumpf: { art: "mail" } })).status).toBe(401);
    expect((await anfrage("/api/qa/testausgang/leeren", { methode: "POST", rumpf: {} })).status).toBe(401);

    // Unberechtigte Rolle → 403
    expect((await anfrage("/api/qa/testausgang", { token: tMaA })).status).toBe(403);
    expect((await anfrage("/api/qa/testausgang/test-eintrag", { methode: "POST", token: tMaA, rumpf: { art: "mail" } })).status).toBe(403);
    expect((await anfrage("/api/qa/testausgang/leeren", { methode: "POST", token: tMaA, rumpf: {} })).status).toBe(403);

    // Einträge in Raum A & Raum B erstellen
    const rA = await anfrage("/api/qa/testausgang/test-eintrag", {
      methode: "POST",
      token: tLtA,
      rumpf: {
        art: "mail",
        betreff: "Testmail Alpha",
        empfaenger: "a@qa.example",
        passwort: "GEHEIM-NICHT-SPEICHERN",
        token: "tok-geheim-123",
        apiKey: "key-geheim",
        verschachtelt: { totp: "123456", hinweis: "harmlos" },
      },
    });
    expect(rA.status).toBe(201);
    // Geheimnisfelder wurden rekursiv entfernt
    expect(rA.roh).not.toContain("GEHEIM-NICHT-SPEICHERN");
    expect(rA.roh).not.toContain("tok-geheim-123");
    expect(rA.roh).not.toContain("key-geheim");
    expect(rA.roh).not.toContain("123456");
    expect(rA.eintrag.daten.verschachtelt.hinweis).toBe("harmlos");

    const rB = await anfrage("/api/qa/testausgang/test-eintrag", {
      methode: "POST",
      token: tLtB,
      rumpf: { art: "rechnung", betreff: "Rechnung Beta", empfaenger: "b@qa.example", betrag: 159 },
    });
    expect(rB.status).toBe(201);

    // Mandantentrennung
    const listA = await anfrage("/api/qa/testausgang", { token: tLtA });
    expect(listA.status).toBe(200);
    expect(listA.eintraege.length).toBe(1);
    expect(listA.eintraege[0].betreff).toBe("Testmail Alpha");

    // Betreiber sieht beide und kann nach art filtern
    const listAll = await anfrage("/api/qa/testausgang", { token: tBetreiber });
    expect(listAll.eintraege.length).toBe(2);
    const listRech = await anfrage("/api/qa/testausgang?art=rechnung", { token: tBetreiber });
    expect(listRech.eintraege.length).toBe(1);
    expect(listRech.eintraege[0].betreff).toBe("Rechnung Beta");

    // Ungültige art → 422
    expect((await anfrage("/api/qa/testausgang?art=unbekannt", { token: tBetreiber })).status).toBe(422);

    // Leitung A leert nur Raum A → Raum B bleibt erhalten
    const clrA = await anfrage("/api/qa/testausgang/leeren", { methode: "POST", token: tLtA, rumpf: {} });
    expect(clrA.status).toBe(200);
    expect(clrA.entfernt).toBe(1);
    expect(clrA.verbleibend).toBe(1);

    const listBAfter = await anfrage("/api/qa/testausgang", { token: tLtB });
    expect(listBAfter.eintraege.length).toBe(1);

    // Betreiber leert alles
    const clrAll = await anfrage("/api/qa/testausgang/leeren", { methode: "POST", token: tBetreiber, rumpf: {} });
    expect(clrAll.status).toBe(200);
    expect(clrAll.verbleibend).toBe(0);
  });

  it("begrenzt raumgebundene Testbetreiber-Sitzungen strikt auf ihren eigenen Raum", async () => {
    process.env.CENTRIC_QA_MODUS = "1";
    const tBetreiberA = await tokenFuer({ raum: RAUM_A, rolle: "betreiber", name: "QA Testbetreiber A" });
    const tBetreiberGlobal = await tokenFuer({ rolle: "betreiber", name: "QA Betreiber Global" });

    await QA.qaTestausgangVermerken("mail", { betreff: "Nur A" }, { store, raum: RAUM_A });
    await QA.qaTestausgangVermerken("mail", { betreff: "Nur B" }, { store, raum: RAUM_B });

    const listA = await anfrage("/api/qa/testausgang", { token: tBetreiberA });
    expect(listA.status).toBe(200);
    expect(listA.eintraege.every((e) => e.raum === RAUM_A)).toBe(true);
    expect(listA.eintraege.some((e) => e.betreff === "Nur B")).toBe(false);

    expect((await anfrage(`/api/qa/testausgang?raum=${RAUM_B}`, { token: tBetreiberA })).status).toBe(403);
    expect((await anfrage("/api/qa/testausgang/test-eintrag", {
      methode: "POST",
      token: tBetreiberA,
      rumpf: { art: "mail", raum: RAUM_B, betreff: "Verboten" },
    })).status).toBe(403);
    expect((await anfrage("/api/qa/testausgang/leeren", {
      methode: "POST",
      token: tBetreiberA,
      rumpf: { raum: RAUM_B },
    })).status).toBe(403);

    const clrA = await anfrage("/api/qa/testausgang/leeren", { methode: "POST", token: tBetreiberA, rumpf: {} });
    expect(clrA.status).toBe(200);
    expect(clrA.verbleibend).toBeGreaterThanOrEqual(1);

    const listGlobal = await anfrage("/api/qa/testausgang", { token: tBetreiberGlobal });
    expect(listGlobal.eintraege.some((e) => e.betreff === "Nur B")).toBe(true);
  });

  it("begrenzt den Ringpuffer strikt auf 200 Einträge (FIFO)", async () => {
    process.env.CENTRIC_QA_MODUS = "1";
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "QA Betreiber Ring" });

    for (let i = 1; i <= 215; i++) {
      await QA.qaTestausgangVermerken("zahlung", { betreff: `Z-${i}`, betrag: i }, { store, raum: RAUM_A });
    }
    const list = await anfrage("/api/qa/testausgang?art=zahlung", { token: tBetreiber });
    expect(list.status).toBe(200);
    expect(list.gesamt).toBe(200);
    expect(list.eintraege[0].betreff).toBe("Z-215"); // neuester zuerst
    expect(list.eintraege[199].betreff).toBe("Z-16"); // älteste 15 verworfen
  });

  it("FB6-15: GET /api/bestand signalisiert qaTestausgang: true nur bei CENTRIC_QA_MODUS=1 für Nicht-Demo-Betreiber", async () => {
    const datenHandler = (await import("../server/funktionen/daten.mjs")).default;
    const bestandAbfragen = async (token) => {
      nr += 1;
      const res = await datenHandler(
        new Request(`http://${WIRT}/api/bestand`, {
          method: "GET",
          headers: {
            host: WIRT,
            origin: `http://${WIRT}`,
            "x-forwarded-for": `10.67.${Math.floor(nr / 250) % 250}.${nr % 250}`,
            authorization: `Bearer ${token}`,
          },
        }),
        {}
      );
      return { status: res.status, daten: await res.json() };
    };

    const tBetreiberMit = await tokenFuer({ raum: RAUM_A, rolle: "betreiber", name: "QA Betreiber Bestand" });
    const tBetreiberLeer = await tokenFuer({ raum: "qa-w67-leer", rolle: "betreiber", name: "QA Betreiber Leer" });
    const tBetreiberDemo = await tokenFuer({ raum: RAUM_A, rolle: "betreiber", name: "QA Betreiber Demo", demo: true });
    const tLeitung = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "QA Leitung" });

    // Ohne CENTRIC_QA_MODUS=1: niemals qaTestausgang im GET /api/bestand
    for (const wert of [undefined, "", "0", "true", "aus"]) {
      if (wert === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = wert;
      const rMit = await bestandAbfragen(tBetreiberMit);
      expect(rMit.status).toBe(200);
      expect(rMit.daten.qaTestausgang).toBeUndefined();
      const rLeer = await bestandAbfragen(tBetreiberLeer);
      expect(rLeer.status).toBe(200);
      expect(rLeer.daten.qaTestausgang).toBeUndefined();
    }

    // Mit CENTRIC_QA_MODUS=1: nur Nicht-Demo-Betreiber (mit und ohne Bestand)
    process.env.CENTRIC_QA_MODUS = "1";
    const qaMit = await bestandAbfragen(tBetreiberMit);
    expect(qaMit.status).toBe(200);
    expect(qaMit.daten.qaTestausgang).toBe(true);

    const qaLeer = await bestandAbfragen(tBetreiberLeer);
    expect(qaLeer.status).toBe(200);
    expect(qaLeer.daten.bestand).toBeNull();
    expect(qaLeer.daten.qaTestausgang).toBe(true);

    const qaDemo = await bestandAbfragen(tBetreiberDemo);
    expect(qaDemo.status).toBe(200);
    expect(qaDemo.daten.qaTestausgang).toBeUndefined();

    const qaLt = await bestandAbfragen(tLeitung);
    expect(qaLt.status).toBe(200);
    expect(qaLt.daten.qaTestausgang).toBeUndefined();
  });
});
