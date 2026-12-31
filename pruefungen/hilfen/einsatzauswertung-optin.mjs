/* Test-Hilfe (E7.3): gültige PB-37-analoge Opt-in-Einstellungen für Einsatzauswertung & Nachweise.
   Nur für Prüf-Fixtures (synthetische Daten). */

export const TEST_OPTIN_AM = "2026-01-10T08:00:00.000Z";
export const TEST_OPTIN_RECHTSGRUNDLAGE = "Arbeitsvertragsregelung und BV § 87 Abs. 1 Nr. 6 BetrVG (Test-Fixture)";
export const TEST_OPTIN_DOKU_REF = "BV-TEST-2026-01 / Ordner 87.1.6";

export function einsatzOptInEinstellungen(extra = {}) {
  const von = extra.von || "l1";
  const am = extra.am || TEST_OPTIN_AM;
  const vertretung = extra.vertretung || "betriebsrat";
  const keine = vertretung === "keine";
  const mitbestimmungsnachweis = keine
    ? {
      stand: 1,
      vertretung: "keine",
      vereinbarungen: [],
      keineVertretungGrund: "Im Testbetrieb ist keine Arbeitnehmervertretung gewählt.",
      am,
      von,
      verlauf: [{ stand: 1, am, von, vertretung: "keine", vereinbarungenHash: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945" }],
    }
    : {
      stand: 1,
      vertretung,
      vereinbarungen: [{
        art: "betriebsvereinbarung",
        bezeichnung: "BV Test Einsatzauswertung",
        abgeschlossenAm: "2026-01-05",
        gegenstand: "Zeitabschnittsbezogene Einsatzauswertung und Nachweise verlängerter Einsätze",
        fundstelle: TEST_OPTIN_DOKU_REF,
      }],
      am,
      von,
      verlauf: [{ stand: 1, am, von, vertretung, vereinbarungenHash: "0000000000000000000000000000000000000000000000000000000000000000" }],
    };
  const einsatzAuswertung = keine
    ? {
      aktiv: true,
      am,
      von,
      nachweisStand: 1,
      vertretungsModus: "ohne_vertretung",
      ohneVertretungBestaetigt: true,
      rechtsgrundlage: TEST_OPTIN_RECHTSGRUNDLAGE,
      verlauf: [{
        aktion: "aktiviert",
        am,
        von,
        nachweisStand: 1,
        vertretungsModus: "ohne_vertretung",
        ohneVertretungBestaetigt: true,
        rechtsgrundlage: TEST_OPTIN_RECHTSGRUNDLAGE,
      }],
    }
    : {
      aktiv: true,
      am,
      von,
      nachweisStand: 1,
      vertretungsModus: "mit_vertretung",
      dokumentationRef: TEST_OPTIN_DOKU_REF,
      rechtsgrundlage: TEST_OPTIN_RECHTSGRUNDLAGE,
      verlauf: [{
        aktion: "aktiviert",
        am,
        von,
        nachweisStand: 1,
        vertretungsModus: "mit_vertretung",
        dokumentationRef: TEST_OPTIN_DOKU_REF,
        rechtsgrundlage: TEST_OPTIN_RECHTSGRUNDLAGE,
      }],
    };
  return { mitbestimmungsnachweis, einsatzAuswertung };
}
