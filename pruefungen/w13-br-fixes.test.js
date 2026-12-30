/* ==========================================================================
   Wave 13B — Regressionstests für alle 6 reproduzierten BR-Befunde:
     1. P1: Personengebundener BR erhält `einheit` über `sitz.einheit` -> Workflow-Buttons sichtbar
     2. P1 SoD: `auflageErfuellen` / `pruefeWorkflowVerlauf` verweigern BR-Eigen­erfüllung (ROLLENTRENNUNG)
     3. P1 Mobile: `.tourleiste:not([data-eingeklappt="ja"])` stapelt Spalten vertikal unter <= 599px
     4. P1 Crash: `Lagebild` stürzt bei fehlendem `m.anfragen` nicht mehr ab
     5. P2 Datenschutz: `vorgabenBetriebsratSicht` lässt `beschreibung` bei `geltung.art === "personen"` weg
     6. P2 Demo-UI: `KiSteuerung` blendet `Pausierung bei der Leitung verlangen` & `Pause setzen` bei `demo: true` aus
   Ausschließlich synthetische Daten.
   ========================================================================== */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { erlaubteWorkflowAktionen } from "../src/module/betriebsrat-sicht.js";
import {
  auflageErfuellen,
  gegenstandSnapshotHash,
  istVertretungsAkteur,
  istVorlageBerechtigt,
  pruefeWorkflowVerlauf,
  vorgangErstellen,
  workflowUebergang,
} from "../server/lib/mitbestimmung-workflow.mjs";
import { akteurAusSitzung } from "../server/lib/mitbestimmung-weg.mjs";
import { vorgabenBetriebsratSicht } from "../server/lib/vorgaben.mjs";
import { sha256Hex } from "../server/lib/monatsabschluss.mjs";
import { Lagebild } from "../src/ansichten/lagebild.jsx";
import { KiSteuerung, KI_STEUERUNG_TEXTE } from "../src/ansichten/ki-steuerung.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

describe("Wave 13B — BR Mitbestimmung, RBAC, Privacy & Mobile Tour Fixes", () => {
  it("1. Propagiert einheit auf sitz und schaltet Mitbestimmungs-Workflow-Aktionen für personengebundenen BR frei", () => {
    const speicherJs = lies("src/speicher.js");
    const appJsx = lies("src/App.jsx");
    expect(speicherJs).toContain('typeof daten.einheit === "string" && daten.einheit.trim() ? { einheit: daten.einheit } : {}');
    expect(appJsx).toContain('typeof (SP.zugangsdaten() || {}).einheit === "string" && (SP.zugangsdaten() || {}).einheit.trim() ? { einheit: (SP.zugangsdaten() || {}).einheit } : {}');

    const snapshot = { monat: "2027-01" };
    const created = vorgangErstellen({
      id: "mb-w13-1",
      gegenstand: "monatsplan",
      titel: "Plan Januar 2027",
      geltungsbereich: "einheit:e-a",
      snapshot,
      fristBis: "2027-01-10",
      am: "2026-12-30T08:00:00.000Z",
      akteur: { rolle: "leitung", person: "p-lt", einheit: "ALLE" },
      begruendung: "Synthetisch",
    }, { aktiviert: true });
    expect(created.ok).toBe(true);
    const vorgelegt = workflowUebergang(created.vorgang, {
      zielStatus: "vorgelegt",
      am: "2026-12-30T08:05:00.000Z",
      akteur: { rolle: "leitung", person: "p-lt", einheit: "ALLE" },
      aktuellerSnapshotHash: created.vorgang.snapshotHash,
    }, { aktiviert: true });
    expect(vorgelegt.ok).toBe(true);

    // Personengebundener BR (ohne sichtGeltung, aber mit sitz.einheit = "ALLE") darf entscheiden
    const personBrAlle = erlaubteWorkflowAktionen(vorgelegt.vorgang, {
      rolle: "kunde",
      zugangRolle: "betriebsrat",
      einheit: "ALLE",
      mandant: { id: "m-1" },
      person: { id: "p-br", rolle: "betriebsrat" },
    });
    expect(personBrAlle.uebergaenge).toContain("stellungnahme");
    expect(personBrAlle.anlegen).toBe(false);
    expect(personBrAlle.auflagenErfuellen).toBe(false);

    // Einheitsspezifischer BR für eigene Einheit darf entscheiden
    const personBrEigene = erlaubteWorkflowAktionen(vorgelegt.vorgang, {
      rolle: "kunde",
      zugangRolle: "betriebsrat",
      einheit: "e-a",
      mandant: { id: "m-1" },
      person: { id: "p-br", rolle: "betriebsrat" },
    });
    expect(personBrEigene.uebergaenge).toContain("stellungnahme");

    // Einheitsspezifischer BR für fremde Einheit bleibt blockiert (fail-closed)
    const personBrFremd = erlaubteWorkflowAktionen(vorgelegt.vorgang, {
      rolle: "kunde",
      zugangRolle: "betriebsrat",
      einheit: "e-b",
      mandant: { id: "m-1" },
      person: { id: "p-br", rolle: "betriebsrat" },
    });
    expect(personBrFremd.uebergaenge).toEqual([]);

    // Ohne sitz.einheit und ohne sichtGeltung bleibt es fail-closed
    const personBrOhne = erlaubteWorkflowAktionen(vorgelegt.vorgang, {
      rolle: "kunde",
      zugangRolle: "betriebsrat",
      mandant: { id: "m-1" },
      person: { id: "p-br", rolle: "betriebsrat" },
    });
    expect(personBrOhne.uebergaenge).toEqual([]);
  });

  it("2. Verhindert BR-Selbsterfüllung eigener Auflagen in auflageErfuellen und pruefeWorkflowVerlauf (SoD)", () => {
    const AN = { aktiviert: true };
    const LT = { rolle: "leitung", person: "p-lt", einheit: "ALLE" };
    const BR = { rolle: "betriebsrat", person: "p-br", einheit: "e-a" };
    const snapshot = { regel: "schichtfolge" };
    const HASH = gegenstandSnapshotHash(snapshot);

    let v = vorgangErstellen({
      id: "mb-w13-sod",
      gegenstand: "regelwerk",
      titel: "BV Pause",
      geltungsbereich: "einheit:e-a",
      snapshot,
      fristBis: "2027-01-15",
      am: "2026-12-30T08:00:00.000Z",
      akteur: LT,
    }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "vorgelegt", am: "2026-12-30T08:05:00.000Z", akteur: LT, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "stellungnahme", am: "2026-12-30T08:10:00.000Z", akteur: BR, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, {
      zielStatus: "mit_auflagen",
      am: "2026-12-30T08:15:00.000Z",
      akteur: BR,
      aktuellerSnapshotHash: HASH,
      auflagen: [{ id: "au-1", text: "Pause nachweisen" }],
    }, AN).vorgang;

    const brVersuch = auflageErfuellen(v, {
      auflageId: "au-1",
      nachweis: "BR selbst erfüllt",
      am: "2026-12-30T08:20:00.000Z",
      akteur: BR,
      aktuellerSnapshotHash: HASH,
    }, AN);
    expect(brVersuch.ok).toBe(false);
    expect(brVersuch.code).toBe("ROLLENTRENNUNG");

    // Auch direkt wirksam bleibt gesperrt
    const fruehWirksam = workflowUebergang(v, {
      zielStatus: "wirksam",
      am: "2026-12-30T08:22:00.000Z",
      akteur: BR,
      aktuellerSnapshotHash: HASH,
    }, AN);
    expect(fruehWirksam.ok).toBe(false);
    expect(fruehWirksam.code).toBe("AUFLAGEN_OFFEN");

    // Hash-gültiger manipulierter Verlauf mit auflage-erfuellt durch betriebsrat wird abgewiesen
    const kanon = (x) => {
      if (x === undefined) return "null";
      if (x === null || typeof x !== "object") return JSON.stringify(x);
      if (Array.isArray(x)) return `[${x.map(kanon).join(",")}]`;
      return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanon(x[k])}`).join(",")}}`;
    };
    const prev = v.verlauf[v.verlauf.length - 1];
    const neueAuflagen = [{ id: "au-1", text: "Pause nachweisen", erfuellt: true, erfuellung: { nachweis: "Fake", am: "2026-12-30T08:21:00.000Z", durch: "p-br", rolle: "betriebsrat" } }];
    const e0 = {
      nr: v.verlauf.length + 1,
      art: "auflage-erfuellt",
      vorgangId: v.id,
      gegenstand: v.gegenstand,
      fristBis: v.fristBis,
      vonStatus: "mit_auflagen",
      nachStatus: "mit_auflagen",
      am: "2026-12-30T08:21:00.000Z",
      durch: "p-br",
      rolle: "betriebsrat",
      geltungsbereich: v.geltungsbereich,
      snapshotHash: HASH,
      auflagenHash: sha256Hex(kanon(neueAuflagen)),
      begruendung: "au-1: Fake",
      vorher: prev.hash,
    };
    const fakeEintrag = { ...e0, hash: sha256Hex(kanon(e0)) };
    expect(pruefeWorkflowVerlauf({ ...v, auflagen: neueAuflagen, verlauf: [...v.verlauf, fakeEintrag] }).ok).toBe(false);

    // Leitung darf weiterhin erfüllen, danach setzt BR wirksam
    const ltOk = auflageErfuellen(v, {
      auflageId: "au-1",
      nachweis: "Dokumentiert",
      am: "2026-12-30T08:25:00.000Z",
      akteur: LT,
      aktuellerSnapshotHash: HASH,
    }, AN);
    expect(ltOk.ok).toBe(true);
    const brWirksam = workflowUebergang(ltOk.vorgang, {
      zielStatus: "wirksam",
      am: "2026-12-30T08:30:00.000Z",
      akteur: BR,
      aktuellerSnapshotHash: HASH,
    }, AN);
    expect(brWirksam.ok).toBe(true);
  });

  it("3. Stapelt ausgeklappte .tourleiste auf schmalen Ansichten vertikal (ohne eingeklappte Leiste zu brechen)", () => {
    const css = lies("src/crystal15/crystal.css");
    expect(css).toContain('.tourleiste:not([data-eingeklappt="ja"]) > div:nth-child(2)');
    expect(css).toContain("flex-direction: column;");
    expect(css).toContain('.tourleiste:not([data-eingeklappt="ja"]) > div:nth-child(2) > div');
    expect(css).toContain("flex: 0 0 auto !important;");
  });

  it("4. Lagebild stürzt bei fehlendem m.anfragen (undefined) nicht ab", () => {
    const sitz = {
      rolle: "kunde",
      person: { id: "p-br", rolle: "betriebsrat", bereich: "ALLE", vorname: "Bea", nachname: "BR" },
      mandant: {
        id: "m-sparse",
        name: "Sparse Klinik",
        einheitLabel: "Station",
        standorte: [],
        einheiten: [{ id: "e-a", name: "Station A", aktiv: true, mindest: 0 }],
        dienstarten: [{ id: "da-f", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, min: 0 }],
        zyklus: { tage: ["da-f", "-"] },
        personen: [{ id: "p-br", rolle: "betriebsrat", vorname: "Bea", nachname: "BR", status: "aktiv", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e-a" }] }],
        abweichungen: {},
        abwesenheiten: [],
        einstellungen: {},
        // anfragen bewusst undefined (sparse/legacy Mandant nach sicht.mjs)
      },
    };
    const html = renderToStaticMarkup(h(Lagebild, { sitz, oeffneTag: () => {}, akt: {} }));
    expect(html).toContain("Lagebild");
  });

  it("5. vorgabenBetriebsratSicht entfernt beschreibung nur bei personenbezogenen Vorgaben (geltung.art === 'personen')", () => {
    const out = vorgabenBetriebsratSicht([
      {
        id: "vg-p",
        name: "Vorgabe p",
        beschreibung: "GEHEIME-PERSONEN-BESCHREIBUNG",
        regelart: "zaehlregel",
        parameter: { ereignis: "nacht", vergleich: "hoechstens", wert: 4, zeitraum: "kalendermonat" },
        geltung: { art: "personen", personen: ["p-ma1"] },
        ausnahmen: { personen: ["p-ma2"], teilzeitAnteilig: false },
        status: "aktiv",
      },
      {
        id: "vg-b",
        name: "Betriebsregel",
        beschreibung: "Transparente Regel",
        regelart: "zaehlregel",
        parameter: { ereignis: "sonntag", vergleich: "hoechstens", wert: 2, zeitraum: "kalendermonat" },
        geltung: { art: "betrieb" },
        status: "aktiv",
      },
    ], true);
    expect(out).toHaveLength(2);
    expect(out[0].beschreibung).toBeUndefined();
    expect(out[0].name).toBe("Vorgabe p");
    expect(JSON.stringify(out[0])).not.toContain("GEHEIME-PERSONEN-BESCHREIBUNG");
    expect(JSON.stringify(out[0])).not.toContain("p-ma1");
    expect(JSON.stringify(out[0])).not.toContain("p-ma2");
    expect(out[1].beschreibung).toBe("Transparente Regel");
  });

  it("6. KiSteuerung blendet Pause-Verlangen und Pause-Setzen im Demomodus aus (nicht-Demo bleibt sichtbar)", () => {
    const basisMandant = {
      id: "m-ki",
      einstellungen: {
        kiSteuerung: {
          brPauseWirkt: true,
          betrieb: { an: true, am: "2026-12-01T10:00:00Z", vonRolle: "leitung" },
          betriebsratFrage: { antwort: "nein", am: "2026-12-01T10:00:00Z", vonRolle: "leitung" },
          pause: { aktiv: false, nr: 0, am: "2026-12-01T10:00:00Z", vonRolle: "leitung" },
          leitungPause: { aktiv: false, nr: 0, am: "2026-12-01T10:00:00Z", vonRolle: "leitung" },
          funktionen: {},
          protokoll: [],
        },
      },
    };
    const demoHtml = renderToStaticMarkup(h(KiSteuerung, {
      sitz: { rolle: "kunde", demo: true, mandant: basisMandant, person: { id: "p-br", rolle: "betriebsrat" } },
      akt: {},
    }));
    expect(demoHtml).not.toContain(KI_STEUERUNG_TEXTE.verlangen);
    expect(demoHtml).not.toContain(KI_STEUERUNG_TEXTE.pauseSetzen);

    const echtHtml = renderToStaticMarkup(h(KiSteuerung, {
      sitz: { rolle: "kunde", demo: false, mandant: basisMandant, person: { id: "p-br", rolle: "betriebsrat" } },
      akt: {},
    }));
    expect(echtHtml).toContain(KI_STEUERUNG_TEXTE.verlangen);
    expect(echtHtml).toContain(KI_STEUERUNG_TEXTE.pauseSetzen);
  });

  it("7. Normalisiert Rollen (.trim().toLowerCase()) im Workflow-Kern (HTTP bleibt fail-closed)", () => {
    const AN = { aktiviert: true };
    const LT_NORM = { rolle: " Leitung ", person: "p-lt", einheit: "ALLE" };
    const BR_NORM = { rolle: " Betriebsrat ", person: "p-br", einheit: "e-a" };
    const snapshot = { regel: "pause-norm" };
    const HASH = gegenstandSnapshotHash(snapshot);

    // Mischrollen mit Groß-/Kleinschreibung oder Whitespace werden fail-closed blockiert
    for (const misch of [
      { rolle: " Betriebsrat ", person: "m1", rechte: ["org.edit"], einheit: "ALLE" },
      { rolle: "MAV", person: "m2", rechte: ["plan.publish"], einheit: "e-a" },
      { rolle: "Personalrat", person: "m3", rechte: ["org.edit"], einheit: "e-a" },
    ]) {
      expect(istVorlageBerechtigt(misch)).toBe(false);
      expect(istVertretungsAkteur(misch)).toBe(false);
      const c = vorgangErstellen({
        id: "mb-w14-misch",
        gegenstand: "regelwerk",
        titel: "Mischrolle",
        geltungsbereich: "einheit:e-a",
        snapshot,
        am: "2026-12-30T08:00:00.000Z",
        akteur: misch,
      }, AN);
      expect(c.ok).toBe(false);
      expect(c.code).toBe("ROLLENTRENNUNG");
    }

    // Direkte Bibliotheksaufrufer dürfen getrimmt / gemischt schreiben; gespeicherte Rolle wird normalisiert
    expect(istVorlageBerechtigt(LT_NORM)).toBe(true);
    expect(istVertretungsAkteur(BR_NORM)).toBe(true);
    const cr = vorgangErstellen({
      id: "mb-w14-norm",
      gegenstand: "regelwerk",
      titel: "BV Normalisierung",
      geltungsbereich: "einheit:e-a",
      snapshot,
      fristBis: "2027-01-15",
      am: "2026-12-30T08:00:00.000Z",
      akteur: LT_NORM,
    }, AN);
    expect(cr.ok).toBe(true);
    expect(cr.eintrag.rolle).toBe("leitung");

    const vorg = workflowUebergang(cr.vorgang, { zielStatus: "vorgelegt", am: "2026-12-30T08:05:00.000Z", akteur: LT_NORM, aktuellerSnapshotHash: HASH }, AN);
    expect(vorg.ok).toBe(true);
    expect(vorg.eintrag.rolle).toBe("leitung");

    const stell = workflowUebergang(vorg.vorgang, { zielStatus: "stellungnahme", am: "2026-12-30T08:10:00.000Z", akteur: BR_NORM, aktuellerSnapshotHash: HASH }, AN);
    expect(stell.ok).toBe(true);
    expect(stell.eintrag.rolle).toBe("betriebsrat");

    const mit = workflowUebergang(stell.vorgang, {
      zielStatus: "mit_auflagen",
      am: "2026-12-30T08:15:00.000Z",
      akteur: BR_NORM,
      aktuellerSnapshotHash: HASH,
      auflagen: [{ id: "au-1", text: "Nachweis" }],
    }, AN);
    expect(mit.ok).toBe(true);

    // Mischrolle bei auflageErfuellen und Vorlage bleibt blockiert
    for (const bad of [
      { rolle: " Betriebsrat ", person: "p-br", rechte: ["org.edit"], einheit: "ALLE" },
      { rolle: "MAV", person: "p-mav", rechte: ["plan.publish"], einheit: "e-a" },
    ]) {
      expect(auflageErfuellen(mit.vorgang, { auflageId: "au-1", nachweis: "X", am: "2026-12-30T08:20:00.000Z", akteur: bad, aktuellerSnapshotHash: HASH }, AN)).toMatchObject({ ok: false, code: "ROLLENTRENNUNG" });
      expect(workflowUebergang(cr.vorgang, { zielStatus: "vorgelegt", am: "2026-12-30T08:05:00.000Z", akteur: bad, aktuellerSnapshotHash: HASH }, AN)).toMatchObject({ ok: false, code: "ROLLENTRENNUNG" });
    }

    const erf = auflageErfuellen(mit.vorgang, { auflageId: "au-1", nachweis: "Dokumentiert", am: "2026-12-30T08:25:00.000Z", akteur: LT_NORM, aktuellerSnapshotHash: HASH }, AN);
    expect(erf.ok).toBe(true);
    expect(erf.eintrag.rolle).toBe("leitung");
    expect(erf.vorgang.auflagen[0].erfuellung.rolle).toBe("leitung");

    // Hash-gültige manipulierte Verlaufseinträge mit Großschreibung/Whitespace auf Vertretungsrollen werden abgewiesen
    const kanon = (x) => {
      if (x === undefined) return "null";
      if (x === null || typeof x !== "object") return JSON.stringify(x);
      if (Array.isArray(x)) return `[${x.map(kanon).join(",")}]`;
      return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanon(x[k])}`).join(",")}}`;
    };
    const mitHash = (e) => ({ ...e, hash: sha256Hex(kanon(e)) });
    const { hash: _h0, ...e0Rest } = cr.vorgang.verlauf[0];
    void _h0;
    const e0Br = mitHash({ ...e0Rest, rolle: " Betriebsrat " });
    expect(pruefeWorkflowVerlauf({ ...cr.vorgang, verlauf: [e0Br] }).ok).toBe(false);

    const { hash: _h1, ...e1Rest } = vorg.vorgang.verlauf[1];
    void _h1;
    const e1Mav = mitHash({ ...e1Rest, rolle: "MAV" });
    expect(pruefeWorkflowVerlauf({ ...vorg.vorgang, verlauf: [vorg.vorgang.verlauf[0], e1Mav] }).ok).toBe(false);

    const prev = mit.vorgang.verlauf[mit.vorgang.verlauf.length - 1];
    const neueAuflagen = [{ id: "au-1", text: "Nachweis", erfuellt: true, erfuellung: { nachweis: "Fake", am: "2026-12-30T08:21:00.000Z", durch: "p-br", rolle: "betriebsrat" } }];
    const eErfBr = mitHash({
      nr: mit.vorgang.verlauf.length + 1,
      art: "auflage-erfuellt",
      vorgangId: mit.vorgang.id,
      gegenstand: mit.vorgang.gegenstand,
      fristBis: mit.vorgang.fristBis,
      vonStatus: "mit_auflagen",
      nachStatus: "mit_auflagen",
      am: "2026-12-30T08:21:00.000Z",
      durch: "p-br",
      rolle: " Betriebsrat ",
      geltungsbereich: mit.vorgang.geltungsbereich,
      snapshotHash: HASH,
      auflagenHash: sha256Hex(kanon(neueAuflagen)),
      begruendung: "au-1: Fake",
      vorher: prev.hash,
    });
    expect(pruefeWorkflowVerlauf({ ...mit.vorgang, auflagen: neueAuflagen, verlauf: [...mit.vorgang.verlauf, eErfBr] }).ok).toBe(false);

    // HTTP-Schicht bleibt strikt fail-closed auf exakten Rollennamen
    expect(akteurAusSitzung({ rolle: " Betriebsrat ", person: "p-br", einheit: "ALLE" }).einheit).toBeUndefined();
    expect(akteurAusSitzung({ rolle: " Leitung ", person: "p-lt", einheit: "ALLE" }).einheit).toBeUndefined();
  });

  it("8. Prüft erfuellung.rolle gegen VERTRETUNGS_ROLLEN (und Pflichtangabe) in pruefeWorkflowVerlauf und workflowUebergang", () => {
    const AN = { aktiviert: true };
    const LT = { rolle: "leitung", person: "p-lt", einheit: "ALLE" };
    const BR = { rolle: "betriebsrat", person: "p-br", einheit: "e-a" };
    const snapshot = { regel: "erfuellung-rolle" };
    const HASH = gegenstandSnapshotHash(snapshot);

    let v = vorgangErstellen({
      id: "mb-w14-erfrolle",
      gegenstand: "regelwerk",
      titel: "BV Erfüllungsrolle",
      geltungsbereich: "einheit:e-a",
      snapshot,
      fristBis: "2027-01-15",
      am: "2026-12-30T08:00:00.000Z",
      akteur: LT,
    }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "vorgelegt", am: "2026-12-30T08:05:00.000Z", akteur: LT, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, { zielStatus: "stellungnahme", am: "2026-12-30T08:10:00.000Z", akteur: BR, aktuellerSnapshotHash: HASH }, AN).vorgang;
    v = workflowUebergang(v, {
      zielStatus: "mit_auflagen",
      am: "2026-12-30T08:15:00.000Z",
      akteur: BR,
      aktuellerSnapshotHash: HASH,
      auflagen: [{ id: "au-1", text: "Nachweis" }],
    }, AN).vorgang;

    const kanon = (x) => {
      if (x === undefined) return "null";
      if (x === null || typeof x !== "object") return JSON.stringify(x);
      if (Array.isArray(x)) return `[${x.map(kanon).join(",")}]`;
      return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanon(x[k])}`).join(",")}}`;
    };
    const prev = v.verlauf[v.verlauf.length - 1];
    for (const badRolle of ["betriebsrat", " Betriebsrat ", "MAV", "", undefined]) {
      const erfuellung = { nachweis: "Fake", am: "2026-12-30T08:21:00.000Z", durch: "p-lt", ...(badRolle === undefined ? {} : { rolle: badRolle }) };
      const neueAuflagen = [{ id: "au-1", text: "Nachweis", erfuellt: true, erfuellung }];
      const e0 = {
        nr: v.verlauf.length + 1,
        art: "auflage-erfuellt",
        vorgangId: v.id,
        gegenstand: v.gegenstand,
        fristBis: v.fristBis,
        vonStatus: "mit_auflagen",
        nachStatus: "mit_auflagen",
        am: "2026-12-30T08:21:00.000Z",
        durch: "p-lt",
        rolle: "leitung",
        geltungsbereich: v.geltungsbereich,
        snapshotHash: HASH,
        auflagenHash: sha256Hex(kanon(neueAuflagen)),
        begruendung: "au-1: Fake",
        vorher: prev.hash,
      };
      const manip = { ...v, auflagen: neueAuflagen, verlauf: [...v.verlauf, { ...e0, hash: sha256Hex(kanon(e0)) }] };
      expect(pruefeWorkflowVerlauf(manip).ok, String(badRolle)).toBe(false);
      expect(workflowUebergang(manip, { zielStatus: "wirksam", am: "2026-12-30T08:30:00.000Z", akteur: BR, aktuellerSnapshotHash: HASH }, AN).ok, String(badRolle)).toBe(false);
    }
  });

  it("9. Trimmt sitz.einheit in erlaubteWorkflowAktionen (Whitespace bei eigener/fremder Einheit)", () => {
    const snapshot = { monat: "2027-02" };
    const created = vorgangErstellen({
      id: "mb-w14-trim",
      gegenstand: "monatsplan",
      titel: "Plan Februar 2027",
      geltungsbereich: "einheit:e-a",
      snapshot,
      am: "2026-12-30T08:00:00.000Z",
      akteur: { rolle: "leitung", person: "p-lt", einheit: "ALLE" },
    }, { aktiviert: true });
    const vorgelegt = workflowUebergang(created.vorgang, {
      zielStatus: "vorgelegt",
      am: "2026-12-30T08:05:00.000Z",
      akteur: { rolle: "leitung", person: "p-lt", einheit: "ALLE" },
      aktuellerSnapshotHash: created.vorgang.snapshotHash,
    }, { aktiviert: true });

    const mitWhitespaceEigene = erlaubteWorkflowAktionen(vorgelegt.vorgang, {
      rolle: "kunde",
      zugangRolle: "betriebsrat",
      einheit: "  e-a  ",
      mandant: { id: "m-1" },
      person: { id: "p-br", rolle: "betriebsrat" },
    });
    expect(mitWhitespaceEigene.uebergaenge).toContain("stellungnahme");

    const mitWhitespaceFremd = erlaubteWorkflowAktionen(vorgelegt.vorgang, {
      rolle: "kunde",
      zugangRolle: "betriebsrat",
      einheit: "  e-b  ",
      mandant: { id: "m-1" },
      person: { id: "p-br", rolle: "betriebsrat" },
    });
    expect(mitWhitespaceFremd.uebergaenge).toEqual([]);
  });

  it("10. Lagebild zeigt fehlendes m.anfragen als „–“ statt 0 (leeres Array bleibt 0)", () => {
    const baueSitz = (anfragen) => ({
      rolle: "kunde",
      zugangRolle: "leitung",
      person: { id: "p-lt", rolle: "leitung", bereich: "ALLE", vorname: "Lea", nachname: "LT" },
      mandant: {
        id: "m-sparse-lt",
        name: "Sparse Klinik",
        einheitLabel: "Station",
        standorte: [],
        einheiten: [{ id: "e-a", name: "Station A", aktiv: true, mindest: 0 }],
        dienstarten: [{ id: "da-f", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, min: 0 }],
        zyklus: { tage: ["da-f", "-"] },
        personen: [{ id: "p-lt", rolle: "leitung", vorname: "Lea", nachname: "LT", status: "aktiv", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e-a" }] }],
        abweichungen: {},
        abwesenheiten: [],
        einstellungen: {},
        ...(anfragen === undefined ? {} : { anfragen }),
      },
    });
    const ohneHtml = renderToStaticMarkup(h(Lagebild, { sitz: baueSitz(undefined), oeffneTag: () => {}, akt: {} }));
    expect(ohneHtml).toMatch(/Offene Anträge[\s\S]{0,160}>–</);

    const leerHtml = renderToStaticMarkup(h(Lagebild, { sitz: baueSitz([]), oeffneTag: () => {}, akt: {} }));
    expect(leerHtml).toMatch(/Offene Anträge[\s\S]{0,160}>0</);
  });
});
