/* ==========================================================================
   W26-W16 — Kompakte E2E-/Integrationsprüfungen für Datenschutz, Website,
   Sicherung & Performance-Werkzeuge (IDs: 01.03, 01.04, 70, 72, 73, 83, 84, 85).

   Synthetische Daten auf temporären Verzeichnissen.
   Rechts- und Produktivgates (LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM,
   LOESCHUNG_DURCH_VERTRAGSENDE, GOOGLE_ADS_ENABLED, LEGAL_RELEASE) bleiben strikt geschlossen.
   Kein schwerer 5.000-MA-Lastlauf.
   ========================================================================== */
// zeit-ok: Feste synthetische Prüfzeitpunkte.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile, writeFile, mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";
import { pythonFinden, bauModus, seitenDateien, sitemapSeiten } from "../e2e/website.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "pfeffer-w26-w16-synthetisch-0123456789abcdef";
const WEBSITE = "https://centric-dienstplanung.de";
const POSTFACH = "anfragen@example.org";
const JETZT = Date.UTC(2026, 11, 25, 12, 0, 0);
const ISO = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const H = 3600_000;
const TAG = 86400_000;

let datenVerz, zustandVerz, store, sitzungen, taktStore;
let K, KF, KE, SCHUTZ, DS, SIC, MB, LR, RR, VS, LL, LB, AUF, AUFBEW, KETTE, SPUR, SS, WS, AS;
let LD, WM, WL, MUT;
let kontaktHandler;
const gesendet = [];
let versandAntwort = { ok: true, id: "w16-mail-1" };
let ipZaehler = 0;

const gespeicherteEnv = {};
const ENV_KEYS = [
  "CENTRIC_KONTAKTFORMULAR",
  "CENTRIC_KONTAKT_POSTFACH",
  "CENTRIC_KONTAKT_HERKUNFT",
  "CENTRIC_DATENSCHUTZLAUF",
  "CENTRIC_KETTE_AUS",
  "CENTRIC_LOESCHBUCH",
  "CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS",
  "CENTRIC_TEILPUT_INKREMENTELL",
];

const neueIp = () => `10.16.${Math.floor(++ipZaehler / 250) + 1}.${(ipZaehler % 250) + 1}`;
const gueltigeMarke = (vorMs = 10_000) => K.markeAusstellen(Date.now() - vorMs);

const BASIS_KONTAKT = {
  anliegen: "kontakt",
  name: "Mara Beispiel",
  mail: "mara@example.org",
  nachricht: "Wir planen drei Gruppen im Schichtbetrieb und bitten um Rückmeldung.",
  einwilligung: true,
};

async function kontaktAnfrage(rumpf, { origin = WEBSITE, herkunft = null, methode = "POST", pfad = "/api/kontakt", roh = null, contentLength = undefined } = {}) {
  const headers = { "content-type": "application/json", "x-forwarded-for": herkunft || neueIp() };
  if (origin) headers.origin = origin;
  if (contentLength !== undefined) headers["content-length"] = String(contentLength);
  const req = new Request(`http://127.0.0.1:3000${pfad}`, {
    method: methode,
    headers,
    ...(methode === "GET" ? {} : { body: roh !== null ? roh : JSON.stringify(rumpf) }),
  });
  const res = await kontaktHandler(req);
  const daten = await res.clone().json().catch(() => null);
  return { res, status: res.status, daten };
}

beforeAll(async () => {
  datenVerz = await mkdtemp(path.join(tmpdir(), "centric-w26w16-d-"));
  zustandVerz = await mkdtemp(path.join(tmpdir(), "centric-w26w16-z-"));
  process.env.CENTRIC_DATEN = datenVerz;
  process.env.CENTRIC_ZUSTAND = zustandVerz;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  sitzungen = getStore({ name: "centric-sitzungen", consistency: "strong" });
  taktStore = getStore({ name: "centric-takt", consistency: "strong" });

  K = await import("../server/lib/kontakt.mjs");
  KF = await import("../server/funktionen/kontakt.mjs");
  KE = await import("../server/lib/kontakt-eingang.mjs");
  SCHUTZ = await import("../server/lib/schutz.mjs");
  DS = await import("../server/lib/datenschutzlauf.mjs");
  SIC = await import("../server/lib/sicherungen.mjs");
  MB = await import("../server/lib/modul-berichtigung.mjs");
  LR = await import("../server/lib/loeschregeln.mjs");
  RR = await import("../server/lib/regelregister.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  LL = await import("../server/lib/loeschlauf.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  AUF = await import("../server/lib/aufraeumen.mjs");
  AUFBEW = await import("../server/lib/aufbewahrung.mjs");
  KETTE = await import("../server/lib/kette.mjs");
  SPUR = await import("../server/lib/spurfrist.mjs");
  SS = await import("../server/lib/sicherungsstatus.mjs");
  WS = await import("../server/lib/widerrufbuchsicherung.mjs");
  AS = await import("../werkzeug/ablage-sicherung.mjs");
  LD = await import("../werkzeug/wp48-lastdaten.mjs");
  WM = await import("../werkzeug/wp48-messung.mjs");
  WL = await import("../werkzeug/wp48-lastlauf.mjs");
  MUT = await import("../werkzeug/wp48-mutanten.mjs");

  kontaktHandler = KF.kontaktHandler({
    senden: async (an, betreff, text) => {
      gesendet.push({ an, betreff, text });
      return versandAntwort;
    },
  });
});

beforeEach(async () => {
  for (const k of ENV_KEYS) {
    gespeicherteEnv[k] = process.env[k];
    delete process.env[k];
  }
  gesendet.length = 0;
  versandAntwort = { ok: true, id: "w16-mail-1" };
  process.env.CENTRIC_KONTAKTFORMULAR = "true";
  process.env.CENTRIC_KONTAKT_POSTFACH = POSTFACH;
  const { blobs } = await taktStore.list({});
  for (const b of blobs) await taktStore.delete(b.key).catch(() => {});
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (gespeicherteEnv[k] === undefined) delete process.env[k];
    else process.env[k] = gespeicherteEnv[k];
  }
});

afterAll(async () => {
  await rm(datenVerz, { recursive: true, force: true });
  await rm(zustandVerz, { recursive: true, force: true });
});

describe("W26-W16 — 01.03: Kontaktformular-Validierung, UTF-8-Limit, Honeypot & Rate-Limit", () => {
  it("akzeptiert alle 6 Anliegen, blockiert Steuerzeichen/Multibyte->16KiB (Regression), Honeypot und Replay", async () => {
    for (const art of Object.keys(K.ANLIEGEN)) {
      const r = await kontaktAnfrage({ ...BASIS_KONTAKT, anliegen: art, marke: gueltigeMarke(), website: "" });
      expect(r.status, art).toBe(200);
      expect(r.daten.zustellung).toBe("zugestellt");
      expect(r.daten.quittung).toMatch(/^[0-9a-f]{32}$/);
    }
    expect(gesendet).toHaveLength(Object.keys(K.ANLIEGEN).length);

    // Header-Injection / Steuerzeichen abgewiesen
    const inj = await kontaktAnfrage({ ...BASIS_KONTAKT, name: "Mara\r\nBcc: x@example.org", marke: gueltigeMarke(), website: "" });
    expect(inj.status).toBe(400);
    expect(inj.daten.felder.name).toBeTruthy();

    // Regression: > 16 KiB UTF-8-Bytes bei <= 16.384 UTF-16-Zeichen ohne content-length -> 413
    const rohMultibyte = JSON.stringify({ ...BASIS_KONTAKT, nachricht: "ä".repeat(9000), marke: gueltigeMarke(), website: "" });
    expect(rohMultibyte.length).toBeLessThanOrEqual(16 * 1024);
    expect(Buffer.byteLength(rohMultibyte, "utf8")).toBeGreaterThan(16 * 1024);
    const zuGross = await kontaktAnfrage(null, { roh: rohMultibyte, contentLength: 0 });
    expect(zuGross.status).toBe(413);

    // Honeypot -> 200 still verworfen, keine Quittung, keine Mail
    const vorHonig = gesendet.length;
    const honig = await kontaktAnfrage({ ...BASIS_KONTAKT, marke: gueltigeMarke(), website: "https://bot.invalid" });
    expect(honig.status).toBe(200);
    expect(honig.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });
    expect(gesendet).toHaveLength(vorHonig);

    // Zeitmarke zu schnell / Replay
    const zuSchnell = await kontaktAnfrage({ ...BASIS_KONTAKT, marke: gueltigeMarke(500), website: "" });
    expect(zuSchnell.status).toBe(200);
    expect(zuSchnell.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });
    const einmal = gueltigeMarke();
    const erst = await kontaktAnfrage({ ...BASIS_KONTAKT, marke: einmal, website: "" });
    const replay = await kontaktAnfrage({ ...BASIS_KONTAKT, marke: einmal, website: "" });
    expect(erst.daten.quittung).toMatch(/^[0-9a-f]{32}$/);
    expect(replay.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });
    expect(gesendet).toHaveLength(vorHonig + 1);
  });

  it("Rate-Limit je Herkunft (429), Müll zählt global nicht, ohne Postfach Ablage mit 30d-Frist", async () => {
    const ip = "10.16.99.9";
    const grenze = SCHUTZ.GRENZEN.kontakt.versuche;
    for (let i = 0; i < grenze; i++) {
      expect((await kontaktAnfrage({ ...BASIS_KONTAKT, marke: gueltigeMarke(), website: "" }, { herkunft: ip })).status).toBe(200);
    }
    const block = await kontaktAnfrage({ ...BASIS_KONTAKT, marke: gueltigeMarke(), website: "" }, { herkunft: ip });
    expect(block.status).toBe(429);
    expect(block.res.headers.get("retry-after")).toMatch(/^\d+$/);

    // Ohne Postfach: interne Ablage ohne Mailversand
    delete process.env.CENTRIC_KONTAKT_POSTFACH;
    const vorAblage = gesendet.length;
    const abl = await kontaktAnfrage({ ...BASIS_KONTAKT, marke: gueltigeMarke(), website: "" });
    expect(abl.status).toBe(200);
    expect(abl.daten.zustellung).toBe("gespeichert");
    expect(abl.daten.hinweis).toBe(K.HINWEIS_GESPEICHERT);
    expect(gesendet).toHaveLength(vorAblage);

    const gespeichert = await KE.eingaengeLesen(store);
    expect(gespeichert.fehler).toBe(false);
    expect(gespeichert.eintraege.length).toBeGreaterThanOrEqual(1);
    expect(KE.EINGANG_TAGE).toBe(30);
    expect(SCHUTZ.WEITERE.kontakt.gesamt.versuche).toBe(60);
  });
});

describe("W26-W16 — 01.04: Website-Defaults & geschlossene Ads-/Legal-Gates", () => {
  const py = pythonFinden();
  const buildIt = bauModus(py) === "lauf" ? it : it.skip;

  it("ads.caddy hält LEGAL_RELEASE=false und 16KB-Limit für /api/kontakt", async () => {
    const caddy = await readFile(path.join(REPO, "deploy/website/centric-dienstplanung.de.ads.caddy"), "utf8");
    expect(caddy).toContain("LEGAL_RELEASE=false");
    expect(caddy).toContain("GOOGLE_ADS_ENABLED=false");
    expect(caddy).toContain("max_size 16KB");
  });

  buildIt("Default-Build in Temp-Ordner: GOOGLE_ADS_ENABLED=false, keine danke.html in sitemap.xml", async () => {
    const out = await mkdtemp(path.join(tmpdir(), "centric-w16-web-"));
    try {
      const env = { ...process.env, CENTRIC_OUT: out, PYTHONDONTWRITEBYTECODE: "1" };
      delete env.GOOGLE_ADS_ENABLED;
      delete env.CENTRIC_WEBSITE_KONTAKT;
      const r = spawnSync(py, ["-B", "-I", path.join(REPO, "website/build.py")], { env, cwd: tmpdir(), encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const adsCode = await readFile(path.join(out, "assets/ads-config.js"), "utf8");
      const ctx = vm.createContext({ window: {} });
      vm.runInContext(adsCode, ctx);
      expect(ctx.window.CENTRIC_ADS_CONFIG.enabled).toBe(false);
      expect(ctx.window.CENTRIC_ADS_CONFIG.id).toBe("");
      expect(seitenDateien(out)).toContain("danke.html");
      expect(sitemapSeiten(out)).not.toContain("danke.html");
      const dankeHtml = await readFile(path.join(out, "danke.html"), "utf8");
      expect(dankeHtml).toContain('<meta name="robots" content="noindex, follow">');
      expect(dankeHtml).toContain('<meta name="referrer" content="no-referrer">');
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});

describe("W26-W16 — 70: Datenschutzlauf & Art.-16-Berichtigung als Nachtrag", () => {
  it("sicherungsPlan trennt Vorlauf (7 Tage) von In-App-Sicherungen (20 neueste); datenschutzLauf löscht im Modus 'an' nur Bestätigtes", async () => {
    const eintraege = Array.from({ length: 22 }, (_, i) => ({
      key: `sicherung:r-p:${i}`,
      marke: `2026-06-${String(Math.min(i + 1, 28)).padStart(2, "0")}-10-00-00-0001`,
      meta: { zeit: new Date(JETZT - (100 + i) * TAG).toISOString(), mandantId: "m1" },
    }));
    eintraege.push({
      key: "sicherung:r-p:vorlauf-alt",
      marke: "2026-12-10-10-00-00-0001",
      meta: { zeit: new Date(JETZT - (SIC.VORLAUF_TAGE + 2) * TAG).toISOString(), automatisch: "ja", durch: SIC.VORLAUF_DURCH, vorlauf: "datenschutzlauf", mandantId: "m1" },
    });
    const sp = DS.sicherungsPlan(eintraege, new Date(JETZT));
    expect(sp.weg).toContain("sicherung:r-p:vorlauf-alt");
    expect(sp.behaltenTrotzAlter).toHaveLength(20);
    expect(sp.weg).toHaveLength(3); // 1 Vorlauf + 2 über den 20 neuesten

    await store.setJSON("feeddaten:r-w16:alt", { alt: true });
    const vor = await DS.datenschutzLauf(store, { jetzt: new Date(JETZT), modus: "vorschau", spur: false });
    expect(vor.feeddatenFaellig).toBeGreaterThanOrEqual(1);
    expect(vor.feeddatenGeloescht).toBe(0);

    const an = await DS.datenschutzLauf(store, { jetzt: new Date(JETZT), modus: "an", spur: false });
    expect(an.feeddatenGeloescht).toBeGreaterThanOrEqual(1);
    expect(await store.get("feeddaten:r-w16:alt", { type: "json" })).toBeNull();
    expect(await store.get(DS.VERMERK, { type: "json" })).toBeTruthy();
  });

  it("Art. 16 Nachtrag: Original bleibt byte-gleich, Auskunft enthält beides, geändertes Original wird überholt (fail-closed)", () => {
    const ein = "2026-10-01T08:00:00.000Z";
    const g = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: { an: false, eingeschaltetAm: ein, geaendertAm: ein, geaendertVon: "l1" } } });
    const m = g.mandanten[0];
    m.objekte = [
      { id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }] },
      { id: "ob2", name: "Lager", posten: [{ id: "po2", name: "Rampe", soll: { F: 1 } }] },
    ];
    m.postenPlan = { "a1|2027-04-07": "po1" };
    const originalVorher = JSON.stringify(m.postenPlan);

    const res = MB.berichtigungAnwenden(
      m,
      { modul: "posten", feld: "postenPlan", schluessel: "a1|2027-04-07", wert: "po2", grund: "art16", aktenzeichen: "DS-2026-16" },
      { id: "mb-w16-1", jetzt: "2026-12-25T10:00:00.000Z", von: "l1" },
    );
    expect("status" in res).toBe(false);
    expect(JSON.stringify(res.mandant.postenPlan)).toBe(originalVorher);
    expect(MB.berichtigungenWirken(res.mandant).postenPlan["a1|2027-04-07"]).toBe("po2");
    const auskunft = MB.berichtigungenZurPerson(res.mandant, "a1");
    expect(auskunft).toHaveLength(1);
    expect(auskunft[0]).toMatchObject({ original: "po1", berichtigt: "po2", grund: "Art. 16 DSGVO" });

    // Spätere direkte Änderung des Originals -> Nachtrag dauerhaft als überholt markiert
    const geaendert = MB.berichtigungenAbgleichen({ ...res.mandant, postenPlan: { "a1|2027-04-07": "po2" } });
    expect(geaendert.modulBerichtigungen[0].ueberholt).toBe(true);
    expect(MB.berichtigungWirkt(geaendert, geaendert.modulBerichtigungen[0])).toBe(false);
  });
});

describe("W26-W16 — 72 & 73: Löschfristen, Sperrmenge & Hashketten-Integrität", () => {
  it("Rechtsgates bleiben false; Sperrmenge im Löschbuch verhindert ungeplante Anonymisierung nach Restore", async () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);
    expect(VS.LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(KETTE.ketteAn()).toBe(true);
    expect(LL.loeschlaufFormFehler({ vorschau: true, kategorien: ["stamm"] })).toBeNull();
    expect(LL.loeschlaufFormFehler({ vorschau: true, kategorien: ["ungueltig"] })).not.toBeNull();
    expect(LR.gesperrteArten(LR.LOESCHREGELN, "2026-12-25").has("planerRueckgaengig")).toBe(true);
    expect(LR.loeschtRegel(LR.LOESCHREGELN, "lohnunterlagen", "2026-12-25")).toBe(false);
    expect(LR.regelStatus(LR.LOESCHREGELN.uebergaben, "2026-12-25")).toBe("vorlaeufig");

    const buch = LB.loeschbuchNeu();
    expect(LB.eintragAnhaengen(buch, { art: "loeschlauf", raum: "r-w16", mandantId: "m1", tag: "2026-12-25", ohne: ["stamm"], serverweg: true }, "2026-12-25", PFEFFER)).toBe(true);
    const gespeichert = await LB.loeschbuchSchreiben(zustandVerz, buch, { pfeffer: PFEFFER });
    expect((await LB.loeschbuchLesen(zustandVerz, { pfeffer: PFEFFER })).eintraege).toHaveLength(1);

    const bestandAlt = {
      version: 9,
      mandanten: [{
        id: "m1",
        personen: [{ id: "p1", vorname: "Alex", nachname: "Alt", austritt: "2020-01-01" }],
        aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
      }],
    };
    const bereinigt = LB.bestandBereinigen(gespeichert, bestandAlt, "r-w16", { raeumen: AUFBEW.raeumen, anonymisiere: AUFBEW.anonymisiere, pfeffer: PFEFFER });
    expect(bereinigt.bestand.mandanten[0].personen[0].anonym).not.toBe(true);

    // Manipulation & falscher Pfeffer -> fail-closed
    const manipuliert = structuredClone(gespeichert);
    manipuliert.eintraege[0].tag = "2026-12-24";
    expect(() => LB.loeschbuchPruefen(manipuliert, PFEFFER)).toThrow(LB.LoeschbuchFehler);
    expect(() => LB.loeschbuchPruefen(gespeichert, "anderer-pfeffer")).toThrow(LB.LoeschbuchFehler);
  });

  it("Regelregister Hashkette + externer Anker: Rücksprung und Manipulation werden fail-closed erkannt", () => {
    const heute = "2026-12-25";
    const ab = "2027-02-01"; // >= KARENZ_TAGE (30)
    expect(RR.KARENZ_TAGE).toBe(30);
    const antrag = {
      name: "spur",
      status: "bestaetigt",
      begruendung: "Synthetische Begruendung fuer Hashketten-Pruefung im Test.",
      rechtsgrundlage: { quelle: "DSGVO", fundstelle: "Art. 5 Abs. 1 lit. e", fassung: "2016/679", geprueftAm: heute },
      gueltigAb: ab,
    };
    const p = RR.antragPruefen(antrag, { register: RR.registerLeer(), heute });
    expect(p.ok).toBe(true);
    const vor = RR.auswirkungsvorschau([], p.antrag, { heute });
    const res = RR.aenderungAnwenden(RR.registerLeer(), p.antrag, vor, { heute, durch: "betreiber-w16" });
    expect(res.ok).toBe(true);
    expect(RR.registerPruefen(res.register)).toEqual({ ok: true });
    expect(RR.wirksameRegeln(LR.LOESCHREGELN, res.register, "2027-03-01")).toBe(LR.LOESCHREGELN);

    const anker = RR.registerAnkerErzeugen(res.register, { pfeffer: PFEFFER, am: ISO(JETZT) });
    expect(RR.registerAnkerPruefen(res.register, anker, { pfeffer: PFEFFER })).toEqual({ ok: true });
    expect(RR.registerAnkerPruefen(RR.registerLeer(), anker, { pfeffer: PFEFFER }).ok).toBe(false);
    const falsch = structuredClone(res.register);
    falsch.historie[0].begruendung = "Veraenderte Begruendung nach Signatur.";
    expect(RR.registerPruefen(falsch).ok).toBe(false);
  });
});

describe("W26-W16 — 83 & 84: Hintergrunddienste, Backup-Manifeste & Sicherungsstatus", () => {
  it("eingangFristLauf entfernt Kontakt-Eingänge > 30 Tage; spurFristLauf & testbetriebeAufraeumen wahren Schutzgrenzen", async () => {
    await store.setJSON(KE.EINGANG_SCHLUESSEL, [
      { id: "a".repeat(24), am: new Date(JETZT - 31 * TAG).toISOString(), status: "neu", nachricht: "alt" },
      { id: "b".repeat(24), am: new Date(JETZT - 5 * TAG).toISOString(), status: "neu", nachricht: "neu" },
    ]);
    const kf = await KE.eingangFristLauf(store, { jetzt: JETZT });
    expect(kf).toEqual({ entfernt: 1, fehler: null });
    expect((await KE.eingaengeLesen(store, { jetzt: JETZT })).eintraege).toHaveLength(1);

    await store.setJSON("selbststarts", [{ id: "s1", angelegt: new Date(JETZT - 45 * TAG).toISOString(), herkunft: "h-alt" }]);
    const sf = await SPUR.spurFristLauf(store, { jetzt: new Date(JETZT) });
    expect(sf.herkunft).toMatchObject({ loescht: false, faellig: 1, entfernt: 0 });

    const abgelaufen = new Date(JETZT - (AUF.AUFBEWAHRUNG_TAGE + 5) * TAG).toISOString();
    await store.setJSON("kern:t-w16-weg", { version: 9, mandanten: [{ id: "m1", status: "test", selbstAngelegt: true, laeuftAb: abgelaufen, personen: [] }] });
    await store.setJSON("kern:r-w16-fest", { version: 9, mandanten: [{ id: "m2", status: "test", selbstAngelegt: true, laeuftAb: abgelaufen, personen: [] }] });
    const auf = await AUF.testbetriebeAufraeumen(store, sitzungen, { jetzt: JETZT });
    expect(auf.geloescht).toContain("t-w16-weg");
    expect(auf.geloescht).not.toContain("r-w16-fest");
    expect(auf.einrichtungszugriff.loeschwirkungFreigegeben).toBe(false);
    expect(auf.einrichtungszugriff.geloescht).toBe(0);
  });

  it("ablage-sicherung MANIFEST.json/SHA-256/FERTIG erkennt Manipulation, Fehlen und überzählige Dateien; Z10-Siegelprüfung", async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), "centric-w16-bak-"));
    try {
      const quelle = path.join(tmp, "quelle");
      const ziel = path.join(tmp, "ziel");
      await mkdir(path.join(quelle, "centric"), { recursive: true });
      await mkdir(path.join(quelle, "centric-sitzungen"), { recursive: true });
      await mkdir(ziel, { recursive: true });
      const datei = path.join(quelle, "centric", "kern%3Ar-w16.json");
      await writeFile(datei, JSON.stringify({ fassung: 1, etag: '"w16"', typ: "json", metadata: {}, daten: { version: 9, mandanten: [] } }));

      const { pfad, manifest } = await AS.sichern({ quelle, ziel, jetzt: new Date(JETZT) });
      expect(manifest.summe.dateien).toBe(1);
      expect((await AS.pruefen(pfad)).ok).toBe(true);

      // Manipulierte Datei -> fail-closed
      const kopieDatei = path.join(pfad, "daten", "centric", "kern%3Ar-w16.json");
      const original = await readFile(kopieDatei);
      await writeFile(kopieDatei, JSON.stringify({ fassung: 1, etag: '"w16"', typ: "json", metadata: {}, daten: { version: 9, mandanten: [{ id: "manipuliert" }] } }));
      expect((await AS.pruefen(pfad)).ok).toBe(false);

      // Fehlende Datei -> fail-closed
      await rm(kopieDatei);
      expect((await AS.pruefen(pfad)).ok).toBe(false);
      await writeFile(kopieDatei, original);
      expect((await AS.pruefen(pfad)).ok).toBe(true);

      // Überzählige Datei -> fail-closed
      const extra = path.join(pfad, "daten", "centric", "extra.json");
      await writeFile(extra, "{}");
      expect((await AS.pruefen(pfad)).ok).toBe(false);
      await rm(extra);
      expect((await AS.pruefen(pfad)).ok).toBe(true);

      // Sicherungsstatus & Z10 mit injiziertem env
      const statusOrdner = path.join(tmp, "status");
      await mkdir(statusOrdner);
      const job = {
        art: SS.ART_JOB, zeit: ISO(JETZT - H), ergebnis: "ok", schritt: "fertig", code: 0,
        letzte_erfolgreiche: ISO(JETZT - H), snapshot_id: "c".repeat(64), snapshots: 2, buecher: 3,
        fehlend: 0, nachweis: "check+liste+rueckholung+siegel", repo: "0123456789abcdef", getrennt: "repo+passwort",
      };
      const probe = {
        art: SS.ART_PROBE, zeit: ISO(JETZT - 2 * TAG), ergebnis: "ok", schritt: "fertig", code: 0,
        snapshots: 2, neuester: "d".repeat(64), live_fehlend: 0, gegenprobe: "erkannt", gegenprobe_fehlend: 1,
        repo: "0123456789abcdef", getrennt: "repo+passwort", check: "read-data",
      };
      const jobPfad = path.join(statusOrdner, SS.JOB_DATEI);
      await writeFile(jobPfad, JSON.stringify(SS.projizieren(SS.ART_JOB, job, PFEFFER)));
      await writeFile(path.join(statusOrdner, SS.PROBE_DATEI), JSON.stringify(SS.projizieren(SS.ART_PROBE, probe, PFEFFER)));
      expect(await SS.statusLesen(jobPfad, SS.ART_JOB, { env: { CENTRIC_PFEFFER: "falsch" }, streng: true })).toBe(SS.NICHT_BEGLAUBIGT);
      expect(await WS.z10Sicherungsnachweis({ jetzt: JETZT, env: { NODE_ENV: "production", CENTRIC_PFEFFER: PFEFFER, CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: jobPfad } })).toEqual({ ok: true });
      const kopienDir = path.join(statusOrdner, SS.KOPIE_ORDNER);
      await mkdir(kopienDir);
      await writeFile(path.join(kopienDir, WS.BUECHER.loeschungen), "{}");
      await writeFile(path.join(kopienDir, SS.KOPIEN_DATEI), JSON.stringify(SS.kopienBeglaubigen({ [WS.BUECHER.loeschungen]: "{}" }, PFEFFER)));
      expect((await SS.kopienPruefen(kopienDir, Object.values(WS.BUECHER), { env: { CENTRIC_PFEFFER: PFEFFER }, streng: true })).fehler).toBeNull();
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("W26-W16 — 85: Performance-/Lastwerkzeug-Bereitschaft (werkzeug/wp48-*.mjs, Dry-Run)", () => {
  it("wp48-lastdaten liefert deterministische, synthetische Daten ohne Produktionsspuren", () => {
    expect(LD.MATRIX.personen).toEqual([60, 150, 400]);
    expect(LD.MATRIX.monate).toEqual([12, 24, 36]);
    expect(LD.zellen()).toHaveLength(9);
    const b1 = LD.lastBestand(60, 12, LD.SEED);
    const b2 = LD.lastBestand(60, 12, LD.SEED);
    expect(LD.bestandHash(b1)).toBe(LD.bestandHash(b2));
    expect(LD.synthetischPruefen(b1)).toEqual([]);
  });

  it("wp48-messung & wp48-lastlauf bewerten Abnahmeziele streng und rendern Markdown-Bericht", () => {
    expect(WM.ABNAHME_ZIELE).toEqual({
      teilPutRumpfBytes: 2048,
      rumpfMax: 6 * 1024 * 1024,
      teilPutP95Ms: 1000,
      abschlussHaltMs: 2000,
      schleifeMs: 200,
    });
    expect(WL.parameterAusArgs(["--durchlaeufe", "2", "--wiederholungen", "5", "--inkrementell", "--ohne", "stempel"], {})).toEqual({
      durchlaeufe: 2,
      wiederholungen: 5,
      bTaktMs: 1000,
      ohne: ["stempel"],
      inkrementell: true,
    });
    const lauf = {
      teilput: { teilPutRumpfKB: 0.5, teilPutStatus: 200, teilPutP95Ms: 420, teilPutSchleifeMaxMs: 80, bModus: "oberflaeche", bremsen: "an", bFehlerStatus: {}, bFehlerProben: [] },
      abschluss: { stufeAHaltMs: 300, stufeBHaltMs: 450 },
      nebenbetriebOberflaeche: WL.nebenbetriebAus({ bModus: "oberflaeche", bremsen: "an", bFehlerStatus: {}, bFehlerProben: [] }),
    };
    const ausw = WL.zelleAuswerten([lauf]);
    expect(ausw.alleErfuellt).toBe(true);
    const md = WL.berichtMarkdown({
      schema: WL.SCHEMA,
      kennzeichnung: "Synthetischer Dry-Run",
      erzeugtAm: "2026-12-25T12:00:00Z",
      umgebung: { node: process.versions.node, cpu: "test", kerne: 2, ramGB: 8 },
      seed: LD.SEED,
      laufenderMonat: "2026-12",
      inkrementell: true,
      parameter: { durchlaeufe: 1, wiederholungen: 5, bTaktMs: 1000 },
      zellen: [{ personen: 60, monate: 12, durchlaeufe: [lauf], auswertung: ausw }],
    });
    expect(md).toContain("60 × 12");
    expect(md).toContain("inkrementell: true");
  });

  it("wp48-mutanten (Regression): alle 115 Suchstellen passen exakt 1× auf die aktuellen Quelldateien", async () => {
    expect(MUT.MUTANTEN.length).toBeGreaterThanOrEqual(115);
    const cache = new Map();
    for (const m of MUT.MUTANTEN) {
      const voll = path.join(REPO, m.datei);
      if (!cache.has(voll)) cache.set(voll, await readFile(voll, "utf8"));
      let text = cache.get(voll);
      for (const [alt, neu] of m.ersetzungen) {
        const treffer = text.split(alt).length - 1;
        expect(treffer, `${m.id} (${m.datei}): ${alt.slice(0, 60)}`).toBe(1);
        text = text.replace(alt, () => neu);
      }
    }
  });
});
