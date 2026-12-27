/* ==========================================================================
   Wave 33 · W07b — Planer & Einsatz-Nachweis Fixes (19.02, 22.02)

   Geprüfte Invarianten & Regressionen:
   - 19.02: erfuellungsbericht zählt das planbefund-Budget im
     Partitionierungspfad sauber je entkoppelter Partition (fail-closed
     Obergrenze BERICHT_GRENZE.planbefund je Teil + expliziter Gesamtschutz
     BERICHT_GRENZE.planbefundGesamt gegen DoS). Ein 1000-MA-Betrieb mit
     vielen Partitionen scheitert nicht mehr an der globalen unpartitionierten
     40M-Summe; unpartitionierte/gekoppelte Läufe, eine übergroße
     Einzelpartition und ein die Gesamtobergrenze sprengendes DoS-Szenario
     werden weiterhin fail-closed mit { ok: false, grund: "aufwand" }
     abgewiesen.
   - 22.02: EinsatzNachweisKarte trägt den Inline-Hinweis zu
     § 87 Abs. 1 Nr. 6 BetrVG paritätisch zu EinsatzAuswertungKarte
     (unabhängig davon, ob die Nachweisliste bereits geladen ist).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { erfuellungsbericht, BERICHT_GRENZE } from "../server/lib/engine/erfuellungsbericht.mjs";
import { planVerbessern, verbesserungNachrechnen, VERBESSERN_AUFWAND_GESAMT, VERBESSERN_PLANBEFUND_GESAMT } from "../server/lib/engine/planer-verbessern.mjs";
import { engineNein } from "../server/lib/planer-verbessern-aktion.mjs";
import { planbefundAufwandMonat, PLANBEFUND_GRENZE } from "../server/lib/engine/einsatz.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { EinsatzAuswertungKarte, EinsatzNachweisKarte } from "../src/komponenten/einsatz-auswertung.jsx";

const TAEGLICH = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
const YM = "2026-11";
const TAGE = Array.from({ length: 30 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);

function bauePartitionBetrieb(einheitenAnzahl, jeEinheit, { mitPosten = false, maxFolge = undefined } = {}) {
  const m = baueLeerenBetrieb({
    name: "W33 Partitionstest",
    branche: "pflege",
    email: "w33@example.invalid",
    land: "HE",
    raum: "r-w33",
  }).mandanten[0];
  if (maxFolge !== undefined) m.einstellungen.maxFolge = maxFolge;
  m.qualifikationen.push({
    id: "qt",
    name: "Testqualifikation",
    kurz: "TQ",
    ebene: "betrieb",
    bezug: "person",
    gueltigMonate: null,
    nachweisPflicht: false,
    fachkraft: false,
  });
  m.einheiten = Array.from({ length: einheitenAnzahl }, (_, i) => ({
    id: `E${String(i + 1).padStart(3, "0")}`,
    name: `Bereich ${i + 1}`,
    bedarf: { F: TAEGLICH(2), S: TAEGLICH(1) },
  }));
  const personen = [];
  for (let i = 0; i < einheitenAnzahl * jeEinheit; i++) {
    const eid = m.einheiten[i % einheitenAnzahl].id;
    personen.push({
      id: `tp-${i}`,
      vorname: "Testvorname",
      nachname: "Testnachname",
      geburtstag: "1985-05-05",
      eintritt: "2020-01-01",
      bereich: eid,
      zugehoerigkeit: [{ einheitId: eid, ab: "2020-01-01" }],
      wochenstunden: 40,
      status: "aktiv",
      imSchichtdienst: true,
      qualifikationen: i % 2 === 0 ? ["qt"] : [],
    });
  }
  m.personen = personen;
  const [F, S] = m.dienstarten;
  F.mindest = TAEGLICH(2 * einheitenAnzahl);
  F.mindestQual = { qt: Math.max(1, Math.floor(einheitenAnzahl / 2)) };
  if (mitPosten) F.posten = true;
  S.mindest = TAEGLICH(einheitenAnzahl);
  return m;
}

function baueErgebnis(m, einheitenAnzahl, schichtTage) {
  const gesetzt = [];
  const abweichungen = {};
  const istJeTag = new Map();
  for (const p of m.personen) {
    for (const d of schichtTage) {
      gesetzt.push({ personId: p.id, datum: d, dienstId: "F" });
      abweichungen[`${p.id}|${d}`] = "F";
      istJeTag.set(d, (istJeTag.get(d) || 0) + 1);
    }
  }
  const fSoll = 2 * einheitenAnzahl;
  const offen = [];
  for (const d of TAGE) {
    const fIst = istJeTag.get(d) || 0;
    if (fIst < fSoll) offen.push({ datum: d, dienstId: "F", fehlt: fSoll - fIst, qualFehlt: true, grund: "aufwand" });
    offen.push({ datum: d, dienstId: "S", fehlt: einheitenAnzahl, qualFehlt: false, grund: "aufwand" });
  }
  return {
    status: "ok",
    ym: YM,
    startwert: 1,
    gesetzt,
    offen,
    abweichungen,
    rang: { gesetz: 0, besetzung: 0, muss: 0, soll: 0, verteilung: null, wunsch: null, stabilitaet: gesetzt.length },
    partition: { art: "einheiten", teile: einheitenAnzahl, personen: m.personen.length },
  };
}

describe("Wave 33 · 19.02 erfuellungsbericht Planbefund-Budget bei Partitionierung", () => {
  it("hält BERICHT_GRENZE.planbefund unverändert und definiert eine explizite Gesamtobergrenze", () => {
    expect(BERICHT_GRENZE.planbefund).toBe(PLANBEFUND_GRENZE);
    expect(PLANBEFUND_GRENZE).toBe(40_000_000);
    expect(BERICHT_GRENZE.planbefundGesamt).toBe(PLANBEFUND_GRENZE * 10);
  });

  it("akzeptiert 1000 MA über 50 Partitionen trotz globaler >40M-Summe, bleibt aber unpartitioniert und gekoppelt fail-closed", () => {
    const m = bauePartitionBetrieb(50, 20);
    const erg = baueErgebnis(m, 50, [TAGE[0], TAGE[3], TAGE[6], TAGE[9]]);
    const pb = planbefundAufwandMonat(m, YM);

    expect(m.personen).toHaveLength(1000);
    expect(erg.gesetzt).toHaveLength(4000);
    // Gegenprobe: global unpartitioniert über 40M, je Partition deutlich darunter.
    expect(4000 * pb.jeEinteilung + 1000 * pb.jePerson).toBeGreaterThan(BERICHT_GRENZE.planbefund);
    expect(80 * pb.jeEinteilung + 20 * pb.jePerson).toBeLessThanOrEqual(BERICHT_GRENZE.planbefund);

    const b = erfuellungsbericht(m, erg);
    expect(b.ok).toBe(true);
    expect(b.zusammenfassung.eigeneEinteilungen).toBe(4000);

    // Ohne Partitionierung oder bei Kopplung (posten) bleibt die strenge 40M-Grenze wirksam.
    expect(erfuellungsbericht(m, { ...erg, partition: undefined })).toEqual({ ok: false, grund: "aufwand" });
    const mPosten = bauePartitionBetrieb(50, 20, { mitPosten: true });
    expect(erfuellungsbericht(mPosten, erg)).toEqual({ ok: false, grund: "aufwand" });
  }, 60_000);

  it("weist eine einzelne übergroße Partition (>40M) trotz kleinem Gesamtbudget fail-closed ab", () => {
    const m = bauePartitionBetrieb(2, 200, { maxFolge: 1 });
    const pb = planbefundAufwandMonat(m, YM);
    const gesetzt = [];
    const abweichungen = {};
    // Nur Partition 0 (200 MA, 20 Tage => 4000 Einteilungen): npAufwand = 4000*(200+1+2)+60*200 = 824.000 <= 1 Mio.
    const teil0 = m.personen.filter((p) => p.bereich === "E001");
    expect(teil0).toHaveLength(200);
    for (const p of teil0) {
      for (const d of TAGE.slice(0, 20)) {
        gesetzt.push({ personId: p.id, datum: d, dienstId: "F" });
        abweichungen[`${p.id}|${d}`] = "F";
      }
    }
    const pbTeil = gesetzt.length * pb.jeEinteilung + teil0.length * pb.jePerson;
    expect(pbTeil).toBeGreaterThan(BERICHT_GRENZE.planbefund);
    expect(pbTeil).toBeLessThanOrEqual(BERICHT_GRENZE.planbefundGesamt);

    const erg = {
      status: "ok",
      ym: YM,
      startwert: 1,
      gesetzt,
      offen: [],
      abweichungen,
      rang: { gesetz: 0, besetzung: 0, muss: 0, soll: 0, verteilung: null, wunsch: null, stabilitaet: gesetzt.length },
      partition: { art: "einheiten", teile: 2, personen: 400 },
    };
    expect(erfuellungsbericht(m, erg)).toEqual({ ok: false, grund: "aufwand" });
  });

  it("weist viele kleine Partitionen über der expliziten Gesamtobergrenze (DoS-Schutz) fail-closed ab", () => {
    const m = bauePartitionBetrieb(300, 10, { maxFolge: 1 });
    const pb = planbefundAufwandMonat(m, YM);
    // 300 * 10 MA * 15 Tage = 45.000 Einteilungen: npAufwand = 300*(150*13+600) = 765.000 <= 1 Mio;
    // je Teil ~1,56 Mio <= 40 Mio; gesamt ~468 Mio > 400 Mio.
    const erg = baueErgebnis(m, 300, TAGE.slice(0, 15));
    const pbTeil = 150 * pb.jeEinteilung + 10 * pb.jePerson;
    expect(pbTeil).toBeLessThanOrEqual(BERICHT_GRENZE.planbefund);
    expect(300 * pbTeil).toBeGreaterThan(BERICHT_GRENZE.planbefundGesamt);
    expect(erfuellungsbericht(m, erg)).toEqual({ ok: false, grund: "aufwand" });
  });
});

describe("Wave 33 · 22.02 Inline-Hinweis § 87 Abs. 1 Nr. 6 BetrVG in EinsatzNachweisKarte", () => {
  it("zeigt den Mitbestimmungshinweis paritätisch zu EinsatzAuswertungKarte", () => {
    auswertungSchalterSetzen({ einsatzAuswertung: true, einsatzNachweis: true });
    try {
      const m = {
        id: "m1",
        personen: [
          { id: "lt1", vorname: "Leitung", nachname: "Eins", rolle: "leitung" },
          { id: "ma1", vorname: "Mitarbeit", nachname: "Zwei", rolle: "mitarbeiter" },
        ],
      };
      const auswertungHtml = renderToStaticMarkup(createElement(EinsatzAuswertungKarte, {
        sitz: { zugangRolle: "leitung", person: m.personen[0] },
        personId: "ma1",
        ym: YM,
      }));
      const nachweisLeitungHtml = renderToStaticMarkup(createElement(EinsatzNachweisKarte, {
        sitz: { zugangRolle: "leitung", person: m.personen[0] },
        m,
        personId: "ma1",
      }));
      const nachweisMaHtml = renderToStaticMarkup(createElement(EinsatzNachweisKarte, {
        sitz: { zugangRolle: "mitarbeiter", person: m.personen[1] },
        m,
        personId: "ma1",
        start: [],
      }));

      for (const html of [auswertungHtml, nachweisLeitungHtml, nachweisMaHtml]) {
        expect(html).toContain("§ 87 Abs. 1 Nr. 6 BetrVG");
        expect(html).toContain("mitbestimmungspflichtig: vor dem Einsatz den Betriebsrat beteiligen.");
      }
    } finally {
      auswertungSchalterSetzen({});
    }
  });
});

describe("Wave 33+ · 20.01 planVerbessern 1000 MA Partitionierung & monolithische Begründung", () => {
  it("partitioniert 1000 MA entkoppelt nach Einheiten, rechnet nach und weist einheitenübergreifende Änderungen fail-closed ab", () => {
    const m = bauePartitionBetrieb(10, 100);
    // Drei Ruhezeitkonflikte in drei verschiedenen Einheiten (S am Vortag, F am Tag)
    const konf = [0, 1, 2].map((u) => {
      const p = m.personen.find((x) => x.bereich === `E${String(u + 1).padStart(3, "0")}`);
      m.abweichungen[`${p.id}|${YM}-06`] = "S";
      m.abweichungen[`${p.id}|${YM}-07`] = "F";
      return p;
    });
    const r = /** @type {any} */ (planVerbessern(m, YM, { heute: "2026-10-31" }));
    expect(r.ok).toBe(true);
    expect(r.partition).toEqual({ art: "einheiten", teile: 10, personen: 1000 });
    expect(r.konflikte).toBe(3);
    expect(r.aenderungen).toHaveLength(3);
    expect(r.ungeprueft).toBe(0);
    expect(r.aufwand.grenze).toBe(VERBESSERN_AUFWAND_GESAMT);
    expect(r.aufwand.verbraucht).toBeLessThanOrEqual(VERBESSERN_AUFWAND_GESAMT);
    expect(r.aufwand.planbefund.grenze).toBe(VERBESSERN_PLANBEFUND_GESAMT);

    const ohneWirkung = r.aenderungen.map(({ wirkung, ...x }) => x);
    const nr = /** @type {any} */ (verbesserungNachrechnen(m, YM, ohneWirkung, { heute: "2026-10-31" }));
    expect(nr.ok).toBe(true);
    expect(nr.wirkung.vorher.gesetz).toBe(3);
    expect(nr.wirkung.nachher.gesetz).toBe(0);

    // Gefälschter einheitenübergreifender Ersatz wird fail-closed abgewiesen
    const fremd = { ...ohneWirkung[0], nachPersonId: konf[1].id };
    expect(verbesserungNachrechnen(m, YM, [fremd], { heute: "2026-10-31" })).toEqual({
      ok: false,
      grund: "ergebnis_passt_nicht",
      pruefung: "bestand",
    });
  }, 60_000);

  it("liefert für nicht partitionierbare 1000-MA-Betriebe eine klare fail-closed Begründung ohne stilles Abschneiden", () => {
    const m = bauePartitionBetrieb(1, 1000);
    const r = /** @type {any} */ (planVerbessern(m, YM, { heute: "2026-10-31" }));
    expect(r.ok).toBe(false);
    expect(r.grund).toBe("aufwand");
    expect(r.grundDetail).toBe("monolithisch_nicht_partitionierbar");
    expect(r.basisAufwand).toBeGreaterThan(r.aufwand.grenze);
    expect(r.aufwand.verbraucht).toBe(0);
    expect(r.aufwand.ausgeschoepft).toBe(true);
  });

  it("meldet bei einem zu großen Teilbetrieb teilbetrieb_ueber_grenze (nicht monolithisch_nicht_partitionierbar) mit aggregiertem Aufwand", () => {
    const m = bauePartitionBetrieb(2, 10);
    // Einheit E001 auf 600 MA aufstocken, E002 bleibt bei 60 MA (entkoppelt partitionierbar, aber E001 > 1 Mio.)
    const personen = [];
    for (let i = 0; i < 600; i++) {
      personen.push({
        id: `big-${i}`,
        vorname: "Testvorname",
        nachname: "Testnachname",
        geburtstag: "1985-05-05",
        eintritt: "2020-01-01",
        bereich: "E001",
        zugehoerigkeit: [{ einheitId: "E001", ab: "2020-01-01" }],
        wochenstunden: 40,
        status: "aktiv",
        imSchichtdienst: true,
        qualifikationen: i % 2 === 0 ? ["qt"] : [],
      });
    }
    for (let i = 0; i < 60; i++) {
      personen.push({
        id: `small-${i}`,
        vorname: "Testvorname",
        nachname: "Testnachname",
        geburtstag: "1985-05-05",
        eintritt: "2020-01-01",
        bereich: "E002",
        zugehoerigkeit: [{ einheitId: "E002", ab: "2020-01-01" }],
        wochenstunden: 40,
        status: "aktiv",
        imSchichtdienst: true,
        qualifikationen: i % 2 === 0 ? ["qt"] : [],
      });
    }
    m.personen = personen;
    const r = /** @type {any} */ (planVerbessern(m, YM, { heute: "2026-10-31" }));
    expect(r.ok).toBe(false);
    expect(r.grund).toBe("aufwand");
    expect(r.grundDetail).toBe("teilbetrieb_ueber_grenze");
    expect(r.basisAufwand).toBeUndefined();
    expect(r.aufwand.grenze).toBe(2_000_000);
    expect(r.aufwand.verbraucht).toBe(0);
    expect(r.aufwand.ausgeschoepft).toBe(true);
  });

  it("begrenzt den kumulativen Aufwand bei >10 Einheiten auf VERBESSERN_AUFWAND_GESAMT / VERBESSERN_PLANBEFUND_GESAMT", () => {
    // 14 entkoppelte Einheiten × 100 MA mit je 21 Ruhezeitkonflikten (~900k je Einheit -> Gesamt > 10 Mio.)
    const m = bauePartitionBetrieb(14, 100);
    for (let u = 0; u < 14; u++) {
      const eid = `E${String(u + 1).padStart(3, "0")}`;
      const ps = m.personen.filter((x) => x.bereich === eid);
      for (let k = 0; k < 21; k++) {
        const tag = `${YM}-${String(2 + k).padStart(2, "0")}`;
        const vortag = `${YM}-${String(1 + k).padStart(2, "0")}`;
        const p = ps[k];
        m.abweichungen[`${p.id}|${vortag}`] = "S";
        m.abweichungen[`${p.id}|${tag}`] = "F";
      }
    }
    const r = /** @type {any} */ (planVerbessern(m, YM, { heute: "2026-10-31" }));
    expect(r.ok).toBe(false);
    expect(r.grund).toBe("aufwand");
    expect(r.grundDetail).toBe("aufwand_basis_ueber_grenze");
    expect(r.aufwand.grenze).toBe(VERBESSERN_AUFWAND_GESAMT);
    expect(r.aufwand.planbefund.grenze).toBe(VERBESSERN_PLANBEFUND_GESAMT);
    expect(r.basisAufwand).toBeGreaterThan(r.aufwand.grenze);
    expect(r.aufwand.verbraucht).toBeLessThanOrEqual(r.aufwand.grenze);
    expect(r.aufwand.ausgeschoepft).toBe(true);

    // Auch verbesserungNachrechnen deckelt über VERBESSERN_AUFWAND_GESAMT / VERBESSERN_PLANBEFUND_GESAMT fail-closed
    const mPb = bauePartitionBetrieb(12, 100);
    const viele = [];
    for (let u = 0; u < 12; u++) {
      const eid = `E${String(u + 1).padStart(3, "0")}`;
      const ps = mPb.personen.filter((x) => x.bereich === eid);
      for (let k = 0; k < 20; k++) {
        const p = ps[k];
        const q = ps[50 + k];
        const d = `${YM}-${String(2 + (k % 20)).padStart(2, "0")}`;
        viele.push({ typ: "ersetzen", datum: d, dienstId: "F", vonPersonId: p.id, nachPersonId: q.id, grund: "ruhezeit" });
      }
    }
    const nrPb = /** @type {any} */ (verbesserungNachrechnen(mPb, YM, viele, { heute: "2026-10-31" }));
    expect(nrPb.ok).toBe(false);
  }, 60_000);

  it("behandelt gekappt (>500 Änderungen) ohne Teil-tageswunsch, ohne fremde blockiert/angeheftet und ohne Doppelzählung", () => {
    // 60 entkoppelte Einheiten × 2 MA (120 MA >= 120, maxFolge=1), je 10 disjunkte Ruhezeitkonflikte = 600 > 500
    const m = bauePartitionBetrieb(60, 2, { maxFolge: 1 });
    m.einheiten.forEach((e) => { e.bedarf = { F: TAEGLICH(0), S: TAEGLICH(0) }; });
    m.dienstarten.forEach((d) => { d.mindest = TAEGLICH(0); d.mindestQual = {}; });
    m.angeheftet = {};
    m.wuensche = [];
    for (let u = 0; u < 60; u++) {
      const eid = `E${String(u + 1).padStart(3, "0")}`;
      const ps = m.personen.filter((x) => x.bereich === eid);
      for (let k = 0; k < 10; k++) {
        const day = 2 + k * 3;
        const d = `${YM}-${String(day).padStart(2, "0")}`;
        const v = `${YM}-${String(day - 1).padStart(2, "0")}`;
        m.abweichungen[`${ps[0].id}|${v}`] = "S";
        m.abweichungen[`${ps[0].id}|${d}`] = "F";
      }
      // Tageswunsch in allen Einheiten; angehefteter Konflikt nur in der letzten Einheit (die gekappt wird)
      m.wuensche.push({ personId: ps[1].id, datum: `${YM}-10`, art: "moechte" });
    }
    const letztePs = m.personen.filter((x) => x.bereich === "E060");
    m.angeheftet[`${letztePs[0].id}|${YM}-02`] = { am: "2026-10-30T10:00:00.000Z", vonRolle: "leitung" };
    const r = /** @type {any} */ (planVerbessern(m, YM, { heute: "2026-10-31" }));
    expect(r.ok).toBe(true);
    expect(r.aenderungen.length).toBe(500);
    expect(r.konflikte).toBe(600);
    expect(r.ungeprueft).toBe(100);
    expect(r.aufwand.ausgeschoepft).toBe(true);
    expect(r.angeheftet).toBe(0);
    expect(r.blockiert).toBe(0);
    expect(r.tageswunsch).toEqual({ status: "nicht-bewertbar", grund: "aufwand", personen: 60 });
    expect(r.aenderungen.length + r.ungeprueft + r.unveraendert + r.mitgeloest).toBe(r.konflikte);
  }, 60_000);

  it("fällt bei archivierter Dienstart im Nachbarmonat, mit mindest>0 oder zugehoerigkeit.ab in der Umgebung fail-closed auf unpartitioniert zurück", () => {
    const base = () => bauePartitionBetrieb(2, 65); // 130 MA >= 120

    // (1) Archivierte Dienstart nur im Nachbarmonat (innerhalb umgebung ±7..31 Tage)
    const mNachbar = base();
    mNachbar.dienstarten.push({ id: "ALT", name: "Alt", kurz: "A", archiviert: true, mindest: TAEGLICH(0) });
    mNachbar.abweichungen[`${mNachbar.personen[0].id}|2026-10-28`] = "ALT";
    const r1 = /** @type {any} */ (planVerbessern(mNachbar, YM, { heute: "2026-10-31" }));
    expect(r1.ok).toBe(true);
    expect(r1.partition).toBeUndefined();

    // (2) Archivierte Dienstart mit mindest > 0
    const mMind = base();
    mMind.dienstarten.push({ id: "ALT2", name: "Alt2", kurz: "A2", archiviert: true, mindest: { mo_do: 1, fr: 0, sa: 0, so: 0 } });
    const r2 = /** @type {any} */ (planVerbessern(mMind, YM, { heute: "2026-10-31" }));
    expect(r2.ok).toBe(true);
    expect(r2.partition).toBeUndefined();

    // (3) zugehoerigkeit[].ab innerhalb des Umgebungsfensters (vor dem Monat, aber in umgebung)
    const mZug = base();
    mZug.personen[0].zugehoerigkeit = [
      { einheitId: "E001", ab: "2020-01-01" },
      { einheitId: "E002", ab: "2026-10-28" },
    ];
    const r3 = /** @type {any} */ (planVerbessern(mZug, YM, { heute: "2026-10-31" }));
    expect(r3.ok).toBe(true);
    expect(r3.partition).toBeUndefined();
  });

  it("reicht erlaubte grundDetail und basisAufwand über engineNein whitelist-gesichert weiter", () => {
    const mono = engineNein({ ok: false, grund: "aufwand", grundDetail: "monolithisch_nicht_partitionierbar", basisAufwand: 1757000 });
    expect(mono.status).toBe(422);
    expect(mono.daten).toMatchObject({ ok: false, code: "aufwand-erschoepft", grundDetail: "monolithisch_nicht_partitionierbar", basisAufwand: 1757000 });

    const teil = engineNein({ ok: false, grund: "aufwand", grundDetail: "teilbetrieb_ueber_grenze" });
    expect(teil.status).toBe(422);
    expect(teil.daten).toMatchObject({ ok: false, code: "aufwand-erschoepft", grundDetail: "teilbetrieb_ueber_grenze" });
    expect(teil.daten.basisAufwand).toBeUndefined();

    const fremd = engineNein({ ok: false, grund: "aufwand", grundDetail: "freitext-verboten", basisAufwand: -1 });
    expect(fremd.status).toBe(422);
    expect(fremd.daten.grundDetail).toBeUndefined();
    expect(fremd.daten.basisAufwand).toBeUndefined();
  });
});
