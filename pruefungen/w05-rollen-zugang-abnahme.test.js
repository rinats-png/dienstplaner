/* ==========================================================================
   W05 — AUTOMATISIERTE ABNAHMEPRÜFUNG: ROLLEN, ZUGANG & BETREIBERKONSOLE
   IDs: 02.06, 03.01, 03.07, 04.01, 04.03, 05.04, 08.01, 69

   Streng lokal, Wegwerfablage, keine Netzaufrufe, keine Kundendaten.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  BEKANNTE_ROLLEN,
  ROLLEN_VERGEBBAR,
  MATRIX,
  rolleBekannt,
  rolleVergebbar,
  sitzungsRolleBekannt,
  schreibumfang,
  bestandFuerRolle,
  zusammenfuehren,
} from "../server/lib/rechte.mjs";
import {
  ZIEL_ROLLE,
  betreiberAnmeldbar,
  auswerten,
  umstellungPlan,
  kollisionen,
  umstellen,
} from "../server/lib/kunde-abloesung.mjs";
import {
  ZWEIFAKTOR_ROLLEN,
  rollenPflicht,
  rollenPflichtUnerwartet,
  demoSitzung,
  rollenSitzungOhneFaktor,
} from "../server/lib/betreiber-zweifaktor.mjs";
import { ERSTEINRICHTUNG_ROLLEN } from "../server/lib/zugangscode-ersteinrichtung.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { mailbestaetigungModus } from "../server/lib/mailbestaetigung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const RAUM = "demo-w05-abnahme";
const ADMIN = "w05-test-verwalter-schluessel-9876543210";

let datenDir, zustandDir, store;
let datenHandler, einrichtenHandler, einladungHandler, einrichtungszugriffHandler, supportHandler, zustellungHandler;
let bestandMod, kontenMod, sitzungenMod, codesMod;
let nr = 0;

const ip = () => `10.55.${Math.floor(++nr / 250) % 250}.${(nr % 250) + 1}`;

async function call(handler, pathname, { method = "GET", token = null, body = undefined, origin = EIGEN, headers = {} } = {}) {
  const kopf = { host: WIRT, "x-forwarded-for": ip(), ...headers };
  if (origin !== null) kopf.origin = origin;
  if (token) kopf.authorization = `Bearer ${token}`;
  if (body !== undefined) kopf["content-type"] = "application/json";
  const resp = await handler(new Request(`${EIGEN}${pathname}`, {
    method,
    headers: kopf,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }), {});
  const text = await resp.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* kein JSON */ }
  return { status: resp.status, headers: resp.headers, text, json };
}

function testBestand() {
  return {
    version: 9,
    stand: 1,
    session: null,
    mandanten: [{
      id: "m-w05",
      name: "Synthetik GmbH",
      branche: "sicherheit",
      tarif: "basis",
      status: "aktiv",
      standorte: [{ id: "s1", name: "Nord" }],
      einheiten: [{ id: "e1", name: "Wache", standortId: "s1" }],
      dienstarten: [{ id: "F", name: "Früh" }],
      personen: [
        { id: "p-lt", vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", email: "lt@example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p-ma", vorname: "Max", nachname: "Mitarbeit", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", iban: "DE00TESTIBAN000000", notfallkontakt: "TEST-NOTFALL", email: "ma@example.invalid", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p-br", vorname: "Bea", nachname: "Rat", rolle: "betriebsrat", bereich: "ALLE", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      abwesenheiten: [{ id: "ab1", personId: "p-ma", art: "krank", von: "2026-12-01", bis: "2026-12-02", notiz: "TEST-KRANK-NOTIZ" }],
      abweichungen: {},
      anfragen: [],
      notrufe: [],
      nachrichten: [],
      dienstbuch: [],
    }],
  };
}

beforeAll(async () => {
  datenDir = await mkdtemp(path.join(tmpdir(), "centric-w05-daten-"));
  zustandDir = await mkdtemp(path.join(tmpdir(), "centric-w05-zustand-"));
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w05-rollen-abnahme-0123456789abcdef";
  process.env.CENTRIC_ADMIN = ADMIN;
  process.env.CENTRIC_DEMO = "true";
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;

  const { getStore } = await import("../server/lib/ablage.mjs");
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  store = getStore({ name: "centric", consistency: "strong" });
  bestandMod = await import("../server/lib/bestand.mjs");
  kontenMod = await import("../server/lib/konten.mjs");
  sitzungenMod = await import("../server/lib/sitzungen.mjs");
  codesMod = await import("../server/lib/codes.mjs");

  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  einrichtenHandler = (await import("../server/funktionen/einrichten.mjs")).default;
  einladungHandler = (await import("../server/funktionen/einladung.mjs")).default;
  einrichtungszugriffHandler = (await import("../server/funktionen/einrichtungszugriff.mjs")).default;
  supportHandler = (await import("../server/funktionen/supportzugriff.mjs")).default;
  zustellungHandler = (await import("../server/funktionen/zustellung.mjs")).default;

  await bestandMod.bestandSchreiben(store, RAUM, testBestand());
  await kontenMod.kontoSchreiben(store, "hash-demo-w05-leitung-0001", {
    name: "Demo Leitung",
    bestand: RAUM,
    rolle: "leitung",
    person: null,
    betrieb: 0,
    demo: true,
    id: "d-w05-leitung",
    gruppe: "Test",
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  await kontenMod.kontoSchreiben(store, codesMod.ablageSchluessel("W05-LEITUNG-CODE"), {
    name: "Echte Leitung",
    bestand: RAUM,
    mandantId: "m-w05",
    rolle: "leitung",
    person: "p-lt",
    betrieb: 0,
    demo: false,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  await kontenMod.kontoSchreiben(store, codesMod.ablageSchluessel("W05-MA-CODE"), {
    name: "Echter MA",
    bestand: RAUM,
    mandantId: "m-w05",
    rolle: "mitarbeiter",
    person: "p-ma",
    betrieb: 0,
    demo: false,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  await kontenMod.kontoSchreiben(store, codesMod.ablageSchluessel("W05-BETREIBER-CODE"), {
    name: "Betreiber Test",
    bestand: RAUM,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    demo: false,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
});

afterAll(async () => {
  delete process.env.CENTRIC_ADMIN;
  delete process.env.CENTRIC_DEMO;
  delete process.env.CENTRIC_MAILBESTAETIGUNG;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  await rm(datenDir, { recursive: true, force: true });
  await rm(zustandDir, { recursive: true, force: true });
});

async function tokenAnlegen(daten) {
  const { token } = await sitzungenMod.sitzungAnlegen({
    bestand: RAUM,
    mandantId: "m-w05",
    betrieb: 0,
    demo: false,
    ...daten,
  });
  return token;
}

describe("02.06 Öffentlicher Demozugang (Z6)", () => {
  it("liefert unter CENTRIC_DEMO=true nur öffentliche Metadaten ohne Hashes/Codes", async () => {
    const r = await call(datenHandler, "/api/demos", { method: "GET" });
    expect(r.status).toBe(200);
    expect(Array.isArray(r.json?.demos)).toBe(true);
    expect(r.json.demos.some((d) => d.id === "d-w05-leitung")).toBe(true);
    expect(r.text).not.toContain("hash-demo-w05-leitung-0001");
    expect(r.text).not.toContain("W05-LEITUNG-CODE");
  });

  it("öffnet eine Demo-Sitzung mit demo:true und ausdrücklicher Rolle leitung (nicht kunde)", async () => {
    const r = await call(datenHandler, "/api/demo", { method: "POST", body: { id: "d-w05-leitung" } });
    expect(r.status).toBe(200);
    expect(r.json?.token).toBeTruthy();
    expect(r.json?.demo).toBe(true);
    expect(r.json?.rolle).toBe("leitung");
    expect(r.json?.rolle).not.toBe("kunde");
    const blocked = await call(datenHandler, "/api/zugaenge", {
      method: "POST",
      token: r.json.token,
      body: { bestand: RAUM, eintraege: [{ name: "X", rolle: "mitarbeiter" }] },
    });
    expect(blocked.status).toBe(403);
  });

  it("sperrt POST /api/demo und leert GET /api/demos bei deaktiviertem Schalter", async () => {
    const vorher = process.env.CENTRIC_DEMO;
    process.env.CENTRIC_DEMO = "false";
    try {
      const list = await call(datenHandler, "/api/demos", { method: "GET" });
      expect(list.status).toBe(200);
      expect(list.json?.demos).toEqual([]);
      expect(list.headers.get("cache-control")).toBe("no-store");
      const open = await call(datenHandler, "/api/demo", { method: "POST", body: { id: "d-w05-leitung" } });
      expect(open.status).toBe(403);
    } finally {
      process.env.CENTRIC_DEMO = vorher;
    }
  });
});

describe("03.01 Bestätigung der E-Mail-Adresse (Z19)", () => {
  it("weist unauthentisierte Abfrage auf /zustellung/mailbestaetigung mit 401 ab", async () => {
    const r = await call(zustellungHandler, "/zustellung/mailbestaetigung", { method: "GET" });
    expect(r.status).toBe(401);
  });

  it("antwortet unter CENTRIC_MAILBESTAETIGUNG=angebot authentisiert mit 200 und schaltet unter aus auf 404", async () => {
    const tok = await tokenAnlegen({ rolle: "mitarbeiter", person: "p-ma", name: "MA" });
    expect(mailbestaetigungModus()).toBe("angebot");
    const r = await call(zustellungHandler, "/zustellung/mailbestaetigung", { method: "GET", token: tok });
    expect(r.status).toBe(200);

    const vorher = process.env.CENTRIC_MAILBESTAETIGUNG;
    process.env.CENTRIC_MAILBESTAETIGUNG = "aus";
    try {
      expect(mailbestaetigungModus()).toBe("aus");
      const aus = await call(zustellungHandler, "/zustellung/mailbestaetigung", { method: "GET", token: tok });
      expect(aus.status).toBe(404);
    } finally {
      process.env.CENTRIC_MAILBESTAETIGUNG = vorher;
    }
  });
});

describe("03.07 Einladungen & Zugangscodes verwalten (Z7/Z14)", () => {
  it("sichert /api/einladung/liste und /api/einladung/zugaenge fail-closed ab (401/405/403)", async () => {
    expect((await call(einladungHandler, "/api/einladung/liste", { method: "GET" })).status).toBe(405);
    expect((await call(einladungHandler, "/api/einladung/liste", { method: "POST", body: {} })).status).toBe(401);
    expect((await call(einladungHandler, "/api/einladung/zugaenge", { method: "POST", body: {} })).status).toBe(401);

    const fremd = await call(einladungHandler, "/api/einladung/liste", {
      method: "POST",
      origin: "https://fremd.example",
      body: {},
    });
    expect(fremd.status).toBe(403);

    const maTok = await tokenAnlegen({ rolle: "mitarbeiter", person: "p-ma", name: "MA" });
    expect((await call(einladungHandler, "/api/einladung/liste", { method: "POST", token: maTok, body: {} })).status).toBe(403);

    const ltTok = await tokenAnlegen({ rolle: "leitung", person: "p-lt", name: "LT" });
    const ok = await call(einladungHandler, "/api/einladung/liste", { method: "POST", token: ltTok, body: {} });
    expect(ok.status).toBe(200);
    expect(Array.isArray(ok.json?.einladungen)).toBe(true);
  });
});

describe("04.01 Betreiberkonsole & Zugänge (Z15)", () => {
  it("schützt /api/zugaenge (403) und /api/zugaenge-uebersicht (401/403) gegen Nicht-Betreiber", async () => {
    expect((await call(datenHandler, "/api/zugaenge-uebersicht", { method: "GET" })).status).toBe(401);
    expect((await call(datenHandler, "/api/zugaenge", { method: "POST", body: {} })).status).toBe(403);

    const ltTok = await tokenAnlegen({ rolle: "leitung", person: "p-lt", name: "LT" });
    expect((await call(datenHandler, "/api/zugaenge-uebersicht", { method: "GET", token: ltTok })).status).toBe(403);
    expect((await call(datenHandler, "/api/zugaenge", { method: "POST", token: ltTok, body: {} })).status).toBe(403);
  });

  it("trennt den Betreiber strikt von Personal- und Gesundheitsdaten", () => {
    expect(schreibumfang("betreiber")).toBe("betreiber");
    const sicht = bestandFuerRolle(testBestand(), { rolle: "betreiber", person: null, betrieb: 0 });
    const text = JSON.stringify(sicht);
    expect(text).not.toContain("DE00TESTIBAN000000");
    expect(text).not.toContain("TEST-NOTFALL");
    expect(text).not.toContain("TEST-KRANK-NOTIZ");
  });
});

describe("04.03 Einrichtungs- & Supportzugriff", () => {
  it("weist unauthentisierte und unberechtigte Aufrufe auf beiden Wegen ab", async () => {
    expect((await call(einrichtungszugriffHandler, "/api/einrichtungszugriff/liste", { method: "GET" })).status).toBe(401);
    expect((await call(supportHandler, "/api/support-freigabe", { method: "GET" })).status).toBe(401);

    const maTok = await tokenAnlegen({ rolle: "mitarbeiter", person: "p-ma", name: "MA" });
    expect((await call(einrichtungszugriffHandler, "/api/einrichtungszugriff/liste", { method: "GET", token: maTok })).status).toBe(403);
    expect((await call(supportHandler, "/api/support-freigabe", { method: "GET", token: maTok })).status).toBe(403);

    const btTok = await tokenAnlegen({ rolle: "betreiber", person: null, name: "BT" });
    expect((await call(supportHandler, "/api/support-freigabe", { method: "GET", token: btTok })).status).toBe(403);

    const ltOhne2fa = await tokenAnlegen({ rolle: "leitung", person: "p-lt", name: "LT", zweifaktor: false });
    const ohne2fa = await call(supportHandler, "/api/support-freigabe", { method: "GET", token: ltOhne2fa });
    expect(ohne2fa.status).toBe(403);
    expect(ohne2fa.json?.code).toBe("ZWEIFAKTOR_PFLICHT");
  });
});

describe("05.04 Verwalterschlüssel & Umgebungsbericht (Z12/Z13/B9/B10)", () => {
  it("sichert /einrichten/umgebung mit 401 (und schreibende /einrichten-Wege gegen fremde Herkunft mit 403) und liefert authentisiert nur Ja/Nein ohne Geheimwerte", async () => {
    expect((await call(einrichtenHandler, "/einrichten/umgebung", { method: "GET" })).status).toBe(401);
    expect((await call(einrichtenHandler, "/einrichten", { method: "POST", origin: "https://fremd.example", body: {} })).status).toBe(403);

    const ok = await call(einrichtenHandler, "/einrichten/umgebung", {
      method: "GET",
      headers: { authorization: `Bearer ${ADMIN}` },
    });
    expect(ok.status).toBe(200);
    expect(ok.json?.umgebung).toBeTruthy();
    expect(ok.text).not.toContain(ADMIN);
    expect(ok.text).not.toContain(process.env.CENTRIC_PFEFFER);
  });
});

describe("08.01 Rollenmodell, Rechtematrix & kunde-Ablösung", () => {
  it("verweigert die Vergabe von kunde und fehlenden Rollen sowohl im Kern als auch an /einrichten", async () => {
    expect([...ROLLEN_VERGEBBAR].sort()).toEqual(["betreiber", "betriebsrat", "leitung", "mitarbeiter", "planer", "subplaner"]);
    expect(rolleVergebbar("kunde")).toBe(false);
    expect(rolleVergebbar(undefined)).toBe(false);
    expect(sitzungsRolleBekannt(undefined)).toBe(false);
    expect(rolleBekannt("kunde")).toBe(true);
    expect([...BEKANNTE_ROLLEN]).toContain("kunde");
    expect([...MATRIX.kunde].sort()).toEqual(MATRIX.leitung.filter((r) => r !== "plan.publish").sort());
    expect(schreibumfang("kunde")).toBe(schreibumfang("leitung"));

    const rKunde = await call(einrichtenHandler, "/einrichten", {
      method: "POST",
      body: { verwaltung: ADMIN, name: "Alt", bestand: RAUM, rolle: "kunde" },
    });
    expect(rKunde.status).toBe(400);
    expect(rKunde.json?.fehler).toContain("kunde");

    const rOhne = await call(einrichtenHandler, "/einrichten", {
      method: "POST",
      body: { verwaltung: ADMIN, name: "Leer", bestand: RAUM },
    });
    expect(rOhne.status).toBe(400);
    expect(bestandFuerRolle(testBestand(), { rolle: "unbekannt", person: "p-ma", betrieb: 0 })).toBeNull();
    expect(zusammenfuehren(testBestand(), testBestand(), { rolle: "unbekannt", person: "p-ma", betrieb: 0 })).toBeNull();
  });

  it("stellt mit kunde-abloesung.mjs und werkzeug/kunde-abloesen.mjs nur aktive Demo-kunde-Konten auf leitung um", async () => {
    expect(ZIEL_ROLLE).toBe("leitung");
    const sample = {
      "hash-betr-11111111": { name: "Betreiber", rolle: "betreiber", bestand: "demo-x", betrieb: 0, demo: false },
      "hash-demo-22222222": { name: "Demo 1", rolle: "kunde", bestand: "demo-x", betrieb: 0, mandantId: "m1", demo: true },
      "hash-demo-33333333": { name: "Demo Kollision", rolle: "kunde", bestand: "demo-y", betrieb: 0, mandantId: "m2", demo: true },
      "hash-leit-44444444": { name: "Leitung Y", rolle: "leitung", bestand: "demo-y", betrieb: 0, mandantId: "m2", demo: true },
      "hash-real-55555555": { name: "Alt nicht Demo", rolle: "kunde", bestand: "real-z", betrieb: 0, demo: false },
      "hash-ohne-66666666": { name: "Ohne Rolle", bestand: "real-z", betrieb: 0, demo: false },
    };
    expect(betreiberAnmeldbar(sample["hash-betr-11111111"])).toBe(true);
    expect(betreiberAnmeldbar({ ...sample["hash-betr-11111111"], gesperrt: true })).toBe(false);
    expect(betreiberAnmeldbar({ ...sample["hash-betr-11111111"], laeuftAb: "2020-01-01T00:00:00.000Z" })).toBe(false);

    const bericht = auswerten(sample);
    expect(bericht.gesamt).toBe(6);
    expect(bericht.kundeDemo).toHaveLength(2);
    expect(bericht.kundeSonst).toHaveLength(1);
    expect(bericht.ohneRolle).toHaveLength(1);
    expect(JSON.stringify(bericht)).not.toContain("hash-betr-11111111");
    expect(kollisionen(sample).map((x) => x.kennung)).toEqual(["33333333"]);
    expect(umstellungPlan(sample).map((x) => x.hash)).toEqual(["hash-demo-22222222"]);

    const dry = await umstellen(sample, { ausfuehren: false, schreiben: async () => { throw new Error("darf nicht schreiben"); } });
    expect(dry).toMatchObject({ ausgefuehrt: false, geplant: 1, kennungen: ["22222222"] });

    // Werkzeug-Durchlauf auf isolierter Wegwerfablage
    const toolDir = await mkdtemp(path.join(tmpdir(), "centric-w05-abloese-"));
    try {
      const prevDaten = process.env.CENTRIC_DATEN;
      process.env.CENTRIC_DATEN = toolDir;
      try {
        const { getStore } = await import("../server/lib/ablage.mjs");
        const toolStore = getStore({ name: "centric", consistency: "strong" });
        for (const [h, k] of Object.entries(sample)) await kontenMod.kontoSchreiben(toolStore, h, k);

        const env = { ...process.env, CENTRIC_DATEN: toolDir, CENTRIC_ABLAGE: "dateien" };
        const script = path.join(WURZEL, "werkzeug", "kunde-abloesen.mjs");
        const rDry = spawnSync(process.execPath, [script], { env, encoding: "utf8", timeout: 20_000 });
        expect(rDry.status).toBe(0);
        expect(rDry.stdout).toMatch(/Trockenlauf: 1 würden umgestellt/);
        expect(rDry.stdout).toMatch(/Kollision \(1/);

        const rExec = spawnSync(process.execPath, [script, "--ausfuehren"], { env, encoding: "utf8", timeout: 20_000 });
        expect(rExec.status).toBe(0);
        expect(rExec.stdout).toMatch(/UMGESTELLT: 1/);
        expect(rExec.stdout).toMatch(/Betreiberzugang unverändert/);

        const nachher = await kontenMod.alleKonten(toolStore);
        expect(nachher["hash-demo-22222222"]).toMatchObject({ rolle: "leitung", demo: true, rolleVorher: "kunde" });
        expect(nachher["hash-demo-33333333"].rolle).toBe("kunde");
        expect(nachher["hash-betr-11111111"]).toEqual(sample["hash-betr-11111111"]);
        expect(nachher["hash-real-55555555"]).toEqual(sample["hash-real-55555555"]);
        expect(nachher["hash-ohne-66666666"]).toEqual(sample["hash-ohne-66666666"]);

        const rAgain = spawnSync(process.execPath, [script, "--ausfuehren"], { env, encoding: "utf8", timeout: 20_000 });
        expect(rAgain.status).toBe(0);
        expect(rAgain.stdout).toMatch(/UMGESTELLT: 0/);
      } finally {
        process.env.CENTRIC_DATEN = prevDaten;
      }
    } finally {
      await rm(toolDir, { recursive: true, force: true });
    }
  });
});

describe("69 Zwei-Faktor-Authentisierung (TOTP RFC 6238)", () => {
  it("erzwingt konsistente Faktor-Rollen, strikten Schalterwert „1“ und deterministische 6-stellige TOTP-Codes", async () => {
    expect([...ZWEIFAKTOR_ROLLEN]).toEqual([...ERSTEINRICHTUNG_ROLLEN]);
    expect(rollenPflicht({})).toBe(false);
    expect(rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "true" })).toBe(false);
    expect(rollenPflichtUnerwartet({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "true" })).toBe(true);
    expect(rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1" })).toBe(true);
    expect(rollenPflichtUnerwartet({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1" })).toBe(false);

    const code = hotp(base32Dekodieren("JBSWY3DPEHPK3PXP"), schrittZu(Date.UTC(2026, 11, 25, 6, 0, 0)));
    expect(code).toMatch(/^\d{6}$/);

    expect(demoSitzung({ demo: true, bestand: "demo-test" })).toBe(true);
    expect(demoSitzung({ demo: true, bestand: "real-kunde" })).toBe(false);
    expect(rollenSitzungOhneFaktor({ rolle: "leitung", bestand: "real-kunde", zweifaktor: false }, "leitung", { CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1" })).toBe(true);
    expect(rollenSitzungOhneFaktor({ rolle: "leitung", bestand: "demo-test", demo: true, zweifaktor: false }, "leitung", { CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1" })).toBe(false);

    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    try {
      // Leitung ohne 2FA wird bereits in arbeitssitzungLesen beendet (401).
      const ltTok = await tokenAnlegen({ rolle: "leitung", person: "p-lt", name: "LT", demo: false, zweifaktor: false });
      const resLt = await call(einladungHandler, "/api/einladung/liste", { method: "POST", token: ltTok, body: {} });
      expect(resLt.status).toBe(401);

      // M1-Hochstufung: als Mitarbeiter ohne Faktor angelegt, wirksame Rolle im Bestand ist Leitung -> 401 neu-anmelden.
      const escTok = await tokenAnlegen({ rolle: "mitarbeiter", person: "p-lt", name: "LT", demo: false, zweifaktor: false });
      const resEsc = await call(einladungHandler, "/api/einladung/liste", { method: "POST", token: escTok, body: {} });
      expect(resEsc.status).toBe(401);
      expect(resEsc.json?.zweifaktor).toBe("neu-anmelden");
    } finally {
      delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    }
  });
});
