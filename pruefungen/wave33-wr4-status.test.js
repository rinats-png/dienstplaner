// zeit-ok: Date.now() wird fuer isolierte Sitzungs-, Frist- und WR-4-Testdaten genutzt
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import handler, { config } from "../server/funktionen/betreiber-wr4-status.mjs";
import { getStore } from "../server/lib/ablage.mjs";
import { sitzungAnlegen } from "../server/lib/sitzungen.mjs";
import {
  WR4_VORGANGSBUCH,
  wr4FallEroeffnen,
  wr4FallFreigeben,
  wr4VertrauenspersonHinterlegen,
  wr4VertrauenspersonWiderrufen,
} from "../server/lib/betreiber-wiederherstellung.mjs";

const WIRT = "127.0.0.1:3000";
const BASIS = `http://${WIRT}`;
const SYNTH_PFEFFER = "wave33-wr4-status-synth-pfeffer-0123456789abcdef";
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_BETREIBER_WR4_FREIGABE",
  "CENTRIC_BETREIBER_2FA_PFLICHT",
  "NODE_ENV",
];

const ERLAUBTE_SCHLUESSEL = [
  "ok",
  "aktiv",
  "schalterAn",
  "stand",
  "vertrauenspersonen",
  "vertrauenspersonenGesamt",
  "buchOk",
  "buchEintraege",
  "offeneFaelle",
  "freigegebeneFaelle",
].sort();

const SECRET_LEAK_PATTERNS = [
  /\b(?:CENTRIC_PFEFFER|CENTRIC_ADMIN|CENTRIC_BETREIBER_WR4_FREIGABE|RESEND_API_KEY|VAPID_PRIVATE|REDIS_REST_TOKEN|GEMINI_API_KEY|OPENAI_API_KEY|AWS_SECRET_ACCESS_KEY)\s*[:=]?/i,
  /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/,
  /"(?:passwortHash|passwordHash|pfeffer|totpSecret|geheimnis|privateKey|apiKey|zugangscode|cookie|sessionToken|token|tokenHash|hash|vpId|fallId|personId|zugangKennung|faktorId|aktenzeichen|notiz)"/i,
];

let savedEnv;
let tmpRoot;
let datenDir;
let zustandDir;
let store;
let ipZaehler = 0;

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

async function aufrufen(pfad = "/api/betreiber/wr4/status", { method = "GET", token = null, body = undefined } = {}) {
  ipZaehler += 1;
  const headers = {
    host: WIRT,
    origin: BASIS,
    "x-forwarded-for": `10.33.${Math.floor(ipZaehler / 250) + 1}.${(ipZaehler % 250) + 1}`,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await handler(
    new Request(`${BASIS}${pfad}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
  );
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* kein JSON */
  }
  return { status: res.status, headers: res.headers, text, json };
}

function pruefeSicherheitsHeader(headers) {
  expect(headers.get("cache-control")).toBe("no-store");
  expect(headers.get("x-content-type-options")).toBe("nosniff");
  expect(headers.get("content-type")).toContain("application/json");
}

function pruefeKeineLeaks(text, verboten = []) {
  for (const re of SECRET_LEAK_PATTERNS) {
    expect(text).not.toMatch(re);
  }
  expect(text).not.toMatch(/\bvp-[0-9a-f]{16}\b/i);
  expect(text).not.toMatch(/\bW-[A-Z0-9]{16}\b/);
  expect(text).not.toMatch(/[0-9a-f]{16,}/i);
  for (const wert of verboten) {
    if (wert) expect(text).not.toContain(wert);
  }
}

beforeAll(async () => {
  savedEnv = snapshotEnv();
  tmpRoot = await mkdtemp(path.join(tmpdir(), "centric-w33-wr4-status-"));
  datenDir = path.join(tmpRoot, "daten");
  zustandDir = path.join(tmpRoot, "zustand");
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
  process.env.NODE_ENV = "test";
  delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;
  delete process.env.CENTRIC_BETREIBER_2FA_PFLICHT;
  store = getStore({ name: "centric", consistency: "strong" });
});

beforeEach(() => {
  delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;
  delete process.env.CENTRIC_BETREIBER_2FA_PFLICHT;
});

afterAll(async () => {
  restoreEnv(savedEnv);
  await rm(tmpRoot, { recursive: true, force: true });
});

describe("W05c / ID 68: GET /api/betreiber/wr4/status", () => {
  it("exportiert exakt den erwarteten Pfad mit Lesegrenze", () => {
    expect(config).toEqual({ path: "/api/betreiber/wr4/status", lesegrenze: true });
  });

  it("weist Nicht-GET-Methoden mit 405 und Allow: GET ab", async () => {
    const bt = await sitzungAnlegen({
      rolle: "betreiber",
      zweifaktor: true,
      bestand: "wr4test",
      konto: "bt-methode",
      person: "bt-methode",
    });
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const unauth = await aufrufen("/api/betreiber/wr4/status", { method, body: {} });
      expect(unauth.status, `unauth ${method}`).toBe(405);
      expect(unauth.headers.get("allow")).toBe("GET");
      pruefeSicherheitsHeader(unauth.headers);

      const auth = await aufrufen("/api/betreiber/wr4/status", { method, token: bt.token, body: {} });
      expect(auth.status, `auth ${method}`).toBe(405);
      expect(auth.headers.get("allow")).toBe("GET");
      pruefeSicherheitsHeader(auth.headers);
    }
  });

  it("schließt fail-closed bei fehlender Sitzung (401) und ohne 2FA (401 + Sitzungsende)", async () => {
    const unauth = await aufrufen("/api/betreiber/wr4/status");
    expect(unauth.status).toBe(401);
    pruefeSicherheitsHeader(unauth.headers);
    pruefeKeineLeaks(unauth.text);

    const ohne2fa = await sitzungAnlegen({
      rolle: "betreiber",
      zweifaktor: false,
      bestand: "wr4test",
      konto: "bt-ohne2fa",
      person: "bt-ohne2fa",
    });
    const res1 = await aufrufen("/api/betreiber/wr4/status", { token: ohne2fa.token });
    expect(res1.status).toBe(401);
    expect(res1.json?.zweifaktor).toBe("neu-anmelden");
    pruefeSicherheitsHeader(res1.headers);
    pruefeKeineLeaks(res1.text);

    const res2 = await aufrufen("/api/betreiber/wr4/status", { token: ohne2fa.token });
    expect(res2.status).toBe(401);
    expect(res2.json?.zweifaktor).toBeUndefined();
  });

  it("weist Nicht-Betreiber, Demo und Sonderrollen mit 403 ab (gefälschtes nurSicherung-t: mit 401)", async () => {
    const faelle = [
      { label: "leitung", erwartet: 403, felder: { rolle: "leitung", zweifaktor: true, mandantId: "m-1" } },
      { label: "demo", erwartet: 403, felder: { rolle: "betreiber", zweifaktor: true, demo: true } },
      { label: "nurSicherung", erwartet: 401, felder: { rolle: "betreiber", zweifaktor: true, nurSicherung: true } },
      { label: "intelligence", erwartet: 403, felder: { rolle: "betreiber", zweifaktor: true, intelligence: true } },
      { label: "platzhalter", erwartet: 403, felder: { rolle: "betreiber", zweifaktor: true, platzhalter: true } },
    ];
    for (const { label, erwartet, felder } of faelle) {
      const s = await sitzungAnlegen({
        ...felder,
        bestand: "wr4test",
        konto: `k-${label}`,
        person: `p-${label}`,
      });
      const res = await aufrufen("/api/betreiber/wr4/status", { token: s.token });
      expect(res.status, label).toBe(erwartet);
      pruefeSicherheitsHeader(res.headers);
      pruefeKeineLeaks(res.text);
    }
  });

  it("liefert den fail-closed WR-4-Status (inaktiv → ausstehend → aktiv → widerrufen) ohne Secrets/Rohdaten", async () => {
    const bt = await sitzungAnlegen({
      rolle: "betreiber",
      zweifaktor: true,
      bestand: "wr4test",
      konto: "bt-ok",
      person: "bt-ok",
    });

    // 1. Default: Schalter AUS, Register leer
    const leer = await aufrufen("/api/betreiber/wr4/status", { token: bt.token });
    expect(leer.status).toBe(200);
    pruefeSicherheitsHeader(leer.headers);
    expect(Object.keys(leer.json).sort()).toEqual(ERLAUBTE_SCHLUESSEL);
    expect(leer.json).toEqual({
      ok: true,
      aktiv: false,
      schalterAn: false,
      stand: "inaktiv",
      vertrauenspersonen: 0,
      vertrauenspersonenGesamt: 0,
      buchOk: true,
      buchEintraege: 0,
      offeneFaelle: 0,
      freigegebeneFaelle: 0,
    });
    pruefeKeineLeaks(leer.text, [SYNTH_PFEFFER]);

    // 2. Nicht exakt "1" bleibt fail-closed AUS
    process.env.CENTRIC_BETREIBER_WR4_FREIGABE = "true";
    const falschWert = await aufrufen("/api/betreiber/wr4/status", { token: bt.token });
    expect(falschWert.status).toBe(200);
    expect(falschWert.json.schalterAn).toBe(false);
    expect(falschWert.json.aktiv).toBe(false);
    expect(falschWert.json.stand).toBe("inaktiv");

    // 3. Schalter AN, aber noch keine Vertrauensperson -> ausstehend (aktiv: false)
    process.env.CENTRIC_BETREIBER_WR4_FREIGABE = "1";
    const ausstehend = await aufrufen("/api/betreiber/wr4/status", { token: bt.token });
    expect(ausstehend.status).toBe(200);
    expect(ausstehend.json).toEqual({
      ok: true,
      aktiv: false,
      schalterAn: true,
      stand: "ausstehend",
      vertrauenspersonen: 0,
      vertrauenspersonenGesamt: 0,
      buchOk: true,
      buchEintraege: 0,
      offeneFaelle: 0,
      freigegebeneFaelle: 0,
    });

    // 4. Vertrauensperson + offener Fall + freigegebener Fall -> aktiv (Schema-Match zu ID 68 Live-Proof)
    const vpPerson = "vp-person-geheim-42";
    const vpZugang = "vp-zugang-geheim-42";
    const vpFaktor = "vp-faktor-geheim-42";
    const vpAkteur = "admin-benennend-99";
    const vpNotiz = "Notiz darf nie erscheinen";
    const aktenzeichen = "AZ-WR4-GEHEIM-2026";
    const jetzt = Date.now();
    const traeger = {
      id: "traeger-bt-1",
      personId: "betreiber:traeger-bt-1",
      zugangKennung: "bt-zugang-kennung-1",
      faktorKennung: "bt-faktor-kennung-1",
    };

    const vp = await wr4VertrauenspersonHinterlegen({
      store,
      personId: vpPerson,
      zugangKennung: vpZugang,
      faktorId: vpFaktor,
      verifikationsArt: "persoenlich",
      hinterlegtVon: vpAkteur,
      notiz: vpNotiz,
      traeger,
      ms: jetzt - 20_000,
      env: process.env,
      verz: zustandDir,
    });
    expect(vp.ok).toBe(true);

    const fallOffen = await wr4FallEroeffnen({
      store,
      traeger,
      ms: jetzt - 15_000,
      env: process.env,
      verz: zustandDir,
    });
    expect(fallOffen.ok).toBe(true);

    const fallFrei = await wr4FallEroeffnen({
      store,
      traeger,
      ms: jetzt - 10_000,
      env: process.env,
      verz: zustandDir,
    });
    expect(fallFrei.ok).toBe(true);

    const frei = await wr4FallFreigeben({
      store,
      fallId: fallFrei.fallId,
      vpId: vp.id,
      bestaetigung: {
        personId: vpPerson,
        zugangKennung: vpZugang,
        faktorId: vpFaktor,
        verfahren: "persoenlich",
        aktenzeichen,
      },
      ms: jetzt - 5_000,
      env: process.env,
      verz: zustandDir,
    });
    expect(frei.ok).toBe(true);

    const aktivRes = await aufrufen("/api/betreiber/wr4/status", { token: bt.token });
    expect(aktivRes.status).toBe(200);
    pruefeSicherheitsHeader(aktivRes.headers);
    expect(Object.keys(aktivRes.json).sort()).toEqual(ERLAUBTE_SCHLUESSEL);
    expect(aktivRes.json).toEqual({
      ok: true,
      aktiv: true,
      schalterAn: true,
      stand: "aktiv",
      vertrauenspersonen: 1,
      vertrauenspersonenGesamt: 1,
      buchOk: true,
      buchEintraege: 4,
      offeneFaelle: 1,
      freigegebeneFaelle: 1,
    });
    // Exakter Schema-Match zu RUN-BETREIBER-2FA-LIVE-PROOF-2026-12-26.mjs (ID 68)
    expect(
      aktivRes.json.aktiv === true
      && aktivRes.json.schalterAn === true
      && Number(aktivRes.json.vertrauenspersonen || 0) >= 1,
    ).toBe(true);
    pruefeKeineLeaks(aktivRes.text, [
      vp.id,
      vpPerson,
      vpZugang,
      vpFaktor,
      vpAkteur,
      vpNotiz,
      aktenzeichen,
      traeger.id,
      traeger.personId,
      traeger.zugangKennung,
      traeger.faktorKennung,
      fallOffen.fallId,
      fallFrei.fallId,
      frei.token,
      SYNTH_PFEFFER,
    ]);

    // 5. Schalter wieder AUS bei aktiver Vertrauensperson -> inaktiv, aber Anzahl bleibt sachlich
    delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;
    const schalterAus = await aufrufen("/api/betreiber/wr4/status", { token: bt.token });
    expect(schalterAus.status).toBe(200);
    expect(schalterAus.json.aktiv).toBe(false);
    expect(schalterAus.json.schalterAn).toBe(false);
    expect(schalterAus.json.stand).toBe("inaktiv");
    expect(schalterAus.json.vertrauenspersonen).toBe(1);

    // 6. Nach Widerruf der Vertrauensperson -> 0 aktive VP, freigegebener Fall sofort widerrufen
    process.env.CENTRIC_BETREIBER_WR4_FREIGABE = "1";
    const wid = await wr4VertrauenspersonWiderrufen({
      store,
      vpId: vp.id,
      widerrufenVon: vpAkteur,
      grund: "Testwiderruf",
      ms: jetzt - 1_000,
      verz: zustandDir,
    });
    expect(wid.ok).toBe(true);

    const nachWid = await aufrufen("/api/betreiber/wr4/status", { token: bt.token });
    expect(nachWid.status).toBe(200);
    expect(nachWid.json.ok).toBe(true);
    expect(nachWid.json.aktiv).toBe(false);
    expect(nachWid.json.schalterAn).toBe(true);
    expect(nachWid.json.stand).toBe("ausstehend");
    expect(nachWid.json.vertrauenspersonen).toBe(0);
    expect(nachWid.json.vertrauenspersonenGesamt).toBe(1);
    expect(nachWid.json.offeneFaelle).toBe(1);
    expect(nachWid.json.freigegebeneFaelle).toBe(0);
    pruefeKeineLeaks(nachWid.text, [vp.id, vpPerson, frei.token, aktenzeichen, SYNTH_PFEFFER]);
  });

  it("schließt fail-closed bei manipuliertem WR-4-Vorgangsbuch ohne Pfad-/Fehler-Leak", async () => {
    const bt = await sitzungAnlegen({
      rolle: "betreiber",
      zweifaktor: true,
      bestand: "wr4test",
      konto: "bt-tamper",
      person: "bt-tamper",
    });
    process.env.CENTRIC_BETREIBER_WR4_FREIGABE = "1";
    const buchPfad = path.join(zustandDir, WR4_VORGANGSBUCH);
    await appendFile(buchPfad, '{"v":1,"nr":999,"hmac":"manipuliert"}\n', "utf8").catch(async () => {
      await writeFile(buchPfad, '{"v":1,"nr":999,"hmac":"manipuliert"}\n', "utf8");
    });

    const res = await aufrufen("/api/betreiber/wr4/status", { token: bt.token });
    expect(res.status).toBe(200);
    pruefeSicherheitsHeader(res.headers);
    expect(res.json).toEqual({
      ok: false,
      aktiv: false,
      schalterAn: true,
      stand: "fehler",
      vertrauenspersonen: 0,
      vertrauenspersonenGesamt: null,
      buchOk: false,
      buchEintraege: null,
      offeneFaelle: null,
      freigegebeneFaelle: null,
    });
    pruefeKeineLeaks(res.text, [zustandDir, WR4_VORGANGSBUCH, "manipuliert", SYNTH_PFEFFER]);
  });
});
