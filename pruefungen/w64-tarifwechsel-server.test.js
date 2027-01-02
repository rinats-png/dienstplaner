/* ==========================================================================
   W64-TARIFWECHSEL-SERVER — Persistente HTTP-Endpunkte für automatischen
   Tarifwechsel (Basis 99→100→101, Enterprise 499→500→501 / 5. Standort,
   Idempotenz, Stichtag, Rückgang ohne Auto-Downgrade, Zurücknahme,
   Rollen- & Mandantenschutz, Mutex-Persistenz, Audit ohne PII).
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  tarifwechselBehandeln,
  TARIFWECHSEL_ZUSTAND_KEY,
  config,
} from "../server/funktionen/tarifwechsel.mjs";
import { PREISVERSION_1219, PREISVERSION_1211, TARIFWECHSEL_CODE, preisRechnen, tarifImMonat } from "../server/lib/preise.mjs";

/** Einfacher In-Memory-Store mit strong consistency (spiegelt ablage.mjs). */
function speicherErstellen() {
  const map = new Map();
  return {
    map,
    async get(key, opts) {
      if (!map.has(key)) return null;
      const raw = map.get(key);
      return opts && opts.type === "json" ? JSON.parse(raw) : raw;
    },
    async setJSON(key, val) {
      map.set(key, JSON.stringify(val));
    },
  };
}

const SESSIONS = {
  betreiber: { rolle: "betreiber", name: "Betreiber", zweifaktor: true },
  leitungA: { rolle: "leitung", bestand: "raum-a", mandantId: "mA", personId: "p1", zweifaktor: true },
  leitungB: { rolle: "leitung", bestand: "raum-b", mandantId: "mB", personId: "p2", zweifaktor: true },
  planerA: { rolle: "planer", bestand: "raum-a", mandantId: "mA", personId: "p3", zweifaktor: true },
  mitarbeiterA: { rolle: "mitarbeiter", bestand: "raum-a", mandantId: "mA", personId: "p4", zweifaktor: true },
  betriebsratA: { rolle: "betriebsrat", bestand: "raum-a", mandantId: "mA", personId: "p5", zweifaktor: true },
  demoA: { rolle: "leitung", bestand: "raum-a", mandantId: "mA", demo: true, zweifaktor: true },
};

const BESTAENDE = {
  "raum-a": { bestand: { mandanten: [{ id: "mA", tarif: "basis", preisversion: PREISVERSION_1219, personen: [] }] } },
  "raum-b": { bestand: { mandanten: [{ id: "mB", tarif: "enterprise", preisversion: PREISVERSION_1219, personen: [] }] } },
};

function umgebung(bestaende = BESTAENDE) {
  const store = speicherErstellen();
  const auditLogs = [];
  const protokollFn = vi.fn(async (art, kennung, ausgang, zusatz) => {
    auditLogs.push({ art, kennung, ausgang, zusatz });
  });
  const sitzungLesenFn = async (req) => {
    const auth = req.headers.get("x-test-session");
    return { sitzung: auth && Object.hasOwn(SESSIONS, auth) ? SESSIONS[auth] : null };
  };
  const bestandLesenFn = async (_store, name) => bestaende[name] || { bestand: null };

  const aufruf = async (methode, pfad, { session = null, body = undefined, origin = null } = {}) => {
    const headers = new Headers();
    if (session) headers.set("x-test-session", session);
    if (origin) headers.set("origin", origin);
    if (body !== undefined) headers.set("content-type", "application/json");
    const req = new Request(`https://centric.test${pfad}`, {
      method: methode,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const res = await tarifwechselBehandeln(req, { store, protokollFn, sitzungLesenFn, bestandLesenFn });
    return { status: res.status, daten: await res.json() };
  };

  return { store, auditLogs, protokollFn, aufruf };
}

describe("W64 Konfiguration & Routenliste", () => {
  it("exportiert alle 5 Endpunkte für Auto-Loading ohne server.mjs-Änderung", () => {
    expect(config.path).toEqual([
      "/api/tarifwechsel/status",
      "/api/tarifwechsel/vorschau",
      "/api/tarifwechsel/vormerken",
      "/api/tarifwechsel/zuruecknehmen",
      "/api/tarifwechsel/stichtag-pruefen",
    ]);
    expect(TARIFWECHSEL_ZUSTAND_KEY).toBe("tarifwechsel:zustand");
  });
});

describe("W64 Basis-Lebenszyklus: 99 → 100 → 101 → Folgemonat → Rückgang ohne Auto-Downgrade", () => {
  it("durchläuft den kompletten Wechsel inkl. Idempotenz, Persistenz, Stichtag und Audit ohne PII", async () => {
    const { store, auditLogs, aufruf } = umgebung();

    /* Vorschau 99 & 100: noch Basis */
    const v99 = await aufruf("POST", "/api/tarifwechsel/vorschau", {
      session: "leitungA",
      body: { kennzahlen: { aktiveMitarbeiter: 99, standorte: 1 }, stichtag: "2026-12-15" },
    });
    expect(v99.status).toBe(200);
    expect(v99.daten.hochstufung).toMatchObject({ hochstufung: false, zielTarif: "basis" });

    const vm100 = await aufruf("POST", "/api/tarifwechsel/vormerken", {
      session: "leitungA",
      body: { kennzahlen: { aktiveMitarbeiter: 100, standorte: 1 }, stichtag: "2026-12-15" },
    });
    expect(vm100.status).toBe(200);
    expect(vm100.daten).toMatchObject({ status: "im_rahmen", vorgemerkt: null });

    /* 101 MA: Vormerken zum 01.01.2027 */
    const vm101 = await aufruf("POST", "/api/tarifwechsel/vormerken", {
      session: "leitungA",
      body: { kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-15" },
    });
    expect(vm101.status).toBe(200);
    expect(vm101.daten).toMatchObject({ status: "vorgemerkt", idempotent: false });
    expect(vm101.daten.vorgemerkt).toMatchObject({
      vonTarif: "basis",
      zielTarif: "pro",
      grund: "ma_grenze",
      wirksamAb: "2027-01-01",
      monatlichePreisdifferenz: 120,
      istGrosskunde: false,
      automatischWirksam: true,
    });

    /* Doppellauf ist idempotent (kein zweiter Audit-Eintrag) */
    const auditVorher = auditLogs.length;
    const vm101Doppelt = await aufruf("POST", "/api/tarifwechsel/vormerken", {
      session: "leitungA",
      body: { kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-16" },
    });
    expect(vm101Doppelt.status).toBe(200);
    expect(vm101Doppelt.daten).toMatchObject({ status: "bereits_vorgemerkt", idempotent: true });
    expect(auditLogs.length).toBe(auditVorher);

    /* Persistiert unter tarifwechsel:zustand */
    const roh = await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" });
    expect(roh.mandanten["raum-a::mA"].vorgemerkt.zielTarif).toBe("pro");

    /* Stichtag vor dem 01.01.2027: noch nicht angewendet */
    const vorStichtag = await aufruf("POST", "/api/tarifwechsel/stichtag-pruefen", {
      session: "betreiber",
      body: { stichtag: "2026-12-31" },
    });
    expect(vorStichtag.status).toBe(200);
    expect(vorStichtag.daten.angewendet).toEqual([]);

    /* Stichtag 01.01.2027: angewendet! */
    const amStichtag = await aufruf("POST", "/api/tarifwechsel/stichtag-pruefen", {
      session: "betreiber",
      body: { stichtag: "2027-01-01" },
    });
    expect(amStichtag.status).toBe(200);
    expect(amStichtag.daten.angewendet).toHaveLength(1);
    expect(amStichtag.daten.angewendet[0]).toMatchObject({
      mandantId: "mA",
      vonTarif: "basis",
      zuTarif: "pro",
      wirksamAb: "2027-01-01",
    });

    /* Zweiter Stichtag-Lauf ist idempotent */
    const amStichtag2 = await aufruf("POST", "/api/tarifwechsel/stichtag-pruefen", {
      session: "betreiber",
      body: { stichtag: "2027-01-02" },
    });
    expect(amStichtag2.daten.angewendet).toEqual([]);

    /* Rückgang auf 95 MA: Hinweis, aber KEIN Auto-Downgrade! */
    const rg = await aufruf("POST", "/api/tarifwechsel/vormerken", {
      session: "leitungA",
      body: { kennzahlen: { aktiveMitarbeiter: 95, standorte: 1 }, stichtag: "2027-01-10" },
    });
    expect(rg.status).toBe(200);
    expect(rg.daten.status).toBe("rueckgang_hinweis");
    expect(rg.daten.rueckgangHinweis).toMatchObject({
      aktuellerTarif: "pro",
      empfohlenerTarif: "basis",
      wirksamAb: "2027-02-01",
    });

    const stand = await aufruf("GET", "/api/tarifwechsel/status", { session: "leitungA" });
    expect(stand.status).toBe(200);
    expect(stand.daten.eintraege[0].tarif).toBe("pro"); // bleibt pro!
    expect(stand.daten.rueckgangHinweise).toHaveLength(1);

    /* Audit enthält keine E-Mails, Token oder Namen */
    const auditText = JSON.stringify(auditLogs);
    expect(auditText).not.toMatch(/@|passwort|token|secret/i);
    expect(auditLogs.some((a) => a.art === "schreiben" && a.ausgang === "tarifwechsel-vormerken")).toBe(true);
  });

  it("Zurücknahme vor Stichtag funktioniert; nach Stichtag 409; ohne Vormerkung 404", async () => {
    const { aufruf } = umgebung();

    const leer = await aufruf("POST", "/api/tarifwechsel/zuruecknehmen", {
      session: "leitungA",
      body: { stichtag: "2026-12-15" },
    });
    expect(leer.status).toBe(404);

    await aufruf("POST", "/api/tarifwechsel/vormerken", {
      session: "leitungA",
      body: { kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-15" },
    });

    const zuSpaet = await aufruf("POST", "/api/tarifwechsel/zuruecknehmen", {
      session: "leitungA",
      body: { stichtag: "2027-01-01" },
    });
    expect(zuSpaet.status).toBe(409);

    const ok = await aufruf("POST", "/api/tarifwechsel/zuruecknehmen", {
      session: "leitungA",
      body: { stichtag: "2026-12-20", grund: "Saisonspitze bereinigt" },
    });
    expect(ok.status).toBe(200);
    expect(ok.daten.status).toBe("zurueckgenommen");

    const stand = await aufruf("GET", "/api/tarifwechsel/status", { session: "leitungA" });
    expect(stand.daten.geplant).toEqual([]);
    expect(stand.daten.eintraege[0].historie[0].ereignis).toBe("zurueckgenommen");
  });
});

describe("W64 Enterprise-Lebenszyklus: 499 → 500 → 501 & 5. Standort → Großkundengrenze", () => {
  it("499/500 MA bleiben Enterprise; 501 MA oder 5. Standort merken Großkundenklärung ohne stillen Tarifbruch vor", async () => {
    const { aufruf } = umgebung();

    for (const ma of [499, 500]) {
      const r = await aufruf("POST", "/api/tarifwechsel/vormerken", {
        session: "leitungB",
        body: { kennzahlen: { aktiveMitarbeiter: ma, standorte: 4 }, stichtag: "2026-12-18" },
      });
      expect(r.status).toBe(200);
      expect(r.daten.status).toBe("im_rahmen");
    }

    const r501 = await aufruf("POST", "/api/tarifwechsel/vormerken", {
      session: "leitungB",
      body: { kennzahlen: { aktiveMitarbeiter: 501, standorte: 4 }, stichtag: "2026-12-18" },
    });
    expect(r501.status).toBe(200);
    expect(r501.daten.status).toBe("grosskundengrenze_vorgemerkt");
    expect(r501.daten.vorgemerkt).toMatchObject({
      vonTarif: "enterprise",
      zielTarif: "grosskunde",
      grund: "grosskundengrenze",
      istGrosskunde: true,
      automatischWirksam: false,
      klaerungErforderlich: true,
      monatlichePreisdifferenz: null,
      wirksamAb: "2027-01-01",
    });

    /* Stichtag: kein stiller Wechsel auf "grosskunde", stattdessen Klärung offen */
    const st = await aufruf("POST", "/api/tarifwechsel/stichtag-pruefen", {
      session: "betreiber",
      body: { stichtag: "2027-01-01" },
    });
    expect(st.daten.angewendet).toEqual([]);
    expect(st.daten.klaerungErforderlich).toHaveLength(1);
    expect(st.daten.klaerungErforderlich[0]).toMatchObject({ mandantId: "mB", grund: "grosskundengrenze" });

    const stand = await aufruf("GET", "/api/tarifwechsel/status?mandantId=mB", { session: "betreiber" });
    expect(stand.daten.eintraege[0]).toMatchObject({ tarif: "enterprise", klaerungOffen: true });

    /* 5. Standort löst ebenfalls Großkundengrenze aus */
    const v5 = await aufruf("POST", "/api/tarifwechsel/vorschau", {
      session: "leitungB",
      body: { kennzahlen: { aktiveMitarbeiter: 400, standorte: 5 }, stichtag: "2026-12-18" },
    });
    expect(v5.daten.vorschau).toMatchObject({
      istGrosskunde: true,
      zielTarif: "grosskunde",
      grund: "grosskundengrenze",
    });
  });
});

describe("W64 Rollen-, Mandanten-, Herkunftsschutz & Bestandsschutz 2026-12-11", () => {
  it("weist unberechtigte Rollen (401/403) und fremde Herkunft (403) ab", async () => {
    const { aufruf } = umgebung();

    expect((await aufruf("GET", "/api/tarifwechsel/status")).status).toBe(401);
    for (const s of ["planerA", "mitarbeiterA", "betriebsratA", "demoA"]) {
      expect((await aufruf("GET", "/api/tarifwechsel/status", { session: s })).status, s).toBe(403);
      expect((await aufruf("POST", "/api/tarifwechsel/vorschau", {
        session: s,
        body: { kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-15" },
      })).status, `${s} POST`).toBe(403);
    }

    expect((await aufruf("POST", "/api/tarifwechsel/vorschau", {
      session: "leitungA",
      origin: "https://evil.example",
      body: { kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-15" },
    })).status).toBe(403);
  });

  it("erzwingt strikte Mandantentrennung (403 bei fremdem Mandanten)", async () => {
    const { aufruf } = umgebung();
    await aufruf("POST", "/api/tarifwechsel/vormerken", {
      session: "leitungB",
      body: { kennzahlen: { aktiveMitarbeiter: 501, standorte: 4 }, stichtag: "2026-12-18" },
    });

    expect((await aufruf("GET", "/api/tarifwechsel/status?mandantId=mB", { session: "leitungA" })).status).toBe(403);
    expect((await aufruf("POST", "/api/tarifwechsel/vorschau", {
      session: "leitungA",
      body: { mandantId: "mB", kennzahlen: { aktiveMitarbeiter: 10, standorte: 1 }, stichtag: "2026-12-18" },
    })).status).toBe(403);
    expect((await aufruf("POST", "/api/tarifwechsel/vormerken", {
      session: "leitungA",
      body: { mandantId: "mB", kennzahlen: { aktiveMitarbeiter: 10, standorte: 1 }, stichtag: "2026-12-18" },
    })).status).toBe(403);
    expect((await aufruf("POST", "/api/tarifwechsel/zuruecknehmen", {
      session: "leitungA",
      body: { mandantId: "mB", stichtag: "2026-12-18" },
    })).status).toBe(403);

    /* Leitung A sieht nur ihren eigenen (leeren) Zustand */
    const eigen = await aufruf("GET", "/api/tarifwechsel/status", { session: "leitungA" });
    expect(eigen.daten.eintraege).toEqual([]);
  });

  it("parallele Vormerkungen werden per Mutex sauber serialisiert ohne Datenverlust", async () => {
    const { store, aufruf } = umgebung();
    await Promise.all([
      aufruf("POST", "/api/tarifwechsel/vormerken", {
        session: "leitungA",
        body: { kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-15" },
      }),
      aufruf("POST", "/api/tarifwechsel/vormerken", {
        session: "leitungB",
        body: { kennzahlen: { aktiveMitarbeiter: 501, standorte: 4 }, stichtag: "2026-12-15" },
      }),
    ]);

    const roh = await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" });
    expect(Object.keys(roh.mandanten).sort()).toEqual(["raum-a::mA", "raum-b::mB"]);
  });

  it("verändert bestehende 2026-12-11-Rechnungen nicht", async () => {
    const altVorher = preisRechnen(PREISVERSION_1211, { tarif: "basis", planer: 1, standortPersonen: [10] });
    const { aufruf } = umgebung();
    await aufruf("POST", "/api/tarifwechsel/vormerken", {
      session: "leitungA",
      body: { kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-15" },
    });
    const altNachher = preisRechnen(PREISVERSION_1211, { tarif: "basis", planer: 1, standortPersonen: [10] });
    expect(altNachher).toEqual(altVorher);
    expect(altNachher.gesamt).toBe(69);
  });
});

describe("FB6-02 Regression: Zustimmungs-Schalter, Betreiber-2FA & Rückschreibung in bestand.mandanten", () => {
  afterEach(() => {
    delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
    delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  });

  it("CENTRIC_TARIFWECHSEL_ZUSTIMMUNG=true sperrt schreibende Unterrouten (422 TARIFWECHSEL_EIGENER_WEG), Vorschau/Status bleiben lesbar", async () => {
    const { store, aufruf } = umgebung();
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";

    expect((await aufruf("GET", "/api/tarifwechsel/status", { session: "leitungA" })).status).toBe(200);
    expect((await aufruf("POST", "/api/tarifwechsel/vorschau", {
      session: "leitungA",
      body: { kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-15" },
    })).status).toBe(200);

    for (const [pfad, session, body] of [
      ["/api/tarifwechsel/vormerken", "leitungA", { kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-15" }],
      ["/api/tarifwechsel/zuruecknehmen", "leitungA", { stichtag: "2026-12-15" }],
      ["/api/tarifwechsel/stichtag-pruefen", "betreiber", { stichtag: "2027-01-01" }],
    ]) {
      const r = await aufruf("POST", pfad, { session, body });
      expect(r.status, pfad).toBe(422);
      expect(r.daten.code, pfad).toBe(TARIFWECHSEL_CODE.EIGENER_WEG);
    }
    expect(await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" })).toBeNull();
  });

  it("stichtag-pruefen: nur Betreiber (Leitung 403) und unter 2FA-Pflicht nur mit zweifaktor + frischem Code", async () => {
    const store = speicherErstellen();
    const sitzungen = {
      betreiberOhne2fa: { rolle: "betreiber", name: "B0", zweifaktor: false },
      betreiberMit2fa: { rolle: "betreiber", name: "B1", zweifaktor: true, konto: "k-b1" },
      leitungA: { rolle: "leitung", bestand: "raum-a", mandantId: "mA", personId: "p1", zweifaktor: true },
    };
    const rufen = async (pfad, session, body, depsExtra = {}) => {
      const req = new Request(`https://centric.test${pfad}`, {
        method: "POST",
        headers: { "x-test-session": session, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const res = await tarifwechselBehandeln(req, {
        store,
        protokollFn: vi.fn(async () => {}),
        sitzungLesenFn: async (r) => ({ sitzung: sitzungen[r.headers.get("x-test-session")] || null }),
        bestandLesenFn: async (_s, name) => BESTAENDE[name] || { bestand: null },
        ...depsExtra,
      });
      return { status: res.status, daten: await res.json() };
    };

    expect((await rufen("/api/tarifwechsel/stichtag-pruefen", "leitungA", { stichtag: "2027-01-01" })).status).toBe(403);

    process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
    expect((await rufen("/api/tarifwechsel/stichtag-pruefen", "betreiberOhne2fa", { stichtag: "2027-01-01" })).status).toBe(401);

    const ohneFaktor = await rufen("/api/tarifwechsel/stichtag-pruefen", "betreiberMit2fa", { stichtag: "2027-01-01" }, {
      betreiberFaktorFrischFn: async () => ({ aktiv: false }),
    });
    expect(ohneFaktor.status).toBe(403);

    const falscherCode = await rufen("/api/tarifwechsel/stichtag-pruefen", "betreiberMit2fa", { stichtag: "2027-01-01", zweifaktor: "000000" }, {
      betreiberFaktorFrischFn: async () => ({ antwort: new Response(JSON.stringify({ fehler: "Code falsch" }), { status: 401 }) }),
    });
    expect(falscherCode.status).toBe(401);

    const gueltig = await rufen("/api/tarifwechsel/stichtag-pruefen", "betreiberMit2fa", { stichtag: "2027-01-01", zweifaktor: "123456" }, {
      betreiberFaktorFrischFn: async ({ code }) => (code === "123456" ? { aktiv: true } : { aktiv: false }),
    });
    expect(gueltig.status).toBe(200);
  });

  it("stichtag-pruefen schreibt tarif + nicht-rückwirkenden tarifVerlauf in bestand.mandanten und bleibt bei Schreibkonflikt fail-closed", async () => {
    const store = speicherErstellen();
    const aktuellerBestand = {
      "raum-a": {
        stand: "stand-1",
        bestand: {
          mandanten: [{ id: "mA", tarif: "basis", preisversion: PREISVERSION_1219, personen: [] }],
          rechnungen: [{ id: "r-alt", monat: "2026-12", netto: 79 }],
        },
      },
    };
    const rufen = async (methode, pfad, session, body, schreibenFn) => {
      const req = new Request(`https://centric.test${pfad}`, {
        method: methode,
        headers: {
          "x-test-session": session,
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const res = await tarifwechselBehandeln(req, {
        store,
        protokollFn: vi.fn(async () => {}),
        sitzungLesenFn: async (r) => ({ sitzung: SESSIONS[r.headers.get("x-test-session")] || null }),
        bestandLesenFn: async (_s, name) => aktuellerBestand[name] || { bestand: null },
        bestandSchreibenFn: schreibenFn,
      });
      return { status: res.status, daten: await res.json() };
    };

    const vm = await rufen("POST", "/api/tarifwechsel/vormerken", "leitungA", {
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
      stichtag: "2026-12-15",
    });
    expect(vm.status).toBe(200);

    /* Schreibkonflikt -> fail-closed: weder Bestand noch tarifwechsel:zustand werden umgeschaltet */
    const konflikt = await rufen("POST", "/api/tarifwechsel/stichtag-pruefen", "betreiber", { stichtag: "2027-01-01" }, async () => ({ ok: false }));
    expect(konflikt.status).toBe(200);
    expect(konflikt.daten.angewendet).toEqual([]);
    expect(konflikt.daten.unveraendert).toEqual([
      expect.objectContaining({ mandantId: "mA", grund: "bestand_konflikt" }),
    ]);
    expect((await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" })).mandanten["raum-a::mA"].tarif).toBe("basis");
    expect((await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" })).mandanten["raum-a::mA"].vorgemerkt).not.toBeNull();

    /* Erfolg -> schreibt tarif & tarifVerlauf atomar; Vormonat & Alt-Rechnungen unverändert */
    const st = await rufen("POST", "/api/tarifwechsel/stichtag-pruefen", "betreiber", { stichtag: "2027-01-01" }, async (_s, raum, neu, opt) => {
      expect(opt.erwarteterStand).toBe("stand-1");
      aktuellerBestand[raum] = { stand: "stand-2", bestand: neu };
      return { ok: true, stand: "stand-2" };
    });
    expect(st.status).toBe(200);
    expect(st.daten.angewendet).toHaveLength(1);
    const m = aktuellerBestand["raum-a"].bestand.mandanten[0];
    expect(m.tarif).toBe("pro");
    expect(tarifImMonat(m, "2026-12")).toBe("basis");
    expect(tarifImMonat(m, "2027-01")).toBe("pro");
    expect(aktuellerBestand["raum-a"].bestand.rechnungen).toEqual([{ id: "r-alt", monat: "2026-12", netto: 79 }]);
    expect((await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" })).mandanten["raum-a::mA"].tarif).toBe("pro");
  });
});
