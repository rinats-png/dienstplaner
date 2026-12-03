/* ==========================================================================
   E7-1 für den Konto-Faktor (E-Mail/Passwort): Ein per Gerätewechsel abgelöster Faktor, seine Codes und ein durch neue
   Codes abgelöster Satz gelten nach dem Zurückspielen einer älteren Sicherung nicht wieder. Der sichere Weg (Option A,
   Übergabe offline durch den Betreiber) ergibt einen neuen, gültigen Faktor. Fehlt das Buch: nicht prüfbar („buch“).
   Kern ohne HTTP, echte Dateiablage in einem Temp-Verzeichnis, synthetische Daten.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, cp, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const T0 = Date.UTC(2026, 11, 3, 10, 0, 15);
let wurzel, laden, ZF, KF, KB, A;
let jetzt = T0;
const weiter = (s = 30) => { jetzt += s * 1000; vi.setSystemTime(jetzt); };
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e71k-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-e71-konto-0123456789abcdef";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  ZF = await import("../server/lib/zweifaktor.mjs");
  KF = await import("../server/lib/kontofaktor.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  A = await import("../server/lib/accounts.mjs");
  ZF.abloesebuchQuelle(ZF.ABLOESEBUCH_VORGABE);
});
afterAll(async () => {
  ZF.abloesebuchQuelle(undefined);
  vi.useRealTimers();
  for (const d of [wurzel, `${wurzel}-zustand`, `${wurzel}-sicherung`]) await rm(d, { recursive: true, force: true });
});

describe("E7-1: Konto-Faktor nach Rücksprung", () => {
  it("Gerätewechsel und neue Codes überleben das Zurückspielen; Übergabe ist der sichere Weg", async () => {
    const id = (await A.accountAnlegen(laden(), { email: "e71-konto@example.org" })).account.id;
    const b = await KF.kontoFaktorBeginnen(laden(), id);
    expect(b.ok).toBe(true);
    const e = await KF.kontoFaktorBestaetigen(laden(), id, totp(b.geheimnis));
    expect(e.ok).toBe(true);
    const F1 = b.geheimnis;
    const C1 = e.wiederherstellung;
    await KB.kontobuchGeprueft(laden());

    /* sichern */
    await cp(wurzel, `${wurzel}-sicherung`, { recursive: true });

    /* ersetzen: neue Codes (C1 abgelöst), dann Gerätewechsel (F1 abgelöst) */
    weiter();
    const neu = await KF.kontoWiederherstellungNeu(laden(), id, totp(F1));
    expect(neu.ok).toBe(true);
    weiter();
    const wb = await KF.kontoFaktorWechselBeginnen(laden(), id, totp(F1));
    expect(wb.ok).toBe(true);
    weiter();
    const wf = await KF.kontoFaktorWechselBestaetigen(laden(), id, totp(wb.geheimnis));
    expect(wf.ok).toBe(true);

    /* zurückspielen */
    await rm(wurzel, { recursive: true, force: true });
    await cp(`${wurzel}-sicherung`, wurzel, { recursive: true });
    expect((await ZF.zweifaktorStand(laden(), KF.kontoFaktorId(id))).aktiv).toBe(true);

    /* alt abgelehnt */
    weiter();
    expect(await KF.kontoFaktorPruefen(laden(), id, totp(F1))).toEqual({ ok: false, grund: "abgeloest" });
    expect(await KF.kontoFaktorPruefen(laden(), id, C1[1])).toEqual({ ok: false, grund: "abgeloest" });
    weiter();
    expect((await KF.kontoFaktorWechselBeginnen(laden(), id, totp(F1))).ok).toBe(false);
    weiter();
    expect((await KF.kontoWiederherstellungNeu(laden(), id, totp(F1))).ok).toBe(false);

    /* sicherer Weg: Übergabe offline → neuer Faktor gilt */
    const u = await KF.kontoFaktorUebergeben(laden(), id);
    expect(u.ok).toBe(true);
    weiter();
    expect(await KF.kontoFaktorPruefen(laden(), id, totp(u.geheimnis))).toMatchObject({ ok: true, art: "totp" });

    /* Buch fehlt → nicht prüfbar, kein Durchlass */
    const datei = path.join(`${wurzel}-zustand`, KB.KONTOBUCH_DATEI);
    await rename(datei, `${datei}.weg`);
    try {
      weiter();
      expect(await KF.kontoFaktorPruefen(laden(), id, totp(u.geheimnis))).toEqual({ ok: false, grund: "buch" });
    } finally { await rename(`${datei}.weg`, datei); }
  });

  it("nur ein abgelöster Satz (neue Codes, Faktor bleibt): alte Codes abgelehnt, der Faktor gilt", async () => {
    const id = (await A.accountAnlegen(laden(), { email: "e71-satz@example.org" })).account.id;
    weiter();
    const b = await KF.kontoFaktorBeginnen(laden(), id);
    const e = await KF.kontoFaktorBestaetigen(laden(), id, totp(b.geheimnis));
    expect(e.ok).toBe(true);
    const kopie = `${wurzel}-sicherung`;
    await rm(kopie, { recursive: true, force: true });
    await cp(wurzel, kopie, { recursive: true });
    weiter();
    expect((await KF.kontoWiederherstellungNeu(laden(), id, totp(b.geheimnis))).ok).toBe(true);
    await rm(wurzel, { recursive: true, force: true });
    await cp(kopie, wurzel, { recursive: true });
    expect(await KF.kontoFaktorPruefen(laden(), id, e.wiederherstellung[0])).toEqual({ ok: false, grund: "abgeloest" });
    weiter();
    expect(await KF.kontoFaktorPruefen(laden(), id, totp(b.geheimnis))).toMatchObject({ ok: true, art: "totp" });
  });
});

/* W13 (e): Eine ausstehende Einrichtung aus einer Sicherung (im Einrichtungsfenster) lässt sich nach Bestätigung und
   Ablösung nicht noch einmal mit dem alten Geheimnis abschließen. */
describe("E7-1 ausstehende Einrichtung aus der Sicherung (Review W13 e)", () => {
  it("einrichten begonnen → sichern → bestätigen → Gerätewechsel → zurückspielen → alte Einrichtung abgewiesen", async () => {
    const id = (await A.accountAnlegen(laden(), { email: "e71-ausstehend@example.org" })).account.id;
    weiter();
    const b = await KF.kontoFaktorBeginnen(laden(), id);
    expect(b.ok).toBe(true);
    await rm(`${wurzel}-sicherung`, { recursive: true, force: true });
    await cp(wurzel, `${wurzel}-sicherung`, { recursive: true });
    weiter();
    expect((await KF.kontoFaktorBestaetigen(laden(), id, totp(b.geheimnis))).ok).toBe(true);
    weiter();
    const wb = await KF.kontoFaktorWechselBeginnen(laden(), id, totp(b.geheimnis));
    expect(wb.ok).toBe(true);
    weiter();
    expect((await KF.kontoFaktorWechselBestaetigen(laden(), id, totp(wb.geheimnis))).ok).toBe(true);
    /* zurückspielen, noch im Einrichtungsfenster (15 min) */
    await rm(wurzel, { recursive: true, force: true });
    await cp(`${wurzel}-sicherung`, wurzel, { recursive: true });
    weiter();
    const nochmal = await KF.kontoFaktorBestaetigen(laden(), id, totp(b.geheimnis));
    expect(nochmal).toEqual({ ok: false, grund: "abgeloest" });
  });
});

/* W13 (a): Absturz zwischen Ablage und Buch — zweiphasig: vor der Ablage vormerken, danach bestätigen. */
describe("E7-1 zweiphasig (Review W13 a)", () => {
  const mitFaktor = async (mail) => {
    const id = (await A.accountAnlegen(laden(), { email: mail })).account.id;
    weiter();
    const b = await KF.kontoFaktorBeginnen(laden(), id);
    const e = await KF.kontoFaktorBestaetigen(laden(), id, totp(b.geheimnis));
    expect(e.ok).toBe(true);
    return { id, geheimnis: b.geheimnis, codes: e.wiederherstellung };
  };
  const sichern = async () => {
    await rm(`${wurzel}-sicherung`, { recursive: true, force: true });
    await cp(wurzel, `${wurzel}-sicherung`, { recursive: true });
  };
  const zurueck = async () => {
    await rm(wurzel, { recursive: true, force: true });
    await cp(`${wurzel}-sicherung`, wurzel, { recursive: true });
  };

  it("die Bestätigung geht verloren (Absturz nach der Ablage): nach der Frist ist der alte Satz auch nach Rücksprung abgelöst", async () => {
    const f = await mitFaktor("e71-zwei-absturz@example.org");
    await sichern();
    /* Absturz nachbilden: vormerken wie immer, die Bestätigung nach der Ablage kommt nie an. */
    ZF.abloesebuchQuelle({ ...ZF.ABLOESEBUCH_VORGABE, vermerken: async () => ({ geschrieben: true }) });
    try {
      weiter();
      expect((await KF.kontoWiederherstellungNeu(laden(), f.id, totp(f.geheimnis))).ok).toBe(true);
    } finally { ZF.abloesebuchQuelle(ZF.ABLOESEBUCH_VORGABE); }
    await zurueck();
    weiter(11 * 60);  // VORMERK_FRIST_MS verstrichen
    expect(await KF.kontoFaktorPruefen(laden(), f.id, f.codes[2])).toEqual({ ok: false, grund: "abgeloest" });
    weiter();
    expect(await KF.kontoFaktorPruefen(laden(), f.id, totp(f.geheimnis))).toMatchObject({ ok: true, art: "totp" });
  });

  it("scheitert das Schreiben der Ablage, wird niemand ausgesperrt (Vormerkung verworfen, auch nach der Frist)", async () => {
    const f = await mitFaktor("e71-zwei-ablage@example.org");
    const echt = laden();
    const kaputt = new Proxy(echt, { get(z, name) {
      const w = z[name];
      if (name === "setJSON") return (k, ...r) => (String(k).startsWith("zweifaktor:")
        ? Promise.reject(Object.assign(new Error("EIO: gestört"), { code: "EIO" })) : w.call(z, k, ...r));
      return typeof w === "function" ? w.bind(z) : w;
    } });
    weiter();
    await expect(KF.kontoWiederherstellungNeu(kaputt, f.id, totp(f.geheimnis))).rejects.toThrow(/EIO/);
    weiter(11 * 60);
    expect(await KF.kontoFaktorPruefen(laden(), f.id, f.codes[0])).toMatchObject({ ok: true });
    weiter();
    expect(await KF.kontoFaktorPruefen(laden(), f.id, totp(f.geheimnis))).toMatchObject({ ok: true, art: "totp" });
  });
});
