/* ==========================================================================
   SURGE-W88: Caddy-Caching/.br (W23 P2-1), CSV-Formatzeichen (W55), NFC im Lohnexport (W55),
   PSP-Webhook-Bremse (W58 F-05), Rollen-Sitz und BetrVG-Hinweis in der Oberfläche (W37 FIND-W37-04/-05).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { csvText } from "../src/csvfeld.js";
import { demobestand } from "../src/lib/fachlogik.js";
import { lohnLayoutDatei } from "../src/lib/lohn-layouts.js";
import { pspWebhookBehandeln } from "../server/funktionen/psp-webhook.mjs";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("W23 P2-1 Caddy: Caching und Vorkomprimierung ohne schwächere Köpfe", () => {
  const caddy = lies("deploy/website/centric-dienstplanung.de.caddy");
  it.todo("BLOCKED: precompressed br/gzip + max-age fuer Statisches kollidiert mit pruefungen/website-kopfzeilen.test.js (CC-1: eine Cache-Control-Zeile, keine Frist, file_server ohne Argumente) - Betreiberentscheid");
  it("CSP, HSTS, COOP, CORP, Referrer-Policy bleiben unverändert streng", () => {
    expect(caddy).toContain('Strict-Transport-Security "max-age=31536000; includeSubDomains"');
    expect(caddy).toContain('Cross-Origin-Opener-Policy "same-origin"');
    expect(caddy).toContain('Cross-Origin-Resource-Policy "same-origin"');
    expect(caddy).toContain('Referrer-Policy "strict-origin-when-cross-origin"');
    expect(caddy).toContain("default-src 'self'");
    expect(caddy).toContain("script-src 'self'");
    expect(caddy).toContain("frame-ancestors 'none'");
    expect(caddy).toContain("object-src 'none'");
    expect(caddy).not.toMatch(/script-src[^"]*unsafe/);
    expect(caddy).not.toMatch(/Strict-Transport-Security[^\n]*max-age=(?!31536000)/);
  });
});

describe("W55 csvText: führende Unicode-Formatzeichen vor Formelzeichen", () => {
  for (const z of ["\u200B", "\u200D", "\u2060", "\uFEFF", "\u00AD", "\u202E"]) {
    for (const f of ["=", "+", "-", "@"]) {
      it(`U+${z.codePointAt(0).toString(16).toUpperCase()} + ${f} wird entschärft`, () => {
        expect(csvText(`${z}${f}SUMME(A1)`).startsWith("'")).toBe(true);
      });
    }
  }
  it("Formatzeichen vor Tab/CR und gemischt mit Leerzeichen", () => {
    expect(csvText("\u200B\tx")).toContain("'\u200B");
    expect(csvText(" \u200B =1+1").startsWith("'")).toBe(true);
  });
  it("normaler Text bleibt unverändert", () => {
    expect(csvText("Müller")).toBe("Müller");
    expect(csvText("a\u200B=b")).toBe("a\u200B=b");
  });
});

describe("W55 Lohnlayouts: NFD-Eingaben werden NFC", () => {
  it("Name in NFD erscheint im Export als NFC", () => {
    const m = structuredClone(demobestand().mandanten[0]);
    const p = m.personen.find((x) => x.imSchichtdienst !== false);
    Object.assign(p, { personalnummer: "4711", nachname: "Mu\u0308ller", vorname: "Jo\u0308rg", stundenuebertrag: 5000 });
    m.personen = [p];
    const dienst = m.dienstarten.find((d) => d.id) ;
    for (let i = 1; i <= 28; i++) m.abweichungen = { ...(m.abweichungen || {}), [`${p.id}|2026-10-${String(i).padStart(2, "0")}`]: dienst.id };
    for (const id of ["punkt", "breit", "ansi"]) {
      const d = lohnLayoutDatei(m, "2026-10", id);
      expect(d.text).not.toMatch(/u\u0308|o\u0308/);
      if (d.zeilen) expect(d.text).toContain("Müller");
    }
  });
});

describe("W58 F-05: PSP-Webhook mit bremse()", () => {
  it("source bindet bremse aus schutz.mjs ein, vor dem Rumpf-Einlesen", () => {
    const q = lies("server/funktionen/psp-webhook.mjs");
    expect(q).toMatch(/import \{[^}]*bremse[^}]*\} from "\.\.\/lib\/schutz\.mjs"/);
    expect(q.indexOf("await bremse(")).toBeGreaterThan(0);
    expect(q.indexOf("await bremse(")).toBeLessThan(q.indexOf("await rohtextEinlesen("));
  });
  it("antwortet nach Überschreiten der Grenze mit 429 und retry-after", async () => {
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: "x".repeat(32) };
    const anfrage = () => new Request("http://x/api/psp-webhook", { method: "POST", headers: { "content-type": "text/plain", "x-forwarded-for": "203.0.113.88" }, body: "{}" });
    let letzte = null;
    let erste429 = -1;
    for (let i = 0; i < 400 && erste429 < 0; i++) {
      letzte = await pspWebhookBehandeln(anfrage(), { env });
      if (letzte.status === 429) erste429 = i;
      else expect(letzte.status).toBe(415);
    }
    expect(erste429).toBeGreaterThan(0);
    expect(letzte.headers.get("retry-after")).toBeTruthy();
  });
  it("dunkel (404) zählt keine Bremse und bleibt 404", async () => {
    const r = await pspWebhookBehandeln(new Request("http://x/api/psp-webhook", { method: "POST", body: "{}" }), { env: {} });
    expect(r.status).toBe(404);
  });
});

describe("W37 FIND-W37-04/-05: sitzRolle und BetrVG-Hinweis", () => {
  const ea = lies("src/komponenten/einsatz-auswertung.jsx");
  it("sitzRolle wird aus planer-oberflaeche.js importiert (existiert als Export)", () => {
    expect(lies("src/lib/planer-oberflaeche.js")).toMatch(/export function sitzRolle\(/);
    for (const d of ["einsatz-auswertung", "leitstand-hinweise", "vorgaben-probelauf"])
      expect(lies(`src/komponenten/${d}.jsx`)).toMatch(/import \{ sitzRolle \} from "\.\.\/lib\/planer-oberflaeche\.js"/);
  });
  it("keine direkten sitz.person.rolle-Prüfungen mehr", () => {
    for (const d of ["einsatz-auswertung", "leitstand-hinweise", "vorgaben-probelauf"])
      expect(lies(`src/komponenten/${d}.jsx`)).not.toMatch(/sitz\.person\.rolle/);
  });
  it("Einsatzauswertung nennt § 87 Abs. 1 Nr. 6 BetrVG", () => {
    expect(ea).toContain("§ 87 Abs. 1 Nr. 6 BetrVG");
  });
});
