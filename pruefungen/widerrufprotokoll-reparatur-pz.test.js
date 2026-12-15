// zeit-ok: Der Server schreibt Tag, Zeitstempel und TOTP-Schritt aus der laufenden Uhr; der Test liest dieselbe Uhr nur für Vergleich mit dem Tag und für den TOTP-Schritt (keine Zeitabhängigkeit im Sinne von Grenzfällen: Tageswechsel um Mitternacht Berlin ist dokumentiert in den Tests über feste Zeilen).
/* ==========================================================================
   Unlesbare Zeile in zustand/widerrufstand-protokoll.jsonl (Stabilisierung, Betreiberentscheidung 4 vom 15.12.2026).
   Synthetische Daten. Geprüft: die Lesefunktionen (server/lib/widerrufprotokoll.mjs), der Reparaturplan, das
   Betreiberwerkzeug server/werkzeug/widerrufprotokoll-reparieren.mjs und die Wirkung auf „entsperren“.

   Grundsätze, die hier festgehalten sind:
   - Eine beschädigte Zeile wird nie still übergangen: ohne gültigen Reparaturvermerk gilt sie als „eben erst“.
   - Die Datei wird nur ergänzt; die beschädigte Zeile bleibt, der Vermerk bindet sich an ihre Bytes.
   - Ohne Nachweis (kein lesbarer Zeilenanfang, keine Folgezeile, keine Kopie) bleibt die Sperre.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFile, writeFile, mkdir, readdir, rm, mkdtemp, cp, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufbauen } from "./hilfen/szenario.mjs";

const LIMIT = 180000;
const HEUTE = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
const JETZT = new Date("2026-12-15T09:00:00.000Z");
const sha = (t) => createHash("sha256").update(t).digest("hex");
const kopie = (x) => JSON.parse(JSON.stringify(x));

const ZEIT1 = "2026-12-01T08:00:00.000Z";
const ZEIT2 = "2026-12-05T10:00:00.000Z";
const ZEIT3 = "2026-12-09T09:00:00.000Z";
const E1 = { zeit: ZEIT1, befehl: "wiederherstellen", weg: "marke", marke: "abc123", sicherungErstellt: "2026-11-30T23:00:00.000Z" };
const E2 = { zeit: ZEIT2, befehl: "wiederherstellen", weg: "ohne", aktenzeichen: "AZ-OHNE-1", marke: "def456", zahlen: { personen: 3, codes: 1, verwalter: 0 } };
const E3 = { zeit: ZEIT3, befehl: "wiederherstellen", weg: "bisheriger-stand", marke: "ghi789" };
const E4 = { zeit: "2026-12-10T11:00:00.000Z", befehl: "widerrufbuch-neu", weg: "ohne", aktenzeichen: "AZ-OHNE-2" };
const zeile = (e) => `${JSON.stringify(e)}\n`;
/** Dieselbe Zeile mit zwei zerstörten Bytes (gleiche Länge): als beschädigte Zeile an die Kopiezeile gebunden. */
const zerstoert = (e) => { const t = JSON.stringify(e); return `${t.slice(0, 90)}\u0001${t.slice(91, -1)}\u0001`; };
const ms = (iso) => Date.parse(iso);

let Z, P, W, L, TF, ZW, KO, SCH, S;
let ZUSTAND;
beforeAll(async () => {
  Z = await aufbauen("protokoll-pz");
  ZUSTAND = `${Z.wurzel}-zustand`;
  process.env.CENTRIC_ZUSTAND = ZUSTAND;
  await mkdir(ZUSTAND, { recursive: true, mode: 0o700 });
  P = await import("../server/lib/widerrufprotokoll.mjs");
  W = await import("../server/werkzeug/widerrufprotokoll-reparieren.mjs");
  L = await import("../server/lib/betreiber-wiedererteilung.mjs");
  TF = await import("../server/lib/zweifaktor.mjs");
  ZW = await import("../server/lib/betreiber-zweifaktor.mjs");
  KO = await import("../server/lib/konten.mjs");
  SCH = await import("../server/lib/codes.mjs");
  S = await import("../werkzeug/ablage-sicherung.mjs");
}, LIMIT);
afterAll(async () => { delete process.env.CENTRIC_ZUSTAND; await Z.abbauen(); });

const DATEI = () => path.join(ZUSTAND, "widerrufstand-protokoll.jsonl");
const protokollSetzen = (text) => writeFile(DATEI(), text, { mode: 0o600 });
const protokollLesen = () => readFile(DATEI());

/* ------------------------------------------------------------------ Lesen ---------------------------------------- */
describe("Protokoll lesen: eine beschädigte Zeile wird nie still übergangen", () => {
  it("heile Datei: Zeitpunkt des jüngsten Laufs „ohne“; ohne solchen Lauf null", () => {
    const a = P.protokollAuswerten(Buffer.from(zeile(E1) + zeile(E2) + zeile(E3) + zeile(E4)));
    expect(a.seit).toBe(ms(E4.zeit));
    expect(a.offen).toEqual([]);
    expect(P.protokollAuswerten(Buffer.from(zeile(E1) + zeile(E3))).seit).toBeNull();
    expect(P.protokollAuswerten(Buffer.alloc(0)).seit).toBeNull();
    expect(P.protokollAuswerten(Buffer.from("\n\n")).seit).toBeNull();
  });

  it("abgerissene letzte Zeile: unbekannter Zeitpunkt (Infinity), die Zeile wird mit Nummer und Prüfsumme genannt", () => {
    const rumpf = zeile(E1) + zeile(E2);
    const abgerissen = zeile(E3).slice(0, 60);
    const a = P.protokollAuswerten(Buffer.from(rumpf + abgerissen));
    expect(a.seit).toBe(Infinity);
    expect(a.offen).toHaveLength(1);
    expect(a.offen[0]).toMatchObject({ nr: 3, art: "abgerissen", bytes: 60, sha256: sha(abgerissen) });
    expect(a.endetOhneZeilenende).toBe(true);
    expect(a.offen[0].teil.felder.zeit).toBe(ZEIT3);
  });

  it("jede echte Abschneidung einer Zeile ist als abgerissen erkennbar, jede Verfälschung als ungültig", () => {
    for (const e of [E1, E2, E3, E4]) {
      const voll = JSON.stringify(e);
      expect(P.praefixPruefen(voll).status).toBe("vollstaendig");
      for (let n = 0; n < voll.length; n++) {
        const p = P.praefixPruefen(voll.slice(0, n));
        expect(p.status, `${n}: ${voll.slice(0, n)}`).toBe("abgerissen");
      }
    }
    const voll = JSON.stringify(E2);
    for (const kaputt of [`${voll.slice(0, 7)}}${voll.slice(7)}`, voll.replace(":\"ohne\"", ":ohne"), voll.replace("\"weg\"", "weg"),
      `${voll.slice(0, 30)}\u0000${voll.slice(30)}`, `${voll},`, `${voll} x`, voll.replace("{\"zeit\"", "[\"zeit\""), "{\"zeit\":01}", "{\"a\":tru}", "{\"a\":1.}x"])
      expect(P.praefixPruefen(kaputt).status, kaputt).toBe("ungueltig");
    expect(P.praefixPruefen("{\"a\":-").status).toBe("abgerissen");
    expect(P.praefixPruefen("{\"a\":tru").status).toBe("abgerissen");
    expect(P.praefixPruefen("{\"a\":1.5e").status).toBe("abgerissen");
    expect(P.praefixPruefen("{\"a\":\"\\u00").status).toBe("abgerissen");
    expect(P.praefixPruefen("{\"a\":\"\\q").status).toBe("ungueltig");
  });

  it("lesbare Felder nur aus vollständigen Zeichenketten der obersten Ebene", () => {
    const p = P.praefixPruefen(`{"zeit":"${ZEIT2}","befehl":"wiederherstellen","weg":"oh`);
    expect(p.status).toBe("abgerissen");
    expect(p.felder).toEqual({ zeit: ZEIT2, befehl: "wiederherstellen" });
    expect(P.praefixPruefen(`{"zahlen":{"weg":"ohne"},"zeit":"${ZEIT1}"`).felder).toEqual({ zeit: ZEIT1 });
  });

  it("Zeilen, die kein Eintrag sind, zählen als beschädigt (früher: stillschweigend übersehen)", () => {
    for (const roh of ["42", "null", "[1]", "\"x\"", "   ", "true"]) {
      const a = P.protokollAuswerten(Buffer.from(`${zeile(E2)}${roh}\n`));
      expect(a.seit, roh).toBe(Infinity);
      expect(a.offen, roh).toHaveLength(1);
    }
    expect(P.protokollAuswerten(Buffer.from(`${zeile(E2)}{}\n`)).seit, "leeres Objekt ist ein heiler Eintrag").toBe(ms(ZEIT2));
    const ohneZeit = P.protokollAuswerten(Buffer.from(zeile({ ...E2, zeit: "gestern" })));
    expect(ohneZeit.seit).toBe(Infinity);
    expect(ohneZeit.offen[0].art).toBe("zeit");
    expect(P.protokollAuswerten(Buffer.from(zeile({ ...E1, zeit: "gestern" }))).seit, "kein Lauf ohne: Zeit unerheblich").toBeNull();
  });

  it("ungültige Zeichenfolgen (keine UTF-8-Zeichen, Nullbytes) und mitten im Zeichen abgerissene Zeile", () => {
    const kaputt = Buffer.concat([Buffer.from(zeile(E1)), Buffer.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d, 0x0a])]);
    const a = P.protokollAuswerten(kaputt);
    expect(a.offen[0].art).toBe("kodierung");
    expect(a.seit).toBe(Infinity);
    const nullen = P.protokollAuswerten(Buffer.concat([Buffer.from(zeile(E1)), Buffer.alloc(40), Buffer.from("\n")]));
    expect(nullen.offen[0].art).toBe("ungueltig");
    /* B3: Mitten im Zeichen abgerissen ist ein Abriss (Zeilenanfang lesbar), bleibt aber ohne Vermerk Infinity. */
    const mitten = Buffer.from(`{"zeit":"${ZEIT3}","befehl":"wiederherstellen","weg":"ohne","aktenzeichen":"Ä`);
    const halb = P.protokollAuswerten(Buffer.concat([Buffer.from(zeile(E1)), mitten.subarray(0, mitten.length - 1)]));
    expect(halb.offen[0].art).toBe("abgerissen");
    expect(halb.offen[0].teil.felder).toEqual({ zeit: ZEIT3, befehl: "wiederherstellen", weg: "ohne" });
    expect(halb.seit).toBe(Infinity);
    /* Ein vollständiges Objekt mit angehängtem Rest einer Mehrbytefolge bleibt beschädigt (A1). */
    const rest = P.protokollAuswerten(Buffer.concat([Buffer.from(JSON.stringify(E2)), Buffer.from([0xc3])]));
    expect(rest.offen[0].art).toBe("kodierung");
  });

  /* Prüfauflage A1 (Review): nie lockerer als das alte Lesen (UTF-8 mit Ersatzzeichen, BOM bleibt Zeichen → JSON.parse scheitert). */
  it("Byte-Ordnungsmarke und unvollständige UTF-8-Folge am Zeilenende sind beschädigt, nicht heil", () => {
    const B = (t) => Buffer.from(t);
    const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
    const faelle = {
      bomOhne: Buffer.concat([BOM, B(zeile(E2))]),
      bomMitZeile2: Buffer.concat([B(zeile(E2)), BOM, B(zeile(E4))]),
      bomNachMit: Buffer.concat([B(zeile(E1)), BOM, B(zeile(E3))]),
      utf8Rest: Buffer.concat([B(JSON.stringify(E4)), Buffer.from([0xe2, 0x82]), B("\n")]),
      utf8RestMit: Buffer.concat([B(zeile(E2)), B(JSON.stringify(E3)), Buffer.from([0xe2]), B("\n")]),
    };
    for (const [name, buf] of Object.entries(faelle)) {
      const a = P.protokollAuswerten(buf);
      expect(a.offen.length, name).toBe(1);
      expect(a.seit, name).toBe(Infinity);
    }
  });

  it("abgerissene Zeile, an die danach ohne Zeilenende eine heile angehängt wurde (verklebt): beides erkannt", () => {
    const kopf = zeile(E2).slice(0, 55);
    const a = P.protokollAuswerten(Buffer.from(zeile(E1) + kopf + zeile(E4)));
    expect(a.offen).toHaveLength(1);
    expect(a.offen[0].art).toBe("verklebt");
    expect(a.offen[0].verklebt.ende.ohneAm).toBe(ms(E4.zeit));
    expect(a.offen[0].verklebt.kopf.felder.zeit).toBe(ZEIT2);
    expect(a.seit).toBe(Infinity);
  });
});

/* ------------------------------------------------------------------ Plan ----------------------------------------- */
describe("Reparaturplan: nur, was sich nachweisen lässt", () => {
  const plan = (text, o = {}) => {
    const a = P.protokollAuswerten(Buffer.from(text));
    return { a, p: P.reparaturPlanen(a, { jetzt: JETZT, ...o }) };
  };

  it("Zeilenanfang trägt Weg und Zeit: „ohne“ zur gelesenen Zeit, ein anderer Weg heißt: keine Wirkung", () => {
    const ohne = plan(zeile(E1) + JSON.stringify(E2).slice(0, 120));
    expect(ohne.p.eintraege).toEqual([expect.objectContaining({ nr: 2, grundlage: "zeilenanfang", ohneAm: ms(ZEIT2) })]);
    const marke = plan(zeile(E2) + JSON.stringify(E3).slice(0, 95));
    expect(marke.p.eintraege).toEqual([expect.objectContaining({ nr: 2, grundlage: "zeilenanfang", ohneAm: null })]);
    expect(marke.p.ohneNachweis).toEqual([]);
  });

  it("Zeit lesbar, Weg abgerissen: vorsorglich „ohne“ zu dieser Zeit (nie weniger als der heile Lauf)", () => {
    const { p } = plan(zeile(E1) + JSON.stringify(E3).slice(0, 55));
    expect(p.eintraege).toEqual([expect.objectContaining({ nr: 2, grundlage: "zeilenanfang", ohneAm: ms(ZEIT3), vorsorglich: true })]);
  });

  it("eine zu späte gelesene Zeit wird nie verworfen, sondern ist die Obergrenze (strenger, nie milder); zu frühe gilt nicht", () => {
    const spaet = JSON.stringify({ ...E3, zeit: "2027-03-01T00:00:00.000Z" }).slice(0, 55);
    const { p } = plan(zeile(E1) + spaet + "\n" + zeile(E4));
    expect(p.eintraege).toEqual([expect.objectContaining({ nr: 2, grundlage: "zeilenanfang", ohneAm: ms("2027-03-01T00:00:00.000Z") })]);
    const zuspaet = plan(zeile(E1) + spaet);
    expect(zuspaet.p.eintraege).toEqual([expect.objectContaining({ nr: 2, ohneAm: ms("2027-03-01T00:00:00.000Z") })]);
    /* Zu früh gelesen (vor der Vorzeile): nur über die Folgezeile. */
    const frueh = JSON.stringify({ ...E3, zeit: "2026-11-01T00:00:00.000Z" }).slice(0, 55);
    expect(plan(zeile(E1) + frueh + "\n" + zeile(E4)).p.eintraege).toEqual([expect.objectContaining({ grundlage: "folgezeile", ohneAm: ms(E4.zeit) + P.TOLERANZ_MS })]);
  });

  /* B2 (Gegenreview): Uhr sprang nach dem Lauf um mehr als die Toleranz zurück; die lesbare Zeit der Zeile selbst gilt. */
  it("Zeile 10:03 Weg „ohne“, Folgezeile 10:00:30: der Vermerk hält 10:03 fest, nicht 10:01:30", () => {
    const vor = { ...E1, zeit: "2026-12-05T10:00:00.000Z" }, folge = { ...E3, zeit: "2026-12-05T10:00:30.000Z" };
    const lauf = JSON.stringify({ ...E2, zeit: "2026-12-05T10:03:00.000Z" }).slice(0, 120);
    const { p } = plan(zeile(vor) + lauf + "\n" + zeile(folge));
    expect(p.eintraege[0].ohneAm).toBeGreaterThanOrEqual(ms("2026-12-05T10:03:00.000Z"));
  });

  it("mitten in der Datei: die Zeile ist vor der Folgezeile entstanden (Obergrenze); unlesbarer Anfang genügt", () => {
    const { p } = plan(zeile(E1) + "\u0000\u0000{{{{\n" + zeile(E3));
    expect(p.eintraege).toEqual([expect.objectContaining({ nr: 2, grundlage: "folgezeile", ohneAm: ms(ZEIT3) + P.TOLERANZ_MS })]);
  });

  /* N1 (Review): „geordnet“ erlaubt Rücksprünge bis zur Toleranz; die Obergrenze muss sie einrechnen. */
  it("Folgezeile mit zurückgesprungener Uhr: die Obergrenze liegt um die Toleranz später", () => {
    const echt = "2026-12-05T10:00:50.000Z", folge = "2026-12-05T10:00:00.000Z";
    const { a, p } = plan(zeile(E1) + "####\n" + zeile({ ...E3, zeit: folge }));
    expect(a.geordnet).toBe(true);
    expect(p.eintraege[0].ohneAm).toBeGreaterThanOrEqual(ms(echt));
  });

  it("ungeordnete Zeiten: keine Obergrenze aus der Folgezeile", () => {
    const { a, p } = plan(zeile(E3) + "###\n" + zeile(E1));
    expect(a.geordnet).toBe(false);
    expect(p.eintraege).toEqual([]);
    expect(p.ohneNachweis.map((x) => x.nr)).toEqual([2]);
  });

  it("letzte Zeile ohne lesbaren Anfang und ohne Kopie: kein Nachweis, die Sperre bleibt (nichts wird geplant)", () => {
    const { p } = plan(zeile(E1) + zeile(E2) + "{\"ze");
    expect(p.eintraege).toEqual([]);
    expect(p.ohneNachweis).toEqual([expect.objectContaining({ nr: 3 })]);
  });

  it("Siegelverletzung (veränderter Vermerk): kein Weg des Werkzeugs, Ursache ist zu klären", () => {
    const { p } = plan(zeile(E1) + "{\"zeit\":\"2026-12-02T00:00:00.000Z\",\"befehl\":\"reparatur\",\"hmac\":\"00\"}\n");
    expect(p.unreparierbar).toEqual([expect.objectContaining({ nr: 2, art: "siegel" })]);
    expect(p.eintraege).toEqual([]);
  });

  it("Kopie aus der Sicherung: stimmt sie mit allen heilen Zeilen überein, liefert sie die verlorene Zeile", () => {
    const heil = zeile(E1) + zeile(E2) + zeile(E3);
    const beschaedigt = zeile(E1) + zerstoert(E2) + "\n" + zeile(E3);
    const a = P.protokollAuswerten(Buffer.from(beschaedigt));
    const k = P.protokollAuswerten(Buffer.from(heil));
    expect(P.kopiePruefen(a, k)).toBeNull();
    const p = P.reparaturPlanen(a, { jetzt: JETZT, kopie: k });
    expect(p.eintraege).toEqual([expect.objectContaining({ nr: 2, grundlage: "kopie", ohneAm: ms(ZEIT2) })]);
    /* Abgerissene Zeile: ihre Bytes müssen der Anfang der Zeile in der Kopie sein. */
    const abgerissen = P.protokollAuswerten(Buffer.from(zeile(E1) + zeile(E2).slice(0, 70)));
    expect(P.kopiePruefen(abgerissen, k)).toBeNull();
    expect(P.reparaturPlanen(abgerissen, { jetzt: JETZT, kopie: k }).eintraege[0]).toMatchObject({ grundlage: "kopie", ohneAm: ms(ZEIT2) });
    const andere = P.protokollAuswerten(Buffer.from(zeile(E1) + zeile({ ...E2, zeit: "2026-12-06T10:00:00.000Z" })));
    expect(P.kopiePruefen(abgerissen, andere)).toMatch(/Zeile 2/);
  });

  it("Kopie, die zu dieser Datei nicht passt (andere heile Zeile, vertauscht, zu kurz für die Zeile): abgewiesen", () => {
    const a = P.protokollAuswerten(Buffer.from(zeile(E1) + "###\n" + zeile(E3)));
    expect(P.kopiePruefen(a, P.protokollAuswerten(Buffer.from(zeile(E3) + zeile(E2) + zeile(E1))))).toMatch(/Zeile 1/);
    expect(P.kopiePruefen(a, P.protokollAuswerten(Buffer.from(zeile(E1) + zeile(E2) + zeile({ ...E3, marke: "x" }))))).toMatch(/Zeile 3/);
    const nurKurz = P.reparaturPlanen(a, { jetzt: JETZT, kopie: P.protokollAuswerten(Buffer.from(zeile(E1))) });
    expect(nurKurz.eintraege[0].grundlage, "die Kopie kennt die Zeile nicht: Folgezeile").toBe("folgezeile");
  });

  /* Prüfauflage A4 (Review): Die Kopie darf nie zu milderer Wirkung führen, als die beschädigte Zeile selbst belegt. */
  describe("Kopie ist an die beschädigten Bytes gebunden", () => {
    const kaputtEnde = (e) => `${JSON.stringify(e).slice(0, -1)}\u0001`;
    const mitKopie = (datei, kop) => {
      const a = P.protokollAuswerten(Buffer.from(datei));
      const k = P.protokollAuswerten(Buffer.from(kop));
      return { a, k, fehler: P.kopiePruefen(a, k), p: P.kopiePruefen(a, k) ? null : P.reparaturPlanen(a, { jetzt: JETZT, kopie: k }) };
    };
    it("lesbare Felder der beschädigten Zeile widersprechen der Kopie (Weg „ohne“ gegen „marke“): Kopie abgewiesen", () => {
      const kopieText = zeile(E1) + zeile({ ...E2, weg: "marke" }) + zeile(E3);
      const r = mitKopie(zeile(E1) + kaputtEnde(E2) + "\n" + zeile(E3), kopieText);
      expect(r.a.offen[0].art).toBe("ungueltig");
      expect(r.fehler).toMatch(/widerspricht.*Zeile 2/);
    });
    it("Art „Zeit unlesbar“ (die Zeile sagt selbst „ohne“): eine Kopie mit anderem Weg wird abgewiesen", () => {
      const r = mitKopie(zeile(E1) + zeile({ ...E2, zeit: "gestern" }) + zeile(E3), zeile(E1) + zeile({ ...E2, weg: "marke" }) + zeile(E3));
      expect(r.a.offen[0].art).toBe("zeit");
      expect(r.fehler).toMatch(/widerspricht.*Zeile 2/);
    });
    it("ohne lesbare Felder und ohne Bytes-Nähe: die Kopie gilt höchstens so mild wie die Folgezeile erlaubt", () => {
      const r = mitKopie(zeile(E1) + "\u0000\u0000\u0000\n" + zeile(E3), zeile(E1) + zeile({ ...E2, weg: "marke" }) + zeile(E3));
      expect(r.fehler).toBeNull();
      expect(r.p.eintraege).toEqual([expect.objectContaining({ nr: 2, grundlage: "kopie", ohneAm: ms(ZEIT3) + P.TOLERANZ_MS })]);
    });
    it("nur wenige Bytes beschädigt (gleiche Länge): die Kopiezeile gilt genau", () => {
      const heil = JSON.stringify(E2);
      const kaputt = `${heil.slice(0, 90)}\u0001${heil.slice(91, -1)}\u0001`;
      const r = mitKopie(zeile(E1) + kaputt + "\n" + zeile(E3), zeile(E1) + zeile(E2) + zeile(E3));
      expect(r.fehler).toBeNull();
      expect(r.p.eintraege).toEqual([expect.objectContaining({ nr: 2, grundlage: "kopie", ohneAm: ms(ZEIT2) })]);
    });
    it("offene verklebte Zeile in der Datei: die Zeilennummern verschieben sich, die Kopie ist nicht verwendbar", () => {
      const r = mitKopie(zeile(E1) + zeile(E2).slice(0, 55) + zeile(E4), zeile(E1) + zeile(E2) + zeile(E4));
      expect(r.a.offen[0].art).toBe("verklebt");
      expect(r.fehler).toMatch(/verklebt/);
    });

    /* B1 (Gegenreview): ungebundene Kopie ohne Folgezeile wird nie verwendet; die Sperre bleibt. */
    it("letzte Zeile, Art „kodierung“ (ein Byte FF in einem Lauf „ohne“), Kopie mit anderem Weg: abgewiesen", () => {
      const t = JSON.stringify(E2);
      const kaputt = Buffer.concat([Buffer.from(zeile(E1)), Buffer.from(t.slice(0, 40)), Buffer.from([0xff]), Buffer.from(t.slice(41))]);
      const a = P.protokollAuswerten(kaputt);
      expect(a.offen[0].art).toBe("kodierung");
      const k = P.protokollAuswerten(Buffer.from(zeile(E1) + zeile({ ...E3, weg: "marke" })));
      expect(P.kopiePruefen(a, k)).toMatch(/widerspricht/);
    });
    it("letzte Zeile, Art „zeit“, Kopie mit Weg „ohne“ aber Zeit 1970 und anderer Länge: Kopie bleibt ungenutzt, Sperre bleibt", () => {
      const r = mitKopie(zeile(E1) + JSON.stringify({ ...E2, zeit: "gestern" }) + "\n", zeile(E1) + zeile({ ...E2, zeit: "1970-01-01T00:00:00.000Z", extra: "länger" }));
      expect(r.a.offen[0].art).toBe("zeit");
      expect(r.fehler).toBeNull();
      expect(r.p.eintraege).toEqual([]);
      expect(r.p.ohneNachweis.map((x) => x.nr)).toEqual([2]);
    });
    it("letzte Zeile, Art „ungültig“ ohne lesbare Felder, Kopie „marke“: Kopie bleibt ungenutzt, Sperre bleibt", () => {
      const r = mitKopie(zeile(E1) + `x${JSON.stringify(E2).slice(1)}\n`, zeile(E1) + zeile(E3));
      expect(r.a.offen[0].art).toBe("ungueltig");
      expect(r.p.eintraege).toEqual([]);
      expect(r.p.ohneNachweis.map((x) => x.nr)).toEqual([2]);
    });
    it("Abriss mitten im Umlaut gegen Kopie mit anderem Weg: Kopie passt nicht (Anfangsstück)", () => {
      const roh = Buffer.from(`{"zeit":"${ZEIT3}","befehl":"wiederherstellen","weg":"ohne","aktenzeichen":"Ä`);
      const a = P.protokollAuswerten(Buffer.concat([Buffer.from(zeile(E1)), roh.subarray(0, roh.length - 1)]));
      const k = P.protokollAuswerten(Buffer.from(zeile(E1) + zeile({ ...E3, weg: "marke" })));
      expect(P.kopiePruefen(a, k)).toMatch(/Kopie passt nicht/);
    });
    it("Byte-Abweichung in Zeit oder Weg (mit Folgezeile): nie milder als die Folgezeile", () => {
      const t = JSON.stringify(E2);
      const mitZeit = `${t.slice(0, 12)}\u0001${t.slice(13)}`;
      const kopieZeit = zeile({ ...E2, zeit: "2026-12-01T08:00:00.000Z" });
      expect(kopieZeit.length).toBe(zeile(E2).length);
      const r = mitKopie(zeile(E1) + mitZeit + "\n" + zeile(E3), zeile(E1) + kopieZeit + zeile(E3));
      expect(r.fehler).toBeNull();
      expect(r.p.eintraege[0].ohneAm).toBe(ms(ZEIT3) + P.TOLERANZ_MS);
    });
    it("mehr als wenige abweichende Bytes (außerhalb der Felder): nicht gebunden, nur so mild wie die Folgezeile", () => {
      const t = JSON.stringify(E2);
      const viele = `${t.slice(0, 80)}\u0001\u0001\u0001\u0001\u0001${t.slice(85)}`;
      const r = mitKopie(zeile(E1) + viele + "\n" + zeile(E3), zeile(E1) + zeile(E2) + zeile(E3));
      expect(r.p.eintraege[0].ohneAm).toBe(ms(ZEIT3) + P.TOLERANZ_MS);
      const wenige = `${t.slice(0, 80)}\u0001\u0001\u0001\u0001${t.slice(84)}`;
      const r2 = mitKopie(zeile(E1) + wenige + "\n" + zeile(E3), zeile(E1) + zeile(E2) + zeile(E3));
      expect(r2.p.eintraege[0].ohneAm).toBe(ms(ZEIT2));
    });
    /* C1-C3 (Gegenreview 2): Bindung nur über offensichtlich zerstörte Bytes der beschädigten Zeile. */
    describe("Bindung nur an zerstörten Stellen", () => {
      const L1 = (b) => Buffer.from(b, "latin1");
      const ohneT9 = JSON.stringify({ zeit: "2026-12-09T10:00:00.000Z", befehl: "widerrufbuch-neu", weg: "ohne", aktenzeichen: "AZ-1" });
      const mk = (datei, kop) => {
        const a = P.protokollAuswerten(L1(datei));
        const k = kop === null ? null : P.protokollAuswerten(L1(kop));
        const fehler = k ? P.kopiePruefen(a, k) : null;
        return { a, fehler, p: P.reparaturPlanen(a, { jetzt: JETZT, kopie: fehler ? null : k }) };
      };
      const mit1 = JSON.stringify(E1);
      const ersetze = (t, alt, neu) => { expect(t).toContain(alt); return t.replace(alt, neu); };
      it("X1: Schaden im Schlüssel „weg“, präparierte Kopie ohne Feld weg (1 Byte Unterschied): nicht gebunden, Sperre bleibt", () => {
        const datei = `${mit1}\n${ersetze(ohneT9, "\"weg\"", "\"w\xffg\"")}\n`;
        const r = mk(datei, `${mit1}\n${ersetze(ohneT9, "\"weg\"", "\"wXg\"")}\n`);
        expect(r.p.eintraege).toEqual([]);
        expect(r.p.ohneNachweis.map((x) => x.nr)).toEqual([2]);
      });
      it("X1b: dieselbe Beschädigung, ehrliche Kopie: gebunden, genau (Lauf ohne am 09.12.)", () => {
        const datei = `${mit1}\n${ersetze(ohneT9, "\"weg\"", "\"w\xffg\"")}\n`;
        const r = mk(datei, `${mit1}\n${ohneT9}\n`);
        expect(r.fehler).toBeNull();
        expect(r.p.eintraege).toEqual([expect.objectContaining({ grundlage: "kopie", ohneAm: ms("2026-12-09T10:00:00.000Z") })]);
        expect(r.p.eintraege[0].vorsorglich).toBeUndefined();
      });
      it("X4: Byte-Fehler im Wert von zeit; X4b: im Wert von weg: ehrliche Kopie wird angenommen (kein Widerspruch aus zerstörten Werten)", () => {
        const z = mk(`${mit1}\n${ersetze(ohneT9, "2026-12-09", "2026-12-0\xff")}\n`, `${mit1}\n${ohneT9}\n`);
        expect(z.a.offen[0].art).toBe("kodierung");
        expect(z.fehler).toBeNull();
        expect(z.p.eintraege[0]).toMatchObject({ grundlage: "kopie", ohneAm: ms("2026-12-09T10:00:00.000Z") });
        const w = mk(`${mit1}\n${ersetze(ohneT9, "\"ohne\"", "\"oh\xffe\"")}\n`, `${mit1}\n${ohneT9}\n`);
        expect(w.fehler).toBeNull();
        expect(w.p.eintraege[0]).toMatchObject({ grundlage: "kopie", ohneAm: ms("2026-12-09T10:00:00.000Z") });
      });
      it("Abweichung auf einem gültigen Byte der beschädigten Zeile bindet nie (auch bei 1 Byte)", () => {
        const kaputt = ersetze(ohneT9, "AZ-1", "AZ-\xff");
        const r = mk(`${mit1}\n${kaputt}\n`, `${mit1}\n${ersetze(ohneT9, "2026-12-09", "2026-12-01")}\n`);
        /* Unterschiede im Datum (gültige Bytes der beschädigten Zeile): nicht gebunden, ohne Folgezeile ungenutzt. */
        expect(r.p.eintraege).toEqual([]);
        expect(r.p.ohneNachweis.map((x) => x.nr)).toEqual([2]);
      });
      it("Kopiezeile ohne Feld zeit, befehl oder weg wird nie genau gebunden", () => {
        const kaputt = ersetze(ohneT9, "\"befehl\"", "\"b\xffefehl\"");
        const r = mk(`${mit1}\n${kaputt}\n`, `${mit1}\n${ersetze(ohneT9, "\"befehl\"", "\"bXefehl\"")}\n`);
        expect(r.p.eintraege).toEqual([]);
      });
      /* D1 (Gegenreview, Härtung): Die Kopie darf zerstörte Bytes nur zu bekannten Wegen und zu nicht zurückliegenden Zeiten ergänzen. */
      it("Y1/Y4: zerstörte Bytes im Wert von weg und eine Kopie mit unbekanntem Weg: nicht gebunden", () => {
        const datei = (w) => `${mit1}\n${ersetze(ohneT9, "\"ohne\"", w)}\n`;
        const y1 = mk(datei("\"oh\xffe\""), `${mit1}\n${ersetze(ohneT9, "\"ohne\"", "\"ohXe\"")}\n`);
        expect(y1.p.eintraege).toEqual([]);
        expect(y1.p.ohneNachweis.map((x) => x.nr)).toEqual([2]);
        const y4 = mk(datei("\"\xff\xff\xff\xff\""), `${mit1}\n${ersetze(ohneT9, "\"ohne\"", "\"xxxx\"")}\n`);
        expect(y4.p.eintraege).toEqual([]);
        /* Ein bekannter Weg gleicher Länge, aber nicht „ohne“, ist erlaubt (die Kopie bestimmt dort nur zerstörte Bytes). */
        const ok = mk(datei("\"oh\xffe\""), `${mit1}\n${ohneT9}\n`);
        expect(ok.p.eintraege[0]).toMatchObject({ grundlage: "kopie", ohneAm: ms("2026-12-09T10:00:00.000Z") });
      });
      it("Y2/Y3: zerstörte Bytes in der Zeit und eine Kopie mit einer Zeit vor der Vorzeile: nicht gebunden", () => {
        const y2 = mk(`${mit1}\n${ersetze(ohneT9, "2026-12-09", "2026-1\xff-09")}\n`, `${mit1}\n${ersetze(ohneT9, "2026-12-09", "2026-10-09")}\n`);
        expect(y2.p.eintraege).toEqual([]);
        const y3 = mk(`${mit1}\n${ersetze(ohneT9, "2026-12-09", "20\xff6-12-09")}\n`, `${mit1}\n${ersetze(ohneT9, "2026-12-09", "2006-12-09")}\n`);
        expect(y3.p.eintraege).toEqual([]);
        expect(y3.p.ohneNachweis.map((x) => x.nr)).toEqual([2]);
        const ehrlich = mk(`${mit1}\n${ersetze(ohneT9, "2026-12-09", "2026-1\xff-09")}\n`, `${mit1}\n${ohneT9}\n`);
        expect(ehrlich.p.eintraege[0]).toMatchObject({ grundlage: "kopie", ohneAm: ms("2026-12-09T10:00:00.000Z") });
      });
      /* D3: Zeilen der Rücksprung-Freigabe (p0r, `widerrufstand-freigeben`) tragen kein weg. */
      it("Zeile ohne weg (widerrufstand-freigeben) ist heil ohne Wirkung; abgerissen vorsorglich; eine Kopiezeile ohne weg bindet bei gleicher Länge nie", () => {
        const freigabe = JSON.stringify({ zeit: "2026-12-10T10:00:00.000Z", befehl: "widerrufstand-freigeben", aktenzeichen: "AZ-F-1", marke: "m1" });
        const heil = P.protokollAuswerten(Buffer.from(`${zeile(E2)}${freigabe}\n`));
        expect(heil.offen).toEqual([]);
        expect(heil.seit).toBe(ms(ZEIT2));
        const abgerissen = mk(`${mit1}\n${freigabe.slice(0, 70)}`, null);
        expect(abgerissen.p.eintraege).toEqual([expect.objectContaining({ grundlage: "zeilenanfang", ohneAm: ms("2026-12-10T10:00:00.000Z"), vorsorglich: true })]);
        const kaputt = freigabe.replace("AZ-F-1", "AZ-\xff-1");
        const r = mk(`${mit1}\n${kaputt}\n`, `${mit1}\n${freigabe}\n`);
        expect(r.p.eintraege).toEqual([]);
        expect(r.p.ohneNachweis.map((x) => x.nr)).toEqual([2]);
      });
      it("X3: Abriss nach 3 Bytes, Kopiezeile aus fremdem Verlauf: nicht gebunden (Anfangsstück ohne vollständige Zeit)", () => {
        const r = mk(`${mit1}\n${ohneT9.slice(0, 3)}`, `${mit1}\n${JSON.stringify({ ...E3, zeit: "2026-12-09T10:00:00.000Z" })}\n`);
        expect(r.a.offen[0].art).toBe("abgerissen");
        expect(r.p.eintraege).toEqual([]);
        expect(r.p.ohneNachweis.map((x) => x.nr)).toEqual([2]);
      });
      it("X3b: Anfangsstück mit vollständiger Zeit und passender Kopie: gebunden", () => {
        const r = mk(`${mit1}\n${ohneT9.slice(0, 40)}`, `${mit1}\n${ohneT9}\n`);
        expect(r.p.eintraege).toEqual([expect.objectContaining({ grundlage: "kopie", ohneAm: ms("2026-12-09T10:00:00.000Z") })]);
      });
    });

    /* B4: Eine bereits vermerkte verklebte Zeile schließt spätere Kopien nicht dauerhaft aus. */
    it("verklebte Zeile ist schon vermerkt: ein späterer Abriss ohne lesbaren Anfang lässt sich mit Kopie lösen", async () => {
      const text = zeile(E1) + zeile(E2).slice(0, 55) + zeile(E4);
      await protokollSetzen(text);
      const a0 = P.protokollAuswerten(await protokollLesen());
      const p0 = P.reparaturPlanen(a0, { jetzt: JETZT });
      await P.reparaturAnhaengen(ZUSTAND, a0.dateiSha256, p0.eintraege, { betreiber: "bbbbbbbb", aktenzeichen: "AZ-B4", jetzt: JETZT });
      const neu = await protokollLesen();
      expect(P.protokollAuswerten(neu).offen).toEqual([]);
      const r = mitKopie(`${neu.toString()}{"ze`, neu.toString() + zeile(E4));
      expect(r.a.offen[0].art).toBe("abgerissen");
      expect(r.fehler).toBeNull();
      expect(r.p.eintraege, "Anfangsstück ohne vollständige Zeit bindet nicht (C3)").toEqual([]);
      const r2 = mitKopie(`${neu.toString()}${JSON.stringify(E4).slice(0, 45)}`, neu.toString() + zeile(E4));
      expect(r2.fehler).toBeNull();
      expect(r2.p.eintraege).toEqual([expect.objectContaining({ grundlage: "kopie", ohneAm: ms(E4.zeit) })]);
    });
  });

  it("zu viele beschädigte Zeilen ohne Kopie: Datenträger prüfen, kein selbsttätiger Weg", () => {
    let text = zeile(E1);
    for (let i = 0; i < 11; i++) text += "###\n" + zeile({ ...E3, zeit: `2026-12-09T09:00:0${i % 10}.000Z` });
    const { p } = plan(text);
    expect(p.zuViele).toBe(true);
    expect(p.eintraege).toEqual([]);
  });
});

/* ------------------------------------------------------------------ Vermerk -------------------------------------- */
describe("Reparaturvermerk: gesiegelt, ans Byte der Zeile gebunden, nur am Ende angefügt", () => {
  const anhaengen = async (text, o = {}) => {
    await protokollSetzen(text);
    const roh = await protokollLesen();
    const a = P.protokollAuswerten(roh);
    const p = P.reparaturPlanen(a, { jetzt: JETZT, ...o });
    const r = await P.reparaturAnhaengen(ZUSTAND, a.dateiSha256, p.eintraege, { betreiber: "bbbbbbbb", aktenzeichen: "AZ-T-1", jetzt: JETZT });
    return { roh, a, p, r, neu: await protokollLesen() };
  };

  it("die Datei wächst nur um Bytes am Ende; die beschädigte Zeile bleibt unverändert; danach gilt ihr Zeitpunkt", async () => {
    const text = zeile(E1) + zeile(E2) + JSON.stringify(E3).slice(0, 62);
    const { roh, neu, r } = await anhaengen(text);
    expect(neu.subarray(0, roh.length).equals(roh)).toBe(true);
    const nachher = P.protokollAuswerten(neu);
    expect(nachher.offen).toEqual([]);
    expect(nachher.gebunden).toHaveLength(1);
    expect(nachher.seit).toBe(ms(ZEIT3));
    expect(r.neueSha).toBe(sha(neu));
    /* Die abgerissene Zeile bekam ein Zeilenende, damit der Vermerk nicht an ihr klebt. */
    expect(neu.subarray(roh.length, roh.length + 1).toString()).toBe("\n");
    expect(neu.toString().split("\n")[2]).toBe(JSON.stringify(E3).slice(0, 62));
    const v = JSON.parse(neu.toString().trim().split("\n").pop());
    expect(v).toMatchObject({ befehl: "reparatur", bezug: { nr: 3, sha256: sha(JSON.stringify(E3).slice(0, 62)), art: "abgerissen" },
      aktenzeichen: "AZ-T-1", betreiber: "bbbbbbbb" });
    expect(v.hmac).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(v)).not.toContain("ghi789");
  });

  it("wird die beschädigte Zeile danach (auch nur um ein Zeichen) verändert, gilt der Vermerk nicht mehr", async () => {
    const { neu } = await anhaengen(zeile(E1) + "###\n" + zeile(E3));
    expect(P.protokollAuswerten(neu).offen).toEqual([]);
    const text = neu.toString().replace("###", "##x");
    const a = P.protokollAuswerten(Buffer.from(text));
    expect(a.offen.map((x) => x.nr)).toEqual([2]);
    expect(a.seit).toBe(Infinity);
  });

  it("ein veränderter Vermerk (Zeit, Wirkung, Bezug) verliert sein Siegel und sperrt wieder; die Zeile darunter bleibt offen", async () => {
    const { neu } = await anhaengen(zeile(E1) + "###\n" + zeile(E3));
    const zeilen = neu.toString().split("\n");
    const v = JSON.parse(zeilen[3]);
    for (const verfaelscht of [{ ...v, wirkung: { ...v.wirkung, ohneAm: "2020-01-01T00:00:00.000Z" } }, { ...v, aktenzeichen: "AZ-X" },
      { ...v, bezug: { ...v.bezug, nr: 1 } }, { ...v, zeit: "2026-01-01T00:00:00.000Z" }]) {
      const a = P.protokollAuswerten(Buffer.from([...zeilen.slice(0, 3), JSON.stringify(verfaelscht), ""].join("\n")));
      expect(a.seit).toBe(Infinity);
      expect(a.offen.map((x) => x.art).sort()).toEqual(["siegel", "ungueltig"]);
    }
  });

  it("ein Vermerk gilt nur für eine Zeile vor ihm, nie für eine später entstandene mit gleichem Inhalt", async () => {
    const { neu } = await anhaengen(zeile(E1) + "###\n" + zeile(E3));
    const zeilen = neu.toString().split("\n");
    const vermerk = zeilen[3];
    const a = P.protokollAuswerten(Buffer.from([zeilen[0], vermerk, zeilen[1], zeilen[2], ""].join("\n")));
    expect(a.offen.map((x) => x.nr)).toEqual([3]);
    expect(a.seit).toBe(Infinity);
  });

  /* N2 (Review): Der Vermerk gilt nur für genau diese Zeile an genau dieser Stelle der Datei (Prüfsumme des Dateianfangs). */
  it("ein Vermerk, in eine andere Datei mit gleicher Zeile an gleicher Nummer kopiert, gilt dort nicht", async () => {
    const { neu } = await anhaengen(zeile(E1) + "###\n" + zeile(E3));
    const zeilen = neu.toString().split("\n");
    const andere = P.protokollAuswerten(Buffer.from([JSON.stringify(E4), zeilen[1], zeilen[2], zeilen[3], ""].join("\n")));
    expect(andere.offen.map((x) => x.nr)).toEqual([2]);
    expect(andere.seit).toBe(Infinity);
  });

  it("anderer Pfeffer: der Vermerk gilt nicht (das Siegel hängt am Geheimnis des Servers)", async () => {
    const { neu } = await anhaengen(zeile(E1) + "###\n" + zeile(E3));
    const bisher = process.env.CENTRIC_PFEFFER;
    process.env.CENTRIC_PFEFFER = "ein-anderer-pfeffer-0123456789";
    try {
      expect(P.protokollAuswerten(neu).seit).toBe(Infinity);
    } finally { process.env.CENTRIC_PFEFFER = bisher; }
    expect(P.protokollAuswerten(neu).seit, "die verlorene Zeile gilt als Lauf ohne, bis zur Folgezeile").toBe(ms(ZEIT3) + P.TOLERANZ_MS);
  });

  it("hat sich die Datei seit dem Plan verändert, wird nichts angehängt", async () => {
    await protokollSetzen(zeile(E1) + "###\n" + zeile(E3));
    const a = P.protokollAuswerten(await protokollLesen());
    const p = P.reparaturPlanen(a, { jetzt: JETZT });
    expect(p.eintraege).toHaveLength(1);
    await writeFile(DATEI(), zeile(E1) + "###\n" + zeile(E3) + zeile(E4));
    const vorher = await protokollLesen();
    await expect(P.reparaturAnhaengen(ZUSTAND, a.dateiSha256, p.eintraege, { betreiber: "b", aktenzeichen: "AZ-T-2", jetzt: JETZT })).rejects.toThrow(/verändert/);
    expect((await protokollLesen()).equals(vorher)).toBe(true);
  });

  it("Isolieren: unveränderte Kopie, nur lesbar, derselbe Inhalt zweimal ergibt dieselbe Datei", async () => {
    const roh = Buffer.from(zeile(E1) + "\u0000\u0001{{\n" + JSON.stringify(E3).slice(0, 40));
    const n1 = await P.isolieren(ZUSTAND, roh, JETZT);
    const n2 = await P.isolieren(ZUSTAND, roh, new Date(JETZT.getTime() + 1000));
    const datei = path.join(ZUSTAND, P.ISOLIERT_VERZ, n1);
    expect((await readFile(datei)).equals(roh)).toBe(true);
    expect((await stat(datei)).mode & 0o222).toBe(0);
    expect(n2).toBe(n1);
    expect(n1).toContain(sha(roh).slice(0, 16));
  });
});

/* ------------------------------------------------------------------ Schreiber ------------------------------------ */
describe("Schreiber des Protokolls (ablage-sicherung): ein Abriss darf die nächste Entscheidung nicht mitreißen", () => {
  it("nach einer abgerissenen Zeile beginnt die nächste Zeile neu; die heile Zeile bleibt lesbar", async () => {
    const abgerissen = JSON.stringify(E3).slice(0, 50);
    await protokollSetzen(zeile(E1) + abgerissen);
    await S.protokollieren(ZUSTAND, E4);
    const a = P.protokollAuswerten(await protokollLesen());
    expect(a.offen.map((x) => x.nr)).toEqual([2]);
    expect(a.offen[0].art).toBe("abgerissen");
    expect(a.seit, "die neue Entscheidung zählt, die beschädigte Zeile sperrt weiter").toBe(Infinity);
    const heile = P.protokollAuswerten(Buffer.from((await protokollLesen()).toString().split("\n").filter((z, i) => i !== 1).join("\n")));
    expect(heile.seit).toBe(ms(E4.zeit));
  });

  it("heile Datei und leere Datei: wie bisher, genau eine Zeile angefügt", async () => {
    await protokollSetzen("");
    await S.protokollieren(ZUSTAND, E1);
    expect((await protokollLesen()).toString()).toBe(zeile(E1));
    await S.protokollieren(ZUSTAND, E2);
    expect((await protokollLesen()).toString()).toBe(zeile(E1) + zeile(E2));
  });
});

/* ------------------------------------------------------------------ Werkzeug ------------------------------------- */
let nr = 0;
/** Ein Betreiberzugang mit aktivem zweiten Faktor; jeder Aufruf liefert einen frischen Einmalcode. */
async function betreiber() {
  const code = `betreiber-protokoll-${++nr}-1846`;
  const s = SCH.ablageSchluessel(code);
  await KO.kontoSchreiben(Z.laden(), s, { name: "Betrieb", bestand: "betreiber-raum", rolle: "betreiber", person: null, betrieb: 0, angelegt: new Date().toISOString() });
  const id = ZW.betreiberZweifaktorId(s);
  const b = await TF.zweifaktorBeginnen(Z.laden(), id, "B");
  const c = await TF.zweifaktorBestaetigen(Z.laden(), id, TF.totp(TF.base32Dekodieren(b.geheimnis), Date.now()));
  return { code, totp: c.wiederherstellung[0] };
}
async function werkzeug(argv, { nachweis, terminal = true, optionen = {} } = {}) {
  await Z.taktLeeren();
  const n = nachweis || await betreiber();
  return W.ausfuehren(argv, process.env, { eingabe: async () => ({ code: n.code, totp: n.totp }), terminal, jetzt: JETZT, ...optionen });
}
const abdruck = (r) => /--bestaetigung: ([0-9a-f]{16})/.exec(r.text)?.[1];
let az = 0;
async function reparieren(extra = [], { aktenzeichen = `AZ-PZ-${++az}`, o } = {}) {
  const b = await werkzeug(["befund", ...extra], o);
  expect(b.ok, b.text).toBe(true);
  const r = await werkzeug(["reparieren", ...extra, "--aktenzeichen", aktenzeichen, "--bestaetigung", abdruck(b)], o);
  return { b, r, aktenzeichen };
}
const isoliert = async () => { try { return (await readdir(path.join(ZUSTAND, P.ISOLIERT_VERZ))).sort(); } catch { return []; } };
const vorgang = async () => (await L.vorgangsbuchLesen()).filter((x) => String(x.schritt).startsWith("protokoll-reparatur"));

describe("Werkzeug widerrufprotokoll-reparieren", () => {
  it("Befund ändert nichts, nennt Zeile, Art, Prüfsumme und Wirkung, nie den Inhalt der Zeile", async () => {
    const abgerissen = JSON.stringify({ ...E3, aktenzeichen: "GEHEIM-AZ" }).slice(0, 80);
    const text = zeile(E1) + zeile(E2) + abgerissen;
    await protokollSetzen(text);
    const vorher = await protokollLesen();
    const isoVorher = await isoliert();
    const r = await werkzeug(["befund"]);
    expect(r.ok, r.text).toBe(true);
    expect(r.text).toMatch(/BEFUND — nichts geändert/);
    expect(r.text).toMatch(/Zeile 3: abgerissen/);
    expect(r.text).toContain(sha(abgerissen));
    expect(r.text).toMatch(/Zeilenanfang/);
    expect(r.text).toContain(ZEIT3);
    expect(r.text).toMatch(/Abdruck für --bestaetigung: [0-9a-f]{16}/);
    expect(r.text).not.toContain("GEHEIM-AZ");
    expect(r.text).not.toContain("def456");
    expect((await protokollLesen()).equals(vorher)).toBe(true);
    expect(await isoliert()).toEqual(isoVorher);
  }, LIMIT);

  it("ohne Betreibernachweis geschieht nichts: weder Befund noch Isolierung noch Vermerk", async () => {
    await protokollSetzen(zeile(E1) + JSON.stringify(E3).slice(0, 80));
    const vorher = await protokollLesen();
    const isoVorher = await isoliert();
    const falsch = await betreiber();
    for (const argv of [["befund"], ["reparieren", "--aktenzeichen", "AZ-N-1", "--bestaetigung", "0123456789abcdef"]]) {
      const r = await werkzeug(argv, { nachweis: { code: falsch.code, totp: "000000" } });
      expect(r.ok).toBe(false);
      expect(r.text).toMatch(/Betreibernachweis abgelehnt/);
    }
    const kein = await werkzeug(["befund"], { nachweis: { code: "gibt-es-nicht", totp: "" } });
    expect(kein.ok).toBe(false);
    expect((await protokollLesen()).equals(vorher)).toBe(true);
    expect(await isoliert()).toEqual(isoVorher);
  }, LIMIT);

  it("Kontokennung ohne Betreiberrolle genügt nicht", async () => {
    await protokollSetzen(zeile(E1) + JSON.stringify(E3).slice(0, 80));
    const code = `kunde-protokoll-${++nr}-1846`;
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(code), { name: "K", bestand: "t-x", rolle: "leitung", person: "p_1", betrieb: 0 });
    const r = await werkzeug(["befund"], { nachweis: { code, totp: "123456" } });
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Betreibernachweis abgelehnt/);
  }, LIMIT);

  it("Reparieren verlangt Terminal, Aktenzeichen und den Abdruck der Vorschau", async () => {
    await protokollSetzen(zeile(E1) + JSON.stringify(E3).slice(0, 80));
    const b = await werkzeug(["befund"]);
    const vorher = await protokollLesen();
    const ohneTerminal = await werkzeug(["reparieren", "--aktenzeichen", "AZ-T-9", "--bestaetigung", abdruck(b)], { terminal: false });
    expect(ohneTerminal.ok).toBe(false);
    expect(ohneTerminal.text).toMatch(/Terminal/);
    const falsch = await werkzeug(["reparieren", "--aktenzeichen", "AZ-T-9", "--bestaetigung", "0000000000000000"]);
    expect(falsch.ok).toBe(false);
    expect(falsch.text).toMatch(/Vorschau/);
    for (const argv of [["reparieren", "--bestaetigung", abdruck(b)], ["reparieren", "--aktenzeichen", "AZ T", "--bestaetigung", abdruck(b)],
      ["reparieren", "--aktenzeichen", "AZ-T-9"], ["befund", "--aktenzeichen", "AZ-T-9"], ["unbekannt"], ["befund", "--foo"]])
      expect((await werkzeug(argv)).ok, argv.join(" ")).toBe(false);
    expect((await protokollLesen()).equals(vorher)).toBe(true);
  }, LIMIT);

  it("abgerissene letzte Zeile mit lesbarem Anfang: isoliert, vermerkt, protokolliert; danach gilt ihr Zeitpunkt", async () => {
    const abgerissen = JSON.stringify(E3).slice(0, 62);
    await protokollSetzen(zeile(E1) + zeile(E2) + abgerissen);
    const roh = await protokollLesen();
    const bisherVorgang = (await vorgang()).length;
    const { r, aktenzeichen } = await reparieren();
    expect(r.ok, r.text).toBe(true);
    expect(r.text).toMatch(/REPARIERT/);
    expect(r.text).toMatch(/Server starten/);
    /* Isolierte Kopie: dieselben Bytes wie vor der Reparatur. */
    const iso = (await isoliert()).filter((n) => n.includes(sha(roh).slice(0, 16)));
    expect(iso).toHaveLength(1);
    expect((await readFile(path.join(ZUSTAND, P.ISOLIERT_VERZ, iso[0]))).equals(roh)).toBe(true);
    /* Die Datei wurde nur ergänzt. */
    const neu = await protokollLesen();
    expect(neu.subarray(0, roh.length).equals(roh)).toBe(true);
    const a = P.protokollAuswerten(neu);
    expect(a.offen).toEqual([]);
    expect(a.seit).toBe(ms(ZEIT3));
    /* Vorgangsbuch: Beginn und Ende mit Aktenzeichen, Prüfsumme der Zeile, ohne Inhalt. */
    const v = (await vorgang()).slice(bisherVorgang);
    expect(v.map((x) => x.schritt)).toEqual(["protokoll-reparatur-beginn", "protokoll-reparatur-fertig"]);
    expect(v[0]).toMatchObject({ aktenzeichen, dateiSha256: sha(roh), betreiber: expect.stringMatching(/^[0-9a-f]{8}$/),
      zeilen: [{ nr: 3, art: "abgerissen", sha256: sha(abgerissen) }] });
    expect(v[1]).toMatchObject({ aktenzeichen, neueSha256: sha(neu) });
    expect(JSON.stringify(v)).not.toContain("ghi789");
    /* Nochmal: nichts zu tun. */
    const nochmal = await werkzeug(["befund"]);
    expect(nochmal.ok).toBe(true);
    expect(nochmal.text).toMatch(/keine unlesbare Zeile offen/);
    const noch = await werkzeug(["reparieren", "--aktenzeichen", "AZ-NOCH", "--bestaetigung", "0000000000000000"]);
    expect(noch.ok).toBe(false);
    expect(noch.text).toMatch(/Nichts zu reparieren/);
  }, LIMIT);

  it("abgerissene Zeile, deren Anfang einen anderen Weg als „ohne“ nennt: keine Wirkung, die Sperre früherer Läufe bleibt", async () => {
    await protokollSetzen(zeile(E1) + zeile(E2) + JSON.stringify(E3).slice(0, 95));
    const { r } = await reparieren();
    expect(r.ok, r.text).toBe(true);
    const a = P.protokollAuswerten(await protokollLesen());
    expect(a.offen).toEqual([]);
    expect(a.seit, "der echte Lauf „ohne“ von E2 gilt weiter").toBe(ms(ZEIT2));
  }, LIMIT);

  it("nichts Lesbares am Ende, keine Kopie: die Sperre bleibt, aber die Daten sind isoliert und der Versuch ist vermerkt", async () => {
    await protokollSetzen(zeile(E1) + zeile(E2) + "{\"ze");
    const roh = await protokollLesen();
    const bisherIso = (await isoliert()).length;
    const bisherVorgang = (await vorgang()).length;
    const b = await werkzeug(["befund"]);
    expect(b.ok, b.text).toBe(true);
    expect(b.text).toMatch(/Zeile 3: abgerissen/);
    expect(b.text).toMatch(/kein Nachweis/);
    expect(b.text).toMatch(/Sperre bleibt/);
    const r = await werkzeug(["reparieren", "--aktenzeichen", "AZ-OHNE-NACHWEIS", "--bestaetigung", abdruck(b)]);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Sperre bleibt/);
    expect(r.text).toMatch(/--kopie/);
    expect((await protokollLesen()).equals(roh)).toBe(true);
    expect(P.protokollAuswerten(await protokollLesen()).seit).toBe(Infinity);
    expect((await isoliert()).length).toBe(bisherIso + 1);
    const v = (await vorgang()).slice(bisherVorgang);
    expect(v.map((x) => x.schritt)).toEqual(["protokoll-reparatur-beginn", "protokoll-reparatur-abgewiesen"]);
  }, LIMIT);

  /* Prüfauflage A3 (Review): Die Option ist gestrichen; ohne Nachweis bleibt die Sperre. */
  it("--ohne-nachweis-ab-jetzt gibt es nicht mehr: abgewiesen, nichts geändert", async () => {
    await protokollSetzen(zeile(E1) + zeile(E2) + "{\"ze");
    const vorher = await protokollLesen();
    for (const befehl of ["befund", "reparieren"]) {
      const r = await werkzeug([befehl, "--ohne-nachweis-ab-jetzt", ...(befehl === "reparieren" ? ["--aktenzeichen", "AZ-X1", "--bestaetigung", "0123456789abcdef"] : [])]);
      expect(r.ok).toBe(false);
      expect(r.text).toMatch(/Unbekanntes/);
    }
    expect((await protokollLesen()).equals(vorher)).toBe(true);
  }, LIMIT);

  it("der Abdruck hängt nicht von der Uhrzeit ab: Befund und Reparieren zu verschiedenen Zeiten passen zusammen", async () => {
    await protokollSetzen(zeile(E1) + zeile(E2) + JSON.stringify(E3).slice(0, 62));
    const b = await werkzeug(["befund"]);
    const spaeter = { optionen: { jetzt: new Date(JETZT.getTime() + 45_000) } };
    const b2 = await werkzeug(["befund"], spaeter);
    expect(abdruck(b2)).toBe(abdruck(b));
    const r = await werkzeug(["reparieren", "--aktenzeichen", "AZ-ZEIT-1", "--bestaetigung", abdruck(b)], spaeter);
    expect(r.ok, r.text).toBe(true);
  }, LIMIT);

  it("mehrere Zeilen: mitten in der Datei beschädigt (Obergrenze aus der Folgezeile) und am Ende abgerissen", async () => {
    await protokollSetzen(zeile(E1) + "\u0000\u0000\u0000garbage\n" + zeile(E3) + JSON.stringify(E4).slice(0, 70));
    const { r } = await reparieren();
    expect(r.ok, r.text).toBe(true);
    const a = P.protokollAuswerten(await protokollLesen());
    expect(a.offen).toEqual([]);
    expect(a.gebunden.map((x) => x.vermerk.grundlage)).toEqual(["folgezeile", "zeilenanfang"]);
    expect(a.seit).toBe(ms(E4.zeit));
  }, LIMIT);

  it("verklebte Zeile: der heile Teil zählt mit seinem Lauf „ohne“", async () => {
    const kopf = zeile(E3).slice(0, 55);
    await protokollSetzen(zeile(E1) + kopf + zeile(E4));
    const { b, r } = await reparieren();
    expect(b.text).toMatch(/verklebt/);
    expect(r.ok, r.text).toBe(true);
    expect(P.protokollAuswerten(await protokollLesen()).seit).toBe(ms(E4.zeit));
  }, LIMIT);

  it("mit Kopie aus der Sicherung: die verlorene Zeile wird nachgewiesen wiederhergestellt", async () => {
    const heil = zeile(E1) + zeile(E2) + zeile(E3);
    await protokollSetzen(zeile(E1) + zerstoert(E2) + "\n" + zeile(E3));
    const kopieDatei = path.join(`${ZUSTAND}-kopien`, "protokoll-aus-sicherung.jsonl");
    await mkdir(path.dirname(kopieDatei), { recursive: true });
    await writeFile(kopieDatei, heil);
    const { b, r } = await reparieren(["--kopie", kopieDatei]);
    expect(b.text).toMatch(/Kopie/);
    expect(r.ok, r.text).toBe(true);
    const a = P.protokollAuswerten(await protokollLesen());
    expect(a.offen).toEqual([]);
    expect(a.seit, "die Zeile der Kopie war ein Lauf ohne Widerrufstand, gelesen aus der Kopie").toBe(ms(ZEIT2));
    expect(a.gebunden[0].vermerk).toMatchObject({ grundlage: "kopie", ohneAm: ms(ZEIT2) });
    await rm(path.dirname(kopieDatei), { recursive: true, force: true });
  }, LIMIT);

  it("Kopie, die nicht zur Datei gehört, oder selbst beschädigt zur Zeile: abgewiesen, nichts geändert", async () => {
    await protokollSetzen(zeile(E1) + "###\n" + zeile(E3));
    const vorher = await protokollLesen();
    const k = path.join(`${ZUSTAND}-kopien`, "fremd.jsonl");
    await mkdir(path.dirname(k), { recursive: true });
    await writeFile(k, zeile({ ...E1, marke: "fremd" }) + zeile(E2) + zeile(E3));
    const r = await werkzeug(["befund", "--kopie", k]);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Kopie passt nicht/);
    const fehlt = await werkzeug(["befund", "--kopie", path.join(path.dirname(k), "gibt-es-nicht")]);
    expect(fehlt.ok).toBe(false);
    expect((await protokollLesen()).equals(vorher)).toBe(true);
    await rm(path.dirname(k), { recursive: true, force: true });
  }, LIMIT);

  it("Siegelverletzung in der Datei: keine Reparatur durch das Werkzeug; ein Hinweis auf Veränderung", async () => {
    await protokollSetzen(zeile(E1) + "###\n" + zeile(E3));
    const { r } = await reparieren();
    expect(r.ok, r.text).toBe(true);
    const roh = (await protokollLesen()).toString();
    await writeFile(DATEI(), roh.replace(/"ohneAm":"[^"]*"/, "\"ohneAm\":\"2020-01-01T00:00:00.000Z\""));
    const vorher = await protokollLesen();
    const b = await werkzeug(["befund"]);
    expect(b.ok, b.text).toBe(true);
    expect(b.text).toMatch(/Siegel/);
    expect(b.text).toMatch(/Veränderung/);
    const rep = await werkzeug(["reparieren", "--aktenzeichen", "AZ-SIEGEL", "--bestaetigung", abdruck(b) || "0000000000000000"]);
    expect(rep.ok).toBe(false);
    expect(rep.text).toMatch(/Veränderung/);
    expect((await protokollLesen()).equals(vorher)).toBe(true);
  }, LIMIT);

  it("zu viele beschädigte Zeilen ohne Kopie: kein selbsttätiger Weg", async () => {
    let text = zeile(E1);
    for (let i = 0; i < 11; i++) text += "###\n" + zeile({ ...E3, zeit: `2026-12-09T09:00:0${i % 10}.000Z` });
    await protokollSetzen(text);
    const vorher = await protokollLesen();
    const b = await werkzeug(["befund"]);
    expect(b.ok, b.text).toBe(true);
    expect(b.text).toMatch(/Datenträger/);
    const r = await werkzeug(["reparieren", "--aktenzeichen", "AZ-VIELE", "--bestaetigung", abdruck(b) || "0000000000000000"]);
    expect(r.ok).toBe(false);
    expect((await protokollLesen()).equals(vorher)).toBe(true);
  }, LIMIT);

  it("sind die Widerrufbücher nicht prüfbar, gibt es keinen gemeinsamen Vertrauenszustand: nichts wird vermerkt", async () => {
    await protokollSetzen(zeile(E1) + JSON.stringify(E3).slice(0, 62));
    const vorher = await protokollLesen();
    const b = await werkzeug(["befund"]);
    const r = await werkzeug(["reparieren", "--aktenzeichen", "AZ-BUCH", "--bestaetigung", abdruck(b)],
      { optionen: { buecherPruefen: async () => { throw new Error("Siegel falsch"); } } });
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Widerrufbücher/);
    expect((await protokollLesen()).equals(vorher)).toBe(true);
  }, LIMIT);

  it("verändertes Vorgangsbuch: nichts wird vermerkt", async () => {
    await protokollSetzen(zeile(E1) + JSON.stringify(E3).slice(0, 62));
    const buchDatei = path.join(ZUSTAND, L.VORGANGSBUCH);
    const roh = await readFile(buchDatei, "utf8").catch(() => "");
    expect(roh).toContain("\"schritt\":\"protokoll-reparatur-beginn\"");
    const b = await werkzeug(["befund"]);
    const vorher = await protokollLesen();
    await writeFile(buchDatei, roh.replace("\"schritt\":\"protokoll-reparatur-beginn\"", "\"schritt\":\"protokoll-reparatur-xxxxxx\""));
    try {
      const r = await werkzeug(["reparieren", "--aktenzeichen", "AZ-VBUCH", "--bestaetigung", abdruck(b)]);
      expect(r.ok).toBe(false);
      expect(r.text).toMatch(/Vorgangsbuch/);
      expect((await protokollLesen()).equals(vorher)).toBe(true);
    } finally { await writeFile(buchDatei, roh); }
  }, LIMIT);

  it("ein Aktenzeichen gilt nur einmal", async () => {
    await protokollSetzen(zeile(E1) + JSON.stringify(E3).slice(0, 62));
    const { r, aktenzeichen } = await reparieren();
    expect(r.ok, r.text).toBe(true);
    await protokollSetzen(zeile(E1) + JSON.stringify(E4).slice(0, 62));
    const b = await werkzeug(["befund"]);
    const doppelt = await werkzeug(["reparieren", "--aktenzeichen", aktenzeichen, "--bestaetigung", abdruck(b)]);
    expect(doppelt.ok).toBe(false);
    expect(doppelt.text).toMatch(/schon verwendet/);
  }, LIMIT);

  /* C4 (Gegenreview 2): Zeit in der Zukunft (etwa gekippte Jahreszahl) sperrt lange; der Befund meldet sie, ohne etwas zu ändern. */
  it("Befund meldet eine Zeit in der Zukunft ausdrücklich", async () => {
    const zukunft = JSON.stringify({ ...E3, zeit: "2826-12-09T09:00:00.000Z" }).slice(0, 62);
    await protokollSetzen(zeile(E1) + zukunft);
    const vorher = await protokollLesen();
    const b = await werkzeug(["befund"]);
    expect(b.ok, b.text).toBe(true);
    expect(b.text).toMatch(/Zeit in der Zukunft/);
    expect(b.text).toContain("2826-12-09T09:00:00.000Z");
    expect((await protokollLesen()).equals(vorher)).toBe(true);
    await protokollSetzen(zeile(E1) + zeile(E2));
    expect((await werkzeug(["befund"])).text).not.toMatch(/Zukunft/);
  }, LIMIT);

  it("Gegenprobe im Befund: Kennzeichen „ohne Widerrufstand“ an Zugängen ohne Protokollzeile werden genannt", async () => {
    await protokollSetzen(zeile(E1) + JSON.stringify(E3).slice(0, 62));
    const code = `alt-kennzeichen-${++nr}-1846`;
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(code), { name: "p", bestand: "t-kennzeichen", rolle: "leitung", person: "p_9",
      betrieb: 0, mandantId: "m1", angelegt: "2026-11-01T00:00:00.000Z", ohneWiderrufstand: "2026-12-07T07:07:07.000Z" });
    const b = await werkzeug(["befund"]);
    expect(b.ok, b.text).toBe(true);
    expect(b.text).toMatch(/Kennzeichen/);
    expect(b.text).toContain("2026-12-07T07:07:07.000Z");
    expect(b.text).toMatch(/ohne Protokollzeile/);
    await KO.kontoSchreiben(Z.laden(), SCH.ablageSchluessel(code), { name: "p", bestand: "t-kennzeichen", rolle: "leitung", person: "p_9",
      betrieb: 0, mandantId: "m1", angelegt: "2026-11-01T00:00:00.000Z", gesperrt: true });
  }, LIMIT);

  it("im Produktionsbild lauffähig: alle Einbindungen liegen unter server/", async () => {
    const wurzel = path.resolve(".");
    const offen = [path.join(wurzel, "server/werkzeug/widerrufprotokoll-reparieren.mjs")], gesehen = new Set();
    while (offen.length) {
      const d = offen.pop();
      if (gesehen.has(d)) continue;
      gesehen.add(d);
      expect(path.relative(wurzel, d).startsWith(`server${path.sep}`), d).toBe(true);
      const text = await readFile(d, "utf8");
      for (const m of text.matchAll(/(?:from\s+|import\(\s*)"(\.[^"]+)"/g)) offen.push(path.resolve(path.dirname(d), m[1]));
    }
    const bild = await mkdtemp(path.join(tmpdir(), "centric-bild-pz-"));
    try {
      await cp("server", path.join(bild, "server"), { recursive: true });
      await cp("package.json", path.join(bild, "package.json"));
      await cp("node_modules", path.join(bild, "node_modules"), { recursive: true, verbatimSymlinks: true, filter: (s) => !/node_modules\/(\.|typescript|vite|vitest|eslint|@types|playwright|@playwright)/.test(s) });
      const p = spawnSync(process.execPath, ["server/werkzeug/widerrufprotokoll-reparieren.mjs", "befund"], { cwd: bild, encoding: "utf8", env: { PATH: process.env.PATH } });
      expect(p.stderr).toMatch(/FEHLER: CENTRIC_DATEN/);
      expect(p.status).toBe(1);
      expect((await readdir(bild)).sort()).toEqual(["node_modules", "package.json", "server"]);
    } finally { await rm(bild, { recursive: true, force: true }); }
  }, LIMIT);
});

/* ------------------------------------------------------------------ Wirkung auf „entsperren“ ---------------------- */
describe("Wirkung auf entsperren: gesperrt bis zum Nachweis, danach genau so weit wie ein heiler Lauf", () => {
  const raumStand = (raum) => Z.B.bestandLesenStreng(Z.laden(), raum);
  async function personAendern(raum, id, aendern) {
    const g = await raumStand(raum);
    const b = kopie(g.bestand);
    aendern(b.mandanten[0].personen.find((p) => p.id === id));
    const e = await Z.B.bestandSchreiben(Z.laden(), raum, b, { erwarteterStand: g.stand, durch: "Pruefung" });
    expect(e.ok, JSON.stringify(e)).toBe(true);
  }
  const angaben = (raum) => ["--raum", raum, "--betrieb", "m1", "--person", "p_2", "--anfrage-am", HEUTE];
  const Z2 = () => import("../server/werkzeug/zugang-neu-erteilen.mjs");
  async function entsperrVorschau(raum) {
    await Z.taktLeeren();
    const n = await betreiber();
    return (await Z2()).ausfuehren(["entsperren-vorschau", ...angaben(raum)], process.env, { eingabe: async () => ({ code: n.code, totp: n.totp }), terminal: true });
  }

  it("beschädigte Zeile: Hinweis auf sie statt falscher Auskunft; nach der Reparatur zählt der Zugangszeitpunkt", async () => {
    const raum = Z.raum("protokoll-entsperren");
    await Z.betriebAnlegen(raum, { rolle: "leitung" });
    await personAendern(raum, "p_2", (p) => { p.rolle = "leitung"; });
    const code = "alt-protokoll-entsperren-zugang-1846";
    const s = SCH.ablageSchluessel(code);
    const konto = { name: "p_2", bestand: raum, rolle: "leitung", person: "p_2", betrieb: 0, mandantId: "m1" };
    await KO.kontoSchreiben(Z.laden(), s, { ...konto, angelegt: new Date().toISOString() });
    await protokollSetzen(zeile(E1) + zeile(E2) + JSON.stringify(E3).slice(0, 62));
    await personAendern(raum, "p_2", (p) => { p.status = "gesperrt"; });
    await personAendern(raum, "p_2", (p) => { p.status = "aktiv"; });

    const vor = await entsperrVorschau(raum);
    expect(vor.ok, vor.text).toBe(false);
    expect(vor.text).toMatch(/ohne verlässlichen Widerrufstand/);
    expect(vor.text).toMatch(/unlesbare Zeile/);
    expect(vor.text).toMatch(/widerrufprotokoll-reparieren/);

    const { r } = await reparieren();
    expect(r.ok, r.text).toBe(true);
    const nach = await entsperrVorschau(raum);
    expect(nach.ok, nach.text).toBe(true);

    /* Ein Zugang aus der Zeit vor dem rekonstruierten Lauf bleibt gesperrt, wie bei einem heilen Lauf. */
    await KO.kontoSchreiben(Z.laden(), s, { ...konto, angelegt: "2026-12-02T00:00:00.000Z" });
    const alt = await entsperrVorschau(raum);
    expect(alt.ok, alt.text).toBe(false);
    expect(alt.text).toMatch(/Zeit vor einem Lauf ohne verlässlichen Widerrufstand/);
    expect(alt.text).not.toMatch(/unlesbare Zeile/);
  }, LIMIT);
});
