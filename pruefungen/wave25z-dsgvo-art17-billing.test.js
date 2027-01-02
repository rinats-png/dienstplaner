/* ==========================================================================
   Wave 25Z — Art. 17 DSGVO (`istEingefroren.nm`) & Billing (`tarifWechseln`)
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { abschliessen, abschlussAusGespeichert, abgewiesenVermerken } from "../server/lib/monatsabschluss.mjs";
import { faelligePersonen, vorschau, raeumen, anonymisiere } from "../server/lib/aufbewahrung.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_2027, TARIFWECHSEL_CODE, tarifImMonat, tarifWechseln } from "../server/lib/preise.mjs";
import { mandantGrenzpruefung } from "../server/funktionen/grosskunden.mjs";
import { Preisgestaltung } from "../src/ansichten/preisgestaltung.jsx";
import { buchungRechnen } from "../server/lib/selbstbuchung.mjs";
import { TarifwechselFormular } from "../src/ansichten/betreibermandanten.jsx";
import { betreiberSicht, demobestand } from "../src/lib/fachlogik.js";

const WER_L = { personId: "l1", name: "Leitung", rolle: "leitung" };
const JETZT = new Date("2026-11-05T09:00:00.000Z");

const betriebMitFreeze = () => {
  const b = {
    id: "m1",
    name: "Haus Test",
    einheiten: [{ id: "e1", name: "Station A" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
    zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] },
    anker: "2026-01-05",
    einstellungen: {},
    personen: [
      { id: "l1", vorname: "Lena", nachname: "Leitung", personalnummer: "L-1", rolle: "leitung", bereich: "ALLE", status: "aktiv" },
      { id: "p-1234", vorname: "Erika", nachname: "Musterfrau", personalnummer: "PN-4711", rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "p-5678", vorname: "Max", nachname: "Beispiel", personalnummer: "PN-9999", rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ],
    abweichungen: {},
    einstempeln: {},
    erfassung: {
      "p-1234|2026-10-28": { start: "06:00", ende: "14:00", bestaetigt: true },
      "p-5678|2026-10-28": { start: "06:00", ende: "14:00", bestaetigt: true },
    },
    abwesenheiten: [],
    nachrichten: [],
    anfragen: [],
    bestaetigungen: [],
  };
  const r = abschliessen(b, { monat: "2026-10" }, WER_L, JETZT, "ma-1", "2026-11-05");
  if ("status" in r) throw new Error(r.grund);
  return r.mandant;
};

describe("Art. 17 DSGVO: istEingefroren.nm bei Einzelanonymisierung / Löschung", () => {
  it("abschlussAusGespeichert bereinigt nm anonymisierter (auch mit Restfeldern) und entfernter Personen, lässt aktive unberührt", () => {
    const alt = abgewiesenVermerken(betriebMitFreeze(), "2026-10", {
      personId: "p-1234", datum: "2026-10-30", art: "start", zeit: "06:00",
      zeitAm: "2026-10-30T05:00:00.000Z", offline: true, ereignis: "ev-1", am: JETZT.toISOString(),
    });
    expect(alt.istEingefroren["p-1234|2026-10"].nm).toEqual(["PN-4711", "Musterfrau", "Erika"]);
    expect(alt.istEingefroren["p-5678|2026-10"].nm).toEqual(["PN-9999", "Beispiel", "Max"]);

    /* p-1234 mit anonym: true (trotz mitgeschickter Klartextfelder) und p-5678 komplett entfernt */
    const neu = {
      ...alt,
      personen: [
        alt.personen[0],
        { ...alt.personen[1], anonym: true },
      ],
    };
    const bereinigt = abschlussAusGespeichert(alt, neu);
    expect(bereinigt.istEingefroren["p-1234|2026-10"].nm).toEqual(["p-1234", "Ausgeschieden 1234", ""]);
    expect(bereinigt.istEingefroren["p-5678|2026-10"].nm).toEqual(["p-5678", "Ausgeschieden 5678", ""]);
    expect(bereinigt.istEingefroren["l1|2026-10"].nm).toEqual(["L-1", "Leitung", "Lena"]);
    expect(bereinigt.istEingefroren["*|2026-10"]).toBe(alt.istEingefroren["*|2026-10"]);
    expect(JSON.stringify(bereinigt.istEingefroren)).not.toMatch(/PN-4711|Musterfrau|Erika|PN-9999|Beispiel|Max/);
    expect(bereinigt.monatsabschluss["2026-10"].abgewiesen).toBeUndefined();

    /* Idempotenz: ohne weitere Änderung bleibt die Referenz gleich */
    expect(abschlussAusGespeichert(bereinigt, neu).istEingefroren).toBe(bereinigt.istEingefroren);
  });

  it("zusammenfuehren (PUT /api/bestand durch Leitung) bereinigt istEingefroren.nm bei Anonymisierung und Löschung", () => {
    const m = betriebMitFreeze();
    const alt = { version: 9, mandanten: [m] };
    const neuM = JSON.parse(JSON.stringify(m));
    neuM.personen = [
      neuM.personen[0],
      anonymisiere(neuM.personen[1]),
    ];
    const ergebnis = zusammenfuehren(alt, { version: 9, mandanten: [neuM] }, { rolle: "leitung", person: "l1", betrieb: 0 });
    expect(ergebnis.verweigert).toBeUndefined();
    const ist = ergebnis.mandanten[0].istEingefroren;
    expect(ist["p-1234|2026-10"].nm).toEqual(["p-1234", "Ausgeschieden 1234", ""]);
    expect(ist["p-5678|2026-10"].nm).toEqual(["p-5678", "Ausgeschieden 5678", ""]);
    expect(ist["l1|2026-10"].nm).toEqual(["L-1", "Leitung", "Lena"]);
  });

  it("aufbewahrung: bereits anonymisierte Person mit verbliebenem Klartext-nm im Freeze bleibt fällig bis bereinigt (ohne ownKeys auf istEingefroren)", () => {
    const m = betriebMitFreeze();
    const altAnonym = {
      ...m,
      personen: m.personen.map((p) => (p.id === "p-1234" ? { ...anonymisiere(p), austritt: "2020-01-15" } : p)),
    };
    /* Vorschau und faelligePersonen melden p-1234 wegen Rest-PII in istEingefroren["p-1234|2026-10"].nm */
    expect(faelligePersonen(altAnonym, "2026-11-05").map((p) => p.id)).toEqual(["p-1234"]);
    expect(vorschau(altAnonym, "2026-11-05").personen.map((p) => p.id)).toEqual(["p-1234"]);

    /* Kein ownKeys-Durchlauf auf istEingefroren */
    let ownKeysAufrufe = 0;
    const istProxy = new Proxy(altAnonym.istEingefroren, {
      ownKeys: (t) => { ownKeysAufrufe++; return Reflect.ownKeys(t); },
    });
    expect(faelligePersonen({ ...altAnonym, istEingefroren: istProxy }, "2026-11-05").map((p) => p.id)).toEqual(["p-1234"]);
    expect(ownKeysAufrufe).toBe(0);

    /* Löschlauf bereinigt nm; danach ist p-1234 nicht mehr fällig */
    const { mandant } = raeumen(altAnonym, "2026-11-05");
    expect(mandant.istEingefroren["p-1234|2026-10"].nm).toEqual(["p-1234", "Ausgeschieden 1234", ""]);
    expect(faelligePersonen(mandant, "2026-11-05")).toEqual([]);
  });
});

describe("Billing: tarifWechseln überschreibt m.tarif nicht vor Wirkungsbeginn", () => {
  afterEach(() => { vi.useRealTimers(); });

  const vertrag = (extra = {}) => ({
    id: "m-tarif",
    name: "Haus Tarif",
    status: "aktiv",
    tarif: "pro",
    pakete: [],
    paketZustimmungen: [],
    preisversion: AKTUELLE_PREISVERSION,
    preisversionZustimmungen: [],
    personen: [],
    standorte: [{ id: "s1" }],
    einheiten: [{ id: "e1", standortId: "s1" }],
    ...extra,
  });

  it("lässt m.tarif bei künftigem Wirkungsbeginn auf dem laufenden Tarif und führt den nächsten Wechsel ab tarifImMonat aus", () => {
    const m0 = vertrag();
    const w1 = tarifWechseln(m0, { zu: "basis", zustimmung: "AZ-25Z-1", ab: "2027-03" }, { heute: "2026-12-26", von: "Betreiber" });
    expect(w1.ok).toBe(true);
    if (!w1.ok) return;
    expect(w1.felder.tarif).toBe("pro");
    expect(w1.felder.tarifVerlauf).toEqual([
      expect.objectContaining({ ab: "2027-03", von_tarif: "pro", zu_tarif: "basis", datum: "2026-12-26" }),
    ]);

    const m1 = { ...m0, ...w1.felder };
    expect(tarifImMonat(m1, "2026-12")).toBe("pro");
    expect(tarifImMonat(m1, "2027-02")).toBe("pro");
    expect(tarifImMonat(m1, "2027-03")).toBe("basis");

    /* Ab 2027-03 gilt basis als laufender Tarif (obwohl m1.tarif noch pro ist): basis -> basis abweisen, basis -> pro erlauben */
    expect(tarifWechseln(m1, { zu: "basis", zustimmung: "AZ-25Z-2" }, { heute: "2027-03-05", von: "Betreiber" }))
      .toMatchObject({ ok: false, status: 422, code: TARIFWECHSEL_CODE.UNVERAENDERT });

    const w2 = tarifWechseln(m1, { zu: "pro", zustimmung: "AZ-25Z-3" }, { heute: "2027-03-05", von: "Betreiber" });
    expect(w2.ok).toBe(true);
    if (!w2.ok) return;
    expect(w2.felder.tarif).toBe("basis");
    expect(w2.felder.tarifVerlauf[1]).toMatchObject({ ab: "2027-04", von_tarif: "basis", zu_tarif: "pro" });

    const m2 = { ...m1, ...w2.felder };
    expect(tarifImMonat(m2, "2027-03")).toBe("basis");
    expect(tarifImMonat(m2, "2027-04")).toBe("pro");
  });

  it("buchungRechnen (selbstbuchung) setzt Upgrades sofort ab dem laufenden Monat (BE28) und rechnet ehrlich vor/nachher", () => {
    const m0 = vertrag({ tarif: "basis" });
    const r = buchungRechnen(m0, { bereich: "tarif", zu: "pro" }, { heute: "2026-12-26", von: "Lena Leitung", tarifwechsel: true });
    expect(r.ok).toBe(true);
    expect(r.felder.tarif).toBe("pro");
    expect(r.von).toBe("basis");
    expect(r.zu).toBe("pro");
    expect(r.ab).toBe("2026-12");
    expect(r.preisNeu).toBeGreaterThan(r.preisAlt);
    expect(tarifImMonat({ ...m0, ...r.felder }, "2026-12")).toBe("pro");
    expect(tarifImMonat({ ...m0, ...r.felder }, "2027-01")).toBe("pro");
  });

  it("TarifwechselFormular zeigt den vorgemerkten Zieltarif statt des unveränderten laufenden Tarifs", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-26T10:00:00Z"));
    const s = {
      ...betreiberSicht(demobestand(), demobestand().mandanten[0]),
      tarif: "pro",
      tarifVerlauf: [{ ab: "2027-02", von_tarif: "pro", zu_tarif: "basis", datum: "2026-12-26", von: "Betreiber", zustimmung: "AZ-25Z" }],
    };
    const html = renderToStaticMarkup(h(TarifwechselFormular, { s, akt: {} }));
    expect(html).toContain("Basis ab 2027-02");
    expect(html).not.toContain("Business ab 2027-02");
  });

  it("REV-15I #1: Upgrade nach wirksamer Herabstufung unter Jahresvorauszahlung wird nicht als Herabstufung blockiert", () => {
    const m0 = vertrag({
      tarif: "enterprise",
      preisgestaltung: { jahresvorauszahlung: { ab: "2026-12-01" } },
    });
    const w = tarifWechseln(m0, { zu: "basis", zustimmung: "AZ-REV15I-1", ab: "2027-01" }, { heute: "2026-12-26", von: "Betreiber" });
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    const m1 = { ...m0, ...w.felder };
    expect(m1.tarif).toBe("enterprise");
    expect(tarifImMonat(m1, "2027-02")).toBe("basis");

    const r = buchungRechnen(m1, { bereich: "tarif", zu: "pro" }, { heute: "2027-02-05", von: "Lena Leitung", tarifwechsel: true });
    expect(r).toMatchObject({ ok: true, von: "basis", zu: "pro", ab: "2027-03" });

    /* Gegenprobe: eine tatsächliche weitere Herabstufung (pro -> basis) bleibt unter Jahresvorauszahlung gesperrt */
    const mPro = {
      ...m0,
      tarifVerlauf: [{ ab: "2027-01", von_tarif: "enterprise", zu_tarif: "pro", datum: "2026-12-26", von: "Betreiber", zustimmung: "AZ-REV15I-2" }],
    };
    const block = buchungRechnen(mPro, { bereich: "tarif", zu: "basis" }, { heute: "2027-02-05", von: "Lena Leitung", tarifwechsel: true });
    expect(block).toMatchObject({ ok: false, status: 409, code: "BETREIBERFREIGABE" });
  });

  it("mandantGrenzpruefung und Preisgestaltung lesen tarifImMonat statt direkt m.tarif", () => {
    const personen520 = Array.from({ length: 520 }, (_, i) => ({ id: `p-${i}`, rolle: "mitarbeiter", status: "aktiv" }));
    const mRunter = {
      ...vertrag({ tarif: "corporate", preisversion: PREISVERSION_2027 }),
      personen: personen520,
      tarifVerlauf: [{ ab: "2027-01", von_tarif: "corporate", zu_tarif: "enterprise", datum: "2026-12-26", von: "Betreiber", zustimmung: "AZ-GK-1" }],
    };
    expect(mandantGrenzpruefung(mRunter, "2026-12-26").maUeberschritten).toBe(false);
    expect(mandantGrenzpruefung(mRunter, "2027-02-01").maUeberschritten).toBe(true);

    const mHoch = {
      ...vertrag({ tarif: "enterprise", preisversion: PREISVERSION_2027 }),
      personen: personen520,
      tarifVerlauf: [{ ab: "2027-01", von_tarif: "enterprise", zu_tarif: "corporate", datum: "2026-12-26", von: "Betreiber", zustimmung: "AZ-GK-2" }],
    };
    expect(mandantGrenzpruefung(mHoch, "2026-12-26").maUeberschritten).toBe(true);
    expect(mandantGrenzpruefung(mHoch, "2027-02-01").maUeberschritten).toBe(false);

    vi.useFakeTimers({ toFake: ["Date"] });
    const preisDummy = {
      tarifwert: 299,
      brutto: 0, netto: 0, gesamt: 0, rabatt: 0,
      gestaltung: { herkunft: "tarif", abweichung: 0, effektiverPreis: 0, gratis: false, ausgesetzt: false },
    };
    const mPg = {
      ...vertrag({ tarif: "enterprise" }),
      tarifVerlauf: [{ ab: "2027-01", von_tarif: "enterprise", zu_tarif: "basis", datum: "2026-12-26", von: "Betreiber", zustimmung: "AZ-PG-1" }],
    };
    vi.setSystemTime(new Date("2026-12-26T10:00:00Z"));
    expect(renderToStaticMarkup(h(Preisgestaltung, { m: mPg, p: preisDummy, akt: { setzeGestaltung: () => {} } }))).toContain("Inklusivpakete (Enterprise");
    vi.setSystemTime(new Date("2027-02-05T10:00:00Z"));
    expect(renderToStaticMarkup(h(Preisgestaltung, { m: mPg, p: preisDummy, akt: { setzeGestaltung: () => {} } }))).not.toContain("Inklusivpakete (Enterprise");
  });
});
