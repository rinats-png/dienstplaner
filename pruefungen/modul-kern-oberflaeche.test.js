/* ==========================================================================
   WP-19.0 — GEMEINSAMER KERN DER ZWÖLF BRANCHENMODULE (Oberfläche, Pakete)

     G1/G2  Einschalt-Oberfläche in der Betriebsverwaltung: nur mit org.edit
            bedienbar; die Planung sieht den Stand, schaltet nicht.
     G6     Bestätigungsdialog mit dem Hinweis, dass er keine Mitbestimmung
            ersetzt.
     G9     Pakete werben nicht mit Modulen, die noch nicht nutzbar sind;
            sie stehen dort „in Vorbereitung“ (aus dem Registry-Status; seit 2026-12-02 sind alle zwölf vorlaeufig, also nichts mehr in Vorbereitung).
     G10    Bestehende Funktionen hängen an keinem der zwölf Module.
     Einhängepunkte: src/module/index.js ist die eine Liste; App.jsx liest
            sie an genau einer Stelle (Komponente BranchenModule).

   Gerendert wird mit react-dom/server, wie in oberflaeche-render.test.js.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PAKETE, paketeAngebot } from "../src/stufen.js";
import { inVorbereitungModule } from "../server/lib/paketliste.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { appQuelle } from "./app-quelle.js";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";

const HIER = path.dirname(fileURLToPath(import.meta.url));
const lies = (datei) => readFileSync(path.join(HIER, "..", datei), "utf8");
const APP = lies("src/App.jsx");
const ZWOELF = BRANCHENMODULE.map((x) => x.id);
/* Der inerte Fall: Registry-Kopie, in der alle zwölf „geplant“ stehen (echt sind sie seit 2026-12-02 „vorlaeufig“; der Codepfad bleibt fail-closed). */
const ALLE_GEPLANT = BRANCHENMODULE.map((x) => ({ ...x, status: "geplant" }));
const JSX_MODULE = ["posten", "wachbuch", "objektbericht", "bereitschaftsdienst", "funktionsdienst", "rotation", "pflegequal", "bereichsplan", "geteilterdienst", "anlagen", "maschinenqual", "kontimodelle", "tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"];

/* Neue Dateien des Kerns — fehlen sie, ist jeder Fall damit rot, nicht die ganze Datei. */
const IDX = await import("../src/module/index.js").catch(() => ({}));
const KERN = await import("../src/module/kern.jsx").catch(() => ({}));

let A;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt("2026-11-04", "11:00")));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const akt = new Proxy({}, { get: () => () => {} });
function sitzFuer(m, rolle) {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  return { rolle: "kunde", db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } }, mandant: ms,
    person: ms.personen.find((p) => p.id === rolle) };
}
function betrieb(pakete = ["sicherheit", "industrie"]) {
  const m = A.leererMandant("Modulkern", "sicherheit");
  const e = m.einheiten[0].id;
  m.personen = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]
    .map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle }));
  m.pakete = pakete;
  return m;
}

/* ------------------------------------------------------------------------ */
describe("G9 — Pakete werben nur mit Nutzbarem; Module „in Vorbereitung“", () => {
  /* Woran man ein Modul in einer Paketbeschreibung erkennt. */
  const STICHWORTE = { posten: /posten/i, wachbuch: /wachbuch/i, objektbericht: /objektbericht/i, bereichsplan: /bereichs|wachabteilung/i,
    pflegequal: /betreuungskr|pflegequal|qualifikationsniveau/i, bereitschaftsdienst: /bereitschaft|rufbereitschaft/i,
    geteilterdienst: /geteilte/i, funktionsdienst: /funktionsdienst/i, rotation: /rotation/i, anlagen: /anlage/i,
    maschinenqual: /maschinen/i, kontimodelle: /konti/i,
    tourenplan: /touren/i, lagerwellen: /lager|welle/i, revierkontrolle: /revier/i, wechselschicht: /wechselschicht/i };
  it("jedes Paket nennt geplante Module nur im Teil „In Vorbereitung“", () => {
    for (const p of PAKETE.filter((x) => !x.pflicht)) {
      const geplant = BRANCHENMODULE.filter((x) => x.status === "geplant" && p.merkmale.includes(x.merkmal));
      const [verfuegbar, vorbereitung = ""] = p.beschreibung.split("In Vorbereitung:");
      for (const mod of geplant) {
        expect(verfuegbar, `${p.id}: ${mod.id} als verfügbar beworben`).not.toMatch(STICHWORTE[mod.id]);
        expect(vorbereitung, `${p.id}: ${mod.id} fehlt in „In Vorbereitung“`).toContain(mod.name);
      }
      expect(p.inVorbereitung, p.id).toEqual(geplant.map((x) => x.id));
    }
  });
  it("die Kennzeichnung folgt dem Registry-Status, nicht einer zweiten Liste: echt (alle vorlaeufig) nichts in Vorbereitung", () => {
    const S = /** @type {any} */ (PAKETE);
    for (const p of S) expect(p.inVorbereitung || [], p.id).toEqual([]);
    expect(S.find((p) => p.id === "industrie").beschreibung).not.toMatch(/In Vorbereitung/);
  });
  it("Fixture alle zwölf „geplant“: die Pakete führen ihre Module wieder unter „In Vorbereitung“ (Codepfad bleibt fail-closed)", () => {
    const S = /** @type {any} */ (PAKETE);
    const ids = (id) => inVorbereitungModule(S.find((p) => p.id === id), ALLE_GEPLANT).map((x) => x.id);
    expect(ids("industrie")).toEqual(["anlagen", "maschinenqual", "kontimodelle"]);
    expect(ids("kern")).toEqual([]);
    for (const p of S.filter((x) => !x.pflicht)) expect(ids(p.id), p.id).toEqual(BRANCHENMODULE.filter((x) => p.merkmale.includes(x.merkmal)).map((x) => x.id));
    expect(paketeAngebot(ALLE_GEPLANT).find((p) => p.id === "industrie").inVorbereitung).toHaveLength(3);
  });
  it("Preise und Merkmale bleiben (keine Zahlungs- oder Paywall-Änderung)", () => {
    /* Nachtrag 04.12.2026 (Betreiberentscheidung Nr. 13): Sicherheit 5 → 3 Merkmale, ohne geofence/sperreEigen (kein Paketinhalt:
       Standortprüfung für jeden Betrieb, eigene Vorgaben in jeder Stufe). Preise unverändert. */
    expect(PAKETE.filter((p) => !p.pflicht).map((p) => [p.id, p.aufpreis, p.merkmale.length])).toEqual([
      ["sicherheit", 99, 3], ["pflege", 49, 4], ["klinik", 149, 8], ["industrie", 99, 3],
      ["ambulante_pflege", 49, 5], ["logistik", 99, 4], ["werk_objektschutz", 99, 4], ["komplexe_wechselschicht", 99, 4]]);   // PREISARCHITEKTUR 2027 + BE-12 (2026-12-24)
  });
});

/* ------------------------------------------------------------------------ */
describe("G10 — bestehende Funktionen hängen an keinem Modul", () => {
  it("keine Ansicht und keine Prüfung in App.jsx fragt eines der zwölf Merkmale ab", () => {
    /* WP-39: App.jsx und die ganze Oberflaeche samt ausgelagerter Ansichten. */
    for (const quelle of [APP, appQuelle()]) for (const id of ZWOELF) {
      expect(quelle, id).not.toMatch(new RegExp(`PAKET:${id}\\b`));
      expect(quelle, id).not.toMatch(new RegExp(`kann\\([^)]*["']${id}["']\\)`));
    }
  });
  it("App.jsx bindet die Moduloberflächen nur über den Kern ein — kein direkter Import eines Moduls", () => {
    const importe = [...APP.matchAll(/from "\.\/module\/([^"]+)"/g)].map((x) => x[1]);
    /* W3 (2026-12-03, offener Punkt 1): zweiter Einhängeort für Beschäftigte und Schichtverantwortung (arbeitsplatz.js) —
       liest dieselbe eine Liste (index.js MODUL_OBERFLAECHEN) und bindet selbst kein Modul direkt ein. */
    /* W7-Einhängung (Koordinator 2026-12-03): dritter Ort, die Betriebsrat-Sicht (nur lesen) — bindet ebenfalls kein Modul ein. */
    /* 17.12.2026: vierter Ort, Planen > Branchenmodule (planung-ansicht.js) — zeigt den Kern (BranchenModule) und die Stände aus zugriff.js, bindet kein Modul direkt ein. */
    expect(importe).toEqual(["kern.jsx", "arbeitsplatz.js", "planung-ansicht.js", "betriebsrat-sicht.js"]);
    const pa = readFileSync(new URL("../src/module/planung-ansicht.js", import.meta.url), "utf8");
    expect([...pa.matchAll(/from "\.\/([^"]+)"/g)].map((x) => x[1]).sort()).toEqual(["kern.jsx", "zugriff.js"]);
    const br = readFileSync(new URL("../src/module/betriebsrat-sicht.js", import.meta.url), "utf8");
    expect([...br.matchAll(/from "\.\/([^"]+)"/g)].map((x) => x[1])).toEqual(["zugriff.js"]);
    const ap = readFileSync(new URL("../src/module/arbeitsplatz.js", import.meta.url), "utf8");
    expect([...ap.matchAll(/from "\.\/([^"]+)"/g)].map((x) => x[1]).sort()).toEqual(["index.js", "zugriff.js"]);
    expect((APP.match(/<BranchenModule\b/g) || []).length).toBe(2);         // Planung und Leitung, eine Komponente
  });
});

/* ------------------------------------------------------------------------ */
describe("Einhängepunkte: src/module/index.js", () => {
  it("jede Moduloberfläche in src/module steht genau einmal in der Liste, mit bekanntem Modul und Ort", () => {
    expect(Array.isArray(IDX.MODUL_OBERFLAECHEN)).toBe(true);
    expect(IDX.pruefeOberflaechen()).toEqual([]);
    expect(IDX.MODUL_OBERFLAECHEN.map((x) => x.modul).sort()).toEqual([...JSX_MODULE].sort());
    for (const x of IDX.MODUL_OBERFLAECHEN) {
      expect(ZWOELF, x.modul).toContain(x.modul);
      expect(IDX.EINHAENGEORTE, x.modul).toContain(x.ort);
    }
    expect(IDX.pruefeOberflaechen([{ modul: "gibtsnicht", ort: "betrieb", titel: "x", ansicht: () => null }]).join()).toMatch(/gibtsnicht/);
    expect(IDX.pruefeOberflaechen([{ modul: "posten", ort: "irgendwo", titel: "x", ansicht: () => null }]).join()).toMatch(/irgendwo/);
  });
  it("geplante Module (Fixture-Liste) zeigen keine Oberfläche — auch eingeschaltet nicht", () => {
    const m = { pakete: ["sicherheit", "industrie"], einstellungen: { branchenmodule: Object.fromEntries(ZWOELF.map((id) => [id, { an: true }])) } };
    for (const ort of IDX.EINHAENGEORTE) expect(IDX.oberflaechenFuer(m, ort, { darf: () => true, liste: ALLE_GEPLANT }), ort).toEqual([]);
  });
  it("echte Registry (alle vorlaeufig): eingeschaltete Module gebuchter Pakete zeigen ihre Oberfläche; Schalter aus oder Paket nicht gebucht: keine", () => {
    const an = Object.fromEntries(ZWOELF.map((id) => [id, { an: true, mitbestimmung: { bestaetigtAm: "2026-12-02T08:00:00.000Z", bestaetigtVon: "l1", grundlage: "Test" } }]));
    const m = { pakete: ["sicherheit", "industrie"], einstellungen: { branchenmodule: an } };
    const gebucht = new Set(BRANCHENMODULE.filter((x) => x.pakete.some((p) => m.pakete.includes(p))).map((x) => x.id));
    const gezeigt = new Set(IDX.EINHAENGEORTE.flatMap((ort) => IDX.oberflaechenFuer(m, ort, { darf: () => true }).filter((x) => x.modus === "aktiv").map((x) => x.eintrag.modul)));
    expect(gezeigt.size).toBeGreaterThan(0);
    for (const id of gezeigt) expect(gebucht.has(id), `${id} ohne gebuchtes Paket gezeigt`).toBe(true);
    const aus = { pakete: ["sicherheit", "industrie"], einstellungen: { branchenmodule: {} } };
    for (const ort of IDX.EINHAENGEORTE) expect(IDX.oberflaechenFuer(aus, ort, { darf: () => true }).filter((x) => x.modus === "aktiv"), ort).toEqual([]);
    const ohnePaket = { pakete: [], einstellungen: { branchenmodule: an } };
    for (const ort of IDX.EINHAENGEORTE) expect(IDX.oberflaechenFuer(ohnePaket, ort, { darf: () => true }).filter((x) => x.modus === "aktiv"), ort).toEqual([]);
  });
  it("aktiv: „aktiv“; ausgeschaltet mit Daten: „nur lesen“ nur mit export.data; ohne Daten: nichts", () => {
    const liste = BRANCHENMODULE.map((x) => (x.id === "posten" ? { ...x, status: "vorlaeufig" } : x));
    const an = { pakete: ["sicherheit"], einstellungen: { branchenmodule: { posten: { an: true } } }, objekte: [] };
    expect(IDX.oberflaechenFuer(an, "tag", { darf: () => false, liste }).map((x) => [x.eintrag.modul, x.modus])).toEqual([["posten", "aktiv"]]);
    const aus = { pakete: ["sicherheit"], einstellungen: { branchenmodule: { posten: { an: false, eingeschaltetAm: "t0" } } }, objekte: [{ id: "o" }] };
    expect(IDX.oberflaechenFuer(aus, "tag", { darf: (r) => r === "export.data", liste }).map((x) => [x.eintrag.modul, x.modus])).toEqual([["posten", "nurLesen"]]);
    expect(IDX.oberflaechenFuer(aus, "tag", { darf: () => false, liste })).toEqual([]);
    expect(IDX.oberflaechenFuer({ ...aus, objekte: [] }, "tag", { darf: () => true, liste })).toEqual([]);
  });
  it("Export der Moduldaten (nur lesend, für Berechtigte): genau die Datenfelder des Moduls", () => {
    const m = { id: "m1", objekte: [{ id: "o" }], postenPlan: { "a|2026-11-02": "p" }, personen: [{ id: "a", iban: "GEHEIM" }] };
    const x = IDX.moduldatenExport(m, "posten");
    expect(x).toMatchObject({ modul: "posten", betrieb: "m1", daten: { objekte: m.objekte, postenPlan: m.postenPlan } });
    expect(JSON.stringify(x)).not.toContain("GEHEIM");
  });
});

/* ------------------------------------------------------------------------ */
describe("G1/G2/G6 — Einschalt-Oberfläche (BranchenModule)", () => {
  it("Leitung: alle zwölf Module mit ehrlichem Stand; geplante (Fixture-Liste) „in Vorbereitung“ ohne Schalter", () => {
    const sitz = sitzFuer(betrieb(), "leitung");
    const t = text(h(KERN.BranchenModule, { sitz, akt, darf: () => true, liste: ALLE_GEPLANT }));
    for (const mod of BRANCHENMODULE) expect(t, mod.id).toContain(mod.name);
    expect((t.match(/in Vorbereitung/g) || []).length).toBeGreaterThanOrEqual(12);
    expect(renderToStaticMarkup(h(KERN.BranchenModule, { sitz, akt, darf: () => true, liste: ALLE_GEPLANT }))).not.toMatch(/>Einschalten</);
  });
  it("Leitung, echte Registry (alle vorlaeufig): nichts „noch nicht einschaltbar“; gebuchte Module aus mit Schalter, nicht gebuchte „Paket nicht gebucht“ ohne Schalter", () => {
    const sitz = sitzFuer(betrieb(), "leitung");
    const t = text(h(KERN.BranchenModule, { sitz, akt, darf: () => true }));
    for (const mod of BRANCHENMODULE) expect(t, mod.id).toContain(mod.name);
    expect(t).not.toMatch(/noch nicht einschaltbar/);
    expect(t).toMatch(/Paket nicht gebucht/);
    expect(t).toContain("Stand: aus");
    expect(renderToStaticMarkup(h(KERN.BranchenModule, { sitz, akt, darf: () => true }))).toMatch(/>Einschalten</);
    const planung = renderToStaticMarkup(h(KERN.BranchenModule, { sitz: sitzFuer(betrieb(), "planer"), akt, darf: (r) => r !== "org.edit" }));
    expect(planung).not.toMatch(/>Einschalten</);
  });
  it("Leitung mit einschaltbarem, mitbestimmungsrelevantem Modul: Bestätigung mit dem Hinweis „ersetzt keine Mitbestimmung“", () => {
    const liste = BRANCHENMODULE.map((x) => (x.id === "wachbuch" ? { ...x, status: "vorlaeufig" } : x));
    const sitz = sitzFuer(betrieb(), "leitung");
    const t = text(h(KERN.BranchenModule, { sitz, akt, darf: () => true, liste }));
    expect(t).toContain("Einschalten");
    expect(t).toMatch(/ersetzt keine Mitbestimmung/);
  });
  it("Planung: sieht den Stand, schaltet nicht; Hinweis, wer schaltet", () => {
    const liste = BRANCHENMODULE.map((x) => (x.id === "anlagen" ? { ...x, status: "vorlaeufig" } : x));
    const sitz = sitzFuer(betrieb(), "planer");
    const html = renderToStaticMarkup(h(KERN.BranchenModule, { sitz, akt, darf: (r) => r !== "org.edit", liste }));
    expect(html).not.toMatch(/>Einschalten</);
    expect(html.replace(/<[^>]+>/g, " ")).toMatch(/Organisationsleitung/);
  });
  it("Regelwerte: ungeprüfte Werte erscheinen nie als geltendes Recht", () => {
    const m = betrieb(["industrie"]);
    m.einstellungen = { ...m.einstellungen, regelwerte: { "ANLAGEN-BESETZUNG-01": { pruefstatus: "vorlaeufig", stufe: "hinweis", quelle: "Eigene Vorgabe" } } };
    const t = text(h(KERN.BranchenModule, { sitz: sitzFuer(m, "leitung"), akt, darf: () => true }));
    expect(t).toMatch(/ungeprüft/);
    expect(t).toMatch(/kein geltendes Recht|nicht als geltendes Recht/);
  });
  it("die echte Betriebsverwaltung rendert den Kern für Leitung und Planung", () => {
    for (const rolle of ["leitung", "planer"]) {
      const t = text(h(A.Betrieb, { sitz: sitzFuer(betrieb(), rolle), akt }));
      expect(t, rolle).toContain("Branchenmodule");
    }
  });
});
