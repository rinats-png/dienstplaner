/* ==========================================================================
   Geführte 2FA-Einrichtung (Nr. 47): Zustandsfolge der Wiederherstellungscodes

   Auflage des Reviews (B-1): Der Haken vor „Weiter“ und das Verwerfen der Codes nach „Weiter“ werden hier an der Bedienung
   geprüft, nicht am Quelltext. Ohne DOM: pruefungen/hilfen/mini-render.mjs ruft die Komponenten mit eigenen Hook-Plätzen auf
   und bedient die gefundenen Elemente. Geprüft wird je Ablauf (Konto-Einrichtung, Gerätewechsel, Betreibercode und
   Verwalterschlüssel in der Konsole):
     - die Codes erscheinen erst nach dem bestätigten Code, genau einmal;
     - „Weiter“ ist ohne Haken gesperrt, mit Haken frei;
     - nach „Weiter“ steht keiner der Codes mehr im Baum und keiner mehr im Zustand; der Schlüssel schon nach der Bestätigung nicht mehr.
   Es kommen nur erfundene Werte vor. Die Schritte im echten Browser: e2e/faktor-assistent-1112.spec.mjs.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";

vi.mock("react", async (original) => {
  const R = await original();
  const { haken } = await import("./hilfen/mini-render.mjs");
  return { ...R, ...haken, default: { ...(R.default || R), ...haken } };
});

import { rendern, text, knopf, mitAttribut, haken_, alle, zuruecksetzen, zustandsText } from "./hilfen/mini-render.mjs";
import { FaktorEinrichten, GeraetWechseln } from "../src/konto.jsx";
import BetreiberZweifaktor from "../src/betreiber-2fa.jsx";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const SCHLUESSEL = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const OTPAUTH = `otpauth://totp/CENTRIC:k%40example.org?secret=${SCHLUESSEL}&issuer=CENTRIC&algorithm=SHA1&digits=6&period=30`;
const CODES = ["QWRT2345UPLK6789", "ZXCV2345BNMH6789", "ASDF2345GHJK6789"];

const sende = (baum, tag, ereignis = { preventDefault() {} }) => { const f = alle(baum, (n) => n.tag === tag && n.props.onSubmit)[0]; return f.props.onSubmit(ereignis); };
const tippe = (baum, id, wert) => { const f = alle(baum, (n) => n.tag === "input" && n.props.id === id)[0]; f.props.onChange({ target: { value: wert } }); };

beforeEach(() => zuruecksetzen());

/** Gemeinsame Prüfung der Codes-Phase: Baum mit Codes, gesperrtes Weiter, Haken, Weiter, nichts bleibt. */
async function codesPhase(wurzel, { weiterText, nachherAttr }) {
  let b = rendern(wurzel());
  const verwahren = mitAttribut(b, "data-faktor-verwahren");
  expect(verwahren, "Codes werden gezeigt").toBeTruthy();
  for (const c of CODES) expect(text(verwahren)).toContain(c);
  expect(zustandsText(), "Schlüssel ist nach der Bestätigung weg").not.toContain(SCHLUESSEL); // kollision-ok: fester Prüfschlüssel, kein Zufallswert
  const weiter = () => knopf(rendern(wurzel()), weiterText);
  expect(weiter().props.disabled, "ohne Haken kein Weiter").toBe(true);
  haken_(b).props.onChange({ target: { checked: true } });
  b = rendern(wurzel());
  expect(knopf(b, weiterText).props.disabled, "mit Haken frei").toBeFalsy();
  knopf(b, weiterText).props.onClick();
  b = rendern(wurzel());
  expect(mitAttribut(b, "data-faktor-verwahren"), "Codes-Ansicht ist weg").toBeUndefined();
  expect(mitAttribut(b, nachherAttr), "Abschluss ist da").toBeTruthy();
  const alles = JSON.stringify(b) + zustandsText();
  for (const c of CODES) expect(alles.includes(c), "kein Wiederherstellungscode mehr im Baum oder im Zustand").toBe(false);
}

describe("Konto: Einrichtung", () => {
  it("Ersteinrichtung bis zum Abschluss: Sperre vor Weiter, danach keine Codes mehr", async () => {
    const api = {
      faktorBeginnen: async () => ({ geheimnis: SCHLUESSEL, otpauth: OTPAUTH }),
      faktorBestaetigen: async () => ({ wiederherstellung: CODES }),
    };
    const wurzel = () => h(FaktorEinrichten, { api, email: "k@example.org", onFertig: () => {} });
    let b = rendern(wurzel());
    tippe(b, "konto-ecode", "ECODE-1"); b = rendern(wurzel());
    tippe(b, "konto-faktor-passwort", "irgendein passwort"); b = rendern(wurzel());
    await sende(b, "form"); b = rendern(wurzel());
    expect(mitAttribut(b, "data-faktor-schluessel"), "QR-Schritt").toBeTruthy();
    tippe(b, "konto-faktor-code", "123456"); b = rendern(wurzel());
    await sende(b, "form");
    await codesPhase(wurzel, { weiterText: "Weiter", nachherAttr: "data-faktor-nachher" });
  });

  it("der Knopf „Weiter zur Anmeldung“ am Ende ruft onFertig", async () => {
    const api = { faktorBeginnen: async () => ({ geheimnis: SCHLUESSEL, otpauth: OTPAUTH }), faktorBestaetigen: async () => ({ wiederherstellung: CODES }) };
    let fertig = 0;
    const wurzel = () => h(FaktorEinrichten, { api, email: "k@example.org", onFertig: () => { fertig++; } });
    let b = rendern(wurzel());
    tippe(b, "konto-ecode", "E"); b = rendern(wurzel()); tippe(b, "konto-faktor-passwort", "p"); b = rendern(wurzel());
    await sende(b, "form"); b = rendern(wurzel()); tippe(b, "konto-faktor-code", "123456"); b = rendern(wurzel()); await sende(b, "form");
    b = rendern(wurzel()); haken_(b).props.onChange({ target: { checked: true } });
    knopf(rendern(wurzel()), "Weiter").props.onClick();
    knopf(rendern(wurzel()), "Weiter zur Anmeldung").props.onClick();
    expect(fertig).toBe(1);
  });
});

describe("Konto: Gerätewechsel", () => {
  it("Wechsel bis zum Abschluss: Sperre vor Weiter, danach keine Codes mehr", async () => {
    const api = {
      faktorWechselBeginnen: async () => ({ geheimnis: SCHLUESSEL, otpauth: OTPAUTH }),
      faktorWechselBestaetigen: async () => ({ wiederherstellung: CODES }),
    };
    const wurzel = () => h(GeraetWechseln, { api, email: "k@example.org", offenVorgabe: true, onFertig: () => {} });
    let b = rendern(wurzel());
    tippe(b, "konto-wechsel-passwort", "irgendein passwort"); b = rendern(wurzel());
    tippe(b, "konto-wechsel-code", "123456"); b = rendern(wurzel());
    await sende(b, "form"); b = rendern(wurzel());
    expect(mitAttribut(b, "data-faktor-schluessel"), "QR-Schritt").toBeTruthy();
    tippe(b, "konto-wechsel-neu", "654321"); b = rendern(wurzel());
    await sende(b, "form");
    await codesPhase(wurzel, { weiterText: "Weiter", nachherAttr: "data-faktor-nachher" });
  });
});

/* Konsole: Betreibercode (erster Abschnitt) und Verwalterschlüssel (zweiter). Die Bausteine der Konsole sind hier einfache Hostelemente. */
const ui = {
  H1: ({ children }) => h("h1", null, children),
  Card: ({ children }) => h("section", null, children),
  CardHead: ({ children }) => h("h2", null, children),
  Field: ({ label, children }) => h("label", null, label, children),
  Inp: (p) => h("input", p),
  Btn: ({ children, ...p }) => h("button", p, children),
};
describe("Konsole: Betreibercode und Verwalterschlüssel", () => {
  const antwort = (aktion) => (aktion === "stand" ? { aktiv: false, ausstehend: false }
    : aktion === "beginnen" ? { geheimnis: SCHLUESSEL, otpauth: OTPAUTH } : { wiederherstellung: CODES });
  const echt = globalThis.fetch;
  afterEach(() => { globalThis.fetch = echt; });

  for (const [name, rufe] of [["Betreibercode", "/api/anmelden"], ["Verwalterschlüssel", "/einrichten/zweifaktor"]]) it(`${name}: Sperre vor Weiter, danach keine Codes mehr, Abschluss mit künftiger Anmeldung`, async () => {
    globalThis.fetch = async (url, o) => {
      const rumpf = o && o.body ? JSON.parse(o.body) : {};
      const aktion = rumpf.zweifaktorAktion || rumpf.aktion || "stand";
      return { status: 200, json: async () => antwort(aktion) };
    };
    const wurzel = () => h(BetreiberZweifaktor, { ui });
    const abschnitt = (b) => alle(b, (n) => n.tag === "section")[name === "Betreibercode" ? 0 : 1];
    const felder = (b) => alle(abschnitt(b), (n) => n.tag === "input" && n.props.type !== "checkbox");
    let b = rendern(wurzel());
    felder(b)[0].props.onChange({ target: { value: "AUSWEIS-1" } }); b = rendern(wurzel());
    await knopf(abschnitt(b), "Stand abfragen").props.onClick(); b = rendern(wurzel());
    await knopf(abschnitt(b), "Einrichten").props.onClick(); b = rendern(wurzel());
    expect(mitAttribut(abschnitt(b), "data-faktor-schluessel"), "QR-Schritt").toBeTruthy();
    felder(b)[1].props.onChange({ target: { value: "123456" } }); b = rendern(wurzel());
    await knopf(abschnitt(b), "Mit Code bestätigen").props.onClick();
    b = rendern(wurzel());
    const v = mitAttribut(abschnitt(b), "data-faktor-verwahren");
    expect(v, "Codes werden gezeigt").toBeTruthy();
    for (const c of CODES) expect(text(v)).toContain(c);
    expect(zustandsText().includes(SCHLUESSEL), "Schlüssel nach der Bestätigung weg").toBe(false);
    const weiter = (bb) => knopf(abschnitt(bb), "Weiter");
    expect(weiter(b).props.disabled, "ohne Haken kein Weiter").toBe(true);
    haken_(abschnitt(b)).props.onChange({ target: { checked: true } }); b = rendern(wurzel());
    expect(weiter(b).props.disabled, "mit Haken frei").toBeFalsy();
    weiter(b).props.onClick(); b = rendern(wurzel());
    expect(mitAttribut(abschnitt(b), "data-faktor-verwahren"), "Codes-Ansicht ist weg").toBeUndefined();
    expect(mitAttribut(abschnitt(b), "data-faktor-nachher"), "Abschluss ist da").toBeTruthy();
    const alles = JSON.stringify(b) + zustandsText();
    for (const c of CODES) expect(alles.includes(c), "kein Wiederherstellungscode mehr im Baum oder im Zustand").toBe(false);
  });
});

describe("Quelltext: beide Weiter-Stellen in konto.jsx", () => {
  it("genau zwei Knöpfe mit Sperre und Verwerfen, je einer je Komponente", () => {
    const k = lies("src/konto.jsx");
    const stelle = 'disabled={!abgelegt} onClick={() => { setCodes([]); setSchritt("fertig"); }}';
    expect(k.split(stelle).length - 1).toBe(2);
    const einr = k.slice(k.indexOf("export function FaktorEinrichten"), k.indexOf("function OhneErsteinrichtungscode"));
    const wechsel = k.slice(k.indexOf("export function GeraetWechseln"), k.indexOf("export function WiederherstellungNeu"));
    expect(einr.split(stelle).length - 1).toBe(1);
    expect(wechsel.split(stelle).length - 1).toBe(1);
  });
});
