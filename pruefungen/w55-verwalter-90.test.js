/* W55 — Betreiberentscheidung 04.12.2026 nach 09:00 Nr. 5: Verwalterschlüssel gelten für KÜNFTIGE Ausstellungen
   90 Tage. Bereits ausgestellte behalten ihr gespeichertes Ablaufdatum (keine rückwirkende Verkürzung). E-8
   (deploy/betreiber/zugaenge-erneuern.py, geprüfte Prüfsumme 7d63626f…) bleibt unverändert: Es schickt "tage": 365,
   der Server begrenzt auf 90 und antwortet mit dem tatsächlichen laeuftAb, das das Skript anzeigt.
     V1  Ausstellen: höchstens 90 Tage (365 → 90, ohne Angabe → 90, kürzer bleibt kürzer, Unsinn → 90).
     V2  Bestehende Schlüssel: gespeichertes laeuftAb (auch unbefristet) gilt unverändert, nichts wird neu berechnet.
     V3  verwalterAblaufLage: maßgeblich ist der am längsten gültige aktive Schlüssel; Warnung ab 21 Tagen, nie Fehler.
     V4  /gesund: Prüfung „verwalter“ als Warnung (nicht kritisch), ohne Namen und Kennungen.
     V5  /einrichten/umgebung: Ablauf sichtbar, Hinweis unter den Warnungen ab 21 Tagen.
     V6  zugaenge-kontrolle.mjs: erste Zeile unverändert (E-8-Soll), zweite Zeile mit Ablaufdatum und Hinweis.
     V7  Betreiberkonsole: /lage liefert den Ablauf (ohne Namen), die Ansicht „Selbststarts“ zeigt ihn.
     V8  Code, Handbuch und E-8-Doku stimmen überein; das E-8-Skript ist unverändert.
   // zeit-ok: verwalterAnlegen liest die echte Uhr; geprüft wird relativ (Klammer vor/nach, Abstände in ganzen Tagen
   //          weit weg von jeder Schwelle), nie gegen ein Kalenderdatum. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TAG = 86400000;
const lies = (d) => readFile(path.join(WURZEL, d), "utf8");
const PFEFFER = "pfeffer-nur-zum-pruefen-w55-0123456789abcdef";
let wurzel, laden, V;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w55-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  V = await import("../server/lib/verwalter.mjs");
});
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

/** Alle Verwaltereinträge entfernen (jeder Test baut seinen Stand selbst). */
async function leeren() {
  const { blobs } = await laden().list({ prefix: "verwalter:" });
  for (const b of blobs) await laden().delete(b.key);
}
/** Einen Eintrag wie ein früher ausgestellter Schlüssel schreiben (laeuftAb gespeichert). */
async function alterSchluessel(roh, laeuftAb, extra = {}) {
  await laden().setJSON(V.verwalterSchluessel(roh), { name: "Alt", email: null, angelegt: "2026-09-14T10:00:00.000Z",
    angelegtVon: "Pruefung", laeuftAb, gesperrt: false, ...extra });
}

describe("V1 Ausstellen: höchstens 90 Tage", () => {
  it.each([[365, 90], [undefined, 90], [3650, 90], [90, 90], [30, 30], [1, 1], ["x", 90], [0, 90], [-5, 90]])(
    "tage %s → %s Tage", async (tage, soll) => {
      const vor = Date.now();
      const r = await V.verwalterAnlegen(laden(), { name: "Probe", tage, durch: "Pruefung" });
      const nach = Date.now();
      const ms = Date.parse(r.laeuftAb);
      expect(ms).toBeGreaterThanOrEqual(vor + soll * TAG);
      expect(ms).toBeLessThanOrEqual(nach + soll * TAG);
      const gespeichert = await laden().get(V.verwalterSchluessel(r.schluessel), { type: "json" });
      expect(gespeichert.laeuftAb).toBe(r.laeuftAb);
    });
  it("die Konstante ist 90, der Hinweis beginnt 21 Tage vor Ablauf", () => {
    expect(V.VERWALTER_GUELTIG_TAGE).toBe(90);
    expect(V.VERWALTER_HINWEIS_TAGE).toBe(21);
  });
});

describe("V2 Bestehende Schlüssel: keine rückwirkende Verkürzung", () => {
  it("gespeichertes Ablaufdatum (300 Tage, unbefristet) gilt weiter, auch nach einer neuen Ausstellung", async () => {
    await leeren();
    const lang = new Date(Date.now() + 300 * TAG).toISOString();
    await alterSchluessel("V-ALTER-LANGE-GUELT-IGKEI", lang);
    await alterSchluessel("V-ALTER-OHNEA-BLAUF-DATUM", null);
    await V.verwalterAnlegen(laden(), { name: "Neu", tage: 365, durch: "Pruefung" });
    expect(await V.verwalterPruefen(laden(), "V-ALTER-LANGE-GUELT-IGKEI")).toMatchObject({ art: "konto", name: "Alt" });
    expect(await V.verwalterPruefen(laden(), "V-ALTER-OHNEA-BLAUF-DATUM")).toMatchObject({ art: "konto" });
    const liste = await V.verwalterListe(laden());
    const k = (roh) => createHash("sha256").update(roh).digest("hex").slice(0, 8);
    expect(liste.find((x) => x.kennung === k("V-ALTER-LANGE-GUELT-IGKEI")).laeuftAb).toBe(lang);
    expect(liste.find((x) => x.kennung === k("V-ALTER-OHNEA-BLAUF-DATUM")).laeuftAb).toBeNull();
    expect((await laden().get(V.verwalterSchluessel("V-ALTER-LANGE-GUELT-IGKEI"), { type: "json" })).laeuftAb).toBe(lang);
    /* Im Quelltext schreibt nur verwalterAnlegen ein laeuftAb (kein Lauf, der bestehende Einträge neu berechnet). */
    const q = (await lies("server/lib/verwalter.mjs")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(q.match(/\blaeuftAb\s*[,:]/g)?.length).toBeGreaterThan(0);
    expect(q.match(/setJSON\(/g)).toHaveLength(2);                 // Anlegen und Sperren — sonst kein Schreiben
    const iS = q.indexOf("export async function verwalterSperren");
    expect(q.slice(iS, q.indexOf("\nexport ", iS + 1))).not.toMatch(/laeuftAb/);
  });
});

describe("V3 verwalterAblaufLage", () => {
  const J = Date.parse("2026-12-04T12:00:00.000Z");
  const v = (tage, extra = {}) => ({ kennung: `k${tage}`, name: "Name", gesperrt: false, abgelaufen: false,
    laeuftAb: tage === null ? null : new Date(J + tage * TAG).toISOString(), ...extra });
  it.each([
    ["30 Tage", [v(30)], "ok", 30],
    ["genau 21 Tage", [v(21)], "warnung", 21],
    ["5 Tage", [v(5)], "warnung", 5],
    ["5 und 80 Tage: der längste zählt", [v(5), v(80)], "ok", 80],
    ["unbefristet aktiv", [v(5), v(null)], "ok", null],
    ["gesperrt/abgelaufen zählen nicht", [v(80, { gesperrt: true }), v(-1, { abgelaufen: true }), v(10)], "warnung", 10],
  ])("%s", (_, liste, stufe, tage) => {
    const l = V.verwalterAblaufLage(liste, { jetzt: J });
    expect(l.stufe).toBe(stufe);
    expect(l.tageBisAblauf).toBe(tage);
    expect(JSON.stringify(l)).not.toContain("Name");
    if (stufe === "warnung") expect(l.hinweis).toMatch(/läuft am \d{4}-\d{2}-\d{2} ab \(in \d+ Tagen\)/);
    else expect(l.hinweis).toBeNull();
  });
  it("kein aktiver Schlüssel: keine Ablaufwarnung (aktiv 0)", () => {
    expect(V.verwalterAblaufLage([], { jetzt: J })).toMatchObject({ stufe: "ok", aktiv: 0, laeuftAb: null, tageBisAblauf: null });
  });
});

describe("V4 /gesund: Warnung, nie kritisch", () => {
  it("21 Tage vor Ablauf: verwalter = warnung, Gesamtstufe höchstens warnung; ohne Namen und Kennungen", async () => {
    await leeren();
    await alterSchluessel("V-BALDA-BLAUF-ENDER-SCHLU", new Date(Date.now() + 10 * TAG).toISOString());
    const { zustand } = await import("../server/lib/gesund.mjs");
    const z = await zustand({ frisch: true });
    expect(z.pruefungen.verwalter).toMatchObject({ stufe: "warnung", aktiv: 1, tageBisAblauf: 9 });
    expect(z.stufe).not.toBe("kritisch");
    expect(JSON.stringify(z.pruefungen.verwalter)).not.toMatch(/Alt|V-BALDA|[0-9a-f]{8}/);
    await leeren();
    await alterSchluessel("V-LANGE-GUELT-IGERS-CHLUE", new Date(Date.now() + 60 * TAG).toISOString());
    expect((await zustand({ frisch: true })).pruefungen.verwalter).toMatchObject({ stufe: "ok", aktiv: 1 });
  });
});

describe("V5 /einrichten/umgebung", () => {
  it("zeigt den Ablauf und warnt ab 21 Tagen", async () => {
    const vorher = process.env.CENTRIC_ADMIN;
    process.env.CENTRIC_ADMIN = "w55-verwalter-nur-pruefung-0815";
    try {
      await leeren();
      await alterSchluessel("V-BALDA-BLAUF-ENDER-SCHLU", new Date(Date.now() + 10 * TAG).toISOString());
      const einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
      const rufen = async () => (await einrichten(new Request("http://127.0.0.1:3000/einrichten/umgebung", { method: "GET",
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", authorization: `Bearer ${process.env.CENTRIC_ADMIN}`,
          "x-forwarded-for": "10.55.0.1" } }), {})).json();
      const u = await rufen();
      expect(u.verwalterablauf).toMatchObject({ stufe: "warnung", tageBisAblauf: 9 });
      expect(u.warnungen.some((w) => /Verwalterschlüssel läuft am \d{4}-\d{2}-\d{2} ab/.test(w))).toBe(true);
      await leeren();
      await alterSchluessel("V-LANGE-GUELT-IGERS-CHLUE", new Date(Date.now() + 60 * TAG).toISOString());
      const u2 = await rufen();
      expect(u2.verwalterablauf).toMatchObject({ stufe: "ok", tageBisAblauf: 59 });
      expect(u2.warnungen.some((w) => /Verwalterschlüssel läuft/.test(w))).toBe(false);
    } finally {
      if (vorher === undefined) delete process.env.CENTRIC_ADMIN; else process.env.CENTRIC_ADMIN = vorher;
    }
  });
});

describe("V6 zugaenge-kontrolle.mjs", () => {
  const kontrolle = async () => spawnSync(process.execPath, ["--input-type=module"], { cwd: WURZEL, encoding: "utf8",
    input: await lies("deploy/betreiber/zugaenge-kontrolle.mjs"),
    env: { PATH: process.env.PATH, CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER } });
  it("erste Zeile wie bisher; zweite Zeile mit Ablaufdatum, Hinweis ab 21 Tagen; ohne Namen und Schlüssel", async () => {
    await leeren();
    const bis = new Date(Date.now() + 10 * TAG).toISOString();
    await alterSchluessel("V-BALDA-BLAUF-ENDER-SCHLU", bis);
    const a = await kontrolle();
    const zeilen = (x) => { const l = x.stdout.trim().split("\n"); return l.slice(l.findIndex((y) => y.startsWith("Verwalter aktiv"))); };
    const z = zeilen(a);
    expect(z[0], a.stderr).toMatch(/^Verwalter aktiv 1, mit Faktor 0; Betreibercodes aktiv 0 \(alle Räume\), mit Faktor 0; Ursprungsschlüssel nicht gesetzt$/);
    expect(z[1]).toBe(`Verwalterschlüssel gültig bis ${bis.slice(0, 10)} (noch 9 Tage) — ERNEUERUNG FÄLLIG (Hinweis ab 21 Tagen vor Ablauf)`);
    expect(a.stdout).not.toMatch(/Alt|V-BALDA/);
    await leeren();
    const lang = new Date(Date.now() + 60 * TAG).toISOString();
    await alterSchluessel("V-LANGE-GUELT-IGERS-CHLUE", lang);
    expect(zeilen(await kontrolle())[1]).toBe(`Verwalterschlüssel gültig bis ${lang.slice(0, 10)} (noch 59 Tage)`);
    await leeren();
    expect(zeilen(await kontrolle())[1]).toBe("Verwalterschlüssel: keiner aktiv");
  });
});

describe("V7 Betreiberkonsole", () => {
  it("/lage liefert verwalterablauf aus verwalterAblaufLage; die Ansicht zeigt Datum, Resttage und Hinweis", async () => {
    const lage = await lies("server/funktionen/lage.mjs");
    expect(lage).toMatch(/verwalterablauf: await verwalterListe\(.*\)\s*\.then\(\(l\) => verwalterAblaufLage\(l\)/);
    const ui = await lies("src/ansichten/selbststarts.jsx");
    expect(ui).toMatch(/stand\.verwalterablauf/);
    expect(ui).toMatch(/Verwalterschlüssel gültig bis/);
    expect(ui).toMatch(/va\.hinweis/);
  });
});

describe("V8 Doku und E-8", () => {
  it("E-8-Skript unverändert; es übernimmt laeuftAb aus der Antwort", async () => {
    const py = await lies("deploy/betreiber/zugaenge-erneuern.py");
    expect(createHash("sha256").update(py).digest("hex")).toBe("7d63626f4aa9c8052bbfdd0bcb4572471c1822a3d5d2848853891912bac04f18");
    expect(py).toMatch(/Gültig bis \{\(d\.get\('laeuftAb'\) or 'unbefristet'\)\[:10\]\}/);
  });
  it("E-8-Ablauf D.4, Handbuch, Erneuerungsanleitung und Bereitstellung nennen 90 Tage und den Hinweis", async () => {
    const e8 = await lies("docs/acc45/E8-ZUGANGSERNEUERUNG-ABLAUF.md");
    const d = e8.slice(e8.indexOf("## D."), e8.indexOf("## E."));
    expect(d).not.toMatch(/365/);
    expect(d).toMatch(/Ablaufdatum aus der Kontrolle bzw\. Betreiberkonsole übernehmen/);
    expect(e8).toMatch(/"tage": 365[^\n]*90 Tage/);
    const hb = await lies("docs/BETRIEBSHANDBUCH.md");
    expect(hb).toMatch(/Verwalterschlüssel[^\n]*90 Tage[^\n]*21 Tage/);
    const ern = await lies("docs/BETREIBER-ZUGAENGE-ERNEUERN.md");
    expect(ern).toMatch(/90 Tage/);
    expect(ern).toMatch(/21 Tage/);
    const be = await lies("BEREITSTELLUNG.md");
    expect(be).not.toMatch(/"tage":365|tage: 365/);
  });
  it("W77: DIREKT-DEPLOY stellt 90 Tage aus und nennt die Fundstelle (Entscheidung 09:00 Nr. 5)", async () => {
    const dd = await lies("docs/acc45/DIREKT-DEPLOY-2026-12-02.md");
    expect(dd).not.toMatch(/"tage":\s*365/);
    expect(dd).toMatch(/"tage":90/);
    expect(dd).toMatch(/ENTSCHEIDUNG-BETREIBER-2026-12-04-0900\.md[^\n]*Nr\. 5/);
  });
});
