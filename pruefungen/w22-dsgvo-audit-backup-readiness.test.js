/* ==========================================================================
   W22 — Bereitschaftsprüfung Datenschutz, Löschung, Wiederherstellung, Audit
   und Hintergrunddienste (IDs: 04.04, 68, 70, 72, 73, 83, 84) + BE-05-Schalter.

   Alle Tests laufen synthetisch auf temporären Verzeichnissen.
   Rechtliche und externe Tore (LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM,
   ART17_VORZEITIG_FREIGEGEBEN, LOESCHUNG_DURCH_VERTRAGSENDE, FREIGEGEBENER_STAND)
   bleiben strikt geschlossen.
   ========================================================================== */
// zeit-ok: Feste synthetische Prüfzeitpunkte.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "pfeffer-w22-readiness-nur-synthetisch-0123456789";
const JETZT = Date.UTC(2026, 11, 25, 12, 0, 0);
const ISO = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const H = 3600_000;
const TAG = 86400_000;

let datenVerz, zustandVerz, store, sitzungen;
let AUF, DS, LR, RR, VS, RL, KETTE, SPUR, SS, WS, WR4, EZ, EINW, SCH;

beforeAll(async () => {
  datenVerz = await mkdtemp(path.join(tmpdir(), "centric-w22r-d-"));
  zustandVerz = await mkdtemp(path.join(tmpdir(), "centric-w22r-z-"));
  process.env.CENTRIC_DATEN = datenVerz;
  process.env.CENTRIC_ZUSTAND = zustandVerz;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  sitzungen = getStore({ name: "centric-sitzungen", consistency: "strong" });
  AUF = await import("../server/lib/aufraeumen.mjs");
  DS = await import("../server/lib/datenschutzlauf.mjs");
  LR = await import("../server/lib/loeschregeln.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  RL = await import("../server/lib/raumloeschung.mjs");
  KETTE = await import("../server/lib/kette.mjs");
  SPUR = await import("../server/lib/spurfrist.mjs");
  SS = await import("../server/lib/sicherungsstatus.mjs");
  WS = await import("../server/lib/widerrufbuchsicherung.mjs");
  WR4 = await import("../server/lib/betreiber-wiederherstellung.mjs");
  EZ = await import("../server/funktionen/einrichtungszugriff.mjs");
  EINW = await import("../server/lib/einwilligung.mjs");
  SCH = await import("../server/lib/schalter.mjs");
});

const gespeicherteEnv = {};
beforeEach(() => {
  for (const k of [
    "CENTRIC_DATENSCHUTZLAUF",
    "CENTRIC_KETTE_AUS",
    "CENTRIC_LOESCHBUCH",
    "CENTRIC_BETREIBER_WR4_FREIGABE",
    "CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS",
    "CENTRIC_SCHICHTMODELL_WIRKUNG",
    "CENTRIC_MITBESTIMMUNG_WORKFLOW",
    "CENTRIC_AUSFALLKETTE_AN",
  ]) {
    gespeicherteEnv[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const [k, v] of Object.entries(gespeicherteEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

afterAll(async () => {
  await rm(datenVerz, { recursive: true, force: true });
  await rm(zustandVerz, { recursive: true, force: true });
});

describe("W22 — Geschlossene Rechts- und Produktivgates (04.04, 70, 72)", () => {
  it("alle rechtlichen/externen Gates bleiben strikt false bzw. null", async () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(VS.LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(EINW.FREIGEGEBENER_STAND).toBeNull();
    const dsSrc = await readFile(path.join(REPO, "src/ansichten/datenschutz.jsx"), "utf8");
    expect(dsSrc).toContain("export const ART17_VORZEITIG_FREIGEGEBEN = false;");
    const adsCaddy = await readFile(path.join(REPO, "deploy/website/centric-dienstplanung.de.ads.caddy"), "utf8");
    expect(adsCaddy).toContain("LEGAL_RELEASE=false");
  });

  it("LOESCHREGELN hält unbestätigte Regeln (u. a. Spur, Herkunft, In-App-Sicherungen, Lohn, Übergaben) vorläufig", () => {
    const tag = "2026-12-25";
    for (const r of [
      "spur",
      "selbststartHerkunft",
      "inAppSicherungen",
      "planerRueckgaengig",
      "testanspruch",
      "lohnunterlagen",
      "uebergaben",
    ]) {
      expect(LR.regelStatus(LR.LOESCHREGELN[r], tag), r).toBe("vorlaeufig");
      expect(LR.loeschtRegel(LR.LOESCHREGELN, r, tag), r).toBe(false);
    }
    expect(LR.loeschtRegel(LR.LOESCHREGELN, "vorlauf", tag)).toBe(true);
    expect(LR.loeschtRegel(LR.LOESCHREGELN, "feeddaten", tag)).toBe(true);
  });
});

describe("W22 — 04.04: Vertragsstatus & Raumlöschung", () => {
  it("Vertragslauf bis abgeschlossen löst niemals eine Löschung aus (S-9 offen)", () => {
    const r0 = VS.vertragAnlegen({ raum: "r-w22-vt", mandantId: "m1", heute: "2026-12-01", durch: "betreiber-1" });
    expect(r0.ok).toBe(true);
    let v = r0.vertrag;
    const schritte = [
      { nach: "aktiv", am: "2026-12-02", heute: "2026-12-02", durch: "betreiber-1", vertragsbeginn: "2027-01-01" },
      { nach: "gekuendigt", am: "2026-12-03", heute: "2026-12-03", durch: "betreiber-1", vertragsendeAm: "2027-03-31" },
      { nach: "vertragsende", am: "2027-03-31", heute: "2027-03-31", durch: "betreiber-1" },
      { nach: "abwicklung", am: "2027-04-01", heute: "2027-04-01", durch: "betreiber-1" },
      { nach: "pruefung", am: "2027-04-02", heute: "2027-04-02", durch: "betreiber-1" },
      { nach: "abgeschlossen", am: "2027-04-03", heute: "2027-04-03", durch: "betreiber-1", vermerk: "Aufbewahrungs- und Loeschpruefung dokumentiert." },
    ];
    for (const s of schritte) {
      const next = VS.statusWechseln(v, s);
      expect(next.ok, s.nach).toBe(true);
      v = next.vertrag;
      expect(VS.folge(v).loeschung).toBe(false);
    }
    expect(VS.vertragPruefen(v)).toEqual({ ok: true });
    expect(VS.folge(v).hinweis).toContain("S-9");
  });

  it("raumLoeschen entfernt Raumkern ohne globale Accounts (account:/kontoId:) anzufassen", async () => {
    await store.setJSON("kern:r-w22-weg", { version: 9, mandanten: [{ id: "m1", personen: [] }] });
    await store.setJSON("account:acc-1", { id: "acc-1" });
    await store.setJSON("kontoId:acc-1", { id: "acc-1" });
    const erg = await RL.raumLoeschen(store, sitzungen, "r-w22-weg");
    expect(erg.vollstaendig).toBe(true);
    expect(await store.get("kern:r-w22-weg", { type: "json" })).toBeNull();
    expect(await store.get("account:acc-1", { type: "json" })).toEqual({ id: "acc-1" });
    expect(await store.get("kontoId:acc-1", { type: "json" })).toEqual({ id: "acc-1" });
  });
});

describe("W22 — 68: WR-4 Vier-Augen-Wiederherstellung", () => {
  it("Default fail-closed, nur exakt '1', keine Selbstbenennung, kein E-Mail/SMS/Mastercode", async () => {
    expect(WR4.wr4SchalterAn({})).toBe(false);
    expect(WR4.wr4SchalterAn({ CENTRIC_BETREIBER_WR4_FREIGABE: "true" })).toBe(false);
    expect(WR4.wr4SchalterAn({ CENTRIC_BETREIBER_WR4_FREIGABE: "1" })).toBe(true);

    const verz = await mkdtemp(path.join(tmpdir(), "centric-w22-wr4-"));
    try {
      const traeger = { id: "tr-w22", personId: "p-betreiber", zugangKennung: "zg-betreiber", faktorKennung: "fk-1" };
      const envAn = { CENTRIC_BETREIBER_WR4_FREIGABE: "1" };

      // Leeres Register → Falleröffnung blockiert
      const leer = await WR4.wr4FallEroeffnen({ store, traeger, ms: JETZT, env: envAn, verz });
      expect(leer.ok).toBe(false);

      // Verbotene Kanäle & Selbstbenennung abgewiesen
      for (const bad of ["email", "sms", "mastercode"]) {
        const r = await WR4.wr4VertrauenspersonHinterlegen({
          store,
          personId: "p-vp",
          zugangKennung: "zg-vp",
          faktorId: "f-vp",
          verifikationsArt: bad,
          hinterlegtVon: "p-betreiber",
          traeger,
          ms: JETZT,
          env: envAn,
          verz,
        });
        expect(r.ok, bad).toBe(false);
      }
      const selbst = await WR4.wr4VertrauenspersonHinterlegen({
        store,
        personId: "p-betreiber",
        zugangKennung: "zg-vp",
        faktorId: "f-vp",
        verifikationsArt: "persoenlich",
        hinterlegtVon: "p-betreiber",
        traeger,
        ms: JETZT,
        env: envAn,
        verz,
      });
      expect(selbst.ok).toBe(false);

      // Regulärer Vier-Augen-Durchlauf mit Anti-Replay
      const vp = await WR4.wr4VertrauenspersonHinterlegen({
        store,
        personId: "p-vp",
        zugangKennung: "zg-vp",
        faktorId: "f-vp",
        verifikationsArt: "rueckruf",
        hinterlegtVon: "p-betreiber",
        traeger,
        ms: JETZT - 60_000,
        env: envAn,
        verz,
      });
      expect(vp.ok).toBe(true);
      const fall = await WR4.wr4FallEroeffnen({ store, traeger, ms: JETZT, env: envAn, verz });
      expect(fall.ok).toBe(true);
      const eigen = await WR4.wr4FallFreigeben({
        store,
        fallId: fall.fallId,
        vpId: vp.id,
        bestaetigung: { verfahren: "rueckruf", aktenzeichen: "AZ-2026-22", zugangKennung: "zg-betreiber", faktorId: "fk-1" },
        ms: JETZT + 500,
        env: envAn,
        verz,
      });
      expect(eigen.ok).toBe(false);

      const frei = await WR4.wr4FallFreigeben({
        store,
        fallId: fall.fallId,
        vpId: vp.id,
        bestaetigung: { verfahren: "rueckruf", aktenzeichen: "AZ-2026-22", zugangKennung: "zg-vp", faktorId: "f-vp" },
        ms: JETZT + 1000,
        env: envAn,
        verz,
      });
      expect(frei.ok).toBe(true);
      expect(WR4.WR4_TOKEN_FRIST_MS).toBe(15 * 60_000);
      expect(WR4.WR4_ANTRAG_FRIST_MS).toBe(24 * 60 * 60_000);

      // Token nach Ablauf (16 min) abgewiesen
      const abgelaufen = await WR4.wr4FreigabePruefenUndVormerken({
        store,
        fallId: fall.fallId,
        token: frei.token,
        traeger,
        ms: JETZT + 16 * 60_000,
        env: envAn,
        verz,
      });
      expect(abgelaufen.ok).toBe(false);
    } finally {
      await rm(verz, { recursive: true, force: true });
    }
  });
});

describe("W22 — 70 & 72: Vorschau-Datenschutzlauf & 30d-Einrichtungsaufbewahrung", () => {
  it("datenschutzModus() liefert standardmäßig 'vorschau' und löscht im Vorschaumodus nichts", async () => {
    expect(DS.modusAusUmgebung(undefined)).toBe("vorschau");
    expect(DS.modusAusUmgebung("unbekannt")).toBe("vorschau");
    expect(DS.modusAusUmgebung("aus")).toBe("aus");

    const raum = "r-w22-ds";
    await store.setJSON(`kern:${raum}`, {
      version: 9,
      mandanten: [{
        id: "m1",
        name: "Test",
        personen: [{ id: "p1", vorname: "Alex", nachname: "Beispiel", austritt: "2020-01-01" }],
        abwesenheiten: [{ id: "a1", personId: "p1", von: "2020-01-01", bis: "2020-01-02", notiz: "alt" }],
        aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
      }],
    });
    await store.setJSON(`feeddaten:${raum}:1`, { alt: true });

    const aus = await DS.datenschutzLauf(store, { jetzt: new Date(JETZT), modus: "aus", spur: false });
    expect(aus.uebersprungen).toBe(true);

    const vor = await DS.datenschutzLauf(store, { jetzt: new Date(JETZT), modus: "vorschau", spur: false });
    expect(vor.modus).toBe("vorschau");
    expect(vor.geaendert).toEqual([]);
    expect(vor.faellig.length).toBeGreaterThanOrEqual(1);
    expect(vor.feeddatenFaellig).toBeGreaterThanOrEqual(1);
    expect(vor.feeddatenGeloescht).toBe(0);
    expect(await store.get(`feeddaten:${raum}:1`, { type: "json" })).toEqual({ alt: true });
    expect(RR.wirksameRegeln(LR.LOESCHREGELN, { kaputt: true }, "2026-12-25")).toBe(LR.LOESCHREGELN);
  });

  it("aufraeumen.mjs führt 30-Tage-Einrichtungsaufbewahrung strikt im Vorschaumodus aus", async () => {
    const id29 = "ez-1111111111111129";
    const id31 = "ez-1111111111111131";
    await store.setJSON(`einrichtungszugriff:${id29}`, {
      id: id29,
      status: "uebernommen",
      zugriffAktiv: false,
      beendetAm: new Date(JETZT - 29 * TAG).toISOString(),
      personal: [{ vorname: "Jung" }],
    });
    await store.setJSON(`einrichtungszugriff:${id31}`, {
      id: id31,
      status: "widerrufen",
      zugriffAktiv: false,
      beendetAm: new Date(JETZT - 31 * TAG).toISOString(),
      personal: [{ vorname: "Alt" }],
    });
    await store.setJSON("einrichtungszugriff:index", [id29, id31]);

    const ez = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: JETZT });
    expect(ez).toEqual({
      modus: "vorschau",
      loeschwirkungFreigegeben: false,
      fristTage: 30,
      erinnerungVorherTage: 7,
      geprueft: 2,
      kandidaten: [id31],
      offeneKandidaten: [],
      erinnerungen: [],
      geloescht: 0,
    });
    expect((await store.get(`einrichtungszugriff:${id31}`, { type: "json" })).personal).toHaveLength(1);
  });
});

describe("W22 — 73: Audit-Kette (CENTRIC_KETTE_AUS) & Spurfrist", () => {
  it("ketteAn() ist standardmäßig aktiv; nur genau '1' schaltet sie ab", () => {
    expect(KETTE.ketteAn()).toBe(true);
    for (const v of ["0", "false", "true", "aus"]) {
      process.env.CENTRIC_KETTE_AUS = v;
      expect(KETTE.ketteAn(), v).toBe(true);
    }
    process.env.CENTRIC_KETTE_AUS = "1";
    expect(KETTE.ketteAn()).toBe(false);
  });

  it("spurFristLauf zählt fällige Herkunftskürzel, löscht aber nichts solange Regel vorläufig ist", async () => {
    await store.setJSON("selbststarts", [
      { id: "s-alt", angelegt: new Date(JETZT - 40 * TAG).toISOString(), herkunft: "hash-alt" },
      { id: "s-neu", angelegt: new Date(JETZT - 5 * TAG).toISOString(), herkunft: "hash-neu" },
    ]);
    const v = await SPUR.spurFristLauf(store, { jetzt: new Date(JETZT) });
    expect(v.spur.loescht).toBe(false);
    expect(v.herkunft.loescht).toBe(false);
    expect(v.herkunft.faellig).toBe(1);
    expect(v.herkunft.entfernt).toBe(0);
    const liste = await store.get("selbststarts", { type: "json" });
    expect(liste[0].herkunft).toBe("hash-alt");
  });
});

describe("W22 — 83: Hintergrunddienste & aufraeumen.mjs", () => {
  it("bereinigt nur abgelaufene Testräume (t-*), schützt laufende/Kundenräume und meldet Einrichtungs-Vorschau", async () => {
    const abgelaufen = new Date(JETZT - (AUF.AUFBEWAHRUNG_TAGE + 10) * TAG).toISOString();
    const frisch = new Date(JETZT - 10 * TAG).toISOString();
    await store.setJSON("kern:t-w22-alt", {
      version: 9,
      mandanten: [{ id: "m1", status: "test", selbstAngelegt: true, laeuftAb: abgelaufen, personen: [] }],
    });
    await store.setJSON("kern:t-w22-neu", {
      version: 9,
      mandanten: [{ id: "m2", status: "test", selbstAngelegt: true, laeuftAb: frisch, personen: [] }],
    });
    await store.setJSON("kern:r-w22-kunde", {
      version: 9,
      mandanten: [{ id: "m3", status: "test", selbstAngelegt: true, laeuftAb: abgelaufen, personen: [] }],
    });
    const erg = await AUF.testbetriebeAufraeumen(store, sitzungen, { jetzt: JETZT });
    expect(erg.uebersprungen).toBe(false);
    expect(erg.geloescht).toContain("t-w22-alt");
    expect(erg.geloescht).not.toContain("t-w22-neu");
    expect(erg.geloescht).not.toContain("r-w22-kunde");
    expect(erg.einrichtungszugriff.modus).toBe("vorschau");
    expect(erg.einrichtungszugriff.geloescht).toBe(0);
    expect(await store.get("kern:t-w22-alt", { type: "json" })).toBeNull();
    expect(await store.get("kern:t-w22-neu", { type: "json" })).toBeTruthy();
    expect(await store.get("kern:r-w22-kunde", { type: "json" })).toBeTruthy();
  });

  it("server.mjs bindet Hintergrundtakte (Aufräumen, Datenschutz, Spurfrist, Ausfallkette, Stapel, Auto-Planer)", async () => {
    const src = await readFile(path.join(REPO, "server.mjs"), "utf8");
    for (const symbol of [
      "testbetriebeAufraeumen",
      "datenschutzLauf",
      "spurFristLauf",
      "eingangFristLauf",
      "uebergangLauf",
      "altfehlerLauf",
      "verfallLauf",
      "zustellungAufraeumen",
      "stapelLauf",
      "planerAutoSchedulerStarten",
      "tarifRabattTaktStarten",
      "preisversionAktivierungLauf",
      "ausfallNachfassen",
    ]) {
      expect(src, symbol).toContain(symbol);
    }
  });
});

describe("W22 — 84: Sicherungsstatus & Widerrufbuch-Sicherung (inkl. env-Bugfix)", () => {
  it("sicherungsstatus projiziert nur Allowlist, prüft HMAC-Siegel streng und weist manipulierte Kopien ab", async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), "centric-w22-ss-"));
    try {
      const rohJob = {
        art: SS.ART_JOB,
        zeit: ISO(JETZT - H),
        ergebnis: "ok",
        schritt: "fertig",
        code: 0,
        letzte_erfolgreiche: ISO(JETZT - H),
        snapshot_id: "a".repeat(64),
        snapshots: 5,
        buecher: 3,
        fehlend: 0,
        nachweis: "check+liste+rueckholung+siegel",
        repo: "0123456789abcdef",
        getrennt: "repo+passwort",
        geheim: "darf-nicht-durchkommen",
      };
      const proj = SS.projizieren(SS.ART_JOB, rohJob, PFEFFER);
      expect(Object.hasOwn(proj, "geheim")).toBe(false);
      expect(SS.siegelGueltig(proj, PFEFFER)).toBe(true);
      expect(SS.siegelGueltig(proj, "falscher-pfeffer")).toBe(false);

      const jobDatei = path.join(tmp, SS.JOB_DATEI);
      await writeFile(jobDatei, JSON.stringify({ ...rohJob }));
      expect(await SS.statusLesen(jobDatei, SS.ART_JOB, { env: { CENTRIC_PFEFFER: PFEFFER }, streng: true })).toBe(SS.NICHT_BEGLAUBIGT);

      const kopienVerz = path.join(tmp, SS.KOPIE_ORDNER);
      await mkdir(kopienVerz);
      await writeFile(path.join(kopienVerz, "zugang-widerrufe.json"), '{"e":1}');
      await writeFile(path.join(kopienVerz, SS.KOPIEN_DATEI), JSON.stringify(SS.kopienBeglaubigen({ "zugang-widerrufe.json": '{"e":1}' }, PFEFFER)));
      expect((await SS.kopienPruefen(kopienVerz, Object.values(WS.BUECHER), { env: { CENTRIC_PFEFFER: PFEFFER }, streng: true })).fehler).toBeNull();
      await writeFile(path.join(kopienVerz, "zugang-widerrufe.json"), '{"e":2}');
      expect((await SS.kopienPruefen(kopienVerz, Object.values(WS.BUECHER), { env: { CENTRIC_PFEFFER: PFEFFER }, streng: true })).fehler).toMatch(/weicht/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("Bugfix-Regression: z10Sicherungsnachweis & abloesebuchVorpruefung respektieren injiziertes env[STATUS_VARIABLE]", async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), "centric-w22-env-"));
    try {
      const job = {
        art: SS.ART_JOB,
        zeit: ISO(JETZT - H),
        ergebnis: "ok",
        schritt: "fertig",
        code: 0,
        letzte_erfolgreiche: ISO(JETZT - H),
        snapshot_id: "a".repeat(64),
        snapshots: 4,
        buecher: 2,
        fehlend: 0,
        nachweis: "check+liste+rueckholung+siegel",
        repo: "0123456789abcdef",
        getrennt: "repo+passwort",
      };
      const probe = {
        art: SS.ART_PROBE,
        zeit: ISO(JETZT - 2 * 24 * H),
        ergebnis: "ok",
        schritt: "fertig",
        code: 0,
        snapshots: 4,
        neuester: "b".repeat(64),
        live_fehlend: 0,
        gegenprobe: "erkannt",
        gegenprobe_fehlend: 1,
        repo: "0123456789abcdef",
        getrennt: "repo+passwort",
        check: "read-data",
      };
      const jobDatei = path.join(tmp, SS.JOB_DATEI);
      await writeFile(jobDatei, JSON.stringify(SS.projizieren(SS.ART_JOB, job, PFEFFER)));
      await writeFile(path.join(tmp, SS.PROBE_DATEI), JSON.stringify(SS.projizieren(SS.ART_PROBE, probe, PFEFFER)));
      const kopienVerz = path.join(tmp, SS.KOPIE_ORDNER);
      await mkdir(kopienVerz);
      const kbPfad = path.join(zustandVerz, "konto-widerrufe.json");
      let kopieInhalt = null;
      try { kopieInhalt = await readFile(kbPfad); } catch { /* Buch noch nicht vorhanden */ }
      if (kopieInhalt) {
        await copyFile(kbPfad, path.join(kopienVerz, "konto-widerrufe.json"));
        await writeFile(path.join(kopienVerz, SS.KOPIEN_DATEI), JSON.stringify(SS.kopienBeglaubigen({ "konto-widerrufe.json": kopieInhalt }, PFEFFER)));
      }

      // process.env enthält die Variable absichtlich NICHT
      delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
      const env = {
        NODE_ENV: "production",
        CENTRIC_PFEFFER: PFEFFER,
        CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: jobDatei,
      };
      const nachweis = await WS.z10Sicherungsnachweis({ jetzt: JETZT, env });
      expect(nachweis).toEqual({ ok: true });

      const vor = await WS.abloesebuchVorpruefung({ jetzt: JETZT, env });
      expect(vor.punkte.find((p) => p.id === "status-variable").ok).toBe(true);
      expect(vor.punkte.find((p) => p.id === "status").ok).toBe(true);
      expect(vor.punkte.find((p) => p.id === "sicherungsnachweis").ok).toBe(true);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("W22 — BE-05-Schalter-Semantik (Vorprüfung)", () => {
  it("schichtmodellWirkungAn() nutzt !== 'aus', Mitbestimmung/Ausfallkette verlangen exakt 'true'", () => {
    delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
    expect(SCH.schichtmodellWirkungAn()).toBe(true);
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "false";
    expect(SCH.schichtmodellWirkungAn()).toBe(true);
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
    expect(SCH.schichtmodellWirkungAn()).toBe(false);

    delete process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW;
    expect(SCH.mitbestimmungWorkflowSchalterAn()).toBe(false);
    process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = "true";
    expect(SCH.mitbestimmungWorkflowSchalterAn()).toBe(true);
  });
});
