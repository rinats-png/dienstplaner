/* ==========================================================================
   SURGE-W35 — Isolierter `demo-klinik` Seed Helper & CLI
   (Ziel-IDs: 10.03, 16.02, PB-36-07..09)

   Prüft:
     1. Deterministische Konten- & Bestandsdefinitionen (`demoKlinikKonten`):
        5 Rollen (OL, Planer, SV, BR mit `einheit: "ALLE"`, MA), 0 echte
        Geheimnisse/PII, ausschließlich `.invalid`-Kontakte, `DEMO_KENNUNGEN`
        unangetastet.
     2. Idempotenz (2× Seed = 0 Schreibzugriffe im zweiten Lauf, bytegleiche
        Ablage, Stand unverändert), `--pruefen` und `--stichtag`.
     3. Strikte Isolation gegenüber `DEMO_KENNUNGEN` (`demo-schau` mit den
        3 Alt-Demos) sowie bestehenden Nicht-Demo-Räumen.
     4. Sichtbarkeit in `GET /api/demos`, Öffnen über `POST /api/demo` und
        vollständige RBAC-Sichten über `GET /api/bestand` & `GET /api/br-auswertung`
        für OL, Planer, SV, BR (`einheit: "ALLE"`) und MA (inkl. 10.03
        Funktionsdienste, 16.02 Rotationen, PB-36-07..09 Klinik-Isolation).
     5. `--dry-run` (0 Dateizugriffe/0 Mutationen) und `--entfernen`
        (sauberes Zurücksetzen inkl. Sitzungsende, Idempotenz & Re-Seed).
     6. Fail-closed bei ungültigem Stichtag, fehlerhaften CLI-Schaltern,
        belegter Prozesssperre, Fremddaten im Raum und Lese-/Schreibfehlern.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEMO_KLINIK_GRUPPE,
  DEMO_KLINIK_ID,
  DEMO_KLINIK_KONTEN_VORLAGEN,
  DEMO_KLINIK_MODULE,
  DEMO_KLINIK_RAUM,
  DEMO_KLINIK_STICHTAG,
  demoKlinikBestand,
  demoKlinikEntfernen,
  demoKlinikKonten,
  demoKlinikMandant,
  demoKlinikPruefen,
  demoKlinikSeed,
} from "../server/lib/demo-klinik.mjs";
import { DEMO_KENNUNGEN as SERVER_DEMO_KENNUNGEN } from "../server/lib/erstbefuellung.mjs";
import { DEMO_KENNUNGEN as CLIENT_DEMO_KENNUNGEN, demobestand } from "../src/lib/fachlogik.js";
import { brEinheitArt, brKontoEinheit } from "../server/lib/br-einheit.mjs";
import { modulAktiv } from "../server/lib/branchenmodule.mjs";
import { KLAERUNG_HINWEIS } from "../server/lib/klaerung.mjs";
import { SPERRDATEI } from "../server/lib/prozesssperre.mjs";
import { argumente, Aufruffehler, ausfuehren } from "../werkzeug/demo-klinik-seed.mjs";

const STICHTAG = DEMO_KLINIK_STICHTAG;
const WIRT = "surge-w35.example.invalid";
const CLI_PFAD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../werkzeug/demo-klinik-seed.mjs");

async function ablageAbbild(wurzel) {
  const aus = {};
  if (!existsSync(wurzel)) return aus;
  const lauf = async (dir) => {
    for (const eintrag of await readdir(dir, { withFileTypes: true })) {
      const voll = path.join(dir, eintrag.name);
      if (eintrag.isDirectory()) {
        await lauf(voll);
      } else if (eintrag.name !== SPERRDATEI) {
        aus[path.relative(wurzel, voll).split(path.sep).join("/")] = await readFile(voll, "utf8");
      }
    }
  };
  await lauf(wurzel);
  return Object.fromEntries(Object.entries(aus).sort(([a], [b]) => a.localeCompare(b)));
}

describe("SURGE-W35 (1): Synthetische Demo-Konten, BR einheit=ALLE & DEMO_KENNUNGEN-Vertrag", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${STICHTAG}T10:00:00.000Z`));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("definiert deterministische Demo-Konten für OL, Planer, SV, BR (einheit: ALLE) und MA ohne Geheimnisse", () => {
    expect(SERVER_DEMO_KENNUNGEN).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);
    expect(CLIENT_DEMO_KENNUNGEN).toEqual(SERVER_DEMO_KENNUNGEN);
    expect(DEMO_KLINIK_KONTEN_VORLAGEN).toHaveLength(5);

    const mandant = demoKlinikMandant({ stichtag: STICHTAG });
    const kontenA = demoKlinikKonten({ stichtag: STICHTAG });
    const kontenB = demoKlinikKonten();
    expect(kontenA).toEqual(kontenB);
    expect(kontenA.map((e) => e.kuerzel)).toEqual(["OL", "Planer", "SV", "BR", "MA"]);
    expect(kontenA.map((e) => e.konto.rolle)).toEqual([
      "leitung",
      "planer",
      "subplaner",
      "betriebsrat",
      "mitarbeiter",
    ]);

    const schluesselSet = new Set(kontenA.map((e) => e.schluessel));
    const idSet = new Set(kontenA.map((e) => e.konto.id));
    expect(schluesselSet.size).toBe(5);
    expect(idSet.size).toBe(5);

    for (const { schluessel, konto } of kontenA) {
      expect(schluessel).toMatch(/^demo-klinik:[a-z]+$/);
      expect(konto.id).toMatch(/^demo-klinik-[a-z]+$/);
      expect(konto.bestand).toBe(DEMO_KLINIK_RAUM);
      expect(konto.mandantId).toBe(DEMO_KLINIK_ID);
      expect(konto.betrieb).toBe(0);
      expect(konto.gruppe).toBe(DEMO_KLINIK_GRUPPE);
      expect(konto.demo).toBe(true);
      expect(konto.gesperrt).toBe(false);
      expect(konto.angelegt).toBe(`${STICHTAG}T08:00:00.000Z`);
      expect(konto.zugangscode).toBeUndefined();

      const person = mandant.personen.find((p) => p.id === konto.person);
      expect(person, `Person für ${konto.rolle}`).toBeTruthy();
      expect(person.rolle).toBe(konto.rolle);
      expect(person.vorname).toBe("Demo");
    }

    const br = kontenA.find((e) => e.konto.rolle === "betriebsrat");
    expect(br.konto.einheit).toBe("ALLE");
    expect(brKontoEinheit(br.konto)).toBe("ALLE");
    expect(brEinheitArt(mandant, br.konto)).toBe("alle");

    const sv = kontenA.find((e) => e.konto.rolle === "subplaner");
    expect(sv.konto.einheit).toBe("e-st-a");

    const serialisiert = JSON.stringify({ mandant, konten: kontenA });
    expect(mandant.kontakt).toBe("demo-klinik@example.invalid");
    expect(serialisiert).not.toContain("CENTRIC_PFEFFER");
    expect(serialisiert).not.toContain("CENTRIC_ADMIN");
    expect(serialisiert).not.toContain("nordwacht");
    expect(serialisiert).not.toContain("lindenhof");
    expect(serialisiert).not.toContain("steinbach");
  });
});

describe("SURGE-W35 (2): CLI-Lebenszyklus — Idempotenz (2× Seed), --pruefen, --stichtag, --dry-run & --entfernen", () => {
  let wurzel;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${STICHTAG}T10:00:00.000Z`));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w35-cli-"));
  });

  afterEach(async () => {
    vi.useRealTimers();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("lässt die Ablage bei --dry-run und initialem --pruefen völlig unberührt (0 Dateien angelegt)", async () => {
    const leerPfad = path.join(wurzel, "noch-nicht-angelegt");

    const pruefVorher = await ausfuehren(["--pruefen", "--ablage", leerPfad], {});
    expect(pruefVorher.ok).toBe(false);
    expect(pruefVorher.code).toBe(1);
    expect(existsSync(leerPfad)).toBe(false);

    const dry = await ausfuehren(["--dry-run", "--ablage", leerPfad, "--stichtag", STICHTAG], {});
    expect(dry.ok).toBe(true);
    expect(dry.code).toBe(0);
    expect(dry.ergebnis.dryRun).toBe(true);
    expect(dry.ergebnis.bestandGeschrieben).toBe(false);
    expect(dry.ergebnis.kontenAngelegt).toBe(5);
    expect(existsSync(leerPfad)).toBe(false);
  });

  it("arbeitet beim zweifachen Seeden strikt idempotent (0 Schreibvorgänge im 2. Lauf) und unterstützt --stichtag-Wechsel", async () => {
    const env = { CENTRIC_ABLAGE: "dateien" };

    const lauf1 = await ausfuehren(["--ablage", wurzel, "--stichtag", STICHTAG], env);
    expect(lauf1.ok, lauf1.text).toBe(true);
    expect(lauf1.code).toBe(0);
    expect(lauf1.ergebnis.bestandGeschrieben).toBe(true);
    expect(lauf1.ergebnis.kontenAngelegt).toBe(5);
    expect(lauf1.ergebnis.kontenUnveraendert).toBe(0);

    const abbildNachLauf1 = await ablageAbbild(wurzel);
    expect(Object.keys(abbildNachLauf1).length).toBeGreaterThanOrEqual(7);

    const pruef1 = await ausfuehren(["--pruefen", "--ablage", wurzel, "--stichtag", STICHTAG], env);
    expect(pruef1.ok, pruef1.text).toBe(true);
    expect(pruef1.code).toBe(0);

    // Zweiter Lauf mit demselben Stichtag: 0 Schreibzugriffe, byte-identische Ablage
    const lauf2 = await ausfuehren(["--ablage", wurzel, "--stichtag", STICHTAG], env);
    expect(lauf2.ok, lauf2.text).toBe(true);
    expect(lauf2.code).toBe(0);
    expect(lauf2.ergebnis.bestandGeschrieben).toBe(false);
    expect(lauf2.ergebnis.bestandAktion).toBe("unveraendert");
    expect(lauf2.ergebnis.kontenAngelegt).toBe(0);
    expect(lauf2.ergebnis.kontenAktualisiert).toBe(0);
    expect(lauf2.ergebnis.kontenUnveraendert).toBe(5);
    expect(await ablageAbbild(wurzel)).toEqual(abbildNachLauf1);

    // Gezielter Stichtagswechsel aktualisiert Raum und Konten deterministisch
    const neuerStichtag = "2027-01-18";
    const pruefAbweichend = await ausfuehren(["--pruefen", "--ablage", wurzel, "--stichtag", neuerStichtag], env);
    expect(pruefAbweichend.ok).toBe(false);
    expect(pruefAbweichend.code).toBe(1);

    const lauf3 = await ausfuehren(["--ablage", wurzel, "--stichtag", neuerStichtag], env);
    expect(lauf3.ok, lauf3.text).toBe(true);
    expect(lauf3.ergebnis.bestandGeschrieben).toBe(true);
    expect(lauf3.ergebnis.kontenAktualisiert).toBe(5);

    const pruefNeu = await ausfuehren(["--pruefen", "--ablage", wurzel, "--stichtag", neuerStichtag], env);
    expect(pruefNeu.ok, pruefNeu.text).toBe(true);
    expect(pruefNeu.code).toBe(0);

    // Subprozess-Aufruf der CLI (--json + --pruefen) verifiziert direkten Entrypoint & Exit-Code 0
    const sub = spawnSync(
      process.execPath,
      [CLI_PFAD, "--pruefen", "--ablage", wurzel, "--stichtag", neuerStichtag, "--json"],
      { env: { ...process.env, CENTRIC_ABLAGE: "dateien" }, encoding: "utf8", timeout: 20_000 },
    );
    expect(sub.status, sub.stderr).toBe(0);
    expect(JSON.parse(sub.stdout)).toMatchObject({
      ok: true,
      raum: DEMO_KLINIK_RAUM,
      mandantId: DEMO_KLINIK_ID,
      stichtag: neuerStichtag,
      kontenAktuell: 5,
    });
  });
});

describe("SURGE-W35 (3): HTTP-Integration (/api/demos, /api/demo, RBAC 10.03/16.02/PB-36, Isolation & --entfernen)", () => {
  let wurzel;
  let laden;
  let daten;
  let B;
  let kontoSchreiben;
  let ablageSchluessel;
  let auswertungenVergessen;
  let nr = 0;
  const altEnv = {};

  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        "x-forwarded-for": `10.35.1.${(nr % 240) + 1}`,
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(methode === "GET" || !rumpf ? {} : { body: JSON.stringify(rumpf) }),
    }), {});
    const rumpfJson = await res.json().catch(() => ({}));
    return { status: res.status, ...rumpfJson, httpStatus: res.status };
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${STICHTAG}T10:00:00.000Z`));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w35-http-"));
    const neuEnv = {
      CENTRIC_DATEN: wurzel,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: "pfeffer-nur-fuer-surge-w35-pruefung-0123456789",
      CENTRIC_DEMO: "true",
      CENTRIC_BR_GELTUNG_SERVER: "true",
    };
    for (const k of Object.keys(neuEnv)) altEnv[k] = process.env[k];
    Object.assign(process.env, neuEnv);

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    ({ auswertungenVergessen } = await import("../server/lib/br-auswertung.mjs"));
  });

  afterEach(async () => {
    vi.useRealTimers();
    if (typeof auswertungenVergessen === "function") auswertungenVergessen();
    for (const [k, v] of Object.entries(altEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("seedet isoliert neben demo-schau, listet alle 5 Rollen in /api/demos, setzt RBAC durch und räumt mit --entfernen sauber zurück", async () => {
    // 1. Bestehende Alt-Demos (demo-schau mit den 3 DEMO_KENNUNGEN) + fremden Kundenraum anlegen
    const altDemo = demobestand();
    expect(altDemo.mandanten.map((m) => m.id)).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);
    await B.bestandSchreiben(laden(), "demo-schau", altDemo, { durch: "Setup" });
    await B.bestandSchreiben(laden(), "r-echtbetrieb", altDemo, { durch: "Setup" });

    const altGruppen = ["Sicherheitsdienst", "Pflege", "Produktion"];
    for (let i = 0; i < altDemo.mandanten.length; i += 1) {
      const m = altDemo.mandanten[i];
      const lt = m.personen.find((p) => p.rolle === "leitung");
      await kontoSchreiben(laden(), `alt-demo-schau-${i}`, {
        id: `demo-schau-${i}`,
        demo: true,
        name: m.name,
        bestand: "demo-schau",
        rolle: "leitung",
        person: lt.id,
        betrieb: i,
        mandantId: m.id,
        gruppe: altGruppen[i],
        hinweis: `Alt-Demo ${i}`,
        angelegt: `${STICHTAG}T07:00:00.000Z`,
      });
    }
    const echtLt = altDemo.mandanten[0].personen.find((p) => p.rolle === "leitung");
    await kontoSchreiben(laden(), ablageSchluessel("W35E-ECHT-0001"), {
      name: "Echtbetrieb Leitung",
      bestand: "r-echtbetrieb",
      demo: false,
      rolle: "leitung",
      person: echtLt.id,
      betrieb: 0,
      mandantId: altDemo.mandanten[0].id,
      angelegt: `${STICHTAG}T07:00:00.000Z`,
    });

    const demoSchauVorher = JSON.stringify((await B.bestandLesenStreng(laden(), "demo-schau")).bestand);
    const echtVorher = JSON.stringify((await B.bestandLesenStreng(laden(), "r-echtbetrieb")).bestand);

    // 2. CLI-Seed ausführen
    const seedRes = await ausfuehren(["--ablage", wurzel, "--stichtag", STICHTAG], process.env);
    expect(seedRes.ok, seedRes.text).toBe(true);
    expect(SERVER_DEMO_KENNUNGEN).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);
    expect(JSON.stringify((await B.bestandLesenStreng(laden(), "demo-schau")).bestand)).toBe(demoSchauVorher);
    expect(JSON.stringify((await B.bestandLesenStreng(laden(), "r-echtbetrieb")).bestand)).toBe(echtVorher);

    // 3. GET /api/demos listet die 3 Alt-Demos + genau die 5 demo-klinik-Rollen ohne Geheimnisse
    const demosAntwort = await anfrage("/api/demos", { methode: "GET" });
    expect(demosAntwort.status).toBe(200);
    const altEintraege = demosAntwort.demos.filter((d) => d.bestand === "demo-schau");
    const klinikEintraege = demosAntwort.demos.filter((d) => d.bestand === DEMO_KLINIK_RAUM);
    expect(altEintraege).toHaveLength(3);
    expect(klinikEintraege).toHaveLength(5);
    expect(klinikEintraege.map((d) => d.rolle).sort()).toEqual([
      "betriebsrat",
      "leitung",
      "mitarbeiter",
      "planer",
      "subplaner",
    ]);
    expect(klinikEintraege.every((d) => d.gruppe === DEMO_KLINIK_GRUPPE && d.betrieb === 0)).toBe(true);
    expect(JSON.stringify(demosAntwort)).not.toContain("zugangscode");

    // 4. Alle 5 demo-klinik-Konten öffnen über POST /api/demo und setzen RBAC durch
    const sitzungen = {};
    for (const eintrag of klinikEintraege) {
      const s = await anfrage("/api/demo", { rumpf: { id: eintrag.id } });
      expect(s.status, `POST /api/demo für ${eintrag.rolle}: ${JSON.stringify(s)}`).toBe(200);
      expect(s.demo).toBe(true);
      expect(s.rolle).toBe(eintrag.rolle);
      expect(s.token).toBeTruthy();
      sitzungen[eintrag.rolle] = s;
    }

    // 4a. OL (leitung): Vollsicht inkl. 10.03 Funktionsdienst, 16.02 Rotation, PB-36-07..09 Module, keine Verwaltungsrechte
    const olBestand = await anfrage("/api/bestand", { methode: "GET", token: sitzungen.leitung.token });
    expect(olBestand.status).toBe(200);
    expect(olBestand.demo).toBe(true);
    expect(olBestand.schreiben).toBe("voll");
    const mOl = olBestand.bestand.mandanten[0];
    expect(mOl.id).toBe(DEMO_KLINIK_ID);
    expect(mOl.personen).toHaveLength(10);
    for (const mod of DEMO_KLINIK_MODULE) {
      expect(modulAktiv(mOl, mod), `Modul ${mod} aktiv`).toBe(true);
    }
    expect(mOl.funktionsbereiche.map((b) => b.id)).toEqual(["fb-op1", "fb-ana", "fb-endo"]);
    expect(Object.keys(mOl.funktionsPlan)).toHaveLength(3);
    expect(Object.keys(mOl.rotationen)).toHaveLength(3);
    expect(mOl.krankmeldungen).toHaveLength(1);
    expect(mOl.klaerung[0].hinweis).toBe(KLAERUNG_HINWEIS);
    expect(mOl.objekte).toBeUndefined();
    expect(mOl.touren).toBeUndefined();

    const olSperrVersuch = await anfrage("/api/zugang-sperren", {
      rumpf: { alleDesBetriebs: true },
      token: sitzungen.leitung.token,
    });
    expect(olSperrVersuch.status).toBe(403);

    // 4b. Planer (planer): Vollsicht auf Planung (10.03 & 16.02), kein Zugriff auf BR-Auswertung
    const plBestand = await anfrage("/api/bestand", { methode: "GET", token: sitzungen.planer.token });
    expect(plBestand.status).toBe(200);
    expect(plBestand.schreiben).toBe("voll");
    expect(plBestand.bestand.mandanten[0].funktionsbereiche).toHaveLength(3);
    expect(Object.keys(plBestand.bestand.mandanten[0].rotationen)).toHaveLength(3);
    const plBrVersuch = await anfrage("/api/br-auswertung", { methode: "GET", token: sitzungen.planer.token });
    expect(plBrVersuch.status).toBe(403);

    // 4c. SV (subplaner): Einheitsbezogene Sicht (Station A), Vermerk aus fremder Rotation entfernt (RO-3)
    const svBestand = await anfrage("/api/bestand", { methode: "GET", token: sitzungen.subplaner.token });
    expect(svBestand.status).toBe(200);
    expect(svBestand.schreiben).toBe("einheit");
    const mSv = svBestand.bestand.mandanten[0];
    expect(mSv.funktionsbereiche).toEqual([]);
    expect(mSv.funktionsPlan[`pk-pf-01|${STICHTAG}`]).toBe("fb-op1");
    expect(mSv.funktionsPlan[`pk-pf-02|${STICHTAG}`]).toBe("fb-endo");
    const svRotZug = Object.values(mSv.rotationen).find((r) => r.id === "rot-zug-01");
    expect(svRotZug).toBeTruthy();
    expect(svRotZug.vermerk).toBeUndefined();
    expect(Object.values(mSv.rotationen).some((r) => r.id === "rot-ziel-01")).toBe(false);

    // 4d. BR (betriebsrat, einheit: "ALLE"): betriebsweite Lesesicht, 0 Schreibrecht, personenfreie BR-Auswertung 200
    const brBestand = await anfrage("/api/bestand", { methode: "GET", token: sitzungen.betriebsrat.token });
    expect(brBestand.status).toBe(200);
    expect(brBestand.schreiben).toBe("nein");
    expect(brBestand.brGeltungServer).toBe(true);
    const mBr = brBestand.bestand.mandanten[0];
    expect(mBr.personen).toHaveLength(10);
    expect(mBr.funktionsbereiche).toEqual([]);
    expect(mBr.funktionsPlan).toBeUndefined();
    expect(mBr.rotationen).toBeUndefined();
    expect(mBr.krankmeldungen).toEqual([]);
    expect(mBr.klaerung).toBeUndefined();

    const brSchreibVersuch = await anfrage("/api/bestand", {
      methode: "PUT",
      rumpf: { bestand: brBestand.bestand, etag: brBestand.etag },
      token: sitzungen.betriebsrat.token,
    });
    expect(brSchreibVersuch.status).toBe(403);

    let brAusw = await anfrage("/api/br-auswertung", { methode: "GET", token: sitzungen.betriebsrat.token });
    let versuche = 0;
    while (brAusw.httpStatus === 202 && versuche < 60) {
      versuche += 1;
      await new Promise((r) => setTimeout(r, 40));
      brAusw = await anfrage("/api/br-auswertung", { methode: "GET", token: sitzungen.betriebsrat.token });
    }
    expect(brAusw.httpStatus).toBe(200);
    expect(brAusw.status).toBe("fertig");
    expect(brAusw.auswertung && typeof brAusw.auswertung === "object").toBe(true);
    const brJson = JSON.stringify(brAusw.auswertung);
    expect(brJson).not.toContain('"personId"');
    expect(brJson).not.toContain("pk-pf-02");
    expect(brJson).not.toContain("Pflegefach");

    // 4e. MA (mitarbeiter, pk-pf-02): strikte Eigensicht für Funktionsdienst (10.03) und Rotation (16.02)
    const maBestand = await anfrage("/api/bestand", { methode: "GET", token: sitzungen.mitarbeiter.token });
    expect(maBestand.status).toBe(200);
    expect(maBestand.schreiben).toBe("eigenes");
    const mMa = maBestand.bestand.mandanten[0];
    expect(mMa.funktionsPlan).toEqual({ [`pk-pf-02|${STICHTAG}`]: "fb-endo" });
    expect(Object.values(mMa.rotationen).map((r) => r.id)).toEqual(["rot-zug-01"]);
    expect(mMa.krankmeldungen).toEqual([]);
    expect(mMa.klaerung).toBeUndefined();

    // 5. --entfernen --dry-run lässt Sitzungen, Raum und /api/demos unberührt
    const altSitzung = await anfrage("/api/demo", { rumpf: { id: "demo-schau-0" } });
    expect(altSitzung.status).toBe(200);

    const entDry = await ausfuehren(["--entfernen", "--dry-run", "--ablage", wurzel], process.env);
    expect(entDry.ok, entDry.text).toBe(true);
    expect(entDry.ergebnis.dryRun).toBe(true);
    expect(entDry.ergebnis.kontenEntfernt).toBe(5);
    expect((await anfrage("/api/demos", { methode: "GET" })).demos).toHaveLength(8);
    expect((await anfrage("/api/bestand", { methode: "GET", token: sitzungen.leitung.token })).status).toBe(200);

    // 6. Echtes --entfernen räumt nur demo-klinik inkl. Sitzungen ab; demo-schau & Echtbetrieb bleiben 100 % intakt
    const ent = await ausfuehren(["--entfernen", "--ablage", wurzel], process.env);
    expect(ent.ok, ent.text).toBe(true);
    expect(ent.ergebnis.entfernt).toBe(true);
    expect(ent.ergebnis.kontenEntfernt).toBe(5);

    const demosNachEntfernen = await anfrage("/api/demos", { methode: "GET" });
    expect(demosNachEntfernen.demos.map((d) => d.id).sort()).toEqual([
      "demo-schau-0",
      "demo-schau-1",
      "demo-schau-2",
    ]);
    expect((await anfrage("/api/demo", { rumpf: { id: "demo-klinik-ol" } })).status).toBe(404);
    expect((await anfrage("/api/bestand", { methode: "GET", token: sitzungen.leitung.token })).status).toBe(401);
    expect((await anfrage("/api/bestand", { methode: "GET", token: altSitzung.token })).status).toBe(200);
    expect(JSON.stringify((await B.bestandLesenStreng(laden(), "demo-schau")).bestand)).toBe(demoSchauVorher);
    expect(JSON.stringify((await B.bestandLesenStreng(laden(), "r-echtbetrieb")).bestand)).toBe(echtVorher);

    // Zweites --entfernen ist idempotent; erneutes Seeden danach funktioniert sauber
    const ent2 = await ausfuehren(["--entfernen", "--ablage", wurzel], process.env);
    expect(ent2.ok, ent2.text).toBe(true);
    expect(ent2.ergebnis.entfernt).toBe(false);
    expect(ent2.ergebnis.kontenEntfernt).toBe(0);

    const reseed = await ausfuehren(["--ablage", wurzel, "--stichtag", STICHTAG], process.env);
    expect(reseed.ok, reseed.text).toBe(true);
    expect((await anfrage("/api/demos", { methode: "GET" })).demos).toHaveLength(8);
  });
});

describe("SURGE-W35 (4): Fail-closed Härtung — Stichtag, CLI-Validierung, Prozesssperre, Fremdschutz & Speicherfehler", () => {
  let wurzel;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${STICHTAG}T10:00:00.000Z`));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w35-fail-"));
  });

  afterEach(async () => {
    vi.useRealTimers();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("weist ungültige Stichtage und fehlerhafte CLI-Argumente fail-closed ohne Schreibzugriff ab", async () => {
    expect(() => demoKlinikKonten({ stichtag: "2026-02-30" })).toThrow(RangeError);
    expect(() => demoKlinikKonten({ stichtag: "kein-datum" })).toThrow(RangeError);
    expect(() => argumente(["--unbekannt", "--ablage", wurzel], {})).toThrow(Aufruffehler);
    expect(() => argumente(["--pruefen", "--entfernen", "--ablage", wurzel], {})).toThrow(Aufruffehler);
    expect(() => argumente([], {})).toThrow(Aufruffehler);

    const leerPfad = path.join(wurzel, "ungueltig");
    const rDatum = await ausfuehren(["--ablage", leerPfad, "--stichtag", "2026-02-30"], {});
    expect(rDatum.ok).toBe(false);
    expect(rDatum.code).toBe(2);
    expect(existsSync(leerPfad)).toBe(false);

    const rOhneAblage = await ausfuehren(["--stichtag", STICHTAG], {});
    expect(rOhneAblage.ok).toBe(false);
    expect(rOhneAblage.code).toBe(2);
  });

  it("bricht fail-closed ab, wenn die Ablage durch einen fremden lebenden Prozess (.prozess) gesperrt ist", async () => {
    const fremdPid = process.ppid > 1 ? process.ppid : 1;
    await writeFile(
      path.join(wurzel, SPERRDATEI),
      JSON.stringify({ pid: fremdPid, start: `${STICHTAG}T09:59:55.000Z`, rechner: hostname() }),
      "utf8",
    );

    const res = await ausfuehren(["--ablage", wurzel, "--stichtag", STICHTAG], { CENTRIC_ABLAGE: "dateien" });
    expect(res.ok).toBe(false);
    expect(res.code).toBe(1);
    expect(await ablageAbbild(wurzel)).toEqual({});
  });

  it("verweigert Überschreiben und Entfernen fail-closed, falls im Raum Fremdmandanten oder Nicht-Demo-Konten liegen", async () => {
    const altDaten = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = wurzel;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const B = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });

      // Nicht-Demo-Konto auf demo-klinik -> sowohl Seed als auch Entfernen verweigern
      await kontoSchreiben(store, "fremd-echtkonto", {
        name: "Fremder Kundenzugang",
        bestand: DEMO_KLINIK_RAUM,
        rolle: "leitung",
        demo: false,
        betrieb: 0,
        mandantId: DEMO_KLINIK_ID,
      });
      await expect(demoKlinikSeed(store, { stichtag: STICHTAG })).rejects.toThrow(/Nicht-Demo|Fremd/i);
      await expect(demoKlinikEntfernen(store)).rejects.toThrow(/Nicht-Demo|Fremd/i);

      await store.delete("konto:fremd-echtkonto");

      // Fremder Mandant im Raum demo-klinik -> ebenfalls fail-closed verweigern
      const fremdBestand = {
        ...demoKlinikBestand({ stichtag: STICHTAG }),
        mandanten: [{ ...demoKlinikMandant({ stichtag: STICHTAG }), id: "m-fremd-betrieb" }],
      };
      await B.bestandSchreiben(store, DEMO_KLINIK_RAUM, fremdBestand, { durch: "Test" });
      await expect(demoKlinikSeed(store, { stichtag: STICHTAG })).rejects.toThrow(/Fremd|Mandant/i);
      await expect(demoKlinikEntfernen(store)).rejects.toThrow(/Fremd|Mandant/i);
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = altDaten;
    }
  });

  it("behandelt Speicher-Lesefehler und Schreibabbrüche mitten im Konto-Seeding fail-closed mit Rollback", async () => {
    const kaputterLeser = {
      async get() {
        const err = new Error("Simulierter E/A-Lesefehler");
        err.code = "EIO";
        throw err;
      },
      async getWithMetadata() {
        const err = new Error("Simulierter E/A-Lesefehler");
        err.code = "EIO";
        throw err;
      },
      async getMetadata() {
        const err = new Error("Simulierter E/A-Lesefehler");
        err.code = "EIO";
        throw err;
      },
      async list() {
        const err = new Error("Simulierter E/A-Lesefehler");
        err.code = "EIO";
        throw err;
      },
      async setJSON() {
        throw new Error("Darf bei Lesefehler nie schreiben");
      },
      async delete() {
        throw new Error("Darf bei Lesefehler nie löschen");
      },
    };

    await expect(demoKlinikSeed(kaputterLeser, { stichtag: STICHTAG })).rejects.toThrow();
    await expect(demoKlinikPruefen(kaputterLeser, { stichtag: STICHTAG })).rejects.toThrow();
    await expect(demoKlinikEntfernen(kaputterLeser)).rejects.toThrow();

    // Schreibabbruch beim 3. Konto auf frischem Store -> Rollback räumt halb angelegte Demo-Konten & Raum wieder ab
    const altDaten = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = wurzel;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { alleKontenStreng } = await import("../server/lib/konten.mjs");
      const B = await import("../server/lib/bestand.mjs");
      const echterStore = getStore({ name: "centric", consistency: "strong" });

      let kontoSchreibZaehler = 0;
      const fehlerhafterStore = {
        ...echterStore,
        async setJSON(schluessel, daten, opts) {
          if (String(schluessel).startsWith("konto:demo-klinik:")) {
            kontoSchreibZaehler += 1;
            if (kontoSchreibZaehler === 3) {
              const err = new Error("Simulierter Speicherplatzmangel");
              err.code = "ENOSPC";
              throw err;
            }
          }
          return echterStore.setJSON(schluessel, daten, opts);
        },
      };

      await expect(demoKlinikSeed(fehlerhafterStore, { stichtag: STICHTAG })).rejects.toThrow(/Speicherplatzmangel/);
      const verbleibendeKonten = await alleKontenStreng(echterStore);
      const klinikKonten = Object.values(verbleibendeKonten).filter((k) => k && k.bestand === DEMO_KLINIK_RAUM);
      expect(klinikKonten).toEqual([]);
      expect(await B.bestandLesenStreng(echterStore, DEMO_KLINIK_RAUM)).toBeNull();
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = altDaten;
    }
  });
});
