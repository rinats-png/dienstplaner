/* ==========================================================================
   Dateiimport: die Oberfläche sendet den Anmeldekopf (Befund der Browser-Abnahme e2e/import-datei.spec.mjs)

   Befund: src/lib/import-schnittstelle.js rief ohne Kopf `fetch` auf. Die Sitzung der Anwendung ist ein Bearer-Merkmal
   (src/speicher.js), kein Cookie: Jeder Upload ging als 401 NICHT_ANGEMELDET zurück, der Dateiimport war im Browser nie
   benutzbar. Die vorhandenen Prüfungen (Attrappe, Brücke mit eigenem authorization-Kopf) sahen das nicht, weil sie den
   Kopf selbst setzten. Hier läuft der PRODUKTIONSWEG: erzeugeImportSchnittstelle() ohne fetchFn -> importAnfrage
   (speicher.js) -> globales fetch -> ECHTER Handler server/funktionen/import.mjs.

   Keine Uhr, kein Netz; Wegwerfverzeichnis, nur erfundene Namen. Zugangsdaten entstehen zur Laufzeit.
   ========================================================================== */
// zeit-ok: keine Uhr im Prüfwert.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";

const WIRT = "127.0.0.1:3000";
const lokalerSpeicher = () => { const d = new Map(); return { getItem: (k) => (d.has(k) ? d.get(k) : null),
  setItem: (k, v) => d.set(k, String(v)), removeItem: (k) => d.delete(k), key: (i) => [...d.keys()][i] ?? null, get length() { return d.size; } }; };

let wurzel, imp, B, sitzungAnlegen, V, token, nr = 0;
const aufrufe = [];

const betrieb = () => ({ id: "m1", name: "Haus Anmeldekopf", status: "aktiv",
  einheiten: [{ id: "m1-e1", name: "Wohnbereich 1", versatz: 0 }], standorte: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [{ id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", email: "", funktion: "Leitung",
    eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "ALLE" }] }],
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] });

/** Browser-Umgebung wie in e9-abmelden-geraet.test.js; fetch leitet /api/import/* an den echten Handler, /api/anmelden liefert das Merkmal. */
function umgebung() {
  aufrufe.length = 0;
  globalThis.localStorage = lokalerSpeicher();
  globalThis.sessionStorage = lokalerSpeicher();
  Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: {} });
  globalThis.window = { addEventListener: () => {}, removeEventListener: () => {}, confirm: () => true, location: { reload: () => {} } };
  Object.defineProperty(globalThis, "location", { configurable: true, writable: true, value: { origin: "http://localhost" } });
  globalThis.document = { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" };
  globalThis.fetch = async (url, init = {}) => {
    if (url === "/api/anmelden") return new Response(JSON.stringify({ token, name: "Lea", rolle: "leitung" }), { status: 200, headers: { "content-type": "application/json" } });
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.78.${Math.floor(nr / 250) % 250}.${nr % 250}`, ...(init.headers || {}) };
    aufrufe.push({ url, hatKopf: typeof kopf.authorization === "string" && /^Bearer \S{8,}$/.test(kopf.authorization), typ: kopf["content-type"] });
    return imp(new Request(`http://${WIRT}${url}`, { method: init.method, headers: kopf, body: init.body }), {});
  };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-anmeldekopf-"));
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = randomBytes(24).toString("hex");
  const { getStore } = await import("../server/lib/ablage.mjs");
  imp = (await import("../server/funktionen/import.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/import/vorgaenge.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), "anmeldekopf", { version: 9, mandanten: [betrieb()] }, { durch: "Prüfung" });
  token = (await sitzungAnlegen({ bestand: "anmeldekopf", name: "Test LT", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
}, 120000);
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });
beforeEach(() => { vi.resetModules(); V._zuruecksetzen(); });

const datei = () => Object.assign(new Blob([Buffer.from("Nachname;Vorname;Einheit\nKopftest;Kai;Wohnbereich 1\n", "utf8")]), { name: "personal.csv" });

describe("Produktionsweg der Oberfläche: Anmeldekopf an jeder Anfrage", () => {
  it("angemeldet: upload und analyse tragen den Bearer-Kopf, der echte Handler nimmt die Datei an (kein 401)", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const { erzeugeImportSchnittstelle } = await import("../src/lib/import-schnittstelle.js");
    const { erzeugeAblauf } = await import("../src/lib/import-ablauf.js");
    const a = erzeugeAblauf(erzeugeImportSchnittstelle());          // KEIN fetchFn: der Weg des Browsers
    expect(await a.hochladen(datei())).toBe(true);
    const z = a.zustand();
    expect(z.fehler).toBe(null);
    expect(z.schritt).toBe("pruefen");
    expect(z.datensaetze).toHaveLength(1);
    expect(z.datensaetze[0].werte.nachname).toBe("Kopftest");
    expect(aufrufe.map((x) => x.url)).toEqual(["/api/import/upload?art=personal", "/api/import/analyse"]);
    expect(aufrufe.every((x) => x.hatKopf)).toBe(true);
    expect(aufrufe[0].typ).toBe("application/octet-stream");          // der Inhaltstyp der Anfrage gewinnt über die JSON-Vorgabe
    expect(aufrufe[1].typ).toBe("application/json");
    await a.verwerfen();
    expect(aufrufe.at(-1).url).toBe("/api/import/verwerfen");
    expect(aufrufe.at(-1).hatKopf).toBe(true);
  });

  it("ohne Anmeldung: 401 vom echten Server als verständlicher Befund, nichts übernommen; die Sitzung gilt als beendet", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    const { erzeugeImportSchnittstelle } = await import("../src/lib/import-schnittstelle.js");
    const r = await erzeugeImportSchnittstelle().upload(datei());
    expect(r).toMatchObject({ ok: false, status: 401, code: "NICHT_ANGEMELDET" });
    expect(aufrufe[0].hatKopf).toBe(false);
    expect(SP.angemeldet()).toBe(false);
  });

  it("ein abgelaufenes Merkmal (401 des Servers) beendet die Sitzung der Anwendung wie jeder andere Weg", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    expect(SP.angemeldet()).toBe(true);
    const echt = globalThis.fetch;
    globalThis.fetch = async (url, init) => (String(url).startsWith("/api/import/")
      ? new Response(JSON.stringify({ fehler: "Nicht angemeldet.", code: "NICHT_ANGEMELDET" }), { status: 401, headers: { "content-type": "application/json" } })
      : echt(url, init));
    const { erzeugeImportSchnittstelle } = await import("../src/lib/import-schnittstelle.js");
    expect(await erzeugeImportSchnittstelle().analyse({ vorgang: "x" })).toMatchObject({ ok: false, status: 401, code: "NICHT_ANGEMELDET" });
    expect(SP.angemeldet()).toBe(false);
  });

  it("importAnfrage nimmt nur Adressen unter /api/import/ an (kein Anmeldekopf an fremde Wege)", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    for (const pfad of ["/api/bestand", "https://example.invalid/api/import/upload", "api/import/upload", "/api/importx", "", null])
      await expect(SP.importAnfrage(pfad)).rejects.toThrow("Unbekannter Weg.");
    expect(aufrufe).toEqual([]);
  });

  it("importAnfrage lehnt Rück-Navigation ab (..-Segment, auch als %2e)", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    for (const pfad of ["/api/import/../bestand", "/api/import/%2e%2e/bestand", "/api/import/.%2E/bestand", "/api/import/%2e./bestand",
      "/api/import/x/../../bestand", "/api/import/..", "/api/import/..?x=1", "/api/import/%2E%2E#a"])
      await expect(SP.importAnfrage(pfad)).rejects.toThrow("Unbekannter Weg.");
    expect(aufrufe).toEqual([]);
    // Gegenprobe: Punkte innerhalb eines Namens sind keine Rück-Navigation.
    const r = await SP.importAnfrage("/api/import/upload?art=personal&datei=a..b.csv", { method: "POST", body: "x" });
    expect(aufrufe).toHaveLength(1);
    expect(r).toBeInstanceOf(Response);
  });

  it("importAnfrage lehnt umgedeutete Rück-Navigation ab (Backslash, Tabulator, Steuerzeichen, abschließendes Leerzeichen): keine Anfrage verlässt /api/import/", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    // Der Browser löst diese Adressen anders auf, als der Text vermuten lässt: Backslash = „/“, Tabulator/Zeilenumbruch fallen weg.
    // Jede wird hier einzeln geprüft und löst kein fetch aus.
    const umgedeutet = ["/api/import/..\\bestand", "/api/import/%2e%2e\\x", "/api/import/.\t./bestand", "/api/import/.\n./bestand",
      "/api/import/\r..\r/bestand", "/api/import/x\\..\\..\\bestand", "/api/import/a\u0000b", "/api/import/a\u007fb", "/api/import/upload\\datei.csv"];
    for (const pfad of umgedeutet) await expect(SP.importAnfrage(pfad), JSON.stringify(pfad)).rejects.toThrow("Unbekannter Weg.");
    // Nur die Auflösung erkennt es: das abschließende Leerzeichen entfernt der URL-Parser, danach ist „..“ ein Segment (-> /api/).
    // Ohne die Auflösung (importAufgeloest) und ohne Steuerzeichen/Backslash bliebe dieser Weg offen.
    for (const pfad of ["/api/import/.. ", "/api/import/%2e%2E  ", "/api/import/.%2e "])
      await expect(SP.importAnfrage(pfad), JSON.stringify(pfad)).rejects.toThrow("Unbekannter Weg.");
    expect(aufrufe).toEqual([]);
    // Jede Adresse, die die Auflösung durchlässt, bleibt wirklich unter /api/import/ (so löst auch fetch sie auf).
    for (const pfad of ["/api/import/vorschau", "/api/import/upload?art=personal&datei=a..b.csv", "/api/import/a..b", "/api/import/..;/x", "/api/import/%252e%252e/x"])
      expect(new URL(pfad, "http://x").pathname.startsWith("/api/import/"), pfad).toBe(true);
  });

  it("importAnfrage ohne Herkunft der Seite: fail-closed (location fehlt oder origin \"null\"/leer), keine Anfrage", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    for (const loc of [undefined, { origin: "null" }, { origin: "" }, {}]) {
      Object.defineProperty(globalThis, "location", { configurable: true, writable: true, value: loc });
      await expect(SP.importAnfrage("/api/import/vorschau"), JSON.stringify(loc)).rejects.toThrow("Unbekannter Weg.");
    }
    expect(aufrufe).toEqual([]);
    Object.defineProperty(globalThis, "location", { configurable: true, writable: true, value: { origin: "http://localhost" } });
    expect(await SP.importAnfrage("/api/import/vorschau")).toBeInstanceOf(Response);
  });

  it("importAnfrage lässt wörtliche, harmlose Schreibweisen zu (%252e, ..;, a..b, vorschau)", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const erlaubt = ["/api/import/vorschau", "/api/import/%252e%252e/x", "/api/import/..;/x", "/api/import/a..b"];
    for (const pfad of erlaubt) expect(await SP.importAnfrage(pfad)).toBeInstanceOf(Response);
    expect(aufrufe).toHaveLength(erlaubt.length);
  });

  it("Quelltext: die Schnittstelle benutzt im Browser importAnfrage, kein blankes fetch (Gegenprobe gegen den Rückfall)", async () => {
    const q = (await readFile(new URL("../src/lib/import-schnittstelle.js", import.meta.url), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(q).toMatch(/import \{ importAnfrage \} from "\.\.\/speicher\.js";/);
    expect(q).toMatch(/fetchFn \|\| \(typeof fetch === "function" \? importAnfrage : null\)/);
    expect(q).not.toMatch(/fetch\.bind/);
  });
});
