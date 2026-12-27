// zeit-ok: wave32-auth-ux prüft Fail-Closed CENTRIC_PFEFFER, 2FA-403-Parität, 401-Reset und Alert-Farbe ohne Uhrzeitabhängigkeit
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import {
  Abgewiesen,
  vorgangsbuchLesen,
  vorgangsbuchSchreiben,
} from "../server/lib/betreiber-wiedererteilung.mjs";
import { ausfuehren as zugangNeuErteilen } from "../server/werkzeug/zugang-neu-erteilen.mjs";
import {
  ersteinrichtungGueltig,
  ersteinrichtungscodeAnlegen,
} from "../server/lib/zugangscode-ersteinrichtung.mjs";
import { betreiberZweifaktorZuruecksetzen } from "../server/lib/betreiber-zweifaktor.mjs";
import { accountAnlegen, emailBestaetigen, passwortSetzen } from "../server/lib/accounts.mjs";
import { anmelden as kontoAnmelden } from "../server/lib/accountanmeldung.mjs";
import { kontoFaktorPflichtVermerken } from "../server/lib/kontowiderrufbuch.mjs";
import { passwortAblegen } from "../server/lib/passwoerter.mjs";
import { freigegebenerStand, standFuerPruefungen } from "../server/lib/einwilligung.mjs";
import { C } from "../src/farben.js";
import anmeldungHandler, { COOKIE } from "../server/funktionen/anmeldung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SYNTH_PFEFFER = "wave32-auth-ux-synth-pfeffer-0123456789abcdef";
const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const PASSWORT = "Nordwind und Sonne 1846";
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_PUBLIC_REGISTRATION",
  "CENTRIC_BETREIBER_WR4_FREIGABE",
  "NODE_ENV",
];

let tmpRoot;
let datenDir;
let zustandDir;
let store;
let savedEnv;
let ipNr = 0;

function snapshotEnv() {
  const s = {};
  for (const k of ENV_KEYS) s[k] = process.env[k];
  return s;
}

function restoreEnv(s) {
  for (const k of ENV_KEYS) {
    if (s[k] === undefined) delete process.env[k];
    else process.env[k] = s[k];
  }
}

async function kontoAnfrage(pfad, { methode = "GET", keks = null, rumpf = null } = {}) {
  ipNr += 1;
  const headers = {
    host: WIRT,
    origin: EIGEN,
    "x-forwarded-for": `10.32.${Math.floor(ipNr / 250) + 1}.${(ipNr % 250) + 1}`,
  };
  if (keks) headers.cookie = `${COOKIE}=${keks}`;
  if (methode !== "GET") headers["content-type"] = "application/json";
  const res = await anmeldungHandler(
    new Request(`${EIGEN}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }),
  );
  const text = await res.text();
  let daten = {};
  try {
    daten = JSON.parse(text);
  } catch {
    /* leer */
  }
  return { status: res.status, headers: res.headers, daten, text };
}

beforeAll(async () => {
  savedEnv = snapshotEnv();
  tmpRoot = await mkdtemp(path.join(tmpdir(), "centric-w32-auth-ux-"));
  datenDir = path.join(tmpRoot, "daten");
  zustandDir = path.join(tmpRoot, "zustand");
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
  process.env.NODE_ENV = "test";
  store = getStore({ name: "centric", consistency: "strong" });
});

beforeEach(() => {
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
  process.env.NODE_ENV = "test";
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;
});

afterAll(async () => {
  restoreEnv(savedEnv);
  await rm(tmpRoot, { recursive: true, force: true });
});

describe("Wave 32 Auth/2FA Defense-in-Depth & UX Fixes", () => {
  it("betreiber-wiedererteilung: vorgangsbuchLesen/-Schreiben fail-closed ohne oder mit Leerzeichen-Pfeffer", async () => {
    const leerZustand = path.join(tmpRoot, "zustand-wiedererteilung-leer");

    for (const bad of [undefined, "", "   "]) {
      if (bad === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = bad;

      await expect(vorgangsbuchLesen(leerZustand)).rejects.toThrow(Abgewiesen);
      await expect(vorgangsbuchLesen(leerZustand)).rejects.toThrow(/CENTRIC_PFEFFER/);
      await expect(
        vorgangsbuchSchreiben(leerZustand, { schritt: "probe", aktenzeichen: "AZ-1" }),
      ).rejects.toThrow(/CENTRIC_PFEFFER/);
    }
    expect(existsSync(path.join(leerZustand, "betreiber-wiedererteilungen.jsonl"))).toBe(false);

    // Mit Pfeffer: Schreiben & Prüfen der HMAC-Kette klappt; danach schlägt Lesen ohne/mit Whitespace-Pfeffer fehl.
    process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
    const okZustand = await mkdtemp(path.join(tmpRoot, "zustand-wiedererteilung-ok-"));
    try {
      await vorgangsbuchSchreiben(okZustand, { schritt: "kontakt", kontakt: "K-1" });
      expect(await vorgangsbuchLesen(okZustand)).toHaveLength(1);

      process.env.CENTRIC_PFEFFER = "   ";
      await expect(vorgangsbuchLesen(okZustand)).rejects.toThrow(/CENTRIC_PFEFFER/);
      delete process.env.CENTRIC_PFEFFER;
      await expect(vorgangsbuchLesen(okZustand)).rejects.toThrow(/CENTRIC_PFEFFER/);
    } finally {
      await rm(okZustand, { recursive: true, force: true });
    }
  });

  it("zugang-neu-erteilen: whitespace-only CENTRIC_PFEFFER wird vor der Code-Abfrage abgewiesen", async () => {
    for (const bad of [undefined, "", "   ", "\t\n"]) {
      let gefragt = false;
      const env = { ...process.env, CENTRIC_PFEFFER: bad };
      const res = await zugangNeuErteilen(
        ["vorschau", "--raum", "b-probe", "--betrieb", "m1", "--person", "p1", "--art", "code", "--anfrage-am", "2026-12-27"],
        env,
        {
          eingabe: async () => {
            gefragt = true;
            return { code: "x", totp: "000000" };
          },
          terminal: true,
        },
      );
      expect(res.ok).toBe(false);
      expect(res.text).toMatch(/müssen gesetzt sein/);
      expect(gefragt).toBe(false);
    }
  });

  it("zugangscode-ersteinrichtung: pruefwert/Anlage/Prüfung fail-closed bei whitespace-only CENTRIC_PFEFFER", async () => {
    const q = await readFile(path.join(WURZEL, "server/lib/zugangscode-ersteinrichtung.mjs"), "utf8");
    const pruefwertStart = q.indexOf("function pruefwert(");
    const pruefwertBlock = q.slice(pruefwertStart, q.indexOf("}", pruefwertStart) + 1);
    expect(pruefwertBlock).toContain("!pfeffer.trim()");

    for (const bad of [undefined, "", "   "]) {
      if (bad === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = bad;

      expect(
        await ersteinrichtungscodeAnlegen(store, {
          raum: "r-w32",
          mandantId: "m1",
          person: "p1",
        }),
      ).toEqual({ ok: false, grund: "pfeffer" });

      expect(
        ersteinrichtungGueltig(
          {
            rolle: "leitung",
            bestand: "r-w32",
            ersteinrichtung: {
              bis: new Date(Date.now() + 3600_000).toISOString(),
              pruefwert: "e1:" + "0".repeat(64),
            },
          },
          "AAAA-BBBB-CCCC-DDDD",
        ),
      ).toBe(false);
    }
  });

  it("betreiber-zweifaktor: betreiberZweifaktorZuruecksetzen weist whitespace-only/leeres env.CENTRIC_PFEFFER fail-closed ab", async () => {
    for (const bad of [undefined, "", "   ", "\t "]) {
      const r = await betreiberZweifaktorZuruecksetzen({
        store,
        code: "SYNTH-BETREIBER-CODE",
        env: { CENTRIC_BETREIBER_WR4_FREIGABE: "1", CENTRIC_PFEFFER: bad },
        verz: zustandDir,
      });
      expect(r).toEqual({ ok: false, grund: "CENTRIC_PFEFFER ist nicht gesetzt" });
    }

    // Ohne eigenen CENTRIC_PFEFFER-Schlüssel im env-Objekt bleibt der Fallback auf process.env.CENTRIC_PFEFFER erhalten.
    const rFallback = await betreiberZweifaktorZuruecksetzen({
      store,
      code: "UNBEKANNTER-CODE-FALLBACK",
      env: { CENTRIC_BETREIBER_WR4_FREIGABE: "1" },
      verz: zustandDir,
    });
    expect(rFallback).toEqual({ ok: false, grund: "Kein gültiger Betreibercode" });
  });

  it("anmeldung.mjs: p.grund === 'zweifaktor' liefert auf sitzung, mitgliedschaften, testbetrieb und betrieb konsistent 403 zweifaktor-pflicht", async () => {
    const vorherStand = freigegebenerStand();
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    standFuerPruefungen("w32-test-stand");
    try {
      const angelegt = await accountAnlegen(store, { email: "w32-2fa@example.org" });
      expect(angelegt.ok).toBe(true);
      await emailBestaetigen(store, angelegt.account.id);
      await passwortSetzen(store, angelegt.account.id, await passwortAblegen(PASSWORT));

      const an = async () => {
        const login = await kontoAnmelden(store, { email: "w32-2fa@example.org", passwort: PASSWORT });
        expect(login.ok).toBe(true);
        return login.token;
      };

      // Erst ohne Faktorpflicht anmelden, dann Pflicht im Konto-Widerrufbuch vermerken → sitzungPruefen liefert grund: "zweifaktor".
      const tSitzung = await an();
      const tMitgl = await an();
      const tTestbetrieb = await an();
      const tBetrieb = await an();
      await kontoFaktorPflichtVermerken(store, angelegt.account.id);

      for (const [pfad, methode, keks, rumpf] of [
        ["/api/account/sitzung", "GET", tSitzung, null],
        ["/api/account/mitgliedschaften", "GET", tMitgl, null],
        ["/api/account/testbetrieb", "POST", tTestbetrieb, {}],
        ["/api/account/betrieb", "POST", tBetrieb, { raum: "t-irgendein" }],
      ]) {
        const r = await kontoAnfrage(pfad, { methode, keks, rumpf });
        expect(r.status, `${pfad}: ${r.text}`).toBe(403);
        expect(r.daten.fehler, pfad).toBe("zweifaktor-pflicht");
        expect(r.daten.zweifaktor, pfad).toBe("einrichten");
        expect(r.headers.get("set-cookie") || "", pfad).toContain("Max-Age=0");
      }

      // Gegenprobe: fehlendes Cookie bleibt 401 auf allen Endpunkten.
      for (const [pfad, methode, rumpf] of [
        ["/api/account/sitzung", "GET", null],
        ["/api/account/mitgliedschaften", "GET", null],
        ["/api/account/testbetrieb", "POST", {}],
        ["/api/account/betrieb", "POST", { raum: "t-irgendein" }],
      ]) {
        const r = await kontoAnfrage(pfad, { methode, rumpf });
        expect(r.status, `ohne Cookie ${pfad}`).toBe(401);
      }
    } finally {
      standFuerPruefungen(vorherStand);
    }
  });

  it("src/konto.jsx: TestbetriebAnlegen setzt bei 401 wie oeffnen sauber auf stand = { art: 'maske' } zurück", async () => {
    const q = await readFile(path.join(WURZEL, "src/konto.jsx"), "utf8");
    const callIdx = q.indexOf("<TestbetriebAnlegen");
    const callBlock = q.slice(callIdx, q.indexOf("/>", callIdx) + 2);
    expect(callBlock).toContain("onSitzungBeendet=");
    expect(callBlock).toContain('setEmail(stand.email || ""); setStand({ art: "maske" });');

    const fnIdx = q.indexOf("export function TestbetriebAnlegen(");
    const fnBlock = q.slice(fnIdx, q.indexOf("export function FaktorEinrichten(", fnIdx));
    expect(fnBlock).toContain("onSitzungBeendet");
    expect(fnBlock).toContain("x.status === 401 && onSitzungBeendet");
  });

  it("src/ansichten/mailbestaetigung.jsx: role='alert' nutzt Crystal-1.5-Fehlerfarbe C.danger statt C.dim", async () => {
    const q = await readFile(path.join(WURZEL, "src/ansichten/mailbestaetigung.jsx"), "utf8");
    expect(q).toContain('role={istFehler ? "alert" : "status"}');
    expect(q).toContain("color: istFehler ? C.danger : C.dim");
    expect(C.danger).toBeTruthy();
    expect(C.danger).not.toBe(C.dim);
  });
});
