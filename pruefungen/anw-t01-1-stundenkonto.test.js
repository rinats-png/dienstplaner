/* ==========================================================================
   Anwenderabnahme ANW-T01-1: Das Stundenkonto zeigte erfundene Minusstunden.
   - kein Kontobeginn (Einführung im Dezember: Soll ab Januar ohne Ist),
   - künftige Tage des laufenden Monats als Soll ohne Ist (für Beschäftigte ohne Entwurfstage erst recht).
   Seither: stundenkonto rechnet ab dem Kontobeginn (einstellungen.kontobeginn, sonst 1. Januar) bis heute;
   kontoPrognose (Planung) bis zum Monatsende. Abgeschlossene Monate bleiben unverändert; der Abschluss hält den
   Teilmonat ab dem Kontobeginn fest (ka) und markiert Monate davor (vk, kein Konto, kein Prüffall).
   Schreibweg: nur org.edit, nach dem letzten abgeschlossenen Monat, Wann/Wer vom Server.
   Uhr: mitTagesdatum (fest), keine echte Zeit.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { stundenkonto, kontoPrognose, kontoZeitraum, sollStunden } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { istEinfrieren, sollZeitraum, datevHinweise } from "../server/lib/isteinfrieren.mjs";
import { kontobeginnZusammen, kontobeginnProtokollZeilen, zusammenfuehren } from "../server/lib/rechte.mjs";
import { abschliessen, wiederoeffnen } from "../server/lib/monatsabschluss.mjs";
import { kontobeginnVerwerfen, kontobasis } from "../server/lib/stundenkonto-beginn.mjs";
import { readFileSync } from "node:fs";
import { kontoAb } from "../server/lib/stundenkonto-beginn.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { kontoStandText, kontoVerlaufImJahr } from "../src/lib/kontostand.js";

const HEUTE = "2026-12-08";   // Dienstag
const person = (id, extra = {}) => ({ id, vorname: "V", nachname: `N-${id}`, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
  eintritt: "2020-01-01", austritt: null, wochenstunden: 40, stundenuebertrag: 0, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (einst = {}, abweichungen = {}, personen = [person("a1")]) => ({ id: "m1", name: "Haus", branche: "pflege",
  bundesland: "BE", status: "aktiv", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, ...einst },
  personen, abweichungen, erfassung: {}, einstempeln: {}, wuensche: [], anfragen: [], nachrichten: [], abwesenheiten: [],
  freigaben: {}, bestaetigungen: [], protokoll: [] });
const am = (f) => mitTagesdatum(HEUTE, f);
const r1 = (x) => Math.round(x * 10) / 10;
const plan = (tage) => Object.fromEntries(tage.map((d) => [`a1|${d}`, "F"]));

describe("ANW-T01-1 Stand bis heute, ab Kontobeginn", () => {
  it("ohne Kontobeginn: ab 1. Januar, aber nur bis heute — künftige Tage zählen nicht als Soll", () => am(() => {
    const m = betrieb();
    const p = m.personen[0];
    let soll = 0;
    for (let i = 1; i <= 11; i++) soll += sollStunden(m, p, `2026-${String(i).padStart(2, "0")}`);
    soll += sollZeitraum(m, p, "2026-12-01", HEUTE);
    expect(stundenkonto(m, p, "2026-12")).toBe(r1(-soll));
    /* Die Prognose rechnet den ganzen Dezember (so rechnete die Anzeige bisher). */
    expect(kontoPrognose(m, p, "2026-12")).toBe(r1(-(soll - sollZeitraum(m, p, "2026-12-01", HEUTE) + sollStunden(m, p, "2026-12"))));
    expect(kontoZeitraum(m, p, "2026-12")).toMatchObject({ ab: "2026-01-01", bis: HEUTE, kontobeginn: null, begonnen: true });
    expect(kontoStandText(m, p, "2026-12")).toBe("Stand 08.12.2026 · gerechnet ab 01.01.2026 (Jahresbeginn, kein Kontobeginn festgelegt)");
  }));

  it("Kontobeginn 07.12. (Einführung): zwei Dienste à 7,5 h gegen zwei Tage Soll — −1,0 h statt über −1800 h", () => am(() => {
    const m = betrieb({ kontobeginn: "2026-12-07" }, plan(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]));
    const p = m.personen[0];
    expect(stundenkonto(m, p, "2026-12")).toBe(-1);
    /* Vor dem Kontobeginn gibt es kein Konto. */
    expect(stundenkonto(m, p, "2026-11")).toBe(null);
    expect(kontoZeitraum(m, p, "2026-11").begonnen).toBe(false);
    /* Prognose zum Monatsende: vier Dienste gegen das Soll ab dem Kontobeginn. */
    expect(kontoPrognose(m, p, "2026-12")).toBe(r1(30 - sollZeitraum(m, p, "2026-12-07", "2026-12-31")));
    expect(kontoStandText(m, p, "2026-12")).toBe("Stand 08.12.2026 · gerechnet ab 07.12.2026 (Kontobeginn)");
    expect(kontoStandText(m, p, "2026-11")).toBe("Das Stundenkonto beginnt am 07.12.2026");
  }));

  it("künftige (auch nicht freigegebene, der Person verborgene) Dienste ändern den Stand nicht", () => am(() => {
    const a = betrieb({ kontobeginn: "2026-12-01" }, plan(["2026-12-01", "2026-12-02"]));
    const b = betrieb({ kontobeginn: "2026-12-01" }, plan(["2026-12-01", "2026-12-02", "2026-12-14", "2026-12-15", "2026-12-16"]));
    expect(stundenkonto(a, a.personen[0], "2026-12")).toBe(stundenkonto(b, b.personen[0], "2026-12"));
    expect(kontoPrognose(b, b.personen[0], "2026-12")).not.toBe(kontoPrognose(a, a.personen[0], "2026-12"));
  }));

  it("Eintritt nach dem Kontobeginn: Soll erst ab Eintritt, die Anzeige nennt den Eintritt", () => am(() => {
    const m = betrieb({ kontobeginn: "2026-12-01" }, plan(["2026-12-08"]),
      [person("a1", { eintritt: "2026-12-08", zugehoerigkeit: [{ ab: "2026-12-08", einheitId: "e1" }] })]);
    const p = m.personen[0];
    expect(stundenkonto(m, p, "2026-12")).toBe(-0.5);
    expect(kontoStandText(m, p, "2026-12")).toBe("Stand 08.12.2026 · gerechnet ab 08.12.2026 (Eintritt)");
  }));

  it("Kontobeginn in einem späteren Jahr: im Jahr davor kein Konto; im Jahr danach wie bisher ab 1. Januar", () => {
    const m = betrieb({ kontobeginn: "2027-02-01" });
    expect(kontoAb(m, 2026)).toBe("2027-02-01");
    expect(kontoAb(m, 2027)).toBe("2027-02-01");
    expect(kontoAb(m, 2028)).toBe("2028-01-01");
    expect(am(() => stundenkonto(m, m.personen[0], "2026-12"))).toBe(null);
    expect(kontoAb(betrieb({ kontobeginn: "2026-02-31" }), 2026)).toBe("2026-01-01");   // kein Kalendertag: wie ohne
  });

  it("Verlauf für Linie und Trend: nur Monate mit Konto im Jahr des letzten", () => {
    expect(kontoVerlaufImJahr([{ ym: "2026-11", kto: null }, { ym: "2026-12", kto: -1 }, { ym: "2027-01", kto: 2 }, { ym: "2027-02", kto: 3 }]))
      .toEqual([{ ym: "2027-01", kto: 2 }, { ym: "2027-02", kto: 3 }]);
  });
});

describe("ANW-T01-1 Monatsabschluss: Teilmonat ab Kontobeginn, Monate davor ohne Konto", () => {
  const zu = (m, ...monate) => {
    let x = m;
    for (const mon of monate)
      x = { ...x, monatsabschluss: { ...(x.monatsabschluss || {}), [mon]: { abgeschlossen: true } },
        istEingefroren: { ...(x.istEingefroren || {}), ...istEinfrieren(x, mon) } };
    return x;
  };

  it("ohne Kontobeginn: Konto zum Abschluss wie bisher (Übertrag + Σ Ist − Soll ab Januar), kein ka/vk", () => {
    const m = betrieb({}, plan(["2026-10-01", "2026-10-02"]));
    const p = m.personen[0];
    const okt = zu(m, "2026-10");
    const e = okt.istEingefroren["a1|2026-10"];
    let soll = 0; for (let i = 1; i <= 10; i++) soll += sollStunden(m, p, `2026-${String(i).padStart(2, "0")}`);
    expect(e.k).toBe(r1(15 - soll));
    expect(e.ka).toBeUndefined();
    expect(e.vk).toBeUndefined();
  });

  it("Kontobeginn 15.10.: September ohne Konto (vk, kein Prüffall), Oktober nur ab dem 15. (ka), November baut darauf auf", () => {
    const m = betrieb({ kontobeginn: "2026-10-15" }, plan(["2026-09-01", "2026-10-01", "2026-10-15", "2026-10-16", "2026-11-02"]));
    const p = m.personen[0];
    const x = zu(m, "2026-09", "2026-10");
    const sep = x.istEingefroren["a1|2026-09"], okt = x.istEingefroren["a1|2026-10"];
    expect(sep.k).toBe(null);
    expect(sep.vk).toBe("2026-10-15");
    expect(datevHinweise(x, "2026-09").kontoFehlt).toEqual([]);
    const sollTeil = sollZeitraum(m, p, "2026-10-15", "2026-10-31");
    expect(okt.ka).toEqual({ ab: "2026-10-15", ig: 15, s: sollTeil });
    expect(okt.k).toBe(r1(15 - sollTeil));
    /* Anzeige: abgeschlossene Monate unverändert aus dem Freeze; November = Oktober-Teil + November bis heute. */
    mitTagesdatum("2026-11-03", () => {
      expect(stundenkonto(x, p, "2026-10")).toBe(okt.k);
      expect(stundenkonto(x, p, "2026-09")).toBe(null);
      expect(stundenkonto(x, p, "2026-11")).toBe(r1(15 - sollTeil + 7.5 - sollZeitraum(m, p, "2026-11-01", "2026-11-03")));
    });
    /* Der spätere Abschluss des Novembers rechnet mit dem festgehaltenen Oktober-Teil. */
    const nov = zu(x, "2026-11").istEingefroren["a1|2026-11"];
    expect(nov.k).toBe(r1(15 - sollTeil + 7.5 - sollStunden(m, p, "2026-11")));
  });

  it("Lohnart Mehrarbeit als Zuwachs: vor dem Kontobeginn keiner, im Beginnmonat nur der Teil", () => {
    const la = { mehrarbeit: { nr: "200", text: "Mehrarbeit", form: "zuwachs" } };
    const m = { ...betrieb({ kontobeginn: "2026-10-15" }, plan(["2026-10-15"])), lohnarten: la };
    const x = istEinfrieren(m, "2026-09"), y = istEinfrieren(m, "2026-10");
    expect(x["a1|2026-09"].kz).toBe(null);
    expect(y["a1|2026-10"].kz).toBe(Math.round((7.5 - sollZeitraum(m, m.personen[0], "2026-10-15", "2026-10-31")) * 100) / 100);
    const zu9 = { ...m, monatsabschluss: { "2026-09": { abgeschlossen: true } }, istEingefroren: x };
    expect(datevHinweise(zu9, "2026-09").zuwachsFehlt).toEqual([]);
  });
});

describe("ANW-T01-1 Schreibweg Kontobeginn (serverseitig)", () => {
  const LEITUNG = { rolle: "leitung", person: "l1", betrieb: 0 };
  const PLANUNG = { rolle: "planer", person: "p1", betrieb: 0 };
  const mit = (einst, extra = {}) => ({ ...betrieb(einst), ...extra });

  it("Leitung setzt einen Tag; Wann/Wer vom Server, mitgeschickte Werte zählen nicht", () => {
    const r = kontobeginnZusammen(mit({}), mit({ kontobeginn: "2026-12-07", kontobeginnGeaendertAm: "1999-01-01", kontobeginnGeaendertVon: "x" }),
      LEITUNG, "leitung");
    expect(r.grund).toBeUndefined();
    expect(r.mandant.einstellungen.kontobeginn).toBe("2026-12-07");
    expect(r.mandant.einstellungen.kontobeginnGeaendertVon).toBe("l1");
    expect(r.mandant.einstellungen.kontobeginnGeaendertAm).not.toBe("1999-01-01");
  });

  it("Planung (ohne org.edit): gespeicherter Stand bleibt", () => {
    const r = kontobeginnZusammen(mit({ kontobeginn: "2026-12-01" }), mit({ kontobeginn: "2026-12-20" }), PLANUNG, "planer");
    expect(r.mandant.einstellungen.kontobeginn).toBe("2026-12-01");
    const r2 = kontobeginnZusammen(mit({}), mit({ kontobeginn: "2026-12-20" }), PLANUNG, "planer");
    expect("kontobeginn" in r2.mandant.einstellungen).toBe(false);
  });

  it("ungültig, Entfernen und Tage im oder vor dem letzten abgeschlossenen Monat: abgewiesen", () => {
    expect(kontobeginnZusammen(mit({}), mit({ kontobeginn: "2026-02-30" }), LEITUNG, "leitung").grund).toMatch(/Kalendertag/);
    expect(kontobeginnZusammen(mit({ kontobeginn: "2026-12-01" }), mit({ kontobeginn: null }), LEITUNG, "leitung").grund).toMatch(/nicht entfernen/);
    const abg = { monatsabschluss: { "2026-11": { abgeschlossen: true } } };
    expect(kontobeginnZusammen(mit({}, abg), mit({ kontobeginn: "2026-11-15" }, abg), LEITUNG, "leitung").grund).toMatch(/2026-11/);
    expect(kontobeginnZusammen(mit({}, abg), mit({ kontobeginn: "2026-12-01" }, abg), LEITUNG, "leitung").grund).toBeUndefined();
    /* Verschieben eines Tages, der schon vor einem Abschluss lag: auch abgewiesen (das Konto danach stünde anders). */
    expect(kontobeginnZusammen(mit({ kontobeginn: "2026-10-01" }, abg), mit({ kontobeginn: "2026-12-01" }, abg), LEITUNG, "leitung").grund)
      .toMatch(/exportierten Monat \(2026-11\)/);
  });

  it("ohne das Feld in der Übermittlung: unverändert", () => {
    const r = kontobeginnZusammen(mit({ kontobeginn: "2026-12-01" }), mit({}), LEITUNG, "leitung");
    expect(r.mandant.einstellungen.kontobeginn).toBe("2026-12-01");
  });

  it("über den ganzen Speicherweg: Leitung ja, Planung nein", () => {
    const leitung = { id: "l1", vorname: "L", nachname: "L", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01",
      qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
    const planung = { ...leitung, id: "p1", rolle: "planer" };
    const g = { version: 9, stand: 1, mandanten: [betrieb({}, {}, [leitung, planung, person("a1")])] };
    const neu = (b) => { const x = structuredClone(b); x.mandanten[0].einstellungen.kontobeginn = "2026-12-07"; return x; };
    const e1 = zusammenfuehren(g, neu(g), PLANUNG);
    expect(e1.verweigert ? null : e1.mandanten[0].einstellungen.kontobeginn).not.toBe("2026-12-07");
    const e2 = zusammenfuehren(g, neu(g), LEITUNG);
    expect(e2.verweigert, JSON.stringify(e2.verweigert)).toBeFalsy();
    expect(e2.mandanten[0].einstellungen).toMatchObject({ kontobeginn: "2026-12-07", kontobeginnGeaendertVon: "l1" });
  });

  it("neuer Betrieb (Selbststart): Kontobeginn = Tag der Anlage; der Leerbetrieb selbst bleibt byte-gleich", async () => {
    const leer = baueLeerenBetrieb({ name: "Neu", branche: "pflege", email: "x@example.org", land: "HE", raum: "m-neu" }).mandanten[0];
    expect("kontobeginn" in leer.einstellungen).toBe(false);
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const wurzel = await mkdtemp(`${tmpdir()}/anw-konto-`);
    const vorher = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = wurzel;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { testbetriebAnlegen } = await import("../server/lib/provisionierung.mjs");
      const { bestandLesen } = await import("../server/lib/bestand.mjs");
      const s = getStore({ name: "anwkonto", consistency: "strong" });
      const jetzt = () => Date.parse("2026-12-08T10:00:00Z");
      const e = await testbetriebAnlegen(s, { name: "Neu", branche: "pflege", email: "x@example.org", land: "HE", jetzt });
      expect(e.ok).toBe(true);
      const b = (await bestandLesen(s, e.raum)).bestand;
      expect(b.mandanten[0].einstellungen.kontobeginn).toBe("2026-12-08");
    } finally {
      if (vorher === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = vorher;
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});

describe("ANW-T01-1 Review-Nachtrag F1–F6", () => {
  const LEITUNG = { rolle: "leitung", person: "l1", betrieb: 0 };
  const JETZT = new Date("2026-12-08T10:00:00Z");
  const WER = { rolle: "leitung", person: "l1", name: "L" };

  it("F1 Reproduktion: Korrektur eines exportierten Monats behält Konto und Mehrarbeit trotz später gesetztem Kontobeginn", () => {
    const m = betrieb({}, plan(["2026-10-01", "2026-10-02"]));
    const r = abschliessen(m, { monat: "2026-10" }, WER, JETZT, "ma-1", HEUTE);
    expect(r.status, JSON.stringify(r.grund)).toBeUndefined();
    const kAlt = r.mandant.istEingefroren["a1|2026-10"].k;
    expect(Number.isFinite(kAlt)).toBe(true);
    expect("kb" in r.mandant.monatsabschluss["2026-10"]).toBe(false);   // ohne Kontobeginn byte-gleich wie bisher
    /* Exportiert, dann Korrekturrevision begonnen: Eintrag offen, Freeze verworfen (wie korrekturBeginnen). */
    const exportiert = { ...r.mandant.monatsabschluss["2026-10"], lohnexport: { am: "2026-11-05T09:00:00Z" } };
    const inKorrektur = { ...r.mandant, istEingefroren: {}, monatsabschluss: { "2026-10": { ...exportiert, abgeschlossen: false,
      revisionen: [{ revision: 1 }], korrektur: { offen: true } } } };
    /* Der Kontobeginn liegt nach dem Korrekturmonat (erlaubt) … */
    const gesetzt = kontobeginnZusammen(inKorrektur, { ...inKorrektur, einstellungen: { ...inKorrektur.einstellungen, kontobeginn: "2026-12-01" } },
      LEITUNG, "leitung", JETZT);
    expect(gesetzt.grund).toBeUndefined();
    /* … und der erneute Abschluss des Korrekturmonats rechnet mit der alten Grundlage: dasselbe Konto, kein vk. */
    expect(kontobasis(gesetzt.mandant, "2026-10")).toBe(null);
    const neu = istEinfrieren(gesetzt.mandant, "2026-10")["a1|2026-10"];
    expect(neu.k).toBe(kAlt);
    expect(neu.vk).toBeUndefined();
    /* Ohne den Nachtrag hätte derselbe Monat (ohne Geschichte) kein Konto bekommen. */
    const ohneGeschichte = { ...gesetzt.mandant, monatsabschluss: {} };
    expect(istEinfrieren(ohneGeschichte, "2026-10")["a1|2026-10"].vk).toBe("2026-12-01");
  });

  it("F1: Wiederöffnen und erneuter Abschluss behalten den beim ersten Abschluss festgehaltenen Kontobeginn (kb)", () => {
    const m = betrieb({ kontobeginn: "2026-10-15" }, plan(["2026-10-15", "2026-10-16"]));
    const r1 = abschliessen(m, { monat: "2026-10" }, WER, JETZT, "ma-1", HEUTE);
    expect(r1.mandant.monatsabschluss["2026-10"].kb).toBe("2026-10-15");
    const k1 = r1.mandant.istEingefroren["a1|2026-10"].k;
    const w = wiederoeffnen(r1.mandant, { monat: "2026-10", grund: "Nachtrag eines vergessenen Stempels" }, WER, JETZT, "wo-1");
    expect(w.status, JSON.stringify(w.grund)).toBeUndefined();
    /* Selbst wenn der Kontobeginn danach anders stünde (hier unmittelbar im Bestand), gilt der festgehaltene. */
    const anders = { ...w.mandant, einstellungen: { ...w.mandant.einstellungen, kontobeginn: "2026-12-01" } };
    const r2 = abschliessen(anders, { monat: "2026-10" }, WER, JETZT, "ma-2", HEUTE);
    expect(r2.mandant.monatsabschluss["2026-10"].kb).toBe("2026-10-15");
    expect(r2.mandant.istEingefroren["a1|2026-10"].k).toBe(k1);
  });

  it("F1: Sperre zählt wiedergeöffnete, exportierte und korrigierte Monate", () => {
    const mit = (eintrag) => ({ ...betrieb({}), monatsabschluss: { "2026-11": eintrag } });
    for (const e of [{ abgeschlossen: false, verlauf: [{ art: "abschluss" }, { art: "wiederoeffnung" }] },
      { abgeschlossen: false, lohnexport: { am: "x" } }, { abgeschlossen: false, revisionen: [{ revision: 1 }] },
      { abgeschlossen: false, korrektur: { offen: true } }]) {
      const g = mit(e);
      const r = kontobeginnZusammen(g, { ...g, einstellungen: { ...g.einstellungen, kontobeginn: "2026-11-20" } }, LEITUNG, "leitung", JETZT);
      expect(r.grund, JSON.stringify(e)).toMatch(/2026-11/);
    }
  });

  it("F2: Altabschluss (Schema 1) behält Konto und damit Mehrarbeit, auch mit späterem Kontobeginn", () => {
    const m = betrieb({ kontobeginn: "2026-12-01" }, plan(["2026-10-01"]));
    /* Schema 1: nur Tage mit eingebetteter Dienstart, kein Verzeichnis, kein Monatseintrag, kein Konto. */
    const tage = { "a1|2026-10-01": { da: { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, std: 7.5 } };
    const alt = { ...m, monatsabschluss: { "2026-10": { abgeschlossen: true } }, istEingefroren: tage };
    const k = am(() => stundenkonto(alt, alt.personen[0], "2026-10"));
    expect(Number.isFinite(k)).toBe(true);
    let soll = 0; for (let i = 1; i <= 10; i++) soll += sollStunden(alt, alt.personen[0], `2026-${String(i).padStart(2, "0")}`);
    expect(k).toBe(r1(7.5 - soll));
  });

  it("F3: Bestandsbetrieb ohne Kontobeginn, Blick in den Januar 2027: Stand von heute, kein „beginnt am“, kein „–“", () => am(() => {
    const m = betrieb();
    const p = m.personen[0];
    expect(stundenkonto(m, p, "2027-01")).toBe(stundenkonto(m, p, "2026-12"));
    expect(stundenkonto(m, p, "2027-01")).not.toBe(null);
    expect(kontoStandText(m, p, "2027-01")).toBe("Stand 08.12.2026 (der Monat liegt nach heute) · gerechnet ab 01.01.2026 (Jahresbeginn, kein Kontobeginn festgelegt)");
  }));

  it("F5: Plausibilitätsgrenzen und Protokollzeile mit altem und neuem Tag", () => {
    const g = betrieb({ kontobeginn: "2026-12-01" });
    const mit = (kb) => ({ ...g, einstellungen: { ...g.einstellungen, kontobeginn: kb } });
    expect(kontobeginnZusammen(g, mit("2016-12-07"), LEITUNG, "leitung", JETZT).grund).toMatch(/zwischen 2016-12-08 und 2027-12-08/);
    expect(kontobeginnZusammen(g, mit("2027-12-09"), LEITUNG, "leitung", JETZT).grund).toMatch(/zwischen/);
    expect(kontobeginnZusammen(g, mit("2027-12-08"), LEITUNG, "leitung", JETZT).grund).toBeUndefined();
    const r = kontobeginnZusammen(g, mit("2026-12-07"), LEITUNG, "leitung", JETZT);
    expect(r.mandant.einstellungen.kontobeginnGeaendertAm).toBe("2026-12-08T10:00:00.000Z");
    expect(kontobeginnProtokollZeilen({ mandanten: [g] }, { mandanten: [r.mandant] }))
      .toEqual(["Kontobeginn: 2026-12-01 → 2026-12-07 (Betrieb m1)"]);
    expect(kontobeginnProtokollZeilen({ mandanten: [betrieb()] }, { mandanten: [g] }))
      .toEqual(["Kontobeginn: nicht festgelegt (1. Januar) → 2026-12-01 (Betrieb m1)"]);
    const quelle = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(quelle).toContain('kontobeginnProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "kontobeginn"');
    const karte = readFileSync(new URL("../src/ansichten/offline-schalter.jsx", import.meta.url), "utf8");
    expect(karte).toContain("fDatum(berlinTag(e.kontobeginnGeaendertAm))");
  });

  it("F6: Betreiber-Neuanlage und /api/bestand-anlegen übernehmen keinen mitgeschickten Kontobeginn", () => {
    const m = betrieb({ kontobeginn: "2020-01-01", kontobeginnGeaendertAm: "x", kontobeginnGeaendertVon: "y" });
    const e = kontobeginnVerwerfen(m).einstellungen;
    expect(["kontobeginn", "kontobeginnGeaendertAm", "kontobeginnGeaendertVon"].filter((f) => f in e)).toEqual([]);
    expect(kontobeginnVerwerfen(betrieb())).toEqual(betrieb());
    const rechte = readFileSync(new URL("../server/lib/rechte.mjs", import.meta.url), "utf8");
    expect(rechte).toContain("kontobeginnVerwerfen(vertretungArtVerwerfen(jugendschutzVerwerfen(moduleinstellungenVerwerfen(geschickt))))");
    const daten = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(daten).toContain("kontobeginnVerwerfen(vertretungArtVerwerfen(jugendschutzVerwerfen(x)))");
    const anlage = readFileSync(new URL("../src/lib/mandant-anlage.js", import.meta.url), "utf8");
    expect(anlage).not.toContain("kontobeginn");
  });
});
