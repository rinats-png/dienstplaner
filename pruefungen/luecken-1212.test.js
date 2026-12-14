/* Sieben kleine Lücken aus den Browserdurchgängen (12.12.2026) — nur Anzeige und Bedienung. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CodeAktionen, EinladungAnnehmen } from "../src/ansichten/einladungen.jsx";
import { FreigabeKnopf, freigabeRueckfrage, ohneBesetzung } from "../src/ansichten/freigabeleiste.jsx";
import { absageAnzeige } from "../src/ansichten/speicherlage.jsx";
import { einrichtungsstand } from "../src/lib/fachlogik.js";
import { ABLAUF } from "../src/ansichten/ablauf.jsx";
import { istPlatzhalterName, zeitText } from "../src/lib/format.js";
import { zugangsPerson } from "../src/lib/mandant-anlage.js";
import { selbststartPersonen } from "../server/lib/provisionierung.mjs";

afterEach(() => vi.unstubAllGlobals());

describe("(1) nach dem Einlösen", () => {
  it("Kopierknopf immer, Anmeldeknopf mit Weg zur Anmeldung", () => {
    const mit = renderToStaticMarkup(h(CodeAktionen, { code: "ABCD-EFGH-JKLM", onAnmelden: () => {} }));
    expect(mit).toContain("Code kopieren");
    expect(mit).toContain("Zur Anmeldung");
    expect(mit).not.toContain("ABCD-EFGH-JKLM");
    expect(renderToStaticMarkup(h(CodeAktionen, { code: "X" }))).not.toContain("Zur Anmeldung");
    expect(renderToStaticMarkup(h(EinladungAnnehmen, { api: {} }))).not.toContain("Code kopieren");
  });
});

const betrieb = (personen, extra = {}) => ({ id: "m1", personen, dienstarten: [{ id: "F", name: "Früh", mindest: {} }],
  einheiten: [{ id: "e1", pool: false }], zyklus: { tage: ["-"] }, abweichungen: {}, abwesenheiten: [], freigaben: {},
  qualifikationen: [], bestaetigungen: [], anker: "2026-01-05", standorte: [], einstellungen: {}, ...extra });
const person = (id, extra = {}) => ({ ...zugangsPerson("mitarbeiter", "e1", 1), id, vorname: "Kim", nachname: id,
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });

describe("(2) Freigabe ohne Besetzung", () => {
  const leer = betrieb([person("a")]);
  const besetzt = betrieb([person("a")], { abweichungen: { "a|2027-03-02": "F" } });
  it("erkennt den leeren Monat und fragt nach", () => {
    expect(ohneBesetzung(leer, "2027-03")).toBe(true);
    expect(ohneBesetzung(besetzt, "2027-03")).toBe(false);
    expect(ohneBesetzung(besetzt, "2027-04")).toBe(true);
    expect(freigabeRueckfrage(0, 0, {}, true)).toContain("noch niemand für einen Dienst eingeteilt");
    expect(freigabeRueckfrage(0, 0, {}, false)).toBeNull();
  });
  it("Abbrechen gibt nicht frei; mit Besetzung keine Rückfrage", () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("window", { confirm });
    const akt = { freigeben: vi.fn() };
    const sitz = (m) => ({ rolle: "leitung", person: { id: "l1", rolle: "leitung", bereich: "ALLE" }, mandant: m });
    FreigabeKnopf({ sitz: sitz(leer), ym: "2027-03", akt }).props.onClick({ detail: 1 });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(akt.freigeben).not.toHaveBeenCalled();
    FreigabeKnopf({ sitz: sitz(besetzt), ym: "2027-03", akt }).props.onClick({ detail: 1 });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(akt.freigeben).toHaveBeenCalledTimes(1);
  });
});

describe("(3) Platzhalter sind noch kein Personal", () => {
  const anlage = [1, 2, 3, 4].map((n) => zugangsPerson(n === 1 ? "leitung" : "mitarbeiter", "e1", n));
  const selbst = selbststartPersonen("e1", ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]);
  it("beide Anlagewege werden erkannt, benannte Personen nicht", () => {
    expect(anlage.every(istPlatzhalterName)).toBe(true);
    expect(selbst.slice(1).every(istPlatzhalterName)).toBe(true);
    expect(istPlatzhalterName({ vorname: "Kim", nachname: "Zugang 2" })).toBe(false);
  });
  it("Einrichtungsstand und Ablauf: erst mit zwei benannten Personen erledigt", () => {
    const personal = ABLAUF.find((s) => s.id === "personal");
    for (const leute of [anlage, selbst]) {
      const s = einrichtungsstand(betrieb(leute)).schritte.find((x) => x.id === "personal");
      expect(s.erledigt).toBe(false);
      expect(s.text).toContain("ohne Namen");
      expect(personal.fertig(betrieb(leute))).toBe(false);
    }
    const echt = betrieb([...anlage, person("a"), person("b")]);
    expect(einrichtungsstand(echt).schritte.find((x) => x.id === "personal").erledigt).toBe(true);
    expect(personal.fertig(echt)).toBe(true);
  });
});

describe("(5) § 34a-Absage", () => {
  const roh = "Einteilung am 2026-12-14 nicht möglich: Nachweis nach § 34a GewO für die Bewachungsaufgabe fehlt. Sperrende Regeln lassen sich nicht bestätigen.";
  const leute = [{ id: "p1", vorname: "Kim", nachname: "Berg" }];
  it("Name und deutsches Datum; unbekannte Person nur Datum; andere Regeln unverändert", () => {
    expect(absageAnzeige(roh, { personId: "p1" }, leute)).toContain("Einteilung von Kim Berg am 14.12.2026 nicht möglich");
    expect(absageAnzeige(roh, { personId: "p9" }, leute)).toContain("Einteilung am 14.12.2026 nicht möglich");
    const ruhe = "Einteilung am 2026-12-14 nicht möglich: Ruhezeit unter 11 Stunden.";
    expect(absageAnzeige(ruhe, { personId: "p1" }, leute)).toBe(ruhe);
  });
});

describe("(6)/(7) Ausschreibung und Tauschbörse", () => {
  it("ohne Uhrzeit kein „undefined“, „durch“ ohne führendes Leerzeichen", () => {
    expect(zeitText({})).toBe("ohne Uhrzeit");
    for (const f of ["../src/ansichten/offeneschichten.jsx", "../src/ansichten/tauschboerse.jsx", "../src/app/aktionen/ausschreibung.js"])
      expect(readFileSync(new URL(f, import.meta.url), "utf8")).not.toMatch(/da\.start\}/);
    const a = readFileSync(new URL("../src/app/aktionen/ausschreibung.js", import.meta.url), "utf8");
    expect(a).toContain("durch: [sitz.person.vorname, sitz.person.nachname].filter(Boolean).join(\" \")");
  });
});
