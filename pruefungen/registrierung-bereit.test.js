/* ==========================================================================
   Freischalt-Prüfung und Überwachung der öffentlichen Registrierung (W6f)

   (1) werkzeug/registrierung-bereit.mjs, lib/registrierung-bereit.mjs: lesende Prüfung je Punkt ja/nein —
       Mailweg, Pfeffer, Basisadresse, Grenzen nicht lockerer als die Vorgabe (50/Tag, 7 Tage), Ablaufjob an und
       gelaufen, keine aktiven Verwalterschlüssel ohne zweiten Faktor oder über dem Höchstalter, keine aktiven
       Betreibercodes ohne Faktor oder über dem Höchstalter, CENTRIC_ADMIN nicht gesetzt, Betreiber-2FA Pflicht.
       Werte aus der Umgebung erscheinen nie in der Ausgabe, nur gesetzt/ungesetzt.
   (2) lib/registrierung-lage.mjs: Zahlen je Tag (Registrierungen erfolgreich/gebremst/Fehler, Bestätigungen,
       Konto-Testbetriebe gegen die Tagesgrenze, an der Tagesgrenze abgewiesen) und Warnungen über Schwellen; der
       tägliche Lauf vermerkt den Vortag und schreibt bei einer Warnung eine Zeile ins Protokoll (nur Zahlen), die
       Betreiber-Lage zeigt die Zahlen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const T0 = Date.UTC(2026, 11, 3, 9, 0, 0);
const TAG = 86400000;
let wurzel, getStore, B, LG, K, BZ, AUF, S;

const GUT = {
  NODE_ENV: "production", CENTRIC_PFEFFER: "geheimer-pfeffer-w6f-0123456789", CENTRIC_BASIS: "https://app.example.org",
  RESEND_API_KEY: "re_geheim_w6f_abcdef", CENTRIC_ABSENDER: "CENTRIC <noreply@example.org>",
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w6f-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  const { CENTRIC_PFEFFER: pfeffer } = GUT;
  process.env.CENTRIC_PFEFFER = pfeffer;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  B = await import("../server/lib/registrierung-bereit.mjs");
  LG = await import("../server/lib/registrierung-lage.mjs");
  K = await import("../server/lib/konten.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  AUF = await import("../server/lib/aufraeumen.mjs");
  S = await import("../server/lib/schutz.mjs");
});
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

const laden = () => getStore({ name: "centric", consistency: "strong" });
const spur = () => getStore({ name: "centric-spur" });
async function leeren() {
  for (const s of [laden(), spur()]) for (const b of (await s.list({})).blobs) await s.delete(b.key).catch(() => {});
}
const iso = (ms) => new Date(ms).toISOString();

/** Ein sauberer Stand: Verwalter und Betreiber mit Faktor, frisch; Ablaufjob vor einer Stunde gelaufen. */
async function sauber() {
  await leeren();
  const s = laden();
  await s.setJSON("verwalter:vhash000000000000aaaa", { name: "Verwaltung", angelegt: iso(T0 - 5 * TAG) });
  await s.setJSON("zweifaktor:vhash000000000000aaaa", { stand: "aktiv", aktiviert: iso(T0 - 5 * TAG) });
  await K.kontoSchreiben(s, "bhash0000000000000001", { rolle: "betreiber", name: "Betrieb", angelegt: iso(T0 - 3 * TAG) });
  await s.setJSON(`zweifaktor:${BZ.betreiberZweifaktorId("bhash0000000000000001")}`, { stand: "aktiv", aktiviert: iso(T0 - 3 * TAG) });
  await s.setJSON("aufraeumen:letzter", { zeit: iso(T0 - 60 * 60 * 1000), geprueft: 0, geloescht: [], fehler: [] });
}
const punkt = (e, id) => e.punkte.find((p) => p.id === id);

describe("(1) Freischalt-Prüfung", () => {
  beforeEach(sauber);

  it("sauberer Stand: alle Punkte ja, bereit", async () => {
    const e = await B.registrierungBereit(laden(), { env: GUT });
    expect(e.punkte.filter((p) => !p.ok).map((p) => p.id)).toEqual([]);
    expect(e.bereit).toBe(true);
    expect(punkt(e, "schalter").text).toMatch(/aus/);       // reine Auskunft, kein Hindernis
  });

  it("jeder Mangel macht genau seinen Punkt zu nein", async () => {
    const fall = async (env, id) => {
      const e = await B.registrierungBereit(laden(), { env: { ...GUT, ...env } });
      expect(punkt(e, id).ok, id).toBe(false);
      expect(e.bereit).toBe(false);
    };
    await fall({ RESEND_API_KEY: "", CENTRIC_ABSENDER: "" }, "mailweg");
    await fall({ CENTRIC_ABSENDER: "onboarding@resend.dev" }, "mailweg");
    await fall({ CENTRIC_PFEFFER: "" }, "pfeffer");
    await fall({ CENTRIC_BASIS: "" }, "basis");
    await fall({ CENTRIC_KONTO_TESTBETRIEBE_JE_TAG: "100" }, "grenze-testbetriebe");
    await fall({ CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE: "30" }, "frist-unbestaetigt");
    await fall({ CENTRIC_AUFRAEUMEN: "aus" }, "ablaufjob");
    await fall({ CENTRIC_ADMIN: "alter-schluessel" }, "ursprungsschluessel");
    await fall({ NODE_ENV: "development" }, "betreiber-pflicht");
  });

  it("ohne freigegebenen Rechtstextstand ist die Registrierung nicht bereit (SELBSTSTART-1)", async () => {
    const E = await import("../server/lib/einwilligung.mjs");
    E.standFuerPruefungen(null);
    try {
      const e = await B.registrierungBereit(laden(), { env: GUT });
      expect(punkt(e, "rechtstexte").ok).toBe(false);
      expect(e.bereit).toBe(false);
      expect(JSON.stringify(e)).not.toContain("R3-test");
    } finally { E.standFuerPruefungen("R3-test"); }
    expect(punkt(await B.registrierungBereit(laden(), { env: GUT }), "rechtstexte").ok).toBe(true);
  });

  it("strengere Grenzen sind in Ordnung, 0 Testbetriebe je Tag auch", async () => {
    const e = await B.registrierungBereit(laden(), { env: { ...GUT, CENTRIC_KONTO_TESTBETRIEBE_JE_TAG: "0", CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE: "3" } });
    expect(punkt(e, "grenze-testbetriebe").ok).toBe(true);
    expect(punkt(e, "frist-unbestaetigt").ok).toBe(true);
  });

  it("Ablaufjob: fehlender oder alter Vermerk ist nein", async () => {
    await laden().delete("aufraeumen:letzter");
    expect(punkt(await B.registrierungBereit(laden(), { env: GUT }), "ablaufjob").ok).toBe(false);
    await laden().setJSON("aufraeumen:letzter", { zeit: iso(T0 - 2 * TAG) });
    expect(punkt(await B.registrierungBereit(laden(), { env: GUT }), "ablaufjob").ok).toBe(false);
  });

  it("Verwalterschlüssel: aktiv ohne Faktor oder zu alt ist nein; gesperrte und abgelaufene zählen nicht", async () => {
    const s = laden();
    await s.setJSON("verwalter:vhash000000000000bbbb", { name: "Ohne", angelegt: iso(T0 - TAG) });
    expect(punkt(await B.registrierungBereit(s, { env: GUT }), "verwalter").ok).toBe(false);
    await s.setJSON("verwalter:vhash000000000000bbbb", { name: "Ohne", angelegt: iso(T0 - TAG), gesperrt: true });
    expect(punkt(await B.registrierungBereit(s, { env: GUT }), "verwalter").ok).toBe(true);
    await s.setJSON("verwalter:vhash000000000000cccc", { name: "Alt", angelegt: iso(T0 - 200 * TAG) });
    await s.setJSON("zweifaktor:vhash000000000000cccc", { stand: "aktiv" });
    expect(punkt(await B.registrierungBereit(s, { env: GUT }), "verwalter").ok).toBe(false);
    /* Erneuert ab: alles davor ist nein, auch wenn jünger als das Höchstalter. */
    await s.delete("verwalter:vhash000000000000cccc");
    expect(punkt(await B.registrierungBereit(s, { env: GUT, erneuertAb: iso(T0 - 2 * TAG).slice(0, 10) }), "verwalter").ok).toBe(false);
    expect(punkt(await B.registrierungBereit(s, { env: GUT, erneuertAb: iso(T0 - 10 * TAG).slice(0, 10) }), "verwalter").ok).toBe(true);
  });

  it("Betreibercodes: aktiv ohne Faktor oder zu alt ist nein; ersetzte und gesperrte zählen nicht; Faktor am Vorgänger zählt", async () => {
    const s = laden();
    await K.kontoSchreiben(s, "bhash0000000000000002", { rolle: "betreiber", angelegt: iso(T0 - TAG) });
    expect(punkt(await B.registrierungBereit(s, { env: GUT }), "betreiber").ok).toBe(false);
    await K.kontoSchreiben(s, "bhash0000000000000002", { rolle: "betreiber", angelegt: iso(T0 - TAG), gesperrt: true });
    expect(punkt(await B.registrierungBereit(s, { env: GUT }), "betreiber").ok).toBe(true);
    /* Erneuert: der alte Code zeigt auf den neuen, der Faktor liegt noch am alten (betreiber-zweifaktor.mjs, Kette). */
    await K.kontoSchreiben(s, "bhash0000000000000001", { rolle: "betreiber", angelegt: iso(T0 - 3 * TAG), ersetztDurch: "bhash0000000000000003" });
    await K.kontoSchreiben(s, "bhash0000000000000003", { rolle: "betreiber", angelegt: iso(T0 - TAG) });
    expect(punkt(await B.registrierungBereit(s, { env: GUT }), "betreiber").ok).toBe(true);
    await K.kontoSchreiben(s, "bhash0000000000000004", { rolle: "betreiber", angelegt: iso(T0 - 400 * TAG) });
    await s.setJSON(`zweifaktor:${BZ.betreiberZweifaktorId("bhash0000000000000004")}`, { stand: "aktiv" });
    expect(punkt(await B.registrierungBereit(s, { env: GUT }), "betreiber").ok).toBe(false);
  });

  it("Ablage nicht lesbar: nicht prüfbar (kein ja)", async () => {
    const kaputt = new Proxy(laden(), { get(z, n) {
      if (n === "list" || n === "get") return async () => { throw new Error("EIO"); };
      const v = z[n]; return typeof v === "function" ? v.bind(z) : v;
    } });
    const e = await B.registrierungBereit(kaputt, { env: GUT });
    expect(e.bereit).toBe(false);
    expect(punkt(e, "verwalter").ok).toBe(false);
    expect(punkt(e, "betreiber").ok).toBe(false);
  });
});

describe("(1) Werkzeug: Ausgabe ohne Werte, Ausgang je Ergebnis", () => {
  it("nennt keinen Wert aus der Umgebung; Ausgang 2 bei nein, 0 bei bereit", () => {
    const lauf = (env) => spawnSync(process.execPath, ["werkzeug/registrierung-bereit.mjs"], { cwd: WURZEL, encoding: "utf8",
      env: { PATH: process.env.PATH, CENTRIC_DATEN: path.join(wurzel, "leer"), CENTRIC_ABLAGE: "dateien", ...env } });
    const r = lauf({ ...GUT, CENTRIC_ADMIN: "ursprung-geheim-w6f" });
    expect(r.status, r.stderr).toBe(2);
    for (const wert of [GUT.CENTRIC_PFEFFER, GUT.RESEND_API_KEY, "ursprung-geheim-w6f", "noreply@example.org"])
      expect(r.stdout + r.stderr).not.toContain(wert);
    expect(r.stdout).toMatch(/NEIN\s+.*Ablaufjob/);
    expect(r.stdout).toMatch(/JA\s+.*Mailweg/);
    expect(r.stdout).toMatch(/Ergebnis: NICHT bereit/);
  });
});

describe("(2) Überwachung: Zahlen je Tag und Warnschwelle", () => {
  beforeEach(leeren);
  const heute = () => iso(Date.now()).slice(0, 10);

  it("zählt Registrierungen nach Ausgang, Bestätigungen, Konto-Testbetriebe und Abweisungen an der Tagesgrenze", async () => {
    vi.setSystemTime(T0);
    for (let i = 0; i < 3; i++) await S.protokoll("registrierung", "k1", "erfolg", "neu");
    for (let i = 0; i < 2; i++) await S.protokoll("registrierung", "k2", "gebremst", "zu viele");
    await S.protokoll("registrierung", "k3", "fehler", "versand");
    await S.protokoll("verifizieren", "k1", "erfolg", null);
    await S.protokoll("starten", "k4", "abgewiesen", "Konto-Testbetrieb: tagesgrenze");
    await S.protokoll("starten", "k4", "erfolg", "Konto-Testbetrieb angelegt");
    await laden().setJSON(`testbetriebe-tag:${heute()}`, { n: 7 });
    const l = await LG.registrierungLage(laden(), spur(), { tag: heute(), env: {} });
    expect(l).toMatchObject({ tag: heute(),
      registrierung: { erfolg: 3, gebremst: 2, fehler: 1 }, verifizieren: { erfolg: 1 },
      testbetriebe: { angelegt: 7, grenze: 50, tagesgrenzeAbgewiesen: 1 }, warnungen: [] });
    expect(JSON.stringify(l)).not.toMatch(/k1|k2|k3|k4/);   // nur Zahlen, keine Kennungen
  });

  it("Warnungen: Tagesgrenze nahe/erreicht, viele gebremste Registrierungen, Versandfehler", async () => {
    vi.setSystemTime(T0 + TAG);
    await laden().setJSON(`testbetriebe-tag:${heute()}`, { n: 40 });
    let l = await LG.registrierungLage(laden(), spur(), { tag: heute(), env: {} });
    expect(l.warnungen).toEqual(["testbetriebe-nahe-grenze"]);
    await laden().setJSON(`testbetriebe-tag:${heute()}`, { n: 50 });
    for (let i = 0; i < LG.WARN_GEBREMST_JE_TAG; i++) await S.protokoll("registrierung", "x", "gebremst", "zu viele");
    for (let i = 0; i < LG.WARN_FEHLER_JE_TAG; i++) await S.protokoll("registrierung", "x", "fehler", "versand");
    l = await LG.registrierungLage(laden(), spur(), { tag: heute(), env: {} });
    expect(l.warnungen.sort()).toEqual(["registrierung-fehler", "registrierung-viele-gebremst", "testbetriebe-grenze-erreicht"].sort());
    expect(LG.lageText(l)).toMatch(/50\/50/);
    vi.setSystemTime(T0);
  });

  it("der tägliche Lauf vermerkt den Vortag und schreibt bei einer Warnung eine Protokollzeile (nur Zahlen)", async () => {
    const gestern = iso(T0 + 4 * TAG).slice(0, 10);
    vi.setSystemTime(T0 + 4 * TAG);
    await laden().setJSON(`testbetriebe-tag:${gestern}`, { n: 50 });
    vi.setSystemTime(T0 + 5 * TAG + 3600000);
    const v = await AUF.testbetriebeAufraeumen(laden(), getStore({ name: "centric-sitzungen", consistency: "strong" }));
    expect(v.registrierung).toMatchObject({ tag: gestern, testbetriebe: { angelegt: 50 }, warnungen: ["testbetriebe-grenze-erreicht"] });
    const zeilen = (await S.spurLesen(1)).filter((z) => z.art === "registrierung" && z.ausgang === "warnung");
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0].zusatz).toMatch(new RegExp(`${gestern}.*50/50`));
    vi.setSystemTime(T0);
  });

  it("die Betreiber-Lage liest die Zeilen der Registrierung mit (spurLesen)", async () => {
    vi.setSystemTime(T0);
    await S.protokoll("registrierung", "k9", "gebremst", "zu viele");
    expect((await S.spurLesen(1)).some((z) => z.art === "registrierung")).toBe(true);
  });
});
