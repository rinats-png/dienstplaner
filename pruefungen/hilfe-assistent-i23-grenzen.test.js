/* ==========================================================================
   HILFE-ASSISTENT (WP-I23 / W14) — Grenzen des Moduls server/lib/intelligence/hilfe/

   Die Grenzprüfungen der Intelligence (intelligence-gateway-grenzen, -vertraege) sehen nur
   intelligence/gateway/ und die Dateien auf oberster Ebene. Dieser Unterordner gehört dazu:
   S9  Ohne offenes BE-02-Gate (inkl. EU-Datenresidenz) und Schlüsselbund ist der Einhängepunkt
       strikt null (0 Netzaufrufe, keine Attrappe). Bei offenem Gate + injiziertem fetchFn wird
       ein echter F9-Gemini-Aufruf (Stufe 1) gegen Vertex EU nachgewiesen.
   S10 Die 5 Fachmodule bleiben frei von Gateway-/Netz-/Env-/Ablage-Zugriffen; ausschließlich
       gateway.mjs bindet die produktive Gemini-Fassade ein (ohne Attrappe, ohne direkten
       fetch-Aufruf, ohne hartes Schlüssel-Literal).
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hilfeGateway, erzeugeProduktivesGeminiGateway } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { hilfeBeantworten } from "../server/lib/intelligence/hilfe/assistent.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { bestand, S, schluesselbundTest, VERSIONEN } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ORDNER = path.join(WURZEL, "server/lib/intelligence/hilfe");
const ohneKommentare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const SYNTH_KEY = ["dummy", "test", "w14", "0".repeat(16)].join("-");
const AN = { prozess: () => "an", laufzeit: () => "an" };

const offenesEnv = (extra = {}) => ({
  [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
  [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
  [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
  [GEMINI_ENV_NAMEN.projekt]: "centric-prod-synth-01",
  [GEMINI_ENV_NAMEN.region]: "europe-west3",
  [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
  [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "100",
  [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
  [SCHLUESSEL_NAMEN.alias]: "11".repeat(32),
  [SCHLUESSEL_NAMEN.mac]: "22".repeat(32),
  ...extra,
});

const f9Optionen = (overrides = {}) => ({
  env: offenesEnv(),
  ladeBestand: async () => bestand(),
  schluesselbund: schluesselbundTest(),
  audit: { pflicht: () => true, melden: () => true },
  versionen: VERSIONEN,
  tarifFuer: () => "intelligence",
  betriebAktiv: () => true,
  schalter: AN,
  senke: async () => {},
  startStand: { betriebe: {}, gesamt: { tag: "2026-12-25", credits: 0, kostenTag: 0 } },
  jetzt: () => Date.parse("2026-12-25T10:00:00.000Z"),
  zeiten: { stufeMs: 5000, deadlineMs: 10000, maxWiederholungen: 0, minRestMs: 0 },
  ...overrides,
});

describe("S9 Einhängepunkt", () => {
  it("hilfeGateway() ist ohne offenes BE-02-Gate strikt null (0 Netzaufrufe, keine Attrappe)", () => {
    expect(hilfeGateway()).toBeNull();
    const fetchFn = vi.fn();
    expect(hilfeGateway(f9Optionen({ env: {}, fetchFn }))).toBeNull();
    expect(hilfeGateway(f9Optionen({ env: offenesEnv({ [GEMINI_ENV_NAMEN.liveSchalter]: "aus" }), fetchFn }))).toBeNull();
    expect(hilfeGateway(f9Optionen({ env: offenesEnv({ [GEMINI_ENV_NAMEN.schluessel]: "" }), fetchFn }))).toBeNull();
    expect(hilfeGateway(f9Optionen({ env: offenesEnv({ [GEMINI_ENV_NAMEN.region]: "us-central1" }), fetchFn }))).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("mit offenem BE-02-Gate + injiziertem fetchFn: echter Gemini-F9-Aufruf gegen Vertex EU, andere Funktionen gesperrt", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Zum Stempeln den Bereich Heute nutzen." }) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 16 },
    }), { status: 200, headers: { "content-type": "application/json" } }));

    const gw = hilfeGateway(f9Optionen({ fetchFn }));
    expect(gw).not.toBeNull();
    const r = await hilfeBeantworten({ rolle: "leitung", frage: "Wie stemple ich ein?", modus: "an", gateway: gw, sitzung: S.leitung });
    expect(r.modell.status).toBe("fertig");
    expect(r.modell.kennzeichnung).toMatchObject({ kiGestuetzt: true, entwurf: true });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(String(url)).toBe("https://europe-west3-aiplatform.googleapis.com/v1/projects/centric-prod-synth-01/locations/europe-west3/publishers/google/models/gemini-3.5-flash-lite:generateContent");
    expect(init.headers.authorization).toBe(`Bearer ${SYNTH_KEY}`);
    expect(init.redirect).toBe("error");
    expect(init.body).not.toContain(SYNTH_KEY);

    await expect(gw.ausfuehren(S.leitung, { funktion: "F2", eingabe: { fremdtext: ["x"] } })).rejects.toMatchObject({ code: "KI_FUNKTION" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(typeof erzeugeProduktivesGeminiGateway).toBe("function");
  });
});

describe("S10 Quelltext des Ordners", () => {
  const dateien = readdirSync(ORDNER).filter((f) => f.endsWith(".mjs"));
  const fachdateien = dateien.filter((f) => f !== "gateway.mjs");
  it("die erwarteten Dateien sind da", () => {
    /* 18.12.: dazu die feste Tabelle der Wege (wege.mjs) und die festen Gleichbedeutungsgruppen (synonyme.mjs), beide ohne Import. */
    expect(dateien.sort()).toEqual(["assistent.mjs", "gateway.mjs", "korpus.mjs", "suche.mjs", "synonyme.mjs", "wege.mjs"]);
  });
  it("Fachmodule: kein Import des Gateway-Ordners, keine Erzeugung eines Gateways, Anbieters oder einer Attrappe", () => {
    for (const f of fachdateien) {
      const q = ohneKommentare(readFileSync(path.join(ORDNER, f), "utf8"));
      expect(q, f).not.toMatch(/intelligence\/gateway|\.\.\/gateway\/|gateway\/|erzeugeGateway|erzeugeLiveAnbieter|erzeugeAttrappe|erzeugeAudit|new Limits/);
    }
  });
  it("Fachmodule: kein Netz, keine Umgebungsvariable, kein Dateizugriff, kein Anbieter, keine Ablage", () => {
    for (const f of fachdateien) {
      const q = ohneKommentare(readFileSync(path.join(ORDNER, f), "utf8"));
      expect(q, f).not.toMatch(/\bfetch\s*\(|node:https?|node:net|node:tls|node:dgram|node:child_process|node:fs|undici|XMLHttpRequest|WebSocket|\brequire\s*\(/);
      expect(q, f).not.toMatch(/process\.env|getStore|setJSON|console\./);
      expect(q, f).not.toMatch(/anthropic|openai|bedrock|api\.\w+\.com/i);
    }
  });
  it("Fachmodule: Imports nur aus dem eigenen Ordner, kapsel, leckpruefung, positivliste und rechte", () => {
    const erlaubt = ["./korpus.mjs", "./suche.mjs", "./synonyme.mjs", "./wege.mjs", "../kapsel.mjs", "../leckpruefung.mjs", "../positivliste.mjs", "../../rechte.mjs"];
    for (const f of fachdateien) {
      const q = ohneKommentare(readFileSync(path.join(ORDNER, f), "utf8"));
      for (const m of q.matchAll(/from\s+["']([^"']+)["']/g)) expect(erlaubt, `${f}: ${m[1]}`).toContain(m[1]);
    }
  });
  it("gateway.mjs: nur auditierte Gemini-Fassade, keine Attrappe, kein direktes Netz, kein hartes Schlüssel-Literal", () => {
    const roh = readFileSync(path.join(ORDNER, "gateway.mjs"), "utf8");
    const q = ohneKommentare(roh);
    expect(roh).not.toContain("CENTRIC_KI_ANBIETER_" + "SCHLUESSEL");
    expect(roh).not.toContain("AIza" + "Sy");
    expect(q).not.toMatch(/erzeugeAttrappe|attrappe\.mjs|erzeugeGateway|erzeugeLiveAnbieter|new Limits/);
    expect(q).not.toMatch(/\bfetch\s*\(|node:https?|node:net|node:tls|node:dgram|node:child_process|node:fs|undici|XMLHttpRequest|WebSocket|\brequire\s*\(|console\./);
    expect(q).not.toMatch(/anthropic|openai|bedrock|api\.\w+\.com/i);
    const erlaubtGateway = [
      "node:async_hooks",
      "../../ablage.mjs",
      "../../bestand.mjs",
      "../../raumsperre.mjs",
      "../../ki-loeschkontrolle.mjs",
      "../../schutz.mjs",
      "../../schalter.mjs",
      "../../ki-steuerung.mjs",
      "../../intelligence-buchung.mjs",
      "../../preise.mjs",
      "../../betriebszeit.mjs",
      "../../rechte.mjs",
      "../../schichtmodell-analyse.mjs",
      "../../engine/rechenkern.mjs",
      "../../vorgaben-konflikte.mjs",
      "../alias.mjs",
      "../funktionen/aenderungs-kontext.mjs",
      "../funktionen/leitstand-fakten.mjs",
      "../funktionen/schichtmodell-fakten.mjs",
      "../funktionen/personalansatz-fakten.mjs",
      "../funktionen/planvorschlag-fakten.mjs",
      "../funktionen/gutachten.mjs",
      "../funktionen/rechenkern-gegenrechnung.mjs",
      "../gateway/audit.mjs",
      "../gateway/codes.mjs",
      "../gateway/schalter.mjs",
      "../gateway/schluessel.mjs",
      "../gateway/zaehlerspeicher.mjs",
      "../gateway/router.mjs",
      "../monitoring/guthaben-status.mjs",
      "../monitoring/kunden-zuordnung.mjs",
      "../monitoring/praxistest-budget.mjs",
      "../monitoring/verbrauch-speicher.mjs",
      "../transport/gemini-status.mjs",
      "../transport/gemini-server.mjs",
      "../transport/gemini-dispatcher.mjs",
    ];
    for (const m of q.matchAll(/from\s+["']([^"']+)["']/g)) expect(erlaubtGateway, `gateway.mjs: ${m[1]}`).toContain(m[1]);
    expect(q).toContain("geminiGatePruefen");
    expect(q).toContain("erzeugeProduktivesGeminiGateway");
    expect(q).toMatch(/export function hilfeGateway\(/);
  });
});
