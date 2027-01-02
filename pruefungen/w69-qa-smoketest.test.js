/* ==========================================================================
   W69-QA-SMOKETEST — Mock-/Localhost-Tests gegen echten Mini-HTTP-Server
   (Positiv-, Negativ-, Isolation-, Geheimnisleak- & --ohne-qa-modus-Fälle).
   ========================================================================== */
// zeit-ok: fester Stichtag, synthetische Zugangsdaten.
import { describe, it, expect, afterEach } from "vitest";
import http from "node:http";
import { main } from "../werkzeug/qa-abnahme/qa-smoketest.mjs";

const CODE_A = "QA-A-SYNTH-0001";
const CODE_B = "QA-B-SYNTH-0002";
const CODE_C = "QA-C-SYNTH-0003";
const TOK_A = "tok-synth-basis-1111";
const TOK_B = "tok-synth-ent-2222";
const TOK_C = "tok-synth-betr-3333";

function personen(aktivAnzahl, planerAnzahl) {
  const arr = [];
  for (let i = 0; i < planerAnzahl; i += 1) arr.push({ id: `pl-${i}`, status: "aktiv", rolle: "planer" });
  while (arr.length < aktivAnzahl) arr.push({ id: `ma-${arr.length}`, status: "aktiv", rolle: "mitarbeiter" });
  return arr;
}

function miniServerErstellen(opt = {}) {
  const {
    qaModus = true,
    qaLeak = false,
    basisMa = 99,
    enterpriseDelayMs = 0,
    fremdStatus = 403,
    mandateAnzahl = 2,
    auditAnzahl = 2,
  } = opt;

  const json = (res, status, data, extraHeaders = {}) => {
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
      ...extraHeaders,
    });
    res.end(JSON.stringify(data));
  };

  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url || "/", "http://127.0.0.1");
    const auth = req.headers.authorization || "";
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};

    if (u.pathname === "/gesund") return json(res, 200, { ok: true });

    if (u.pathname === "/api/anmelden" && req.method === "POST") {
      if (body.zugangscode === CODE_A) return json(res, 200, { token: TOK_A, rolle: "leitung", bestand: "qa-basis" });
      if (body.zugangscode === CODE_B) return json(res, 200, { token: TOK_B, rolle: "leitung", bestand: "qa-ent" });
      if (body.zugangscode === CODE_C) return json(res, 200, { token: TOK_C, rolle: "betreiber", bestand: null });
      return json(res, 401, { fehler: "Ungültiger Zugangscode." });
    }

    if (u.pathname === "/api/bestand") {
      if (u.searchParams.get("raum")) return json(res, fremdStatus, { fehler: "Kein Zugriff." });
      if (auth === `Bearer ${TOK_A}`) {
        return json(res, 200, {
          raum: "qa-basis",
          bestand: {
            mandanten: [{
              id: "m-basis",
              tarif: "basis",
              standorte: [{ id: "s1" }],
              personen: personen(basisMa, 2),
            }],
          },
        });
      }
      if (auth === `Bearer ${TOK_B}`) {
        if (enterpriseDelayMs > 0) await new Promise((r) => setTimeout(r, enterpriseDelayMs));
        return json(res, 200, {
          raum: "qa-ent",
          bestand: {
            mandanten: [{
              id: "m-ent",
              tarif: "enterprise",
              standorte: [{ id: "s1" }, { id: "s2" }, { id: "s3" }, { id: "s4" }],
              personen: personen(499, 6),
              module: Array.from({ length: 12 }, (_, i) => `mod-${i + 1}`),
            }],
          },
        });
      }
      return json(res, 401, { fehler: "Nicht angemeldet." });
    }

    if (u.pathname === "/api/tarifwechsel/status") {
      if (u.searchParams.get("bestand") === "qa-fremd") return json(res, fremdStatus, { fehler: "Kein Zugriff." });
      return json(res, 200, { ok: true, eintraege: [], geplant: [], rueckgangHinweise: [], audit: [] });
    }

    if (u.pathname === "/api/tarifwechsel/vorschau" && req.method === "POST") {
      const ma = body.kennzahlen && body.kennzahlen.aktiveMitarbeiter;
      if (body.tarif === "basis" && ma === 101) {
        return json(res, 200, { ok: true, vorschau: { wechselErforderlich: true, zielTarif: "pro", grund: "ma_grenze" } });
      }
      if (body.tarif === "enterprise" && ma === 501) {
        return json(res, 200, { ok: true, vorschau: { wechselErforderlich: false, grund: "grosskundengrenze" } });
      }
      return json(res, 200, { ok: true, vorschau: { wechselErforderlich: false, grund: "passend" } });
    }

    if (u.pathname === "/api/grosskunden") {
      if (auth !== `Bearer ${TOK_C}`) return json(res, 403, { fehler: "Nur Betreiber." });
      return json(res, 200, { mandate: Array.from({ length: mandateAnzahl }, (_, i) => ({ id: `m-${i}` })) });
    }

    if (u.pathname === "/api/einrichtungszugriff/anfragen" && req.method === "POST") {
      return json(res, 201, { ok: true, vorgang: { id: "ez-0123456789abcdef" } });
    }
    if (u.pathname === "/api/einrichtungszugriff/entscheiden" && req.method === "POST") {
      return json(res, 200, { ok: true, status: "genehmigt" });
    }
    if (u.pathname === "/api/einrichtungszugriff/audit") {
      return json(res, 200, { ok: true, audit: Array.from({ length: auditAnzahl }, (_, i) => ({ nr: i + 1 })) });
    }
    if (u.pathname === "/api/einrichtungszugriff/widerrufen" && req.method === "POST") {
      return json(res, 200, { ok: true, status: "widerrufen" });
    }

    if (u.pathname === "/api/qa/testausgang") {
      if (!qaModus) return json(res, 404, { ok: false, code: "NICHT_GEFUNDEN" });
      if (qaLeak) return json(res, 200, { ok: true, eintraege: [{ pfeffer: "geleaktes-geheimnis-1234" }] });
      return json(res, 200, { ok: true, gesamt: 0, eintraege: [] });
    }

    return json(res, 404, { fehler: "Unbekannt" });
  });

  return new Promise((resolve) => {
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      resolve({ srv, basis: `http://127.0.0.1:${addr.port}` });
    });
  });
}

let aktiv = null;
afterEach(async () => {
  if (aktiv) {
    await new Promise((r) => aktiv.close(r));
    aktiv = null;
  }
});

async function lauf(basis, extraArgs = [], extraEnv = {}) {
  const out = [];
  const err = [];
  const env = {
    QA_CODE_BASIS: CODE_A,
    QA_CODE_ENTERPRISE: CODE_B,
    QA_CODE_BETREIBER: CODE_C,
    QA_FREMDRAUM: "qa-fremd",
    QA_FREMDMANDANT: "m-fremd",
    ...extraEnv,
  };
  const code = await main(["--basis", basis, "--stichtag", "2026-12-19", ...extraArgs], {
    env,
    aus: (s) => out.push(s),
    fehler: (s) => err.push(s),
  });
  const text = out.join("\n");
  return { code, text, json: JSON.parse(text), err: err.join("\n") };
}

describe("W69 QA-Smoketest CLI", () => {
  it("Positivfall: alle Prüfungen grün (Exit 0) und keine Geheimnisse/Tokens in der JSON-Ausgabe", async () => {
    const { srv, basis } = await miniServerErstellen();
    aktiv = srv;
    const r = await lauf(basis);
    expect(r.code).toBe(0);
    expect(r.json.ok).toBe(true);
    expect(r.json.fehler).toBe(0);
    for (const g of [CODE_A, CODE_B, CODE_C, TOK_A, TOK_B, TOK_C]) {
      expect(r.text).not.toContain(g);
    }
  });

  it("Positivfall --ohne-qa-modus: erwartet 404 auf /api/qa/testausgang", async () => {
    const { srv, basis } = await miniServerErstellen({ qaModus: false });
    aktiv = srv;
    const r = await lauf(basis, ["--ohne-qa-modus"]);
    expect(r.code).toBe(0);
    expect(r.json.pruefungen.find((p) => p.id === "qa-testausgang-aus")?.ok).toBe(true);
  });

  it("Negativfall: fehlender QA-404 bei --ohne-qa-modus liefert Exit 1", async () => {
    const { srv, basis } = await miniServerErstellen({ qaModus: true });
    aktiv = srv;
    const r = await lauf(basis, ["--ohne-qa-modus"]);
    expect(r.code).toBe(1);
    expect(r.json.pruefungen.find((p) => p.id === "qa-testausgang-aus")?.ok).toBe(false);
  });

  it("Negativfall: falsche Basis-MA, Fremdraum != 403 und Geheimnisleak schlagen fehl (Exit 1)", async () => {
    const { srv, basis } = await miniServerErstellen({ basisMa: 100, fremdStatus: 200, qaLeak: true, mandateAnzahl: 3 });
    aktiv = srv;
    const r = await lauf(basis);
    expect(r.code).toBe(1);
    expect(r.json.pruefungen.find((p) => p.id === "rolle-a-bestand")?.ok).toBe(false);
    expect(r.json.pruefungen.find((p) => p.id === "rolle-c-mandanten")?.ok).toBe(false);
    expect(r.json.pruefungen.find((p) => p.id === "rolle-c-fremdraum-403")?.ok).toBe(false);
    expect(r.json.pruefungen.find((p) => p.id === "qa-testausgang")?.ok).toBe(false);
  });

  it("Negativfall: fehlende Basis-URL oder fehlende Codes liefert Exit 1 ohne Stacktrace", async () => {
    const out = [];
    const code = await main([], { env: {}, aus: (s) => out.push(s), fehler: () => {} });
    expect(code).toBe(1);
    expect(JSON.parse(out.join("")).ok).toBe(false);
  });
});
