/* ==========================================================================
   ZWEITE LEITUNG MIT E-MAIL-KONTO (Betreiberentscheidung 12.12.2026, Nachtrag)

   Echte Handler (einladung.mjs, daten.mjs), Wegwerfablage, erfundene Daten.

     1. Eine Leitung mit E-Mail-Konto zählt als weitere Leitung und kann zustimmen —
        mit Adresse, Passwort und frischem Code aus der App, unter der Anmeldebremse.
     2. Dieselbe Person zweimal (Code und Konto, zwei Konten, gleiche Personalnummer)
        erfüllt das Vier-Augen-Prinzip nicht, weder auf Seiten der handelnden noch
        der eingeladenen Person.
     3. Einpersonenbetrieb: bisheriger Weg bleibt (keine neue Aussperrung).
     4. Entfällt die Zustimmung, steht das mit Grund an der Einladung und am Zugang.
     Dazu: entzogene, gesperrte, nie benutzte, faktorlose Konten, Konto in einem
     anderen Betrieb, Demo, ausgeschiedene Person; Eigensperre.

   Aufruf: npx vitest run pruefungen/zugang-zweite-leitung-konto.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { alleKlaeren } from "./identitaet-alle-klaeren.mjs";

vi.setConfig({ testTimeout: 60000, hookTimeout: 120000 });

const WIRT = "127.0.0.1:3000";
const RAUM = "zweite-leitung-konto";
const PW = "Ein-langes-Passwort-2026!";
let wurzel, laden, daten, einladung, K, CODES, SCHUTZ, A, KF, ES, L, B;
let nr = 0;
let jetzt = Date.UTC(2026, 10, 10, 9, 0, 15);
const weiter = (s = 30) => { jetzt += s * 1000; vi.setSystemTime(jetzt); };
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));

let ohneKlaerung = false;
const anfrage = async (handler, pfad, rumpf, token) => {
  /* Variante A: Identitäten geklärt wie durch den Betreiber (Prüfhilfe); die Klärung prüft identitaetsklaerung.test.js. */
  if (pfad === "/api/einladung" && !ohneKlaerung) await alleKlaeren(RAUM);
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
    "x-forwarded-for": `10.67.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf,
    body: JSON.stringify(rumpf || {}) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

/* Personen: Leitung, außer den Planungen p, y, q. a2 hat dieselbe Personalnummer wie a (dieselbe Person). z ist ausgeschieden. */
const ROLLE = { p: "planer", y: "planer", q: "planer", t4: "planer" };
const NUMMER = { a2: "PN-a" };
const person = (id) => ({ id, vorname: "V", nachname: `N${id}`, rolle: ROLLE[id] || "leitung", bereich: "e1",
  status: "aktiv", personalnummer: NUMMER[id] || `PN-${id}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...(id === "z" ? { austritt: "2026-01-31" } : {}) });
const betrieb = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv", einheiten: [{ id: "e1" }],
  standorte: [], dienstarten: [{ id: "F", name: "F" }], personen: personen.map(person),
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });

/* Code-Zugänge. m1: a (Leitung), p (Planung, Ziel). m2: x (Leitung), y (Planung, Ziel), dz (Demo-Leitung).
   m3: d (Leitung), q (Planung, Ziel) — für die Bremse. */
const Z = {
  a: { person: "a", betrieb: 0, mandantId: "m1" }, p: { person: "p", betrieb: 0, mandantId: "m1" },
  x: { person: "x", betrieb: 1, mandantId: "m2" }, y: { person: "y", betrieb: 1, mandantId: "m2" },
  d: { person: "d", betrieb: 2, mandantId: "m3" }, q: { person: "q", betrieb: 2, mandantId: "m3" },
  /* m4: l4 (Code-Leitung), t4 (Planung, Ziel); k4 und g4 Leitungen mit Konto — Umgehung durch Entziehen/Sperren. */
  l4: { person: "l4", betrieb: 3, mandantId: "m4" }, t4: { person: "t4", betrieb: 3, mandantId: "m4" },
};
const F = {};
/* E-Mail-Konten: Name → { id, email, geheimnis } */
const KO = {};

async function einrichten(name) {
  const code = Z[name].code;
  const b = await anfrage(daten, "/api/anmelden", { zugangscode: code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anfrage(daten, "/api/anmelden",
    { zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  F[name] = b.geheimnis;
}
async function angemeldet(name) {
  weiter();
  const a = await anfrage(daten, "/api/anmelden", { zugangscode: Z[name].code, zweifaktor: totp(F[name]) });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
}
async function sperren(token, name) {
  const r = await anfrage(daten, "/api/zugang-sperren",
    { kennung: CODES.ablageSchluessel(Z[name].code).slice(-8) }, token);
  expect(r.status, r.roh).toBe(200);
}
async function einladen(token, ausstellerin, personId, zweite) {
  weiter();
  return anfrage(einladung, "/api/einladung", { personId, bestaetigung: { zweifaktor: totp(F[ausstellerin]) },
    ...(zweite ? { zweiteLeitung: zweite } : {}) }, token);
}

/** Ein E-Mail-Konto mit Mitgliedschaft; Wahl: faktor, angemeldet, mandantId, betrieb, person. */
async function konto(name, { person, mandantId = "m1", betrieb: bi = 0, faktor = true, angemeldet = true,
  status = "aktiv" } = {}) {
  const s = laden();
  const email = `${name}@example.invalid`;
  const a = await A.accountAnlegen(s, { email, status, passwort: await PWM.passwortAblegen(PW),
    emailVerifiziertAm: "2026-01-01T00:00:00.000Z" });
  expect(a.ok, JSON.stringify(a)).toBe(true);
  const id = a.account.id;
  const m = await A.mitgliedschaftAnlegen(s, { accountId: id, raum: RAUM, betrieb: bi, mandantId, rolle: "leitung",
    person, status: "aktiv" });
  expect(m.ok, JSON.stringify(m)).toBe(true);
  let geheimnis = null;
  if (faktor) {
    const b = await KF.kontoFaktorBeginnen(s, id);
    expect(b.ok, JSON.stringify(b)).toBe(true);
    const f = await KF.kontoFaktorBestaetigen(s, id, totp(b.geheimnis));
    expect(f.ok, JSON.stringify(f)).toBe(true);
    geheimnis = b.geheimnis;
  }
  if (angemeldet) await A.anmeldungVermerken(s, id);
  KO[name] = { id, email, geheimnis };
  return KO[name];
}
const perKonto = (name, { passwort = PW, code } = {}) => {
  weiter();
  return { email: KO[name].email, passwort, zweifaktor: code ?? totp(KO[name].geheimnis) };
};
let PWM;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(jetzt);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-zlk-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-zweite-leitung-konto-0123456789ab";
  delete process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCHUTZ = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.WEITERE["anmelden-konto"] = { ...SCHUTZ.WEITERE["anmelden-konto"], ziel: { versuche: 100000, fenster: 300 },
    gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  SCHUTZ.NOTGRENZEN["anmelden-konto"] = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  A = await import("../server/lib/accounts.mjs");
  KF = await import("../server/lib/kontofaktor.mjs");
  ES = await import("../server/lib/eigensperre.mjs");
  L = await import("../server/lib/einladungen.mjs");
  PWM = await import("../server/lib/passwoerter.mjs");
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, stand: 1, session: null,
    mandanten: [betrieb("m1", ["a", "a2", "b", "c", "p"]), betrieb("m2", ["x", "y", "e", "g", "h", "i", "j", "z", "dz"]),
      betrieb("m3", ["d", "k", "q"]), betrieb("m4", ["l4", "k4", "g4", "t4"])] }, { durch: "Pruefung" });
  let i = 0;
  for (const [name, z] of Object.entries(Z)) {
    i += 1;
    z.code = `ZK${i}0-PRUE-000${i}`;
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z.code), { name: "Test", bestand: RAUM,
      rolle: ROLLE[name] || "leitung", person: z.person, betrieb: z.betrieb, mandantId: z.mandantId, demo: false,
      angelegt: "2026-01-01T00:00:00.000Z" });
  }
  for (const name of ["a", "p", "x", "y", "d", "q", "l4", "t4"]) await einrichten(name);
  /* Demo-Leitung in m2 mit Faktorvermerk: zählt nie. */
  await K.kontoSchreiben(laden(), CODES.ablageSchluessel("ZKD0-DEMO-0001"), { name: "Demo", bestand: RAUM,
    rolle: "leitung", person: "dz", betrieb: 1, mandantId: "m2", demo: true, zweiterFaktor: true, angemeldetAm: "2026-01-02" });
  /* m1: b ist eine echte zweite Leitung mit Konto; aa gehört der handelnden Person a, a2k ihrer zweiten Kennung
     (gleiche Personalnummer), pk der eingeladenen Person p. */
  await konto("b", { person: "b" });
  await konto("aa", { person: "a" });
  await konto("a2k", { person: "a2" });
  await konto("pk", { person: "p" });
  /* m2: lauter Konten, die nicht zählen dürfen. Entzogen/gesperrt ohne Faktor: hätten nie zählen können, halten also
     nichts fest; das entzogene Konto der ausgeschiedenen Person z ebenso wenig. */
  await konto("nie", { person: "e", mandantId: "m2", betrieb: 1, angemeldet: false });
  await konto("ohnefaktor", { person: "g", mandantId: "m2", betrieb: 1, faktor: false });
  await konto("entzogen", { person: "h", mandantId: "m2", betrieb: 1, faktor: false });
  await A.mitgliedschaftEntziehen(laden(), KO.entzogen.id, RAUM);
  await konto("gesperrt", { person: "i", mandantId: "m2", betrieb: 1, faktor: false });
  await A.accountSperren(laden(), KO.gesperrt.id);
  await konto("ausgeschieden", { person: "z", mandantId: "m2", betrieb: 1 });
  await A.mitgliedschaftEntziehen(laden(), KO.ausgeschieden.id, RAUM);
  /* m4 */
  await konto("k4", { person: "k4", mandantId: "m4", betrieb: 3 });
  await konto("g4", { person: "g4", mandantId: "m4", betrieb: 3 });
  /* m3: k mit Konto (Bremse). */
  await konto("k", { person: "k", mandantId: "m3", betrieb: 2 });
});
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("1. Leitung mit E-Mail-Konto als zweite Leitung (m1)", () => {
  it("ein nutzbares Konto zählt: ohne Zustimmung keine Einladung (vorher: Einpersonenweg)", async () => {
    const t = await angemeldet("a");
    await sperren(t, "p");
    const r = await einladen(t, "a", "p");
    expect(r.status, r.roh).toBe(403);
    expect(r.zweiteLeitung).toBe("erforderlich");
    expect(r.fehler).toContain("E-Mail-Konto");
  });

  it("falsches Passwort, falscher oder Wiederherstellungscode, fremde Adresse: nicht angenommen", async () => {
    const t = await angemeldet("a");
    for (const zweite of [perKonto("b", { passwort: "falsch-falsch-falsch" }), perKonto("b", { code: "000000" }),
      perKonto("b", { code: "ABCD-EFGH" }), { email: "niemand@example.invalid", passwort: PW, zweifaktor: "123456" }]) {
      const r = await einladen(t, "a", "p", zweite);
      expect(r.status, r.roh).toBe(403);
      expect(r.einladung).toBeUndefined();
    }
  });

  it("Variante A: E-Mail-Konto einer ungeklärten Leitung stimmt mit richtigen Angaben zu — zählt nicht", async () => {
    const t = await angemeldet("a");
    await alleKlaeren(RAUM);
    const IK = await import("../server/lib/identitaetsklaerung.mjs");
    const BS = await import("../server/lib/bestand.mjs");
    const bestand = (await BS.bestandLesenStreng(laden(), RAUM, { merken: false })).bestand;
    const m1 = bestand.mandanten.find((x) => x.id === "m1");
    expect((await IK.klaerungZuruecknehmen(laden(), { raum: RAUM, m: m1, person: "b", von: "pruefung" })).ok).toBe(true);
    ohneKlaerung = true;
    try {
      /* Keine andere geklärte Leitung: Absage vorab mit Klartext, bevor Angaben geprüft werden. */
      const vorab = await einladen(t, "a", "p", perKonto("b"));
      expect(vorab.status, vorab.roh).toBe(403);
      expect(vorab.zweiteLeitung).toBe("klaerung");
      expect(vorab.fehler).toContain("V Nb (Bestätigung vom Betreiber zurückgenommen)");
      expect(vorab.einladung).toBeUndefined();
      /* Mit einer weiteren, geklärten Konto-Leitung (c): b stimmt mit richtigen Angaben zu — zählt trotzdem nicht. */
      await konto("c", { person: "c" });
      ohneKlaerung = false; await alleKlaeren(RAUM); ohneKlaerung = true;
      await IK.klaerungZuruecknehmen(laden(), { raum: RAUM, m: m1, person: "b", von: "pruefung" });
      const r = await einladen(t, "a", "p", perKonto("b"));
      expect(r.status, r.roh).toBe(403);
      expect(r.zweiteLeitung).toBe("klaerung");
      expect(r.fehler).toContain("deren Identität der Betreiber (noch) nicht bestätigt hat");
      expect(r.einladung).toBeUndefined();
      /* Die geklärte Leitung c kann zustimmen. */
      const ok = await einladen(t, "a", "p", perKonto("c"));
      expect(ok.status, ok.roh).toBe(200);
    } finally {
      ohneKlaerung = false;
      await A.mitgliedschaftEntziehen(laden(), KO.c.id, RAUM).catch(() => {});
    }
    weiter(60);
  });

  it("mit Adresse, Passwort und Code aus der App entsteht die Einladung; am Vorgang steht die Zustimmung", async () => {
    const t = await angemeldet("a");
    const zustimmung = perKonto("b");
    const r = await einladen(t, "a", "p", zustimmung);
    expect(r.status, r.roh).toBe(200);
    expect(r.ohneZweiteLeitung).toBeUndefined();
    weiter();
    const l = await anfrage(einladung, "/api/einladung/liste", {}, t);
    expect(l.einladungen.find((x) => x.id === r.id).zweiteLeitung).toEqual({ stand: "bestaetigt" });
    /* Derselbe Code aus der App gilt nicht zweimal (im selben Zeitfenster). */
    /* Ohne eigenen Code: die Anmeldung von a mit Faktor ist jünger als fünf Minuten (frische Bestätigung). */
    jetzt -= 30_000; vi.setSystemTime(jetzt);
    const zwei = await anfrage(einladung, "/api/einladung", { personId: "p", zweiteLeitung: zustimmung }, t);
    expect(zwei.status, zwei.roh).toBe(403);
    expect(zwei.fehler).toContain("Zustimmung der weiteren Leitung wurde nicht angenommen");
    weiter(60);
  });

  it("der Rumpf kann keinen Vermerk setzen", async () => {
    const t = await angemeldet("a");
    weiter();
    const r = await anfrage(einladung, "/api/einladung", { personId: "p", bestaetigung: { zweifaktor: totp(F.a) },
      zweiteLeitung: { stand: "entfallen" }, ohneZweiteLeitung: true }, t);
    expect(r.status, r.roh).toBe(403);
  });
});

describe("2. Dieselbe Person zweimal", () => {
  it("Konto der handelnden Person, ihrer zweiten Kennung (gleiche Personalnummer) und der eingeladenen Person: nein", async () => {
    const t = await angemeldet("a");
    for (const name of ["aa", "a2k", "pk"]) {
      const r = await einladen(t, "a", "p", perKonto(name));
      expect(r.status, `${name}: ${r.roh}`).toBe(403);
      expect(r.zweiteLeitung).toBe("erforderlich");
      expect(r.einladung).toBeUndefined();
    }
  });

  it("handelt die Leitung mit ihrem Konto, stimmt dasselbe Konto nicht zu; ihr eigener Code auch nicht", async () => {
    const s = laden();
    const { bestand } = await B.bestandLesenStreng(s, RAUM);
    const sitzung = { rolle: "leitung", person: "b", bestand: RAUM, betrieb: 0, mandantId: "m1",
      herkunft: { accountId: KO.b.id } };
    weiter();
    const r = await L.einladungAusstellen(s, { sitzung, bestand, personId: "p", zweiteLeitung: perKonto("b"), k: "probe" });
    expect(r.ok, JSON.stringify(r)).toBe(false);
    expect(r.status).toBe(403);
    /* Mit der Kontoleitung b handelnd ist a (Code) die weitere Leitung — das bleibt möglich. */
    weiter();
    const ok = await L.einladungAusstellen(s, { sitzung, bestand, personId: "p",
      zweiteLeitung: { zugangscode: Z.a.code, zweifaktor: totp(F.a) }, k: "probe" });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
  });
});

describe("3. und 4. Betrieb ohne nutzbare weitere Leitung (m2), Sichtbarkeit", () => {
  it("nie benutzt, ohne Faktor, entzogen, gesperrt, ausgeschieden, Demo: zählt nicht — bisheriger Weg mit Grund", async () => {
    const t = await angemeldet("x");
    await sperren(t, "y");
    const r = await einladen(t, "x", "y");
    expect(r.status, r.roh).toBe(200);
    expect(r.ohneZweiteLeitung).toBe(true);
    expect(r.ohneZweiteLeitungGrund).toBe(L.GRUND_KEINE_WEITERE);
    weiter();
    const l = await anfrage(einladung, "/api/einladung/liste", {}, t);
    expect(l.einladungen.find((x) => x.id === r.id).zweiteLeitung)
      .toEqual({ stand: "entfallen", grund: L.GRUND_KEINE_WEITERE });
    /* Auch am entstandenen Zugang. */
    const z = await anfrage(einladung, "/api/einladung/annehmen", { einladung: r.einladung });
    expect(z.status, z.roh).toBe(200);
    const k = await K.kontoLesenStreng(laden(), CODES.ablageSchluessel(z.zugangscode));
    expect(k.einladung.zweiteLeitung).toEqual({ stand: "entfallen", grund: L.GRUND_KEINE_WEITERE });
    Z.y.code = z.zugangscode;
    await einrichten("y");
  });

  it("Konto eines anderen Betriebs desselben Raums zählt nicht und stimmt nicht zu", async () => {
    const t = await angemeldet("x");
    await sperren(t, "y");
    const r = await einladen(t, "x", "y", perKonto("b"));
    /* b gehört zu m1: in m2 keine weitere Leitung — Einpersonenweg, die Angaben bleiben ohne Wirkung. */
    expect(r.status, r.roh).toBe(200);
    expect(r.ohneZweiteLeitung).toBe(true);
    const z = await anfrage(einladung, "/api/einladung/annehmen", { einladung: r.einladung });
    Z.y.code = z.zugangscode;
    await einrichten("y");
  });

  it("nach der ersten Anmeldung zählt das Konto und muss zustimmen", async () => {
    await A.anmeldungVermerken(laden(), KO.nie.id);
    const t = await angemeldet("x");
    await sperren(t, "y");
    const ohne = await einladen(t, "x", "y");
    expect(ohne.status, ohne.roh).toBe(403);
    const mit = await einladen(t, "x", "y", perKonto("nie"));
    expect(mit.status, mit.roh).toBe(200);
  });
});

describe("Umgehung: Konto einer anderen aktiven Leitung entziehen oder sperren (m4)", () => {
  it("entzogen bzw. gesperrt hält die Pflicht fest; zustimmen kann es nicht", async () => {
    const t = await angemeldet("l4");
    await sperren(t, "t4");
    const vorher = await einladen(t, "l4", "t4");
    expect(vorher.status, vorher.roh).toBe(403);
    await A.mitgliedschaftEntziehen(laden(), KO.k4.id, RAUM);
    await A.accountSperren(laden(), KO.g4.id);
    const nachher = await einladen(t, "l4", "t4");
    expect(nachher.status, nachher.roh).toBe(403);
    expect(nachher.zweiteLeitung).toBe("erforderlich");
    for (const name of ["k4", "g4"]) {
      const r = await einladen(t, "l4", "t4", perKonto(name));
      expect(r.status, `${name}: ${r.roh}`).toBe(403);
      expect(r.einladung).toBeUndefined();
    }
  });
});

describe("Keine Auskunft über Adressen", () => {
  it("unbekannte Adresse und falsches Passwort: dieselbe Antwort", async () => {
    const t = await angemeldet("a");
    const unbekannt = await einladen(t, "a", "p", { email: "gibt-es-nicht@example.invalid", passwort: PW, zweifaktor: "123456" });
    const falsch = await einladen(t, "a", "p", perKonto("b", { passwort: "falsch-falsch-falsch" }));
    expect(unbekannt.status).toBe(falsch.status);
    expect(unbekannt.fehler).toBe(falsch.fehler);
    expect(unbekannt.zweiteLeitung).toBe(falsch.zweiteLeitung);
  });
});

describe("Anmeldebremse gilt auch für die Zustimmung (m3)", () => {
  it("nach zu vielen falschen Passwörtern für die Adresse: 429, auch mit richtigem", async () => {
    const vorher = SCHUTZ.GRENZEN["anmelden-konto"];
    SCHUTZ.GRENZEN["anmelden-konto"] = { ...vorher, versuche: 3 };
    try {
      const t = await angemeldet("d");
      await sperren(t, "q");
      let gebremst = null;
      for (let i = 0; i < 6 && !gebremst; i++) {
        const r = await einladen(t, "d", "q", perKonto("k", { passwort: `falsch-${i}-falsch-falsch` }));
        if (r.status === 429) gebremst = r;
        else expect(r.status, r.roh).toBe(403);
      }
      expect(gebremst, "keine Bremse").toBeTruthy();
      const r = await einladen(t, "d", "q", perKonto("k"));
      expect(r.status, r.roh).toBe(429);
      expect(r.einladung).toBeUndefined();
    } finally { SCHUTZ.GRENZEN["anmelden-konto"] = vorher; }
  });
});

describe("Eigensperre: anderer nutzbarer Leitungszugang", () => {
  const ort = async (i) => {
    const { bestand } = await B.bestandLesenStreng(laden(), RAUM);
    return { bestand, ort: { betrieb: bestand.mandanten[i], index: i } };
  };
  it("in m2 zählen weder entzogene, gesperrte, ausgeschiedene Konten noch Demo oder selbst gesperrte Codes", async () => {
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel("ZKS0-SELB-0001"), { name: "Test", bestand: RAUM,
      rolle: "leitung", person: "j", betrieb: 1, mandantId: "m2", demo: false, gesperrt: true, selbstGesperrt: true,
      angemeldetAm: "2026-01-02T00:00:00.000Z" });
    const { bestand, ort: o } = await ort(1);
    const ohne = new Set([CODES.ablageSchluessel(Z.x.code)]);
    /* „nie“ ist inzwischen angemeldet und nutzbar: erst ohne es prüfen. */
    await A.mitgliedschaftEntziehen(laden(), KO.nie.id, RAUM);
    /* Ein benutztes Konto ohne Faktor ist ohne Faktorpflicht ein nutzbarer Zugang (Eigensperre, nicht Zustimmung). */
    const bleibt = () => ES.anderesLeitungszugangBleibt(laden(), { raum: RAUM, bestand, ort: o, ohne, eigenePerson: "x",
      jetzt });
    expect(await bleibt()).toBe(true);
    await A.mitgliedschaftEntziehen(laden(), KO.ohnefaktor.id, RAUM);
    expect(await bleibt()).toBe(false);
  });
  it("in m1 zählt das Konto einer anderen Leitung, nicht das der eigenen Person", async () => {
    const { bestand, ort: o } = await ort(0);
    const ohne = new Set([CODES.ablageSchluessel(Z.a.code)]);
    expect(await ES.anderesLeitungszugangBleibt(laden(), { raum: RAUM, bestand, ort: o, ohne, eigenePerson: "a",
      jetzt })).toBe(true);
    await A.mitgliedschaftEntziehen(laden(), KO.b.id, RAUM);
    /* aa (eigene Person) und a2k (gleiche Personalnummer) bleiben — zählen sie, wäre die Eigensperre zu weit. */
    expect(await ES.anderesLeitungszugangBleibt(laden(), { raum: RAUM, bestand, ort: o, ohne, eigenePerson: "a",
      jetzt })).toBe(false);
  });
});

/* Mutationsprüfung mu1 (15.12.2026): Das Widerrufbuch entscheidet über die Zustimmung, nicht die Ablage allein. */
describe("Mutationsprüfung mu1: Konto im Widerrufbuch", () => {
  it("ein Konto, das im Widerrufbuch steht, kann der Einladung nicht zustimmen; vorher konnte es das", async () => {
    weiter(900);   // die Bremsen der vorigen Fälle sind abgelaufen
    await konto("buch", { person: "c" });
    const KB = await import("../server/lib/kontowiderrufbuch.mjs");
    const t = await angemeldet("a");
    const vorher = await einladen(t, "a", "p", perKonto("buch"));
    expect(vorher.status, vorher.roh).toBe(200);
    await KB.kontoSperreVermerken(laden(), KO.buch.id);
    const r = await einladen(t, "a", "p", perKonto("buch"));
    expect(r.status, r.roh).toBe(403);
    expect(r.einladung).toBeUndefined();
  });
});

/* Mutationsprüfung mu1 (15.12.2026): Ein entzogenes oder gesperrtes Konto einer aktiven Leitung hält die Pflicht der zweiten
   Zustimmung fest, ein selbst entzogenes oder selbst gesperrtes nicht (sonst wäre die eigene Sperre eine Falle). */
describe("Mutationsprüfung mu1: selbst entzogenes oder gesperrtes Konto hält die Zustimmung nicht fest", () => {
  it("Selbst-Entzug und Selbst-Sperre halten nichts fest; ein von anderen entzogenes Konto derselben Art schon", async () => {
    weiter(900);
    /* Ein eigener Betrieb (m5), damit der Stand der anderen Fälle nichts verfälscht. */
    const g = await B.bestandLesenStreng(laden(), RAUM);
    const neu = structuredClone(g.bestand);
    neu.mandanten.push(betrieb("m5", ["l5", "s2", "s3", "s4", "t2", "t3"]));
    for (const id of ["t2", "t3"]) neu.mandanten[4].personen.find((x) => x.id === id).rolle = "planer";
    const w = await B.bestandSchreiben(laden(), RAUM, neu, { durch: "mu1", erwartet: g.etag });
    expect(w && w.ok !== false, JSON.stringify(w)).toBe(true);
    expect(neu.mandanten.length, "m5 hat Stelle 4").toBe(5);

    /* Code-Zugänge: l5 (Leitung) und die beiden Ziele, deren Zugang gesperrt wird. */
    for (const [i, [name, rolle]] of [["l5", "leitung"], ["t2", "planer"], ["t3", "planer"]].entries()) {
      Z[name] = { person: name, betrieb: 4, mandantId: "m5", code: `ZM${i}0-PRUE-009${i}` };
      await K.kontoSchreiben(laden(), CODES.ablageSchluessel(Z[name].code), { name: "Test", bestand: RAUM, rolle,
        person: name, betrieb: 4, mandantId: "m5", demo: false, angelegt: "2026-01-01T00:00:00.000Z" });
      await einrichten(name);
    }
    const eigen = (name) => konto(name, { person: name, mandantId: "m5", betrieb: 4 });

    const selbstEntzogen = await eigen("s2");
    await A.mitgliedschaftEntziehen(laden(), selbstEntzogen.id, RAUM);
    await laden().setJSON(A.mitgliedSchluessel(selbstEntzogen.id, RAUM),
      { ...(await A.mitgliedschaftLesen(laden(), selbstEntzogen.id, RAUM)), selbstEntzogen: true });

    const selbstGesperrt = await eigen("s3");
    await A.accountSperren(laden(), selbstGesperrt.id);
    const zeiger = await laden().get(A.kontoIdSchluessel(selbstGesperrt.id), { type: "json" });
    expect(zeiger && zeiger.schluessel, "Schlüssel des Kontos gefunden").toBeTruthy();
    await laden().setJSON(zeiger.schluessel, { ...(await laden().get(zeiger.schluessel, { type: "json" })), selbstGesperrt: true });

    const t = await angemeldet("l5");
    await sperren(t, "t2");
    await sperren(t, "t3");
    const frei = await einladen(t, "l5", "t2");
    expect(frei.status, frei.roh).toBe(200);
    expect(frei.ohneZweiteLeitung, `kein Konto hält fest: bisheriger Weg ${frei.roh}`).toBe(true);

    const fremd = await eigen("s4");
    await A.mitgliedschaftEntziehen(laden(), fremd.id, RAUM);
    const fest = await einladen(t, "l5", "t3");
    expect(fest.status, fest.roh).toBe(403);
    expect(fest.zweiteLeitung).toBe("erforderlich");
  });
});

/* Mutationsprüfung mu1 (15.12.2026): Die Mitgliedschaft eines Kontos zählt nur mit stimmender Generation, und ein nicht lesbarer
   Mitgliedslauf macht die Prüfung zum Fehler (503), nie zum „kein weiteres Konto“. */
describe("Mutationsprüfung mu1: Generation und Mitgliedslauf der zustimmenden Konten", () => {
  it("ein Konto mit überholter Generation zählt nicht; ein nicht lesbarer Lauf macht die Einladung zum Fehler statt zum bisherigen Weg", async () => {
    weiter(900);
    const g = await B.bestandLesenStreng(laden(), RAUM);
    const neu = structuredClone(g.bestand);
    neu.mandanten.push(betrieb("m6", ["l6", "g6", "h6", "t6", "t7", "t8"]));
    const stelle = neu.mandanten.length - 1;
    for (const id of ["t6", "t7", "t8"]) neu.mandanten[stelle].personen.find((x) => x.id === id).rolle = "planer";
    const w = await B.bestandSchreiben(laden(), RAUM, neu, { durch: "mu1", erwartet: g.etag });
    expect(w && w.ok !== false, JSON.stringify(w)).toBe(true);

    for (const [i, [name, rolle]] of [["l6", "leitung"], ["t6", "planer"], ["t7", "planer"], ["t8", "planer"]].entries()) {
      Z[name] = { person: name, betrieb: stelle, mandantId: "m6", code: `ZN${i}0-PRUE-008${i}` };
      await K.kontoSchreiben(laden(), CODES.ablageSchluessel(Z[name].code), { name: "Test", bestand: RAUM, rolle,
        person: name, betrieb: stelle, mandantId: "m6", demo: false, angelegt: "2026-01-01T00:00:00.000Z" });
      await einrichten(name);
    }
    const t = await angemeldet("l6");
    for (const ziel of ["t6", "t7", "t8"]) await sperren(t, ziel);

    /* g6: Mitgliedschaft aus einer früheren Generation. */
    const alt = await konto("g6", { person: "g6", mandantId: "m6", betrieb: stelle });
    const m = await A.mitgliedschaftLesen(laden(), alt.id, RAUM);
    expect(m.generation, "die Mitgliedschaft trägt eine Generation").toBeGreaterThanOrEqual(1);
    await laden().setJSON(A.mitgliedSchluessel(alt.id, RAUM), { ...m, generation: m.generation + 5 });
    const ohne = await einladen(t, "l6", "t6");
    expect(ohne.status, ohne.roh).toBe(200);
    expect(ohne.ohneZweiteLeitung, `überholte Generation zählt nicht ${ohne.roh}`).toBe(true);

    /* h6: stimmt die Generation, zählt es und muss zustimmen. */
    const gut = await konto("h6", { person: "h6", mandantId: "m6", betrieb: stelle });
    const verlangt = await einladen(t, "l6", "t7");
    expect(verlangt.status, verlangt.roh).toBe(403);
    expect(verlangt.zweiteLeitung).toBe("erforderlich");

    /* Fehlt der Mitgliedslauf von h6, ist das ein Lesefehler: nichts wird ausgestellt, auch nicht auf dem bisherigen Weg. */
    await laden().delete(A.mitgliedlaufSchluessel(gut.id, RAUM));
    const fehler = await einladen(t, "l6", "t8");
    expect(fehler.status, fehler.roh).toBeGreaterThanOrEqual(500);
    expect(fehler.einladung).toBeUndefined();
  });
});

/* Mutationsprüfung mu1 (15.12.2026): Ein Konto im Konto-Widerrufbuch ist nicht zustimmungsfähig und hält auch nichts fest: Ist es die
   einzige weitere Leitung, gilt der bisherige Weg. Ohne die Prüfung im Buch würde die Zustimmung eines Kontos verlangt, das nicht zustimmen kann. */
describe("Mutationsprüfung mu1: Konto im Widerrufbuch als einzige weitere Leitung", () => {
  it("das Konto im Widerrufbuch zählt nicht als weitere Leitung (bisheriger Weg); ohne Eintrag müsste es zustimmen", async () => {
    weiter(900);
    const KB = await import("../server/lib/kontowiderrufbuch.mjs");
    const g = await B.bestandLesenStreng(laden(), RAUM);
    const neu = structuredClone(g.bestand);
    neu.mandanten.push(betrieb("m7", ["l7", "b7", "t9", "t10"]));
    const stelle = neu.mandanten.length - 1;
    for (const id of ["t9", "t10"]) neu.mandanten[stelle].personen.find((x) => x.id === id).rolle = "planer";
    const w = await B.bestandSchreiben(laden(), RAUM, neu, { durch: "mu1", erwartet: g.etag });
    expect(w && w.ok !== false, JSON.stringify(w)).toBe(true);
    for (const [i, [name, rolle]] of [["l7", "leitung"], ["t9", "planer"], ["t10", "planer"]].entries()) {
      Z[name] = { person: name, betrieb: stelle, mandantId: "m7", code: `ZP${i}0-PRUE-007${i}` };
      await K.kontoSchreiben(laden(), CODES.ablageSchluessel(Z[name].code), { name: "Test", bestand: RAUM, rolle,
        person: name, betrieb: stelle, mandantId: "m7", demo: false, angelegt: "2026-01-01T00:00:00.000Z" });
      await einrichten(name);
    }
    const t = await angemeldet("l7");
    await sperren(t, "t9");
    await sperren(t, "t10");
    const b7 = await konto("b7", { person: "b7", mandantId: "m7", betrieb: stelle });

    /* Gegenprobe: zählt das Konto, muss es zustimmen. */
    const verlangt = await einladen(t, "l7", "t9");
    expect(verlangt.status, verlangt.roh).toBe(403);
    expect(verlangt.zweiteLeitung).toBe("erforderlich");

    await KB.kontoSperreVermerken(laden(), b7.id);
    const frei = await einladen(t, "l7", "t10");
    expect(frei.status, frei.roh).toBe(200);
    expect(frei.ohneZweiteLeitung, `das Konto im Buch zählt nicht ${frei.roh}`).toBe(true);
  });
});
