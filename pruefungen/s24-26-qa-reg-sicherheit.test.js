/* ==========================================================================
   S24-26: Sicherheits-Regressionstests für qa-testausgang.mjs & registrierung.mjs
   Prüft:
     1. qa-testausgang.mjs: Demo/Sicherung/Intelligence/Platzhalter-Betreiber -> 403,
        Betreiber ohne 2FA -> 401 + Sitzung beendet (keine Leerung möglich).
     2. qa-testausgang.mjs: Einträge mit mandantId: null sind für `leitung`
        eines Mandanten im Mehr-Mandanten-Raum weder les- noch löschbar.
     3. registrierung.mjs: Konsistente RFC-5321-Behandlung (MAIL_MAX = 254) vor
        `bremse` — kein >200-Zeichen-Abschneide-Bypass, gültige 201–254-Zeichen-
        Adressen werden konsistent gebremst, >254 Zeichen -> 400 adresse.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw } from "./hilfen/einwilligung.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM_MULTI = "qa-s24-26-multi";

let wurzel, zustand, store, taktStore;
let QA, qaHandler, regHandler, A, B, K, sitzungAnlegen;
let nr = 0;

function mandant(id, name, personen) {
  return {
    id,
    name,
    branche: "sicherheit",
    tarif: "basis",
    standorte: [{ id: "s1", name: "Hauptsitz" }],
    einheiten: [{ id: "e1", name: "Team", versatzTage: 0, standortId: "s1" }],
    personen,
    plan: {},
    schichtmodelle: [],
  };
}

function person(id, rolle) {
  return {
    id,
    vorname: "Test",
    nachname: id,
    rolle,
    einheitId: "e1",
    eintritt: "2025-01-01",
    zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
    wochenstunden: 40,
  };
}

async function qaAufruf(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.26.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await qaHandler(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }),
  );
  const roh = await res.text();
  let json = null;
  try { json = JSON.parse(roh); } catch { json = null; }
  return { status: res.status, json, roh };
}

async function regAufruf(rumpf, { ip } = {}) {
  nr += 1;
  const req = new Request(`http://${WIRT}/api/registrierung`, {
    method: "POST",
    headers: {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": ip || `10.27.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
    },
    body: JSON.stringify(mitEinw({
      vorname: "Test",
      nachname: "Person",
      betriebsname: "Testbetrieb",
      ...rumpf,
    })),
  });
  const res = await regHandler(req);
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function tokenFuer(extra = {}) {
  nr += 1;
  return (
    await sitzungAnlegen(
      {
        bestand: null,
        name: "Testnutzer",
        rolle: "betreiber",
        person: null,
        betrieb: null,
        mandantId: null,
        einheit: null,
        zweifaktor: true,
        ...extra,
      },
      24 * 3600 * 1000,
    )
  ).token;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-26-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-s24-26-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-s24-26-qa-reg-sicherheit-0123456789";
  process.env.CENTRIC_BASIS = "https://app.centric-dienstplanung.de";
  process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
  delete process.env.RESEND_API_KEY;
  delete process.env.CENTRIC_PRUEFLINK;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  taktStore = getStore({ name: "centric-takt", consistency: "strong" });
  QA = await import("../server/funktionen/qa-testausgang.mjs");
  qaHandler = QA.default;
  regHandler = (await import("../server/funktionen/registrierung.mjs")).default;
  A = await import("../server/lib/accounts.mjs");
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));

  await B.bestandSchreiben(
    store,
    RAUM_MULTI,
    {
      mandanten: [
        mandant("m-a", "Mandant A", [person("lt-a", "leitung")]),
        mandant("m-b", "Mandant B", [person("lt-b", "leitung")]),
      ],
    },
    { durch: "S24-26" },
  );
  await K.kontoSchreiben(store, "s24-26-lt-a", {
    bestand: RAUM_MULTI,
    rolle: "leitung",
    person: "lt-a",
    betrieb: 0,
    mandantId: "m-a",
    name: "Leitung A",
  });
}, 60000);

beforeEach(async () => {
  await store.delete("qa-testausgang:ring").catch(() => {});
  const { blobs } = await taktStore.list({});
  for (const b of blobs) await taktStore.delete(b.key).catch(() => {});
  delete process.env.CENTRIC_QA_MODUS;
});

afterAll(async () => {
  delete process.env.CENTRIC_QA_MODUS;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("S24-26 qa-testausgang.mjs Sicherheit", () => {
  it("weist Demo-, Sicherungs-, Intelligence- und Platzhalter-Betreiber mit 403 ab", async () => {
    process.env.CENTRIC_QA_MODUS = "1";
    await QA.qaTestausgangVermerken("mail", { betreff: "GeheimQA" }, { store, raum: RAUM_MULTI });

    for (const { flag, erwartet } of [
      { flag: { demo: true }, erwartet: 403 },
      { flag: { nurSicherung: true }, erwartet: 401 }, // arbeitssitzungLesen weist nurSicherung ohne Sicherungsschlüssel bereits mit 401 ab
      { flag: { intelligence: true }, erwartet: 403 },
      { flag: { platzhalter: true }, erwartet: 403 },
    ]) {
      const tok = await tokenFuer(flag);
      expect((await qaAufruf("/api/qa/testausgang", { token: tok })).status).toBe(erwartet);
      expect((await qaAufruf("/api/qa/testausgang/test-eintrag", {
        methode: "POST",
        token: tok,
        rumpf: { art: "mail", betreff: "Unzulässig" },
      })).status).toBe(erwartet);
      expect((await qaAufruf("/api/qa/testausgang/leeren", {
        methode: "POST",
        token: tok,
        rumpf: {},
      })).status).toBe(erwartet);
    }

    const ring = await store.get("qa-testausgang:ring", { type: "json" });
    expect(ring).toHaveLength(1);
  });

  it("weist Betreiber ohne 2FA bei aktiver Pflicht mit 401 ab, beendet die Sitzung und leert nichts", async () => {
    process.env.CENTRIC_QA_MODUS = "1";
    const vorherPflicht = process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
    try {
      await QA.qaTestausgangVermerken("mail", { betreff: "Bleibt" }, { store, raum: RAUM_MULTI });

      const tokOhne2fa = await tokenFuer({ zweifaktor: false });
      const res = await qaAufruf("/api/qa/testausgang/leeren", {
        methode: "POST",
        token: tokOhne2fa,
        rumpf: {},
      });
      expect(res.status).toBe(401);
      expect(["NICHT_ANGEMELDET", "ZWEIFAKTOR_PFLICHT"]).toContain(res.json.code);

      // Sitzung wurde beendet -> Folgeaufruf ist nicht mehr angemeldet
      const folge = await qaAufruf("/api/qa/testausgang", { token: tokOhne2fa });
      expect(folge.status).toBe(401);
      expect(folge.json.code).toBe("NICHT_ANGEMELDET");

      const ring = await store.get("qa-testausgang:ring", { type: "json" });
      expect(ring).toHaveLength(1);
      expect(ring[0].betreff).toBe("Bleibt");

      // Regulärer Betreiber mit 2FA darf weiterhin lesen
      const tokOk = await tokenFuer({ zweifaktor: true });
      const ok = await qaAufruf("/api/qa/testausgang", { token: tokOk });
      expect(ok.status).toBe(200);
      expect(ok.json.gesamt).toBe(1);
    } finally {
      if (vorherPflicht === undefined) delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
      else process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = vorherPflicht;
    }
  });

  it("verhindert Lesen und Löschen von Einträgen mit mandantId: null durch Leitung im Mehr-Mandanten-Raum", async () => {
    process.env.CENTRIC_QA_MODUS = "1";
    await QA.qaTestausgangVermerken("mail", { betreff: "Global im Raum" }, { store, raum: RAUM_MULTI, mandantId: null });
    await QA.qaTestausgangVermerken("mail", { betreff: "Nur Mandant A" }, { store, raum: RAUM_MULTI, mandantId: "m-a" });
    await QA.qaTestausgangVermerken("mail", { betreff: "Nur Mandant B" }, { store, raum: RAUM_MULTI, mandantId: "m-b" });

    const tokLtA = await tokenFuer({
      bestand: RAUM_MULTI,
      rolle: "leitung",
      person: "lt-a",
      betrieb: 0,
      mandantId: "m-a",
      name: "Leitung A",
    });

    const listA = await qaAufruf("/api/qa/testausgang", { token: tokLtA });
    expect(listA.status).toBe(200);
    expect(listA.json.eintraege.map((e) => e.betreff)).toEqual(["Nur Mandant A"]);

    const clrA = await qaAufruf("/api/qa/testausgang/leeren", { methode: "POST", token: tokLtA, rumpf: {} });
    expect(clrA.status).toBe(200);
    expect(clrA.json.entfernt).toBe(1);
    expect(clrA.json.verbleibend).toBe(2);

    const ring = await store.get("qa-testausgang:ring", { type: "json" });
    expect(ring.map((e) => e.betreff).sort()).toEqual(["Global im Raum", "Nur Mandant B"]);
  });
});

describe("S24-26 registrierung.mjs E-Mail-Grenze & Rate-Limit-Konsistenz", () => {
  it("schneidet gültige RFC-5321-Adressen (201–254 Zeichen) nicht bei 200 Zeichen ab und bremst konsistent", async () => {
    const dom = "@example.de";
    const mail240 = `${"a".repeat(240 - dom.length)}${dom}`;
    expect(mail240.length).toBe(240);

    // 5 Versuche aus verschiedenen IPs füllen die Ziel-Adress-Bremse exakt auf dieser Adresse
    for (let i = 0; i < 5; i++) {
      const r = await regAufruf({ email: mail240 });
      expect(r.status).toBe(200);
      expect(r.json.ok).toBe(true);
    }
    // 6. Versuch auf derselben 240-Zeichen-Adresse -> 429
    const sechs = await regAufruf({ email: mail240 });
    expect(sechs.status).toBe(429);

    // Konto wurde exakt unter der vollständigen 240-Zeichen-Adresse angelegt (nicht abgeschnitten!)
    const vollKonto = await A.accountLesenPerMail(store, mail240);
    expect(vollKonto).not.toBeNull();
    expect(vollKonto.emailNorm).toBe(mail240);
  });

  it("schneidet überlange Adressen (>254 Zeichen) niemals in eine kürzere gültige Zieladresse ab", async () => {
    const basis200 = `${"b".repeat(200 - "@ex.de".length)}@ex.de`;
    expect(basis200.length).toBe(200);
    // >254 Zeichen, wobei Zeichen 1..200 eine gültige kürzere Adresse `@ex.de` wären
    const langA = `${basis200}.${"x".repeat(60)}.a`;
    const langB = `${basis200}.${"x".repeat(60)}.b`;
    expect(langA.length).toBeGreaterThan(254);

    const r1 = await regAufruf({ email: langA });
    const r2 = await regAufruf({ email: langB });
    expect(r1.status).toBe(400);
    expect(r1.json.fehler).toBe("adresse");
    expect(r2.status).toBe(400);
    expect(r2.json.fehler).toBe("adresse");

    // Für die auf 200 Zeichen gekürzte Adresse wurde kein Konto angelegt
    expect(await A.accountLesenPerMail(store, basis200)).toBeNull();
  });
});
