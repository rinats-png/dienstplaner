/* ==========================================================================
   W13B — Regressionstests für die 6 reproduzierten PB-35-Befunde:
     1. P1: `PERSONENMERKMAL_RE` / `enthaeltPersonenmerkmal` (Krankenhaus,
        Krankenpflege, Sicherheitsdienstleistungen, Pflegeleistungen erlaubt;
        echte Personenmerkmale / Art.-9 weiter streng gesperrt — Server & UI).
     2. P1: FN-12-Bypass in `pruefePflegePersonalquoteS113c` (ambulante_pflege /
        anwendbar: false darf bei vollstationaer nicht als anwendbar laufen).
     3. P2: HTTP 422 `STICHTAG_UNGUELTIG` bei ungültigem `kontext.stichtag`
        und konsistenter Status/Code bei `planpruefung.status === "verletzt"`.
     4. P2: Kein Entwickler-Literal `"null"` in sichtbaren Hinweistexten;
        keine § 113c-Richtwertwarnungen bei `zustand: "nicht_anwendbar"`.
     5. P2: `src/ppprl.js` (`satzAm` mit strengem Kalenderdatum; ehrlicher
        Zusammenfassungstext bei `luecken > 0` und `grau` bei `patienten === 0`).
     6. P2: Kein Dateiname `bdsw-quellen-2026-2027.mjs` in Nutzertexten von
        `tarifvorlagen.mjs` und keine doppelte Fehlermeldung bei
        `fachkraftAnteilZiel` außerhalb `[0, 1]`.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  Z5_BRANCHENPAKET_PROFILE,
  pruefePflegePersonalquoteS113c,
  pruefePlanMitBranchenregelwerk,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
} from "../server/lib/branchenregelwerke.mjs";
import { bewertePebemEinheit, pruefePebemFassung, PEBEM_STANDARD_VERSIONEN } from "../server/lib/modul-pebem.mjs";
import { TARIFVORLAGEN_REGIONAL_ENTWUERFE } from "../server/lib/tarifvorlagen.mjs";
import { satzAm, pruefeWoche } from "../src/ppprl.js";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";

const WIRT = "127.0.0.1:3000";

describe("W13B-1: Personenmerkmal-Prüfung erlaubt Branchenbegriffe, sperrt Art.-9/Personenmerkmale", () => {
  it("lässt Krankenhaus, Krankenpflege, Sicherheitsdienstleistungen und Pflegeleistungen zu", () => {
    const k = vorlageFuerBranchenpaket("klinik");
    k.name = "Krankenhaus Süd AVR Bayern";
    k.geltung.traeger = "Evangelisches Krankenhaus e. V.";
    k.hinweise.push("Gilt für vollstationäre Pflegeleistungen im Krankenhaus.");
    k.offeneFreigaben.push("Beteiligung für Krankenpflegekräfte dokumentieren.");
    k.zuschlaege.nacht.bezeichnung = "Nachtzuschlag Krankenpflege";
    k.zuschlaege.nacht.fundstelle = "AVR Krankenhaus Anlage 3";
    k.bereitschaftsdienstStufen[0].bezeichnung = "Bereitschaft Krankenhaus Stufe I";
    k.pflegePersonalbemessungS113c.fundstelle = "§ 113c SGB XI Pflegeleistungen";
    k.version = "2026-krankenhaus";
    expect(validiereBranchenregelwerk(k).ok).toBe(true);

    const p = vorlageFuerBranchenpaket("pflege");
    p.name = "Krankenpflege Einrichtung Bayern";
    p.hinweise.push("Gilt für vollstationäre Pflegeleistungen nach SGB XI.");
    expect(validiereBranchenregelwerk(p).ok).toBe(true);

    const s = vorlageFuerBranchenpaket("sicherheit");
    s.name = "Sicherheitsdienstleistungen GmbH";
    s.geltung.sparte = "Sicherheitsdienstleistungen und Objektschutz";
    expect(validiereBranchenregelwerk(s).ok).toBe(true);

    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: k,
      darfSchreibenOverride: true,
      stichtag: "2026-12-30",
    }));
    expect(html).not.toContain("Die Bezeichnung darf kein Personenmerkmal");
  });

  it("sperrt echte Personenmerkmale und Art.-9-Begriffe weiterhin streng", () => {
    for (const schlecht of [
      "Mitarbeiterleistung 2026",
      "Regelwerk Krankenstand",
      "Bewertung Krankheit",
      "Fehlzeit-Bonus",
      "Gesundheitszustand",
      "Diagnose-Team",
      "Schwangerschaftsliste",
      "Behinderung",
      "Disziplinarregel",
      "Verhalten im Dienst",
      "Zuverlässigkeit-Score",
      "Krankenpflege-Verhalten",
      "AU-Quote",
      "Arbeitsunfähigkeit",
      "verKrankenhaushalten",
    ]) {
      const rw = vorlageFuerBranchenpaket("sicherheit");
      rw.name = schlecht;
      const val = validiereBranchenregelwerk(rw);
      expect(val.ok, schlecht).toBe(false);
    }

    // Kleingeschriebenes "au" im normalen Wort (z. B. "Aufbau"/"Ausgleich") darf nicht blockiert werden
    const harmlosAu = vorlageFuerBranchenpaket("sicherheit");
    harmlosAu.name = "Ausgleich und Aufbau Sicherheit";
    expect(validiereBranchenregelwerk(harmlosAu).ok).toBe(true);
    const harmlosAu2 = vorlageFuerBranchenpaket("sicherheit");
    harmlosAu2.name = "Sicherheit auf Dauer";
    expect(validiereBranchenregelwerk(harmlosAu2).ok).toBe(true);

    const mitSchlechtemName = vorlageFuerBranchenpaket("klinik");
    mitSchlechtemName.name = "Krankenhaus Krankenstand";
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: mitSchlechtemName,
      darfSchreibenOverride: true,
      stichtag: "2026-12-30",
    }));
    expect(html).toContain("Die Bezeichnung darf kein Personenmerkmal");
  });
});

describe("W13B-2: FN-12-Schutz gegen Vollstationär-Bypass bei ambulante_pflege / anwendbar:false", () => {
  it("weist ambulante_pflege und anwendbar:false bei versorgungsform vollstationaer fail-closed als nicht_anwendbar ab", () => {
    const amb = vorlageFuerBranchenpaket("ambulante_pflege");
    const erg = pruefePflegePersonalquoteS113c(amb, {
      einheit: { versorgungsform: "vollstationaer", fachkraefte: 3, pflegekraefte: 5 },
      stichtag: "2026-12-31",
    });
    expect(erg.zustand).toBe("nicht_anwendbar");
    expect(erg.anwendbar).toBe(false);
    expect(erg.sperrt).toBe(false);
    expect(erg.kennzahlen).toBeNull();
    expect(erg.warnungen.some((w) => w.includes("FN-12"))).toBe(true);

    const plan = pruefePlanMitBranchenregelwerk(amb, {
      stichtag: "2026-12-31",
      ruhezeitStunden: 11,
      schichtStunden: 8,
      pausenMinuten: 30,
      pflegeEinheit: { versorgungsform: "vollstationaer", fachkraefte: 3, pflegekraefte: 5 },
    });
    expect(plan.pebemPruefung.zustand).toBe("nicht_anwendbar");
    expect(plan.pebemPruefung.anwendbar).toBe(false);
    expect(plan.sperrt).toBe(false);

    // Auch bei pflege-Paket mit explizit gesetztem anwendbar: false
    const pflegeAus = vorlageFuerBranchenpaket("pflege");
    pflegeAus.pflegePersonalbemessungS113c.anwendbar = false;
    const ergAus = pruefePflegePersonalquoteS113c(pflegeAus, {
      einheit: { versorgungsform: "vollstationaer", fachkraefte: 3, pflegekraefte: 5 },
      stichtag: "2026-12-31",
    });
    expect(ergAus.zustand).toBe("nicht_anwendbar");
    expect(ergAus.anwendbar).toBe(false);
    expect(ergAus.sperrt).toBe(false);

    // Auch bei nicht-normalisierter branchen-Schreibweise (Großschreibung / Leerzeichen)
    const ambUnnorm = vorlageFuerBranchenpaket("pflege");
    ambUnnorm.branchen = [" Ambulante_Pflege "];
    ambUnnorm.pflegePersonalbemessungS113c.versorgungsform = null;
    ambUnnorm.pflegePersonalbemessungS113c.anwendbar = null;
    const ergUnnorm = pruefePflegePersonalquoteS113c(ambUnnorm, {
      einheit: { versorgungsform: "vollstationaer", fachkraefte: 3, pflegekraefte: 5 },
      stichtag: "2026-12-31",
    });
    expect(ergUnnorm.zustand).toBe("nicht_anwendbar");
    expect(ergUnnorm.anwendbar).toBe(false);
    expect(ergUnnorm.sperrt).toBe(false);
  });
});

describe("W13B-3: /api/branchenregelwerke validates kontext.stichtag & aligns status/code", () => {
  let wurzel;
  let zustand;
  let handler;
  let token;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13b-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w13b-pb35-nur-synthetisch-0123456789";
    delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const G = await import("../server/lib/gestalt.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    handler = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
    const raum = "w13b-pb35";
    const bestand = G.personenAngleichen(G.uebergabenAngleichen({
      version: 9,
      mandanten: [{
        id: "m1",
        name: "Klinik Test",
        branche: "klinik",
        pakete: ["klinik"],
        einheitLabel: "Station",
        einheiten: [{ id: "e1", name: "Station 1" }],
        dienstarten: [{ id: "F", name: "Früh", stunden: 8, von: "06:00", bis: "14:00", klasse: "tag" }],
        personen: [{ id: "l1", name: "OL Test", rolle: "leitung", stunden: 38.5, urlaub: 30, merkmal: [], abwesenheiten: [] }],
        abweichungen: {},
        abwesenheiten: [],
        anfragen: [],
        erfassung: {},
        einstempeln: {},
        protokoll: [],
      }],
    }));
    await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, bestand, { durch: "W13B" });
    token = (await sitzungAnlegen({
      bestand: raum,
      name: "OL Test",
      rolle: "leitung",
      person: "l1",
      betrieb: 0,
      mandantId: "m1",
    }, 3600 * 1000)).token;
  }, 60000);

  afterAll(async () => {
    for (const d of [wurzel, zustand]) if (d) await rm(d, { recursive: true, force: true });
    delete process.env.CENTRIC_ZUSTAND;
  });

  const post = async (rumpf) => {
    const req = new Request(`http://${WIRT}/api/branchenregelwerke`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        origin: `http://${WIRT}`,
      },
      body: JSON.stringify(rumpf),
    });
    const res = await handler(req);
    return { status: res.status, daten: await res.json() };
  };

  it("weist ungültigen kontext.stichtag mit 422 STICHTAG_UNGUELTIG ab", async () => {
    const erg = await post({
      aktion: "pruefen",
      regelwerk: vorlageFuerBranchenpaket("pflege"),
      kontext: { stichtag: "2026-02-29", ruhezeitStunden: 11, schichtStunden: 8, pausenMinuten: 30 },
    });
    expect(erg.status).toBe(422);
    expect(erg.daten.ok).toBe(false);
    expect(erg.daten.code).toBe("STICHTAG_UNGUELTIG");

    const ergHeute = await post({
      aktion: "pruefen",
      regelwerk: vorlageFuerBranchenpaket("pflege"),
      kontext: { heute: "2026-02-29", ruhezeitStunden: 11, schichtStunden: 8, pausenMinuten: 30 },
    });
    expect(ergHeute.status).toBe(422);
    expect(ergHeute.daten.ok).toBe(false);
    expect(ergHeute.daten.code).toBe("STICHTAG_UNGUELTIG");
  });

  it("liefert 422 PLAN_VERLETZT auch bei pebemFehler (planpruefung.ok === false)", async () => {
    const erg = await post({
      aktion: "pruefen",
      regelwerk: vorlageFuerBranchenpaket("pflege"),
      kontext: {
        stichtag: "2026-12-30",
        ruhezeitStunden: 11,
        schichtStunden: 8,
        pausenMinuten: 30,
        pflegeEinheit: { versorgungsform: "vollstationaer", fachkraefte: 10, pflegekraefte: 5 },
      },
    });
    expect(erg.status).toBe(422);
    expect(erg.daten.ok).toBe(false);
    expect(erg.daten.code).toBe("PLAN_VERLETZT");
    expect(erg.daten.planpruefung.ok).toBe(false);
  });

  it("liefert bei Planverletzung keinen widersprüchlichen HTTP 200 / code OK Zustand", async () => {
    const erg = await post({
      aktion: "pruefen",
      regelwerk: vorlageFuerBranchenpaket("pflege"),
      kontext: { stichtag: "2026-12-30", ruhezeitStunden: 8, schichtStunden: 8, pausenMinuten: 30 },
    });
    expect(erg.status).toBe(422);
    expect(erg.daten.ok).toBe(false);
    expect(erg.daten.code).toBe("PLAN_VERLETZT");
    expect(erg.daten.planpruefung.status).toBe("verletzt");
  });

  it("speichert Krankenhaus Süd AVR Bayern ohne Fehler", async () => {
    const rw = vorlageFuerBranchenpaket("klinik");
    rw.id = "klinik-sued-2026";
    rw.name = "Krankenhaus Süd AVR Bayern";
    const erg = await post({ aktion: "speichern", regelwerk: rw, stichtag: "2026-12-30" });
    expect(erg.status).toBe(200);
    expect(erg.daten.ok).toBe(true);
  });
});

describe("W13B-4: Nutzertexte ohne Entwickler-Literal 'null' & keine § 113c-Richtwertwarnungen bei nicht_anwendbar", () => {
  it("verwendet Klartext statt 'null' in Z5-Profilen, PeBeM-Warnungen und Editor-SSR", () => {
    for (const pkt of AKTIVE_Z5_BRANCHENPAKETE) {
      expect(Z5_BRANCHENPAKET_PROFILE[pkt].hinweis, pkt).not.toMatch(/\bnull\b/i);
      const rw = vorlageFuerBranchenpaket(pkt);
      const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
        initialRegelwerk: rw,
        darfSchreibenOverride: false,
        stichtag: "2026-12-30",
      }));
      const text = html.replace(/<[^>]+>/g, " ");
      expect(text, pkt).not.toMatch(/\bnull\b/i);
    }

    const fPr = pruefePebemFassung(PEBEM_STANDARD_VERSIONEN[0], { heute: "2026-12-30" });
    for (const w of fPr.warnungen) {
      expect(w).not.toMatch(/\bnull\b/i);
    }
    expect(fPr.warnungen).toContain("Keine Anhaltswerte hinterlegt (noch zu pflegen) — es werden keine gesetzlichen Richtwerte unterstellt.");
    expect(fPr.warnungen).toContain("Kein Fachkraft-Zielanteil hinterlegt (noch zu pflegen) — kein Soll-Abgleich möglich.");

    const ambErg = bewertePebemEinheit({ versorgungsform: "ambulant", fachkraefte: 2, pflegekraefte: 4 }, {
      fassung: PEBEM_STANDARD_VERSIONEN[0],
      heute: "2026-12-30",
    });
    expect(ambErg.zustand).toBe("nicht_anwendbar");
    expect(ambErg.warnungen.some((w) => /Anhaltswerte|Fachkraft-Zielanteil/.test(w))).toBe(false);
  });
});

describe("W13B-5: PPP-RL satzAm Kalenderprüfung & ehrlicher Text bei Lücken / 0 Patienten", () => {
  it("weist ungültige Datumsangaben in satzAm fail-closed ab", () => {
    for (const bad of ["not-a-date", "", "2026-02-29", "2026-13-01", "2026-01-01T00:00:00Z", null]) {
      expect(satzAm(bad), String(bad)).toBeNull();
    }
    expect(satzAm("2026-12-31")?.ab).toBe("2020-01-01");
  });

  it("benutzt bei offenen Gruppen und bei patienten: 0 eine ehrliche Zusammenfassung", () => {
    const teil = pruefeWoche({
      bereich: "psych_erwachsene",
      art: "vollstationaer",
      datum: "2026-12-31",
      patienten: 10,
      minuten: { aerzte: 1100 },
    });
    expect(teil.urteil).toBe("gruen");
    expect(teil.luecken).toHaveLength(4);
    expect(teil.text).not.toBe("Allgemeine Psychiatrie (Erwachsene): alle Berufsgruppen erfüllen die Vorgabe.");
    expect(teil.text).toMatch(/4 Gruppe\(n\) ohne erfasste Minuten/);

    const nullPat = pruefeWoche({
      bereich: "psych_erwachsene",
      art: "vollstationaer",
      datum: "2026-12-31",
      patienten: 0,
      minuten: { aerzte: 10 },
    });
    expect(nullPat.urteil).toBe("grau");
    expect(nullPat.grund).toBe("nichtBewertbar");
    expect(nullPat.text).not.toContain("alle Berufsgruppen erfüllen");
  });
});

describe("W13B-6: Keine internen Dateinamen in tarifvorlagen.mjs & keine doppelte fachkraftAnteilZiel-Fehlermeldung", () => {
  it("nennt bdsw-quellen-2026-2027.mjs nicht in Nutzertexten von bdsw-by-2025", () => {
    const byVorlage = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-by-2025");
    expect(byVorlage).toBeDefined();
    const json = JSON.stringify(byVorlage);
    expect(json).not.toContain("bdsw-quellen-2026-2027.mjs");
    for (const id of ["sonntag-tag", "sonntag-nacht"]) {
      const z = byVorlage.zuschlagssaetze.find((e) => e.id === id);
      expect(z?.wert).toBeNull();
      expect(z?.aktiv).toBe(false);
      expect(z?.bedingung).toMatch(/BDSW-Tarifregister/);
    }
  });

  it("meldet fachkraftAnteilZiel außerhalb [0, 1] nur einmal", () => {
    const rw = vorlageFuerBranchenpaket("klinik");
    rw.pflegePersonalbemessungS113c.fachkraftAnteilZiel = 1.5;
    const val = validiereBranchenregelwerk(rw);
    expect(val.ok).toBe(false);
    const treffer = val.fehler.filter((f) => f.includes("fachkraftAnteilZiel"));
    expect(treffer).toHaveLength(1);
  });
});
