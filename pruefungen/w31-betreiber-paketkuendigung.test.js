/* ==========================================================================
   W31-PAKET-OPS — Vorgemerkte Paketkündigungen in der Betreiber-Oberfläche

   Prüft:
   - BetreiberDetail:
     * Aktiver Kündigungszeitraum (ym <= bis): zeigt Paket + Aufpreis +
       „gekündigt zum JJJJ-MM (aktiv bis JJJJ-MM)“
     * Folgemonat ab Kündigungsdatum (ym >= zum): zeigt Paket konsistent mit
       0,00 € und Kündigungshinweis (nicht als aktiver Aufpreis)
     * Null-Prototyp-Objekte, Prototyp-Schlüssel, verwaiste Einträge und
       ungültige Kündigungseinträge werden sicher behandelt
     * Live-Pakete industrie (59 €) und pflege (39 €) in Zustand 5
   - BetreiberMandanten:
     * Laufender Monat (monat < zum): „+ XX,XX € Paket“ und „· Kündigung vorgemerkt“
     * Ab Kündigungsmonat (monat >= zum): Paketpreis entfällt aus Unterzeile und MRR,
       kein irreführendes „· Kündigung vorgemerkt“
     * Verwaiste Einträge / Prototyp-Schlüssel lösen keinen Hinweis aus
   - Betreiber-Abschalt-/Wiedereinschaltweg (paketSchalten + paketfelderGeprueft):
     * Abschalten bereinigt paketKuendigungen im Serverweg (und löscht leeres Objekt)
     * Dokumentiert: erneutes Einschalten eines noch gebuchten Pakets lässt den
       bestehenden paketKuendigungen-Eintrag in paketSchalten/paketfelderGeprueft
       unberührt (erst Abschalten bereinigt ihn serverseitig; Selbstbuchung bucht
       über aktion: "buchen" direkt zurück).
   ========================================================================== */
// zeit-ok: Uhr fest über vi.useFakeTimers() je Monatsprüfung.
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";
import { BetreiberMandanten } from "../src/ansichten/betreibermandanten.jsx";
import { BETREIBER_LEER, preis } from "../src/lib/fachlogik.js";
import { AKTUELLE_PREISVERSION, PREISVERSION_1219, preisversion } from "../server/lib/preise.mjs";
import { PAKET_FREIGABEN, paketZustand, paketfelderGeprueft } from "../server/lib/paketstand.mjs";
import { paketSchalten } from "../src/paketlogik.js";
import { VERSION } from "../src/migration.js";

const PREIS = (id) => preisversion(PREISVERSION_1219).pakete[id];
const BASIS_PREIS = preisversion(PREISVERSION_1219).tarife.find((t) => t.id === "basis").grund;

const betreiber = {
  ...BETREIBER_LEER,
  firma: "W31 Betreiber GmbH",
  anschrift: "Musterstraße 1\n00000 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

const person = (id, rolle = "mitarbeiter") => ({
  id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1985-01-01", qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

const mandant = (extra = {}) => ({
  id: "m1", name: "W31 Testbetrieb", branche: "industrie", status: "aktiv", seit: "2026-10-01",
  kontakt: "kontakt@example.invalid", anschrift: "Testweg 1\n00000 Prüfstadt",
  tarif: "basis", preisversion: PREISVERSION_1219, preisversionZustimmungen: [], rabattGrund: 0,
  pakete: [], paketZustimmungen: [], paketGrundlage: [], preisgestaltung: {},
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "Bereich 1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [], zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [person("l1", "leitung"), person("pl1", "planer")],
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
  anfragen: [], nachrichten: [], bestaetigungen: [], protokoll: [],
  ...extra,
});

const zust = (paket, datum = "2026-11-10") => ({
  paket, datum, preis: PREIS(paket), intervall: "monatlich", von: "Leitung Test",
});
const dbMit = (m) => ({ version: VERSION, stand: 1, betreiber, tarife: [], protokoll: [], rechnungen: [], mandanten: [m] });
const euro = (v) => `${v.toFixed(2).replace(".", ",")} €`;
const euroFlex = (v) => new RegExp(`${v.toFixed(2).replace(".", ",")}[\\s\\u00a0]€`);

afterEach(() => {
  vi.useRealTimers();
});

describe("W31-PAKET-OPS: Live-Zustand 5 als Voraussetzung", () => {
  it("alle 4 Branchenpakete (industrie 59 €, pflege 39 €, sicherheit 79 €, klinik 129 €) sind in Zustand 5 live", () => {
    expect(paketZustand("industrie")).toBe(5);
    expect(paketZustand("pflege")).toBe(5);
    expect(paketZustand("sicherheit")).toBe(5);
    expect(paketZustand("klinik")).toBe(5);
    expect(PREIS("industrie")).toBe(59);
    expect(PREIS("pflege")).toBe(39);
    expect(PREIS("sicherheit")).toBe(79);
    expect(PREIS("klinik")).toBe(129);
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
  });
});

describe("W31-PAKET-OPS: BetreiberDetail", () => {
  it("zeigt Kündigung im laufenden Monat mit vollem Aufpreis (industrie 59 €)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const m = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: {
        paketKuendigungen: {
          industrie: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" },
        },
      },
    });
    const html = renderToStaticMarkup(h(BetreiberDetail, {
      db: dbMit(m), akt: {}, mandantId: m.id, zurueck: () => {},
    }));
    expect(html).toContain("Paket Industrie");
    expect(html).toContain("gekündigt zum 2027-01 (aktiv bis 2026-12)");
    expect(html).toMatch(euroFlex(59));
    expect(html).toMatch(euroFlex(BASIS_PREIS + 59));
  });

  it("zeigt im Folgemonat ym >= zum konsistent 0,00 € und gekündigt (industrie & pflege gemischt)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const m = mandant({
      pakete: ["industrie", "pflege"],
      paketZustimmungen: [zust("industrie"), zust("pflege")],
      preisgestaltung: {
        paketKuendigungen: {
          industrie: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" },
        },
      },
    });
    const db = dbMit(m);
    const html = renderToStaticMarkup(h(BetreiberDetail, {
      db, akt: {}, mandantId: m.id, zurueck: () => {}, ym: "2027-01",
    }));
    const pFolge = preis(db, m, "2027-01");
    expect(pFolge.summePakete).toBe(39);
    expect(pFolge.gesamt).toBe(BASIS_PREIS + 39);

    // Industrie (abgelaufen) wird mit 0,00 € und Kündigungshinweis angezeigt, nicht mit 59,00 €
    const idxPflege = html.indexOf("Paket Pflege");
    const idxIndustrie = html.indexOf("Paket Industrie");
    const idxNetto = html.indexOf("Netto monatlich");
    expect(idxPflege).toBeGreaterThan(-1);
    expect(idxIndustrie).toBeGreaterThan(idxPflege);
    const abschnittIndustrie = html.slice(idxIndustrie, idxNetto);
    expect(abschnittIndustrie).toContain("gekündigt zum 2027-01 (aktiv bis 2026-12)");
    expect(abschnittIndustrie).toMatch(euroFlex(0));
    expect(abschnittIndustrie).not.toMatch(euroFlex(59));

    // Pflege bleibt aktiv mit 39,00 € ohne Kündigungshinweis
    const abschnittPflege = html.slice(idxPflege, idxIndustrie);
    expect(abschnittPflege).toMatch(euroFlex(39));
    expect(abschnittPflege).not.toContain("gekündigt zum");
    expect(html).toMatch(euroFlex(BASIS_PREIS + 39));
  });

  it("zeigt Kündigung auch nach Monatswechsel ohne explizites ym-Prop als 0,00 €", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-05T10:00:00Z"));
    const m = mandant({
      pakete: ["pflege"],
      paketZustimmungen: [zust("pflege")],
      preisgestaltung: {
        paketKuendigungen: {
          pflege: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" },
        },
      },
    });
    const html = renderToStaticMarkup(h(BetreiberDetail, {
      db: dbMit(m), akt: {}, mandantId: m.id, zurueck: () => {},
    }));
    const abschnitt = html.slice(html.indexOf("Paket Pflege"), html.indexOf("Netto monatlich"));
    expect(abschnitt).toContain("gekündigt zum 2027-01 (aktiv bis 2026-12)");
    expect(abschnitt).toMatch(euroFlex(0));
    expect(abschnitt).not.toMatch(euroFlex(39));
    expect(html).toMatch(euroFlex(BASIS_PREIS));
  });

  it("unterstützt null-Prototyp-Objekte und ignoriert Prototyp-Schlüssel, verwaiste & ungültige Einträge", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const kuendigungen = Object.assign(Object.create(null), {
      industrie: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" },
      pflege: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" }, // verwaist (nicht gebucht)
      sicherheit: { bis: "2027-01", zum: "2026-12", von: "Leitung Test", datum: "2026-12-19" }, // ungültig (zum < bis)
    });
    const m = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: { paketKuendigungen: kuendigungen },
    });
    const html = renderToStaticMarkup(h(BetreiberDetail, {
      db: dbMit(m), akt: {}, mandantId: m.id, zurueck: () => {},
    }));
    expect(html).toContain("Paket Industrie");
    expect(html).toContain("gekündigt zum 2027-01 (aktiv bis 2026-12)");
    expect(html).not.toContain("Paket Pflege");
    expect(html).not.toContain("Paket Sicherheit");

    const protoObj = JSON.parse('{"__proto__":{"bis":"2026-12","zum":"2027-01","von":"X","datum":"2026-12-19"}}');
    const mProto = mandant({ pakete: ["industrie"], paketZustimmungen: [zust("industrie")], preisgestaltung: { paketKuendigungen: protoObj } });
    const htmlProto = renderToStaticMarkup(h(BetreiberDetail, {
      db: dbMit(mProto), akt: {}, mandantId: mProto.id, zurueck: () => {},
    }));
    expect(htmlProto).not.toContain("gekündigt zum");
  });

  it("ohne paketKuendigungen bleibt die Paketzeile ohne Kündigungshinweis", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const m = mandant({ pakete: ["industrie"], paketZustimmungen: [zust("industrie")] });
    const html = renderToStaticMarkup(h(BetreiberDetail, {
      db: dbMit(m), akt: {}, mandantId: m.id, zurueck: () => {},
    }));
    expect(html).toContain("Paket Industrie");
    expect(html).not.toContain("gekündigt zum");
    expect(html).toMatch(euroFlex(59));
  });
});

describe("W31-PAKET-OPS: BetreiberMandanten", () => {
  it("zeigt im laufenden Monat „+ 59,00 € Paket · Kündigung vorgemerkt“", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const m = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: {
        paketKuendigungen: {
          industrie: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" },
        },
      },
    });
    const html = renderToStaticMarkup(h(BetreiberMandanten, { db: dbMit(m), akt: {}, oeffne: () => {} }));
    expect(html).toContain("+ 59,00");
    expect(html).toContain("Paket");
    expect(html).toContain("· Kündigung vorgemerkt");
  });

  it("ab Kündigungsmonat entfällt Paketpreis aus Unterzeile und MRR, kein „Kündigung vorgemerkt“", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-05T10:00:00Z"));
    const m = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: {
        paketKuendigungen: {
          industrie: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" },
        },
      },
    });
    const html = renderToStaticMarkup(h(BetreiberMandanten, { db: dbMit(m), akt: {}, oeffne: () => {} }));
    expect(html).not.toContain("+ 59,00");
    expect(html).not.toContain("Paket");
    expect(html).not.toContain("· Kündigung vorgemerkt");
    expect(html).toContain(euro(BASIS_PREIS));
  });

  it("ignoriert verwaiste Einträge und Prototyp-Schlüssel", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
    const protoObj = JSON.parse('{"__proto__":{"bis":"2026-12","zum":"2027-01","von":"X","datum":"2026-12-19"}}');
    const m = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: {
        paketKuendigungen: {
          ...protoObj,
          pflege: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" }, // nicht gebucht
        },
      },
    });
    const html = renderToStaticMarkup(h(BetreiberMandanten, { db: dbMit(m), akt: {}, oeffne: () => {} }));
    expect(html).not.toContain("· Kündigung vorgemerkt");
  });
});

describe("W31-PAKET-OPS: Verhalten von paketSchalten und paketfelderGeprueft", () => {
  it("Abschalten bereinigt paketKuendigungen serverseitig vollständig (kein verwaister Eintrag)", () => {
    const alt = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: {
        paketKuendigungen: {
          industrie: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" },
        },
      },
    });
    const aus = paketSchalten(alt, "industrie", false);
    expect(aus).toEqual({ ok: true, pakete: [] });
    const geprueft = paketfelderGeprueft({ ...alt, pakete: aus.pakete }, alt, "2027-01-05");
    expect(geprueft.pakete).toEqual([]);
    expect(geprueft.preisgestaltung.paketKuendigungen).toBeUndefined();
  });

  it("Wiedereinschalten eines noch gebuchten Pakets lässt paketKuendigungen in paketSchalten/paketfelderGeprueft unberührt", () => {
    const alt = mandant({
      pakete: ["industrie"],
      paketZustimmungen: [zust("industrie")],
      preisgestaltung: {
        paketKuendigungen: {
          industrie: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" },
        },
      },
    });
    const an = paketSchalten(alt, "industrie", true);
    expect(an).toEqual({ ok: true, pakete: ["industrie"] });
    const geprueft = paketfelderGeprueft({ ...alt, pakete: an.pakete }, alt, "2026-12-20");
    // Dokumentiertes Verhalten: solange das Paket in alt.pakete bleibt, behält paketKuendigungenNachServerregel
    // den unveränderten Eintrag; Rücknahme ohne Abschalten erfolgt im Selbstbuchungsweg (aktion: "buchen").
    expect(geprueft.preisgestaltung.paketKuendigungen).toEqual({
      industrie: { bis: "2026-12", zum: "2027-01", von: "Leitung Test", datum: "2026-12-19" },
    });
  });
});
