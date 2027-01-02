/* ==========================================================================
   CRYSTAL E-MAIL-DESIGN — TESTS FÜR PLANUNG, ABRECHNUNG, BETRIEB & REGISTRY

   Prüft alle 22 Planungs-, Abrechnungs- und Betriebs-Vorlagen sowie die
   zentrale Registry (38 Vorlagen gesamt) direkt gegen den realen
   Crystal-1.5-Kern (0 temporäre Mocks).
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { LOGO_CID } from "../server/lib/email-design/logo-cid.mjs";
import { PLANUNG_VORLAGEN_IDS, renderePlanungVorlage } from "../server/lib/email-design/vorlagen-planung.mjs";
import { ABRECHNUNG_VORLAGEN_IDS, rendereAbrechnungVorlage } from "../server/lib/email-design/vorlagen-abrechnung.mjs";
import { BETRIEB_VORLAGEN_IDS, WARN_CODE_UI_MAP, betreiberEmpfaengerErlaubt, rendereBetriebVorlage } from "../server/lib/email-design/vorlagen-betrieb.mjs";
import { alleVorlagenIds, vorlageRendern, emailDesignGesundheit } from "../server/lib/email-design/index.mjs";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe("vorlagen-planung (8 Vorlagen, Du, PII-/Art.9-/MuSchG-frei)", () => {
  const GIFTIGE_DATEN = {
    vorname: "Änna-Müßig",
    betrieb: "Beispielklinik Süd",
    monat: "2027-01",
    thema: "planung",
    // Alles Folgende MUSS strikt ignoriert werden:
    grund: "MuSchG Beschäftigungsverbot",
    diagnose: "F32.1 Depression",
    attest: "AU-BESCHEINIGUNG-999",
    patient: "Patient Mustermann",
    klient: "Bewohnerin Beispiel",
    schicht: "Früh 06:00-14:00 Station 3B",
    dienst: "Nachtdienst",
    kollege: "Max Kollege",
    titel: "Geheimer Titel",
    text: "Schwangerschaft bestätigt",
    notiz: "Pflegegrad 4",
    urlaubRest: 14,
  };

  it("enthält exakt die 8 geforderten Planungs-IDs", () => {
    expect(PLANUNG_VORLAGEN_IDS).toEqual([
      "plan_veroeffentlicht",
      "plan_geaendert",
      "antrag_entschieden",
      "abwesenheit_hinweis",
      "diensttausch",
      "krankmeldung_hinweis",
      "einspringen_angebot",
      "erinnerung",
    ]);
  });

  it("nutzt überall Du-Ansprache, Crystal-1.5-Layout und leakt 0 PII/Art.9/MuSchG/Schichtdetails", () => {
    for (const id of PLANUNG_VORLAGEN_IDS) {
      const res = renderePlanungVorlage(id, GIFTIGE_DATEN);
      expect(res.betreff).not.toMatch(/[\r\n\0\u202a-\u202e\u2066-\u2069]/);
      expect(res.html).toContain(`data-vorlage="${id === "krankmeldung_hinweis" ? "abwesenheit_hinweis" : id}"`);

      const gesamt = `${res.betreff}\n${res.text}\n${res.html}`;
      expect(res.text).not.toMatch(/\b(Sie|Ihnen|Ihrer|Ihrem|Ihren|Ihr)\b/);
      expect(res.text).toMatch(/\b(du|dein|deine|deinem|deinen|deiner|dir|dich|melde|öffne|sieh|prüfst)\b/i);

      for (const verboten of [
        "MuSchG",
        "Beschäftigungsverbot",
        "F32.1",
        "Depression",
        "AU-BESCHEINIGUNG",
        "Patient Mustermann",
        "Bewohnerin Beispiel",
        "06:00-14:00",
        "Station 3B",
        "Nachtdienst",
        "Max Kollege",
        "Geheimer Titel",
        "Schwangerschaft",
        "Pflegegrad 4",
      ]) {
        expect(gesamt).not.toContain(verboten);
      }

      expect(res.html).not.toMatch(/<script|fonts\.googleapis|tracking[-_ ]?pixel|1x1|data:image|<img[^>]+src="https?:/i);
      expect(res.html).toContain("#F0ECE5");
      expect(res.html).toContain("#FFFBF5");
      expect(res.html).toContain("#302721");
      expect(res.html).toContain("#8F412B");
      expect(res.html).toContain("#321C16");
      expect(res.html).toContain("#FFCDAB");
      expect(res.html).toContain("max-width:600px");
      expect(res.html).toContain("font-size:16px");
      expect(res.html).toContain("min-height:44px");
      expect(res.inlineBilder).toHaveLength(1);
      expect(res.inlineBilder[0].cid).toBe(LOGO_CID);
      expect(res.inlineBilder[0].daten.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);
      expect(res.inlineBilder[0].daten.byteLength).toBeLessThanOrEqual(256 * 1024);
    }
  });

  it("krankmeldung_hinweis enthält nicht einmal das Wort 'krank', 'AU', 'Diagnose' oder 'Attest' im gesamten HTML/Attribut", () => {
    const res = renderePlanungVorlage("krankmeldung_hinweis", GIFTIGE_DATEN);
    const gesamt = `${res.betreff}\n${res.text}\n${res.html}`;
    expect(gesamt).not.toMatch(/krank|attest|diagnose|muschg|\bau[- ]/i);
    expect(res.html).toContain('data-vorlage="abwesenheit_hinweis"');
    expect(res.betreff).toContain("Neue Meldung zur Abwesenheit");
  });

  it("bereinigt Query-/Hash-Parameter aus App-Links und weist javascript:-URLs ab", () => {
    const clean = renderePlanungVorlage("plan_veroeffentlicht", {
      appUrl: "https://app.centric-dienstplanung.de/plan?token=GEHEIM&name=Anna#hash",
    });
    expect(clean.html).toContain('href="https://app.centric-dienstplanung.de/plan"');
    expect(clean.html).not.toContain("token=GEHEIM");
    expect(clean.text).not.toContain("token=GEHEIM");

    const blocked = renderePlanungVorlage("plan_veroeffentlicht", { appUrl: "javascript:void(0)" });
    expect(blocked.html).not.toContain("javascript:");
    expect(blocked.text).not.toContain("javascript:");
    expect(blocked.html).not.toContain("Direktlink:");
  });

  it("verwirft ungültige Monatsangaben und verhindert XSS, Bidi, Header-Injection und Überlängen", () => {
    const langerName = "Ü".repeat(250);
    const res = renderePlanungVorlage("plan_geaendert", {
      vorname: `${langerName}<script>xss(1)</script>\u202e\u2066`,
      betrieb: "Klinik\r\nBcc: evil@example.org\u202e",
      monat: "Früh 06:00",
      vorlaeufig: true,
    });
    expect(res.betreff).not.toMatch(/[\r\n\0\u202a-\u202e\u2066-\u2069]/);
    expect(res.text).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/);
    expect(res.betreff).toContain("vorläufig");
    expect(res.html).not.toContain("<script>");
    expect(res.text).not.toContain("Früh 06:00");
    expect(res.text.split("\n")[0].length).toBeLessThanOrEqual(115);
  });

  it("kommt mit vollständig fehlenden optionalen Angaben sauber zurecht", () => {
    for (const id of PLANUNG_VORLAGEN_IDS) {
      const res = renderePlanungVorlage(id, {});
      expect(res.text).not.toMatch(/\b(undefined|null|NaN)\b/);
      expect(res.html).not.toMatch(/\b(undefined|null|NaN)\b/);
    }
  });
});

describe("vorlagen-abrechnung (8 Vorlagen, Sie, keine erfundenen Gesellschaftsdaten)", () => {
  it("enthält exakt die 8 geforderten Abrechnungs-IDs", () => {
    expect(ABRECHNUNG_VORLAGEN_IDS).toEqual([
      "vertrag_kommunikation",
      "buchung_bestaetigung",
      "paket_aenderung",
      "rechnung_versand",
      "zahlungseingang",
      "zahlungserinnerung",
      "mahnung",
      "kuendigung_vertragsende",
    ]);
  });

  it("nutzt Sie-Ansprache und erfindet keine GmbH/HRB/Bankdaten", () => {
    for (const id of ABRECHNUNG_VORLAGEN_IDS) {
      const res = rendereAbrechnungVorlage(id, {
        empfaengerName: "Dr. Özlem Müller-Großmaß",
        organisation: "Musterbetrieb Nord",
        vertragNr: "V-2027-001",
        buchungNr: "B-2027-002",
        rechnungNr: "RE-2027-0001",
        rechnungsDatum: "2027-01-02",
        faelligAm: "2027-01-16",
        betragCent: 12345,
      });
      expect(res.html).toContain(`data-vorlage="${id === "krankmeldung_hinweis" ? "abwesenheit_hinweis" : id}"`);
      expect(res.text).toMatch(/\b(Sie|Ihnen|Ihr|Ihre|Ihrer|Ihrem|Ihren)\b/);
      expect(res.text).not.toMatch(/\b(du|dein|deine|deinem|deinen)\b/i);

      const gesamt = `${res.betreff}\n${res.text}\n${res.html}`;
      expect(gesamt).not.toMatch(/\b(GmbH|HRB|Amtsgericht|USt-IdNr|Steuernummer|IBAN|BIC|Gläubiger-ID|Geschäftsführer)\b/i);
      expect(gesamt).not.toMatch(/DE\d{2}\s?\d{4}\s?\d{4}/);
      expect(gesamt).toContain("Dr. Özlem Müller-Großmaß");
      expect(res.betreff).not.toMatch(/[\r\n\0]/);
    }
  });

  it("rechnung_versand weist auf beigefügte PDF- und XRechnung-Dateien (XML) hin", () => {
    const mitXml = rendereAbrechnungVorlage("rechnung_versand", {
      rechnungNr: "RE-2027-0042",
      rechnungsDatum: "2027-01-15",
      faelligAm: "2027-01-29",
      betragCent: 9900,
      anhaenge: ["RE-2027-0042_v1.pdf", "RE-2027-0042_v1.xml"],
    });
    expect(mitXml.text).toContain("PDF-Datei");
    expect(mitXml.text).toContain("XRechnung-Datei (XML)");
    expect(mitXml.text).toContain("RE-2027-0042_v1.pdf");
    expect(mitXml.text).toContain("RE-2027-0042_v1.xml");
    expect(mitXml.text).toContain("15.01.2027");
    expect(mitXml.text).toContain("99,00");

    const ohneXml = rendereAbrechnungVorlage("rechnung_versand", {
      rechnungNr: "RE-2027-0043",
      hatXrechnung: false,
    });
    expect(ohneXml.text).toContain("PDF-Datei");
    expect(ohneXml.text).not.toContain("XRechnung");
  });

  it("mahnung begrenzt Mahnstufe auf 1..3 und kommt ohne optionale Angaben aus", () => {
    const res = rendereAbrechnungVorlage("mahnung", { mahnstufe: 99 });
    expect(res.betreff).toContain("1. Mahnung");
    expect(res.text).not.toMatch(/\b(undefined|null|NaN)\b/);
    expect(res.text).not.toContain("Gebühr");

    const stufe3 = rendereAbrechnungVorlage("mahnung", { mahnstufe: 3, rechnungNr: "RE-3", mahngebuehrCent: 500 });
    expect(stufe3.betreff).toContain("3. Mahnung");
    expect(stufe3.text).toContain("5,00");
  });

  it("escapet XSS-Payloads, entfernt Bidi und übernimmt konfig.marke", () => {
    const res = rendereAbrechnungVorlage("vertrag_kommunikation", {
      thema: `"><img src=x onerror=xss(1)>\u202eREV\u2066ISO\u2069`,
      zusammenfassung: `<script>xss('test')</script> & Umlaute äöüß\u202aBIDI\u202c`,
      url: "javascript:void(0)",
    }, { marke: "CENTRIC-TEST" });
    expect(res.html).not.toContain("<script>");
    expect(res.html).not.toContain("<img src=x");
    expect(res.html).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/);
    expect(res.html).toContain("&lt;script&gt;");
    expect(res.html).toContain("äöüß");
    expect(res.html).not.toContain("javascript:");
    expect(res.text).toContain("Ihr CENTRIC-TEST-Team");
  });
});

describe("vorlagen-betrieb (6 Vorlagen, intern/betrieb, ki_kostenwarnung)", () => {
  it("enthält exakt die 6 geforderten Betriebs-IDs und rendert interne Lösch-/Betriebsnotiz", () => {
    expect(BETRIEB_VORLAGEN_IDS).toEqual([
      "betrieb_hinweis",
      "sicherheit_alarm",
      "sicherung_status",
      "restore_status",
      "ki_kostenwarnung",
      "technik_alarm",
    ]);
    for (const id of BETRIEB_VORLAGEN_IDS) {
      const r = rendereBetriebVorlage(id, { bereich: "Job", art: "Prüfung", stufe: "warnung" });
      expect(r.html).toContain(`data-vorlage="${id}"`);
      expect(r.text).toContain("Interne Betriebsmeldung");
    }
  });

  it("schwärzt Geheimnisse (inkl. ghp_, github_pat_, AKIA, pepper) und Bidi-Zeichen", () => {
    const ghp = "ghp_" + "123456789012345678901234";
    const ghPat = "github_pat_" + "123456789012345678901234";
    const akia = "AKIA" + "1234567890ABCDEF";
    const res = rendereBetriebVorlage("betrieb_hinweis", {
      bereich: "Mail\u202eTest\u2069",
      zusammenfassung: `Fehler bei Bearer abcdef123456 ${"sk-" + "1234567890abcdef"} ${ghp} ${ghPat} ${akia} passwort=Geheim! pepper=XYZ`,
    });
    expect(res.betreff).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/);
    expect(res.text).not.toContain("abcdef123456");
    expect(res.text).not.toContain("sk-" + "1234567890abcdef");
    expect(res.text).not.toContain(ghp);
    expect(res.text).not.toContain(ghPat);
    expect(res.text).not.toContain(akia);
    expect(res.text).not.toContain("Geheim!");
    expect(res.text).not.toContain("pepper=XYZ");
    expect(res.text).toContain("[geschwärzt]");
  });

  it("setzt den verbindlichen Sicherheits- und Kostenwarnungs-Vertrag für ki_kostenwarnung vollständig um", () => {
    expect(WARN_CODE_UI_MAP.GOOGLE_ABWEICHUNG_ERHEBLICH).toBe("ABWEICHUNG_GOOGLE");

    const res = rendereBetriebVorlage("ki_kostenwarnung", {
      standIso: "2026-12-29T12:00:00.000Z",
      zeitzone: "Europe/Berlin",
      schweregrad: "kritisch",
      warnCode: "GOOGLE_ABWEICHUNG_ERHEBLICH",
      titel: "Erhebliche Abweichung zu bestätigten Google-Kosten",
      kurztext: "Bestätigte Google-Kosten weichen um 2,00 € (181,81 %) ab.",
      empfehlung: "Wechselkurs und Tokenpreise abgleichen.",
      betroffeneMandantenAnzahl: 2,
      budgets: {
        monat: { id: "L1", verbrauchtEuro: 1.1, limitEuro: 8, restEuro: 6.9, auslastungProzent: 13.75, warnstufe: null },
        tag: { id: "L2", verbrauchtEuro: 0.84, limitEuro: 2, restEuro: 1.16, auslastungProzent: 42, warnstufe: null },
        fenster10Min: { id: "L3", verbrauchtEuro: 0.22, limitEuro: 0.5, restEuro: 0.28, auslastungProzent: 44, warnstufe: null },
        projektObergrenze: { id: "L4", verbrauchtEuro: 1.1, limitEuro: 70, restEuro: 68.9, auslastungProzent: 1.57, warnstufe: null },
        entwicklungsReserve: { id: "L6", verbrauchtEuro: null, limitEuro: null, restEuro: null, auslastungProzent: null, warnstufe: null },
      },
      googleAbgleich: {
        synchronisiert: true,
        letzteAktualisierungIso: "2026-12-29T11:30:00.000Z",
        centricEuro: 1.1,
        googleBestaetigtEuro: 3.1,
        differenzEuro: 2.0,
        differenzProzent: 181.81,
        gcpGuthabenAnrechenbarkeit: "ungeprueft",
      },
      schwellen: {
        budgetWarnstufenProzent: [75, 90, 100],
        googleAbweichungWarnungProzent: 5,
        googleAbweichungKritischProzent: 15,
        erschoepfungKritischRestTage: 7,
      },
      dashboardUrl: "https://app.centric-dienstplanung.de/betreiber?secret=1",
      mandantIds: ["m-geheim-1", "m-geheim-2"],
      kundenName: "Geheime Klinik",
      mikroeuro: 1100000,
      prompts: "Vertraulicher Prompt",
    });

    expect(res.betreff).toContain("GOOGLE_ABWEICHUNG_ERHEBLICH");
    expect(res.text).toContain("ABWEICHUNG_GOOGLE");
    expect(res.text).toContain("181,81 %");
    expect(res.text).toContain("2,00");
    expect(res.text).toContain("L1");
    expect(res.text).toContain("L2");
    expect(res.text).toContain("L3");
    expect(res.text).toContain("L4");
    expect(res.text).toContain("L6: nicht verfügbar / nicht erfasst");
    expect(res.text).toContain("GCP-Guthaben nicht als gesichert eingerechnet.");
    expect(res.text).toContain("75 % / 90 % / 100 %");
    expect(res.html).toContain('href="https://app.centric-dienstplanung.de/betreiber"');
    expect(res.html).not.toContain("secret=1");

    expect(res.text).not.toContain("m-geheim-1");
    expect(res.text).not.toContain("Geheime Klinik");
    expect(res.text).not.toContain("1100000");
    expect(res.text).not.toContain("Vertraulicher Prompt");

    const dritt = rendereBetriebVorlage("ki_kostenwarnung", {
      dashboardUrl: "https://evil.example/phish",
      googleAbgleich: { synchronisiert: false },
    });
    expect(dritt.html).not.toContain("evil.example");
    expect(dritt.text).toContain("Google-Abgleich: nicht verfügbar / nicht erfasst");

    const gehaertet = rendereBetriebVorlage("ki_kostenwarnung", {
      dashboardUrl: "https://user:pass@app.centric-dienstplanung.de/betreiber",
      titel: `Schlüssel ${"AIza" + "SyABCDEFGHIJKLMNOPQRSTUVWX"} und kunde@example.org`,
      kurztext: `${"-----BEGIN " + "PRIVATE KEY-----"}\nGEHEIM\n${"-----END " + "PRIVATE KEY-----"}`,
      schweregrad: "fantasie",
      budgets: { monat: { id: "L1", verbrauchtEuro: -5, limitEuro: NaN, restEuro: null, auslastungProzent: -1, warnstufe: null } },
    });
    expect(gehaertet.html).not.toContain("user:pass@");
    expect(gehaertet.html).not.toContain("Direktlink:");
    expect(gehaertet.text).not.toContain("AIza" + "Sy");
    expect(gehaertet.text).not.toContain("kunde@example.org");
    expect(gehaertet.text).not.toContain("PRIVATE KEY");
    expect(gehaertet.text).not.toContain("GEHEIM");
    expect(gehaertet.text).toContain("Schweregrad: Warnung");
    expect(gehaertet.text).toContain("Budget Monat (L1): L1: nicht verfügbar / nicht erfasst");
  });

  it("erzwingt die Betreiber-only Empfänger-Firewall fail-closed (auch über CENTRIC_ALARM_EMPFAENGER)", () => {
    expect(betreiberEmpfaengerErlaubt("ops@example.org", {}, {})).toBe(false);
    expect(betreiberEmpfaengerErlaubt("kunde@example.org", {}, { CENTRIC_ALARM_EMPFAENGER: "ops@example.org" })).toBe(false);
    expect(betreiberEmpfaengerErlaubt("ops@example.org", {}, { CENTRIC_ALARM_EMPFAENGER: "other@example.org, ops@example.org" })).toBe(true);
    expect(betreiberEmpfaengerErlaubt("kunde@example.org", { betreiberMail: "ops@example.org" }, {})).toBe(false);
    expect(betreiberEmpfaengerErlaubt("ops@example.org", { betreiberMail: "ops@example.org" }, {})).toBe(true);

    expect(() => rendereBetriebVorlage("ki_kostenwarnung", { empfaenger: "kunde@example.org" }, { betreiberMail: "ops@example.org" })).toThrow(RangeError);
    expect(() => vorlageRendern("ki_kostenwarnung", { empfaenger: "kunde@example.org" }, { CENTRIC_ALARM_EMPFAENGER: "ops@example.org" })).toThrow(RangeError);
    expect(() => vorlageRendern("ki_kostenwarnung", { empfaenger: "ops@example.org" }, {})).toThrow(RangeError);

    const ok = vorlageRendern("ki_kostenwarnung", { empfaenger: "ops@example.org" }, { CENTRIC_ALARM_EMPFAENGER: "ops@example.org" });
    expect(ok.vorlageId).toBe("ki_kostenwarnung");
    expect(ok.fallback).toBeUndefined();
  });
});

describe("Zentrale Registry (server/lib/email-design/index.mjs)", () => {
  it("vereint alle 38 Vorlagen aus allen 5 Gruppen ohne Dubletten", () => {
    const ids = alleVorlagenIds();
    expect(ids).toHaveLength(38);
    expect(new Set(ids).size).toBe(38);
    for (const id of [...PLANUNG_VORLAGEN_IDS, ...ABRECHNUNG_VORLAGEN_IDS, ...BETRIEB_VORLAGEN_IDS]) {
      expect(ids).toContain(id);
    }

    const gesundheit = emailDesignGesundheit({});
    expect(gesundheit).toMatchObject({
      ok: true,
      vorlagenAnzahl: 38,
      gruppen: { website: 7, konto: 9, planung: 8, abrechnung: 8, betrieb: 6 },
      doppelteIds: [],
      defekteIds: [],
      konfigFehler: [],
      logoCid: LOGO_CID,
    });
  });

  it("rendert über vorlageRendern und fällt bei Renderfehlern sicher auf Klartext zurück", () => {
    const ok = vorlageRendern("rechnung_versand", { rechnungNr: "RE-2027-99" });
    expect(ok.vorlageId).toBe("rechnung_versand");
    expect(ok.html).toContain("RE-2027-99");
    expect(ok.fallback).toBeUndefined();

    const defekteDaten = { diagnose: "DARF-NICHT-ERSCHEINEN", grund: "MuSchG" };
    Object.defineProperty(defekteDaten, "betrieb", {
      enumerable: true,
      get() { throw new Error("Renderfehler simuliert"); },
    });
    const fallback = vorlageRendern("krankmeldung_hinweis", defekteDaten);
    expect(fallback.fallback).toBe(true);
    expect(fallback.html).toBeUndefined();
    expect(fallback.inlineBilder).toEqual([]);
    expect(fallback.text).not.toMatch(/krank|DARF-NICHT-ERSCHEINEN|MuSchG/i);
  });

  it("reicht benutzerdefinierte env-konfig konsistent an alle 5 Gruppen durch", () => {
    const customEnv = {
      CENTRIC_BASIS: "https://app-custom.centric-dienstplanung.de",
      CENTRIC_WEBSITE_URL: "https://web-custom.centric-dienstplanung.de",
      CENTRIC_EMAIL_BETREIBER_ANGABE: "Testanbieter-Hinweis",
      CENTRIC_ALARM_EMPFAENGER: "ops@example.org",
    };
    const gruppenBeispiele = [
      ["kontakt_eingang_kontakt", { name: "Max", anliegen: "kontakt" }, "web-custom.centric-dienstplanung.de"],
      ["einladung", { link: "https://app-custom.centric-dienstplanung.de/einladung#t=1", betrieb: "Test" }, "web-custom.centric-dienstplanung.de"],
      ["plan_veroeffentlicht", { betrieb: "Test" }, "app-custom.centric-dienstplanung.de"],
      ["rechnung_versand", { rechnungNr: "RE-1" }, "app-custom.centric-dienstplanung.de"],
      ["ki_kostenwarnung", { empfaenger: "ops@example.org" }, "app-custom.centric-dienstplanung.de"],
    ];
    for (const [id, daten, erwartet] of gruppenBeispiele) {
      const r = vorlageRendern(id, daten, customEnv);
      expect(r.vorlageId).toBe(id);
      expect(r.fallback).toBeUndefined();
      expect(r.html).toContain(erwartet);
      expect(r.html).toContain("Testanbieter-Hinweis");
    }
  });

  it("weist unbekannte IDs und Prototype-Schlüssel fail-closed ab", () => {
    expect(() => vorlageRendern("unbekannt")).toThrow(RangeError);
    expect(() => vorlageRendern("__proto__")).toThrow(RangeError);
    expect(() => vorlageRendern("constructor")).toThrow(RangeError);
    expect(() => vorlageRendern("toString")).toThrow(RangeError);
  });
});
