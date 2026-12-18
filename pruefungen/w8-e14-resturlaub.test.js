/* ==========================================================================
   E-14 RESTURLAUB-HINWEISE (Betreiberentscheidung 03.12.2026, W8)

   Drei Betriebsmodi in einstellungen.resturlaubHinweise:
   - "bestaetigung" (Vorgabe, auch ohne Angabe): kein stiller Versand beim Öffnen;
     ein Band „N Hinweise fällig – Jetzt verschicken“ für Berechtigte;
   - "automatisch": wie bisher beim Öffnen, mit Schutz vor Mehrfachversand;
   - "aus": nichts wird verschickt, deutlicher Hinweis auf die eigene Pflicht.
   Schalten nur mit org.edit (Wann/Wer vom Server). Der Server verwirft neue
   urlaubVerfaellt-Mitteilungen bei „aus“ und doppelte im selben Jahr; aus Demo-
   und Prüfbetrieben gehen sie nie hinaus (weder Mail noch Push).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { RESTURLAUB_MODI, resturlaubModus as modusServer, resturlaubHinweisNieHinaus } from "../server/lib/resturlaub-hinweise.mjs";
import { resturlaubModus, urlaubshinweisAblauf, RESTURLAUB_AUS_HINWEIS } from "../src/lib/zustellung.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const HEUTE = "2026-12-03";
const person = (id, rolle, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (einstellungen = {}, personen = null) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }],
  dienstarten: [{ id: "F", name: "Früh" }], einstellungen,
  personen: personen || [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter")],
  abweichungen: {}, nachrichten: [] });
const bestand = (m) => ({ version: 9, stand: 1, session: null, mandanten: [m] });
const LT = { rolle: "leitung", person: "l1", betrieb: 0 };
const PL = { rolle: "planer", person: "p1", betrieb: 0 };

function schreibe(g, sitz, aendern) {
  const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, sitz)));
  aendern(gelesen.mandanten[0]);
  const e = zusammenfuehren(g, gelesen, sitz);
  expect(e && !e.verweigert, e && e.verweigert).toBe(true);
  return e.mandanten[0];
}
const hinweis = (pid, id = `n-u-${pid}`) => ({ id, personId: pid, art: "urlaubVerfaellt", titel: "3 Urlaubstage verfallen zum Jahresende",
  text: "Bitte plane deinen Urlaub rechtzeitig ein.", ziel: "meine" });

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`)); });
afterAll(() => { vi.useRealTimers(); });

describe("Modus", () => {
  it("drei Modi, Vorgabe „nach Bestätigung“ (auch bei fehlender oder ungültiger Angabe); Server und Oberfläche gleich", () => {
    expect(RESTURLAUB_MODI).toEqual(["bestaetigung", "automatisch", "aus"]);
    for (const [e, w] of [[{}, "bestaetigung"], [{ resturlaubHinweise: "automatisch" }, "automatisch"],
      [{ resturlaubHinweise: "aus" }, "aus"], [{ resturlaubHinweise: "quatsch" }, "bestaetigung"]]) {
      expect(modusServer(betrieb(e))).toBe(w);
      expect(resturlaubModus(betrieb(e))).toBe(w);
    }
  });
  it("schalten nur mit org.edit (Leitung); Wann und Wer setzt der Server; Ungültiges bleibt beim alten Wert", () => {
    const g = bestand(betrieb());
    const lt = schreibe(g, LT, (m) => { m.einstellungen = { ...m.einstellungen, resturlaubHinweise: "aus", resturlaubHinweiseVon: "x" }; });
    expect(lt.einstellungen).toMatchObject({ resturlaubHinweise: "aus", resturlaubHinweiseVon: "l1" });
    expect(typeof lt.einstellungen.resturlaubHinweiseAm).toBe("string");
    const pl = schreibe(g, PL, (m) => { m.einstellungen = { ...m.einstellungen, resturlaubHinweise: "automatisch" }; });
    expect(modusServer(pl)).toBe("bestaetigung");
    const ungueltig = schreibe(g, LT, (m) => { m.einstellungen = { ...m.einstellungen, resturlaubHinweise: "immer" }; });
    expect(ungueltig.einstellungen.resturlaubHinweise).toBeUndefined();
  });
});

describe("Server: Versandschutz", () => {
  it("„aus“: neue urlaubVerfaellt werden verworfen, die Personenmarke bleibt beim gespeicherten Stand", () => {
    const m = schreibe(bestand(betrieb({ resturlaubHinweise: "aus" })), PL, (mm) => {
      mm.nachrichten.unshift(hinweis("a1"));
      mm.personen = mm.personen.map((p) => (p.id === "a1" ? { ...p, urlaubshinweis: HEUTE } : p));
    });
    expect(m.nachrichten.filter((n) => n.art === "urlaubVerfaellt")).toEqual([]);
    expect(m.personen.find((p) => p.id === "a1").urlaubshinweis).toBeUndefined();
  });
  it("Mehrfachversand: schon in diesem Jahr hingewiesen → die neue Mitteilung wird verworfen; je Person höchstens eine je Speichern", () => {
    const schon = betrieb({ resturlaubHinweise: "automatisch" },
      [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter", { urlaubshinweis: "2026-10-01" }), person("a2", "mitarbeiter")]);
    const m = schreibe(bestand(schon), PL, (mm) => {
      mm.nachrichten.unshift(hinweis("a1"), hinweis("a2", "n-u-a2-1"), hinweis("a2", "n-u-a2-2"));
    });
    const u = m.nachrichten.filter((n) => n.art === "urlaubVerfaellt");
    expect(u.map((n) => n.id)).toEqual(["n-u-a2-1"]);
  });
  it("im Vorjahr hingewiesen: der neue Hinweis bleibt", () => {
    const vorjahr = betrieb({}, [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter", { urlaubshinweis: "2025-10-01" })]);
    const m = schreibe(bestand(vorjahr), PL, (mm) => { mm.nachrichten.unshift(hinweis("a1")); });
    expect(m.nachrichten.filter((n) => n.art === "urlaubVerfaellt")).toHaveLength(1);
  });
  it("Demo- und Prüfbetriebe: Resturlaub-Hinweise gehen nie hinaus, auch nicht mit Testraum-Mailfreigabe", () => {
    expect(resturlaubHinweisNieHinaus("t-abc", betrieb(), { art: "urlaubVerfaellt" })).toBe(true);
    expect(resturlaubHinweisNieHinaus("demo-x", betrieb(), { art: "urlaubVerfaellt" })).toBe(true);
    expect(resturlaubHinweisNieHinaus("r-echt", { ...betrieb(), selbstAngelegt: true }, { art: "urlaubVerfaellt" })).toBe(true);
    expect(resturlaubHinweisNieHinaus("r-echt", betrieb(), { art: "urlaubVerfaellt" })).toBe(false);
    expect(resturlaubHinweisNieHinaus("t-abc", betrieb(), { art: "planGeaendert" })).toBe(false);
    const v = readFileSync(path.join(WURZEL, "server/lib/versand.mjs"), "utf8");
    const i = v.indexOf("resturlaubHinweisNieHinaus(raum, m, n)");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(v.indexOf('if (kanal === "mail") {', v.indexOf("betrifftEntwurf(m, n, p)")));
  });
});

describe("Oberfläche: Ablauf je Modus", () => {
  const faelligBetrieb = (e) => betrieb(e);
  const ablauf = (e, o = {}) => urlaubshinweisAblauf({ darfAnlegen: true, demo: false, faellig: 3, m: faelligBetrieb(e), ...o });
  it("nach Bestätigung (Vorgabe): Band, kein stiller Lauf", () => {
    expect(ablauf({})).toEqual({ modus: "bestaetigung", automatisch: false, band: true, ausHinweis: false });
  });
  it("automatisch: Lauf beim Öffnen, kein Band", () => {
    expect(ablauf({ resturlaubHinweise: "automatisch" })).toEqual({ modus: "automatisch", automatisch: true, band: false, ausHinweis: false });
  });
  it("aus: nichts verschicken, Hinweis auf die eigene Pflicht", () => {
    expect(ablauf({ resturlaubHinweise: "aus" })).toEqual({ modus: "aus", automatisch: false, band: false, ausHinweis: true });
    expect(RESTURLAUB_AUS_HINWEIS).toMatch(/selbst/);
    expect(RESTURLAUB_AUS_HINWEIS).toMatch(/EuGH C-684\/16/);
    expect(RESTURLAUB_AUS_HINWEIS).toMatch(/keinen Urlaub automatisch verfallen/);
    for (const datei of ["src/ansichten/resturlaub-hinweise.jsx", "src/app/oeffnen.js"]) {
      const t = readFileSync(path.join(WURZEL, datei), "utf8");
      expect(t).toContain("CENTRIC lässt keinen Urlaub automatisch verfallen.");
      expect(t).not.toMatch(/Übertragung ins nächste Jahr ist nur/);
    }
  });
  it("Demozugang oder ohne Recht: weder Lauf noch Band; nichts fällig: kein Band", () => {
    expect(ablauf({ resturlaubHinweise: "automatisch" }, { demo: true })).toMatchObject({ automatisch: false, band: false });
    expect(ablauf({}, { darfAnlegen: false })).toMatchObject({ automatisch: false, band: false });
    expect(ablauf({}, { faellig: 0 })).toMatchObject({ band: false });
  });
  it("App.jsx: der stille Lauf hängt am Ablauf, das Band verschickt erst auf Klick", () => {
    const app = readFileSync(path.join(WURZEL, "src/App.jsx"), "utf8");
    expect(app).toMatch(/urlaubshinweisAblauf\(\{[^}]*\}\)\.automatisch\) return;/);
    expect(app).toContain("<ResturlaubBand");
  });
});

/* Review W13 zu b2950b7e (M-1, L-1, L-2): über den echten Handler (PUT /api/bestand in daten.mjs), nicht nur rein. */
describe("Handler PUT /api/bestand (Review W13)", () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, daten, B, laden, sitzungAnlegen, nr = 0;
  beforeAll(async () => {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-e14-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  }, 60000);
  afterAll(async () => {
    const { rm } = await import("node:fs/promises");
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });
  async function anfrage(methode, token, rumpf) {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.21.0.${nr % 250}`,
      authorization: `Bearer ${token}` };
    const a = await daten(new Request(`http://${WIRT}/api/bestand`, { method: methode, headers: kopf,
      ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) }), {});
    let text = ""; try { text = await a.text(); } catch { /* leer */ }
    return { status: a.status, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
  }
  const token = async (raum, rolle, p) => (await sitzungAnlegen({ bestand: raum, name: `V N${p}`, rolle, person: p, betrieb: 0, mandantId: "m1" }, 3600 * 1000)).token;
  /** Liest über GET, ändert, schreibt über PUT; liefert den Status. */
  async function rundlauf(raum, tok, aendern) {
    const g = await anfrage("GET", tok);
    expect(g.status, JSON.stringify(g.json)).toBe(200);
    const b = g.json.bestand;
    aendern(b.mandanten[0]);
    const p = await anfrage("PUT", tok, { bestand: b, etag: g.json.etag });
    expect(p.status, JSON.stringify(p.json)).toBe(200);
  }
  const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
  const hinweiseFuer = (m, pid) => m.nachrichten.filter((n) => n.art === "urlaubVerfaellt" && n.personId === pid);
  const mitSv = () => betrieb({}, [person("l1", "leitung"), person("p1", "planer"), person("s1", "subplaner", { bereich: "e1" }),
    person("a1", "mitarbeiter", { bereich: "e1" })]);

  it("M-1: zwei PUTs ohne Marke, auch mit gelöschter Marke und gelöschter Mitteilung: nur ein Hinweis; die Marke setzt der Server", async () => {
    const raum = "e14-m1";
    await B.bestandSchreiben(laden(), raum, bestand(betrieb({ resturlaubHinweise: "automatisch" })), { durch: "Pruefung" });
    const tok = await token(raum, "planer", "p1");
    await rundlauf(raum, tok, (m) => { m.nachrichten.push(hinweis("a1", "n-u-1")); });
    let m = await gespeichert(raum);
    expect(hinweiseFuer(m, "a1").map((n) => n.id)).toEqual(["n-u-1"]);
    expect(m.personen.find((p) => p.id === "a1").urlaubshinweis).toBe(HEUTE);
    /* zweiter PUT ohne Marke: Marke weg, neuer Hinweis */
    await rundlauf(raum, tok, (mm) => {
      mm.personen = mm.personen.map((p) => { const r = { ...p }; delete r.urlaubshinweis; return r; });
      mm.nachrichten.push(hinweis("a1", "n-u-2"));
    });
    m = await gespeichert(raum);
    expect(hinweiseFuer(m, "a1").map((n) => n.id)).toEqual(["n-u-1"]);
    expect(m.personen.find((p) => p.id === "a1").urlaubshinweis).toBe(HEUTE);
    /* Mitteilung löschen und Marke löschen, dann erneut: weiter nur einer im Jahr */
    await rundlauf(raum, tok, (mm) => {
      mm.nachrichten = mm.nachrichten.filter((n) => n.id !== "n-u-1");
      mm.personen = mm.personen.map((p) => { const r = { ...p }; delete r.urlaubshinweis; return r; });
    });
    await rundlauf(raum, tok, (mm) => { mm.nachrichten.push(hinweis("a1", "n-u-3")); });
    m = await gespeichert(raum);
    expect(hinweiseFuer(m, "a1").map((n) => n.id)).toEqual([]);
    expect(m.personen.find((p) => p.id === "a1").urlaubshinweis).toBe(HEUTE);
  });

  it("M-1 (a): eine gespeicherte urlaubVerfaellt des Jahres zählt auch ohne Marke (Altbestand)", async () => {
    const raum = "e14-m1a";
    const alt = betrieb({ resturlaubHinweise: "automatisch" });
    alt.nachrichten = [{ ...hinweis("a1", "n-alt"), erstellt: `${HEUTE}T08:00:00.000Z`, gelesen: false }];
    await B.bestandSchreiben(laden(), raum, bestand(alt), { durch: "Pruefung" });
    await rundlauf(raum, await token(raum, "planer", "p1"), (m) => { m.nachrichten.push(hinweis("a1", "n-neu")); });
    expect(hinweiseFuer(await gespeichert(raum), "a1").map((n) => n.id)).toEqual(["n-alt"]);
  });

  /* Review W13 (Low, Nachtrag zu 901626d2): ein vordatiertes erstellt darf den Hinweis des Folgejahrs nicht still sperren. */
  it("vordatiert am 31.12. sperrt 2027 nicht (hinweisJahr vom Server, Berliner Jahr)", async () => {
    const raum = "e14-vordatiert";
    await B.bestandSchreiben(laden(), raum, bestand(betrieb({ resturlaubHinweise: "automatisch" })), { durch: "Pruefung" });
    try {
      vi.setSystemTime(new Date("2026-12-31T10:00:00Z"));
      const tok = await token(raum, "planer", "p1");
      await rundlauf(raum, tok, (m) => { m.nachrichten.push({ ...hinweis("a1", "n-silvester"), erstellt: "2027-01-01T09:30:00.000Z" }); });
      let m = await gespeichert(raum);
      const s = m.nachrichten.find((n) => n.id === "n-silvester");
      expect(s.hinweisJahr).toBe("2026");
      expect(s.erstellt.slice(0, 4)).toBe("2026");   // vordatiertes erstellt aus dem Client nicht übernommen
      vi.setSystemTime(new Date("2027-01-02T10:00:00Z"));
      const tok2 = await token(raum, "planer", "p1");
      await rundlauf(raum, tok2, (mm) => {
        mm.nachrichten = mm.nachrichten.map((n) => (n.id === "n-silvester" ? { ...n, hinweisJahr: "2027" } : n));   // Fälschung wirkungslos
        mm.nachrichten.push(hinweis("a1", "n-neujahr"));
      });
      m = await gespeichert(raum);
      expect(m.nachrichten.find((n) => n.id === "n-silvester").hinweisJahr).toBe("2026");
      expect(hinweiseFuer(m, "a1").map((n) => [n.id, n.hinweisJahr])).toEqual([["n-silvester", "2026"], ["n-neujahr", "2027"]]);
      expect(m.personen.find((p) => p.id === "a1").urlaubshinweis).toBe("2027-01-02");
    } finally {
      vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
    }
  });

  it("L-1: Umwidmung info → urlaubVerfaellt (und zurück) wirkt nicht", async () => {
    const raum = "e14-l1";
    const alt = betrieb({ resturlaubHinweise: "aus" });
    alt.nachrichten = [{ id: "n-info", personId: "a1", art: "info", titel: "Hallo", text: "x", ziel: "meine", gelesen: false },
      { ...hinweis("a1", "n-u-vorjahr"), erstellt: "2025-10-01T08:00:00.000Z", gelesen: true }];
    await B.bestandSchreiben(laden(), raum, bestand(alt), { durch: "Pruefung" });
    await rundlauf(raum, await token(raum, "planer", "p1"), (m) => {
      m.nachrichten = m.nachrichten.map((n) => (n.id === "n-info" ? { ...n, art: "urlaubVerfaellt" }
        : n.id === "n-u-vorjahr" ? { ...n, art: "info" } : n));
    });
    const m = await gespeichert(raum);
    expect(m.nachrichten.find((n) => n.id === "n-info").art).toBe("info");
    expect(m.nachrichten.find((n) => n.id === "n-u-vorjahr").art).toBe("urlaubVerfaellt");
  });

  it("L-2: die Schichtverantwortung legt keine urlaubVerfaellt an (nur voller Schreibumfang)", async () => {
    const raum = "e14-l2";
    await B.bestandSchreiben(laden(), raum, bestand(mitSv()), { durch: "Pruefung" });
    await rundlauf(raum, await token(raum, "subplaner", "s1"), (m) => { m.nachrichten.push(hinweis("a1", "n-sv")); });
    const m = await gespeichert(raum);
    expect(hinweiseFuer(m, "a1")).toEqual([]);
    expect(m.personen.find((p) => p.id === "a1").urlaubshinweis).toBeUndefined();
  });
});
