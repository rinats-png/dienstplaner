/* ==========================================================================
   W13 § 20 WR-4 — ZWEITFREIGABE BETREIBER-WIEDERHERSTELLUNG

   Prüft:
   - Default leer & Schalter aus (streng fail-closed, keine erfundene Person)
   - Strikt getrennt von Kunden-E7-W (`kontowiederherstellung-vertretung.mjs`)
   - Vier-Augen-Prinzip: Träger ≠ benannte Vertrauensperson,
     verschiedene Zugänge und verschiedene Faktoren
   - 0 Mastercodes, 0 E-Mail-only / SMS Reset
   - SHA-256-Token (256 bit), Einmaligkeit, Bindung an (Fall, Träger, Faktor)
   - Harte Fristen (24 h Antrag, 15 min Token, 5 s Uhr-Toleranz)
   - Bindung an `faktorEpoche` (Backup-Rollback ungültig)
   - Vertrauensperson muss vor Falleröffnung hinterlegt sein
   - Widerruf von Vertrauensperson (entzieht laufende Fälle sofort!) und
     Widerruf eines offenen Wiederherstellungsfalls
   - Externes HMAC-verkettetes Vorgangsbuch unter CENTRIC_ZUSTAND
     (Manipulations- & Replay-Schutz nach simuliertem Backup-Rollback)
   - End-to-End Integration mit `betreiberZweifaktorZuruecksetzen`
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as WR4 from "../server/lib/betreiber-wiederherstellung.mjs";
import { wiederherstellungEpocheQuelle, hotp, base32Dekodieren, schrittZu, zweifaktorStand } from "../server/lib/zweifaktor.mjs";

vi.setConfig({ testTimeout: 30_000 });

const WURZEL_REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "pfeffer-w13-wr4-0123456789abcdef";
const T0 = Date.UTC(2026, 11, 15, 12, 0, 0);

let wurzel, zustand, store, K, C, Z;
let aktuelleEpoche = "wr4-epoche-1";
const envAn = () => ({ ...process.env, CENTRIC_BETREIBER_WR4_FREIGABE: "1" });
const envAus = () => ({ ...process.env, CENTRIC_BETREIBER_WR4_FREIGABE: "" });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13-wr4-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w13-wr4-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  wiederherstellungEpocheQuelle(async () => aktuelleEpoche);

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  K = await import("../server/lib/konten.mjs");
  C = await import("../server/lib/codes.mjs");
  Z = await import("../server/lib/betreiber-zweifaktor.mjs");
});

afterAll(async () => {
  wiederherstellungEpocheQuelle(undefined);
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

beforeEach(() => {
  aktuelleEpoche = "wr4-epoche-1";
});

describe("W13 § 20 WR-4: Zweitfreigabe Betreiber-Wiederherstellung", () => {
  it("Strikt getrennt von Kunden-E7-W; Default Schalter aus & Register leer (fail-closed)", async () => {
    const src = await readFile(path.join(WURZEL_REPO, "server", "lib", "betreiber-wiederherstellung.mjs"), "utf8");
    const ohneKommentare = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(ohneKommentare).not.toContain("kontowiederherstellung-vertretung");
    expect(ohneKommentare).not.toContain("VERTRETUNG_ROLLE");

    expect(WR4.wr4SchalterAn(envAus())).toBe(false);
    expect(await WR4.wr4VertrauenspersonenListe(store)).toEqual([]);

    const traeger = { id: "t-default", personId: "op-1", zugangKennung: "op-key-1", faktorKennung: "op-fak-1" };
    /* Schalter aus -> alles abgelehnt */
    expect((await WR4.wr4FallEroeffnen({ store, traeger, ms: T0, env: envAus(), verz: zustand })).ok).toBe(false);
    /* Schalter an, aber Register leer -> ebenfalls abgelehnt */
    expect((await WR4.wr4FallEroeffnen({ store, traeger, ms: T0, env: envAn(), verz: zustand })).ok).toBe(false);
  });

  it("0 E-Mail-only Reset, 0 Mastercode, Vier-Augen-Prinzip (Träger ≠ Vertrauensperson, 2 Zugänge/Faktoren)", async () => {
    const traeger = { id: "t-vp", personId: "op-vp", zugangKennung: "op-vp-z", faktorKennung: "op-vp-f" };

    for (const schlecht of ["email", "mail", "e-mail", "sms", "mastercode", "bypass"]) {
      const r = await WR4.wr4VertrauenspersonHinterlegen({
        store,
        personId: "vp-ext-bad",
        zugangKennung: "vp-z-bad",
        faktorId: "vp-f-bad",
        verifikationsArt: schlecht,
        hinterlegtVon: "admin",
        traeger,
        ms: T0,
        env: envAn(),
        verz: zustand,
      });
      expect(r.ok, schlecht).toBe(false);
    }

    /* Selbstbenennung (hinterlegtVon === personId) -> abgelehnt */
    expect((await WR4.wr4VertrauenspersonHinterlegen({
      store, personId: "self-vp", zugangKennung: "z-self", faktorId: "f-self",
      verifikationsArt: "persoenlich", hinterlegtVon: "self-vp", traeger, ms: T0, env: envAn(), verz: zustand,
    })).ok).toBe(false);

    /* Selbstbenennung / gleicher Zugang / gleicher Faktor -> abgelehnt */
    expect((await WR4.wr4VertrauenspersonHinterlegen({
      store, personId: "op-vp", zugangKennung: "z-anders", faktorId: "f-anders",
      verifikationsArt: "persoenlich", hinterlegtVon: "admin", traeger, ms: T0, env: envAn(), verz: zustand,
    })).ok).toBe(false);
    expect((await WR4.wr4VertrauenspersonHinterlegen({
      store, personId: "vp-2", zugangKennung: "op-vp-z", faktorId: "f-anders",
      verifikationsArt: "persoenlich", hinterlegtVon: "admin", traeger, ms: T0, env: envAn(), verz: zustand,
    })).ok).toBe(false);
    expect((await WR4.wr4VertrauenspersonHinterlegen({
      store, personId: "vp-3", zugangKennung: "z-anders", faktorId: "op-vp-f",
      verifikationsArt: "persoenlich", hinterlegtVon: "admin", traeger, ms: T0, env: envAn(), verz: zustand,
    })).ok).toBe(false);
  });

  it("Fristen (24h/15min + 5s Toleranz), nachträgliche VP, Widerruf VP & Fall, Epochenwechsel & Backup-Rollback-Replay", async () => {
    const traeger = { id: "t-life", personId: "op-life", zugangKennung: "op-life-z", faktorKennung: "op-life-f" };
    const vp = await WR4.wr4VertrauenspersonHinterlegen({
      store,
      personId: "vp-life-1",
      zugangKennung: "vp-life-z1",
      faktorId: "vp-life-f1",
      verifikationsArt: "rueckruf",
      hinterlegtVon: "admin",
      traeger,
      ms: T0,
      env: envAn(),
      verz: zustand,
    });
    expect(vp.ok, JSON.stringify(vp)).toBe(true);

    /* Nachträglich nach Falleröffnung hinterlegte VP darf den Fall nicht freigeben */
    const fRetro = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: zustand });
    expect(fRetro.ok).toBe(true);
    const vpSpaet = await WR4.wr4VertrauenspersonHinterlegen({
      store,
      personId: "vp-spaet",
      zugangKennung: "vp-spaet-z",
      faktorId: "vp-spaet-f",
      verifikationsArt: "hardware_token",
      hinterlegtVon: "admin",
      traeger,
      ms: T0 + 20_000,
      env: envAn(),
      verz: zustand,
    });
    expect(vpSpaet.ok).toBe(true);
    expect((await WR4.wr4FallFreigeben({
      store,
      fallId: fRetro.fallId,
      vpId: vpSpaet.id,
      bestaetigung: { zugangKennung: "vp-spaet-z", faktorId: "vp-spaet-f", verfahren: "hardware_token", aktenzeichen: "AZ-RETRO" },
      ms: T0 + 30_000,
      env: envAn(),
      verz: zustand,
    })).ok).toBe(false);

    /* Uhr-Rücksprung > 5 s -> fail-closed abgelaufen */
    expect((await WR4.wr4FallFreigeben({
      store,
      fallId: fRetro.fallId,
      vpId: vp.id,
      bestaetigung: { zugangKennung: "vp-life-z1", faktorId: "vp-life-f1", verfahren: "rueckruf", aktenzeichen: "AZ-CLOCK" },
      ms: T0 + 10_000 - 6_000,
      env: envAn(),
      verz: zustand,
    })).ok).toBe(false);

    /* 24h-Ablauf */
    const fExp = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: zustand });
    expect((await WR4.wr4FallFreigeben({
      store,
      fallId: fExp.fallId,
      vpId: vp.id,
      bestaetigung: { zugangKennung: "vp-life-z1", faktorId: "vp-life-f1", verfahren: "rueckruf", aktenzeichen: "AZ-24H" },
      ms: T0 + 10_000 + WR4.WR4_ANTRAG_FRIST_MS,
      env: envAn(),
      verz: zustand,
    })).ok).toBe(false);

    /* 15min-Token-Ablauf */
    const fTok = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: zustand });
    const frTok = await WR4.wr4FallFreigeben({
      store,
      fallId: fTok.fallId,
      vpId: vp.id,
      bestaetigung: { zugangKennung: "vp-life-z1", faktorId: "vp-life-f1", verfahren: "rueckruf", aktenzeichen: "AZ-15M" },
      ms: T0 + 20_000,
      env: envAn(),
      verz: zustand,
    });
    expect(frTok.ok).toBe(true);
    expect((await WR4.wr4FreigabePruefenUndVormerken({
      store,
      fallId: fTok.fallId,
      token: frTok.token,
      traeger,
      ms: T0 + 20_000 + WR4.WR4_TOKEN_FRIST_MS,
      env: envAn(),
      verz: zustand,
    })).ok).toBe(false);

    /* Fall-Widerruf */
    const fWid = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: zustand });
    const frWid = await WR4.wr4FallFreigeben({
      store,
      fallId: fWid.fallId,
      vpId: vp.id,
      bestaetigung: { zugangKennung: "vp-life-z1", faktorId: "vp-life-f1", verfahren: "rueckruf", aktenzeichen: "AZ-WID" },
      ms: T0 + 20_000,
      env: envAn(),
      verz: zustand,
    });
    expect(frWid.ok).toBe(true);
    expect((await WR4.wr4FallZurueckziehen({ store, fallId: fWid.fallId, von: "admin", grund: "abgebrochen", ms: T0 + 25_000, verz: zustand })).ok).toBe(true);
    expect((await WR4.wr4FreigabePruefenUndVormerken({
      store, fallId: fWid.fallId, token: frWid.token, traeger, ms: T0 + 30_000, env: envAn(), verz: zustand,
    })).ok).toBe(false);

    /* Epochenwechsel und Epochen-Downgrade (gebunden: true -> gebunden: false) */
    const fEp = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: zustand });
    const frEp = await WR4.wr4FallFreigeben({
      store, fallId: fEp.fallId, vpId: vp.id,
      bestaetigung: { zugangKennung: "vp-life-z1", faktorId: "vp-life-f1", verfahren: "rueckruf", aktenzeichen: "AZ-EP" },
      ms: T0 + 20_000, env: envAn(), verz: zustand,
    });
    expect(frEp.ok).toBe(true);
    aktuelleEpoche = "wr4-epoche-2";
    expect((await WR4.wr4FreigabePruefenUndVormerken({
      store, fallId: fEp.fallId, token: frEp.token, traeger, ms: T0 + 25_000, env: envAn(), verz: zustand,
    })).ok).toBe(false);
    aktuelleEpoche = "wr4-epoche-1";

    const fEpDown = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: zustand });
    const frEpDown = await WR4.wr4FallFreigeben({
      store, fallId: fEpDown.fallId, vpId: vp.id,
      bestaetigung: { zugangKennung: "vp-life-z1", faktorId: "vp-life-f1", verfahren: "rueckruf", aktenzeichen: "AZ-EPD" },
      ms: T0 + 20_000, env: envAn(), verz: zustand,
    });
    expect(frEpDown.ok).toBe(true);
    wiederherstellungEpocheQuelle(null);
    expect((await WR4.wr4FreigabePruefenUndVormerken({
      store, fallId: fEpDown.fallId, token: frEpDown.token, traeger, ms: T0 + 25_000, env: envAn(), verz: zustand,
    })).ok).toBe(false);
    wiederherstellungEpocheQuelle(async () => aktuelleEpoche);

    /* Abweichende personId am Träger -> abgelehnt */
    const fPid = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: zustand });
    const frPid = await WR4.wr4FallFreigeben({
      store, fallId: fPid.fallId, vpId: vp.id,
      bestaetigung: { zugangKennung: "vp-life-z1", faktorId: "vp-life-f1", verfahren: "rueckruf", aktenzeichen: "AZ-PID" },
      ms: T0 + 20_000, env: envAn(), verz: zustand,
    });
    expect(frPid.ok).toBe(true);
    expect((await WR4.wr4FreigabePruefenUndVormerken({
      store, fallId: fPid.fallId, token: frPid.token, traeger: { ...traeger, personId: "andere-person" },
      ms: T0 + 25_000, env: envAn(), verz: zustand,
    })).ok).toBe(false);

    /* Parallele Einlöseversuche: höchstens 1 darf erfolgreich sein */
    const fRace = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: zustand });
    const frRace = await WR4.wr4FallFreigeben({
      store, fallId: fRace.fallId, vpId: vp.id,
      bestaetigung: { zugangKennung: "vp-life-z1", faktorId: "vp-life-f1", verfahren: "rueckruf", aktenzeichen: "AZ-RACE" },
      ms: T0 + 20_000, env: envAn(), verz: zustand,
    });
    expect(frRace.ok).toBe(true);
    const raceErg = await Promise.all([
      WR4.wr4FreigabePruefenUndVormerken({ store, fallId: fRace.fallId, token: frRace.token, traeger, ms: T0 + 25_000, env: envAn(), verz: zustand }),
      WR4.wr4FreigabePruefenUndVormerken({ store, fallId: fRace.fallId, token: frRace.token, traeger, ms: T0 + 25_000, env: envAn(), verz: zustand }),
    ]);
    expect(raceErg.filter((x) => x.ok).length).toBe(1);

    /* Widerruf Vertrauensperson entzieht auch bereits freigegebenen Fall sofort */
    const fVp = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: zustand });
    const frVp = await WR4.wr4FallFreigeben({
      store, fallId: fVp.fallId, vpId: vp.id,
      bestaetigung: { zugangKennung: "vp-life-z1", faktorId: "vp-life-f1", verfahren: "rueckruf", aktenzeichen: "AZ-VPW" },
      ms: T0 + 20_000, env: envAn(), verz: zustand,
    });
    expect(frVp.ok).toBe(true);
    const rw = await WR4.wr4VertrauenspersonWiderrufen({ store, vpId: vp.id, widerrufenVon: "admin", grund: "ausgeschieden", ms: T0 + 25_000, verz: zustand });
    expect(rw.ok).toBe(true);
    expect(rw.widerrufeneFaelle).toBeGreaterThanOrEqual(1);
    expect((await WR4.wr4FreigabePruefenUndVormerken({
      store, fallId: fVp.fallId, token: frVp.token, traeger, ms: T0 + 30_000, env: envAn(), verz: zustand,
    })).ok).toBe(false);
  });

  it("End-to-End betreiberZweifaktorZuruecksetzen + externes Buch Anti-Tamper & Anti-Replay", async () => {
    const code = "WR4E-BETR-0001";
    const neuS = C.ablageSchluessel(code);
    await K.kontoSchreiben(store, neuS, {
      name: "Betreiber WR4", bestand: "betreiber-probe", rolle: "betreiber",
      person: null, betrieb: 0, mandantId: null, angelegt: "2026-01-01T00:00:00.000Z",
    });
    const datenHandler = (await import("../server/funktionen/daten.mjs")).default;
    const beg = await datenHandler(new Request("http://127.0.0.1:3000/api/anmelden", {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json", "x-forwarded-for": "10.99.0.1" },
      body: JSON.stringify({ zugangscode: code, zweifaktorAktion: "beginnen" }),
    }), {});
    const begJson = await beg.json();
    const tCode = hotp(base32Dekodieren(begJson.geheimnis), schrittZu(Date.now())); // zeit-ok: Live-TOTP-Code gegen reale Server-Systemuhr
    const best = await datenHandler(new Request("http://127.0.0.1:3000/api/anmelden", {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json", "x-forwarded-for": "10.99.0.2" },
      body: JSON.stringify({ zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: tCode }),
    }), {});
    expect(best.status).toBe(200);

    const id = Z.betreiberZweifaktorId(neuS);
    const st = await zweifaktorStand(store, id);
    const traeger = { id, personId: `betreiber:${neuS}`, zugangKennung: neuS, faktorKennung: st.faktorKennung };

    /* Ohne Zweitfreigabe: streng fail-closed */
    expect((await Z.betreiberZweifaktorZuruecksetzen({ store, code, env: envAn(), verz: zustand })).ok).toBe(false);

    /* Mit gültiger Zweitfreigabe: einmalig erfolgreich, danach Replay gesperrt */
    const sepVerz = await mkdtemp(path.join(tmpdir(), "centric-w13-wr4-e2e-"));
    try {
      const vp = await WR4.wr4VertrauenspersonHinterlegen({
        store, personId: "vp-e2e", zugangKennung: "vp-e2e-z", faktorId: "vp-e2e-f",
        verifikationsArt: "persoenlich", hinterlegtVon: "admin", traeger, ms: T0, env: envAn(), verz: sepVerz,
      });
      const fall = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: sepVerz });
      const frei = await WR4.wr4FallFreigeben({
        store, fallId: fall.fallId, vpId: vp.id,
        bestaetigung: { zugangKennung: "vp-e2e-z", faktorId: "vp-e2e-f", verfahren: "persoenlich", aktenzeichen: "AZ-E2E-1" },
        ms: T0 + 20_000, env: envAn(), verz: sepVerz,
      });
      expect(frei.ok).toBe(true);

      const okRes = await Z.betreiberZweifaktorZuruecksetzen({
        store, code, wiederherstellungFallId: fall.fallId, wiederherstellungToken: frei.token,
        jetztMs: T0 + 30_000, env: envAn(), verz: sepVerz,
      });
      expect(okRes.ok, JSON.stringify(okRes)).toBe(true);
      expect(okRes.fallId).toBe(fall.fallId);

      /* Replay auch mit altem Stand -> im externen Buch bereits verbraucht! */
      const replay = await Z.betreiberZweifaktorZuruecksetzen({
        store, code, wiederherstellungFallId: fall.fallId, wiederherstellungToken: frei.token,
        jetztMs: T0 + 35_000, env: envAn(), verz: sepVerz,
      });
      expect(replay.ok).toBe(false);

      /* Manipuliertes Vorgangsbuch -> fail-closed */
      const buchPfad = path.join(sepVerz, WR4.WR4_VORGANGSBUCH);
      const raw = await readFile(buchPfad, "utf8");
      await writeFile(buchPfad, raw.replace("AZ-E2E-1", "AZ-FAKE-9"));
      expect((await WR4.wr4BuchLesen({ verz: sepVerz })).ok).toBe(false);
    } finally {
      await rm(sepVerz, { recursive: true, force: true });
    }
  });

  it("erzwingt Übereinstimmung zwischen bestaetigung.verfahren und vp.verifikationsArt (fail-closed, ohne Zustandsänderung)", async () => {
    const sepVerz = await mkdtemp(path.join(tmpdir(), "centric-w13-wr4-verfahren-"));
    try {
      const traeger = { id: "t-verf", personId: "op-verf", zugangKennung: "op-verf-z", faktorKennung: "op-verf-f" };
      const arten = ["persoenlich", "rueckruf", "hardware_token"];

      for (const art of arten) {
        const vp = await WR4.wr4VertrauenspersonHinterlegen({
          store,
          personId: `vp-verf-${art}`,
          zugangKennung: `vp-verf-z-${art}`,
          faktorId: `vp-verf-f-${art}`,
          verifikationsArt: art,
          hinterlegtVon: "admin",
          traeger,
          ms: T0,
          env: envAn(),
          verz: sepVerz,
        });
        expect(vp.ok, JSON.stringify(vp)).toBe(true);

        /* Alle 6 abweichenden Paare: abgelehnt ohne Fall- oder Buchänderung */
        for (const falsch of arten.filter((a) => a !== art)) {
          const fall = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: sepVerz });
          expect(fall.ok).toBe(true);
          const fallVorher = await store.get(`betreiber-wr4:fall:${fall.fallId}`, { type: "json" });
          const buchVorher = await WR4.wr4BuchLesen({ verz: sepVerz });
          expect(buchVorher.ok).toBe(true);

          const res = await WR4.wr4FallFreigeben({
            store,
            fallId: fall.fallId,
            vpId: vp.id,
            bestaetigung: {
              zugangKennung: `vp-verf-z-${art}`,
              faktorId: `vp-verf-f-${art}`,
              verfahren: falsch,
              aktenzeichen: "AZ-MISMATCH",
            },
            ms: T0 + 20_000,
            env: envAn(),
            verz: sepVerz,
          });
          expect(res.ok, `${art} vs ${falsch}`).toBe(false);
          expect(await store.get(`betreiber-wr4:fall:${fall.fallId}`, { type: "json" })).toEqual(fallVorher);
          const buchNachher = await WR4.wr4BuchLesen({ verz: sepVerz });
          expect(buchNachher.ok).toBe(true);
          expect(buchNachher.eintraege.length, `${art} vs ${falsch} buch`).toBe(buchVorher.eintraege.length);
        }

        /* Passendes Paar: weiterhin erfolgreich */
        const fallOk = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: sepVerz });
        expect(fallOk.ok).toBe(true);
        const resOk = await WR4.wr4FallFreigeben({
          store,
          fallId: fallOk.fallId,
          vpId: vp.id,
          bestaetigung: {
            zugangKennung: `vp-verf-z-${art}`,
            faktorId: `vp-verf-f-${art}`,
            verfahren: art,
            aktenzeichen: "AZ-MATCH",
          },
          ms: T0 + 20_000,
          env: envAn(),
          verz: sepVerz,
        });
        expect(resOk.ok, `${art} match: ${JSON.stringify(resOk)}`).toBe(true);
        expect(typeof resOk.token).toBe("string");
        const fallNachOk = await store.get(`betreiber-wr4:fall:${fallOk.fallId}`, { type: "json" });
        expect(fallNachOk.stand).toBe("freigegeben");
        expect(fallNachOk.freigabe.verfahren).toBe(art);
      }

      /* Fehlende / ungültige / unkanonische vp.verifikationsArt im Register -> fail-closed ohne Zustandsänderung */
      const regKey = "betreiber-wr4:register";
      const regOrig = await store.get(regKey, { type: "json" });
      const vpRef = await WR4.wr4VertrauenspersonHinterlegen({
        store,
        personId: "vp-verf-kaputt",
        zugangKennung: "vp-verf-z-kaputt",
        faktorId: "vp-verf-f-kaputt",
        verifikationsArt: "persoenlich",
        hinterlegtVon: "admin",
        traeger,
        ms: T0,
        env: envAn(),
        verz: sepVerz,
      });
      expect(vpRef.ok).toBe(true);
      const regMitVp = await store.get(regKey, { type: "json" });
      try {
        for (const kaputt of [undefined, null, "", "email", "unbekannt", "PERSOENLICH"]) {
          const eintraege = regMitVp.eintraege.map((e) => {
            if (e.id !== vpRef.id) return e;
            if (kaputt === undefined) {
              const ohne = { ...e };
              delete ohne.verifikationsArt;
              return ohne;
            }
            return { ...e, verifikationsArt: kaputt };
          });
          await store.setJSON(regKey, { ...regMitVp, eintraege });
          const fall = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: sepVerz });
          expect(fall.ok).toBe(true);
          const fallVorher = await store.get(`betreiber-wr4:fall:${fall.fallId}`, { type: "json" });
          const buchVorher = await WR4.wr4BuchLesen({ verz: sepVerz });

          const res = await WR4.wr4FallFreigeben({
            store,
            fallId: fall.fallId,
            vpId: vpRef.id,
            bestaetigung: {
              zugangKennung: "vp-verf-z-kaputt",
              faktorId: "vp-verf-f-kaputt",
              verfahren: "persoenlich",
              aktenzeichen: "AZ-KAPUTT",
            },
            ms: T0 + 20_000,
            env: envAn(),
            verz: sepVerz,
          });
          expect(res.ok, String(kaputt)).toBe(false);
          expect(await store.get(`betreiber-wr4:fall:${fall.fallId}`, { type: "json" })).toEqual(fallVorher);
          const buchNachher = await WR4.wr4BuchLesen({ verz: sepVerz });
          expect(buchNachher.eintraege.length, `${String(kaputt)} buch`).toBe(buchVorher.eintraege.length);
        }
      } finally {
        await store.setJSON(regKey, regOrig);
      }

      /* Defense-in-depth: wr4FreigabePruefenUndVormerken weist abweichendes/unkanonisches fall.freigabe.verfahren ab. */
      const vpDef = await WR4.wr4VertrauenspersonHinterlegen({
        store,
        personId: "vp-def-p",
        zugangKennung: "vp-def-z",
        faktorId: "vp-def-f",
        verifikationsArt: "persoenlich",
        hinterlegtVon: "admin",
        traeger,
        ms: T0,
        env: envAn(),
        verz: sepVerz,
      });
      expect(vpDef.ok).toBe(true);
      const fallDef = await WR4.wr4FallEroeffnen({ store, traeger, ms: T0 + 10_000, env: envAn(), verz: sepVerz });
      const frDef = await WR4.wr4FallFreigeben({
        store,
        fallId: fallDef.fallId,
        vpId: vpDef.id,
        bestaetigung: { zugangKennung: "vp-def-z", faktorId: "vp-def-f", verfahren: "persoenlich", aktenzeichen: "AZ-DEF" },
        ms: T0 + 20_000,
        env: envAn(),
        verz: sepVerz,
      });
      expect(frDef.ok).toBe(true);
      const fallKeyDef = `betreiber-wr4:fall:${fallDef.fallId}`;
      const fallDefGespeichert = await store.get(fallKeyDef, { type: "json" });
      for (const abweichend of ["rueckruf", "hardware_token", "PERSOENLICH"]) {
        await store.setJSON(fallKeyDef, {
          ...fallDefGespeichert,
          freigabe: { ...fallDefGespeichert.freigabe, verfahren: abweichend },
        });
        const ergDef = await WR4.wr4FreigabePruefenUndVormerken({
          store, fallId: fallDef.fallId, token: frDef.token, traeger, ms: T0 + 25_000, env: envAn(), verz: sepVerz,
        });
        expect(ergDef.ok, `vormerken ${abweichend}`).toBe(false);
        const buchDef = await WR4.wr4BuchLesen({ verz: sepVerz });
        expect(buchDef.eintraege.some((e) => e.fallId === fallDef.fallId && e.ereignis === "fall-eingeloest-beginn")).toBe(false);
      }
      await store.setJSON(fallKeyDef, fallDefGespeichert);
      expect((await WR4.wr4FreigabePruefenUndVormerken({
        store, fallId: fallDef.fallId, token: frDef.token, traeger, ms: T0 + 25_000, env: envAn(), verz: sepVerz,
      })).ok).toBe(true);
    } finally {
      await rm(sepVerz, { recursive: true, force: true });
    }
  });

  it("reicht EpochenFehler (z. B. überlappendes CENTRIC_ZUSTAND) fail-closed mit sicherer Ursache weiter ohne Pfade oder Geheimnisse zu leaken", async () => {
    const vorherZustand = process.env.CENTRIC_ZUSTAND;
    const ueberlappend = path.join(wurzel, "zustand-innen");
    process.env.CENTRIC_ZUSTAND = ueberlappend;
    try {
      const lesen = await WR4.wr4BuchLesen();
      expect(lesen.ok).toBe(false);
      expect(lesen.grund).toContain("CENTRIC_ZUSTAND liegt in der Ablage");
      expect(lesen.grund).not.toBe("WR-4-Vorgangsbuch ist nicht lesbar.");
      expect(lesen.grund).not.toContain(wurzel);
      expect(lesen.grund).not.toContain(ueberlappend);
      expect(lesen.grund).not.toContain(PFEFFER);

      const schreiben = await WR4.wr4BuchSchreiben({ zeitMs: T0, ereignis: "probe" });
      expect(schreiben.ok).toBe(false);
      expect(schreiben.grund).toContain("CENTRIC_ZUSTAND liegt in der Ablage");
      expect(schreiben.grund).not.toContain(wurzel);
      expect(schreiben.grund).not.toContain(ueberlappend);
      expect(schreiben.grund).not.toContain(PFEFFER);

      const vormerk = await WR4.wr4FreigabePruefenUndVormerken({
        store,
        fallId: "W-AAAAAAAAAAAAAAAA",
        token: "tok-probe",
        traeger: { id: "t-ep", personId: "op-ep", zugangKennung: "op-ep-z", faktorKennung: "op-ep-f" },
        ms: T0 + 10_000,
        env: envAn(),
      });
      expect(vormerk.ok).toBe(false);
      expect(vormerk.grund).toContain("CENTRIC_ZUSTAND liegt in der Ablage");
      expect(vormerk.grund).not.toContain(wurzel);
      expect(vormerk.grund).not.toContain(ueberlappend);
      expect(vormerk.grund).not.toContain(PFEFFER);
    } finally {
      process.env.CENTRIC_ZUSTAND = vorherZustand;
    }
  });
});
