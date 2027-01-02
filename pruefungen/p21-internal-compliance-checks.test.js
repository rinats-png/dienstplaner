/* ==========================================================================
   P21 — INTERNE COMPLIANCE- & DURCHSETZUNGSPRÜFUNG (0 € ohne externe Kanzlei)

   Funktions-IDs: 01.04, 02.03–02.05, 03.03, 05.01, 05.02, 54-F18, 55-F7B, 58,
                  64-V4-A, 65, 67, 70, 72, PB-33

   Verifiziert automatisiert die technischen Compliance-Leitplanken (ersetzt
   freiwillige externe Vorab-Gutachten BE-03/BE-13 — nimmt keine persönliche
   Betreiberabnahme vorweg und öffnet keinerlei harte Rechts-/Zahlungssperren):
     1. Rechtstext- & Produktivsperren (fail-closed: null / false)
     2. Einwilligung / TDDDG / Zero-Tracking-Vorgaben (App & Website)
     3. DSGVO Art. 15 / 16 / 17 & Aufbewahrungsvorschau (ohne Datenverlust)
     4. GoBD-Rechnungsunveränderlichkeit, Storno-Gegenbuchung & § 14c UStG
     5. EU-KI-VO: menschliche Aufsicht, Pseudonymisierung, Transparenz (F18/KI)
     6. ArbZG § 5 (inkl. DST-Wechsel) & JArbSchG § 13 (12 h Freizeit)
     7. Keine undeclared freiwilligen externen Blocker in Laufzeitantworten
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Compliance-Prüfungen.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import {
  FREIGEGEBENER_STAND,
  freigegebenerStand,
  rechtstextStand,
  einwilligungPruefen,
  standFuerPruefungen,
} from "../server/lib/einwilligung.mjs";
import {
  FREIGEGEBENE_UNTERLAGEN,
  freigegebeneUnterlagen,
  annehmen,
} from "../server/lib/vertragsannahme.mjs";
import {
  LOESCHWIRKUNG_FREIGEGEBEN,
  REGELREGISTER_WIRKSAM,
} from "../server/lib/regelregister.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  liveZahlungVoraussetzungenPruefen,
} from "../server/lib/zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../server/lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { LOESCHUNG_DURCH_VERTRAGSENDE } from "../server/lib/vertragsstatus.mjs";
import { ALTPLAN_UPLOAD_AN, erzeugeAltplanUploadHandler } from "../server/funktionen/altplan-upload.mjs";
import { optInBereitschaft } from "../server/lib/schalter.mjs";
import { oeffentlicheRegistrierungOffen } from "../server/lib/registrierung-schalter.mjs";
import { registrierungBereit } from "../server/lib/registrierung-bereit.mjs";
import { auskunftBauen } from "../server/lib/auskunft.mjs";
import { berichtigungAnwenden } from "../server/lib/modul-berichtigung.mjs";
import {
  PLANDATEN_MINDEST,
  datenschutzModus,
  vorschau,
} from "../server/lib/aufbewahrung.mjs";
import { LOESCHREGELN, loeschtRegel } from "../server/lib/loeschregeln.mjs";
import {
  RECHNUNG_CODE,
  SERVERFELDER,
  USTG_AUFBEWAHRUNG_JAHRE,
  rechnungenPruefen,
  ustg14PflichtfelderPruefen,
} from "../server/lib/rechnungsausgang.mjs";
import {
  GUTACHTEN_HINWEIS,
  GUTACHTEN_TRANSPARENZ,
  F18_SPEZIFIKATION,
  begutachten,
} from "../server/lib/intelligence/funktionen/gutachten.mjs";
import {
  herkunftKennzeichnung,
  herkunftAusAntwort,
} from "../server/lib/intelligence/herkunft.mjs";
import { AliasKarte, zufallsSchluessel } from "../server/lib/intelligence/alias.mjs";
import {
  sperrlisteBilden,
  leckPruefen,
  textPruefen,
} from "../server/lib/intelligence/leckpruefung.mjs";
import { namenspolitikPruefen } from "../server/lib/intelligence/gateway/namenspolitik.mjs";
import { GEMINI_DEV_API_DATENSCHUTZ } from "../server/lib/intelligence/konfig/developer-api.mjs";
import { kiBetriebsEntscheidung } from "../server/lib/ki-steuerung.mjs";
import {
  jugendfreizeitAn,
  jugendfreizeitSetzen,
  JUGEND_FREIZEIT_STUNDEN,
} from "../server/lib/jarbschg13.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { demobestand } from "../src/lib/fachlogik.js";

const WURZEL = path.resolve(import.meta.dirname, "..");

const VERBOTENE_EXTERNE_BLOCKER = [
  /\bBE-03\b/i,
  /\bBE-13\b/i,
  /kanzleigutachten/i,
  /externe\s+rechtsberatung/i,
  /anwaltsfreigabe/i,
];

function keineFreiwilligenExternenBlocker(wert, kontext) {
  const text = typeof wert === "string" ? wert : JSON.stringify(wert);
  for (const muster of VERBOTENE_EXTERNE_BLOCKER) {
    expect(text, `${kontext} darf keinen freiwilligen externen Blocker (${muster}) melden`).not.toMatch(muster);
  }
}

function synthetischerBetrieb() {
  const b = structuredClone(demobestand());
  const m = b.mandanten[0];
  m.id = "m-p21";
  m.name = "Musterbetrieb Nord GmbH";
  m.personen[0].id = "p-1";
  m.personen[0].vorname = "Anna";
  m.personen[0].nachname = "Beispiel";
  m.personen[0].email = "anna.beispiel@invalid.example";
  m.personen[1].id = "p-2";
  m.personen[1].vorname = "Ben";
  m.personen[1].nachname = "Synthetik";
  m.personen[1].email = "ben.synthetik@invalid.example";
  return { bestand: b, mandant: m };
}

function rechnungBasis(nummer, overrides = {}) {
  return {
    nummer,
    art: "rechnung",
    datum: "2027-01-10",
    faellig: "2027-01-24",
    zeitraum: "2027-01",
    monat: "2027-01",
    mandantId: "m-p21",
    mandant: "Musterbetrieb Nord GmbH",
    anschrift: "Musterstraße 1, 10115 Berlin",
    betreiber: {
      firma: "Muster Anbieter",
      anschrift: "Beispielweg 2, 10115 Berlin",
      steuersatz: 19,
      zahlungsziel: 14,
      kleinunternehmer: false,
    },
    positionen: [{ text: "Grundtarif Basis 2027-01", menge: "1", einzel: "89,00", betrag: "89,00" }],
    netto: 89,
    steuersatz: 19,
    steuer: 16.91,
    brutto: 105.91,
    standorte: 1,
    personen: 10,
    tarif: "Basis",
    ...overrides,
  };
}

function speicherAttrappe(eintraege = {}) {
  const m = new Map(Object.entries(eintraege));
  return {
    async get(k, opts) {
      const v = m.get(k);
      if (v === undefined) return null;
      return opts && opts.type === "json" ? structuredClone(v) : String(v);
    },
    async list() { return { blobs: [] }; },
    async getWithMetadata() { return null; },
  };
}

const GESICHERTE_ENV_NAMEN = [
  "CENTRIC_PUBLIC_REGISTRATION",
  "CENTRIC_DEMO_REGISTRIERUNG",
  "CENTRIC_DATENSCHUTZLAUF",
  "CENTRIC_JARBSCHG13_HINWEIS",
  "CENTRIC_ALTPLAN_UPLOAD_LOKAL",
];

let standVorher;
let envVorher;
beforeEach(() => {
  standVorher = freigegebenerStand();
  envVorher = Object.fromEntries(GESICHERTE_ENV_NAMEN.map((k) => [k, process.env[k]]));
  for (const k of GESICHERTE_ENV_NAMEN) delete process.env[k];
  jugendfreizeitSetzen(undefined);
});

afterEach(() => {
  standFuerPruefungen(standVorher);
  for (const k of GESICHERTE_ENV_NAMEN) {
    if (envVorher[k] === undefined) delete process.env[k];
    else process.env[k] = envVorher[k];
  }
  jugendfreizeitSetzen(undefined);
});

describe("P21 — 1. Harte Rechts- und Produktivsperren (fail-closed)", () => {
  it("hält alle harten Rechts-, Lösch-, Vertrags- und Zahlungssperren geschlossen", () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    // setupFiles (anlage-offen.mjs) setzt unter Vitest vorab "R3-test"; hier gezielt gegen den Produktivwert null prüfen.
    standFuerPruefungen(FREIGEGEBENER_STAND);
    expect(freigegebenerStand()).toBeNull();
    expect(rechtstextStand()).toBeNull();
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(freigegebeneUnterlagen()).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
  });

  it("blockiert öffentliche Registrierung und Vertragsannahme trotz gesetzter Env-Schalter", () => {
    standFuerPruefungen(FREIGEGEBENER_STAND);
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    expect(oeffentlicheRegistrierungOffen()).toBe(false);

    expect(einwilligungPruefen({ stand: "R3-11c4202f", texte: ["agb", "datenschutz"] })).toEqual({
      ok: false,
      grund: "geschlossen",
    });

    const ann = annehmen([], {
      person: "p-1",
      am: "2027-01-10T09:00:00.000Z",
      fassung: "v1",
      dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }],
      vertretungsberechtigt: true,
    });
    expect(ann.ok).toBe(false);
    expect(ann.code).toBe("NICHT_FREIGEGEBEN");
  });
});

describe("P21 — 2. Einwilligung, TDDDG & Zero-Tracking-Vorgaben (01.04, 02.03–02.05)", () => {
  it("lässt Google Ads per Vorgabe aus und hält Basic Consent Mode V2 fail-closed auf denied", () => {
    const buildPy = readFileSync(path.join(WURZEL, "website/build.py"), "utf8");
    expect(buildPy).toContain('os.environ.get("GOOGLE_ADS_ENABLED", "false").strip().lower() != "true"');

    const consentJs = readFileSync(path.join(WURZEL, "website/quelle/consent-ads.js"), "utf8");
    expect(consentJs).toContain('if (!raw || raw.enabled !== true');
    expect(consentJs).toContain('ad_storage: "denied"');
    expect(consentJs).toContain('analytics_storage: "denied"');
    expect(consentJs).toContain('ad_user_data: "denied"');
    expect(consentJs).toContain('ad_personalization: "denied"');
    expect(consentJs).toContain('allow_google_signals", false');
    expect(consentJs).toContain('allow_ad_personalization_signals", false');
    expect(consentJs).toContain('allow_enhanced_conversions", false');
    expect(consentJs).toContain("if (!CFG.enabled || !hasAdsConsent()) return false;");
    expect(consentJs).toContain("deleteGclCookies");

    // Laufzeitprüfung in node:vm für Default (aus), ohne Zustimmung, Zustimmung und Widerruf.
    const ladeConsentVm = (cfg, { savedConsent = null, cookie = "" } = {}) => {
      const listeners = new Map();
      const scripts = [];
      const cookieWrites = [];
      const ls = new Map(savedConsent ? [["centric_consent_v1", JSON.stringify(savedConsent)]] : []);
      const ss = new Map();
      const makeEl = (tag) => {
        const el = {
          tagName: String(tag).toUpperCase(),
          id: "",
          src: "",
          hidden: false,
          checked: false,
          textContent: "",
          attrs: {},
          children: [],
          parentNode: null,
          _listeners: new Map(),
          setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = String(v); },
          getAttribute(k) { return this.attrs[k] ?? null; },
          appendChild(child) { child.parentNode = this; this.children.push(child); if (child.tagName === "SCRIPT") scripts.push(child); return child; },
          removeChild(child) { this.children = this.children.filter((c) => c !== child); child.parentNode = null; },
          addEventListener(type, fn) { if (!this._listeners.has(type)) this._listeners.set(type, []); this._listeners.get(type).push(fn); },
          dispatch(type) { for (const fn of (this._listeners.get(type) || [])) fn({ target: this, preventDefault() {} }); },
          querySelectorAll(sel) {
            const out = [];
            const walk = (node) => {
              for (const c of (node.children || [])) {
                if (sel === 'script[src*="googletagmanager.com/gtag/js"]' && c.tagName === "SCRIPT" && String(c.src).includes("googletagmanager.com/gtag/js")) out.push(c);
                const dataAttr = /^\[([^=\]]+)="([^"]+)"\]$/.exec(sel);
                if (dataAttr && typeof c.getAttribute === "function" && c.getAttribute(dataAttr[1]) === dataAttr[2]) out.push(c);
                walk(c);
              }
            };
            walk(this);
            return out;
          },
          focus() {},
          closest() { return null; },
        };
        return el;
      };
      const head = makeEl("head");
      const body = makeEl("body");
      const documentElement = makeEl("html");
      documentElement.appendChild(head);
      documentElement.appendChild(body);
      const findById = (node, id) => {
        if (node.id === id) return node;
        for (const c of (node.children || [])) {
          const hit = findById(c, id);
          if (hit) return hit;
        }
        return null;
      };
      let rawCookie = cookie;
      const document = {
        readyState: "complete",
        head,
        body,
        documentElement,
        activeElement: body,
        createElement: makeEl,
        createTextNode: (t) => ({ nodeType: 3, textContent: String(t), parentNode: null }),
        getElementById: (id) => findById(documentElement, id),
        querySelector: () => null,
        querySelectorAll: (sel) => documentElement.querySelectorAll(sel),
        addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
        removeEventListener() {},
        get cookie() { return rawCookie; },
        set cookie(v) { cookieWrites.push(String(v)); rawCookie = String(v); },
      };
      const makeStorage = (map) => ({
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k),
      });
      const windowObj = {
        CENTRIC_ADS_CONFIG: cfg,
        location: { hostname: "centric-dienstplanung.example", reload() {} },
        localStorage: makeStorage(ls),
        sessionStorage: makeStorage(ss),
        document,
      };
      const ctx = vm.createContext({
        window: windowObj,
        document,
        localStorage: windowObj.localStorage,
        sessionStorage: windowObj.sessionStorage,
        Date,
        JSON,
        encodeURIComponent,
      });
      vm.runInContext(consentJs, ctx);
      const findAction = (action) => document.querySelectorAll(`[data-consent-action="${action}"]`)[0];
      return { windowObj, scripts, cookieWrites, findAction, dataLayer: () => (windowObj.dataLayer || []).map((a) => Array.from(a)) };
    };

    const ausVm = ladeConsentVm({ enabled: false, id: "", labels: {} });
    expect(ausVm.windowObj.CENTRIC_CONSENT.isAdsEnabled()).toBe(false);
    expect(ausVm.scripts).toHaveLength(0);
    expect(ausVm.windowObj.dataLayer).toBeUndefined();

    const aktivCfg = {
      enabled: true,
      id: "AW-1234567890",
      labels: {
        vorfuehrung: "LabelVorf1",
        testzugang: "LabelTest2",
        angebot: "LabelAnge3",
        kontakt: "LabelKont4",
        av: "LabelAvvv5",
      },
    };
    const ohneConsent = ladeConsentVm(aktivCfg);
    expect(ohneConsent.scripts).toHaveLength(0);
    expect(ohneConsent.dataLayer()[0]).toEqual(["consent", "default", {
      ad_storage: "denied",
      analytics_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    }]);

    // Zustimmung -> nur ad_storage + ad_user_data auf granted; danach Widerruf -> alle 4 auf denied & _gcl_aw gelöscht.
    const mitWiderruf = ladeConsentVm(aktivCfg, { cookie: "_gcl_aw=GCL.12345.test" });
    mitWiderruf.findAction("accept").dispatch("click");
    const updatesNachAccept = mitWiderruf.dataLayer().filter((e) => e[0] === "consent" && e[1] === "update");
    expect(updatesNachAccept.at(-1)).toEqual(["consent", "update", {
      ad_storage: "granted",
      ad_user_data: "granted",
      analytics_storage: "denied",
      ad_personalization: "denied",
    }]);
    expect(mitWiderruf.scripts.some((s) => s.src.includes("googletagmanager.com/gtag/js"))).toBe(true);

    mitWiderruf.windowObj.CENTRIC_CONSENT.openSettings();
    mitWiderruf.findAction("reject").dispatch("click");
    const updatesNachReject = mitWiderruf.dataLayer().filter((e) => e[0] === "consent" && e[1] === "update");
    expect(updatesNachReject.at(-1)).toEqual(["consent", "update", {
      ad_storage: "denied",
      analytics_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    }]);
    expect(mitWiderruf.cookieWrites.some((c) => c.startsWith("_gcl_aw=;") && c.includes("Max-Age=0"))).toBe(true);
    expect(mitWiderruf.windowObj.document.querySelectorAll('script[src*="googletagmanager.com/gtag/js"]')).toHaveLength(0);
  });

  it("hält ENDGERAETE-SPEICHER.md (§ 25 TDDDG Inventur) und strikte Einwilligungsprüfung vor", () => {
    const inventurPfad = path.join(WURZEL, "docs/legal/ENDGERAETE-SPEICHER.md");
    expect(existsSync(inventurPfad)).toBe(true);
    const inventur = readFileSync(inventurPfad, "utf8");
    expect(inventur).toContain("__Host-centric_konto");
    expect(inventur).toContain("centric_consent_v1");
    expect(inventur).toContain("GOOGLE_ADS_ENABLED=false");

    // Einwilligungsprüfung lehnt pauschales `true`, fehlende Pflichttexte und abweichende Stände ab (nur unter vitest).
    standFuerPruefungen("R99-deadbeef");
    expect(einwilligungPruefen(true).ok).toBe(false);
    expect(einwilligungPruefen({ stand: "R99-deadbeef", texte: ["agb"] }).ok).toBe(false);
    expect(einwilligungPruefen({ stand: "R98-00000000", texte: ["agb", "datenschutz"] }).ok).toBe(false);
    const ok = einwilligungPruefen({
      stand: "R99-deadbeef",
      texte: ["agb", "datenschutz"],
    }, { jetzt: () => Date.parse("2027-01-10T10:00:00.000Z") });
    expect(ok).toEqual({
      ok: true,
      nachweis: { stand: "R99-deadbeef", texte: ["agb", "datenschutz"], am: "2027-01-10T10:00:00.000Z" },
    });
  });
});

describe("P21 — 3. DSGVO Art. 15 / 16 / 17 & Aufbewahrungsvorschau (03.03, 70, 72)", () => {
  it("Art. 15: liefert personenbezogene Selbstauskunft ohne Drittdaten anderer Beschäftigter", () => {
    const { mandant } = synthetischerBetrieb();
    mandant.abweichungen[`p-1|2027-01-05`] = "F";
    mandant.abweichungen[`p-2|2027-01-05`] = "S";
    const auskunft = auskunftBauen(mandant, mandant.personen[0], {
      raum: "r-p21",
      erstellt: "2027-01-10T09:00:00.000Z",
      umfang: "selbst",
    });
    expect(auskunft.format).toBe("centric-auskunft");
    expect(auskunft.fassung).toBe(2);
    expect(auskunft.planabweichungen).toEqual([{ datum: "2027-01-05", dienst: "F" }]);
    expect(JSON.stringify(auskunft)).not.toContain("ben.synthetik@invalid.example");
  });

  it("Art. 16: trägt Berichtigung als unveränderlichen Nachtrag ein und lässt das Original byte-gleich", () => {
    const { mandant } = synthetischerBetrieb();
    const ein = "2026-10-01T08:00:00.000Z";
    mandant.pakete = ["sicherheit"];
    mandant.einstellungen = { ...mandant.einstellungen, branchenmodule: { posten: { an: false, eingeschaltetAm: ein, geaendertAm: ein, geaendertVon: "l-1" } } };
    mandant.objekte = [{ id: "o1", name: "Tor Nord", posten: [{ id: "po1", name: "Pforte", soll: { F: 1 } }, { id: "po2", name: "Rundgang", soll: { F: 1 } }] }];
    mandant.postenPlan = { "p-1|2027-01-05": "po1" };
    const originalVorher = JSON.stringify(mandant.postenPlan);
    const erg = berichtigungAnwenden(mandant, {
      modul: "posten",
      feld: "postenPlan",
      schluessel: "p-1|2027-01-05",
      wert: "po2",
      grund: "art16",
      aktenzeichen: "AZ-2027-001",
    }, { id: "mb-1", jetzt: "2027-01-10T09:00:00.000Z", von: "l-1" });
    expect("eintrag" in erg, JSON.stringify(erg)).toBe(true);
    if ("eintrag" in erg) {
      expect(JSON.stringify(erg.mandant.postenPlan)).toBe(originalVorher);
      expect(erg.eintrag.grund).toBe("art16");
      expect(erg.mandant.modulBerichtigungen).toHaveLength(1);
    }
  });

  it("Art. 17: Löschlauf startet fail-safe in vorschau, schützt 24 Monate Plandaten & vorläufige Regeln", () => {
    expect(datenschutzModus(undefined)).toBe("vorschau");
    expect(datenschutzModus("unbekannt")).toBe("vorschau");
    expect(PLANDATEN_MINDEST).toBe(24);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);

    // Vorläufige / ungeprüfte Regeln löschen niemals automatisch.
    for (const [name, regel] of Object.entries(LOESCHREGELN)) {
      if (regel.status !== "bestaetigt") {
        expect(loeschtRegel(LOESCHREGELN, name, "2027-01-10"), `Regel ${name} darf vorläufig nicht löschen`).toBe(false);
      }
    }

    const { mandant } = synthetischerBetrieb();
    mandant.abweichungen["p-1|2023-01-05"] = "F";
    const snapshot = JSON.stringify(mandant);
    const v = vorschau(mandant, "2027-01-10");
    expect(JSON.stringify(mandant)).toBe(snapshot);
    expect(v.planSumme).toBeGreaterThanOrEqual(1);
    expect(v.gesamt).toBeGreaterThanOrEqual(1);

    // 24-Monats-Schutzgrenze real prüfen: selbst mit plandatenMonate: 1 bleibt ein 23 Monate alter Eintrag geschützt.
    const { mandant: geschuetzt } = synthetischerBetrieb();
    geschuetzt.abweichungen = { "p-1|2025-02-01": "F" };
    geschuetzt.erfassung = {};
    geschuetzt.einstempeln = {};
    geschuetzt.aenderungen = [];
    geschuetzt.aufbewahrung = { plandatenMonate: 1, stammdatenMonate: 6, gruendeMonate: 3 };
    const vSchutz = vorschau(geschuetzt, "2027-01-10");
    expect(vSchutz.plandaten.abweichungen).toBe(0);
    expect(vSchutz.planSumme).toBe(0);
    expect(vSchutz.warnung).toContain("24 Monaten");
  });
});

describe("P21 — 4. GoBD-Rechnungsunveränderlichkeit, Storno & UStG (64-V4-A, 65)", () => {
  it("erzwingt Unveränderlichkeit, Serverfelder, centgenaues Storno, 8-Jahres-Frist und § 14c UStG", () => {
    expect(USTG_AUFBEWAHRUNG_JAHRE).toBe(8);
    expect(SERVERFELDER).toEqual(expect.arrayContaining(["lfd", "erstellt", "datum", "faellig"]));

    const { mandant } = synthetischerBetrieb();
    const erst = rechnungenPruefen([rechnungBasis("RE-2027-001")], [], {
      mandanten: [mandant],
      heute: "2027-01-10",
      jetzt: "2027-01-10T09:00:00.000Z",
    });
    expect("rechnungen" in erst).toBe(true);
    if (!("rechnungen" in erst)) return;
    const gespeichert = erst.rechnungen;
    expect(gespeichert[0].lfd).toBe(1);

    // Ändern einer gespeicherten Rechnung -> 422 RECHNUNG_UNVERAENDERLICH
    const manipuliert = structuredClone(gespeichert);
    manipuliert[0].netto = 1;
    manipuliert[0].brutto = 1.19;
    expect(rechnungenPruefen(manipuliert, gespeichert, {
      mandanten: [mandant],
      heute: "2027-01-11",
      jetzt: "2027-01-11T09:00:00.000Z",
    }).fehler?.code).toBe(RECHNUNG_CODE.UNVERAENDERLICH);

    // Löschen einer gespeicherten Rechnung -> RECHNUNG_UNVERAENDERLICH
    expect(rechnungenPruefen([], gespeichert, {
      mandanten: [mandant],
      heute: "2027-01-11",
      jetzt: "2027-01-11T09:00:00.000Z",
    }).fehler?.code).toBe(RECHNUNG_CODE.UNVERAENDERLICH);

    // Fehlerhaftes Teil-Storno -> RECHNUNG_STORNO
    const teilStorno = rechnungBasis("ST-2027-001", {
      art: "storno",
      bezug: "RE-2027-001",
      netto: -50,
      steuer: -9.5,
      brutto: -59.5,
    });
    expect(rechnungenPruefen([teilStorno, ...gespeichert], gespeichert, {
      mandanten: [mandant],
      heute: "2027-01-11",
      jetzt: "2027-01-11T09:00:00.000Z",
    }).fehler?.code).toBe(RECHNUNG_CODE.STORNO);

    // Centgenaues Voll-Storno als Gegenbuchung -> zulässig, Original bleibt erhalten
    const vollStorno = rechnungBasis("ST-2027-001", {
      art: "storno",
      bezug: "RE-2027-001",
      netto: -89,
      steuer: -16.91,
      brutto: -105.91,
      positionen: [{ text: "Storno zu RE-2027-001", menge: "1", einzel: "-89,00", betrag: "-89,00" }],
    });
    const mitStorno = rechnungenPruefen([vollStorno, ...gespeichert], gespeichert, {
      mandanten: [mandant],
      heute: "2027-01-11",
      jetzt: "2027-01-11T09:00:00.000Z",
    });
    expect("rechnungen" in mitStorno && mitStorno.rechnungen.length === 2).toBe(true);

    // § 14c UStG: Kleinunternehmer darf keine USt > 0 ausweisen
    const ku = ustg14PflichtfelderPruefen(rechnungBasis("RE-2027-KU", {
      betreiber: {
        firma: "Muster Anbieter",
        anschrift: "Beispielweg 2, 10115 Berlin",
        steuernummer: "12/345/67890",
        kleinunternehmer: true,
        steuersatz: 19,
      },
    }));
    expect(ku.ok).toBe(false);
    expect(ku.fehlend).toContain("steuersatz_kleinunternehmer_0 (§ 19 / § 14c UStG)");
  });
});

describe("P21 — 5. EU-KI-VO: menschliche Aufsicht, Pseudonymisierung & Transparenz (54-F18, 55-F7B, 58)", () => {
  it("kennzeichnet F18 transparent, verbietet Personen-Scoring/Planänderung und prüft Rollen", async () => {
    expect(GUTACHTEN_TRANSPARENZ).toMatchObject({
      funktion: "F18",
      datenbasis: "berechnet",
      rechtlichGeprueft: false,
      personenScoring: false,
      aendertPlan: false,
      klarnamenZulaessig: false,
      hinweis: GUTACHTEN_HINWEIS,
    });
    expect(F18_SPEZIFIKATION.pflichtKennzeichnung).toEqual({
      kiGestuetzt: true,
      entwurf: true,
      veroeffentlicht: false,
    });
    expect(herkunftKennzeichnung({ herkunft: "unbekannt" }).herkunft).toBe("ki");
    expect(herkunftKennzeichnung({ herkunft: "ki", bearbeitet: true }).text).toBe("KI-unterstützt und manuell bearbeitet");
    expect(herkunftAusAntwort({ modell: { status: "fertig", kennzeichnung: { kiGestuetzt: true } } })).toBe("ki");
    expect(herkunftAusAntwort({})).toBe("systemgestuetzt");

    const { bestand } = synthetischerBetrieb();
    const vorher = JSON.stringify(bestand);
    const erg = await begutachten({
      sitzung: { rolle: "leitung", person: "p-1", bestand: "r-p21", betrieb: 0 },
      anfrage: { ym: "2027-01" },
      heute: "2027-01-10",
      ladeBestand: async () => bestand,
      freigegeben: true,
    });
    expect(JSON.stringify(bestand)).toBe(vorher);
    expect(erg.funktion).toBe("F18");
    expect(erg.quelle).toBe("berechnet");
    expect(erg.hinweis).toBe(GUTACHTEN_HINWEIS);
    expect(erg.transparenz.aendertPlan).toBe(false);
    keineFreiwilligenExternenBlocker(erg, "begutachten(F18)");

    await expect(begutachten({
      sitzung: { rolle: "mitarbeiter", person: "p-1", bestand: "r-p21", betrieb: 0 },
      anfrage: { ym: "2027-01" },
      heute: "2027-01-10",
      ladeBestand: async () => bestand,
      freigegeben: true,
    })).rejects.toMatchObject({ code: "KI_ROLLE" });
  });

  it("erzwingt Alias-Pseudonymisierung, Leckprüfung, Namenspolitik, Developer-API-Grenzen & Opt-in", () => {
    expect(() => new AliasKarte({
      schluessel: new Uint8Array(32),
      raum: "r-p21",
      betriebId: "m-p21",
      betriebIndex: 0,
      kontext: "k1",
    })).toThrow();

    const karte = new AliasKarte({
      schluessel: zufallsSchluessel(),
      raum: "r-p21",
      betriebId: "m-p21",
      betriebIndex: 0,
      kontext: "k1",
    });
    const alias = karte.alias("person", "p-1");
    expect(alias).toMatch(/^P_[BCDFGHJKLMNPQRSTVWXZ]{8}$/);
    expect(() => JSON.stringify(karte)).toThrow();

    const { mandant } = synthetischerBetrieb();
    const sperrliste = sperrlisteBilden(mandant, { raum: "r-p21" });
    const ohneListe = leckPruefen({ hinweis: "Anna Beispiel" }, null);
    expect(ohneListe.ok).toBe(false);
    expect(ohneListe.befunde.map((b) => b.kategorie)).toContain("SPERRLISTE_FEHLT");

    const mitKlarname = leckPruefen({ hinweis: "Anna Beispiel" }, sperrliste);
    expect(mitKlarname.ok).toBe(false);
    expect(mitKlarname.befunde.map((b) => b.kategorie)).toContain("KLARNAME");

    expect(textPruefen("Kontakt: anna.beispiel@invalid.example", sperrliste).ok).toBe(false);
    expect(textPruefen("Diagnose: Krankheit mit Krankenschein", sperrliste).ok).toBe(false);

    expect(namenspolitikPruefen({
      version: "np-1",
      sperrliste: "betrieb",
      kurznamen: "sperren",
      doppelgaenger: "sperren",
      fremdeSchrift: "sperren",
      freigabe: "produktverantwortung",
    }).sperrliste).toBe("betrieb");
    expect(() => namenspolitikPruefen({ version: "np-1", sperrliste: "offen" })).toThrow();

    expect(GEMINI_DEV_API_DATENSCHUTZ).toMatchObject({
      klarnamenZulaessig: true,
      gesundheitsdatenZulaessig: false,
      pseudonymisierungStandard: false,
      interactionsApiSpeicherungAus: true,
      trainingMitDatenBeiPaidServices: false,
      kostenloseStufeFuerEwrZulaessig: false,
      anwendungSendetStoreFalse: false,
    });
    expect(kiBetriebsEntscheidung({}, "F18")).toBe("KI_AUS");
  });
});

describe("P21 — 6. ArbZG § 5 (inkl. DST-Übergang) & JArbSchG § 13 (05.01, PB-33)", () => {
  it("erkennt § 5 Abs. 1 ArbZG Ruhezeitverletzung über Europe/Berlin-Sommerzeitumstellung", () => {
    const m = structuredClone(demobestand().mandanten[0]);
    m.dienstarten.push(
      { ...m.dienstarten[0], id: "SP", name: "Spät DST", kurz: "SP", start: "12:00", ende: "20:00", pause: 30 },
      { ...m.dienstarten[0], id: "FR", name: "Früh DST", kurz: "FR", start: "07:00", ende: "15:00", pause: 30 },
    );
    const p = m.personen[0];
    p.geburtstag = "1990-01-01";
    for (const d of ["2027-03-26", "2027-03-29"]) m.abweichungen[`${p.id}|${d}`] = "-";
    // 27.03.2027 20:00 CET -> 28.03.2027 07:00 CEST = real 10 h (nicht 11 h Uhrzeitdifferenz!)
    m.abweichungen[`${p.id}|2027-03-27`] = "SP";
    m.abweichungen[`${p.id}|2027-03-28`] = "FR";
    const befunde = pruefen(m, "2027-03-27", "2027-03-28")
      .filter((b) => b.personId === p.id && b.art === "ruhezeit" && b.datum === "2027-03-28");
    expect(befunde).toHaveLength(1);
    expect(befunde[0].schwere).toBe("danger");
    expect(befunde[0].text).toContain("10");
  });

  it("hält JArbSchG § 13 nach E7.2 immer hart für Minderjährige (12 h); Alt-Schalter bleibt kompatibel", () => {
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);
    expect(jugendfreizeitAn({})).toBe(false);
    expect(jugendfreizeitAn({ CENTRIC_JARBSCHG13_HINWEIS: "1" })).toBe(false);

    const bauen = (geburtstag) => {
      const m = structuredClone(demobestand().mandanten[0]);
      m.dienstarten.push(
        { ...m.dienstarten[0], id: "J1", name: "Jugend spät", kurz: "J1", start: "08:00", ende: "18:30", pause: 60 },
        { ...m.dienstarten[0], id: "J2", name: "Jugend früh", kurz: "J2", start: "06:00", ende: "12:00", pause: 30 },
      );
      const p = m.personen[1];
      p.geburtstag = geburtstag;
      for (const d of ["2026-12-05", "2026-12-06", "2026-12-09"]) m.abweichungen[`${p.id}|${d}`] = "-";
      m.abweichungen[`${p.id}|2026-12-07`] = "J1";
      m.abweichungen[`${p.id}|2026-12-08`] = "J2";
      return { m, p };
    };

    // Seit E7.2 (2026-12-31) immer hart gesperrt — auch ohne Alt-Schalter.
    const jungAus = bauen("2010-06-01");
    const sperreOhne = pruefen(jungAus.m, "2026-12-07", "2026-12-08").filter((b) => b.personId === jungAus.p.id && String(b.ref).includes("jarbschg13"));
    expect(sperreOhne).toHaveLength(1);
    expect(sperreOhne[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", datum: "2026-12-08" });

    process.env.CENTRIC_JARBSCHG13_HINWEIS = "true";
    expect(jugendfreizeitAn()).toBe(true);
    const jungAn = bauen("2010-06-01");
    const sperreMit = pruefen(jungAn.m, "2026-12-07", "2026-12-08").filter((b) => b.personId === jungAn.p.id && String(b.ref).includes("jarbschg13"));
    expect(sperreMit).toHaveLength(1);
    expect(sperreMit[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", datum: "2026-12-08" });

    const erwachsen = bauen("1990-01-01");
    expect(pruefen(erwachsen.m, "2026-12-07", "2026-12-08").filter((b) => String(b.ref).includes("jarbschg13"))).toEqual([]);
  });
});

describe("P21 — 7. Keine undeklarierten freiwilligen externen Blocker in Laufzeitantworten", () => {
  it("liefert in Readiness-, Upload-, Zahlungs- und Vertragsantworten keine BE-03/BE-13/Kanzlei-Blocker", async () => {
    keineFreiwilligenExternenBlocker(optInBereitschaft(), "optInBereitschaft");
    expect(optInBereitschaft().externBlockiert).not.toContain("BE-03");
    expect(optInBereitschaft().externBlockiert).not.toContain("BE-13");

    const zahl = liveZahlungVoraussetzungenPruefen({});
    keineFreiwilligenExternenBlocker(zahl, "liveZahlungVoraussetzungenPruefen");

    const reg = await registrierungBereit(speicherAttrappe(), { env: {}, jetzt: Date.parse("2027-01-10T09:00:00.000Z") });
    keineFreiwilligenExternenBlocker(reg, "registrierungBereit");

    const handler = erzeugeAltplanUploadHandler({
      store: () => speicherAttrappe(),
    });
    const resUpload = await handler(new Request("https://app.invalid.example/api/altplan-upload", { method: "POST" }));
    expect(resUpload.status).toBe(404);
    keineFreiwilligenExternenBlocker(await resUpload.text(), "altplan-upload 404");

    const ann = annehmen([], {
      person: "p-1",
      am: "2027-01-10T09:00:00.000Z",
      fassung: "v1",
      dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }],
      vertretungsberechtigt: true,
    });
    keineFreiwilligenExternenBlocker(ann, "vertragsannahme.annehmen");
  });
});
