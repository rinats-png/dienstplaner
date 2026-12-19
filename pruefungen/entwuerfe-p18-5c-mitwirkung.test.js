/* ==========================================================================
   P18-5 c — Kennzeichnung der CENTRIC-Mitwirkung nur bei tatsächlicher Mitwirkung
   (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4; docs/acc45/P18-KI-KENNZEICHNUNG-RECHTSPRUEFUNG.md)

   - Mitwirkung = eine mit der Version wirksame Zelle (künftiger Tag des Monats) mit Herkunft centric-vorschlag oder
     centric-verbessern. Der Verlauf der Version trägt `mitwirkung` (Zahl), ohne Namen.
   - Der Hinweis in der Mitteilung ist vorbereitet, aber AUS (MITWIRKUNG_HINWEIS_AUSGEBEN = false, 8a offen); ist er an,
     geht er nur an Personen mit einer solchen Zelle.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { readFileSync } from "node:fs";
import path from "node:path";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell, migrationVermerken } from "../server/lib/entwurfsmodell.mjs";
import { veroeffentlichenAktion } from "../server/lib/plan-veroeffentlichen.mjs";
import { veroeffentlichungsMitteilungen, HINWEIS_MITWIRKUNG, MITWIRKUNG_HINWEIS_AUSGEBEN } from "../server/lib/plan-mitteilungen.mjs";

const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const zelle = (wert, basis, herkunft = "mensch") => ({ wert, basis, herkunft, am: "2099-05-01T08:00:00Z", von: "p1" });
/* Folge F F S frei ab 2099-05-01 (12. frei, 13. F, 9. F). */
function betrieb(zellen) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "10:00", ende: "18:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1"), person("c1"), person("p1", "planer")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } }, entwurfAbweichungen: zellen };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: 3, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  m.entwuerfe = { [YM]: { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, YM), geaendertAm: "2099-05-01T09:00:00Z", zurPruefung: null } };
  return m;
}
async function veroeffentlichen(m0) {
  const r = `p18-5c-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten: [m0] }, { durch: "Pruefung" });
  const a = await veroeffentlichenAktion({ store: laden(), sitzung: { rolle: "planer", person: "p1", bestand: r, betrieb: 0, mandantId: "m1" },
    rumpf: { ym: YM, basisVersion: 3, entwurf: m0.entwuerfe[YM].entwurf, bestaetigt: true }, jetzt: JETZT }, true);
  expect(a.status, JSON.stringify(a.daten)).toBe(200);
  return (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-5c-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Mitwirkung im Verlauf", () => {
  it("Pflicht-Mutation: gezählt werden nur wirksame Zellen mit Herkunft centric-vorschlag/-verbessern", async () => {
    const m = await veroeffentlichen(betrieb({
      "a1|2099-05-12": zelle("S", "-", "centric-vorschlag"),
      "b1|2099-05-12": zelle("S", "-", "centric-verbessern"),
      "c1|2099-05-12": zelle("S", "-", "mensch"),
      "c1|2099-05-09": zelle("S", "F", "centric-vorschlag"),       // Tag vor heute: verfällt, keine Mitwirkung
    }));
    const v = m.veroeffentlichung[YM];
    expect(v.verlauf.at(-1)).toMatchObject({ version: 4, art: "veroeffentlichung", mitwirkung: 2 });
    expect(pruefeEntwurfsmodell(m)).toBeNull();
  });
  it("ohne Vorschlag: mitwirkung 0", async () => {
    const m = await veroeffentlichen(betrieb({ "a1|2099-05-12": zelle("S", "-") }));
    expect(m.veroeffentlichung[YM].verlauf.at(-1).mitwirkung).toBe(0);
  });
  it("Form: mitwirkung nur als ganze Zahl ab 0", () => {
    const m = betrieb({});
    const v = m.veroeffentlichung[YM];
    for (const [wert, ok] of [[0, true], [3, true], [-1, false], [1.5, false], ["2", false]]) {
      const x = { ...m, veroeffentlichung: { [YM]: { ...v, verlauf: [{ ...v.verlauf[0], mitwirkung: wert }] } } };
      expect(pruefeEntwurfsmodell(x) === null, String(wert)).toBe(ok);
    }
  });
});

describe("Hinweis in der Mitteilung (Betreiberentscheidung 19.12.2026: Vorgabe AN)", () => {
  const diff = [{ person: "a1", tag: "2099-05-12", vorher: "-", nachher: "S" }, { person: "b1", tag: "2099-05-12", vorher: "-", nachher: "S" }];
  const o = { ym: YM, version: 4, diff, nachher: {}, heute: "2099-05-10", am: JETZT.toISOString(), von: "p1", erste: false };
  it("Vorgabe ist AN: Hinweis nur an Personen mit Mitwirkung; explizites Aus gibt keinen Hinweis aus", async () => {
    expect(MITWIRKUNG_HINWEIS_AUSGEBEN).toBe(true);
    const n = veroeffentlichungsMitteilungen(betrieb({}), { ...o, mitwirkung: new Set(["a1"]) });
    expect(n.find((x) => x.personId === "a1").text).toContain(HINWEIS_MITWIRKUNG);
    expect(n.find((x) => x.personId === "b1").text).not.toContain(HINWEIS_MITWIRKUNG);
    const m = await veroeffentlichen(betrieb({ "a1|2099-05-12": zelle("S", "-", "centric-vorschlag") }));
    expect(m.nachrichten.some((x) => x.personId === "a1" && String(x.text).includes(HINWEIS_MITWIRKUNG))).toBe(true);
    expect(m.nachrichten.some((x) => x.personId === "b1" && String(x.text).includes(HINWEIS_MITWIRKUNG))).toBe(false);
    const aus = veroeffentlichungsMitteilungen(betrieb({}), { ...o, mitwirkung: new Set(["a1"]), hinweisAusgeben: false });
    expect(aus.some((x) => x.text.includes(HINWEIS_MITWIRKUNG))).toBe(false);
  });
  it("Pflicht-Mutation: an (nur Prüfung) — nur an Personen mit Mitwirkung", () => {
    const n = veroeffentlichungsMitteilungen(betrieb({}), { ...o, mitwirkung: new Set(["a1"]), hinweisAusgeben: true });
    expect(n.find((x) => x.personId === "a1").text).toContain(HINWEIS_MITWIRKUNG);
    expect(n.find((x) => x.personId === "b1").text).not.toContain(HINWEIS_MITWIRKUNG);
    const ohne = veroeffentlichungsMitteilungen(betrieb({}), { ...o, hinweisAusgeben: true });
    expect(ohne.some((x) => x.text.includes(HINWEIS_MITWIRKUNG))).toBe(false);
  });
  it("die Veröffentlichung reicht die Personen mit Mitwirkung durch (wirkt erst mit dem Schalter)", () => {
    const q = readFileSync(path.join(path.resolve(import.meta.dirname, ".."), "server/lib/plan-veroeffentlichen.mjs"), "utf8");
    expect(q).toContain("von: sitzung.person, erste, mitwirkung: b.mitwirkung.personen });");
  });
});

describe("Review W10 I-m: Migration ersetzt nie eine vorhandene Veröffentlichung", () => {
  it("Pflicht-Mutation: Migration über einen veröffentlichten Monat lässt ihn, wie er ist; danach nur die Geänderten", async () => {
    const m0 = betrieb({ "a1|2099-05-12": zelle("S", "-") });
    const vor = m0.veroeffentlichung[YM];
    const mig = migrationVermerken(m0, YM, { am: "2099-05-02T08:00:00.000Z", von: "l1", rolle: "leitung" });
    expect(mig.veroeffentlichung[YM]).toBe(vor);
    expect(mig.freigaben[YM]).toEqual(m0.freigaben[YM]);
    const m = await veroeffentlichen(mig);
    const pub = m.nachrichten.filter((n) => String(n.id).startsWith("n-pub-"));
    expect(pub.map((n) => [n.personId, n.art])).toEqual([["a1", "planGeaendert"]]);
  });
  it("Monat ohne Veröffentlichung: Version `migration` mit Verlauf, Freigabe gespiegelt, Form gültig", () => {
    const m0 = betrieb({});
    delete m0.veroeffentlichung;
    m0.entwuerfe = {};
    m0.freigaben = {};
    const m = migrationVermerken(m0, YM, { am: "2099-05-02T08:00:00.000Z", von: "l1", rolle: "leitung" });
    const inhalt = planInhaltHash(aufgeloesterMonat(m0, YM));
    expect(m.veroeffentlichung[YM]).toMatchObject({ version: 1, art: "migration", inhalt, von: "l1", rolle: "leitung" });
    expect(m.veroeffentlichung[YM].verlauf).toEqual([{ version: 1, art: "migration", am: "2099-05-02T08:00:00.000Z", von: "l1", inhalt, geaendert: 0 }]);
    expect(m.freigaben[YM]).toEqual({ stand: 1, zeit: "2099-05-02T08:00:00.000Z", durch: null });
    expect(pruefeEntwurfsmodell(m)).toBeNull();
    /* zweimal: unverändert */
    expect(migrationVermerken(m, YM, { am: "2099-05-03T08:00:00.000Z", von: "l1", rolle: "leitung" }).veroeffentlichung[YM]).toBe(m.veroeffentlichung[YM]);
  });
});
