// zeit-ok: TOTP-Einrichtung/Prüfung im selben Lauf nutzt relative ms-Abstände und reale Prozesszeit im Server-Handler
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { getStore } from "../server/lib/ablage.mjs";
import * as WR4 from "../server/lib/betreiber-wiederherstellung.mjs";
import {
  FEHLVERSUCHE_MAX,
  CODE_FRIST_MS,
  adressWert,
  mailbestaetigungModus,
  mailbestaetigungOhnePfeffer,
} from "../server/lib/mailbestaetigung.mjs";
import { neuHash, pfeffrig } from "../server/lib/codes.mjs";
import {
  FREIGEGEBENER_STAND,
  DEMO_STAND,
  freigegebenerStand,
  rechtstextStand,
  standFuerPruefungen,
} from "../server/lib/einwilligung.mjs";
import { oeffentlicheRegistrierungOffen } from "../server/lib/registrierung-schalter.mjs";
import { einladungNachweisOhneGesamt } from "../server/lib/schalter.mjs";
import {
  GRENZEN,
  EINLADUNG_ANNEHMEN_GESAMT,
  herkunftStreng,
  herkunftErlaubt,
} from "../server/lib/schutz.mjs";
import {
  WIEDERHERSTELLUNG_ANZAHL,
  WIEDERHERSTELLUNG_ALPHABET,
  base32Dekodieren,
  codePruefen,
  entschluesseln,
  hotp,
  totp,
  verschluesseln,
  wiederherstellungCodeNeu,
  wiederherstellungEpocheQuelle,
  wiederherstellungErzeugen,
  wiederherstellungZerlegen,
  zweifaktorBeginnen,
  zweifaktorBestaetigen,
  zweifaktorMoeglich,
  zweifaktorPruefen,
} from "../server/lib/zweifaktor.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { SEPA_BUCHUNG_AKTIV, SEPA_LIVE_FREIGEGEBEN } from "../server/lib/sepa-mandat.mjs";
import {
  accountAnlegen,
  emailBestaetigen,
  passwortSetzen,
} from "../server/lib/accounts.mjs";
import {
  anmelden as kontoAnmelden,
  kontoFaktorAktion,
  sitzungPruefen as kontoSitzungPruefen,
} from "../server/lib/accountanmeldung.mjs";
import { passwortAblegen } from "../server/lib/passwoerter.mjs";
import { ersteinrichtungscodeAnlegen } from "../server/lib/zugangscode-ersteinrichtung.mjs";
import { testbetriebFuerAccountAnlegen } from "../server/lib/provisionierung.mjs";
import { sitzungsSpeicher } from "../server/lib/sitzungen.mjs";
import anmeldungHandler, { COOKIE } from "../server/funktionen/anmeldung.mjs";
import startenHandler, { selbststartOffen } from "../server/funktionen/starten.mjs";

const SYNTH_PFEFFER = "wave30-synth-pfeffer-nur-test-0123456789abcdef";
const T0 = Date.UTC(2026, 11, 27, 8, 0, 0);
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_PFEFFER",
  "CENTRIC_BETREIBER_WR4_FREIGABE",
  "CENTRIC_PUBLIC_REGISTRATION",
  "CENTRIC_DEMO_REGISTRIERUNG",
  "CENTRIC_SELBSTSTART",
  "CENTRIC_MAILBESTAETIGUNG",
  "CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT",
  "CENTRIC_BASIS",
  "NODE_ENV",
];

let tmpRoot;
let datenDir;
let zustandDir;
let store;
let savedEnv;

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

beforeAll(async () => {
  savedEnv = snapshotEnv();
  tmpRoot = await mkdtemp(path.join(tmpdir(), "centric-w30-konten-2fa-"));
  datenDir = path.join(tmpRoot, "daten");
  zustandDir = path.join(tmpRoot, "zustand");
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
  process.env.CENTRIC_BASIS = "https://app.centric-dienstplanung.de";
  process.env.NODE_ENV = "test";
  store = getStore({ name: "centric", consistency: "strong" });
  wiederherstellungEpocheQuelle(null);
});

beforeEach(() => {
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
  process.env.CENTRIC_BASIS = "https://app.centric-dienstplanung.de";
  process.env.NODE_ENV = "test";
  delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
  delete process.env.CENTRIC_SELBSTSTART;
  delete process.env.CENTRIC_MAILBESTAETIGUNG;
  delete process.env.CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT;
});

afterEach(() => {
  wiederherstellungEpocheQuelle(null);
});

afterAll(async () => {
  restoreEnv(savedEnv);
  await rm(tmpRoot, { recursive: true, force: true });
});

describe("Wave 30 Konten, Anmeldung & 2FA Audit", () => {
  it("W30-F1 (68): WR-4 Vorgangsbuch verweigert Lesen/Schreiben/Anlage fail-closed ohne CENTRIC_PFEFFER", async () => {
    const leerZustand = path.join(tmpRoot, "zustand-ohne-pfeffer");
    const traeger = { id: "t-w30", personId: "op-w30", zugangKennung: "op-w30-z", faktorKennung: "op-w30-f" };
    const envAn = { CENTRIC_BETREIBER_WR4_FREIGABE: "1" };

    for (const badPfeffer of [undefined, "", "   "]) {
      if (badPfeffer === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = badPfeffer;

      const lesen = await WR4.wr4BuchLesen({ verz: leerZustand });
      expect(lesen.ok).toBe(false);
      expect(lesen.grund).toMatch(/CENTRIC_PFEFFER/);

      const schreiben = await WR4.wr4BuchSchreiben({ zeitMs: T0, ereignis: "probe" }, { verz: leerZustand });
      expect(schreiben.ok).toBe(false);
      expect(schreiben.grund).toMatch(/CENTRIC_PFEFFER/);

      const vp = await WR4.wr4VertrauenspersonHinterlegen({
        store,
        personId: "vp-w30",
        zugangKennung: "vp-w30-z",
        faktorId: "vp-w30-f",
        verifikationsArt: "persoenlich",
        hinterlegtVon: "admin-w30",
        traeger,
        ms: T0,
        env: envAn,
        verz: leerZustand,
      });
      expect(vp.ok).toBe(false);
      expect(vp.grund).toMatch(/CENTRIC_PFEFFER/);

      const fall = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0, env: envAn, verz: leerZustand });
      expect(fall.ok).toBe(false);
      expect(fall.grund).toMatch(/CENTRIC_PFEFFER/);

      const pruef = await WR4.wr4FreigabePruefenUndVormerken({
        store,
        fallId: "W-AAAAAAAAAAAAAAAA",
        token: "synth-token",
        traeger,
        ms: T0,
        env: envAn,
        verz: leerZustand,
      });
      expect(pruef.ok).toBe(false);
      expect(pruef.grund).toMatch(/CENTRIC_PFEFFER/);
    }

    expect(existsSync(path.join(leerZustand, WR4.WR4_VORGANGSBUCH))).toBe(false);

    // Mit gesetztem Pfeffer bleibt der reguläre WR-4-Weg (inkl. Vier-Augen & Default-Off-Schalter) intakt.
    process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
    const zMitPfeffer = path.join(tmpRoot, "zustand-mit-pfeffer");
    expect((await WR4.wr4BuchLesen({ verz: zMitPfeffer })).ok).toBe(true);
    expect(WR4.wr4SchalterAn({ CENTRIC_BETREIBER_WR4_FREIGABE: "true" })).toBe(false);
    expect((await WR4.wr4VertrauenspersonHinterlegen({
      store,
      personId: "vp-w30-ok",
      zugangKennung: "vp-w30-ok-z",
      faktorId: "vp-w30-ok-f",
      verifikationsArt: "email",
      hinterlegtVon: "admin-w30",
      traeger,
      ms: T0,
      env: envAn,
      verz: zMitPfeffer,
    })).ok).toBe(false);
  });

  it("02.04/02.05/03.03: Gates bleiben getrennt und FREIGEGEBENER_STAND/Zahlung hart geschlossen", async () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SEPA_BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_LIVE_FREIGEGEBEN).toBe(false);

    const vorherStand = freigegebenerStand();
    standFuerPruefungen(null);
    try {
      expect(freigegebenerStand()).toBeNull();
      process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
      process.env.CENTRIC_SELBSTSTART = "true";
      expect(oeffentlicheRegistrierungOffen()).toBe(false);
      expect(selbststartOffen()).toBe(false);

      // DEMO_STAND öffnet niemals den öffentlichen Selbststart /starten
      process.env.CENTRIC_DEMO_REGISTRIERUNG = "true";
      expect(rechtstextStand()).toBe(DEMO_STAND);
      expect(selbststartOffen()).toBe(false);

      const startenRes = await startenHandler(new Request("https://app.centric-dienstplanung.de/starten", {
        method: "POST",
        headers: { origin: "https://app.centric-dienstplanung.de", "content-type": "application/json" },
        body: JSON.stringify({ name: "Synth Testbetrieb" }),
      }));
      expect(startenRes.status).toBe(403);

      delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
      const tbRes = await anmeldungHandler(new Request("https://app.centric-dienstplanung.de/api/account/testbetrieb", {
        method: "POST",
        headers: { origin: "https://app.centric-dienstplanung.de", "content-type": "application/json" },
        body: "{}",
      }));
      expect(tbRes.status).toBe(404);
    } finally {
      standFuerPruefungen(vorherStand);
    }
  });

  it("69: RFC 6238 Testvektoren, Replay-Sperre, AAD-v2-Isolation & Recovery-Code-Entropie/Einmaligkeit", async () => {
    const rfcBuf = base32Dekodieren("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(rfcBuf.toString("ascii")).toBe("12345678901234567890");
    const vektoren = [
      [59, "287082"],
      [1111111109, "081804"],
      [1111111111, "050471"],
      [1234567890, "005924"],
      [2000000000, "279037"],
      [20000000000, "353130"],
    ];
    for (const [sek, soll] of vektoren) {
      expect(hotp(rfcBuf, Math.floor(sek / 30))).toBe(soll);
    }

    // Replay-Schutz & ±1-Fenster
    const ms = 1234567890 * 1000;
    const ok1 = codePruefen(rfcBuf, "005924", ms, -1);
    expect(ok1.ok).toBe(true);
    const replay = codePruefen(rfcBuf, "005924", ms, ok1.schritt);
    expect(replay).toEqual({ ok: false, wiederholt: true });
    const prevStep = codePruefen(rfcBuf, hotp(rfcBuf, ok1.schritt - 1), ms, ok1.schritt);
    expect(prevStep).toEqual({ ok: false, wiederholt: true });

    // AES-256-GCM AAD v2 verhindert Kapsel-Übertragung zwischen IDs
    const kapsel = verschluesseln(Buffer.from("synth-totp-secret-20"), "id-a");
    expect(kapsel.v).toBe(2);
    expect(entschluesseln(kapsel, "id-a")?.toString("utf8")).toBe("synth-totp-secret-20");
    expect(entschluesseln(kapsel, "id-b")).toBeNull();

    // Recovery-Codes: 10 Stück, eindeutige Selektoren, 32er-Alphabet, 16 Zeichen
    const c = wiederherstellungCodeNeu();
    expect(c).toMatch(new RegExp(`^[${WIEDERHERSTELLUNG_ALPHABET}]{4}(-[${WIEDERHERSTELLUNG_ALPHABET}]{4}){3}$`));
    expect(wiederherstellungZerlegen(c)?.pruef.length).toBe(12);
    const satz = await wiederherstellungErzeugen("w30-id", 1, "gen-1");
    expect(satz.klar).toHaveLength(WIEDERHERSTELLUNG_ANZAHL);
    expect(new Set(satz.eintraege.map((e) => e.sel)).size).toBe(WIEDERHERSTELLUNG_ANZAHL);

    // Einrichtung verbraucht Bestätigungstakt; Recovery-Code gilt genau einmal
    const fid = "w30-faktor-replay";
    const jetzt = Date.now();
    const beg = await zweifaktorBeginnen(store, fid, "synth");
    expect(beg.geheimnis).toBeTruthy();
    const sec = base32Dekodieren(beg.geheimnis);
    const initCode = totp(sec, jetzt);
    const best = await zweifaktorBestaetigen(store, fid, initCode, jetzt);
    expect(best.ok).toBe(true);
    expect(best.wiederherstellung).toHaveLength(WIEDERHERSTELLUNG_ANZAHL);
    expect(await zweifaktorPruefen(store, fid, { code: initCode, ms: jetzt })).toEqual({ ok: false, grund: "wiederholt" });
    const wh = best.wiederherstellung[0];
    expect((await zweifaktorPruefen(store, fid, { code: wh, ms: jetzt + 60_000 })).ok).toBe(true);
    expect((await zweifaktorPruefen(store, fid, { code: wh, ms: jetzt + 61_000 })).ok).toBe(false);
  });

  it("02.03/69: Cookie-Flags, CSRF-Prüfung & Sitzungsinvalidierung nach Konto-2FA-Aktivierung", async () => {
    expect(COOKIE).toBe("__Host-centric_konto");
    expect(herkunftStreng(new Request("https://app.centric-dienstplanung.de/api/account/anmelden", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    }))).toBe(false);
    expect(herkunftStreng(new Request("https://app.centric-dienstplanung.de/api/account/anmelden", {
      method: "POST",
    }))).toBe(false);
    expect(herkunftErlaubt(new Request("https://app.centric-dienstplanung.de/api/einladung", {
      method: "POST",
      headers: { origin: "null" },
    }))).toBe(false);

    // Konto anlegen, bestätigen, Passwort setzen, ohne 2FA anmelden
    const email = "w30.synth@example.invalid";
    const pw = "SichererSynthetischerSatz!9";
    const ang = await accountAnlegen(store, {
      email,
      status: "eingeladen",
      profil: { vorname: "Synth", nachname: "Tester", betriebsname: "W30 Test" },
      selbstbedienung: true,
    });
    expect(ang.ok).toBe(true);
    const id = ang.account.id;
    await emailBestaetigen(store, id);
    await passwortSetzen(store, id, await passwortAblegen(pw));

    const pre2fa = await kontoAnmelden(store, { email, passwort: pw });
    expect(pre2fa.ok).toBe(true);
    expect((await kontoSitzungPruefen(store, pre2fa.token)).ok).toBe(true);

    // Cookie-Header über HTTP-Handler prüfen (HttpOnly, Secure, SameSite=Strict, Path=/, keine Domain)
    const loginRes = await anmeldungHandler(new Request("https://app.centric-dienstplanung.de/api/account/anmelden", {
      method: "POST",
      headers: { origin: "https://app.centric-dienstplanung.de", "content-type": "application/json" },
      body: JSON.stringify({ email, passwort: pw }),
    }));
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("set-cookie") || "";
    expect(setCookie).toContain(`${COOKIE}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).not.toMatch(/;\s*Domain=/i);

    // 2FA einrichten -> vorherige Sitzungen werden ungültig (über realen Testbetrieb + Ersteinrichtungscode)
    const tb = await testbetriebFuerAccountAnlegen(store, sitzungsSpeicher(), {
      accountId: id,
      ersteinrichtung: true,
    });
    expect(tb.ok).toBe(true);
    expect(tb.ersteinrichtung?.code).toBeTruthy();
    const beg = await kontoFaktorAktion(store, {
      email,
      passwort: pw,
      aktion: "beginnen",
      ersteinrichtungscode: tb.ersteinrichtung.code,
    });
    expect(beg.ok).toBe(true);
    const code1 = totp(base32Dekodieren(beg.daten.geheimnis), Date.now());
    const best = await kontoFaktorAktion(store, {
      email,
      passwort: pw,
      aktion: "bestaetigen",
      ersteinrichtungscode: tb.ersteinrichtung.code,
      zweifaktor: code1,
    });
    expect(best.ok).toBe(true);
    expect((await kontoSitzungPruefen(store, pre2fa.token)).ok).toBe(false);
    // Passwort allein reicht nicht mehr
    expect((await kontoAnmelden(store, { email, passwort: pw })).ok).toBe(false);
    // Auch ersteinrichtungscodeAnlegen lehnt unbekannten Bestand fail-closed ab
    expect((await ersteinrichtungscodeAnlegen(store, {
      accountId: id,
      raum: "fehlt-raum",
      mandantId: "m-fehlt",
      person: "p-fehlt",
      rolle: "leitung",
    })).ok).toBe(false);
  });

  it("03.07 & 03.01: ABN-S2-b Isolation, R-A2-1R fail-closed & E-Mail-Bestätigung ohne Pfeffer", () => {
    expect(GRENZEN["einladung-annehmen"]).not.toBe(GRENZEN.anmelden);
    expect(GRENZEN["einladung-annehmen"].versuche).toBe(8);
    expect(GRENZEN["einladung-annehmen"].fenster).toBe(300);
    expect(GRENZEN["einladung-annehmen"].failClosed).toBe(true);
    expect(EINLADUNG_ANNEHMEN_GESAMT).toEqual({ versuche: 200, fenster: 300 });

    for (const aus of [undefined, "", "aus", "false", "0", "1", "ja"]) {
      if (aus === undefined) delete process.env.CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT;
      else process.env.CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT = aus;
      expect(einladungNachweisOhneGesamt()).toBe(false);
    }

    expect(FEHLVERSUCHE_MAX).toBe(5);
    expect(CODE_FRIST_MS).toBe(30 * 60 * 1000);

    process.env.NODE_ENV = "production";
    process.env.CENTRIC_MAILBESTAETIGUNG = "pflicht";
    delete process.env.CENTRIC_PFEFFER;
    expect(mailbestaetigungModus()).toBe("angebot");
    expect(adressWert("w30.synth@example.invalid")).toBeNull();
  });

  it("W31: Nur-Leerraum-CENTRIC_PFEFFER gilt einheitlich als fehlend (mailbestaetigung, codes, zweifaktor)", async () => {
    delete process.env.CENTRIC_PFEFFER;
    const devFallbackWert = adressWert("w31.synth@example.invalid");
    const kapselMitPfeffer = (() => {
      process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
      return verschluesseln(Buffer.from("w31-synth-secret-20b"), "w31-id");
    })();

    for (const bad of [undefined, "", "   ", "\t\n"]) {
      if (bad === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = bad;

      process.env.NODE_ENV = "test";
      expect(adressWert("w31.synth@example.invalid")).toBe(devFallbackWert);
      expect(pfeffrig()).toBe(false);
      expect(neuHash("W31S-YNTH-CODE")).toBeNull();
      expect(zweifaktorMoeglich()).toBe(false);
      expect(() => verschluesseln(Buffer.from("w31-synth-secret-20b"), "w31-id")).toThrow(/CENTRIC_PFEFFER/);
      expect(entschluesseln(kapselMitPfeffer, "w31-id")).toBeNull();
      await expect(wiederherstellungErzeugen("w31-id", 1, "gen-1")).rejects.toThrow(/CENTRIC_PFEFFER/);

      process.env.NODE_ENV = "production";
      process.env.CENTRIC_MAILBESTAETIGUNG = "pflicht";
      expect(mailbestaetigungOhnePfeffer()).toBe(true);
      expect(mailbestaetigungModus()).toBe("angebot");
      expect(adressWert("w31.synth@example.invalid")).toBeNull();
    }

    // Nicht-leere Schlüssel behalten ihren exakten Rohwert (keine stille Hash-/Schlüsseländerung bei Randleerzeichen).
    process.env.NODE_ENV = "production";
    process.env.CENTRIC_PFEFFER = "w31-raw-key";
    const hashOhneRand = neuHash("W31S-YNTH-CODE");
    const wertOhneRand = adressWert("w31.synth@example.invalid");
    process.env.CENTRIC_PFEFFER = "  w31-raw-key  ";
    expect(pfeffrig()).toBe(true);
    expect(zweifaktorMoeglich()).toBe(true);
    expect(mailbestaetigungOhnePfeffer()).toBe(false);
    expect(neuHash("W31S-YNTH-CODE")).not.toBe(hashOhneRand);
    expect(adressWert("w31.synth@example.invalid")).not.toBe(wertOhneRand);
  });
});
