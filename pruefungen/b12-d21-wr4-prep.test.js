/* ==========================================================================
   Bundle-E (W-OP-22): B-12 / D-21, BE-04 (Pentest ohne bezahltes Staging)
   und WR-4 (Betreiber-Wiederherstellung, Technik ohne Personenbenennung).

   Stellt dauerhaft sicher:
   - D-21: gepinntes E-8-Skript (HTTPS-only, keine Weiterleitung, verdeckte
     Eingaben), 90/21-Tage-Grenze für Verwalterschlüssel, geheimnisfreie
     Vollzählung in zugaenge-kontrolle.mjs und konsistente Notfall-Runbooks.
   - BE-04 (§ 8 D-19): STAGING_GATE_AKTIV bleibt bedingt (Standard aus),
     deploy/qa-abnahme ist vollständig isoliert/synthetisch/gehärtet (0 €
     Staging-Mehrkosten, WR-4 aus), alle V1-Scope-Module sind im Repo
     integriert und PENTEST-SCOPE.md sowie pentest.mjs passen zum Stand.
   - WR-4 (§ 20, BE-06 offen): Schalter strikt nur "1", Register standardmäßig
     leer, 0 erfundene/vorbelegte Personen, keine verbotenen Rücksetzkanäle,
     Widerruf vor Freigabe sperrt dauerhaft, CLI fail-closed bei falschem
     Schalterwert, ungültigem --fall, fehlendem Token und überlappendem
     CENTRIC_ZUSTAND.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as WR4 from "../server/lib/betreiber-wiederherstellung.mjs";
import { VERWALTER_GUELTIG_TAGE, VERWALTER_HINWEIS_TAGE, verwalterSchluessel } from "../server/lib/verwalter.mjs";
import { wiederherstellungEpocheQuelle } from "../server/lib/zweifaktor.mjs";
import { NICHT_BOOLESCHE_SCHALTER } from "../server/lib/schalter.mjs";
import { tarifHatFunktion, AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";

vi.setConfig({ testTimeout: 30_000 });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFile(path.join(WURZEL, rel), "utf8");
const PFEFFER = "pfeffer-b12-d21-wr4-prep-0123456789abcdef";
const T0 = Date.UTC(2026, 11, 20, 12, 0, 0);
const TAG_MS = 24 * 60 * 60 * 1000;

let wurzel;
let zustand;
let store;
let getStoreFn;
let K;
let C;

async function isolierterStore(dir) {
  const vorher = process.env.CENTRIC_DATEN;
  process.env.CENTRIC_DATEN = dir;
  try {
    return getStoreFn({ name: "centric", consistency: "strong" });
  } finally {
    process.env.CENTRIC_DATEN = vorher;
  }
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-b12-d21-wr4-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-b12-d21-wr4-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  wiederherstellungEpocheQuelle(async () => "b12-epoche-1");
  const { getStore } = await import("../server/lib/ablage.mjs");
  getStoreFn = getStore;
  store = getStore({ name: "centric", consistency: "strong" });
  K = await import("../server/lib/konten.mjs");
  C = await import("../server/lib/codes.mjs");
});

afterAll(async () => {
  wiederherstellungEpocheQuelle(undefined);
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

describe("D-21: Zugangskontrolle, 90-Tage-Grenze & konsistente Notfall-Runbooks", () => {
  it("E-8-Skript bleibt unverändert gepinnt, HTTPS-only, ohne Weiterleitungen und mit verdeckter Eingabe", async () => {
    const py = await lies("deploy/betreiber/zugaenge-erneuern.py");
    expect(createHash("sha256").update(py).digest("hex"))
      .toBe("7d63626f4aa9c8052bbfdd0bcb4572471c1822a3d5d2848853891912bac04f18");
    expect(py).toContain("if not APP.startswith(\"https://\"):");
    expect(py).toContain("class _KeineWeiterleitung");
    expect(py).toContain("getpass.getpass(");
    expect(py).toContain("finally:");
    expect(VERWALTER_GUELTIG_TAGE).toBe(90);
    expect(VERWALTER_HINWEIS_TAGE).toBe(21);
  });

  it("zugaenge-kontrolle.mjs zählt nur aktive Nicht-Demo-Betreibercodes über alle Räume und leakt keine Werte", async () => {
    const aktiverAdmin = "V-PREP-AKTIV-000000000001";
    const abgelaufenerAdmin = "V-PREP-ABGEL-000000000002";
    const aktiverBetreiber = "PREP-BETR-0001";
    const gesperrterBetreiber = "PREP-GESP-0002";
    const demoBetreiber = "PREP-DEMO-0003";

    await store.setJSON(verwalterSchluessel(aktiverAdmin), {
      name: "Verwalter Synthetisch Aktiv",
      angelegt: "2026-12-01T00:00:00.000Z",
      laeuftAb: new Date(Date.now() + 60 * TAG_MS).toISOString(), // zeit-ok: verwalterListe prüft gegen Systemuhr
      gesperrt: false,
    });
    await store.setJSON(verwalterSchluessel(abgelaufenerAdmin), {
      name: "Verwalter Synthetisch Abgelaufen",
      angelegt: "2026-01-01T00:00:00.000Z",
      laeuftAb: "2026-02-01T00:00:00.000Z",
      gesperrt: false,
    });
    await K.kontoSchreiben(store, C.ablageSchluessel(aktiverBetreiber), {
      name: "Betreiber Synthetisch",
      bestand: "raum-a",
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      mandantId: null,
      angelegt: "2026-12-01T00:00:00.000Z",
    });
    await K.kontoSchreiben(store, C.ablageSchluessel(gesperrterBetreiber), {
      name: "Betreiber Gesperrt",
      bestand: "raum-b",
      rolle: "betreiber",
      gesperrt: true,
      person: null,
      betrieb: 0,
      mandantId: null,
      angelegt: "2026-11-01T00:00:00.000Z",
    });
    await K.kontoSchreiben(store, C.ablageSchluessel(demoBetreiber), {
      name: "Demo Betreiber",
      bestand: "demo-schau",
      rolle: "betreiber",
      demo: true,
      person: null,
      betrieb: 0,
      mandantId: null,
      angelegt: "2026-12-01T00:00:00.000Z",
    });

    const skript = await lies("deploy/betreiber/zugaenge-kontrolle.mjs");
    const res = spawnSync(process.execPath, ["--input-type=module"], {
      cwd: WURZEL,
      input: skript,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        CENTRIC_DATEN: wurzel,
        CENTRIC_ZUSTAND: zustand,
        CENTRIC_ABLAGE: "dateien",
        CENTRIC_PFEFFER: PFEFFER,
      },
    });
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain("Verwalter aktiv 1, mit Faktor 0; Betreibercodes aktiv 1 (alle Räume), mit Faktor 0; Ursprungsschlüssel nicht gesetzt");
    for (const geheim of [aktiverAdmin, abgelaufenerAdmin, aktiverBetreiber, gesperrterBetreiber, demoBetreiber, "Synthetisch", "raum-a", "raum-b"]) {
      expect(res.stdout).not.toContain(geheim);
    }
  });

  it("Betriebsanleitung und Incident-Runbook § 15 sind synchron zum WR-4-CLI-Vertrag", async () => {
    const anl = await lies("docs/BETREIBER-ZUGAENGE-ERNEUERN.md");
    const rb = await lies("docs/INCIDENT-RUNBOOK.md");
    const abschnitt15 = rb.split(/\n## /).find((t) => /^15\. /.test(t)) || "";

    for (const text of [anl, abschnitt15]) {
      expect(text).toContain("CENTRIC_BETREIBER_WR4_FREIGABE=1");
      expect(text).toContain("--fall");
      expect(text).toContain("read -rs T");
      expect(text).toContain("BE-06");
      expect(text).toMatch(/fail-closed/i);
      expect(text).toMatch(/keinen Mastercode/i);
    }
    expect(anl).toContain("CENTRIC_ZUSTAND=/zustand");
  });
});

describe("BE-04 (§ 8 D-19): Pentest-Vorbereitung ohne bezahltes Staging", () => {
  it("staging-gate.yml bleibt bedingt auf STAGING_GATE_AKTIV == 'true' und QA-Umgebung bleibt 0-€-isoliert", async () => {
    const gate = await lies(".github/workflows/staging-gate.yml");
    expect(gate).toContain("vars.STAGING_GATE_AKTIV == 'true'");

    const qaCompose = await lies("deploy/qa-abnahme/compose.yml");
    const qaEnv = await lies("deploy/qa-abnahme/env.qa.beispiel");
    const qaStart = await lies("deploy/qa-abnahme/qa-starten.sh");

    expect(qaCompose).toContain("pull_policy: never");
    expect(qaCompose).toContain("127.0.0.1:3099:3000");
    expect(qaCompose).toContain("user: \"1000:1000\"");
    expect(qaCompose).toContain("read_only: true");
    expect(qaCompose).toContain("cap_drop:");
    expect(qaCompose).toContain("- ALL");
    expect(qaCompose).toContain("no-new-privileges:true");
    expect(qaCompose).toMatch(/deploy:\n      resources:\n        limits:\n          memory: 1g\n(?:\s*#.*\n)*          pids: 2048\n          cpus: "1\.5"/);
    expect(qaCompose).not.toMatch(/^\s+pids_limit:/m);
    expect(qaCompose).toContain("CENTRIC_TESTRAUM_MAIL: \"nein\"");
    for (const leer of ["SMTP_HOST: \"\"", "VAPID_PUBLIC_KEY: \"\"", "VAPID_PRIVATE_KEY: \"\"", "STRIPE_SECRET_KEY: \"\"", "STRIPE_WEBHOOK_SECRET: \"\""]) {
      expect(qaCompose).toContain(leer);
    }
    expect(qaCompose).not.toContain("CENTRIC_BETREIBER_WR4_FREIGABE");
    expect(qaEnv).not.toContain("CENTRIC_BETREIBER_WR4_FREIGABE");
    expect(qaEnv).toContain("CENTRIC_QA_MODUS=1");
    expect(qaEnv).toContain("IMAGE_DIGEST=sha256:");
    expect(qaStart).toContain("exit 3");

    /* Verhaltensprobe: qa-starten.sh verweigert Produktionspfad sofort mit Exit 3. */
    const block = spawnSync("bash", [path.join(WURZEL, "deploy", "qa-abnahme", "qa-starten.sh")], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, QA_DIR: "/opt/apps/centric-dienstplanung" },
    });
    expect(block.status).toBe(3);
  });

  it("alle V1-Pentest-Scope-Module sind integriert; Seeder, Scope-Doc und pentest.mjs sind synthetisch & aktuell", async () => {
    const moduleListe = [
      "server/lib/rechte.mjs",
      "server/lib/codes.mjs",
      "server/lib/zweifaktor.mjs",
      "server/lib/betreiber-zweifaktor.mjs",
      "server/lib/schutz.mjs",
      "server/lib/supportzugriff.mjs",
      "server/lib/ki-loeschkontrolle.mjs",
      "server/lib/betreiber-wiederherstellung.mjs",
      "server/lib/tarifzugriff.mjs",
      "server/lib/preise.mjs",
      "server/lib/pushziel.mjs",
      "server/lib/widerrufbuch.mjs",
      "server/lib/loeschbuch.mjs",
      "server/lib/schluesselepoche.mjs",
    ];
    for (const rel of moduleListe) {
      expect(existsSync(path.join(WURZEL, rel)), rel).toBe(true);
    }
    expect(typeof tarifHatFunktion).toBe("function");
    expect(typeof tarifHatFunktion(AKTUELLE_PREISVERSION, "basis", "R7")).toBe("boolean");

    const seed = await lies("werkzeug/qa-abnahme/seed-qa.mjs");
    expect(seed).toContain("@example.invalid");
    expect(seed).toContain("QA_RAUM_STANDARD = \"qa-abnahme\"");
    expect(seed).not.toMatch(/centric-dienstplanung\.de\b.*["']@/);

    const scope = await lies("docs/acc45/extern/PENTEST-SCOPE.md");
    expect(scope).toContain("STAGING_GATE_AKTIV");
    expect(scope).toContain("kein zusätzlicher kostenpflichtiger Staging-Server");
    expect(scope).toContain("supportzugriff.mjs");
    expect(scope).toContain("betreiber-wiederherstellung.mjs");
    expect(scope).toContain("ki-loeschkontrolle.mjs");
    expect(scope).toContain("tarifHatFunktion");
    expect(scope).not.toContain("WP-32d, noch nicht umgesetzt");
    expect(scope).not.toContain("eingefrorener Staging-Stand");

    const pentest = await lies("pruefungen/pentest.mjs");
    expect(pentest).toContain("pt-alpha");
    expect(pentest).toContain("pt-bravo");
    expect(pentest).not.toContain("app.centric-dienstplanung.de");
    for (const kat of ["API1/A01", "API5/A01", "A07", "A05", "API3/A06", "A10", "A02", "A04"]) {
      expect(pentest, kat).toContain(`owasp: "${kat}"`);
    }
  });
});

describe("WR-4 (§ 20): Fail-Closed-Wächter & Technik ohne Personenbenennung (BE-06 aus)", () => {
  it("Schalter ist dokumentiert, standardmäßig AUS in Compose/QA und akzeptiert ausschließlich exakt '1'", async () => {
    expect(NICHT_BOOLESCHE_SCHALTER).toHaveProperty("CENTRIC_BETREIBER_WR4_FREIGABE");
    const prodCompose = await lies("deploy/compose.yml");
    expect(prodCompose).not.toContain("CENTRIC_BETREIBER_WR4_FREIGABE");
    const haertung = JSON.parse(await lies("deploy/haertung-soll.json"));
    expect(JSON.stringify(haertung)).toContain("CENTRIC_BETREIBER_WR4_FREIGABE");

    expect(WR4.wr4SchalterAn({ CENTRIC_BETREIBER_WR4_FREIGABE: "1" })).toBe(true);
    expect(WR4.wr4SchalterAn({ CENTRIC_BETREIBER_WR4_FREIGABE: " 1 " })).toBe(true);
    for (const aus of [undefined, null, "", "0", "2", "true", "TRUE", "ja", "yes", "on", "1\n1"]) {
      expect(WR4.wr4SchalterAn({ CENTRIC_BETREIBER_WR4_FREIGABE: aus }), String(aus)).toBe(false);
    }

    const src = await lies("server/lib/betreiber-wiederherstellung.mjs");
    const cli = await lies("werkzeug/betreiber-2fa-zuruecksetzen.mjs");
    expect(src).not.toMatch(/@centric-dienstplanung\.de/i);
    expect(cli).not.toMatch(/@centric-dienstplanung\.de/i);
    expect(src).not.toContain("Rinat");
    expect(cli).not.toContain("Rinat");
  });

  it("verbotene Kanalvarianten, ungültige Aktenzeichen, fehlende Rohwerte in Liste & Widerruf vor Freigabe", async () => {
    const sepDaten = await mkdtemp(path.join(tmpdir(), "centric-wr4-prep-d-"));
    const sepZustand = await mkdtemp(path.join(tmpdir(), "centric-wr4-prep-z-"));
    try {
      const s = await isolierterStore(sepDaten);
      const envAn = { CENTRIC_BETREIBER_WR4_FREIGABE: "1" };
      const envTrue = { CENTRIC_BETREIBER_WR4_FREIGABE: "true" };
      const traeger = { id: "t-prep-1", personId: "op-prep", zugangKennung: "op-z-prep", faktorKennung: "op-f-prep" };

      expect((await WR4.wr4VertrauenspersonenListe(s)).length).toBe(0);
      expect((await WR4.wr4VertrauenspersonHinterlegen({
        store: s, personId: "vp-x", zugangKennung: "z-x", faktorId: "f-x",
        verifikationsArt: "persoenlich", hinterlegtVon: "admin", traeger, ms: T0, env: envTrue, verz: sepZustand,
      })).ok).toBe(false);

      for (const bad of [" EMAIL ", "Mail", "e-mail", "SMS", "Mastercode", "bypass", "telefon", ""]) {
        expect((await WR4.wr4VertrauenspersonHinterlegen({
          store: s, personId: "vp-bad", zugangKennung: "z-bad", faktorId: "f-bad",
          verifikationsArt: bad, hinterlegtVon: "admin", traeger, ms: T0, env: envAn, verz: sepZustand,
        })).ok, bad).toBe(false);
      }

      /* Groß-/Kleinschreibung darf Selbstbenennung nicht umgehen. */
      expect((await WR4.wr4VertrauenspersonHinterlegen({
        store: s, personId: "Admin", zugangKennung: "z-case", faktorId: "f-case",
        verifikationsArt: "persoenlich", hinterlegtVon: "admin", traeger, ms: T0, env: envAn, verz: sepZustand,
      })).ok).toBe(false);

      const vp = await WR4.wr4VertrauenspersonHinterlegen({
        store: s, personId: "vp-synth-1", zugangKennung: "vp-synth-zugang-geheim", faktorId: "vp-synth-faktor-geheim",
        verifikationsArt: "hardware_token", hinterlegtVon: "admin", traeger, ms: T0, env: envAn, verz: sepZustand,
      });
      expect(vp.ok).toBe(true);

      const rohRegister = await s.get("betreiber-wr4:register", { type: "json" });
      expect(JSON.stringify(rohRegister)).not.toContain("vp-synth-zugang-geheim");
      expect(JSON.stringify(rohRegister)).not.toContain("vp-synth-faktor-geheim");
      expect(rohRegister.eintraege[0].zugangKennungHash).toMatch(/^[0-9a-f]{64}$/);
      expect(rohRegister.eintraege[0].faktorIdHash).toMatch(/^[0-9a-f]{64}$/);

      const liste = await WR4.wr4VertrauenspersonenListe(s);
      expect(liste).toHaveLength(1);
      expect(liste[0].zugangKennungHash).toMatch(/^[0-9a-f]{64}$/);
      expect(liste[0].faktorIdHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(liste)).not.toContain("vp-synth-zugang-geheim");
      expect(JSON.stringify(liste)).not.toContain("vp-synth-faktor-geheim");

      const fall = await WR4.wr4FallEroeffnen({ store: s, traeger, ms: T0 + 10_000, env: envAn, verz: sepZustand });
      expect(fall.ok).toBe(true);

      for (const az of ["", "AZ MIT LEER", "A".repeat(41), "AZ\nINJECT"]) {
        expect((await WR4.wr4FallFreigeben({
          store: s, fallId: fall.fallId, vpId: vp.id,
          bestaetigung: { zugangKennung: "vp-synth-zugang-geheim", faktorId: "vp-synth-faktor-geheim", verfahren: "hardware_token", aktenzeichen: az },
          ms: T0 + 20_000, env: envAn, verz: sepZustand,
        })).ok, JSON.stringify(az)).toBe(false);
      }

      /* VP widerrufen, solange der Fall noch „offen“ ist -> spätere Freigabe strikt blockiert. */
      const wid = await WR4.wr4VertrauenspersonWiderrufen({
        store: s, vpId: vp.id, widerrufenVon: "admin", grund: "test-widerruf", ms: T0 + 25_000, verz: sepZustand,
      });
      expect(wid.ok).toBe(true);
      expect((await WR4.wr4FallFreigeben({
        store: s, fallId: fall.fallId, vpId: vp.id,
        bestaetigung: { zugangKennung: "vp-synth-zugang-geheim", faktorId: "vp-synth-faktor-geheim", verfahren: "hardware_token", aktenzeichen: "AZ-NACH-WID" },
        ms: T0 + 30_000, env: envAn, verz: sepZustand,
      })).ok).toBe(false);
    } finally {
      await rm(sepDaten, { recursive: true, force: true });
      await rm(sepZustand, { recursive: true, force: true });
    }
  });

  it("CLI betreiber-2fa-zuruecksetzen.mjs bricht fail-closed bei Schalter='true', schlechter --fall, fehlendem Token und überlappendem CENTRIC_ZUSTAND ab", async () => {
    const cli = path.join(WURZEL, "werkzeug", "betreiber-2fa-zuruecksetzen.mjs");
    const code = "PREP-CLI-0001";
    const cliDaten = await mkdtemp(path.join(tmpdir(), "centric-wr4-cli-d-"));
    const cliZustand = await mkdtemp(path.join(tmpdir(), "centric-wr4-cli-z-"));
    try {
      const s = await isolierterStore(cliDaten);
      await K.kontoSchreiben(s, C.ablageSchluessel(code), {
        name: "Betreiber CLI Prep",
        bestand: "raum-cli",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        angelegt: "2026-12-01T00:00:00.000Z",
      });
      await chmod(cliDaten, 0o700);

      const lauf = (args, eingabe, extraEnv = {}) => spawnSync(process.execPath, [cli, ...args], {
        input: eingabe,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          CENTRIC_DATEN: cliDaten,
          CENTRIC_ZUSTAND: cliZustand,
          CENTRIC_ABLAGE: "dateien",
          CENTRIC_PFEFFER: PFEFFER,
          ...extraEnv,
        },
      });

      const rFehlendToken = lauf(["--ja", "--fall", "W-AAAAAAAAAAAAAAAA"], `${code}\n`, { CENTRIC_BETREIBER_WR4_FREIGABE: "1" });
      expect(rFehlendToken.status).toBe(1);
      expect(rFehlendToken.stderr).toContain("Token");

      const rSchalterTrue = lauf(["--ja", "--fall", "W-AAAAAAAAAAAAAAAA"], `${code}\ntok\n`, { CENTRIC_BETREIBER_WR4_FREIGABE: "true" });
      expect(rSchalterTrue.status).toBe(1);
      expect(rSchalterTrue.stderr).toContain("CENTRIC_BETREIBER_WR4_FREIGABE");

      const rBadFall = lauf(["--ja", "--fall", "W-BAD"], `${code}\ntok\n`, { CENTRIC_BETREIBER_WR4_FREIGABE: "1" });
      expect(rBadFall.status).toBe(1);
      expect(rBadFall.stderr).toContain("Fallkennung");

      const rOverlap = lauf(["--ja", "--fall", "W-AAAAAAAAAAAAAAAA"], `${code}\ntok\n`, {
        CENTRIC_BETREIBER_WR4_FREIGABE: "1",
        CENTRIC_ZUSTAND: path.join(cliDaten, "zustand-innen"),
      });
      expect(rOverlap.status).toBe(1);
      expect(rOverlap.stderr).toMatch(/WR-4-Vorgangsbuch ist nicht lesbar|Ablage/);
    } finally {
      await rm(cliDaten, { recursive: true, force: true });
      await rm(cliZustand, { recursive: true, force: true });
    }
  });
});
