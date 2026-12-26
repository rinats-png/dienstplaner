/* ==========================================================================
   EGM-Restpakete (W-OP-03):
     - C14: direkter Race-Test (`preisCacheInvalidieren()` während laufendem
       `preisCacheAusStoreLaden()`, inkl. Reject nach Invalidierung + Neuladen)
     - C15: unterscheidender Test mit dynamischer aktiver Preisversion (anderes
       `pilot.hoechstKunden`) gegen Altversion mit eigenem `pilot` und `pilot: null`
     - N01: `tarifWechseln` lehnt explizit `zweiterFaktor !== true` fail-closed ab
     - N02: `dynamischeVersionValidieren` normalisiert weggelassenes `apiBudget` /
       `apiBudgetErhoehung` auf striktes `null`
     - N03: zurückgestellte Nacharbeit (Konflikt mit W-OP-02: erfordert
       Änderung an Route `/api/vertragsunterlagen` in gesperrter
       `server/funktionen/daten.mjs` i. V. m. `schluessel` in
       `server/lib/vertragsannahme.mjs`)
     - D03: Basis-Konsistenzprüfung `vertrag:*` / `vertragsstatus-anker.json` /
       `CENTRIC_PFEFFER` in `deploy/sicherung/hilfen/bestaende-zaehlen.mjs`
       (inkl. Fallback `"nicht-pruefbar"` für ältere `$ALT_BILD`-Container)
   Rein synthetische Testdaten, Wegwerfverzeichnisse.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1219,
  PREISVERSION_2027,
  aktivePreisversionId,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
  preisCacheStand,
  preisversion,
  tarifWechseln,
} from "../server/lib/preise.mjs";
import {
  PREISVERWALTUNG_AKTIV_KEY,
  PREISVERWALTUNG_VERSIONEN_KEY,
  preisCacheAusStoreLaden,
} from "../server/lib/preisverwaltung.mjs";
import { preisgestaltungVertragFehler } from "../server/lib/intelligence-buchung.mjs";
import { vertragAnlegen, statusWechseln } from "../server/lib/vertragsstatus.mjs";
import { VERTRAG_ANKER_DATEI, vertragSchreiben } from "../server/lib/vertragsstatus-ablage.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ZAEHLEN_SRC = readFileSync(path.join(WURZEL, "deploy", "sicherung", "hilfen", "bestaende-zaehlen.mjs"), "utf8");
const PFEFFER = "pfeffer-egm-rest-d03-nur-synthetisch-0123456789";

const tempDirs = [];
async function tempVerz(name) {
  const d = await mkdtemp(path.join(tmpdir(), `centric-egm-rest-${name}-`));
  tempDirs.push(d);
  return d;
}

afterEach(async () => {
  preisCacheInvalidieren();
  while (tempDirs.length) {
    await rm(tempDirs.pop(), { recursive: true, force: true });
  }
});

function dynamischeBasis(extra = {}) {
  const klon = JSON.parse(JSON.stringify(preisversion(PREISVERSION_2027)));
  return { ...klon, ...extra };
}

describe("C14: direkter Race-Test bei preisCacheInvalidieren() während laufendem Laden", () => {
  it("verwirft langsamen Ladevorgang nach zwischenzeitlichem preisCacheInvalidieren()", async () => {
    const dynId = "2027-08-egm-c14-race";
    let freigeben;
    const langsamerStore = {
      async get(schluessel) {
        if (schluessel === PREISVERWALTUNG_VERSIONEN_KEY) {
          await new Promise((resolve) => { freigeben = resolve; });
          return { [dynId]: { status: "aktiv", gueltigAb: "2027-08-01", daten: dynamischeBasis() } };
        }
        if (schluessel === PREISVERWALTUNG_AKTIV_KEY) return { versionId: dynId };
        return null;
      },
    };

    const laufend = preisCacheAusStoreLaden(langsamerStore, { force: true, jetztMs: 1_800_000_000_000 });
    preisCacheInvalidieren();
    freigeben();

    const erg = await laufend;
    expect(erg.quelle).toBe("stale_verworfen");
    expect(aktivePreisversionId()).toBe(AKTUELLE_PREISVERSION);
    expect(preisCacheStand().dynamischeIds).not.toContain(dynId);
  });

  it("ein nach Invalidierung+Neuladen fehlgeschlagener alter Ladevorgang leert den neuen Cache nicht", async () => {
    const neuId = "2027-09-egm-c14-neu";
    let ablehnen;
    const fehlerStore = {
      async get(schluessel) {
        if (schluessel === PREISVERWALTUNG_VERSIONEN_KEY) {
          await new Promise((_, reject) => { ablehnen = reject; });
        }
        return null;
      },
    };
    const neuerStore = {
      async get(schluessel) {
        if (schluessel === PREISVERWALTUNG_VERSIONEN_KEY) {
          return { [neuId]: { status: "aktiv", gueltigAb: "2027-09-01", daten: dynamischeBasis() } };
        }
        if (schluessel === PREISVERWALTUNG_AKTIV_KEY) return { versionId: neuId };
        return null;
      },
    };

    const alt = preisCacheAusStoreLaden(fehlerStore, { force: true, jetztMs: 1_800_000_010_000 });
    preisCacheInvalidieren();
    const frisch = await preisCacheAusStoreLaden(neuerStore, { force: true, jetztMs: 1_800_000_010_500 });
    expect(frisch.aktivVersionId).toBe(neuId);

    ablehnen(new Error("Netzwerkfehler simuliert"));
    const altErg = await alt;
    expect(altErg.ok).toBe(false);
    expect(aktivePreisversionId()).toBe(neuId);
    expect(preisCacheStand().dynamischeIds).toContain(neuId);
  });
});

describe("C15: unterscheidende Pilotgrenze je Vertragsversion bei abweichender aktiver Version", () => {
  it("Vertragsversion mit eigenem pilot.hoechstKunden sticht die abweichende aktive Version; pilot:null fällt auf sie zurück", () => {
    const dynId = "2027-08-egm-c15-pilot4";
    const daten = dynamischeBasis();
    daten.rabatte.pilot = { prozent: 20, monate: 12, hoechstKunden: 4, kostenloseTage: 60, monatsgenau: true };
    preisCacheAktualisieren({
      versionen: { [dynId]: { status: "aktiv", gueltigAb: "2027-08-01", daten } },
      aktivVersionId: dynId,
    });

    const pilotM = (version, nummer) => ({
      id: "egm-mandant-c15",
      preisversion: version,
      preisgestaltung: { pilotrabatt: { nummer, seit: "2027-01-01" } },
    });

    // PREISVERSION_1219 hat hoechstKunden=10, dynId hat hoechstKunden=4: Vertragsversion gewinnt.
    expect(preisgestaltungVertragFehler(pilotM(PREISVERSION_1219, 10), null)).toBeNull();
    expect(preisgestaltungVertragFehler(pilotM(dynId, 4), null)).toBeNull();
    expect(preisgestaltungVertragFehler(pilotM(dynId, 5), null)).toMatch(/1 bis 4/);
    // Altversion 2026-11-24 hat pilot: null -> Fallback auf aktive Version (dynId: 4).
    expect(preisgestaltungVertragFehler(pilotM("2026-11-24", 4), null)).toBeNull();
    expect(preisgestaltungVertragFehler(pilotM("2026-11-24", 5), null)).toMatch(/1 bis 4/);
  });

  it("weist Pilotnummern fail-closed ab, wenn rabatte.pilot null ist oder hoechstKunden fehlt/ungültig ist", () => {
    const pilotM = (version, nummer) => ({
      id: "egm-mandant-c15-neg",
      preisversion: version,
      preisgestaltung: { pilotrabatt: { nummer, seit: "2027-01-01" } },
    });

    const nullId = "2027-08-egm-c15-null";
    const nullDaten = dynamischeBasis();
    nullDaten.rabatte.pilot = null;
    preisCacheAktualisieren({
      versionen: { [nullId]: { status: "aktiv", gueltigAb: "2027-08-01", daten: nullDaten } },
      aktivVersionId: nullId,
    });
    expect(preisgestaltungVertragFehler(pilotM(nullId, 1), null)).toMatch(/kein gültiges Pilotkontingent/);
    expect(preisgestaltungVertragFehler(pilotM("2026-11-24", 1), null)).toMatch(/kein gültiges Pilotkontingent/);

    const ohneMaxId = "2027-08-egm-c15-ohne-max";
    const ohneMaxDaten = dynamischeBasis();
    ohneMaxDaten.rabatte.pilot = { prozent: 20, monate: 12 };
    preisCacheAktualisieren({
      versionen: { [ohneMaxId]: { status: "aktiv", gueltigAb: "2027-08-01", daten: ohneMaxDaten } },
      aktivVersionId: ohneMaxId,
    });
    expect(preisgestaltungVertragFehler(pilotM(ohneMaxId, 1), null)).toMatch(/kein gültiges Pilotkontingent/);
    expect(preisgestaltungVertragFehler(pilotM("2026-11-24", 1), null)).toMatch(/kein gültiges Pilotkontingent/);

    const nullMaxId = "2027-08-egm-c15-max0";
    const nullMaxDaten = dynamischeBasis();
    nullMaxDaten.rabatte.pilot = { prozent: 20, monate: 12, hoechstKunden: 0 };
    preisCacheAktualisieren({
      versionen: { [nullMaxId]: { status: "aktiv", gueltigAb: "2027-08-01", daten: nullMaxDaten } },
      aktivVersionId: nullMaxId,
    });
    expect(preisgestaltungVertragFehler(pilotM(nullMaxId, 1), null)).toMatch(/kein gültiges Pilotkontingent/);

    const ohneRabatteId = "2027-08-egm-c15-ohne-rabatte";
    const ohneRabatteDaten = dynamischeBasis();
    delete ohneRabatteDaten.rabatte;
    preisCacheAktualisieren({
      versionen: { [ohneRabatteId]: { status: "aktiv", gueltigAb: "2027-08-01", daten: ohneRabatteDaten } },
      aktivVersionId: ohneRabatteId,
    });
    expect(preisversion(ohneRabatteId).rabatte.pilot).toBeNull();
    expect(preisgestaltungVertragFehler(pilotM(ohneRabatteId, 1), null)).toMatch(/kein gültiges Pilotkontingent/);
    expect(preisgestaltungVertragFehler(pilotM("2026-11-24", 1), null)).toMatch(/kein gültiges Pilotkontingent/);
  });
});

describe("N01 & N02: tarifWechseln-Faktorwächter und Normalisierung geschlossener KI-Budgets", () => {
  it("N01: tarifWechseln lehnt zweiterFaktor !== true fail-closed mit 403 ab und hält Default kompatibel", () => {
    const m = { id: "egm-n01", tarif: "basis", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] };
    const r = { zu: "pro", zustimmung: "AZ-N01-TEST" };
    expect(tarifWechseln(m, r, { heute: "2027-01-10", von: "Betreiber", zweiterFaktor: false }))
      .toMatchObject({ ok: false, status: 403, code: "ZWEITER_FAKTOR" });
    const ok = tarifWechseln(m, r, { heute: "2027-01-10", von: "Betreiber" });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.eintrag.zweiterFaktor).toBe(true);
  });

  it("N02: dynamischeVersionValidieren normalisiert fehlendes apiBudget / apiBudgetErhoehung auf strikt null", () => {
    const dynId = "2027-08-egm-n02-null";
    const daten = dynamischeBasis();
    daten.intelligence = [{ id: "intel_test", name: "Test", preis: 19, credits: 500 }];
    daten.creditZusatzpaket = { einheiten: 500, credits: 500, preis: 15 };
    preisCacheAktualisieren({
      versionen: { [dynId]: { status: "aktiv", gueltigAb: "2027-08-01", daten } },
      aktivVersionId: dynId,
    });
    const v = preisversion(dynId);
    expect(v.intelligence[0].apiBudget).toBeNull();
    expect(v.creditZusatzpaket.apiBudgetErhoehung).toBeNull();
  });
});

describe("D03: Basis-Konsistenzprüfung vertragsstatus-anker.json / CENTRIC_PFEFFER in bestaende-zaehlen.mjs", () => {
  async function zaehlen(datenVerz, zustandVerz, pfeffer = PFEFFER) {
    const kopieVerz = await tempVerz("zaehler");
    const kopie = path.join(kopieVerz, "bestaende-zaehlen.mjs");
    await writeFile(kopie, ZAEHLEN_SRC.replaceAll('"/app/server/lib/', `"${path.join(WURZEL, "server", "lib")}/`));
    const env = {
      ...process.env,
      CENTRIC_DATEN: datenVerz,
      CENTRIC_ZUSTAND: zustandVerz,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: pfeffer,
      NODE_OPTIONS: "",
    };
    const r = spawnSync(process.execPath, [kopie], { env, encoding: "utf8", timeout: 60000 });
    const letzte = r.stdout.trim().split("\n").pop() || "";
    let json = null;
    try { json = JSON.parse(letzte); } catch { /* bleibt null */ }
    return { code: r.status, json, log: `${r.stdout}\n${r.stderr}` };
  }

  async function vertragAblageAnlegen({ mitAnker = true, pfeffer = PFEFFER } = {}) {
    const daten = await tempVerz("daten");
    const zustand = await tempVerz("zustand");
    await mkdir(path.join(daten, "centric"), { recursive: true });
    const vorher = { ...process.env };
    Object.assign(process.env, {
      CENTRIC_DATEN: daten,
      CENTRIC_ZUSTAND: zustand,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: pfeffer,
    });
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const neu = vertragAnlegen({ raum: "egm-d03-raum", mandantId: "egm-d03-m1", heute: "2026-12-06", durch: "pruefung" });
      expect(neu.ok).toBe(true);
      if (!neu.ok) throw new Error("vertragAnlegen fehlgeschlagen");
      await vertragSchreiben(store, neu.vertrag, mitAnker ? { zustandVerz: zustand, pfeffer } : {});
      return { daten, zustand, store, vertrag: neu.vertrag };
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in vorher)) delete process.env[k];
      Object.assign(process.env, vorher);
    }
  }

  it("synchroner Vertrag + Anker + richtiger Pfeffer bestehen mit Exit 0", async () => {
    const { daten, zustand } = await vertragAblageAnlegen({ mitAnker: true });
    const r = await zaehlen(daten, zustand, PFEFFER);
    expect(r.code, r.log).toBe(0);
    expect(r.json, r.log).toMatchObject({ fehler: 0, vertraege: 1, vertragsstatusAnker: "ok" });
  });

  it("falscher oder leerer CENTRIC_PFEFFER scheitert fail-closed mit Exit 1", async () => {
    const { daten, zustand } = await vertragAblageAnlegen({ mitAnker: true });
    const falsch = await zaehlen(daten, zustand, "falscher-pfeffer-nur-test-0123456789");
    expect(falsch.code, falsch.log).toBe(1);
    expect(falsch.json, falsch.log).toMatchObject({ vertragsstatusAnker: "fehler" });
    expect(falsch.json.fehler).toBeGreaterThan(0);

    const leer = await zaehlen(daten, zustand, "");
    expect(leer.code, leer.log).toBe(1);
    expect(leer.json, leer.log).toMatchObject({ vertragsstatusAnker: "fehler" });
    expect(leer.json.fehler).toBeGreaterThan(0);
  });

  it("zurückgerollter Vertrag oder fehlender Vertrag trotz Anker scheitern fail-closed mit Exit 1", async () => {
    const { daten, zustand, vertrag } = await vertragAblageAnlegen({ mitAnker: true });
    const aktiv = statusWechseln(vertrag, {
      nach: "aktiv", am: "2026-12-06", heute: "2026-12-06", durch: "pruefung", vertragsbeginn: "2026-12-06",
    });
    expect(aktiv.ok).toBe(true);
    if (!aktiv.ok) throw new Error("statusWechseln fehlgeschlagen");
    const vorher = { ...process.env };
    Object.assign(process.env, { CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER });
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      await vertragSchreiben(store, aktiv.vertrag, { zustandVerz: zustand, pfeffer: PFEFFER });
      // Rollback: alten Stand direkt in den Store zurückschreiben, Anker kennt bereits den neueren Stand.
      await store.setJSON("vertrag:egm-d03-raum:egm-d03-m1", vertrag);
      const rueck = await zaehlen(daten, zustand, PFEFFER);
      expect(rueck.code, rueck.log).toBe(1);
      expect(rueck.json, rueck.log).toMatchObject({ vertragsstatusAnker: "abweichend" });

      // Löschung: Vertrag fehlt im Store, Anker kennt ihn weiter.
      await store.delete("vertrag:egm-d03-raum:egm-d03-m1");
      const fehlt = await zaehlen(daten, zustand, PFEFFER);
      expect(fehlt.code, fehlt.log).toBe(1);
      expect(fehlt.json, fehlt.log).toMatchObject({ vertraege: 0, vertragsstatusAnker: "abweichend" });
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in vorher)) delete process.env[k];
      Object.assign(process.env, vorher);
    }
  });

  it("fehlendes vertragsstatus-anker.json im leeren Probe-Zustand meldet „fehlt“ ohne Probe-Abbruch", async () => {
    const { daten } = await vertragAblageAnlegen({ mitAnker: false });
    const leeresZustand = await tempVerz("leer-zustand");
    const r = await zaehlen(daten, leeresZustand, PFEFFER);
    expect(r.code, r.log).toBe(0);
    expect(r.json, r.log).toMatchObject({ fehler: 0, vertraege: 1, vertragsstatusAnker: "fehlt" });
    // Defekte Ankerdatei wird hingegen fail-closed erkannt.
    await writeFile(path.join(leeresZustand, VERTRAG_ANKER_DATEI), "{kaputt");
    const kaputt = await zaehlen(daten, leeresZustand, PFEFFER);
    expect(kaputt.code, kaputt.log).toBe(1);
    expect(kaputt.json, kaputt.log).toMatchObject({ vertragsstatusAnker: "fehler" });
  });

  it("ältere Bilder ohne Vertragsmodule melden „nicht-pruefbar“: ohne Daten Exit 0, mit Vertrag/Anker fail-closed Exit 1", async () => {
    const zaehlenOhneVertragsmodule = async (datenVerz, zustandVerz) => {
      const kopieVerz = await tempVerz("zaehler-alt");
      const kopie = path.join(kopieVerz, "bestaende-zaehlen.mjs");
      const quelle = ZAEHLEN_SRC
        .replaceAll('"/app/server/lib/ablage.mjs"', `"${path.join(WURZEL, "server", "lib", "ablage.mjs")}"`)
        .replaceAll('"/app/server/lib/bestand.mjs"', `"${path.join(WURZEL, "server", "lib", "bestand.mjs")}"`)
        .replaceAll('"/app/server/lib/konten.mjs"', `"${path.join(WURZEL, "server", "lib", "konten.mjs")}"`);
      await writeFile(kopie, quelle);
      const env = {
        ...process.env,
        CENTRIC_DATEN: datenVerz,
        CENTRIC_ZUSTAND: zustandVerz,
        CENTRIC_ABLAGE: "dateien",
        CENTRIC_PFEFFER: PFEFFER,
        NODE_OPTIONS: "",
      };
      const r = spawnSync(process.execPath, [kopie], { env, encoding: "utf8", timeout: 60000 });
      const letzte = r.stdout.trim().split("\n").pop() || "";
      let json = null;
      try { json = JSON.parse(letzte); } catch { /* bleibt null */ }
      return { code: r.status, json, log: `${r.stdout}\n${r.stderr}` };
    };

    const leerDaten = await tempVerz("alt-leer");
    const leerZustand = await tempVerz("alt-zustand");
    await mkdir(path.join(leerDaten, "centric"), { recursive: true });
    const ok = await zaehlenOhneVertragsmodule(leerDaten, leerZustand);
    expect(ok.code, ok.log).toBe(0);
    expect(ok.json, ok.log).toMatchObject({ fehler: 0, vertragsstatusAnker: "nicht-pruefbar" });

    const { daten, zustand } = await vertragAblageAnlegen({ mitAnker: true });
    const mitVertrag = await zaehlenOhneVertragsmodule(daten, zustand);
    expect(mitVertrag.code, mitVertrag.log).toBe(1);
    expect(mitVertrag.json, mitVertrag.log).toMatchObject({ vertragsstatusAnker: "nicht-pruefbar" });
    expect(mitVertrag.json.fehler).toBeGreaterThan(0);

    await writeFile(path.join(leerZustand, VERTRAG_ANKER_DATEI), "{}");
    const nurAnker = await zaehlenOhneVertragsmodule(leerDaten, leerZustand);
    expect(nurAnker.code, nurAnker.log).toBe(1);
    expect(nurAnker.json, nurAnker.log).toMatchObject({ vertragsstatusAnker: "nicht-pruefbar" });
    expect(nurAnker.json.fehler).toBeGreaterThan(0);

    // Nur fehlendes vertragsstatus-ablage.mjs ist "nicht-pruefbar": fehlt vertragsstatus.mjs trotz vorhandener Ablage, bricht node hart ab.
    const kopieVerz = await tempVerz("zaehler-transitiv");
    const kopie = path.join(kopieVerz, "bestaende-zaehlen.mjs");
    const nurAblageDa = ZAEHLEN_SRC
      .replaceAll('"/app/server/lib/ablage.mjs"', `"${path.join(WURZEL, "server", "lib", "ablage.mjs")}"`)
      .replaceAll('"/app/server/lib/bestand.mjs"', `"${path.join(WURZEL, "server", "lib", "bestand.mjs")}"`)
      .replaceAll('"/app/server/lib/konten.mjs"', `"${path.join(WURZEL, "server", "lib", "konten.mjs")}"`)
      .replaceAll('"/app/server/lib/vertragsstatus-ablage.mjs"', `"${path.join(WURZEL, "server", "lib", "vertragsstatus-ablage.mjs")}"`);
    await writeFile(kopie, nurAblageDa);
    const transitiv = spawnSync(process.execPath, [kopie], {
      env: { ...process.env, CENTRIC_DATEN: leerDaten, CENTRIC_ZUSTAND: leerZustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER, NODE_OPTIONS: "" },
      encoding: "utf8",
      timeout: 60000,
    });
    expect(transitiv.status).not.toBe(0);
    expect(transitiv.stdout).not.toContain("nicht-pruefbar");
  });
});
