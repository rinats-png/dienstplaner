// zeit-ok: Die Prüfung setzt Aufrufzeit (`jetzt`), Dateizeit (utimes) und Zeitzone (process.env.TZ) ausdrücklich selbst; keine Abhängigkeit von der laufenden Uhr außer der Aufbaufunktion des Szenarios.
/* ==========================================================================
   BE-E5, Variante A (lokal zu prüfen; Angabe `--dateizeit` des Betreiberwerkzeugs, Vorgabe AUS, kein Umgebungsschalter):
   Dateizeit (mtime) als Obergrenze bei abgerissener LETZTER Protokollzeile ohne lesbare Zeit.
   Synthetische Daten. Geprüft wird vor allem die Sicherheitswirkung bei fehlerhafter Systemzeit:
   Uhr lief vor, wurde zurückgestellt, sprang, hatte keine Batterie (1970), Zeitzone und Sommerzeitwechsel.
   Maßstab: Die Grenze ist nie milder als die Zeit des Laufs und nie früher als die Vorzeile; unglaubhafte Dateizeit
   ergibt keine Grenze (die Sperre bleibt).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFile, writeFile, mkdir, readdir, rm, mkdtemp, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { aufbauen } from "./hilfen/szenario.mjs";

const LIMIT = 180000;
const sha = (t) => createHash("sha256").update(t).digest("hex");
const ms = (iso) => Date.parse(iso);
const TOL = 60_000;

const ZEIT1 = "2026-12-01T08:00:00.000Z";
const ZEIT2 = "2026-12-05T10:00:00.000Z";
const E1 = { zeit: ZEIT1, befehl: "wiederherstellen", weg: "marke", marke: "abc123" };
const E2 = { zeit: ZEIT2, befehl: "wiederherstellen", weg: "ohne", aktenzeichen: "AZ-OHNE-1", marke: "def456" };
const zeile = (e) => `${JSON.stringify(e)}\n`;
/** Abriss VOR dem vollständigen Zeitfeld (der von Variante A gemeinte Fall). */
const ABRISS = `{"zeit":"2026-12-09T09:0`;
const KOPF = zeile(E1) + zeile(E2);
/** Frühe erste Zeile, damit Vorzeilen anderer Jahreszeiten (Zeitumstellung, Zufall) nicht an der ersten Zeile hängen. */
const E0 = { zeit: "2026-01-05T00:00:00.000Z", befehl: "wiederherstellen", weg: "marke", marke: "start" };

/** Die Dateizeit des Absturzes: nach der Vorzeile (ZEIT2), vor dem Werkzeugaufruf. */
const M = ms("2026-12-09T09:04:30.000Z");
const JETZT = new Date("2026-12-15T09:00:00.000Z");

let P, L, W, KO, SCH, TF, ZW, Z;
let ZUSTAND;
beforeAll(async () => {
  Z = await aufbauen("protokoll-be-e5");
  ZUSTAND = `${Z.wurzel}-zustand`;
  process.env.CENTRIC_ZUSTAND = ZUSTAND;
  await mkdir(ZUSTAND, { recursive: true, mode: 0o700 });
  P = await import("../server/lib/widerrufprotokoll.mjs");
  L = await import("../server/lib/betreiber-wiedererteilung.mjs");
  W = await import("../server/werkzeug/widerrufprotokoll-reparieren.mjs");
  KO = await import("../server/lib/konten.mjs");
  SCH = await import("../server/lib/codes.mjs");
  TF = await import("../server/lib/zweifaktor.mjs");
  ZW = await import("../server/lib/betreiber-zweifaktor.mjs");
}, LIMIT);
afterAll(async () => { delete process.env.CENTRIC_ZUSTAND; await Z.abbauen(); });

const auswerten = (text) => P.protokollAuswerten(Buffer.from(text));
const plan = (text, o = {}) => P.reparaturPlanen(auswerten(text), { jetzt: JETZT, dateizeit: M, ...o });
const eintrag = (text, o) => plan(text, o).eintraege[0];

/* ------------------------------------------------------------------ Vorgabe aus ---------------------------------- */
describe("Vorgabe aus: Variante A gibt es nur auf ausdrückliche Angabe", () => {
  it("kein Umgebungsschalter: weder die Bibliothek noch das Werkzeug lesen eine Umgebungsvariable dafür", async () => {
    const quellen = [await readFile(path.join(process.cwd(), "server/lib/widerrufprotokoll.mjs"), "utf8"),
      await readFile(path.join(process.cwd(), "server/werkzeug/widerrufprotokoll-reparieren.mjs"), "utf8")];
    for (const q of quellen) expect(/CENTRIC_[A-Z_]*DATEIZEIT/.test(q)).toBe(false);
    expect(P.dateizeitAn).toBeUndefined();
  });

  it("ohne Dateizeit im Aufruf (Vorgabe) gibt es die Grundlage nie: abgerissene letzte Zeile ohne Zeit bleibt ohne Nachweis", () => {
    for (const o of [{ dateizeit: null }, { dateizeit: undefined }, {}]) {
      const p = P.reparaturPlanen(auswerten(KOPF + ABRISS), { jetzt: JETZT, ...o });
      expect(p.eintraege).toEqual([]);
      expect(p.ohneNachweis.map((x) => x.nr)).toEqual([3]);
    }
    expect(P.reparaturPlanen(auswerten(KOPF + ABRISS)).eintraege).toEqual([]);
  });
});

/* ------------------------------------------------------------------ Regel ----------------------------------------- */
describe("Variante A: Obergrenze = max(Dateizeit, Vorzeile) + 60 Sekunden", () => {
  it("abgerissene letzte Zeile ohne lesbare Zeit: Grundlage dateizeit, vorsorglich, Dateizeit im Eintrag", () => {
    for (const abriss of ["{", "{\"", "{\"ze", "{\"zeit\"", "{\"zeit\":", "{\"zeit\":\"", "{\"zeit\":\"2026-12-09", ABRISS, "{\"zeit\":\"2026-12-09T09:04:30.00"]) {
      const e = eintrag(KOPF + abriss);
      expect(e, abriss).toMatchObject({ nr: 3, grundlage: "dateizeit", vorsorglich: true, dateizeit: M, ohneAm: M + TOL });
    }
  });

  it("Vorzeile später als die Dateizeit (innerhalb der Toleranz): die Vorzeile bestimmt die Grenze, nie darunter", () => {
    const e = eintrag(KOPF + ABRISS, { dateizeit: ms(ZEIT2) - 30_000 });
    expect(e.ohneAm).toBe(ms(ZEIT2) + TOL);
    expect(e.ohneAm).toBeGreaterThan(ms(ZEIT2));
  });

  it("einzige Zeile der Datei (keine Vorzeile): Dateizeit plus Toleranz", () => {
    expect(eintrag(ABRISS)).toMatchObject({ grundlage: "dateizeit", ohneAm: M + TOL });
  });

  it("nach dem Anfügen des Vermerks gilt die Grenze: ältere Zugänge bleiben gesperrt, später angelegte sind entsperrbar", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-be-e5-"));
    try {
      const text = KOPF + ABRISS;
      await writeFile(path.join(dir, P.PROTOKOLL_DATEI), text);
      const a = auswerten(text);
      const p = P.reparaturPlanen(a, { jetzt: JETZT, dateizeit: M });
      await P.reparaturAnhaengen(dir, a.dateiSha256, p.eintraege, { betreiber: "bbbbbbbb", aktenzeichen: "AZ-E5-1", jetzt: JETZT });
      const nachher = await P.protokollLesen(dir);
      expect(nachher.offen).toEqual([]);
      expect(nachher.gebunden).toHaveLength(1);
      expect(nachher.gebunden[0].vermerk).toMatchObject({ grundlage: "dateizeit", vorsorglich: true, ohneAm: M + TOL });
      expect(nachher.seit).toBe(M + TOL);
      expect(await L.ohneStandSeit(dir)).toBe(M + TOL);
      const zugang = (angelegt) => ({ art: "code", angelegt, ohneStand: false });
      expect(L.ausDerZeitDavor(zugang(M - 3_600_000), nachher.seit)).toBe(true);   // lange vor dem Lauf: gesperrt
      expect(L.ausDerZeitDavor(zugang(M), nachher.seit)).toBe(true);               // im Lauf: gesperrt
      expect(L.ausDerZeitDavor(zugang(M + TOL), nachher.seit)).toBe(true);         // genau an der Grenze: gesperrt
      expect(L.ausDerZeitDavor(zugang(M + TOL + 1000), nachher.seit)).toBe(false); // nach dem Neustart angelegt: frei
      const v = JSON.parse((await readFile(path.join(dir, P.PROTOKOLL_DATEI), "utf8")).trim().split("\n").pop());
      expect(v.wirkung).toMatchObject({ grundlage: "dateizeit", vorsorglich: true, dateizeit: new Date(M).toISOString() });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});

/* ------------------------------------------------------------------ Grenzen der Anwendung -------------------------- */
describe("Variante A gilt nur für den Fall, den sie meint (alles andere bleibt, wie es war)", () => {
  it("nicht die letzte Zeile: Folgezeile wie bisher (nie die Dateizeit)", () => {
    const text = KOPF + ABRISS + "\n" + zeile({ zeit: "2026-12-10T11:00:00.000Z", befehl: "wiederherstellen", weg: "marke" });
    const e = eintrag(text);
    expect(e.grundlage).toBe("folgezeile");
    expect(plan(text, { dateizeit: null }).eintraege).toEqual(plan(text).eintraege);
  });

  it("abgerissene Zeile MIT Zeilenende (kein typischer Abbruch beim Schreiben): keine Dateizeit", () => {
    const p = plan(KOPF + ABRISS + "\n");
    expect(p.eintraege).toEqual([]);
    expect(p.ohneNachweis.map((x) => x.nr)).toEqual([3]);
  });

  it("die Zeit der Zeile ist schon gelesen: Zeilenanfang wie bisher (Dateizeit zählt nicht, auch nicht zusätzlich)", () => {
    const e = eintrag(KOPF + `{"zeit":"2026-12-09T09:04:30.000Z","bef`);
    expect(e).toMatchObject({ grundlage: "zeilenanfang", ohneAm: ms("2026-12-09T09:04:30.000Z"), vorsorglich: true });
  });

  it("gelesene Zeit in der Zukunft bleibt eine lange Sperre; die Dateizeit mildert sie nicht", () => {
    const zukunft = "2027-06-01T00:00:00.000Z";
    const e = eintrag(KOPF + `{"zeit":"${zukunft}","bef`);
    expect(e).toMatchObject({ grundlage: "zeilenanfang", ohneAm: ms(zukunft) });
  });

  it("vollständig gelesene, aber unbrauchbare Zeit (vor der Vorzeile, kein Datum): wie ein Bitfehler, gesperrt; die Dateizeit springt nicht ein", () => {
    for (const abriss of [`{"zeit":"2026-11-01T00:00:00.000Z","bef`, `{"zeit":"kein-datum","bef`, `{"zeit":"","weg":"oh`]) {
      const a = auswerten(KOPF + abriss);
      const p = P.reparaturPlanen(a, { jetzt: JETZT, dateizeit: M });
      expect(p.eintraege, abriss).toEqual([]);
      expect(p.ohneNachweis.map((x) => x.nr)).toEqual([3]);
      expect(a.seit).toBe(Infinity);
    }
  });

  it("Bitfehler und Veränderungen (ungültiges Anfangsstück, falsche Kodierung, kein Objekt): gesperrt, keine Dateizeit", () => {
    for (const roh of [Buffer.from(`{"zeit":"2026-12-09T09:0\u0001`), Buffer.from(`{"zeit":x`), Buffer.from(`["zeit"`), Buffer.from("42"),
      Buffer.concat([Buffer.from(`{"zeit":"2026-12-09T0`), Buffer.from([0xff, 0xfe])])]) {
      const a = P.protokollAuswerten(Buffer.concat([Buffer.from(KOPF), roh]));
      const p = P.reparaturPlanen(a, { jetzt: JETZT, dateizeit: M });
      expect(p.eintraege, roh.toString("latin1")).toEqual([]);
      expect(a.seit).toBe(Infinity);
    }
  });

  it("zwei beschädigte Zeilen: nur die letzte kann die Dateizeit nutzen, die vorherige bleibt ohne Nachweis (Plan nicht machbar)", () => {
    const p = plan(KOPF + "{\"zeit\":\"2026-12-07T0\n" + ABRISS);
    expect(p.eintraege.map((e) => [e.nr, e.grundlage])).toEqual([[4, "dateizeit"]]);
    expect(p.ohneNachweis.map((x) => x.nr)).toEqual([3]);
  });

  it("Zeile ohne Zeit, aber mit lesbarem Weg außer „ohne“: keine Wirkung (wie bisher), keine Dateizeit", () => {
    const e = eintrag(KOPF + `{"befehl":"wiederherstellen","weg":"marke","ze`);
    expect(e).toMatchObject({ grundlage: "zeilenanfang", ohneAm: null });
  });
});

/* ------------------------------------------------------------------ fehlerhafte Systemzeit ------------------------- */
describe("Sicherheitswirkung bei fehlerhafter Systemzeit: unglaubhafte Dateizeit ergibt keine Grenze, die Sperre bleibt", () => {
  const ohneGrenze = (o) => {
    const text = KOPF + ABRISS;
    const a = auswerten(text);
    const p = P.reparaturPlanen(a, { jetzt: JETZT, dateizeit: M, ...o });
    expect(p.eintraege, JSON.stringify(o)).toEqual([]);
    expect(p.ohneNachweis.map((x) => x.nr)).toEqual([3]);
    expect(a.seit).toBe(Infinity); // ohne Vermerk bleibt jeder vorhandene Zugang gesperrt
  };

  it("Uhr des Servers lief VOR (Dateizeit nach Aufrufzeit plus Toleranz): nie verwenden; genau an der Grenze noch glaubhaft", () => {
    ohneGrenze({ dateizeit: JETZT.getTime() + TOL + 1 });
    ohneGrenze({ dateizeit: JETZT.getTime() + 24 * 3_600_000 });
    ohneGrenze({ dateizeit: ms("2099-01-01T00:00:00.000Z") });
    expect(eintrag(KOPF + ABRISS, { dateizeit: JETZT.getTime() + TOL })).toMatchObject({ grundlage: "dateizeit", ohneAm: JETZT.getTime() + 2 * TOL });
  });

  it("Uhr des Werkzeugs auf eine frühere Zeit zurückgestellt: die Dateizeit liegt scheinbar in der Zukunft, keine Grenze", () => {
    ohneGrenze({ jetzt: new Date(M - 10 * 60_000) });
    ohneGrenze({ jetzt: new Date(0) });
    expect(eintrag(KOPF + ABRISS, { jetzt: new Date(M - TOL) })).toMatchObject({ grundlage: "dateizeit" });
  });

  it("Uhr des Servers lief ZURÜCK (Dateizeit vor der Vorzeile, mehr als die Toleranz): keine Grenze", () => {
    ohneGrenze({ dateizeit: ms(ZEIT2) - TOL - 1 });
    ohneGrenze({ dateizeit: ms(ZEIT2) - 3 * 24 * 3_600_000 });
    ohneGrenze({ dateizeit: ms(ZEIT1) });
    expect(eintrag(KOPF + ABRISS, { dateizeit: ms(ZEIT2) - TOL })).toMatchObject({ grundlage: "dateizeit", ohneAm: ms(ZEIT2) + TOL });
  });

  it("Uhr ohne Batterie / Entpacken ohne Zeitstempel (1970, 1980, vor 2026): keine Grenze, auch ohne Vorzeile", () => {
    for (const d of [0, 1, ms("1970-01-01T00:00:59.000Z"), ms("1980-01-01T00:00:00.000Z"), ms("2025-12-31T23:59:59.999Z")]) {
      const a = auswerten(ABRISS);
      const p = P.reparaturPlanen(a, { jetzt: JETZT, dateizeit: d });
      expect(p.eintraege, String(d)).toEqual([]);
      expect(a.seit).toBe(Infinity);
    }
    expect(eintrag(ABRISS, { dateizeit: P.DATEIZEIT_FRUEHESTE })).toMatchObject({ grundlage: "dateizeit" });
  });

  it("keine verwertbare Dateizeit oder Aufrufzeit (fehlt, NaN, Text, negativ, Unendlich): keine Grenze", () => {
    for (const d of [Number.NaN, Infinity, -Infinity, -5, "2026-12-09T09:04:30.000Z", {}, true]) ohneGrenze({ dateizeit: d });
    for (const j of [undefined, null, Number.NaN, "2026-12-15", new Date(Number.NaN)]) ohneGrenze({ jetzt: j });
  });

  it("Dateizeit später als der Abbruch (Datei berührt, ohne -p kopiert, Uhr sprang nach vorn): die Grenze wird nur strenger", () => {
    const echt = eintrag(KOPF + ABRISS, { dateizeit: M });
    for (const spaeter of [M + 1, M + 3_600_000, M + 5 * 24 * 3_600_000]) {
      const e = eintrag(KOPF + ABRISS, { dateizeit: spaeter, jetzt: new Date(spaeter + 1000) });
      expect(e.ohneAm).toBeGreaterThan(echt.ohneAm);
    }
  });

  it("Sprung der Werkzeuguhr nach vorn ändert die Grenze nicht (sie hängt nur an der Dateizeit und der Vorzeile)", () => {
    const grenzen = new Set([new Date(M), new Date(M + 1000), new Date(M + 365 * 86_400_000), new Date(M + 40 * 365 * 86_400_000)]
      .map((j) => eintrag(KOPF + ABRISS, { jetzt: j }).ohneAm));
    expect([...grenzen]).toEqual([M + TOL]);
  });

  it("Eigenschaft über 20 000 Zufallsfälle: eine Grenze ist nie früher als max(Dateizeit, Vorzeile) plus Toleranz, nie ohne glaubhafte Dateizeit", () => {
    let z = 123456789;
    const zufall = () => { z = (z * 1664525 + 1013904223) % 4294967296; return z / 4294967296; };
    const tag = 86_400_000;
    let mitGrenze = 0, ohne = 0;
    for (let i = 0; i < 20000; i++) {
      const vor = ms(ZEIT2) + Math.floor((zufall() - 0.3) * 20 * tag);
      const dz = vor + Math.floor((zufall() - 0.5) * 6 * tag);
      const j = vor + Math.floor((zufall() - 0.2) * 10 * tag);
      const text = zeile(E0) + zeile({ ...E2, zeit: new Date(vor).toISOString() }) + ABRISS;
      const e = P.reparaturPlanen(auswerten(text), { jetzt: new Date(j), dateizeit: dz }).eintraege[0];
      const glaubhaft = dz >= P.DATEIZEIT_FRUEHESTE && dz <= j + TOL && dz >= vor - TOL;
      if (!glaubhaft) { expect(e, `${vor} ${dz} ${j}`).toBeUndefined(); ohne++; continue; }
      expect(e, `${vor} ${dz} ${j}`).toBeDefined();
      expect(e.ohneAm).toBe(Math.max(dz, vor) + TOL);
      expect(e.ohneAm).toBeGreaterThan(vor);
      expect(e.ohneAm).toBeGreaterThan(dz);
      mitGrenze++;
    }
    expect(mitGrenze).toBeGreaterThan(1000);
    expect(ohne).toBeGreaterThan(1000);
  });

  it("BEKANNTE RESTGRENZE (dokumentiert, nicht behoben): Lief die Uhr beim Absturz zurück, ohne vor die Vorzeile zu fallen, liegt die Grenze zu früh", () => {
    /* Wirklicher Abbruch R, die Uhr ging damals um 30 Minuten nach; die Vorzeile ist ein Tag älter. Beide Zeitangaben sind in sich
       stimmig, die Datei allein kann den Fehler nicht zeigen. Die Grenze liegt dann um (30 Minuten − Toleranz) vor R: Zugänge, die
       in diesem Fenster vor dem Absturz entstanden, gälten als „danach angelegt“. Mildernd: Der Betreiber sieht die Dateizeit im
       Befund und kann sie gegen Betriebsprotokolle prüfen; nur auf ausdrückliche Angabe, nur im Werkzeug. */
    const R = ms("2026-12-09T09:04:30.000Z");
    const nachgehend = R - 30 * 60_000;
    const text = zeile(E0) + zeile({ ...E2, zeit: "2026-12-08T09:00:00.000Z" }) + ABRISS;
    const e = eintrag(text, { dateizeit: nachgehend });
    expect(e.ohneAm).toBe(nachgehend + TOL);
    expect(R - e.ohneAm).toBe(30 * 60_000 - TOL);
  });
});

/* ------------------------------------------------------------------ Zeitzone --------------------------------------- */
describe("Zeitzone und Sommerzeit ändern die Grenze nie (Epochenzeit, Ausgabe immer UTC)", () => {
  const ZONEN = ["UTC", "Europe/Berlin", "America/Los_Angeles", "Asia/Kolkata", "Pacific/Kiritimati", "Pacific/Pago_Pago", "Australia/Lord_Howe"];
  /* Um die Zeitumstellungen in Berlin 2026: 29.03. 01:00 UTC (vor) und 25.10. 01:00 UTC (zurück, doppelte Stunde 00:00–01:00 UTC). */
  const MESSZEITEN = ["2026-03-29T00:59:30.000Z", "2026-03-29T01:00:00.000Z", "2026-10-25T00:30:00.000Z", "2026-10-25T01:30:00.000Z",
    "2026-12-09T09:04:30.000Z", "2026-12-31T23:59:59.000Z"].map(ms);
  let tzAlt;
  beforeAll(() => { tzAlt = process.env.TZ; });
  afterAll(() => { if (tzAlt === undefined) delete process.env.TZ; else process.env.TZ = tzAlt; });

  it("gleiche Grenze, gleicher Abdruck und gleiche Vermerkzeit in jeder Zone, auch in der doppelten und der fehlenden Stunde", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-be-e5-tz-"));
    try {
      const erwartet = [];
      for (const dz of MESSZEITEN) {
        const vorzeile = zeile({ ...E2, zeit: new Date(dz - 3_600_000).toISOString() });
        erwartet.push({ dz, text: zeile(E0) + vorzeile + ABRISS, ohneAm: dz + TOL });
      }
      const ergebnis = new Map();
      for (const tz of ZONEN) {
        process.env.TZ = tz;
        const zeilen = [];
        for (const { dz, text, ohneAm } of erwartet) {
          const a = auswerten(text);
          const p = P.reparaturPlanen(a, { jetzt: new Date(dz + 3_600_000), dateizeit: dz });
          expect(p.eintraege[0].ohneAm, `${tz} ${new Date(dz).toISOString()}`).toBe(ohneAm);
          await writeFile(path.join(dir, P.PROTOKOLL_DATEI), text);
          await P.reparaturAnhaengen(dir, a.dateiSha256, p.eintraege, { betreiber: "bbbbbbbb", aktenzeichen: "AZ-E5-TZ", jetzt: new Date(dz + 3_600_000) });
          const v = JSON.parse((await readFile(path.join(dir, P.PROTOKOLL_DATEI), "utf8")).trim().split("\n").pop());
          zeilen.push([P.reparaturAbdruck({ dateiSha256: a.dateiSha256, plan: p }), v.wirkung.ohneAm, v.wirkung.dateizeit, v.zeit, v.hmac]);
          expect(v.wirkung.ohneAm).toBe(new Date(ohneAm).toISOString());
          expect((await P.protokollLesen(dir)).seit).toBe(ohneAm);
        }
        ergebnis.set(tz, JSON.stringify(zeilen));
      }
      expect(new Set(ergebnis.values()).size).toBe(1);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }, LIMIT);

  it("die Dateizeit wird vor dem Lesen als Epochenzeit genommen: gleiche mtime, gleiche Zahl in jeder Zone", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-be-e5-mt-"));
    try {
      await writeFile(path.join(dir, P.PROTOKOLL_DATEI), KOPF + ABRISS);
      const wert = new Date("2026-10-25T01:30:00.123Z");
      await utimes(path.join(dir, P.PROTOKOLL_DATEI), wert, wert);
      for (const tz of ZONEN) {
        process.env.TZ = tz;
        expect((await P.protokollLesen(dir)).mtimeMs, tz).toBe(wert.getTime());
      }
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});

/* ------------------------------------------------------------------ Lesen der Dateizeit ----------------------------- */
describe("protokollLesen nennt die Dateizeit; fehlende Datei: keine", () => {
  it("mtime der Datei (ganze Millisekunden); fehlt die Datei, ist sie null", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-be-e5-lesen-"));
    try {
      expect(await P.protokollLesen(dir)).toMatchObject({ fehlt: true, mtimeMs: null });
      await writeFile(path.join(dir, P.PROTOKOLL_DATEI), KOPF);
      const d = new Date("2026-12-09T09:04:30.987Z");
      await utimes(path.join(dir, P.PROTOKOLL_DATEI), d, d);
      const r = await P.protokollLesen(dir);
      expect(r.mtimeMs).toBe(d.getTime());
      expect(r.fehlt).toBe(false);
      expect(r.seit).toBe(ms(ZEIT2));
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});

/* ------------------------------------------------------------------ Vermerk und Abdruck ----------------------------- */
describe("Vermerk mit Grundlage dateizeit: gesiegelt, in sich stimmig; Abdruck trägt die Dateizeit", () => {
  const vermerkZeilen = async (text, o = {}) => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-be-e5-v-"));
    try {
      await writeFile(path.join(dir, P.PROTOKOLL_DATEI), text);
      const a = auswerten(text);
      const p = P.reparaturPlanen(a, { jetzt: JETZT, dateizeit: M, ...o });
      await P.reparaturAnhaengen(dir, a.dateiSha256, p.eintraege, { betreiber: "bbbbbbbb", aktenzeichen: "AZ-E5-V", jetzt: JETZT });
      return (await readFile(path.join(dir, P.PROTOKOLL_DATEI), "utf8")).split("\n");
    } finally { await rm(dir, { recursive: true, force: true }); }
  };

  it("ein veränderter Vermerk (Dateizeit, Grenze, Grundlage) verliert sein Siegel: die Zeile bleibt gesperrt", async () => {
    const zl = await vermerkZeilen(KOPF + ABRISS);
    const v = JSON.parse(zl[3]);
    const rest = zl.slice(0, 3).join("\n");
    for (const verfaelscht of [
      { ...v, wirkung: { ...v.wirkung, dateizeit: "2020-01-01T00:00:00.000Z" } },
      { ...v, wirkung: { ...v.wirkung, ohneAm: "2020-01-01T00:00:00.000Z" } },
      { ...v, wirkung: { ...v.wirkung, grundlage: "zeilenanfang" } },
      { ...v, wirkung: { ...v.wirkung, vorsorglich: false } },
    ]) {
      const a = auswerten(`${rest}\n${JSON.stringify(verfaelscht)}\n`);
      expect(a.seit, JSON.stringify(verfaelscht.wirkung)).toBe(Infinity);
      expect(a.offen.map((x) => x.art).sort()).toEqual(["abgerissen", "siegel"]);
    }
    const heil = auswerten(zl.join("\n"));
    expect(heil.seit).toBe(M + TOL);
  });

  it("ohne den Pfeffer lässt sich kein Vermerk herstellen: ein Vermerk mit fremdem Pfeffer gilt nicht", async () => {
    const zl = await vermerkZeilen(KOPF + ABRISS);
    const alt = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_PFEFFER = "ein-anderer-pfeffer-0123456789";
      const a = auswerten(zl.join("\n"));
      expect(a.seit).toBe(Infinity);
    } finally { process.env.CENTRIC_PFEFFER = alt; }
  });

  it("auch ein richtig gesiegelter Vermerk gilt nicht, wenn er in sich nicht stimmt (Dateizeit fehlt, Grenze zu früh, nicht vorsorglich, fremde Grundlage mit Dateizeit)", () => {
    const a = auswerten(KOPF + ABRISS);
    const bezug = { nr: 3, sha256: a.offen[0].sha256, praefixSha256: a.offen[0].praefixSha256, bytes: a.offen[0].bytes, art: "abgerissen" };
    const dz = new Date(M).toISOString(), ok = new Date(M + TOL).toISOString();
    const mit = (wirkung) => {
      const z = P.reparaturZeile({ zeit: JETZT.toISOString(), bezug, wirkung, aktenzeichen: "AZ-E5-X", betreiber: "bbbbbbbb" });
      return auswerten(`${KOPF}${ABRISS}\n${z}\n`);
    };
    expect(mit({ ohneAm: ok, grundlage: "dateizeit", vorsorglich: true, dateizeit: dz }).seit).toBe(M + TOL);   // Gegenprobe: so ist er gültig
    for (const w of [
      { ohneAm: ok, grundlage: "dateizeit", vorsorglich: true },
      { ohneAm: new Date(M + TOL - 1).toISOString(), grundlage: "dateizeit", vorsorglich: true, dateizeit: dz },
      { ohneAm: ok, grundlage: "dateizeit", dateizeit: dz },
      { ohneAm: null, grundlage: "dateizeit", vorsorglich: true, dateizeit: dz },
      { ohneAm: ok, grundlage: "dateizeit", vorsorglich: true, dateizeit: "kein Datum" },
      { ohneAm: ok, grundlage: "zeilenanfang", vorsorglich: true, dateizeit: dz },
      { ohneAm: ok, grundlage: "erfunden", vorsorglich: true, dateizeit: dz },
    ]) expect(mit(w).seit, JSON.stringify(w)).toBe(Infinity);
  });

  it("Abdruck: ändert sich mit der Dateizeit (auch wenn die Vorzeile die Grenze bestimmt); Abdruck ohne Dateizeit unverändert", () => {
    const a = auswerten(KOPF + ABRISS);
    const p = (dateizeit) => P.reparaturPlanen(a, { jetzt: JETZT, dateizeit });
    const ab = (pl) => P.reparaturAbdruck({ dateiSha256: a.dateiSha256, plan: pl });
    expect(ab(p(M))).not.toBe(ab(p(M + 1)));
    const nahe = ms(ZEIT2) - 20_000;
    expect(p(nahe).eintraege[0].ohneAm).toBe(p(nahe + 5000).eintraege[0].ohneAm);
    expect(ab(p(nahe))).not.toBe(ab(p(nahe + 5000)));
    /* Bestehende Abdrücke (Grundlage ohne Dateizeit) bleiben bitgleich zur früheren Form. */
    const alt = { eintraege: [{ nr: 3, sha256: "ab", grundlage: "zeilenanfang", ohneAm: 5 }], ohneNachweis: [] };
    expect(P.reparaturAbdruck({ dateiSha256: "x", plan: alt }))
      .toBe(sha(JSON.stringify({ dateiSha256: "x", kopieSha256: null, eintraege: [[3, "ab", "zeilenanfang", 5]], ohneNachweis: [] })).slice(0, 16));
  });
});

/* ------------------------------------------------------------------ Werkzeug ----------------------------------------- */
let azNr = 0;
const az = () => `AZ-E5-${++azNr}`;
describe("Werkzeug widerrufprotokoll-reparieren mit und ohne --dateizeit", () => {
  const DATEI = () => path.join(ZUSTAND, P.PROTOKOLL_DATEI);
  const setzen = async (text, mtime) => { await writeFile(DATEI(), text, { mode: 0o600 }); const d = new Date(mtime); await utimes(DATEI(), d, d); };
  const DZ = "--dateizeit";
  let nr = 0;
  async function betreiber() {
    const code = `betreiber-e5-${++nr}-1846`;
    const s = SCH.ablageSchluessel(code);
    await KO.kontoSchreiben(Z.laden(), s, { name: "Betrieb", bestand: "betreiber-raum", rolle: "betreiber", person: null, betrieb: 0, angelegt: new Date().toISOString() });
    const id = ZW.betreiberZweifaktorId(s);
    const b = await TF.zweifaktorBeginnen(Z.laden(), id, "B");
    const c = await TF.zweifaktorBestaetigen(Z.laden(), id, TF.totp(TF.base32Dekodieren(b.geheimnis), Date.now()));
    return { code, totp: c.wiederherstellung[0] };
  }
  async function werkzeug(argv, { env = process.env, jetzt = JETZT } = {}) {
    await Z.taktLeeren();
    const n = await betreiber();
    return W.ausfuehren(argv, env, { eingabe: async () => ({ code: n.code, totp: n.totp }), terminal: true, jetzt });
  }
  const abdruck = (r) => /--bestaetigung: ([0-9a-f]{16})/.exec(r.text)?.[1];
  const isoliert = async () => { try { return (await readdir(path.join(ZUSTAND, P.ISOLIERT_VERZ))).sort(); } catch { return []; } };

  it("ohne --dateizeit (Vorgabe): kein Nachweis, nichts angefügt, der Befund ändert nichts; auch bei glaubhafter Dateizeit", async () => {
    await setzen(KOPF + ABRISS, M);
    const vorher = await readFile(DATEI());
    const iso = await isoliert();
    const b = await werkzeug(["befund"]);
    expect(b.ok, b.text).toBe(true);
    expect(b.text).toMatch(/kein Nachweis/);
    expect(b.text).not.toMatch(/Dateizeit/);
    /* Umgebungsvariablen ändern nichts; falsch geschriebene Angaben werden abgewiesen, nie als Zustimmung gelesen. */
    const b2 = await werkzeug(["befund"], { env: { ...process.env, CENTRIC_PROTOKOLL_DATEIZEIT: "true" } });
    expect(b2.text).toMatch(/kein Nachweis/);
    for (const falsch of ["--Dateizeit", "--dateizeit=true", "--dateizeit=1", "-dateizeit", "dateizeit", "--datei-zeit", "--mtime"]) {
      const f = await werkzeug(["befund", falsch]);
      expect(f.ok, falsch).toBe(false);
      expect(f.text, falsch).toMatch(/Unbekanntes/);
    }
    const doppelt = await werkzeug(["befund", DZ, DZ]);
    expect(doppelt.ok).toBe(false);
    const mitWert = await werkzeug(["befund", DZ, "ja"]);
    expect(mitWert.ok).toBe(false);
    expect((await readFile(DATEI())).equals(vorher)).toBe(true);
    expect(await isoliert()).toEqual(iso);   // der Befund ändert nichts
    /* Reparieren wird abgewiesen (die Isolierung und der Vorgangsbuch-Eintrag davor sind das bisherige Verhalten); die Datei bleibt. */
    const r = await werkzeug(["reparieren", "--aktenzeichen", az(), "--bestaetigung", abdruck(b)]);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/keinen Nachweis/);
    expect((await readFile(DATEI())).equals(vorher)).toBe(true);
  }, LIMIT);

  it("mit --dateizeit: Befund nennt die Dateizeit und die Grenze; Reparatur isoliert zuerst, fügt nur an, protokolliert; danach gilt die Grenze", async () => {
    await setzen(KOPF + ABRISS, M);
    const roh = await readFile(DATEI());
    const b = await werkzeug(["befund", DZ]);
    expect(b.ok, b.text).toBe(true);
    expect(b.text).toMatch(/Dateizeit der Protokolldatei/);
    expect(b.text).toContain(new Date(M).toISOString());
    expect(b.text).toContain(new Date(M + TOL).toISOString());
    expect(b.text).toMatch(/vorsorglich/);
    const r = await werkzeug(["reparieren", DZ, "--aktenzeichen", az(), "--bestaetigung", abdruck(b)]);
    expect(r.ok, r.text).toBe(true);
    expect(r.text).toMatch(/REPARIERT/);
    const iso = (await isoliert()).filter((n) => n.includes(sha(roh).slice(0, 16)));
    expect(iso).toHaveLength(1);
    expect((await readFile(path.join(ZUSTAND, P.ISOLIERT_VERZ, iso[0]))).equals(roh)).toBe(true);
    const neu = await readFile(DATEI());
    expect(neu.subarray(0, roh.length).equals(roh)).toBe(true);
    const a = P.protokollAuswerten(neu);
    expect(a.offen).toEqual([]);
    expect(a.seit).toBe(M + TOL);
    expect(await L.ohneStandSeit(ZUSTAND)).toBe(M + TOL);
    /* Der Vermerk wird auch ohne die Angabe erkannt (sie betrifft nur das Planen). */
    expect(P.protokollAuswerten(neu).gebunden[0].vermerk.grundlage).toBe("dateizeit");
  }, LIMIT);

  it("Dateizeit nach dem Befund verändert (Datei berührt): der Abdruck stimmt nicht mehr, die Reparatur wird abgewiesen, nichts angefügt", async () => {
    await setzen(KOPF + ABRISS, M);
    const b = await werkzeug(["befund", DZ]);
    const vorher = await readFile(DATEI());
    const d = new Date(M + 120_000);
    await utimes(DATEI(), d, d);
    const r = await werkzeug(["reparieren", DZ, "--aktenzeichen", az(), "--bestaetigung", abdruck(b)]);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Vorschau/);
    expect((await readFile(DATEI())).equals(vorher)).toBe(true);
  }, LIMIT);

  it("die Angabe gehört zum Abdruck: ein Abdruck aus befund mit --dateizeit gilt nicht für reparieren ohne sie (und umgekehrt)", async () => {
    await setzen(KOPF + ABRISS, M);
    const vorher = await readFile(DATEI());
    const mit = await werkzeug(["befund", DZ]);
    const ohne = await werkzeug(["befund"]);
    expect(abdruck(mit)).not.toBe(abdruck(ohne));
    const r = await werkzeug(["reparieren", "--aktenzeichen", az(), "--bestaetigung", abdruck(mit)]);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Vorschau/);
    const r2 = await werkzeug(["reparieren", DZ, "--aktenzeichen", az(), "--bestaetigung", abdruck(ohne)]);
    expect(r2.ok).toBe(false);
    expect(r2.text).toMatch(/Vorschau/);
    expect((await readFile(DATEI())).equals(vorher)).toBe(true);
  }, LIMIT);

  it("fehlerhafte Systemzeit am Werkzeug: Dateizeit in der Zukunft, vor der Vorzeile oder 1970 → kein Nachweis, Reparatur abgewiesen, Datei unverändert", async () => {
    for (const mtime of [JETZT.getTime() + 3_600_000, ms(ZEIT2) - 3_600_000, 0, ms("1980-01-01T00:00:00.000Z")]) {
      await setzen(KOPF + ABRISS, mtime);
      const vorher = await readFile(DATEI());
      const b = await werkzeug(["befund", DZ]);
      expect(b.ok, b.text).toBe(true);
      expect(b.text, String(mtime)).toMatch(/kein Nachweis/);
      const r = await werkzeug(["reparieren", DZ, "--aktenzeichen", az(), "--bestaetigung", abdruck(b)]);
      expect(r.ok).toBe(false);
      expect(r.text, String(mtime)).toMatch(/keinen Nachweis/);
      expect((await readFile(DATEI())).equals(vorher)).toBe(true);
    }
    /* Werkzeuguhr auf einen Tag vor der Dateizeit zurückgestellt: dieselbe Wirkung. */
    await setzen(KOPF + ABRISS, M);
    const b = await werkzeug(["befund", DZ], { jetzt: new Date(M - 86_400_000) });
    expect(b.text).toMatch(/kein Nachweis/);
  }, LIMIT);

  it("Schreibfolge: Vermerk gilt nur für diese Zeile; eine spätere neue abgerissene Zeile braucht ihre eigene (jüngere) Dateizeit", async () => {
    await setzen(KOPF + ABRISS, M);
    const b = await werkzeug(["befund", DZ]);
    const r = await werkzeug(["reparieren", DZ, "--aktenzeichen", az(), "--bestaetigung", abdruck(b)]);
    expect(r.ok, r.text).toBe(true);
    /* Der Vermerk der ersten Reparatur trägt die Zeit des Werkzeugaufrufs (JETZT): sie zählt als Vorzeile. */
    const text = (await readFile(DATEI(), "utf8")) + `{"zeit":"2026-12-16T10:0`;
    const m2 = ms("2026-12-16T10:03:00.000Z");
    const spaeter = new Date("2026-12-20T09:00:00.000Z");
    await setzen(text, m2);
    const b2 = await werkzeug(["befund", DZ], { jetzt: spaeter });
    expect(b2.ok, b2.text).toBe(true);
    expect(b2.text).toContain(new Date(m2 + TOL).toISOString());
    /* Dateizeit vor der Zeit des ersten Vermerks (Uhr zurück): keine Grenze. */
    await setzen(text, M - 3_600_000);
    const b3 = await werkzeug(["befund", DZ], { jetzt: spaeter });
    expect(b3.text).toMatch(/kein Nachweis/);
  }, LIMIT);
});
