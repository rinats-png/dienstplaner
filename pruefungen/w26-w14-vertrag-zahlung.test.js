/* ==========================================================================
   W26 / W14 — Vertrags-, Buchungs- & Zahlungsfunktionen (V4-A & FEHL-04)

   Ziel-IDs: 01.02, 04.04, 05.02, 64-V4-A, 65, 66, 67, UB-04.2
     - FEHL-04: website/build.py expliziter Opt-in-Schalter
       CENTRIC_WEBSITE_BUCHUNG_FREIGABE == "1" (Default strikt fail-closed).
     - 64-V4-A: Vertragsstatus-Hashkette + externer Hash-Anker,
       Vertragsannahme-Anker, Migrations-Trockenlauf, keine Excel-Brücke.
     - UB-04.2: zahlungsverzug.mjs Tag 0/3/7/13/14, Kulanz, Testrechnungen.
     - 65/66/67 & 04.04/05.02: Laufzeit ohne Auto-Neubindung, harte
       Zahlungs-/Selbstbuchungs-/Löschgates bleiben im Default geschlossen.

   Ausschließlich synthetische Testdaten. 0 Netzaufrufe, 0 echte Zahlungen.
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Prüfungen.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import {
  cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path, { join, resolve } from "node:path";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT } from "../e2e/website.mjs";

import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  VERTRAG_FELDER_OHNE_PERSONEN,
  vertragAnlegen,
  statusWechseln,
  vertragPruefen,
} from "../server/lib/vertragsstatus.mjs";
import {
  vertragLesen,
  vertragSchreiben,
} from "../server/lib/vertragsstatus-ablage.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import {
  annahmeVersionsHash,
  annahmeNachweisErstellen,
  annahmeNachweisPruefen,
  annahmeLesenVerankert,
  annahmeSchreibenVerankert,
} from "../server/lib/vertragsannahme-anker.mjs";
import { migrationTrockenlauf } from "../server/lib/preismigration-2027.mjs";
import {
  ZAHLUNGSZIEL_STANDARD_TAGE,
  KULANZ_TAGE,
  VERZUG_STUFEN,
  faelligkeitAusDatum,
  verzugTermine,
  mandantVerzugAuswerten,
  zahlungsTermine,
} from "../server/lib/zahlungsverzug.mjs";
import { laufzeitAm, kuendigungZum } from "../server/lib/vertragslaufzeit.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ADAPTER_FEHLERCODES,
  produktiverZahlungsadapterHolen,
} from "../server/lib/zahlungsadapter.mjs";
import { erzeugePspHttpAdapter } from "../server/lib/zahlungs-http-transport.mjs";
import {
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_BUCHUNG_AKTIV,
  SEPA_AUTO_EINZUG_ERLAUBT,
} from "../server/lib/sepa-mandat.mjs";
import {
  SELBSTBUCHUNG_FREIGEGEBEN,
  sonderfall,
  historieAnhaengen,
  historieGueltig,
} from "../server/lib/selbstbuchung.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN } from "../server/lib/regelregister.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const WEBSITE = join(WURZEL, "website");
const PY = pythonFinden();
const MODUS = bauModus(PY);
const bauprobe = MODUS === "lauf"
  ? it
  : MODUS === "fehler"
    ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

const SYNTH_PFEFFER = "w14-synth-pfeffer-nur-fuer-pruefung-0123456789";
const SYNTH_PSP_KEY = ["dummy", "test", "w14", "0".repeat(14)].join("-");
const SYNTH_IBAN_DE = "DE89370400440532013000";

function memStore() {
  const m = new Map();
  return {
    async get(k, opts) {
      if (!m.has(k)) return null;
      const v = m.get(k);
      return opts && opts.type === "json" ? structuredClone(v) : v;
    },
    async setJSON(k, v) {
      m.set(k, structuredClone(v));
    },
    async delete(k) {
      m.delete(k);
    },
  };
}

function websiteBuild(webDir, outDir, { args = [], envExtra = {} } = {}) {
  const env = { ...process.env, CENTRIC_OUT: outDir, PYTHONDONTWRITEBYTECODE: "1" };
  delete env.CENTRIC_WEBSITE_BUCHUNG_FREIGABE;
  delete env.CENTRIC_TARIFVORSCHAU;
  Object.assign(env, envExtra);
  return spawnSync(PY, ["-B", "-I", join(webDir, "build.py"), ...args], {
    env,
    cwd: tmpdir(),
    encoding: "utf8",
  });
}

describe("W14 — FEHL-04: website/build.py Buchungsgate (fail-closed Default vs. Opt-in)", () => {
  it("Repo-Konfiguration und Quellcode bleiben im Default strikt fail-closed", () => {
    const buildPy = readFileSync(join(WEBSITE, "build.py"), "utf8");
    expect(buildPy).toContain('BUCHUNG_FREIGABE = os.environ.get("CENTRIC_WEBSITE_BUCHUNG_FREIGABE") == "1"');
    const preise = JSON.parse(readFileSync(join(WEBSITE, "preise.json"), "utf8"));
    const vorschau = JSON.parse(readFileSync(join(WEBSITE, "tarife-vorschau.json"), "utf8"));
    expect(preise.buchungAktiv).not.toBe(true);
    expect(preise.buchung_aktiv).not.toBe(true);
    expect(vorschau.buchungAktiv).toBe(false);
    expect(vorschau.buchung_aktiv).not.toBe(true);
  });

  bauprobe("Default und ungenaue Env-Werte weisen aktivierte Buchung in preise.json ab", () => {
    const tmp = mkdtempSync(join(tmpdir(), "w14-fehl04-preise-"));
    try {
      mkdirSync(join(tmp, "src", "lib"), { recursive: true });
      cpSync(join(WURZEL, "src", "lib", "rechtstext-ausgabe.json"), join(tmp, "src", "lib", "rechtstext-ausgabe.json"));
      for (const feld of ["buchungAktiv", "buchung_aktiv"]) {
        const webKopie = join(tmp, `web-${feld}`);
        cpSync(WEBSITE, webKopie, { recursive: true });
        const daten = JSON.parse(readFileSync(join(webKopie, "preise.json"), "utf8"));
        daten[feld] = true;
        writeFileSync(join(webKopie, "preise.json"), JSON.stringify(daten), "utf8");

        const rDefault = websiteBuild(webKopie, join(tmp, `out-${feld}-default`));
        expect(rDefault.status).not.toBe(0);
        expect(rDefault.stderr).toContain("buchungAktiv/buchung_aktiv muss false bleiben");

        for (const wert of ["0", "true", "yes", " 1", "1 "]) {
          const rBad = websiteBuild(webKopie, join(tmp, `out-${feld}-${wert.trim() || "ws"}`), {
            envExtra: { CENTRIC_WEBSITE_BUCHUNG_FREIGABE: wert },
          });
          expect(rBad.status, `${feld} mit ${JSON.stringify(wert)}`).not.toBe(0);
        }

        const rOptIn = websiteBuild(webKopie, join(tmp, `out-${feld}-optin`), {
          envExtra: { CENTRIC_WEBSITE_BUCHUNG_FREIGABE: "1" },
        });
        expect(rOptIn.status, `${feld} mit Opt-in=1: ${rOptIn.stderr}`).toBe(0);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  bauprobe("tarife-vorschau.json ist ohne Opt-in auch bei fehlendem buchungAktiv oder buchung_aktiv=true gesperrt", () => {
    const tmp = mkdtempSync(join(tmpdir(), "w14-fehl04-vorschau-"));
    try {
      mkdirSync(join(tmp, "src", "lib"), { recursive: true });
      cpSync(join(WURZEL, "src", "lib", "rechtstext-ausgabe.json"), join(tmp, "src", "lib", "rechtstext-ausgabe.json"));
      // 1. buchungAktiv: true -> Default abgewiesen, Opt-in="1" erlaubt
      const webTrue = join(tmp, "web-true");
      cpSync(WEBSITE, webTrue, { recursive: true });
      const tvTrue = JSON.parse(readFileSync(join(webTrue, "tarife-vorschau.json"), "utf8"));
      tvTrue.buchungAktiv = true;
      writeFileSync(join(webTrue, "tarife-vorschau.json"), JSON.stringify(tvTrue), "utf8");
      const rTrueDef = websiteBuild(webTrue, join(tmp, "out-true-def"), { args: ["--tarifvorschau"] });
      expect(rTrueDef.status).not.toBe(0);
      expect(rTrueDef.stderr).toContain("buchungAktiv muss false sein");
      const rTrueOpt = websiteBuild(webTrue, join(tmp, "out-true-opt"), {
        args: ["--tarifvorschau"],
        envExtra: { CENTRIC_WEBSITE_BUCHUNG_FREIGABE: "1" },
      });
      expect(rTrueOpt.status, rTrueOpt.stderr).toBe(0);

      // 2. buchung_aktiv: true neben buchungAktiv: false -> Default abgewiesen, Opt-in="1" erlaubt
      const webSnake = join(tmp, "web-snake");
      cpSync(WEBSITE, webSnake, { recursive: true });
      const tvSnake = JSON.parse(readFileSync(join(webSnake, "tarife-vorschau.json"), "utf8"));
      tvSnake.buchungAktiv = false;
      tvSnake.buchung_aktiv = true;
      writeFileSync(join(webSnake, "tarife-vorschau.json"), JSON.stringify(tvSnake), "utf8");
      const rSnakeDef = websiteBuild(webSnake, join(tmp, "out-snake-def"), { args: ["--tarifvorschau"] });
      expect(rSnakeDef.status).not.toBe(0);
      expect(rSnakeDef.stderr).toContain("buchungAktiv muss false sein");
      const rSnakeOpt = websiteBuild(webSnake, join(tmp, "out-snake-opt"), {
        args: ["--tarifvorschau"],
        envExtra: { CENTRIC_WEBSITE_BUCHUNG_FREIGABE: "1" },
      });
      expect(rSnakeOpt.status, rSnakeOpt.stderr).toBe(0);

      // 3. Fehlendes buchungAktiv -> Default bleibt fail-closed
      const webFehlt = join(tmp, "web-fehlt");
      cpSync(WEBSITE, webFehlt, { recursive: true });
      const tvFehlt = JSON.parse(readFileSync(join(webFehlt, "tarife-vorschau.json"), "utf8"));
      delete tvFehlt.buchungAktiv;
      writeFileSync(join(webFehlt, "tarife-vorschau.json"), JSON.stringify(tvFehlt), "utf8");
      const rFehltDef = websiteBuild(webFehlt, join(tmp, "out-fehlt-def"), { args: ["--tarifvorschau"] });
      expect(rFehltDef.status).not.toBe(0);
      expect(rFehltDef.stderr).toContain("buchungAktiv muss false sein");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("W14 — 64-V4-A: Hashkette, externe Anker & Migrations-Trockenlauf", () => {
  it("erkennt Rollback/Kürzung über externen Vertragsstatus- und Vertragsannahme-Anker fail-closed", async () => {
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(VERTRAG_FELDER_OHNE_PERSONEN).toBe(true);

    const tmp = await mkdtemp(path.join(tmpdir(), "w14-v4a-anker-"));
    try {
      const store = memStore();
      const vertragAnkerPfad = join(tmp, "vertragsstatus-anker.json");
      const annahmeAnkerPfad = join(tmp, "vertragsannahme-anker.json");
      const optVertrag = { ankerPfad: vertragAnkerPfad, pfeffer: SYNTH_PFEFFER };

      const v0 = vertragAnlegen({
        raum: "raum-w14",
        mandantId: "m-w14",
        heute: "2027-01-01",
        durch: "betreiber",
        kaufmaennischeRef: "REF-W14-01",
      });
      expect(v0.ok).toBe(true);
      await vertragSchreiben(store, v0.vertrag, optVertrag);

      const v1 = statusWechseln(v0.vertrag, {
        nach: "aktiv",
        am: "2027-01-02",
        heute: "2027-01-02",
        durch: "betreiber",
        vertragsbeginn: "2027-01-02",
        vermerk: "Aktivierung nach Pruefung",
      });
      expect(v1.ok).toBe(true);
      expect(vertragPruefen(v1.vertrag).ok).toBe(true);
      await vertragSchreiben(store, v1.vertrag, optVertrag);

      const gelesenOk = await vertragLesen(store, "raum-w14", "m-w14", optVertrag);
      expect(gelesenOk.ok).toBe(true);
      expect(gelesenOk.verankert).toBe(true);

      // Rollback auf älteren Stand v0 wird vom externen Anker abgewiesen
      await store.setJSON("vertrag:raum-w14:m-w14", v0.vertrag);
      const gelesenRollback = await vertragLesen(store, "raum-w14", "m-w14", optVertrag);
      expect(gelesenRollback.ok).toBe(false);

      // Vertragsannahme-Anker: leere Kette + Nachweisprüfung + Verankerung
      const kette = [];
      expect(annahmeVersionsHash(kette)).toMatch(/^[0-9a-f]{64}$/);
      const nachweis = annahmeNachweisErstellen(kette, {
        vertragsId: "V4-W14-001",
        zeitstempel: "2027-01-02T09:00:00.000Z",
      });
      expect(annahmeNachweisPruefen(nachweis, { vertragsId: "V4-W14-001", vorgaenger: null })).toEqual({ ok: true });

      const optAnnahme = { ankerPfad: annahmeAnkerPfad, pfeffer: SYNTH_PFEFFER, am: "2027-01-02T09:00:00.000Z" };
      await annahmeSchreibenVerankert(store, "raum-w14", "m-w14", kette, optAnnahme);
      const aOk = await annahmeLesenVerankert(store, "raum-w14", "m-w14", { ankerPfad: annahmeAnkerPfad, pfeffer: SYNTH_PFEFFER });
      expect(aOk.ok).toBe(true);
      expect(aOk.verankert).toBe(true);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("Migrations-Trockenlauf ist idempotent und Repo enthält keine Excel-Übergangsdatei", () => {
    const bestand = {
      mandanten: [{ id: "m-alt", tarif: "basis", aktiveMitarbeiter: 100 }],
      rechnungen: [{ nummer: "R-W14-1", brutto: 89 }],
    };
    const l1 = migrationTrockenlauf(bestand, { heute: "2027-01-01" });
    const l2 = migrationTrockenlauf(bestand, { heute: "2027-01-01" });
    expect(l1.aenderungen).toEqual([]);
    expect(l1.rechnungenUnveraendert).toBe(1);
    expect(l1.bestandHash).toBe(l2.bestandHash);
    expect(l1.rechtsverlustRisiken[0].bestandsschutzErforderlich).toBe(true);

    const excel = spawnSync("git", ["ls-files", "*.xlsx", "*.xls", "*.xlsm", "*.ods"], {
      cwd: WURZEL,
      encoding: "utf8",
    });
    expect(excel.status).toBe(0);
    expect(excel.stdout.trim()).toBe("");
  });
});

describe("W14 — UB-04.2: Zahlungsverzug Tag 0/3/7/13/14, Kulanz & Testrechnungen", () => {
  it("berechnet Fälligkeit, Stufen Tag 0/3/7/13/14 und sperrt niemals bei Kulanz/Testrechnung/Bezahlt", () => {
    expect(ZAHLUNGSZIEL_STANDARD_TAGE).toBe(14);
    expect(KULANZ_TAGE).toBe(14);
    expect(VERZUG_STUFEN.map((s) => s.tag)).toEqual([0, 3, 7, 14]);
    expect(faelligkeitAusDatum("2027-01-01")).toBe("2027-01-15");

    for (const [heute, stufe, sperre] of [
      ["2027-01-15", 0, false],
      ["2027-01-18", 3, false],
      ["2027-01-22", 7, false],
      ["2027-01-28", 7, false],
      ["2027-01-29", 14, true],
    ]) {
      expect(verzugTermine("2027-01-15", heute), heute).toMatchObject({
        aktuelleStufe: stufe,
        leseUndExportNur: sperre,
      });
    }

    const offen = {
      id: "zr-w14-1",
      rechnungsNummer: "RE-W14-1",
      mandantId: "m-w14",
      status: "offen",
      istTestrechnung: false,
      anbieter: "rechnung",
      faelligAm: "2027-01-15",
    };
    expect(mandantVerzugAuswerten([offen], "m-w14", "2027-01-29").leseUndExportNur).toBe(true);
    expect(mandantVerzugAuswerten([{ ...offen, kulanzVerlaengertBis: "2027-02-01" }], "m-w14", "2027-01-29").leseUndExportNur).toBe(false);
    // Ungültiges Kulanzdatum wirkt fail-closed (hebt Sperre nicht auf)
    expect(mandantVerzugAuswerten([{ ...offen, kulanzVerlaengertBis: "2027-02-30" }], "m-w14", "2027-01-29").leseUndExportNur).toBe(true);
    expect(mandantVerzugAuswerten([{ ...offen, istTestrechnung: true }], "m-w14", "2027-01-29").leseUndExportNur).toBe(false);
    expect(mandantVerzugAuswerten([{ ...offen, anbieter: "testausgang" }], "m-w14", "2027-01-29").leseUndExportNur).toBe(false);
    expect(mandantVerzugAuswerten([{ ...offen, status: "bezahlt" }], "m-w14", "2027-01-29").leseUndExportNur).toBe(false);
    expect(mandantVerzugAuswerten([{ ...offen, status: "storniert" }], "m-w14", "2027-01-29").leseUndExportNur).toBe(false);

    const zt = zahlungsTermine([
      { nummer: "R-1", faellig: "2027-01-15", mandantId: "m-w14", brutto: 100 },
      { nummer: "R-2", faellig: "2027-02-15", mandantId: "m-w14", brutto: 100 },
      { art: "storno", bezug: "R-2", nummer: "S-2", mandantId: "m-w14", brutto: -100 },
      { nummer: "R-F", faellig: "2027-03-15", mandantId: "m-fremd", brutto: 100 },
    ], "m-w14", "2027-01-29");
    expect(zt.rechnungen.map((r) => r.nummer)).toEqual(["R-1"]);
    expect(JSON.stringify(zt)).not.toContain("brutto");
  });
});

describe("W14 — 65, 66, 67 sowie 04.04/05.02: Laufzeit & geschlossene Produktivgates", () => {
  it("65: Jahreslaufzeit endet nach 12 Monaten ohne automatische Neubindung; offenes Vorausjahr blockt Kündigung", () => {
    const a = { vertragsbeginn: "2027-01-01", jahresAb: "2027-01-01" };
    expect(laufzeitAm(a, "2027-12-31")).toMatchObject({ art: "jahr", jahresbindungAbgelaufen: false });
    expect(laufzeitAm(a, "2028-01-01")).toMatchObject({ art: "monat", jahresbindungAbgelaufen: true });
    expect(kuendigungZum({ vertragsbeginn: "2027-01-01", jahresAb: "2027-03-01" }, "2027-01-15")).toMatchObject({
      ok: false,
      code: "VORAUSJAHR_OFFEN",
    });
  });

  it("66, 67, 04.04, 05.02: alle realen Zahlungs-, Buchungs- und Löschgates bleiben im Default strikt geschlossen", async () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_LIVE_FREIGEGEBEN).toBe(false);
    expect(SEPA_BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);

    expect(produktiverZahlungsadapterHolen().code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    let netzCalls = 0;
    const adapter = erzeugePspHttpAdapter({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_PSP_KEY,
      fetchFn: async () => { netzCalls += 1; return new Response("{}"); },
    });
    expect((await adapter.mandatErstellen({ mandantId: "m-w14", iban: SYNTH_IBAN_DE })).code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    expect(netzCalls).toBe(0);

    expect(sonderfall({ preisgestaltung: { pilot: { seit: "2027-01-01" } } }, "2027-01-15")).toBeTruthy();
    const kette = historieAnhaengen([], {
      art: "tarif",
      am: "2027-01-01T10:00:00.000Z",
      person: "l1",
      von: "basis",
      zu: "pro",
      ab: "2027-02",
      preisAlt: 89,
      preisNeu: 249,
    });
    expect(historieGueltig(kette)).toBe(true);
    const manipuliert = [{ ...kette[0], preisNeu: 0 }];
    expect(historieGueltig(manipuliert)).toBe(false);
  });
});
