/* ==========================================================================
   Gezielte Fachablaufprüfungen (Ende-zu-Ende: Server + Client) für sechs produktive C-Funktionen:
     1. br-geltung-server (CENTRIC_BR_GELTUNG_SERVER=true):
        - Einheit mit Kennung „ALLE“ bleibt fail-closed (sicht.mjs, brGeltung, brGeltungTagFuer)
        - Zugangsverwaltung blendet Option „ALLE“ aus, wenn eine Einheit so heißt
        - brEinheitSetzen (speicher.js) reicht `d.text` (z. B. neuAnmelden) weiter
        - HTTP-Ablauf: Leitung setzt Einheit → alte BR-Sitzung 401 → erneute Anmeldung begrenzt Sicht
     2. berichtigung-nachtrag (CENTRIC_BERICHTIGUNG_NACHTRAG=true, Art. 16 DSGVO):
        - ModulBerichtigung zeigt Vermerk `geloescht: true` ohne Schlüssel/Wert/Original
        - AusnahmewegKarte blendet „Berichtigung“ aus und verweist auf „Datenschutz“, sobald `modulBerichtigungen` vorliegt
        - HTTP-Ablauf: POST /api/modul-berichtigung → GET /api/bestand (Nachtrag + berichtigter Wert) → GET /api/auskunft
     3. kontowiederherstellung (CENTRIC_KONTOWIEDERHERSTELLUNG=1, CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG=true):
        - verlustAnfrage überträgt `rueckrufweg` nur bei freigeben + rueckruf (max. 40 Zeichen)
        - verlustAntwort wertet 403 `rueckruf-ohne-weg` und `wartefrist` (mit `ab`) als fachlichen Fehler statt Sperre
        - verlustAntwort übernimmt `vertretung: true` bei verlust-melden; VerlustTraeger zeigt 48-h-/Vertretungstext
        - VerlustFreigabe zeigt Rückrufweg-Feld erst bei Verfahren „rueckruf“
     4. jarbschg13, vertragsdaten, vertretung-aggregiert:
        - GET /api/bestand liefert `jugendFreizeitHinweis: true` nur mit Schalter; Offline-Stand (`ausSpeicher`) überschreibt nicht
        - GET /api/vertraege?raum=...&mandantId=... liefert `buchungen`; VertragsdatenKarte übernimmt und zeigt sie
        - GET /api/bestand liefert `sichtStandard` nur für `betriebsrat` und nur mit CENTRIC_VERTRETUNG_AGGREGIERT=true
   Nur synthetische Daten, Temp-Ordner.
   ========================================================================== */
// zeit-ok: feste Prüfzeitpunkte in den Nutzdaten, ablaufende Konten/Sitzungen nutzen Date.now() innerhalb derselben Prüfung.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const WIRT = "127.0.0.1:3000";
const SCHALTER_BR = "CENTRIC_BR_GELTUNG_SERVER";
const SCHALTER_MB = "CENTRIC_BERICHTIGUNG_NACHTRAG";
const SCHALTER_J13 = "CENTRIC_JARBSCHG13_HINWEIS";
const SCHALTER_VD = "CENTRIC_VERTRAGSDATEN";
const SCHALTER_VA = "CENTRIC_VERTRETUNG_AGGREGIERT";
const ALLE_SCHALTER = [SCHALTER_BR, SCHALTER_MB, SCHALTER_J13, SCHALTER_VD, SCHALTER_VA];

let wurzel, zustand, laden, daten, B, K, ZF, BZ, sitzungAnlegen, ablageSchluessel, schutz, R, S, MB, SP;
let H, LV, VW, ZU, MK, MV, VG;
let nr = 0;
const umgebung = {};

const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.77.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const roh = await res.text();
  let d = {};
  try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: res.status, roh, ...d };
};

const basisBetrieb = (id = "m1", extra = {}) => ({
  id,
  name: `Testbetrieb ${id}`,
  status: "aktiv",
  tarif: "pro",
  einheiten: [{ id: "e1", name: "Einheit 1" }, { id: "e2", name: "Einheit 2" }],
  dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#2255aa" }],
  personen: [
    { id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p1", vorname: "Pia", nachname: "Planung", rolle: "planer", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "a1", vorname: "Alex", nachname: "Eins", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "a2", vorname: "Bo", nachname: "Zwei", rolle: "mitarbeiter", bereich: "e2", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
    { id: "b1", vorname: "Ben", nachname: "Rat", rolle: "betriebsrat", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  ],
  einstellungen: {},
  abweichungen: { "a1|2027-04-07": "F", "a2|2027-04-07": "F" },
  abwesenheiten: [],
  anfragen: [],
  nachrichten: [],
  ...extra,
});

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", ...ALLE_SCHALTER]) umgebung[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-b2-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-b2-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-b2-nur-zum-pruefen-0123456789abcdef";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  R = await import("../server/lib/rechte.mjs");
  S = await import("../server/lib/sicht.mjs");
  MB = await import("../server/lib/modul-berichtigung.mjs");
  SP = await import("../src/speicher.js");
  H = await import("../src/lib/verlustweg-halter.js");
  LV = await import("../src/lib/verlustweg.js");
  VW = await import("../src/verlustweg.jsx");
  ZU = await import("../src/ansichten/zugangsuebergang.jsx");
  MK = await import("../src/komponenten/modul-berichtigung.jsx");
  MV = await import("../src/module/kern.jsx");
  VG = await import("../src/ansichten/lohnfreigabe-freigaben.jsx");
}, 120000);

afterEach(() => {
  for (const s of ALLE_SCHALTER) delete process.env[s];
  H.halter.setzen("fall", null);
  H.halter.setzen("freigabe", null);
  H.halter.setzen("einrichtung", null);
  H.halter.setzen("codes", null);
  vi.unstubAllGlobals();
});

afterAll(async () => {
  for (const [k, v] of Object.entries(umgebung)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

async function faktorAnlegen(id) {
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Prüf" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  return () => {
    ms += 30_000;
    return ZF.hotp(geheim, ZF.schrittZu(ms));
  };
}

describe("1. br-geltung-server: Mehrdeutigkeit ALLE, Client-Option, Fehlertext, HTTP-Ende-zu-Ende", () => {
  it("Einheit mit Kennung ALLE: brGeltung, bestandFuerAntwort und brGeltungTagFuer bleiben fail-closed", () => {
    process.env[SCHALTER_BR] = "true";
    const m = basisBetrieb("m1", { einheiten: [{ id: "e1", name: "E1" }, { id: "ALLE", name: "Einheit ALLE" }] });
    const bestand = { version: 9, mandanten: [m] };
    expect(S.brGeltung(m, { rolle: "betriebsrat", person: null, einheit: "ALLE" })).toEqual({ einheit: null });
    const sicht = R.bestandFuerAntwort(bestand, { rolle: "betriebsrat", person: null, betrieb: 0, einheit: "ALLE" }).mandanten[0];
    expect(sicht.sichtGeltung).toEqual({ einheit: null });
    expect(sicht.personen.map((p) => p.id)).toEqual(["b1"]);
    expect(sicht.abweichungen).toEqual({});
    const tagFn = S.brGeltungTagFuer(m, { rolle: "betriebsrat", person: null, einheit: "ALLE" });
    expect(typeof tagFn).toBe("function");
    expect(tagFn("a1", "2027-04-07")).toBe(false);
  });

  it("Zugangsverwaltung blendet Option ALLE aus, wenn eine Einheit die Kennung ALLE trägt", () => {
    const br = {
      codes: [{ kennung: "0a1b2c3d", einheit: "ALLE", art: "mehrdeutig", seit: "2026-12-01" }],
      offen: 1,
      einheiten: [{ id: "e1", name: "E1" }],
    };
    const mitAlle = { person: { id: "l1", rolle: "leitung" }, mandant: { personen: [], einheiten: [{ id: "e1", name: "E1" }, { id: "ALLE", name: "Abteilung ALLE" }] } };
    const htmlMit = renderToStaticMarkup(h(ZU.ZugangsUebergang, { sitz: mitAlle, api: {}, vorgabe: { ok: true, codes: [], uebergang: null, brGeltung: br } }));
    expect(htmlMit).not.toContain('<option value="ALLE">');
    const ohneAlle = { person: { id: "l1", rolle: "leitung" }, mandant: { personen: [], einheiten: [{ id: "e1", name: "E1" }] } };
    const htmlOhne = renderToStaticMarkup(h(ZU.ZugangsUebergang, { sitz: ohneAlle, api: {}, vorgabe: { ok: true, codes: [], uebergang: null, brGeltung: br } }));
    expect(htmlOhne).toContain('<option value="ALLE">');
  });

  it("speicher.brEinheitSetzen reicht `text` einer 403-Antwort (neuAnmelden) weiter", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      fehler: "Bitte neu anmelden.",
      text: "Für diesen Schritt muss die Anmeldung jünger als zwanzig Minuten sein.",
      neuAnmelden: true,
    }), { status: 403, headers: { "content-type": "application/json" } })));
    await expect(SP.brEinheitSetzen({ kennung: "0a1b2c3d", einheit: "e1" }))
      .rejects.toThrow("Für diesen Schritt muss die Anmeldung jünger als zwanzig Minuten sein.");
  });

  it("HTTP-Ablauf: Leitung legt Einheit fest → alte BR-Sitzung 401 → Neuanmeldung liefert begrenzte Sicht", async () => {
    process.env[SCHALTER_BR] = "true";
    const raum = "b2-br-e2e";
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb()] }, { durch: "Pruefung" });
    const lCode = "B2BR-LEIT-UNG01";
    const brCode = "B2BR-OHNE-PERS1";
    await K.kontoSchreiben(laden(), ablageSchluessel(lCode), { name: "Lea", bestand: raum, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", angelegt: "2026-12-01T10:00:00.000Z" });
    await K.kontoSchreiben(laden(), ablageSchluessel(brCode), { name: "BR", bestand: raum, rolle: "betriebsrat", person: null, betrieb: 0, mandantId: "m1", angelegt: "2026-12-01T10:00:00.000Z" });
    const lTok = (await sitzungAnlegen({ bestand: raum, name: "Lea", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", konto: ablageSchluessel(lCode), zweifaktor: true }, 3600000)).token;
    const altBr = (await sitzungAnlegen({ bestand: raum, name: "BR", rolle: "betriebsrat", person: null, betrieb: 0, mandantId: "m1", konto: ablageSchluessel(brCode), einheit: null }, 3600000)).token;

    const gesetzt = await anfrage("/api/zugang-br-einheit", { methode: "POST", token: lTok, rumpf: { kennung: ablageSchluessel(brCode).slice(-8), einheit: "e1" } });
    expect(gesetzt.status, gesetzt.roh).toBe(200);
    expect(gesetzt).toMatchObject({ ok: true, einheit: "e1", beendet: 1 });
    expect((await anfrage("/api/bestand", { token: altBr })).status).toBe(401);

    const neu = await anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: brCode } });
    expect(neu.status, neu.roh).toBe(200);
    const bestand = await anfrage("/api/bestand", { token: neu.token });
    expect(bestand.status, bestand.roh).toBe(200);
    expect(bestand.brGeltungServer).toBe(true);
    const m = bestand.bestand.mandanten[0];
    expect(m.sichtGeltung).toEqual({ einheit: "e1" });
    expect(m.personen.map((p) => p.id)).toContain("a1");
    expect(m.personen.map((p) => p.id)).not.toContain("a2"); // kollision-ok: Personen-ID-Array, exakter Elementvergleich
    expect(Object.keys(m.abweichungen)).toEqual(["a1|2027-04-07"]);
  });
});

describe("2. berichtigung-nachtrag: gelöschter Datensatz, Ausnahmeweg-Hinweis, HTTP-Ende-zu-Ende", () => {
  const postenMod = {
    id: "posten",
    name: "Posten",
    datenfelder: ["postenPlan"],
    personenfelder: ["postenPlan"],
    berichtigungsWerte: { postenPlan: (w) => w === "po1" || w === "po2" },
  };
  const ausSchalter = { an: false, eingeschaltetAm: "2026-10-01T08:00:00.000Z", geaendertAm: "2026-10-01T08:00:00.000Z", geaendertVon: "l1" };

  it("ModulBerichtigung zeigt Vermerk `geloescht: true` ohne Schlüssel, Wert oder Original", () => {
    const m = basisBetrieb("m1", {
      einstellungen: { pakete: ["sicherheit"], branchenmodule: { posten: ausSchalter } },
      objekte: [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }, { id: "po2", name: "Halle", soll: { F: 1 } }] }],
      postenPlan: {},
      modulBerichtigungen: [{
        id: "mb-del",
        modul: "posten",
        feld: "postenPlan",
        am: "2027-04-10T09:00:00.000Z",
        grund: "art16",
        text: "berichtigt am 10.04.2027 (Art. 16)",
        geloescht: true,
      }],
    });
    const html = renderToStaticMarkup(h(MK.ModulBerichtigung, { m, akt: { modulBerichtigen: async () => ({ ok: true }) }, liste: [postenMod] }));
    expect(html).toContain("Datensatz gelöscht");
    expect(html).toContain("berichtigt am 10.04.2027 (Art. 16)");
    expect(html).not.toContain("Original:");
  });

  it("AusnahmewegKarte blendet Berichtigung aus, wenn `modulBerichtigungen` vorliegt", () => {
    const base = basisBetrieb("m1", {
      einstellungen: { pakete: ["sicherheit"], branchenmodule: { posten: ausSchalter } },
      postenPlan: { "a1|2027-04-07": "po1" },
    });
    const htmlMit = renderToStaticMarkup(h(MV.AusnahmewegKarte, {
      m: { ...base, modulBerichtigungen: [] },
      mod: postenMod,
      onAusfuehren: () => {},
      anfang: { art: "berichtigung", grund: "art16", aktenzeichen: "", auswahl: {}, neu: {}, schritt: "bestaetigen" },
    }));
    expect(htmlMit).not.toContain('<option value="berichtigung">');
    expect(htmlMit).toContain("Datenschutz");
    expect(htmlMit).not.toContain("Berichtigung bestätigen");

    const htmlOhne = renderToStaticMarkup(h(MV.AusnahmewegKarte, { m: base, mod: postenMod, onAusfuehren: () => {} }));
    expect(htmlOhne).toContain('<option value="berichtigung">');
  });

  it("HTTP-Ablauf: POST /api/modul-berichtigung → GET /api/bestand zeigt Nachtrag, Rohwert bleibt, Auskunft zeigt beides", async () => {
    process.env[SCHALTER_MB] = "true";
    const raum = "b2-mb-e2e";
    const m0 = basisBetrieb("m1", {
      einstellungen: { pakete: ["sicherheit"], branchenmodule: { posten: ausSchalter } },
      objekte: [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }, { id: "po2", name: "Halle", soll: { F: 1 } }] }],
      postenPlan: { "a1|2027-04-07": "po1" },
    });
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m0] }, { durch: "Pruefung" });
    const lSchl = ablageSchluessel("B2MB-LEIT-UNG01");
    await K.kontoSchreiben(laden(), lSchl, { name: "Lea", bestand: raum, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", angelegt: "2026-12-01T10:00:00.000Z" });
    const nextCode = await faktorAnlegen(BZ.rollenZweifaktorId(lSchl));
    const lTok = (await sitzungAnlegen({ bestand: raum, name: "Lea", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", konto: lSchl, zweifaktor: true }, 3600000)).token;
    const aTok = (await sitzungAnlegen({ bestand: raum, name: "Alex", rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" }, 3600000)).token;

    const r = await anfrage("/api/modul-berichtigung", {
      methode: "POST",
      token: lTok,
      rumpf: { mandantId: "m1", modul: "posten", feld: "postenPlan", schluessel: "a1|2027-04-07", wert: "po2", grund: "art16", aktenzeichen: "DS-2027-1", zweifaktor: nextCode() },
    });
    expect(r.status, r.roh).toBe(200);

    const rohNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(rohNach.postenPlan["a1|2027-04-07"]).toBe("po1");
    expect(rohNach.modulBerichtigungen[0]).toMatchObject({ wert: "po2", originalPruef: MB.originalPruefwert("po1") });

    const sichtL = await anfrage("/api/bestand", { token: lTok });
    expect(sichtL.status, sichtL.roh).toBe(200);
    expect(sichtL.bestand.mandanten[0].postenPlan["a1|2027-04-07"]).toBe("po2");
    expect(sichtL.bestand.mandanten[0].modulBerichtigungen[0]).toMatchObject({ original: "po1", wert: "po2" });

    const auskunft = await anfrage("/api/auskunft", { token: aTok });
    expect(auskunft.status, auskunft.roh).toBe(200);
    expect(auskunft.postenzuordnungen.find((x) => x.datum === "2027-04-07").posten).toBe("po2");
    expect(auskunft.modulberichtigungen[0]).toMatchObject({ original: "po1", berichtigt: "po2" });
  });
});

describe("3. kontowiederherstellung (+ Vertretung): Client-Vertrag für Rückrufweg, Wartefrist, 48-h-Anzeige", () => {
  const FALL = "F-ABCDEFGH23456789";
  const UI = {
    H1: ({ children }) => h("h1", null, children),
    Card: ({ children }) => h("div", null, children),
    CardHead: ({ children }) => h("div", null, children),
    Field: ({ label, hint, children }) => h("label", null, h("span", null, label), children, hint && h("span", null, hint)),
    Inp: (p) => h("input", p),
    Btn: ({ kind, children, ...p }) => h("button", p, children),
  };

  it("verlustAnfrage sendet `rueckrufweg` nur bei freigeben + rueckruf und begrenzt auf 40 Zeichen", () => {
    const basis = { zugangscode: "Z", code: "123456", fall: FALL, personalnummer: "P1", verfahren: "rueckruf" };
    expect(LV.verlustAnfrage(LV.AKTION.freigeben, { ...basis, rueckrufweg: "  rw-123  " }))
      .toEqual({ ok: true, koerper: { zugangscode: "Z", zweifaktorAktion: "verlust-freigeben", zweifaktor: "123456", fall: FALL, personalnummer: "P1", verfahren: "rueckruf", rueckrufweg: "rw-123" } });
    expect(LV.verlustAnfrage(LV.AKTION.freigeben, { ...basis, verfahren: "persoenlich", rueckrufweg: "rw-123" }).koerper).not.toHaveProperty("rueckrufweg");
    expect(LV.verlustAnfrage(LV.AKTION.freigeben, { ...basis, rueckrufweg: "x".repeat(41) })).toMatchObject({ ok: false, feld: "rueckrufweg" });
  });

  it("verlustAntwort: 403 `rueckruf-ohne-weg` und `wartefrist` (mit Zeitpunkt) sperren die UI nicht", () => {
    const rWeg = LV.verlustAntwort(LV.AKTION.freigeben, 403, { fehler: "Kein Rückrufweg.", verlust: "rueckruf-ohne-weg" });
    expect(rWeg).toEqual({ art: "fehler", text: "Kein Rückrufweg." });
    const rFrist = LV.verlustAntwort(LV.AKTION.freigeben, 403, { fehler: "Bitte warten.", verlust: "wartefrist", ab: "2026-11-12T10:30:00.000Z" });
    expect(rFrist).toEqual({ art: "fehler", text: "Bitte warten. (ab 12.11.2026, 11:30 Uhr)" });
  });

  it("verlust-melden im Vertretungsfall übernimmt `vertretung: true` und VerlustTraeger zeigt 48 Stunden", () => {
    const ant = LV.verlustAntwort(LV.AKTION.melden, 200, { ok: true, fall: FALL, gueltigBis: "2026-11-13T10:00:00.000Z", vertretung: true });
    expect(ant).toEqual({ art: "ok", daten: { stufe: "gemeldet", fall: FALL, gueltigBis: "2026-11-13T10:00:00.000Z", vertretung: true } });
    H.halter.setzen("fall", { fall: FALL, gueltigBis: null, vertretung: true });
    const html = renderToStaticMarkup(h(VW.VerlustTraeger, { ui: UI, gesperrt: false, sperren: () => {} }));
    expect(html).toContain("48 Stunden nach dem Antrag");
    expect(html).toContain("hinterlegten Vertretung");
    expect(html).toContain("frühestens 24 Stunden nach dem Antrag");
  });
});

describe("4. jarbschg13, vertragsdaten, vertretung-aggregiert: HTTP- und Oberflächenvertrag", () => {
  it("jarbschg13: GET /api/bestand meldet `jugendFreizeitHinweis` nur mit Schalter; ausSpeicher überschreibt nicht", async () => {
    const raum = "b2-j13";
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb()] }, { durch: "Pruefung" });
    const lTok = (await sitzungAnlegen({ bestand: raum, name: "Lea", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, 3600000)).token;
    const aus = await anfrage("/api/bestand", { token: lTok });
    expect(aus.status, aus.roh).toBe(200);
    expect(aus).not.toHaveProperty("jugendFreizeitHinweis");
    process.env[SCHALTER_J13] = "true";
    const an = await anfrage("/api/bestand", { token: lTok });
    expect(an.status, an.roh).toBe(200);
    expect(an.jugendFreizeitHinweis).toBe(true);
    const sp = readFileSync(new URL("../src/speicher.js", import.meta.url), "utf8");
    expect(sp).toContain("if (!ausSpeicher) jugendfreizeitSetzen(daten.jugendFreizeitHinweis === true);");
  });

  it("vertragsdaten: GET /api/vertraege liefert `buchungen`, VertragsdatenKarte übernimmt und rendert sie", async () => {
    process.env[SCHALTER_VD] = "true";
    const raum = "b2-vd";
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb()] }, { durch: "Pruefung" });
    const bSchl = ablageSchluessel("B2VD-BETR-EIBER");
    await K.kontoSchreiben(laden(), bSchl, { name: "Betreiber", bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null, angelegt: "2026-12-01T10:00:00.000Z" });
    const nextCode = await faktorAnlegen(BZ.betreiberZweifaktorId(bSchl));
    const bTok = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, konto: bSchl, zweifaktor: true }, 3600000)).token;

    const angelegt = await anfrage("/api/vertrag-aendern", { methode: "POST", token: bTok, rumpf: { aktion: "anlegen", raum, mandantId: "m1", zweifaktor: nextCode() } });
    expect(angelegt.status, angelegt.roh).toBe(200);
    const detail = await anfrage(`/api/vertraege?raum=${raum}&mandantId=m1`, { token: bTok });
    expect(detail.status, detail.roh).toBe(200);
    expect(Array.isArray(detail.buchungen)).toBe(true);

    const quelle = readFileSync(new URL("../src/ansichten/lohnfreigabe-freigaben.jsx", import.meta.url), "utf8");
    expect(quelle).toContain("buchungen: d.buchungen");
    const html = renderToStaticMarkup(h(VG.VertragsdatenKarte, {
      vorgabe: { vertraege: [{ raum, mandantId: "m1", status: "aktiv" }], unlesbar: 0 },
      detailVorgabe: {
        raum,
        mandantId: "m1",
        status: "aktiv",
        historie: [{ nr: 1, von: null, nach: "testbetrieb", am: "2026-12-01", durch: "b", vermerk: null }],
        buchungen: [{ nr: 1, art: "tarif", am: "2026-12-02", zu: "pro", ab: "2027-01-01", preisNeu: 99 }],
      },
    }));
    expect(html).toContain("Buchungen und Anfragen der Leitung");
    expect(html).toContain("Tarifwechsel");
    expect(html).toContain("99,00 € netto je Monat");
  });

  it("vertretung-aggregiert: GET /api/bestand setzt `sichtStandard` nur für Betriebsrat und nur mit Schalter", async () => {
    const raum = "b2-va";
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb()] }, { durch: "Pruefung" });
    const tok = async (rolle, person) => (await sitzungAnlegen({ bestand: raum, name: rolle, rolle, person, betrieb: 0, mandantId: "m1" }, 3600000)).token;
    const brPers = await tok("betriebsrat", "b1");
    const brOhne = await tok("betriebsrat", null);
    const pl = await tok("planer", "p1");
    const lt = await tok("leitung", "l1");
    const ma = await tok("mitarbeiter", "a1");

    expect((await anfrage("/api/bestand", { token: brPers })).bestand.mandanten[0].sichtStandard).toBeUndefined();
    process.env[SCHALTER_VA] = "true";
    expect((await anfrage("/api/bestand", { token: brPers })).bestand.mandanten[0].sichtStandard).toEqual({ auswertung: "aggregiert", operativ: "nach-rechten" });
    expect((await anfrage("/api/bestand", { token: brOhne })).bestand.mandanten[0].sichtStandard).toEqual({ auswertung: "aggregiert", operativ: "nach-rechten" });
    for (const t of [pl, lt, ma]) expect((await anfrage("/api/bestand", { token: t })).bestand.mandanten[0].sichtStandard).toBeUndefined();
  });
});
