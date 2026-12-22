/* ==========================================================================
   W65-TARIFWECHSEL-KOMPLETT — Echter Server-Integrationstest (Port 0 /
   Wegwerf-Ablage) + UI-Verdrahtungsprüfung mit mitServer={true}.

   Testet über echte HTTP-Anfragen an `node server.mjs`:
     GET /api/tarifwechsel/status -> POST /vorschau (99/100/101) -> POST /vormerken
     -> Reload (GET) -> POST /zuruecknehmen -> erneutes /vormerken
     -> POST /stichtag-pruefen -> Enterprise 500/501 & 5 Standorte (Großkunde)
     -> Mandantentrennung (403) & Auth (401).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { serverStarten } from "./hilfen/port.mjs";
import { TarifwechselKarte } from "../src/komponenten/tarifwechsel-karte.jsx";
import { PREISVERSION_1219 } from "../server/lib/preise.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ADMIN = `w65-admin-${randomUUID()}`;
const NORD = "w65-nord";
const ENT = "w65-ent";

let kind;
let statik;
let daten;
let BASIS;
let xff = 0;
let betreiberToken;
let nordToken;
let entToken;

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const headers = {
    "x-forwarded-for": `10.65.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`,
  };
  if (methode !== "GET") headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(BASIS + pfad, {
    method: methode,
    headers,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  });
  let d = {};
  try { d = await res.json(); } catch { /* leer */ }
  return { http: res.status, ...d };
}

const anmelden = async (code) => {
  const a = await anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  expect(a.http, `Anmeldung fehlgeschlagen: ${a.fehler || ""}`).toBe(200);
  return a.token;
};

const pinPreisversion1219 = async (raum) => {
  const datei = path.join(daten, "centric", `kern%3A${raum}.json`);
  const umschlag = JSON.parse(await readFile(datei, "utf8"));
  umschlag.daten.mandanten = umschlag.daten.mandanten.map((m) => ({ ...m, preisversion: PREISVERSION_1219 }));
  await writeFile(datei, JSON.stringify(umschlag));
};

const personenAuf = async (raum, token, zielAnzahl) => {
  const get = await anfrage("/api/bestand", { token });
  expect(get.http, get.fehler).toBe(200);
  const bestand = get.bestand;
  const m = bestand.mandanten.find((x) => x.id === raum);
  const eid = m.einheiten[0].id;
  const basis = Array.isArray(m.personen) ? m.personen : [];
  const extra = Math.max(0, zielAnzahl - basis.length);
  m.personen = [
    ...basis.map((p) => ({
      ...p,
      eintritt: p.eintritt || "2026-01-01",
      zugehoerigkeit: Array.isArray(p.zugehoerigkeit) && p.zugehoerigkeit.length
        ? p.zugehoerigkeit
        : [{ ab: "2026-01-01", einheitId: eid }],
    })),
    ...Array.from({ length: extra }, (_, i) => ({
      id: `p-${raum}-${basis.length + i + 1}`,
      name: `MA ${basis.length + i + 1}`,
      rolle: "mitarbeiter",
      status: "aktiv",
      eintritt: "2026-01-01",
      zugehoerigkeit: [{ ab: "2026-01-01", einheitId: eid }],
    })),
  ];
  const put = await anfrage("/api/bestand", {
    methode: "PUT",
    token,
    rumpf: { bestand, etag: get.etag },
  });
  expect(put.http, put.fehler || JSON.stringify(put)).toBe(200);
};

beforeAll(async () => {
  const pfeffer = randomUUID();
  statik = await mkdtemp(path.join(tmpdir(), "centric-w65-statik-"));
  daten = await mkdtemp(path.join(tmpdir(), "centric-w65-daten-"));
  await mkdir(path.join(statik, "assets"));
  await writeFile(path.join(statik, "index.html"), "<!doctype html><title>CENTRIC W65</title>");

  const st = await serverStarten({
    cwd: WURZEL,
    wartenMs: 30_000,
    env: {
      CENTRIC_STATIK: statik,
      CENTRIC_DATEN: daten,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: ADMIN,
      CENTRIC_PFEFFER: pfeffer,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      NODE_ENV: "development",
      CENTRIC_DEMO: undefined,
      CENTRIC_SELBSTSTART: undefined,
      CENTRIC_IMPORT_AKTIV: undefined,
      CENTRIC_REGISTRIERUNG: undefined,
    },
  });
  ({ kind, basis: BASIS } = st);

  /* Betreiber einrichten & zwei echte Betriebe + Leitungszugänge anlegen */
  const einr = await anfrage("/einrichten", {
    methode: "POST",
    rumpf: { verwaltung: ADMIN, name: "Betreiber W65", bestand: "w65-betreiber", rolle: "betreiber", person: null, betrieb: 0 },
  });
  expect(einr.http, einr.fehler).toBe(200);
  betreiberToken = await anmelden(einr.zugangscode);

  for (const [raum, name] of [[NORD, "W65 Basisbetrieb"], [ENT, "W65 Enterprisebetrieb"]]) {
    const b = await anfrage("/api/bestand-anlegen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { bestand: raum, vorlage: "leer", name },
    });
    expect(b.http, b.fehler).toBe(200);
    await pinPreisversion1219(raum);
    const z = await anfrage("/api/zugaenge", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null, name: `Leitung ${raum}` }] },
    });
    expect(z.http, z.fehler).toBe(200);
    const code = z.zugaenge && z.zugaenge[0] && z.zugaenge[0].code;
    expect(typeof code).toBe("string");
    if (raum === NORD) {
      await pinPreisversion1219(NORD);
      nordToken = await anmelden(code);
      await personenAuf(NORD, nordToken, 101);
    }
    if (raum === ENT) {
      await pinPreisversion1219(ENT);
      entToken = await anmelden(code);
      await personenAuf(ENT, entToken, 501);
    }
  }
}, 60_000);

afterAll(async () => {
  if (kind && kind.exitCode === null) kind.kill("SIGKILL");
  await rm(statik, { recursive: true, force: true }).catch(() => {});
  await rm(daten, { recursive: true, force: true }).catch(() => {});
});

describe("W65 Echter Server-Durchlauf: /api/tarifwechsel*", { concurrent: false }, () => {
  it("Basis 99/100/101 -> vormerken -> Reload -> zuruecknehmen -> erneut vormerken -> stichtag-pruefen", async () => {
    /* Ohne Sitzung -> 401 */
    expect((await anfrage("/api/tarifwechsel/status")).http).toBe(401);

    /* Initial leer */
    const init = await anfrage("/api/tarifwechsel/status", { token: nordToken });
    expect(init.http).toBe(200);
    expect(init.geplant).toEqual([]);

    /* Vorschau 99 / 100 / 101 MA */
    for (const [ma, erwartet] of [[99, false], [100, false], [101, true]]) {
      const v = await anfrage("/api/tarifwechsel/vorschau", {
        methode: "POST",
        token: nordToken,
        rumpf: {
          tarif: "basis",
          preisversion: PREISVERSION_1219,
          kennzahlen: { aktiveMitarbeiter: ma, standorte: 1 },
          stichtag: "2026-12-15",
        },
      });
      expect(v.http, `MA=${ma}`).toBe(200);
      expect(v.hochstufung.hochstufung, `MA=${ma}`).toBe(erwartet);
    }

    /* Vormerken (101 MA) */
    const vm1 = await anfrage("/api/tarifwechsel/vormerken", {
      methode: "POST",
      token: nordToken,
      rumpf: {
        tarif: "basis",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
        stichtag: "2026-12-15",
      },
    });
    expect(vm1.http).toBe(200);
    expect(vm1.status).toBe("vorgemerkt");
    expect(vm1.vorgemerkt.zielTarif).toBe("pro");
    expect(vm1.vorgemerkt.wirksamAb).toBe("2027-01-01");

    /* Reload (GET) zeigt persistierte Vormerkung */
    const reload1 = await anfrage("/api/tarifwechsel/status", { token: nordToken });
    expect(reload1.http).toBe(200);
    expect(reload1.geplant).toHaveLength(1);
    expect(reload1.geplant[0]).toMatchObject({ zielTarif: "pro", wirksamAb: "2027-01-01" });

    /* Zurücknehmen vor Stichtag */
    const zn = await anfrage("/api/tarifwechsel/zuruecknehmen", {
      methode: "POST",
      token: nordToken,
      rumpf: { stichtag: "2026-12-20", grund: "W65 Korrektur" },
    });
    expect(zn.http).toBe(200);
    expect(zn.status).toBe("zurueckgenommen");
    const reload2 = await anfrage("/api/tarifwechsel/status", { token: nordToken });
    expect(reload2.geplant).toEqual([]);

    /* Erneut vormerken & am Stichtag anwenden */
    const vm2 = await anfrage("/api/tarifwechsel/vormerken", {
      methode: "POST",
      token: nordToken,
      rumpf: {
        tarif: "basis",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
        stichtag: "2026-12-22",
      },
    });
    expect(vm2.http).toBe(200);

    const st = await anfrage("/api/tarifwechsel/stichtag-pruefen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { stichtag: "2027-01-01" },
    });
    expect(st.http).toBe(200);
    expect(st.angewendet.some((a) => a.mandantId === NORD && a.zuTarif === "pro")).toBe(true);

    const nachher = await anfrage("/api/tarifwechsel/status", { token: nordToken });
    expect(nachher.eintraege[0].tarif).toBe("pro");
    expect(nachher.geplant).toEqual([]);
  }, 30_000);

  it("Enterprise 500/501 MA & 5 Standorte -> Großkunden-Klärung & Mandantentrennung (403)", async () => {
    const ok500 = await anfrage("/api/tarifwechsel/vorschau", {
      methode: "POST",
      token: entToken,
      rumpf: {
        tarif: "enterprise",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 500, standorte: 4 },
        stichtag: "2026-12-18",
      },
    });
    expect(ok500.http).toBe(200);
    expect(ok500.vorschau.istGrosskunde).toBe(false);

    const vm501 = await anfrage("/api/tarifwechsel/vormerken", {
      methode: "POST",
      token: entToken,
      rumpf: {
        tarif: "enterprise",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 501, standorte: 4 },
        stichtag: "2026-12-18",
      },
    });
    expect(vm501.http).toBe(200);
    expect(vm501.status).toBe("grosskundengrenze_vorgemerkt");
    expect(vm501.vorgemerkt).toMatchObject({ istGrosskunde: true, grund: "grosskundengrenze" });

    const v5st = await anfrage("/api/tarifwechsel/vorschau", {
      methode: "POST",
      token: entToken,
      rumpf: {
        tarif: "enterprise",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 400, standorte: 5 },
        stichtag: "2026-12-18",
      },
    });
    expect(v5st.vorschau).toMatchObject({ istGrosskunde: true, grund: "grosskundengrenze" });

    const st = await anfrage("/api/tarifwechsel/stichtag-pruefen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { stichtag: "2027-01-01" },
    });
    expect(st.klaerungErforderlich.some((k) => k.mandantId === ENT)).toBe(true);

    /* Mandantentrennung: Nord darf nicht auf Enterprise zugreifen */
    expect((await anfrage(`/api/tarifwechsel/status?mandantId=${ENT}`, { token: nordToken })).http).toBe(403);

    /* Bestehender daten.mjs-Weg POST /api/tarifwechsel wird NICHT überschattet */
    const legacy = await anfrage("/api/tarifwechsel", { methode: "POST", token: betreiberToken, rumpf: {} });
    expect(legacy.http).toBe(404);
  }, 30_000);
});

describe("W65 Regression EXT-P0-01 & EXT-P0-02a: Verwerfen vor Stichtag, Replay-Idempotenz & Standortverteilung", { concurrent: false }, () => {
  const raumMitLeitung = async (raum, name) => {
    const b = await anfrage("/api/bestand-anlegen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { bestand: raum, vorlage: "leer", name },
    });
    expect(b.http, b.fehler).toBe(200);
    await pinPreisversion1219(raum);
    const z = await anfrage("/api/zugaenge", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null, name: `Leitung ${raum}` }] },
    });
    expect(z.http, z.fehler).toBe(200);
    return anmelden(z.zugaenge[0].code);
  };

  it("EXT-P0-01: Basis 101 MA am 20.05. -> 100 MA am 31.05. ohne manuelles Zurücknehmen -> verwirft & bleibt Basis 79 €", async () => {
    const raum = "w65-ext-p01-drop";
    const token = await raumMitLeitung(raum, "W65 Drop-Betrieb");

    const vm1 = await anfrage("/api/tarifwechsel/vormerken", {
      methode: "POST",
      token,
      rumpf: {
        tarif: "basis",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
        stichtag: "2027-05-20",
      },
    });
    expect(vm1.http).toBe(200);
    expect(vm1.status).toBe("vorgemerkt");
    expect(vm1.vorgemerkt).toMatchObject({ vonTarif: "basis", zielTarif: "pro", wirksamAb: "2027-06-01", monatlichePreisdifferenz: 120 });

    /* Am 31.05. wieder auf 100 MA — OHNE manuelles /zuruecknehmen! */
    const vmDrop = await anfrage("/api/tarifwechsel/vormerken", {
      methode: "POST",
      token,
      rumpf: {
        kennzahlen: { aktiveMitarbeiter: 100, standorte: 1 },
        stichtag: "2027-05-31",
      },
    });
    expect(vmDrop.http).toBe(200);
    expect(vmDrop.status).toBe("im_rahmen");
    expect(vmDrop.vorgemerkt).toBeNull();
    expect(vmDrop.verworfen).toMatchObject({ vonTarif: "basis", zielTarif: "pro", wirksamAb: "2027-06-01" });

    /* Am 01.06. darf KEIN Upgrade auf Business 199 € passieren */
    const st = await anfrage("/api/tarifwechsel/stichtag-pruefen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { mandantId: raum, bestand: raum, stichtag: "2027-06-01" },
    });
    expect(st.http).toBe(200);
    expect(st.angewendet.filter((a) => a.mandantId === raum)).toEqual([]);

    const stand = await anfrage("/api/tarifwechsel/status", { token });
    expect(stand.http).toBe(200);
    expect(stand.eintraege[0].tarif).toBe("basis");
    expect(stand.geplant).toEqual([]);
    expect(stand.eintraege[0].historie.some((h) => h.ereignis === "automatisch_verworfen" && h.grund === "unter_grenze_vor_stichtag")).toBe(true);
    expect(stand.audit.some((a) => a.ereignis === "automatisch_verworfen" && a.grund === "unter_grenze_vor_stichtag")).toBe(true);
  }, 30_000);

  it("EXT-P0-01: Basis 101 -> 101 zweimal am 01.06. -> genau einmal Business ohne doppelte Historie/Audit", async () => {
    const raum = "w65-ext-p01-replay";
    const token = await raumMitLeitung(raum, "W65 Replay-Betrieb");
    await personenAuf(raum, token, 101);

    const vm = await anfrage("/api/tarifwechsel/vormerken", {
      methode: "POST",
      token,
      rumpf: {
        tarif: "basis",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
        stichtag: "2027-05-20",
      },
    });
    expect(vm.http).toBe(200);
    expect(vm.vorgemerkt.wirksamAb).toBe("2027-06-01");

    const st1 = await anfrage("/api/tarifwechsel/stichtag-pruefen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { mandantId: raum, bestand: raum, stichtag: "2027-06-01" },
    });
    expect(st1.http).toBe(200);
    expect(st1.angewendet, JSON.stringify(st1)).toHaveLength(1);
    expect(st1.angewendet[0]).toMatchObject({ mandantId: raum, vonTarif: "basis", zuTarif: "pro", wirksamAb: "2027-06-01" });

    const nach1 = await anfrage("/api/tarifwechsel/status", { token });
    const historieNach1 = nach1.eintraege[0].historie.length;
    const auditNach1 = nach1.audit.length;

    const st2 = await anfrage("/api/tarifwechsel/stichtag-pruefen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { mandantId: raum, bestand: raum, stichtag: "2027-06-01" },
    });
    expect(st2.http).toBe(200);
    expect(st2.angewendet).toEqual([]);
    expect(st2.verworfen).toEqual([]);

    const nach2 = await anfrage("/api/tarifwechsel/status", { token });
    expect(nach2.eintraege[0].tarif).toBe("pro");
    expect(nach2.eintraege[0].historie).toHaveLength(historieNach1);
    expect(nach2.audit).toHaveLength(auditNach1);
  }, 30_000);

  it("EXT-P0-01: stichtag-pruefen liest echten Bestand nach Austritt (101 -> 100) und verwirft ohne Upgrade", async () => {
    const raum = "w65-ext-p01-store-drop";
    const token = await raumMitLeitung(raum, "W65 Store-Drop-Betrieb");
    await personenAuf(raum, token, 101);

    const vm = await anfrage("/api/tarifwechsel/vormerken", {
      methode: "POST",
      token,
      rumpf: {
        tarif: "basis",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, standortPersonen: [101] },
        stichtag: "2027-05-20",
      },
    });
    expect(vm.http).toBe(200);
    expect(vm.status).toBe("vorgemerkt");

    /* Austritt der 101. Person im echten Store — ohne erneutes /vormerken oder /zuruecknehmen */
    const get = await anfrage("/api/bestand", { token });
    expect(get.http).toBe(200);
    const bestand = get.bestand;
    const m = bestand.mandanten.find((x) => x.id === raum);
    m.personen[m.personen.length - 1].austritt = "2027-05-31";
    const put = await anfrage("/api/bestand", {
      methode: "PUT",
      token,
      rumpf: { bestand, etag: get.etag },
    });
    expect(put.http, put.fehler || JSON.stringify(put)).toBe(200);

    const st = await anfrage("/api/tarifwechsel/stichtag-pruefen", {
      methode: "POST",
      token: betreiberToken,
      rumpf: { mandantId: raum, bestand: raum, stichtag: "2027-06-01" },
    });
    expect(st.http).toBe(200);
    expect(st.angewendet).toEqual([]);
    expect(st.verworfen).toHaveLength(1);
    expect(st.verworfen[0]).toMatchObject({ mandantId: raum, ereignis: "am_stichtag_verworfen", vonTarif: "basis", zielTarif: "pro" });

    const stand = await anfrage("/api/tarifwechsel/status", { token });
    expect(stand.eintraege[0].tarif).toBe("basis");
    expect(stand.geplant).toEqual([]);
  }, 30_000);

  it("EXT-P0-02a: standortPersonen bleibt erhalten (101+50 -> Enterprise 379 €, 100+100 -> Business 199 €, 200->201 -> Enterprise 379 €)", async () => {
    const raum = "w65-ext-p02-sites";
    const token = await raumMitLeitung(raum, "W65 Standorte-Betrieb");

    /* 101 + 50 über 2 Standorte -> Enterprise 379 € (+180 € ggü. Business) */
    const v10150 = await anfrage("/api/tarifwechsel/vorschau", {
      methode: "POST",
      token,
      rumpf: {
        tarif: "pro",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 151, standorte: 2, standortPersonen: [101, 50] },
        stichtag: "2027-05-20",
      },
    });
    expect(v10150.http).toBe(200);
    expect(v10150.vorschau).toMatchObject({ wechselErforderlich: true, zielTarif: "enterprise", monatlichePreisdifferenz: 180 });
    expect(v10150.hochstufung).toMatchObject({ hochstufung: true, zielTarif: "enterprise", monatlichePreisdifferenz: 180 });

    /* 100 + 100 über 2 Standorte -> bleibt Business 199 € */
    const v100100 = await anfrage("/api/tarifwechsel/vorschau", {
      methode: "POST",
      token,
      rumpf: {
        tarif: "pro",
        preisversion: PREISVERSION_1219,
        kennzahlen: { standortPersonen: [100, 100] },
        stichtag: "2027-05-20",
      },
    });
    expect(v100100.http).toBe(200);
    expect(v100100.vorschau).toMatchObject({ wechselErforderlich: false, zielTarif: "pro" });

    /* 200 -> Business 199 €, 201 -> Enterprise 379 € (1 Standort) */
    const v200 = await anfrage("/api/tarifwechsel/vorschau", {
      methode: "POST",
      token,
      rumpf: {
        tarif: "pro",
        preisversion: PREISVERSION_1219,
        kennzahlen: { standortPersonen: [200] },
        stichtag: "2027-05-20",
      },
    });
    expect(v200.http).toBe(200);
    expect(v200.vorschau).toMatchObject({ wechselErforderlich: false, zielTarif: "pro" });

    const v201 = await anfrage("/api/tarifwechsel/vorschau", {
      methode: "POST",
      token,
      rumpf: {
        tarif: "pro",
        preisversion: PREISVERSION_1219,
        kennzahlen: { standortPersonen: [201] },
        stichtag: "2027-05-20",
      },
    });
    expect(v201.http).toBe(200);
    expect(v201.vorschau).toMatchObject({ wechselErforderlich: true, zielTarif: "enterprise", monatlichePreisdifferenz: 180 });

    /* Vormerken bewahrt standortPersonen und merkt Enterprise vor */
    const vmEnt = await anfrage("/api/tarifwechsel/vormerken", {
      methode: "POST",
      token,
      rumpf: {
        tarif: "pro",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 151, standorte: 2, standortPersonen: [101, 50] },
        stichtag: "2027-05-20",
      },
    });
    expect(vmEnt.http).toBe(200);
    expect(vmEnt.vorgemerkt).toMatchObject({ vonTarif: "pro", zielTarif: "enterprise", monatlichePreisdifferenz: 180 });
    expect(vmEnt.vorgemerkt.kennzahlen.standortPersonen).toEqual([101, 50]);

    /* Inkonsistente Summen / fehlende Verteilung -> expliziter zuordnungsHinweis */
    const inkonsistent = await anfrage("/api/tarifwechsel/vorschau", {
      methode: "POST",
      token,
      rumpf: {
        tarif: "pro",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 150, standorte: 2, standortPersonen: [101, 50] },
        stichtag: "2027-05-20",
      },
    });
    expect(inkonsistent.http).toBe(200);
    expect(inkonsistent.vorschau.zielTarif).toBe("enterprise");
    expect(inkonsistent.zuordnungsHinweis).toMatch(/standortPersonen/);

    const unklar = await anfrage("/api/tarifwechsel/vorschau", {
      methode: "POST",
      token,
      rumpf: {
        tarif: "pro",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 151, standorte: 2 },
        stichtag: "2027-05-20",
      },
    });
    expect(unklar.http).toBe(200);
    expect(unklar.zuordnungsHinweis).toMatch(/standortPersonen/);

    /* Ungültiges standortPersonen -> 422 */
    for (const bad of [[101, -1], [101.5], ["101"], "101", null]) {
      const rBad = await anfrage("/api/tarifwechsel/vorschau", {
        methode: "POST",
        token,
        rumpf: {
          tarif: "pro",
          preisversion: PREISVERSION_1219,
          kennzahlen: { standortPersonen: bad },
          stichtag: "2027-05-20",
        },
      });
      expect(rBad.http, `bad=${JSON.stringify(bad)}`).toBe(422);
    }
  }, 30_000);
});

describe("W65 TarifwechselKarte mitServer={true}", () => {
  it("rendert Server-Sektion und Vormerken-Button bei 101 MA sauber", () => {
    const html = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { id: "mA", tarif: "basis", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, planer: 2 },
      stichtag: "2026-12-15",
      mitServer: true,
    }));
    expect(html).toContain("Gespeicherter Status &amp; Verlauf");
    expect(html).toContain("Hochstufung zum Folgemonat vormerken");
  });

  it("lässt Standard mitServer={false} unverändert ohne Server-Sektion", () => {
    const html = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { id: "mA", tarif: "basis", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, planer: 2 },
      stichtag: "2026-12-15",
    }));
    expect(html).not.toContain("Gespeicherter Status &amp; Verlauf");
  });
});
