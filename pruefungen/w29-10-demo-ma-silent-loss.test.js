/* ==========================================================================
   W29-10 / D-06 Regressionstests:
   1. src/ansichten/anmeldung.jsx: Bei personengebundenem Demo-Zugang
      (z. B. demo-klinik-ma -> pk-pf-02) wählt der Rollenwähler strikt
      sitzung.person — ohne stillen Rückfall auf eine andere Person (pk-ar-01).
   2. server/lib/teilweg.mjs (POST /api/bestand/teile): Beschäftigte dürfen
      über eintraege.anfragen keine fremden Anträge anlegen, löschen oder
      umschreiben (403 TEILE_FREMD statt stillem 200 ok:true); eigene Anträge
      und zulässige offene Tausch-Interaktionen bleiben erlaubt.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Anmeldung } from "../src/ansichten/anmeldung.jsx";

const DEMO_DB = {
  mandanten: [
    {
      id: "m-demo-klinik",
      name: "Demo-Klinik Beispielstadt (Synthetisch)",
      personen: [
        { id: "pk-lt-01", vorname: "Demo", nachname: "Leitung 01", rolle: "leitung", status: "aktiv" },
        { id: "pk-ar-01", vorname: "Demo", nachname: "Arzt 01", rolle: "mitarbeiter", status: "aktiv" },
        { id: "pk-pf-02", vorname: "Demo", nachname: "Pflegefach 02", rolle: "mitarbeiter", status: "aktiv" },
      ],
    },
  ],
};

const antrag = (id, personId, extra = {}) => ({
  id,
  personId,
  status: "offen",
  typ: "abwesenheit",
  art: "urlaub",
  von: "2027-01-25",
  bis: "2027-01-25",
  erstellt: "29.12.2026, 08:15:00",
  antwort: "",
  ...extra,
});

const rumpf = (eintraege) => ({
  format: 1,
  epoche: "14060ced57cd4c0c",
  eintraege: { anfragen: eintraege },
});

describe("D-06: Anmeldung nutzt sitzung.person strikt", () => {
  it("demo-klinik-ma (pk-pf-02) zeigt Demo Pflegefach 02 und nicht Demo Arzt 01", () => {
    const html = renderToStaticMarkup(
      h(Anmeldung, {
        db: DEMO_DB,
        onLogin: () => {},
        zugang: { rolle: "mitarbeiter", person: "pk-pf-02", demo: true },
      }),
    );
    expect(html).toContain("Demo Pflegefach 02");
    expect(html).not.toContain("Demo Arzt 01");
  });

  it("fehlende oder inaktive sitzung.person fällt nicht still auf eine andere Person zurück", () => {
    const htmlFehlt = renderToStaticMarkup(
      h(Anmeldung, {
        db: DEMO_DB,
        onLogin: () => {},
        zugang: { rolle: "mitarbeiter", person: "pk-pf-99", demo: true },
      }),
    );
    expect(htmlFehlt).not.toContain("Demo Arzt 01");
    expect(htmlFehlt).not.toContain("Demo Pflegefach 02");

    const dbInaktiv = {
      mandanten: [
        {
          ...DEMO_DB.mandanten[0],
          personen: DEMO_DB.mandanten[0].personen.map((p) =>
            p.id === "pk-pf-02" ? { ...p, status: "inaktiv" } : p,
          ),
        },
      ],
    };
    const htmlInaktiv = renderToStaticMarkup(
      h(Anmeldung, {
        db: dbInaktiv,
        onLogin: () => {},
        zugang: { rolle: "mitarbeiter", person: "pk-pf-02", demo: true },
      }),
    );
    expect(htmlInaktiv).not.toContain("Demo Arzt 01");
    expect(htmlInaktiv).not.toContain("Demo Pflegefach 02");
  });

  it("Demo ohne sitzung.person (z. B. demo-schau) zeigt weiter die erste aktive Person je Rolle", () => {
    const html = renderToStaticMarkup(
      h(Anmeldung, {
        db: DEMO_DB,
        onLogin: () => {},
        zugang: { rolle: "leitung", person: null, demo: true },
      }),
    );
    expect(html).toContain("Demo Leitung 01");
    expect(html).toContain("Demo Arzt 01");
  });
});

describe("D-06: Teilweg eintraege.anfragen weist fremde Anträge mit 403 TEILE_FREMD ab", () => {
  let teileFormFehler;
  const altTeil = process.env.CENTRIC_TEILSPEICHERUNG;
  const altAntrag = process.env.CENTRIC_ANTRAG_SEGMENTWEISE;
  const maSitz = { rolle: "mitarbeiter", person: "pk-pf-02" };

  beforeAll(async () => {
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    process.env.CENTRIC_ANTRAG_SEGMENTWEISE = "true";
    ({ teileFormFehler } = await import("../server/lib/teilweg.mjs"));
  });

  afterAll(() => {
    if (altTeil === undefined) delete process.env.CENTRIC_TEILSPEICHERUNG;
    else process.env.CENTRIC_TEILSPEICHERUNG = altTeil;
    if (altAntrag === undefined) delete process.env.CENTRIC_ANTRAG_SEGMENTWEISE;
    else process.env.CENTRIC_ANTRAG_SEGMENTWEISE = altAntrag;
  });

  it("erlaubt eigene Anlage, Änderung und Rücknahme", () => {
    const eigen = antrag("r_eigen01", "pk-pf-02");
    expect(teileFormFehler(rumpf([{ id: eigen.id, alt: null, neu: eigen }]), maSitz)).toBeNull();
    expect(teileFormFehler(rumpf([{ id: eigen.id, alt: eigen, neu: { ...eigen, text: "Update" } }]), maSitz)).toBeNull();
    expect(teileFormFehler(rumpf([{ id: eigen.id, alt: eigen, neu: null }]), maSitz)).toBeNull();
  });

  it("weist fremde Anlage, fremdes Löschen, Übertragung und fehlende Sitzungsperson mit 403 TEILE_FREMD ab", () => {
    const fremd = antrag("r_fremd01", "pk-ar-01");
    const eigen = antrag("r_eigen02", "pk-pf-02");
    expect(teileFormFehler(rumpf([{ id: fremd.id, alt: null, neu: fremd }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: fremd.id, alt: fremd, neu: null }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: eigen.id, alt: eigen, neu: { ...eigen, personId: "pk-ar-01" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: fremd.id, alt: fremd, neu: { ...fremd, text: "x" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: eigen.id, alt: null, neu: eigen }]), { rolle: "mitarbeiter", person: null }))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
  });

  it("erlaubt legitime offene Tausch-Interaktionen, sperrt fremde Partner-Tausche und Feldmanipulationen", () => {
    const offenTausch = antrag("r_tausch01", "pk-ar-01", { typ: "tausch", status: "offen", interessenten: ["pk-sp-01"] });
    // Legitimes Melden / Abmelden auf offenem Tauschgesuch ohne Partner
    expect(teileFormFehler(rumpf([{ id: offenTausch.id, alt: offenTausch, neu: { ...offenTausch, interessenten: ["pk-sp-01", "pk-pf-02"] } }]), maSitz)).toBeNull();
    const gemeldet = { ...offenTausch, interessenten: ["pk-sp-01", "pk-pf-02"] };
    expect(teileFormFehler(rumpf([{ id: gemeldet.id, alt: gemeldet, neu: { ...gemeldet, interessenten: ["pk-sp-01"] } }]), maSitz)).toBeNull();

    // Legitime Zustimmung / Absage durch die benannte Gegenseite
    const partnerTausch = antrag("r_tausch02", "pk-ar-01", { typ: "tausch", status: "offen", partnerId: "pk-pf-02", partnerAntwort: "offen" });
    expect(teileFormFehler(rumpf([{ id: partnerTausch.id, alt: partnerTausch, neu: { ...partnerTausch, partnerAntwort: "zugestimmt" } }]), maSitz)).toBeNull();
    expect(teileFormFehler(rumpf([{ id: partnerTausch.id, alt: partnerTausch, neu: { ...partnerTausch, partnerAntwort: "abgelehnt" } }]), maSitz)).toBeNull();

    // Altbestand ohne partnerAntwort darf einmalig antworten
    const partnerAlt = antrag("r_tausch02b", "pk-ar-01", { typ: "tausch", status: "offen", partnerId: "pk-pf-02" });
    expect(teileFormFehler(rumpf([{ id: partnerAlt.id, alt: partnerAlt, neu: { ...partnerAlt, partnerAntwort: "zugestimmt" } }]), maSitz)).toBeNull();

    // Fremder benannter Partner
    const fremdPartner = antrag("r_tausch03", "pk-ar-01", { typ: "tausch", status: "offen", partnerId: "pk-sp-01", partnerAntwort: "offen" });
    expect(teileFormFehler(rumpf([{ id: fremdPartner.id, alt: fremdPartner, neu: { ...fremdPartner, partnerAntwort: "zugestimmt" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });

    // Typ-/Status-/Eigentuemer- oder Datumsmanipulation auf fremdem Tausch
    expect(teileFormFehler(rumpf([{ id: offenTausch.id, alt: offenTausch, neu: { ...offenTausch, typ: "abwesenheit" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: offenTausch.id, alt: offenTausch, neu: { ...offenTausch, status: "genehmigt" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: offenTausch.id, alt: offenTausch, neu: { ...offenTausch, interessenten: ["pk-sp-01", "pk-pf-02"], von: "2027-02-01" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: offenTausch.id, alt: offenTausch, neu: { ...offenTausch, interessenten: ["pk-sp-01", "pk-pf-02"], bis: "2027-02-02" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: offenTausch.id, alt: offenTausch, neu: { ...offenTausch, interessenten: ["pk-sp-01", "pk-pf-02"], text: "Manipuliert" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: offenTausch.id, alt: offenTausch, neu: { ...offenTausch, interessenten: ["pk-sp-01", "pk-pf-02"], partnerId: "pk-pf-02" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: offenTausch.id, alt: offenTausch, neu: { ...offenTausch, interessenten: ["pk-pf-02"] } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: offenTausch.id, alt: offenTausch, neu: { ...offenTausch, interessenten: ["pk-sp-01", "pk-lt-01"] } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });

    // Manipulation fremder Felder oder ungueltige Werte durch die benannte Gegenseite
    for (const bad of [
      { partnerAntwort: "ja" },
      { partnerAntwort: "offen" },
      { partnerAntwort: "zugestimmt", von: "2027-02-01" },
      { partnerAntwort: "zugestimmt", bis: "2027-02-02" },
      { partnerAntwort: "zugestimmt", datum: "2027-02-01" },
      { partnerAntwort: "zugestimmt", text: "Manipuliert" },
      { partnerAntwort: "zugestimmt", antwort: "Selbst entschieden" },
      { partnerAntwort: "zugestimmt", partnerAntwortZeit: "29.12.2026, 09:00:00" },
      { partnerAntwort: "abgelehnt", status: "abgelehnt" },
      { partnerAntwort: "zugestimmt", interessenten: ["pk-pf-02"] },
      { partnerAntwort: "zugestimmt", extra: "unerlaubt" },
    ]) {
      expect(teileFormFehler(rumpf([{ id: partnerTausch.id, alt: partnerTausch, neu: { ...partnerTausch, ...bad } }]), maSitz))
        .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    }
    // Bereits beantworteter Partner-Tausch darf nicht erneut geaendert werden
    const beantwortet = { ...partnerTausch, partnerAntwort: "zugestimmt" };
    expect(teileFormFehler(rumpf([{ id: beantwortet.id, alt: beantwortet, neu: { ...beantwortet, partnerAntwort: "abgelehnt" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });

    // Selbst-Duplikat in interessenten (inkl. Zahl/String-Mischung), partnerAntwort: null, Array-partnerId, __proto__ & hasOwn-Mismatch
    expect(teileFormFehler(rumpf([{ id: offenTausch.id, alt: offenTausch, neu: { ...offenTausch, interessenten: ["pk-sp-01", "pk-pf-02", "pk-pf-02"] } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    const numTausch = antrag("r_tausch04", "pk-ar-01", { typ: "tausch", status: "offen", interessenten: [] });
    expect(teileFormFehler(rumpf([{ id: numTausch.id, alt: numTausch, neu: { ...numTausch, interessenten: [123, "123"] } }]), { rolle: "mitarbeiter", person: "123" }))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    const partnerNull = antrag("r_tausch05", "pk-ar-01", { typ: "tausch", status: "offen", partnerId: "pk-pf-02", partnerAntwort: null });
    expect(teileFormFehler(rumpf([{ id: partnerNull.id, alt: partnerNull, neu: { ...partnerNull, partnerAntwort: "zugestimmt" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    const partnerArr = antrag("r_tausch06", "pk-ar-01", { typ: "tausch", status: "offen", partnerId: ["pk-pf-02"], partnerAntwort: "offen" });
    expect(teileFormFehler(rumpf([{ id: partnerArr.id, alt: partnerArr, neu: { ...partnerArr, partnerAntwort: "zugestimmt" } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    const neuProto = JSON.parse(JSON.stringify({ ...partnerTausch, partnerAntwort: "zugestimmt" }).replace("}", ",\"__proto__\":{}}"));
    expect(teileFormFehler(rumpf([{ id: partnerTausch.id, alt: partnerTausch, neu: neuProto }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: partnerTausch.id, alt: partnerTausch, neu: { ...partnerTausch, partnerAntwort: "zugestimmt", datum: null } }]), maSitz))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });

    // Whitespace-Personenkennungen fail-closed
    expect(teileFormFehler(rumpf([{ id: "r_trim01", alt: null, neu: antrag("r_trim01", "pk-pf-02") }]), { rolle: "mitarbeiter", person: "   " }))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
    expect(teileFormFehler(rumpf([{ id: "r_trim02", alt: null, neu: antrag("r_trim02", " pk-pf-02 ") }]), { rolle: "mitarbeiter", person: "pk-pf-02" }))
      .toMatchObject({ status: 403, code: "TEILE_FREMD" });
  });
});
