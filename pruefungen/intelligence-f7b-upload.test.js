/* ==========================================================================
   INTELLIGENCE F7B — UPLOAD, QUARANTÄNE, SCAN-SCHNITTSTELLE (WP-I27, dunkel), gegen Attrappen
   Synthetische Daten; kein Dateisystem, kein Netz, kein Anbieter. Der Dienst ist nirgends verdrahtet.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { erzeugeUploadDienst, UPLOAD_ROLLEN } from "../server/lib/intelligence/upload/dienst.mjs";
import { dateiPruefen, UPLOAD_GRENZEN } from "../server/lib/intelligence/upload/grenzen.mjs";
import { scanAusfuehren, scanAusfuehrenMitBefund, scannerKonfiguriert, SCAN_CODES, sha256 } from "../server/lib/intelligence/upload/scan.mjs";
import { erzeugeScanAttrappe, TESTBEFALL_KENNUNG } from "../server/lib/intelligence/upload/scan-attrappe.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { uebergangErlaubt, ZUSTAENDE, ANLAESSE } from "../server/lib/intelligence/quarantaene/zustand.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AN = () => true;
const pdf = (extra = "") => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${extra}\n%%EOF`, "latin1");
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("synthetisch")]);
const jpg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("synthetisch")]);
const PDF = (extra) => ({ mime: "application/pdf", bytes: pdf(extra) });
const sitz = (rolle, person = "p1", extra = {}) => ({ rolle, person, bestand: "raum-a", betrieb: 0, ...extra });
const LT = sitz("leitung", "l1");
const PL = sitz("planer", "pl1");
let n = 0;

function bauen(o = {}) {
  const uhr = { t: Date.UTC(2026, 11, 16, 8, 0, 0) };
  const speicher = o.speicher || erzeugeSpeicherAttrappe();
  const scanner = "scanner" in o ? o.scanner : erzeugeScanAttrappe(o.modus || "erkennt");
  const ereignisse = [];
  const dienst = erzeugeUploadDienst({ schalter: "schalter" in o ? o.schalter : AN, speicher, scanner, schwaerzer: o.schwaerzer, jetzt: () => uhr.t,
    zufallId: () => `Objekt${String(++n).padStart(12, "0")}`, audit: o.audit || ((e) => { ereignisse.push(e); }),
    fristen: o.fristen, grenzen: o.grenzen });
  return { dienst, speicher, scanner, uhr, ereignisse };
}
const code = async (p) => { try { await p; return "ok"; } catch (e) { return e.code || String(e); } };

describe("Schalter AUS (U1): Vorgabe zu, nur genau true öffnet", () => {
  it("ohne Schalter, mit false/1/'true'/Wurf: UPLOAD_AUS, kein Zugriff auf Speicher oder Scanner", async () => {
    for (const s of [undefined, () => false, () => 1, () => "true", () => "an", () => null, () => { throw new Error("x"); }]) {
      const t = bauen({ schalter: s });
      expect(await code(t.dienst.hochladen(LT, PDF())), String(s)).toBe("UPLOAD_AUS");
      expect(await code(t.dienst.pruefen(LT, "Objekt000000000001")), String(s)).toBe("UPLOAD_AUS");
      expect(t.speicher.groesse).toBe(0);
      expect(t.scanner.aufrufe).toHaveLength(0);
      expect(t.ereignisse).toHaveLength(0);
    }
  });
});

describe("Rollen und Sitzung (U2), serverseitig", () => {
  it("nur Leitung und Planung; alle anderen Rollen und Sondersitzungen werden abgewiesen, ohne Speicherzugriff", async () => {
    expect(UPLOAD_ROLLEN).toEqual(["leitung", "planer"]);
    for (const s of [sitz("mitarbeiter"), sitz("betriebsrat"), sitz("betreiber"), sitz("subplaner"), sitz("kunde"), sitz("admin"), sitz("__proto__"), sitz("toString"),
      sitz(""), sitz("leitung", "l1", { demo: true }), sitz("leitung", "l1", { nurSicherung: true }), sitz("planer", "p", { platzhalter: true }),
      sitz("leitung", "l1", { intelligence: true }), { ...LT, bestand: "" }, { ...LT, person: "" }, { rolle: "leitung" }, null, undefined, "leitung", 5]) {
      const t = bauen();
      expect(await code(t.dienst.hochladen(s, PDF())), JSON.stringify(s)).toBe("UPLOAD_ROLLE");
      expect(await code(t.dienst.lesen(s, "Objekt000000000001"))).toBe("UPLOAD_ROLLE");
      expect(t.speicher.groesse).toBe(0);
    }
  });
  it("Leitung und Planung dürfen den ganzen Weg gehen", async () => {
    for (const s of [LT, PL]) {
      const t = bauen();
      const a = await t.dienst.hochladen(s, PDF());
      expect((await t.dienst.pruefen(s, a.id)).zustand).toBe("geprueft");
      expect((await t.dienst.freigeben(s, a.id)).zustand).toBe("freigegeben");
    }
  });
  it("jede Methode prüft Rolle und Schalter (nicht nur hochladen)", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF());
    for (const m of ["pruefen", "freigeben", "verwerfen", "uebernommen", "lesen", "freigegebenenInhalt"])
      expect(await code(t.dienst[m](sitz("mitarbeiter"), a.id)), m).toBe("UPLOAD_ROLLE");
    expect(await code(t.dienst.aufraeumen(sitz("betriebsrat")))).toBe("UPLOAD_ROLLE");
    expect((await t.dienst.lesen(LT, a.id)).zustand).toBe("neu");
  });
});

describe("Dateiprüfung (U4): Typ, Größe, aktiver Inhalt, kein Dateiname", () => {
  it("PDF, PNG und JPEG mit passendem Medientyp sind zulässig", () => {
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf() })).toMatchObject({ ok: true, kurz: "pdf" });
    expect(dateiPruefen({ mime: "image/png", bytes: png() })).toMatchObject({ ok: true, kurz: "png" });
    expect(dateiPruefen({ mime: "image/jpeg", bytes: jpg() })).toMatchObject({ ok: true, kurz: "jpeg" });
  });
  it("falscher oder unbekannter Medientyp, Dateianfang passt nicht, Endung zählt nicht", () => {
    expect(dateiPruefen({ mime: "image/png", bytes: pdf() }).code).toBe("UPLOAD_TYP");
    expect(dateiPruefen({ mime: "application/pdf", bytes: png() }).code).toBe("UPLOAD_TYP");
    expect(dateiPruefen({ mime: "text/html", bytes: Buffer.from("<html>") }).code).toBe("UPLOAD_TYP");
    expect(dateiPruefen({ mime: "application/x-msdownload", bytes: Buffer.from("MZ...") }).code).toBe("UPLOAD_TYP");
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.concat([Buffer.from("\n\n"), pdf()]) }).code).toBe("UPLOAD_TYP");   // Anfang muss stimmen (Polyglot)
    for (const m of ["__proto__", "constructor", "toString", "APPLICATION/PDF", "application/pdf ", ""]) expect(dateiPruefen({ mime: m, bytes: pdf() }).code, m).toBe("UPLOAD_TYP");
  });
  it("Größe: leer und über der Grenze werden abgewiesen, genau die Grenze nicht", () => {
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.alloc(0) }).code).toBe("UPLOAD_GROESSE");
    const rand = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(UPLOAD_GRENZEN.bytesMax - 5, 0x20)]);
    expect(rand.length).toBe(UPLOAD_GRENZEN.bytesMax);
    expect(dateiPruefen({ mime: "application/pdf", bytes: rand }).ok).toBe(true);
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.concat([rand, Buffer.from(" ")]) }).code).toBe("UPLOAD_GROESSE");
  });
  it("PDF mit aktivem Inhalt wird abgewiesen, auch verschleiert mit #-Namen", () => {
    for (const aktiv of ["/JavaScript (app.alert(1))", "/JS (x)", "/Launch /Win", "/EmbeddedFile", "/OpenAction 3 0 R", "/AA <<>>", "/SubmitForm", "/RichMedia", "/J#61vaScript (x)", "/#4AS (x)", "/Open#41ction"])
      expect(dateiPruefen({ mime: "application/pdf", bytes: pdf(aktiv) }).code, aktiv).toBe("UPLOAD_AKTIV");
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("/Type /Page /JSON-harmlos") }).ok).toBe(true);   // nur ganze Namen
  });
  it("Form: Dateiname, Zusatzfelder, kein Buffer, Nicht-Objekte werden abgewiesen", () => {
    for (const d of [null, undefined, "x", 5, [], { mime: "application/pdf" }, { bytes: pdf() }, { mime: 5, bytes: pdf() }, { mime: "application/pdf", bytes: "%PDF-" },
      { mime: "application/pdf", bytes: pdf(), name: "Krankmeldung_Weber.pdf" }, { mime: "application/pdf", bytes: pdf(), extra: 1 }])
      expect(dateiPruefen(d).code, JSON.stringify(d)).toBe("UPLOAD_EINGABE");
  });
  it("der Dienst speichert und protokolliert nie einen Dateinamen und lehnt ihn ab", async () => {
    const t = bauen();
    expect(await code(t.dienst.hochladen(LT, { ...PDF(), name: "Weberknecht_Attest.pdf" }))).toBe("UPLOAD_EINGABE");
    expect(t.speicher.groesse).toBe(0);
    expect(JSON.stringify(t.ereignisse)).not.toMatch(/Weberknecht/);
  });
});

describe("Anzahl- und Mengengrenzen (U4)", () => {
  it("je Person höchstens offenJePerson offene Dateien; eine andere Person im selben Betrieb ist nicht betroffen", async () => {
    const t = bauen();
    for (let i = 0; i < UPLOAD_GRENZEN.offenJePerson; i++) await t.dienst.hochladen(LT, PDF(String(i)));
    expect(await code(t.dienst.hochladen(LT, PDF("x")))).toBe("UPLOAD_LIMIT");
    expect((await t.dienst.hochladen(PL, PDF("y"))).zustand).toBe("neu");
  });
  it("verworfene Dateien zählen nicht mehr mit", async () => {
    const t = bauen();
    const ids = [];
    for (let i = 0; i < UPLOAD_GRENZEN.offenJePerson; i++) ids.push((await t.dienst.hochladen(LT, PDF(String(i)))).id);
    await t.dienst.verwerfen(LT, ids[0]);
    expect((await t.dienst.hochladen(LT, PDF("neu"))).zustand).toBe("neu");
  });
  it("je Betrieb höchstens dateienJeBetrieb Dateien und bytesJeBetrieb Bytes", async () => {
    const t = bauen({ grenzen: { offenJePerson: 100, dateienJeBetrieb: 3 } });
    for (let i = 0; i < 3; i++) await t.dienst.hochladen(i % 2 ? PL : LT, PDF(String(i)));
    expect(await code(t.dienst.hochladen(PL, PDF("4")))).toBe("UPLOAD_LIMIT");
    const t2 = bauen({ grenzen: { offenJePerson: 100, bytesJeBetrieb: pdf("a").length * 2 } });
    await t2.dienst.hochladen(LT, PDF("a")); await t2.dienst.hochladen(LT, PDF("b"));
    expect(await code(t2.dienst.hochladen(LT, PDF("c")))).toBe("UPLOAD_LIMIT");
  });
  it("ein anderer Betrieb hat eigene Grenzen", async () => {
    const t = bauen({ grenzen: { offenJePerson: 1 } });
    await t.dienst.hochladen(LT, PDF("a"));
    expect(await code(t.dienst.hochladen(LT, PDF("b")))).toBe("UPLOAD_LIMIT");
    expect((await t.dienst.hochladen({ ...LT, betrieb: 1 }, PDF("c"))).zustand).toBe("neu");
  });
});

describe("Zustandsautomat (U5)", () => {
  it("nur die vorgesehenen Übergänge sind erlaubt", () => {
    const erlaubt = [["neu", "geprueft", "scan_sauber"], ["neu", "verworfen", "scan_befall"], ["neu", "verworfen", "abbruch"], ["geprueft", "freigegeben", "freigabe"],
      ["geprueft", "verworfen", "abbruch"], ["freigegeben", "verworfen", "uebernommen"], ["freigegeben", "verworfen", "frist"]];
    for (const [v, z, a] of erlaubt) expect(uebergangErlaubt(v, z, a), `${v}>${z}:${a}`).toBe(true);
    let erlaubtAnzahl = 0;
    for (const v of [...ZUSTAENDE, "x", "__proto__"]) for (const z of [...ZUSTAENDE, "x", "__proto__"]) for (const a of [...ANLAESSE, "x", "", null]) if (uebergangErlaubt(v, z, a)) erlaubtAnzahl++;
    expect(erlaubtAnzahl).toBe(1 + 5 + 1 + 3 + 4);   // neu→geprueft, neu→verworfen, geprueft→freigegeben, geprueft→verworfen, freigegeben→verworfen: sonst nichts
  });
  it("neu → freigegeben ohne Scan, geprueft → neu, aus verworfen heraus: verboten", () => {
    for (const a of ANLAESSE) {
      expect(uebergangErlaubt("neu", "freigegeben", a), a).toBe(false);
      expect(uebergangErlaubt("geprueft", "neu", a), a).toBe(false);
      expect(uebergangErlaubt("freigegeben", "geprueft", a), a).toBe(false);
      for (const z of ZUSTAENDE) expect(uebergangErlaubt("verworfen", z, a), `verworfen>${z}:${a}`).toBe(false);
    }
    expect(uebergangErlaubt("neu", "geprueft", "freigabe")).toBe(false);    // Anlass muss zum Übergang passen
    expect(uebergangErlaubt("geprueft", "freigegeben", "scan_sauber")).toBe(false);
  });
  it("freigeben ohne Prüfung: UPLOAD_ZUSTAND; zweimal freigeben, prüfen nach Prüfung: UPLOAD_ZUSTAND", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF());
    expect(await code(t.dienst.freigeben(LT, a.id))).toBe("UPLOAD_ZUSTAND");
    expect(await code(t.dienst.freigegebenenInhalt(LT, a.id))).toBe("UPLOAD_ZUSTAND");
    await t.dienst.pruefen(LT, a.id);
    expect(await code(t.dienst.pruefen(LT, a.id))).toBe("UPLOAD_ZUSTAND");
    expect(await code(t.dienst.freigegebenenInhalt(LT, a.id))).toBe("UPLOAD_ZUSTAND");
    await t.dienst.freigeben(LT, a.id);
    expect(await code(t.dienst.freigeben(LT, a.id))).toBe("UPLOAD_ZUSTAND");
    expect((await t.dienst.freigegebenenInhalt(LT, a.id)).bytes.equals(pdf())).toBe(true);
  });
  it("nach verwerfen geht nichts mehr, auch kein erneutes Freigeben", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF());
    await t.dienst.pruefen(LT, a.id);
    await t.dienst.verwerfen(LT, a.id);
    for (const m of ["pruefen", "freigeben", "uebernommen", "freigegebenenInhalt"]) expect(await code(t.dienst[m](LT, a.id)), m).toBe("UPLOAD_ZUSTAND");
    expect((await t.dienst.lesen(LT, a.id)).zustand).toBe("verworfen");
  });
});

describe("Scan-Schnittstelle gegen die Attrappe, fail-closed (U5, U7)", () => {
  it("sauber → geprueft; synthetischer Testbefall → verworfen und Bytes sofort gelöscht", async () => {
    const t = bauen();
    const gut = await t.dienst.hochladen(LT, PDF());
    expect((await t.dienst.pruefen(LT, gut.id)).zustand).toBe("geprueft");
    const schlecht = await t.dienst.hochladen(LT, PDF(TESTBEFALL_KENNUNG));
    const r = await t.dienst.pruefen(LT, schlecht.id);
    expect(r).toMatchObject({ zustand: "verworfen", grund: "scan_befall" });
    expect(t.speicher.roh(`f7b:${t.speicher.schluessel("f7b:").map((k) => k.split(":")[1])[0]}:${schlecht.id}`).bytes).toBeNull();
  });
  it("kein Scanner, Ausfall, Hänger, Unsinn, unbekanntes Urteil, fremdes Objekt, leeres Ergebnis: nie geprueft", async () => {
    for (const modus of ["fehler", "haengt", "kaputt", "unbekanntes_urteil", "fremder_hash", "leer"]) {
      const t = bauen({ modus, grenzen: { scanFristMs: 20 } });
      const a = await t.dienst.hochladen(LT, PDF());
      const r = await t.dienst.pruefen(LT, a.id);
      expect(r.zustand, modus).toBe("neu");
      expect(await code(t.dienst.freigeben(LT, a.id)), modus).toBe("UPLOAD_ZUSTAND");
    }
    const t = bauen({ scanner: null });
    const a = await t.dienst.hochladen(LT, PDF());
    expect((await t.dienst.pruefen(LT, a.id)).zustand).toBe("neu");
    expect(await code(t.dienst.freigeben(LT, a.id))).toBe("UPLOAD_ZUSTAND");
  });
  it("nach scanVersucheMax erfolglosen Prüfungen wird verworfen und gelöscht", async () => {
    const t = bauen({ modus: "fehler" });
    const a = await t.dienst.hochladen(LT, PDF());
    for (let i = 0; i < UPLOAD_GRENZEN.scanVersucheMax - 1; i++) expect((await t.dienst.pruefen(LT, a.id)).zustand).toBe("neu");
    expect(await t.dienst.pruefen(LT, a.id)).toMatchObject({ zustand: "verworfen", grund: "scan_unmoeglich" });
  });
  it("scanAusfuehren: nur exakt sauber mit passendem Hash zählt; Zeitüberschreitung bricht ab", async () => {
    const b = pdf();
    expect(await scanAusfuehren(erzeugeScanAttrappe("sauber"), b)).toBe("sauber");
    expect(await scanAusfuehren(erzeugeScanAttrappe("befall"), b)).toBe("befall");
    for (const m of ["fehler", "kaputt", "unbekanntes_urteil", "fremder_hash", "leer"]) expect(await scanAusfuehren(erzeugeScanAttrappe(m), b), m).toBe("fehler");
    expect(await scanAusfuehren(erzeugeScanAttrappe("haengt"), b, { fristMs: 10 })).toBe("fehler");
    for (const s of [null, undefined, {}, { pruefe: 5 }, "x"]) expect(await scanAusfuehren(s, b)).toBe("fehler");
    expect(await scanAusfuehren(erzeugeScanAttrappe("sauber"), b, { fristMs: 0 })).toBe("fehler");
    expect(await scanAusfuehren({ pruefe: async () => ({ urteil: "sauber", sha256: sha256(b).toUpperCase() }) }, b)).toBe("fehler");
  });
  it("der Scanner bekommt eine Kopie der Bytes: er kann den gespeicherten Inhalt nicht ändern", async () => {
    const scanner = { pruefe: async (bytes) => { const h = sha256(bytes); bytes.fill(0); return { urteil: "sauber", sha256: h }; } };
    const t = bauen({ scanner });
    const a = await t.dienst.hochladen(LT, PDF());
    await t.dienst.pruefen(LT, a.id);
    await t.dienst.freigeben(LT, a.id);
    expect((await t.dienst.freigegebenenInhalt(LT, a.id)).bytes.equals(pdf())).toBe(true);
  });
  it("kein Text des Scanners (er könnte Inhalt tragen) gelangt in Fehler oder Protokoll", async () => {
    const t = bauen({ modus: "fehler" });
    const a = await t.dienst.hochladen(LT, PDF());
    await t.dienst.pruefen(LT, a.id);
    expect(JSON.stringify(t.ereignisse)).not.toMatch(/Weberknecht|nicht erreichbar/);
  });
});

describe("Bindung an den Inhalt (U6)", () => {
  it("wird der Inhalt nach dem Scan im Speicher verändert, wird bei Freigabe verworfen", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF());
    await t.dienst.pruefen(LT, a.id);
    const k = t.speicher.schluessel("f7b:")[0];
    t.speicher.roh(k).bytes = pdf("manipuliert");
    expect(await code(t.dienst.freigeben(LT, a.id))).toBe("UPLOAD_ZUSTAND");
    expect(await t.dienst.lesen(LT, a.id)).toMatchObject({ zustand: "verworfen", grund: "inhalt_veraendert" });
    expect(t.speicher.roh(k).bytes).toBeNull();
  });
  it("auch nach der Freigabe prüft die Herausgabe den Inhalt", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF());
    await t.dienst.pruefen(LT, a.id); await t.dienst.freigeben(LT, a.id);
    t.speicher.roh(t.speicher.schluessel("f7b:")[0]).bytes = pdf("manipuliert");
    expect(await code(t.dienst.freigegebenenInhalt(LT, a.id))).toBe("UPLOAD_ZUSTAND");
    expect((await t.dienst.lesen(LT, a.id)).zustand).toBe("verworfen");
  });
});

describe("Mandantentrennung (U3)", () => {
  const FREMDE = [["anderer Betrieb", { ...LT, betrieb: 1 }], ["anderer Bestand", { ...LT, bestand: "raum-b" }], ["anderer Bestand und Betrieb", { ...PL, bestand: "raum-b", betrieb: 3 }]];
  it("ein fremdes Objekt ist von einem unbekannten nicht zu unterscheiden, bei jeder Methode, und bleibt unverändert", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF());
    for (const [name, fremd] of FREMDE) {
      for (const m of ["pruefen", "freigeben", "verwerfen", "uebernommen", "lesen", "freigegebenenInhalt"]) {
        expect(await code(t.dienst[m](fremd, a.id)), `${name}: ${m}`).toBe("UPLOAD_NICHT_GEFUNDEN");
        expect(await code(t.dienst[m](fremd, "UnbekanntesObjekt0001")), `${name}: ${m} unbekannt`).toBe("UPLOAD_NICHT_GEFUNDEN");
      }
    }
    expect((await t.dienst.lesen(LT, a.id)).zustand).toBe("neu");
    expect(t.scanner.aufrufe).toHaveLength(0);
  });
  it("eine Hülle, die unter dem Schlüssel des Betriebs liegt, aber einem anderen Mandanten gehört, wird nicht herausgegeben", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF());
    const k = t.speicher.schluessel("f7b:")[0];
    t.speicher.roh(k).mandant = "f".repeat(24);
    for (const m of ["lesen", "pruefen", "freigeben", "verwerfen", "freigegebenenInhalt"]) expect(await code(t.dienst[m](LT, a.id)), m).toBe("UPLOAD_NICHT_GEFUNDEN");
    expect(t.scanner.aufrufe).toHaveLength(0);
  });
  it("Objektkennungen mit Trennzeichen, Pfaden oder Prototyp-Namen finden nichts", async () => {
    const t = bauen();
    await t.dienst.hochladen(LT, PDF());
    for (const id of ["../x", "a:b", "__proto__", "", "x", null, undefined, 5, {}, "A".repeat(65), "a b a b a b a b a b"]) expect(await code(t.dienst.lesen(LT, id)), String(id)).toBe("UPLOAD_NICHT_GEFUNDEN");
  });
  it("Aufräumen und Zählen berühren nur den eigenen Betrieb", async () => {
    const t = bauen({ fristen: { offenMs: 1000 } });
    const a = await t.dienst.hochladen(LT, PDF("a"));
    const b = await t.dienst.hochladen({ ...LT, betrieb: 1 }, PDF("b"));
    t.uhr.t += 2000;
    expect(await t.dienst.aufraeumen(LT)).toBe(1);
    expect(await code(t.dienst.lesen(LT, a.id))).toBe("ok");   // verworfen, aber vorhanden
    const kb = t.speicher.schluessel("f7b:").find((k) => k.endsWith(`:${b.id}`));
    expect(t.speicher.roh(kb).bytes).not.toBeNull();   // der andere Betrieb wurde von diesem Lauf nicht angefasst
  });
});

describe("Löschen technisch erzwungen (U7)", () => {
  const bytesWeg = (t) => t.speicher.schluessel("f7b:").every((k) => t.speicher.roh(k).bytes === null);
  it("Abbruch löscht sofort", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF());
    await t.dienst.verwerfen(LT, a.id);
    expect(bytesWeg(t)).toBe(true);
  });
  it("Übernahme löscht das Original sofort, nur nach Freigabe", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF());
    expect(await code(t.dienst.uebernommen(LT, a.id))).toBe("UPLOAD_ZUSTAND");
    await t.dienst.pruefen(LT, a.id);
    expect(await code(t.dienst.uebernommen(LT, a.id))).toBe("UPLOAD_ZUSTAND");
    await t.dienst.freigeben(LT, a.id);
    expect((await t.dienst.uebernommen(LT, a.id)).zustand).toBe("verworfen");
    expect(bytesWeg(t)).toBe(true);
  });
  it("nach Fristablauf liefert kein Weg den Inhalt, auch ohne Aufräumlauf; die Bytes sind danach gelöscht", async () => {
    const t = bauen({ fristen: { offenMs: 60_000, freigegebenMs: 30_000 } });
    const a = await t.dienst.hochladen(LT, PDF());
    await t.dienst.pruefen(LT, a.id); await t.dienst.freigeben(LT, a.id);
    t.uhr.t += 30_001;     // Frist nach Freigabe verkürzt
    expect(await code(t.dienst.freigegebenenInhalt(LT, a.id))).toBe("UPLOAD_NICHT_GEFUNDEN");
    expect(bytesWeg(t)).toBe(true);
    const b = await t.dienst.hochladen(LT, PDF("b"));
    t.uhr.t += 60_001;
    expect(await code(t.dienst.pruefen(LT, b.id))).toBe("UPLOAD_NICHT_GEFUNDEN");
    expect(await code(t.dienst.freigeben(LT, b.id))).toBe("UPLOAD_ZUSTAND");     // inzwischen verworfen, nichts mehr freizugeben
    expect(bytesWeg(t)).toBe(true);
  });
  it("die Frist nach Freigabe verlängert die Aufbewahrung nie über die ursprüngliche Frist hinaus", async () => {
    const t = bauen({ fristen: { offenMs: 10_000, freigegebenMs: 3_600_000 } });
    const a = await t.dienst.hochladen(LT, PDF());
    await t.dienst.pruefen(LT, a.id);
    t.uhr.t += 9_000;
    const f = await t.dienst.freigeben(LT, a.id);
    expect(f.ablauf).toBe(Date.UTC(2026, 11, 16, 8, 0, 10));
  });
  it("Fristen über 24 Stunden (originalFristMaxMs), 0, negativ oder keine ganze Zahl lassen den Dienst nicht entstehen", () => {
    const std24 = UPLOAD_GRENZEN.originalFristMaxMs;
    for (const v of [std24 + 1, 0, -1, 1.5, NaN, Infinity, "5"]) {
      expect(() => bauen({ fristen: { offenMs: v } }), String(v)).toThrow();
      expect(() => bauen({ fristen: { freigegebenMs: v } }), String(v)).toThrow();
    }
    expect(() => bauen({ fristen: { offenMs: std24, freigegebenMs: std24 } })).not.toThrow();
  });
  it("der Aufräumlauf löscht abgelaufene Bytes und entfernt alte verworfene Einträge nach 7 Tagen (nachweisFristMaxMs) ganz", async () => {
    const t = bauen({ fristen: { offenMs: 1000 } });
    await t.dienst.hochladen(LT, PDF("a"));
    t.uhr.t += 1001;
    expect(await t.dienst.aufraeumen(LT)).toBe(1);
    expect(bytesWeg(t)).toBe(true);
    expect(t.speicher.groesse).toBe(1);
    t.uhr.t += UPLOAD_GRENZEN.nachweisFristMaxMs + 10;
    await t.dienst.aufraeumen(LT);
    expect(t.speicher.groesse).toBe(0);
  });
});

describe("Gleichzeitige Aufrufe (U9)", () => {
  it("Freigeben und Verwerfen gleichzeitig: am Ende ist verworfen oder freigegeben, aber nie freigegeben mit Inhalt nach Verwerfen", async () => {
    for (let i = 0; i < 20; i++) {
      const t = bauen();
      const a = await t.dienst.hochladen(LT, PDF());
      await t.dienst.pruefen(LT, a.id);
      await Promise.allSettled([t.dienst.freigeben(LT, a.id), t.dienst.verwerfen(PL, a.id), t.dienst.freigeben(LT, a.id)]);
      const k = t.speicher.schluessel("f7b:")[0];
      const r = t.speicher.roh(k);
      if (r.zustand === "verworfen") expect(r.bytes).toBeNull();
      else expect(r.zustand).toBe("freigegeben");
    }
  });
  it("zwei Prüfungen gleichzeitig: genau ein Scan", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF());
    const r = await Promise.allSettled([t.dienst.pruefen(LT, a.id), t.dienst.pruefen(LT, a.id)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(t.scanner.aufrufe).toHaveLength(1);
  });
});

describe("Protokoll ohne Personenbezug (U8)", () => {
  it("der ganze Weg erzeugt nur Weißlisten-Ereignisse ohne Person, Namen, Inhalt oder Rohbetrieb", async () => {
    const t = bauen();
    const a = await t.dienst.hochladen(LT, PDF("Anna Weberknecht, Diagnose F32"));
    await t.dienst.pruefen(LT, a.id); await t.dienst.freigeben(LT, a.id); await t.dienst.uebernommen(LT, a.id);
    const s = JSON.stringify(t.ereignisse);
    expect(t.ereignisse.map((e) => e.art)).toEqual(["f7b.hochgeladen", "f7b.geprueft", "f7b.freigegeben", "f7b.verworfen"]);
    expect(s).not.toMatch(/Weberknecht|Diagnose|l1|raum-a|%PDF/);
    for (const e of t.ereignisse) {
      expect(Object.keys(e).every((f) => ["art", "rolle", "betrieb", "objekt", "zustand", "typ", "groesse", "anlass", "code"].includes(f))).toBe(true);
      expect(e.betrieb).toMatch(/^[0-9a-f]{12}$/);
      expect(Object.isFrozen(e)).toBe(true);
    }
  });
  it("Pflichtereignis: Fällt die Senke bei Hochladen oder Freigabe aus, geschieht nichts", async () => {
    const t = bauen({ audit: () => { throw new Error("Senke weg"); } });
    expect(await code(t.dienst.hochladen(LT, PDF()))).toBe("UPLOAD_AUDIT");
    expect(t.speicher.groesse).toBe(0);
    let aus = false;
    const u = bauen({ audit: () => { if (aus) throw new Error("weg"); } });
    const a = await u.dienst.hochladen(LT, PDF());
    await u.dienst.pruefen(LT, a.id);
    aus = true;
    expect(await code(u.dienst.freigeben(LT, a.id))).toBe("UPLOAD_AUDIT");
    expect((await u.dienst.lesen(LT, a.id)).zustand).toBe("geprueft");
    expect((await u.dienst.verwerfen(LT, a.id)).zustand).toBe("verworfen");   // Löschen läuft auch bei Senkenausfall
  });
  it("Abweisungen werden ohne Inhalt protokolliert", async () => {
    const t = bauen();
    await code(t.dienst.hochladen(LT, { mime: "text/html", bytes: Buffer.from("<b>Anna</b>") }));
    expect(t.ereignisse).toHaveLength(1);
    expect(t.ereignisse[0]).toMatchObject({ art: "f7b.abgelehnt", code: "UPLOAD_TYP" });
    expect(JSON.stringify(t.ereignisse)).not.toMatch(/Anna/);
  });
  it("Fehler tragen nur Code und festen Text", async () => {
    const t = bauen();
    try { await t.dienst.hochladen(LT, { mime: "text/html", bytes: Buffer.from("Anna Weberknecht") }); } catch (e) { expect(e.message).toBe("Upload nicht möglich."); expect(e.code).toBe("UPLOAD_TYP"); }
  });
});

describe("Grenzen des Moduls (statisch): dunkel, ohne Netz, ohne Datei, ohne Anbieter, nicht verdrahtet", () => {
  const ordner = ["upload", "quarantaene"].map((d) => path.join(WURZEL, "server/lib/intelligence", d));
  const dateien = ordner.flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".mjs")).map((f) => path.join(d, f)));
  const ohneKommentare = (q) => q.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/([^:\\])\/\/.*$/gm, "$1");
  it("es gibt die erwarteten Dateien", () => { expect(dateien.map((f) => path.basename(f)).sort()).toEqual(["adapter.mjs", "dienst.mjs", "grenzen.mjs", "metadaten.mjs", "scan-attrappe.mjs", "scan.mjs", "schwaerzung.mjs", "speicher.mjs", "zustand.mjs"]); });
  it("kein Netz, keine Umgebung, kein Dateizugriff, kein Kindprozess, kein dynamischer Code", () => {
    for (const f of dateien) expect(ohneKommentare(readFileSync(f, "utf8")), f).not.toMatch(/\bfetch\s*\(|node:(https?|net|tls|dgram|dns|fs|child_process|vm|worker_threads)|process\.env|process\s*\[|\bimport\s*\(|\brequire\s*\(|\beval\s*\(|new\s+Function|\.constructor\b|XMLHttpRequest|WebSocket/);
  });
  it("Importe nur Geschwister, quarantaene/ und node:crypto: kein Gateway, kein Anbieter, kein Bestand", () => {
    for (const f of dateien) for (const m of ohneKommentare(readFileSync(f, "utf8")).matchAll(/from\s+["']([^"']+)["']/g))
      expect(m[1], `${path.basename(f)}: ${m[1]}`).toMatch(/^(\.\/[a-z-]+\.mjs|\.\.\/(upload|quarantaene)\/[a-z-]+\.mjs|node:crypto)$/);
  });
  it("kein Anbietername, keine Anbieteradresse im Quelltext", () => {
    for (const f of dateien) expect(readFileSync(f, "utf8"), f).not.toMatch(/anthropic|openai|bedrock|azure|vertex|clamav|x-api-key|Bearer\s/i);
  });
  it("nur die fail-closed Route altplan-upload.mjs bindet den Upload-Dienst ein (ohne Test-Adapter oder Attrappe)", () => {
    const kandidaten = [path.join(WURZEL, "server.mjs")];
    for (const d of ["server/funktionen", "server/lib"]) for (const f of readdirSync(path.join(WURZEL, d))) if (f.endsWith(".mjs")) kandidaten.push(path.join(WURZEL, d, f));
    const stapel = [path.join(WURZEL, "src")];
    while (stapel.length) { const d = stapel.pop(); for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) stapel.push(path.join(d, e.name)); else if (/\.(jsx?|mjs)$/.test(e.name)) kandidaten.push(path.join(d, e.name)); } }
    expect(kandidaten.length).toBeGreaterThan(50);
    const erlaubt = path.join(WURZEL, "server/funktionen/altplan-upload.mjs");
    for (const f of kandidaten) {
      if (f === erlaubt) continue;
      expect(readFileSync(f, "utf8"), f).not.toMatch(/intelligence\/(upload|quarantaene)\/|erzeugeUploadDienst/);
    }
    const routeQ = readFileSync(erlaubt, "utf8");
    expect(routeQ).not.toMatch(/scan-attrappe|erzeugeTestMalwareScannerAdapter|erzeugeTestOcrPipelineAdapter/);
    expect(routeQ).toMatch(/export const ALTPLAN_UPLOAD_AN = altplanUploadFreigegeben\(\);/);
  });
  it("F7B ist weder in der Positivliste noch im Router noch im Gateway-Schema: das Modell erreicht ein Dokument auf diesem Weg nie", async () => {
    const { FUNKTIONEN } = await import("../server/lib/intelligence/positivliste.mjs");
    const { startstufe } = await import("../server/lib/intelligence/gateway/router.mjs");
    expect(Object.keys(FUNKTIONEN)).not.toContain("F7B");   // kollision-ok: Array-Element-Vergleich auf dem Schlüssel „F7B“, kein Teilstring-Vergleich
    expect(startstufe("F7B")).toBeNull();
    expect(existsSync(path.join(WURZEL, "server/funktionen/upload.mjs"))).toBe(false);
  });
});

describe("W-OP-84: Seitengrenze, SCANNER_NICHT_KONFIGURIERT, TOCTOU-Schutz und Bild-Aufbereitungspipeline", () => {
  const u8 = (arr) => Uint8Array.from(arr);
  const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const be16 = (n) => u8([(n >>> 8) & 0xff, n & 0xff]);
  const be32 = (n) => u8([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
  const le16 = (n) => u8([n & 0xff, (n >>> 8) & 0xff]);
  const le32 = (n) => u8([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);
  const concat = (...teile) => Buffer.concat(teile.map((t) => Buffer.from(t)));
  const jpegSeg = (marker, payload) => concat(u8([0xff, marker]), be16(payload.length + 2), payload);
  const baueValidJpeg = ({ vorScan = [], exifOrientation = null } = {}) => {
    const app0 = jpegSeg(0xe0, concat(ascii("JFIF\0"), u8([1, 1, 0, 0, 1, 0, 1, 0, 0])));
    const exif = exifOrientation === null ? [] : [jpegSeg(0xe1, concat(
      ascii("Exif\0\0II"), le16(42), le32(8), le16(1),
      le16(0x0112), le16(3), le32(1), le16(exifOrientation), le16(0), le32(0),
      ascii("GPS=52.52,13.40 Anna_Pruef"),
    ))];
    const dqt = jpegSeg(0xdb, concat(u8([0x00]), new Uint8Array(64).fill(1)));
    const dht = jpegSeg(0xc4, u8([0x00, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05]));
    const sof = jpegSeg(0xc0, u8([8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
    const sos = concat(jpegSeg(0xda, u8([1, 1, 0, 0, 63, 0])), u8([0x12, 0x34]));
    return concat(u8([0xff, 0xd8]), app0, ...exif, ...vorScan, dqt, dht, sof, sos, u8([0xff, 0xd9]));
  };
  const refCrc32 = (bytes) => {
    let c = 0xffffffff;
    for (const b of bytes) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const pngChunk = (typ, payload = new Uint8Array(0)) => {
    const kern = concat(ascii(typ), payload);
    return concat(be32(payload.length), kern, be32(refCrc32(kern)));
  };
  const baueValidPng = (extraChunks = []) => concat(
    u8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", concat(be32(1), be32(1), u8([8, 2, 0, 0, 0]))),
    ...extraChunks,
    pngChunk("IDAT", u8([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01])),
    pngChunk("IEND"),
  );

  it("begrenzt PDF-Seitenzahl (seitenMax) über /Type /Page, /Type /Pages /Count und #-Kodierung", () => {
    expect(UPLOAD_GRENZEN.seitenMax).toBe(50);
    const seiten = (k) => Array.from({ length: k }, (_, i) => `${i + 2} 0 obj<</Type /Page /Parent 1 0 R>>endobj`).join("\n");
    expect(dateiPruefen(PDF(seiten(50))).ok).toBe(true);
    expect(dateiPruefen(PDF(seiten(51))).code).toBe("UPLOAD_SEITEN");
    expect(dateiPruefen(PDF("1 0 obj<</Type/Pages/Resources<<>>/Count 51>>endobj")).code).toBe("UPLOAD_SEITEN");
    expect(dateiPruefen(PDF("1 0 obj<</Type/Pages/Count -1>>endobj")).code).toBe("UPLOAD_SEITEN");
    expect(dateiPruefen(PDF("1 0 obj<</#54ype/#50ages/Count 99>>endobj")).code).toBe("UPLOAD_SEITEN");
    expect(dateiPruefen(PDF("1 0 obj<</Type/Pages/Count 50>>endobj")).ok).toBe(true);
    expect(dateiPruefen(PDF("1 0 obj<</Type/Pages/Count 10>>endobj"), { ...UPLOAD_GRENZEN, seitenMax: 5 }).code).toBe("UPLOAD_SEITEN");
    expect(dateiPruefen(PDF(), { ...UPLOAD_GRENZEN, seitenMax: 0 }).code).toBe("UPLOAD_EINGABE");
  });

  it("scanAusfuehrenMitBefund meldet SCANNER_NICHT_KONFIGURIERT und differenziert Fehlercodes fail-closed", async () => {
    const b = pdf();
    expect(scannerKonfiguriert(null)).toBe(false);
    expect(scannerKonfiguriert(undefined)).toBe(false);
    expect(scannerKonfiguriert({})).toBe(false);
    expect(scannerKonfiguriert(erzeugeScanAttrappe("sauber"))).toBe(true);

    for (const s of [null, undefined, {}, { pruefe: 5 }, "x"]) {
      expect(await scanAusfuehrenMitBefund(s, b)).toEqual({ urteil: "fehler", code: SCAN_CODES.NICHT_KONFIGURIERT });
    }
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("sauber"), b)).toEqual({ urteil: "sauber", code: SCAN_CODES.SAUBER });
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("befall"), b)).toEqual({ urteil: "befall", code: SCAN_CODES.BEFALL });
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("fehler"), b)).toEqual({ urteil: "fehler", code: SCAN_CODES.FEHLER });
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("haengt"), b, { fristMs: 10 })).toEqual({ urteil: "fehler", code: SCAN_CODES.FRIST });
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("fremder_hash"), b)).toEqual({ urteil: "fehler", code: SCAN_CODES.HASH_ABWEICHUNG });
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("unbekanntes_urteil"), b)).toEqual({ urteil: "fehler", code: SCAN_CODES.URTEIL_UNGUELTIG });
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("kaputt"), b)).toEqual({ urteil: "fehler", code: SCAN_CODES.URTEIL_UNGUELTIG });
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("leer"), b)).toEqual({ urteil: "fehler", code: SCAN_CODES.URTEIL_UNGUELTIG });
  });

  it("status() und pruefen() weisen fehlenden Scanner fail-closed mit SCANNER_NICHT_KONFIGURIERT aus", async () => {
    const t = bauen({ scanner: null });
    expect(t.dienst.status()).toEqual({
      schalterAn: true,
      scannerKonfiguriert: false,
      scannerStatus: "SCANNER_NICHT_KONFIGURIERT",
      schwaerzerKonfiguriert: false,
      schwaerzerStatus: "SCHWAERZUNG_NICHT_KONFIGURIERT",
    });
    const a = await t.dienst.hochladen(LT, PDF());
    expect((await t.dienst.pruefen(LT, a.id)).zustand).toBe("neu");
    expect(t.ereignisse.find((e) => e.art === "f7b.abgelehnt")).toMatchObject({
      code: "SCANNER_NICHT_KONFIGURIERT",
      anlass: "scanner_fehlt",
    });
    expect(await code(t.dienst.freigeben(LT, a.id))).toBe("UPLOAD_ZUSTAND");

    const tAus = bauen({ schalter: () => { throw new Error("defekt"); }, scanner: erzeugeScanAttrappe("sauber") });
    expect(tAus.dienst.status()).toMatchObject({ schalterAn: false, scannerKonfiguriert: true, scannerStatus: "konfiguriert" });
  });

  it("hochladen() schützt gegen asynchrone TOCTOU-Mutation am Aufrufer-Puffer", async () => {
    const speicher = erzeugeSpeicherAttrappe();
    const puffer = Buffer.from(pdf("sauber"));
    const erwartet = Buffer.from(puffer);
    const origSchluessel = speicher.schluessel.bind(speicher);
    speicher.schluessel = async (p) => {
      await Promise.resolve();
      puffer.fill(0x58); // Mutation während des asynchronen Wartens
      return origSchluessel(p);
    };
    const t = bauen({ speicher });
    const a = await t.dienst.hochladen(LT, { mime: "application/pdf", bytes: puffer });
    await t.dienst.pruefen(LT, a.id);
    await t.dienst.freigeben(LT, a.id);
    expect((await t.dienst.freigegebenenInhalt(LT, a.id)).bytes.equals(erwartet)).toBe(true);
  });

  it("bereinigtenInhalt() bereinigt JPEG/PNG-Metadaten, verlangt Schwärzer-Port bei Boxen und fail-closed bei PDF/EXIF!=1", async () => {
    const t = bauen();
    const jpegRoh = baueValidJpeg({ exifOrientation: 1, vorScan: [jpegSeg(0xfe, ascii("Kamera-Notiz"))] });
    const j = await t.dienst.hochladen(LT, { mime: "image/jpeg", bytes: jpegRoh });
    await expect(t.dienst.bereinigtenInhalt(LT, j.id)).rejects.toMatchObject({ code: "UPLOAD_ZUSTAND" });
    await t.dienst.pruefen(LT, j.id);
    await t.dienst.freigeben(LT, j.id);

    const jSauber = await t.dienst.bereinigtenInhalt(LT, j.id);
    expect(jSauber.entfernt).toEqual({ APP1: 1, COM: 1 });
    expect(jSauber.bytes.includes(Buffer.from("GPS=52.52"))).toBe(false);
    expect(jSauber.bytes.includes(Buffer.from("Kamera-Notiz"))).toBe(false);
    expect(jSauber.sha256).toBe(sha256(jSauber.bytes));
    expect(jSauber.schwaerzung).toEqual({ anzahl: 0, gesamtFlaeche: 0, angewandt: false });

    // Ungültige Boxen oder nicht-leere Boxen ohne Schwärzer-Port -> fail-closed
    expect(await code(t.dienst.bereinigtenInhalt(LT, j.id, { schwaerzungsBoxen: [{ x: 0.9, y: 0, breite: 0.5, hoehe: 0.2 }] }))).toBe("UPLOAD_EINGABE");
    expect(await code(t.dienst.bereinigtenInhalt(LT, j.id, { schwaerzungsBoxen: [{ x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.2 }] }))).toBe("SCHWAERZUNG_NICHT_KONFIGURIERT");

    // EXIF Orientation !== 1 -> fail-closed
    const jGedreht = await t.dienst.hochladen(LT, { mime: "image/jpeg", bytes: baueValidJpeg({ exifOrientation: 6 }) });
    await t.dienst.pruefen(LT, jGedreht.id);
    await t.dienst.freigeben(LT, jGedreht.id);
    expect(await code(t.dienst.bereinigtenInhalt(LT, jGedreht.id))).toBe("UPLOAD_METADATEN");

    // PDF -> fail-closed (kein PDF-Metadaten-Entferner)
    const p = await t.dienst.hochladen(LT, PDF());
    await t.dienst.pruefen(LT, p.id);
    await t.dienst.freigeben(LT, p.id);
    expect(await code(t.dienst.bereinigtenInhalt(LT, p.id))).toBe("UPLOAD_TYP");

    // Mit Schwärzer-Port: Reihenfolge Schwärzen -> Metadaten bereinigen (auch nachgeschobener COM/tEXt fliegt raus)
    const pngRoh = baueValidPng([pngChunk("tEXt", ascii("Author\0Erika")), pngChunk("caBX", ascii("C2PA"))]);
    const reihenfolge = [];
    const ts = bauen({
      schwaerzer: {
        schwaerzen: async (bytes, boxen) => {
          reihenfolge.push({ anzahl: boxen.length, len: bytes.length });
          return baueValidPng([pngChunk("tEXt", ascii("Nach-Schwaerzen"))]);
        },
      },
    });
    expect(ts.dienst.status().schwaerzerStatus).toBe("konfiguriert");
    const pngObj = await ts.dienst.hochladen(LT, { mime: "image/png", bytes: pngRoh });
    await ts.dienst.pruefen(LT, pngObj.id);
    await ts.dienst.freigeben(LT, pngObj.id);
    const pngSauber = await ts.dienst.bereinigtenInhalt(LT, pngObj.id, { schwaerzungsBoxen: [{ x: 0.1, y: 0.2, breite: 0.3, hoehe: 0.4 }] });
    expect(reihenfolge).toEqual([{ anzahl: 1, len: pngRoh.length }]);
    expect(pngSauber.entfernt).toEqual({ tEXt: 1 });
    expect(pngSauber.bytes.includes(Buffer.from("Nach-Schwaerzen"))).toBe(false);
    expect(pngSauber.bytes.includes(Buffer.from("Erika"))).toBe(false);
    expect(pngSauber.schwaerzung.angewandt).toBe(true);
    expect(pngSauber.schwaerzung.gesamtFlaeche).toBeCloseTo(0.12, 10);

    // Defekter Schwärzer-Port -> fail-closed ohne Fehlertext-Leck
    const tKaputt = bauen({ schwaerzer: { schwaerzen: async () => "unsinn" } });
    const pngKap = await tKaputt.dienst.hochladen(LT, { mime: "image/png", bytes: baueValidPng() });
    await tKaputt.dienst.pruefen(LT, pngKap.id);
    await tKaputt.dienst.freigeben(LT, pngKap.id);
    expect(await code(tKaputt.dienst.bereinigtenInhalt(LT, pngKap.id, { schwaerzungsBoxen: [{ x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.2 }] }))).toBe("UPLOAD_METADATEN");
  });
});

describe("P0-Sperre 11: Dynamische Auswertung von ALTPLAN_UPLOAD_AN gegen betreiber-freigaben.mjs", () => {
  it("bleibt default fail-closed false, reagiert auf CENTRIC_ALTPLAN_UPLOAD_AN/Not-Aus und lässt DSFA geschlossen", async () => {
    const mod = await import("../server/funktionen/altplan-upload.mjs");
    const keys = [
      "CENTRIC_ALTPLAN_UPLOAD_AN",
      "CENTRIC_ALTPLAN_UPLOAD_LOKAL",
      "CENTRIC_BETREIBER_FREIGABEN_NOTAUS",
      "CENTRIC_DOK_DSFA_FREIGABE",
    ];
    const alt = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    for (const k of keys) delete process.env[k];
    try {
      expect(mod.ALTPLAN_UPLOAD_AN).toBe(false);
      expect(mod.altplanUploadFreigegeben()).toBe(false);
      expect(mod.config.aktiv("/api/altplan-upload")).toBe(false);
      expect(mod.config.aktiv("/api/altplan-upload/status")).toBe(true);
      expect(mod.istDokDsfaFreigabeAktiv(process.env)).toBe(false);

      process.env.CENTRIC_ALTPLAN_UPLOAD_AN = "true";
      expect(mod.altplanUploadFreigegeben()).toBe(true);
      expect(mod.config.aktiv("/api/altplan-upload")).toBe(true);
      expect(mod.istDokDsfaFreigabeAktiv(process.env)).toBe(false);

      process.env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS = "true";
      expect(mod.altplanUploadFreigegeben()).toBe(false);
      expect(mod.config.aktiv("/api/altplan-upload")).toBe(false);
    } finally {
      for (const k of keys) {
        if (alt[k] === undefined) delete process.env[k];
        else process.env[k] = alt[k];
      }
    }
  });
});
