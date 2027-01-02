/* ==========================================================================
   W69 — FAIL-CLOSED RAUMTRENNUNG FÜR RAUMGEBUNDENE BETREIBER IM QA-MODUS

   Beweist:
   - Mit CENTRIC_QA_MODUS=1 und gesetztem s.bestand (Testbetreiber-Sitzung)
     wird jeder Zugriff auf fremde Räume / fremde Mandanten strikt mit 403
     (bzw. 404 bei versteckter Einzelsicht) abgewiesen und Listen sind auf
     den eigenen Raum begrenzt — in:
       * einrichtungszugriff.mjs
       * tarifwechsel.mjs
       * rabatte.mjs
       * zahlungsstatus.mjs
       * grosskunden.mjs
       * qa-testausgang.mjs
   - Ohne CENTRIC_QA_MODUS (reguläre Produktion) bleibt das bestehende
     Betreiberverhalten über alle Räume und Mandanten zu 100 % unverändert.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RAUM_A = "qa-w69-a";
const RAUM_B = "qa-w69-b";

let wurzel, zustand, store, B, sitzungAnlegen, qaRaum;
let ezHandler, twHandler, rabHandler, zahHandler, gkHandler, qaHandler;
let tokenBetreiberA, codeBetreiberA;
let nr = 0;

function mandant(id, name, personen = []) {
  return {
    id,
    name,
    branche: "pflege",
    tarif: "basis",
    preisversion: "2026-12-19",
    standorte: [{ id: "s1", name: "S1" }],
    einheiten: [{ id: "e1", name: "E1", versatz: 0, standortId: "s1" }],
    personen: personen.length
      ? personen
      : [{ id: `${id}-l1`, vorname: "Test", nachname: "Leitung", rolle: "leitung", einheitId: "e1", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }], wochenstunden: 40 }],
    plan: {},
    schichtmodelle: [],
  };
}

async function aufruf(handler, pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.69.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    authorization: `Bearer ${token}`,
  };
  if (methode !== "GET" && rumpf !== undefined) headers["content-type"] = "application/json";
  const res = await handler(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" || rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }),
    }),
    {}
  );
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = {}; }
  return { status: res.status, json, text };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w69-rt-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w69-rt-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w69-raumtrennung-0123456789abcdef";
  delete process.env.CENTRIC_QA_MODUS;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  qaRaum = await import("../server/lib/qa-raum.mjs");

  ezHandler = (await import("../server/funktionen/einrichtungszugriff.mjs")).default;
  twHandler = (await import("../server/funktionen/tarifwechsel.mjs")).default;
  rabHandler = (await import("../server/funktionen/rabatte.mjs")).default;
  zahHandler = (await import("../server/funktionen/zahlungsstatus.mjs")).default;
  gkHandler = (await import("../server/funktionen/grosskunden.mjs")).default;
  qaHandler = (await import("../server/funktionen/qa-testausgang.mjs")).default;

  await B.bestandSchreiben(store, RAUM_A, { mandanten: [mandant("m-a", "QA Betrieb A")] }, { durch: "Setup" });
  await B.bestandSchreiben(store, RAUM_B, { mandanten: [mandant("m-b", "Fremdbetrieb B")] }, { durch: "Setup" });
  await store.setJSON("selbststarts", [{ raum: RAUM_B, name: "Fremdbetrieb B" }]);

  vi.useFakeTimers({ toFake: ["Date"] });
  const K = await import("../server/lib/konten.mjs");
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  const btSchluessel = "pruef-w69-qa-bt-a";
  await K.kontoSchreiben(store, btSchluessel, {
    bestand: RAUM_A, name: "QA Testbetreiber A", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const btFid = BZ.betreiberZweifaktorId(btSchluessel);
  const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "QA Testbetreiber A" });
  const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
  let btMs = Date.now();
  await ZF.zweifaktorBestaetigen(store, btFid, ZF.hotp(btGeheim, ZF.schrittZu(btMs)), btMs);
  codeBetreiberA = () => { btMs += 30_000; vi.setSystemTime(new Date(btMs)); return ZF.hotp(btGeheim, ZF.schrittZu(btMs)); };
  const s = await sitzungAnlegen(
    {
      bestand: RAUM_A,
      name: "QA Testbetreiber A",
      rolle: "betreiber",
      person: null,
      betrieb: null,
      mandantId: null,
      einheit: null,
      konto: btSchluessel,
      zweifaktor: true,
    },
    24 * 3600 * 1000
  );
  tokenBetreiberA = s.token;
}, 60000);

afterEach(() => {
  delete process.env.CENTRIC_QA_MODUS;
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_QA_MODUS;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("W69 Fail-Closed Raumtrennung (CENTRIC_QA_MODUS=1 vs. Produktion)", () => {
  it("qaBetreiberRaum liefert nur bei CENTRIC_QA_MODUS=1 und gesetztem s.bestand einen Raum", () => {
    const s = { rolle: "betreiber", bestand: RAUM_A };
    expect(qaRaum.qaBetreiberRaum(s, {})).toBeNull();
    expect(qaRaum.qaBetreiberRaum(s, { CENTRIC_QA_MODUS: "0" })).toBeNull();
    expect(qaRaum.qaBetreiberRaum(s, { CENTRIC_QA_MODUS: "true" })).toBeNull();
    expect(qaRaum.qaBetreiberRaum({ rolle: "betreiber", bestand: null }, { CENTRIC_QA_MODUS: "1" })).toBeNull();
    expect(qaRaum.qaBetreiberRaum({ rolle: "leitung", bestand: RAUM_A }, { CENTRIC_QA_MODUS: "1" })).toBeNull();
    expect(qaRaum.qaBetreiberRaum(s, { CENTRIC_QA_MODUS: "1" })).toBe(RAUM_A);
  });

  it("ohne CENTRIC_QA_MODUS bleibt das reguläre Betreiberverhalten raumübergreifend unverändert", async () => {
    delete process.env.CENTRIC_QA_MODUS;

    // 1. einrichtungszugriff: darf für Fremdraum B beantragen
    const ezB = await aufruf(ezHandler, "/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { raum: RAUM_B, mandantId: "m-b", grund: "Regulärer Betreiber-Test", zweifaktor: codeBetreiberA() },
    });
    expect(ezB.status).toBe(201);

    // 2. tarifwechsel: darf Fremdraum B abfragen & vormerken
    const twB = await aufruf(twHandler, "/api/tarifwechsel/vormerken", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { bestand: RAUM_B, mandantId: "m-b", tarif: "basis", preisversion: "2026-12-19", stichtag: "2026-12-20", kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, zweifaktor: codeBetreiberA() },
    });
    expect(twB.status).toBe(200);

    // 3. rabatte: darf Kondition für Fremdmandant m-b anlegen
    const rabB = await aufruf(rabHandler, "/api/rabatte", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-b", art: "prozentnachlass", anwendungsbereich: "grundtarif", prozent: 10, begruendung: "Regulärer Betreiber", zweifaktor: codeBetreiberA() },
    });
    expect(rabB.status).toBe(201);

    // 4. zahlungsstatus: darf Rechnung für Fremdmandant m-b anlegen
    const zahB = await aufruf(zahHandler, "/api/zahlungsstatus", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-b", mandantName: "Fremd B", rechnungsNummer: "RE-W69-B1", istTestrechnung: true, positionen: [{ bezeichnung: "Basis", menge: 1, einzelpreisNetto: 79 }], zweifaktor: codeBetreiberA() },
    });
    expect(zahB.status).toBe(201);

    // 5. grosskunden: sieht auch Raum B aus selbststarts und darf Angebot/WV für m-b anlegen
    const gkGet = await aufruf(gkHandler, "/api/grosskunden", { token: tokenBetreiberA });
    expect(gkGet.status).toBe(200);
    expect(gkGet.json.alleMandanten.some((m) => m.raum === RAUM_B)).toBe(true);

    const gkAngB = await aufruf(gkHandler, "/api/grosskunden/angebote", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-b", mandantName: "Fremd B", mandantRaum: RAUM_B, titel: "Angebot B", gueltigBis: "2027-01-31", konfiguration: { tarif: "enterprise", planer: 6, standortPersonen: [120, 120, 120, 120, 30] }, zweifaktor: codeBetreiberA() },
    });
    expect(gkAngB.status).toBe(201);

    const gkWvB = await aufruf(gkHandler, "/api/grosskunden/wiedervorlagen", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { titel: "WV B", faelligAm: "2027-01-15", mandantId: "m-b", zweifaktor: codeBetreiberA() },
    });
    expect(gkWvB.status).toBe(201);

    // 6. qa-testausgang: ohne CENTRIC_QA_MODUS weiterhin strikt 404
    expect((await aufruf(qaHandler, "/api/qa/testausgang", { token: tokenBetreiberA })).status).toBe(404);
  });

  it("mit CENTRIC_QA_MODUS=1 sperrt alle 6 Endpunkte Fremdraum/-mandant mit 403 und lässt eigenen Raum zu", async () => {
    process.env.CENTRIC_QA_MODUS = "1";

    // Erst bestehende IDs (aus dem regulären Schritt oben) ohne QA-Modus nicht abrufen — stattdessen in QA prüfen:
    // 1. einrichtungszugriff
    expect((await aufruf(ezHandler, "/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { raum: RAUM_B, mandantId: "m-b", grund: "Darf nicht" },
    })).status).toBe(403);
    const ezA = await aufruf(ezHandler, "/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "Eigener Raum OK", zweifaktor: codeBetreiberA() },
    });
    expect(ezA.status).toBe(201);
    const ezListe = await aufruf(ezHandler, "/api/einrichtungszugriff/liste", { token: tokenBetreiberA });
    expect(ezListe.status).toBe(200);
    expect(ezListe.json.vorgaenge.every((v) => v.raum === RAUM_A)).toBe(true);

    // 2. tarifwechsel
    expect((await aufruf(twHandler, `/api/tarifwechsel/status?bestand=${RAUM_B}`, { token: tokenBetreiberA })).status).toBe(403);
    expect((await aufruf(twHandler, "/api/tarifwechsel/vorschau", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { bestand: RAUM_B, mandantId: "m-b", kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 } },
    })).status).toBe(403);
    expect((await aufruf(twHandler, "/api/tarifwechsel/vorschau", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-b", kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 } },
    })).status).toBe(403);
    const twStatus = await aufruf(twHandler, "/api/tarifwechsel/status", { token: tokenBetreiberA });
    expect(twStatus.status).toBe(200);
    expect(twStatus.json.eintraege.every((e) => e.bestand === RAUM_A)).toBe(true);
    const twA = await aufruf(twHandler, "/api/tarifwechsel/vorschau", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-a", tarif: "basis", preisversion: "2026-12-19", stichtag: "2026-12-20", kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 } },
    });
    expect(twA.status).toBe(200);

    // 3. rabatte
    expect((await aufruf(rabHandler, "/api/rabatte?mandantId=m-b", { token: tokenBetreiberA })).status).toBe(403);
    expect((await aufruf(rabHandler, "/api/rabatte", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-b", art: "prozentnachlass", anwendungsbereich: "grundtarif", prozent: 10, begruendung: "Darf nicht" },
    })).status).toBe(403);
    expect((await aufruf(rabHandler, "/api/rabatte/vorschau", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-b", posten: [] },
    })).status).toBe(403);
    expect((await aufruf(rabHandler, "/api/rabatte/ki-verbrauch", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-b", einheiten: 1 },
    })).status).toBe(403);
    const rabGet = await aufruf(rabHandler, "/api/rabatte", { token: tokenBetreiberA });
    expect(rabGet.status).toBe(200);
    expect(rabGet.json.konditionen.every((k) => k.mandantId === "m-a")).toBe(true);
    const rabA = await aufruf(rabHandler, "/api/rabatte", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-a", art: "prozentnachlass", anwendungsbereich: "grundtarif", prozent: 5, begruendung: "Eigener Mandant OK", zweifaktor: codeBetreiberA() },
    });
    expect(rabA.status).toBe(201);

    // 4. zahlungsstatus
    expect((await aufruf(zahHandler, "/api/zahlungsstatus?mandantId=m-b", { token: tokenBetreiberA })).status).toBe(403);
    expect((await aufruf(zahHandler, "/api/zahlungsstatus", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-b", mandantName: "Fremd B", rechnungsNummer: "RE-W69-VERBOTEN", istTestrechnung: true, positionen: [{ bezeichnung: "Basis", menge: 1, einzelpreisNetto: 79 }] },
    })).status).toBe(403);
    expect((await aufruf(zahHandler, "/api/zahlungsstatus/rechnung-html?id=RE-W69-B1", { token: tokenBetreiberA })).status).toBe(403);
    const zahGet = await aufruf(zahHandler, "/api/zahlungsstatus", { token: tokenBetreiberA });
    expect(zahGet.status).toBe(200);
    expect(zahGet.json.rechnungen.every((r) => r.mandantId === "m-a")).toBe(true);
    const zahA = await aufruf(zahHandler, "/api/zahlungsstatus", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-a", mandantName: "QA Betrieb A", rechnungsNummer: "RE-W69-A1", istTestrechnung: true, positionen: [{ bezeichnung: "Basis", menge: 1, einzelpreisNetto: 79 }], zweifaktor: codeBetreiberA() },
    });
    expect(zahA.status).toBe(201);

    // 5. grosskunden
    const gkGet = await aufruf(gkHandler, "/api/grosskunden", { token: tokenBetreiberA });
    expect(gkGet.status).toBe(200);
    expect(gkGet.json.alleMandanten.every((m) => m.raum === RAUM_A)).toBe(true);
    expect((await aufruf(gkHandler, "/api/grosskunden/status", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { raum: RAUM_B, mandantId: "m-b", status: "in_bearbeitung" },
    })).status).toBe(403);
    expect((await aufruf(gkHandler, "/api/grosskunden/angebote", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { mandantId: "m-b", mandantName: "Fremd B", mandantRaum: RAUM_B, titel: "Verboten", gueltigBis: "2027-01-31", konfiguration: { tarif: "enterprise", planer: 6, standortPersonen: [120, 120, 120, 120, 30] } },
    })).status).toBe(403);
    const gkAngGet = await aufruf(gkHandler, "/api/grosskunden/angebote", { token: tokenBetreiberA });
    expect(gkAngGet.status).toBe(200);
    expect(gkAngGet.json.items.every((a) => a.mandantId === "m-a")).toBe(true);
    expect((await aufruf(gkHandler, "/api/grosskunden/wiedervorlagen", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { titel: "Verboten", faelligAm: "2027-01-15", mandantId: "m-b" },
    })).status).toBe(403);
    const gkWvGet = await aufruf(gkHandler, "/api/grosskunden/wiedervorlagen", { token: tokenBetreiberA });
    expect(gkWvGet.status).toBe(200);
    expect(gkWvGet.json.items.every((w) => !w.mandantId || w.mandantId === "m-a")).toBe(true);

    // 6. qa-testausgang
    expect((await aufruf(qaHandler, `/api/qa/testausgang?raum=${RAUM_B}`, { token: tokenBetreiberA })).status).toBe(403);
    expect((await aufruf(qaHandler, "/api/qa/testausgang/test-eintrag", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { art: "mail", raum: RAUM_B, betreff: "Verboten" },
    })).status).toBe(403);
    expect((await aufruf(qaHandler, "/api/qa/testausgang/test-eintrag", {
      methode: "POST",
      token: tokenBetreiberA,
      rumpf: { art: "mail", betreff: "Erlaubt A", zweifaktor: codeBetreiberA() },
    })).status).toBe(201);
  });
});
