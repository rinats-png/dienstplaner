/* ==========================================================================
   P18 Aktivierung je Betrieb mit Mitbestimmungsnachweis (W8 Abgleich A-4; ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4)

   ENTWURFSMODELL_AN bleibt der globale Notaus. Eingeschaltet wird das Modell je Betrieb, und nur mit einem dokumentierten
   Nachweis der Mitbestimmung — einheitlich je Betrieb (Betriebsrat, Personalrat, MAV oder keine Vertretung; welche
   Vereinbarungen). Der Nachweis ist keine bloße Checkbox und ersetzt keine Rechtsgrundlage (die wird bei der Aktivierung
   eigens dokumentiert). Historie nie überschrieben. Beide Wege dunkel. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { nachweisAktion, aktivierungAktion, nachweisFehler, NACHWEIS_HINWEIS, RUECKWEG_TAGE, vereinbarungenHash } from "../server/lib/entwurfsmodell-aktivierung.mjs";
import { createHash } from "node:crypto";
import { betriebMarkiert } from "../server/lib/entwurfsmodell.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", eintritt: "2020-01-01" });
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }], dienstarten: [], personen: [person("l1", "leitung"),
  person("p1", "planer"), person("a1", "mitarbeiter")], abweichungen: {}, abwesenheiten: [], nachrichten: [], einstellungen: {}, ...extra });
const S = (raum, rolle = "leitung", p = "l1", extra = {}) => ({ rolle, person: p, bestand: raum, betrieb: 0, mandantId: "m1", zweifaktor: true, ...extra });
async function raum(m) {
  const r = `p18-14-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten: [m] }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
const BR = { vertretung: "betriebsrat", vereinbarungen: [{ art: "betriebsvereinbarung", bezeichnung: "BV Dienstplanung 2099",
  abgeschlossenAm: "2099-03-01", gegenstand: "Aufstellung, Veröffentlichung und Änderung der Dienstpläne", fundstelle: "Ordner Betriebsvereinbarungen, Nr. 2099-01" }],
  hinweisGelesen: true };
const KEINE = { vertretung: "keine", vereinbarungen: [], keineVertretungGrund: "Im Betrieb ist keine Arbeitnehmervertretung gewählt.", hinweisGelesen: true };
const nachweis = (r, rumpf = BR, sitz) => nachweisAktion({ store: laden(), sitzung: sitz || S(r), rumpf, jetzt: JETZT }, true);
const aktivieren = (r, rumpf, sitz, jetzt = JETZT) => aktivierungAktion({ store: laden(), sitzung: sitz || S(r), rumpf, jetzt }, true);
const AN = (stand = 1) => ({ aktion: "aktivieren", nachweisStand: stand, rechtsgrundlage: "Arbeitsverträge § 4 (Dienstplanung durch den Arbeitgeber), Direktionsrecht § 106 GewO" });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-14-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Mitbestimmungsnachweis je Betrieb", () => {
  it("Form: Vertretung, Vereinbarungen bzw. Begründung ohne Vertretung, Hinweis gelesen — keine bloße Checkbox", () => {
    expect(nachweisFehler(BR, "2099-05-10")).toBeNull();
    expect(nachweisFehler(KEINE, "2099-05-10")).toBeNull();
    expect(nachweisFehler({ ...BR, vertretung: "personalrat" }, "2099-05-10")).toBeNull();
    expect(nachweisFehler({ ...BR, vertretung: "mav" }, "2099-05-10")).toBeNull();
    const falsch = [{ bestaetigt: true }, { ...BR, hinweisGelesen: false }, { ...BR, vereinbarungen: [] }, { ...BR, vertretung: "gewerkschaft" },
      { ...BR, vereinbarungen: [{ ...BR.vereinbarungen[0], bezeichnung: "" }] }, { ...BR, vereinbarungen: [{ ...BR.vereinbarungen[0], abgeschlossenAm: "2099-06-01" }] },
      { ...BR, vereinbarungen: [{ ...BR.vereinbarungen[0], art: "handschlag" }] }, { ...BR, vereinbarungen: [{ ...BR.vereinbarungen[0], gegenstand: "x" }] },
      { ...BR, vereinbarungen: [{ ...BR.vereinbarungen[0], fundstelle: "" }] }, { ...BR, vereinbarungen: [(({ fundstelle, ...v }) => v)(BR.vereinbarungen[0])] }, { ...BR, vereinbarungen: [{ ...BR.vereinbarungen[0], extra: 1 }] },
      { ...KEINE, keineVertretungGrund: "" },
      /* Review W10 I-k: Kalenderechtheit. */
      { ...BR, vereinbarungen: [{ ...BR.vereinbarungen[0], abgeschlossenAm: "2099-02-30" }] }, { ...BR, vereinbarungen: [{ ...BR.vereinbarungen[0], abgeschlossenAm: "2099-13-01" }] },
      { ...BR, vereinbarungen: [{ ...BR.vereinbarungen[0], abgeschlossenAm: "2098-02-29" }] }, { ...KEINE, vereinbarungen: BR.vereinbarungen }, { ...BR, extra: 1 }, null, "ja"];
    for (const f of falsch) expect(nachweisFehler(f, "2099-05-10"), JSON.stringify(f)).toEqual(expect.any(String));
    expect(NACHWEIS_HINWEIS).toMatch(/ersetzt keine Rechtsgrundlage/);
  });
  it("Pflicht-Mutation: Leitung dokumentiert; Zeit und Person vom Server; ein zweiter Nachweis überschreibt die Historie nicht", async () => {
    const r = await raum(betrieb());
    const e = await nachweis(r);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten).toEqual({ ok: true, stand: 1 });
    let n = (await lesen(r)).einstellungen.mitbestimmungsnachweis;
    expect(n).toMatchObject({ stand: 1, vertretung: "betriebsrat", am: JETZT.toISOString(), von: "l1", vereinbarungen: BR.vereinbarungen });
    expect(n.verlauf).toHaveLength(1);
    expect((await nachweis(r, KEINE)).daten.stand).toBe(2);
    n = (await lesen(r)).einstellungen.mitbestimmungsnachweis;
    expect(n).toMatchObject({ stand: 2, vertretung: "keine" });
    expect(n.verlauf.map((x) => [x.stand, x.vertretung])).toEqual([[1, "betriebsrat"], [2, "keine"]]);
    /* Review W10 I-i/I-j: im Verlauf nur Stand, Zeit, Person, Vertretung und Hash der Vereinbarungen; die volle Fassung
       nur im aktuellen Stand. */
    expect(Object.keys(n.verlauf[0]).sort()).toEqual(["am", "stand", "vereinbarungenHash", "vertretung", "von"]);
    expect(n.verlauf[0].vereinbarungenHash).toBe(vereinbarungenHash(BR.vereinbarungen));
    expect(vereinbarungenHash(BR.vereinbarungen)).toBe(createHash("sha256").update(JSON.stringify(BR.vereinbarungen.map((v) =>
      ({ art: v.art, bezeichnung: v.bezeichnung, abgeschlossenAm: v.abgeschlossenAm, gegenstand: v.gegenstand, fundstelle: v.fundstelle })))).digest("hex"));
    expect(n.vereinbarungen).toEqual([]);
    expect(n.keineVertretungGrund).toBe(KEINE.keineVertretungGrund);
    expect(e.spur).not.toMatch(/BV Dienstplanung|l1/);
  });
  it("nur Leitung (org.edit und plan.publish) mit Person und zweitem Faktor; Planung, Beschäftigte, Demo, Sicherung nicht; dunkel ohne Schalter", async () => {
    const r = await raum(betrieb());
    expect((await nachweis(r, BR, S(r, "leitung", "l1", { zweifaktor: undefined }))).daten.code).toBe("zweiter-faktor-noetig");
    for (const s of [S(r, "planer", "p1"), S(r, "mitarbeiter", "a1"), S(r, "leitung", "l1", { demo: true }), S(r, "leitung", "l1", { nurSicherung: true }), S(r, "leitung", null)])
      expect((await nachweis(r, BR, s)).daten.code).toBe("keine-berechtigung");
    for (const an of [false, null, "true", 1])   // ohne Parameter gilt die Konstante (seit 17.12.2026 true)
      expect((await nachweisAktion({ store: laden(), sitzung: S(r), rumpf: BR, jetzt: JETZT }, an)).daten.code).toBe("entwurfsmodell-aus");
    expect((await nachweis(r, { ...BR, hinweisGelesen: false })).daten.code).toBe("nachweis-ungueltig");
    expect((await lesen(r)).einstellungen.mitbestimmungsnachweis).toBeUndefined();
  });
  it("PUT kann den Nachweis weder setzen noch ändern noch löschen", () => {
    const n = { stand: 1, vertretung: "betriebsrat", vereinbarungen: BR.vereinbarungen, am: "x", von: "l1", verlauf: [] };
    const alt = { version: 9, stand: 1, mandanten: [betrieb({ einstellungen: { mitbestimmungsnachweis: n } })] };
    for (const aendere of [(m) => { delete m.einstellungen.mitbestimmungsnachweis; }, (m) => { m.einstellungen.mitbestimmungsnachweis.vertretung = "keine"; }]) {
      const neu = JSON.parse(JSON.stringify(alt));
      aendere(neu.mandanten[0]);
      const e = zusammenfuehren(alt, neu, { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" });
      expect(e.verweigert, JSON.stringify(e.verweigert)).toBeFalsy();
      expect(e.mandanten[0].einstellungen.mitbestimmungsnachweis).toEqual(n);
    }
    const ohne = { version: 9, stand: 1, mandanten: [betrieb()] };
    const neu = JSON.parse(JSON.stringify(ohne));
    neu.mandanten[0].einstellungen.mitbestimmungsnachweis = n;
    expect(zusammenfuehren(ohne, neu, { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }).mandanten[0].einstellungen.mitbestimmungsnachweis).toBeUndefined();
  });
});

describe("Review W10 I-i/I-j: kein stilles Kürzen", () => {
  it("Pflicht-Mutation: 55 Nachweise — der Verlauf behält alle Einträge", async () => {
    const r = await raum(betrieb());
    for (let i = 0; i < 55; i++) await nachweis(r, i % 2 ? KEINE : BR);
    const n = (await lesen(r)).einstellungen.mitbestimmungsnachweis;
    expect(n.stand).toBe(55);
    expect(n.verlauf.map((x) => x.stand)).toEqual(Array.from({ length: 55 }, (_, i) => i + 1));
    expect(readFileSync(path.join(WURZEL, "server/lib/entwurfsmodell-aktivierung.mjs"), "utf8")).not.toMatch(/\.slice\(-/);
  }, 60000);
});

describe("Wiederherstellung einer Sicherung", () => {
  it("Nachweis und Aktivierung gelten, wie sie heute sind — eine alte Sicherung setzt, ändert oder löscht sie nicht", () => {
    const n = { stand: 2, vertretung: "betriebsrat", vereinbarungen: BR.vereinbarungen, am: "x", von: "l1", verlauf: [] };
    const em = { aktiv: true, am: "2099-05-01T08:00:00Z", von: "l1", nachweisStand: 2, rechtsgrundlage: AN().rechtsgrundlage, verlauf: [] };
    const sitz = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };
    const zurueck = (heute, damals) => betriebWiederherstellen({ version: 9, stand: 1, session: null, mandanten: [betrieb({ einstellungen: heute })] },
      { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: betrieb({ einstellungen: damals }) }, sitz,
      { marke: "2099-05-10-08-00-00", heute: JETZT, datenschutz: "aus" });
    let w = zurueck({ mitbestimmungsnachweis: n, entwurfsmodell: em }, {});
    expect(w.verweigert, w.verweigert).toBeFalsy();
    expect(w.bestand.mandanten[0].einstellungen).toMatchObject({ mitbestimmungsnachweis: n, entwurfsmodell: em });
    w = zurueck({}, { mitbestimmungsnachweis: n, entwurfsmodell: em });
    expect(w.verweigert, w.verweigert).toBeFalsy();
    expect(w.bestand.mandanten[0].einstellungen?.mitbestimmungsnachweis).toBeUndefined();
    expect(w.bestand.mandanten[0].einstellungen?.entwurfsmodell).toBeUndefined();
  });
});

describe("Aktivierung je Betrieb", () => {
  it("Pflicht-Mutation: ohne Nachweis keine Aktivierung; mit Nachweis (Stand gebunden) und Rechtsgrundlage aktiv, Verlauf", async () => {
    const r = await raum(betrieb());
    expect((await aktivieren(r, AN())).daten.code).toBe("nachweis-fehlt");
    expect(betriebMarkiert(await lesen(r))).toBe(false);
    await nachweis(r);
    expect((await aktivieren(r, AN(2))).daten.code).toBe("nachweis-geaendert");
    expect((await aktivieren(r, { ...AN(), rechtsgrundlage: "" })).daten.code).toBe("anfrage-ungueltig");
    const e = await aktivieren(r, AN());
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = await lesen(r);
    expect(betriebMarkiert(m)).toBe(true);
    expect(m.einstellungen.entwurfsmodell).toMatchObject({ aktiv: true, am: JETZT.toISOString(), von: "l1", nachweisStand: 1, rechtsgrundlage: AN().rechtsgrundlage });
    expect(m.einstellungen.entwurfsmodell.verlauf.map((x) => x.aktion)).toEqual(["aktiviert"]);
    /* Review W10 L-28: die Rechtsgrundlage steht in jedem Aktivierungseintrag. */
    expect(m.einstellungen.entwurfsmodell.verlauf[0]).toEqual({ aktion: "aktiviert", am: JETZT.toISOString(), von: "l1", nachweisStand: 1,
      rechtsgrundlage: AN().rechtsgrundlage });
    expect((await aktivieren(r, AN())).daten.code).toBe("schon-aktiv");
  });
  it("Rückweg: binnen 14 Tagen und ohne Version > 1; die Historie bleibt", async () => {
    const r = await raum(betrieb());
    await nachweis(r);
    await aktivieren(r, AN());
    const spaeter = new Date(JETZT.getTime() + (RUECKWEG_TAGE + 1) * 86400000);
    expect((await aktivieren(r, { aktion: "zuruecknehmen" }, undefined, spaeter)).daten.code).toBe("rueckweg-zu");
    const e = await aktivieren(r, { aktion: "zuruecknehmen" });
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = await lesen(r);
    expect(betriebMarkiert(m)).toBe(false);
    expect(m.einstellungen.entwurfsmodell.verlauf.map((x) => x.aktion)).toEqual(["aktiviert", "zurueckgenommen"]);
    /* Mit Version 2 in einem Monat: kein Rückweg mehr. */
    const r2 = await raum(betrieb({ veroeffentlichung: { "2099-05": { version: 2, verlauf: [] } } }));
    await nachweis(r2);
    await aktivieren(r2, AN());
    expect((await aktivieren(r2, { aktion: "zuruecknehmen" })).daten.code).toBe("rueckweg-zu");
  });
  it("nur Leitung mit Person; dunkel ohne Schalter (Notaus)", async () => {
    const r = await raum(betrieb());
    await nachweis(r);
    for (const s of [S(r, "planer", "p1"), S(r, "mitarbeiter", "a1"), S(r, "leitung", "l1", { demo: true })])
      expect((await aktivieren(r, AN(), s)).daten.code).toBe("keine-berechtigung");
    expect((await aktivieren(r, AN(), S(r, "leitung", "l1", { zweifaktor: false }))).daten.code).toBe("zweiter-faktor-noetig");
    expect((await aktivieren(r, { aktion: "zuruecknehmen" }, S(r, "leitung", "l1", { zweifaktor: false }))).daten.code).toBe("zweiter-faktor-noetig");
    for (const an of [false, null, "true", 1]) expect((await aktivierungAktion({ store: laden(), sitzung: S(r), rumpf: AN(), jetzt: JETZT }, an)).daten.code).toBe("entwurfsmodell-aus");
    expect(betriebMarkiert(await lesen(r))).toBe(false);
  });
  it("daten.mjs: beide Wege nur mit der Konstante, frische Sitzung vor der Bremse", () => {
    const s = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    for (const [pfad, ende] of [["mitbestimmungsnachweis", "return antwort(eN.daten, eN.status);"], ["entwurfsmodell-aktivierung", "return antwort(eA2.daten, eA2.status);"]]) {
      const i = s.indexOf(`if (ENTWURFSMODELL_AN === true && pfad === "${pfad}" && req.method === "POST") {`);
      expect(i, pfad).toBeGreaterThan(0);
      const block = s.slice(i, s.indexOf(ende, i));
      expect(block.indexOf("if (!frisch(s)) return neuAnmelden();")).toBeGreaterThan(0);
      expect(block.indexOf("if (!frisch(s)) return neuAnmelden();")).toBeLessThan(block.indexOf("bremse("));
    }
  });
});
