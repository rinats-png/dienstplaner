/* ==========================================================================
   W42 — PB-35 & 05.01 / R-6 (§ 7 Abs. 3 ArbZG-Wirkung, Ausgleichszeitraum-
   Durchsetzung & Pflichtparameter-Prüfung offener `wert: null`-Regelwerke)

   Prüft ausschließlich mit synthetischen Daten:
     1. 05.01 / R-6 (§ 3 Satz 2 / § 7 Abs. 1, 3 ArbZG):
        - `ausgleichWochenLage` / `ausgleichWochenWirksam` und
          `maxTagesstundenLage` / `maxTagesstundenWirksam` kappen Werte > 24 Wochen
          bzw. > 10 h sowie ungültige Werte fail-closed auf die gesetzlichen Grenzen.
        - `ausgleichPruefen`, `ausgleichVon`, `ausgleichSpitze` und `Pruefung`
          wenden auch bei hinterlegten `ausgleichWochen: 52` (mit oder ohne
          dokumentierte Tarifbindung nach E7.1) zwingend höchstens 24 Wochen an,
          sodass ein 24-Wochen-Überhang niemals durch frühere Leerwochen verwässert wird.
        - `planungsreife` weist `maxTagesstunden > 10` und `ausgleichWochen > 24`
          als `nicht_bereit` mit § 3 Satz 2 / § 7 Abs. 1, 3 ArbZG-Behebung ab.
        - Dateilisten-Pin zu `tarifbindung` (W206) bleibt unberührt.
     2. PB-35 (`server/lib/tarifdaten/` & `src/lib/branchenregelwerk-ui-hilfen.js`):
        - Alle 5 offenen Bundesrechts-/Öffnungseinträge in `branchen-regeln-25`
          bleiben ehrlich `wert: null` und liefern `bundesrechtlicheReferenz`
          (inkl. `ARBZG-7-OEFFNUNGSKLAUSEL` mit gesetzlichen Rückfallgrenzen
          und `ARBSCHG-BETRSICHV-BETRVG` mit betrieblichen Pflichtparametern).
        - `vollstaendigkeitZusammenfassen`, `fehlendeFelderWarnungen` und
          `sichereSchemaVorschau` werten `centric.branchenregelwerk` eigenständig
          aus und melden unzulässige Aktivierungen offener `wert: null`-Felder
          als `AKTIV_OHNE_WERT` (`status: "ungueltig"`).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AUSGLEICH_WOCHEN,
  HOECHST_TAG,
  addDays,
  dow,
  ausgleichWochenLage,
  ausgleichWochenWirksam,
  maxTagesstundenLage,
  maxTagesstundenWirksam,
} from "../server/lib/regelwerk.mjs";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
} from "../server/lib/branchenregelwerke.mjs";
import {
  bdswValidiereQuellenbestand,
  holeGesetzlichenWertAmStichtag,
  pruefeBranchenRegeln25Stand,
} from "../server/lib/tarifdaten/index.mjs";
import {
  UNBESTIMMT_WERT_LABEL,
} from "../server/lib/tarifvorlagen.mjs";
import {
  feldFehlerText,
  fehlendeFelderWarnungen,
  sichereSchemaVorschau,
  vollstaendigkeitZusammenfassen,
} from "../src/lib/branchenregelwerk-ui-hilfen.js";
import { ausgleichPruefen, ausgleichVon, demobestand } from "../src/lib/fachlogik.js";
import { ausgleichSpitze } from "../src/komponenten/startkacheln.jsx";
import { Pruefung } from "../src/ansichten/pruefung.jsx";

describe("05.01 / R-6: Gesetzliche Durchsetzung von Ausgleichszeitraum (max. 24 Wochen) & Tageshöchstzeit (max. 10 h)", () => {
  it("ausgleichWochenLage und maxTagesstundenLage kappen Werte über ArbZG § 3 Satz 2 und ungültige Eingaben fail-closed", () => {
    expect(ausgleichWochenLage(undefined)).toMatchObject({ wochen: AUSGLEICH_WOCHEN, gekappt: "fehlt" });
    expect(ausgleichWochenLage(null)).toMatchObject({ wochen: AUSGLEICH_WOCHEN, gekappt: "fehlt" });
    expect(ausgleichWochenLage("  ")).toMatchObject({ wochen: AUSGLEICH_WOCHEN, gekappt: "fehlt" });

    for (const bad of [0, -4, 2.5, "12", NaN, Infinity, -Infinity, true, {}]) {
      expect(ausgleichWochenLage(bad), String(bad)).toMatchObject({ wochen: AUSGLEICH_WOCHEN, gekappt: "ungueltig" });
      expect(ausgleichWochenWirksam(bad), String(bad)).toBe(24);
    }

    for (const ueber of [25, 30, 52, 104]) {
      const lage = ausgleichWochenLage(ueber);
      expect(lage.wochen, String(ueber)).toBe(24);
      expect(lage.gekappt, String(ueber)).toBe("ueber");
      expect(lage.hinweis).toMatch(/§ 3 Satz 2 ArbZG/);
      expect(lage.hinweis).toMatch(/§ 7 Abs\. 1, 3 ArbZG/);
    }

    for (const ok of [1, 2, 12, 24]) {
      expect(ausgleichWochenLage(ok)).toEqual({ wochen: ok, gekappt: null, hinweis: null });
      expect(ausgleichWochenWirksam(ok)).toBe(ok);
    }

    expect(maxTagesstundenLage(undefined)).toMatchObject({ stunden: HOECHST_TAG, gekappt: "fehlt" });
    for (const bad of [0, -2, "10", NaN, Infinity, false]) {
      expect(maxTagesstundenLage(bad), String(bad)).toMatchObject({ stunden: 10, gekappt: "ungueltig" });
      expect(maxTagesstundenWirksam(bad), String(bad)).toBe(10);
    }
    for (const ueber of [10.5, 12, 24]) {
      const lage = maxTagesstundenLage(ueber);
      expect(lage.stunden, String(ueber)).toBe(10);
      expect(lage.gekappt, String(ueber)).toBe("ueber");
      expect(lage.hinweis).toMatch(/§ 7 Abs\. 1, 3 ArbZG/);
    }
    for (const ok of [7.8, 8, 9.5, 10]) {
      expect(maxTagesstundenLage(ok)).toEqual({ stunden: ok, gekappt: null, hinweis: null });
      expect(maxTagesstundenWirksam(ok)).toBe(ok);
    }
  });

  it("ausgleichPruefen, ausgleichVon, ausgleichSpitze und Pruefung lassen sich durch ausgleichWochen=52 oder Tarifbindung nicht über 24 Wochen strecken", () => {
    const BIS = "2026-12-31";
    const VON_24 = addDays(BIS, -(24 * 7 - 1));

    const baueMandant = (ausgleichWochen, tb) => {
      const m = structuredClone(demobestand().mandanten[0]);
      m.einheiten = [{ id: "e1", name: "Bereich 1", versatz: 0, farbe: "#123456" }];
      m.dienstarten = [
        { id: "L", name: "Lang", kurz: "L", start: "06:00", ende: "16:00", pause: 30, form: "normal", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
      ];
      m.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
      m.personen = [{
        id: "p-r6",
        vorname: "Synthetik",
        nachname: "Pruefung",
        rolle: "mitarbeiter",
        status: "aktiv",
        eintritt: "2024-01-01",
        austritt: null,
        imSchichtdienst: true,
        wochenstunden: 40,
        qualifikationen: [],
        einschraenkungen: {},
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
        bereich: "e1",
      }];
      m.abwesenheiten = [];
      m.erfassung = {};
      m.monatsabschluss = {};
      m.abweichungen = {};
      /* Nur in den letzten 24 Wochen Mo–Sa je 9,5 h (= 57 h/Woche > 48 h); davor 0 h!
         Wäre ein 52-Wochen-Zeitraum wirksam, läge der Schnitt unter 8 h/Werktag und der Verstoß würde verdeckt. */
      for (let d = VON_24; d <= BIS; d = addDays(d, 1)) {
        if (dow(d) < 6) m.abweichungen[`p-r6|${d}`] = "L";
      }
      m.einstellungen = {
        ...m.einstellungen,
        ruhezeit: 11,
        ausgleichWochen,
      };
      delete m.einstellungen.tarifbindung;
      if (tb !== undefined) m.einstellungen.tarifbindung = tb;
      return m;
    };

    const m24 = baueMandant(24, undefined);
    const ref = ausgleichPruefen(m24, m24.personen[0], BIS);
    expect(ref.eingehalten).toBe(false);
    expect(ref.von).toBe(VON_24);
    expect(ref.ueberhang).toBeGreaterThan(200);
    expect(ausgleichVon(m24, BIS)).toBe(VON_24);

    const tbVarianten = [
      undefined,
      { gebunden: false },
      { gebunden: true, art: "verbandstarif", bezeichnung: "TV Synthetik", fundstelle: "§ 9 Abs. 1", gueltigVon: "2026-01-01" },
    ];
    for (const tb of tbVarianten) {
      for (const rohWochen of [52, 60, -5, "52", NaN]) {
        const m = baueMandant(rohWochen, tb);
        expect(ausgleichVon(m, BIS)).toBe(VON_24);
        const erg = ausgleichPruefen(m, m.personen[0], BIS);
        expect(erg).toEqual(ref);
        expect(ausgleichSpitze(m, BIS)).toEqual(ausgleichSpitze(m24, BIS));
      }
    }

    const m52 = baueMandant(52, { gebunden: false });
    const html = renderToStaticMarkup(h(Pruefung, {
      sitz: {
        rolle: "leitung",
        mandant: m52,
        person: { id: "l1", rolle: "leitung", bereich: "ALLE", vorname: "L", nachname: "T" },
      },
      ym: "2026-12",
    }));
    expect(html).toContain("von 24 Wochen");
    expect(html).not.toContain("von 52 Wochen");
    expect(html).toContain("ohne wirksame Öffnung nach § 7 Abs. 1, 3 ArbZG gelten gesetzliche 24 Wochen");
  });

  it("planungsreife weist maxTagesstunden > 10 h und ausgleichWochen > 24 Wochen fail-closed ab", () => {
    const OPT = { von: "2027-03-01", bis: "2027-03-31", heute: "2026-12-20" };
    const basis = (extra = {}) => ({
      einheiten: [{ id: "e1", name: "Einheit 1" }],
      personen: [
        { id: "p1", status: "aktiv", eintritt: "2024-01-01", austritt: null, wochenstunden: 38.5, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], bereich: "e1", qualifikationen: ["q1"], einschraenkungen: {}, imSchichtdienst: true },
        { id: "p2", status: "aktiv", eintritt: "2024-01-01", austritt: null, wochenstunden: 38.5, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], bereich: "e1", qualifikationen: ["q1"], einschraenkungen: {}, imSchichtdienst: true },
      ],
      qualifikationen: [{ id: "q1", name: "Qual 1" }],
      dienstarten: [{ id: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: { q1: 1 } }],
      abwesenheiten: [],
      freigaben: {},
      vorgaben: [],
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        maxNachtFolge: 3,
        wochenstunden: 38.5,
        sollWochenstunden: 38.5,
        maxTagesstunden: 10,
        ausgleichWochen: 24,
        pausen: { ab6h: 30, ab9h: 45 },
        ...extra,
      },
    });

    expect(planungsreife(basis(), OPT).urteil).toBe("bereit");
    expect(planungsreife(basis({ maxTagesstunden: 8, ausgleichWochen: 12 }), OPT).urteil).toBe("bereit");

    for (const zuHochTag of [10.5, 12, 24]) {
      const r = planungsreife(basis({ maxTagesstunden: zuHochTag }), OPT);
      expect(r.urteil, String(zuHochTag)).toBe("nicht_bereit");
      const l = r.luecken.find((x) => x.ids.includes("maxTagesstunden"));
      expect(l?.text).toMatch(/§ 3 Satz 2 ArbZG/);
    }

    for (const zuLangWochen of [25, 30, 52]) {
      const r = planungsreife(basis({ ausgleichWochen: zuLangWochen }), OPT);
      expect(r.urteil, String(zuLangWochen)).toBe("nicht_bereit");
      const l = r.luecken.find((x) => x.ids.includes("ausgleichWochen"));
      expect(l?.text).toMatch(/§ 3 Satz 2 ArbZG/);
    }
  });

  it("bewahrt die strikte Isolierung des Dokumentationsfelds tarifbindung (W206-Pin)", () => {
    const treffer = [];
    const lauf = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) lauf(p);
        else if (/\.(mjs|js|jsx)$/.test(e.name) && readFileSync(p, "utf8").includes("tarifbindung")) treffer.push(p);
      }
    };
    lauf("server");
    lauf("src");
    expect(treffer.sort()).toEqual([
      "server/funktionen/daten.mjs",
      "server/lib/branchenregelwerke.mjs",
      "server/lib/rechte.mjs",
      "server/lib/tarifbindung.mjs",
      "src/App.jsx",
      "src/app/aktionen/betrieb.js",
      "src/komponenten/tarifbindung-karte.jsx",
    ]);
  });
});

describe("PB-35: Tarifdaten-Öffnungsklauseln & Pflichtparameter-Prüfung bei wert: null", () => {
  it("hält alle 5 Öffnungs-/Rahmeneinträge in branchen-regeln-25 ehrlich auf wert: null mit vollständiger bundesrechtlicheReferenz", () => {
    expect(pruefeBranchenRegeln25Stand()).toEqual({ ok: true, fehler: [] });
    expect(bdswValidiereQuellenbestand()).toEqual({ ok: true, fehler: [] });

    const arbzg7 = holeGesetzlichenWertAmStichtag("ARBZG-7-OEFFNUNGSKLAUSEL", "2027-01-01");
    expect(arbzg7?.wert).toBeNull();
    expect(arbzg7?.pruefstatus).toBe("vorlaeufig");
    expect(arbzg7?.bundesrechtlicheReferenz).toMatchObject({
      norm: "§ 7 Abs. 1, 2a, 3, 7 und 8 ArbZG i. V. m. §§ 3, 5 ArbZG",
      gesetzlicheRueckfallgrenzen: {
        maxWerktagOhneAusgleichStunden: 8,
        maxWerktagMitAusgleichStunden: 10,
        ausgleichWochenMax: 24,
        ruhezeitMinStunden: 11,
        wochenhoechstSchnittStunden: 48,
        optOutMaxStundenMitEinwilligung: 60,
      },
    });

    const arbschg = holeGesetzlichenWertAmStichtag("ARBSCHG-BETRSICHV-BETRVG", "2027-01-01");
    expect(arbschg?.wert).toBeNull();
    expect(arbschg?.bundesrechtlicheReferenz).toMatchObject({
      rechtscharakter: "betriebliche_gefaehrdungsbeurteilung_pflichtparameter",
    });
    expect(arbschg?.bundesrechtlicheReferenz.verweisModule).toContain("server/lib/branchenmodule.mjs");

    for (const id of ["SGBXI-113C-PEBEM-RAHMEN", "KLINIK-PPUGV-PPPRL-VERWEIS", "GEWO-34A-BEWACHV"]) {
      const e = holeGesetzlichenWertAmStichtag(id, "2027-01-01");
      expect(e?.wert, id).toBeNull();
      expect(e?.bundesrechtlicheReferenz, id).toBeTruthy();
    }
  });

  it("erkennt centric.branchenregelwerk in UI-Hilfen eigenständig und blockiert Aktivierung bei wert: null ohne Betriebsparameter", () => {
    for (const pid of AKTIVE_Z5_BRANCHENPAKETE) {
      const rw = vorlageFuerBranchenpaket(pid);
      const zusammen = vollstaendigkeitZusammenfassen(rw);
      expect(zusammen.status, pid).toBe("unvollstaendig");
      expect(zusammen.vollstaendig, pid).toBe(false);
      expect(zusammen.prozent, pid).toBeLessThanOrEqual(99);
      expect(zusammen.werteOffen, pid).toBeGreaterThan(0);

      const warnungen = fehlendeFelderWarnungen(rw);
      expect(warnungen.some((w) => w.code === "WERT_OFFEN" && w.wert === null && w.hinweis.includes(UNBESTIMMT_WERT_LABEL)), pid).toBe(true);
      expect(warnungen.some((w) => w.code === "FREIGABE_OFFEN"), pid).toBe(true);
      expect(warnungen.some((w) => w.feld.startsWith("einstellungenVorlage.")), pid).toBe(false);

      const vorschau = sichereSchemaVorschau(rw);
      expect(vorschau.ok, pid).toBe(true);
      expect(vorschau.art, pid).toBe("branchenregelwerk");
      expect(vorschau.offeneWerteAnzahl, pid).toBeGreaterThan(0);
    }

    // Fehlerfall 1: Aktivierung eines Zuschlags trotz wert: null ohne hinterlegten Betriebsparameter
    const rwUnzulaessig = vorlageFuerBranchenpaket("pflege");
    rwUnzulaessig.zuschlaege.sonntag.aktiv = true; // wert ist null!
    expect(validiereBranchenregelwerk(rwUnzulaessig).ok).toBe(false);
    expect(feldFehlerText(rwUnzulaessig.zuschlaege.sonntag, "zuschlaege", "sonntag")).toMatch(/darf nicht aktiv sein/);

    const zusUngueltig = vollstaendigkeitZusammenfassen(rwUnzulaessig);
    expect(zusUngueltig.status).toBe("ungueltig");
    expect(zusUngueltig.vollstaendig).toBe(false);
    expect(zusUngueltig.prozent).toBe(0);

    const warnAktivOhneWert = fehlendeFelderWarnungen(rwUnzulaessig);
    expect(warnAktivOhneWert[0]).toMatchObject({
      code: "AKTIV_OHNE_WERT",
      bereich: "zuschlaege",
      schluessel: "sonntag",
      feld: "zuschlaege.sonntag",
      schwere: "recht",
      wert: null,
    });
    expect(warnAktivOhneWert[0].hinweis).toMatch(/Pflichtparameter fehlt/);

    // Fehlerfall 2: Betrieblicher Wert gepflegt, aber ohne Fundstelle (Tarifvertrag/BV)
    const rwOhneBeleg = vorlageFuerBranchenpaket("sicherheit");
    rwOhneBeleg.zuschlaege.nacht.wert = 20;
    rwOhneBeleg.zuschlaege.nacht.aktiv = true;
    rwOhneBeleg.zuschlaege.nacht.fundstelle = null;
    expect(validiereBranchenregelwerk(rwOhneBeleg).ok).toBe(true);
    const warnBeleg = fehlendeFelderWarnungen(rwOhneBeleg);
    expect(warnBeleg.some((w) => w.code === "BELEG_FEHLT" && w.feld === "zuschlaege.nacht")).toBe(true);
    expect(vollstaendigkeitZusammenfassen(rwOhneBeleg).belegeOffen).toBeGreaterThanOrEqual(1);
  });
});
