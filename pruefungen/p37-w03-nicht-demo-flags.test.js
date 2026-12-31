/* ==========================================================================
   P37-W03 — Authentifizierte Nicht-Demo-Integration (08.02, 20.01, 20.03, 22.02)

   Prüft am echten lokalen daten.mjs-Handler (mit aktiven Produktionsschaltern
   CENTRIC_LEITSTAND_HINWEISE=true, CENTRIC_EINSATZ_AUSWERTUNG=true,
   CENTRIC_ALTPLAN_VORSCHAU=true, CENTRIC_BR_GELTUNG_SERVER=true,
   CENTRIC_VERTRETUNG_ART=true):
     - 08.02: Nicht-Demo-BR (mit person) -> GET /api/br-auswertung 200 ohne
              echte Personen-IDs/-Namen, GET /api/bestand setzt brGeltungServer
              und sichtVertretungArt; Nicht-Demo-BR ohne person/einheit ->
              fail-closed 403 BR_GELTUNG_UNKLAR; Mitarbeiter & Demo-Leitung-
              Rollentoken -> 403 (Rollen-Guard daten.mjs:2940, kein s.demo-Check).
     - 20.03 & 22.02: Nicht-Demo-Leitung (mit person != null) erhält alle vier
              Kennzeichen (leitstandHinweise, einsatzAuswertung, einsatzNachweis,
              altplanVorschau); Leitung ohne person verliert die drei person-
              gebundenen Flags; Mitarbeiter erhält nur einsatzNachweis; BR
              erhält kein einsatzNachweis; Demo-Sitzung erhält keines der vier
              (s.demo !== true Guard bleibt intakt).
     - 20.01: planerRechte({ zugangRolle: "leitung" }, { demo: false }).anheften
              === true, bei demo: true === false.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { demobestand } from "../src/lib/fachlogik.js";
import { planerRechte } from "../src/lib/planer-oberflaeche.js";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";

const STICHTAG = "2026-12-26";
const WIRT = "p37w03.example.test";

describe("P37-W03 — Nicht-Demo-Flags & BR-Auswertung (08.02, 20.01, 20.03, 22.02)", () => {
  let wurzel;
  let laden;
  let daten;
  let auswertungenVergessen;
  let basis;
  let nr = 0;
  const alt = {};

  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        "x-forwarded-for": `10.37.3.${nr}`,
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(methode === "GET" || !rumpf ? {} : { body: JSON.stringify(rumpf) }),
    }), {});
    return { httpStatus: res.status, ...(await res.json().catch(() => ({}))) };
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${STICHTAG}T10:00:00.000Z`));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p37-w03-"));
    const envNeu = {
      CENTRIC_DATEN: wurzel,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-p37w03-0123456789",
      CENTRIC_DEMO: "true",
      CENTRIC_LEITSTAND_HINWEISE: "true",
      CENTRIC_EINSATZ_AUSWERTUNG: "true",
      CENTRIC_ALTPLAN_VORSCHAU: "true",
      CENTRIC_BR_GELTUNG_SERVER: "true",
      CENTRIC_VERTRETUNG_ART: "true",
    };
    for (const k of Object.keys(envNeu)) alt[k] = process.env[k];
    Object.assign(process.env, envNeu);

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ auswertungenVergessen } = await import("../server/lib/br-auswertung.mjs"));
    const B = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");

    basis = demobestand();
    basis.mandanten[0].einstellungen = { ...(basis.mandanten[0].einstellungen || {}), ...einsatzOptInEinstellungen() };
    await B.bestandSchreiben(laden(), "p37-echt", basis, { durch: "Setup" });
    await B.bestandSchreiben(laden(), "demo-p37", basis, { durch: "Setup" });

    const m0 = basis.mandanten[0];
    const lt = m0.personen.find((p) => p.rolle === "leitung");
    const br = m0.personen.find((p) => p.rolle === "betriebsrat");
    const ma = m0.personen.find((p) => p.rolle === "mitarbeiter");
    expect(lt && br && ma).toBeTruthy();

    await kontoSchreiben(laden(), ablageSchluessel("P37W-LT00-0001"), {
      name: "Echt Leitung", bestand: "p37-echt", demo: false,
      rolle: "leitung", person: lt.id, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    await kontoSchreiben(laden(), ablageSchluessel("P37W-LTNP-0005"), {
      name: "Echt Leitung Ohne Person", bestand: "p37-echt", demo: false,
      rolle: "leitung", person: null, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    await kontoSchreiben(laden(), ablageSchluessel("P37W-BR00-0002"), {
      name: "Echt Betriebsrat", bestand: "p37-echt", demo: false,
      rolle: "betriebsrat", person: br.id, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    await kontoSchreiben(laden(), ablageSchluessel("P37W-BRNP-0004"), {
      name: "Echt Betriebsrat Ohne Person", bestand: "p37-echt", demo: false,
      rolle: "betriebsrat", person: null, einheit: null, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    await kontoSchreiben(laden(), ablageSchluessel("P37W-MA00-0003"), {
      name: "Echt Mitarbeit", bestand: "p37-echt", demo: false,
      rolle: "mitarbeiter", person: ma.id, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
    await kontoSchreiben(laden(), "p37w03-demo-lt", {
      id: "demo-p37-lt", demo: true, name: "Demo Leitung", bestand: "demo-p37",
      rolle: "leitung", person: lt.id, betrieb: 0, mandantId: m0.id,
      angelegt: `${STICHTAG}T08:00:00.000Z`,
    });
  }, 120000);

  afterAll(async () => {
    vi.useRealTimers();
    if (typeof auswertungenVergessen === "function") auswertungenVergessen();
    for (const [k, v] of Object.entries(alt)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("08.02: BR-Geltung, sichtVertretungArt, PII-freie Aggregate & fail-closed BR_GELTUNG_UNKLAR", async () => {
    const brLogin = await anfrage("/api/anmelden", { rumpf: { zugangscode: "P37W-BR00-0002" } });
    const brNpLogin = await anfrage("/api/anmelden", { rumpf: { zugangscode: "P37W-BRNP-0004" } });
    const maLogin = await anfrage("/api/anmelden", { rumpf: { zugangscode: "P37W-MA00-0003" } });
    const demoLtLogin = await anfrage("/api/demo", { rumpf: { id: "demo-p37-lt" } });
    expect(brLogin.httpStatus).toBe(200);
    expect(brNpLogin.httpStatus).toBe(200);
    expect(maLogin.httpStatus).toBe(200);
    expect(demoLtLogin.httpStatus).toBe(200);

    // BR-Kennzeichen aus CENTRIC_BR_GELTUNG_SERVER=true & CENTRIC_VERTRETUNG_ART=true
    const brBestand = await anfrage("/api/bestand", { methode: "GET", token: brLogin.token });
    expect(brBestand.httpStatus).toBe(200);
    expect(brBestand.brGeltungServer).toBe(true);
    expect(brBestand.einsatzNachweis).toBeUndefined();
    expect(brBestand.bestand.mandanten[0].sichtVertretungArt).toBe(true);

    // BR ohne person und ohne einheit -> fail-closed 403 BR_GELTUNG_UNKLAR
    const brNpRes = await anfrage("/api/br-auswertung", { methode: "GET", token: brNpLogin.token });
    expect(brNpRes.httpStatus).toBe(403);
    expect(brNpRes.code).toBe("BR_GELTUNG_UNKLAR");

    // Hintergrundberechnung abwarten (202 -> 200)
    let brRes = await anfrage("/api/br-auswertung", { methode: "GET", token: brLogin.token });
    let versuche = 0;
    while (brRes.httpStatus === 202 && versuche < 60) {
      versuche += 1;
      await new Promise((r) => setTimeout(r, 80));
      brRes = await anfrage("/api/br-auswertung", { methode: "GET", token: brLogin.token });
    }
    expect(brRes.httpStatus).toBe(200);
    expect(brRes.status).toBe("fertig");
    expect(brRes.auswertung && typeof brRes.auswertung === "object").toBe(true);

    // Keine PII-Schlüssel und keine realen Personen-IDs/-Namen aus demobestand()
    const jsonText = JSON.stringify(brRes.auswertung);
    expect(jsonText).not.toContain('"personId"');
    expect(jsonText).not.toContain('"nachname"');
    expect(jsonText).not.toContain('"vorname"');
    expect(jsonText).not.toContain('"email"');
    for (const p of basis.mandanten[0].personen) {
      if (p.id && p.id.length >= 3) expect(jsonText, `person.id=${p.id}`).not.toContain(`"${p.id}"`);
      if (p.name && p.name.length >= 4) expect(jsonText, `person.name=${p.name}`).not.toContain(p.name);
      if (p.nachname && p.nachname.length >= 4) expect(jsonText, `nachname=${p.nachname}`).not.toContain(p.nachname);
    }

    // Rollen-Guard daten.mjs:2940: Mitarbeiter & Demo-Leitung-Server-Token -> 403
    const maRes = await anfrage("/api/br-auswertung", { methode: "GET", token: maLogin.token });
    const demoLtRes = await anfrage("/api/br-auswertung", { methode: "GET", token: demoLtLogin.token });
    expect(maRes.httpStatus).toBe(403);
    expect(demoLtRes.httpStatus).toBe(403);
  }, 120000);

  it("20.03 & 22.02: Rollen-/Person-/Demo-Grenzen für die 4 Nicht-Demo-Kennzeichen", async () => {
    const ltLogin = await anfrage("/api/anmelden", { rumpf: { zugangscode: "P37W-LT00-0001" } });
    const ltNpLogin = await anfrage("/api/anmelden", { rumpf: { zugangscode: "P37W-LTNP-0005" } });
    const maLogin = await anfrage("/api/anmelden", { rumpf: { zugangscode: "P37W-MA00-0003" } });
    const demoLogin = await anfrage("/api/demo", { rumpf: { id: "demo-p37-lt" } });
    expect(ltLogin.httpStatus).toBe(200);
    expect(ltNpLogin.httpStatus).toBe(200);
    expect(maLogin.httpStatus).toBe(200);
    expect(demoLogin.httpStatus).toBe(200);

    const ltBestand = await anfrage("/api/bestand", { methode: "GET", token: ltLogin.token });
    expect(ltBestand.httpStatus).toBe(200);
    expect(ltBestand.demo).toBe(false);
    expect(ltBestand.leitstandHinweise).toBe(true);
    expect(ltBestand.einsatzAuswertung).toBe(true);
    expect(ltBestand.einsatzNachweis).toBe(true);
    expect(ltBestand.altplanVorschau).toBe(true);

    // Leitung ohne person: leitstandHinweise bleibt an, 3 person-gebundene Flags bleiben aus
    const ltNpBestand = await anfrage("/api/bestand", { methode: "GET", token: ltNpLogin.token });
    expect(ltNpBestand.httpStatus).toBe(200);
    expect(ltNpBestand.leitstandHinweise).toBe(true);
    expect(ltNpBestand.einsatzAuswertung).toBeUndefined();
    expect(ltNpBestand.einsatzNachweis).toBeUndefined();
    expect(ltNpBestand.altplanVorschau).toBeUndefined();

    // Mitarbeiter: nur einsatzNachweis: true
    const maBestand = await anfrage("/api/bestand", { methode: "GET", token: maLogin.token });
    expect(maBestand.httpStatus).toBe(200);
    expect(maBestand.einsatzNachweis).toBe(true);
    expect(maBestand.einsatzAuswertung).toBeUndefined();
    expect(maBestand.leitstandHinweise).toBeUndefined();
    expect(maBestand.altplanVorschau).toBeUndefined();

    // Demo-Sitzung: keines der 4 Kennzeichen (s.demo !== true)
    const demoBestand = await anfrage("/api/bestand", { methode: "GET", token: demoLogin.token });
    expect(demoBestand.httpStatus).toBe(200);
    expect(demoBestand.demo).toBe(true);
    expect(demoBestand.leitstandHinweise).toBeUndefined();
    expect(demoBestand.einsatzAuswertung).toBeUndefined();
    expect(demoBestand.einsatzNachweis).toBeUndefined();
    expect(demoBestand.altplanVorschau).toBeUndefined();
  }, 120000);

  it("20.01: planerRechte erhält anheften nur außerhalb der Demo", () => {
    expect(planerRechte({ zugangRolle: "leitung" }, { demo: false }).anheften).toBe(true);
    expect(planerRechte({ zugangRolle: "leitung" }, { demo: true }).anheften).toBe(false);
  });

  it("W18-05: GET /api/bestand sperrt einsatzAuswertung und einsatzNachweis bei nurSicherung/intelligence/platzhalter/support", async () => {
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const m0 = basis.mandanten[0];
    const lt = m0.personen.find((p) => p.rolle === "leitung");
    for (const flag of ["intelligence", "platzhalter", "support"]) {
      const { token } = await sitzungAnlegen({
        bestand: "p37-echt",
        name: `Test ${flag}`,
        rolle: "leitung",
        person: lt.id,
        betrieb: 0,
        mandantId: m0.id,
        einheit: null,
        demo: false,
        [flag]: true,
      }, 60 * 60 * 1000);
      const res = await anfrage("/api/bestand", { methode: "GET", token });
      expect(res.httpStatus, flag).toBe(200);
      expect(res.einsatzAuswertung, flag).toBeUndefined();
      expect(res.einsatzNachweis, flag).toBeUndefined();
      expect(res.altplanVorschau, flag).toBeUndefined();
    }
    const { token: skToken } = await sitzungAnlegen({
      bestand: "p37-echt",
      name: "Test nurSicherung",
      rolle: "leitung",
      person: lt.id,
      betrieb: 0,
      mandantId: m0.id,
      einheit: null,
      demo: false,
      nurSicherung: true,
    }, 60 * 60 * 1000);
    const skRes = await anfrage("/api/bestand", { methode: "GET", token: skToken });
    expect([401, 403]).toContain(skRes.httpStatus);
    expect(skRes.einsatzAuswertung).toBeUndefined();
    expect(skRes.einsatzNachweis).toBeUndefined();
    expect(skRes.altplanVorschau).toBeUndefined();
  }, 60000);

  it("W21-01: GET /api/bestand sperrt vorgabenProbelauf und mitbestimmungWorkflow bei Sperrflags", async () => {
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const prevVp = process.env.CENTRIC_VORGABEN_PROBELAUF;
    const prevMb = process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW;
    process.env.CENTRIC_VORGABEN_PROBELAUF = "true";
    process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = "true";
    try {
      const m0 = basis.mandanten[0];
      const lt = m0.personen.find((p) => p.rolle === "leitung");
      const okTok = (await sitzungAnlegen({
        bestand: "p37-echt", name: "Test Leitung OK", rolle: "leitung",
        person: lt.id, betrieb: 0, mandantId: m0.id, einheit: null, demo: false,
      }, 60 * 60 * 1000)).token;
      const okRes = await anfrage("/api/bestand", { methode: "GET", token: okTok });
      expect(okRes.httpStatus).toBe(200);
      expect(okRes.vorgabenProbelauf).toBe(true);
      expect(okRes.mitbestimmungWorkflow).toBe(true);

      for (const flag of ["intelligence", "platzhalter", "support"]) {
        const { token } = await sitzungAnlegen({
          bestand: "p37-echt", name: `Test ${flag}`, rolle: "leitung",
          person: lt.id, betrieb: 0, mandantId: m0.id, einheit: null, demo: false, [flag]: true,
        }, 60 * 60 * 1000);
        const res = await anfrage("/api/bestand", { methode: "GET", token });
        expect(res.httpStatus, flag).toBe(200);
        expect(res.vorgabenProbelauf, flag).toBeUndefined();
        expect(res.mitbestimmungWorkflow, flag).toBeUndefined();
      }
      const { token: skTok } = await sitzungAnlegen({
        bestand: "p37-echt", name: "Test nurSicherung", rolle: "leitung",
        person: lt.id, betrieb: 0, mandantId: m0.id, einheit: null, demo: false, nurSicherung: true,
      }, 60 * 60 * 1000);
      const skRes = await anfrage("/api/bestand", { methode: "GET", token: skTok });
      expect([401, 403]).toContain(skRes.httpStatus);
      expect(skRes.vorgabenProbelauf).toBeUndefined();
      expect(skRes.mitbestimmungWorkflow).toBeUndefined();
    } finally {
      if (prevVp === undefined) delete process.env.CENTRIC_VORGABEN_PROBELAUF; else process.env.CENTRIC_VORGABEN_PROBELAUF = prevVp;
      if (prevMb === undefined) delete process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW; else process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = prevMb;
    }
  }, 60000);
});
