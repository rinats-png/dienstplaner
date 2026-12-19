/* ==========================================================================
   W65 — Nacharbeit zu W62 und W63 nach dem Opus-Review (Koordinator 04.12.2026: dunkel integrieren, nicht aktivieren)
   1. Eigenkontakt im Freigabeweg, jetzt schon gebaut (Schalter CENTRIC_LOHN_FREIGABE_PERSON bleibt aus):
      (a) Freigabe abgelehnt, wenn die bestätigte Adresse oder ihre Domain zu einem Konto einer Leitung des Betriebs oder zur
          Vertragsadresse (`kontakt`) passt — bei allgemeinen Freemail-Domains nur die exakte Adresse;
      (b) Nachweis: zusätzlich zur Kontoadresse verpflichtend `ausweis` (Bezug ohne Ausweisnummer, ohne Adresse);
      (c) Konto und Adressbestätigung der Zielperson mindestens 30 Tage alt.
   2. NIEDRIG: `kw-…` als HMAC mit dem Pfeffer; `bezug` begrenzt (keine Adresse, keine Ziffernfolgen ≥ 6);
      die Ansicht zeigt für verfallene Vergaben keinen Kontakt.
   3. W63 NIEDRIG: geheimnis-anlegen.sh legt W ohne lesbare Ablage-Konfiguration nicht an (78); Handprobe nicht unter /tmp.
   4. Nur dokumentiert: A1 (Planer-Weg) offen, B8 (gleiche UID von Container und admin) Restrisiko.
   Echte Handler, Wegwerfablage, synthetische Daten (erfundene Namen, Adressen unter example.org bzw. erfundenen Domains).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { mkdirSync, writeFileSync, chmodSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { createHash, createHmac } from "node:crypto";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VERSION } from "../src/migration.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const PFEFFER = "pfeffer-w65-nur-zum-pruefen-0123456789";
const SCHALTER = ["CENTRIC_LOHN_FREIGABE_STANDARD_AB", "CENTRIC_LOHN_FREIGABE_PERSON"];
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, LP, K, ZF, BZ, AC, V, E;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w65-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w65-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  LP = await import("../server/lib/lohnfreigabe-person.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  AC = await import("../server/lib/accounts.mjs");
  V = await import("../server/lib/lohnfreigabe-vergabe.mjs");
  E = await import("../server/lib/lohnfreigabe-eigenkontakt.mjs");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { for (const k of SCHALTER) delete process.env[k]; process.env.CENTRIC_PFEFFER = PFEFFER; vi.setSystemTime(new Date(JETZT)); });

const ROLLEN = { l1: "leitung", p1: "planer", p2: "planer", a1: "mitarbeiter" };
function betrieb(extra = {}) {
  const m = A.leererMandant("W65 Lohnrecht (erfunden)", "pflege");
  const e1 = m.einheiten[0].id;
  m.id = "m1";
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "Vera", nachname: `Muster-${id.toUpperCase()}`,
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    wochenstunden: 39, geburtstag: "1985-01-01", angelegtAm: "2020-01-01T00:00:00.000Z" }));
  m.einstellungen = { ...m.einstellungen, lohnFreigabeStandard: { ab: "2027-02", eingefuehrtAm: "2026-12-01T09:00:00.000Z", von: "betreiber" } };
  m.nachrichten = [];
  return { ...m, ...extra };
}
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.65.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const zugangAnlegen = async (id, raum, { alterTage = 60 } = {}) => {
  nr += 1;
  const schluessel = `pruef-${raum}-${id}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    name: `V ${id.toUpperCase()}`, angelegt: new Date(Date.now() - alterTage * 86400000).toISOString() });
  const fid = BZ.rollenZweifaktorId(schluessel);
  await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(`g-${schluessel}`), fid), generation: 1,
    aktiviert: new Date(Date.now() - alterTage * 86400000).toISOString() });
  return schluessel;
};
const token = async (id, raum) => {
  const konto = await zugangAnlegen(id, raum);
  return (await sitzungAnlegen({ bestand: raum, name: `V ${id.toUpperCase()}`, rolle: ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    einheit: null, konto, zweifaktor: true }, 24 * 3600 * 1000)).token;
};
/** Konto (E-Mail-Login) mit aktiver Mitgliedschaft; `alterTage`: Anlage des Kontos, `bestaetigtVorTagen`: Adressbestätigung. */
const kontoMitAdresse = async (raum, person, email, { alterTage = 60, bestaetigtVorTagen = 45, rolle = ROLLEN[person] } = {}) => {
  vi.setSystemTime(new Date(Date.parse(JETZT) - alterTage * 86400000));
  const a = await AC.accountAnlegen(laden(), { email, status: "aktiv",
    emailVerifiziertAm: bestaetigtVorTagen === null ? null : new Date(Date.parse(JETZT) - bestaetigtVorTagen * 86400000).toISOString() });
  vi.setSystemTime(new Date(JETZT));
  expect(a.ok, JSON.stringify(a)).toBe(true);
  const mg = await AC.mitgliedschaftAnlegen(laden(), { accountId: a.account.id, raum, betrieb: 0, mandantId: "m1", person, rolle, status: "aktiv" });
  expect(mg.ok, JSON.stringify(mg)).toBe(true);
  return a.account.id;
};
const betreiberMitFaktor = async (raum) => {
  nr += 1;
  const schluessel = `pruef-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true }, 24 * 3600 * 1000)).token;
  return { t, code };
};
const an = () => { process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true"; process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02"; };
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const schreiben = async (raum, m) => { await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" }); };
const wartendeVergabe = async (raum, extra = {}) => {
  await schreiben(raum, betrieb(extra));
  const tL1 = await token("l1", raum);
  await zugangAnlegen("p1", raum);
  const r = await anfrage("/api/lohnfreigabe-recht", { token: tL1, rumpf: { personId: "p1", erteilen: true } });
  expect(r.status, r.roh).toBe(200);
  expect(r.ereignis.betreiberFreigabe).toBe("ausstehend");
  return { kennung: r.ereignis.kennung };
};
const ansicht = (t, rumpf) => anfrage("/api/lohnfreigabe-freigabeansicht", { token: t, rumpf: { mandantId: "m1", ...rumpf } });
const freigabe = (t, rumpf) => anfrage("/api/lohnfreigabe-betreiberfreigabe", { token: t, rumpf: { mandantId: "m1", ...rumpf } });
const BEZUG = "Rückfrage 10.04.2027 an die bestätigte Kontoadresse der Person, Antwort aus ihrem Konto";
const AUSWEIS = { art: "ausweis", bezug: "Personalausweis am 10.04.2027 per Videogespräch vorgezeigt, Lichtbild und Name passen" };
const voll = (kontakt) => ({ art: "kontoadresse", bezug: BEZUG, kontakt, ausweis: AUSWEIS });

describe("W65 1(a): Eigenkontakt unabhängig von Leitung und Vertragsadresse (rein)", () => {
  it("Firmendomain: gleiche Domain oder Subdomain einer Leitungsadresse sperrt; Freemail nur die exakte Adresse", () => {
    const leitung = ["chefin@pflege-w65.example", "inhaber@gmx.de"];
    expect(E.kontaktSperre("p1@pflege-w65.example", { leitung, vertrag: null })).toBe("leitung");
    expect(E.kontaktSperre("P1@Mail.Pflege-W65.example", { leitung, vertrag: null })).toBe("leitung");
    expect(E.kontaktSperre("p1-privat@gmx.de", { leitung, vertrag: null })).toBe(null);
    expect(E.kontaktSperre("inhaber@gmx.de", { leitung, vertrag: null })).toBe("leitung");
    expect(E.kontaktSperre("p1@anders-w65.example", { leitung, vertrag: null })).toBe(null);
    /* Vertragsadresse: dieselbe Regel */
    expect(E.kontaktSperre("p1@vertrag-w65.example", { leitung: [], vertrag: "buero@vertrag-w65.example" })).toBe("vertrag");
    expect(E.kontaktSperre("p1@web.de", { leitung: [], vertrag: "buero@web.de" })).toBe(null);
    expect(E.kontaktSperre("buero@web.de", { leitung: [], vertrag: " Buero@Web.de " })).toBe("vertrag");
    for (const d of ["gmail.com", "gmx.de", "web.de", "t-online.de", "outlook.com", "icloud.com", "posteo.de"]) expect(E.FREEMAIL_DOMAINS).toContain(d);
  });
});

describe("W65 2: Referenz kw-… als HMAC mit dem Pfeffer", () => {
  it("nicht mehr das ungesalzene SHA-256; anderer Pfeffer, andere Referenz; ohne Pfeffer keine Referenz (fail-closed)", () => {
    const k = `lf-${"1".repeat(24)}`;
    const a = E.kontaktBezug(k, "x@example.org");
    expect(a).toMatch(/^kw-[0-9a-f]{24}$/);
    const alt = `kw-${createHash("sha256").update(`lohnfreigabe-kontakt|${k}|x@example.org`).digest("hex").slice(0, 24)}`;
    expect(a).not.toBe(alt);
    expect(a).toBe(`kw-${createHmac("sha256", PFEFFER).update(`lohnfreigabe-kontakt|${k}|x@example.org`).digest("hex").slice(0, 24)}`);
    process.env.CENTRIC_PFEFFER = "anderer-pfeffer-w65-0123456789";
    expect(E.kontaktBezug(k, "x@example.org")).not.toBe(a);
    delete process.env.CENTRIC_PFEFFER;
    expect(E.kontaktBezug(k, "x@example.org")).toBe(null);
  });
});

describe("W65 1(b) und 2: Nachweis — Kontoadresse und Ausweis, Bezug begrenzt", () => {
  const k = `lf-${"2".repeat(24)}`, kw = `kw-${"3".repeat(24)}`;
  const rumpf = (nachweis) => V.betreiberFreigabeRumpf({ kennung: k, entscheidung: "freigeben", nachweis });
  it("vollständig: kein Fehler; ohne Ausweis, Ausweis ohne Bezug oder als Hauptart: 422", () => {
    expect(rumpf(voll(kw))).toBe(null);
    for (const n of [{ art: "kontoadresse", bezug: BEZUG, kontakt: kw }, { ...voll(kw), ausweis: { art: "ausweis" } },
      { ...voll(kw), ausweis: { art: "kontoadresse", bezug: AUSWEIS.bezug } }, { ...voll(kw), ausweis: { ...AUSWEIS, nummer: "x" } },
      { ...voll(kw), art: "ausweis" }]) {
      const f = rumpf(n);
      expect(f, JSON.stringify(n)).toMatchObject({ status: 422, code: "EINZELRECHT_NACHWEIS" });
    }
  });
  it("Bezug: keine Adresse, keine Ziffernfolgen ab 6, keine Ausweisnummer, keine Anschrift, höchstens 200 Zeichen", () => {
    const schlecht = ["Rückfrage an p1@example.org beantwortet", "Rückruf unter 0171 2345678 erreicht", "Rückruf 0171/2345678 erreicht",
      "Ausweis Nr. L01X00T47 geprüft am 10.04.", "Ausweis vorgelegt, wohnhaft Musterstraße 12", "Ausweis vorgelegt, 12345 Musterstadt",
      "siehe https://beispiel.invalid/x", `Rückfrage ${"x".repeat(200)}`, "Rückfrage\nzweite Zeile"];
    for (const b of schlecht) {
      expect(E.bezugFehler(b), b).toBeTruthy();
      expect(rumpf({ ...voll(kw), bezug: b }), b).toMatchObject({ status: 422 });
      expect(rumpf({ ...voll(kw), ausweis: { art: "ausweis", bezug: b } }), b).toMatchObject({ status: 422 });
    }
    for (const b of [BEZUG, AUSWEIS.bezug, "Videogespräch 10.04.2027, 14:30 Uhr, Ausweis gesehen"]) expect(E.bezugFehler(b), b).toBe(null);
  });
});

describe("W65 HTTP: Freigabeweg mit Unabhängigkeit, Alter und Ausweis", { timeout: 240000 }, () => {
  it("Adresse auf der Domain einer Leitung: Ansicht zeigt sie gesperrt, Freigabe 409 EINZELRECHT_KONTAKT_LEITUNG", async () => {
    an();
    const raum = "w65-leitung";
    const { kennung } = await wartendeVergabe(raum);
    await kontoMitAdresse(raum, "l1", "chefin@pflege-w65.example", { bestaetigtVorTagen: null });   // auch unbestätigt zählt
    await kontoMitAdresse(raum, "p1", "p1@pflege-w65.example");
    const { t, code } = await betreiberMitFaktor(raum);
    const a = await ansicht(t, { kennung, zweifaktor: code() });
    expect(a.status, a.roh).toBe(200);
    expect(a.kontakte).toEqual([{ art: "mail", adresse: "p1@pflege-w65.example", kontakt: expect.stringMatching(/^kw-/), sperre: "leitung" }]);
    const f = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: voll(a.kontakte[0].kontakt) });
    expect(f.status, f.roh).toBe(409);
    expect(f.code).toBe("EINZELRECHT_KONTAKT_LEITUNG");
    expect(LP.einzelrechtStand(await mandant(raum), "p1", "2027-04-10")).toBe("wartet");
  });

  it("Vertragsadresse (kontakt) auf derselben Domain: 409 EINZELRECHT_KONTAKT_VERTRAG; Freemail-Nachbar nicht gesperrt", async () => {
    an();
    const raum = "w65-vertrag";
    const { kennung } = await wartendeVergabe(raum, { kontakt: "buero@vertrag-w65.example" });
    await kontoMitAdresse(raum, "p1", "p1@vertrag-w65.example");
    await kontoMitAdresse(raum, "l1", "chefin-w65@gmx.de");
    await kontoMitAdresse(raum, "p1", "p1-w65@gmx.de");
    const { t, code } = await betreiberMitFaktor(raum);
    const a = await ansicht(t, { kennung, zweifaktor: code() });
    const nach = Object.fromEntries(a.kontakte.map((x) => [x.adresse, x]));
    expect(nach["p1@vertrag-w65.example"].sperre).toBe("vertrag");
    expect(nach["p1-w65@gmx.de"].sperre).toBeUndefined();
    const f = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: voll(nach["p1@vertrag-w65.example"].kontakt) });
    expect(f.code, f.roh).toBe("EINZELRECHT_KONTAKT_VERTRAG");
    const ok = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: voll(nach["p1-w65@gmx.de"].kontakt) });
    expect(ok.status, ok.roh).toBe(200);
    const bf = (await mandant(raum)).personen.find((p) => p.id === "p1").lohnfreigabe.betreiberFreigabe;
    expect(bf.nachweis).toEqual(voll(nach["p1-w65@gmx.de"].kontakt));
    expect(JSON.stringify(bf)).not.toContain("gmx.de");
  });

  it("Konto oder Adressbestätigung jünger als 30 Tage: gesperrt (jung), Freigabe 409 EINZELRECHT_KONTAKT_JUNG", async () => {
    an();
    for (const alter of [[1, { alterTage: 10, bestaetigtVorTagen: 10 }], [2, { alterTage: 90, bestaetigtVorTagen: 29 }]]) {
      const raum = `w65-jung-${alter[0]}`;
      const { kennung } = await wartendeVergabe(raum);
      await kontoMitAdresse(raum, "p1", `p1-jung-${alter[0]}@example.org`, alter[1]);
      const { t, code } = await betreiberMitFaktor(raum);
      const a = await ansicht(t, { kennung, zweifaktor: code() });
      expect(a.kontakte[0].sperre, raum).toBe("jung");
      const f = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: voll(a.kontakte[0].kontakt) });
      expect(f.code, f.roh).toBe("EINZELRECHT_KONTAKT_JUNG");
    }
  });

  it("ohne Ausweis-Nachweis keine Freigabe (422) — auch mit gültigem, altem, unabhängigem Kontakt", async () => {
    an();
    const raum = "w65-ausweis";
    const { kennung } = await wartendeVergabe(raum);
    await kontoMitAdresse(raum, "p1", "p1-ausweis@example.org");
    const { t, code } = await betreiberMitFaktor(raum);
    const a = await ansicht(t, { kennung, zweifaktor: code() });
    expect(a.kontakte[0].sperre).toBeUndefined();
    const f = await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(),
      nachweis: { art: "kontoadresse", bezug: BEZUG, kontakt: a.kontakte[0].kontakt } });
    expect(f.status).toBe(422);
    expect(f.code).toBe("EINZELRECHT_NACHWEIS");
    expect((await freigabe(t, { kennung, entscheidung: "freigeben", zweifaktor: code(), nachweis: voll(a.kontakte[0].kontakt) })).status).toBe(200);
  });

  it("verfallene Vergabe: die Ansicht zeigt weder Kontakt noch Namen (409); erledigte Vergabe 404", async () => {
    an();
    const raum = "w65-verfallen";
    const { kennung } = await wartendeVergabe(raum);
    await kontoMitAdresse(raum, "p1", "p1-verfallen@example.org");
    /* 31 Tage später (die Uhr des Faktors läuft ab dort weiter) */
    vi.setSystemTime(new Date(Date.parse(JETZT) + 31 * 86400000));
    const { t, code } = await betreiberMitFaktor(raum);
    const a = await ansicht(t, { kennung, zweifaktor: code() });
    expect(a.status, a.roh).toBe(409);
    expect(a.code).toBe("EINZELRECHT_FREIGABE_VERFALLEN");
    expect(a.kontakte).toBeUndefined();
    expect(a.roh).not.toContain("p1-verfallen@example.org");
    expect(a.roh).not.toContain("Muster-P1");
    expect((await freigabe(t, { kennung, entscheidung: "ablehnen", zweifaktor: code() })).status).toBe(200);
    const weg = await ansicht(t, { kennung, zweifaktor: code() });
    expect(weg.status).toBe(404);
    expect(weg.roh).not.toContain("p1-verfallen@example.org");
  });

  /* W69-Befund (Browser-E2E e2e/dunkel-flaechen.spec.mjs, frischer Server): Ohne vorher geladenes Widerrufbuch lieferte
     einzelrechtStand „fehlt“ statt „verfallen“ — die Ansicht zeigte Namen und Kontakt der verfallenen Vergabe (200). */
  it("W69: nach einem Neustart (Widerrufbuch noch nicht geladen) bleibt die verfallene Vergabe 409 ohne Namen und Kontakt", async () => {
    an();
    const raum = "w69-verfallen-neustart";
    const { kennung } = await wartendeVergabe(raum);
    await kontoMitAdresse(raum, "p1", "p1-neustart@example.org");
    vi.setSystemTime(new Date(Date.parse(JETZT) + 31 * 86400000));
    const { t, code } = await betreiberMitFaktor(raum);
    (await import("../server/lib/lohnfreigabe-zugang.mjs")).widerrufbuchVergessen();   // wie ein Neustart
    const a = await ansicht(t, { kennung, zweifaktor: code() });
    expect(a.status, a.roh).toBe(409);
    expect(a.code).toBe("EINZELRECHT_FREIGABE_VERFALLEN");
    expect(a.roh).not.toContain("p1-neustart@example.org");
    expect(a.roh).not.toContain("Muster-P1");
  });

  it("Schalter aus: kein Weg (404) — dunkel integriert", async () => {
    const raum = "w65-aus";
    await schreiben(raum, betrieb());
    const { t, code } = await betreiberMitFaktor(raum);
    expect((await ansicht(t, { kennung: `lf-${"9".repeat(24)}`, zweifaktor: code() })).status).toBe(404);
    expect((await freigabe(t, { kennung: `lf-${"9".repeat(24)}`, entscheidung: "freigeben", zweifaktor: code(), nachweis: voll(`kw-${"9".repeat(24)}`) })).status).toBe(404);
  });
});

/* ---------------------------------- W63 ---------------------------------- */

const GEHEIMNIS = path.join(WURZEL, "deploy", "sicherung", "geheimnis-anlegen.sh");
const SCRIPT_DA = spawnSync("bash", ["-c", "command -v script"]).status === 0;
const W40 = "Wq7".repeat(13) + "Z";
const K40 = "Kx4".repeat(13) + "Y";
const geheimnis = (h, args, eingabe) => {
  const r = spawnSync("bash", ["-c", '(sleep 0.4; printf "%s" "$EINGABE") | script -qec "$BEFEHL" /dev/null'], {
    encoding: "utf8", timeout: 20000,
    env: { PATH: process.env.PATH, HOME: h, TERM: "dumb", EINGABE: eingabe, BEFEHL: `bash ${GEHEIMNIS} ${args}` } });
  return { code: r.status, aus: `${r.stdout}${r.stderr}` };
};

describe.skipIf(!SCRIPT_DA)("W65 3: geheimnis-anlegen.sh — W nur mit lesbarer Ablage-Konfiguration", () => {
  // zeit-ok: echter Unterprozess (bash/script), die Uhr spielt keine Rolle
  const heim = (art) => {
    const h = path.join(wurzel, `heim-${art}-${nr++}`);
    const k = path.join(h, ".config", "centric-sicherung");
    mkdirSync(k, { recursive: true });
    chmodSync(k, 0o700);
    if (art === "ohne-pw") writeFileSync(path.join(k, "env"), "RESTIC_REPOSITORY=/x\n", { mode: 0o600 });
    if (art === "pw-fehlt") writeFileSync(path.join(k, "env"), "RESTIC_REPOSITORY=/x\nRESTIC_PASSWORD_FILE=~/.config/centric-sicherung/gibt-es-nicht\n", { mode: 0o600 });
    if (art === "unlesbar") { writeFileSync(path.join(k, "env"), "RESTIC_PASSWORD_FILE=~/.config/centric-sicherung/ablage-pw\n", { mode: 0o000 }); }
    return { h, k };
  };
  it.each([["keine"], ["ohne-pw"], ["pw-fehlt"], ["unlesbar"]])("Ablage-Konfiguration %s: Code 78, kein Prompt, W nicht angelegt", (art) => {
    if (art === "unlesbar" && process.getuid && process.getuid() === 0) return;   // root liest alles
    const { h, k } = heim(art);
    const r = geheimnis(h, "anlegen W", `${W40}\n`);
    expect(r.code, r.aus).toBe(78);
    expect(r.aus).toMatch(/Ablage-Konfiguration/);
    expect(r.aus).not.toMatch(/>>> JETZT/);
    expect(existsSync(path.join(k, "widerrufbuch-restic-passwort"))).toBe(false);
  });
  it("K braucht die Ablage-Konfiguration nicht (unverändert)", () => {
    const { h, k } = heim("keine");
    const r = geheimnis(h, "anlegen K", `${K40}\n`);
    expect(r.code, r.aus).toBe(0);
    expect(readdirSync(k)).toEqual(["kopien.schluessel"]);
  });
});

describe("W65 3 und 4: Dokumentation", () => {
  const sicherung = readFileSync(path.join(WURZEL, "docs", "BETRIEB-SICHERUNG.md"), "utf8");
  const handbuch = readFileSync(path.join(WURZEL, "docs", "BETRIEBSHANDBUCH.md"), "utf8");
  it("Handprobe der Widerrufbuch-Sicherung in mktemp -d ~/sicherung/…, nicht unter /tmp, mit Warnung zu --target", () => {
    expect(sicherung).not.toContain("/tmp/wb-probe");
    expect(sicherung).toMatch(/mktemp -d ~\/sicherung\/wb-probe\.XXXXXX/);
    expect(sicherung).toMatch(/--target[^\n]*(nie|niemals)[^\n]*\/zustand|--target[^\n]*leer/i);
  });
  it("Handbuch: A1 (Weg zum Eigenkontakt für Planer) offen, B8 (gleiche UID von Container und admin) als Restrisiko", () => {
    expect(handbuch).toMatch(/A1[^\n]*offen[^\n]*Betreiberentscheidung/);
    expect(sicherung).toMatch(/B8[^\n]*Restrisiko/);
    expect(handbuch).toMatch(/EINZELRECHT_KONTAKT_LEITUNG/);
    expect(handbuch).toMatch(/EINZELRECHT_KONTAKT_JUNG/);
    expect(handbuch).toMatch(/Freemail/);
  });
});
