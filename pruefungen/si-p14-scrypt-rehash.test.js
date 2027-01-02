/* ==========================================================================
   SI-P14 — scrypt N=2^17 (131072) & transparentes Rehash ohne Epochenwechsel

   Prüft:
     1. Neue Passwort-Prüfwerte nutzen N = 131072, r = 8, p = 1 (OWASP).
     2. Ein aktives Konto mit echtem Alt-Prüfwert (N = 32768) kann sich anmelden;
        dabei wird der Prüfwert still auf N = 131072 angehoben, ohne `epoche`
        oder `passwortGeaendert` zu verändern (bestehende Sitzungen bleiben gültig).
     3. Ein falsches Passwort löst kein Rehash aus.
     4. `passwortPruefwertErneuern` verweigert CAS-Abweichung, ungültige Form
        und nicht aktive Konten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { randomBytes, scrypt as nodeScrypt } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

const PW_ALT = "sonnenuntergang ueber den feldern";
const PW_FALSCH = "falsches passwort fuer si p14";

async function altPruefwert(passwort, n = 32768) {
  const salz = randomBytes(16);
  const wert = await new Promise((resolve, reject) => {
    nodeScrypt(passwort.normalize("NFC"), salz, 32, { N: n, r: 8, p: 1, maxmem: 128 * n * 8 * 2 },
      (err, buf) => (err ? reject(err) : resolve(buf)));
  });
  return `s1$${n}$8$1$${salz.toString("base64")}$${wert.toString("base64")}`;
}

describe("SI-P14: scrypt N=131072 und transparentes Rehash", () => {
  let wurzel, store, P, A, AN, AS;
  const altPfeffer = process.env.CENTRIC_PFEFFER;
  const altDaten = process.env.CENTRIC_DATEN;
  const altZustand = process.env.CENTRIC_ZUSTAND;
  const altAblage = process.env.CENTRIC_ABLAGE;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "si-p14-"));
    process.env.CENTRIC_DATEN = path.join(wurzel, "data");
    process.env.CENTRIC_ZUSTAND = path.join(wurzel, "zustand");
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "si-p14-test-pfeffer-0123456789abcdef";
    const ablage = await import("../server/lib/ablage.mjs");
    store = ablage.getStore({ name: "centric", consistency: "strong" });
    P = await import("../server/lib/passwoerter.mjs");
    A = await import("../server/lib/accounts.mjs");
    AN = await import("../server/lib/accountanmeldung.mjs");
    AS = await import("../server/lib/accountsitzungen.mjs");
  }, 30000);

  afterAll(async () => {
    if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER;
    else process.env.CENTRIC_PFEFFER = altPfeffer;
    if (altDaten === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = altDaten;
    if (altZustand === undefined) delete process.env.CENTRIC_ZUSTAND;
    else process.env.CENTRIC_ZUSTAND = altZustand;
    if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE;
    else process.env.CENTRIC_ABLAGE = altAblage;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("nutzt SCRYPT_KENNWERTE N=131072, r=8, p=1 für neue Ablagen", async () => {
    expect(P.SCRYPT_KENNWERTE).toEqual({ N: 131072, R: 8, P: 1, LAENGE: 32 });
    const h = await P.passwortAblegen(PW_ALT);
    expect(h.startsWith("s1$131072$8$1$")).toBe(true);
    expect(P.veraltet(h)).toBe(false);
  }, 30000);

  it("hebt ein Konto mit N=32768 bei erfolgreicher Anmeldung still auf N=131072 ohne Epochenwechsel", async () => {
    const email = "rehash-ok@beispiel.invalid";
    const alterHash = await altPruefwert(PW_ALT, 32768);
    const erst = await A.accountAnlegen(store, {
      email,
      status: "aktiv",
      passwort: alterHash,
      emailVerifiziertAm: "2026-12-01T10:00:00.000Z",
    });
    expect(erst.ok).toBe(true);
    const vor = await A.accountLesenPerId(store, erst.account.id);
    const altEpoche = vor.epoche;
    const altGeaendert = vor.passwortGeaendert;
    const alteSitzung = await AS.accountSitzungAnlegen({ accountId: vor.id, epoche: altEpoche });
    expect(alteSitzung.ok).toBe(true);

    // Falsches Passwort darf kein Rehash auslösen
    const fehl = await AN.anmelden(store, { email, passwort: PW_FALSCH });
    expect(fehl.ok).toBe(false);
    const nachFehl = await A.accountLesenPerId(store, vor.id);
    expect(nachFehl.passwort).toBe(alterHash);

    // Richtige Anmeldung löst Rehash auf N=131072 aus, Epoche & passwortGeaendert bleiben gleich
    const ok = await AN.anmelden(store, { email, passwort: PW_ALT });
    expect(ok.ok).toBe(true);
    const nach = await A.accountLesenPerId(store, vor.id);
    expect(nach.passwort).not.toBe(alterHash);
    expect(nach.passwort.startsWith("s1$131072$8$1$")).toBe(true);
    expect(P.veraltet(nach.passwort)).toBe(false);
    expect(await P.passwortPruefen(PW_ALT, nach.passwort)).toBe(true);
    expect(nach.epoche).toBe(altEpoche);
    expect(nach.passwortGeaendert).toBe(altGeaendert);

    // Vorherige Sitzung bleibt voll gültig
    const sitzCheck = await AN.sitzungPruefen(store, alteSitzung.token);
    expect(sitzCheck.ok).toBe(true);
  }, 60000);

  it("passwortPruefwertErneuern erzwingt CAS, Aktivstatus und gültige Form", async () => {
    const email = "rehash-cas@beispiel.invalid";
    const hash1 = await altPruefwert(PW_ALT, 32768);
    const hash2 = await P.passwortAblegen(PW_ALT);
    const angelegt = await A.accountAnlegen(store, {
      email,
      status: "aktiv",
      passwort: hash1,
      emailVerifiziertAm: "2026-12-01T10:00:00.000Z",
    });
    expect(angelegt.ok).toBe(true);
    const id = angelegt.account.id;

    expect((await A.passwortPruefwertErneuern(store, id, "s1$16384$8$1$AA==$BB==", hash2)).grund).toBe("geaendert");
    expect((await A.passwortPruefwertErneuern(store, id, hash1, "kein-hash")).grund).toBe("ungueltig");
    expect((await A.passwortPruefwertErneuern(store, id, hash1, hash1)).grund).toBe("unveraendert");

    const ok = await A.passwortPruefwertErneuern(store, id, hash1, hash2);
    expect(ok.ok).toBe(true);
    expect(ok.account.passwort).toBe(hash2);
    expect(ok.account.epoche).toBe(angelegt.account.epoche);

    // Zweiter Versuch mit altem Hash schlägt über CAS fehl
    expect((await A.passwortPruefwertErneuern(store, id, hash1, hash2)).grund).toBe("geaendert");

    // Gesperrtes Konto wird abgelehnt
    const gesperrtEmail = "rehash-locked@beispiel.invalid";
    const g = await A.accountAnlegen(store, {
      email: gesperrtEmail,
      status: "gesperrt",
      passwort: hash1,
      emailVerifiziertAm: "2026-12-01T10:00:00.000Z",
    });
    expect((await A.passwortPruefwertErneuern(store, g.account.id, hash1, hash2)).grund).toBe("unbekannt");
  }, 60000);
});
