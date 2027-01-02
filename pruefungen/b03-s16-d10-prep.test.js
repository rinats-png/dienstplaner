/* ==========================================================================
   B-03 — M22-NEW-S16 (Kaufmännische Parameter / 43 Override-Felder) &
   M22-NEW-D10 (Priority-Support fail-closed: aktiv: false, buchung_aktiv: false)
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ALTE_PREISVERSION,
  AKTUELLE_PREISVERSION,
  PREISVERSIONEN,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  aktivePreisversionId,
  istPrioritySupportId,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
  preisCacheStand,
  preisRechnen,
  preisversion,
  prioritySupportStatus,
  websitePreise,
} from "../server/lib/preise.mjs";
import { KUNDEN_OVERRIDE_FELDER } from "../server/lib/preisverwaltung.mjs";
import { TARIF_FEHLERCODES, pruefeTarifZugriff } from "../server/lib/tarifzugriff.mjs";
import { KaufmaennischKonsole } from "../src/komponenten/kaufmaennisch-konsole.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");
const sha256 = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");
const kopie = (o) => JSON.parse(JSON.stringify(o));

const basisBetrieb = (extra = {}) => ({
  id: "m-b03",
  name: "B03 Prüfbetrieb GmbH",
  tarif: "basis",
  preisversion: PREISVERSION_2027,
  preisversionZustimmungen: [],
  pakete: [],
  preisgestaltung: {},
  ...extra,
});

afterEach(() => {
  preisCacheInvalidieren();
});

describe("B-03 / M22-NEW-D10: Priority-Support fail-closed & Bestandsschutz", () => {
  it("erhält historische PREISVERSIONEN-Hash-Pins und 2026-12-19 unverändert", () => {
    expect(sha256(PREISVERSIONEN[ALTE_PREISVERSION])).toBe("5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e");
    expect(sha256(PREISVERSIONEN[PREISVERSION_1203])).toBe("293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45");
    expect(sha256(PREISVERSIONEN[PREISVERSION_1211])).toBe("ba7126784333e61b81837fab2f8371b5fb606c2f4ab98a5caf34ad0d1b1230d5");
    expect(preisversion(PREISVERSION_1219).tarife.map((t) => t.grund)).toEqual([79, 199, 379]);
  });

  it("istPrioritySupportId und prioritySupportStatus bleiben fail-closed (aktiv: false, buchung_aktiv: false)", () => {
    for (const id of [
      "priority",
      "Priority",
      "PRIORITY",
      " priority ",
      "\tPrIoRiTy\n",
      "priority_support",
      "priority-support",
      "prioritySupport",
      "priority support",
      "support:priority",
      "support: priority",
      "support_priority",
      "support-priority",
      "support.priority",
      "supportPriority",
      "SUPPORT: PRIORITY",
    ]) {
      expect(istPrioritySupportId(id), String(id)).toBe(true);
    }
    for (const id of ["standard", "premium", "", "   ", null, undefined, 123, "priority_extra", "priority_support_extra", "D10"]) {
      expect(istPrioritySupportId(id), String(id)).toBe(false);
    }

    const st = prioritySupportStatus(PREISVERSION_2027);
    expect(Object.isFrozen(st)).toBe(true);
    expect(st).toEqual({
      id: "priority",
      name: "Priority",
      preis: 349,
      reaktionsziel: "4 Geschäftsstunden",
      aktiv: false,
      buchung_aktiv: false,
      vorbehalt: "leistungsfaehigkeit_offen",
    });
    expect(prioritySupportStatus(PREISVERSION_1219)).toBeNull();
    expect(prioritySupportStatus(ALTE_PREISVERSION)).toBeNull();

    const wPrio = websitePreise(PREISVERSION_2027).support.liste.find((s) => s.id === "priority");
    expect(wPrio).toEqual({
      id: "priority",
      name: "Priority",
      preis: 349,
      reaktionsziel: "4 Geschäftsstunden",
      aktiv: false,
    });
  });

  it("dynamische Preisversionen blockieren Schreibvarianten, fehlendes aktiv:false und buchung_aktiv:true", () => {
    const mitSupport = (mut) => {
      const d = kopie(preisversion(PREISVERSION_2027));
      d.support = mut(d.support);
      return d;
    };

    const ungueltige = {
      "2027-prio-case": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, id: "Priority", aktiv: true } : s))),
      "2027-prio-ws": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, id: " priority ", aktiv: true } : s))),
      "2027-prio-alias-us": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, id: "priority_support", aktiv: true } : s))),
      "2027-prio-alias-colon": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, id: "support:priority", aktiv: true } : s))),
      "2027-prio-alias-colon-ws": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, id: "support: priority", aktiv: true } : s))),
      "2027-prio-alias-dash": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, id: "priority-support", aktiv: true } : s))),
      "2027-prio-alias-camel": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, id: "prioritySupport", aktiv: true } : s))),
      "2027-prio-alias-sup-us": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, id: "support_priority", aktiv: true } : s))),
      "2027-prio-alias-sup-dash": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, id: "support-priority", aktiv: true } : s))),
      "2027-prio-undef": mitSupport((l) => l.map((s) => {
        if (s.id !== "priority") return s;
        const { aktiv: _weg, ...ohneAktiv } = s;
        return ohneAktiv;
      })),
      "2027-prio-buchung-snake": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, aktiv: false, buchung_aktiv: true } : s))),
      "2027-prio-buchung-camel": mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, aktiv: false, buchungAktiv: true } : s))),
      "2027-inaktiv-buchung": mitSupport((l) => l.map((s) => (s.id === "premium" ? { ...s, aktiv: false, buchung_aktiv: true } : s))),
    };

    const versionen = Object.fromEntries(
      Object.entries(ungueltige).map(([id, daten]) => [id, { status: "aktiv", gueltigAb: "2027-03-01", daten }]),
    );
    preisCacheAktualisieren({ versionen, aktivVersionId: "2027-prio-alias-us" });
    expect(preisCacheStand().dynamischeIds).toEqual([]);
    expect(aktivePreisversionId()).toBe(AKTUELLE_PREISVERSION);

    const gueltig = mitSupport((l) => l.map((s) => (s.id === "priority" ? { ...s, id: "priority_support", aktiv: false } : s)));
    preisCacheAktualisieren({
      versionen: { "2027-prio-ok": { status: "aktiv", gueltigAb: "2027-03-01", daten: gueltig } },
      aktivVersionId: "2027-prio-ok",
    });
    expect(preisCacheStand().dynamischeIds).toEqual(["2027-prio-ok"]);
    expect(aktivePreisversionId()).toBe("2027-prio-ok");
    expect(prioritySupportStatus("2027-prio-ok")).toMatchObject({ aktiv: false, buchung_aktiv: false });
    expect(websitePreise("2027-prio-ok").support.liste.find((s) => istPrioritySupportId(s.id)).aktiv).toBe(false);
    expect(preisRechnen("2027-prio-ok", { tarif: "basis", planer: 1, support: "priority_support", override: { supportPreis: 349 } }).gesamt).toBe(89);
  });

  it("preisRechnen bepreist Priority-Support nie und behandelt Premium-Support rabatt-/testphasenkonform", () => {
    for (const supEingabe of ["priority", "Priority", " priority "]) {
      const r = preisRechnen(PREISVERSION_2027, {
        tarif: "basis",
        planer: 1,
        support: supEingabe,
        zahlweise: "jahr",
        pilotrabatt: { seit: "2027-01-01", nummer: 1 },
        stichtag: "2027-02-01",
        testbetrieb: true,
        istPilot: true,
        testphaseTag: 10,
        override: { supportPaket: "premium", supportPreis: 349 },
      });
      expect(r.posten.some((p) => p.art === "support"), supEingabe).toBe(false);
      expect(r.gesamt).toBe(0);
    }

    const rOvPrio = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      override: { supportPaket: "Priority", supportPreis: 349 },
    });
    expect(rOvPrio.posten.some((p) => p.art === "support")).toBe(false);
    expect(rOvPrio.gesamt).toBe(89);

    /* Dynamische Version mit aktiv: true, aber buchung_aktiv: false darf nicht bepreist werden */
    const dGesperrt = kopie(preisversion(PREISVERSION_2027));
    dGesperrt.support = dGesperrt.support.map((s) => (s.id === "premium" ? { ...s, aktiv: true, buchung_aktiv: false } : s));
    preisCacheAktualisieren({
      versionen: { "2027-prem-gesperrt": { status: "aktiv", gueltigAb: "2027-03-01", daten: dGesperrt } },
      aktivVersionId: "2027-prem-gesperrt",
    });
    expect(preisRechnen("2027-prem-gesperrt", { tarif: "basis", planer: 1, support: "premium" }).gesamt).toBe(89);

    /* Aktiver Premium-Support: 10 % Jahresrabatt bzw. 20 % Pilotrabatt (nicht kumulierbar) & in Testphase separat */
    const rJahr = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, support: "premium", zahlweise: "jahr" });
    expect(rJahr.rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 10, basis: 238, betrag: 23.8 });
    expect(rJahr.gesamt).toBe(214.2);

    const rPilot = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      support: "premium",
      zahlweise: "jahr",
      pilotrabatt: { seit: "2027-01-01", nummer: 1 },
      stichtag: "2027-02-01",
    });
    expect(rPilot.rabatt).toMatchObject({ art: "pilot", prozent: 20, basis: 238, betrag: 47.6 });
    expect(rPilot.gesamt).toBe(190.4);

    const rTestRegulaer = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      support: "premium",
      testbetrieb: true,
      testphaseTag: 5,
    });
    expect(rTestRegulaer.gesamt).toBe(149);
    expect(rTestRegulaer.testphase.separatePostenBetrag).toBe(149);
  });

  it("pruefeTarifZugriff blockiert Priority-Support-Schlüssel selbst mit Override & Pilot, lässt D10 (Einstellungen) offen", () => {
    const pilotBetrieb = basisBetrieb({
      tarif: "corporate",
      preisgestaltung: {
        pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pilotprüfung" },
      },
    });
    for (const key of [
      "support:priority",
      "support: priority",
      "SUPPORT:PRIORITY",
      "SUPPORT: PRIORITY",
      "support.priority",
      "support_priority",
      "support-priority",
      "priority_support",
      "priority-support",
      "prioritySupport",
      "priority",
      " Priority ",
    ]) {
      const res = pruefeTarifZugriff({
        betrieb: pilotBetrieb,
        funktionsNr: key,
        stichtag: "2027-02-01",
        durchsetzung: "strikt",
        kundenOverride: {
          gueltigAb: "2027-01-01",
          gueltigBis: "2027-12-31",
          funktionsumfang: { [key]: true },
        },
      });
      expect(res.erlaubt, key).toBe(false);
      expect(res.blockiert, key).toBe(true);
      expect(res.status, key).toBe(403);
      expect(res.code, key).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
      expect(res.grund, key).toMatch(/Priority-Support/i);
    }

    /* Case-/Whitespace-/Trenner-Varianten verbotener Override-Schlüssel dürfen nie HTTP 200 liefern */
    for (const verboten of [
      "buchung_aktiv",
      "BUCHUNG_AKTIV",
      "buchungAktiv",
      "BUCHUNGAKTIV",
      "buchung aktiv",
      "prioritySupportAktiv",
      "prioritysupportaktiv",
      "PRIORITY_SUPPORT_AKTIV",
    ]) {
      const res = pruefeTarifZugriff({
        betrieb: pilotBetrieb,
        funktionsNr: verboten,
        stichtag: "2027-02-01",
        durchsetzung: "strikt",
        kundenOverride: {
          gueltigAb: "2027-01-01",
          gueltigBis: "2027-12-31",
          funktionsumfang: { [verboten]: true },
        },
      });
      expect(res.erlaubt, verboten).toBe(false);
      expect(res.blockiert, verboten).toBe(true);
      expect(res.status, verboten).toBe(403);
      expect(res.code, verboten).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    }

    /* Fachfunktion D10 (Einstellungen inkl. persönliche Wirkung) bleibt Basis-frei */
    const d10 = pruefeTarifZugriff({
      betrieb: basisBetrieb(),
      funktionsNr: "D10",
      stichtag: "2027-02-01",
      durchsetzung: "strikt",
    });
    expect(d10.erlaubt).toBe(true);
    expect(d10.status).toBe(200);
  });
});

describe("B-03 / M22-NEW-S16: 47 Override-Felder & Konsole-Vollständigkeit", () => {
  it("deckt alle 47 KUNDEN_OVERRIDE_FELDER in KaufmaennischKonsole ab (inkl. EX-01/EX-02)", () => {
    const src = readFileSync(path.join(WURZEL, "src/komponenten/kaufmaennisch-konsole.jsx"), "utf8");
    const leerMatch = src.match(/const LEER_OV = Object\.freeze\(\{([\s\S]*?)\}\);/);
    const bewahrtMatch = src.match(/const bewahrteFelder = \[([\s\S]*?)\];/);
    expect(leerMatch).toBeTruthy();
    expect(bewahrtMatch).toBeTruthy();

    const leerKeys = [...leerMatch[1].matchAll(/^\s*(\w+):/gm)].map((m) => m[1]);
    const bewahrtKeys = [...bewahrtMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const abgedeckt = new Set([...leerKeys, ...bewahrtKeys]);

    expect(KUNDEN_OVERRIDE_FELDER).toHaveLength(47);
    expect(abgedeckt.size).toBe(KUNDEN_OVERRIDE_FELDER.length);
    for (const feld of KUNDEN_OVERRIDE_FELDER) {
      expect(abgedeckt.has(feld), `Feld fehlt in KaufmaennischKonsole: ${feld}`).toBe(true);
    }

    /* Designbestandsschutz: keine Hex-Farbliterale, kein individual-staffeln Import */
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/individual-staffeln\.mjs/);
    /* Kein stilles Number("") -> 0 oder Erzeugen eines unvollständigen Pilot-Objekts */
    expect(src).toContain("function zahlOderUndef(");
    expect(src).toContain("if (!altPilot) return prev;");
    expect(src).not.toContain("pilot: { ...(prev.rabatte?.pilot || {})");
  });

  it("rendert Support-Gate, 47-Felder-Badge, rabattGueltigBis, Entwurfs-Parameter & dynamischen Jahresrabatt", () => {
    const htmlSupport = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "supportpakete" }));
    expect(htmlSupport).toContain("Gate geschlossen");
    expect(htmlSupport).toContain("aktiv: false, buchung_aktiv: false");

    const htmlVertr = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "vertraege" }));
    expect(htmlVertr).toContain("47 Validierte Felder (§ 25)");
    expect(htmlVertr).not.toContain("43 Validierte Felder");
    expect(htmlVertr).toContain("Rabatt gültig bis");
    expect(htmlVertr).not.toMatch(/<option[^>]*value="priority"/i);

    const htmlPv = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "preisversionen" }));
    for (const label of [
      "Inklusiv-Anrechnung (€)",
      "Pilotrabatt (%)",
      "Pilotrabatt (Monate)",
      "Max. Pilotkunden",
      "Pilot-Freitage",
      "Testtage regulär",
      "Wachstumsschutz (Tage)",
      "Wachstumsschutz-Toleranz (%)",
      "buchung_aktiv: false",
    ]) {
      expect(htmlPv, label).toContain(label);
    }

    const htmlKalk = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "kalkulation" }));
    expect(htmlKalk).toContain("Jahresvorauszahlung (10 %)");
  });
});
