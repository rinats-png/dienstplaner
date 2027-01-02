/* ==========================================================================
   W30-W12b — NEGATIVTESTS FÜR QA-RAUM-WÄCHTER, s.support-PARITÄT UND
   EXPLIZITE BETREIBER-2FA-PRÜFUNG

   Ausschließlich synthetische Testdaten (0 echte Konten, 0 VPS-Zugriff).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RAUM_A = "qa-w12b-a";
const RAUM_B = "qa-w12b-b";
const SHARED_ID = "m-shared";

let wurzel, zustand, store, B, sitzungAnlegen, einladungenLib;
let pvHandler, gkHandler, supHandler, rabHandler, twHandler, ezHandler, dmHandler, impHandler, einlHandler, kalHandler, zusHandler, rmHandler;
let btQaToken, btGlobalToken, ltToken, ltSupToken, ltIntToken, ltPlToken, btSupToken, btNo2faToken;
let btQaKonto;
let nr = 0;

function mandant(id, name) {
  return {
    id,
    name,
    branche: "pflege",
    tarif: "basis",
    preisversion: "2026-12-19",
    standorte: [{ id: "s1", name: "S1" }],
    einheiten: [{ id: "e1", name: "E1", versatz: 0, standortId: "s1" }],
    personen: [
      {
        id: `${id}-l1`,
        vorname: "Test",
        nachname: "Leitung",
        rolle: "leitung",
        einheitId: "e1",
        status: "aktiv",
        eintritt: "2025-01-01",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
        wochenstunden: 40,
      },
    ],
    plan: {},
    schichtmodelle: [],
  };
}

async function call(handler, pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.12.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  if (methode !== "GET" && rumpf !== undefined) headers["content-type"] = "application/json";
  const res = await handler(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" || rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }),
    }),
    {},
  );
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { json = {}; }
  return { status: res.status, json, text };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w12b-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w12b-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w12b-qa-support-0123456789abcdef";
  delete process.env.CENTRIC_QA_MODUS;
  delete process.env.CENTRIC_IMPORT_AKTIV;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  einladungenLib = await import("../server/lib/einladungen.mjs");
  const K = await import("../server/lib/konten.mjs");

  pvHandler = (await import("../server/funktionen/preisverwaltung.mjs")).default;
  gkHandler = (await import("../server/funktionen/grosskunden.mjs")).default;
  supHandler = (await import("../server/funktionen/supportzugriff.mjs")).default;
  rabHandler = (await import("../server/funktionen/rabatte.mjs")).default;
  twHandler = (await import("../server/funktionen/tarifwechsel.mjs")).default;
  ezHandler = (await import("../server/funktionen/einrichtungszugriff.mjs")).default;
  dmHandler = (await import("../server/funktionen/dienstmodell.mjs")).default;
  impHandler = (await import("../server/funktionen/import.mjs")).default;
  einlHandler = (await import("../server/funktionen/einladung.mjs")).default;
  kalHandler = (await import("../server/funktionen/kalender.mjs")).default;
  zusHandler = (await import("../server/funktionen/zustellung.mjs")).default;
  rmHandler = (await import("../server/funktionen/rueckmeldung.mjs")).default;

  await B.bestandSchreiben(store, RAUM_A, { mandanten: [mandant("m-a", "Betrieb A"), mandant(SHARED_ID, "Shared A")] }, { durch: "Setup" });
  await B.bestandSchreiben(store, RAUM_B, { mandanten: [mandant("m-b", "Betrieb B"), mandant(SHARED_ID, "Shared B")] }, { durch: "Setup" });
  await store.setJSON("selbststarts", [{ raum: RAUM_B, name: "Betrieb B" }]);

  btQaKonto = "w12b-bt-qa-konto";
  await K.kontoSchreiben(store, btQaKonto, {
    bestand: RAUM_A, name: "QA Betreiber A", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  await K.kontoSchreiben(store, "w12b-bt-global", {
    bestand: null, name: "Global Betreiber", rolle: "betreiber", person: null, betrieb: null, mandantId: null,
    angelegt: "2026-01-01T00:00:00.000Z",
  });

  btQaToken = (await sitzungAnlegen({ bestand: RAUM_A, name: "QA Betreiber A", rolle: "betreiber", person: null, betrieb: null, mandantId: null, einheit: null, konto: btQaKonto, zweifaktor: true }, 3600_000)).token;
  btGlobalToken = (await sitzungAnlegen({ bestand: null, name: "Global Betreiber", rolle: "betreiber", person: null, betrieb: null, mandantId: null, einheit: null, konto: "w12b-bt-global", zweifaktor: true }, 3600_000)).token;
  btSupToken = (await sitzungAnlegen({ bestand: RAUM_A, name: "BT Support", rolle: "betreiber", person: null, betrieb: null, mandantId: null, einheit: null, konto: btQaKonto, zweifaktor: true, support: true }, 3600_000)).token;
  btNo2faToken = (await sitzungAnlegen({ bestand: RAUM_A, name: "BT ohne 2FA", rolle: "betreiber", person: null, betrieb: null, mandantId: null, einheit: null, konto: btQaKonto, zweifaktor: false }, 3600_000)).token;

  ltToken = (await sitzungAnlegen({ bestand: RAUM_A, name: "Leitung A", rolle: "leitung", person: "m-a-l1", betrieb: 0, mandantId: "m-a", einheit: "e1", konto: "w12b-lt-a", zweifaktor: true }, 3600_000)).token;
  ltSupToken = (await sitzungAnlegen({ bestand: RAUM_A, name: "Leitung Support", rolle: "leitung", person: "m-a-l1", betrieb: 0, mandantId: "m-a", einheit: "e1", konto: "w12b-lt-a", zweifaktor: true, support: true }, 3600_000)).token;
  ltIntToken = (await sitzungAnlegen({ bestand: RAUM_A, name: "Leitung Intel", rolle: "leitung", person: "m-a-l1", betrieb: 0, mandantId: "m-a", einheit: "e1", konto: "w12b-lt-a", zweifaktor: true, intelligence: true }, 3600_000)).token;
  ltPlToken = (await sitzungAnlegen({ bestand: RAUM_A, name: "Leitung Platz", rolle: "leitung", person: "m-a-l1", betrieb: 0, mandantId: "m-a", einheit: "e1", konto: "w12b-lt-a", zweifaktor: true, platzhalter: true }, 3600_000)).token;
}, 60_000);

afterEach(() => {
  delete process.env.CENTRIC_QA_MODUS;
  delete process.env.CENTRIC_IMPORT_AKTIV;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
});

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("W12b — qaBetreiberRaum auf preisverwaltung, grosskunden, supportzugriff", () => {
  it("preisverwaltung sperrt globale Versionen/Staffeln und filtert uebersicht (versionen/entwuerfe/historie)", async () => {
    await store.setJSON("preisverwaltung:versionen", { "2027-06-01": { id: "2027-06-01", status: "entwurf", aenderungsgrund: "SECRET-GLOBAL-ENTWURF" } });
    await store.setJSON("preisverwaltung:historie", [
      { zeit: "2026-12-20T00:00:00Z", aktion: "global-publish", beschreibung: "SECRET-GLOBAL-HIST" },
      { zeit: "2026-12-20T01:00:00Z", aktion: "override", raum: RAUM_B, mandantId: "m-b", beschreibung: "SECRET-B-HIST" },
      { zeit: "2026-12-20T02:00:00Z", aktion: "override", raum: RAUM_A, mandantId: "m-a", beschreibung: "EIGEN-A-HIST" },
    ]);

    process.env.CENTRIC_QA_MODUS = "1";
    const sperren = [
      ["POST", "/api/preisverwaltung/versionen", { id: "2027-09-01", aenderungsgrund: "QA Versuch" }],
      ["PUT", "/api/preisverwaltung/versionen", { id: "2027-06-01", aenderungsgrund: "QA Edit" }],
      ["POST", "/api/preisverwaltung/versionen/status", { versionId: "2027-06-01", zielStatus: "pruefung" }],
      ["POST", "/api/preisverwaltung/versionen/veroeffentlichen", { versionId: "2027-06-01" }],
      ["GET", "/api/preisverwaltung/staffeln", undefined],
      ["POST", "/api/preisverwaltung/staffeln", { staffeln: [] }],
    ];
    for (const [methode, pfad, rumpf] of sperren) {
      const r = await call(pvHandler, pfad, { methode, token: btQaToken, rumpf });
      expect(r.status, `${methode} ${pfad}`).toBe(403);
      expect(r.json?.code, `${methode} ${pfad}`).toBe("QA_RAUM_VERWEIGERT");
    }

    const ueb = await call(pvHandler, "/api/preisverwaltung/uebersicht", { token: btQaToken });
    expect(ueb.status).toBe(200);
    expect(ueb.json.versionen).toEqual([]);
    expect(ueb.json.entwuerfe).toEqual([]);
    expect(ueb.json.historie.map((h) => h.beschreibung)).toEqual(["EIGEN-A-HIST"]);
    expect(ueb.text).not.toContain("SECRET-GLOBAL-ENTWURF");
    expect(ueb.text).not.toContain("SECRET-GLOBAL-HIST");
    expect(ueb.text).not.toContain("SECRET-B-HIST");

    // Regulärer Betrieb bleibt unverändert
    delete process.env.CENTRIC_QA_MODUS;
    const globalStaffeln = await call(pvHandler, "/api/preisverwaltung/staffeln", { token: btGlobalToken });
    expect([200, 404]).toContain(globalStaffeln.status);
    const globalUeb = await call(pvHandler, "/api/preisverwaltung/uebersicht", { token: btGlobalToken });
    expect(globalUeb.status).toBe(200);
    expect(globalUeb.json.historie.length).toBe(3);
  });

  it("grosskunden sperrt globale preisliste im QA-Modus und isoliert wiedervorlagen per raum inkl. mandantId-Kollision", async () => {
    await store.setJSON("grosskunden:preisliste", {
      items: [{ id: "pl-1", name: "SECRET-GLOBAL-PL", kategorie: "sonstiges", preis: 99, aktiv: true }],
      versionen: [],
    });
    await store.setJSON("grosskunden:wiedervorlagen", {
      items: [
        { id: "wv-kollision-b", titel: "KOLLISION-B", faelligAm: "2027-01-10", erledigt: false, mandantId: SHARED_ID, raum: RAUM_B },
        { id: "wv-kollision-alt", titel: "KOLLISION-ALT", faelligAm: "2027-01-10", erledigt: false, mandantId: SHARED_ID },
        { id: "wv-eigen-legacy", titel: "EIGEN-A-LEGACY", faelligAm: "2027-01-10", erledigt: false, mandantId: "m-a" },
      ],
    });

    process.env.CENTRIC_QA_MODUS = "1";
    for (const [methode, pfad, rumpf] of [
      ["GET", "/api/grosskunden/preisliste", undefined],
      ["POST", "/api/grosskunden/preisliste", { name: "QA Hack", kategorie: "sonstiges", preis: 1 }],
      ["PUT", "/api/grosskunden/preisliste", { id: "pl-1", name: "QA Edit", kategorie: "sonstiges", preis: 1 }],
      ["DELETE", "/api/grosskunden/preisliste?id=pl-1", undefined],
    ]) {
      const r = await call(gkHandler, pfad, { methode, token: btQaToken, rumpf });
      expect(r.status, `${methode} ${pfad}`).toBe(403);
      expect(r.json?.code, `${methode} ${pfad}`).toBe("QA_RAUM_VERWEIGERT");
    }

    const gk = await call(gkHandler, "/api/grosskunden", { token: btQaToken });
    expect(gk.status).toBe(200);
    expect(gk.json.kpi.preislistePositionen).toBe(0);
    expect(gk.json.kpi.offeneWiedervorlagen).toBe(1);

    const wvGet = await call(gkHandler, "/api/grosskunden/wiedervorlagen", { token: btQaToken });
    expect(wvGet.status).toBe(200);
    expect(wvGet.json.items.map((w) => w.id)).toEqual(["wv-eigen-legacy"]);

    // Fremder Raum auf POST -> 403 QA_RAUM_VERWEIGERT
    const wvPostFremd = await call(gkHandler, "/api/grosskunden/wiedervorlagen", {
      methode: "POST",
      token: btQaToken,
      rumpf: { titel: "Fremdraum", faelligAm: "2027-01-20", mandantId: SHARED_ID, raum: RAUM_B },
    });
    expect(wvPostFremd.status).toBe(403);
    expect(wvPostFremd.json?.code).toBe("QA_RAUM_VERWEIGERT");

    // Eigener Raum speichert raum verbindlich
    const wvPostOk = await call(gkHandler, "/api/grosskunden/wiedervorlagen", {
      methode: "POST",
      token: btQaToken,
      rumpf: { titel: "Eigen Shared A", faelligAm: "2027-01-20", mandantId: SHARED_ID },
    });
    expect(wvPostOk.status).toBe(201);
    expect(wvPostOk.json.eintrag.raum).toBe(RAUM_A);

    // PUT / DELETE auf kollidierende fremde bzw. mehrdeutige Alt-WV -> 403
    expect((await call(gkHandler, "/api/grosskunden/wiedervorlagen", {
      methode: "PUT", token: btQaToken, rumpf: { id: "wv-kollision-b", erledigt: true },
    })).status).toBe(403);
    expect((await call(gkHandler, "/api/grosskunden/wiedervorlagen", {
      methode: "PUT", token: btQaToken, rumpf: { id: "wv-kollision-alt", erledigt: true },
    })).status).toBe(403);
    expect((await call(gkHandler, "/api/grosskunden/wiedervorlagen?id=wv-kollision-b", {
      methode: "DELETE", token: btQaToken,
    })).status).toBe(403);
    expect((await call(gkHandler, "/api/grosskunden/wiedervorlagen?id=wv-kollision-alt", {
      methode: "DELETE", token: btQaToken,
    })).status).toBe(403);
  });

  it("supportzugriff: Handler weist fremden QA-Raum explizit mit 403 QA_RAUM_VERWEIGERT ab", async () => {
    process.env.CENTRIC_QA_MODUS = "1";
    const r = await call(supHandler, `/api/support-einsicht?raum=${RAUM_B}&mandantId=m-b&grantId=sg-000000000000000000000000`, {
      token: btQaToken,
    });
    expect(r.status).toBe(403);
    expect(r.json?.code).toBe("QA_RAUM_VERWEIGERT");
  });
});

describe("W12b — s.support === true und Sonderzugangs-Parität", () => {
  it("sperrt support-Sitzungen auf allen gehärteten Betreiber- und Kunden-Endpunkten mit 403", async () => {
    process.env.CENTRIC_IMPORT_AKTIV = "true";

    const checks = [
      [pvHandler, "/api/preisverwaltung/uebersicht", "GET", btSupToken],
      [pvHandler, "/api/preisverwaltung/staffeln", "GET", btSupToken],
      [pvHandler, "/api/preisverwaltung/overrides?raum=qa-w12b-a&mandantId=m-a", "GET", ltSupToken],
      [pvHandler, "/api/preisverwaltung/wachstumsschutz", "GET", ltSupToken],
      [gkHandler, "/api/grosskunden", "GET", btSupToken],
      [gkHandler, "/api/grosskunden/preisliste", "GET", btSupToken],
      [gkHandler, "/api/grosskunden/wiedervorlagen", "GET", btSupToken],
      [rabHandler, "/api/rabatte", "GET", btSupToken],
      [rabHandler, "/api/rabatte", "GET", ltSupToken],
      [twHandler, "/api/tarifwechsel/status", "GET", btSupToken],
      [twHandler, "/api/tarifwechsel/status", "GET", ltSupToken],
      [ezHandler, "/api/einrichtungszugriff/liste", "GET", btSupToken],
      [ezHandler, "/api/einrichtungszugriff/liste", "GET", ltSupToken],
      [supHandler, "/api/support-freigabe", "GET", ltSupToken],
      [supHandler, "/api/support-freigabe/widerrufen", "POST", ltSupToken, { grantId: "sg-000000000000000000000000" }],
      [supHandler, `/api/support-einsicht?raum=${RAUM_A}&mandantId=m-a&grantId=sg-000000000000000000000000`, "GET", btSupToken],
      [dmHandler, "/api/dienstmodell/vergleichen", "POST", btSupToken, {}],
      [dmHandler, "/api/dienstmodell/vergleichen", "POST", ltSupToken, {}],
      [impHandler, "/api/import/verwerfen", "POST", ltSupToken, { vorgang: "x" }],
      [einlHandler, "/api/einladung/liste", "POST", ltSupToken, {}],
      [kalHandler, "/kalender/einrichten", "POST", ltSupToken, {}],
      [zusHandler, "/zustellung/schluessel", "GET", ltSupToken],
      [zusHandler, "/zustellung/senden", "POST", ltSupToken, { nachrichten: ["n1"] }],
    ];
    for (const [handler, pfad, methode, token, rumpf] of checks) {
      const r = await call(handler, pfad, { methode, token, rumpf });
      expect(r.status, `${methode} ${pfad}`).toBe(403);
    }

    // abmelden auf /zustellung/abmelden bleibt für Geräteabmeldung erreichbar
    const abm = await call(zusHandler, "/zustellung/abmelden", { methode: "POST", token: ltSupToken, rumpf: {} });
    expect(abm.status).toBe(200);
  });

  it("sperrt intelligence, platzhalter und nurSicherung in einladungen, kalender und zustellung", async () => {
    const bestand = (await B.bestandLesenStreng(store, RAUM_A)).bestand;
    for (const flag of [{ support: true }, { intelligence: true }, { platzhalter: true }]) {
      const res = einladungenLib.einladungRechtePruefen(
        { bestand: RAUM_A, rolle: "leitung", person: "m-a-l1", mandantId: "m-a", ...flag },
        bestand,
      );
      expect(res.ok).toBe(false);
      expect(res.status).toBe(403);
    }

    for (const tok of [ltIntToken, ltPlToken]) {
      expect((await call(einlHandler, "/api/einladung/liste", { methode: "POST", token: tok, rumpf: {} })).status).toBe(403);
      expect((await call(kalHandler, "/kalender/einrichten", { methode: "POST", token: tok, rumpf: {} })).status).toBe(403);
      expect((await call(zusHandler, "/zustellung/schluessel", { token: tok })).status).toBe(403);
    }

    const { createHash } = await import("node:crypto");
    const { sitzungsSpeicher } = await import("../server/lib/sitzungen.mjs");
    const skRoh = "sk-w12b-test-sicherungsschluessel-0123456789";
    const skId = createHash("sha256").update(skRoh).digest("hex");
    await sitzungsSpeicher().setJSON(`sk:${skId}`, {
      bestand: RAUM_A, name: "Sicherung", rolle: "leitung", person: "m-a-l1", betrieb: 0, mandantId: "m-a", bis: Date.now() + 3600_000, // zeit-ok: relativer Ablauf (+1h), nicht kalendertagsabhängig
    });
    expect((await call(kalHandler, "/kalender/einrichten", { methode: "POST", token: skRoh, rumpf: {} })).status).toBe(401);
    expect((await call(zusHandler, "/zustellung/schluessel", { token: skRoh })).status).toBe(401);
  });

  it("rueckmeldung: Betreibersitzung ohne 2FA wird unter aktiver Pflicht mit 401 abgewiesen (und beendet)", async () => {
    process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
    const r = await call(rmHandler, "/api/rueckmeldungen", { token: btNo2faToken });
    expect(r.status).toBe(401);
    const r2 = await call(rmHandler, "/api/rueckmeldungen", { token: btNo2faToken });
    expect(r2.status).toBe(401);
  });

  it("reguläre Leitung behält Zugriff auf /kalender/einrichten und /zustellung/schluessel (smoke)", async () => {
    const k = await call(kalHandler, "/kalender/einrichten", { methode: "POST", token: ltToken, rumpf: {} });
    expect([200, 403]).toContain(k.status);
    // Wenn 403, darf es nur wegen fehlender feedHerkunft sein — nie „Keine Berechtigung.“
    if (k.status === 403) expect(k.json.fehler).not.toBe("Keine Berechtigung.");
    const z = await call(zusHandler, "/zustellung/schluessel", { token: ltToken });
    expect(z.status).toBe(200);
  });
});
