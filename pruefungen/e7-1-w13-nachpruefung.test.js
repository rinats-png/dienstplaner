/* ==========================================================================
   E7-1, Nachprüfung W13 zu 28f2ef38 (2026-12-03), test-first:
     B1  CENTRIC_ABLOESEBUCH=true ohne CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS → Ablösebuch 503 (wirft), /gesund kritisch.
     B2  Kopie der letzten Buchsicherung fehlt oder ist nicht prüfbar → ebenso; Höchststand je Buch in der Ablage
         (zustand-fremd) erkennt einen Rücksprung, den die (ebenfalls ältere) Kopie nicht zeigt.
     A1  Scheitert vormerkVerwerfen (Buch nicht schreibbar), wird niemand ausgesperrt; der Verwurf wird nachgeholt.
     BE-1 accountAendern merkt den Passwortwechsel zweiphasig vor; scheitert die Ablage, kein Aussperren.
   Echte Dateiablage im Temp-Verzeichnis, synthetische Daten.
   ========================================================================== */
// zeit-ok: Die Prüfungen setzen die Uhr als Parameter (`ms`); Date.now() dient nur als Bezugspunkt der Frist.

import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm, mkdir, copyFile, writeFile, chmod, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, zustand, status, laden, KB, WS, A;
const STATUS_DATEI = () => path.join(status, "widerrufbuch-status.json");
const SPAETER = 11 * 60 * 1000;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13n-"));
  zustand = `${wurzel}-zustand`;
  status = `${wurzel}-status`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w13-nachpruefung-0123456789ab";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  WS = await import("../server/lib/widerrufbuchsicherung.mjs");
  A = await import("../server/lib/accounts.mjs");
  await KB.kontobuchGeprueft(laden());
});
afterEach(() => {
  delete process.env.CENTRIC_ABLOESEBUCH;
  delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
  KB.zustandRuecksprungSetzen(0);
});
afterAll(async () => {
  await chmod(zustand, 0o700).catch(() => {});
  for (const d of [wurzel, zustand, status]) await rm(d, { recursive: true, force: true });
});

describe("W13 B1: Variable fehlt bei aktivem Ablösebuch", () => {
  it("Ablösebuch wirft (503 beim Aufrufer), /gesund kritisch; Schalter aus: wie bisher", async () => {
    process.env.CENTRIC_ABLOESEBUCH = "true";
    await expect(KB.abgeloestImBuch(laden(), ["faktor|b1|g:1"])).rejects.toThrow(/CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS/);
    expect(await WS.widerrufbuchSicherungPruefen()).toMatchObject({ stufe: "kritisch" });
    delete process.env.CENTRIC_ABLOESEBUCH;
    expect(await KB.abgeloestImBuch(laden(), ["faktor|b1|g:1"])).toBe(false);
    expect(await WS.widerrufbuchSicherungPruefen()).toMatchObject({ stufe: "ok" });
  });
});

describe("W13 B2: Kopie fehlt oder ist nicht prüfbar; Höchststand außerhalb des Zustands", () => {
  it("keine Kopie → wirft; Kopie beschädigt → wirft; Kopie gut → prüfbar", async () => {
    process.env.CENTRIC_ABLOESEBUCH = "true";
    process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = STATUS_DATEI();
    const letzte = path.join(status, WS.LETZTE_KOPIE);
    await rm(letzte, { recursive: true, force: true });
    KB.zustandRuecksprungSetzen(0, { ms: 0 });                                   // Befund veraltet → neu erheben
    await expect(KB.abgeloestImBuch(laden(), ["faktor|b2|g:1"])).rejects.toThrow(/keine Kopie/);
    expect(await WS.widerrufbuchSicherungPruefen()).toMatchObject({ stufe: "kritisch" });
    await mkdir(letzte, { recursive: true });
    await writeFile(path.join(letzte, KB.KONTOBUCH_DATEI), "{kaputt");
    KB.zustandRuecksprungSetzen(0, { ms: 0 });                                   // Befund veraltet → neu erheben
    await expect(KB.abgeloestImBuch(laden(), ["faktor|b2|g:1"])).rejects.toThrow(/nicht prüfbar/);
    await copyFile(path.join(zustand, KB.KONTOBUCH_DATEI), path.join(letzte, KB.KONTOBUCH_DATEI));
    KB.zustandRuecksprungSetzen(0, { ms: 0 });
    expect(await KB.abgeloestImBuch(laden(), ["faktor|b2|g:1"])).toBe(false);
  });

  it("Höchststand: Zustand UND Kopie älter (Job lief seitdem nicht) → trotzdem Rücksprung erkannt", async () => {
    process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = STATUS_DATEI();
    const buch = path.join(zustand, KB.KONTOBUCH_DATEI);
    const letzte = path.join(status, WS.LETZTE_KOPIE);
    await mkdir(letzte, { recursive: true });
    await KB.abloesungVermerken(laden(), ["faktor|hs-a|g:1"], "probe");
    const alt = path.join(wurzel, "alt.json");
    await copyFile(buch, alt);
    await copyFile(buch, path.join(letzte, KB.KONTOBUCH_DATEI));
    await KB.abloesungVermerken(laden(), ["faktor|hs-b|g:1"], "probe");
    expect(await WS.zustandRuecksprungPruefen()).toEqual({ fehlend: 0, buecher: [] });  // merkt den Höchststand
    expect(await laden().get(WS.HOECHSTSTAND, { type: "json" })).toBeTruthy();
    await copyFile(alt, buch);                                                    // Zustand zurückgelegt, Kopie == alt
    const r = await WS.zustandRuecksprungPruefen();
    expect(r.fehlend).toBe(1);
    expect(r.buecher).toEqual([KB.KONTOBUCH_DATEI]);
    await expect(KB.abgeloestImBuch(laden(), ["faktor|hs-a|g:1"])).rejects.toThrow(/Rücksprung/);
    /* vereinigt (B zurück) → wieder prüfbar */
    await KB.abloesungVermerken(laden(), ["faktor|hs-b|g:1"], "probe").catch(() => {});
    KB.zustandRuecksprungSetzen(0);
    expect((await WS.zustandRuecksprungPruefen()).fehlend).toBe(0);
  });
});

describe("W13 A1: Verwerfen scheitert (Platte voll) → niemand ausgesperrt, Verwurf nachgeholt", () => {
  it("Vormerkung, Ablage scheitert, Buch nicht schreibbar beim Verwerfen: nach der Frist NICHT abgelöst", async () => {
    const teil = "faktor|a1-alt|g:1";
    const marke = await KB.abloesungVormerken(laden(), [teil], ["faktor|a1-neu|g:2"], "probe");
    expect(marke).toBeTruthy();
    await chmod(zustand, 0o500);
    try { await KB.vormerkVerwerfen(laden(), marke, 1); } finally { await chmod(zustand, 0o700); }
    expect(KB.kontoWiderrufbuchLage()).toMatchObject({ stufe: "warnung" });
    expect(await KB.abgeloestImBuch(laden(), [teil], { ms: Date.now() + SPAETER })).toBe(false);
    /* nachgeholt: der Verwurf steht im Buch, der Nachtrag ist weg */
    for (let i = 0; i < 50; i++) {
      const b = JSON.parse(await readFile(path.join(zustand, KB.KONTOBUCH_DATEI), "utf8"));
      if (b[KB.VERWORFEN] && Object.hasOwn(b[KB.VERWORFEN], marke)) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const b = JSON.parse(await readFile(path.join(zustand, KB.KONTOBUCH_DATEI), "utf8"));
    expect(Object.hasOwn(b[KB.VERWORFEN] || {}, marke)).toBe(true);
    KB.kontowiderrufbuchVergessen();
    expect(await KB.abgeloestImBuch(laden(), [teil], { ms: Date.now() + SPAETER })).toBe(false);
  });
});

describe("W13 BE-1: Passwortwechsel zweiphasig", () => {
  const P1 = "s1$probe$alt-0001";
  const P2 = "s1$probe$neu-0002";

  it("vorgemerkt, Absturz vor dem Buch: nach der Frist gilt der alte Prüfwert als abgelöst, vorher nicht", async () => {
    const k = await A.accountAnlegen(laden(), { email: "w13-be1-a@example.org", passwort: P1 });
    expect(k.ok).toBe(true);
    await KB.passwortAbloesungVormerken(laden(), k.account.id, P1, P2);
    expect(await KB.passwortAbgeloestImBuch(laden(), k.account.id, P1)).toBe(false);
    expect(await KB.passwortAbgeloestImBuch(laden(), k.account.id, P1, { ms: Date.now() + SPAETER })).toBe(true);
    expect(await KB.passwortAbgeloestImBuch(laden(), k.account.id, P2, { ms: Date.now() + SPAETER })).toBe(false);
  });

  it("accountAendern: Ablage scheitert → Vormerkung verworfen, kein Aussperren; gelingt sie → alter Wert abgelöst", async () => {
    const k = await A.accountAnlegen(laden(), { email: "w13-be1-b@example.org", passwort: P1 });
    const echt = laden();
    const kaputt = new Proxy(echt, { get(z, n) {
      if (n === "setJSON") return async (key, ...r) => {
        if (String(key).startsWith("account:")) throw Object.assign(new Error("EIO"), { code: "EIO" });
        return z.setJSON(key, ...r);
      };
      const v = Reflect.get(z, n); return typeof v === "function" ? v.bind(z) : v;
    } });
    await expect(A.accountAendern(kaputt, k.account.id, { passwort: P2 })).rejects.toThrow();
    expect(await KB.passwortAbgeloestImBuch(laden(), k.account.id, P1, { ms: Date.now() + SPAETER })).toBe(false);
    const b = JSON.parse(await readFile(path.join(zustand, KB.KONTOBUCH_DATEI), "utf8"));
    expect(Object.values(b[KB.VORGEMERKT] || {}).some((v) => v.abschnitt === KB.PASSWOERTER)).toBe(true);

    const ok = await A.accountAendern(laden(), k.account.id, { passwort: P2 });
    expect(ok.ok).toBe(true);
    expect(await KB.passwortAbgeloestImBuch(laden(), k.account.id, P1)).toBe(true);
    expect(await KB.passwortAbgeloestImBuch(laden(), k.account.id, P2, { ms: Date.now() + SPAETER })).toBe(false);
  });
});

describe("W13 L-1: Kopienwechsel des Jobs führt nicht zu 5 Minuten 503", () => {
  it("Kopie fehlt kurz: zweites Lesen nach ~1 s findet sie; ein Fehlbefund wird nicht zwischengespeichert", async () => {
    process.env.CENTRIC_ABLOESEBUCH = "true";
    process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = STATUS_DATEI();
    const letzte = path.join(status, WS.LETZTE_KOPIE);
    const ziel = path.join(letzte, KB.KONTOBUCH_DATEI);
    await mkdir(letzte, { recursive: true });
    await copyFile(path.join(zustand, KB.KONTOBUCH_DATEI), ziel);
    const halten = path.join(wurzel, "kopie-halten.json");
    await copyFile(ziel, halten);
    /* Lücke: Kopie weg, kommt nach 300 ms zurück (wie ein Tausch des Jobs). */
    await rm(ziel);
    KB.zustandRuecksprungSetzen(0, { ms: 0 });
    const zurueck = new Promise((ok) => setTimeout(() => copyFile(halten, ziel).then(ok), 300));
    expect(await KB.abgeloestImBuch(laden(), ["faktor|l1|g:1"])).toBe(false);
    await zurueck;
    /* Fehlt sie länger: 503 — aber gleich danach (ohne 5 min Wartezeit) wieder frei, sobald sie da ist. */
    await rm(ziel);
    KB.zustandRuecksprungSetzen(0, { ms: 0 });
    await expect(KB.abgeloestImBuch(laden(), ["faktor|l1|g:1"])).rejects.toThrow(/keine Kopie/);
    await copyFile(halten, ziel);
    expect(await KB.abgeloestImBuch(laden(), ["faktor|l1|g:1"])).toBe(false);
  });
});

describe("W13 L-2: alle Leser des K-Buchs prüfen den Zustand (dunkel hinter CENTRIC_ABLOESEBUCH)", () => {
  it("Rücksprung erkannt: mit Schalter werfen Zugang, Faktorpflicht, Wiederherstellungscode, Passwort; ohne nicht", async () => {
    const leser = [
      () => KB.kontoZugangImBuch(laden(), "konto-l2"),
      () => KB.kontoFaktorPflichtImBuch(laden(), "konto-l2"),
      () => KB.whCodeImBuch(laden(), "konto-l2", "code-l2-0001"),
      () => KB.passwortAbgeloestImBuch(laden(), "konto-l2", "s1$probe$l2-0001"),
    ];
    KB.zustandRuecksprungSetzen(3);
    for (const l of leser) await l();                                          // aus: kein Wurf
    process.env.CENTRIC_ABLOESEBUCH = "true";
    for (const l of leser) await expect(l()).rejects.toThrow(/Rücksprung/);
    /* Schalter an, Variable fehlt (B1): ebenso. */
    KB.zustandRuecksprungSetzen(0);
    for (const l of leser) await expect(l()).rejects.toThrow(/CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS/);
  });
});

