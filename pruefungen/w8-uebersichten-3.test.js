/* ==========================================================================
   W8 DESIGNUMSETZUNG, DRITTER AUFTRAG — design/referenz/ansichten 02, 07, 39, 44

     02 Handbuch      Kapitel als Kachelraster (Nummer, Titel, Dauer, erledigt x/y) statt Kapitelliste
     07 Zeitachse     Woche waagerecht: eine Zeile je Tag, Stundenachse 0–24 oben, Dienste als Bänder
                      („n Pers.“ / „offen“), Fortsetzung des Nachtdienstes vom Vortag, rote Linie „jetzt“
     39 Einstellungen drei Spalten: Darstellung | Benachrichtigungen | CENTRIC Intelligence (KiSteuerung)
     44 Telefon Plan  Ansicht „Woche“: Blättern nach Kalenderwoche (KW nn), sieben Tage; „Liste“ bleibt Vorgabe

   Geprüft: alle Werte aus bestehender Fachlogik (handbuchKapitel, tagesband/besetzung, personTag); Handlungen wie bisher
   (setOffen/handbuchHaken, oeffneTag, setGewaehlt); Rechte unverändert (Ansichten prüfen wie zuvor).
   Uhr: fest auf 2026-11-04 (vi.useFakeTimers). Kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { migriere } from "../src/migration.js";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { personenAngleichen } from "../server/lib/gestalt.mjs";

const HEUTE = "2026-11-04";
let F, D, U3, HB;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  D = await import("../src/komponenten/uebersichten-daten.js");
  U3 = await import("../src/komponenten/uebersichten-3.jsx");
  HB = await import("../src/handbuch-inhalt.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const nordwacht = () => F.demobestand().mandanten.find((m) => m.id === "m-nordwacht");

describe("02 Handbuch", () => {
  it("Stand je Kapitel: Nummer, erledigte Abschnitte, fertig erst wenn alle gelesen", () => {
    const kap = [{ id: "a", titel: "A", dauer: "5 Min.", abschnitte: [{ titel: "x" }, { titel: "y" }] },
      { id: "b", titel: "B", dauer: "täglich", abschnitte: [{ titel: "z" }] }];
    const s = D.handbuchStand(kap, ["a:x", "b:z"]);
    expect(s.map((k) => [k.nr, k.erledigt, k.gesamt, k.fertig])).toEqual([[1, 1, 2, false], [2, 1, 1, true]]);
  });

  it("Kachelraster aus handbuchKapitel: je Kapitel eine Kachel mit Dauer; die offene ist markiert; Klick wählt", async () => {
    const m = lindenhof();
    const { handbuchKapitel } = await import("../src/lib/handbuch.js");
    const kapitel = handbuchKapitel(HB.HANDBUCH, m);
    const html = renderToStaticMarkup(h(U3.HandbuchKacheln, { kapitel, offenId: kapitel[1].id, gelesen: [], waehle() {} }));
    expect(html.match(/<button/g)).toHaveLength(kapitel.length);
    expect(html).toContain(`1. ${kapitel[0].titel}`);
    expect(html).toContain(kapitel[0].dauer);
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    const q = lies("src/ansichten/handbuch.jsx");
    expect(q).toContain("<HandbuchKacheln kapitel={kapitel} offenId={k && k.id} gelesen={gelesen} waehle={setOffen} />");
    expect(q).toContain('<Card className="kapitelliste">');   // die bisherige Liste bleibt wählbar
    expect(renderToStaticMarkup(h(U3.HandbuchForm, { wert: "kacheln", setze() {} }))).toContain('aria-selected="true"');
    expect(q).toContain("akt.handbuchHaken(schluessel)");
  });
});

describe("03 Hilfe", () => {
  it("drei Kopfkarten führen zu Handbuch, Ablauf, Rechtliches (gehZu wie bisher); „Uns fragen“ bleibt", () => {
    const ziele = [];
    const html = renderToStaticMarkup(h(U3.HilfeWege, { gehZu: (z) => ziele.push(z) }));
    expect(html.match(/<button/g)).toHaveLength(3);
    for (const w of ["Handbuch", "Ablauf", "Rechtliches"]) expect(html).toContain(`>${w}<`);
    const q = lies("src/ansichten/hilfe.jsx");
    expect(q).toContain("<HilfeWege gehZu={gehZu} />");
    expect(q).toContain("<CardHead right={<Lab>{HILFE_ZEITEN}</Lab>}>Uns fragen</CardHead>");
  });

  it("Rückrechnung: die W8-Liste für hilfe.jsx und handbuch.jsx greift genau einmal je Stelle", async () => {
    const { ohneW8Nachtrag, NACHTRAG_W8_HILFE } = await import("./w8-nachtrag.mjs");
    expect(NACHTRAG_W8_HILFE.length).toBeGreaterThan(0);
    for (const d of ["src/ansichten/hilfe.jsx", "src/ansichten/handbuch.jsx"]) {
      const zurueck = ohneW8Nachtrag(d, lies(d));
      expect(zurueck).not.toContain("uebersichten-3.jsx");
    }
  });
});

describe("07 Zeitachse (Woche waagerecht)", () => {
  it("Bänder je Tag aus tagesband; Nacht über Mitternacht endet bei 24 Uhr und läuft am Folgetag ab 0 Uhr weiter", () => {
    const m = nordwacht();
    const d0 = "2026-11-02", liste = Array.from({ length: 7 }, (_, i) => `2026-11-0${2 + i}`);
    const spuren = liste.map((d) => ({ d, b: F.tagesband(m, d) }));
    const zeilen = D.wochenBand(spuren, F.tagesband(m, "2026-11-01"));
    expect(zeilen).toHaveLength(7);
    const nacht = F.tagesband(m, d0).find((s) => s.ueberNacht);
    expect(nacht).toBeTruthy();
    const z0 = zeilen[0];
    const eigen = z0.teile.find((t) => t.da.id === nacht.da.id && !t.fortsetzung);
    expect([eigen.von, eigen.bis]).toEqual([nacht.von, 1440]);
    const weiter = z0.teile.find((t) => t.da.id === nacht.da.id && t.fortsetzung);
    expect(weiter.von).toBe(0);
    expect(weiter.bis).toBe(nacht.bis - 1440);
    for (const z of zeilen) for (const t of z.teile) { expect(t.von).toBeGreaterThanOrEqual(0); expect(t.bis).toBeLessThanOrEqual(1440); }
    /* Überlappende Bänder liegen in verschiedenen Lagen. */
    for (const z of zeilen) for (const a of z.teile) for (const b of z.teile)
      if (a !== b && a.lage === b.lage) expect(a.von >= b.bis || b.von >= a.bis).toBe(true);
  });

  it("Beschriftung: „n Pers.“ bei voller Besetzung, „offen“ bei Lücke ohne Besetzung, sonst „n/soll offen“", () => {
    expect(D.bandText({ anzahl: 3, soll: 3 })).toBe("3 Pers.");
    expect(D.bandText({ anzahl: 0, soll: 2 })).toBe("offen");
    expect(D.bandText({ anzahl: 1, soll: 2 })).toBe("1/2 offen");
    expect(D.bandText({ anzahl: 0, soll: 0 })).toBe("kein Bedarf");
    expect(D.bandText({ anzahl: 2, soll: 0, bedarfOffen: true })).toBe(F.besetztText({ anzahl: 2, soll: 0, bedarfOffen: true }));
  });

  it("Darstellung: Achse 00–24, je Tag eine Zeile, Band öffnet den Tag; Linie „jetzt“ nur am heutigen Tag", () => {
    const m = nordwacht();
    const liste = Array.from({ length: 7 }, (_, i) => `2026-11-0${2 + i}`);
    const zeilen = D.wochenBand(liste.map((d) => ({ d, b: F.tagesband(m, d) })), F.tagesband(m, "2026-11-01"));
    const offen = [];
    const html = renderToStaticMarkup(h(U3.ZeitachseWoche, { zeilen, heuteD: HEUTE, jetztMin: 9 * 60 + 12, oeffneTag: (d) => offen.push(d) }));
    for (const s of ["00", "06", "12", "18", "24"]) expect(html).toContain(`>${s}<`);
    expect(html.match(/class="uv-za-tag/g)).toHaveLength(7);
    expect(html.match(/class="uv-za-jetzt"/g)).toHaveLength(1);
    expect(text(h(U3.ZeitachseWoche, { zeilen, heuteD: HEUTE, jetztMin: 552, oeffneTag() {} }))).toContain("Rote Linie: jetzt, 09:12 Uhr");
    const q = lies("src/ansichten/zeitachse.jsx");
    expect(q).toContain("<ZeitachseWoche");
    expect(q).toContain('modus === "woche"');
  });
});

describe("39 Einstellungen", () => {
  it("drei Spalten: Darstellung | Benachrichtigungen | CENTRIC Intelligence; alle bisherigen Abschnitte bleiben", () => {
    const q = lies("src/ansichten/einstellungen.jsx");
    expect(q).toContain('<div className="uv-spalten3">');
    const a = q.indexOf("<CardHead>Darstellung</CardHead>"), b = q.indexOf("<CardHead>Benachrichtigungen</CardHead>"),
      c = q.indexOf("<KiSteuerung sitz={sitz} akt={akt} />");
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
    for (const s of ["<CardHead>Zugang</CardHead>", "Geführte Tour", "<CardHead>Für den Betrieb</CardHead>",
      "{sitz.mandant && <InterneVorgaben sitz={sitz} akt={akt} />}", "<PlanerSteuerung sitz={sitz} akt={akt} />", "<SicherungenVerwalten"])
      expect(q).toContain(s);
  });

  it("Stil: drei Spalten, unter 1180 px zwei, unter 760 px eine; Zeilen als getönte Kacheln (nur Tokens)", async () => {
    const { uebersichtStil } = await import("../src/komponenten/uebersichten-stil.js");
    const css = uebersichtStil();
    expect(css).toMatch(/\.uv-spalten3\{[^}]*repeat\(3, minmax\(0, 1fr\)\)/);
    expect(css).toMatch(/\.uv-einst-zeile\{/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/border-radius:\s*\d/);
  });
});

describe("44 Telefon Mein Plan (Woche)", () => {
  it("planWoche: sieben Tage ab Montag mit KW, Dienst/Abwesenheit/frei aus personTag", () => {
    const m = lindenhof();
    const ich = F.aktive(m, HEUTE).find((p) => p.rolle === "mitarbeiter") || F.aktive(m, HEUTE)[0];
    const w = D.planWoche(m, ich, "2026-11-02");
    expect(w.kw).toBe(D.isoKw("2026-11-02"));
    expect(w.tage.map((t) => t.datum)).toEqual(Array.from({ length: 7 }, (_, i) => `2026-11-0${2 + i}`));
    for (const t of w.tage) {
      const pt = F.personTag(m, ich, t.datum);
      expect(t.dienstId || null).toBe(pt.dienstId || null);
      expect(!!t.abwesenheit).toBe(!!pt.abwesenheit);
    }
  });

  /* W3 (W4-Abnahme 44, Zusatz des Koordinators): „Woche“ ist jetzt die Vorgabe in MPlan wie in der Referenz; „Liste“ bleibt wählbar. */
  it("Darstellung: KW-Titel, Blättern zurück/weiter, sieben Tageskarten; „Woche“ ist Vorgabe in MPlan", () => {
    const m = lindenhof();
    const ich = F.aktive(m, HEUTE).find((p) => p.rolle === "mitarbeiter") || F.aktive(m, HEUTE)[0];
    const w = D.planWoche(m, ich, "2026-11-02");
    const html = renderToStaticMarkup(h(U3.PlanWoche, { m, woche: w, heuteD: HEUTE, blaettern() {}, waehle() {}, fest: () => false }));
    expect(html).toContain(`KW ${w.kw}`);
    expect(html).toContain('aria-label="Vorige Woche"');
    expect(html).toContain('aria-label="Nächste Woche"');
    expect(html.match(/class="uv-k uv-pw-tag/g)).toHaveLength(7);
    const q = lies("src/ansichten/mobil.jsx");
    expect(q).toContain('const [ansicht, setAnsicht] = useState("woche");');
    expect(q).toContain('{ id: "liste", label: "Liste" }');
    expect(q).toContain('{ id: "woche", label: "Woche" }');
    expect(q).toContain("<PlanWoche");
  });
});

/* ------------------- 04 Übergabe (vierter Auftrag, D14) ------------------- */
function sitzLindenhof(rolle) {
  const m0 = lindenhof();
  const mig = migriere({ version: 5, stand: 1, mandanten: [m0] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const roh = personenAngleichen(mig.bestand);
  const p0 = roh.mandanten[0].personen.find((p) => p.rolle === rolle);
  const ms = bestandFuerRolle(roh, { rolle, person: p0.id, betrieb: 0 }).mandanten[0];
  const person = ms.personen.find((p) => p.id === p0.id);
  return { rolle: "kunde", db: { mandanten: [ms], session: { mandantId: ms.id, personId: person.id, rolle } }, mandant: ms, person };
}

describe("04 Übergabe", () => {
  it("folgeDienst: die nächste Schicht nach Beginn (ohne Posten und Ruf), nach der letzten wieder die erste", () => {
    const m = lindenhof();
    const reihe = m.dienstarten.filter((d) => !d.posten && d.form !== "ruf").slice().sort((a, b) => a.start.localeCompare(b.start));
    expect(reihe.length).toBeGreaterThan(1);
    expect(D.folgeDienst(m, reihe[0].id).id).toBe(reihe[1].id);
    expect(D.folgeDienst(m, reihe[reihe.length - 1].id).id).toBe(reihe[0].id);
    expect(D.folgeDienst(m, "gibt-es-nicht")).toBe(null);
  });

  it("Besetzung: je Person eine Zeile mit Kürzel, Name, Funktion; Kopf „n Personen · vollständig“ bzw. „x fehlen“", () => {
    const personen = [{ id: "a", vorname: "Miriam", nachname: "Berger", funktion: "PFK" },
      { id: "b", vorname: "Jonas", nachname: "Thiel", funktion: "PHK" }];
    const voll = renderToStaticMarkup(h(U3.UebergabeBesetzung, { b: { personen, anzahl: 2, soll: 2 } }));
    expect(voll.match(/class="uv-ueb-person"/g)).toHaveLength(2);
    expect(voll).toContain(">MB<");
    expect(voll).toContain("Miriam Berger");
    expect(text(h(U3.UebergabeBesetzung, { b: { personen, anzahl: 2, soll: 2 } }))).toContain("2 Personen · vollständig");
    expect(text(h(U3.UebergabeBesetzung, { b: { personen, anzahl: 2, soll: 3 } }))).toContain("2 Personen · 1 fehlt");
    expect(text(h(U3.UebergabeBesetzung, { b: null }))).toContain("Niemand eingeteilt");
  });

  it("Ansicht: Kopf mit Symbol und „Übergabe an …“, Felder im Raster, Hinweis am Fuß; Handlungen wie bisher", async () => {
    const { Schichtuebergabe } = await import("../src/ansichten/schichtuebergabe.jsx");
    const sitz = sitzLindenhof("leitung");
    const html = renderToStaticMarkup(h(Schichtuebergabe, { sitz, akt: new Proxy({}, { get: () => () => {} }) }));
    expect(html).toContain("uv-ueb-felder");
    expect(html).toMatch(/Übergabe an (den|die|das) /);
    expect(html).toContain("Nach dem Abschließen nicht mehr änderbar. Ergänzungen werden angehängt.");
    expect(html).toContain("Übergabe abschließen");
    expect(html.match(/<textarea/g)).toHaveLength(4);
    const q = lies("src/ansichten/schichtuebergabe.jsx");
    expect(q).toContain("akt.uebergabeSpeichern(datum, dienstId, f, einheitId)");
    expect(q).toContain("akt.uebergabeErgaenzen(datum, dienstId, f.nachtrag, einheitId)");
    expect(q).toContain("<UebergabeBesetzung b={b} />");
  });
});
