/* ==========================================================================
   P18-13 Mutation M2b — der Kalenderfeed liefert den VERÖFFENTLICHTEN Stand, nie den Entwurf

   Bis W28 fing nur die Browser-E2E (e2e/entwurfsmodell-ablauf.spec.mjs, Test 2 „ICS: Termin am Entwurfstag bleibt“) die
   Mutation M2b „Feed liest entwurfAbweichungen“; alle Einzeltests blieben grün (docs/acc45/P18-SCHNITT.md, P18-13). Die E2E ist
   bis zur Betreiberentscheidung zu W-1 übersprungen, deshalb hier ohne Browser:
     1. feedTermine (server/lib/kalenderfeed.mjs) auf dem Seed der E2E (e2e/entwurf-seed.mjs) mit Entwurfszellen: je Rolle der
        Person (Beschäftigte, Planung, Leitung, Betriebsrat) der veröffentlichte Wert — Dienst bleibt, kein Dienst kommt hinzu,
        keine andere Dienstart.
     2. Der echte Handler (server/funktionen/kalender.mjs, GET /kalender/feed/<geheim>.ics) mit Entwurfszellen im Bestand und
        eingeschaltetem Entwurfsmodell (Modul-Attrappe NUR in diesem Testprozess): ICS mit dem veröffentlichten Stand.
   Mutationsprobe (W28, nicht committet): Feed liest die Entwurfszelle vor dienstAm → 1 und 2 rot; zurückgesetzt → grün.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { aufbauen, WIRT } from "./hilfen/szenario.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";

vi.mock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));

const LIMIT = 60000;
const AM = "2026-11-02T08:00:00.000Z";
const zelle = (wert, basis, von = "pl1") => ({ wert, basis, herkunft: "mensch", am: AM, von });
const dienstAn = (termine, d) => termine.filter((t) => t.datum === d && !t.ganztags);

describe("1 feedTermine auf dem Seed der E2E: Entwurfszellen erreichen den Feed nicht", () => {
  let KF, E, seed, baueLeerenBetrieb;
  beforeAll(async () => {
    KF = await import("../server/lib/kalenderfeed.mjs");
    E = await import("../server/lib/entwurfsmodell.mjs");
    seed = await import("../e2e/entwurf-seed.mjs");
    ({ baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs"));
  });
  const HEUTE = "2026-11-14";                                                // Abnahmetag der E2E (e2e/zeitbasis.mjs)
  const betriebMitEntwurf = (rolleA1) => {
    const g = seed.entwurfBestand({ baueLeerenBetrieb, planInhaltHash: E.planInhaltHash, aufgeloesterMonat: E.aufgeloesterMonat,
      dienstzeitenFuerVersion: E.dienstzeitenFuerVersion });
    const m = g.mandanten[0];
    const a1 = m.personen.find((p) => p.id === "a1");
    a1.rolle = rolleA1;
    /* Entwurf: 20.11. „Raus“ (wie Test 1 der E2E), 21.11. Spät statt Früh, 22.11. (veröffentlicht frei) Frühdienst. */
    m.abweichungen[`a1|2026-11-22`] = "-";
    m.entwurfAbweichungen = { [`a1|${seed.TAG_ENTWURF}`]: zelle("-", "F"), [`a1|${seed.TAG_DANACH}`]: zelle("S", "F"), "a1|2026-11-22": zelle("F", "-") };
    m.entwuerfe = { [seed.ENTWURF_YM]: { status: "offen", basisVersion: 1, entwurf: E.entwurfZellenHash(m, seed.ENTWURF_YM), geaendertAm: AM } };
    expect(E.pruefeEntwurfsmodell(m), "Seed mit Entwurf formgültig").toBeNull();
    return m;
  };

  it.each(["mitarbeiter", "planer", "leitung", "betriebsrat"])("Rolle %s: der veröffentlichte Stand, nicht der Entwurf", (rolle) => {
    const m = betriebMitEntwurf(rolle);
    const t = KF.feedTermine(m, "a1", HEUTE, 30);
    const e = dienstAn(t, seed.TAG_ENTWURF);
    expect(e, "20.11.: Frühdienst bleibt (Entwurf „Raus“)").toHaveLength(1);
    expect(e[0]).toMatchObject({ von: "06:00", bisZeit: "14:00", titel: "Frühdienst" });
    const d = dienstAn(t, seed.TAG_DANACH);
    expect(d, "21.11.: Frühdienst, nicht der Spätdienst des Entwurfs").toHaveLength(1);
    expect(d[0]).toMatchObject({ von: "06:00", titel: "Frühdienst" });
    expect(dienstAn(t, "2026-11-22"), "22.11.: veröffentlicht frei, der Entwurfsdienst erscheint nicht").toEqual([]);
    /* Gleich dem Feed ohne Entwurfszellen. */
    const ohne = { ...m, entwurfAbweichungen: {}, entwuerfe: {} };
    expect(t).toEqual(KF.feedTermine(ohne, "a1", HEUTE, 30));
  });
});

describe("2 echter Handler: ICS mit dem veröffentlichten Stand bei vorhandenen entwurfAbweichungen", () => {
  let Z;
  beforeAll(async () => { Z = await aufbauen("p18-13-m2b"); }, LIMIT);
  afterAll(async () => { if (Z) await Z.abbauen(); });

  const HEUTE = heuteBerlin();
  const tag = (n) => tagePlus(HEUTE, n);
  const kurz = (d) => d.replace(/-/g, "");
  let nr = 0;

  it("Beschäftigte: Dienst am Entwurfstag bleibt, Entwurfsdienst erscheint nicht, keine andere Dienstart", async () => {
    const E = await import("../server/lib/entwurfsmodell.mjs");
    expect(E.ENTWURFSMODELL_AN, "Schalter nur in diesem Testprozess an").toBe(true);
    const ich = await Z.arbeitsbereich("m2b", { rolle: "mitarbeiter" });
    const monate = [...new Set([0, 2, 3, 4].map((n) => tag(n).slice(0, 7)))];
    const m = { id: "m1", name: "Haus M2b", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
      dienstarten: [{ id: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nachtdienst", start: "21:30", ende: "06:30" }],
      zyklus: { tage: ["F"] }, anker: "2026-01-05", standorte: [], abwesenheiten: [],
      personen: [{ id: "p_1", vorname: "Rina", nachname: "Schmitt", rolle: "mitarbeiter", status: "aktiv", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }], bereich: "ALLE" },
        { id: "p_9", vorname: "Stab", nachname: "Planung", rolle: "planer", status: "aktiv", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }], bereich: "ALLE" }],
      abweichungen: { [`p_1|${tag(4)}`]: "-" },
      einstellungen: { entwurfsmodell: { aktiv: true, am: AM, von: "p_9" } },
      freigaben: Object.fromEntries(monate.map((ym) => [ym, { stand: 1, zeit: AM, durch: null }])),
      entwurfAbweichungen: { [`p_1|${tag(2)}`]: zelle("-", "F", "p_9"), [`p_1|${tag(3)}`]: zelle("N", "F", "p_9"), [`p_1|${tag(4)}`]: zelle("F", "-", "p_9") } };
    const e = await Z.B.bestandSchreiben(Z.laden(), ich.raum, { version: 5, mandanten: [m] }, { durch: "Pruefung" });
    expect(e.ok, JSON.stringify(e)).toBe(true);
    const gelesen = (await Z.B.bestandLesen(Z.laden(), ich.raum)).bestand.mandanten[0];
    expect(Object.keys(gelesen.entwurfAbweichungen || {}).length, "Entwurfszellen liegen im Bestand").toBe(3);

    const ein = await Z.bearer(Z.kalender, "/kalender/einrichten", ich.token, { methode: "POST", rumpf: {} });
    expect(ein.status, JSON.stringify(ein.daten)).toBe(200);
    const antwort = await Z.kalender(new Request(`http://${WIRT}/kalender/feed/${ein.daten.geheim}.ics`,
      { headers: { host: WIRT, "x-forwarded-for": `198.51.100.${(++nr % 250) + 1}` } }), {});
    expect(antwort.status).toBe(200);
    const ics = await antwort.text();
    expect(ics, "Entwurf „Raus“: der veröffentlichte Frühdienst bleibt").toContain(`DTSTART;TZID=Europe/Berlin:${kurz(tag(2))}T060000`);
    expect(ics, "Entwurf Nacht: veröffentlicht Früh").toContain(`DTSTART;TZID=Europe/Berlin:${kurz(tag(3))}T060000`);
    expect(ics).not.toContain(`DTSTART;TZID=Europe/Berlin:${kurz(tag(3))}T213000`);
    expect(ics, "Entwurf Früh am veröffentlicht freien Tag: kein Termin").not.toContain(`DTSTART;TZID=Europe/Berlin:${kurz(tag(4))}T`);
  }, LIMIT);
});
