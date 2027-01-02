/* ==========================================================================
   W57 — A5 nach der Betreiberentscheidung 04.12.2026 Nr. 7 (Art. 15 DSGVO)

   Daten Dritter stehen in der Auskunft nur im erforderlichen Zusammenhang eigener Anträge und an die Person gerichteter
   Mitteilungen. Keine pauschale Offenlegung; Rechte Dritter (Art. 15 Abs. 4) im Einzelfall über die Leitung; keine
   erfundene abschließende Rechtsfreigabe im Text.
   Geprüft an auskunftBauen (beide Umfänge: Selbstauskunft und die Auskunft, die die Leitung der Person aushändigt).
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";

let auskunftBauen;
beforeAll(async () => { ({ auskunftBauen } = await import("../server/lib/auskunft.mjs")); });

const ICH = "p-ich", DRITT = "p-dritt", LEITUNG = "p-leitung";
const DRITTNAME = "Drittname";
function betrieb() {
  return {
    id: "m1", name: "Erfunden GmbH",
    personen: [
      { id: ICH, vorname: "Ida", nachname: "Ich", rolle: "mitarbeiter" },
      { id: DRITT, vorname: "Dora", nachname: DRITTNAME, rolle: "mitarbeiter" },
      { id: LEITUNG, vorname: "Lea", nachname: "Leitname", rolle: "leitung" },
    ],
    einstempeln: {
      [`${ICH}|2027-01-05`]: { start: "06:00", ende: "14:00",
        korrekturen: [{ id: "k1", vorher: { start: "06:00" }, nachher: { start: "06:10" }, wer: { personId: LEITUNG, name: "Lea Leitname", rolle: "leitung" }, wann: "2027-01-06T08:00:00Z", grund: "Uhr" },
          { id: "k2", vorher: { start: "06:10" }, nachher: { start: "06:05" }, wer: { personId: ICH, name: "Ida Ich", rolle: "mitarbeiter" }, wann: "2027-01-07T08:00:00Z", grund: "selbst" }],
        /* Eigener Antrag: wer entschieden hat, gehört zum Zusammenhang des eigenen Antrags (bleibt). */
        antraege: [{ id: "a1", von: { personId: ICH, name: "Ida Ich", rolle: "mitarbeiter" }, status: "genehmigt",
          entschieden: { durch: { personId: LEITUNG, name: "Lea Leitname", rolle: "leitung" }, wann: "2027-01-06T09:00:00Z" } }] },
    },
    krankmeldungen: [{ id: "k-1", personId: ICH, von: "2027-01-10", bis: "2027-01-11", status: "endgueltig",
      verlauf: [{ schritt: "eingegangen", von: ICH, rolle: "mitarbeiter", zeit: "2027-01-10T06:00:00Z" },
        { schritt: "endgueltig", von: LEITUNG, rolle: "leitung", zeit: "2027-01-10T09:00:00Z" }] }],
    anfragen: [
      /* eigener Antrag mit Interessentin (Dritte im Zusammenhang des eigenen Antrags: bleibt) */
      { id: "t-eigen", typ: "tausch", personId: ICH, von: "2027-01-20", bis: "2027-01-20", status: "offen", text: "Tausch?", interessenten: [DRITT] },
      /* fremder Antrag, in dem ich Partnerin bin: nur das Gerüst, ohne Kennung der antragstellenden Person */
      { id: "t-fremd", typ: "tausch", personId: DRITT, partnerId: ICH, von: "2027-01-22", bis: "2027-01-22", status: "offen", text: "geheim", antwort: "x" },
    ],
    nachrichten: [{ id: "n1", personId: ICH, art: "antragEntschieden", titel: "Tausch", text: `${DRITTNAME} hat zugesagt.` }],
    abwesenheiten: [], abweichungen: {}, erfassung: {}, aenderungen: [], bestaetigungen: [], protokoll: [],
    einstellungen: {},
  };
}

const ohneErlaubtes = (a) => {
  const { mitteilungen: _m, antraege, stempel, ...rest } = a;
  return { ...rest, antraege: antraege.filter((x) => x.personId !== ICH),
    stempel: stempel.map(({ antraege: _a, ...s }) => s) };
};

describe("A5: Dritte nur in eigenen Anträgen und Mitteilungen an die Person", () => {
  for (const umfang of ["selbst", "leitung"]) {
    it(`${umfang}: außerhalb der erlaubten Zusammenhänge keine Kennung und kein Name einer anderen Person`, () => {
      const m = betrieb();
      const a = auskunftBauen(m, m.personen[0], { raum: "r1", erstellt: "2027-02-01T10:00:00Z", umfang, eigeneSicht: m });
      const roh = JSON.stringify(ohneErlaubtes(a));
      for (const x of [DRITT, DRITTNAME, LEITUNG, "Leitname"]) expect(roh, x).not.toContain(x);
      /* Wer eine Zeit korrigiert oder eine Krankmeldung bearbeitet hat: nur die Rolle. Die eigenen Handlungen bleiben. */
      const k = a.stempel[0].korrekturen;
      expect(k[0].wer).toEqual({ rolle: "leitung" });
      expect(k[1].wer).toEqual({ personId: ICH, name: "Ida Ich", rolle: "mitarbeiter" });
      expect(a.krankmeldungen[0].verlauf.map((v) => v.von ?? null)).toEqual([ICH, null]);
      expect(a.krankmeldungen[0].verlauf[1].rolle).toBe("leitung");
      /* Fremder Antrag, in dem ich Partnerin bin: Gerüst ohne die antragstellende Person, ohne Text und Antwort. */
      const fremd = a.antraege.find((x) => x.id === "t-fremd");
      expect(fremd).toEqual({ id: "t-fremd", typ: "tausch", von: "2027-01-22", bis: "2027-01-22", status: "offen", partnerId: ICH, fremderAntrag: true });
    });

    it(`${umfang}: eigener Antrag und Mitteilung an die Person bleiben vollständig`, () => {
      const m = betrieb();
      const a = auskunftBauen(m, m.personen[0], { raum: "r1", erstellt: "2027-02-01T10:00:00Z", umfang, eigeneSicht: m });
      expect(a.antraege.find((x) => x.id === "t-eigen").interessenten).toEqual([DRITT]);
      expect(a.mitteilungen[0].text).toContain(DRITTNAME);
      expect(a.stempel[0].antraege[0].entschieden.durch.personId).toBe(LEITUNG);
    });
  }

  it("Hinweis: nennt die Regel und den Weg für Ausnahmefälle; keine erfundene Rechtsfreigabe", () => {
    const m = betrieb();
    for (const umfang of ["selbst", "leitung"]) {
      const a = auskunftBauen(m, m.personen[0], { raum: "r1", erstellt: "2027-02-01T10:00:00Z", umfang, eigeneSicht: m });
      expect(a.drittdaten).toMatch(/eigenen Anträgen/);
      expect(a.drittdaten).toMatch(/Mitteilungen an dich|an die Person gerichtete/);
      expect(a.drittdaten).toMatch(/Leitung/);
      expect(JSON.stringify(a)).not.toMatch(/rechtlich (geprüft|freigegeben)|abschließend (geprüft|freigegeben)/i);
    }
  });
});

/* Nachtrag (Opus-Nachprüfung W57): Kennungen Dritter im eigenen Protokoll nur mit ihrer Rolle (protokollZurPerson), und
   die Herkunft nennt andere Beschäftigte (Tauschanträge) — Art. 15 Abs. 1 lit. g DSGVO. */
describe("A5 Nachtrag: Protokoll und Herkunft", () => {
  /** Spur im Speicher, Schlüssel „JJJJ-MM-TT/art/…“ wie schutz.mjs. */
  const spurMit = (zeilen) => {
    const ablage = new Map(zeilen.map((z, i) => [`${z.zeit.slice(0, 10)}/${z.art}/${i}`, z]));
    return {
      list: async ({ prefix }) => ({ blobs: [...ablage.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
      get: async (k) => ablage.get(k) ?? null,
    };
  };
  const jetzt = new Date("2027-02-01T10:00:00Z");
  const zeilen = [
    /* eigene Zeilen der Person (hier: Leitung) — mit Kennungen Dritter im Zusatz */
    { zeit: "2027-01-30T08:00:00.000Z", art: "auskunft", kennung: "K", ausgang: "erfolg", zusatz: `durch Leitung · Person ${DRITT}`, rolle: "leitung", person: LEITUNG },
    { zeit: "2027-01-30T09:00:00.000Z", art: "schreiben", kennung: "K", ausgang: "erfolg", zusatz: `Schichtmodell-Zuordnung z1 neu: Person ${ICH}, Modell s1`, rolle: "leitung", person: LEITUNG },
    { zeit: "2027-01-30T09:30:00.000Z", art: "schreiben", kennung: "K", ausgang: "erfolg", zusatz: "Schichtmodell-Zuordnung z2 entfernt (Person entfernt): Person p-weg, Modell s1", rolle: "leitung", person: LEITUNG },
    { zeit: "2027-01-30T10:00:00.000Z", art: "auskunft", kennung: "K", ausgang: "erfolg", zusatz: `selbst · Person ${LEITUNG}`, rolle: "leitung", person: LEITUNG },
    /* fremde Zeile */
    { zeit: "2027-01-30T11:00:00.000Z", art: "schreiben", kennung: "K", ausgang: "erfolg", zusatz: "x", rolle: "mitarbeiter", person: DRITT },
  ];

  it("protokollZurPerson: nicht leer; Kennungen anderer Personen nur mit Rolle, die eigene bleibt", async () => {
    const { protokollZurPerson } = await import("../server/lib/auskunft.mjs");
    const m = betrieb();
    const p = await protokollZurPerson(spurMit(zeilen), { raumKennung: "K", mandantId: "m1", personId: LEITUNG, einBetrieb: true, jetzt,
      personen: m.personen });
    expect(p.length).toBe(4);
    p.sort((a, b) => a.zeit.localeCompare(b.zeit));
    const roh = JSON.stringify(p);
    for (const x of [DRITT, ICH, "p-weg"]) expect(roh, x).not.toContain(x);
    expect(p[0].zusatz).toBe("durch Leitung · Person (Rolle mitarbeiter)");
    expect(p[1].zusatz).toBe("Schichtmodell-Zuordnung z1 neu: Person (Rolle mitarbeiter), Modell s1");
    expect(p[2].zusatz).toBe("Schichtmodell-Zuordnung z2 entfernt (Person entfernt): Person (andere Person), Modell s1");
    expect(p[3].zusatz).toBe(`selbst · Person ${LEITUNG}`);
    expect(p.every((z) => z.person === LEITUNG)).toBe(true);
  });

  it("Herkunft nennt andere Beschäftigte (Tauschanträge), in beiden Umfängen", () => {
    const m = betrieb();
    for (const umfang of ["selbst", "leitung"]) {
      const a = auskunftBauen(m, m.personen[0], { raum: "r1", erstellt: "2027-02-01T10:00:00Z", umfang, eigeneSicht: m });
      expect(a.herkunft).toContain("andere Beschäftigte (Tauschanträge)");
      expect(a.herkunft).toMatch(/Leitung und Planung/);
      expect(a.herkunft).toMatch(/Stempeluhr/);
    }
  });

  it("Art. 15: tourenPlan, wellenPlan, revierPlan, wechselPlan liefern nur eigene Einträge", () => {
    const m = {
      ...betrieb(),
      tourenPlan: { [`${ICH}|2027-01-10`]: "t1", [`${DRITT}|2027-01-10`]: "tour-fremd" },
      wellenPlan: { [`${ICH}|2027-01-11`]: { bereich: "b1", welle: "w1" }, [`${DRITT}|2027-01-11`]: { bereich: "b2", welle: "welle-fremd" } },
      revierPlan: { [`${ICH}|2027-01-12`]: "r1", [`${DRITT}|2027-01-12`]: "revier-fremd" },
      wechselPlan: { [`${ICH}|2027-01-13`]: { gruppe: "g1", phase: 0 }, [`${DRITT}|2027-01-13`]: { gruppe: "gruppe-fremd", phase: 1 } },
    };
    const a = auskunftBauen(m, m.personen[0], { raum: "r1", erstellt: "2027-02-01T10:00:00Z", umfang: "selbst", eigeneSicht: m });
    expect(a.tourenzuordnungen).toEqual([{ datum: "2027-01-10", tour: "t1" }]);
    expect(a.wellenzuordnungen).toEqual([{ datum: "2027-01-11", welle: { bereich: "b1", welle: "w1" } }]);
    expect(a.revierzuordnungen).toEqual([{ datum: "2027-01-12", revier: "r1" }]);
    expect(a.wechselzuordnungen).toEqual([{ datum: "2027-01-13", wechselgruppe: { gruppe: "g1", phase: 0 } }]);
    const json = JSON.stringify(a);
    for (const fremd of ["tour-fremd", "welle-fremd", "revier-fremd", "gruppe-fremd"]) {
      expect(json, fremd).not.toContain(fremd);
    }
  });
});
