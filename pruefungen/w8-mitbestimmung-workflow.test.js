/* ==========================================================================
   W8 — Formales BR-/PR-/MAV-Mitbestimmungs- und Freigabeverfahren
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CENTRIC_MITBESTIMMUNG_WORKFLOW,
  GENEHMIGT_DURCH_ZEITABLAUF,
  WORKFLOW_GEGENSTAENDE,
  mitbestimmungWorkflowAktiv,
  gegenstandSnapshotHash,
  vorgangErstellen,
  workflowUebergang,
  auflageErfuellen,
  fristStatusPruefen,
  pruefeWorkflowVerlauf,
} from "../server/lib/mitbestimmung-workflow.mjs";
import { MitbestimmungsWorkflowSicht } from "../src/module/betriebsrat-sicht.js";
import { sha256Hex } from "../server/lib/monatsabschluss.mjs";

const LEITUNG = { rolle: "leitung", person: "l1", rechte: ["org.edit", "plan.publish"], einheit: "ALLE" };
const PLANER = { rolle: "planer", person: "p1", rechte: ["plan.publish"], einheit: "e1" };
const BR_ALLE = { rolle: "betriebsrat", person: "br1", rechte: [], einheit: "ALLE" };
const BR_E1 = { rolle: "betriebsrat", person: "br-e1", rechte: [], einheit: "einheit:e1" };
const BR_E2 = { rolle: "betriebsrat", person: "br-e2", rechte: [], einheit: "einheit:e2" };
const MAV_E1 = { rolle: "mav", person: "mav1", rechte: [], einheit: "e1" };
const PR_ALLE = { rolle: "personalrat", person: "pr1", rechte: [], einheit: "ALLE" };
const SNAPSHOT = { monat: "2027-01", zellen: { "p1|2027-01-01": "F" } };
const HASH = gegenstandSnapshotHash(SNAPSHOT);
const AN = { aktiviert: true };

function erstelleVorgang(extra = {}) {
  const r = vorgangErstellen({
    id: "v-1",
    gegenstand: "monatsplan",
    titel: "Dienstplan Januar 2027",
    geltungsbereich: "einheit:e1",
    snapshot: SNAPSHOT,
    fristBis: "2026-12-20",
    am: "2026-12-10T08:00:00.000Z",
    akteur: LEITUNG,
    ...extra,
  }, AN);
  expect(r.ok, r.grund).toBe(true);
  return r.vorgang;
}

describe("W8 Default-Schalter & Konstanten", () => {
  it("CENTRIC_MITBESTIMMUNG_WORKFLOW und GENEHMIGT_DURCH_ZEITABLAUF sind strikt false", () => {
    expect(CENTRIC_MITBESTIMMUNG_WORKFLOW).toBe(false);
    expect(GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);
    expect(mitbestimmungWorkflowAktiv({})).toBe(false);
    expect(mitbestimmungWorkflowAktiv({ CENTRIC_MITBESTIMMUNG_WORKFLOW: "TRUE" })).toBe(false);
    expect(mitbestimmungWorkflowAktiv({ CENTRIC_MITBESTIMMUNG_WORKFLOW: "1" })).toBe(false);
    expect(mitbestimmungWorkflowAktiv({ CENTRIC_MITBESTIMMUNG_WORKFLOW: "true" })).toBe(true);

    const aus = vorgangErstellen({
      id: "v-off", gegenstand: "monatsplan", titel: "Gesperrt", geltungsbereich: "ALLE",
      snapshot: SNAPSHOT, am: "2026-12-10T08:00:00.000Z", akteur: LEITUNG,
    });
    expect(aus.ok).toBe(false);
    expect(aus.code).toBe("WORKFLOW_DEAKTIVIERT");
  });

  it("akzeptiert alle 5 Gegenstände und lehnt unbekannte ab", () => {
    expect(WORKFLOW_GEGENSTAENDE).toEqual(["monatsplan", "regelwerk", "tarifvorlage", "branchenmodul", "vereinbarung"]);
    for (const g of WORKFLOW_GEGENSTAENDE) {
      expect(erstelleVorgang({ id: `v-${g}`, gegenstand: g }).gegenstand).toBe(g);
    }
    const schlecht = vorgangErstellen({
      id: "v-x", gegenstand: "unbekannt", titel: "X", geltungsbereich: "ALLE",
      snapshot: {}, am: "2026-12-10T08:00:00.000Z", akteur: LEITUNG,
    }, AN);
    expect(schlecht.ok).toBe(false);
    expect(schlecht.code).toBe("GEGENSTAND_UNGUELTIG");
  });
});

describe("W8 Statusmaschine, Auflagen & Endzustände", () => {
  it("durchläuft entwurf → vorgelegt → stellungnahme → zugestimmt → wirksam → widerrufen", () => {
    let v = erstelleVorgang();
    v = workflowUebergang(v, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "zugestimmt", am: "2026-12-12T09:00:00.000Z", akteur: MAV_E1, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "wirksam", am: "2026-12-13T09:00:00.000Z", akteur: LEITUNG, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "widerrufen", am: "2026-12-14T09:00:00.000Z", akteur: PR_ALLE, aktuellerSnapshotHash: HASH, begruendung: "Nachträglicher Einwand" }, AN).vorgang;
    expect(v.status).toBe("widerrufen");
    expect(v.verlauf).toHaveLength(6);
    expect(pruefeWorkflowVerlauf(v)).toEqual({ ok: true });
    // Von widerrufen geht kein Übergang mehr
    expect(workflowUebergang(v, { zielStatus: "wirksam", am: "2026-12-15T09:00:00.000Z", akteur: BR_ALLE, aktuellerSnapshotHash: HASH }, AN).code).toBe("UEBERGANG_UNZULAESSIG");
  });

  it("erzwingt dokumentierten Erfüllungsvermerk je Auflage vor mit_auflagen → wirksam", () => {
    let v = erstelleVorgang();
    v = workflowUebergang(v, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN).vorgang;

    const ohneAuflagen = workflowUebergang(v, { zielStatus: "mit_auflagen", am: "2026-12-12T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH, auflagen: [] }, AN);
    expect(ohneAuflagen.ok).toBe(false);
    expect(ohneAuflagen.code).toBe("AUFLAGEN_FEHLEN");

    v = workflowUebergang(v, {
      zielStatus: "mit_auflagen",
      am: "2026-12-12T09:00:00.000Z",
      akteur: BR_E1,
      aktuellerSnapshotHash: HASH,
      auflagen: [
        { id: "a1", text: "Ruhezeit-Nachweis ergänzen" },
        { id: "a2", text: "Springer-Pool benennen" },
      ],
    }, AN).vorgang;

    // Direkt wirksam trotz offener Auflagen verweigert
    expect(workflowUebergang(v, { zielStatus: "wirksam", am: "2026-12-13T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN).code).toBe("AUFLAGEN_OFFEN");

    // Fehlendes aktuellerSnapshotHash bei auflageErfuellen → HASH_DRIFT
    expect(auflageErfuellen(v, { auflageId: "a1", nachweis: "Nachweis in Anlage 1", am: "2026-12-13T08:00:00.000Z", akteur: LEITUNG }, AN).code).toBe("HASH_DRIFT");

    v = auflageErfuellen(v, { auflageId: "a1", nachweis: "Nachweis in Anlage 1", am: "2026-12-13T08:00:00.000Z", akteur: LEITUNG, aktuellerSnapshotHash: HASH }, AN).vorgang;
    expect(workflowUebergang(v, { zielStatus: "wirksam", am: "2026-12-13T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN).code).toBe("AUFLAGEN_OFFEN");

    v = auflageErfuellen(v, { auflageId: "a2", nachweis: "Poolliste beigefügt", am: "2026-12-13T09:30:00.000Z", akteur: LEITUNG, aktuellerSnapshotHash: HASH }, AN).vorgang;
    // Leitung darf nach mit_auflagen nicht selbst wirksam setzen
    expect(workflowUebergang(v, { zielStatus: "wirksam", am: "2026-12-13T10:00:00.000Z", akteur: LEITUNG, aktuellerSnapshotHash: HASH }, AN).code).toBe("ROLLENTRENNUNG");

    const ok = workflowUebergang(v, { zielStatus: "wirksam", am: "2026-12-13T10:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN);
    expect(ok.ok).toBe(true);
    expect(ok.vorgang.status).toBe("wirksam");
    expect(pruefeWorkflowVerlauf(ok.vorgang)).toEqual({ ok: true });
  });

  it("behandelt abgelehnt als Endzustand (nie wirksam)", () => {
    let v = erstelleVorgang();
    v = workflowUebergang(v, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "abgelehnt", am: "2026-12-12T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN).vorgang;
    expect(workflowUebergang(v, { zielStatus: "wirksam", am: "2026-12-13T09:00:00.000Z", akteur: LEITUNG, aktuellerSnapshotHash: HASH }, AN).code).toBe("UEBERGANG_UNZULAESSIG");
    expect(workflowUebergang(v, { zielStatus: "wirksam", am: "2026-12-13T09:00:00.000Z", akteur: BR_ALLE, aktuellerSnapshotHash: HASH }, AN).code).toBe("UEBERGANG_UNZULAESSIG");
  });
});

describe("W8 Hash-Drift, Fristfiktion, Rollentrennung & Geltungsbereich", () => {
  it("erzwingt aktuellerSnapshotHash nach Vorlage und validiert Hash-Format im Entwurf", () => {
    const entwurf = erstelleVorgang();
    const badFormat = workflowUebergang(entwurf, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG, aktuellerSnapshotHash: "kein-sha256" }, AN);
    expect(badFormat.ok).toBe(false);
    expect(badFormat.code).toBe("SNAPSHOT_HASH_UNGUELTIG");

    const v = workflowUebergang(entwurf, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG }, AN).vorgang;
    const ohneHash = workflowUebergang(v, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: BR_E1 }, AN);
    expect(ohneHash.ok).toBe(false);
    expect(ohneHash.code).toBe("HASH_DRIFT");
    expect(ohneHash.neuerVorgangErforderlich).toBe(true);

    const geaendertHash = gegenstandSnapshotHash({ ...SNAPSHOT, zellen: { "p1|2027-01-01": "N" } });
    const drift = workflowUebergang(v, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: geaendertHash }, AN);
    expect(drift.ok).toBe(false);
    expect(drift.code).toBe("HASH_DRIFT");
    expect(drift.neuerVorgangErforderlich).toBe(true);
  });

  it("lässt Fristablauf niemals stillschweigend zustimmen", () => {
    let v = erstelleVorgang({ fristBis: "2026-12-15" });
    v = workflowUebergang(v, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG }, AN).vorgang;
    const f = fristStatusPruefen(v, { heute: "2026-12-22" });
    expect(f.fristUeberschritten).toBe(true);
    expect(f.genehmigtDurchZeitablauf).toBe(false);
    expect(f.automatischWirksam).toBe(false);
    expect(f.status).toBe("vorgelegt");
    expect(f.hinweis).toMatch(/keine stillschweigende Zustimmung/);
  });

  it("trennt strikt Leitungsrechte (inkl. roles.assign/plan.edit.all/staff.edit) & Nicht-Array-rechte", () => {
    let v = erstelleVorgang();
    v = workflowUebergang(v, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: PLANER }, AN).vorgang;
    for (const bad of [
      LEITUNG,
      PLANER,
      { rolle: "betriebsrat", person: "mix1", rechte: ["org.edit"], einheit: "ALLE" },
      { rolle: "mav", person: "mix2", rechte: ["plan.publish"], einheit: "ALLE" },
      { rolle: "betriebsrat", person: "mix3", rechte: ["roles.assign"], einheit: "ALLE" },
      { rolle: "betriebsrat", person: "mix4", rechte: ["plan.edit.all"], einheit: "ALLE" },
      { rolle: "personalrat", person: "mix5", rechte: ["staff.edit"], einheit: "ALLE" },
      { rolle: "betriebsrat", person: "bad1", rechte: "org.edit", einheit: "ALLE" },
      { rolle: "betriebsrat", person: "bad2", rechte: new Set(["org.edit"]), einheit: "ALLE" },
    ]) {
      const r = workflowUebergang(v, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: bad, aktuellerSnapshotHash: HASH }, AN);
      expect(r.ok, JSON.stringify(bad)).toBe(false);
      expect(r.code, JSON.stringify(bad)).toBe("ROLLENTRENNUNG");
    }
  });

  it("isoliert einheit:<id> und weist unklaren Geltungsbereich fail-closed ab", () => {
    let vE1 = erstelleVorgang({ geltungsbereich: "einheit:e1" });
    vE1 = workflowUebergang(vE1, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG }, AN).vorgang;
    expect(workflowUebergang(vE1, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: BR_E2, aktuellerSnapshotHash: HASH }, AN).code).toBe("GELTUNGSBEREICH_FREMD");
    expect(workflowUebergang(vE1, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: { ...BR_E1, einheit: null }, aktuellerSnapshotHash: HASH }, AN).code).toBe("GELTUNGSBEREICH_UNKLAR");
    expect(workflowUebergang(vE1, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN).ok).toBe(true);

    let vAlle = erstelleVorgang({ id: "v-alle", geltungsbereich: "ALLE" });
    vAlle = workflowUebergang(vAlle, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG }, AN).vorgang;
    expect(workflowUebergang(vAlle, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN).code).toBe("GELTUNGSBEREICH_FREMD");
    expect(workflowUebergang(vAlle, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: BR_ALLE, aktuellerSnapshotHash: HASH }, AN).ok).toBe(true);

    for (const unklar of [null, "", "einheit:", "einheit:ALLE", "e1"]) {
      const r = vorgangErstellen({
        id: "v-u", gegenstand: "monatsplan", titel: "Unklar", geltungsbereich: unklar,
        snapshot: SNAPSHOT, am: "2026-12-10T08:00:00.000Z", akteur: LEITUNG,
      }, AN);
      expect(r.ok, String(unklar)).toBe(false);
      expect(r.code).toBe("GELTUNGSBEREICH_UNKLAR");
    }
  });

  it("bindet id, gegenstand, fristBis, geltungsbereich, auflagen und Kontinuität an die Hash-Kette", () => {
    let v = erstelleVorgang();
    v = workflowUebergang(v, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, {
      zielStatus: "mit_auflagen", am: "2026-12-12T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH,
      auflagen: [{ id: "a1", text: "Nachweis" }],
    }, AN).vorgang;
    expect(pruefeWorkflowVerlauf(v)).toEqual({ ok: true });

    const manipuliert = [
      { ...v, verlauf: [{ ...v.verlauf[0], begruendung: "manipuliert" }, ...v.verlauf.slice(1)] },
      { ...v, geltungsbereich: "einheit:e2" },
      { ...v, id: "v-gefälscht" },
      { ...v, gegenstand: "vereinbarung" },
      { ...v, fristBis: "2099-12-31" },
      { ...v, auflagen: [{ id: "a1", text: "Nachweis", erfuellt: true, erfuellung: { nachweis: "fake", am: "x", durch: "l1" } }] },
      { ...v, auflagen: null },
    ];
    for (const m of manipuliert) {
      expect(pruefeWorkflowVerlauf(m).ok).toBe(false);
      expect(workflowUebergang(m, { zielStatus: "wirksam", am: "2026-12-13T09:00:00.000Z", akteur: BR_E1, aktuellerSnapshotHash: HASH }, AN).code).toBe("VERLAUF_UNGUELTIG");
    }
    expect(auflageErfuellen({ ...v, auflagen: null }, { auflageId: "a1", nachweis: "x", am: "2026-12-13T09:00:00.000Z", akteur: LEITUNG, aktuellerSnapshotHash: HASH }, AN).code).toBe("VERLAUF_UNGUELTIG");
  });

  it("erweitert Rollentrennung, Snapshot-Pflicht, Einmal-Erfüllung & Verlauf-Rollenprüfung (B-09)", () => {
    // 1. Fehlendes snapshot (undefined / null) wird abgewiesen
    for (const snap of [undefined, null]) {
      const ohneSnap = vorgangErstellen({
        id: "v-nosnap", gegenstand: "tarifvorlage", titel: "Ohne Snapshot", geltungsbereich: "ALLE",
        snapshot: snap, am: "2026-12-10T08:00:00.000Z", akteur: LEITUNG,
      }, AN);
      expect(ohneSnap.ok, String(snap)).toBe(false);
      expect(ohneSnap.code, String(snap)).toBe("SNAPSHOT_FEHLT");
    }

    // 2. Zusätzliche Schreib-/Genehmigungsrechte sowie Whitespace/Großschreibung auf Vertretungsrollen werden abgewiesen
    let v = erstelleVorgang();
    v = workflowUebergang(v, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG }, AN).vorgang;
    for (const badRechte of [["plan.edit.unit"], ["req.approve.unit"], ["req.approve.all"], ["shift.edit"], ["pattern.edit"], ["*"], [" ORG.EDIT "], ["Plan.Publish"]]) {
      const r = workflowUebergang(v, {
        zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z",
        akteur: { rolle: "mav", person: "mav-bad", rechte: badRechte, einheit: "e1" },
        aktuellerSnapshotHash: HASH,
      }, AN);
      expect(r.ok, JSON.stringify(badRechte)).toBe(false);
      expect(r.code, JSON.stringify(badRechte)).toBe("ROLLENTRENNUNG");
    }

    // 3. Bereits erfüllte Auflage kann nicht stillschweigend überschrieben werden
    v = workflowUebergang(v, { zielStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z", akteur: MAV_E1, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, {
      zielStatus: "mit_auflagen", am: "2026-12-12T09:00:00.000Z", akteur: MAV_E1, aktuellerSnapshotHash: HASH,
      auflagen: [{ id: "a1", text: "Nachweis 1" }],
    }, AN).vorgang;
    const erf1 = auflageErfuellen(v, { auflageId: "a1", nachweis: "Erster Nachweis", am: "2026-12-13T08:00:00.000Z", akteur: LEITUNG, aktuellerSnapshotHash: HASH }, AN);
    expect(erf1.ok).toBe(true);
    const erf2 = auflageErfuellen(erf1.vorgang, { auflageId: "a1", nachweis: "Zweiter Nachweis", am: "2026-12-13T09:00:00.000Z", akteur: LEITUNG, aktuellerSnapshotHash: HASH }, AN);
    expect(erf2.ok).toBe(false);
    expect(erf2.code).toBe("AUFLAGE_BEREITS_ERFUELLT");

    // 4. Gefälschte Verlaufsketten mit *gültigen* Hashes: falsche Rolle oder wirksam ohne erfüllte Auflagen
    const kanon = (x) => {
      if (x === undefined) return "null";
      if (x === null || typeof x !== "object") return JSON.stringify(x);
      if (Array.isArray(x)) return `[${x.map(kanon).join(",")}]`;
      return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanon(x[k])}`).join(",")}}`;
    };
    const mitHash = (e) => ({ ...e, hash: sha256Hex(kanon(e)) });
    const e0 = v.verlauf[0];
    const e1 = v.verlauf[1];
    const e2 = v.verlauf[2];
    const fakeRolle = mitHash({
      nr: 3, art: "status", vorgangId: v.id, gegenstand: v.gegenstand, fristBis: v.fristBis,
      vonStatus: "vorgelegt", nachStatus: "stellungnahme", am: "2026-12-11T09:00:00.000Z",
      durch: "l1", rolle: "leitung", geltungsbereich: v.geltungsbereich, snapshotHash: HASH,
      auflagenHash: e1.auflagenHash, begruendung: null, vorher: e1.hash,
    });
    expect(pruefeWorkflowVerlauf({ ...v, status: "stellungnahme", auflagen: [], verlauf: [e0, e1, fakeRolle] }).ok).toBe(false);

    const leerAuflagenHash = sha256Hex("[]");
    const fakeMitOhne = mitHash({
      nr: 4, art: "status", vorgangId: v.id, gegenstand: v.gegenstand, fristBis: v.fristBis,
      vonStatus: "stellungnahme", nachStatus: "mit_auflagen", am: "2026-12-12T09:00:00.000Z",
      durch: "mav1", rolle: "mav", geltungsbereich: v.geltungsbereich, snapshotHash: HASH,
      auflagenHash: leerAuflagenHash, begruendung: null, vorher: e2.hash,
    });
    expect(pruefeWorkflowVerlauf({ ...v, status: "mit_auflagen", auflagen: [], verlauf: [e0, e1, e2, fakeMitOhne] }).ok).toBe(false);

    const e3 = v.verlauf[3];
    const fakeWirksamOffen = mitHash({
      nr: 5, art: "status", vorgangId: v.id, gegenstand: v.gegenstand, fristBis: v.fristBis,
      vonStatus: "mit_auflagen", nachStatus: "wirksam", am: "2026-12-13T10:00:00.000Z",
      durch: "mav1", rolle: "mav", geltungsbereich: v.geltungsbereich, snapshotHash: HASH,
      auflagenHash: e3.auflagenHash, begruendung: null, vorher: e3.hash,
    });
    expect(pruefeWorkflowVerlauf({ ...v, status: "wirksam", verlauf: [e0, e1, e2, e3, fakeWirksamOffen] }).ok).toBe(false);

    // 5. Review P2: Austausch der Auflagen im status-Übergang mit_auflagen -> wirksam, sowie fehlende/Vertretungs-Rolle bei erstellt/vorgelegt
    const gefaelschteAuflagen = [{ id: "a1", text: "Nachweis 1", erfuellt: true, erfuellung: { nachweis: "fake", am: "2026-12-13T09:00:00.000Z", durch: "l1", rolle: "leitung" } }];
    const fakeWirksamTausch = mitHash({
      nr: 5, art: "status", vorgangId: v.id, gegenstand: v.gegenstand, fristBis: v.fristBis,
      vonStatus: "mit_auflagen", nachStatus: "wirksam", am: "2026-12-13T10:00:00.000Z",
      durch: "mav1", rolle: "mav", geltungsbereich: v.geltungsbereich, snapshotHash: HASH,
      auflagenHash: sha256Hex(kanon(gefaelschteAuflagen)), begruendung: null, vorher: e3.hash,
    });
    expect(pruefeWorkflowVerlauf({ ...v, status: "wirksam", auflagen: gefaelschteAuflagen, verlauf: [e0, e1, e2, e3, fakeWirksamTausch] }).ok).toBe(false);

    const { hash: _h0, ...e0Rest } = e0;
    void _h0;
    const e0Vertretung = mitHash({ ...e0Rest, rolle: "betriebsrat" });
    expect(pruefeWorkflowVerlauf({ ...v, status: "entwurf", auflagen: [], verlauf: [e0Vertretung] }).ok).toBe(false);
    const e1OhneRolle = mitHash({
      nr: 2, art: "status", vorgangId: v.id, gegenstand: v.gegenstand, fristBis: v.fristBis,
      vonStatus: "entwurf", nachStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z",
      durch: "l1", rolle: "", geltungsbereich: v.geltungsbereich, snapshotHash: HASH,
      auflagenHash: e0.auflagenHash, begruendung: null, vorher: e0.hash,
    });
    expect(pruefeWorkflowVerlauf({ ...v, status: "vorgelegt", auflagen: [], verlauf: [e0, e1OhneRolle] }).ok).toBe(false);
  });
});

describe("W8 UI-Sicht src/module/betriebsrat-sicht.js", () => {
  it("bleibt bei Default-Schalter false unsichtbar, zeigt BR/PR/MAV lesend und sichert Status-Lookup ab", () => {
    let v = erstelleVorgang({ fristBis: "2026-12-15" });
    v = workflowUebergang(v, { zielStatus: "vorgelegt", am: "2026-12-10T09:00:00.000Z", akteur: LEITUNG }, AN).vorgang;
    const mMav = {
      einstellungen: { mitbestimmungsnachweis: { vertretung: "mav" } },
      mitbestimmungsVorgaenge: [v, { ...v, id: "v-proto", status: "constructor" }],
    };
    expect(renderToStaticMarkup(h(MitbestimmungsWorkflowSicht, { m: mMav, heute: "2026-12-22" }))).toBe("");

    const html = renderToStaticMarkup(h(MitbestimmungsWorkflowSicht, { m: mMav, heute: "2026-12-22", aktiviert: true }));
    expect(html).toContain("Mitarbeitervertretung");
    expect(html).toContain("Dienstplan Januar 2027");
    expect(html).toContain("keine stillschweigende Zustimmung");
    expect(html).toContain("Hash-Kette geprüft");
    expect(html).toContain("· constructor");
    expect(html).not.toMatch(/function Object/);
    expect(html).not.toMatch(/<button|<input|<textarea|<select/);
  });
});
