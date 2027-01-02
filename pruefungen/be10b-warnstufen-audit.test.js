/* ==========================================================================
   BE-10B Variante A — Audit-Regressionstest: übersteuerbare Planungswarnungen
   vs. unverhandelbare gesetzliche/DSGVO-/Sicherheitssperren.

   Prüft:
   - Gesetzliche/Schutz-/Sicherheits-Sperren (sperrt: true + unbekannte Regeln)
     sind niemals übersteuerbar (auch nicht durch leitung oder planer).
   - Interne Vorgaben (`vorgabeMuss`: achtung, sperrt: false; `vorgabeSoll`/
     `vorgabeOffen`: hinweis, sperrt: false) blockieren nie hart.
   - Betriebsleiter (`leitung`) UND Planer (`planer`) können jede regulär
     übersteuerbare Planungswarnung jeweils allein mit Bestätigung und
     Prüfprotokoll (`durch`, `durchId`, `rolle`, `zeit`) freigeben.
   - `mitarbeiter` und `betriebsrat` dürfen keinen Plan freigeben.
   - Planfreigabe (`plan-veroeffentlichen.mjs`) verlangt für Warnungen eine
     Bestätigung und lehnt harte Sperren fail-closed ab; Ruhezeitvermerk
     bleibt serverseitig erhalten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { SPERR_REGELN, sperrtArt, BEFUND_KATALOG } from "../src/warnstufen.js";
import { VORGABEN_BEFUNDART } from "../server/lib/vorgabenwirkung.mjs";
import { bestaetigungenZusammen, darfPlanFreigeben } from "../server/lib/rechte.mjs";
import { veroeffentlichungPruefen } from "../server/lib/plan-veroeffentlichen.mjs";
import { ruhezeitVermerk } from "../server/lib/ruhezeit-freigabe.mjs";

const HARTE_SPERREN = [
  "bestand",
  "schutz",
  "keineNacht",
  "keinAlleindienst",
  "maxDiensteWoche",
  "qualifikationGesetzlich",
  "bewachungNachweis",
  "kompetenz",
  "ruhezeitGesetz",
];

const UEBERSTEUERBARE_WARNUNGEN = [
  "vorgabeMuss",
  "qualifikationBetrieblich",
  "ruhezeitBetrieb",
  "untergrenze",
  "verfuegbarkeit",
  "teilzeit",
  "folge",
  "abwesend",
  "ruhezeitGeteiltBetrieb",
  "ruhezeitAbs2",
  "ruhezeitAbs2Ausgleich",
  "schutzWeich",
];

const mandant = () => ({
  id: "m-be10b",
  name: "Betrieb BE-10B",
  einstellungen: { planFreigabePflicht: true },
  einheiten: [{ id: "e1", name: "Station 1" }],
  dienstarten: [
    { id: "F", name: "Früh", start: "06:00", ende: "14:00" },
    { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
  ],
  personen: [
    { id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p1", vorname: "Pia", nachname: "Planer", rolle: "planer", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "m1", vorname: "Max", nachname: "Muster", rolle: "mitarbeiter", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  ],
  abweichungen: {},
  bestaetigungen: [],
});

const eintrag = (regel, id = `b-${regel}`) => ({
  id,
  personId: "m1",
  datum: "2027-04-10",
  dienstId: "F",
  aktion: "plan",
  befunde: [{ regel }],
  grundArt: "sonstiges",
  grund: "Abgesprochener Einsatz zur Schichtabsicherung",
});

describe("BE-10B Variante A — Audit-Invarianten", () => {
  it("harte gesetzliche/Schutz-/Sicherheits-Sperren und unbekannte Regeln sind niemals übersteuerbar", () => {
    const m = mandant();
    for (const regel of HARTE_SPERREN) {
      expect(SPERR_REGELN[regel], regel).toBe(true);
      expect(sperrtArt(regel), regel).toBe(true);
      for (const sitzung of [{ person: "l1", rolle: "leitung" }, { person: "p1", rolle: "planer" }]) {
        const res = bestaetigungenZusammen(m, [eintrag(regel)], sitzung, null);
        expect(res.code, `${regel}/${sitzung.rolle}`).toBeTruthy();
        expect(res.liste, `${regel}/${sitzung.rolle}`).toBeUndefined();
      }
    }
    expect(sperrtArt("unbekannteRegel")).toBe(true);
    expect(bestaetigungenZusammen(m, [eintrag("unbekannteRegel")], { person: "l1", rolle: "leitung" }, null).grund).toBeTruthy();
  });

  it("interne Vorgaben (vorgabeMuss/vorgabeSoll/vorgabeOffen) sind korrekt als nicht-sperrend klassifiziert", () => {
    expect(VORGABEN_BEFUNDART.vorgabeMuss).toMatchObject({ stufe: "achtung", sperrt: false, vorgabe: true });
    expect(VORGABEN_BEFUNDART.vorgabeSoll).toMatchObject({ stufe: "hinweis", sperrt: false, vorgabe: true });
    expect(VORGABEN_BEFUNDART.vorgabeOffen).toMatchObject({ stufe: "hinweis", sperrt: false, vorgabe: true });
    expect(BEFUND_KATALOG.vorgabeMuss).toMatchObject({ stufe: "achtung", sperrt: false });
  });

  it("leitung UND planer können übersteuerbare Planungswarnungen jeweils allein mit Begründung und serverseitiger Prüfspur freigeben", () => {
    const m = mandant();
    for (const [rolle, pid, name] of [["leitung", "l1", "Lea Leitung"], ["planer", "p1", "Pia Planer"]]) {
      expect(darfPlanFreigeben(rolle)).toBe(true);
      for (const regel of UEBERSTEUERBARE_WARNUNGEN) {
        const res = bestaetigungenZusammen(m, [eintrag(regel, `b-${rolle}-${regel}`)], { person: pid, rolle }, null);
        expect(res.grund, `${rolle}/${regel}`).toBeUndefined();
        expect(res.liste[0]).toMatchObject({
          durch: name,
          durchId: pid,
          rolle,
          grundArt: "sonstiges",
          grund: "Abgesprochener Einsatz zur Schichtabsicherung",
          ohneGrund: false,
          befunde: [{ regel, stufe: BEFUND_KATALOG[regel].stufe }],
        });
        expect(typeof res.liste[0].zeit).toBe("string");
      }
    }
    expect(darfPlanFreigeben("mitarbeiter")).toBe(false);
    expect(darfPlanFreigeben("betriebsrat")).toBe(false);
    expect(darfPlanFreigeben("kunde")).toBe(false);
  });

  it("plan-veroeffentlichen: leitung und planer können allein prüfen; ruhezeitVermerk bleibt unverlierbar serverseitig", () => {
    const m = {
      ...mandant(),
      einstellungen: {
        planFreigabePflicht: true,
        entwurfsmodell: { aktiv: true, am: "2026-12-20T08:00:00.000Z", von: "l1", nachweisStand: 1, rechtsgrundlage: "Direktionsrecht" },
      },
      abweichungen: { "m1|2027-04-01": "S", "m1|2027-04-02": "F" },
    };
    const r = { ym: "2027-04", basisVersion: 0, entwurf: null };
    for (const s of [{ person: "l1", rolle: "leitung" }, { person: "p1", rolle: "planer" }]) {
      const erg = veroeffentlichungPruefen(m, r, { sitzung: s, heute: "2027-03-20" }, true);
      expect(erg.status, s.rolle).toBe(200);
    }
    const verweigert = veroeffentlichungPruefen(m, r, { sitzung: { person: "m1", rolle: "mitarbeiter" }, heute: "2027-03-20" }, true);
    expect(verweigert.status).toBe(403);
    const rv = ruhezeitVermerk(m, "2027-04", new Date("2027-03-20T10:00:00.000Z"));
    expect(rv.unterschreitungen).toBeGreaterThanOrEqual(1);
  });
});
