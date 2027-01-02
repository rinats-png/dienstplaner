/* ==========================================================================
   W69-P3-SICHERHEIT — Systematische Sicherheitshärtung für:
     - server/funktionen/grosskunden.mjs
     - server/funktionen/rabatte.mjs
     - server/funktionen/zahlungsstatus.mjs
     - server/funktionen/tarifwechsel.mjs

   Prüft:
     - CSRF (herkunftErlaubt) → 403 bei fremdem Origin auf Schreibwegen
     - Tiefendeckel (zuTief > 64 Ebenen) → 400
     - Größenlimit (content-length & Byte-Länge > Limit) → 413
     - 2FA-Pflicht (rollenSitzungOhneFaktor) → 401 + sitzungBeenden
     - Prototyp-Pollution-Schlüssel (__proto__, constructor, prototype) → 400
     - Sicherheitsheader (cache-control: no-store, x-content-type-options: nosniff)
   ========================================================================== */
import { describe, it, expect, beforeEach, vi } from "vitest";

function speicher() {
  const map = new Map();
  return {
    async get(k, o) {
      const v = map.get(k);
      if (v === undefined) return null;
      return o && o.type === "json" ? structuredClone(v) : v;
    },
    async setJSON(k, v) {
      map.set(k, structuredClone(v));
    },
  };
}

const mockStore = speicher();
let mockSitzung = { rolle: "betreiber", bestand: "raum-a", personId: "bt-1", name: "Admin", demo: false };
let mock2faPflicht = false;
const sitzungBeendet = vi.fn(async () => {});
const bremseAufrufe = [];

vi.mock("../server/lib/ablage.mjs", async (importOriginal) => {
  const orig = await importOriginal();
  return { ...orig, getStore: () => mockStore };
});
vi.mock("../server/lib/arbeitssitzung.mjs", () => ({
  arbeitssitzungLesen: async () => ({ sitzung: { ...mockSitzung } }),
}));
let mockBestandStrengFehler = null;
vi.mock("../server/lib/bestand.mjs", async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    bestandLesen: async () => ({ bestand: { mandanten: [{ id: "m-a", personen: [] }] } }),
    bestandLesenStreng: async () => {
      if (mockBestandStrengFehler) throw mockBestandStrengFehler;
      return { bestand: { mandanten: [{ id: "m-a", personen: [] }] } };
    },
  };
});
vi.mock("../server/lib/loeschbuch.mjs", async (importOriginal) => {
  const orig = await importOriginal();
  return { ...orig, sitzungsRaumTor: async () => null };
});
vi.mock("../server/lib/betreiber-zweifaktor.mjs", async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    rollenSitzungOhneFaktor: (s, rolle) => mock2faPflicht && (s.rolle === "leitung" || rolle === "leitung") && s.zweifaktor !== true,
  };
});
vi.mock("../server/lib/sitzungen.mjs", async (importOriginal) => {
  const orig = await importOriginal();
  return { ...orig, sitzungBeenden: (...args) => sitzungBeendet(...args) };
});
vi.mock("../server/lib/schutz.mjs", async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    bremse: async (art, wer) => {
      bremseAufrufe.push({ art, wer });
      return { frei: true, wartet: 0 };
    },
    protokoll: async () => {},
  };
});

import grosskundenBehandeln, { RUMPF_MAX_BYTES as GK_MAX } from "../server/funktionen/grosskunden.mjs";
import { rabatteBehandeln, RUMPF_MAX_BYTES as RB_MAX } from "../server/funktionen/rabatte.mjs";
import { zahlungsstatusBehandeln, RUMPF_MAX_BYTES as ZS_MAX } from "../server/funktionen/zahlungsstatus.mjs";
import { tarifwechselBehandeln } from "../server/funktionen/tarifwechsel.mjs";

const HANDLER = [
  { name: "grosskunden", pfad: "/api/grosskunden/status", fn: (r) => grosskundenBehandeln(r), limit: GK_MAX, betreiberOnly: true },
  { name: "rabatte", pfad: "/api/rabatte", fn: (r) => rabatteBehandeln(r, { store: mockStore }), limit: RB_MAX, betreiberOnly: false },
  { name: "zahlungsstatus", pfad: "/api/zahlungsstatus", fn: (r) => zahlungsstatusBehandeln(r, { store: mockStore }), limit: ZS_MAX, betreiberOnly: false },
  { name: "tarifwechsel", pfad: "/api/tarifwechsel/vorschau", fn: (r) => tarifwechselBehandeln(r, { store: mockStore }), limit: 8192, betreiberOnly: false },
];

function req(pfad, { method = "POST", origin = "http://127.0.0.1:3000", body = undefined, extraHeaders = {} } = {}) {
  const headers = {
    host: "127.0.0.1:3000",
    ...(origin !== null ? { origin } : {}),
    ...extraHeaders,
  };
  if (body !== undefined && typeof body === "string") headers["content-type"] = "application/json";
  return new Request(`http://127.0.0.1:3000${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
  });
}

function tiefesJson(ebenen) {
  return `${'{"a":'.repeat(ebenen)}1${"}".repeat(ebenen)}`;
}

describe("W69 P3 Sicherheitshärtung (4 Handler)", () => {
  beforeEach(() => {
    mockSitzung = { rolle: "betreiber", bestand: "raum-a", personId: "bt-1", name: "Admin", demo: false, zweifaktor: true, seit: Date.now() }; // zeit-ok: aktuelles Re-Auth-Fenster (< 20 min) für frisch(s)
    mock2faPflicht = false;
    mockBestandStrengFehler = null;
    sitzungBeendet.mockClear();
    bremseAufrufe.length = 0;
  });

  it("blockiert CSRF (fremdes Origin) auf allen 4 Handlern mit 403 + Sicherheitsheadern", async () => {
    for (const h of HANDLER) {
      const res = await h.fn(req(h.pfad, {
        origin: "https://angreifer.example",
        body: JSON.stringify({}),
      }));
      expect(res.status, `${h.name} CSRF`).toBe(403);
      expect(res.headers.get("cache-control"), `${h.name} cache-control`).toBe("no-store");
      expect(res.headers.get("x-content-type-options"), `${h.name} nosniff`).toBe("nosniff");
    }
  });

  it("weist zu tief verschachteltes JSON (> 64 Ebenen) auf allen 4 Handlern mit 400 ab", async () => {
    const body = tiefesJson(70);
    for (const h of HANDLER) {
      const res = await h.fn(req(h.pfad, { body }));
      expect(res.status, `${h.name} zuTief`).toBe(400);
      expect(res.headers.get("x-content-type-options"), `${h.name} nosniff`).toBe("nosniff");
    }
  });

  it("weist zu große Anfragen (content-length und echte Byte-Länge) auf allen 4 Handlern mit 413 ab", async () => {
    for (const h of HANDLER) {
      const rHeader = await h.fn(req(h.pfad, {
        body: "{}",
        extraHeaders: { "content-length": String(h.limit + 1) },
      }));
      expect(rHeader.status, `${h.name} content-length`).toBe(413);

      /* Echter UTF-8-Überlauf ohne content-length */
      const payload = JSON.stringify({ x: "ä".repeat(Math.ceil(h.limit / 2) + 16) });
      const rBody = await h.fn(req(h.pfad, { body: payload }));
      expect(rBody.status, `${h.name} utf8-bytes`).toBe(413);
    }
  });

  it("weist Prototyp-Pollution-Schlüssel (__proto__, constructor, prototype) mit 400 ab", async () => {
    const payloads = [
      '{"__proto__":{"polluted":true}}',
      '{"nested":{"constructor":{"prototype":{"x":1}}}}',
      '{"prototype":{"admin":true}}',
    ];
    for (const h of HANDLER) {
      for (const body of payloads) {
        const res = await h.fn(req(h.pfad, { body }));
        expect(res.status, `${h.name} ${body}`).toBe(400);
      }
    }
  });

  it("beendet Sitzung und liefert 401 bei fehlendem 2FA für Leitung (rabatte, zahlungsstatus, tarifwechsel)", async () => {
    mock2faPflicht = true;
    mockSitzung = { rolle: "leitung", bestand: "raum-a", mandantId: "m-a", person: "p-1", zweifaktor: false };
    for (const h of HANDLER.filter((x) => !x.betreiberOnly)) {
      sitzungBeendet.mockClear();
      const res = await h.fn(req(h.pfad, { body: "{}" }));
      expect(res.status, `${h.name} 2FA`).toBe(401);
      expect(sitzungBeendet, `${h.name} sitzungBeenden`).toHaveBeenCalledTimes(1);
    }
  });

  it("schließt fail-closed (503) bei BESTAND_UNLESBAR im RBAC-Lookup (rabatte, zahlungsstatus, tarifwechsel)", async () => {
    mock2faPflicht = false;
    mockBestandStrengFehler = Object.assign(new Error("Bestand defekt"), { code: "BESTAND_UNLESBAR" });
    mockSitzung = { rolle: "leitung", bestand: "raum-a", mandantId: "m-a", person: "p-1", zweifaktor: true, seit: Date.now() };
    for (const h of HANDLER.filter((x) => !x.betreiberOnly)) {
      const res = await h.fn(req(h.pfad, { body: "{}" }));
      expect(res.status, `${h.name} BESTAND_UNLESBAR`).toBe(503);
    }
  });

  it("beendet Sitzung und liefert 401 bei fehlendem 2FA für Betreiber unter Pflicht auf allen 4 Handlern", async () => {
    const prevPflicht = process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    const prevEnv = process.env.NODE_ENV;
    try {
      for (const modus of [
        { NODE_ENV: "test", CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT: "1" },
        { NODE_ENV: "production", CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT: "" },
      ]) {
        process.env.NODE_ENV = modus.NODE_ENV;
        process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = modus.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
        mockSitzung = { rolle: "betreiber", bestand: "raum-a", personId: "bt-1", name: "Admin", demo: false };
        for (const h of HANDLER) {
          sitzungBeendet.mockClear();
          const res = await h.fn(req(h.pfad, { body: "{}", extraHeaders: { authorization: "Bearer test-bt" } }));
          expect(res.status, `${h.name} ${modus.NODE_ENV} betreiber ohne 2FA`).toBe(401);
          const daten = await res.json();
          expect(daten.zweifaktor, `${h.name} ${modus.NODE_ENV} zweifaktor`).toBe("neu-anmelden");
          expect(sitzungBeendet, `${h.name} ${modus.NODE_ENV} sitzungBeenden`).toHaveBeenCalledTimes(1);
        }
      }

      /* Mit bestandenem zweitem Faktor bleibt der Zugriff unter Pflicht erlaubt */
      mockSitzung = { rolle: "betreiber", bestand: "raum-a", personId: "bt-1", name: "Admin", demo: false, zweifaktor: true, seit: Date.now() }; // zeit-ok: aktuelles Re-Auth-Fenster (< 20 min) für frisch(s)
      for (const h of HANDLER) {
        sitzungBeendet.mockClear();
        const res = await h.fn(req(h.pfad, { body: "{}", extraHeaders: { authorization: "Bearer test-bt-2fa" } }));
        expect(res.status, `${h.name} betreiber mit 2FA`).not.toBe(401);
        expect(sitzungBeendet, `${h.name} sitzungBeenden mit 2FA`).not.toHaveBeenCalled();
      }
    } finally {
      if (prevPflicht === undefined) delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
      else process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = prevPflicht;
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
    }
  });

  it("weist Sonderflags (demo, nurSicherung, intelligence, platzhalter) auf allen 4 Handlern mit 403 ab", async () => {
    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter"]) {
      for (const basis of [
        { rolle: "betreiber", bestand: "raum-a", personId: "bt-1", name: "Admin", zweifaktor: true, seit: Date.now() },
        { rolle: "leitung", bestand: "raum-a", mandantId: "m-a", person: "p-1", zweifaktor: true },
      ]) {
        mockSitzung = { ...basis, [flag]: true };
        for (const h of HANDLER) {
          const res = await h.fn(req(h.pfad, { body: "{}" }));
          expect(res.status, `${h.name} ${basis.rolle} ${flag}`).toBe(403);
        }
      }
    }
  });

  it("ruft bremse('schreiben', ...) auf allen 4 Schreibwegen auf", async () => {
    for (const h of HANDLER) {
      bremseAufrufe.length = 0;
      await h.fn(req(h.pfad, { body: "{}" }));
      expect(bremseAufrufe.some((b) => b.art === "schreiben"), `${h.name} bremse schreiben`).toBe(true);
    }
  });
});
