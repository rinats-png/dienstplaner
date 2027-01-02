/* ==========================================================================
   W21 — DSGVO-Härtung server/funktionen/einrichten.mjs (Klarnamen-Spur)

   Regressionstest: Führt alle geänderten und kritischen Pfade von
   einrichten.mjs mit eindeutigen synthetischen Personen-/Kundennamen aus
   und weist nach, dass 0 Klarnamen oder personenbezogene Freitexte in
   Audit-Protokolleinträgen (`protokoll`) landen — bei Erhalt von
   `verwalterKennung(wer)` sowie Raum-/Statuscodes.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createHmac } from "node:crypto";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const ADMIN = "w21-admin-schluessel-nur-pruefung-0123456789";
const T0 = Date.parse("2026-12-20T10:00:00.000Z");
const RAUM = "r-w21test23456789a";
const RAUM_OHNE_ID = "r-w21ohneid234567";
const RAUM_DEMO = "demo-w21test234567";
const RAUM_GESPERRT = "r-w21sperre2345678";
const RAUM_BIND = "r-w21bind23456789a";

const KLARNAMEN = [
  "Clara Synthetik",
  "clara.synthetik@example.invalid",
  "Dora Buchfehler",
  "Beate Musterverwalterin",
  "beate.musterverwalterin@example.invalid",
  "Erika Testperson",
  "Frieda Beispielmann",
  "Max Helfer",
  "Klient Nordlicht",
  "Pflegeheim Nordlicht",
  "klient-nordlicht-gmbh",
  "t-erika-testperson",
  "r-erika-testperson",
  "p-frieda-beispiel",
  "p-max-helfer",
  "Notfallpatient",
  "030-999888777",
];

let wurzel, zustandDir, getStore, einrichten, B, S, K, C;
let ipNr = 0;
let uhrMs = T0;
const nextIp = () => `10.21.${Math.floor(++ipNr / 250) + 1}.${(ipNr % 250) + 1}`;
const zeitWeiter = () => { uhrMs += 60_000; vi.setSystemTime(uhrMs); };

function base32Decode(s) {
  const alph = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of String(s).replace(/=+$/g, "").replace(/\s+/g, "").toUpperCase()) {
    const idx = alph.indexOf(ch);
    if (idx < 0) throw new Error(`Ungültiges Base32-Zeichen: ${ch}`);
    bits += idx.toString(2).padStart(5, "0");
  }
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

function totp(geheimnis, ms = uhrMs) {
  const schritt = Math.floor(ms / 30_000);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(schritt));
  const hmac = createHmac("sha1", base32Decode(geheimnis)).update(buf).digest();
  const off = hmac[hmac.length - 1] & 0x0f;
  const bin = ((hmac[off] & 0x7f) << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3];
  return String(bin % 1_000_000).padStart(6, "0");
}

async function aufruf(pfad, { methode = "POST", rumpf = undefined, schluessel = ADMIN, zf = undefined } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": nextIp(),
    ...(schluessel ? { authorization: `Bearer ${schluessel}` } : {}),
    ...(zf ? { "x-centric-zweifaktor": zf } : {}),
    ...(methode === "GET" ? {} : { "content-type": "application/json" }),
  };
  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  });
  const res = await einrichten(req);
  const daten = await res.json();
  return { status: res.status, daten };
}

function basisBetrieb(id, name, personen = []) {
  return {
    id,
    name,
    personen,
    schichtmodelle: [],
    abweichungen: {},
    anfragen: [],
    notrufe: [],
    nachrichten: [],
    abwesenheiten: [],
    bestaetigungen: [],
    protokoll: [],
  };
}

async function spurLeeren() {
  const spur = getStore({ name: "centric-spur", consistency: "strong" });
  const { blobs } = await spur.list({});
  for (const b of blobs) await spur.delete(b.key).catch(() => {});
}

async function spurEintraege() {
  return await S.spurLesen(2);
}

function pruefeKeineKlarnamen(zeilen) {
  const gesamt = JSON.stringify(zeilen);
  for (const klar of KLARNAMEN) {
    expect(gesamt, `Klarname/Freitext im Protokoll gefunden: ${klar}`).not.toContain(klar);
  }
  expect(gesamt).not.toContain("Ada"); // kollision-ok: synthetischer Kurzname, erwarteter Eintrag ist fest v:ungueltig
}

describe("W21 — einrichten.mjs schreibt keine Klarnamen ins Audit-Protokoll", () => {
  const envBackup = {};

  beforeAll(async () => {
    for (const key of ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_ADMIN", "CENTRIC_ZWEIFAKTOR_PFLICHT", "NODE_ENV"]) {
      envBackup[key] = process.env[key];
    }
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(uhrMs);
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w21-"));
    zustandDir = await mkdtemp(path.join(tmpdir(), "centric-w21-z-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustandDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w21-nur-fuer-pruefung-0123456789";
    process.env.CENTRIC_ADMIN = ADMIN;
    delete process.env.CENTRIC_ZWEIFAKTOR_PFLICHT;
    process.env.NODE_ENV = "test";

    ({ getStore } = await import("../server/lib/ablage.mjs"));
    S = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(S.GRENZEN)) S.GRENZEN[art] = { ...S.GRENZEN[art], versuche: 100000 };
    S.WEITERE.einrichten = { gesamt: { versuche: 100000, fenster: 600 } };
    B = await import("../server/lib/bestand.mjs");
    K = await import("../server/lib/konten.mjs");
    C = await import("../server/lib/codes.mjs");
    einrichten = (await import("../server/funktionen/einrichten.mjs")).default;

    const store = getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(store, RAUM, {
      version: 9,
      mandanten: [basisBetrieb("m-w21", "Pflegeheim Nordlicht", [
        { id: "p-max-helfer", name: "Max Helfer", rolle: "mitarbeiter" },
      ])],
    }, { durch: "Pruefung" });
    await B.bestandSchreiben(store, RAUM_OHNE_ID, {
      version: 9,
      mandanten: [{ ...basisBetrieb("m-dup", "Pflegeheim Nordlicht"), id: "" }],
    }, { durch: "Pruefung" });
    await B.bestandSchreiben(store, RAUM_DEMO, {
      version: 9,
      mandanten: [basisBetrieb("m-demo", "Pflegeheim Nordlicht")],
    }, { durch: "Pruefung" });
    await B.bestandSchreiben(store, RAUM_GESPERRT, {
      version: 9,
      mandanten: [basisBetrieb("m-sperre", "Pflegeheim Nordlicht")],
    }, { durch: "Pruefung" });
    await store.setJSON(`ersteinrichtung:${RAUM_GESPERRT}`, { raum: RAUM_GESPERRT, seit: 1, bis: 2 });
    await B.bestandSchreiben(store, RAUM_BIND, {
      version: 9,
      mandanten: [
        basisBetrieb("m-bind-a", "Pflegeheim Nordlicht"),
        basisBetrieb("m-bind-b", "Klient Nordlicht"),
      ],
    }, { durch: "Pruefung" });
    await store.setJSON(`ersteinrichtung:${RAUM_BIND}`, { raum: RAUM_BIND, seit: uhrMs, bis: uhrMs + 10 * 60_000 });
    await store.setJSON(`sicherung:${RAUM}:2026-12-10-08-00-00`, {
      centric: "sicherung",
      fassung: 2,
      umfang: "betrieb",
      mandantId: "m-w21",
      erzeugt: "2026-12-10T08:00:00.000Z",
      mandant: basisBetrieb("m-w21", "Pflegeheim Nordlicht"),
    });
  });

  afterAll(async () => {
    vi.useRealTimers();
    await chmod(zustandDir, 0o700).catch(() => {});
    for (const [key, val] of Object.entries(envBackup)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
    await rm(wurzel, { recursive: true, force: true });
    await rm(zustandDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    const takt = getStore({ name: "centric-takt", consistency: "strong" });
    const { blobs } = await takt.list({});
    for (const b of blobs) await takt.delete(b.key).catch(() => {});
    await spurLeeren();
  });

  it("DELETE/POST /einrichten/verwalter: keine Klarnamen, E-Mails oder Kurznamen in der Spur", async () => {
    const neu = await aufruf("/einrichten/verwalter", {
      rumpf: { neuerName: "Beate Musterverwalterin", email: "beate.musterverwalterin@example.invalid" },
    });
    expect(neu.status).toBe(200);
    expect(neu.daten.kennung).toMatch(/^[0-9a-f]{8}$/);

    const bad = await aufruf("/einrichten/verwalter", {
      methode: "DELETE",
      rumpf: { kennung: "Clara Synthetik" },
    });
    expect(bad.status).toBe(200);

    const kurz = await aufruf("/einrichten/verwalter", {
      methode: "DELETE",
      rumpf: { kennung: "Ada" },
    });
    expect(kurz.status).toBe(200);

    const ok = await aufruf("/einrichten/verwalter", {
      methode: "DELETE",
      rumpf: { kennung: neu.daten.kennung },
    });
    expect(ok.status).toBe(200);

    const zeilen = await spurEintraege();
    pruefeKeineKlarnamen(zeilen);
    expect(zeilen.some((z) => z.art === "verwalter" && z.ausgang === "angelegt"
      && z.zusatz === `v:${neu.daten.kennung} durch v:ursprung`)).toBe(true);
    expect(zeilen.filter((z) => z.art === "verwalter" && z.ausgang === "gesperrt"
      && z.zusatz === "v:ungueltig durch v:ursprung")).toHaveLength(2);
    expect(zeilen.some((z) => z.art === "verwalter" && z.ausgang === "gesperrt"
      && z.zusatz === `v:${neu.daten.kennung} durch v:ursprung`)).toBe(true);
  });

  it.skipIf(typeof process.getuid === "function" && process.getuid() === 0)(
    "DELETE /einrichten/verwalter bei nicht beschreibbarem Widerrufbuch: nur technische Kennung",
    async () => {
      const v = await aufruf("/einrichten/verwalter", {
        rumpf: { neuerName: "Dora Buchfehler", email: "clara.synthetik@example.invalid" },
      });
      expect(v.status).toBe(200);
      await chmod(zustandDir, 0o500);
      let res;
      try {
        res = await aufruf("/einrichten/verwalter", {
          methode: "DELETE",
          rumpf: { kennung: v.daten.kennung },
        });
      } finally {
        await chmod(zustandDir, 0o700);
      }
      expect(res.status).toBe(503);
      const zeilen = await spurEintraege();
      pruefeKeineKlarnamen(zeilen);
      expect(zeilen.some((z) => z.art === "verwalter" && z.ausgang === "fehler"
        && z.zusatz === `Widerruf wirksam, Widerrufbuch nicht beschrieben: v:${v.daten.kennung} durch v:ursprung`)).toBe(true);
    },
  );

  it("POST /einrichten: S-7-Abweisung, fehlender Raum, ungültige Betriebsstelle und fehlende Kennung ohne Klarnamen", async () => {
    const s7 = await aufruf("/einrichten", {
      rumpf: { name: "Erika Testperson", bestand: "t-erika-testperson", rolle: "betreiber" },
    });
    expect(s7.status).toBe(400);

    const fehlt = await aufruf("/einrichten", {
      rumpf: { name: "Erika Testperson", bestand: "klient-nordlicht-gmbh", rolle: "leitung" },
    });
    expect(fehlt.status).toBe(409);

    const stelle = await aufruf("/einrichten", {
      rumpf: { name: "Erika Testperson", bestand: RAUM, rolle: "leitung", betrieb: "Klient Nordlicht" },
    });
    expect(stelle.status).toBe(409);
    expect(stelle.daten.fehler).toContain("Klient Nordlicht");

    const ohneId = await aufruf("/einrichten", {
      rumpf: { name: "Erika Testperson", bestand: RAUM_OHNE_ID, rolle: "leitung", betrieb: 0 },
    });
    expect(ohneId.status).toBe(409);

    const zeilen = await spurEintraege();
    pruefeKeineKlarnamen(zeilen);
    expect(zeilen.some((z) => z.art === "einrichten" && z.ausgang === "abgewiesen"
      && z.zusatz === "Kennung abgewiesen (S-7)")).toBe(true);
    expect(zeilen.some((z) => z.art === "einrichten" && z.ausgang === "abgewiesen"
      && z.zusatz === "raum-nicht-eingerichtet")).toBe(true);
    expect(zeilen.some((z) => z.art === "einrichten" && z.ausgang === "abgewiesen"
      && z.zusatz === `${RAUM}: betrieb-stelle-ungueltig`)).toBe(true);
    expect(zeilen.some((z) => z.art === "einrichten" && z.ausgang === "abgewiesen"
      && z.zusatz === `${RAUM_OHNE_ID}: betrieb-kennung-nicht-eindeutig`)).toBe(true);
  });

  it("POST /einrichten: Personenfehler, Erfolg, Demo-Duplikat, Kundenraumschutz und Bindung ohne Klarnamen", async () => {
    const inaktiv = await aufruf("/einrichten", {
      rumpf: { name: "Frieda Beispielmann", bestand: RAUM, rolle: "mitarbeiter", person: "p-frieda-beispiel", betrieb: 0 },
    });
    expect(inaktiv.status).toBe(409);

    const falscheRolle = await aufruf("/einrichten", {
      rumpf: { name: "Max Helfer", bestand: RAUM, rolle: "leitung", person: "p-max-helfer", betrieb: 0 },
    });
    expect(falscheRolle.status).toBe(409);

    const erfolg = await aufruf("/einrichten", {
      rumpf: {
        name: "Erika Testperson",
        bestand: RAUM,
        rolle: "leitung",
        betrieb: 0,
        hinweis: "Rueckruf Erika Testperson 030-999888777",
        gruppe: "Pflegeheim Nordlicht",
      },
    });
    expect(erfolg.status).toBe(200);

    const demo1 = await aufruf("/einrichten", {
      rumpf: { name: "Erika Testperson", bestand: RAUM_DEMO, rolle: "leitung", betrieb: 0, demo: true },
    });
    expect(demo1.status).toBe(200);
    const demo2 = await aufruf("/einrichten", {
      rumpf: { name: "Frieda Beispielmann", bestand: RAUM_DEMO, rolle: "leitung", betrieb: 0, demo: true },
    });
    expect(demo2.status).toBe(409);

    const gesperrt = await aufruf("/einrichten", {
      rumpf: { name: "Klient Nordlicht", bestand: RAUM_GESPERRT, rolle: "leitung", betrieb: 0 },
    });
    expect(gesperrt.status).toBe(409);

    const store = getStore({ name: "centric", consistency: "strong" });
    const hash = C.ablageSchluessel("W21B-BIND-TEST");
    await K.kontoSchreiben(store, hash, {
      name: "Erika Testperson",
      bestand: RAUM_BIND,
      rolle: "leitung",
      betrieb: 0,
      mandantId: null,
      demo: false,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const bindung = await aufruf("/einrichten/bindung", {
      rumpf: {
        bestand: RAUM_BIND,
        zuordnung: [
          { kennung: "Erika Testperson", mandantId: "m-bind-b", abweichend: true },
          { kennung: hash.slice(-8), mandantId: "m-bind-b", abweichend: true },
        ],
      },
    });
    expect(bindung.status).toBe(200);

    const zeilen = await spurEintraege();
    pruefeKeineKlarnamen(zeilen);
    expect(zeilen.some((z) => z.zusatz === `${RAUM}: Person im Betrieb nicht aktiv (mitarbeiter)`)).toBe(true);
    expect(zeilen.some((z) => z.zusatz === `${RAUM}: Rolle der Person weicht ab (leitung)`)).toBe(true);
    expect(zeilen.some((z) => z.zusatz === `leitung · ${RAUM} · durch v:ursprung`)).toBe(true);
    expect(zeilen.some((z) => z.zusatz === `Demozugang doppelt · ${RAUM_DEMO}`)).toBe(true);
    expect(zeilen.some((z) => String(z.zusatz).startsWith(`${RAUM_GESPERRT}: Kundenraum, neue Zugänge gesperrt`))).toBe(true);
    expect(zeilen.some((z) => String(z.zusatz).startsWith(`Umbindung ${RAUM_BIND} · Zugang …${hash.slice(-8)} · Stelle 0 → 1 (m-bind-b) durch v:ursprung`))).toBe(true);
    expect(zeilen.some((z) => z.zusatz === `Bindung ${RAUM_BIND}: 1 von 2 durch v:ursprung`)).toBe(true);
  });

  it("POST /einrichten (NODE_ENV=production S-7) und /einrichten/datenrettung mit 2FA: keine Klarnamen in der Spur", async () => {
    const v2 = await aufruf("/einrichten/verwalter", {
      rumpf: { neuerName: "Beate Musterverwalterin" },
    });
    expect(v2.status).toBe(200);
    const beg = await aufruf("/einrichten/zweifaktor", {
      schluessel: v2.daten.schluessel,
      rumpf: { aktion: "beginnen" },
    });
    expect(beg.status).toBe(200);
    const best = await aufruf("/einrichten/zweifaktor", {
      schluessel: v2.daten.schluessel,
      rumpf: { aktion: "bestaetigen", zweifaktor: totp(beg.daten.geheimnis) },
    });
    expect(best.status).toBe(200);

    zeitWeiter();
    const vorherEnv = process.env.NODE_ENV;
    let s7Prod;
    try {
      process.env.NODE_ENV = "production";
      s7Prod = await aufruf("/einrichten", {
        schluessel: v2.daten.schluessel,
        zf: totp(beg.daten.geheimnis),
        rumpf: { name: "Erika Testperson", bestand: "r-erika-testperson", rolle: "betreiber" },
      });
    } finally {
      process.env.NODE_ENV = vorherEnv;
    }
    expect(s7Prod.status).toBe(400);

    zeitWeiter();
    const grund = "Rueckspielung wegen Notfallpatient Frieda Beispielmann — Synthetik";
    const rettung = await aufruf("/einrichten/datenrettung", {
      schluessel: v2.daten.schluessel,
      zf: totp(beg.daten.geheimnis),
      rumpf: {
        bestand: RAUM,
        betrieb: "m-w21",
        marke: "2026-12-10-08-00-00",
        grund,
      },
    });
    expect(rettung.status).toBe(200);

    const zeilen = await spurEintraege();
    pruefeKeineKlarnamen(zeilen);
    expect(zeilen.some((z) => z.art === "einrichten" && z.ausgang === "abgewiesen"
      && z.zusatz === "Kennung abgewiesen (S-7)")).toBe(true);
    expect(zeilen.some((z) => z.art === "einrichten" && z.ausgang === "erfolg"
      && String(z.zusatz).includes(`Datenrettung freigegeben: ${RAUM}/m-w21`)
      && String(z.zusatz).includes(`Grund ${grund.length} Zeichen`)
      && String(z.zusatz).includes(`v:${v2.daten.kennung}`))).toBe(true);
  });
});
