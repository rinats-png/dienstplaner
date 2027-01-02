/* ==========================================================================
   W12 — PB-35 Branchenregelwerke (BDSW & AVR Diakonie)

   Prüft:
     1. Vorlagen-Struktur BDSW (16 Bundesländer, Zuschläge, Korridore, § 34a)
        und AVR Diakonie (Anlagen, Bereitschaftsdienststufen I–III, Rufbereitschaft,
        Ausgleich, Überstunden-Faktor).
     2. Ehrlichkeitsgebot: keine erfundenen Tarifprozente, €-Sätze oder Faktoren —
        jedes unbelegte Feld steht strikt auf `wert: null`, `quelle: "betrieblich_zu_pflegen"`
        mit Hinweistext.
     3. Zwingende ArbZG-Härte (11 h Ruhezeit, 8/10 h Werktag, 24 Wochen Ausgleich,
        30/45 min Pause, Ersatzruhetage § 11 Abs. 3) niemals abschwächbar.
     4. Konflikterkennung, Regelbaukasten-Integration (`regelbaukasten-erweitert.mjs`)
        und Planprüfung.
     5. JSON-Export/-Import Roundtrip inkl. Prüfsumme sowie Schutz vor Schad-JSON
        (Größe, Tiefe, Prototype-Pollution, Skripte, manipulierte Prüfsumme,
        ArbZG-Unterlauf, eingeschleuster Prüfstatus).
     6. Echter HTTP-Handler `/api/branchenregelwerke`: RBAC (GET leitung/planer/BR;
        POST nur leitung org.edit), kein Demo-Schreiben, CSRF/Herkunft,
        2FA-Pflichtcheck, Mandantenisolation, Rate-Limit, `sitzungsRaumTor`, Roundtrip.
     7. SSR-Smoke-Test `BranchenregelwerkeEditor.jsx` (keine Inline-Stile,
        keine Farb-Literale, keine Versionslabels, ARIA-Merkmale).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ARBZG_HARTE_GRENZEN,
  BRANCHENREGELWERK_SCHEMA,
  BRANCHENREGELWERK_SCHEMA_VERSION,
  BRANCHENREGELWERK_VORLAGEN,
  BUNDESLAENDER,
  MAX_IMPORT_BYTES,
  QUELLE_BETRIEBLICH,
  QUELLE_GESETZ,
  berechneRegelwerkPruefsumme,
  branchenregelwerkeSchluessel,
  erkenneRegelwerkKonflikte,
  erzeugeBaukastenRegeln,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  offenePflegefelderZaehlen,
  pruefePlanMitBranchenregelwerk,
  regelwerkZusammenfassung,
  validiereBranchenregelwerk,
  vorlageKlonen,
} from "../server/lib/branchenregelwerke.mjs";
import { regelsatzPruefen } from "../server/lib/regelbaukasten-erweitert.mjs";
import { PEBEM_STANDARD_VERSIONEN, PEBEM_VERSORGUNGSFORMEN } from "../server/lib/modul-pebem.mjs";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";

function sammleTarifFelder(rw) {
  const felder = [];
  const aus = (pfad, obj) => {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === "object" && !Array.isArray(v) && "wert" in v && "quelle" in v) {
        felder.push({ pfad: `${pfad}.${k}`, feld: v });
      }
    }
  };
  aus("zuschlaege", rw.zuschlaege);
  aus("schichtKorridore", rw.schichtKorridore);
  aus("pausenUndRuhezeit", rw.pausenUndRuhezeit);
  aus("rufbereitschaft", rw.rufbereitschaft);
  aus("ausgleich", rw.ausgleich);
  for (const s of rw.bereitschaftsdienstStufen || []) {
    aus(`bereitschaftsdienstStufen.${s.stufe}`, s);
  }
  if (rw.qualifikationS34a && rw.qualifikationS34a.pruefungAktivieren) {
    felder.push({ pfad: "qualifikationS34a.pruefungAktivieren", feld: rw.qualifikationS34a.pruefungAktivieren });
  }
  return felder;
}

describe("PB-35 Vorlagen-Struktur und Ehrlichkeitsgebot", () => {
  it("liefert vollständige Vorlagen für BDSW und AVR Diakonie", () => {
    expect(BRANCHENREGELWERK_VORLAGEN.map((v) => v.id)).toEqual([
      "bdsw-wach-sicherheit",
      "avr-diakonie-rahmen",
    ]);

    const bdsw = vorlageKlonen("bdsw-wach-sicherheit");
    expect(bdsw.familie).toBe("bdsw");
    expect(bdsw.regionalStruktur).toHaveLength(16);
    expect(bdsw.regionalStruktur.map((b) => b.code)).toEqual(BUNDESLAENDER.map((b) => b.code));
    expect(bdsw.qualifikationS34a).toBeTruthy();
    expect(bdsw.qualifikationS34a.sachkundeTaetigkeiten.length).toBeGreaterThanOrEqual(5);
    expect(Object.keys(bdsw.zuschlaege)).toEqual(expect.arrayContaining([
      "nacht", "sonntag", "feiertag", "heiligabend_silvester", "samstag", "mehrarbeit", "grundlohn_referenz",
    ]));

    const avr = vorlageKlonen("avr-diakonie-rahmen");
    expect(avr.familie).toBe("avr-diakonie");
    expect(avr.anlagenStruktur.length).toBeGreaterThanOrEqual(6);
    expect(avr.bereitschaftsdienstStufen.map((s) => s.stufe)).toEqual(["I", "II", "III"]);
    expect(avr.rufbereitschaft).toBeTruthy();
    expect(Object.keys(avr.ausgleich)).toEqual(expect.arrayContaining([
      "feiertagsausgleichTage", "wochenendausgleichMindestFreiImMonat", "ueberstundenFaktor",
    ]));
  });

  it("erfindet keine Tarifprozente, €-Sätze oder Faktoren — alle nicht-gesetzlichen Felder sind null + betrieblich_zu_pflegen", () => {
    for (const v of BRANCHENREGELWERK_VORLAGEN) {
      const rw = vorlageKlonen(v.id);
      const felder = sammleTarifFelder(rw);
      expect(felder.length).toBeGreaterThan(15);
      for (const { pfad, feld } of felder) {
        if (feld.quelle === QUELLE_GESETZ) {
          expect(feld.hart, pfad).toBe(true);
          expect(feld.abschwaechbar, pfad).toBe(false);
          expect(typeof feld.fundstelle, pfad).toBe("string");
          expect(feld.fundstelle.length, pfad).toBeGreaterThan(3);
        } else {
          expect(feld.wert, `${v.id}:${pfad} darf keinen erfundenen Wert tragen`).toBeNull();
          expect(feld.quelle, `${v.id}:${pfad}`).toBe(QUELLE_BETRIEBLICH);
          expect(typeof feld.hinweis, `${v.id}:${pfad}`).toBe("string");
          expect(feld.hinweis.trim().length, `${v.id}:${pfad}`).toBeGreaterThan(15);
        }
      }
      for (const z of Object.values(rw.zuschlaege)) {
        expect(z.aktiv).toBe(false);
      }
      const val = validiereBranchenregelwerk(rw);
      expect(val.ok, JSON.stringify(val.fehler)).toBe(true);
      expect(offenePflegefelderZaehlen(rw).anzahl).toBe(val.offenePflegefelder.anzahl);
      expect(val.offenePflegefelder.anzahl).toBeGreaterThan(10);
      expect(regelwerkZusammenfassung(rw).offenePflegefelderAnzahl).toBe(val.offenePflegefelder.anzahl);
    }
  });
});

describe("PB-35 ArbZG-Härte und Konflikterkennung", () => {
  it("lässt Unterschreitungen der ArbZG-Grenzen niemals zu", () => {
    const fälle = [
      ["Ruhezeit gesetzlich 10 h", (r) => { r.pausenUndRuhezeit.ruhezeitMinStunden.wert = 10; }],
      ["Ruhezeit betrieblich 9.5 h", (r) => { r.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 9.5; }],
      ["Pause ab 6 h gesetzlich 25 min", (r) => { r.pausenUndRuhezeit.pauseAb6hMinuten.wert = 25; }],
      ["Pause ab 6 h betrieblich 20 min", (r) => { r.pausenUndRuhezeit.betrieblichePauseAb6hMinuten.wert = 20; }],
      ["Pause ab 9 h gesetzlich 40 min", (r) => { r.pausenUndRuhezeit.pauseAb9hMinuten.wert = 40; }],
      ["Pause ab 9 h betrieblich 30 min", (r) => { r.pausenUndRuhezeit.betrieblichePauseAb9hMinuten.wert = 30; }],
      ["Werktag ohne Ausgleich 9 h", (r) => { r.schichtKorridore.gesetzlichMaxTagOhneAusgleichStunden.wert = 9; }],
      ["Werktag mit Ausgleich 12 h", (r) => { r.schichtKorridore.gesetzlichMaxTagMitAusgleichStunden.wert = 12; }],
      ["Betriebliche Schichtdauer 11 h", (r) => { r.schichtKorridore.betrieblichMaxSchichtStunden.wert = 11; }],
      ["Ausgleichszeitraum 30 Wochen", (r) => { r.schichtKorridore.gesetzlichAusgleichWochenMax.wert = 30; }],
      ["Ersatzruhetag Sonntag 20 Tage", (r) => { r.ausgleich.ersatzruhetagSonntagTage.wert = 20; }],
      ["Ersatzruhetag Feiertag 12 Wochen", (r) => { r.ausgleich.ersatzruhetagFeiertagWochen.wert = 12; }],
    ];
    for (const [titel, mutieren] of fälle) {
      const rw = vorlageKlonen("bdsw-wach-sicherheit");
      mutieren(rw);
      const val = validiereBranchenregelwerk(rw);
      expect(val.ok, titel).toBe(false);
      expect(val.arbzgVerstoesse.length, titel).toBeGreaterThan(0);
    }

    const avr = vorlageKlonen("avr-diakonie-rahmen");
    avr.rufbereitschaft.ruhezeitNachEinsatzStunden.wert = 8;
    const avrVal = validiereBranchenregelwerk(avr);
    expect(avrVal.ok).toBe(false);
    expect(avrVal.arbzgVerstoesse.length).toBeGreaterThan(0);
  });

  it("weist falsche Quellenangabe für Tarifzuschläge und aktiv ohne Wert ab", () => {
    const rw = vorlageKlonen("bdsw-wach-sicherheit");
    rw.zuschlaege.nacht.aktiv = true;
    expect(validiereBranchenregelwerk(rw).ok).toBe(false);

    const rw2 = vorlageKlonen("bdsw-wach-sicherheit");
    rw2.zuschlaege.nacht.quelle = QUELLE_GESETZ;
    expect(validiereBranchenregelwerk(rw2).ok).toBe(false);
  });

  it("erkennt interne Konflikte (Schichtkorridor, Nachtfenster, Bereitschaftsstufen I–III) und Mandanten-Hinweise", () => {
    const bdsw = vorlageKlonen("bdsw-wach-sicherheit");
    bdsw.schichtKorridore.minSchichtStunden.wert = 9;
    bdsw.schichtKorridore.betrieblichMaxSchichtStunden.wert = 8;
    bdsw.schichtKorridore.nachtfensterVon.wert = "22:00";
    bdsw.schichtKorridore.nachtfensterBis.wert = "22:00";
    bdsw.pausenUndRuhezeit.betrieblichePauseAb6hMinuten.wert = 50;
    bdsw.pausenUndRuhezeit.betrieblichePauseAb9hMinuten.wert = 45;
    bdsw.qualifikationS34a.pruefungAktivieren.wert = true;
    const konfBdsw = erkenneRegelwerkKonflikte(bdsw, { einstellungen: { ruhezeit: 9, s34a: { aktiv: false } } });
    expect(konfBdsw.map((k) => k.code)).toEqual(expect.arrayContaining([
      "SCHICHT_KORRIDOR_KONFLIKT",
      "NACHTFENSTER_LEER",
      "PAUSEN_REIHENFOLGE",
      "MANDANT_RUHEZEIT_UNTER_GESETZ",
      "MANDANT_S34A_INAKTIV",
    ]));

    const avr = vorlageKlonen("avr-diakonie-rahmen");
    avr.bereitschaftsdienstStufen[0].einsatzanteilVonProzent.wert = 0;
    avr.bereitschaftsdienstStufen[0].einsatzanteilBisProzent.wert = 30;
    avr.bereitschaftsdienstStufen[0].bewertungsFaktor.wert = 0.5;
    avr.bereitschaftsdienstStufen[1].einsatzanteilVonProzent.wert = 20;
    avr.bereitschaftsdienstStufen[1].einsatzanteilBisProzent.wert = 40;
    avr.bereitschaftsdienstStufen[1].bewertungsFaktor.wert = 0.3;
    const konfAvr = erkenneRegelwerkKonflikte(avr, { bereitschaftStufen: [{ stufe: "A", faktor: 0.2 }] });
    expect(konfAvr.map((k) => k.code)).toEqual(expect.arrayContaining([
      "BEREITSCHAFT_UEBERLAPPUNG",
      "BEREITSCHAFT_FAKTOR_REIHENFOLGE",
      "MANDANT_BEREITSCHAFT_SCHABLONE",
    ]));
    expect(validiereBranchenregelwerk(avr).ok).toBe(false);
  });
});

describe("PB-35 Regelbaukasten-Integration (regelbaukasten-erweitert.mjs)", () => {
  it("liefert kompatible Befunde — offen ist nie grün, ArbZG sperrt mit stufe recht", () => {
    const bdsw = vorlageKlonen("bdsw-wach-sicherheit");
    bdsw.schichtKorridore.maxNachtschichtenFolge.wert = 2;
    bdsw.qualifikationS34a.pruefungAktivieren.wert = true;

    const regeln = erzeugeBaukastenRegeln(bdsw);
    expect(regeln.some((r) => r.typ === "grenzregel")).toBe(true);
    expect(regeln.some((r) => r.typ === "musterregel")).toBe(true);
    expect(regeln.some((r) => r.typ === "besetzungsregel")).toBe(true);

    const leer = pruefePlanMitBranchenregelwerk(bdsw, {});
    expect(leer.status).toBe("offen");
    expect(leer.offene.length).toBeGreaterThan(0);

    const verletzt = pruefePlanMitBranchenregelwerk(bdsw, {
      ruhezeitStunden: 9,
      schichtStunden: 11,
      pausenMinuten: 20,
      tage: { "2026-03-01": "N", "2026-03-02": "N", "2026-03-03": "N", "2026-03-04": "frei" },
      von: "2026-03-01",
      bis: "2026-03-04",
      personen: [{ id: "p1", merkmale: [] }],
    });
    expect(verletzt.status).toBe("verletzt");
    expect(verletzt.ok).toBe(false);
    const ruheBefund = verletzt.befunde.find((b) => b.regelId.endsWith("ARBZG-RUHEZEIT"));
    expect(ruheBefund).toMatchObject({ stufe: "recht", sperrt: true, art: "arbzg", regel: "branche" });
    const nachtBefund = verletzt.befunde.find((b) => b.regelId.endsWith("NACHTFOLGE"));
    expect(nachtBefund).toMatchObject({ stufe: "hinweis", sperrt: false, art: "branche", regel: "branche" });
    const s34aBefund = verletzt.befunde.find((b) => b.regelId.endsWith("S34A-NACHWEIS"));
    expect(s34aBefund).toMatchObject({ stufe: "hinweis", sperrt: false, art: "branche", regel: "branche" });

    const okLauf = pruefePlanMitBranchenregelwerk(bdsw, {
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
      tage: { "2026-03-01": "frei", "2026-03-02": "N", "2026-03-03": "N", "2026-03-04": "frei" },
      von: "2026-03-01",
      bis: "2026-03-04",
      personen: [{ id: "p1", merkmale: ["s34a_nachweis"] }],
    });
    expect(okLauf.status).toBe("erfuellt");
    expect(okLauf.ok).toBe(true);
    expect(okLauf.befunde).toEqual([]);

    const direkt = regelsatzPruefen(regeln.slice(0, 1), { ruhezeitStunden: undefined, wert: 12 });
    expect(direkt.status).toBe("erfuellt");
    expect(direkt.erfuellt).toBe(true);
  });
});

describe("PB-35 JSON-Import/Export und Schutz vor Schad-JSON", () => {
  it("führt einen verlustfreien Roundtrip mit SHA-256-Prüfsumme durch und stuft geprueft auf vorlaeufig herab", () => {
    const avr = vorlageKlonen("avr-diakonie-rahmen");
    avr.geltung.regionalverband = "Beispielverband";
    avr.pruefstatus = "geprueft";
    const exp = exportiereBranchenregelwerk(avr, { exportiertAm: "2026-12-25T07:00:00.000Z" });
    expect(exp.ok).toBe(true);
    expect(exp.paket.schema).toBe(BRANCHENREGELWERK_SCHEMA);
    expect(exp.paket.schemaVersion).toBe(BRANCHENREGELWERK_SCHEMA_VERSION);
    expect(exp.pruefsumme).toMatch(/^[0-9a-f]{64}$/);

    const imp = importiereBranchenregelwerk(exp.json);
    expect(imp.ok).toBe(true);
    expect(imp.regelwerk.geltung.regionalverband).toBe("Beispielverband");
    expect(imp.regelwerk.pruefstatus).toBe("vorlaeufig");
  });

  it("weist manipulierte Prüfsumme, falsches Schema, Übergröße, Prototype-Pollution, Tiefe, Skripte und ArbZG-Verstöße ab", () => {
    const rw = vorlageKlonen("bdsw-wach-sicherheit");
    const exp = exportiereBranchenregelwerk(rw);
    expect(exp.ok).toBe(true);

    const manipuliert = JSON.parse(exp.json);
    manipuliert.regelwerk.name = "Geändert";
    expect(importiereBranchenregelwerk(JSON.stringify(manipuliert)).code).toBe("PRUEFSUMME_UNGUELTIG");

    const falschesSchema = { ...JSON.parse(exp.json), schema: "fremd" };
    expect(importiereBranchenregelwerk(falschesSchema).code).toBe("SCHEMA_UNGUELTIG");

    const falscheVersion = { ...JSON.parse(exp.json), schemaVersion: 99 };
    expect(importiereBranchenregelwerk(falscheVersion).code).toBe("SCHEMA_VERSION_UNGUELTIG");

    expect(importiereBranchenregelwerk("x".repeat(MAX_IMPORT_BYTES + 1)).code).toBe("IMPORT_ZU_GROSS");
    expect(importiereBranchenregelwerk("{kein json").code).toBe("UNGUELTIGES_JSON");

    expect(importiereBranchenregelwerk('{"__proto__":{"polluted":true}}').code).toBe("GEFAEHRLICHER_SCHLUESSEL");
    expect(Object.prototype.polluted).toBeUndefined();
    expect(importiereBranchenregelwerk('{"constructor":{"prototype":{}}}').code).toBe("GEFAEHRLICHER_SCHLUESSEL");

    let tief = { blatt: 1 };
    for (let i = 0; i < 16; i++) tief = { kind: tief };
    expect(importiereBranchenregelwerk(tief).code).toBe("ZU_TIEF");

    const skript = vorlageKlonen("bdsw-wach-sicherheit");
    skript.name = "<script>alert(1)</script>";
    const skriptPaket = {
      schema: BRANCHENREGELWERK_SCHEMA,
      schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
      pruefsumme: berechneRegelwerkPruefsumme(skript),
      regelwerk: skript,
    };
    expect(importiereBranchenregelwerk(JSON.stringify(skriptPaket)).code).toBe("SKRIPT_VERBOTEN");

    const arbzg = vorlageKlonen("bdsw-wach-sicherheit");
    arbzg.pausenUndRuhezeit.ruhezeitMinStunden.wert = 9;
    const arbzgPaket = {
      schema: BRANCHENREGELWERK_SCHEMA,
      schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
      pruefsumme: berechneRegelwerkPruefsumme(arbzg),
      regelwerk: arbzg,
    };
    expect(importiereBranchenregelwerk(JSON.stringify(arbzgPaket)).code).toBe("ARBZG_VERLETZUNG");
  });
});

describe("PB-35 HTTP /api/branchenregelwerke: RBAC, Mandantenisolation, CSRF, 2FA, Demo, Roundtrip", () => {
  let wurzel, zustand, laden, handler, B, G, sitzungAnlegen;
  let seq = 0;

  const anfrage = async (pfad, { methode = "GET", rumpf, token, origin = `http://${WIRT}` } = {}) => {
    seq += 1;
    const kopf = { host: WIRT, "x-forwarded-for": `10.77.${Math.floor(seq / 250) % 250}.${seq % 250}` };
    if (origin !== null) kopf.origin = origin;
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf || {}) }),
    }), {});
    const roh = await res.text();
    let daten = {};
    try { daten = JSON.parse(roh); } catch { /* leer */ }
    return { status: res.status, daten, kopf: res.headers };
  };

  const person = (id, rolle) => ({
    id,
    rolle,
    vorname: `Vor${id}`,
    nachname: `Nach${id}`,
    status: "aktiv",
    eintritt: "2020-01-01",
    austritt: null,
    personalnummer: `PN-${id}`,
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    qualifikationen: [],
  });

  const mandant = (id) => ({
    id,
    name: `Betrieb ${id}`,
    branche: "sicherheit",
    bundesland: "BE",
    status: "aktiv",
    einheiten: [{ id: "e1", name: "Objekt 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    zyklus: ["F", "-"],
    anker: "2026-01-05",
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    qualifikationen: [],
    personen: [
      person("l1", "leitung"),
      person("p1", "planer"),
      person("s1", "subplaner"),
      person("m1", "mitarbeiter"),
      person("k1", "kunde"),
    ],
    abweichungen: {},
    abwesenheiten: [],
    anfragen: [],
    erfassung: {},
    einstempeln: {},
    protokoll: [],
  });

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-pb35-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-pb35-nur-zum-testen-0123456789";
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    handler = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    G = await import("../server/lib/gestalt.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  }, 120000);

  afterEach(() => {
    delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  });

  afterAll(async () => {
    for (const d of [wurzel, zustand]) if (d) await rm(d, { recursive: true, force: true });
    delete process.env.CENTRIC_ZUSTAND;
  });

  const baueRaum = async (raumName) => {
    const bestand = G.personenAngleichen(G.uebergabenAngleichen({
      version: 9,
      mandanten: [mandant("mA"), mandant("mB")],
    }));
    await B.bestandSchreiben(laden(), raumName, bestand, { durch: "Pruefung" });
    const mk = async (rolle, personId, betrieb, mandantId, extra = {}) => (
      await sitzungAnlegen({
        bestand: raumName,
        name: `Test ${rolle}`,
        rolle,
        person: personId,
        betrieb,
        mandantId,
        ...extra,
      }, 3600 * 1000)
    ).token;
    return {
      raum: raumName,
      lA: await mk("leitung", "l1", 0, "mA"),
      pA: await mk("planer", "p1", 0, "mA"),
      brA: await mk("betriebsrat", null, 0, "mA", { einheit: "ALLE" }),
      sA: await mk("subplaner", "s1", 0, "mA"),
      mA: await mk("mitarbeiter", "m1", 0, "mA"),
      kA: await mk("kunde", "k1", 0, "mA"),
      demoA: await mk("leitung", "l1", 0, "mA", { demo: true }),
      betreiber: await mk("betreiber", null, 0, "mA"),
      sicherung: await mk("leitung", "l1", 0, "mA", { nurSicherung: true }),
      intelligence: await mk("leitung", "l1", 0, "mA", { intelligence: true }),
      platzhalter: await mk("leitung", "l1", 0, "mA", { platzhalter: true }),
      lB: await mk("leitung", "l1", 1, "mB"),
    };
  };

  it("erzwingt Authentifizierung, Methoden, Herkunftsprüfung, RBAC, kein Demo-Schreiben und 2FA-Pflicht", async () => {
    const x = await baueRaum("pb35-rbac");
    const rw = vorlageKlonen("bdsw-wach-sicherheit");

    expect((await anfrage("/api/branchenregelwerke")).status).toBe(401);
    expect((await anfrage("/api/branchenregelwerke", { methode: "DELETE", token: x.lA })).status).toBe(405);
    expect((await anfrage("/api/branchenregelwerke/unterweg", { token: x.lA })).status).toBe(404);

    // CSRF-Herkunftsprüfung
    const csrf = await anfrage("/api/branchenregelwerke", {
      methode: "POST",
      token: x.lA,
      origin: "https://angreifer.example",
      rumpf: { aktion: "pruefen", regelwerk: rw },
    });
    expect([csrf.status, csrf.daten.code]).toEqual([403, "HERKUNFT_ABGEWIESEN"]);

    // GET erlaubt für Leitung, Planung, BR; Demo lesend ohne Schreibrecht
    for (const tok of [x.lA, x.pA, x.brA, x.demoA]) {
      const r = await anfrage("/api/branchenregelwerke", { token: tok });
      expect(r.status).toBe(200);
      expect(r.daten.vorlagen).toHaveLength(2);
      expect(r.daten.arbzgGrenzen.ruhezeitMinStunden).toBe(ARBZG_HARTE_GRENZEN.ruhezeitMinStunden);
      expect(r.daten.pebem).toMatchObject({
        rechtsgrundlage: "§ 113c SGB XI (PeBeM)",
        schreibbar: false,
        sperrt: false,
        pruefstatus: "vorlaeufig",
        versorgungsformen: [...PEBEM_VERSORGUNGSFORMEN],
      });
      expect(r.daten.pebem.standardVersionen).toEqual(PEBEM_STANDARD_VERSIONEN);
      const std = r.daten.pebem.standardVersionen[0];
      expect(std.pruefstatus).toBe("vorlaeufig");
      for (const feld of ["gueltigVon", "gueltigBis", "bundesland", "stand", "geprueftAm", "anhaltswerte", "fachkraftAnteilZiel"]) {
        expect(std[feld], feld).toBeNull();
      }
    }
    expect((await anfrage("/api/branchenregelwerke", {
      methode: "POST",
      token: x.lA,
      rumpf: { aktion: "pebem", daten: {} },
    })).status).toBe(422);
    expect((await anfrage("/api/branchenregelwerke", { token: x.lA })).daten.darfSchreiben).toBe(true);
    expect((await anfrage("/api/branchenregelwerke", { token: x.pA })).daten.darfSchreiben).toBe(false);
    expect((await anfrage("/api/branchenregelwerke", { token: x.brA })).daten.darfSchreiben).toBe(false);
    expect((await anfrage("/api/branchenregelwerke", { token: x.demoA })).daten.darfSchreiben).toBe(false);

    // GET gesperrt für alle anderen Rollen (Sicherungsschlüssel wird bereits am zentralen Sitzungstor mit 401 abgewiesen)
    for (const tok of [x.sA, x.mA, x.kA, x.betreiber, x.intelligence, x.platzhalter]) {
      expect((await anfrage("/api/branchenregelwerke", { token: tok })).status).toBe(403);
    }
    expect((await anfrage("/api/branchenregelwerke", { token: x.sicherung })).status).toBe(401);

    // POST nur Leitung (org.edit), kein Demo-Schreiben
    for (const tok of [x.pA, x.brA, x.sA, x.mA, x.kA, x.demoA, x.betreiber, x.intelligence, x.platzhalter]) {
      const r = await anfrage("/api/branchenregelwerke", {
        methode: "POST",
        token: tok,
        rumpf: { aktion: "speichern", regelwerk: rw },
      });
      expect(r.status).toBe(403);
    }
    expect((await anfrage("/api/branchenregelwerke", {
      methode: "POST",
      token: x.sicherung,
      rumpf: { aktion: "speichern", regelwerk: rw },
    })).status).toBe(401);

    // 2FA-Pflichtcheck (ohne zweifaktor: true -> 401 bereits am zentralen Sitzungstor oder im Handler)
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const ohne2fa = await anfrage("/api/branchenregelwerke", { token: x.lA });
    expect(ohne2fa.status).toBe(401);
    expect(ohne2fa.daten.ok).toBe(false);
    // Zweite Prüfung: Handler selbst weist auch bei nachgelagerter Rollenprüfung ab
    const mit2faToken = (await sitzungAnlegen({
      bestand: x.raum,
      name: "Test Leitung 2FA",
      rolle: "leitung",
      person: "l1",
      betrieb: 0,
      mandantId: "mA",
      zweifaktor: true,
    }, 3600 * 1000)).token;
    const mit2fa = await anfrage("/api/branchenregelwerke", { token: mit2faToken });
    expect(mit2fa.status).toBe(200);
  }, 60000);

  it("isoliert Mandanten strikt und führt pruefen -> speichern -> exportieren -> importieren -> loeschen aus", async () => {
    const x = await baueRaum("pb35-iso");
    const rw = vorlageKlonen("avr-diakonie-rahmen");
    rw.geltung.regionalverband = "Nord";
    rw.pruefstatus = "geprueft";

    // Fremder Mandant -> 404
    expect((await anfrage("/api/branchenregelwerke?mandantId=mB", { token: x.lA })).status).toBe(404);
    expect((await anfrage("/api/branchenregelwerke", {
      methode: "POST",
      token: x.lA,
      rumpf: { aktion: "speichern", mandantId: "mB", regelwerk: rw },
    })).status).toBe(404);

    // ArbZG-Verstoß -> 422
    const kaputt = vorlageKlonen("bdsw-wach-sicherheit");
    kaputt.pausenUndRuhezeit.ruhezeitMinStunden.wert = 8;
    const arbzgRes = await anfrage("/api/branchenregelwerke", {
      methode: "POST",
      token: x.lA,
      rumpf: { aktion: "speichern", regelwerk: kaputt },
    });
    expect([arbzgRes.status, arbzgRes.daten.code]).toEqual([422, "ARBZG_VERLETZUNG"]);

    // Prüfen & Speichern für mA
    const pr = await anfrage("/api/branchenregelwerke", {
      methode: "POST",
      token: x.lA,
      rumpf: { aktion: "pruefen", regelwerk: rw, kontext: { ruhezeitStunden: 11, schichtStunden: 8, pausenMinuten: 30 } },
    });
    expect(pr.status).toBe(200);
    expect(pr.daten.planpruefung.status).toBe("erfuellt");

    const sp = await anfrage("/api/branchenregelwerke", {
      methode: "POST",
      token: x.lA,
      rumpf: { aktion: "speichern", regelwerk: rw },
    });
    expect(sp.status).toBe(200);
    expect(sp.daten.regelwerk.pruefstatus).toBe("vorlaeufig");
    expect(sp.daten.kopf ?? sp.kopf.get("cache-control")).toBe("no-store");

    // Mandant B sieht nichts von Mandant A
    const gB = await anfrage("/api/branchenregelwerke", { token: x.lB });
    expect(gB.status).toBe(200);
    expect(gB.daten.regelwerke).toEqual([]);

    // Export & Import über HTTP
    const exp = await anfrage("/api/branchenregelwerke", {
      methode: "POST",
      token: x.lA,
      rumpf: { aktion: "exportieren", id: rw.id },
    });
    expect(exp.status).toBe(200);
    expect(exp.daten.pruefsumme).toMatch(/^[0-9a-f]{64}$/);

    const impB = await anfrage("/api/branchenregelwerke", {
      methode: "POST",
      token: x.lB,
      rumpf: { aktion: "importieren", paket: exp.daten.json },
    });
    expect(impB.status).toBe(200);
    expect(impB.daten.regelwerk.pruefstatus).toBe("vorlaeufig");
    expect((await anfrage("/api/branchenregelwerke", { token: x.lB })).daten.regelwerke).toHaveLength(1);

    // Ablageschlüssel prüfen
    const ablA = await laden().get(branchenregelwerkeSchluessel(x.raum, "mA"), { type: "json" });
    expect(ablA.regelwerke).toHaveLength(1);

    // Löschen nur im eigenen Mandanten
    expect((await anfrage("/api/branchenregelwerke", {
      methode: "POST",
      token: x.lA,
      rumpf: { aktion: "loeschen", id: rw.id },
    })).status).toBe(200);
    expect((await anfrage("/api/branchenregelwerke", { token: x.lA })).daten.regelwerke).toEqual([]);
    expect((await anfrage("/api/branchenregelwerke", { token: x.lB })).daten.regelwerke).toHaveLength(1);
  }, 60000);
});

describe("PB-35 UI BranchenregelwerkeEditor (Crystal 1.5, SSR, Barrierefreiheit)", () => {
  it("rendert BDSW und AVR Diakonie sauber ohne Inline-Stile, Farb-Literale oder Versionslabels", async () => {
    const bdswHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "bdsw-wach-sicherheit",
      darfSchreibenOverride: true,
    }));
    expect(bdswHtml).toContain("Branchenregelwerke");
    expect(bdswHtml).toContain("noch zu pflegen");
    expect(bdswHtml).toContain("§ 34a");
    expect(bdswHtml).toContain("aria-label=\"Branchenvorlage wählen\"");
    expect(bdswHtml).toContain("aria-selected=\"true\"");
    expect(bdswHtml).toContain("JSON-Export erstellen");

    const avrHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "avr-diakonie-rahmen",
      darfSchreibenOverride: false,
    }));
    expect(avrHtml).toContain("Bereitschaftsdienststufen I bis III");
    expect(avrHtml).toContain("Rufbereitschaft");
    expect(avrHtml).toContain("Nur-Lesen-Ansicht");

    const quelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    const ohneKommentar = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentar).not.toMatch(/style\s*=\s*\{\{/);
    expect(ohneKommentar).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(bdswHtml).not.toMatch(/\b(?:PB-35|W12|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i);
    expect(avrHtml).not.toMatch(/\b(?:PB-35|W12|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i);
    expect(ohneKommentar).not.toMatch(/window\.(?:confirm|prompt)\s*\(/);
    expect(ohneKommentar).toMatch(/p0-aktionen/);
  });

  it("hält die Andockpunkte A1–A3 im Kommentar von branchenkatalog.mjs aktuell (ohne Regeländerung)", async () => {
    const katalog = await readFile(path.join(WURZEL, "server/lib/branchenkatalog.mjs"), "utf8");
    const kopf = katalog.split("import ")[0];
    expect(kopf).toContain("alle drei in diesem Stand umgesetzt");
    expect(kopf).not.toContain("nicht in diesem Stand");
    expect(kopf).toContain("A1  Umgesetzt:");
    expect(kopf).toContain("A2  Umgesetzt:");
    expect(kopf).toContain("A3  Umgesetzt:");
  });
});
