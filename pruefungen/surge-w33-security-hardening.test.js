/* ==========================================================================
   SURGE W33 — Security Hardening Regression Tests (W19-P2-01/02/03 & P3-01/02/04)

   Prüft gezielt alle vier Härtungspakete aus dem W19-Sicherheitsbericht:
   1. [W19-P2-01] GRENZEN["zahlungsstatus"|"rabatte"], kein stummer Fail-Open
      in bremse() bei unbekannter Art, bremse() + config.lesegrenze auf
      dienstmodell, grosskunden, preisverwaltung, lage, supportzugriff.
   2. [W19-P2-02] Betreiber aus UEBERNAHME_ROLLEN entfernt; Betreiber-Vergleich
      nur mit aktiver §-19-Support-Freigabe oder im isolierten QA-Raum.
   3. [W19-P2-03] Website-Caddyfile: HSTS mit includeSubDomains + COOP/CORP.
   4. [W19-P3-01/02/04] Dockerfile laufzeit mit --ignore-scripts (bauen ohne),
      CENTRIC_ALARM_WEBHOOK via basisUrlPruefen(), Content-Disposition: attachment
      auf GET /api/grosskunden/angebote/druck.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

let wurzel;
let S, G, DM, GK, PV, LG, SUP, SUP_LIB, ABL, BST, SITZ;
let altEnv;

function testMandant(id, name) {
  return {
    id,
    name,
    branche: "sicherheit",
    bundesland: "NW",
    einstellungen: { sollWochenstunden: 40, ruhezeit: 11, maxFolge: 5 },
    einheiten: [{ id: "g-1", name: "Einheit 1" }],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: 1 },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", mindest: 1 },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: 1 },
    ],
    qualifikationen: [],
    zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "N", "-", "-"] },
    personen: [
      { id: `${id}-l`, vorname: "Leitung", nachname: "A", einheit: "g-1", rolle: "leitung", wochenstunden: 40, imSchichtdienst: false, springer: false, quals: [], eintritt: "2024-01-01" },
      { id: `${id}-p1`, vorname: "Anna", nachname: "Test", einheit: "g-1", rolle: "mitarbeiter", wochenstunden: 40, imSchichtdienst: true, springer: false, quals: [], eintritt: "2024-01-01" },
      { id: `${id}-p2`, vorname: "Berta", nachname: "Test", einheit: "g-1", rolle: "mitarbeiter", wochenstunden: 40, imSchichtdienst: true, springer: false, quals: [], eintritt: "2024-01-01" },
    ],
    abweichungen: {},
    abwesenheiten: [],
    schichtmodelle: [],
  };
}

beforeAll(async () => {
  altEnv = {
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    CENTRIC_QA_MODUS: process.env.CENTRIC_QA_MODUS,
  };
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w33-sec-"));
  process.env.CENTRIC_DATEN = path.join(wurzel, "daten");
  process.env.CENTRIC_ZUSTAND = path.join(wurzel, "zustand");
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w33-security-test-0123456789";
  delete process.env.CENTRIC_QA_MODUS;

  S = await import("../server/lib/schutz.mjs");
  G = await import("../server/lib/gesund.mjs");
  DM = await import("../server/funktionen/dienstmodell.mjs");
  GK = await import("../server/funktionen/grosskunden.mjs");
  PV = await import("../server/funktionen/preisverwaltung.mjs");
  LG = await import("../server/funktionen/lage.mjs");
  SUP = await import("../server/funktionen/supportzugriff.mjs");
  SUP_LIB = await import("../server/lib/supportzugriff.mjs");
  ABL = await import("../server/lib/ablage.mjs");
  BST = await import("../server/lib/bestand.mjs");
  SITZ = await import("../server/lib/sitzungen.mjs");
});

afterAll(async () => {
  for (const [k, v] of Object.entries(altEnv || {})) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W19-P2-01: Rate-Limiting (GRENZEN, Fail-Closed-Fallback, Routen-Bremsen & lesegrenze)", () => {
  it("GRENZEN führt zahlungsstatus und rabatte und drosselt sie aktiv", async () => {
    expect(S.GRENZEN.zahlungsstatus).toMatchObject({ versuche: expect.any(Number), fenster: 60, sperre: 60 });
    expect(S.GRENZEN.rabatte).toMatchObject({ versuche: expect.any(Number), fenster: 60, sperre: 60 });
    expect(S.GRENZEN.zahlungsstatus.versuche).toBeGreaterThan(0);
    expect(S.GRENZEN.rabatte.versuche).toBeGreaterThan(0);

    for (const art of ["zahlungsstatus", "rabatte"]) {
      const k = `w33-${art}-k1`;
      expect((await S.bremse(art, k, null, { versuche: 2 })).frei).toBe(true);
      expect((await S.bremse(art, k, null, { versuche: 2 })).frei).toBe(true);
      const gesperrt = await S.bremse(art, k, null, { versuche: 2 });
      expect(gesperrt.frei).toBe(false);
      expect(gesperrt.wartet).toBeGreaterThan(0);
    }
  });

  it("bremse() fällt bei unbekannter Art und Prototyp-Schlüsseln nicht fail-open durch, sondern nutzt GRENZEN.lesen", async () => {
    for (const art of ["unbekannte-art-w33", "constructor", "toString", "__proto__", ""]) {
      const k = `w33-fallback-${String(art || "leer")}`;
      const r1 = await S.bremse(art, k, null, { versuche: 1 });
      expect(r1.frei, `erster Versuch (${art})`).toBe(true);
      expect(r1.uebrig, `Zähler aktiv (${art})`).toBe(0);
      const r2 = await S.bremse(art, k, null, { versuche: 1 });
      expect(r2.frei, `zweiter Versuch muss sperren (${art})`).toBe(false);
      expect(r2.wartet).toBe(S.GRENZEN.lesen.sperre);
    }
  });

  it("dienstmodell.mjs erzwingt bremse('gutachten') beim Vergleich und bremse('schreiben') bei Übernahme (429)", async () => {
    const mA = testMandant("m-dm", "Betrieb DM");
    const aufrufe = [];
    const req = (pfad, body) => new Request(`https://app.example.invalid${pfad}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://app.example.invalid" },
      body: JSON.stringify(body),
    });
    const basisDeps = {
      heute: "2026-12-20",
      store: {},
      sitzungLesenFn: async () => ({ rolle: "leitung", bestand: "r-dm", mandantId: "m-dm", person: "m-dm-l", zweifaktor: true }),
      bestandLesenFn: async () => ({ version: 1, stand: 1, mandanten: [mA] }),
      bremseFn: async (art, k) => {
        aufrufe.push({ art, k });
        return { frei: false, wartet: 42 };
      },
    };

    const rV = await DM.dienstmodellBehandeln(req("/api/dienstmodell/vergleichen", { kandidatIds: ["bestand"] }), basisDeps);
    expect(rV.status).toBe(429);
    expect(rV.headers.get("retry-after")).toBe("42");

    const rP = await DM.dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen-vorschau", { modellId: "drei-teilkonti", abDatum: "2026-12-21" }), basisDeps);
    expect(rP.status).toBe(429);

    const rU = await DM.dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen", { modellId: "drei-teilkonti", abDatum: "2026-12-21" }), basisDeps);
    expect(rU.status).toBe(429);

    expect(aufrufe.map((a) => a.art)).toEqual(["gutachten", "gutachten", "schreiben"]);
  });

  it("grosskunden, preisverwaltung, lage, supportzugriff exportieren config.lesegrenze=true und bremsen GET-Abrufe", async () => {
    expect(GK.config.lesegrenze).toBe(true);
    expect(PV.config.lesegrenze).toBe(true);
    expect(LG.config.lesegrenze).toBe(true);
    expect(SUP.config.lesegrenze).toBe(true);
    expect(DM.config.lesegrenze).toBe(true);

    // preisverwaltung GET mit bremseFn -> 429
    const pvAufrufe = [];
    const rPv = await PV.preisverwaltungBehandeln(
      new Request("https://app.example.invalid/api/preisverwaltung/uebersicht", { method: "GET" }),
      {
        sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", bestand: "r-pv", zweifaktor: true } }),
        bremseFn: async (art) => { pvAufrufe.push(art); return { frei: false, wartet: 15 }; },
      },
    );
    expect(rPv.status).toBe(429);
    expect(pvAufrufe).toEqual(["lesen"]);

    // grosskunden, lage, supportzugriff GET über echte bremse("lesen"): bei Limit 1 liefert der 2. Aufruf 429
    const altLesen = S.GRENZEN.lesen;
    try {
      const store = ABL.getStore({ name: "centric", consistency: "strong" });
      const m = testMandant("m-rl", "Betrieb RL");
      await BST.bestandSchreiben(store, "w33-rl", { version: 9, mandanten: [m] }, { durch: "Test" });
      const bTok = (await SITZ.sitzungAnlegen({
        bestand: "w33-rl", rolle: "betreiber", person: null, betrieb: 0, zweifaktor: true, name: "Betreiber RL",
      }, 3600 * 1000)).token;
      const lTok = (await SITZ.sitzungAnlegen({
        bestand: "w33-rl", rolle: "leitung", person: "m-rl-l", betrieb: 0, mandantId: "m-rl", zweifaktor: true, name: "Leitung RL",
      }, 3600 * 1000)).token;

      S.GRENZEN.lesen = { ...altLesen, versuche: 1 };
      const getReq = (pfad, token) => new Request(`http://localhost:3000${pfad}`, {
        method: "GET",
        headers: { host: "localhost:3000", authorization: `Bearer ${token}` },
      });

      // 1. Aufruf erlaubt (verbraucht 1), 2. Aufruf auf GET /lage -> 429
      const l1 = await LG.default(getReq("/lage", bTok));
      expect(l1.status).toBe(200);
      const l2 = await LG.default(getReq("/lage", bTok));
      expect(l2.status).toBe(429);

      // GET /api/grosskunden derselbe Betreiber ebenfalls gebremst -> 429
      const g2 = await GK.default(getReq("/api/grosskunden", bTok));
      expect(g2.status).toBe(429);

      // GET /api/support-freigabe (Leitung): 1. erlaubt, 2. -> 429
      const s1 = await SUP.default(getReq("/api/support-freigabe", lTok));
      expect(s1.status).toBe(200);
      const s2 = await SUP.default(getReq("/api/support-freigabe", lTok));
      expect(s2.status).toBe(429);
    } finally {
      S.GRENZEN.lesen = altLesen;
    }
  });
});

describe("W19-P2-02: Betreiber-Grenze in dienstmodell.mjs (§ 3 AVV / § 19 Support-Freigabe)", () => {
  it("Betreiber wird bei uebernehmen-vorschau und uebernehmen immer mit 403 abgewiesen und darf vergleichen nur mit aktivem §-19-Grant oder im QA-Raum", async () => {
    const store = ABL.getStore({ name: "centric", consistency: "strong" });
    const mA = testMandant("m-sup-a", "Kunde A");
    const mB = testMandant("m-sup-b", "Kunde B");
    await BST.bestandSchreiben(store, "w33-sup-raum", { version: 9, mandanten: [mA, mB] }, { durch: "Test" });

    const betreiber = await SITZ.sitzungAnlegen({
      bestand: "w33-sup-raum",
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      zweifaktor: true,
      konto: "betreiber-konto-w33",
      name: "Betreiber W33",
    }, 3600 * 1000);

    const post = (pfad, body) => new Request(`http://localhost:3000${pfad}`, {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "content-type": "application/json",
        authorization: `Bearer ${betreiber.token}`,
      },
      body: JSON.stringify(body),
    });

    // 1. Ohne Support-Grant und ohne QA-Modus -> 403 auf allen 3 Endpunkten
    delete process.env.CENTRIC_QA_MODUS;
    const vOhne = await DM.dienstmodellBehandeln(post("/api/dienstmodell/vergleichen", { mandantId: "m-sup-a", kandidatIds: ["bestand"] }), { store, heute: "2026-12-20" });
    expect(vOhne.status).toBe(403);
    expect((await vOhne.json()).code).toBe("SUPPORT_FREIGABE_ERFORDERLICH");

    const pOhne = await DM.dienstmodellBehandeln(post("/api/dienstmodell/uebernehmen-vorschau", { mandantId: "m-sup-a", modellId: "drei-teilkonti", abDatum: "2026-12-21" }), { store, heute: "2026-12-20" });
    expect(pOhne.status).toBe(403);

    const uOhne = await DM.dienstmodellBehandeln(post("/api/dienstmodell/uebernehmen", { mandantId: "m-sup-a", modellId: "drei-teilkonti", abDatum: "2026-12-21", checklisteBestaetigt: true, vorschauHash: "x" }), { store, heute: "2026-12-20" });
    expect(uOhne.status).toBe(403);

    // 2. Aktiver §-19-Support-Grant für Kunde A -> vergleichen für Kunde A erlaubt (200), Kunde B verboten (403), Übernahme weiter 403
    const grant = await SUP_LIB.supportGrantErstellen({
      store,
      raum: "w33-sup-raum",
      mandantId: "m-sup-a",
      freigeber: { personId: "m-sup-a-l", kennung: "leitung-a", rolle: "leitung" },
      supportfallId: "SUP-W33-001",
      berechtigung: "betreiber-konto-w33",
      zweck: "Schichtmodell-Vergleich im Rahmen Supportfall",
      umfang: ["konfiguration"],
      dauerMs: 60 * 60 * 1000,
    });

    const vMitGrant = await DM.dienstmodellBehandeln(post("/api/dienstmodell/vergleichen", {
      mandantId: "m-sup-a", kandidatIds: ["bestand"], supportGrantId: grant.id,
    }), { store, heute: "2026-12-20" });
    expect(vMitGrant.status).toBe(200);

    const vFremdMandant = await DM.dienstmodellBehandeln(post("/api/dienstmodell/vergleichen", {
      mandantId: "m-sup-b", kandidatIds: ["bestand"], supportGrantId: grant.id,
    }), { store, heute: "2026-12-20" });
    expect(vFremdMandant.status).toBe(403);

    const uMitGrant = await DM.dienstmodellBehandeln(post("/api/dienstmodell/uebernehmen", {
      mandantId: "m-sup-a", modellId: "drei-teilkonti", abDatum: "2026-12-21", checklisteBestaetigt: true, vorschauHash: "x", supportGrantId: grant.id,
    }), { store, heute: "2026-12-20" });
    expect(uMitGrant.status).toBe(403);

    // 3. Nach Widerruf des Grants -> vergleichen wieder 403
    await SUP_LIB.supportGrantWiderrufen({
      store,
      raum: "w33-sup-raum",
      mandantId: "m-sup-a",
      grantId: grant.id,
      akteur: { personId: "m-sup-a-l", kennung: "leitung-a", rolle: "leitung" },
    });
    const vWiderrufen = await DM.dienstmodellBehandeln(post("/api/dienstmodell/vergleichen", {
      mandantId: "m-sup-a", kandidatIds: ["bestand"], supportGrantId: grant.id,
    }), { store, heute: "2026-12-20" });
    expect(vWiderrufen.status).toBe(403);

    // 4. Im dedizierten QA-Raum: vergleichen erlaubt (200), uebernehmen weiterhin 403
    process.env.CENTRIC_QA_MODUS = "1";
    try {
      const vQa = await DM.dienstmodellBehandeln(post("/api/dienstmodell/vergleichen", { mandantId: "m-sup-a", kandidatIds: ["bestand"] }), { store, heute: "2026-12-20" });
      expect(vQa.status).toBe(200);
      const uQa = await DM.dienstmodellBehandeln(post("/api/dienstmodell/uebernehmen", { mandantId: "m-sup-a", modellId: "drei-teilkonti", abDatum: "2026-12-21", checklisteBestaetigt: true, vorschauHash: "x" }), { store, heute: "2026-12-20" });
      expect(uQa.status).toBe(403);
    } finally {
      delete process.env.CENTRIC_QA_MODUS;
    }
  });
});

describe("W19-P2-03: Website-Caddyfile HSTS includeSubDomains + COOP/CORP", () => {
  it("deploy/website/centric-dienstplanung.de.caddy setzt HSTS includeSubDomains, COOP und CORP", () => {
    const caddy = lies("deploy/website/centric-dienstplanung.de.caddy");
    expect(caddy).toContain('Strict-Transport-Security "max-age=31536000; includeSubDomains"');
    expect(caddy).toContain('Cross-Origin-Opener-Policy "same-origin"');
    expect(caddy).toContain('Cross-Origin-Resource-Policy "same-origin"');
  });
});

describe("W19-P3-01 / P3-02 / P3-04: Dockerfile, Alarm-Webhook SSRF-Schutz & Grosskunden-Druck-Header", () => {
  it("W19-P3-01: Dockerfile laufzeit-Stufe nutzt --ignore-scripts, bauen-Stufe bleibt für esbuild unverändert", () => {
    const df = lies("Dockerfile");
    const bauenAbschnitt = df.slice(df.indexOf("AS bauen"), df.indexOf("AS laufzeit"));
    const laufzeitAbschnitt = df.slice(df.indexOf("AS laufzeit"), df.indexOf("AS bild"));

    expect(bauenAbschnitt).toMatch(/RUN npm ci --no-audit --no-fund/);
    expect(bauenAbschnitt).not.toContain("--ignore-scripts");
    expect(laufzeitAbschnitt).toMatch(/RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund/);
  });

  it("W19-P3-02: alarmWebhookUrlPruefen & webhookSender blockieren SSRF/HTTP/Credentials und erlauben legitime HTTPS-URLs", async () => {
    expect(G.alarmWebhookUrlPruefen("https://alarm.example.org/hooks/centric")).toEqual({
      ok: true,
      url: "https://alarm.example.org/hooks/centric",
    });

    const abgelehnt = [
      "http://alarm.example.org/hook",
      "https://localhost/hook",
      "https://127.0.0.1/hook",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.1/hook",
      "https://192.168.1.10/hook",
      "https://[::1]/hook",
      ["https://", "user", ":", "pass", "@alarm.example.org/hook"].join(""),
      "https://alarm.example.org/hook?x=1",
    ];
    for (const u of abgelehnt) {
      expect(G.alarmWebhookUrlPruefen(u).ok, u).toBe(false);
    }

    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", fetchMock);
    try {
      for (const u of abgelehnt) {
        await G.webhookSender(u)({ dienst: "CENTRIC", art: "alarm" });
      }
      expect(fetchMock).not.toHaveBeenCalled();

      await G.webhookSender("https://alarm.example.org/hooks/centric")({ dienst: "CENTRIC", art: "alarm" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe("https://alarm.example.org/hooks/centric");
      expect(fetchMock.mock.calls[0][1].redirect).toBe("error");
    } finally {
      vi.unstubAllGlobals();
      errSpy.mockRestore();
    }
  });

  it("W19-P3-04: GET /api/grosskunden/angebote/druck sendet Content-Disposition: attachment", async () => {
    const store = ABL.getStore({ name: "centric", consistency: "strong" });
    const bTok = (await SITZ.sitzungAnlegen({
      bestand: "w33-gk-raum", rolle: "betreiber", person: null, betrieb: 0, zweifaktor: true, name: "Betreiber GK",
    }, 3600 * 1000)).token;

    await store.setJSON("grosskunden:angebote", {
      items: [{
        id: "ang-w33-1",
        nummer: "ANG-2026-0042",
        mandantId: "m-gk",
        mandantName: "Testbetrieb",
        status: "entwurf",
        erstelltAm: "2026-12-20T10:00:00.000Z",
        gueltigBis: "2027-01-20",
        positionen: [{ bezeichnung: "Enterprise", menge: 1, einzelpreis: 500, gesamt: 500 }],
        nettoMonat: 500,
        mwstSatz: 19,
        bruttoMonat: 595,
      }],
    });

    const r = await GK.default(new Request("http://localhost:3000/api/grosskunden/angebote/druck?id=ang-w33-1", {
      method: "GET",
      headers: { host: "localhost:3000", authorization: `Bearer ${bTok}` },
    }));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/html");
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="Angebot-ANG-2026-0042.html"');
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toContain("default-src 'none'");
  });
});
