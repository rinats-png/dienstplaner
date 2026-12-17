/* ==========================================================================
   FREIGABEMODELL MIT ENTWURF: BEDIENWEG DER LEITUNG (Einstellungen → Karte „Freigabemodell mit Entwurf“)
   Geprüft ohne Browser:
     S1  Spiegellisten und Rümpfe der Oberfläche passen zu den Servern (entwurfsmodell-aktivierung.mjs, entwurfsmodell-migration.mjs):
         ein vom Client gebauter Nachweis besteht die Formprüfung des Servers, ein unvollständiger wird schon vorher abgewiesen.
     S2  Karte: nur Leitung schaltet, Planung sieht nur den Stand, alle anderen Rollen, Betreiber und Demo nichts; Zustände als Wort.
     S3  Bedienweg gegen die echten Server-Aktionen (Nachweis → Einschalten → Trockenlauf → Migration → Rückweg), der Client trägt nur,
         was der Server verlangt (Stand des Nachweises, gesehene Monate).
     S4  Antworten: Absagen werden in Sätze übersetzt (nie ein Freitext des Servers mit Daten), Ausgang unklar (ab 500) lädt neu, ohne Anmeldung
         wird nichts behauptet.
     S5  Kein Weg am Server vorbei: die Wege stehen auf einer Positivliste in speicher.js; die Karte hängt in den Einstellungen.
   zeit-ok: feste Zeitpunkte (JETZT), keine Uhr.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERTRETUNGEN, VEREINBARUNG_ARTEN, RUECKWEG_TAGE as RUECKWEG_SERVER, NACHWEIS_HINWEIS as HINWEIS_SERVER, nachweisFehler, nachweisAktion,
  aktivierungAktion } from "../server/lib/entwurfsmodell-aktivierung.mjs";
import { migrationAktion, migrationRueckwegAktion } from "../server/lib/entwurfsmodell-migration.mjs";
import * as ST from "../src/lib/entwurfsmodell-steuerung.js";

const SPM = { entwurfsmodellWegSenden: vi.fn() };
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()),
  entwurfsmodellWegSenden: (...a) => SPM.entwurfsmodellWegSenden(...a),
  schreibenAusstehend: () => false, schreibenAbschliessen: async () => {}, ausstehend: () => null }));

const WURZEL = path.resolve(import.meta.dirname, "..");
const JETZT = new Date("2099-05-10T10:00:00Z");
const HEUTE = "2099-05-10";
let wurzel, laden, B, raumNr = 0, EK;

const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], zyklus: { tage: ["F", "-"] }, anker: "2099-05-01",
  personen: [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter")], abweichungen: {}, abwesenheiten: [], nachrichten: [], anfragen: [],
  einstellungen: {}, ...extra });
const S = (raum, rolle = "leitung", p = "l1") => ({ rolle, person: p, bestand: raum, betrieb: 0, mandantId: "m1", zweifaktor: true });
async function raum(m) {
  const r = `ek-steuerung-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten: [m] }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
const VEREINBARUNG = { art: "betriebsvereinbarung", bezeichnung: "BV Dienstplanung 2099", abgeschlossenAm: "2099-03-01",
  gegenstand: "Aufstellung, Veröffentlichung und Änderung der Dienstpläne", fundstelle: "Ordner Betriebsvereinbarungen, Nr. 2099-01" };
const formular = (extra = {}) => ({ ...ST.leeresNachweisFormular(), vertretung: "betriebsrat", vereinbarungen: [{ ...VEREINBARUNG }], hinweisGelesen: true, ...extra });
const kontext = () => ({ melde: vi.fn(), serverstandNachladen: vi.fn(async () => {}) });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-ek-steuerung-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  EK = await import("../src/ansichten/entwurfsmodell-steuerung.jsx");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });
beforeEach(() => { SPM.entwurfsmodellWegSenden.mockReset(); });

describe("S1 Spiegel und Rümpfe passen zum Server", () => {
  it("Vertretungen, Vereinbarungsarten, Rückwegfrist und Hinweis sind dieselben wie am Server", () => {
    expect(ST.VERTRETUNG_WAHL.map(([id]) => id)).toEqual([...VERTRETUNGEN]);
    expect(ST.VEREINBARUNG_WAHL.map(([id]) => id)).toEqual([...VEREINBARUNG_ARTEN]);
    expect(ST.RUECKWEG_TAGE).toBe(RUECKWEG_SERVER);
    expect(ST.NACHWEIS_HINWEIS).toBe(HINWEIS_SERVER);
  });
  it("Ein vom Client gebauter Nachweis besteht die Formprüfung des Servers (mit Vertretung und ohne)", () => {
    expect(nachweisFehler(ST.nachweisRumpf(formular()), HEUTE)).toBeNull();
    for (const v of ["personalrat", "mav"]) expect(nachweisFehler(ST.nachweisRumpf(formular({ vertretung: v })), HEUTE), v).toBeNull();
    const keine = formular({ vertretung: "keine", vereinbarungen: [], keineVertretungGrund: "  Im Betrieb ist keine Vertretung gewählt.  " });
    expect(ST.nachweisRumpf(keine)).toEqual({ vertretung: "keine", vereinbarungen: [], keineVertretungGrund: "Im Betrieb ist keine Vertretung gewählt.", hinweisGelesen: true });
    expect(nachweisFehler(ST.nachweisRumpf(keine), HEUTE)).toBeNull();
    /* Ohne Vertretung geht nie eine Vereinbarung mit, auch wenn das Formular noch eine trägt. */
    expect(ST.nachweisRumpf({ ...keine, vereinbarungen: [{ ...VEREINBARUNG }] }).vereinbarungen).toEqual([]);
  });
  it("Lücken fängt die Oberfläche vor dem Senden ab, und jede davon wäre auch dem Server zu wenig", () => {
    const fälle = [formular({ hinweisGelesen: false }), formular({ vereinbarungen: [] }), formular({ vereinbarungen: [{ ...VEREINBARUNG, bezeichnung: "" }] }),
      formular({ vereinbarungen: [{ ...VEREINBARUNG, abgeschlossenAm: "" }] }), formular({ vereinbarungen: [{ ...VEREINBARUNG, gegenstand: "x" }] }),
      formular({ vereinbarungen: [{ ...VEREINBARUNG, fundstelle: "" }] }), formular({ vertretung: "keine", vereinbarungen: [], keineVertretungGrund: "kurz" })];
    for (const f of fälle) {
      expect(ST.nachweisLuecke(f), JSON.stringify(f)).toEqual(expect.any(String));
      expect(nachweisFehler(ST.nachweisRumpf(f), HEUTE), JSON.stringify(f)).toEqual(expect.any(String));
    }
    expect(ST.nachweisLuecke(formular())).toBeNull();
  });
  it("Der Nachweis wird aus dem gespeicherten Stand zum Ergänzen vorbelegt; der Hinweis muss neu bestätigt werden", () => {
    const f = ST.nachweisFormularAus({ stand: 2, vertretung: "personalrat", vereinbarungen: [VEREINBARUNG], am: "x", von: "l1" });
    expect(f).toMatchObject({ vertretung: "personalrat", hinweisGelesen: false });
    expect(f.vereinbarungen[0]).toMatchObject({ bezeichnung: VEREINBARUNG.bezeichnung });
    expect(ST.nachweisFormularAus(null)).toEqual(ST.leeresNachweisFormular());
  });
});

describe("S2 Karte", () => {
  const sitz = (m, rolle, extra = {}) => ({ mandant: m, rolle, person: m.personen.find((p) => p.rolle === rolle) || { ...person("x", rolle) }, ...extra });
  const akt = { entwurfKontext: () => kontext() };
  const zeigen = (m, rolle, extra) => renderToStaticMarkup(h(EK.EntwurfsmodellSteuerung, { sitz: sitz(m, rolle, extra), akt }));
  const markiert = (extra = {}) => betrieb({ einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-05-01T08:00:00.000Z", von: "l1", nachweisStand: 1,
    rechtsgrundlage: "Direktionsrecht § 106 GewO", ...extra }, mitbestimmungsnachweis: { stand: 1, vertretung: "betriebsrat", vereinbarungen: [VEREINBARUNG], am: "2099-04-30T08:00:00.000Z", von: "l1", verlauf: [] } } });

  it("Leitung: Betrieb ohne Marke zeigt „aus“, Nachweis und Einschalten (gesperrt ohne Nachweis)", () => {
    const html = zeigen(betrieb(), "leitung");
    for (const w of [EK.ENTWURFSMODELL_TEXTE.titel, EK.ENTWURFSMODELL_TEXTE.schritt1, EK.ENTWURFSMODELL_TEXTE.keinNachweis, EK.ENTWURFSMODELL_TEXTE.speichern,
      EK.ENTWURFSMODELL_TEXTE.erstNachweis, EK.ENTWURFSMODELL_TEXTE.einschalten, ST.NACHWEIS_HINWEIS]) expect(html, w).toContain(w);
    expect(html).toContain(">aus<");
    expect(html).not.toContain(EK.ENTWURFSMODELL_TEXTE.schritt3);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Für diesen Betrieb einschalten</);
  });
  it("Leitung: mit Nachweis ist das Einschalten frei; Schritt 3 erscheint erst nach dem Einschalten", () => {
    const m = betrieb({ einstellungen: { mitbestimmungsnachweis: { stand: 1, vertretung: "keine", vereinbarungen: [], keineVertretungGrund: "Keine Vertretung gewählt.", am: "2099-04-30T08:00:00.000Z", von: "l1", verlauf: [] } } });
    const html = zeigen(m, "leitung");
    expect(html).toContain("Stand 1");
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>Für diesen Betrieb einschalten</);
    expect(html).not.toContain(EK.ENTWURFSMODELL_TEXTE.schritt3);
  });
  it("Leitung im eingeschalteten Betrieb: „an“, seit-Zeile mit Person, Rechtsgrundlage, Rückweg, Migration prüfen", () => {
    const html = zeigen(markiert(), "leitung");
    for (const w of [">an<", EK.ENTWURFSMODELL_TEXTE.seit, "Vl1 Nl1", "Direktionsrecht § 106 GewO", EK.ENTWURFSMODELL_TEXTE.zuruecknehmen, EK.ENTWURFSMODELL_TEXTE.schritt3,
      EK.ENTWURFSMODELL_TEXTE.pruefen, "14 Tagen"]) expect(html, w).toContain(w);
  });
  it("Nach der Migration: Monate, Rückweg der Migration; kein zweiter Trockenlauf", () => {
    const m = markiert({ migration: { am: "2099-05-02T08:00:00.000Z", von: "l1", art: "ohne-planfreigabe", monate: ["2099-05", "2099-06"] } });
    const html = zeigen(m, "leitung");
    expect(html).toContain("05/2099, 06/2099");
    expect(html).toContain(EK.ENTWURFSMODELL_TEXTE.migrationRueck);
    expect(html).not.toContain(EK.ENTWURFSMODELL_TEXTE.pruefen);
  });
  it("Planung sieht den Stand, aber keinen Knopf zum Schalten", () => {
    const html = zeigen(markiert(), "planer");
    expect(html).toContain(EK.ENTWURFSMODELL_TEXTE.keinePlanung);
    expect(html).toContain(">an<");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<textarea");
  });
  it("Beschäftigte, Schichtverantwortung, Betriebsrat, Betreiber, Demo und fehlende Person: nichts (kein Platzhalter)", () => {
    for (const rolle of ["mitarbeiter", "subplaner", "betriebsrat", "kunde"]) expect(zeigen(markiert(), rolle), rolle).toBe("");
    expect(zeigen(markiert(), "betreiber")).toBe("");
    expect(zeigen(markiert(), "leitung", { demo: true })).toBe("");
    expect(renderToStaticMarkup(h(EK.EntwurfsmodellSteuerung, { sitz: { mandant: markiert(), rolle: "leitung", person: null }, akt }))).toBe("");
    expect(renderToStaticMarkup(h(EK.EntwurfsmodellSteuerung, { sitz: { mandant: null, rolle: "leitung" }, akt }))).toBe("");
  });
  it("Trockenlauf wird nur mit Zahlen und Monaten gezeigt (keine Namen) und nennt den Hinweis jenseits des Fensters", () => {
    const plan = { ok: true, art: "ohne-planfreigabe", monate: [{ ym: "2099-05", personen: 3, tage: 40 }, { ym: "2099-06", personen: 3, tage: 42 }],
      hinweis: { code: "jenseits-fenster", ab: "2100-06", monate: ["2100-06"] }, sperre: null, personenName: "GEHEIMNAME" };
    const html = renderToStaticMarkup(h(EK.Trockenlauf, { plan }));
    for (const w of ["05/2099: 3 " + "Personen" + ", 40 Tage mit Dienst", "06/2099: 3 " + "Personen" + ", 42 Tage mit Dienst", EK.ENTWURFSMODELL_TEXTE.jenseits, "06/2100"]) expect(html, w).toContain(w);
    expect(html).not.toContain("GEHEIMNAME");
  });
  it("Schadtext aus dem Betrieb erscheint nur als Text", () => {
    const m = markiert({ rechtsgrundlage: "<img src=x onerror=alert(1)>" });
    const html = zeigen(m, "leitung");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});

describe("S3 Bedienweg gegen die echten Server-Aktionen", () => {
  /* Der Client-Weg ruft SP.entwurfsmodellWegSenden; hier führt es die echten Aktionen des Servers aus (Schalterparameter true wie in den P18-Prüfungen). */
  const SERVER = { "mitbestimmungsnachweis": nachweisAktion, "entwurfsmodell-aktivierung": aktivierungAktion, "entwurfsmodell-migration": migrationAktion,
    "entwurfsmodell-migration-rueckweg": migrationRueckwegAktion };
  const anbinden = (r, rolle = "leitung", p = "l1") => SPM.entwurfsmodellWegSenden.mockImplementation(async (weg, rumpf) => {
    const e = await SERVER[weg]({ store: laden(), sitzung: S(r, rolle, p), rumpf, jetzt: JETZT }, true);
    return { status: e.status, daten: e.daten };
  });

  it("Nachweis → Einschalten → Trockenlauf → Migration → Rückweg: jede Antwort kommt vom Server, der Client trägt nur Gesehenes", async () => {
    const r = await raum(betrieb());
    anbinden(r);
    const k = kontext();
    const n = await ST.nachweisSpeichern(k, formular());
    expect(n, JSON.stringify(n)).toMatchObject({ ok: true, text: "Nachweis gespeichert (Stand 1)." });
    expect((await lesen(r)).einstellungen.mitbestimmungsnachweis).toMatchObject({ stand: 1, vertretung: "betriebsrat", von: "l1" });
    expect(k.serverstandNachladen).toHaveBeenCalled();

    /* Rechtsgrundlage zu kurz: gar nicht erst gesendet. */
    SPM.entwurfsmodellWegSenden.mockClear();
    expect(await ST.modellEinschalten(k, 1, "kurz")).toMatchObject({ ok: false });
    expect(SPM.entwurfsmodellWegSenden).not.toHaveBeenCalled();
    /* Falscher Stand des Nachweises: der Server verweigert. */
    const falsch = await ST.modellEinschalten(k, 7, "Direktionsrecht § 106 GewO, Arbeitsvertrag § 4");
    expect(falsch).toMatchObject({ ok: false, text: ST.ABSAGE_TEXTE["nachweis-geaendert"] });
    expect((await lesen(r)).einstellungen.entwurfsmodell).toBeUndefined();

    const an = await ST.modellEinschalten(k, 1, "Direktionsrecht § 106 GewO, Arbeitsvertrag § 4");
    expect(an.ok, JSON.stringify(an)).toBe(true);
    expect((await lesen(r)).einstellungen.entwurfsmodell).toMatchObject({ aktiv: true, nachweisStand: 1, von: "l1" });
    expect(ST.entwurfsmodellLage(await lesen(r))).toMatchObject({ aktiv: true, nachweisStandAktiviert: 1 });
    expect((await ST.modellEinschalten(k, 1, "Direktionsrecht § 106 GewO, Arbeitsvertrag § 4")).text).toBe(ST.ABSAGE_TEXTE["schon-aktiv"]);

    const plan = await ST.migrationPruefen(k);
    expect(plan.ok, JSON.stringify(plan)).toBe(true);
    expect(plan.daten.monate.length).toBeGreaterThan(0);
    expect((await lesen(r)).veroeffentlichung).toBeUndefined();   // der Trockenlauf schreibt nichts
    const mig = await ST.migrationAusfuehren(k, plan.daten);
    expect(mig.ok, JSON.stringify(mig)).toBe(true);
    const nach = await lesen(r);
    expect(Object.keys(nach.veroeffentlichung)).toEqual(plan.daten.monate.map((z) => z.ym));
    expect(ST.entwurfsmodellLage(nach).migration).toMatchObject({ art: plan.daten.art });
    expect((await ST.migrationAusfuehren(k, plan.daten)).text).toBe(ST.ABSAGE_TEXTE["schon-migriert"]);

    const zurueck = await ST.migrationZuruecknehmen(k);
    expect(zurueck.ok, JSON.stringify(zurueck)).toBe(true);
    expect((await lesen(r)).veroeffentlichung).toBeUndefined();
    expect(ST.entwurfsmodellLage(await lesen(r))).toMatchObject({ migration: null, migrationZurueck: true });

    const aus = await ST.modellZuruecknehmen(k);
    expect(aus.ok, JSON.stringify(aus)).toBe(true);
    expect(ST.entwurfsmodellLage(await lesen(r)).aktiv).toBe(false);
    expect((await lesen(r)).einstellungen.entwurfsmodell.verlauf.map((v) => v.aktion)).toEqual(["aktiviert", "migriert", "migration-zurueckgenommen", "zurueckgenommen"]);
  });

  it("Die Migration trägt genau die gesehenen Monate; hat sich der Plan seit der Prüfung geändert, verweigert der Server (409) und die Karte lädt neu", async () => {
    const r = await raum(betrieb({ einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-05-01T08:00:00.000Z", von: "l1" } } }));
    anbinden(r);
    const k = kontext();
    const plan = await ST.migrationPruefen(k);
    expect(plan.ok).toBe(true);
    const gesehen = { ...plan.daten, monate: [...plan.daten.monate, { ym: "2099-12", personen: 1, tage: 1 }] };
    const e = await ST.migrationAusfuehren(k, gesehen);
    expect(e).toMatchObject({ ok: false, text: ST.ABSAGE_TEXTE["trockenlauf-geaendert"] });
    expect(k.serverstandNachladen).toHaveBeenCalled();
    expect((await lesen(r)).veroeffentlichung).toBeUndefined();
  });

  it("Planung, Beschäftigte und Sitzungen ohne zweiten Faktor bekommen vom Server die Absage, und die Karte sagt es in Worten", async () => {
    const r = await raum(betrieb());
    const k = kontext();
    anbinden(r, "planer", "p1");
    expect(await ST.nachweisSpeichern(k, formular())).toMatchObject({ ok: false, text: ST.ABSAGE_TEXTE["keine-berechtigung"] });
    anbinden(r, "mitarbeiter", "a1");
    expect(await ST.nachweisSpeichern(k, formular())).toMatchObject({ ok: false, text: ST.ABSAGE_TEXTE["keine-berechtigung"] });
    SPM.entwurfsmodellWegSenden.mockImplementation(async (weg, rumpf) => {
      const e = await SERVER[weg]({ store: laden(), sitzung: { ...S(r), zweifaktor: undefined }, rumpf, jetzt: JETZT }, true);
      return { status: e.status, daten: e.daten };
    });
    expect(await ST.nachweisSpeichern(k, formular())).toMatchObject({ ok: false, text: ST.ABSAGE_TEXTE["zweiter-faktor-noetig"] });
    expect((await lesen(r)).einstellungen.mitbestimmungsnachweis).toBeUndefined();
  });
});

describe("S4 Antworten deuten", () => {
  it("Jeder bekannte Code hat einen Satz; ein unbekannter Code oder Freitext des Servers wird nie gezeigt", () => {
    for (const code of Object.keys(ST.ABSAGE_TEXTE)) expect(ST.absageText({ ok: false, code }), code).toBe(ST.ABSAGE_TEXTE[code]);
    expect(ST.absageText({ ok: false, code: "gibt-es-nicht", fehler: "Name: Maria Muster", text: "Diagnose X" })).not.toMatch(/Maria|Diagnose/);
    expect(ST.absageText({ neuAnmelden: true })).toMatch(/jünger als zwanzig Minuten/);
    expect(ST.absageText(null)).toEqual(expect.any(String));
    expect(ST.absageText({ code: "nachweis-ungueltig", text: "Vereinbarung: Datum (nicht in der Zukunft)." })).toContain("Vereinbarung: Datum");
  });
  it("Status ab 500 oder leere Antwort heißt „Ausgang unklar“: neu laden, nichts als gespeichert melden", async () => {
    const k = kontext();
    for (const antwort of [{ status: 500, daten: { ok: false, code: "schreiben-unklar" } }, { status: 504, daten: {} }, { status: 200, daten: {} }]) {
      SPM.entwurfsmodellWegSenden.mockResolvedValueOnce(antwort);
      const e = await ST.entwurfsmodellRufen(k, "mitbestimmungsnachweis", { x: 1 });
      expect(e.ok).toBe(false);
      expect(e.text).toMatch(/Ausgang unklar/);
    }
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(3);
    SPM.entwurfsmodellWegSenden.mockRejectedValueOnce(new Error("netz"));
    expect((await ST.entwurfsmodellRufen(k, "mitbestimmungsnachweis", {})).text).toMatch(/Ausgang unklar/);
  });
  it("Ohne Anmeldung (401 wirft) wird nichts behauptet; unbekannte Wege gehen nie hinaus", async () => {
    const k = kontext();
    SPM.entwurfsmodellWegSenden.mockRejectedValueOnce(new Error("nicht-angemeldet"));
    expect(await ST.entwurfsmodellRufen(k, "entwurfsmodell-aktivierung", { aktion: "zuruecknehmen" })).toMatchObject({ ok: false, text: expect.stringMatching(/Abgemeldet/) });
    SPM.entwurfsmodellWegSenden.mockClear();
    expect((await ST.entwurfsmodellRufen(k, "plan-sofort", {})).ok).toBe(false);
    expect(SPM.entwurfsmodellWegSenden).not.toHaveBeenCalled();
  });
  it("Ein 200 ohne ok: true gilt nie als Erfolg", async () => {
    const k = kontext();
    SPM.entwurfsmodellWegSenden.mockResolvedValueOnce({ status: 200, daten: { ok: false, code: "konflikt" } });
    expect((await ST.entwurfsmodellRufen(k, "mitbestimmungsnachweis", {})).ok).toBe(false);
  });
});

describe("S5 Verdrahtung", () => {
  const q = (d) => readFileSync(path.join(WURZEL, d), "utf8");
  it("speicher.js sendet nur über die Positivliste der vier Wege", () => {
    const s = q("src/speicher.js");
    expect(s).toContain('const ENTWURFSMODELL_WEGE_CLIENT = ["mitbestimmungsnachweis", "entwurfsmodell-aktivierung", "entwurfsmodell-migration", "entwurfsmodell-migration-rueckweg"];');
    expect(s).toContain('if (!ENTWURFSMODELL_WEGE_CLIENT.includes(weg)) throw new Error("Unbekannter Weg.");');
    expect([...ST.ENTWURFSMODELL_WEGE]).toEqual(["mitbestimmungsnachweis", "entwurfsmodell-aktivierung", "entwurfsmodell-migration", "entwurfsmodell-migration-rueckweg"]);
  });
  it("Die Karte hängt in den Einstellungen, getrennt von der Intelligence-Steuerung, und zeigt dem Betreiber nichts", () => {
    const e = q("src/ansichten/einstellungen.jsx");
    expect(e).toContain('import { EntwurfsmodellSteuerung } from "./entwurfsmodell-steuerung.jsx";');
    expect(e).toContain('{sitz.mandant && sitz.rolle !== "betreiber" && <EntwurfsmodellSteuerung sitz={sitz} akt={akt} />}');
  });
  it("Quelltext der Karte: kein Roh-HTML, kein console, kein eigenes Netz", () => {
    for (const f of ["src/ansichten/entwurfsmodell-steuerung.jsx", "src/lib/entwurfsmodell-steuerung.js"]) {
      const s = q(f);
      expect(s, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML|console\./);
      expect(s, f).not.toMatch(/\bfetch\(|XMLHttpRequest/);
    }
  });
});
