/* ==========================================================================
   BETRIEBS- UND NUTZERDOKUMENTATION (WP-41)

   Hält die Dokumentation an den Code gebunden:
     - jeder relative Verweis in den WP-41-Dokumenten zeigt auf eine Datei,
       die es gibt
     - jede Umgebungsvariable, die der Server liest, steht im
       Betriebshandbuch (eine neue Variable ohne Doku macht diese Prüfung rot)
     - keine Adressen, Digests oder geheimnisartigen Werte in den Dokumenten
       (öffentliches Repository)
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOKS = ["docs/BETRIEBSHANDBUCH.md", "docs/INCIDENT-RUNBOOK.md", "docs/RESTORE-ANLEITUNG.md",
  ...readdirSync(path.join(WURZEL, "docs/handbuch")).filter((f) => f.endsWith(".md")).map((f) => `docs/handbuch/${f}`)];
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8");

describe("Verweise", () => {
  it("alle WP-41-Dokumente gibt es (Betriebshandbuch, Runbook, Restore, sieben Rollen)", () => {
    for (const d of DOKS) expect(existsSync(path.join(WURZEL, d)), d).toBe(true);
    const rollen = ["mitarbeitende", "schichtverantwortung", "planung", "leitung", "kunde-inhaber", "betriebsrat", "betreiber"];
    for (const r of rollen) expect(DOKS, r).toContain(`docs/handbuch/${r}.md`);
  });

  it("jeder relative Markdown-Verweis zeigt auf eine vorhandene Datei", () => {
    const kaputt = [];
    for (const d of DOKS) {
      for (const [, ziel] of lies(d).matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^(https?:|mailto:|#)/.test(ziel)) continue;
        const datei = ziel.split("#")[0];
        if (!existsSync(path.join(WURZEL, path.dirname(d), datei))) kaputt.push(`${d} → ${ziel}`);
      }
    }
    expect(kaputt).toEqual([]);
  });
});

describe("Konfiguration im Betriebshandbuch", () => {
  it("jede vom Server gelesene Variable ist beschrieben", () => {
    const quellen = [];
    const sammeln = (dir) => {
      for (const e of readdirSync(path.join(WURZEL, dir), { withFileTypes: true })) {
        const p = `${dir}/${e.name}`;
        if (e.isDirectory()) sammeln(p);
        else if (/\.mjs$/.test(e.name)) quellen.push(lies(p));
      }
    };
    sammeln("server");
    quellen.push(lies("server.mjs"));
    const namen = new Set();
    for (const q of quellen)
      for (const [, n] of q.matchAll(/\b((?:CENTRIC|REDIS|RESEND|VAPID)_[A-Z0-9_]+)\b/g)) namen.add(n);
    const handbuch = lies("docs/BETRIEBSHANDBUCH.md");
    const fehlt = [...namen].filter((n) => !handbuch.includes(`\`${n}\``)).sort();
    expect(fehlt).toEqual([]);
    expect(namen.size).toBeGreaterThan(20);
    /* … und steht auch in .env.example (als Zuweisung, gern auskommentiert),
       außer reine Offline-CLI-Variablen, die nie in die Laufzeit-.env gehören (F14e). */
    const NUR_OFFLINE_CLI = new Set(["CENTRIC_PFEFFER_ALT", "CENTRIC_PFEFFER_NEU"]);
    const vorlage = lies(".env.example");
    const nichtInVorlage = [...namen]
      .filter((n) => !NUR_OFFLINE_CLI.has(n) && !new RegExp(`^#?\\s*${n}=`, "m").test(vorlage))
      .sort();
    expect(nichtInVorlage).toEqual([]);
    const offlineInVorlage = [...NUR_OFFLINE_CLI]
      .filter((n) => new RegExp(`^#?\\s*${n}=`, "m").test(vorlage))
      .sort();
    expect(offlineInVorlage).toEqual([]);
  });

  it("CENTRIC_VERTRAUTE_PROXYS: überall nur Caddys feste Adresse empfohlen, kein Subnetz-Platzhalter", () => {
    const vorlage = lies(".env.example");
    expect(vorlage).toMatch(/^CENTRIC_VERTRAUTE_PROXYS=<FESTE_ADRESSE_DES_CADDY_CONTAINERS>$/m);
    expect(vorlage).not.toMatch(/SUBNETZ_DES_NETZES_PROXY/);
    expect(lies("BEREITSTELLUNG.md")).toMatch(/nur\s+Caddys feste Adresse/);
    expect(lies("docs/CADDY-UND-XFF.md")).not.toMatch(/CENTRIC_VERTRAUTE_PROXYS=<Subnetz>/);
  });
});

describe("öffentliches Repository", () => {
  it("keine IP-Adressen außer 127.0.0.1, keine Digests, keine Codes, keine Schlüssel", () => {
    for (const d of DOKS) {
      const t = lies(d);
      const ips = [...t.matchAll(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g)].map((m) => m[0]).filter((ip) => ip !== "127.0.0.1");
      expect(ips, d).toEqual([]);
      expect(t, d).not.toMatch(/sha256:[0-9a-f]{64}/);
      expect(t, d).not.toMatch(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/);          // Zugangscode
      expect(t, d).not.toMatch(/\bV-[A-Z0-9]{5}-[A-Z0-9]{5}/);                        // Verwalterschlüssel
      expect(t, d).not.toMatch(/-----BEGIN|ssh-ed25519 AAAA[A-Za-z0-9+/]{20}/);
    }
  });
});

/* K4-P7 (Pfad 0): Vorlage „Neustart-Nachweis" im vorhandenen Vorlagenordner. */
describe("K4-P7: Vorlage Neustart-Nachweis", () => {
  const VORLAGE = "docs/acc45/vorlagen/K4-NEUSTART-NACHWEIS.md";
  it("die Vorlage gibt es und führt Strategie-Nachweis, Bestandsverifikation und Betreiberzugang", () => {
    expect(existsSync(path.join(WURZEL, VORLAGE))).toBe(true);
    const t = lies(VORLAGE);
    for (const n of ["N-1", "N-2", "N-3", "N-4", "N-7", "N-8", "N-9", "N-10", "N-11"]) expect(t, n).toContain(n);
    for (const n of ["N-5", "N-6", "N-12"]) expect(t, `${n} entfällt`).toMatch(new RegExp(`${n}[^\n]*entfällt`));
    expect(t).toContain("bestaende-zaehlen.mjs");
    expect(existsSync(path.join(WURZEL, "deploy/sicherung/hilfen/bestaende-zaehlen.mjs"))).toBe(true);
    expect(t).toMatch(/CENTRIC_ADMIN/);
    expect(t).toMatch(/CENTRIC_PFEFFER/);
    expect(t).toMatch(/beiseite/i);
    expect(t).toMatch(/[Gg]esonderte Produktionsfreigabe/);
    expect(t).toMatch(/Neustart wird NICHT durchgeführt/);
    expect(t).toMatch(/RUNBOOK-ERSTWECHSEL-V4R1\.md/);
    expect(t).toMatch(/nicht\s+gelöscht/);
    expect(t).toMatch(/zustand\/[^\n]*nie/);
    expect(t).toMatch(/[Ww]iderrufene Zugangscodes bleiben ungültig/);
  });
  it("Verweise zeigen auf vorhandene Dateien; keine Hosts, Digests, Codes oder Schlüssel", () => {
    const t = lies(VORLAGE);
    for (const [, ziel] of t.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|mailto:|#)/.test(ziel)) continue;
      expect(existsSync(path.join(WURZEL, "docs/acc45/vorlagen", ziel.split("#")[0])), ziel).toBe(true);
    }
    const ips = [...t.matchAll(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g)].map((m) => m[0]).filter((ip) => ip !== "127.0.0.1");
    expect(ips).toEqual([]);
    expect(t).not.toMatch(/sha256:[0-9a-f]{64}/);
    expect(t).not.toMatch(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/);
    expect(t).not.toMatch(/\bV-[A-Z0-9]{5}-[A-Z0-9]{5}/);
    expect(t).not.toMatch(/-----BEGIN|ssh-ed25519 AAAA/);
  });
});

describe("Doku-Sync: E-01 (WP-14c F6) und D-14 (Monitoring/Runbooks)", () => {
  const SYNC_DOKS = [
    "docs/acc45/wp16c-fragen.md",
    "docs/acc45/wp14c-nachweis.md",
    "docs/BETRIEB-UEBERWACHUNG.md",
    "docs/BETRIEB-ALARMIERUNG.md",
    "docs/BETRIEB-SICHERUNG-KONZEPT.md",
    "docs/betrieb/D23-BE05-WARTUNGSPLAN-RUNBOOK.md",
    "docs/betrieb/D24-BETREIBERSITZUNG-TESTPLAN.md",
  ];

  it("E-01 (WP-14c F6a/F6b/F2) bildet den Betreiberbeschluss 29.11.2026 und den UI-Stand A3 ab", () => {
    const fragen = lies("docs/acc45/wp16c-fragen.md");
    const nachweis = lies("docs/acc45/wp14c-nachweis.md");
    const wp = JSON.parse(lies("docs/acc45/work-packages.json")).pakete.find((p) => p.id === "WP-14c");
    expect(fragen).toContain("Entschieden `29.11.2026` (`E-01`)");
    expect(fragen).toContain("Option A");
    expect(fragen).toContain("meineschichten.jsx");
    expect(fragen).toContain("personalakte.jsx");
    expect(nachweis).toContain("E-01");
    expect(nachweis).toContain("29.11.2026");
    expect(wp?.status).toBe("REVIEW");
    expect(wp?.stufen?.implementiert?.beleg).toContain("2026-11-29");
    expect(wp?.stufen?.integriert?.beleg).toContain("2026-12-23");
  });

  it("D-14 Monitoring & Alarmierung führen 0 EUR, 0 PII, kostenfreie Dienste und Resend-Abgrenzung einheitlich", () => {
    const ueberwachung = lies("docs/BETRIEB-UEBERWACHUNG.md");
    const alarmierung = lies("docs/BETRIEB-ALARMIERUNG.md");
    const konzept = lies("docs/BETRIEB-SICHERUNG-KONZEPT.md");
    const handbuch = lies("docs/BETRIEBSHANDBUCH.md");

    for (const d of [ueberwachung, alarmierung]) {
      expect(d).toContain("D-14");
      expect(d).toContain("0 €");
      expect(d).toContain("UptimeRobot");
      expect(d).toContain("HetrixTools");
      expect(d).toContain("Healthchecks.io");
    }
    expect(ueberwachung).toContain("anmeldebremse");
    expect(ueberwachung).toContain("haertung-soll.json");
    expect(alarmierung).toContain("nicht eingesetzt und nicht genehmigt");
    expect(konzept).toContain("Spanien (EU)");
    expect(konzept).toContain("BE-05");
    for (const ziel of ["BETRIEB-ALARMIERUNG.md", "BETRIEB-SICHERUNGSALARM.md", "betrieb/D23-BE05-WARTUNGSPLAN-RUNBOOK.md", "betrieb/D24-BETREIBERSITZUNG-TESTPLAN.md"]) {
      expect(handbuch).toContain(ziel);
    }
  });

  it("alle aktualisierten Doku-Sync-Dateien haben gültige relative Verweise und keine Geheimnisse/IPs", () => {
    const kaputt = [];
    for (const d of SYNC_DOKS) {
      const t = lies(d);
      for (const [, ziel] of t.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^(https?:|mailto:|#)/.test(ziel)) continue;
        const datei = ziel.split("#")[0];
        if (!existsSync(path.join(WURZEL, path.dirname(d), datei))) kaputt.push(`${d} → ${ziel}`);
      }
      const ips = [...t.matchAll(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g)].map((m) => m[0]).filter((ip) => ip !== "127.0.0.1");
      expect(ips, d).toEqual([]);
      expect(t, d).not.toMatch(/sha256:[0-9a-f]{64}/);
      expect(t, d).not.toMatch(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/);
      expect(t, d).not.toMatch(/\bV-[A-Z0-9]{5}-[A-Z0-9]{5}/);
      expect(t, d).not.toMatch(/-----BEGIN|ssh-ed25519 AAAA[A-Za-z0-9+/]{20}/);
    }
    expect(kaputt).toEqual([]);
  });
});
