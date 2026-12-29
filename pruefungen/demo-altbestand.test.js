/* ==========================================================================
   DEMO-ALTBESTAND-KORRIGIEREN — Tests für werkzeug/demo-altbestand-korrigieren.mjs

   Prüft fail-closed Schutzbedingungen (Allowlist, demo===true, Nicht-Demo-Mandant,
   --dry-run Standard, chmod 600 Backup vor PUT, HTTP 429 ohne Retry, HTTP 409
   1x Retry), beide exakten Vorbedingungs-Patches, Idempotenz im 2. Lauf und
   Erhalt aller Nachbarfelder (insb. zyklus.wochen, § 34a Nordwacht, km-demo-klinik-01).
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  Aufruffehler,
  DEMO_KLINIK_BESTAETIGUNG_ID,
  DEMO_KLINIK_ID,
  DEMO_KLINIK_NACHTRAG_GRUND,
  DEMO_KLINIK_SCHLUESSEL,
  DEMO_SCHAU_BETRIEBE,
  ERLAUBTE_RAEUME,
  STAPLERSCHEIN_ALT_GRUNDLAGE,
  STAPLERSCHEIN_NEU_GRUNDLAGE,
  argumente,
  basisPruefen,
  bestandAltbestandPlan,
  codesAusDatei,
  laufen,
  mandantAltbestandPlan,
  planAnwenden,
} from "../werkzeug/demo-altbestand-korrigieren.mjs";

const tempDirs = [];
function makeTmp(prefix) {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true });
});

function demoSchauBestand() {
  return {
    version: 1,
    mandanten: [
      {
        id: "m-nw",
        name: "Nordwacht Sicherheitsdienste GmbH",
        branche: "sicherheit",
        kontakt: "leitung@nordwacht.de",
        qualifikationen: [
          { id: "q1", name: "Sachkunde §34a", kurz: "SK", harteSperre: true, ebene: "bund", bezug: "taetigkeit", grundlage: "§ 34a Abs. 1a GewO" },
        ],
      },
      {
        id: "m-sb",
        name: "Steinbach Fertigung GmbH",
        branche: "produktion",
        kontakt: "personal@steinbach.de",
        zyklus: { wochen: 4 },
        qualifikationen: [
          { id: "q1", name: "Anlagenführer", kurz: "AF", harteSperre: false, ebene: "betrieb", bezug: "person", grundlage: "Betriebliche Festlegung" },
          { id: "q2", name: "Staplerschein", kurz: "STA", gueltigMonate: 12, nachweisPflicht: true, harteSperre: true, ebene: "bund", bezug: "taetigkeit", grundlage: STAPLERSCHEIN_ALT_GRUNDLAGE },
        ],
      },
    ],
  };
}

function demoKlinikBestand() {
  return {
    version: 1,
    mandanten: [
      {
        id: DEMO_KLINIK_ID,
        name: "Demo Klinik",
        branche: "klinik",
        kontakt: "demo-klinik@example.invalid",
        zyklus: { wochen: 4, tage: ["F", "F", "S", "S", "N", "-", "-"] },
        krankmeldungen: [{ id: "km-demo-klinik-01", person: "pk-bk-01" }],
        abweichungen: {
          "pk-pf-01|2026-12-26": "F",
          [DEMO_KLINIK_SCHLUESSEL]: "N",
        },
        bereitschaft: {
          "pk-ar-01|2026-12-25": { stufe: "st-bd-1", beginn: "18:00", ende: "06:00" },
          [DEMO_KLINIK_SCHLUESSEL]: {
            stufe: "st-rb-1",
            beginn: "20:00",
            ende: "06:00",
            inanspruchnahmen: [{ von: "23:00", bis: "00:30" }],
          },
        },
      },
    ],
  };
}

function jsonResp(status, daten) {
  return {
    status,
    text: async () => JSON.stringify(daten),
  };
}

function createFakeServer({ demos, stateByRoom, tokenDemo = true, schreiben = "voll", putHook = null, getHook = null, anmeldenHook = null }) {
  const puts = [];
  const log = [];
  const sessionMap = new Map();
  let seq = 0;

  const fakeFetch = async (url, init = {}) => {
    const u = new URL(url);
    const key = `${init.method || "GET"} ${u.pathname}`;
    log.push(key);
    const auth = init.headers?.authorization || "";
    const tok = auth.startsWith("Bearer ") ? auth.slice(7) : null;

    if (key === "GET /api/demos") {
      return jsonResp(200, { demos });
    }
    if (key === "POST /api/demo") {
      const body = JSON.parse(init.body || "{}");
      const d = demos.find((x) => x.id === body.id);
      if (!d) return jsonResp(404, { fehler: "nicht-gefunden" });
      const t = `tok-${++seq}`;
      sessionMap.set(t, d.bestand);
      return jsonResp(200, { token: t, demo: tokenDemo, name: d.name || d.id });
    }
    if (key === "POST /api/anmelden") {
      if (anmeldenHook) return anmeldenHook(JSON.parse(init.body || "{}"));
      return jsonResp(401, { fehler: "abgewiesen" });
    }
    if (key === "GET /api/bestand") {
      const raum = sessionMap.get(tok);
      if (!raum) return jsonResp(401, { fehler: "nicht-angemeldet" });
      if (getHook) {
        const override = getHook(raum);
        if (override) return override;
      }
      const st = stateByRoom[raum];
      return jsonResp(200, { demo: tokenDemo, schreiben, etag: st.etag, bestand: JSON.parse(JSON.stringify(st.bestand)) });
    }
    if (key === "PUT /api/bestand") {
      const raum = sessionMap.get(tok);
      if (!raum) return jsonResp(401, { fehler: "nicht-angemeldet" });
      const body = JSON.parse(init.body || "{}");
      if (putHook) {
        const override = putHook(raum, body, stateByRoom[raum]);
        if (override) return override;
      }
      puts.push({ raum, etag: body.etag, hatNachtrag: Object.prototype.hasOwnProperty.call(body, "nachtrag"), nachtrag: body.nachtrag });
      stateByRoom[raum].bestand = JSON.parse(JSON.stringify(body.bestand));
      stateByRoom[raum].etag += 1;
      return jsonResp(200, { ok: true, etag: stateByRoom[raum].etag });
    }
    if (key === "POST /api/abmelden") {
      sessionMap.delete(tok);
      return jsonResp(200, { ok: true });
    }
    return jsonResp(404, { fehler: "unbekannt" });
  };

  return { fakeFetch, puts, log };
}

describe("werkzeug/demo-altbestand-korrigieren.mjs: Aufruf & Allowlist", () => {
  it("lässt nur https/Loopback ohne Pfad/Zugangsdaten zu", () => {
    expect(basisPruefen("https://app.example.org/")).toBe("https://app.example.org");
    expect(basisPruefen("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
    for (const bad of ["http://app.example.org", "https://u:p@app.example.org", "https://app.example.org/api", "ftp://x"]) {
      expect(() => basisPruefen(bad), bad).toThrow(Aufruffehler);
    }
  });

  it("erzwingt explizite Raum-Allowlist (demo-schau, demo-klinik) und --dry-run Standard", () => {
    expect([...ERLAUBTE_RAEUME]).toEqual(["demo-schau", "demo-klinik"]);
    const def = argumente(["--basis", "https://app.example.org"]);
    expect(def.ausfuehren).toBe(false);
    expect(def.raum).toBeNull();
    expect(argumente(["--basis", "https://app.example.org", "--raum", "demo-schau", "--dry-run"]).ausfuehren).toBe(false);
    expect(argumente(["--basis", "https://app.example.org", "--raum", "demo-klinik", "--ausfuehren"]).ausfuehren).toBe(true);
    expect(() => argumente(["--basis", "https://app.example.org", "--dry-run", "--ausfuehren"])).toThrow(Aufruffehler);
    for (const verboten of ["demo-anderer", "kundenraum", "../demo-schau", "prod"]) {
      expect(() => argumente(["--basis", "https://app.example.org", "--raum", verboten]), verboten).toThrow(Aufruffehler);
    }
    expect(() => argumente(["--basis", "https://app.example.org", "--code", "geheim"])).toThrow(/Unbekannte Angabe/);
  });

  it("liest Zugangscodes nur aus regulären chmod-600-Dateien (keine Symlinks)", () => {
    const dir = makeTmp("demo-altbestand-codes-");
    const f = path.join(dir, "codes.txt");
    writeFileSync(f, "# synth\nDEMO-TEST-1\n");
    chmodSync(f, 0o644);
    expect(() => codesAusDatei(f)).toThrow(/lesbar/);
    chmodSync(f, 0o600);
    expect(codesAusDatei(f)).toEqual(["DEMO-TEST-1"]);
    const link = path.join(dir, "codes-link.txt");
    symlinkSync(f, link);
    expect(() => codesAusDatei(link)).toThrow(/reguläre Datei/);
  });
});

describe("werkzeug/demo-altbestand-korrigieren.mjs: Plan & Schutzbedingungen", () => {
  it("erkennt Nicht-Demo- und Fremdmandanten fail-closed in beiden Räumen", () => {
    const fremdKlinik = { id: "m-kunde-echt", name: "Kunde GmbH", branche: "klinik" };
    expect(bestandAltbestandPlan("demo-klinik", [fremdKlinik]).ok).toBe(false);

    const fremdSchau = { id: "m-kunde", name: "Echte Firma", branche: "produktion", kontakt: "it@kunde.example" };
    expect(bestandAltbestandPlan("demo-schau", [fremdSchau]).ok).toBe(false);

    const demoFalse = { ...demoSchauBestand().mandanten[1], demo: false };
    expect(bestandAltbestandPlan("demo-schau", [demoFalse]).ok).toBe(false);
    expect(bestandAltbestandPlan("demo-anderer", []).ok).toBe(false);
  });

  it("lässt alle 3 DEMO_SCHAU_BETRIEBE mit kontakt: undefined zu und repariert q2 bei Steinbach", () => {
    const alleDrei = DEMO_SCHAU_BETRIEBE.map((b, idx) => ({
      id: `m-demo-${idx + 1}`,
      name: b.name,
      branche: b.branche,
      kontakt: undefined,
      ...(b.branche === "produktion"
        ? {
            qualifikationen: [
              { id: "q2", name: "Staplerschein", kurz: "STA", ebene: "bund", bezug: "taetigkeit", grundlage: STAPLERSCHEIN_ALT_GRUNDLAGE },
            ],
          }
        : {}),
    }));
    const plan = bestandAltbestandPlan("demo-schau", alleDrei);
    expect(plan.ok).toBe(true);
    expect(plan.gesamt).toBe(1);
    const sbRepariert = planAnwenden(alleDrei[2], plan.plaene[2].aenderungen);
    expect(sbRepariert.qualifikationen[0]).toMatchObject({
      ebene: "betrieb",
      bezug: "taetigkeit",
      grundlage: STAPLERSCHEIN_NEU_GRUNDLAGE,
    });
  });

  it("lehnt fehlendes kontakt bei unbekanntem name oder abweichender branche fail-closed ab", () => {
    const unbekannterName = { id: "m-x1", name: "Fremdbetrieb GmbH", branche: "produktion", kontakt: undefined };
    expect(bestandAltbestandPlan("demo-schau", [unbekannterName]).ok).toBe(false);

    const falscheBranche = { id: "m-x2", name: "Steinbach Fertigung GmbH", branche: "klinik", kontakt: undefined };
    expect(bestandAltbestandPlan("demo-schau", [falscheBranche]).ok).toBe(false);
  });

  it("lehnt passendes name+branche bei fremdem kontakt weiter fail-closed ab", () => {
    const fremdKontakt = {
      id: "m-x3",
      name: "Steinbach Fertigung GmbH",
      branche: "produktion",
      kontakt: "chef@echtkunde.invalid",
    };
    expect(bestandAltbestandPlan("demo-schau", [fremdKontakt]).ok).toBe(false);
  });

  it("lehnt nicht-string kontakt (123, {}) bei passendem name+branche fail-closed ab", () => {
    const zahl = { id: "m-x4", name: "Steinbach Fertigung GmbH", branche: "produktion", kontakt: 123 };
    const objekt = { id: "m-x5", name: "Steinbach Fertigung GmbH", branche: "produktion", kontakt: {} };
    expect(bestandAltbestandPlan("demo-schau", [zahl]).ok).toBe(false);
    expect(bestandAltbestandPlan("demo-schau", [objekt]).ok).toBe(false);
  });

  it("überspringt Einträge bei nicht erfüllter Vorbedingung (kein Überschreiben manueller Änderungen)", () => {
    const sbCustom = demoSchauBestand().mandanten[1];
    sbCustom.qualifikationen[1].grundlage = "Eigene Betriebsanweisung";
    expect(mandantAltbestandPlan("demo-schau", sbCustom)).toEqual([]);

    const klCustom = demoKlinikBestand().mandanten[0];
    klCustom.bereitschaft[DEMO_KLINIK_SCHLUESSEL].beginn = "21:00";
    expect(mandantAltbestandPlan("demo-klinik", klCustom)).toEqual([]);

    const klAbw = demoKlinikBestand().mandanten[0];
    klAbw.abweichungen[DEMO_KLINIK_SCHLUESSEL] = "F";
    expect(mandantAltbestandPlan("demo-klinik", klAbw)).toEqual([]);
  });

  it("wendet beide Patches exakt an und lässt alle Nachbarfelder unverändert", () => {
    const sbAlt = demoSchauBestand().mandanten[1];
    const sbPlan = mandantAltbestandPlan("demo-schau", sbAlt);
    expect(sbPlan).toHaveLength(1);
    const sbNeu = planAnwenden(sbAlt, sbPlan);
    expect(sbNeu.bestaetigungen).toBeUndefined();
    expect(sbNeu.qualifikationen[1]).toMatchObject({
      id: "q2",
      name: "Staplerschein",
      gueltigMonate: 12,
      nachweisPflicht: true,
      harteSperre: true,
      ebene: "betrieb",
      bezug: "taetigkeit",
      grundlage: STAPLERSCHEIN_NEU_GRUNDLAGE,
    });
    expect(sbNeu.qualifikationen[0]).toEqual(sbAlt.qualifikationen[0]);
    expect(sbNeu.zyklus).toEqual({ wochen: 4 });
    expect(sbAlt.qualifikationen[1].grundlage).toBe(STAPLERSCHEIN_ALT_GRUNDLAGE);
    expect(mandantAltbestandPlan("demo-schau", sbNeu)).toEqual([]);

    const nw = demoSchauBestand().mandanten[0];
    expect(mandantAltbestandPlan("demo-schau", nw)).toEqual([]);

    const klAlt = demoKlinikBestand().mandanten[0];
    const klPlan = mandantAltbestandPlan("demo-klinik", klAlt);
    expect(klPlan).toHaveLength(1);
    const klNeu = planAnwenden(klAlt, klPlan);
    expect(klNeu.abweichungen[DEMO_KLINIK_SCHLUESSEL]).toBe("S");
    expect(klNeu.bereitschaft[DEMO_KLINIK_SCHLUESSEL]).toEqual({
      stufe: "st-rb-1",
      beginn: "22:00",
      ende: "06:00",
      inanspruchnahmen: [{ von: "23:00", bis: "00:30" }],
    });
    expect(klNeu.zyklus).toEqual({ wochen: 4, tage: ["F", "F", "S", "S", "N", "-", "-"] });
    expect(klNeu.krankmeldungen).toEqual([{ id: "km-demo-klinik-01", person: "pk-bk-01" }]);
    expect(klNeu.abweichungen["pk-pf-01|2026-12-26"]).toBe("F");
    expect(klNeu.bereitschaft["pk-ar-01|2026-12-25"]).toEqual({ stufe: "st-bd-1", beginn: "18:00", ende: "06:00" });
    expect(mandantAltbestandPlan("demo-klinik", klNeu)).toEqual([]);
  });
});

describe("werkzeug/demo-altbestand-korrigieren.mjs: End-to-End-Lauf (gemocktes HTTP)", () => {
  it("--dry-run (Standard) macht 0 PUTs und 0 Backups", async () => {
    const backupDir = path.join(makeTmp("demo-alt-dry-"), "sicherung");
    const stateByRoom = {
      "demo-schau": { etag: 10, bestand: demoSchauBestand() },
      "demo-klinik": { etag: 20, bestand: demoKlinikBestand() },
    };
    const { fakeFetch, puts } = createFakeServer({
      demos: [
        { id: "d-sb", bestand: "demo-schau", rolle: "leitung", name: "Demo Steinbach" },
        { id: "d-kl-ol", bestand: "demo-klinik", rolle: "leitung", name: "Demo Klinik OL" },
        { id: "d-kl-pl", bestand: "demo-klinik", rolle: "planer", name: "Demo Klinik Planer" },
      ],
      stateByRoom,
    });
    const out = [];
    const res = await laufen(
      { basis: "http://127.0.0.1:3000", raum: null, ausfuehren: false, sicherung: backupDir, codes: null },
      { fetch: fakeFetch, aus: (z) => out.push(z), jetzt: () => new Date("2026-12-29T17:00:00Z") },
    );
    expect(res).toMatchObject({ ausgang: 0, noetig: 2, geaendert: 0, backups: 0, puts: 0, fehler: 0 });
    expect(puts).toEqual([]);
    expect(stateByRoom["demo-schau"].bestand.mandanten[1].qualifikationen[1].grundlage).toBe(STAPLERSCHEIN_ALT_GRUNDLAGE);
    expect(stateByRoom["demo-klinik"].bestand.mandanten[0].abweichungen[DEMO_KLINIK_SCHLUESSEL]).toBe("N");
  });

  it("--ausfuehren sichert mit 0700/0600, patcht exakt, prüft Rücklesung und ist im 2. Lauf idempotent", async () => {
    const backupDir = path.join(makeTmp("demo-alt-write-"), "sicherung");
    const stateByRoom = {
      "demo-schau": { etag: 11, bestand: demoSchauBestand() },
      "demo-klinik": { etag: 22, bestand: demoKlinikBestand() },
    };
    const { fakeFetch, puts } = createFakeServer({
      demos: [
        { id: "d-sb", bestand: "demo-schau", rolle: "leitung", name: "Demo Steinbach" },
        { id: "d-kl-ol", bestand: "demo-klinik", rolle: "leitung", name: "Demo Klinik OL" },
      ],
      stateByRoom,
    });
    const opts = { basis: "http://127.0.0.1:3000", raum: null, ausfuehren: true, sicherung: backupDir, codes: null };
    const r1 = await laufen(opts, { fetch: fakeFetch, aus: () => {}, jetzt: () => new Date("2026-12-29T17:01:00Z") });
    expect(r1).toMatchObject({ ausgang: 0, noetig: 2, geaendert: 2, backups: 2, puts: 2, fehler: 0 });
    expect(puts).toHaveLength(2);
    const putSchau = puts.find((x) => x.raum === "demo-schau");
    const putKlinik = puts.find((x) => x.raum === "demo-klinik");
    expect(putSchau.hatNachtrag).toBe(false);
    expect(putKlinik.hatNachtrag).toBe(true);
    expect(putKlinik.nachtrag).toEqual({ [DEMO_KLINIK_SCHLUESSEL]: DEMO_KLINIK_NACHTRAG_GRUND });

    // Sicherungsrechte 0700 / 0600 prüfen
    expect(statSync(backupDir).mode & 0o777).toBe(0o700);
    const files = readdirSync(backupDir);
    expect(files).toHaveLength(2);
    for (const f of files) {
      expect(statSync(path.join(backupDir, f)).mode & 0o777).toBe(0o600);
      const parsed = JSON.parse(readFileSync(path.join(backupDir, f), "utf8"));
      expect(parsed.bestand).toBeTruthy();
    }

    // Exakter Zielzustand & unveränderte Nachbarfelder
    expect(stateByRoom["demo-schau"].bestand.mandanten[0].qualifikationen[0].grundlage).toBe(STAPLERSCHEIN_ALT_GRUNDLAGE);
    expect(stateByRoom["demo-schau"].bestand.mandanten[1].qualifikationen[1].ebene).toBe("betrieb");
    expect(stateByRoom["demo-schau"].bestand.mandanten[1].qualifikationen[1].grundlage).toBe(STAPLERSCHEIN_NEU_GRUNDLAGE);
    expect(stateByRoom["demo-klinik"].bestand.mandanten[0].abweichungen[DEMO_KLINIK_SCHLUESSEL]).toBe("S");
    expect(stateByRoom["demo-klinik"].bestand.mandanten[0].bereitschaft[DEMO_KLINIK_SCHLUESSEL].beginn).toBe("22:00");
    expect(stateByRoom["demo-klinik"].bestand.mandanten[0].zyklus.wochen).toBe(4);
    const best = stateByRoom["demo-klinik"].bestand.mandanten[0].bestaetigungen;
    expect(best).toHaveLength(1);
    expect(best[0]).toMatchObject({
      id: DEMO_KLINIK_BESTAETIGUNG_ID,
      personId: "pk-pf-03",
      datum: "2026-12-26",
      dienstId: "N",
      stufe: "achtung",
      grund: DEMO_KLINIK_NACHTRAG_GRUND,
    });
    expect(stateByRoom["demo-schau"].bestand.mandanten[1].bestaetigungen).toBeUndefined();
    // Idempotenz von planAnwenden bei erneutem Aufruf (keine Dublette)
    const klDoppelt = planAnwenden(
      stateByRoom["demo-klinik"].bestand.mandanten[0],
      [{ typ: "demo-klinik-pk-pf-03", id: DEMO_KLINIK_SCHLUESSEL, feld: "x", alt: {}, neu: { abweichung: "S", beginn: "22:00" } }],
    );
    expect(klDoppelt.bestaetigungen).toHaveLength(1);

    // 2. Lauf: strikt idempotent (0 Änderungen, 0 PUTs, 0 weitere Backups)
    const r2 = await laufen(opts, { fetch: fakeFetch, aus: () => {}, jetzt: () => new Date("2026-12-29T17:02:00Z") });
    expect(r2).toMatchObject({ ausgang: 0, noetig: 0, geaendert: 0, backups: 0, puts: 0, fehler: 0 });
    expect(puts).toHaveLength(2);
    expect(readdirSync(backupDir)).toHaveLength(2);
  });

  it("lehnt demo!==true, Nicht-Demo-Code und Backup-Fehler fail-closed ab (0 PUTs)", async () => {
    const backupDir = path.join(makeTmp("demo-alt-reject-"), "sicherung");
    const secretCode = "GEHEIM-CODE-999";
    const stateByRoom = { "demo-klinik": { etag: 1, bestand: demoKlinikBestand() } };

    // 1) GET /api/bestand meldet demo=false
    const s1 = createFakeServer({
      demos: [{ id: "d-kl-ol", bestand: "demo-klinik", rolle: "leitung", name: "Demo Klinik OL" }],
      stateByRoom,
      tokenDemo: false,
    });
    const r1 = await laufen(
      { basis: "http://127.0.0.1:3000", raum: "demo-klinik", ausfuehren: true, sicherung: backupDir, codes: null },
      { fetch: s1.fakeFetch, aus: () => {} },
    );
    expect(r1).toMatchObject({ ausgang: 1, puts: 0, backups: 0 });

    // 2) Code-Anmeldung für Nicht-Demo-Konto — Secret taucht nie in Ausgabe auf
    const lines = [];
    const s2 = createFakeServer({
      demos: [],
      stateByRoom,
      anmeldenHook: () => jsonResp(200, { token: "tok-nondemo", demo: false, name: "Echtkonto" }),
    });
    const r2 = await laufen(
      { basis: "http://127.0.0.1:3000", raum: "demo-klinik", ausfuehren: true, sicherung: backupDir, codes: [secretCode] },
      { fetch: s2.fakeFetch, aus: (z) => lines.push(z) },
    );
    expect(r2).toMatchObject({ ausgang: 1, puts: 0, backups: 0 });
    expect(lines.join("\n")).not.toContain(secretCode);

    // 3) Sicherungsfehler verhindert PUT fail-closed
    const s3 = createFakeServer({
      demos: [{ id: "d-kl-ol", bestand: "demo-klinik", rolle: "leitung", name: "Demo Klinik OL" }],
      stateByRoom,
    });
    const r3 = await laufen(
      { basis: "http://127.0.0.1:3000", raum: "demo-klinik", ausfuehren: true, sicherung: backupDir, codes: null },
      {
        fetch: s3.fakeFetch,
        aus: () => {},
        sicherungFn: () => { throw new Error("Platte voll"); },
      },
    );
    expect(r3).toMatchObject({ ausgang: 1, puts: 0, backups: 0 });
  });

  it("wiederholt einmal bei HTTP 409 und bricht bei HTTP 429 fail-closed ohne Retry ab", async () => {
    const backupDir = path.join(makeTmp("demo-alt-http-"), "sicherung");
    const stateByRoom = { "demo-klinik": { etag: 5, bestand: demoKlinikBestand() } };

    // 1) Einmaliges 409 → frischer Neuversuch erfolgreich
    let putVersuch = 0;
    const s409 = createFakeServer({
      demos: [{ id: "d-kl-ol", bestand: "demo-klinik", rolle: "leitung", name: "Demo Klinik OL" }],
      stateByRoom,
      putHook: () => {
        putVersuch += 1;
        if (putVersuch === 1) return jsonResp(409, { fehler: "etag-konflikt" });
        return null;
      },
    });
    const r409 = await laufen(
      { basis: "http://127.0.0.1:3000", raum: "demo-klinik", ausfuehren: true, sicherung: backupDir, codes: null },
      { fetch: s409.fakeFetch, aus: () => {}, jetzt: () => new Date("2026-12-29T17:03:00Z") },
    );
    expect(r409).toMatchObject({ ausgang: 0, geaendert: 1, puts: 2, fehler: 0 });

    // 2) HTTP 429 beim PUT auf Raum 1 → sofortiger Gesamtabbruch: 0 Retries, Raum 2 nie angefragt, 0 /api/abmelden
    const state429 = {
      "demo-schau": { etag: 5, bestand: demoSchauBestand() },
      "demo-klinik": { etag: 5, bestand: demoKlinikBestand() },
    };
    let put429 = 0;
    const s429 = createFakeServer({
      demos: [
        { id: "d-sb", bestand: "demo-schau", rolle: "leitung", name: "Demo Steinbach" },
        { id: "d-kl-ol", bestand: "demo-klinik", rolle: "leitung", name: "Demo Klinik OL" },
      ],
      stateByRoom: state429,
      putHook: () => {
        put429 += 1;
        return jsonResp(429, { fehler: "zu-viele-anfragen" });
      },
    });
    const r429 = await laufen(
      { basis: "http://127.0.0.1:3000", raum: null, ausfuehren: true, sicherung: backupDir, codes: null },
      { fetch: s429.fakeFetch, aus: () => {}, jetzt: () => new Date("2026-12-29T17:04:00Z") },
    );
    expect(r429).toMatchObject({ ausgang: 1, geaendert: 0, puts: 1, fehler: 1 });
    expect(put429).toBe(1);
    expect(s429.log).toEqual(["GET /api/demos", "POST /api/demo", "GET /api/bestand", "PUT /api/bestand"]);
    expect(s429.log).not.toContain("POST /api/abmelden");
    expect(state429["demo-klinik"].bestand.mandanten[0].abweichungen[DEMO_KLINIK_SCHLUESSEL]).toBe("N");
  });

  it("bricht bei HTTP 409 ABWEICHUNG_VERGANGEN ohne Neuversuch und ohne doppeltes Backup ab", async () => {
    const backupDir = path.join(makeTmp("demo-alt-nachtrag409-"), "sicherung");
    const stateByRoom = { "demo-klinik": { etag: 7, bestand: demoKlinikBestand() } };
    let putCount = 0;
    const s = createFakeServer({
      demos: [{ id: "d-kl-ol", bestand: "demo-klinik", rolle: "leitung", name: "Demo Klinik OL" }],
      stateByRoom,
      putHook: () => {
        putCount += 1;
        return jsonResp(409, { code: "ABWEICHUNG_VERGANGEN", fehler: "braucht einen Plan-Nachtrag mit Grund" });
      },
    });
    const r = await laufen(
      { basis: "http://127.0.0.1:3000", raum: "demo-klinik", ausfuehren: true, sicherung: backupDir, codes: null },
      { fetch: s.fakeFetch, aus: () => {}, jetzt: () => new Date("2026-12-29T19:55:00Z") },
    );
    expect(r).toMatchObject({ ausgang: 1, geaendert: 0, puts: 1, backups: 1, fehler: 1 });
    expect(putCount).toBe(1);
    expect(readdirSync(backupDir)).toHaveLength(1);
  });

  it("bricht bei HTTP 409 mit fachbefunde ohne Neuversuch und ohne doppeltes Backup ab", async () => {
    const backupDir = path.join(makeTmp("demo-alt-fachbef409-"), "sicherung");
    const stateByRoom = { "demo-klinik": { etag: 9, bestand: demoKlinikBestand() } };
    let putCount = 0;
    const s = createFakeServer({
      demos: [{ id: "d-kl-ol", bestand: "demo-klinik", rolle: "leitung", name: "Demo Klinik OL" }],
      stateByRoom,
      putHook: () => {
        putCount += 1;
        return jsonResp(409, { fehler: "fachliche Bestätigung erforderlich", fachbefunde: [{ personId: "pk-pf-03" }] });
      },
    });
    const r = await laufen(
      { basis: "http://127.0.0.1:3000", raum: "demo-klinik", ausfuehren: true, sicherung: backupDir, codes: null },
      { fetch: s.fakeFetch, aus: () => {}, jetzt: () => new Date("2026-12-29T19:58:00Z") },
    );
    expect(r).toMatchObject({ ausgang: 1, geaendert: 0, puts: 1, backups: 1, fehler: 1 });
    expect(putCount).toBe(1);
    expect(readdirSync(backupDir)).toHaveLength(1);
  });
});
