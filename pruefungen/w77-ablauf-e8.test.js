// W77: Ablaufblatt E-8 und gebündeltes Deploy. Ein einziger Compose-Aufruf (compose.yml + compose.override.yml im
// App-Verzeichnis, CLAUDE.md „Betrieb“), lebende Anleitungen angeglichen, keine kaputten Abschnittsverweise in
// DIREKT-DEPLOY, offene Punkte als Entscheidung markiert.
import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";

const lies = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");
const AUFRUF = "docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web";

describe("W77 Ablaufblatt", () => {
  it("das Blatt nennt genau einen Compose-Aufruf und das Verzeichnis", async () => {
    const b = await lies("docs/acc45/ABLAUF-E8-DEPLOY.md");
    expect(b).toContain(AUFRUF);
    expect(b).toContain("/opt/apps/centric-dienstplanung");
    const ablauf = b.slice(0, b.indexOf("## 10."));
    const formen = new Set([...ablauf.matchAll(/`(docker compose [^`]*up -d[^`]*)`/g)].map((m) => m[1]));
    expect([...formen]).toEqual([AUFRUF]);
  });
  it("Kontrollskript-Wechsel steht nach dem Deploy (W-1 angenommen)", async () => {
    const b = await lies("docs/acc45/ABLAUF-E8-DEPLOY.md");
    expect(b.indexOf("## 4. Gebündeltes Deploy")).toBeLessThan(b.indexOf("## 5. Kontrollskript wechseln"));
    expect(b).toMatch(/W-1[^\n]*angenommen/);
  });
  it("offene Punkte sind als Entscheidung markiert", async () => {
    const b = await lies("docs/acc45/ABLAUF-E8-DEPLOY.md");
    for (const w of ["W-3", "W-4", "W-5", "W-7", "W-8"]) {
      expect(b).toMatch(new RegExp(`\\*\\*${w}[^\\n]*offen, Entscheidung Koordinator bzw\\. Betreiber`));
    }
  });
  it("lebende Anleitungen nutzen den einen Aufruf; compose.lokal.yml ist weg", async () => {
    const e8 = await lies("docs/acc45/E8-ZUGANGSERNEUERUNG-ABLAUF.md");
    const dd = await lies("docs/acc45/DIREKT-DEPLOY-2026-12-02.md");
    const hb = await lies("docs/BETRIEBSHANDBUCH.md");
    expect(e8).toContain(AUFRUF);
    expect(dd).toContain(AUFRUF);
    expect(dd).not.toMatch(/compose\.lokal\.yml/);
    expect(hb).not.toMatch(/`docker compose up -d --force-recreate/);
  });
  it("DIREKT-DEPLOY verweist nicht mehr auf fehlende Abschnitte 0–6", async () => {
    const dd = await lies("docs/acc45/DIREKT-DEPLOY-2026-12-02.md");
    expect(dd).not.toMatch(/Abschnitt(e)? [0-6]\b|in 5\b|Abschnitt 4|0–5|0–6/);
    expect(dd).toContain("ABLAUF-E8-DEPLOY.md");
  });
});
