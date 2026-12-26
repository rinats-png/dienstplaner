/* ==========================================================================
   W37-INKLUSIV-GUARD-UND-PAKETE-NETTO — Fokussierte Verhaltenstests für:
   1. preisgestaltungVertragFehler: strikte Validierung von preisgestaltung.inklusivPaket
   2. pakete.jsx: tarifangepasster monatlicher Paketaufpreis (inkl. Enterprise-
      Freiplatzabzug) und namentlicher Hinweis auf das enthaltene Paket
   ========================================================================== */
// zeit-ok: Uhr fest über vi.useFakeTimers() je Monatsprüfung.
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { preisgestaltungVertragFehler } from "../server/lib/intelligence-buchung.mjs";
import { VERTRAGSFELDER } from "../server/lib/rechte.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_1219, preisversion } from "../server/lib/preise.mjs";
import { Pakete } from "../src/ansichten/pakete.jsx";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { eur0 } from "../src/lib/format.js";
import { paketVon } from "../src/stufen.js";
import { VERSION } from "../src/migration.js";

const PREIS = (id) => preisversion(AKTUELLE_PREISVERSION).pakete[id];

const mandant = (extra = {}) => ({
  id: "m1",
  name: "W37 Prüfbetrieb",
  branche: "industrie",
  status: "aktiv",
  seit: "2026-10-01",
  kontakt: "kontakt@example.invalid",
  anschrift: "Testweg 1\n00000 Prüfstadt",
  tarif: "basis",
  preisversion: AKTUELLE_PREISVERSION,
  preisversionZustimmungen: [],
  rabattGrund: 0,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "Bereich 1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [],
  zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [],
  bestaetigungen: [],
  protokoll: [],
  ...extra,
});

const dbMit = (m) => ({
  version: VERSION,
  stand: 1,
  betreiber: { ...BETREIBER_LEER, firma: "W37 Betreiber GmbH" },
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten: [m],
});

const zust = (paket, datum = "2026-11-10") => ({
  paket, datum, preis: PREIS(paket), intervall: "monatlich", von: "Leitung Test",
});

const aufpreisAnzeige = (html) => {
  const m = html.match(/Monatlicher Aufpreis<\/[^>]+><div[^>]*>([^<]+)<\/div>/);
  expect(m, "Monatlicher Aufpreis Karte fehlt").toBeTruthy();
  return m[1];
};

afterEach(() => {
  vi.useRealTimers();
});

describe("W37: preisgestaltungVertragFehler validiert preisgestaltung.inklusivPaket strikt", () => {
  it("erlaubt gültige Z5-Pakete sowie null und undefined", () => {
    for (const inklusivPaket of ["industrie", "sicherheit", "pflege", "klinik", null, undefined]) {
      const m = { preisversion: AKTUELLE_PREISVERSION, preisgestaltung: { inklusivPaket } };
      expect(preisgestaltungVertragFehler(m, null), String(inklusivPaket)).toBeNull();
    }
  });

  it("weist kern, unbekannte IDs, leere Strings, falsche Typen und Prototyp-Schlüssel ab", () => {
    const ungueltig = [
      ["kern", "kern"],
      ["unbekannte ID", "gastro"],
      ["leerer String", ""],
      ["Zahl", 42],
      ["Array", ["industrie"]],
      ["Objekt", { id: "industrie" }],
      ["Null-Prototyp-Objekt", Object.create(null)],
      ["__proto__", "__proto__"],
      ["constructor", "constructor"],
      ["prototype", "prototype"],
    ];
    for (const [name, wert] of ungueltig) {
      const m = { preisversion: AKTUELLE_PREISVERSION, preisgestaltung: { inklusivPaket: wert } };
      const fehler = preisgestaltungVertragFehler(m, null);
      expect(fehler, name).toBeTypeOf("string");
      expect(fehler, name).toMatch(/Inklusivpaket/);
      expect(fehler, name).toContain(AKTUELLE_PREISVERSION);
    }
  });

  it("lässt unveränderten Altstand passieren", () => {
    const alt = { preisversion: AKTUELLE_PREISVERSION, preisgestaltung: { inklusivPaket: "altlast" } };
    const neu = { preisversion: AKTUELLE_PREISVERSION, preisgestaltung: { inklusivPaket: "altlast" } };
    expect(preisgestaltungVertragFehler(neu, alt)).toBeNull();
    const geaendert = { preisversion: AKTUELLE_PREISVERSION, preisgestaltung: { inklusivPaket: "andere-altlast" } };
    expect(preisgestaltungVertragFehler(geaendert, alt)).toMatch(/Inklusivpaket/);
  });
});

describe("W37: pakete.jsx zeigt tarifangepassten monatlichen Paketaufpreis (netto nach Freiplatz)", () => {
  it("Basis ohne Freiplatz: berechnet gebuchtes Z5-Paket voll ohne Enterprise-Hinweis", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const m = mandant({
      tarif: "basis",
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
    });
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(m), akt: {} }));
    expect(aufpreisAnzeige(html)).toBe(eur0(PREIS("industrie")));
    expect(html).not.toContain("Im Tarif Enterprise");
    expect(html).not.toContain("vor Freiplatzabzug");
  });

  it("Enterprise + 1 Paket: zeigt 0 € und nennt das enthaltene Paket beim Namen", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const m = mandant({
      tarif: "enterprise",
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
    });
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(m), akt: {} }));
    expect(aufpreisAnzeige(html)).toBe(eur0(0));
    expect(html).toContain(`Im Tarif Enterprise inklusive (bereits abgezogen): ${paketVon("industrie").name}.`);
    expect(html).not.toContain("vor Freiplatzabzug");
  });

  it("Enterprise + 3 Pakete (2026-12-19): 2 teuerste Pakete frei, günstigstes berechnet", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const p19 = (id) => preisversion(PREISVERSION_1219).pakete[id];
    const m = mandant({
      preisversion: PREISVERSION_1219,
      tarif: "enterprise",
      pakete: ["sicherheit", "industrie", "pflege"],
      paketZustimmungen: [
        { paket: "sicherheit", datum: "2026-11-10", preis: p19("sicherheit"), intervall: "monatlich", von: "Leitung Test" },
        { paket: "industrie", datum: "2026-11-10", preis: p19("industrie"), intervall: "monatlich", von: "Leitung Test" },
        { paket: "pflege", datum: "2026-11-10", preis: p19("pflege"), intervall: "monatlich", von: "Leitung Test" },
      ],
    });
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(m), akt: {} }));
    expect(p19("sicherheit")).toBe(79);
    expect(p19("industrie")).toBe(59);
    expect(p19("pflege")).toBe(39);
    expect(aufpreisAnzeige(html)).toBe(eur0(39));
    expect(html).toContain(`Im Tarif Enterprise inklusive (bereits abgezogen): ${paketVon("sicherheit").name}, ${paketVon("industrie").name}.`);
    expect(html).not.toContain("vor Freiplatzabzug");
  });

  it("Enterprise + 3 Pakete + explizites preisgestaltung.inklusivPaket: Wunschpaket und teuerstes verbleibendes frei, drittes berechnet", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const m = mandant({
      tarif: "enterprise",
      pakete: ["sicherheit", "industrie", "pflege"],
      paketZustimmungen: [zust("sicherheit"), zust("industrie"), zust("pflege")],
      preisgestaltung: { inklusivPaket: "pflege" },
    });
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(m), akt: {} }));
    expect(aufpreisAnzeige(html)).toBe(eur0(PREIS("industrie")));
    expect(html).toContain(`Im Tarif Enterprise inklusive (bereits abgezogen): ${paketVon("industrie").name}, ${paketVon("pflege").name}.`);
    expect(html).not.toContain("vor Freiplatzabzug");
  });

  it("Top-Level inklusivPaket steht in VERTRAGSFELDER (nicht durch Nicht-Betreiber schreibbar)", () => {
    expect(VERTRAGSFELDER).toContain("inklusivPaket");
    expect(VERTRAGSFELDER).toContain("preisgestaltung");
  });
});
