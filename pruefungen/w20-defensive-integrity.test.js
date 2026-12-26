/* ==========================================================================
   W20 — Defensive Integrity (NIGHT-E2), Responsive/A11y (NIGHT-D2) & FB3-09
   Prüft echte Ablage/Handler/Komponenten auf isolierten Wegwerfverzeichnissen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const WURZEL_REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const lies = (rel) => readFile(path.join(WURZEL_REPO, rel), "utf8");

let tmpDaten, tmpZustand, store, sitzungen;
let raumLoeschen, ausfallNachfassen, testbetriebeAufraeumen, datenschutzLauf;
let LB, ANM, EZ;

beforeAll(async () => {
  tmpDaten = await mkdtemp(path.join(tmpdir(), "centric-w20-d-"));
  tmpZustand = await mkdtemp(path.join(tmpdir(), "centric-w20-z-"));
  process.env.CENTRIC_DATEN = tmpDaten;
  process.env.CENTRIC_ZUSTAND = tmpZustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w20-defensive-integrity-0123456789";

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  sitzungen = getStore({ name: "centric-sitzungen", consistency: "strong" });
  ({ raumLoeschen } = await import("../server/lib/raumloeschung.mjs"));
  ({ ausfallNachfassen } = await import("../server/lib/ausfallkette-takt.mjs"));
  ({ testbetriebeAufraeumen } = await import("../server/lib/aufraeumen.mjs"));
  ({ datenschutzLauf } = await import("../server/lib/datenschutzlauf.mjs"));
  LB = await import("../server/lib/loeschbuch.mjs");
  ANM = await import("../server/lib/accountanmeldung.mjs");
  EZ = await import("../server/funktionen/einrichtungszugriff.mjs");
});

afterEach(() => {
  delete process.env.CENTRIC_LOESCHBUCH;
  vi.useRealTimers();
});

afterAll(async () => {
  await rm(tmpDaten, { recursive: true, force: true });
  await rm(tmpZustand, { recursive: true, force: true });
});

describe("W20 A.2 — Vollständige Raumlöschung (Art. 17)", () => {
  it("löscht einrichtungszugriff:*, ausfall*:* und verlustfall*:* exakt für den Zielraum ohne Nachfass-Reste", async () => {
    const rZiel = "r-w20-weg";
    const rBleib = "r-w20-bleib";
    const idWeg = "ez-1111111111111111";
    const idBleib = "ez-2222222222222222";

    await store.setJSON(`kern:${rZiel}`, { version: 9, mandanten: [{ id: "m1", name: "Weg", personen: [] }] });
    await store.setJSON(`kern:${rBleib}`, { version: 9, mandanten: [{ id: "m2", name: "Bleib", personen: [] }] });

    await store.setJSON(`einrichtungszugriff:${idWeg}`, { id: idWeg, raum: rZiel, mandantId: "m1", personal: [{ vorname: "Anna" }] });
    await store.setJSON(`einrichtungszugriff:audit:${idWeg}`, [{ nr: 1, aktion: "angelegt" }]);
    await store.setJSON(`einrichtungszugriff:${idBleib}`, { id: idBleib, raum: rBleib, mandantId: "m2", personal: [] });
    await store.setJSON(`einrichtungszugriff:audit:${idBleib}`, [{ nr: 1, aktion: "angelegt" }]);
    await store.setJSON("einrichtungszugriff:index", [idWeg, idBleib]);

    await store.setJSON(`ausfallkette:${rZiel}:m1:k1`, { id: "k1", status: "wartet_antwort" });
    await store.setJSON(`ausfallwarte:${rZiel}:m1:k1`, { raum: rZiel, mandantId: "m1", ketteId: "k1", faelligAt: "2020-01-01T00:00:00.000Z", erwarteteVersion: 1, grund: "frist" });
    await store.setJSON(`ausfallclaim:${rZiel}:m1:k1:1`, { claimedAt: "2020-01-01T00:00:00.000Z" });
    await store.setJSON(`ausfallmeta:${rZiel}:m1:letzte-anfrage`, { zeit: "2020-01-01T00:00:00.000Z" });
    await store.setJSON(`ausfallkette:${rBleib}:m2:k2`, { id: "k2", status: "wartet_antwort" });

    const fallWeg = "F-AAAAAAAAAAAAAAAA";
    const fallBleib = "F-BBBBBBBBBBBBBBBB";
    await store.setJSON(`verlustfall:${fallWeg}`, { fall: fallWeg, traeger: { id: "tr-weg", raum: rZiel, mandantId: "m1" } });
    await store.setJSON("verlustfall-traeger:tr-weg", { fall: fallWeg, ablehnungen: [] });
    await store.setJSON(`verlustfall:${fallBleib}`, { fall: fallBleib, traeger: { id: "tr-bleib", raum: rBleib, mandantId: "m2" } });
    await store.setJSON("verlustfall-traeger:tr-bleib", { fall: fallBleib, ablehnungen: [] });

    const erg = await raumLoeschen(store, sitzungen, rZiel);
    expect(erg.vollstaendig).toBe(true);
    expect(erg.fehler).toEqual([]);

    for (const k of [
      `einrichtungszugriff:${idWeg}`,
      `einrichtungszugriff:audit:${idWeg}`,
      `ausfallkette:${rZiel}:m1:k1`,
      `ausfallwarte:${rZiel}:m1:k1`,
      `ausfallclaim:${rZiel}:m1:k1:1`,
      `ausfallmeta:${rZiel}:m1:letzte-anfrage`,
      `verlustfall:${fallWeg}`,
      "verlustfall-traeger:tr-weg",
    ]) {
      expect(await store.get(k, { type: "json" }), k).toBeNull();
    }
    expect(await store.get("einrichtungszugriff:index", { type: "json" })).toEqual([idBleib]);

    // Nachbarraum bleibt unberührt
    expect(await store.get(`einrichtungszugriff:${idBleib}`, { type: "json" })).toBeTruthy();
    expect(await store.get(`ausfallkette:${rBleib}:m2:k2`, { type: "json" })).toBeTruthy();
    expect(await store.get(`verlustfall:${fallBleib}`, { type: "json" })).toBeTruthy();
    expect(await store.get("verlustfall-traeger:tr-bleib", { type: "json" })).toBeTruthy();

    // Scheduler findet 0 Nachfass-Arbeit für den gelöschten Raum
    const nach = await ausfallNachfassen(store, { jetzt: new Date("2027-01-01T00:00:00.000Z") });
    expect(nach.bearbeitet ?? 0).toBe(0);
  });
});

describe("W20 A.3 — einrichtungsAufbewahrungPruefen & Löschbuch-Raumsperre", () => {
  it("aufraeumen führt einrichtungsAufbewahrungPruefen im Vorschaumodus aus und überspringt gesperrte Löschbuch-Räume", async () => {
    const idAlt = "ez-3333333333333333";
    const ablauf = "2026-01-01T00:00:00.000Z";
    const jetztMs = Date.parse("2026-06-01T12:00:00.000Z");
    const rTest = "t-w20-sperre";

    await store.setJSON(`kern:${rTest}`, {
      version: 9,
      mandanten: [{ id: "m1", name: "Test Sperre", status: "test", selbstAngelegt: true, laeuftAb: ablauf, personen: [] }],
    });
    await store.setJSON(`einrichtungszugriff:${idAlt}`, {
      id: idAlt,
      raum: "r-w20-ez-alt",
      status: "uebernommen",
      zugriffAktiv: false,
      beendetAm: "2026-02-01T00:00:00.000Z",
      personal: [{ vorname: "Geheim", nachname: "Person" }],
    });
    await store.setJSON("einrichtungszugriff:index", [idAlt]);

    // Beschädigtes Löschbuch bei aktivem Schalter → fail-closed Sperre
    await writeFile(path.join(tmpZustand, "loeschungen.json"), "{kaputt", "utf8");
    process.env.CENTRIC_LOESCHBUCH = "true";
    const vermerk = await testbetriebeAufraeumen(store, sitzungen, { jetzt: jetztMs });
    expect(vermerk.geloescht).not.toContain(rTest);
    expect(vermerk.fehler.some((f) => f.raum === rTest && /Löschbuch-Raumsperre/.test(f.grund))).toBe(true);
    expect(await store.get(`kern:${rTest}`, { type: "json" })).toBeTruthy();

    expect(vermerk.einrichtungszugriff).toMatchObject({
      modus: "vorschau",
      loeschwirkungFreigegeben: false,
      kandidaten: 1,
      geloescht: 0,
    });
    // Vorschaumodus löscht keine Entwurfsdaten
    expect((await store.get(`einrichtungszugriff:${idAlt}`, { type: "json" })).personal).toHaveLength(1);
  });

  it("datenschutzLauf überspringt gesperrte Löschbuch-Räume fail-closed", async () => {
    const rSperr = "r-w20-ds-sperr";
    await store.setJSON(`kern:${rSperr}`, {
      version: 9,
      mandanten: [{ id: "m1", name: "DS Sperre", personen: [] }],
    });
    await writeFile(path.join(tmpZustand, "loeschungen.json"), "{kaputt", "utf8");
    process.env.CENTRIC_LOESCHBUCH = "true";
    const ds = await datenschutzLauf(store, { jetzt: new Date("2026-06-01T12:00:00.000Z"), modus: "vorschau", spur: false });
    expect(ds.fehler.some((f) => f.raum === rSperr && /Löschbuch-Raumsperre/.test(f.grund))).toBe(true);
  });
});

describe("W20 A.4 — DST-Herbstumstellung & Europe/Berlin-Datumsgrenzen", () => {
  it("Testablauf rechnet reine Kalendertage über die Herbstumstellung 2026 und 2027", async () => {
    const { Testablauf } = await import("../src/ansichten/testablauf.jsx");
    const { mitTagesdatum } = await import("../server/lib/engine/zeit.mjs");

    const html2026a = mitTagesdatum("2026-10-25", () =>
      renderToStaticMarkup(h(Testablauf, { mandant: { status: "test", laeuftAb: "2026-10-26" }, darfEinrichten: false })));
    expect(html2026a).toContain("Der Testzeitraum endet morgen");

    const html2026b = mitTagesdatum("2026-10-25", () =>
      renderToStaticMarkup(h(Testablauf, { mandant: { status: "test", laeuftAb: "2026-10-28" }, darfEinrichten: false })));
    expect(html2026b).toContain("Noch 3 Tage im Testzeitraum");

    const html2027 = mitTagesdatum("2027-10-31", () =>
      renderToStaticMarkup(h(Testablauf, { mandant: { status: "test", laeuftAb: "2027-11-01" }, darfEinrichten: false })));
    expect(html2027).toContain("Der Testzeitraum endet morgen");
  });

  it("loeschbuch, uebernahme und nachweiserinnerung nutzen Europe/Berlin an UTC-Mitternachtsgrenzen", async () => {
    vi.useFakeTimers();
    // 2026-12-31T23:30:00Z === 2027-01-01 00:30 MEZ in Europe/Berlin
    vi.setSystemTime(new Date("2026-12-31T23:30:00.000Z"));
    const buch = LB.loeschbuchNeu();
    LB.eintragAnhaengen(buch, { art: "raum", raum: "r-sylvester" });
    expect(buch.eintraege[0].am).toBe("2027-01-01");

    const { meinStandAngleichen } = await import("../src/app/uebernahme.js");
    // Leitung mit austritt "2026-12-31": am 2027-01-01 Berlin bereits ausgeschieden → nicht mehr entscheidend
    const m = {
      id: "m1",
      personen: [{ id: "p-l", vorname: "Eva", nachname: "Alt", rolle: "leitung", austritt: "2026-12-31" }],
      erfassung: { "p-l|2026-12-30": { start: "08:00", ende: "16:00" } },
    };
    const s = {
      id: "m1",
      personen: [{ id: "p-l", vorname: "Eva", nachname: "Alt", rolle: "leitung", austritt: "2026-12-31" }],
      erfassung: { "p-l|2026-12-30": { start: "09:00", ende: "17:00" } },
    };
    const erg = meinStandAngleichen({ mandanten: [m] }, { mandanten: [s] }, { rolle: "leitung", person: null });
    expect(erg.ausgelassen).toHaveLength(0);

    const { nachweisErinnerung } = await import("../src/lib/nachweiserinnerung.js");
    // Nachricht vom 2026-06-30T23:30:00Z === 01.07.2026 01:30 MESZ in Berlin
    const mandant = {
      id: "m1",
      personen: [{ id: "p1", vorname: "A", nachname: "B", qualifikationen: ["q1"], nachweise: {} }],
      qualifikationen: [{ id: "q1", name: "Erste Hilfe", gueltigMonate: 24 }],
      nachrichten: [{ art: "nachweisLaeuftAb", bezug: "p1|q1", erstellt: "2026-06-30T23:30:00.000Z" }],
    };
    const res = nachweisErinnerung(mandant, "p1", "q1", { jetzt: Date.parse("2026-07-02T10:00:00.000Z") });
    expect(res.ok).toBe(false);
    expect(res.grund).toContain("01.07.2026");
  });
});

describe("W20 A.5 — Sicherheitshygiene", () => {
  it("accountanmeldung liefert bei Store-Fehler grund 'lesen' statt 'unbekannt'", async () => {
    const kaputt = {
      get: async () => { throw new Error("ablage down"); },
      list: async () => { throw new Error("ablage down"); },
      setJSON: async () => { throw new Error("ablage down"); },
      delete: async () => { throw new Error("ablage down"); },
    };
    const r = await ANM.kontoZugangPruefen(kaputt, { email: "test@example.org", passwort: "x" });
    expect(r.ok).toBe(false);
    expect(r.grund).toBe("lesen");
  });

  it("einrichtungszugriff weist ungültiges ID-Muster vor Sperrennahme mit 404 ab", async () => {
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { token: t } = await sitzungAnlegen({ rolle: "betreiber", name: "BT W20", bestand: "raum-w20" });
    const req = new Request("http://127.0.0.1:3000/api/einrichtungszugriff/detail?id=../evil", {
      method: "GET",
      headers: { host: "127.0.0.1:3000", authorization: `Bearer ${t}` },
    });
    const res = await EZ.default(req);
    expect(res.status).toBe(404);
  });

  it("Quelltext-Wächter: Rejection-Sampling, /einladung/-Referrer-Policy, kontoLesenStreng, Responsive & Tablet-Token", async () => {
    const datenSrc = await lies("server/funktionen/daten.mjs");
    expect(datenSrc).toContain("const grenze = Math.floor(256 / alphabet.length) * alphabet.length;");
    expect(datenSrc).toContain("if (b >= grenze) continue;");

    const serverSrc = await lies("server.mjs");
    expect(serverSrc).toContain('if (pfad === "/einladung" || pfad === "/einladung/") kopf["referrer-policy"] = "no-referrer";');

    const lbSrc = await lies("server/lib/loeschbuch.mjs");
    expect(lbSrc).toContain("const konto = await kontoLesenStreng(store, s).catch(() => null);");

    const startStil = await lies("src/app/start-stil.js");
    expect(startStil).not.toMatch(/@media \(max-width: 640px\)\{\s*\.seg-umbruch/);
    expect(startStil).toContain("html[data-v4-app] .seg-umbruch .seg{max-width:100%; flex-wrap:wrap; border-radius:var(--v4-r-gross);");
    expect(startStil).toContain(".st-anz.leise{color:var(--v4-text, var(--c-text));}");

    const rahmenStil = await lies("src/app/rahmen-stil.js");
    expect(rahmenStil).toContain(".sw-root .tourleiste{left:calc(var(--leiste-b) + 2 * var(--leiste-rand) + 16px) !important;}");
    expect(rahmenStil).toMatch(/@media \(min-width: 769px\)[\s\S]*\.sw-root \.tc-shell\[data-layout="rail"\] \.tourleiste/);
    expect(rahmenStil).toContain('.sw-root.fokus .tc-shell[data-layout="rail"] .tourleiste');

    const crystalFormen = await lies("src/crystal15/crystal-formen.css");
    expect(crystalFormen).toMatch(/@media \(max-width: 480px\)[\s\S]*\.c15f-hinweis-titel > strong[\s\S]*white-space: normal;/);

    const betreiberMobil = await lies("src/crystal15/betreiber-mobil.css");
    expect(betreiberMobil).toContain("@supports not selector(::-webkit-scrollbar)");
    expect(betreiberMobil).toContain("scrollbar-color: var(--v4-steuer) transparent;");

    const anmSrc = await lies("server/funktionen/anmeldung.mjs");
    expect(anmSrc).toContain('if ((g === "lesen" || g.startsWith("faktor-")) && !(g in AKTION_STATUS))');

    const rlSrc = await lies("server/lib/raumloeschung.mjs");
    expect(rlSrc).toContain("if (v.id === keyId) ezIds.add(keyId);");

    const tabletCrystal = (await lies("src/tablet/tablet-crystal.css")).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(tabletCrystal).not.toContain("#97462f");
    expect(tabletCrystal).toContain("--tc-accent: var(--v4-accent, #8f412b);");

    // KontiAssistent FB3-09: mit stichtag exakter 12-Monats-Zeitraum statt 52-Wochen-Rückfall
    const { KontiAssistent } = await import("../src/module/kontimodelle.jsx");
    const da = { F: { start: "06:00", ende: "14:00" }, S: { start: "14:00", ende: "22:00" }, N: { start: "22:00", ende: "06:00" } };
    const modell = { gruppen: 4, versatzTage: 4, vollkonti: true, tage: ["F", "F", "F", "F", "S", "S", "S", "S", "N", "N", "N", "N", "-", "-", "-", "-"] };
    const ohne = renderToStaticMarkup(h(KontiAssistent, { dienstarten: da, sollWochenstunden: 40, start: modell }));
    const mit = renderToStaticMarkup(h(KontiAssistent, { dienstarten: da, sollWochenstunden: 40, start: modell, stichtag: "2028-01-01" }));
    expect(ohne).toContain("+104"); // 52 Wochen × 2 h
    expect(mit).not.toContain("+104"); // Schaltjahr 2028 (366 Tage ≠ 364 Tage)
  });
});

describe("W20 — loeschbuch: Ausnahme mit kaputter Einzelablage fail-closed", () => {
  it("erlaubt kein Zurückfallen auf Sammelblob, wenn Einzelschlüssel wirft", async () => {
    const f = await writeFile(path.join(tmpDaten, ".w20-marker"), "ok", "utf8");
    expect(f).toBeUndefined();
    const { kontoLesenStreng } = await import("../server/lib/konten.mjs");
    const fakeStore = {
      get: async (k) => {
        if (k.startsWith("konto:")) throw new Error("einzel-defekt");
        return { abc: { rolle: "betreiber", gesperrt: false } };
      },
    };
    await expect(kontoLesenStreng(fakeStore, "abc")).rejects.toThrow("einzel-defekt");
  });
});
