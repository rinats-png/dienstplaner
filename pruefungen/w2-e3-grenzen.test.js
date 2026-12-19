/* ==========================================================================
   E-3 (Betreiberentscheidung 2026-12-03): betriebliche Arbeitszeitgrenzen mit Pflichtangabe der Grundlage

   Konfigurierbar sind die Höchstspanne geteilter Dienste (geteilterdienst.hoechstSpanneStunden) und die
   Höchstarbeitszeit je Woche einschließlich Bereitschaft (bereitschaftsdienst.hoechstArbeitszeitStunden).

     1  Ohne Grundlage keine Abweichung vom Standardwert: Ein Wert ungleich der Vorgabe braucht eine Grundlage mit Art
        (Tarifvertrag oder Betriebsvereinbarung), Bezeichnung, Fundstelle und Gültigkeit (ab Pflicht, bis wahlweise).
     2  Zwingendes Gesetz wird nie unterschritten: Höchstspanne höchstens 24 h − 11 h Mindestruhe (§ 5 Abs. 1 ArbZG) = 13 h;
        Höchstarbeitszeit einschließlich Bereitschaft höchstens 48 h je Woche (§ 7 Abs. 8 ArbZG; ein Opt-out nach § 7 Abs. 2a
        ist nicht abgebildet). Serverseitig, auch für Altwerte, die auf anderem Weg in den Bestand kamen (wirken nicht).
     3  Wirkung nur im Gültigkeitszeitraum der Grundlage; außerhalb, ohne gültige Grundlage oder über dem Gesetz: keine Prüfung
        gegen den Wert, sondern ein Hinweis „nicht geprüft“ in der Fachprüfung.
     4  Darstellung: „betriebliche Grenze nach <Grundlage>“, nie „gesetzlich“.
     5  Rechte: nur org.edit (Leitung, Kundenrolle); Speicherwege: Voll- und Teilweg (echte Handler), Anlegen, Wiederherstellen
        und Übernahmen über dieselbe Bestandsprüfung.
     6  Oberfläche: vollständige Einstellungsmaske je Grenze in der Modulverwaltung.

   Nur synthetische Daten. Aufruf: npx vitest run pruefungen/w2-e3-grenzen.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BRANCHENMODULE, pruefeModulEinstellung, betrieblicheGrenze, betrieblicheGrenzeStand, grenzeText, bestandGrenzenFehler,
  GRENZE_GRUNDLAGE_ARTEN } from "../server/lib/branchenmodule.mjs";
import { geteilterdienstBefunde } from "../server/lib/modul-geteilterdienst.mjs";
import { bereitschaftHoechstBefunde } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { branchenbestand, schreibeAls } from "./hilfen/branchenbetrieb.mjs";
import { BranchenModule } from "../src/module/kern.jsx";
import { pruefen } from "../src/lib/fachlogik.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const TV = Object.freeze({ art: "tarifvertrag", bezeichnung: "TV-Ä Testfassung", fundstelle: "§ 7 Abs. 1", gueltigVon: "2026-01-01", gueltigBis: "2027-12-31" });
const BV = Object.freeze({ art: "betriebsvereinbarung", bezeichnung: "BV Bereitschaft 2026", fundstelle: "Nr. 4.2", gueltigVon: "2026-01-01" });
const geteilt = (wert, grundlage) => ({ an: true, parameter: { hoechstSpanneStunden: wert }, ...(grundlage ? { grundlagen: { hoechstSpanneStunden: grundlage } } : {}) });
const bereit = (wert, grundlage) => ({ an: true, parameter: { hoechstArbeitszeitStunden: wert }, ...(grundlage ? { grundlagen: { hoechstArbeitszeitStunden: grundlage } } : {}) });

/* Geteilter Dienst 07–11 und 16–20: Spanne 13 h. */
const GET = { id: "G", name: "Geteilt", start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "16:00", ende: "20:00" } };
const MO = "2026-11-02";
const mitGeteilt = (einstellung) => ({ ...branchenbestand({ pakete: ["klinik"], branchenmodule: { geteilterdienst: einstellung } }).mandanten[0], dienstarten: [GET] });
const befundeGeteilt = (m, tag = MO) => geteilterdienstBefunde(m, GET, tag, { auswerten: pruefeRegel, person: {}, dienstAm: () => null });

/* Bereitschaft: zwei Dienste 16:00–08:00 (je 16 h) in einer Woche = 32 h. */
const STUFE = { id: "B", name: "Bereitschaft", art: "bereitschaft", faktor: null, quelle: "", fassung: "" };
const mitBereitschaft = (einstellung, tage = ["2026-11-02", "2026-11-03"]) => ({ id: "b1", pakete: ["klinik"], bereitschaftStufen: [STUFE],
  bereitschaft: Object.fromEntries(tage.map((t) => [`p1|${t}`, { stufe: "B", beginn: "16:00", ende: "08:00" }])),
  einstellungen: { branchenmodule: { bereitschaftsdienst: einstellung } } });

describe("1/2 Form: Grundlage Pflicht, Gesetz nie unterschritten", () => {
  it("Registry: beide Grenzen tragen die Grundlagenpflicht und die gesetzliche Obergrenze", () => {
    const p = (id, k) => BRANCHENMODULE.find((x) => x.id === id).parameter[k];
    expect(p("geteilterdienst", "hoechstSpanneStunden").grundlage).toMatchObject({ gesetzMax: 13 });
    expect(p("bereitschaftsdienst", "hoechstArbeitszeitStunden").grundlage).toMatchObject({ gesetzMax: 48 });
    expect(Object.keys(GRENZE_GRUNDLAGE_ARTEN)).toEqual(["tarifvertrag", "betriebsvereinbarung"]);
  });
  it("Vorgabe (0) braucht keine Grundlage; ein anderer Wert ohne Grundlage wird abgewiesen", () => {
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(0))).toBeNull();
    expect(pruefeModulEinstellung("geteilterdienst", { an: true })).toBeNull();
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(12))).toMatch(/Grundlage/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", bereit(40))).toMatch(/Grundlage/);
  });
  it("mit vollständiger Grundlage gültig (Tarifvertrag mit Ende, Betriebsvereinbarung ohne Ende)", () => {
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(12, TV))).toBeNull();
    expect(pruefeModulEinstellung("bereitschaftsdienst", bereit(40, BV))).toBeNull();
  });
  it("jede Pflichtangabe fehlt einzeln → abgewiesen, mit Nennung", () => {
    for (const [k, wort] of [["art", /Art/], ["bezeichnung", /Bezeichnung/], ["fundstelle", /Fundstelle/], ["gueltigVon", /[Gg]ültig/]]) {
      const { [k]: _weg, ...ohne } = TV; void _weg;
      expect(pruefeModulEinstellung("geteilterdienst", geteilt(12, ohne)), k).toMatch(wort);
      expect(pruefeModulEinstellung("geteilterdienst", geteilt(12, { ...TV, [k]: "  " })), `${k} leer`).toMatch(wort);
    }
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(12, { ...TV, art: "gesetz" }))).toMatch(/Tarifvertrag oder Betriebsvereinbarung/);
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(12, { ...TV, gueltigBis: "2025-12-31" }))).toMatch(/vor/);
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(12, { ...TV, gueltigVon: "2026-02-30" }))).toMatch(/[Gg]ültig/);
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(12, { ...TV, extra: 1 }))).toMatch(/unbekannt/);
    expect(pruefeModulEinstellung("geteilterdienst", { ...geteilt(12, TV), grundlagen: { gibtsNicht: TV } })).toMatch(/unbekannt|keine Grundlage/);
  });
  it("Review W13 (Low): eine mitgeschickte Grundlage wird auch beim Vorgabewert geprüft; unverändert Gespeichertes nicht", () => {
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(0, { art: "x", bezeichnung: "", fundstelle: "" }))).toMatch(/Grundlage/);
    expect(pruefeModulEinstellung("geteilterdienst", { an: true, grundlagen: { hoechstSpanneStunden: { ...TV, extra: "<script>" } } })).toMatch(/unbekannt/);
    expect(pruefeModulEinstellung("geteilterdienst", { an: true, grundlagen: { hoechstSpanneStunden: "Müll" } })).toMatch(/Grundlage fehlt/);
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(0, TV))).toBeNull();
    const altMuell = { an: true, grundlagen: { hoechstSpanneStunden: "Müll" } };
    expect(pruefeModulEinstellung("geteilterdienst", { ...altMuell, an: false }, undefined, altMuell)).toBeNull();
    expect(bestandGrenzenFehler(null, { mandanten: [mitGeteilt({ an: true, grundlagen: { hoechstSpanneStunden: "Müll" } })] }))
      .toMatchObject({ grund: expect.stringMatching(/Grundlage/) });
  });
  it("Wortlaut beim Überschreiten: „Das gesetzliche Schutzniveau darf nicht unterschritten werden“", () => {
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(14, TV))).toMatch(/^Branchenmodul Geteilte Dienste, Höchstspanne geteilter Dienste: Das gesetzliche Schutzniveau darf nicht unterschritten werden — /);
  });
  it("über der gesetzlichen Obergrenze nie, auch mit Grundlage (13 h Spanne, 48 h je Woche)", () => {
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(13, TV))).toBeNull();
    expect(pruefeModulEinstellung("geteilterdienst", geteilt(13.5, TV))).toMatch(/§ 5 Abs\. 1 ArbZG/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", bereit(48, BV))).toBeNull();
    expect(pruefeModulEinstellung("bereitschaftsdienst", bereit(48.5, BV))).toMatch(/§ 7 Abs\. 8 ArbZG/);
    expect(pruefeModulEinstellung("bereitschaftsdienst", bereit(60, BV))).toMatch(/48/);
  });
});

describe("3 Wirkung: nur gültige Grundlage, nur im Zeitraum", () => {
  it("betrieblicheGrenze: im Zeitraum Wert und Grundlage; davor, danach, ohne Grundlage, über dem Gesetz: null", () => {
    const m = mitGeteilt(geteilt(12, TV));
    expect(betrieblicheGrenze(m, "geteilterdienst", "hoechstSpanneStunden", MO)).toMatchObject({ wert: 12, grundlage: TV });
    expect(betrieblicheGrenze(m, "geteilterdienst", "hoechstSpanneStunden", "2025-12-31")).toBeNull();
    expect(betrieblicheGrenze(m, "geteilterdienst", "hoechstSpanneStunden", "2028-01-01")).toBeNull();
    expect(betrieblicheGrenze(mitGeteilt(geteilt(12)), "geteilterdienst", "hoechstSpanneStunden", MO)).toBeNull();
    expect(betrieblicheGrenze(mitGeteilt(geteilt(20, TV)), "geteilterdienst", "hoechstSpanneStunden", MO)).toBeNull();
    expect(betrieblicheGrenzeStand(mitGeteilt(geteilt(12)), "geteilterdienst", "hoechstSpanneStunden", MO).zustand).toBe("ohneGrundlage");
    expect(betrieblicheGrenzeStand(m, "geteilterdienst", "hoechstSpanneStunden", "2028-01-01").zustand).toBe("ausserhalb");
    expect(betrieblicheGrenzeStand(mitGeteilt(geteilt(20, TV)), "geteilterdienst", "hoechstSpanneStunden", MO).zustand).toBe("ueberGesetz");
    expect(betrieblicheGrenzeStand(mitGeteilt(geteilt(0)), "geteilterdienst", "hoechstSpanneStunden", MO).zustand).toBe("keine");
  });
  it("geteilter Dienst: über der Grenze ein Hinweis „betriebliche Grenze nach Tarifvertrag …“, nie „gesetzlich“", () => {
    const b = befundeGeteilt(mitGeteilt(geteilt(12, TV)));
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ regelId: "GETEILT-SPANNE-01", stufe: "hinweis" });
    expect(b[0].text).toContain("betriebliche Grenze nach Tarifvertrag „TV-Ä Testfassung“ (§ 7 Abs. 1)");
    expect(b[0].text).not.toMatch(/gesetzlich/i);
    expect(befundeGeteilt(mitGeteilt(geteilt(13, TV)))).toEqual([]);
  });
  it("geteilter Dienst: Wert ohne gültige Grundlage oder außerhalb der Gültigkeit → Hinweis „nicht geprüft“, keine Prüfung gegen den Wert", () => {
    for (const [m, tag, wort] of [[mitGeteilt(geteilt(12)), MO, /ohne gültige Grundlage/], [mitGeteilt(geteilt(12, TV)), "2028-01-07", /gilt am 07\.01\.2028 nicht/],
      [mitGeteilt(geteilt(20, TV)), MO, /über der gesetzlichen Obergrenze/]]) {
      const b = befundeGeteilt(m, tag);
      expect(b, String(wort)).toHaveLength(1);
      expect(b[0]).toMatchObject({ regelId: "GETEILT-SPANNE-01", offen: true, stufe: "hinweis" });
      expect(b[0].text).toMatch(wort);
      expect(b[0].text).toMatch(/nicht geprüft/);
    }
  });
  it("Bereitschaft: Grenze mit Grundlage prüft je Woche; Text nennt die Grundlage; außerhalb der Gültigkeit Hinweis", () => {
    const b = bereitschaftHoechstBefunde(mitBereitschaft(bereit(24, BV)));
    expect(b).toHaveLength(1);
    expect(b[0].text).toMatch(/32 Stunden/);
    expect(b[0].text).toContain("betriebliche Grenze nach Betriebsvereinbarung „BV Bereitschaft 2026“ (Nr. 4.2)");
    expect(b[0].text).not.toMatch(/gesetzlich/i);
    expect(bereitschaftHoechstBefunde(mitBereitschaft(bereit(40, BV)))).toEqual([]);
    const ohne = bereitschaftHoechstBefunde(mitBereitschaft(bereit(24)));
    expect(ohne).toHaveLength(1);
    expect(ohne[0]).toMatchObject({ offen: true });
    expect(ohne[0].text).toMatch(/ohne gültige Grundlage.*nicht geprüft/);
    const vorher = bereitschaftHoechstBefunde(mitBereitschaft(bereit(24, BV), ["2025-11-03", "2025-11-04"]));
    expect(vorher).toHaveLength(1);
    expect(vorher[0].text).toMatch(/gilt am 03\.11\.2025 nicht/);
  });
  it("grenzeText: Art, Bezeichnung, Fundstelle — nie „gesetzlich“", () => {
    expect(grenzeText(TV)).toBe("betriebliche Grenze nach Tarifvertrag „TV-Ä Testfassung“ (§ 7 Abs. 1)");
    expect(grenzeText(BV)).toBe("betriebliche Grenze nach Betriebsvereinbarung „BV Bereitschaft 2026“ (Nr. 4.2)");
  });
});

describe("5 Rechte und Speicherwege", () => {
  const gesamt = () => branchenbestand({ pakete: ["klinik"], branchenmodule: { geteilterdienst: { an: true } } });
  const setze = (einstellung) => (m) => { m.einstellungen = { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, geteilterdienst: einstellung } }; };
  const gespeichert = (r) => (r.verweigert ? null : r.mandanten[0].einstellungen.branchenmodule.geteilterdienst);
  it("Leitung: mit Grundlage gespeichert; ohne Grundlage oder über dem Gesetz abgewiesen", () => {
    expect(gespeichert(schreibeAls(gesamt(), "LT", setze(geteilt(12, TV))))).toMatchObject({ parameter: { hoechstSpanneStunden: 12 }, grundlagen: { hoechstSpanneStunden: TV } });
    expect(schreibeAls(gesamt(), "LT", setze(geteilt(12))).verweigert).toMatch(/Grundlage/);
    expect(schreibeAls(gesamt(), "LT", setze(geteilt(14, TV))).verweigert).toMatch(/ArbZG/);
  });
  it("Altwert ohne Grundlage (vor E-3 gespeichert): Ausschalten und Unverändertes blockieren nie; Ändern nur mit Grundlage", () => {
    const alt = () => branchenbestand({ pakete: ["klinik"], branchenmodule: { geteilterdienst: geteilt(12) } });
    const aus = schreibeAls(alt(), "LT", setze({ ...geteilt(12), an: false }));
    expect(aus.verweigert).toBeFalsy();
    expect(aus.mandanten[0].einstellungen.branchenmodule.geteilterdienst).toMatchObject({ an: false, parameter: { hoechstSpanneStunden: 12 } });
    expect(schreibeAls(alt(), "LT", setze(geteilt(11))).verweigert).toMatch(/Grundlage/);
    expect(pruefeModulEinstellung("geteilterdienst", { ...geteilt(12), an: false }, undefined, geteilt(12))).toBeNull();
  });
  it("ohne org.edit (Planung, Schichtverantwortung): Grenze und Grundlage bleiben, wie sie waren", () => {
    for (const r of ["PL", "SV"]) {
      const e = schreibeAls(gesamt(), r, setze(geteilt(12, TV)));
      if (!e.verweigert) expect(e.mandanten[0].einstellungen.branchenmodule.geteilterdienst, r).toEqual({ an: true });
    }
  });
  it("bestandGrenzenFehler: neu oder geändert streng, unverändert gespeichert nie blockierend; Anlegen ohne Vorgänger streng", () => {
    const alt = { mandanten: [mitGeteilt(geteilt(12))] };
    expect(bestandGrenzenFehler(alt, { mandanten: [mitGeteilt(geteilt(12))] })).toBeNull();
    expect(bestandGrenzenFehler(alt, { mandanten: [mitGeteilt(geteilt(11))] })).toMatchObject({ grund: expect.stringMatching(/Grundlage/) });
    expect(bestandGrenzenFehler(null, { mandanten: [mitGeteilt(geteilt(12))] })).toMatchObject({ grund: expect.stringMatching(/Grundlage/) });
    expect(bestandGrenzenFehler(null, { mandanten: [mitGeteilt(geteilt(12, TV))] })).toBeNull();
    expect(bestandGrenzenFehler(null, { mandanten: [mitGeteilt(geteilt(30, TV))] })).toMatchObject({ grund: expect.stringMatching(/ArbZG/) });
  });
  it("jeder Schreibweg ruft die Bestandsprüfung: Anlegen, Voll-/Teilweg, Wiederherstellen, beide Übernahmen", () => {
    const d = lies("server/funktionen/daten.mjs");
    expect(d.match(/bestandGrenzenFehler\(/g) || []).toHaveLength(3);
    expect(d).toMatch(/bestandGrenzenFehler\(null, neuerBestand\)/);
    expect(d).toMatch(/bestandGrenzenFehler\(jetzt \? jetzt\.bestand : null, zuSchreiben\)/);
    expect(d).toMatch(/bestandGrenzenFehler\(jetztGelesen\.bestand, w\.bestand\)/);
    for (const f of ["server/lib/import/uebernahme.mjs", "server/lib/import/schichtuebernahme.mjs"])
      expect(lies(f), f).toMatch(/bestandGrenzenFehler\(jetzt\.bestand, zuSchreiben\)/);
  });
});

/* Echte Handler: Voll- und Teilweg. */
describe("5 Speicherwege über die echten Handler", { timeout: 120000 }, () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, S, nr = 0, raumNr = 0;
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w2-e3-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    vi.resetModules();
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
    const { getStore } = await import("../server/lib/ablage.mjs");
    S = { laden: () => getStore({ name: "centric", consistency: "strong" }), daten: (await import("../server/funktionen/daten.mjs")).default,
      B: await import("../server/lib/bestand.mjs"), G: await import("../server/lib/gestalt.mjs"), sitz: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen };
  }, 120000);
  afterAll(async () => { delete process.env.CENTRIC_TEILSPEICHERUNG; vi.resetModules(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });
  const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.78.${Math.floor(nr / 250) % 250}.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const a = await S.daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  };
  const raum = async (rolle = "leitung", person = "l1") => {
    const name = `w2e3-${++raumNr}`;
    await S.B.bestandSchreiben(S.laden(), name, S.G.personenAngleichen(branchenbestand({ pakete: ["klinik"], branchenmodule: { geteilterdienst: { an: true } } })), { durch: "Pruefung" });
    const token = (await S.sitz({ bestand: name, name: "V N", rolle, person, betrieb: 0, mandantId: "m1" }, 3600 * 1000)).token;
    return { name, token };
  };
  const gespeichert = async (name) => (await S.B.bestandLesenStreng(S.laden(), name)).bestand.mandanten[0].einstellungen.branchenmodule.geteilterdienst;
  const voll = async (einstellung) => {
    const { name, token } = await raum();
    const g = await anfrage("/api/bestand", { token });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].einstellungen.branchenmodule = { ...b.mandanten[0].einstellungen.branchenmodule, geteilterdienst: einstellung };
    const r = await anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
    return { r, nachher: await gespeichert(name) };
  };
  const teil = async (einstellung) => {
    const { name, token } = await raum();
    const g = await anfrage("/api/bestand", { token });
    const m = g.bestand.mandanten[0];
    const v = (g.teile && g.teile.versionen) || {};
    const r = await anfrage("/api/bestand/teile", { methode: "POST", token, rumpf: { format: 1, epoche: g.teile ? g.teile.epoche : "x", durch: "Pruefung",
      kern: { einstellungen: { basis: v["kern:einstellungen"] ?? null, wert: { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, geteilterdienst: einstellung } } } } } });
    return { r, nachher: await gespeichert(name) };
  };
  for (const [weg, f] of [["Vollweg", voll], ["Teilweg", teil]]) {
    it(`${weg}: mit Grundlage gespeichert; ohne Grundlage und über dem Gesetz nichts gespeichert`, async () => {
      const gut = await f(geteilt(12, TV));
      expect(gut.r.status, JSON.stringify(gut.r).slice(0, 300)).toBeLessThan(300);
      expect(gut.nachher).toMatchObject({ parameter: { hoechstSpanneStunden: 12 }, grundlagen: { hoechstSpanneStunden: TV } });
      for (const schlecht of [geteilt(12), geteilt(14, TV)]) {
        const x = await f(schlecht);
        expect(x.r.status, JSON.stringify(x.r).slice(0, 300)).toBeGreaterThanOrEqual(400);
        expect(x.nachher).toEqual({ an: true });
      }
    });
  }
});

describe("6 Oberfläche: Einstellungsmaske je Grenze", () => {
  const sitz = (einstellung) => {
    const m = { ...branchenbestand({ pakete: ["klinik"], branchenmodule: { geteilterdienst: einstellung } }).mandanten[0], dienstarten: [GET] };
    return { mandant: m, person: m.personen[0], rolle: "leitung" };
  };
  const akt = new Proxy({}, { get: () => () => undefined });
  const html = (einstellung, darf = () => true) => renderToStaticMarkup(h(BranchenModule, { sitz: sitz(einstellung), akt, darf }));
  it("Leitung: Maske mit Wert, Art, Bezeichnung, Fundstelle, gültig ab/bis; Hinweis auf die gesetzliche Obergrenze", () => {
    const t = html({ an: true });
    expect(t).toContain("Höchstspanne geteilter Dienste");
    for (const f of ["Grenze in Stunden", "Art der Grundlage", "Tarifvertrag", "Betriebsvereinbarung", "Bezeichnung", "Fundstelle", "Gültig ab", "Gültig bis"])
      expect(t, f).toContain(f);
    expect(t).toMatch(/höchstens 13 h/);
    expect(t).toMatch(/Ohne Grundlage gilt keine betriebliche Grenze/);
  });
  it("gespeicherte Grenze: „betriebliche Grenze nach …“ mit Gültigkeit, nie „gesetzliche Grenze“", () => {
    const t = html(geteilt(12, TV)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(t).toMatch(/12 h · betriebliche Grenze nach Tarifvertrag „TV-Ä Testfassung“ \(§ 7 Abs\. 1\), gültig ab 01\.01\.2026 bis 31\.12\.2027/);
    expect(t).not.toMatch(/gesetzliche Grenze/i);
  });
  it("ohne org.edit: nur lesen, keine Maske", () => {
    const t = html(geteilt(12, TV), (r) => r !== "org.edit");
    expect(t).not.toContain("Art der Grundlage");
    expect(t).toMatch(/betriebliche Grenze nach Tarifvertrag/);
  });
});

/* W251: Höchstspanne in „Prüfung“ (pruefen); Höchstarbeitszeit Bereitschaft ist nicht angeschlossen und sagt das. */
describe("W251 Höchstspanne in der Planprüfung", () => {
  const SO = "2026-11-08";
  const betrieb = (einstellung, tage = [MO, "2026-11-04"]) => {
    const m = mitGeteilt(einstellung);
    const p = { ...m.personen[0], status: "aktiv", qualifikationen: [] };
    return { ...m, personen: [p], abwesenheiten: [], abweichungen: Object.fromEntries(tage.map((t) => [`${p.id}|${t}`, "G"])) };
  };
  const spanne = (m) => pruefen(m, MO, SO).filter((b) => String(b.titel).startsWith("Höchstspanne"));

  it("Überschreitung: je Tag ein Hinweis mit Grundlage, keine Sperre", () => {
    const b = spanne(betrieb(geteilt(12, TV)));
    expect(b.map((x) => x.datum).sort()).toEqual([MO, "2026-11-04"]);
    for (const x of b) {
      expect(x).toMatchObject({ art: "geteilt", schwere: "info" });
      expect(x.titel).toContain("überschritten");
      expect(x.text).toContain("betriebliche Grenze nach Tarifvertrag");
    }
  });
  it("eingehalten oder ohne Grenze: nichts", () => {
    expect(spanne(betrieb(geteilt(13, TV)))).toEqual([]);
    expect(spanne(betrieb({ an: true }))).toEqual([]);
  });
  it("nicht wirksamer Wert: genau ein „nicht geprüft“ je Person und Zeitraum", () => {
    const b = spanne(betrieb(geteilt(12)));
    expect(b).toHaveLength(1);
    expect(b[0].titel).toContain("nicht geprüft");
  });
  it("Modul aus oder Paket nicht gebucht: keine Spannenprüfung", () => {
    expect(spanne(betrieb({ ...geteilt(12, TV), an: false }))).toEqual([]);
    expect(spanne({ ...betrieb(geteilt(12, TV)), pakete: [] })).toEqual([]);
  });
  it("Bereitschaft (seit W20 angeschlossen) und Höchstspanne: die Maske sagt nirgends „noch nicht geprüft“", () => {
    const html = (id) => {
      const m = branchenbestand({ pakete: ["klinik"], branchenmodule: { [id]: { an: true } } }).mandanten[0];
      return renderToStaticMarkup(h(BranchenModule, { sitz: { mandant: m, person: m.personen[0], rolle: "leitung" },
        akt: new Proxy({}, { get: () => () => undefined }), darf: () => true }));
    };
    expect(html("bereitschaftsdienst")).not.toContain("Wird erfasst, aber noch nicht geprüft");
    expect(html("geteilterdienst")).not.toContain("Wird erfasst, aber noch nicht geprüft");
  });
});
