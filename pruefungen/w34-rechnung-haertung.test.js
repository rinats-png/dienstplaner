/* ==========================================================================
   W34-RECHNUNG-FIX — Härtung und Parität der Rechnungserzeugung

   Prüft die 3 behobenen Fehler in src/lib/fachlogik.js:
     1. rechnungHTML(rg): vollständiges HTML-Escaping (XSS-Schutz) für alle
        interpolierten Felder; Zeilenumbrüche (\n → <br>) erst nach dem Escaping.
     2. WINANSI / pdfText / rechnungPDF: Unicode-Minus „−“ (U+2212) wird auf
        0x2d abgebildet — niemals „?15 %“ oder „?20 %“ in PDF-Bytes.
     3. baueRechnung: Singular/Plural „Planer-Zugang“ vs. „Planer-Zugänge“
        (nie „Planer-Zugangänge“).

   Sowie die Parität von baueRechnung / paketPositionen / preisAnteilig:
     - alle 4 Z5-Branchenpakete (sicherheit 79 €, pflege 39 €, klinik 129 €
       inkl. pflege, industrie 59 €)
     - Enterprise-Inklusivpaket (teuerstes geeignetes Paket)
     - vorgemerkte Paketkündigungen (preisgestaltung.paketKuendigungen)
     - 15 % Jahresrabatt vs. 20 % Pilotrabatt (höherer gewinnt, kein Doppelrabatt,
       Intelligence bleibt unrabattiert)
     - anteilige Monatsberechnung (preisAnteilig ↔ baueRechnung)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  WINANSI,
  pdfText,
  personenAus,
  rechnungPDF,
  rechnungHTML,
  baueRechnung,
  preis,
  preisAnteilig,
  BETREIBER_LEER,
} from "../src/lib/fachlogik.js";
import { eur } from "../src/lib/format.js";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";
import { paketPositionen } from "../src/paketlogik.js";
import { AKTUELLE_PREISVERSION, PREISVERSION_1211, PREISVERSION_1219 } from "../server/lib/preise.mjs";
import { paketZustand } from "../server/lib/paketstand.mjs";

const betreiber = {
  ...BETREIBER_LEER,
  firma: "Synth Betreiber GmbH",
  anschrift: "Musterstraße 1\n00000 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

function person(id, rolle = "mitarbeiter", einheitId = "e1") {
  return {
    id,
    vorname: "V",
    nachname: `N${id}`,
    rolle,
    bereich: "ALLE",
    status: "aktiv",
    geburtstag: "1985-01-01",
    qualifikationen: [],
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
  };
}

function mandantBasis(extra = {}) {
  const standorte = extra.standorte || [{ id: "s1", name: "Hauptsitz" }];
  const einheiten = extra.einheiten || [{ id: "e1", name: "Bereich 1", standortId: standorte[0].id, versatzTage: 0 }];
  return {
    id: "m-w34-0001",
    name: "W34 Testbetrieb",
    branche: "industrie",
    status: "aktiv",
    seit: "2026-10-01",
    kontakt: "kontakt@example.invalid",
    anschrift: "Testweg 1\n00000 Prüfstadt",
    tarif: "basis",
    preisversion: PREISVERSION_1219,
    preisversionZustimmungen: [],
    rabattGrund: 0,
    pakete: [],
    paketZustimmungen: [],
    paketGrundlage: [],
    preisgestaltung: {},
    standorte,
    einheiten,
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    qualifikationen: [],
    zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] },
    anker: "2026-01-05",
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person("p1", "leitung"), person("pl1", "planer")],
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    nachrichten: [],
    bestaetigungen: [],
    protokoll: [],
    ...extra,
  };
}

const zustimmung = (paket, preisEuro, datum = "2027-01-15") => ({
  paket,
  datum,
  preis: preisEuro,
  intervall: "monatlich",
  von: "Leitung Synth",
});

const dbMit = (m, b = betreiber) => ({
  version: 9,
  stand: 1,
  betreiber: b,
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten: [m],
});

const pdfAscii = (bytes) => Buffer.from(bytes).toString("latin1");
const runde = (x) => Math.round(x * 100) / 100;

describe("W34-RECHNUNG-FIX 1: rechnungHTML HTML-Escaping (XSS-Schutz)", () => {
  it("escaped alle interpolierten Felder und ersetzt \\n erst danach durch <br>", () => {
    const rg = {
      nummer: `202702-<script>alert("nr")</script>`,
      datum: "2027-02-01",
      faellig: "2027-02-15",
      zeitraum: `Februar <b>2027</b>`,
      mandant: `Muster & Co <img src=x onerror=alert('m')>`,
      anschrift: `Straße 1\n<script>alert(1)</script>\n"Quoted" & 'Single'`,
      betreiber: {
        firma: `<svg onload=alert(1)>Betreiber & Söhne`,
        anschrift: `Zeile 1 <i>x</i>\nZeile 2 & Co`,
        iban: `DE00<b onmouseover="x()">1234`,
        ustId: `DE99<script>u</script>`,
        steuersatz: `19<x>`,
      },
      positionen: [
        {
          text: `Position <script>alert("p")</script> & mehr`,
          menge: `1<img src=x>`,
          einzel: `69,00 € <b>x</b>`,
          betrag: `69,00 € "y"`,
        },
      ],
      netto: 69,
      rabattBetrag: 10,
      rabattText: `Sonder <script>r</script>`,
      steuersatz: `19<y>`,
      steuer: 11.21,
      brutto: 70.21,
    };

    const html = rechnungHTML(rg);

    // Genau ein statisches Crystal-1.5-Markenlogo (data:image/svg+xml;base64,…); im Rest keine <img>-Tags
    const logoMatches = html.match(/<img\s+src="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+" alt="CENTRIC"[^>]*>/g) || [];
    expect(logoMatches).toHaveLength(1);
    const htmlOhneLogo = html.replace(logoMatches[0], "");

    // Keine ausführbaren injizierten Tags/Attribute
    expect(html).not.toMatch(/<script/i);
    expect(htmlOhneLogo).not.toMatch(/<img/i);
    expect(html).not.toMatch(/<img[^>]*\bon(?:error|load|mouseover)=/i);
    expect(html).not.toMatch(/<[a-z][^>]*\bon[a-z]+\s*=/i);
    expect(html).not.toMatch(/<svg/i);
    expect(html).not.toMatch(/<[a-z][^>]*\bon(?:error|load|mouseover)=/i);
    expect(html).not.toContain(`<b>2027</b>`);
    expect(html).not.toContain(`<i>x</i>`);

    // Escaped-Werte sind enthalten
    expect(html).toContain("&lt;svg onload=alert(1)&gt;Betreiber &amp; Söhne");
    expect(html).toContain("Zeile 1 &lt;i&gt;x&lt;/i&gt;<br>Zeile 2 &amp; Co");
    expect(html).toContain("202702-&lt;script&gt;alert(&quot;nr&quot;)&lt;/script&gt;");
    expect(html).toContain("Februar &lt;b&gt;2027&lt;/b&gt;");
    expect(html).toContain("Muster &amp; Co &lt;img src=x onerror=alert(&#39;m&#39;)&gt;");
    expect(html).toContain("Straße 1<br>&lt;script&gt;alert(1)&lt;/script&gt;<br>&quot;Quoted&quot; &amp; &#39;Single&#39;");
    expect(html).toContain("Position &lt;script&gt;alert(&quot;p&quot;)&lt;/script&gt; &amp; mehr");
    expect(html).toContain("1&lt;img src=x&gt;");
    expect(html).toContain("69,00 € &lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("69,00 € &quot;y&quot;");
    expect(html).toContain("Rabatt Sonder &lt;script&gt;r&lt;/script&gt;");
    expect(html).toContain("Umsatzsteuer 19&lt;y&gt; %");
    expect(html).toContain("IBAN DE00&lt;b onmouseover=&quot;x()&quot;&gt;1234");
    expect(html).not.toContain("DE99<script>u</script>");
    expect(html).not.toContain("DE99&lt;script&gt;u&lt;/script&gt;");
    expect(html).toContain(eur(rg.brutto));
  });

  it("lässt normale Rechnungsdaten und mehrzeilige Anschriften intakt", () => {
    const m = mandantBasis({ anschrift: "Hauptstr. 10\n12345 Musterstadt" });
    const rg = baueRechnung(dbMit(m), m, "2027-02");
    const html = rechnungHTML(rg);
    expect(html).toContain("Hauptstr. 10<br>12345 Musterstadt");
    expect(html).toContain("Musterstraße 1<br>00000 Prüfstadt");
    expect(html).toContain(eur(rg.brutto));
  });
});

describe("W34-RECHNUNG-FIX 2: WINANSI Unicode-Minus (kein ?15 % / ?20 % im PDF)", () => {
  it("bildet U+2212 auf 0x2d ab und wandelt Rabatttexte verlustfrei um", () => {
    expect(WINANSI["\u2212"]).toBe(0x2d);
    expect(pdfText("−15 %")).toBe("-15 %");
    expect(pdfText("−20 %")).toBe("-20 %");
    expect(pdfText("−12,5 %")).toBe("-12,5 %");
    expect(pdfText("−10,00 €")).toBe(`-10,00 ${String.fromCharCode(0x80)}`);
  });

  it("erzeugt PDF-Bytes ohne ?15 % bei 15 % Jahresrabatt (Preisversion 2026-12-11)", () => {
    const m = mandantBasis({
      preisversion: PREISVERSION_1211,
      preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" } },
    });
    const rg = baueRechnung(dbMit(m), m, "2027-02");
    const text = pdfAscii(rechnungPDF(rg));
    expect(text).toContain("(-15 %)");
    expect(text).not.toContain("?15 %");
    expect(text).not.toContain("?15"); // kollision-ok: festes PDF-Ersatzzeichen-Muster, keine Zufalls-ID
  });

  it("erzeugt PDF-Bytes ohne ?20 % bei 20 % Pilotrabatt", () => {
    const m = mandantBasis({
      preisgestaltung: { pilotrabatt: { nummer: 1, seit: "2027-01-01" } },
    });
    const rg = baueRechnung(dbMit(m), m, "2027-02");
    const text = pdfAscii(rechnungPDF(rg));
    expect(text).toContain("(-20 %)");
    expect(text).not.toContain("?20 %");
    expect(text).not.toContain("?20"); // kollision-ok: festes PDF-Ersatzzeichen-Muster, keine Zufalls-ID
  });

  it("erzeugt PDF-Bytes ohne ? vor dem Minusbetrag bei rabattBetrag > 0", () => {
    const m = mandantBasis();
    const rg = { ...baueRechnung(dbMit(m), m, "2027-02"), rabattBetrag: 10, rabattText: "Test" };
    const text = pdfAscii(rechnungPDF(rg));
    expect(text).toContain("(-10,00\u00a0\x80)");
    expect(text).not.toContain("?10,00");
  });
});

describe("W34-RECHNUNG-FIX 3: Planer-Zugang Singular / Plural", () => {
  it("0 zusätzliche Planer: keine Zusatzzeile (Basis inkl. 2 Planer)", () => {
    const m = mandantBasis({ personen: [person("p1", "leitung"), person("pl1", "planer"), person("pl2", "planer")] });
    const rg = baueRechnung(dbMit(m), m, "2027-02");
    expect(rg.positionen.some((p) => p.text.includes("Planer-Zug"))).toBe(false);
  });

  it("1 zusätzlicher Planer: „1 zusätzlicher Planer-Zugang“", () => {
    const m = mandantBasis({
      personen: [person("p1", "leitung"), person("pl1", "planer"), person("pl2", "planer"), person("pl3", "planer")],
    });
    const rg = baueRechnung(dbMit(m), m, "2027-02");
    const pos = rg.positionen.find((p) => p.text.includes("Planer-Zug"));
    expect(pos).toBeDefined();
    expect(pos.text).toBe("1 zusätzlicher Planer-Zugang");
    expect(pos.betrag).toBe(eur(25));
  });

  it("2 zusätzliche Planer: „2 zusätzliche Planer-Zugänge“ (nie „Planer-Zugangänge“)", () => {
    const m = mandantBasis({
      personen: [person("p1", "leitung"), person("pl1", "planer"), person("pl2", "planer"), person("pl3", "planer"), person("pl4", "planer")],
    });
    const rg = baueRechnung(dbMit(m), m, "2027-02");
    const pos = rg.positionen.find((p) => p.text.includes("Planer-Zug"));
    expect(pos).toBeDefined();
    expect(pos.text).toBe("2 zusätzliche Planer-Zugänge");
    expect(pos.text).not.toContain("Planer-Zugangänge");
    expect(pos.betrag).toBe(eur(50));
  });
});

describe("W34-PARITÄT: 4 Z5-Branchenpakete, Enterprise, Kündigung, Rabatte", () => {
  it("alle 4 Branchenpakete stehen auf Zustand 5", () => {
    for (const id of ["sicherheit", "pflege", "klinik", "industrie"]) {
      expect(paketZustand(id)).toBe(5);
    }
  });

  it.each([
    ["sicherheit", "Sicherheitsdienst", 79],
    ["pflege", "Pflege", 39],
    ["klinik", "Klinik", 129],
    ["industrie", "Industrie, Technik und Anlagen", 59],
  ])("Basis + %s (%s, %d €) — Parität zwischen preis, paketPositionen und baueRechnung", (id, name, aufpreis) => {
    const m = mandantBasis({
      pakete: [id],
      paketZustimmungen: [zustimmung(id, aufpreis, "2027-01-15")],
    });
    const p = preisAnteilig(dbMit(m), m, "2027-02");
    const rg = baueRechnung(dbMit(m), m, "2027-02");
    const pos = rg.positionen.find((x) => x.paketId === id);

    expect(p.summePakete).toBe(aufpreis);
    expect(rg.netto).toBe(79 + aufpreis);
    expect(rg.netto).toBe(p.gesamt);
    expect(pos).toEqual({
      text: `Branchenpaket ${name}`,
      menge: "",
      einzel: eur(aufpreis),
      betrag: eur(aufpreis),
      paketId: id,
    });
    expect(paketPositionen(p, eur)).toEqual([pos]);
  });

  it("Basis + Klinik (129 €) + Pflege (39 €): Pflege ist in Klinik enthalten (keine Doppelberechnung)", () => {
    const m = mandantBasis({
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [
        zustimmung("klinik", 129, "2027-01-15"),
        zustimmung("pflege", 39, "2027-01-15"),
      ],
    });
    const p = preisAnteilig(dbMit(m), m, "2027-02");
    const rg = baueRechnung(dbMit(m), m, "2027-02");

    expect(p.summePakete).toBe(129);
    expect(rg.netto).toBe(79 + 129);
    expect(rg.positionen.filter((x) => x.paketId === "klinik")).toHaveLength(1);
    expect(rg.positionen.filter((x) => x.paketId === "pflege")).toHaveLength(0);
  });

  it("Enterprise-Inklusivpakete (2026-12-19: 2 frei): teuerste geeignete Pakete sind frei (0 €)", () => {
    // 1) industrie (59) + pflege (39) → beide frei (0 €)
    const m1 = mandantBasis({
      tarif: "enterprise",
      pakete: ["industrie", "pflege"],
      paketZustimmungen: [zustimmung("industrie", 59), zustimmung("pflege", 39)],
    });
    const rg1 = baueRechnung(dbMit(m1), m1, "2027-02");
    expect(rg1.netto).toBe(379);
    expect(rg1.positionen.find((x) => x.paketId === "industrie")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rg1.positionen.find((x) => x.paketId === "pflege")).toMatchObject({ frei: true, betrag: eur(0) });

    // 2) sicherheit (79) + industrie (59) + pflege (39) → sicherheit + industrie frei, pflege 39 €
    const m2 = mandantBasis({
      tarif: "enterprise",
      pakete: ["sicherheit", "industrie", "pflege"],
      paketZustimmungen: [
        zustimmung("sicherheit", 79),
        zustimmung("industrie", 59),
        zustimmung("pflege", 39),
      ],
    });
    const rg2 = baueRechnung(dbMit(m2), m2, "2027-02");
    expect(rg2.netto).toBe(379 + 39);
    expect(rg2.positionen.find((x) => x.paketId === "sicherheit")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rg2.positionen.find((x) => x.paketId === "industrie")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rg2.positionen.find((x) => x.paketId === "pflege")).toMatchObject({ betrag: eur(39) });

    // 3) klinik (129) + sicherheit (79) + pflege (39) → klinik + sicherheit frei, pflege enthalten (keine Position)
    const m3 = mandantBasis({
      tarif: "enterprise",
      pakete: ["klinik", "sicherheit", "pflege"],
      paketZustimmungen: [
        zustimmung("klinik", 129),
        zustimmung("sicherheit", 79),
        zustimmung("pflege", 39),
      ],
    });
    const rg3 = baueRechnung(dbMit(m3), m3, "2027-02");
    expect(rg3.netto).toBe(379);
    expect(rg3.positionen.find((x) => x.paketId === "klinik")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rg3.positionen.find((x) => x.paketId === "pflege")).toBeUndefined();
    expect(rg3.positionen.find((x) => x.paketId === "sicherheit")).toMatchObject({ frei: true, betrag: eur(0) });
  });

  it("paketKuendigungen: im Monat <= bis berechnet, ab Monat >= zum nicht berechnet", () => {
    const m = mandantBasis({
      pakete: ["sicherheit"],
      paketZustimmungen: [zustimmung("sicherheit", 79, "2027-01-15")],
      preisgestaltung: {
        paketKuendigungen: {
          sicherheit: { bis: "2027-02", zum: "2027-03", von: "Leitung", datum: "2027-02-10" },
        },
      },
    });
    const rgFeb = baueRechnung(dbMit(m), m, "2027-02");
    const rgMrz = baueRechnung(dbMit(m), m, "2027-03");

    expect(rgFeb.netto).toBe(79 + 79);
    expect(rgFeb.positionen.find((x) => x.paketId === "sicherheit")).toBeDefined();
    expect(rgMrz.netto).toBe(79);
    expect(rgMrz.positionen.find((x) => x.paketId === "sicherheit")).toBeUndefined();
  });

  it("paketKuendigungen bei Klinik + Pflege: nach Klinik-Ende wird Pflege regulär berechnet", () => {
    const m = mandantBasis({
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [
        zustimmung("klinik", 129, "2027-01-15"),
        zustimmung("pflege", 39, "2027-01-15"),
      ],
      preisgestaltung: {
        paketKuendigungen: {
          klinik: { bis: "2027-02", zum: "2027-03", von: "Leitung", datum: "2027-02-10" },
        },
      },
    });
    const rgFeb = baueRechnung(dbMit(m), m, "2027-02");
    const rgMrz = baueRechnung(dbMit(m), m, "2027-03");

    expect(rgFeb.netto).toBe(79 + 129);
    expect(rgFeb.positionen.find((x) => x.paketId === "klinik")).toBeDefined();
    expect(rgFeb.positionen.find((x) => x.paketId === "pflege")).toBeUndefined();

    expect(rgMrz.netto).toBe(79 + 39);
    expect(rgMrz.positionen.find((x) => x.paketId === "klinik")).toBeUndefined();
    expect(rgMrz.positionen.find((x) => x.paketId === "pflege")).toMatchObject({ betrag: eur(39) });
  });

  it("paketKuendigungen bei Enterprise: gekündigtes Inklusivpaket gibt den Platz für das nächste frei", () => {
    const m = mandantBasis({
      tarif: "enterprise",
      pakete: ["sicherheit", "industrie", "pflege"],
      paketZustimmungen: [
        zustimmung("sicherheit", 79, "2027-01-15"),
        zustimmung("industrie", 59, "2027-01-15"),
        zustimmung("pflege", 39, "2027-01-15"),
      ],
      preisgestaltung: {
        paketKuendigungen: {
          sicherheit: { bis: "2027-02", zum: "2027-03", von: "Leitung", datum: "2027-02-10" },
        },
      },
    });
    const rgFeb = baueRechnung(dbMit(m), m, "2027-02");
    const rgMrz = baueRechnung(dbMit(m), m, "2027-03");

    expect(rgFeb.netto).toBe(379 + 39);
    expect(rgFeb.positionen.find((x) => x.paketId === "sicherheit")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rgFeb.positionen.find((x) => x.paketId === "industrie")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rgFeb.positionen.find((x) => x.paketId === "pflege")).toMatchObject({ betrag: eur(39) });

    expect(rgMrz.netto).toBe(379);
    expect(rgMrz.positionen.find((x) => x.paketId === "sicherheit")).toBeUndefined();
    expect(rgMrz.positionen.find((x) => x.paketId === "industrie")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rgMrz.positionen.find((x) => x.paketId === "pflege")).toMatchObject({ frei: true, betrag: eur(0) });
  });

  it("15 % Jahresrabatt vs. 20 % Pilotrabatt (historisch 2026-12-11): höherer gewinnt, kein Doppelrabatt", () => {
    // 1) Nur Jahresvorauszahlung (15 %)
    const mJahr = mandantBasis({
      preisversion: PREISVERSION_1211,
      pakete: ["sicherheit"],
      paketZustimmungen: [zustimmung("sicherheit", 79, "2027-01-15")],
      preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" } },
    });
    const rgJahr = baueRechnung(dbMit(mJahr), mJahr, "2027-02");
    expect(rgJahr.netto).toBe(runde((69 + 79) * 0.85));
    expect(rgJahr.positionen.filter((p) => p.betrag.startsWith("−"))).toEqual([
      { text: "Jahresvorauszahlung", menge: "", einzel: "", betrag: "−15 %" },
    ]);

    // 2) Nur Pilotrabatt (20 %)
    const mPilot = mandantBasis({
      preisversion: PREISVERSION_1211,
      pakete: ["sicherheit"],
      paketZustimmungen: [zustimmung("sicherheit", 79, "2027-01-15")],
      preisgestaltung: { pilotrabatt: { nummer: 1, seit: "2027-01-01" } },
    });
    const rgPilot = baueRechnung(dbMit(mPilot), mPilot, "2027-02");
    expect(rgPilot.netto).toBe(runde((69 + 79) * 0.8));
    expect(rgPilot.positionen.filter((p) => p.betrag.startsWith("−"))).toEqual([
      { text: "Pilotrabatt", menge: "", einzel: "", betrag: "−20 %" },
    ]);

    // 3) Beide aktiv: 20 % Pilotrabatt gewinnt, kein Doppelrabatt
    const mBeide = mandantBasis({
      preisversion: PREISVERSION_1211,
      pakete: ["sicherheit"],
      paketZustimmungen: [zustimmung("sicherheit", 79, "2027-01-15")],
      preisgestaltung: {
        jahresvorauszahlung: { ab: "2027-01-01" },
        pilotrabatt: { nummer: 10, seit: "2027-01-01" },
      },
    });
    const rgBeide = baueRechnung(dbMit(mBeide), mBeide, "2027-02");
    expect(rgBeide.netto).toBe(runde((69 + 79) * 0.8));
    expect(rgBeide.netto).not.toBe(runde((69 + 79) * 0.65));
    expect(rgBeide.netto).not.toBe(runde((69 + 79) * 0.85 * 0.8));
    expect(rgBeide.positionen.filter((p) => p.betrag.startsWith("−"))).toEqual([
      { text: "Pilotrabatt", menge: "", einzel: "", betrag: "−20 %" },
    ]);

    // 4) Pilotnummer > 10 zählt nicht → 15 % Jahresrabatt gewinnt
    const mNr11 = mandantBasis({
      preisversion: PREISVERSION_1211,
      pakete: ["sicherheit"],
      paketZustimmungen: [zustimmung("sicherheit", 79, "2027-01-15")],
      preisgestaltung: {
        jahresvorauszahlung: { ab: "2027-01-01" },
        pilotrabatt: { nummer: 11, seit: "2027-01-01" },
      },
    });
    const rgNr11 = baueRechnung(dbMit(mNr11), mNr11, "2027-02");
    expect(rgNr11.netto).toBe(runde((69 + 79) * 0.85));
    expect(rgNr11.positionen.filter((p) => p.betrag.startsWith("−"))).toEqual([
      { text: "Jahresvorauszahlung", menge: "", einzel: "", betrag: "−15 %" },
    ]);
  });

  it("Nach Pilotablauf (Monat 13) greift 15 % Jahresrabatt (historisch 2026-12-11), wenn noch im Jahresfenster", () => {
    const m = mandantBasis({
      preisversion: PREISVERSION_1211,
      preisgestaltung: {
        pilotrabatt: { nummer: 1, seit: "2026-01-01" },
        jahresvorauszahlung: { ab: "2026-06-01" },
      },
    });
    const rgDez = baueRechnung(dbMit(m), m, "2026-12"); // Monat 12 Pilot
    const rgJan = baueRechnung(dbMit(m), m, "2027-01"); // Pilot abgelaufen, Jahr noch aktiv
    expect(rgDez.netto).toBe(runde(69 * 0.8));
    expect(rgJan.netto).toBe(runde(69 * 0.85));
  });

  it("preisAnteilig und baueRechnung stimmen bei untermonatigem Beginn überein", () => {
    const m = mandantBasis({
      seit: "2027-02-15",
      pakete: ["industrie"],
      paketZustimmungen: [zustimmung("industrie", 59, "2027-01-15")],
    });
    const pa = preisAnteilig(dbMit(m), m, "2027-02");
    const pf = preis(dbMit(m), m, "2027-02");
    const rg = baueRechnung(dbMit(m), m, "2027-02");

    expect(pa.tage).toBe(14);
    expect(pa.gesamtTage).toBe(28);
    expect(pa.anteil).toBe(0.5);
    expect(pa.gesamt).toBe(runde(pf.gesamt * 0.5));
    expect(rg.netto).toBe(pa.gesamt);
    expect(rg.positionen.find((x) => x.paketId === "industrie")).toMatchObject({
      einzel: eur(59),
      betrag: eur(29.5),
    });
    expect(rg.positionen.some((x) => x.text === "Anteilig 14 von 28 Tagen")).toBe(true);
  });
});

describe("W44-ABRECHNUNG-FIX: rechnungPDF ohne Betreiber-Anschrift & kollisionsfreie Rechnungsnummer", () => {
  it("rechnungPDF wirft keinen TypeError bei fehlender betreiber.anschrift (undefined oder null)", () => {
    const m = mandantBasis();
    for (const anschrift of [undefined, null, ""]) {
      const rg = baueRechnung(dbMit(m, { ...betreiber, anschrift }), m, "2027-02");
      const bytes = rechnungPDF(rg);
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(pdfAscii(bytes).startsWith("%PDF-")).toBe(true);
      expect(pdfAscii(bytes)).toContain(betreiber.firma);
    }
  });

  it("baueRechnung erzeugt eindeutige, deterministische, NUMMER-konforme Nummern auch bei identischen letzten 4 Zeichen", () => {
    const nummerMuster = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/;
    const mA = mandantBasis({ id: "mandant-alpha-0001" });
    const mB = mandantBasis({ id: "mandant-beta-0001" });
    const mLower = mandantBasis({ id: "m-a" });
    const mUpper = mandantBasis({ id: "m-A" });

    const nrA1 = baueRechnung(dbMit(mA), mA, "2027-02").nummer;
    const nrA2 = baueRechnung(dbMit(mA), mA, "2027-02").nummer;
    const nrB = baueRechnung(dbMit(mB), mB, "2027-02").nummer;
    const nrLower = baueRechnung(dbMit(mLower), mLower, "2027-02").nummer;
    const nrUpper = baueRechnung(dbMit(mUpper), mUpper, "2027-02").nummer;

    expect(nrA1).toBe(nrA2);
    expect(nrA1).not.toBe(nrB);
    expect(nrLower).not.toBe(nrUpper);
    for (const nr of [nrA1, nrB, nrLower, nrUpper]) {
      expect(nr).toMatch(/^202702-/);
      expect(nr).toMatch(nummerMuster);
    }
  });
});

describe("W45-PARITAET-CLEANUP: Deduplizierung über (mandantId, monat) bei Altformat YYYYMM-XXXX", () => {
  function baueAktionen(initialDb, ym) {
    let s = initialDb;
    const meldungen = [];
    const akt = aktionenBetreiber({
      db: s,
      ym,
      melde: (t) => meldungen.push(t),
      setAusgabe() {},
      setDetail() {},
      bLog: (x) => x,
      upd: (fn) => { s = fn(s); },
    });
    return { akt, meldungen, stand: () => s };
  }

  it("rechnungslauf und rechnungStellen erzeugen keine Zweitrechnung für Altformat-Rechnung mit gleichem mandantId und monat", () => {
    const mA = mandantBasis({ id: "mandant-alpha-0001", name: "Alpha GmbH", seit: "2026-10-01" });
    const mB = mandantBasis({ id: "mandant-beta-0001", name: "Beta GmbH", seit: "2026-10-01" });
    const altRg = {
      nummer: "202611-0001",
      mandantId: mA.id,
      mandant: mA.name,
      zeitraum: "November 2026",
      monat: "2026-11",
      brutto: 82.11,
    };
    const db = { ...dbMit(mA), mandanten: [mA, mB], rechnungen: [altRg] };
    const a = baueAktionen(db, "2026-11");

    a.akt.rechnungStellen(mA.id);
    expect(a.stand().rechnungen).toHaveLength(1);
    expect(a.meldungen.at(-1)).toMatch(/bereits eine Rechnung/);

    a.akt.rechnungslauf("2026-11");
    expect(a.stand().rechnungen).toHaveLength(2);
    expect(a.stand().rechnungen.filter((r) => r.mandantId === mA.id)).toHaveLength(1);
    expect(a.stand().rechnungen.filter((r) => r.mandantId === mB.id)).toHaveLength(1);
  });

  it("erkennt Bestandsrechnungen auch ohne Feld monat anhand von mandantId und zeitraum", () => {
    const mA = mandantBasis({ id: "mandant-alpha-0001", name: "Alpha GmbH", seit: "2026-10-01" });
    const altOhneMonat = {
      nummer: "202611-0001",
      mandantId: mA.id,
      mandant: mA.name,
      zeitraum: "November 2026",
      brutto: 82.11,
    };
    const a = baueAktionen({ ...dbMit(mA), rechnungen: [altOhneMonat] }, "2026-11");

    a.akt.rechnungslauf("2026-11");
    expect(a.stand().rechnungen).toHaveLength(1);

    a.akt.rechnungStellen(mA.id);
    expect(a.stand().rechnungen).toHaveLength(1);
  });
});

describe("SI-P13: pdfText Steuerzeichen-Härtung & personenAus RegExp-Schutz", () => {
  it("pdfText entfernt Steuerzeichen, ersetzt Umbrüche/Tab/NBSP, maskiert Klammern/Backslash und hält WinAnsi", () => {
    const out = pdfText("A\r\nB\tC\x00D\x7fE\u202fF(G)\\H€−äöü");
    expect(out).not.toMatch(/[\r\n\t\x00\x7f]/);
    expect(out).toBe("A  B CDE\u00a0F\\(G\\)\\\\H\x80-äöü");
    expect(pdfText(null)).toBe("");
    expect(pdfText(undefined)).toBe("");
  });

  it("rechnungPDF injiziert keine rohen Steuerzeichen oder Operatorzeilen über Empfängername", () => {
    const m = mandantBasis({ id: "mandant-inj-0001", name: "Test\r\n) Tj BT /F1 99 Tf (INJECT" });
    const rg = baueRechnung({ mandanten: [m], einstellungen: { betreiber } }, m, "2026-11", "2026-11-15");
    const bytes = rechnungPDF(rg);
    const raw = Buffer.from(bytes).toString("latin1");
    expect(raw).not.toContain("\r\n) Tj BT /F1 99 Tf (INJECT");
    expect(raw).toContain("BT /F1 99 Tf \\(INJECT");
  });

  it("personenAus verarbeitet RegExp-Metazeichen in Namen ohne SyntaxError oder ReDoS", () => {
    const m = {
      personen: [
        { id: "p1", vorname: "Anna", nachname: "Müller (Aushilfe)" },
        { id: "p2", vorname: "A[1]+*", nachname: "Test" },
        { id: "p3", vorname: "Ben", nachname: "(a+)+$" },
      ],
    };
    expect(() => personenAus(m, "Bitte Müller (Aushilfe) prüfen")).not.toThrow();
    expect(personenAus(m, "Bitte Müller (Aushilfe) prüfen").map((p) => p.id)).toEqual(["p1"]);
    expect(personenAus(m, "Einsatz A[1]+* heute").map((p) => p.id)).toEqual(["p2"]);
    expect(personenAus(m, "aaaaaaaaaaaaaaaaaaaaaaaaaaaa!").map((p) => p.id)).toEqual([]);
  });
});
