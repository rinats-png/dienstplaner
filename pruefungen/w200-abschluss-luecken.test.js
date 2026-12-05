/* ==========================================================================
   W200: Lücken aus dem Abschlussabgleich (Entscheidung 03.12.2026, docs/acc45/ABSCHLUSS-ABGLEICH.md, Abschnitt
   „Offene Lücken nach Wirkung“). Je Lücke ein Block.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { kleingruppeEingabe, bestandKleingruppeFehler, KLEINGRUPPE_K, KLEINGRUPPE_K_MAX } from "../server/lib/kleingruppe.mjs";
import { MindestgruppeFeld } from "../src/ansichten/regelwerk.jsx";
import { LOESCHREGELN, regelStatus, vorlaeufigeRegeln, gesperrteArten } from "../server/lib/loeschregeln.mjs";
import { LOHNUNTERLAGEN_AUFBEWAHRUNG, UEBERGABEN_AUFBEWAHRUNG, vorschau, raeumen } from "../server/lib/aufbewahrung.mjs";

/* A-5/A-8 „Aufbewahrung der Lohnunterlagen getrennt“ (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md Z. 31 und 43). */
describe("Lücke 1: Lohnunterlagen in der Regeltafel getrennt", () => {
  it("die Plandatenregel nennt keine Lohnzeilen mehr", () => {
    expect(LOESCHREGELN.plandaten.arten.join(" ")).not.toMatch(/Lohn/);
    expect(LOESCHREGELN.plandaten.arten).toContain("eingefrorenes Ist nicht exportierter Monate");
  });
  it("eigene Regel AUFB-LOHN-01 mit dem Regelstatus aus aufbewahrung.mjs — heute vorläufig, löscht also nichts", () => {
    const r = LOESCHREGELN.lohnunterlagen;
    expect(r.regelId).toBe("AUFB-LOHN-01");
    expect(r.quelle).toBe(LOHNUNTERLAGEN_AUFBEWAHRUNG);
    expect(regelStatus(r, "2026-12-05")).toBe("vorlaeufig");
    expect(vorlaeufigeRegeln(LOESCHREGELN, "2026-12-05")).toContain("lohnunterlagen");
  });
  it("die Sperren der Plandaten bleiben unberührt (Lohnunterlagen hält aufbewahrung.mjs selbst zurück)", () => {
    expect([...gesperrteArten(LOESCHREGELN, "2026-12-05")]).not.toContain("plan");
  });
});

/* A-8 „Übergaben eigene Aufbewahrungsregel“ (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md Z. 43). Vorläufig: gerechnet, gezählt,
   berichtet — gelöscht wird nichts („Vorläufige Fristen löschen nichts“, S-8), auch nicht im direkten Aufruf. */
describe("Lücke 2: Übergaben und Dienstbuch mit eigener Regel", () => {
  const HEUTE = "2029-01-15";                                         // Plandatenfrist 24 Monate → Stichtag 2027-01-15
  const betrieb = (extra = {}) => ({ id: "m1", personen: [], abweichungen: {}, aenderungen: [], abwesenheiten: [],
    uebergaben: [{ id: "u1", datum: "2027-01-14", lage: "x", von: "Lea Leitung" }, { id: "u2", datum: "2027-01-15", lage: "y" }, { id: "u3" }],
    dienstbuch: [{ id: "d1", datum: "2026-12-31", text: "alt" }, { id: "d2", datum: "2027-02-01", text: "neu" }], ...extra });
  const GEPRUEFT = { ...UEBERGABEN_AUFBEWAHRUNG, pruefstatus: "geprueft", quelle: "Prüfquelle (synthetisch)", fundstelle: "§ 0",
    fassung: "1", gueltigAb: "2026-01-01", geprueftAm: "2026-12-01T00:00:00.000Z" };

  it("Regel in der Tafel: AUFB-UEBERGABE-01, Regelstatus vorläufig", () => {
    expect(LOESCHREGELN.uebergaben.regelId).toBe("AUFB-UEBERGABE-01");
    expect(LOESCHREGELN.uebergaben.quelle).toBe(UEBERGABEN_AUFBEWAHRUNG);
    expect(regelStatus(LOESCHREGELN.uebergaben, "2026-12-05")).toBe("vorlaeufig");
    expect(vorlaeufigeRegeln(LOESCHREGELN, "2026-12-05")).toContain("uebergaben");
  });
  it("vorläufig: Vorschau meldet die fälligen Einträge als zurückgehalten, gesamt unverändert; Räumen löscht nichts", () => {
    const v = vorschau(betrieb(), HEUTE);
    expect(v.uebergabenZurueckgehalten).toBe(2);                    // u1 und d1; u3 ohne Tag bleibt
    expect(v.uebergaben).toBe(0);
    expect(v.gesamt).toBe(vorschau(betrieb({ uebergaben: [], dienstbuch: [] }), HEUTE).gesamt);
    const r = raeumen(betrieb(), HEUTE);
    expect(r.mandant.uebergaben).toEqual(betrieb().uebergaben);
    expect(r.mandant.dienstbuch).toEqual(betrieb().dienstbuch);
  });
  it("ohne fällige Einträge: keine neue Angabe (Bericht bytegleich)", () => {
    const v = vorschau(betrieb({ uebergaben: [], dienstbuch: [] }), HEUTE);
    expect(v).not.toHaveProperty("uebergabenZurueckgehalten");
    expect(v).not.toHaveProperty("uebergaben");
  });
  it("geprüfte Regel (nur Prüfung): tagesgenau mit der Plandatenfrist; Einträge ohne Tag bleiben; Sperre der Plandaten hält zurück", () => {
    const v = vorschau(betrieb(), HEUTE, { regeln: { uebergaben: GEPRUEFT } });
    expect(v.uebergaben).toBe(2);
    expect(v.gesamt).toBe(vorschau(betrieb({ uebergaben: [], dienstbuch: [] }), HEUTE).gesamt + 2);
    const r = raeumen(betrieb(), HEUTE, { regeln: { uebergaben: GEPRUEFT } });
    expect(r.mandant.uebergaben.map((u) => u.id)).toEqual(["u2", "u3"]);
    expect(r.mandant.dienstbuch.map((u) => u.id)).toEqual(["d2"]);
    const g = raeumen(betrieb(), HEUTE, { regeln: { uebergaben: GEPRUEFT }, gesperrt: new Set(["plan"]) });
    expect(g.mandant.uebergaben).toHaveLength(3);
    expect(g.mandant.dienstbuch).toHaveLength(2);
  });
});

/* A-8 „Jeder Löschlauf mit Nachweis (Zeit, Regel, Anzahl, Ergebnis, Fehler) ohne Personendaten“ (Entscheidung Z. 43):
   Der Nachweis nennt je Regel Kennung und Status; Zurückgehaltenes aus Übergaben/Dienstbuch steht je Betrieb darin. */
describe("Lücke 3: Regel im Nachweis des Löschlaufs", () => {
  let wurzel, laden, B, D;
  const umgebung = {};
  beforeAll(async () => {
    for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER"]) umgebung[k] = process.env[k];
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w200-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w200-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    D = await import("../server/lib/datenschutzlauf.mjs");
  }, 60000);
  afterAll(async () => {
    for (const [k, v] of Object.entries(umgebung)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });
  it("Vermerk: je Regel Name, Kennung, Status — ohne Personendaten; Übergaben zurückgehalten je Betrieb", async () => {
    const m = { id: "m1", name: "Haus", personen: [{ id: "p1", vorname: "Anna", nachname: "Muster" }], abweichungen: {}, aenderungen: [],
      abwesenheiten: [], uebergaben: [{ id: "u1", datum: "2020-01-02", lage: "Anna Muster krank (erfunden)" }], dienstbuch: [] };
    await B.bestandSchreiben(laden(), "w200-r", { version: 9, mandanten: [m] }, { durch: "Pruefung" });
    const v = await D.datenschutzLauf(laden(), { jetzt: new Date("2026-12-05T03:00:00Z"), spur: false, modus: "an" });
    expect(v.regelnStand).toEqual(Object.keys(LOESCHREGELN).map((name) => ({ name, regelId: LOESCHREGELN[name].regelId,
      status: regelStatus(LOESCHREGELN[name], "2026-12-05") })));
    expect(v.regelnStand.find((r) => r.name === "uebergaben")).toEqual({ name: "uebergaben", regelId: "AUFB-UEBERGABE-01", status: "vorlaeufig" });
    expect(v.zurueckgehalten).toEqual(expect.arrayContaining([{ raum: "w200-r", betrieb: "m1", uebergaben: 1 }]));
    expect(JSON.stringify(v)).not.toMatch(/Muster|Anna/);
    expect((await B.bestandLesenStreng(laden(), "w200-r")).bestand.mandanten[0].uebergaben).toHaveLength(1);
  });
  it("eigene Zeile im Serverprotokoll nennt die vorläufigen Regeln; die Zeile davor endet weiter auf „N Fehler“ (W-8)", async () => {
    const q = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
    expect(q).toMatch(/console\.log\(`Datenschutzlauf: Regeln vorläufig: \$\{d\.regelnVorlaeufig\.join\(", "\) \|\| "keine"\}`\)/);
    expect(q).toMatch(/\$\{d\.feeddatenFaellig\} fällig\), \$\{d\.fehler\.length\} Fehler`\);/);
  });
});

/* A-6 „Mindestgruppe 5 als technischer Schutzwert (nicht als gesetzliche Grenze bezeichnen), je Betrieb erhöhbar“
   (Entscheidung Z. 35). Die Schreibprüfung gibt es seit W75; es fehlte das Eingabefeld. */
describe("Lücke 4: Eingabefeld Mindestgruppe (A-6)", () => {
  it("Eingabe: dieselbe Regel wie die Schreibprüfung des Servers; leer heißt Vorgabe 5", () => {
    expect(kleingruppeEingabe("")).toEqual({ wert: undefined, fehler: null });
    expect(kleingruppeEingabe(" 7 ")).toEqual({ wert: 7, fehler: null });
    for (const roh of ["4", "0", "-5", "5,5", "x", "1001"]) {
      const e = kleingruppeEingabe(roh);
      expect(e.fehler, roh).toMatch(/technischer Schutzwert/);
      expect(e.wert, roh).toBeUndefined();
    }
    for (const roh of ["5", "6", "1000"]) {
      const { wert } = kleingruppeEingabe(roh);
      expect(bestandKleingruppeFehler(null, { mandanten: [{ id: "m1", einstellungen: { kleingruppeK: wert } }] }), roh).toBe(null);
    }
  });
  it("Feld: beschriftet, 5 bis 1000, technischer Schutzwert, nie „gesetzlich“; wirksamer Wert sichtbar", () => {
    const html = renderToStaticMarkup(h(MindestgruppeFeld, { wert: undefined, setze: () => {} }));
    expect(html).toContain(`min="${KLEINGRUPPE_K}"`);
    expect(html).toContain(`max="${KLEINGRUPPE_K_MAX}"`);
    expect(html).toMatch(/technischer Schutzwert/i);
    expect(html).toMatch(/nur erhöhen/);
    expect(html).not.toMatch(/gesetzlich/i);
    expect(html).toContain("Wirksam: 5");
    const id = /<label[^>]*for="([^"]+)"/.exec(html)[1];
    expect(html).toContain(`id="${id}"`);
    expect(renderToStaticMarkup(h(MindestgruppeFeld, { wert: 8, setze: () => {} }))).toContain("Wirksam: 8");
    /* gespeicherter Altwert unter 5: wirksam bleibt 5 (fail-closed, kleingruppeK) */
    expect(renderToStaticMarkup(h(MindestgruppeFeld, { wert: 3, setze: () => {} }))).toContain("Wirksam: 5");
  });
  it("Regelwerk zeigt das Feld; Schreiben über setzeEinstellung; keine neuen Inline-Stile (W109)", () => {
    const q = readFileSync(new URL("../src/ansichten/regelwerk.jsx", import.meta.url), "utf8");
    expect(q).toMatch(/<MindestgruppeFeld wert=\{m\.einstellungen\.kleingruppeK\} setze=\{\(v\) => akt\.setzeEinstellung\("kleingruppeK", v\)\} \/>/);
    expect(q.match(/style=\{\{/g)).toHaveLength(6);
  });
});
