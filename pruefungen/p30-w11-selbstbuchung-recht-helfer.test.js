/* ==========================================================================
   P30-W11 — Selbstbuchungs-Sperre (05.02), Kontakt-Eingang/Honeypot (01.03)
   & Rechtsstand-/Einwilligungs-Helfer (01.04)

   Prüft ausschließlich nicht gesperrte Helfer (ohne website/*, rechtliches/*.md,
   daten.mjs, kontakt.mjs, preise.mjs). Synthetische Daten, feste Uhr, 0 Netz,
   0 echte Zahlungen, 0 echte Mails.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  SELBSTBUCHUNG_FREIGEGEBEN,
  selbstbuchungFreigegeben,
  sonderfall,
  buchungRechnen,
} from "../server/lib/selbstbuchung.mjs";
import {
  kundenOverrideValidieren,
  preisversionEntwurfErstellen,
  preisversionEntwurfAktualisieren,
  oeffentlichenSnapshotErstellen,
  oeffentlichenSnapshotLesen,
  PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY,
} from "../server/lib/preisverwaltung.mjs";
import { preisversion, PREISVERSION_2027, AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { websitePreisDatenAusSnapshot } from "../werkzeug/website-preise.mjs";
import { validiereTarifUebergabe, trockenePruefung } from "../werkzeug/website-tarif-aktualisieren.mjs";
import { pythonFinden, bauModus } from "../e2e/website.mjs";
import { KontaktEingang } from "../src/komponenten/kontakt-eingang.jsx";
import * as KE from "../server/lib/kontakt-eingang.mjs";
import * as E from "../server/lib/einwilligung.mjs";
import * as RB from "../server/lib/registrierung-bereit.mjs";
import * as DR from "../server/lib/demo-registrierung.mjs";
import * as KT from "../server/lib/kontakt.mjs";
import * as REG from "../server/lib/registrierung.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WEBSITE_DIR = path.join(WURZEL, "website");
const BELEGEN_BIN = path.join(WURZEL, "werkzeug", "pruefung", "auslieferung-belegen.mjs");
const RECHTSTEXT_BIN = path.join(WURZEL, "werkzeug", "rechtstext-stand.mjs");
const T0 = Date.UTC(2026, 11, 25, 12, 0, 0);
const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const PFEFFER = ["pfeffer", "p30", "w11", "synthetisch", "0123456789abcdef"].join("-");
const BETREIBER = { rolle: "betreiber", konto: "betreiber-p30-w11" };

const sha8 = (texte) => {
  const h = createHash("sha256");
  for (const t of texte) h.update(t.text);
  return h.digest("hex").slice(0, 8);
};

function memStore() {
  const m = new Map();
  return {
    raw: m,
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

function gueltigeTarifUebergabe(extra = {}) {
  return {
    quelle: "Synthetischer Testbeschluss P30-W11",
    bestaetigtAm: "2026-12-25",
    preisversion: "2026-12-21",
    buchungAktiv: false,
    pro: {
      grund: 249,
      standorte: 2,
      aktiveMaMax: 150,
      planerInklusive: 4,
      betriebsleiterInklusive: 1,
      paketeInklusive: 1,
    },
    zusatzPlanerNetto: 29,
    standortStaffel: [],
    jahresvorauszahlungProzent: 10,
    ...extra,
  };
}

let wurzelTmp;
let zustandTmp;
let getStore;
let regHandler;
let standVorher;
let ipNr = 0;
const envBackup = {};
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_BASIS",
  "CENTRIC_PUBLIC_REGISTRATION",
  "CENTRIC_DEMO_REGISTRIERUNG",
  "CENTRIC_PRUEFLINK",
];

const neueIp = () => {
  ipNr += 1;
  return `10.111.${Math.floor(ipNr / 250) % 250}.${(ipNr % 250) + 1}`;
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  for (const k of ENV_KEYS) envBackup[k] = process.env[k];
  wurzelTmp = await mkdtemp(path.join(tmpdir(), "centric-p30-w11-"));
  zustandTmp = await mkdtemp(path.join(tmpdir(), "centric-p30-w11-z-"));
  process.env.CENTRIC_DATEN = wurzelTmp;
  process.env.CENTRIC_ZUSTAND = zustandTmp;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_BASIS = "https://app.example.invalid";

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  regHandler = (await import("../server/funktionen/registrierung.mjs")).default;
  standVorher = E.rechtstextStand();
});

beforeEach(async () => {
  vi.setSystemTime(T0);
  E.standFuerPruefungen(null);
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
  delete process.env.CENTRIC_PRUEFLINK;
  const takt = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await takt.list({})).blobs) await takt.delete(b.key).catch(() => {});
});

afterAll(async () => {
  vi.useRealTimers();
  E.standFuerPruefungen(standVorher);
  for (const [k, v] of Object.entries(envBackup)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await rm(wurzelTmp, { recursive: true, force: true });
  await rm(zustandTmp, { recursive: true, force: true });
});

describe("05.02 — Selbstbuchungs-Sperre (buchung_aktiv=false fail-closed)", () => {
  it("selbstbuchung.mjs bleibt geschlossen und weist ungültige Eingaben sowie String-Flags fail-closed ab", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(selbstbuchungFreigegeben()).toBe(false);
    expect(sonderfall(null, "2026-12-25")).toBeTruthy();
    expect(sonderfall([], "2026-12-25")).toBeTruthy();
    expect(buchungRechnen(null, { bereich: "tarif", zu: "pro" }, { heute: "2026-12-25", von: "l1", tarifwechsel: true })).toMatchObject({ ok: false, code: "ANGABEN" });
    expect(buchungRechnen({ preisversion: "2026-12-21", tarif: "basis" }, null, { heute: "2026-12-25", von: "l1", tarifwechsel: true })).toMatchObject({ ok: false, code: "ANGABEN" });
    expect(buchungRechnen({ preisversion: "2026-12-21", tarif: "basis" }, { bereich: "tarif", zu: "pro" }, { heute: "kein-datum", von: "l1", tarifwechsel: true })).toMatchObject({ ok: false, code: "ANGABEN" });
    expect(buchungRechnen({ preisversion: AKTUELLE_PREISVERSION, tarif: "basis" }, { bereich: "tarif", zu: "pro" }, { heute: "2026-12-25", von: "l1", tarifwechsel: /** @type {any} */ ("true") })).toMatchObject({ ok: false, code: "NICHT_FREIGEGEBEN" });
  });

  it("preisverwaltung.mjs sperrt buchung_aktiv, normalisierte Priority-Support-Aliase und nicht-false Gates überall fail-closed", async () => {
    for (const feld of ["buchung_aktiv", "buchungAktiv", "BUCHUNG_AKTIV", "prioritySupportAktiv", "priority_support", "priority-support", "support:priority"]) {
      expect(kundenOverrideValidieren({ [feld]: true }).ok, feld).toBe(false);
      expect(kundenOverrideValidieren({ funktionsumfang: { [feld]: true } }).ok, `funktionsumfang.${feld}`).toBe(false);
    }
    expect(kundenOverrideValidieren({ supportPaket: "priority_support" }).ok).toBe(false);
    expect(kundenOverrideValidieren({ supportPaket: "Support-Priority" }).ok).toBe(false);

    const basis = JSON.parse(JSON.stringify(preisversion(PREISVERSION_2027)));
    const s = memStore();
    expect((await preisversionEntwurfErstellen(s, {
      id: "v-ok-w11",
      daten: basis,
      gueltigAb: "2027-02-01",
      aenderungsgrund: "Synthetischer Entwurf",
      sitzung: BETREIBER,
      jetzt: "2026-12-25T12:00:00.000Z",
    })).ok).toBe(true);

    const verboteneDaten = [
      { ...basis, buchungAktiv: true },
      { ...basis, buchung_aktiv: true },
      { ...basis, buchung_aktiv: "1" },
      { ...basis, SELBSTBUCHUNG_FREIGEGEBEN: true },
      { ...basis, support: [{ id: "priority-support", name: "Priority", preis: 99, reaktionsziel: "4h", aktiv: true }] },
      { ...basis, support: [{ id: "standard", name: "Standard", preis: 0, reaktionsziel: "48h", buchung_aktiv: true }] },
    ];
    for (const [i, d] of verboteneDaten.entries()) {
      expect((await preisversionEntwurfErstellen(s, {
        id: `v-bad-${i}`,
        daten: d,
        gueltigAb: "2027-02-01",
        aenderungsgrund: "Darf nicht durchgehen",
        sitzung: BETREIBER,
        jetzt: "2026-12-25T12:00:00.000Z",
      })).ok, `entwurfErstellen #${i}`).toBe(false);
      expect((await preisversionEntwurfAktualisieren(s, {
        versionId: "v-ok-w11",
        daten: d,
        sitzung: BETREIBER,
        jetzt: "2026-12-25T12:00:00.000Z",
      })).ok, `entwurfAktualisieren #${i}`).toBe(false);
      expect(() => oeffentlichenSnapshotErstellen(d), `snapshotErstellen #${i}`).toThrow(/Gate|buchungAktiv|Priority/i);
    }

    const pubSnap = oeffentlichenSnapshotErstellen(basis);
    for (const badSnap of [
      { ...pubSnap, buchung_aktiv: true },
      { ...pubSnap, buchungAktiv: "1" },
      { ...pubSnap, support: [{ id: "priority_support", name: "Priority", preis: 99, reaktionsziel: "4h", aktiv: true }] },
    ]) {
      const snapStore = memStore();
      await snapStore.setJSON(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, badSnap);
      const res = await oeffentlichenSnapshotLesen(snapStore);
      expect(res.quelle).toBe("statisch_2027");
      expect(res.snapshot.buchungAktiv).toBe(false);
    }
  });

  it("website-preise.mjs und website-tarif-aktualisieren.mjs weisen buchung_aktiv und nicht-false Werte fail-closed ab", () => {
    const pubSnap = oeffentlichenSnapshotErstellen(preisversion(PREISVERSION_2027));
    expect(() => websitePreisDatenAusSnapshot({ ...pubSnap, buchung_aktiv: true })).toThrow(/buchungAktiv/);
    expect(() => websitePreisDatenAusSnapshot({ ...pubSnap, buchungAktiv: "1" })).toThrow(/buchungAktiv/);
    expect(() => websitePreisDatenAusSnapshot({ ...pubSnap, SELBSTBUCHUNG_FREIGEGEBEN: true })).toThrow(/buchungAktiv/);
    expect(() => websitePreisDatenAusSnapshot({ ok: true, buchungAktiv: false, snapshot: { ...pubSnap, buchung_aktiv: true } })).toThrow(/buchungAktiv/);
    expect(() => websitePreisDatenAusSnapshot({
      ...pubSnap,
      support: [{ id: "standard", name: "Standard", preis: 0, reaktionsziel: "48h", buchung_aktiv: true }],
    })).toThrow(/buchungAktiv/);

    expect(validiereTarifUebergabe(gueltigeTarifUebergabe({ buchung_aktiv: true })).ok).toBe(false);
    expect(validiereTarifUebergabe(gueltigeTarifUebergabe({ buchung_aktiv: "1" })).ok).toBe(false);
    expect(validiereTarifUebergabe(gueltigeTarifUebergabe({ buchung_aktiv: false })).ok).toBe(true);
  });

  const py = pythonFinden();
  const buildIt = bauModus(py) === "lauf" ? it : it.skip;
  buildIt("trockenePruefung weist fehlendes buchungAktiv oder buchung_aktiv=true fail-closed ab (und akzeptiert Standard)", () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "centric-p30-w11-tv-"));
    try {
      const webDir = path.join(tmp, "website");
      cpSync(WEBSITE_DIR, webDir, { recursive: true });
      const orig = JSON.parse(readFileSync(path.join(webDir, "tarife-vorschau.json"), "utf8"));
      expect(trockenePruefung({ websiteDir: webDir }).buchungAktiv).toBe(false);
      expect(() => trockenePruefung({ websiteDir: webDir, kandidatVorschau: { ...orig, buchungAktiv: false, buchung_aktiv: true } })).toThrow(/buchungAktiv/);
      const ohneFeld = { ...orig };
      delete ohneFeld.buchungAktiv;
      expect(() => trockenePruefung({ websiteDir: webDir, kandidatVorschau: ohneFeld })).toThrow(/buchungAktiv/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("auslieferung-belegen.mjs wertet offene oder ungültige Buchungs-Gates als ABWEICHUNG (Exit 1)", () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "centric-p30-w11-beleg-"));
    try {
      const pruefe = (produktiv) => {
        const pfad = path.join(tmp, "prod.json");
        writeFileSync(pfad, JSON.stringify(produktiv), "utf8");
        const r = spawnSync(process.execPath, [BELEGEN_BIN, "--produktiv-json", pfad, "--json"], {
          cwd: WURZEL,
          encoding: "utf8",
        });
        return { status: r.status, daten: JSON.parse(r.stdout) };
      };

      const gut = pruefe({ website: { buchung_aktiv: false }, app: { preisversion_default: "2026-12-19" } });
      expect(gut.status).toBe(0);
      expect(gut.daten.zeilen.find((z) => z.spalte === "Schalter & Tarifstand").status).toBe("BELEGT");

      for (const schlecht of [
        { website: { buchung_aktiv: true } },
        { website: { buchung_aktiv: "false" } },
        { website: { buchungAktiv: true } },
        { website: { buchung_aktiv: false }, app: { selbstbuchung_freigegeben: true } },
      ]) {
        const res = pruefe(schlecht);
        expect(res.status, JSON.stringify(schlecht)).toBe(1);
        expect(res.daten.zeilen.find((z) => z.spalte === "Schalter & Tarifstand").status).toBe("ABWEICHUNG");
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("01.03 — Kontakt-Eingang UI/Ablage & Demo-Honeypot (ohne kontakt.mjs)", () => {
  it("KontaktEingang zeigt verständliche Bezeichnungen für alle 6 Anliegen und schützt vor Prototypschlüsseln", () => {
    const base = { am: "2026-12-25T10:00:00.000Z", status: "neu", name: "Rina Probe", mail: "rina@example.org", nachricht: "Synthetische Anfrage." };
    const eintraege = [
      { ...base, id: "a".repeat(24), anliegen: "kontakt" },
      { ...base, id: "b".repeat(24), anliegen: "vorfuehrung" },
      { ...base, id: "c".repeat(24), anliegen: "testzugang" },
      { ...base, id: "d".repeat(24), anliegen: "angebot" },
      { ...base, id: "e".repeat(24), anliegen: "av" },
      { ...base, id: "f".repeat(24), anliegen: "support" },
      { ...base, id: "0".repeat(24), anliegen: "constructor" },
    ];
    const html = renderToStaticMarkup(React.createElement(KontaktEingang, {
      kontakt: { tage: 30, fehler: false, eintraege },
      senden: async () => ({ status: 200 }),
      neu: async () => {},
    }));
    for (const label of ["Kontaktanfrage", "Produktvorführung", "Testzugang anfordern", "Angebot anfordern", "AV-Unterlagen anfordern", "Support"]) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain("function Object()");
    expect(html).toContain(">constructor<");
  });

  it("kontakt-eingang.mjs ist fail-closed bei beschädigtem Nicht-Array und Array-Typverwirrung", async () => {
    const s = memStore();
    await s.setJSON(KE.EINGANG_SCHLUESSEL, { korrupt: true });

    expect(await KE.eingangSpeichern(s, { anliegen: "kontakt", name: "Test", mail: "t@example.org", nachricht: "Nachricht lang genug." }, { jetzt: T0 }))
      .toEqual({ ok: false, grund: "ablage" });
    expect(s.raw.get(KE.EINGANG_SCHLUESSEL)).toEqual({ korrupt: true });
    expect(await KE.eingaengeLesen(s, { jetzt: T0 })).toEqual({ eintraege: [], fehler: true });
    expect(await KE.eingangFristLauf(s, { jetzt: T0 })).toEqual({ entfernt: 0, fehler: "korrupt" });
    expect(await KE.eingangAendern(s, { id: "a".repeat(24), status: "erledigt" })).toBe(false);

    const sauber = memStore();
    const ok = await KE.eingangSpeichern(sauber, {
      anliegen: "support",
      name: "Test",
      mail: "t@example.org",
      nachricht: "Supportanfrage lang genug.",
      quittung: "f".repeat(32),
      herkunft: "10.0.0.1",
      website: "spam",
      marke: "m1",
    }, { jetzt: T0 });
    expect(ok.ok).toBe(true);
    const saved = sauber.raw.get(KE.EINGANG_SCHLUESSEL)[0];
    expect(saved).not.toHaveProperty("quittung");
    expect(saved).not.toHaveProperty("herkunft");
    expect(saved).not.toHaveProperty("website");
    expect(saved).not.toHaveProperty("marke");
    expect(await KE.eingangAendern(sauber, { id: saved.id, status: /** @type {any} */ (["erledigt"]) })).toBe(false);
  });

  it("Demo-Registrierung Honigtopf weist Nicht-String-Werte still ab (kein Konto, kein Tagesplatz)", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    process.env.CENTRIC_DEMO_REGISTRIERUNG = "true";
    process.env.CENTRIC_PRUEFLINK = "ja";
    const store = getStore({ name: "centric", consistency: "strong" });
    await store.delete("demo-registrierung-tag").catch(() => {});

    for (const badWebsite of [["https://spam.invalid"], true, 123, { url: "x" }, "https://bot.invalid"]) {
      const marke = KT.markeAusstellen(Date.now() - 10_000, DR.DEMO_MARKE_ZWECK);
      const res = await regHandler(new Request(`${EIGEN}/api/registrierung`, {
        method: "POST",
        headers: { host: WIRT, origin: EIGEN, "content-type": "application/json", "x-forwarded-for": neueIp() },
        body: JSON.stringify({
          email: "bot@example.org",
          vorname: "Bot",
          nachname: "Test",
          betriebsname: "Bot Betrieb",
          marke,
          website: badWebsite,
          einwilligung: { stand: E.DEMO_STAND, texte: [...E.DEMO_RECHTSTEXTE_PFLICHT] },
        }),
      }));
      expect(res.status, JSON.stringify(badWebsite)).toBe(200);
      expect(await res.json()).toEqual({ ok: true, hinweis: REG.HINWEIS_GENERISCH });
    }
    expect((await store.list({ prefix: "konto:" })).blobs).toHaveLength(0);
    expect(await store.get("demo-registrierung-tag", { type: "json" })).toBeNull();
  });
});

describe("01.04 — Rechtsstand-Prüfhelfer & Einwilligung", () => {
  it("einwilligung.mjs lässt DEMO-Stand niemals als rechtlich freigegebenen Stand gelten und leakt keine Prototypschlüssel", () => {
    E.standFuerPruefungen(E.DEMO_STAND);
    expect(E.freigegebenerStand()).toBeNull();
    expect(E.rechtstextStand()).toBeNull();
    expect(E.einwilligungPruefen({ stand: E.DEMO_STAND, texte: [...E.RECHTSTEXTE_PFLICHT] }, { nurFreigegeben: true }))
      .toEqual({ ok: false, grund: "geschlossen" });

    process.env.CENTRIC_DEMO_REGISTRIERUNG = "true";
    expect(E.demoStandAktiv()).toBe(true);
    expect(E.rechtstextStand()).toBe(E.DEMO_STAND);
    expect(E.einwilligungHinweis("constructor")).toBeUndefined();
    expect(E.einwilligungHinweis("__proto__")).toBeUndefined();
  });

  it("rechtstexteStandPruefen weist Demo-Stand, Duplikate, leere Pflichtlisten, Nicht-Strings und ungültige Prüfsummen fail-closed ab", () => {
    const texte = [
      { id: "agb", text: "Freigegebene AGB ohne Entwurfsstatus." },
      { id: "datenschutz", text: "Freigegebene Datenschutzerklärung." },
    ];
    const summe = sha8(texte);
    const stand = `R11-${summe}`;

    expect(RB.rechtstexteStandPruefen(stand, { erwarteterStand: stand, erwartetePruefsumme: summe, texte })).toEqual({ ok: true, grund: null });
    expect(RB.rechtstexteStandPruefen(E.DEMO_STAND, { erwarteterStand: E.DEMO_STAND, erwartetePruefsumme: summe, texte }).ok).toBe(false);
    expect(RB.rechtstexteStandPruefen(undefined, { erwarteterStand: stand, erwartetePruefsumme: summe, texte }).ok).toBe(false);
    expect(RB.rechtstexteStandPruefen("bad stand", { erwartetePruefsumme: summe, texte }).ok).toBe(false);
    expect(RB.rechtstexteStandPruefen(stand, /** @type {any} */ ([])).ok).toBe(false);
    expect(RB.rechtstexteStandPruefen(stand, { erwarteterStand: "", erwartetePruefsumme: summe, texte }).ok).toBe(false);
    expect(RB.rechtstexteStandPruefen(stand, { erwarteterStand: stand, erwartetePruefsumme: "", texte }).ok).toBe(false);
    expect(RB.rechtstexteStandPruefen(stand, { erwarteterStand: stand, erwartetePruefsumme: "ZZZZZZZZ", texte }).ok).toBe(false);
    expect(RB.rechtstexteStandPruefen(stand, { erwarteterStand: stand, erwartetePruefsumme: summe, texte, pflicht: [] }).ok).toBe(false);
    expect(RB.rechtstexteStandPruefen(stand, {
      erwarteterStand: stand,
      erwartetePruefsumme: summe,
      texte: [{ id: "agb", text: "Status: ENTWURF" }, ...texte],
    }).ok).toBe(false);
    expect(RB.rechtstexteStandPruefen(stand, {
      erwarteterStand: stand,
      erwartetePruefsumme: summe,
      texte: [{ id: "agb", text: /** @type {any} */ (123) }, texte[1]],
    }).ok).toBe(false);
  });

  it("werkzeug/rechtstext-stand.mjs meldet aktuellen offenen Stand lesend mit Exit 1", () => {
    const r = spawnSync(process.execPath, [RECHTSTEXT_BIN], { cwd: WURZEL, encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("FREIGEGEBENER_STAND im Code: null (geschlossen)");
    expect(r.stdout).toContain("NICHT bereit:");
  });
});
