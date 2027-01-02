/* ==========================================================================
   FC-P2-FB211 — Regressionstests für Rest von FB2-11 (inkl. FB6-13)
   Verbindlicher Betreiberentscheid 20.12.2026:
     - 1. Betriebsleiter kostenlos und nicht gegen die Großkundenschwelle.
     - 15 gezählte Planer + 1. Betriebsleiter = Standardangebot;
       ab 16 gezählten Planern = individuelles Angebot.
     - Weitere Betriebsleiter und Sub-Planer mit eigenen Planungsrechten
       zählen als Planer; Sub-Planer ohne eigene Planungsrechte bleiben
       kostenlos. Jede natürliche Person wird nur einmal gezählt.
   Geprüft:
     - src/ansichten/einstellungen.jsx (tarifwechselKennzahlen statt naiver Filter)
     - src/ansichten/betreibermandanten.jsx (rollenPreisHinweis + BetreiberMandanten SSR)
     - src/ansichten/mandantanlegen.jsx (Abschluss-Text Preisversion 2026-12-19)
     - src/ansichten/mandantenrechner.jsx (Ring-Hinweis, Schwelle, Preisaufschlüsselung SSR)
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PREISVERSION_1211, PREISVERSION_1219, passenderTarif } from "../server/lib/preise.mjs";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { VERSION } from "../src/migration.js";
import { tarifwechselKennzahlen } from "../src/ansichten/einstellungen.jsx";
import { BetreiberMandanten, rollenPreisHinweis } from "../src/ansichten/betreibermandanten.jsx";
import { Mandantenrechner } from "../src/ansichten/mandantenrechner.jsx";

const WURZEL = resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(join(WURZEL, rel), "utf8");
const HEUTE = "2026-12-20";
const JETZT = "2026-12-20T10:00:00.000Z";

function baueMandant({
  id = "m-fb211",
  tarif = "enterprise",
  preisversion = PREISVERSION_1219,
  standorte = 1,
  personen = [],
  extra = {},
} = {}) {
  const sListe = Array.from({ length: standorte }, (_, i) => ({ id: `s${i + 1}`, name: `Standort ${i + 1}` }));
  const eListe = sListe.map((s, i) => ({ id: `e${i + 1}`, name: `Einheit ${i + 1}`, standortId: s.id }));
  return {
    id,
    name: "Synthetik GmbH",
    branche: "sicherheit",
    status: "aktiv",
    seit: "2026-01-01",
    kontakt: "kunde@example.invalid",
    anschrift: "Musterweg 1\n12345 Teststadt",
    tarif,
    preisversion,
    preisversionZustimmungen: [],
    rabattGrund: 0,
    pakete: [],
    paketZustimmungen: [],
    paketGrundlage: [],
    preisgestaltung: {},
    standorte: sListe,
    einheiten: eListe,
    dienstarten: [],
    personen,
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    nachrichten: [],
    bestaetigungen: [],
    protokoll: [],
    ...extra,
  };
}

function person(id, rolle, zusatz = {}) {
  return {
    id,
    email: `${id}@example.invalid`,
    rolle,
    status: "aktiv",
    eintritt: "2025-01-01",
    zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }],
    ...zusatz,
  };
}

const dbMit = (mandanten) => ({
  version: VERSION,
  stand: 1,
  betreiber: { ...BETREIBER_LEER, firma: "CENTRIC Testbetreiber GmbH" },
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("FC-P2-FB211: einstellungen.jsx tarifwechselKennzahlen", () => {
  it("zählt 1. BL kostenlos nicht mit, 2.+ BL und Sub-Planer mit Recht als Planer (15 = Standard, 16 = individuell)", () => {
    const fuenfzehn = [
      person("bl1", "leitung"),
      ...Array.from({ length: 14 }, (_, i) => person(`pl${i + 1}`, "planer")),
      person("sp1", "subplaner"),
    ];
    const m15 = baueMandant({ tarif: "enterprise", standorte: 4, personen: fuenfzehn });
    const k15 = tarifwechselKennzahlen(m15, HEUTE);
    expect(k15).toEqual({ aktiveMitarbeiter: 16, standorte: 4, planer: 15 });
    expect(passenderTarif(PREISVERSION_1219, { planer: k15.planer, standorte: k15.standorte, aktiveMitarbeiter: k15.aktiveMitarbeiter }).individuellesAngebot).toBe(false);

    const sechzehnBL = [...fuenfzehn, person("bl2", "leitung")];
    const k16BL = tarifwechselKennzahlen(baueMandant({ tarif: "enterprise", standorte: 4, personen: sechzehnBL }), HEUTE);
    expect(k16BL).toEqual({ aktiveMitarbeiter: 17, standorte: 4, planer: 16 });
    expect(passenderTarif(PREISVERSION_1219, { planer: k16BL.planer, standorte: k16BL.standorte, aktiveMitarbeiter: k16BL.aktiveMitarbeiter }).individuellesAngebot).toBe(true);

    const sechzehnSub = [...fuenfzehn, person("sp2", "subplaner")];
    const k16Sub = tarifwechselKennzahlen(baueMandant({ tarif: "enterprise", standorte: 4, personen: sechzehnSub }), HEUTE);
    expect(k16Sub.planer).toBe(16);
  });

  it("dedupliziert natürliche Personen über E-Mail/natuerlichePersonId und schließt Inaktive/Ausgetretene zum Stichtag aus", () => {
    const personen = [
      person("anna-sp", "subplaner", { email: "anna@example.invalid" }),
      person("anna-pl", "planer", { email: "ANNA@example.invalid", natuerlichePersonId: "np-anna" }),
      person("anna-bl", "leitung", { email: "anna.zweit@example.invalid", natuerlichePersonId: "np-anna" }),
      person("ben-sp", "subplaner", { personId: "np-ben", email: "ben1@example.invalid" }),
      person("ben-pl", "planer", { personId: "np-ben", email: "ben2@example.invalid" }),
      person("br1", "betriebsrat"),
      person("ma1", "mitarbeiter"),
      person("x-aus-heute", "planer", { austritt: HEUTE }),
      person("x-aus-vorher", "planer", { austritt: "2026-12-19" }),
      person("x-eintritt-zukunft", "planer", { eintritt: "2026-12-21" }),
      person("x-inaktiv", "planer", { status: "inaktiv" }),
      person("x-gesperrt", "planer", { status: "gesperrt" }),
      person("x-archiviert", "planer", { archiviert: true }),
      person("x-deaktiviert", "planer", { deaktiviert: true }),
      person("x-ruht", "planer", { zugangRuht: true }),
      person("x-anonym", "planer", { anonym: true }),
    ];
    const k = tarifwechselKennzahlen(baueMandant({ personen }), HEUTE);
    // Aktive Einträge: anna (3), ben (2), br1 (1), ma1 (1) = 7;
    // gezählte Planer: anna = 1. BL (kostenlos), ben = 1 Planer (dedupliziert) -> 1.
    expect(k).toEqual({ aktiveMitarbeiter: 7, standorte: 1, planer: 1 });
  });

  it("wahrt Bestandsschutz unter 2026-12-11 (keine Rückwirkung auf BL/Sub-Planer) und nutzt 2026-12-19 ohne preisversion", () => {
    const personen = [
      person("bl1", "leitung"),
      person("bl2", "leitung"),
      person("pl1", "planer"),
      person("sp1", "subplaner"),
    ];
    expect(tarifwechselKennzahlen(baueMandant({ preisversion: PREISVERSION_1211, tarif: "basis", personen }), HEUTE).planer).toBe(1);
    const ohneVersion = baueMandant({ tarif: "basis", personen });
    delete ohneVersion.preisversion;
    expect(tarifwechselKennzahlen(ohneVersion, HEUTE).planer).toBe(3); // 1 BL frei + 1 BL + 1 PL + 1 SUB = 3
  });

  it("einstellungen.jsx verdrahtet tarifwechselKennzahlen ohne naive Rollenzählung und belässt Nachbarzeilen unberührt", () => {
    const q = lies("src/ansichten/einstellungen.jsx");
    expect(q).toContain("kennzahlen={tarifwechselKennzahlen(sitz.mandant, heute())}");
    expect(q).not.toContain('x.rolle === "planer"');
    expect(q).toContain('{sitz.mandant && sitz.rolle !== "betreiber" && <KiSteuerung sitz={sitz} akt={akt} />}');
    expect(q).toContain('{sitz.mandant && sitz.rolle !== "betreiber" && <PlanerSteuerung sitz={sitz} akt={akt} gehZu={gehZu} />}');
  });
});

describe("FC-P2-FB211: betreibermandanten.jsx rollenPreisHinweis & SSR", () => {
  it("kennzeichnet Rollen unter 2026-12-19 korrekt (kein pauschales „kostenfrei“ für BL/Sub-Planer/MA)", () => {
    const m1 = baueMandant({
      id: "m1",
      tarif: "basis",
      personen: [
        person("bl1", "leitung"),
        person("pl1", "planer"),
        person("pl2", "planer"),
        person("sp1", "subplaner"),
        person("ma1", "mitarbeiter"),
        person("br1", "betriebsrat"),
      ],
    });
    const html1 = renderToStaticMarkup(h(BetreiberMandanten, { db: dbMit([m1]), akt: {}, oeffne: () => {} }));
    expect(html1).toContain("1. kostenlos, ab 2. Planer");
    expect(html1).toContain("1 zusätzlich");
    expect(html1).toContain("als Planer gezählt");
    expect(html1).toContain("zählt zur Tarifstufe");
    expect(html1.match(/kostenfrei/g)).toHaveLength(1); // nur Betriebsrat

    const m2 = baueMandant({
      id: "m2",
      tarif: "basis",
      personen: [person("bl1", "leitung"), person("bl2", "leitung"), person("pl1", "planer"), person("pl2", "planer")],
    });
    const html2 = renderToStaticMarkup(h(BetreiberMandanten, { db: dbMit([m2]), akt: {}, oeffne: () => {} }));
    expect(html2).toContain("1 frei, 1 als Planer");
    expect(html2).toContain("mit Planungsrecht gezählt");
  });

  it("deckt gemischte/rechtefreie Sub-Planer und historische Altversionen (2026-12-11) ab", () => {
    expect(rollenPreisHinweis("subplaner", {
      preis: { zusatzPlaner: 0, planerZaehlung: { kostenloseBetriebsleiter: 1, betriebsleiter: 1, subplaner: 2, subplanerOhneRecht: 1 } },
    })).toBe("2 als Planer, 1 frei");
    expect(rollenPreisHinweis("subplaner", {
      preis: { zusatzPlaner: 0, planerZaehlung: { kostenloseBetriebsleiter: 1, betriebsleiter: 1, subplaner: 0, subplanerOhneRecht: 2 } },
    })).toBe("ohne Planungsrecht frei");

    const mAlt = baueMandant({
      id: "m-alt",
      tarif: "basis",
      preisversion: PREISVERSION_1211,
      personen: [person("bl1", "leitung"), person("pl1", "planer"), person("sp1", "subplaner"), person("ma1", "mitarbeiter"), person("br1", "betriebsrat")],
    });
    const htmlAlt = renderToStaticMarkup(h(BetreiberMandanten, { db: dbMit([mAlt]), akt: {}, oeffne: () => {} }));
    expect(htmlAlt.match(/kostenfrei/g)).toHaveLength(4);
    expect(htmlAlt).not.toContain("1. kostenlos, ab 2. Planer");
    expect(htmlAlt).not.toContain("als Planer gezählt");
  });
});

describe("FC-P2-FB211: konsistente Betreiberentscheid-Texte in mandantanlegen & mandantenrechner", () => {
  it("mandantanlegen.jsx enthält alle verbindlichen Regeln vom 20.12.2026", () => {
    const q = lies("src/ansichten/mandantanlegen.jsx");
    expect(q).toContain("Der erste Betriebsleiter ist kostenlos und zählt nicht zur Großkundenschwelle");
    expect(q).toContain("Sub-Planer mit eigenen Planungsrechten zählen als Planer-Zugang (jede natürliche Person nur einmal)");
    expect(q).toContain("Sub-Planer ohne eigene Planungsrechte, Beschäftigte ohne Planungsrecht und Betriebsrat bleiben kostenlos (0 €)");
    expect(q).toContain("15 gezählte Planer + erster Betriebsleiter = Standardangebot; ab 16 gezählten Planern = individuelles Angebot");
  });

  it("mandantenrechner.jsx rendert alle verbindlichen Regeln vom 20.12.2026 konsistent", () => {
    const html = renderToStaticMarkup(h(Mandantenrechner, { db: dbMit([]) }));
    expect(html).toContain("Der erste Betriebsleiter ist kostenlos und zählt nicht zur Großkundenschwelle");
    expect(html).toContain("jede natürliche Person nur einmal");
    expect(html).toContain("Sub-Planer ohne eigene Planungsrechte");
    expect(html).toContain("15 gezählte Planer + erster Betriebsleiter = Standardangebot; ab 16 gezählten Planern = individuelles Angebot");
  });
});
